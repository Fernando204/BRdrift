import { coupledPhysics } from '../vehicles/Chassis.js';
import { VEHICLES } from '../vehicles/vehicles.config.js';
import { CollisionSystem } from './CollisionSystem.js';
import { TrailerRig } from '../vehicles/TrailerRig.js';

const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const COUPLE_DISTANCE = 1.6;     // m: pino-rei da carreta até a quinta roda do cavalo
const COUPLE_ANGLE = 0.42;       // rad: o cavalo precisa estar quase alinhado com a carreta
const COUPLE_SPEED = 1.5;        // m/s
const MAX_ARTICULATION = 1.45;   // rad (~83°): além disso a carreta dobra sobre o cavalo ("jackknife") e trava
const SUBSTEP = 1 / 60;
const MAP_LABEL = { salto: 'Salto de Pirapora', praia: 'Enseada do Sol', rodovia: 'Rodovia do Mar', jua: 'Jua', tupi: 'Tupi', maraca: 'Maracá', pitanga: 'Pitanga', aurora: 'Monte Aurora', itavera: 'Itaverá' };
const _body = { x: 0, z: 0, vx: 0, vz: 0, r: 0, groundY: 0 };   // ponto de colisão da carreta (com a altura dela)
const _box = { x: 0, z: 0, h: 0, vx: 0, vz: 0, r: 0 };
const STATIC = { mass: 1e9, yawInertia: 1e9 };

/**
 * Semirreboque do caminhão: uma entidade separada do cavalo mecânico (config.trailer em vehicles.config.js), que pode ser
 * engatada e desengatada.
 *
 * Engatada, a carreta é articulada no pino-rei (a quinta roda do cavalo) e segue as leis de um semirreboque de
 * verdade: o pino-rei anda com o cavalo e a carreta gira em torno dele, sem derrapar nos eixos traseiros (pneus
 * que só rolam), então a velocidade do pino-rei perpendicular à carreta, dividida pela distância dele até o eixo
 * (axleDistance), é a velocidade de giro da carreta. Isso dá de graça o que importa: as rodas de trás cortam
 * caminho nas curvas (off-tracking), na ré a carreta vai para o lado oposto do volante e, se o ângulo passa do limite,
 * ela "dobra" sobre o cavalo (jackknife). A massa e o freio da carreta entram na física do cavalo (coupledPhysics).
 * Desengatada, fica parada onde estava, apoiada nas pernas.
 */
export class TrailerSystem {
  constructor(game) {
    this.game = game;
    this.cfg = null;                 // config.trailer do carro em uso (ou null: o carro não tem carreta)
    this.coupled = false;
    this.state = { x: 0, z: 0, h: 0, groundY: 0, speed: 0 };   // pino-rei (x, z), rumo da carreta
    this.root = null;
    this.rig = null;
    this.wheels = [];
    this.legs = null;
    this.token = 0;
    this.carId = null;
    this.map = null;                 // mapa em que ela está desengatada (null: engatada)
    this.saved = null;               // onde ficou parada { map, x, z, h } (da conta; null: engatada)
    this.marker = [];                // marcador no mapa (minimapa e GPS) enquanto parada
    this.markerKey = '';
  }

  /** A carreta está no mapa em que o jogador está (engatada, ela vai junto). */
  get here() { return this.coupled || !this.map || this.map === this.game.world?.mapId; }

  /** Conta nova (login/logout): onde a carreta ficou da última vez. */
  load(saved) {
    this.saved = saved && !saved.coupled ? { map: saved.map, x: saved.x, z: saved.z, h: saved.h } : null;
  }

  get active() { return !!this.cfg; }
  get ctrl() { return this.game.controller; }

  /** Carro novo em uso: se tiver carreta, ela aparece engatada atrás dele. */
  async setup(carId) {
    const cfg = VEHICLES[carId]?.trailer || null;
    if (cfg === this.cfg && this.root) return this.respawn(true);
    this.remove();
    this.cfg = cfg;
    this.carId = carId;
    if (!cfg) return;
    const token = ++this.token;
    try {
      const gltf = await this.game.vehicles.assets.loadGLTF(cfg.model);
      if (token !== this.token) return;
      this.#build(gltf);
    } catch (err) {
      console.warn('Carreta não carregou:', err);
      return;
    }
    this.respawn(true);
  }

  remove() {
    this.token++;
    this.rig?.dispose();
    this.rig = null;
    this.markerKey = '';
    this.marker = [];
    if (this.game.remote) this.game.remote.ownPoints = [];
    this.root = null;
    this.wheels = [];
    this.legs = null;
    const ctrl = this.ctrl;
    if (ctrl && this.cfg) ctrl.physics = ctrl.chassis.physics;
    this.cfg = null;
    this.coupled = false;
  }

  #build(gltf) {
    const rig = new TrailerRig(gltf, this.cfg);
    this.rig = rig;
    this.wheels = rig.wheels;
    this.legs = rig.legs;
    this.root = rig.root;
    this.game.scene.add(rig.root);
  }

  /**
   * Largada de uma partida nova: a carreta volta para onde ficou parada (se ficou desengatada) ou engata no cavalo.
   * keep = false (reiniciar, "voltar à rua"): engata de novo.
   */
  respawn(keep) {
    if (!this.cfg || !this.ctrl) return;
    if (!keep || !this.saved) return this.recouple();
    const s = this.saved, m = this.game.world?.map;
    this.state.x = s.x;
    this.state.z = s.z;
    this.state.h = s.h;
    this.state.speed = 0;
    this.state.groundY = s.map === this.game.world?.mapId ? (m?.surfaceHeight?.(s.x, s.z) ?? 0) : 0;
    this.map = s.map;
    this.#setCoupled(false);
    this.#syncVisual(0);
    if (!this.here) this.game.hud.message(`Sua carreta está em ${MAP_LABEL[this.map] || this.map}`, 3.5);
  }

  /** Atravessou um túnel: engatada, a carreta vai junto; parada, fica onde estava. */
  onMapChanged() {
    if (this.coupled) this.recouple(false);
    else if (!this.here && this.cfg) this.game.hud.message(`Sua carreta ficou em ${MAP_LABEL[this.map] || this.map}`, 3.5);
  }

  /** Carreta engatada logo atrás do cavalo, alinhada com ele (largada, "voltar à rua", teleporte). */
  recouple(persist = true) {
    const ctrl = this.ctrl;
    if (!this.cfg || !ctrl) return;
    if (persist && this.saved) { this.saved = null; this.#persist(true); }
    this.map = null;
    const K = ctrl.state;
    this.state.h = K.h;
    this.#setCoupled(true);
    this.#followHitch(K);
    this.state.groundY = K.groundY || 0;
    this.#syncVisual(0);
  }

  #setCoupled(on) {
    this.coupled = on;
    this.refreshPhysics();
    if (this.legs) this.legs.visible = !on;
  }

  /**
   * Física do cavalo: a do chassi efetivo (motor trocado, freios...) e, engatada, a do conjunto com a carreta.
   * Chamado também depois de mudar a tunagem na oficina (ela troca a física do controlador).
   */
  refreshPhysics() {
    const ctrl = this.ctrl;
    if (!ctrl || !this.cfg) return;
    ctrl.physics = this.coupled ? coupledPhysics(VEHICLES[this.carId], ctrl.chassis) : ctrl.chassis.physics;
  }

  /** Quinta roda do cavalo no mundo. */
  #hitch(K, out = {}) {
    const lz = this.cfg.hitch[2], sh = Math.sin(K.h), ch = Math.cos(K.h);
    out.x = K.x + sh * lz;
    out.z = K.z + ch * lz;
    // velocidade do ponto: a do cavalo mais a do giro em torno do centro de gravidade
    out.vx = K.vx + K.r * ch * lz;
    out.vz = K.vz - K.r * sh * lz;
    return out;
  }

  #followHitch(K) {
    const p = this.#hitch(K);
    this.state.x = p.x;
    this.state.z = p.z;
  }

  // ------------------------------------------------------------------ engatar e desengatar
  /** [id, texto] da ação que a carreta oferece agora para quem está dirigindo, ou null. */
  action() {
    const ctrl = this.ctrl, g = this.game;
    if (!this.cfg || !this.root || !ctrl || !g.player.inVehicle || g.garages.stored || !this.here) return null;
    if (ctrl.speedMs > COUPLE_SPEED) return null;
    if (this.coupled) return ['carreta', 'DESENGATAR CARRETA'];
    const p = this.#hitch(ctrl.state), d = Math.hypot(p.x - this.state.x, p.z - this.state.z);
    if (d > COUPLE_DISTANCE) return null;
    return Math.abs(angleDiff(ctrl.state.h, this.state.h)) < COUPLE_ANGLE
      ? ['carreta', 'ENGATAR CARRETA'] : ['', 'Alinhe o cavalo com a carreta'];
  }

  toggle() {
    const a = this.action();
    if (!a || !a[0]) return;
    const g = this.game, ctrl = this.ctrl;
    if (this.coupled) {
      this.#setCoupled(false);
      this.map = g.world.mapId;
      this.saved = { map: this.map, x: this.state.x, z: this.state.z, h: this.state.h };
      this.#persist(false);
      this.state.groundY = ctrl.state.groundY || 0;
      g.hud.message('Carreta desengatada: avance para soltar o pino-rei', 3);
    } else {
      this.#setCoupled(true);
      this.#followHitch(ctrl.state);
      this.map = null;
      this.saved = null;
      this.#persist(true);
      g.hud.message('Carreta engatada', 2);
    }
    this.#syncVisual(0);
  }

  /** Guarda na conta onde a carreta está (ao engatar e desengatar; ao entrar de novo ela volta ao mesmo lugar). */
  #persist(coupled) {
    const g = this.game, st = this.state, saved = this.saved;
    if (!g.session.loggedIn || !g.api.available) return;
    const body = { map: saved?.map || g.world.mapId, x: saved?.x ?? st.x, z: saved?.z ?? st.z, h: saved?.h ?? st.h, coupled };
    if (g.session.profile) g.session.profile.trailer = { ...body, savedAt: new Date().toISOString() };
    g.api.saveTrailer(body).catch(() => {});
  }

  /** Marcador da carreta parada no mapa (só para o dono, só no mapa em que ela está). */
  #updateMarker() {
    const st = this.state, show = !!this.root && !this.coupled && this.here && this.root.visible;
    const key = show ? `${st.x}|${st.z}|${st.h}` : '';
    if (key === this.markerKey) return;
    this.markerKey = key;
    this.marker = show ? [{ x: st.x + Math.sin(st.h) * -6.4, z: st.z + Math.cos(st.h) * -6.4, h: st.h, shape: 'trailer', color: '#ffb020', label: 'Sua carreta', big: true }] : [];
    if (this.game.remote) this.game.remote.ownPoints = this.marker;
  }

  // ------------------------------------------------------------------ por quadro
  update(dt) {
    const ctrl = this.ctrl, root = this.root;
    if (!this.cfg || !root || !ctrl) return;
    const g = this.game, K = ctrl.state;
    root.visible = this.here && !(g.garages.active || g.garages.stored || g.gym?.active || g.club.active || g.residence.active || g.workshop.active || g.aboard);
    this.#updateMarker();
    if (!root.visible) return;
    if (this.coupled) this.#stepCoupled(K, dt);
    else this.#collideParked(K, ctrl);
    this.#syncVisual(dt);
  }

  #stepCoupled(K, dt) {
    const cfg = this.cfg, st = this.state, map = this.game.world.map;
    const hitch = this.#hitch(K, _body);
    for (let t = 0; t < dt; t += SUBSTEP) {
      const step = Math.min(SUBSTEP, dt - t);
      // componente da velocidade do pino-rei perpendicular à carreta: é ela que faz a carreta girar
      const lateral = hitch.vx * Math.cos(st.h) - hitch.vz * Math.sin(st.h);
      st.h += lateral / cfg.axleDistance * step;
    }
    this.#followHitch(K);
    st.groundY = K.groundY || 0;
    // jackknife: a carreta não passa do ângulo máximo com o cavalo (e leva o cavalo a perder velocidade)
    const a = angleDiff(st.h, K.h);
    if (Math.abs(a) > MAX_ARTICULATION) {
      st.h = K.h + Math.sign(a) * MAX_ARTICULATION;
      K.vx *= 0.985; K.vz *= 0.985;
    }
    st.speed = hitch.vx * Math.sin(st.h) + hitch.vz * Math.cos(st.h);
    // a carreta também bate nas construções (em vários pontos, na altura em que está: num viaduto, as muretas dele e não as
    // de baixo): quem recua é o conjunto, pelo cavalo
    if (map?.collideBody) {
      const sh = Math.sin(st.h), ch = Math.cos(st.h);
      for (const dz of cfg.collisionPoints) {
        const px = st.x + sh * dz, pz = st.z + ch * dz;
        _body.x = px; _body.z = pz; _body.vx = K.vx; _body.vz = K.vz; _body.r = K.r; _body.groundY = st.groundY;
        map.collideBody(_body);
        const dx = _body.x - px, dzz = _body.z - pz;
        if (dx || dzz) { K.x += dx; K.z += dzz; K.vx = _body.vx; K.vz = _body.vz; this.#followHitch(K); }
      }
    }
  }

  /** Carreta parada: o cavalo não a atravessa (a ponta da frente, sobre a quinta roda, fica livre para engatar). */
  #collideParked(K, ctrl) {
    const cfg = this.cfg, st = this.state, c = cfg.parkedBox.z, sh = Math.sin(st.h), ch = Math.cos(st.h);
    _box.x = st.x + sh * c; _box.z = st.z + ch * c; _box.h = st.h; _box.vx = _box.vz = _box.r = 0;
    const own = this.game.vehicles.config.bodyHalfSize;
    const contact = CollisionSystem.vehicleVsVehicle(K, own, _box, cfg.parkedBox.half);
    if (contact) CollisionSystem.resolveVehicleContact(K, ctrl.physics, _box, STATIC, contact);
  }

  #syncVisual(dt) {
    const rig = this.rig;
    if (!rig) return;
    const st = this.state, ctrl = this.ctrl, T = this.game.world?.map?.terrain;
    let pitch = 0, roll = 0;
    if (T?.active) {
      // relevo: do pino-rei (na altura do cavalo) ao eixo de trás, no terreno; de lado, o terreno sob o eixo
      const L = this.cfg.axleDistance, sh = Math.sin(st.h), ch = Math.cos(st.h), ax = st.x - sh * L, az = st.z - ch * L;
      const rear = this.game.world.map.surfaceHeight(ax, az, st.groundY), W = 1.1;
      pitch = Math.asin(Math.max(-0.5, Math.min(0.5, (rear - st.groundY) / L)));
      roll = Math.atan2(T.heightAt(ax + ch * W, az - sh * W, st.groundY) - T.heightAt(ax - ch * W, az + sh * W, st.groundY), 2 * W);
    }
    rig.place(st.x, st.groundY, st.z, st.h, pitch, roll);
    const tractor = this.game.vehicle;
    if (tractor?.config.trailer) rig.syncWheels(tractor.wheelsMounted, tractor.wheelColor);   // a carreta usa as rodas do caminhão
    if (this.coupled && dt) rig.roll(st.speed * dt);
    if (ctrl) rig.light({ brake: !!ctrl.state.brake, lights: ctrl.activeLights, reverse: ctrl.engineOn && !!ctrl.state.reverse, left: ctrl.indicatorLeftOn, right: ctrl.indicatorRightOn });
  }
}
