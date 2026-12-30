/**
 * Memória do aparelho para a conta offline. Fica no aplicativo (arquivos), e não no localStorage, porque a versão online
 * e a cópia do jogo que vem no app são sites diferentes para a WebView: só o app enxerga os dois.
 *
 * aparelho: id deste aparelho; atual: de quem é a conta jogada sem internet; catalogo: preços e peças do servidor;
 * conta-<id do jogador>: { copy, journal }, a cópia da conta e a fila do que ainda não foi enviado, sempre gravadas juntas.
 */
export class OfflineStore {
  /** native: { loadData(chave) -> texto ou null, saveData(chave, texto ou null) } */
  constructor(native) { this.native = native; }

  static get usable() { return typeof window !== 'undefined' && typeof window.BRDriftApp?.saveData === 'function'; }

  read(key) {
    try { return JSON.parse(this.native.loadData(key) || 'null'); } catch { return null; }
  }

  write(key, value) {
    try { return this.native.saveData(key, value === null ? null : JSON.stringify(value)) !== false; } catch { return false; }
  }

  get device() {
    let id = this.read('aparelho');
    if (!id) this.write('aparelho', id = crypto.randomUUID());
    return id;
  }

  /** ID público de quem joga sem internet neste aparelho (null: ninguém). */
  get current() { return this.read('atual'); }
  set current(player) { this.write('atual', player); }

  get catalog() { return this.read('catalogo'); }
  set catalog(catalog) { this.write('catalogo', catalog); }

  account(player) { return player ? this.read(this.#key(player)) : null; }
  saveAccount(player, account) { return this.write(this.#key(player), account); }

  #key(player) { return 'conta-' + String(player).toLowerCase().replace(/[^a-z0-9-]/g, ''); }
}
