package com.brdrift.mobile;

import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.DisplayCutout;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import androidx.webkit.WebViewAssetLoader;

import java.util.Locale;

/**
 * BR Drift Online no Android: uma WebView em tela cheia que abre o jogo.
 *
 * <ul>
 *   <li>Com internet, abre a versão online (conta, salas, moedas). O servidor gratuito do Render
 *       "dorme": a tela de carregamento explica a espera e oferece jogar offline.</li>
 *   <li>Sem internet (ou sem resposta do servidor), abre a cópia do jogo que vem no APK
 *       (assets/game), servida em https://appassets.androidplatform.net pelo WebViewAssetLoader.</li>
 *   <li>A WebView é criada uma vez e só é recriada se o processo dela morrer (falta de memória).</li>
 * </ul>
 */
public class MainActivity extends Activity {
    private static final String TAG = "BRDrift";

    /** https://brdrift-online.onrender.com/ (troque com -Pbrdrift.onlineUrl=... no build). */
    static final String ONLINE_URL = BuildConfig.ONLINE_URL;
    static final String ONLINE_HOST = Uri.parse(ONLINE_URL).getHost();
    static final String LOCAL_HOST = WebViewAssetLoader.DEFAULT_DOMAIN;   // appassets.androidplatform.net
    static final String LOCAL_URL = "https://" + LOCAL_HOST + "/assets/game/index.html";

    /** Sem resposta do servidor neste tempo: explica a espera e mostra "Jogar offline". */
    private static final long SLOW_HINT_MS = 6_000;
    /** Sem resposta neste tempo: desiste do online e abre a cópia offline. */
    private static final long ONLINE_TIMEOUT_MS = 75_000;
    /** Servidor respondeu com erro (reiniciando, publicando): tenta de novo depois disto. */
    private static final long RETRY_DELAY_MS = 4_000;
    private static final long BACK_EXIT_WINDOW_MS = 2_000;
    private static final long BANNER_DELAY_MS = 1_500;

    private enum Mode { ONLINE, LOCAL }

    private FrameLayout root;
    private WebView webView;
    private View splash, banner;
    private TextView status;
    private ProgressBar progress;
    private Button retryButton, offlineButton;

    private WebViewAssetLoader assetLoader;
    private ConnectivityManager connectivity;
    private ConnectivityManager.NetworkCallback networkCallback;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private Mode mode = Mode.ONLINE;
    private boolean gameShown;              // a página do jogo abriu (tela de carregamento escondida)
    private long onlineStartedAt;
    private long lastBackPress;
    private String insetsScript = "";        // margens seguras (entalhe da câmera) para o CSS do jogo

    private final Runnable slowServer = () -> {
        if (mode == Mode.ONLINE && !gameShown) showSplash(getString(R.string.status_waking), false, true);
    };
    private final Runnable onlineTimeout = () -> {
        if (mode == Mode.ONLINE && !gameShown) loadLocal(getString(R.string.offline_server_down));
    };
    private final Runnable retryOnline = () -> {
        if (mode == Mode.ONLINE && !gameShown) webView.loadUrl(ONLINE_URL);
    };
    private final Runnable showLostBanner = () -> {
        if (mode == Mode.ONLINE && gameShown && !isNetworkUp()) banner.setVisibility(View.VISIBLE);
    };

    // ------------------------------------------------------------------------------- ciclo de vida
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setContentView(R.layout.activity_main);
        root = findViewById(R.id.root);
        splash = findViewById(R.id.splash);
        banner = findViewById(R.id.banner);
        status = findViewById(R.id.status);
        progress = findViewById(R.id.progress);
        retryButton = findViewById(R.id.btn_retry);
        offlineButton = findViewById(R.id.btn_offline);
        retryButton.setOnClickListener(v -> start());
        offlineButton.setOnClickListener(v -> loadLocal(null));
        findViewById(R.id.banner_action).setOnClickListener(v -> loadLocal(null));

        connectivity = getSystemService(ConnectivityManager.class);
        // a cópia offline: /assets/... vem de app/src/main/assets (lida na thread de rede da WebView)
        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);

        webView = createWebView();
        root.addView(webView, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setupInsets();
        setupBack();
        enterImmersive();

        if (savedInstanceState != null && webView.restoreState(savedInstanceState) != null) {
            // Activity recriada (processo encerrado pelo sistema ou "Tamanho da tela" alterado): reabre a mesma página
            mode = Mode.valueOf(savedInstanceState.getString("mode", Mode.ONLINE.name()));
            showSplash(getString(mode == Mode.ONLINE ? R.string.status_connecting : R.string.status_opening_offline), false, false);
        } else {
            start();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        enterImmersive();
        webView.onResume();
        registerNetworkCallback();
    }

    @Override
    protected void onPause() {
        webView.onPause();                       // o jogo também pausa sozinho (visibilitychange)
        CookieManager.getInstance().flush();     // mantém o login (cookie de sessão) gravado
        unregisterNetworkCallback();
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterImmersive();          // as barras voltam a sumir depois de um diálogo ou gesto
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
        outState.putString("mode", mode.name());
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        unregisterNetworkCallback();
        destroyWebView();
        super.onDestroy();
    }

    // ------------------------------------------------------------------------------- online / offline
    private void start() {
        if (isNetworkUp()) loadOnline();
        else loadLocal(getString(R.string.offline_no_network));
    }

    private void loadOnline() {
        cancelTimers();
        mode = Mode.ONLINE;
        gameShown = false;
        onlineStartedAt = SystemClock.uptimeMillis();
        banner.setVisibility(View.GONE);
        showSplash(getString(R.string.status_connecting), false, false);
        handler.postDelayed(slowServer, SLOW_HINT_MS);
        handler.postDelayed(onlineTimeout, ONLINE_TIMEOUT_MS);
        webView.loadUrl(ONLINE_URL);
    }

    /** Abre a cópia do jogo que vem no APK. reason (opcional) aparece num aviso curto. */
    private void loadLocal(String reason) {
        cancelTimers();
        mode = Mode.LOCAL;
        gameShown = false;
        banner.setVisibility(View.GONE);
        showSplash(getString(R.string.status_opening_offline), false, false);
        if (reason != null) Toast.makeText(this, reason, Toast.LENGTH_LONG).show();
        webView.stopLoading();
        webView.loadUrl(LOCAL_URL);
    }

    /** Pedido do jogo offline (cartão "Jogar online"): só troca se houver internet. */
    void requestOnline() {
        if (isNetworkUp()) loadOnline();
        else Toast.makeText(this, R.string.still_no_network, Toast.LENGTH_SHORT).show();
    }

    boolean isNetworkUp() {
        if (connectivity == null) return false;
        Network network = connectivity.getActiveNetwork();
        if (network == null) return false;
        NetworkCapabilities caps = connectivity.getNetworkCapabilities(network);
        return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private void cancelTimers() {
        handler.removeCallbacks(slowServer);
        handler.removeCallbacks(onlineTimeout);
        handler.removeCallbacks(retryOnline);
        handler.removeCallbacks(showLostBanner);
    }

    /** A página aberta é mesmo o jogo: esconde a tela de carregamento. */
    private void onGameShown() {
        if (gameShown) return;
        gameShown = true;
        cancelTimers();
        splash.animate().alpha(0f).setDuration(200).withEndAction(() -> splash.setVisibility(View.GONE)).start();
    }

    /** Servidor online com erro: tenta de novo até o tempo limite; depois, versão offline. */
    private void onlineFailed(boolean serverAnswered) {
        if (mode != Mode.ONLINE || gameShown) return;
        if (!isNetworkUp()) {
            loadLocal(getString(R.string.offline_no_network));
        } else if (serverAnswered && SystemClock.uptimeMillis() - onlineStartedAt < ONLINE_TIMEOUT_MS - RETRY_DELAY_MS) {
            showSplash(getString(R.string.status_waking), false, true);
            handler.removeCallbacks(retryOnline);
            handler.postDelayed(retryOnline, RETRY_DELAY_MS);
        } else {
            loadLocal(getString(R.string.offline_server_down));
        }
    }

    private void showSplash(String text, boolean error, boolean offerOffline) {
        splash.animate().cancel();
        splash.setAlpha(1f);
        splash.setVisibility(View.VISIBLE);
        status.setText(text);
        progress.setVisibility(error ? View.INVISIBLE : View.VISIBLE);
        retryButton.setVisibility(error ? View.VISIBLE : View.GONE);
        offlineButton.setVisibility(offerOffline ? View.VISIBLE : View.GONE);
    }

    // ------------------------------------------------------------------------------- WebView
    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private WebView createWebView() {
        WebView view = new WebView(this);
        view.setBackgroundColor(getColor(R.color.bg));
        view.setOverScrollMode(View.OVER_SCROLL_NEVER);
        view.setVerticalScrollBarEnabled(false);
        view.setHorizontalScrollBarEnabled(false);
        // segurar o acelerador não pode virar seleção de texto, menu ou vibração de "toque longo"
        view.setHapticFeedbackEnabled(false);
        view.setLongClickable(false);
        view.setOnLongClickListener(v -> true);

        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);                    // localStorage: opções, teclas, progresso offline
        s.setMediaPlaybackRequiresUserGesture(false);    // som do motor (WebAudio)
        s.setSupportZoom(false);                         // nada de zoom por pinça ou toque duplo
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);                              // fonte grande do sistema não desmonta o HUD
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);
        s.setAllowFileAccess(false);                     // a cópia offline vem por https (WebViewAssetLoader)
        s.setAllowContentAccess(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // o jogo reconhece o app (controles de toque desde o início, botão Voltar, versão offline)
        s.setUserAgentString(s.getUserAgentString() + " BRDriftApp/" + BuildConfig.VERSION_NAME);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(view, false);

        view.addJavascriptInterface(new GameBridge(this), "BRDriftApp");
        view.setWebViewClient(new GameClient());
        view.setWebChromeClient(new GameChromeClient());
        return view;
    }

    private void destroyWebView() {
        if (webView == null) return;
        root.removeView(webView);
        webView.stopLoading();
        webView.setWebViewClient(new WebViewClient());
        webView.destroy();
        webView = null;
    }

    /** O processo da WebView caiu (falta de memória do aparelho): cria outra e reabre o jogo. */
    private void recreateWebView() {
        destroyWebView();
        webView = createWebView();
        root.addView(webView, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.requestApplyInsets();
        Toast.makeText(this, R.string.renderer_restarted, Toast.LENGTH_LONG).show();
        if (mode == Mode.LOCAL) loadLocal(null);
        else loadOnline();
    }

    private boolean isOurHost(Uri url) {
        String host = url.getHost();
        return ONLINE_HOST.equals(host) || LOCAL_HOST.equals(host);
    }

    /** Endereço do modo atual (um erro da página online cancelada não vale para a offline, e vice-versa). */
    private boolean isCurrentMode(Uri url) {
        return (mode == Mode.ONLINE ? ONLINE_HOST : LOCAL_HOST).equals(url.getHost());
    }

    private final class GameClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return assetLoader.shouldInterceptRequest(request.getUrl());
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (isOurHost(url)) return false;
            // links para fora do jogo (créditos do OpenStreetMap etc.) abrem no navegador
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, url));
            } catch (ActivityNotFoundException e) {
                Log.w(TAG, "Sem app para abrir " + url);
            }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (!isCurrentMode(Uri.parse(url))) return;
            view.evaluateJavascript(insetsScript, null);
            // é a página do jogo (e não uma página de erro ou de espera do servidor)?
            view.evaluateJavascript("!!document.getElementById('hud')", value -> {
                if ("true".equals(value)) onGameShown();
                else if (mode == Mode.ONLINE) onlineFailed(true);
                else showSplash(getString(R.string.status_error_local), true, false);
            });
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame() || !isCurrentMode(request.getUrl())) return;
            Log.w(TAG, "Falha ao abrir " + request.getUrl() + ": " + error.getErrorCode() + " " + error.getDescription());
            if (mode == Mode.ONLINE) onlineFailed(false);
            else showSplash(getString(R.string.status_error_local), true, false);
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (!request.isForMainFrame() || mode != Mode.ONLINE || !isCurrentMode(request.getUrl())) return;
            Log.w(TAG, "Servidor respondeu " + response.getStatusCode() + " para " + request.getUrl());
            onlineFailed(response.getStatusCode() >= 500);
        }

        @TargetApi(Build.VERSION_CODES.O)
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            Log.e(TAG, "Processo da WebView encerrado (crash=" + detail.didCrash() + ")");
            if (view == webView) handler.post(MainActivity.this::recreateWebView);
            return true;   // o app continua aberto
        }
    }

    private static final class GameChromeClient extends WebChromeClient {
        @Override
        public boolean onConsoleMessage(ConsoleMessage message) {
            if (BuildConfig.DEBUG) Log.d(TAG, message.message() + " (" + message.sourceId() + ":" + message.lineNumber() + ")");
            return true;
        }
    }

    // ------------------------------------------------------------------------------- tela cheia
    @SuppressWarnings("deprecation")
    private void enterImmersive() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        }
    }

    /**
     * Entalhe da câmera: as margens seguras vão para o CSS do jogo (--app-inset-*), que afasta os
     * botões da borda sem deixar faixa preta. Teclado aberto (login): a WebView encolhe para o campo
     * continuar visível.
     */
    private void setupInsets() {
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int left = 0, top = 0, right = 0, bottom = 0, ime = 0;
            if (Build.VERSION.SDK_INT >= 28) {
                DisplayCutout cutout = insets.getDisplayCutout();
                if (cutout != null) {
                    left = cutout.getSafeInsetLeft();
                    top = cutout.getSafeInsetTop();
                    right = cutout.getSafeInsetRight();
                    bottom = cutout.getSafeInsetBottom();
                }
            }
            if (Build.VERSION.SDK_INT >= 30) ime = insets.getInsets(WindowInsets.Type.ime()).bottom;
            if (webView != null) {
                FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) webView.getLayoutParams();
                if (lp != null && lp.bottomMargin != ime) {
                    lp.bottomMargin = ime;
                    webView.setLayoutParams(lp);
                }
                float d = getResources().getDisplayMetrics().density;
                insetsScript = String.format(Locale.US,
                        "(function(e){if(!e||!e.style)return;var s=e.style;"
                                + "s.setProperty('--app-inset-left','%.1fpx');s.setProperty('--app-inset-top','%.1fpx');"
                                + "s.setProperty('--app-inset-right','%.1fpx');s.setProperty('--app-inset-bottom','%.1fpx');})"
                                + "(document.documentElement)",
                        left / d, top / d, right / d, bottom / d);
                webView.evaluateJavascript(insetsScript, null);
            }
            return insets;
        });
    }

    // ------------------------------------------------------------------------------- botão Voltar
    private void setupBack() {
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {   // Android 12 e anteriores
        handleBack();
    }

    /**
     * Voltar funciona como o Esc do jogo (fecha mapa/oficina, pausa e continua). Quando não há nada
     * para fechar, um segundo toque em até 2 s sai do app.
     */
    private void handleBack() {
        if (!gameShown) {
            exitOnSecondPress();
            return;
        }
        webView.evaluateJavascript("(function(){try{return !!(window.BRDriftGame&&BRDriftGame.back());}catch(e){return false;}})()", value -> {
            if (!"true".equals(value)) exitOnSecondPress();
        });
    }

    private void exitOnSecondPress() {
        long now = SystemClock.uptimeMillis();
        if (now - lastBackPress < BACK_EXIT_WINDOW_MS) {
            finish();
        } else {
            lastBackPress = now;
            Toast.makeText(this, R.string.press_back_again, Toast.LENGTH_SHORT).show();
        }
    }

    // ------------------------------------------------------------------------------- conexão
    /** Online e a internet cai no meio do jogo: aviso discreto no topo com "Jogar offline". */
    private void registerNetworkCallback() {
        if (networkCallback != null || connectivity == null) return;
        networkCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network network) {
                handler.post(() -> {
                    handler.removeCallbacks(showLostBanner);
                    banner.setVisibility(View.GONE);
                });
            }

            @Override
            public void onLost(Network network) {
                handler.post(() -> {
                    handler.removeCallbacks(showLostBanner);
                    handler.postDelayed(showLostBanner, BANNER_DELAY_MS);   // troca Wi-Fi → dados não pisca o aviso
                });
            }
        };
        try {
            connectivity.registerDefaultNetworkCallback(networkCallback);
        } catch (RuntimeException e) {
            Log.w(TAG, "Sem monitor de conexão", e);
            networkCallback = null;
        }
    }

    private void unregisterNetworkCallback() {
        if (networkCallback == null) return;
        try {
            connectivity.unregisterNetworkCallback(networkCallback);
        } catch (RuntimeException ignored) {
            // já removido
        }
        networkCallback = null;
        handler.removeCallbacks(showLostBanner);
    }
}
