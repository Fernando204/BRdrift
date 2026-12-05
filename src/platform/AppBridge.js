/**
 * Integração com o aplicativo Android (BRDriftMobile), que abre o jogo numa WebView.
 *
 * - O app acrescenta "BRDriftApp/<versão>" ao user agent: o jogo liga os controles de toque logo no
 *   início e não tenta tela cheia pelo navegador (o app já é imersivo).
 * - A cópia do jogo dentro do APK é servida em https://appassets.androidplatform.net (WebViewAssetLoader):
 *   lá não existe servidor, então o jogo entra direto no modo offline.
 * - window.BRDriftApp (JavascriptInterface do app) oferece goOnline(): recarrega a versão online.
 * Fora do app nada disso muda o comportamento do jogo.
 */
const OFFLINE_BUNDLE_HOST = 'appassets.androidplatform.net';

const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
const hostname = typeof location !== 'undefined' ? location.hostname : '';

export const appBridge = {
  /** Rodando dentro do app Android. */
  inApp: /\bBRDriftApp\//.test(userAgent),
  /** Cópia local do APK (sem servidor: sem conta, salas nem moedas). */
  offlineBundle: hostname === OFFLINE_BUNDLE_HOST,

  get native() {
    return typeof window !== 'undefined' ? window.BRDriftApp || null : null;
  },

  /** O app sabe voltar para a versão online (quando a cópia local está aberta). */
  get canGoOnline() {
    return this.offlineBundle && typeof this.native?.goOnline === 'function';
  },

  goOnline() {
    if (this.canGoOnline) this.native.goOnline();
  },
};
