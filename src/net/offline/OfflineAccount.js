import { OfflineClock } from './OfflineClock.js';
import { OfflineServer } from './OfflineServer.js';

const BATCH = 400;                    // atividades por envio (o servidor aceita 500)
const RETRY_MS = 30_000;              // nova tentativa enquanto houver fila
const REFRESH_MS = 2_000;             // depois de uma mudança na conta, tempo até buscar a cópia nova
const SAVE_MS = 1_500;                // gravações seguidas no aparelho viram uma

/** Pedidos que mudam o que só a cópia do servidor traz completo. */
const CHANGES = /^\/(freight|delivery|trail|garage|garages|dealer|motorcycles|fish\/sell|taxi)\b/;

/**
 * A conta no aparelho (app Android). Online, guarda uma cópia dela sempre atual; sem internet, a cópia do jogo que vem no
 * app entra nessa conta e tudo que o jogador faz vai para uma fila (OfflineServer); com internet, a fila é enviada e o
 * servidor confere, paga e devolve a conta como ficou.
 *
 * remote(caminho, corpo) -> resposta do servidor (erros com .status); local: jogando sem internet; tell(texto, tipo): aviso.
 */
export class OfflineAccount {
  constructor({ store, remote, local, tell = () => {}, onState = () => {}, onSynced = () => {}, clock = null }) {
    Object.assign(this, { store, remote, local, tell, onState, onSynced });
    this.presetClock = clock;
    this.server = null;
    this.player = null;
    this.syncing = null;
    this.dirty = false;
    this.error = null;                 // por que o último envio falhou
  }

  get pending() { return this.server?.pending ?? 0; }
  get pendingCoins() { return this.server?.pendingCoins ?? 0; }
  /** Atividades que valem um aviso: a posição e o combustível vão junto, mas não contam. */
  get pendingWork() { return this.server ? this.server.journal.entries.filter(e => !['position', 'trailer', 'fuel', 'nitro'].includes(e.k)).length : 0; }

  // ------------------------------------------------------------------ aparelho
  /** Há uma conta guardada neste aparelho? */
  get saved() { return !!this.store.account(this.store.current)?.copy?.profile?.cars?.length; }

  #open(player, copy, journal, catalog) {
    const clock = this.presetClock || new OfflineClock(journal?.at);
    this.player = player;
    this.server = new OfflineServer({ copy, journal, catalog, clock, onChange: () => this.#changed() });
  }

  #changed() {
    this.dirty = true;
    this.saveTimer ??= setTimeout(() => this.save(), SAVE_MS);
    this.onState();
  }

  /** Grava a conta e a fila no aparelho (também ao fechar ou minimizar o jogo). */
  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.server || !this.dirty) return;
    this.dirty = !this.store.saveAccount(this.player, { copy: this.server.copy, journal: this.server.journal });
  }

  /** Sem internet: abre a conta guardada. Devolve o perfil, ou null se ninguém entrou neste aparelho. */
  restore() {
    const player = this.store.current, saved = this.store.account(player);
    if (!saved?.copy?.profile?.cars?.length) return null;
    this.#open(player, saved.copy, saved.journal, this.store.catalog);
    return structuredClone(this.server.profile);
  }

  // ------------------------------------------------------------------ online
  /** Entrou na conta com internet: envia o que ficou na fila e guarda a cópia. Devolve o perfil novo se a fila mudou a conta. */
  async signedIn(profile, catalog) {
    const player = profile.playerId, saved = this.store.account(player);
    this.store.current = player;
    if (catalog) this.store.catalog = catalog;
    this.server = null;
    this.player = player;
    if (saved?.journal?.entries?.length) {
      this.#open(player, saved.copy, saved.journal, catalog);
      if (await this.sync()) return structuredClone(this.server.profile);
      return null;
    }
    this.refresh(0);
    return null;
  }

  /** Busca a cópia da conta no servidor daqui a pouco (pedidos seguidos viram um). */
  refresh(delay = REFRESH_MS) {
    if (this.local) return;
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => this.#fetchCopy().catch(() => {}), delay);
  }

  async #fetchCopy() {
    const player = this.player;
    if (!player || this.syncing || this.pending) return;       // com fila, a cópia nova vem na resposta do envio
    const copy = await this.remote('/offline/pass', { device: this.store.device, renew: true });
    if (player !== this.player || this.pending) return;
    if (this.server) this.server.adopt(copy);
    else this.#open(player, copy, null, this.store.catalog);
    this.server.journal.next = Math.max(this.server.journal.next, copy.seq + 1);
    this.#changed();
  }

  /** O jogo online mudou o perfil (moedas, carros, posição): a cópia acompanha. */
  profileChanged(profile) {
    if (this.local || !this.server || !profile || profile.playerId !== this.player || this.pending) return;
    this.server.copy.profile = structuredClone(profile);
    this.#changed();
  }

  /** Um pedido alterou a conta no servidor. */
  requested(method, path) { if (method !== 'GET' && this.player && CHANGES.test(path)) this.refresh(); }

  /** Drift terminado com a conexão caída no meio do jogo online: vai para a fila. Devolve o resultado ou null. */
  bankLost(points, duration) {
    if (this.local || !this.server) return null;
    try { return this.server.drift(points, Math.round(duration), true); } catch { return null; }
  }

  /** Saiu da conta: some do aparelho, menos o que ainda falta enviar (vai quando ela voltar a entrar). */
  signedOut() {
    this.save();
    if (this.player && !this.pending) this.store.saveAccount(this.player, null);
    this.store.current = null;
    this.server = this.player = null;
    clearTimeout(this.refreshTimer);
    this.onState();
  }

  // ------------------------------------------------------------------ envio da fila
  /** Envia a fila. Devolve true se tudo chegou. Uma chamada durante o envio espera o mesmo envio. */
  sync() {
    return this.syncing ||= this.#send().finally(() => { this.syncing = null; this.onState(); });
  }

  async #send() {
    const server = this.server;
    let coins = 0, refused = [], renewed = false;
    this.onState();
    try {
      while (server.pending) {
        const entries = server.journal.entries.slice(0, BATCH);
        let r;
        try {
          r = await this.remote('/offline/sync', { device: this.store.device, now: server.clock.now(), entries: entries.map(({ coins: _, key: __, ...e }) => e) });
        } catch (err) {
          if (err.code !== 'offline_pass' || renewed) throw err;
          renewed = true;                                      // o servidor esqueceu este aparelho: apresenta-se de novo
          await this.remote('/offline/pass', { device: this.store.device, renew: true });
          continue;
        }
        coins += r.coins, refused.push(...r.refused);
        const last = Math.max(r.copy.seq, entries.at(-1).seq);
        server.acknowledge(last);
        server.journal.next = Math.max(server.journal.next, last + 1);
        if (!server.pending) server.adopt(r.copy);              // nada novo aconteceu durante o envio
        this.dirty = true;
        this.save();
      }
    } catch (err) {
      this.error = err;
      return false;
    }
    this.error = null;
    this.#report(coins, refused);
    this.onSynced(structuredClone(server.profile));
    return true;
  }

  #report(coins, refused) {
    const work = refused.filter(r => !['position', 'trailer', 'fuel', 'nitro', 'select', 'store'].includes(r.kind)).length;
    if (coins) this.tell(`Progresso offline salvo na conta: ${coins > 0 ? '+' : '−'}${Math.abs(coins).toLocaleString('pt-BR')} moedas`, 'gold');
    else this.tell('Progresso offline salvo na conta', 'ok');
    if (work) this.tell(`${work} atividade${work > 1 ? 's' : ''} offline não ${work > 1 ? 'foram aceitas' : 'foi aceita'} pelo servidor`);
  }

  /** Enquanto houver fila, tenta enviar sempre que houver internet (online(): há rede agora?). */
  watch(online) {
    const attempt = () => { if (this.pending && !this.syncing && online()) this.sync(); };
    setInterval(attempt, RETRY_MS);
    addEventListener('online', () => setTimeout(attempt, 1500));
    setTimeout(attempt, 5000);
  }
}
