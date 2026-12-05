package com.brdrift.mobile;

import android.webkit.JavascriptInterface;

/**
 * Ponte JavaScript → app, exposta como window.BRDriftApp (veja src/platform/AppBridge.js no jogo).
 * Só as duas origens do jogo são abertas na WebView (links de fora vão para o navegador).
 * Os métodos rodam numa thread da WebView: o que mexe na tela volta para a thread principal.
 */
final class GameBridge {
    private final MainActivity activity;

    GameBridge(MainActivity activity) {
        this.activity = activity;
    }

    /** Cópia offline → versão online (cartão "Jogar online" do menu). */
    @JavascriptInterface
    public void goOnline() {
        activity.runOnUiThread(activity::requestOnline);
    }

    @JavascriptInterface
    public boolean isNetworkUp() {
        return activity.isNetworkUp();
    }

    @JavascriptInterface
    public String version() {
        return BuildConfig.VERSION_NAME;
    }
}
