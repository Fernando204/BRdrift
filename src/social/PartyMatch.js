/**
 * A disputa combinada com os amigos (corrida ou drift), do lado do jogo: ir para a pista quando o anfitrião inicia, ficar na
 * vaga até a largada, assistir a quem está na vez, voltar para onde estava. Regras, rodadas, tempos e pontos vêm do servidor
 * (mp/PartyHub.java); a corrida em si é do RaceSystem, com o evento que o servidor manda.
 *
 * party: a última mensagem do servidor ({ id, kind, host, phase: lobby|loading|run|break, track, map, rules, members, results... }).
 */
export class PartyMatch {
  constructor(social) {
    this.social = social;
    this.party = null;
    this.scores = null;           // placar ao vivo do drift: user -> { score, round, live, combo, best }
    this.back = null;             // de onde vim: volta para lá no fim
    this.entered = null;          // disputa para a qual já fui levado (cada início tem o seu prazo de carregamento)
    this.watching = null;         // quem estou assistindo (drift individual)
  }

  get game() { return this.social.game; }
  get me() { return this.game.mp.you; }
  get mine() { return this.party?.members.find(x => x.user === this.me) || null; }
  get isHost() { return !!this.party && this.party.host === this.me; }
  get running() { return !!this.party && this.party.phase !== 'lobby'; }
  /** Estou na sala da disputa (mesmo já terminada). */
  get inTrackRoom() { return this.game.started && this.game.mode === 'party'; }
  /** Disputando agora, na pista. */
  get onTrack() { return this.running && this.inTrackRoom && !!this.mine?.playing && !this.mine.out; }
  get isDrift() { return this.party?.kind === 'drift'; }
  now() { return this.game.mp.serverNow(); }

  /** Carro preso na vaga: esperando os outros, a contagem ou a vez. (Na corrida valendo, quem segura é o RaceSystem.) */
  get hold() {
    if (!this.onTrack) return false;
    const p = this.party;
    if (p.phase === 'loading') return true;
    return p.kind === 'drift' && (!!this.watching || (p.phase === 'run' && this.now() < p.goAt));
  }

  // ------------------------------------------------------------------ servidor
  onParty(p) {
    const old = this.party?.id === p.id ? this.party : null, wasRunning = old && old.phase !== 'lobby';
    this.party = p;
    if (p.phase === 'lobby') {
      this.scores = null;
      if (wasRunning) this.#ended(p);
      else if (!old) this.social.ui.joinedParty();
    } else {
      if (p.phase === 'loading') this.scores = null;
      this.#enter(p);
      if (p.kind === 'drift' && p.phase === 'run' && (!old || old.phase !== 'run' || old.goAt !== p.goAt)) this.#round();
    }
    this.#watch();
  }

  onScores(m) {
    if (this.party?.id === m.id) this.scores = new Map(m.scores.map(s => [s.user, s]));
  }

  onGone(m) {
    const had = !!this.party;
    this.party = null;
    this.scores = null;
    this.#watch();
    this.game.race.countdown(null);
    if (m.message) this.game.iface.toast(m.message);
    this.social.ui.partyGone();
    if (had && this.inTrackRoom) this.goBack();
  }

  forget() {
    this.party = this.scores = this.back = this.entered = null;
    this.#watch();
  }

  // ------------------------------------------------------------------ ida e volta
  /** O anfitrião iniciou: vai para a sala da disputa, no mapa da pista. Uma vez por início (e de novo, se a página reabriu). */
  async #enter(p) {
    const me = this.mine, g = this.game, key = p.id + ':' + p.deadline;
    if (!me?.playing || me.out || this.entered === key) return;
    this.entered = key;
    this.social.ui.closeAll();
    const here = this.inTrackRoom;
    if (!here) this.back = g.whereAmI();
    g.race.panel.close();
    try {
      if (here && g.mp.room?.id === p.room) {
        if (g.paused) g.resume();
        if (g.world.mapId !== p.map) await g.travelTo(p.map, { name: 'Pista da disputa' });
      } else await g.playRoom(p.room, null, { party: true });
    } catch (err) {
      g.iface.loading(false);
      g.iface.toast('Não foi possível entrar na pista: ' + err.message);
      if (this.entered === key) this.social.leaveParty();
      return;
    }
    if (this.entered !== key || !this.running) return;
    if (this.party.kind === 'drift' || this.party.phase === 'loading') this.#place();
    g.mp.social({ t: 'party_loaded' });
    if (this.party.kind === 'drift' && this.party.phase === 'run') this.#round();
    this.#watch();
    this.social.ui.changed();
  }

  /** Põe o carro na vaga do grid da pista. */
  #place() {
    const p = this.party, g = this.game, track = g.race.friendTrack(p.track, p.rules.laps);
    const playing = p.members.filter(x => x.playing);
    const slot = p.rules.solo ? 0 : Math.max(0, playing.findIndex(x => x.user === this.me));
    if (track && g.controller) g.placeCar(track.gridSlot(slot), track.hasY);
  }

  /** Rodada nova de drift: todos largam da mesma linha; no individual, só quem está na vez. */
  #round() {
    if (!this.onTrack || !this.inTrackRoom) return;
    this.scores = null;
    this.game.drift.reset();
    this.#watch();
    if (!this.watching) this.#place();
  }

  /** Drift individual: quem espera assiste a quem está na vez (o carro dele some da pista até a hora). */
  #watch() {
    const p = this.party, g = this.game;
    const solo = this.onTrack && p.kind === 'drift' && p.rules.solo && p.turn && (p.phase === 'run' || p.phase === 'break');
    const watching = solo && p.turn !== this.me ? p.turn : null;
    if (watching === this.watching) return;
    this.watching = watching;
    if (g.vehicle && !g.player.inPassengerSeat) g.vehicle.root.visible = !watching;
  }

  /** Carro que a câmera segue enquanto espero a vez (ou null). */
  get watched() {
    const p = this.watching && this.game.remote.players.get(this.watching);
    return p?.snapshots.length ? p.proxy.state : null;
  }

  #ended(p) {
    const g = this.game;
    g.race.countdown(null);
    if (!this.inTrackRoom) return;
    if (p.results) this.social.ui.showResults();
    else g.iface.toast('A disputa foi encerrada pelo anfitrião.');
  }

  /** Volta para a sala, o treino ou o menu de onde saí. */
  async goBack() {
    const g = this.game, back = this.back || { kind: 'menu' };
    this.back = null;
    this.social.ui.closeAll();
    if (!this.inTrackRoom) return;
    try {
      if (back.kind === 'room') await g.playRoom(back.id, back.password, { at: back.position });
      else if (back.kind === 'solo') await g.playSolo(back.map, back.position);
      else g.exitToMenu();
    } catch (err) {
      g.iface.loading(false);
      g.exitToMenu();
      g.iface.toast('A sessão em que você estava não está mais aberta.');
    }
  }

  /** Sai da disputa e volta para onde estava. */
  leave() {
    const here = this.inTrackRoom;
    this.social.leaveParty();
    if (here && !this.game.mp.connected) this.goBack();      // com conexão, quem confirma é o servidor (party_gone)
  }

  get backLabel() {
    const b = this.back;
    return !b || b.kind === 'menu' ? 'Voltar ao menu' : b.kind === 'solo' ? 'Voltar ao treino' : `Voltar para ${b.id === 'global' ? 'a sala global' : b.name || 'a sessão'}`;
  }

  // ------------------------------------------------------------------ quadro a quadro
  update() {
    if (!this.onTrack || !this.isDrift || this.party.phase !== 'run') return;
    this.game.race.countdown((this.now() - this.party.goAt) / 1000);
  }
}
