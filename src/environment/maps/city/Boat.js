import { Group, Mesh, BoxGeometry, CylinderGeometry, PlaneGeometry, MeshStandardMaterial, DoubleSide, Vector3, Color } from 'three';

/**
 * Barco da praia, com a física do jogo de pesca "Maré Mansa", no mar da Enseada do Sol:
 *  - empuxo do motor, arrasto da água e a quilha, que segura o deslize de lado;
 *  - as ondas empurram o barco ladeira abaixo e ele sobe, arfa e balança nelas (molas);
 *  - bate e desliza na areia rasa, no pier e nos costões.
 * O modelo é a lancha (assets/models/boats/speedboat.glb, CC0 de tevy.dev, preparada por
 * tools/import_boat.mjs): hélices giram com o motor, os motores de popa e o volante viram com o
 * leme, a proa sobe quando ela plana e as luzes de navegação acendem à noite. Se o modelo não
 * carregar, entra o barquinho de pesca do Maré Mansa (feito de caixas).
 * Fica atracada ao lado da ponta do pier. Sem ninguém pilotando, boia parada (e, perto do lugar
 * de atracar, volta devagar para ele, com a corda amarrada).
 *
 * Rumo como o do carro: frente = (sin h, cos h); a proa do modelo aponta para +z.
 */
const SPRING = { heave: 38, heaveDamp: 8, pitch: 28, pitchDamp: 6, roll: 26, rollDamp: 5 };
const MIN_DEPTH = 3;                      // m de água sob a quilha (antes disso, encalha na areia)

/**
 * Medidas e motor de cada barco. hullR/hullOffset: colisão em dois círculos (proa e popa);
 * helm: onde o piloto fica de pé (coordenadas do modelo); ride: altura do modelo sobre a água.
 */
export const BOAT_KINDS = {
  speedboat: { length: 8.8, beam: 2.6, hullR: 1.45, hullOffset: 2.7, thrust: 11, reverse: 4, helm: [-0.58, 0.18, -0.62], bow: [0, 0.95, 4.1], ride: -0.08, planing: true },
  fishing: { length: 7, beam: 2.2, hullR: 1.35, hullOffset: 1.9, thrust: 7.5, reverse: 3.2, helm: [0.35, 0.55, -1.9], bow: [0, 0.75, 2.6], ride: 0.05, planing: false },
};

export class Boat {
  /** @param gltf modelo da lancha (ou null: barquinho de pesca) */
  constructor(coast, mooring, gltf = null) {
    this.coast = coast;
    this.kind = gltf ? BOAT_KINDS.speedboat : BOAT_KINDS.fishing;
    this.mooring = mooring;               // { x, z, h, rope: [ponto do pier] }
    this.state = { x: mooring.x, z: mooring.z, h: mooring.h, vx: 0, vz: 0, vf: 0, av: 0, y: 0.12, vy: 0, p: 0, pv: 0, r: 0, rv: 0 };
    this.piloted = false;
    this.throttle = 0;
    this.rudder = 0;
    this.remoteThrottle = 0;
    this.remoteRudder = 0;
    this.root = new Group();
    this.model = new Group();
    this.model.rotation.order = 'YXZ';
    if (gltf) this.#useModel(gltf.scene);
    else this.#buildFishingBoat();
    this.root.add(this.model);
    // corda da proa até a estaca do pier (aparece com o barco atracado)
    const k = this.kind, fx = Math.sin(mooring.h), fz = Math.cos(mooring.h);
    const a = new Vector3(mooring.x + fx * k.bow[2], k.bow[1], mooring.z + fz * k.bow[2]), b = new Vector3(...mooring.rope);
    this.rope = new Mesh(new CylinderGeometry(0.02, 0.02, a.distanceTo(b), 5), new MeshStandardMaterial({ color: 0xcdb98a, roughness: 1 }));
    this.rope.position.copy(a).add(b).multiplyScalar(0.5);
    this.rope.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.sub(a).normalize());
  }

  /** Lancha: peças animadas pelo nome e luzes de navegação. */
  #useModel(scene) {
    scene.position.y = this.kind.ride;
    this.parts = {
      props: ['propeller_L', 'propeller_R'].map(n => scene.getObjectByName(n)).filter(Boolean),
      motors: ['outboard_L_tilt', 'outboard_R_tilt'].map(n => scene.getObjectByName(n)).filter(Boolean),
      wheel: scene.getObjectByName('steering_wheel'),
    };
    this.lights = [];
    scene.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      const m = o.material;
      if (m.transmission > 0) {         // vidro: transparente simples (a transmissão refaria a cidade inteira a cada quadro)
        m.transmission = 0, m.transparent = true, m.opacity = 0.35, m.depthWrite = false;
      }
      if (['red', 'green', 'lamp'].includes(m.name) && !this.lights.includes(m)) {
        m.emissive = new Color(m.name === 'red' ? 0xff2020 : m.name === 'green' ? 0x20ff40 : 0xfff4dc);
        m.emissiveIntensity = 0;
        this.lights.push(m);
      }
    });
    this.model.add(scene);
  }

  /** Barquinho de pesca do Maré Mansa (reserva, se o modelo da lancha não carregar). */
  #buildFishingBoat() {
    const wood = new MeshStandardMaterial({ color: 0x8a4b2a, roughness: 0.8 }), cream = new MeshStandardMaterial({ color: 0xf2e6cf, roughness: 0.7 });
    const hull = new Mesh(new BoxGeometry(2.2, 0.9, 5), wood);
    hull.position.y = 0.1;
    const bow = new Mesh(new CylinderGeometry(0, 1.55, 2, 4, 1), wood);
    bow.rotation.set(Math.PI / 2, Math.PI / 4, 0), bow.scale.set(1, 1, 0.58), bow.position.set(0, 0.1, 3.5);
    const cab = new Mesh(new BoxGeometry(1.4, 0.9, 1.4), cream);
    cab.position.set(0, 1, -0.6);
    const mast = new Mesh(new CylinderGeometry(0.06, 0.06, 4, 8), cream);
    mast.position.set(0, 2.8, 0.9);
    const sail = new Mesh(new PlaneGeometry(2.2, 3), new MeshStandardMaterial({ color: 0xffb454, roughness: 0.9, side: DoubleSide }));
    sail.rotation.y = Math.PI / 2, sail.position.set(0, 2.7, -0.3);
    for (const m of [hull, bow, cab, mast, sail]) m.castShadow = m.receiveShadow = true, this.model.add(m);
  }

  setNight(night) {
    for (const m of this.lights || []) m.emissiveIntensity = night ? 3 : 0;
  }

  get speed() { return Math.hypot(this.state.vx, this.state.vz); }

  /** Lugar do piloto, de pé atrás do volante (coordenadas do modelo). */
  get helm() { return this.kind.helm; }

  /** Pontos relativos ao casco para os passageiros que ficam no convés. */
  passengerSpot(seat) {
    const spots = this.kind === BOAT_KINDS.speedboat
      ? [[-0.8, 0.18, 0.8], [0.8, 0.18, 0.8], [0, 0.18, -2.35]]
      : [[-0.65, 0.25, -0.5], [0.65, 0.25, -0.5], [0, 0.25, 2.1]];
    return spots[seat] || spots[0];
  }

  /** Estado autoritativo do piloto para replicação e entradas tardias. */
  networkState() {
    const s = this.state;
    return [s.x, s.z, s.h, s.vx, s.vz, s.vf, s.av, s.y, s.vy, s.p, s.pv, s.r, s.rv, this.throttle, this.rudder];
  }

  applyNetworkState(values) {
    const s = this.state;
    [s.x, s.z, s.h, s.vx, s.vz, s.vf, s.av, s.y, s.vy, s.p, s.pv, s.r, s.rv] = values;
    this.remoteThrottle = values[13];
    this.remoteRudder = values[14];
    this.root.position.set(s.x, s.y, s.z);
    this.model.rotation.set(s.p, s.h, s.r);
    this.rope.visible = false;
  }

  updateRemote(dt) {
    this.#animate(dt, this.remoteThrottle, this.remoteRudder, this.state.vf);
  }

  /**
   * Um passo da física. T: acelerador (-1 ré, 0, 1 frente); S: leme (1 esquerda, -1 direita).
   * @param t tempo das ondas (o mesmo do shader do mar)
   */
  step(dt, T, S, t) {
    const st = this.state, sea = this.coast.sea;
    const fx = Math.sin(st.h), fz = Math.cos(st.h), sx = fz, sz = -fx;
    const vf = st.vx * fx + st.vz * fz, vs = st.vx * sx + st.vz * sz;
    const L = 2.4, W = 1;
    const hF = sea.heightAt(st.x + fx * L, st.z + fz * L, t), hB = sea.heightAt(st.x - fx * L, st.z - fz * L, t);
    const hR = sea.heightAt(st.x + sx * W, st.z + sz * W, t), hL = sea.heightAt(st.x - sx * W, st.z - sz * W, t);
    const hC = (hF + hB + hR + hL) / 4, slF = (hF - hB) / (2 * L), slS = (hR - hL) / (2 * W);

    // empuxo, arrasto da água, quilha (resiste ao deslize lateral) e empurrão das ondas
    const k = this.kind, thrust = T > 0 ? k.thrust : T < 0 ? (vf > 0.5 ? -6 : -k.reverse) : 0;
    const af = thrust - (0.3 * vf + 0.016 * vf * Math.abs(vf)) - slF * 3, as = -vs * 2 - slS * 1.5;
    st.vx += (fx * af + sx * as) * dt;
    st.vz += (fz * af + sz * as) * dt;
    const dir = vf < -0.3 ? -1 : 1, tgt = S * (0.25 + 0.95 * Math.min(1, Math.abs(vf) / 6)) * dir;
    st.av += (tgt - st.av) * Math.min(1, dt * 2.2);
    st.h += st.av * dt;
    // atracado: sem piloto e perto do lugar, volta devagar para ele (como se a corda puxasse)
    const m = this.mooring, dm = Math.hypot(m.x - st.x, m.z - st.z);
    if (!this.piloted && dm < 10) {
      st.vx += ((m.x - st.x) * 0.6 - st.vx * 0.8) * dt;
      st.vz += ((m.z - st.z) * 0.6 - st.vz * 0.8) * dt;
      st.h += angleDiff(m.h, st.h) * Math.min(1, dt * 0.8);
    }
    st.x += st.vx * dt;
    st.z += st.vz * dt;
    this.#collide(fx, fz);
    st.vf = st.vx * fx + st.vz * fz;

    // balanço: molas para subida/descida, arfagem e rolagem
    st.vy += ((hC + 0.05 - st.y) * SPRING.heave - st.vy * SPRING.heaveDamp) * dt;
    st.y += st.vy * dt;
    let tp = -Math.atan(slF) * 0.9 - T * 0.025 * Math.min(1, Math.max(vf, 0) / 4);
    if (k.planing) tp -= Math.min(0.08, Math.max(vf, 0) * 0.0055);   // lancha: a proa sobe quando ela plana
    st.pv += ((tp - st.p) * SPRING.pitch - st.pv * SPRING.pitchDamp) * dt;
    st.p += st.pv * dt;
    const tr = Math.max(-0.4, Math.min(0.4, Math.atan(slS) * 0.9 - st.av * Math.abs(vf) * 0.028 - vs * 0.01));
    st.rv += ((tr - st.r) * SPRING.roll - st.rv * SPRING.rollDamp) * dt;
    st.r += st.rv * dt;

    this.root.position.set(st.x, st.y, st.z);
    this.model.rotation.set(st.p, st.h, st.r);
    this.rope.visible = !this.piloted && dm < 1.2;
    this.#animate(dt, T, S, vf);
  }

  /** Hélices giram com o motor; motores de popa e volante viram com o leme. */
  #animate(dt, T, S, vf) {
    const p = this.parts;
    if (!p) return;
    this.throttle += (T - this.throttle) * Math.min(1, dt * 3);
    this.rudder += (S - this.rudder) * Math.min(1, dt * 4);
    const spin = (this.throttle * 38 + vf * 1.5) * dt;
    for (const prop of p.props) prop.rotation.z += spin;
    for (const m of p.motors) m.rotation.y = -this.rudder * 0.35;
    if (p.wheel) p.wheel.rotation.z = this.rudder * 1.6;
  }

  /** Bate e desliza: areia rasa, pier (deck e ponta) e costões (morros que entram no mar). */
  #collide(fx, fz) {
    const st = this.state, c = this.coast;
    for (const side of [1, -1]) {
      const { hullR: HULL_R, hullOffset } = this.kind, px = st.x + fx * hullOffset * side, pz = st.z + fz * hullOffset * side;
      // raso: precisa de MIN_DEPTH metros de mar
      const shore = c.shoreZ(px), depth = pz - shore;
      if (depth < MIN_DEPTH) {
        const slope = (c.shoreZ(px + 1) - c.shoreZ(px - 1)) / 2, n = Math.hypot(slope, 1);
        st.z += MIN_DEPTH - depth;
        this.#hit(-slope / n, 1 / n, fx, fz);
      }
      // pier e a ponta em "T"
      for (const r of c.map.airport ? [...c.pierRects, ...(this.landfill ||= c.map.airport.boatRects())] : c.pierRects) {
        const qx = Math.max(r[0], Math.min(r[1], px)), qz = Math.max(r[2], Math.min(r[3], pz));
        let dx = px - qx, dz = pz - qz, d = Math.hypot(dx, dz);
        if (d >= HULL_R) continue;
        if (d < 1e-4) { dx = px < (r[0] + r[1]) / 2 ? -1 : 1, dz = 0, d = 1; }
        const push = HULL_R - Math.min(d, HULL_R);
        st.x += dx / d * push, st.z += dz / d * push;
        this.#hit(dx / d, dz / d, fx, fz);
      }
      // costões
      for (const m of c.hills) {
        const ex = (px - m.x) / (m.rx + HULL_R), ez = (pz - m.z) / (m.rz + HULL_R), q = ex * ex + ez * ez;
        if (q >= 1) continue;
        const k = 1 / Math.sqrt(q) - 1, nx = ex / (m.rx + HULL_R), nz = ez / (m.rz + HULL_R), n = Math.hypot(nx, nz) || 1;
        st.x += (px - m.x) * k, st.z += (pz - m.z) * k;
        this.#hit(nx / n, nz / n, fx, fz);
      }
    }
  }

  #hit(nx, nz, fx, fz) {
    const st = this.state, vn = st.vx * nx + st.vz * nz;
    if (vn >= 0) return;
    st.vx -= 1.25 * vn * nx, st.vz -= 1.25 * vn * nz;
    st.vx *= 0.985, st.vz *= 0.985;
    st.av += (nx * fz - nz * fx) * -vn * 0.04;
  }

  /** Volta para o lugar de atracar (fim de partida, saída do mapa sem caminho guardado). */
  moor() {
    const st = this.state, m = this.mooring;
    Object.assign(st, { x: m.x, z: m.z, h: m.h, vx: 0, vz: 0, av: 0, vy: 0, p: 0, pv: 0, r: 0, rv: 0 });
  }
}

function angleDiff(a, b) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}
