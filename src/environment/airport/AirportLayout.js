import { AIRPORTS } from './airports.config.js';

/**
 * Desenho dos aeroportos em números, sem Three.js: pista, taxiamento, pátio, prédios, zonas de uso e obstáculos.
 *
 * Referencial: u ao longo da pista, v para a pista (+) e para a cidade (-). O pátio fica entre a pista e a fileira de prédios
 * (frente em v = FRONT); atrás deles, a via do terminal e o estacionamento. A ordem dos prédios pode ser espelhada (flip).
 */
export const LOT = Object.freeze({ hu: 520, hv: 135 });
export const RUNWAY = Object.freeze({ v: 88, half: 18, hu: 460, stop: 42 });      // `stop`: faixa pavimentada depois de cada cabeceira
export const TAXI = Object.freeze({ v: 38, half: 8.5, links: [-451, -170, 170, 451] });
export const APRON = Object.freeze({ u0: -215, u1: 215, v0: -48, v1: 29.5 });
export const FRONT = -48;
export const ROAD = Object.freeze({ v: -88, half: 4.2, u0: -214, u1: 214 });
export const SERVICE = Object.freeze({ u: -60, half: 6 });                          // passagem de veículos para o pátio
export const PAVE_Y = 0.03;                                                          // pisos acima do terreno
export const HANGAR = Object.freeze({ w: 54, d: 28, h: 8.4, door: 50.4, doorH: 6.7, wall: 0.35, bays: [-16.8, 0, 16.8], exitV: -16 });
export const SHOP = Object.freeze({ u: 112, w: 44, d: 28, h: 7.2, wall: 0.3, door: 2.2, desk: { v: -58.5, w: 5, d: 1 }, seller: { v: -57 } });
export const HANGAR_U = Object.freeze([-106, -168]);
/** Prédios: [nome, u, v do centro, largura, profundidade, altura]. */
const BUILDINGS = Object.freeze({
  terminal: { u: 0, v: FRONT - 12, w: 84, d: 24, h: 9 }, torre: { u: 58, v: FRONT - 9, w: 10, d: 10, h: 27 },
  bombeiros: { u: 162, v: FRONT - 10, w: 30, d: 20, h: 7 }, combustivel: { u: 198, v: FRONT - 9, w: 12, d: 9, h: 4 },
});
export const PARKING = Object.freeze([{ u0: -96, u1: -14, v0: -126, v1: -100 }, { u0: 34, u1: 134, v0: -126, v1: -100 }]);

const inside = (r, u, v, m = 0) => u > r.u0 - m && u < r.u1 + m && v > r.v0 - m && v < r.v1 + m;

export class AirportLayout {
  constructor(id, site = AIRPORTS[id]) {
    this.id = id;
    this.site = site;
    this.a = site.deg * Math.PI / 180;
    this.c = Math.cos(this.a), this.s = Math.sin(this.a);
    this.k = site.flip ? -1 : 1;
    this.y = site.raised || 0;                               // cota do terreno (com relevo, o CityMap informa)
    this.hangars = site.hangars.map((hid, i) => ({ id: hid, number: i + 1, u: HANGAR_U[i] * this.k, v: FRONT - HANGAR.d / 2 }));
    this.shop = { u: SHOP.u * this.k, v: FRONT - SHOP.d / 2 };
    this.serviceU = SERVICE.u * this.k;
    this.buildings = Object.fromEntries(Object.entries(BUILDINGS).map(([n, b]) => [n, { ...b, u: b.u * this.k }]));
    this.parking = PARKING.map(p => this.k > 0 ? p : { ...p, u0: -p.u1, u1: -p.u0 });
    this.access = this.#access();
    this.solids = this.#solids();
  }

  // ------------------------------------------------------------------ referenciais
  toWorld(u, v) { return { x: this.site.x + this.c * u - this.s * v, z: this.site.z + this.s * u + this.c * v }; }
  toLocal(x, z) { const dx = x - this.site.x, dz = z - this.site.z; return { u: dx * this.c + dz * this.s, v: -dx * this.s + dz * this.c }; }
  /** Rumo do jogo (0 = +z) de quem aponta para (du, dv). */
  heading(du, dv) { return Math.atan2(du, dv) - this.a; }
  /** Rotação da malha montada em (u, y, v). */
  get rotation() { return -this.a; }

  contains(x, z, m = 0) {
    const p = this.toLocal(x, z);
    return Math.abs(p.u) < LOT.hu + m && Math.abs(p.v) < LOT.hv + m;
  }

  /** Distância até o eixo da via de acesso (Infinity bem longe). */
  accessDistance(x, z) {
    const P = this.access;
    let best = Infinity;
    for (let i = 0; i < P.length - 1; i++) {
      const [ax, az] = P[i], dx = P[i + 1][0] - ax, dz = P[i + 1][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
  }

  /** Retângulo que o relevo nivela (TerrainField.grade). */
  get gradeRect() { return { x: this.site.x, z: this.site.z, c: this.c, s: this.s, hu: LOT.hu + 6, hv: LOT.hv + 6 }; }

  /** Área onde carros e pessoas podem andar: o terreno e o corredor do acesso. */
  playable(x, z) { return this.contains(x, z, 1) || this.accessDistance(x, z) < 11; }

  /** Lugar que as construções, árvores e postes da cidade precisam deixar livre (com as aproximações das duas cabeceiras). */
  reserved(x, z, r = 0) {
    const p = this.toLocal(x, z), au = Math.abs(p.u);
    if (au < LOT.hu + 5 + r && Math.abs(p.v) < LOT.hv + 5 + r) return true;
    if (au < LOT.hu + 230 && Math.abs(p.v - RUNWAY.v) < 40 + (au - LOT.hu) * 0.12 + r) return true;
    return this.accessDistance(x, z) < 8.5 + r;
  }

  // ------------------------------------------------------------------ pista
  /** Cabeceiras: posição do avião alinhado e o número pintado (rumo magnético ÷ 10, norte = -z). */
  get thresholds() {
    return [-1, 1].map(e => {
      const p = this.toWorld(e * (RUNWAY.hu - 24), RUNWAY.v), h = this.heading(-e, 0);
      const deg = ((180 - h * 180 / Math.PI) % 360 + 360) % 360, n = Math.round(deg / 10) || 36;
      return { end: e, ...p, h, number: String(n).padStart(2, '0') };
    });
  }

  /** O que há no chão: 'pista', 'taxi', 'patio', 'via', 'vaga' ou null (gramado). */
  pavement(u, v) {
    if (Math.abs(v - RUNWAY.v) < RUNWAY.half && Math.abs(u) < RUNWAY.hu + RUNWAY.stop) return 'pista';
    if (Math.abs(v - TAXI.v) < TAXI.half && Math.abs(u) < 460) return 'taxi';
    if (v > TAXI.v && v < RUNWAY.v && TAXI.links.some(l => Math.abs(u - l) < TAXI.half + Math.max(0, 6 - Math.min(v - TAXI.v - TAXI.half, RUNWAY.v - RUNWAY.half - v)))) return 'taxi';
    if (inside(APRON, u, v)) return 'patio';
    if (Math.abs(v - ROAD.v) < ROAD.half && u > ROAD.u0 && u < ROAD.u1) return 'via';
    if (Math.abs(u - this.serviceU) < SERVICE.half && v > ROAD.v && v < APRON.v0 + 1) return 'via';
    if (this.parking.some(p => inside(p, u, v))) return 'vaga';
    if (v > ROAD.v && v < APRON.v0 && Math.abs(u) < 214) return 'calcada';
    return null;
  }

  // ------------------------------------------------------------------ zonas de uso
  /** Hangar junto do qual está quem se encontra em (x, z), a pé (qualquer lado do prédio) ou de avião (o pátio diante da porta). */
  hangarAt(x, z, flying = false) {
    const p = this.toLocal(x, z);
    return this.hangars.find(h => {
      const du = Math.abs(p.u - h.u);
      if (flying) return du < HANGAR.w / 2 + 2 && p.v > FRONT - 2 && p.v < FRONT + 46;
      return du < HANGAR.w / 2 + 3 && p.v > FRONT - HANGAR.d - 8 && p.v < FRONT + 8;
    }) || null;
  }

  insideHangar(h, x, z) {
    const p = this.toLocal(x, z);
    return Math.abs(p.u - h.u) < HANGAR.w / 2 && Math.abs(p.v - h.v) < HANGAR.d / 2;
  }

  /** Diante do balcão da loja (do lado do cliente). */
  atDesk(x, z) {
    const p = this.toLocal(x, z);
    return Math.abs(p.u - this.shop.u) < SHOP.desk.w / 2 + 0.8 && p.v < SHOP.desk.v - 0.3 && p.v > SHOP.desk.v - 3.4;
  }

  /** Onde o avião fica ao ser retirado: no pátio, diante da porta do hangar, de frente para o taxiamento. */
  hangarExit(h) { return { ...this.toWorld(h.u, HANGAR.exitV), h: this.heading(0, 1) }; }

  /** Vaga i do hangar (o avião guardado aponta para a porta). */
  hangarBay(h, i) { return { ...this.toWorld(h.u + HANGAR.bays[i], h.v - 0.5), h: this.heading(0, 1) }; }

  /** Vaga do estacionamento em frente ao terminal: onde o carro espera quem chega voando. */
  get carSpot() { const p = this.parking[0]; return { ...this.toWorld((p.u0 + p.u1) / 2, p.v1 + 4.5), h: this.heading(1, 0) }; }

  // ------------------------------------------------------------------ obstáculos: [u, v, meia largura, meia profundidade, altura]
  #solids() {
    const out = [], B = this.buildings;
    for (const b of [B.terminal, B.torre, B.bombeiros, B.combustivel]) out.push([b.u, b.v, b.w / 2, b.d / 2, b.h]);
    // hangares: fundo e laterais (a porta, na frente, abre e fecha: ver Airport.js)
    for (const h of this.hangars) {
      const w = HANGAR.w / 2, d = HANGAR.d / 2, t = HANGAR.wall / 2;
      out.push([h.u, h.v - d + t, w, t, HANGAR.h + 2.4], [h.u - w + t, h.v, t, d, HANGAR.h + 2.4], [h.u + w - t, h.v, t, d, HANGAR.h + 2.4]);
      const pillar = (HANGAR.w - HANGAR.door) / 2;
      for (const s of [-1, 1]) out.push([h.u + s * (w - pillar / 2), FRONT - t, pillar / 2, t, HANGAR.h + 2.4]);
      // bolsões da porta: as folhas recolhidas, de cada lado do vão
      for (const s of [-1, 1]) out.push([h.u + s * (HANGAR.door / 2 + HANGAR.door / 20 + 0.15), FRONT + 0.85, HANGAR.door / 20 + 0.15, 0.8, HANGAR.doorH + 0.7]);
    }
    // loja: paredes, vitrines e balcão; a porta fica do lado da cidade
    const S = SHOP, sh = this.shop, w = S.w / 2, d = S.d / 2, t = S.wall / 2, side = (w - S.door) / 2;
    out.push([sh.u, FRONT - t, w, t, S.h], [sh.u - w + t, sh.v, t, d, S.h], [sh.u + w - t, sh.v, t, d, S.h]);
    for (const e of [-1, 1]) out.push([sh.u + e * (S.door + side), FRONT - S.d + t, side, t, S.h]);
    out.push([sh.u, S.desk.v, S.desk.w / 2, S.desk.d / 2, 1.1]);
    return out;
  }

  // ------------------------------------------------------------------ acesso
  /** Eixo da via de acesso no mundo, da rua da cidade até a via do terminal: [[x, z], ...] com as curvas arredondadas. */
  #access() {
    const { from, u } = this.site.access, e = this.toLocal(...from), gate = -LOT.hv - 6;
    // sai da rua na direção do aeroporto, alinha com o portão e entra reto
    const mid = (e.v + gate) / 2, pts = [[e.u, e.v]];
    if (Math.abs(e.u - u) > 6) pts.push([e.u + (u - e.u) * 0.12, Math.max(e.v + 14, mid - 26)], [u, Math.min(gate - 8, mid + 26)]);
    pts.push([u, ROAD.v]);
    return rounded(pts, 24).map(([a, b]) => { const p = this.toWorld(a, b); return [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10]; });
  }

  /** Vias para a rede de ruas da cidade: o acesso e a via do terminal, partida no encontro dos dois. */
  roads() {
    const join = this.access[this.access.length - 1], w = (u, v) => { const p = this.toWorld(u, v); return [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10]; };
    const S = this.serviceU, A = this.site.access.u, stops = [ROAD.u0, ROAD.u1, S, A].sort((p, q) => p - q), out = [{ name: 'Acesso ao aeroporto', pts: this.access }];
    const at = u => u === A ? join : w(u, ROAD.v);
    for (let i = 0; i < 3; i++) if (stops[i + 1] - stops[i] > 0.5) out.push({ name: this.site.name, pts: [at(stops[i]), at(stops[i + 1])] });
    out.push({ name: 'Acesso ao pátio', pts: [at(S), w(S, APRON.v0)] });
    return out;
  }
}

/** Polilinha com os cantos arredondados (raio até r). */
export function rounded(pts, r, step = 5) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], [cx, cy] = pts[i + 1];
    const l0 = Math.hypot(ax - bx, ay - by), l1 = Math.hypot(cx - bx, cy - by), k = Math.min(r, l0 / 2, l1 / 2);
    const p = [bx + (ax - bx) / l0 * k, by + (ay - by) / l0 * k], q = [bx + (cx - bx) / l1 * k, by + (cy - by) / l1 * k];
    const n = Math.max(2, Math.ceil(k * 2 / step));
    for (let j = 0; j <= n; j++) {
      const t = j / n, m = 1 - t;
      out.push([p[0] * m * m + 2 * bx * m * t + q[0] * t * t, p[1] * m * m + 2 * by * m * t + q[1] * t * t]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Os dados da cidade com as vias do aeroporto acrescentadas (cópia: o JSON pode estar em cache). Uma rua ligada pelo meio é
 * partida em duas no vértice, para o GPS ter ali um cruzamento.
 */
export function withAirport(D, id) {
  if (!AIRPORTS[id]) return { data: D, layout: null };
  const layout = new AirportLayout(id), site = layout.site;
  const out = { ...D, ruas: [...D.ruas], vias: [...(D.vias || [])], cortes: [...(D.cortes || [])], nomes: [...D.nomes], semDesenho: new Set() };
  const { split, from } = site.access;
  if (split !== undefined) {
    const r = D.ruas[split];
    for (let k = 4; k < r.length - 2; k += 2) if (Math.hypot(r[k] / 10 - from[0], r[k + 1] / 10 - from[1]) < 0.3) {
      out.ruas[split] = r.slice(0, k + 2);
      out.ruas.push([r[0], r[1], ...r.slice(k)]);
      out.vias.push(D.vias[split * 2], D.vias[split * 2 + 1]);
      out.cortes.push(0, D.cortes?.[split * 2 + 1] ?? 0);
      if (out.cortes.length > split * 2 + 1) out.cortes[split * 2 + 1] = 0;
      if (D.aneis?.includes(split)) out.aneis = [...D.aneis, out.ruas.length - 1];
      break;
    }
  }
  out.aeroporto = out.ruas.length;                         // desta via em diante: as do aeroporto
  const names = new Map();
  for (const road of layout.roads()) {
    if (!names.has(road.name)) names.set(road.name, out.nomes.push(road.name) - 1);
    if (site.raised) out.semDesenho.add(out.ruas.length);      // aterro no mar: as vias são desenhadas pelo próprio aeroporto
    out.ruas.push([3, names.get(road.name), ...road.pts.flatMap(([x, z]) => [Math.round(x * 10), Math.round(z * 10)])]);
    out.vias.push(1, 0);
    out.cortes.push(0, 0);
  }
  return { data: out, layout };
}
