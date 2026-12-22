import { Box3, Group, Vector3 } from 'three';
import { C, PartSet, engineMaterials } from './EngineParts.js';
import { buildEngineModel, fanBlades } from './EngineModels.js';
import { lookFor } from './EngineLooks.js';
import { engineSpecFor } from './Engines.js';

/**
 * Cofre do motor: a chapa por dentro do capô, o motor instalado (o original ou o da troca, com o turbo do kit) e o que o cerca:
 * radiador, bateria, filtro, hidrovácuo, reservatórios, mangueiras e chicote. Montado na primeira abertura do capô e só
 * desenhado com ele aberto. Medidas do vão em config.hood.bay, no referencial do carro (x+ = lado do motorista):
 *
 *  z: [parede corta-fogo, painel do radiador], w: meia largura do vão, a: meia largura entre as caixas de roda,
 *  floor, shelf: altura do assoalho e do alto das caixas de roda, top: [y atrás, y na frente] por baixo do capô,
 *  engine: { z, lift, dir (lado das polias no motor transversal: 1 motorista), x, tilt },
 *  battery, airbox, washer, coolant, fuses: [x, z]; booster: x do hidrovácuo; rod: { x, z, at: [x, z] } vareta do capô;
 *  cowl: [z, y atrás, z, y na frente, meia largura] da churrasqueira; corner: recuo das chapas nos cantos dos faróis;
 *  rear: motor atrás (sem radiador nem freio no cofre); open: sem chapa em volta (caminhão).
 */
const _v = new Vector3(), _w = new Vector3(), UP = new Vector3(0, 1, 0);
const IDLE = 85;             // rad/s da hélice em marcha lenta
const ROD_FROM = 0.72;       // a vareta sobe no fim da abertura

export class EngineBay {
  /** @param axle z do eixo dianteiro (torres dos amortecedores) */
  constructor(config, setup, paint, axle) {
    this.group = new Group();
    this.group.name = 'Cofre_Motor';
    this.group.userData.dynamic = true;          // fora da fusão do nível de detalhe (CarBake.js)
    this.spin = [];
    this.rod = null;
    this.time = 0;
    this.paint = paint;
    const bay = this.bay = config.hood.bay && { axle, ...config.hood.bay }, spec = engineSpecFor(config, setup.engine) || { id: 'om471', layout: 'I6', cylinders: 6, turbo: true };
    this.modelEngine = !!config.hood.modelEngine && (!setup.engine || spec === config.engine);
    if (!bay || this.modelEngine) return;        // o modelo já traz o motor dele
    const materials = this.materials = engineMaterials();
    this.#syncPaint();

    const swapped = !!config.engine && spec !== config.engine, turbo = Math.max(setup.turbo | 0, spec.turbo ? 1 : 0);
    const engine = buildEngineModel(spec, lookFor(spec), turbo, materials);
    this.engine = new Group();
    this.engine.add(engine.group);
    this.#place(engine, config, swapped);
    this.group.add(this.engine);
    this.spin.push(...engine.spin.map(s => ({ ...s, engine: true })));

    this.group.updateMatrixWorld(true);
    this.box = new Box3().setFromObject(this.engine);
    const ports = {};
    for (const [k, v] of Object.entries(engine.ports)) ports[k] = Array.isArray(v) ? _v.set(...v).applyMatrix4(engine.group.matrixWorld).toArray() : null;
    const parts = new PartSet();
    if (!bay.open) this.#shell(parts, bay);
    if (bay.open) this.#truck(parts, bay, ports);
    else if (bay.rear) this.#rear(parts, bay);
    else this.#fittings(parts, bay, ports, lookFor(spec), turbo);
    this.group.add(parts.build(materials));
    if (bay.rod) this.#propRod(bay);
  }

  /** Altura por baixo do capô em um ponto. */
  #roof(z) {
    const { z: [a, b], top: [y0, y1] } = this.bay, t = Math.min(1, Math.max(0, (z - a) / (b - a)));
    return y0 + (y1 - y0) * t;
  }

  /** Encaixa o motor no vão: orientação, tamanho e altura (nada passa do capô fechado). */
  #place({ group, box, ports }, config, swapped) {
    const bay = this.bay, e = bay.engine || {}, long = box.max.z - box.min.z;
    const across = config.engineBay?.transverse, [z0, z1] = bay.z, room = z1 - z0 - (bay.rear || bay.open ? 0.06 : 0.13);
    // transversal: o que passa do bloco (câmbio) fica escondido na caixa de roda; o motor precisa caber na largura do vão
    const width = across ? bay.a * 2 - 0.03 : room + (bay.open ? 1 : 0.36), depth = across ? room - 0.02 : bay.a * 2 - 0.04;
    const zc = e.z ?? (z0 + z1) / 2, half = across ? 0.15 : long * 0.3;
    const roof = Math.min(this.#roof(zc - half), this.#roof(zc + half)) - 0.035 - (swapped ? 0 : e.lift || 0);
    const k = Math.min(1, width / long, depth / (box.max.x - box.min.x), (roof - 0.13) / (box.max.y - box.min.y));
    group.scale.setScalar(k);
    group.rotation.set(0, across ? (e.dir ?? 1) * Math.PI / 2 : bay.rear ? Math.PI : 0, 0);
    group.position.set(0, 0, 0);
    group.updateMatrixWorld(true);
    const b = new Box3().setFromObject(group), c = b.getCenter(_w);
    // (o cárter pode passar do assoalho, como nos carros de verdade)
    // no transversal o conjunto motor + câmbio fica centrado; no longitudinal o câmbio entra no túnel, atrás da parede
    group.position.set((e.x || 0) - c.x, roof - b.max.y, across ? zc - c.z : bay.rear ? z0 + 0.05 - b.min.z : bay.open ? zc - c.z : Math.min(z0 + 0.07 - ports.heater[2] * k, z1 - 0.13 - b.max.z));
    group.updateMatrixWorld(true);
  }

  /** Chapas do cofre: assoalho, parede corta-fogo, caixas de roda, torres, painel do radiador e longarinas. */
  #shell(p, bay) {
    const { z: [z0, z1], w, a, floor, shelf } = bay, L = z1 - z0, zc = (z0 + z1) / 2, roof0 = this.#roof(z0) - 0.05, corner = bay.corner ?? (bay.rear ? 0 : 0.14), dark = 0x101112;
    p.box('plastic', dark, [0, floor, zc], [a * 2 + 0.04, 0.012, L], { r: 0 });
    const wall = bay.rear ? z1 : z0;
    p.box('paint', null, [0, (floor + roof0) / 2, wall], [w * 2 - 0.06, roof0 - floor, 0.014], { r: 0 });
    for (const x of [1, -1]) {
      p.box('paint', null, [x * a, (floor + shelf) / 2, zc], [0.014, shelf - floor, L], { r: 0 });
      p.box('paint', null, [x * (a + w) / 2, shelf, zc - corner / 2], [w - a, 0.014, L - corner], { r: 0 });
      p.box('paint', null, [x * (a - 0.05), floor + 0.1, zc], [0.09, 0.13, L], { r: 0.02 });                   // longarina
      for (const f of [0.15, 0.4, 0.65]) p.rod('metal', C.steel, [x * (w - 0.035), shelf + 0.006, z0 + f * L], [x * (w - 0.035), shelf + 0.016, z0 + f * L], 0.009, 0.009, 6);
      if (bay.axle > z0 + 0.1 && bay.axle < z1 - 0.1 && !bay.rear) {
        const y = Math.min(shelf + 0.05, this.#roof(bay.axle) - 0.09), at = [x * (a + 0.02), y, bay.axle - 0.03];
        p.rod('paint', null, [at[0], floor + 0.1, at[2]], at, 0.1, 0.085, 22);
        p.rod('plastic', C.rubber, at, [at[0], y + 0.012, at[2]], 0.05, 0.042, 18);
        p.rod('metal', C.steel, [at[0], y + 0.01, at[2]], [at[0], y + 0.03, at[2]], 0.012, 0.012, 6);
        for (let i = 0; i < 3; i++) p.rod('metal', C.brass, [at[0] + 0.066 * Math.cos(i * 2.09), y, at[2] + 0.066 * Math.sin(i * 2.09)], [at[0] + 0.066 * Math.cos(i * 2.09), y + 0.014, at[2] + 0.066 * Math.sin(i * 2.09)], 0.008, 0.008, 6);
      }
    }
    if (bay.rear) return;
    const y1 = this.#roof(z1) - 0.045;
    p.box('paint', null, [0, y1, z1 - 0.02], [a * 2 + 0.02, 0.035, 0.07], { r: 0.01 });                         // painel do radiador
    p.box('metal', C.steel, [0, y1 + 0.02, z1 - 0.02], [0.07, 0.012, 0.045]);                                   // trinco do capô
    p.box('metal', C.iron, [0, y1 + 0.026, z1 - 0.02], [0.016, 0.01, 0.05], { r: 0 });
    p.box('plastic', C.black, [0, roof0 - 0.004, z0 + 0.03], [w * 2 - 0.1, 0.03, 0.075], { r: 0.01 });          // calha sob o para-brisa
    if (bay.cowl) {                                                                                               // churrasqueira larga, até a base do para-brisa
      const [za, ya, zb, yb, half] = bay.cowl, slope = Math.atan2(ya - yb, zb - za), len = Math.hypot(zb - za, ya - yb);
      p.box('plastic', 0x1a1b1c, [0, (ya + yb) / 2, (za + zb) / 2], [half * 2, 0.012, len], { r: 0.004, rot: [slope, 0, 0] });
      for (const x of [1, -1]) for (let i = 0; i < 7; i++) p.box('plastic', C.rubber, [x * (0.2 + i * 0.045), (ya + yb) / 2 + 0.006, (za + zb) / 2], [0.018, 0.008, len * 0.55], { r: 0, rot: [slope, 0, 0] });
      p.box('plastic', C.rubber, [0, yb + 0.004, zb], [half * 2, 0.022, 0.018], { r: 0.006 });
    }
    p.box('plastic', C.grey, [0, (floor + roof0) / 2 + 0.05, z0 + 0.012], [a * 1.5, (roof0 - floor) * 0.6, 0.014], { r: 0.005 });   // manta acústica
  }

  #radiator(p, x, y0, y1, z, half, tank = C.black) {
    const h = y1 - y0;
    p.box('metal', 0x2c2e30, [x, (y0 + y1) / 2, z], [half * 2, h, 0.03], { r: 0 });
    for (let i = 1; i < 16; i++) p.box('metal', C.cast, [x, y0 + (h * i) / 16, z - 0.016], [half * 2 - 0.02, 0.004, 0.004], { r: 0 });
    for (const s of [1, -1]) p.box('plastic', tank, [x + s * (half + 0.02), (y0 + y1) / 2, z], [0.045, h, 0.05]);
  }

  #battery(p, [x, z], y) {
    p.box('plastic', 0x17181a, [x, y + 0.075, z], [0.17, 0.15, 0.22], { r: 0.008 });
    p.box('plastic', 0x25272a, [x, y + 0.155, z], [0.172, 0.022, 0.222], { r: 0.006 });
    p.box('plastic', C.white, [x, y + 0.168, z], [0.09, 0.002, 0.12], { r: 0 });
    for (const [dz, c] of [[0.075, C.red], [-0.075, 0x1c1c1e]]) {
      p.rod('metal', C.steel, [x + 0.05, y + 0.16, z + dz], [x + 0.05, y + 0.185, z + dz], 0.01, 0.009);
      p.box('plastic', c, [x + 0.05, y + 0.18, z + dz], [0.04, 0.022, 0.035]);
    }
    p.box('metal', C.steel, [x, y + 0.05, z + 0.115], [0.18, 0.02, 0.008], { r: 0 });
    return [x + 0.05, y + 0.18, z];
  }

  #fittings(p, bay, ports, look, turbo) {
    const { z: [z0, z1], a, w, floor, shelf } = bay, roof = z => this.#roof(z), box = this.box, center = this.box.getCenter(new Vector3());
    // ---- radiador, ventilador e mangueiras
    const rz = z1 - 0.075, ry1 = roof(z1) - 0.085, ry0 = Math.max(floor + 0.08, ry1 - 0.42), half = Math.min(a - 0.07, bay.radiator || 0.32);
    this.#radiator(p, 0, ry0, ry1, rz, half, look.fan === 'belt' ? C.brass : C.black);
    p.rod('metal', C.steel, [-half * 0.6, ry1, rz], [-half * 0.6, ry1 + 0.022, rz], 0.026);
    if (look.fan !== 'belt') {
      const fr = Math.min(0.15, (ry1 - ry0) / 2 - 0.015), fx = -half * 0.35, y = (ry0 + ry1) / 2;
      p.ring('plastic', C.black, [fx, y, rz - 0.04], [0, 0, 1], fr + 0.012, 0.012, 28);
      p.rod('plastic', C.black, [fx, y, rz - 0.075], [fx, y, rz - 0.045], 0.045);
      for (let i = 0; i < 4; i++) p.box('plastic', C.black, [fx + Math.cos(i * 1.571 + 0.8) * fr * 0.6, y + Math.sin(i * 1.571 + 0.8) * fr * 0.6, rz - 0.06], [fr * 0.9, 0.012, 0.008], { r: 0, rot: [0, 0, i * 1.571 + 0.8] });
      const node = fanBlades(this.materials, fr, 7);
      node.position.set(fx, y, rz - 0.035);
      this.group.add(node);
      this.spin.push({ node, ratio: 0.8 });
    }
    if (ports.coolTop) {
      const t = ports.coolTop, out = [half * 0.75 * (Math.sign(t[0]) || 1), ry1 - 0.05, rz - 0.03], lift = Math.min(roof(rz - 0.12) - 0.06, Math.max(t[1], out[1]) + 0.01);
      p.clamped([t, [t[0] * 0.9 + out[0] * 0.1, Math.min(t[1] + 0.02, lift), t[2] * 0.7 + out[2] * 0.3], [out[0], lift, out[2] - 0.08], out], 0.021);
      const l = ports.coolLow, low = [-half * 0.75, ry0 + 0.06, rz - 0.03];
      p.clamped([l, [l[0] * 0.5 + low[0] * 0.5, Math.min(l[1], low[1]) - 0.02, (l[2] + low[2]) / 2], [low[0], low[1], low[2] - 0.05], low], 0.021);
      const h = ports.heater;
      for (const d of [0, 0.045]) p.hose('plastic', C.rubber, [[h[0] + d, h[1], h[2]], [h[0] * 0.6 - 0.05 + d, h[1] + 0.02, (h[2] + z0) / 2], [-0.1 + d, roof(z0) - 0.2, z0 + 0.02]], 0.011);
    }
    // ---- bateria, com os cabos
    const onShelf = x => (Math.abs(x) > a - 0.02 ? shelf + 0.008 : null), seat = ([x, z], h) => onShelf(x) ?? Math.min(shelf - 0.06, roof(z) - h - 0.05);
    const bat = bay.battery, by = Math.min(seat(bat, 0.19), roof(bat[1]) - 0.24);
    if (onShelf(bat[0]) === null || by < shelf) p.box('metal', C.iron, [bat[0], by - 0.008, bat[1]], [0.19, 0.014, 0.24], { r: 0 });
    const pole = this.#battery(p, bat, by);
    p.hose('plastic', C.red, [[pole[0], pole[1], pole[2] + 0.075], [pole[0] - Math.sign(bat[0]) * 0.1, pole[1] + 0.005, pole[2] + 0.05], [center.x + Math.sign(bat[0]) * 0.2, center.y + 0.05, center.z]], 0.008);
    p.hose('plastic', 0x1a1a1c, [[pole[0], pole[1], pole[2] - 0.075], [bat[0] + Math.sign(bat[0]) * 0.06, by + 0.12, bat[1] - 0.17], [Math.sign(bat[0]) * a * 0.99, shelf - 0.05, bat[1] - 0.2]], 0.008);
    // ---- freio: hidrovácuo, cilindro mestre e reservatório, do lado do motorista
    const bx = bay.booster, byy = Math.min(roof(z0 + 0.1) - 0.17, shelf + 0.03), br = 0.1;
    p.rod('metal', 0x1c1d1f, [bx, byy, z0 + 0.012], [bx, byy, z0 + 0.075], br, br, 26), p.rod('metal', 0x1c1d1f, [bx, byy, z0 + 0.075], [bx, byy, z0 + 0.11], br, br * 0.6, 26);
    p.rod('metal', C.cast, [bx, byy, z0 + 0.1], [bx, byy, z0 + 0.23], 0.021);
    p.box('plastic', C.tank, [bx, byy + 0.055, z0 + 0.17], [0.055, 0.055, 0.1], { r: 0.012 }), p.rod('plastic', C.black, [bx, byy + 0.08, z0 + 0.17], [bx, byy + 0.098, z0 + 0.17], 0.021);
    p.hose('plastic', C.rubber, [[bx - 0.05, byy + 0.05, z0 + 0.1], [bx * 0.6, byy + 0.08, z0 + 0.12], [center.x + 0.1, box.max.y - 0.09, center.z - 0.02]], 0.009);
    for (const d of [0, 0.02]) p.hose('metal', C.steel, [[bx - 0.02, byy, z0 + 0.13 + d * 3], [bx + 0.02, byy - 0.1, z0 + 0.12], [a - 0.03, floor + 0.2, z0 + 0.18 + d], [a - 0.03, floor + 0.18, bay.axle]], 0.0035, 5);
    // ---- reservatórios e caixa de fusíveis
    const tank = ([x, z], c, cap, s) => {
      const y = Math.min(seat([x, z], s[1]), roof(z) - s[1] - 0.06);
      p.box('plastic', c, [x, y + s[1] / 2, z], s, { r: 0.022 }), p.rod('plastic', cap, [x, y + s[1], z], [x, y + s[1] + 0.02, z], 0.022);
      return [x, y + s[1] * 0.5, z];
    };
    tank(bay.washer, C.tank, C.blue, [0.1, 0.13, 0.12]);
    if (bay.coolant) {
      const c = tank(bay.coolant, C.white, look.fan === 'belt' ? C.black : C.blue, [0.11, 0.12, 0.13]);
      p.hose('plastic', C.rubber, [[c[0], c[1] - 0.03, c[2] + 0.06], [c[0] * 0.85, c[1] - 0.05, (c[2] + rz) / 2], [Math.sign(c[0]) * half, ry1 - 0.03, rz - 0.02]], 0.01);
    }
    if (bay.fuses) {
      const [x, z] = bay.fuses, y = Math.min(seat(bay.fuses, 0.08), roof(z) - 0.12);
      p.box('plastic', 0x1a1b1d, [x, y + 0.035, z], [0.11, 0.07, 0.17]), p.box('plastic', 0x26282b, [x, y + 0.073, z], [0.1, 0.014, 0.15], { r: 0.004 });
      p.hose('plastic', C.rubber, [[x * 0.97, y + 0.03, z - 0.08], [x * 0.9, y + 0.02, z0 + 0.1], [x * 0.5, roof(z0) - 0.13, z0 + 0.035], [-x * 0.6, roof(z0) - 0.13, z0 + 0.035]], 0.012);
    }
    // ---- caixa do filtro de ar e duto até a borboleta (ou o turbo)
    if (ports.airIn && bay.airbox) {
      const [x, z] = bay.airbox, y = Math.min(seat(bay.airbox, 0.17), roof(z) - 0.22), s = -Math.sign(x), e = ports.airIn;
      p.box('plastic', 0x1a1b1c, [x, y + 0.05, z], [0.19, 0.1, 0.22], { r: 0.015 }), p.box('plastic', 0x232527, [x, y + 0.13, z], [0.185, 0.055, 0.215], { r: 0.018 });
      for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) p.box('metal', C.steel, [x + dx * 0.093, y + 0.102, z + dz * 0.06], [0.006, 0.03, 0.014], { r: 0 });
      const from = [x + s * 0.09, y + 0.135, z], up = Math.min(roof((z + e[2]) / 2) - 0.07, Math.max(from[1], e[1]) + 0.03);
      const mid = [(from[0] + e[0]) / 2, up, (from[2] + e[2]) / 2];
      p.clamped([from, [from[0] + s * 0.05, from[1] + 0.01, from[2]], mid, [e[0], Math.min(e[1] + 0.02, up), e[2] + Math.sign(mid[2] - e[2]) * 0.04], e], 0.034, 0x18191b);
      for (let i = -2; i <= 2; i++) p.ring('plastic', 0x101112, [mid[0] + i * 0.012, mid[1], mid[2]], [from[0] - e[0], 0, from[2] - e[2]], 0.036, 0.004, 16);
    }
    if (turbo > 0 && ports.boost) {     // intercooler na frente do radiador e tubulação de pressão
      p.box('metal', C.alu, [0, ry0 + 0.06, rz + 0.035], [half * 1.7, 0.12, 0.035], { r: 0.006 });
      const b = ports.boost, t = ports.throttle || [center.x, box.max.y - 0.08, box.max.z], near = Math.min(rz - 0.08, b[2] + 0.12);
      p.clamped([b, [b[0], b[1] - 0.06, near], [half * 0.7 * (Math.sign(b[0]) || -1), ry0 + 0.08, rz - 0.06], [half * 0.7 * (Math.sign(b[0]) || -1), ry0 + 0.07, rz]], 0.026, 0x1b1c1e);
      p.clamped([[-half * 0.8 * (Math.sign(b[0]) || -1), ry0 + 0.07, rz], [-half * 0.8 * (Math.sign(b[0]) || -1), ry0 + 0.14, rz - 0.07], [t[0] * 0.5 - half * 0.4 * (Math.sign(b[0]) || -1), Math.min(t[1], roof(rz) - 0.1), rz - 0.08], t], 0.026, 0x1b1c1e);
    }
    // ---- chicote elétrico pela parede e pelo painel dianteiro
    p.hose('plastic', C.rubber, [[-a - 0.02, shelf + 0.02, z1 - 0.16], [-w + 0.05, shelf + 0.02, (z0 + z1) / 2], [-w + 0.09, shelf + 0.03, z0 + 0.06], [0, roof(z0) - 0.12, z0 + 0.045], [center.x + 0.08, box.max.y - 0.07, box.min.z + 0.03]], 0.01);
  }

  /** Motor atrás: chapas laterais da carenagem do motor e o tanque de óleo do cárter seco. */
  #rear(p, bay) {
    const { z: [z0, z1], a, shelf } = bay, zc = (z0 + z1) / 2, y = Math.min(shelf - 0.02, this.box.max.y - 0.22);
    for (const x of [1, -1]) p.box('plastic', 0x17181a, [x * (a - 0.06), y, zc], [0.1, 0.012, z1 - z0 - 0.06], { r: 0 });
    p.rod('metal', C.black, [-a + 0.09, y, zc + 0.05], [-a + 0.09, Math.min(y + 0.17, this.#roof(zc) - 0.09), zc + 0.05], 0.065, 0.065, 20);
    p.rod('plastic', C.black, [-a + 0.09, Math.min(y + 0.17, this.#roof(zc) - 0.09), zc + 0.05], [-a + 0.09, Math.min(y + 0.195, this.#roof(zc) - 0.065), zc + 0.05], 0.03);
    p.hose('plastic', C.rubber, [[a - 0.06, y, z1 - 0.04], [a - 0.1, y + 0.06, zc], [0.18, y + 0.08, zc - 0.03]], 0.011);
  }

  /** Caminhão: radiador e intercooler na frente do motor, entre as longarinas, tubulação do turbo e filtro de ar. */
  #truck(p, bay, ports) {
    const { z: [, z1], a, floor } = bay, box = this.box, top = this.#roof(z1) - 0.05;
    this.#radiator(p, 0, floor + 0.05, top, z1 - 0.05, a - 0.1);
    this.#radiator(p, 0, floor + 0.12, top - 0.1, z1 + 0.01, a - 0.14, C.alu);
    const t = ports.coolTop, l = ports.coolLow;
    if (t) p.clamped([t, [t[0], t[1] + 0.03, (t[2] + z1) / 2], [0.22, top - 0.05, z1 - 0.14], [0.22, top - 0.08, z1 - 0.06]], 0.035);
    if (l) p.clamped([l, [l[0], l[1] - 0.05, (l[2] + z1) / 2], [-0.24, floor + 0.16, z1 - 0.14], [-0.24, floor + 0.16, z1 - 0.06]], 0.035);
    const b = ports.boost;
    if (b) p.clamped([b, [b[0], b[1], b[2] + 0.3], [-a + 0.14, top - 0.2, z1 - 0.16], [-a + 0.12, top - 0.22, z1 - 0.02]], 0.045, C.alu);
    const th = ports.throttle;
    if (th) p.clamped([[a - 0.12, top - 0.22, z1 - 0.02], [a - 0.12, top - 0.16, z1 - 0.18], [th[0], th[1], th[2] + 0.12], th], 0.045, C.alu);
    const zf = box.min.z - 0.02;
    p.rod('plastic', 0x1b1c1e, [-0.12, top - 0.1, zf], [-0.12, top - 0.1, zf + 0.42], 0.13, 0.13, 26);               // filtro de ar
    if (ports.airIn) p.clamped([[-0.12, top - 0.1, zf + 0.42], [-0.18, top - 0.08, zf + 0.52], [ports.airIn[0], ports.airIn[1] + 0.03, ports.airIn[2] + 0.08], ports.airIn], 0.05, 0x18191b);
    p.box('plastic', C.tank, [a - 0.12, top - 0.1, z1 - 0.3], [0.16, 0.2, 0.26], { r: 0.03 }), p.rod('plastic', C.blue, [a - 0.12, top, z1 - 0.3], [a - 0.12, top + 0.025, z1 - 0.3], 0.03);
    for (const x of [1, -1]) p.hose('metal', C.steel, [[x * 0.34, floor + 0.2, box.min.z], [x * 0.36, floor + 0.24, (box.min.z + z1) / 2], [x * 0.34, floor + 0.2, z1 - 0.1]], 0.01, 6);
  }

  /** Vareta que segura o capô: deitada no painel dianteiro, sobe no fim da abertura. */
  #propRod(bay) {
    const p = new PartSet();
    p.rod('metal', C.steel, [0, 0, 0], [0, 1, 0], 0.005, 0.005, 8);
    this.rod = p.build(this.materials);
    this.rod.position.set(bay.rod.x, this.#roof(bay.rod.z) - 0.05, bay.rod.z);
    this.group.add(this.rod);
  }

  #syncPaint() {
    const from = this.paint, to = this.materials.paint;
    if (from) to.color.copy(from.color).multiplyScalar(0.8), to.metalness = Math.min(0.3, from.metalness ?? 0), to.roughness = 0.45;
    else to.color.set(0x2a2c2e);
  }

  update(dt, hood, ctrl) {
    if (!this.materials) return;
    this.time += dt;
    this.#syncPaint();
    const running = ctrl.engineOn !== false && !ctrl.externalPower, rpm = running ? Math.max(700, ctrl.state?.rpm || 800) : 0;
    this.running = (this.running || 0) + ((rpm / 800) - (this.running || 0)) * Math.min(1, dt * 3);     // a hélice embala e para aos poucos
    for (const s of this.spin) s.node.rotation.z -= this.running * IDLE * 0.25 * s.ratio * dt;
    if (this.engine) this.engine.position.set(Math.sin(this.time * 61) * 0.0007 * Math.min(1, this.running), Math.sin(this.time * 47) * 0.0009 * Math.min(1, this.running), 0);
    if (this.rod) this.#aimRod(hood);
  }

  #aimRod(hood) {
    const { at: [x, z], x: x0 } = this.bay.rod, g = hood.group, base = this.rod.position;
    // ponto da chapa do capô (posição dele fechado), levado pela dobradiça
    const tip = p => p.set(x, this.#roof(z) - 0.01, z).sub(g.position).applyAxisAngle(_w.set(1, 0, 0), hood.openAngle * hood.amount).add(g.position).sub(base);
    const k = Math.max(0, (hood.amount - ROD_FROM) / (1 - ROD_FROM)), length = tip(_v).length();
    const lying = Math.min(length, this.bay.w * 1.5);
    const dir = _v.normalize(), rest = _w.set(-Math.sign(x0), 0, 0);
    dir.lerpVectors(rest, dir, k * k * (3 - 2 * k)).normalize();
    this.rod.quaternion.setFromUnitVectors(UP, dir);
    this.rod.scale.set(1, lying + (length - lying) * k, 1);
  }

  dispose() {
    this.group.traverse(o => o.isMesh && o.geometry.dispose());
    for (const m of Object.values(this.materials || {})) m.dispose();
    this.group.removeFromParent();
  }
}
