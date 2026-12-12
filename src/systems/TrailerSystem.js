import { Group, Mesh, BoxGeometry, MeshStandardMaterial } from 'three';
import { VEHICLES } from '../vehicles/vehicles.config.js';
import { CollisionSystem } from './CollisionSystem.js';
import { RENDER_LAYERS } from '../utils/Constants.js';

const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const COUPLE_DISTANCE = 1.6;     // m: pino-rei da carreta até a quinta roda do cavalo
const COUPLE_ANGLE = 0.42;       // rad: o cavalo precisa estar quase alinhado com a carreta
const COUPLE_SPEED = 1.5;        // m/s
const MAX_ARTICULATION = 1.45;   // rad (~83°): além disso a carreta dobra sobre o cavalo ("jackknife") e trava
const SUBSTEP = 1 / 60;
const _body = { x: 0, z: 0, vx: 0, vz: 0, r: 0 };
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
    this.wheels = [];
    this.legs = null;
    this.spin = 0;
    this.token = 0;
    this.carId = null;
  }

  get active() { return !!this.cfg; }
  get ctrl() { return this.game.controller; }

  /** Carro novo em uso: se tiver carreta, ela aparece engatada atrás dele. */
  async setup(carId) {
    const cfg = VEHICLES[carId]?.trailer || null;
    if (cfg === this.cfg && this.root) return this.recouple();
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
    this.recouple();
  }

  remove() {
    this.token++;
    if (this.root) {
      this.root.traverse(o => { if (o.isMesh && o.userData.own) { o.geometry.dispose(); o.material.dispose(); } });
      this.root.removeFromParent();
    }
    this.root = null;
    this.wheels = [];
    this.legs = null;
    const ctrl = this.ctrl;
    if (ctrl && this.cfg) ctrl.physics = VEHICLES[this.carId].physics;
    this.cfg = null;
    this.coupled = false;
  }

  #build(gltf) {
    const cfg = this.cfg, root = new Group(), model = gltf.scene.clone(true);
    root.add(model);
    this.wheels = cfg.wheels.map(name => model.getObjectByName(name)).filter(Boolean);
    // pernas de apoio (só aparecem com a carreta desengatada): sob a ponta da carreta, atrás do pino-rei
    const legs = new Group(), mat = new MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.7, metalness: 0.4 });
    for (const x of [-0.9, 0.9]) {
      const leg = new Mesh(new BoxGeometry(0.16, cfg.legHeight, 0.16), mat);
      leg.position.set(x, cfg.legHeight / 2, cfg.legZ);
      leg.userData.own = true;
      legs.add(leg);
      const foot = new Mesh(new BoxGeometry(0.5, 0.08, 0.5), mat);
      foot.position.set(x, 0.04, cfg.legZ);
      foot.userData.own = true;
      legs.add(foot);
    }
    root.add(legs);
    this.legs = legs;
    root.traverse(o => {
      o.layers.set(RENDER_LAYERS.VEHICLE);
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    this.root = root;
    this.game.scene.add(root);
  }

  /** Carreta engatada logo atrás do cavalo, alinhada com ele (largada, "voltar à rua", teleporte). */
  recouple() {
    const ctrl = this.ctrl;
    if (!this.cfg || !ctrl) return;
    const K = ctrl.state;
    this.state.h = K.h;
    this.#setCoupled(true);
    this.#followHitch(K);
    this.state.groundY = K.groundY || 0;
    this.#syncVisual(0);
  }

  #setCoupled(on) {
    this.coupled = on;
    const ctrl = this.ctrl, base = VEHICLES[this.carId].physics;
    if (ctrl) ctrl.physics = on ? { ...base, ...this.cfg.coupledPhysics } : base;
    if (this.legs) this.legs.visible = !on;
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
    if (!this.cfg || !this.root || !ctrl || !g.player.inVehicle || g.garages.stored) return null;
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
      this.state.groundY = ctrl.state.groundY || 0;
      g.hud.message('Carreta desengatada: avance para soltar o pino-rei', 3);
    } else {
      this.#setCoupled(true);
      this.#followHitch(ctrl.state);
      g.hud.message('Carreta engatada', 2);
    }
    this.#syncVisual(0);
  }

  // ------------------------------------------------------------------ por quadro
  update(dt) {
    const ctrl = this.ctrl, root = this.root;
    if (!this.cfg || !root || !ctrl) return;
    const g = this.game, K = ctrl.state;
    root.visible = !(g.garages.active || g.garages.stored || g.club.active || g.residence.active || g.workshop.active || g.boating.active);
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
    // a carreta também bate nas construções (em vários pontos): quem recua é o conjunto, pelo cavalo
    if (map?.collideBody) {
      const sh = Math.sin(st.h), ch = Math.cos(st.h);
      for (const dz of cfg.collisionPoints) {
        const px = st.x + sh * dz, pz = st.z + ch * dz;
        _body.x = px; _body.z = pz; _body.vx = K.vx; _body.vz = K.vz; _body.r = K.r;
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
    const root = this.root;
    if (!root) return;
    const st = this.state;
    root.position.set(st.x, st.groundY, st.z);
    root.rotation.y = st.h;
    if (this.coupled && dt) {
      this.spin += st.speed * dt / this.cfg.wheelRadius;
      for (const w of this.wheels) w.rotation.x = this.spin;
    }
    root.updateMatrixWorld(true);
  }
}
