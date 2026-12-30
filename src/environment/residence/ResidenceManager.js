import { ResidenceInteraction } from './ResidenceInteraction.js';
import { RESIDENCE_LAYOUT as L } from './ResidenceLayout.js';
import { STAIRS_SPAWN, APARTMENT_SPAWN, APT4_DOOR_OUTSIDE } from './ResidenceInteriorLayout.js';
import { CameraMode } from '../../core/Camera.js';
import { $ } from '../../utils/Helpers.js';

const PREPARE_DISTANCE = 120;   // m: perto disso a escadaria é montada e compilada (sem travar a entrada)
const RELEASE_DISTANCE = 600;   // m: longe disso os interiores são liberados da memória
const FADE_MS = 280;
/** Carro "longe de tudo": nos interiores o carro estacionado na rua não colide com o jogador. */
const FAR_VEHICLE = Object.freeze({ x: 1e7, z: 1e7, h: 0, vx: 0, vz: 0 });

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
const idle = () => new Promise(resolve => (window.requestIdleCallback ? requestIdleCallback(() => resolve(), { timeout: 400 }) : setTimeout(resolve, 30)));

/**
 * Residência do protagonista: liga o exterior (extra do mapa da cidade, em ResidenceExterior) aos
 * interiores, que são cenários próprios carregados sob demanda (mesmo esquema da boate):
 *
 *   rua/garagem ──ENTRAR (porta de alumínio)──▶ escadaria (ResidenceStairwell)
 *   escadaria ──ENTRAR (porta do apto 4)──▶ apartamento 4 (PlayerApartment4)
 *
 * A escadaria é montada quando o jogador chega perto do prédio (em momentos ociosos, com os shaders
 * compilados antes); o apartamento, quando ele entra no prédio. Longe dali, os dois são liberados. Cada
 * passagem escurece a tela, guarda posição e orientação de onde se estava, troca a cena desenhada e o
 * mapa de colisão do controle a pé, e clareia; voltar devolve o jogador exatamente onde estava (na
 * garagem, ou no patamar diante da porta do apartamento). Dentro, a câmera fica em primeira pessoa.
 * Também anima os portões e passa ao exterior o tamanho do carro (colisão na garagem).
 */
export class ResidenceManager {
  constructor(game) {
    this.game = game;
    this.site = null;              // ResidenceExterior do mapa atual (Salto de Pirapora e Monte Aurora)
    this.stairwell = null;         // escadaria (áreas comuns)
    this.apartment = null;         // apartamento 4
    this.interaction = new ResidenceInteraction();
    this.place = 'street';         // 'street' | 'stairs' | 'apartment'
    this.busy = false;             // transição (tela escura) em andamento
    this.savedStreet = null;       // na garagem, ao entrar no prédio
    this.savedStairs = null;       // no patamar, ao entrar no apartamento
    this.savedCameraMode = null;
    this.preparing = null;
    this.preparingApartment = null;
    this.failed = false;
    this.epoch = 0;                // muda a cada reset: transições antigas não aplicam nada
  }

  get active() { return this.place !== 'street'; }
  get interior() { return this.place === 'stairs' ? this.stairwell : this.place === 'apartment' ? this.apartment : null; }
  /** Cena a desenhar enquanto o jogador está dentro. */
  get scene() { return this.interior?.scene ?? null; }
  /** Mapa de colisão do interior (mesma interface do CityMap para o controle a pé). */
  get collisionMap() { return this.interior?.map ?? null; }
  /** Onde o jogador "está" no mundo enquanto está dentro: a porta da garagem (minimapa, GPS, rede). */
  get exteriorFocus() { return this.savedStreet; }
  get farVehicle() { return FAR_VEHICLE; }

  // ------------------------------------------------------------------ mapa
  setMap(map) {
    this.reset();
    this.site = map?.residence || null;
    if (!this.site) return this.#release();
    const { renderer, cameraController, scene } = this.game;
    if (!this.game.world.warm) renderer.compile(this.site.root, cameraController.camera, scene).catch(() => {});
  }

  // ------------------------------------------------------------------ por quadro
  update(dt) {
    const g = this.game, site = this.site;
    if (site) {
      const half = g.vehicles.config?.bodyHalfSize;
      if (half) site.carHalf = half;
      site.tick(dt);
    }
    const interior = this.interior;
    if (interior) {
      interior.setNight(!!g.environment.night);
      interior.update(dt, g.player.body);
    } else this.#manage();
    if (this.place === 'stairs' && !this.apartment && !this.preparingApartment && !this.failed) {
      this.#ensureApartment().catch(err => { this.failed = true; console.error('Residência: não foi possível montar o apartamento.', err); });
    }
    const onFoot = !g.player.inVehicle && !g.player.inPassengerSeat && !g.aboard;
    this.interaction.update({
      available: g.playing && !this.busy && !!site, place: this.place, onFoot, inVehicle: g.player.inVehicle,
      body: g.player.body, car: g.controller?.state, speed: g.controller?.speedMs ?? 0,
    });
  }

  /** Botão ENTRAR/SAIR/ABRIR PORTÃO conforme onde o jogador está (null fora das zonas). */
  availableAction() {
    if (this.busy) return null;
    return this.interaction.action(this.game.input.label('acao'), this.site);
  }

  get gateAction() {
    return this.interaction.isGate;
  }

  run(id) {
    const site = this.site;
    if (id === 'residencia-portao' && site) {
      site.setGate('car', !site.gateOpen('car'));
      this.game.hud.message(site.gateOpen('car') ? 'Abrindo o portão' : 'Fechando o portão', 1.2);
    } else if (id === 'residencia-portao-social' && site) site.setGate('walk', !site.gateOpen('walk'));
    else if (id === 'residencia-entrar') this.enterBuilding();
    else if (id === 'residencia-sair') this.exitBuilding();
    else if (id === 'residencia-apto-entrar') this.enterApartment();
    else if (id === 'residencia-apto-sair') this.exitApartment();
  }

  /** Câmera: dentro, não atravessa paredes nem teto; na garagem, não sobe acima da laje. */
  constrainCamera(camera) {
    const p = this.game.player;
    if (this.interior) this.interior.constrainCamera(camera, p.firstPerson.getCameraPosition(p.body));
    else this.site?.constrainCamera(camera);
  }

  #manage() {
    const focus = this.game.focus;
    if (!this.site || !focus) return;
    const d = Math.hypot(focus.x - L.x, focus.z - L.z);
    if (!this.stairwell && !this.preparing && !this.failed && d < PREPARE_DISTANCE) {
      this.#ensureStairwell().catch(err => { this.failed = true; console.error('Residência: não foi possível montar a escadaria.', err); });
    } else if (d > RELEASE_DISTANCE) this.#release();
  }

  /** Monta a escadaria (num momento ocioso) e compila os shaders antes de alguém entrar. */
  #ensureStairwell() {
    if (this.stairwell) return Promise.resolve(this.stairwell);
    this.preparing ||= (async () => {
      const { ResidenceStairwell } = await import('./ResidenceStairwell.js');
      await idle();
      const stairs = new ResidenceStairwell(this.game.renderer.renderer);
      await this.#compile(stairs);
      this.stairwell = stairs;
      return stairs;
    })().finally(() => { this.preparing = null; });
    return this.preparing;
  }

  #ensureApartment() {
    if (this.apartment) return Promise.resolve(this.apartment);
    this.preparingApartment ||= (async () => {
      const { PlayerApartment4 } = await import('./PlayerApartment4.js');
      await idle();
      const apartment = new PlayerApartment4(this.game.renderer.renderer);
      await this.#compile(apartment);
      this.apartment = apartment;
      return apartment;
    })().finally(() => { this.preparingApartment = null; });
    return this.preparingApartment;
  }

  async #compile(interior) {
    const { world, player } = this.game, root = player.character.root;   // o personagem também vai para o interior
    const jobs = [world.prepareInterior('prédio', interior.scene), root && world.prepareInterior('prédio: jogador', interior.scene, root)];
    if (this.busy) world.errands.boost();                     // alguém já está entrando
    await Promise.all(jobs);
  }

  #release() {
    if (this.active || this.busy) return;
    this.stairwell?.dispose();
    this.apartment?.dispose();
    this.stairwell = this.apartment = null;
  }

  // ------------------------------------------------------------------ entrar e sair
  /** Garagem → escadaria (porta de alumínio). */
  async enterBuilding() {
    if (this.busy || this.place !== 'street' || this.interaction.zone !== 'enter') return;
    await this.#transition(async () => {
      const stairs = await this.#ensureStairwell();
      const g = this.game, b = g.player.body, fp = g.player.firstPerson, S = STAIRS_SPAWN;
      this.savedStreet = { x: b.x, y: b.y ?? 0, z: b.z, h: b.h, yaw: fp.yaw, pitch: fp.pitch, vx: 0, vz: 0 };
      this.savedCameraMode = g.cameraController.mode;
      this.place = 'stairs';
      this.#placeIn(stairs, S.x, S.y, S.z, S.h, S.h, 0);
      g.cameraController.mode = CameraMode.COCKPIT;   // dentro do prédio: primeira pessoa
      g.hud.message('Hall do prédio', 1.8);
    }, 'Não foi possível entrar no prédio');
  }

  /** Escadaria → garagem: volta exatamente para onde estava, com a mesma orientação. */
  async exitBuilding() {
    if (this.busy || this.place !== 'stairs') return;
    await this.#transition(() => {
      this.#restoreStreet();
      this.game.hud.message(L.street, 2);
    });
  }

  /** Patamar do 2º andar → apartamento 4. */
  async enterApartment() {
    if (this.busy || this.place !== 'stairs' || this.interaction.zone !== 'apt-enter') return;
    await this.#transition(async () => {
      const apartment = await this.#ensureApartment();
      const g = this.game, b = g.player.body, fp = g.player.firstPerson, S = APARTMENT_SPAWN;
      this.savedStairs = { x: b.x, y: b.y ?? 0, z: b.z, h: b.h, yaw: fp.yaw, pitch: fp.pitch };
      this.place = 'apartment';
      this.#placeIn(apartment, S.x, S.y, S.z, S.h, S.h, 0);
      g.hud.message('Apartamento 4 · casa', 2.2);
    }, 'Não foi possível entrar no apartamento');
  }

  /** Apartamento → patamar, diante da porta, com a posição e a orientação de antes. */
  async exitApartment() {
    if (this.busy || this.place !== 'apartment') return;
    await this.#transition(() => {
      const s = this.savedStairs || { ...APT4_DOOR_OUTSIDE, yaw: APT4_DOOR_OUTSIDE.h, pitch: 0 };
      this.place = 'stairs';
      this.#placeIn(this.stairwell, s.x, s.y, s.z, s.h, s.yaw, s.pitch);
      this.savedStairs = null;
      this.game.hud.message('2º andar', 1.5);
    });
  }

  /** Tela escura, troca e tela clara; uma transição antiga (depois de um reset) não aplica nada. */
  async #transition(swap, failMessage = null) {
    const g = this.game, epoch = this.epoch;
    this.busy = true;
    g.input.releaseAll();
    try {
      await this.#fade(true);
      if (epoch !== this.epoch) return;
      g.world.errands.boost();              // o que ainda faltava preparar termina agora
      await swap();
      this.interaction.reset();
    } catch (err) {
      console.error('Residência:', err);
      if (failMessage) g.hud.message(failMessage, 2.5);
    } finally {
      await nextFrame();
      if (epoch === this.epoch) await this.#fade(false);
      this.busy = false;
    }
  }

  /** Põe o jogador (corpo, personagem, mira e câmera) num interior. */
  #placeIn(interior, x, y, z, h, yaw, pitch) {
    const g = this.game, b = g.player.body, fp = g.player.firstPerson;
    Object.assign(b, { x, y, z, h, vx: 0, vz: 0, vy: 0, speed: 0, grounded: true });
    interior.setPlayer?.(b);
    fp.reset(yaw);
    fp.pitch = pitch;
    g.player.character.standIn(interior.scene, x, z, h, y);
    g.cameraController.reset(yaw);
    interior.setNight(!!g.environment.night);
    interior.update(0, b);
  }

  /**
   * Sai na hora, sem transição (fim de partida, reiniciar, troca de mapa): o jogador volta para a
   * garagem, diante da porta de alumínio, e qualquer transição em andamento é descartada.
   */
  reset() {
    this.epoch++;
    if (this.active) this.#restoreStreet();
    this.busy = false;
    this.interaction.reset();
    const el = $('fade');
    if (el) el.style.transition = el.style.opacity = '';
  }

  #restoreStreet() {
    const g = this.game, s = this.savedStreet, b = g.player.body;
    this.place = 'street';
    if (s) {
      Object.assign(b, { x: s.x, y: s.y, z: s.z, h: s.h, vx: 0, vz: 0, vy: 0, speed: 0, grounded: true });
      g.player.firstPerson.yaw = s.yaw;
      g.player.firstPerson.pitch = s.pitch;
    }
    if (!g.player.inVehicle) g.player.character.standIn(g.scene, b.x, b.z, b.h, b.y);
    if (this.savedCameraMode !== null) g.cameraController.mode = this.savedCameraMode;
    g.cameraController.reset(s ? s.yaw : b.h);
    this.savedStreet = this.savedStairs = this.savedCameraMode = null;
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
