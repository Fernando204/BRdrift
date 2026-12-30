/**
 * Integração com o aplicativo Android (BRDriftMobile), que abre o jogo numa WebView.
 *
 * - O app acrescenta "BRDriftApp/<versão>" ao user agent: o jogo liga os controles de toque logo no
 *   início e não tenta tela cheia pelo navegador (o app já é imersivo).
 * - A cópia do jogo dentro do APK é servida em https://appassets.androidplatform.net (WebViewAssetLoader):
 *   lá não existe servidor, então o jogo entra direto no modo offline.
 * - window.BRDriftApp (JavascriptInterface do app) oferece goOnline(): recarrega a versão online.
 * - saveData/loadData (arquivos do app) guardam a conta para jogar sem internet (net/offline) e post() fala com o servidor
 *   a partir da cópia local, que é outro site para o navegador.
 * Fora do app nada disso muda o comportamento do jogo.
 */
const OFFLINE_BUNDLE_HOST = 'appassets.androidplatform.net';

const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
const hostname = typeof location !== 'undefined' ? location.hostname : '';

const replies = new Map();        // pedidos do app ao servidor esperando resposta
let requests = 0;

export const appBridge = {
  /** Rodando dentro do app Android. */
  inApp: /\bBRDriftApp\//.test(userAgent),
  /** Celular ou tablet Android (o app ou o navegador): a interface do jogo tem ajustes só para ele (body.android). */
  android: /\bBRDriftApp\/|Android/.test(userAgent),
  /** Cópia local do APK (sem servidor: sem conta, salas nem moedas). */
  offlineBundle: hostname === OFFLINE_BUNDLE_HOST,

  get native() {
    return typeof window !== 'undefined' ? window.BRDriftApp || null : null;
  },

  /** O app sabe voltar para a versão online (quando a cópia local está aberta). */
  get canGoOnline() {
    return this.offlineBundle && typeof this.native?.goOnline === 'function';
  },

  /** Há internet? */
  get networkUp() { return this.native?.isNetworkUp?.() ?? navigator.onLine; },

  /** Pedido ao servidor online feito pelo app, com o login guardado nele. Resolve { status, text }; status 0: não chegou. */
  post(path, body) {
    return new Promise(resolve => {
      const id = ++requests;
      window.BRDriftReply ||= (reply, status, text) => { replies.get(reply)?.({ status, text }); replies.delete(reply); };
      replies.set(id, resolve);
      this.native.post(id, path, JSON.stringify(body));
    });
  },

  /** A versão online sabe abrir a cópia do app quando a internet cai. */
  get canGoOffline() { return !this.offlineBundle && typeof this.native?.goOffline === 'function'; },
  goOffline() { if (this.canGoOffline) this.native.goOffline(); },

  /** O jogo mostra (ou deixou de mostrar) o aviso de conexão perdida: o app não põe o dele por cima. */
  lossNotice(shown) { if (this.canGoOffline) this.native.setLossNotice(shown); },

  goOnline() {
    if (this.canGoOnline) this.native.goOnline();
  },
};
