import { ClubInterior } from './ClubInterior.js';
import { ClubInteraction } from './ClubInteraction.js';
import { ClubCrowd } from './ClubCrowd.js';
import { SESSION_SEED } from './ClubParking.js';
import { INTERIOR, CLUB_LAYOUT, interiorFloorAt } from './ClubLayout.js';
import { characterLibrary } from '../../characters/CharacterLibrary.js';
import { hourAt } from '../DayCycle.js';
import { LANE } from '../../core/streaming/Errands.js';
import { $ } from '../../utils/Helpers.js';

const PREPARE_DISTANCE = 160;   // m: perto disso o interior é montado e os shaders compilados (sem travar a entrada)
const RELEASE_DISTANCE = 650;   // m: longe disso o interior é liberado da memória
const FADE_MS = 280;
/** Carro "longe de tudo": dentro da boate o carro estacionado na rua não pode colidir com o jogador. */
const FAR_VEHICLE = Object.freeze({ x: 1e7, z: 1e7, h: 0, vx: 0, vz: 0 });

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
const idle = () => new Promise(resolve => (window.requestIdleCallback ? requestIdleCallback(() => resolve(), { timeout: 400 }) : setTimeout(resolve, 30)));

/**
 * Astral Night Club: liga o exterior (extra do mapa da cidade, em ClubExterior) ao interior (cenário
 * próprio, em ClubInterior) e cuida da entrada e da saída.
 *
 * Entrar: guarda posição e orientação do jogador na rua, escurece a tela, troca a cena desenhada
 * pela do interior (o mundo de fora continua carregado e intacto, só não é desenhado), põe o jogador
 * junto à porta interna e clareia. Sair faz o caminho inverso e devolve o jogador exatamente onde
 * estava. Os controles em primeira pessoa são os mesmos do jogo; só o mapa de colisão muda.
 */
export class ClubManager {
  constructor(game) {
    this.game = game;
    this.site = null;              // ClubExterior do mapa atual (Salto de Pirapora e Monte Aurora)
    this.interior = null;          // montado perto da boate, liberado longe dela
    this.interaction = new ClubInteraction();
    this.active = false;           // jogador dentro da boate
    this.busy = false;             // transição (tela escura) em andamento
    this.saved = null;             // posição/orientação na rua ao entrar
    this.preparing = null;
    this.filling = null;           // público sendo criado
    this.epoch = 0;                // muda a cada reset: transições antigas não aplicam nada
    this.sharedSeed = null;
    this.hostId = null;
    this.pendingSnapshot = null;
    this.snapshotTimer = 0;
  }

  /** Cena a desenhar enquanto o jogador está dentro. */
  get scene() { return this.interior?.scene ?? null; }
  /** Mapa de colisão do interior (mesma interface do CityMap para o controle a pé). */
  get collisionMap() { return this.interior?.map ?? null; }
  /** Onde o jogador "está" no mundo enquanto está dentro: a porta da boate (minimapa, GPS, rede). */
  get exteriorFocus() { return this.saved; }
  get farVehicle() { return FAR_VEHICLE; }

  setSharedInfo(info) {
    const seed = Number.isInteger(info?.seed) ? info.seed >>> 0 : null;
    const previousHost = this.hostId;
    if (seed !== this.sharedSeed) {
      this.sharedSeed = seed;
      this.site?.parking.setSeed(seed ?? SESSION_SEED);
      this.interior?.crowd.setSeed(seed);
    }
    this.hostId = info?.host || null;
    this.pendingSnapshot = Array.isArray(info?.agents) ? info.agents : null;
    if (this.interior && this.game.matchRoom) {
      if (this.active && this.hostId === this.game.mp.you && previousHost !== this.hostId) {
        this.interior.crowd.close(true);
        if (this.open) this.interior.crowd.open({ hour: this.hour, arriving: false });
        this.interior.update(0, this.game.player.body);
      }
      this.interior.crowd.setAuthority(this.hostId === this.game.mp.you);
      this.#applyPendingSnapshot();
    }
  }

  applySharedSnapshot(agents) {
    if (!Array.isArray(agents)) return;
    this.pendingSnapshot = agents;
    this.#applyPendingSnapshot();
  }

  #applyPendingSnapshot() {
    if (!this.pendingSnapshot || !this.interior?.crowd.active) return;
    if (this.interior.crowd.applySnapshot(this.pendingSnapshot)) this.pendingSnapshot = null;
  }

  // ------------------------------------------------------------------ mapa
  /** Mapa novo: liga o estacionamento ao cache de modelos dos carros; fora da cidade, libera tudo. */
  setMap(map) {
    this.reset();
    this.site = map?.club || null;
    if (!this.site) return this.#releaseInterior();
    if (this.sharedSeed !== null) this.site.parking.setSeed(this.sharedSeed);
    const vehicles = this.game.vehicles;
    this.site.parking.connect(
      { acquire: id => vehicles.acquireModel(id), release: id => vehicles.releaseModel(id) },
      (x, z, r) => this.#occupied(x, z, r),
    );
    // compila já os materiais do exterior (inclusive os que só aparecem à noite): anoitecer não engasga
    const { renderer, cameraController, scene } = this.game;
    if (!this.game.world.warm) renderer.compile(this.site.root, cameraController.camera, scene).catch(() => {});
  }

  /** Vaga ocupada pelo carro do jogador ou pelo próprio jogador (carros não aparecem sobrepostos). */
  #occupied(x, z, r) {
    const g = this.game, s = g.controller?.state, b = g.player?.body;
    if (s && Math.hypot(s.x - x, s.z - z) < r + 0.9) return true;
    return !!(b && !g.player.inVehicle && !this.active && Math.hypot(b.x - x, b.z - z) < r + 0.4);
  }

  // ------------------------------------------------------------------ por quadro
  update(dt) {
    const g = this.game, onFoot = !g.player.inVehicle && !g.aboard;
    this.#syncOpen();
    if (this.active) {
      const online = g.mp.inRoom;
      const authority = !online || this.hostId === g.mp.you;
      this.interior.crowd.setAuthority(authority);
      this.interior.update(dt, g.player.body);
      this.#applyPendingSnapshot();
      if (online && authority && (this.snapshotTimer -= dt) <= 0) {
        this.snapshotTimer = 0.2;
        g.mp.announceClubSnapshot(this.interior.crowd.snapshot());
      }
    }
    else this.#manageInterior();
    this.interaction.update(onFoot && !this.busy && g.playing && (this.active || !!this.site), this.active, g.player.body);
  }

  /** Boate aberta = noite (ciclo online ou dia/noite escolhido). */
  get open() { return !!this.game.environment.night; }

  /** Hora sincronizada online ou null no modo solo; o tamanho online é estável para todos os clientes. */
  get hour() {
    const g = this.game;
    return g.matchRoom ? hourAt(g.mp.serverNow()) : null;
  }

  /**
   * Acompanha o horário: abre à noite (luzes de festa; com o jogador dentro, as pessoas vão chegando
   * pela porta) e fecha de dia (com o jogador dentro, todos vão embora; fora, somem na hora).
   */
  #syncOpen() {
    const interior = this.interior, open = this.open;
    if (!interior || interior.isOpen === open) return;
    interior.setOpen(open);
    if (open && this.active) interior.crowd.open({ hour: this.hour, arriving: !this.game.matchRoom });
    else if (!open) interior.crowd.close(!this.active);
  }

  /** Botão ENTRAR/SAIR quando o jogador está junto à porta (null fora dela). */
  availableAction() {
    if (this.busy) return null;
    return this.interaction.action(this.game.input.label('acao'));
  }

  /** Câmera em 3ª pessoa dentro da boate: não atravessa paredes nem o teto. */
  constrainCamera(camera) {
    if (!this.active) return;
    const p = this.game.player;
    this.interior.constrainCamera(camera, p.firstPerson.getCameraPosition(p.body));
  }

  #manageInterior() {
    const focus = this.game.focus;
    if (!this.site || !focus) return;
    const d = Math.hypot(focus.x - CLUB_LAYOUT.x, focus.z - CLUB_LAYOUT.z);
    if (!this.interior && !this.preparing && !this.failed && d < PREPARE_DISTANCE) {
      this.#ensureInterior().catch(err => { this.failed = true; console.error('Boate: não foi possível montar o interior.', err); });
    }
    else if (this.interior && d > RELEASE_DISTANCE) this.#releaseInterior();
    else if (this.interior && d < PREPARE_DISTANCE && this.open) this.#fillCrowd(this.interior);
  }

  /** Monta o interior (num momento ocioso) e compila os shaders antes de alguém entrar. */
  #ensureInterior() {
    if (this.interior) return Promise.resolve(this.interior);
    this.preparing ||= (async () => {
      await idle();
      await ClubCrowd.preload();                // modelo do Guto (só perto da boate)
      await idle();
      const clips = this.game.world.errands.run('boate: danças', p => p.run(characterLibrary.extraClipSteps()), LANE.NOW);
      if (this.busy) this.game.world.errands.boost();
      await clips;                              // danças, DJ e bartender (assados uma vez)
      await idle();
      const interior = new ClubInterior(this.game.renderer.renderer, {
        quality: this.game.settings.graphicsQuality, seed: this.sharedSeed,
      });
      interior.setOpen(this.open);
      try {
        await this.#compile(interior);
      } catch (err) {
        console.warn('Boate: shaders do interior serão compilados na entrada.', err);
      }
      this.interior = interior;
      this.game.remote.setClubScene(interior.scene);
      return interior;
    })().finally(() => { this.preparing = null; });
    return this.preparing;
  }

  async #compile(interior) {
    const { world, player } = this.game, root = player.character.root;   // o personagem do jogador também vai para o interior
    const jobs = [world.prepareInterior('boate', interior.scene), root && world.prepareInterior('boate: jogador', interior.scene, root)];
    if (this.busy) world.errands.boost();                     // alguém já está entrando
    await Promise.all(jobs);
  }

  #releaseInterior() {
    if (!this.interior || this.active || this.busy) return;
    this.interior.dispose();
    this.interior = null;
    this.game.remote.setClubScene(null);
    characterLibrary.releaseBody('guto');     // longe da boate: o modelo do Guto sai da memória
  }

  /**
   * À noite, com a boate vazia (interior recém-montado, ou depois de fechar e abrir), põe as pessoas nos lugares. Começa com o
   * jogador ainda na rua, uma pessoa por vez; quem entra antes de acabar espera o resto com a tela escura.
   */
  #fillCrowd(interior) {
    if (this.filling || !this.open || interior.crowd.active) return this.filling || Promise.resolve();
    const { world } = this.game, { crowd } = interior;
    const jobs = [
      world.errands.run('boate: público', async p => {
        await p.run(crowd.openSteps({ hour: this.hour, arriving: false }));
        if (crowd.active) this.#seatCrowd(interior);
      }, LANE.NOW),
      world.prepareInterior('boate: público (GPU)', interior.scene, () => crowd.roots()),
    ];
    if (this.busy) world.errands.boost();                     // alguém já está entrando
    return this.filling = Promise.all(jobs).then(([done]) => {
      if (!done) crowd.dispose(false);                        // interrompido (troca de mapa): recomeça do zero quando for preciso
    }).finally(() => { this.filling = null; });
  }

  #seatCrowd(interior) {
    interior.crowd.setAuthority(!this.game.mp.inRoom || this.hostId === this.game.mp.you);
    interior.update(0, this.game.player.body);
    this.#applyPendingSnapshot();
  }

  // ------------------------------------------------------------------ entrar e sair
  async enter() {
    if (this.busy || this.active || !this.site || this.interaction.zone !== 'enter') return;
    const g = this.game, epoch = this.epoch;
    this.busy = true;
    g.input.releaseAll();
    try {
      const ready = this.#ensureInterior();
      await this.#fade(true);
      g.world.errands.boost();                  // o que ainda faltava preparar termina agora
      const interior = await ready;
      if (epoch !== this.epoch) return;
      await this.#fillCrowd(interior);          // normalmente já estão todos lá
      if (epoch !== this.epoch) return;
      if (this.open && !interior.crowd.active) interior.crowd.open({ hour: this.hour, arriving: false }), this.#seatCrowd(interior);
      const b = g.player.body, fp = g.player.firstPerson, S = INTERIOR.spawn;
      this.saved = { x: b.x, y: b.y ?? 0, z: b.z, h: b.h, yaw: fp.yaw, pitch: fp.pitch, vx: 0, vz: 0 };
      this.active = true;
      Object.assign(b, { x: S.x, z: S.z, y: interiorFloorAt(S.x, S.z), h: S.h, vx: 0, vz: 0, vy: 0, speed: 0, grounded: true });
      fp.reset(S.h);
      g.player.character.standIn(interior.scene, b.x, b.z, b.h, b.y);
      if (g.mp.inRoom) {
        g.remote.setClubScene(interior.scene);
        g.mp.announceMap('club');
        g.remote.setLocalMap('club');
      }
      g.cameraController.reset(S.h);
      this.interaction.reset();
      interior.update(0, b);
      g.hud.message(this.open ? 'Astral Night Club' : 'Astral Night Club · fechado (abre à noite)', 2.5);
    } catch (err) {
      console.error('Boate: não foi possível entrar.', err);
      g.hud.message('Não foi possível entrar na boate', 2.5);
    } finally {
      await nextFrame();
      if (epoch === this.epoch) await this.#fade(false);
      this.busy = false;
    }
  }

  async exit() {
    if (this.busy || !this.active) return;
    const g = this.game, epoch = this.epoch;
    this.busy = true;
    g.input.releaseAll();
    try {
      await this.#fade(true);
      if (epoch !== this.epoch) return;
      this.#restoreExterior();
      if (g.mp.inRoom) {
        g.mp.announceMap(g.world.mapId);
        g.remote.setLocalMap(g.world.mapId);
      }
      g.hud.message(CLUB_LAYOUT.street, 2);
    } finally {
      await nextFrame();
      if (epoch === this.epoch) await this.#fade(false);
      this.busy = false;
    }
  }

  /**
   * Sai na hora, sem transição (fim de partida, reiniciar, troca de mapa): o jogador volta para a
   * calçada da boate e qualquer transição em andamento é descartada.
   */
  reset() {
    this.epoch++;
    if (this.active) this.#restoreExterior();
    this.busy = false;
    this.interaction.reset();
    const el = $('fade');
    if (el) el.style.transition = el.style.opacity = '';
  }

  #restoreExterior() {
    const g = this.game, s = this.saved, b = g.player.body;
    this.active = false;
    if (s) {
      Object.assign(b, { x: s.x, y: s.y, z: s.z, h: s.h, vx: 0, vz: 0, vy: 0, speed: 0, grounded: true });
      g.player.firstPerson.yaw = s.yaw;
      g.player.firstPerson.pitch = s.pitch;
    }
    if (!g.player.inVehicle) g.player.character.standIn(g.scene, b.x, b.z, b.h, b.y);
    g.cameraController.reset(b.h);
    this.saved = null;
    this.interaction.reset();
  }

  /** Tela escura (true) ou clara (false), com transição suave. */
  async #fade(dark) {
    const el = $('fade');
    if (!el) return;
    el.classList.remove('on');
    el.style.transition = `opacity ${FADE_MS}ms ease`;
    el.style.opacity = dark ? '1' : '0';
    await wait(FADE_MS + 30);
    if (!dark) el.style.transition = el.style.opacity = '';
  }
}
