import { finish } from '../../core/streaming/Pacer.js';
import { Group, Mesh, MeshStandardMaterial, ConeGeometry } from 'three';
import { disposeObject3D } from '../../utils/Helpers.js';
import { seededRandom } from '../../utils/MathUtils.js';
import { AirportLayout, LOT, RUNWAY, TAXI, APRON, FRONT, ROAD, SERVICE, PAVE_Y, HANGAR, SHOP } from './AirportLayout.js';
import { AirportBuildings } from './AirportBuildings.js';
import { HANGAR_BLOCKS } from './HangarModel.js';
import { SHOP_BLOCKS } from './ShopModel.js';
import { ColorBuf, PanelBuf, LightPoints, buildSigns, createAirportMaterials } from './AirportKit.js';

/**
 * Aeroporto da cidade, um extra do CityMap: pista, taxiamento, pátio, terminal, torre, loja, hangares, bombeiros, cerca e luzes.
 *
 * Dois níveis de detalhe: o `base` (pisos e cascas dos prédios) aparece enquanto o aeroporto está à vista; o `detail`
 * (interiores, cerca, mobiliário) só perto. Nenhum avião faz parte do cenário.
 */
const DETAIL = 420, SHADOW = 260;
const WHITE = '#eceae2', YELLOW = '#f0b91c';
const PAINT = PAVE_Y + 0.014;

export class Airport {
  constructor(map, layout) {
    this.map = map;
    this.layout = layout;
    this.site = layout.site;
    this.y = layout.y;
    this.sale = new Map();                        // hangar → placa À VENDA
    this.daylight = null;                         // [luz, laranja] do ciclo de dia e noite, quando ele manda
    this.night = false;
  }

  // ------------------------------------------------------------------ ganchos do mapa
  blocks(x, z, r, rect) { return this.layout.reserved(x, z, rect ? Math.min(Math.hypot(rect[4], rect[5]), 14) : r); }

  /** Meio-fio rebaixado onde o acesso sai da rua da cidade. */
  driveways() {
    const [x, z] = this.layout.access[0];
    return [[x, z, 5.2, 0, 100]];
  }

  /** Aterro visto do mar (os barcos batem): [x0, x1, z0, z1] do terreno e da via de acesso. */
  boatRects() {
    if (!this.site.raised) return [];
    const { x, z } = this.site, P = this.layout.access, xs = P.map(p => p[0]), zs = P.map(p => p[1]);
    return [[x - LOT.hu - 9, x + LOT.hu + 9, z - LOT.hv - 9, z + LOT.hv + 9], [Math.min(...xs) - 9, Math.max(...xs) + 9, Math.min(...zs), z - LOT.hv]];
  }

  isInside(x, z) { return this.layout.playable(x, z); }

  /** Altura da via de acesso no aterro (praia): sai rente à avenida e sobe até a plataforma. */
  #rampY(x, z) {
    const P = this.layout.access, [x0, z0] = P[0], d = Math.hypot(x - x0, z - z0);
    const t = Math.max(0, Math.min(1, (d - 12) / 55));
    return 0.2 + (this.site.raised - 0.2) * t * t * (3 - 2 * t);
  }

  surface(x, z, out, ref) {
    const L = this.layout;
    if (!L.contains(x, z, 0)) {
      if (!this.site.raised || z < L.access[0][1] + 6) return;
      const d = L.accessDistance(x, z);
      if (d < 6.2) out.onRoad = true, out.kind = 0, out.height = this.#rampY(x, z) + PAVE_Y;
      else if (d < 11.2) out.onRoad = false, out.kind = 2, out.height = Math.max(out.height, this.#rampY(x, z) * (1 - (d - 6.2) / 5));   // talude
      return;
    }
    const p = L.toLocal(x, z), kind = L.pavement(p.u, p.v), base = this.site.raised || 0;
    const indoor = Math.abs(p.u - L.shop.u) < SHOP.w / 2 && p.v < FRONT && p.v > FRONT - SHOP.d || L.hangars.some(h => Math.abs(p.u - h.u) < HANGAR.w / 2 && p.v < FRONT && p.v > FRONT - HANGAR.d);
    if (kind || indoor) out.onRoad = true, out.kind = kind === 'calcada' || indoor ? 1 : 0, out.height = base + PAVE_Y;
    else if (base) out.onRoad = false, out.kind = 2, out.height = base;
  }

  /** Folhas da porta do hangar: parede para quem anda, menos no vão já aberto. */
  collide(body) {
    const p = this.layout.toLocal(body.x, body.z), mid = FRONT + 0.8;
    if (Math.abs(p.v - mid) > 3) return;
    for (const d of this.buildings.hangars) {
      const du = Math.abs(p.u - d.u);
      if (du > HANGAR.door / 2 || du < d.gap - 0.4) continue;
      const side = p.v > mid ? 1 : -1, pen = 1.25 - Math.abs(p.v - mid);
      if (pen <= 0) continue;
      const nx = -this.layout.s * side, nz = this.layout.c * side, vn = body.vx * nx + body.vz * nz;
      body.x += nx * pen, body.z += nz * pen;
      if (vn < 0) body.vx -= vn * nx, body.vz -= vn * nz;
    }
  }

  trees() {
    const rand = seededRandom(4417 + this.site.x), out = [], L = this.layout;
    const put = (u, v, s, round) => { const p = L.toWorld(u, v); out.push([p.x, p.z, s, round, this.site.raised]); };
    // renque ao longo da via do terminal e entre as vagas
    for (let u = -208; u <= 208; u += 16) if (Math.abs(u - this.site.access.u) > 12 && !L.parking.some(p => u > p.u0 - 3 && u < p.u1 + 3)) put(u, -99 + rand() * 2, 0.62 + rand() * 0.2, true);
    if (this.site.raised) return out;
    // mata do lado de fora da cerca, onde as cabeceiras não passam
    for (let u = -590; u <= 590; u += 13) for (const v of [150, 164, 179]) {
      const x = u + rand() * 9, y = v + rand() * 9;
      const p = L.toWorld(x, y);
      if (Math.abs(x) < 480 && v < 170) continue;                       // lateral da pista: só a partir da segunda fileira
      if (L.reserved(p.x, p.z, 2) || this.map.network.nearest(p.x, p.z)?.[0] < 12) continue;
      if (this.map.forest || rand() < 0.35) out.push([p.x, p.z, 0.8 + rand() * 0.6, rand() < 0.5]);
    }
    return out;
  }

  // ------------------------------------------------------------------ montagem
  build() { return finish(this.buildSteps()); }

  /** O mesmo, em etapas (a cidade é montada aos poucos: ver Pacer.js). */
  *buildSteps() {
    const L = this.layout, signs = buildSigns(L);
    yield;
    const M = this.materials = createAirportMaterials(L, signs);
    yield;
    this.R = signs.rects;
    this.root = new Group(), this.base = new Group(), this.detail = new Group();
    this.root.position.set(this.site.x, this.y, this.site.z);
    this.root.rotation.y = L.rotation;
    this.root.add(this.base, this.detail);
    this.map.group.add(this.root);
    const B = this.B = Object.fromEntries(['asfalto', 'concreto', 'grama', 'pintura', 'corpo', 'metal', 'vidro', 'aceso'].map(k => [k, new ColorBuf()]));
    const D = this.D = Object.fromEntries(['corpo', 'metal', 'vidro', 'aceso'].map(k => [k, new ColorBuf()]));
    this.signs = new PanelBuf(), this.inner = new PanelBuf(), this.net = new PanelBuf();
    this.points = new LightPoints();
    if (this.site.raised) this.#embankment();
    this.#ground();
    yield;
    this.#markings();
    yield;
    this.#terminal();
    yield;
    this.#tower();
    yield;
    for (const h of L.hangars) this.#saleSign(h);
    this.#services();
    yield;
    this.#yard();
    yield;
    this.#fence();
    yield;
    this.#lights();
    yield;
    const add = (group, buf, mat, opt) => { const m = buf.mesh(mat, opt); if (m) group.add(m); return m; };
    for (const k of ['asfalto', 'concreto', 'grama', 'pintura']) add(this.base, B[k], M[k], { cast: false });
    this.casters = ['corpo', 'metal'].map(k => add(this.base, B[k], M[k], { cast: false })).filter(Boolean);
    add(this.base, B.vidro, M.vidro, { cast: false }), add(this.base, B.aceso, M.aceso, { cast: false, receive: false });
    add(this.base, this.signs, M.placa);
    for (const k of ['corpo', 'metal', 'vidro', 'aceso']) add(this.detail, D[k], M[k], { cast: false });
    add(this.detail, this.inner, M.placa), add(this.detail, this.net, M.tela);
    yield;
    this.buildings = new AirportBuildings(this);
    yield* this.buildings.buildSteps();
    this.base.add(this.buildings.group);
    yield;
    this.pointMesh = this.points.mesh(5.5);
    this.base.add(this.pointMesh);
    this.#windsock();
    for (const [u, v, hu, hv, h] of L.solids) { const p = L.toWorld(u, v); this.map.addObstacle([p.x, p.z, L.c, L.s, hu, hv, this.y + h]); }
    // móveis e equipamentos dos interiores
    for (const h of L.hangars) for (const [x, z, hu, hv, t] of HANGAR_BLOCKS) this.#block(h.u + x, h.v + z, hu, hv, t);
    for (const [x, z, hu, hv, t, r] of SHOP_BLOCKS) this.#block(L.shop.u + x, L.shop.v + z, hu, hv, t, r);
    this.B = this.D = this.signs = this.inner = this.net = null;
    this.setNight(this.night);
  }

  #block(u, v, hu, hv, h, turn = 0) {
    const L = this.layout, p = L.toWorld(u, v), a = L.a - turn;
    this.map.addObstacle([p.x, p.z, Math.cos(a), Math.sin(a), hu, hv, this.y + h]);
  }

  /** Aterro no mar: plataforma gramada, talude de pedras e a via de acesso. */
  #embankment() {
    const { grama, corpo, asfalto } = this.B, hu = LOT.hu + 5, hv = LOT.hv + 5, rand = seededRandom(99), L = this.layout;
    for (let u = -hu; u < hu; u += 65) for (let v = -hv; v < hv; v += 56) grama.quad([u, 0, Math.min(v + 56, hv)], [Math.min(u + 65, hu), 0, Math.min(v + 56, hv)], [Math.min(u + 65, hu), 0, v], [u, 0, v], '#5a7a3a');
    const stone = () => ['#8d8a82', '#7c7a74', '#9b978d', '#6d6b66'][Math.floor(rand() * 4)];
    /** Talude: tiras de pedra descendo da borda (a → b) para fora (nx, nz). */
    const riprap = (ax, az, bx, bz, nx, nz, ya = 0, yb = 0, wide = 7) => {
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 3.4)), rows = 4, bottom = -this.site.raised - 1.4;
      const grid = [];
      for (let i = 0; i <= n; i++) { grid.push([]); for (let j = 0; j <= rows; j++) {
        const t = i / n, k = j / rows, r = j ? (rand() - 0.5) * 1.1 : 0, y0 = ya + (yb - ya) * t;
        grid[i].push([ax + (bx - ax) * t + nx * (k * wide + r * 0.5), y0 + (bottom - y0) * k + r * 0.6 * (j < rows), az + (bz - az) * t + nz * (k * wide + r * 0.5)]);
      } }
      for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) { const c = stone(); corpo.tri(grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], c), corpo.tri(grid[i][j], grid[i + 1][j + 1], grid[i + 1][j], stone()); }
    };
    // (sentido que deixa a face para cima e para fora)
    riprap(-hu, hv, hu, hv, 0, 1), riprap(hu, hv, hu, -hv, 1, 0), riprap(hu, -hv, -hu, -hv, 0, -1), riprap(-hu, -hv, -hu, hv, -1, 0);
    // acesso: pista e taludes dos dois lados
    const P = L.access.map(([x, z]) => { const p = L.toLocal(x, z); return [p.u, p.v]; }), out = [];
    for (let i = 0; i < P.length - 1; i++) {
      const [au, av] = P[i], [bu, bv] = P[i + 1], n = Math.max(1, Math.round(Math.hypot(bu - au, bv - av) / 6));
      for (let k = 0; k < n; k++) out.push([au + (bu - au) * k / n, av + (bv - av) * k / n]);
    }
    out.push(P[P.length - 1]);
    const at = ([u, v]) => { const p = L.toWorld(u, v); return this.#rampY(p.x, p.z) - this.site.raised + PAVE_Y; };
    for (let i = 0; i < out.length - 1; i++) {
      const a = out[i], b = out[i + 1], du = b[0] - a[0], dv = b[1] - a[1], l = Math.hypot(du, dv) || 1, nu = -dv / l, nv = du / l;
      if (a[1] < P[0][1] + 5) continue;
      const w = 4.6, ya = at(a), yb = at(b), e = (q, s, y, k = w) => [q[0] + nu * s * k, y, q[1] + nv * s * k];
      asfalto.quad(e(a, -1, ya), e(a, 1, ya), e(b, 1, yb), e(b, -1, yb), '#46464a');
      if (b[1] > -LOT.hv - 6) continue;
      for (const s of [-1, 1]) {                                      // acostamento e guarda-corpo
        const p = [e(a, s, ya), e(a, s, ya - 0.02, 6.1), e(b, s, yb - 0.02, 6.1), e(b, s, yb)];
        s > 0 ? corpo.quad(...p, '#a8a08c') : corpo.quad(p[3], p[2], p[1], p[0], '#a8a08c');
        const A = e(a, s, 0, 6.1), Bq = e(b, s, 0, 6.1);
        s > 0 ? riprap(A[0], A[2], Bq[0], Bq[2], nu, nv, ya, yb, 5) : riprap(Bq[0], Bq[2], A[0], A[2], -nu, -nv, yb, ya, 5);
        if (ya > -1.2) this.D.metal.bar([A[0], ya + 0.75, A[2]], [Bq[0], yb + 0.75, Bq[2]], 0.16, '#c9ced1'), this.D.metal.box(A[0], ya, A[2], 0.12, 0.75, 0.12, '#8d9498');
      }
    }
    this.causeway = out;
  }

  #ground() {
    const { asfalto, concreto } = this.B, y = PAVE_Y;
    const flat = (buf, u0, u1, v0, v1, color, yy = y) => buf.quad([u0, yy, v1], [u1, yy, v1], [u1, yy, v0], [u0, yy, v0], color);
    const rwy = '#3a3a3d', taxi = '#4a4a4c', side = '#565550', end = RUNWAY.hu + RUNWAY.stop;
    for (let u = -end; u < end; u += 52) flat(asfalto, u, Math.min(end, u + 52), RUNWAY.v - RUNWAY.half, RUNWAY.v + RUNWAY.half, Math.abs(u + 26) > RUNWAY.hu ? side : rwy);
    const T = TAXI.v, h = TAXI.half;
    for (let u = -460; u < 460; u += 46) flat(asfalto, u, u + 46, T - h, T + h, taxi);
    for (const l of TAXI.links) {                                      // ligações, com as entradas alargadas
      const a = T + h, b = RUNWAY.v - RUNWAY.half, L0 = Math.max(l - h, -460), L1 = Math.min(l + h, 460), f = 6;
      flat(asfalto, L0, L1, a, b, taxi);
      for (const s of [-1, 1]) for (const [v0, d] of [[a, 1], [b, -1]]) {
        const e = s < 0 ? L0 : L1, A = [e, y, v0], Bq = [e + s * f, y, v0], C = [e, y, v0 + d * f];
        s * d > 0 ? asfalto.tri(A, C, Bq, taxi) : asfalto.tri(A, Bq, C, taxi);
      }
    }
    for (let u = APRON.u0; u < APRON.u1; u += 43) flat(concreto, u, u + 43, APRON.v0, APRON.v1, '#a7a49b');
    flat(concreto, -214, 214, ROAD.v + ROAD.half, APRON.v0, '#9d9a92');   // calçada em volta dos prédios
    if (this.site.raised) for (const r of this.layout.roads().slice(1)) {
      const a = this.layout.toLocal(...r.pts[0]), b = this.layout.toLocal(...r.pts[1]), w = ROAD.half;
      Math.abs(a.v - b.v) < 1 ? flat(asfalto, Math.min(a.u, b.u), Math.max(a.u, b.u), a.v - w, a.v + w, '#46464a', y + 0.004) : flat(asfalto, a.u - w, a.u + w, Math.min(a.v, b.v), Math.max(a.v, b.v), '#46464a', y + 0.006);
    }
    for (const p of this.layout.parking) flat(asfalto, p.u0, p.u1, p.v0, p.v1, '#48484a'), flat(asfalto, (p.u0 + p.u1) / 2 - 4, (p.u0 + p.u1) / 2 + 4, p.v1, ROAD.v - ROAD.half + 0.5, '#48484a');
  }

  // ------------------------------------------------------------------ pinturas
  #markings() {
    const P = this.B.pintura, y = PAINT, W = WHITE, Y = YELLOW, L = this.layout;
    const line = (u0, u1, v0, v1, color, yy = y) => P.quad([u0, yy, v1], [u1, yy, v1], [u1, yy, v0], [u0, yy, v0], color);
    const R = RUNWAY, hw = R.half;
    for (const s of [-1, 1]) line(-R.hu, R.hu, R.v + s * (hw - 0.9) - 0.45, R.v + s * (hw - 0.9) + 0.45, W);
    for (let u = -R.hu + 92; u < R.hu - 80; u += 50) line(u, u + 30, R.v - 0.45, R.v + 0.45, W);
    for (const e of [-1, 1]) {
      const seg = (a, b, v0, v1) => line(Math.min(e * a, e * b), Math.max(e * a, e * b), v0, v1, W);
      seg(R.hu - 1.8, R.hu, R.v - hw + 1, R.v + hw - 1);
      for (let i = 0; i < 6; i++) for (const s of [-1, 1]) seg(R.hu - 36, R.hu - 6, R.v + s * (1.6 + i * 2.5) - 0.75, R.v + s * (1.6 + i * 2.5) + 0.75);   // zebrado da cabeceira
      for (const s of [-1, 1]) seg(R.hu - 190, R.hu - 150, R.v + s * 7 - 2, R.v + s * 7 + 2);                 // ponto de visada
      for (const s of [-1, 1]) for (const k of [0, 1, 2]) seg(R.hu - 120, R.hu - 98, R.v + s * (5.4 + k * 2.8) - 0.8, R.v + s * (5.4 + k * 2.8) + 0.8);
      this.signs.floor(e * (R.hu - 52), PAINT + 0.004, R.v, 13, 19, e > 0 ? -Math.PI / 2 : Math.PI / 2, this.R['num' + e]);
      for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {                                                   // área de parada: setas amarelas
        const a = R.hu + 6 + k * 12, A = [e * a, y, R.v], B = [e * (a + 9), y, R.v + s * (hw - 3)], C = [e * (a + 11), y, R.v + s * (hw - 3)], D = [e * (a + 2.4), y, R.v];
        e * s > 0 ? P.quad(A, B, C, D, Y) : P.quad(D, C, B, A, Y);
      }
    }
    // taxiamento: eixo amarelo, ligações e pontos de espera
    line(-451, 451, TAXI.v - 0.12, TAXI.v + 0.12, Y);
    for (const l of TAXI.links) {
      line(l - 0.12, l + 0.12, TAXI.v, R.v - hw, Y);
      for (const [o, dash] of [[0, 0], [0.45, 0], [0.9, 1], [1.35, 1]]) for (let u = -8; u < 8; u += dash ? 1.8 : 16) line(l + u, l + u + (dash ? 0.9 : 16), 59 + o, 59.16 + o, Y);
    }
    // pátio: entrada de cada hangar, vagas de passagem e a faixa de segurança
    for (const h of L.hangars) line(h.u - 0.12, h.u + 0.12, FRONT + 2.2, TAXI.v, Y);
    const stands = [-34, 6, 46, 86, 126, 166].map(u => u * L.k);
    for (const u of stands) line(u - 0.1, u + 0.1, -26, TAXI.v, Y), line(u - 3, u + 3, -26.2, -25.9, Y), line(u - 9, u - 8.8, -34, -8, W), line(u + 8.8, u + 9, -34, -8, W);
    line(APRON.u0 + 4, APRON.u1 - 4, 24, 24.18, '#d8232a');
    // vagas dos carros e a via (na praia, a rede de ruas não a desenha)
    for (const p of L.parking) for (let u = p.u0 + 1; u <= p.u1; u += 2.7) if (Math.abs(u - (p.u0 + p.u1) / 2) > 4.5) line(u - 0.06, u + 0.06, p.v0 + 0.6, p.v0 + 5.6, W), line(u - 0.06, u + 0.06, p.v1 - 5.6, p.v1 - 0.6, W);
    if (this.site.raised) for (let u = ROAD.u0; u < ROAD.u1; u += 8) line(u, u + 4, ROAD.v - 0.06, ROAD.v + 0.06, Y, PAINT + 0.01);
    for (let i = 0; i < 6; i++) line(L.buildings.terminal.u - 3 + i * 1.1, L.buildings.terminal.u - 2.5 + i * 1.1, ROAD.v - 3.8, ROAD.v + 3.8, W, PAINT + 0.012);
  }

  // ------------------------------------------------------------------ terminal
  #terminal() {
    const T = this.layout.buildings.terminal, S = this.site, b = this.B.corpo.at(T.u, T.v), g = this.B.vidro.at(T.u, T.v), d = this.D.corpo.at(T.u, T.v), m = this.B.metal.at(T.u, T.v);
    const w = T.w, dz = T.d, front = dz / 2, back = -dz / 2;
    const lamp = this.D.aceso.at(T.u, T.v);
    if (S.style === 'colonial') {
      b.box(0, 0, 0, w, 5.4, dz - 5, S.wall), b.box(0, 0, 0, w + 0.3, 0.9, dz - 4.7, S.trim);
      b.box(0, 5.4, 0, 22, 3.4, dz - 3, S.wall), b.box(0, 8.6, 0, 23, 0.35, dz - 2, S.trim);
      const roof = (x0, x1, half, y0, h) => { b.prism(x0, x1, [[-half, y0], [half, y0], [0, y0 + h]], S.roof, S.wall); for (let x = x0 + 0.8; x < x1; x += 1.6) for (const s of [-1, 1]) d.bar([x, y0 + 0.05, s * half], [x, y0 + h + 0.03, 0], 0.16, '#8f4427'); };
      roof(-w / 2 - 0.8, -11.4, dz / 2 - 0.4, 5.4, 2.9), roof(11.4, w / 2 + 0.8, dz / 2 - 0.4, 5.4, 2.9), roof(-11.8, 11.8, dz / 2 - 0.2, 8.9, 3.4);
      for (const s of [-1, 1]) {
        // arcada: pilares, arcos em segmentos e a cobertura da varanda
        const z = s * (front - 0.5);
        for (let i = 0; i <= 14; i++) { const x = -w / 2 + i * 6; if (Math.abs(x) > 41.5) continue; b.box(x, 0, z, 0.75, 4.2, 0.75, S.wall), d.box(x, 0, z, 0.95, 0.5, 0.95, S.trim), d.box(x, 3.05, z, 0.95, 0.2, 0.95, S.trim); }
        for (let i = 0; i < 14; i++) { const x0 = -w / 2 + i * 6 + 0.37, x1 = x0 + 5.26, n = 8; for (let k = 0; k < n; k++) { const xa = x0 + (x1 - x0) * k / n, xb = x0 + (x1 - x0) * (k + 1) / n, ya = 3.1 + 1.25 * Math.sin(Math.PI * k / n), yb = 3.1 + 1.25 * Math.sin(Math.PI * (k + 1) / n), zf = z + s * 0.3; const q = [[xa, ya, zf], [xb, yb, zf], [xb, 5, zf], [xa, 5, zf]]; s > 0 ? b.quad(...q, S.wall) : b.quad(q[1], q[0], q[3], q[2], S.wall); } }
        const zz = s * (dz / 2 - 2.44);
        for (let i = 0; i < 14; i++) { const x = -w / 2 + i * 6 + 3; if (Math.abs(x) < 9 && i % 2) { g.box(x, 0.05, zz, 3, 3, 0.12, '#fff'); continue; } g.box(x, 1, zz, 1.9, 2.4, 0.12, '#fff'), d.box(x, 0.85, zz, 2.3, 0.15, 0.3, S.trim), d.box(x, 3.4, zz, 2.3, 0.15, 0.3, S.trim), d.box(x, 1, zz + s * 0.03, 0.08, 2.4, 0.16, WHITE); }
        for (const x of [-7, -2.4, 2.4, 7]) g.box(x, 5.95, s * (dz / 2 - 1.46), 2, 2, 0.12, '#fff');
        for (let x = -39; x <= 39; x += 12) lamp.box(x, 4.5, s * (front - 1.6), 0.5, 0.08, 0.5, WHITE);
      }
      b.box(0, 9, 0, 3.6, 5.6, 3.6, S.wall), b.box(0, 14.6, 0, 4.2, 0.3, 4.2, S.trim), b.cyl(0, 14.9, 0, 2.7, 0.05, 2.6, S.roof, 4);
      for (const [x, z] of [[0, 1.86], [0, -1.86]]) d.box(x, 11.4, z, 1.9, 1.9, 0.1, WHITE);
      this.#title(T, 8.02, front + 0.22 - 1.4, 17, 1.25, true);
    } else if (S.style === 'moderno') {
      g.box(0, 0.4, 0, w - 8, 5.6, dz - 7, '#fff'), b.box(0, 0, 0, w - 7.6, 0.4, dz - 6.6, S.trim);
      b.box(-w / 2 + 3, 0, 0, 5, 6.6, dz - 4, S.trim), b.box(w / 2 - 3, 0, 0, 5, 6.6, dz - 4, S.trim);
      b.box(0, 6, 0, w + 5, 1.15, dz + 7, S.roof, 0, true), b.box(0, 7.15, -1, w * 0.45, 2.1, dz * 0.5, S.wall), g.box(0, 7.5, -1, w * 0.455, 1.2, dz * 0.505, '#fff');
      for (let x = -w / 2 + 10; x <= w / 2 - 10; x += 1.4) { const k = Math.abs(x) < 6; if (!k) d.box(x, 0.4, dz / 2 - 3.1, 0.14, 5.6, 0.5, S.wall), d.box(x, 0.4, -dz / 2 + 3.1, 0.14, 5.6, 0.5, S.wall); }
      for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {               // pilares em V
        const x = -w / 2 + 4 + i * (w - 8) / 5, z = s * (dz / 2 + 1.6);
        b.bar([x, 0, z], [x - 2.4, 6, z], 0.55, S.wall), b.bar([x, 0, z], [x + 2.4, 6, z], 0.55, S.wall);
      }
      for (const s of [-1, 1]) for (let x = -36; x <= 36; x += 9) lamp.box(x, 5.92, s * (dz / 2 + 0.4), 1.2, 0.06, 0.3, WHITE);
      this.#title(T, 6.58, front + 3.56, 30, 0.95);
    } else {
      // cobertura em onda, com as duas fachadas de vidro
      const N = 26, arc = i => { const t = i / N; return [back - 3 + (dz + 6) * t, 5.8 + 3.6 * Math.sin(Math.PI * t) + 1.1 * Math.sin(Math.PI * 2 * t)]; };
      const top = Array.from({ length: N + 1 }, (_, i) => arc(i));
      for (let i = 0; i < N; i++) {
        const [z0, y0] = top[i], [z1, y1] = top[i + 1], X = w / 2 + 2.5;
        b.quad([-X, y0, z0], [-X, y1, z1], [X, y1, z1], [X, y0, z0], i % 6 === 3 ? S.trim : S.roof), b.quad([X, y0 - 0.55, z0], [X, y1 - 0.55, z1], [-X, y1 - 0.55, z1], [-X, y0 - 0.55, z0], '#b9bec0');
        for (const s of [-1, 1]) { const q = [[s * X, y0 - 0.55, z0], [s * X, y0, z0], [s * X, y1, z1], [s * X, y1 - 0.55, z1]]; s < 0 ? b.quad(...q.reverse(), S.trim) : b.quad(...q, S.trim); }
      }
      const roofY = z => { const t = (z - back + 3) / (dz + 6); return 5.25 + 3.6 * Math.sin(Math.PI * t) + 1.1 * Math.sin(Math.PI * 2 * t); };
      for (const s of [-1, 1]) { const z = s * (dz / 2 - 0.6), h = roofY(z); g.box(0, 0.3, z, w - 2, h - 0.3, 0.2, '#fff'); for (let x = -w / 2 + 2; x < w / 2; x += 3.2) d.box(x, 0.3, z + s * 0.14, 0.12, h - 0.3, 0.2, '#dfe4e6'); d.box(0, 3.2, z + s * 0.16, w - 2, 0.14, 0.2, '#dfe4e6'); }
      for (const s of [-1, 1]) for (let i = 0; i < 12; i++) { const z0 = -dz / 2 + 0.6 + i * (dz - 1.2) / 12, z1 = z0 + (dz - 1.2) / 12, x = s * (w / 2 - 1), q = [[x, 0, z0], [x, 0, z1], [x, roofY(z1), z1], [x, roofY(z0), z0]]; s > 0 ? b.quad(q[1], q[0], q[3], q[2], S.wall) : b.quad(...q, S.wall); }
      for (const s of [-1, 1]) for (let x = -w / 2 + 4; x <= w / 2 - 4; x += 15.2) m.bar([x, 0, s * (dz / 2 + 1)], [x, roofY(s * (dz / 2 + 1)), s * (dz / 2 + 2)], 0.35, S.trim);
      b.box(0, 0, 0, w - 1.6, 0.3, dz - 0.8, '#8c9194');
      this.#title(T, 4.55, front - 0.2, 26, 1.1);
    }
    for (const s of [-1, 1]) this.inner.panel(T.u + s * 14, 3.6, T.v - front - (S.style === 'moderno' ? 3.2 : 0.7), 4.2, 0.9, Math.PI, this.R[s > 0 ? 'embarque' : 'desembarque']);
  }

  /** Nome do aeroporto nas duas fachadas. */
  #title(T, y, z, w, h, narrow = false) {
    for (const s of [-1, 1]) {
      this.signs.panel(T.u, y, T.v + s * z, w, h, s > 0 ? 0 : Math.PI, this.R.nome);
      if (!narrow) this.signs.panel(T.u + s * (w / 2 + 2.4), y, T.v + s * z, 3, h, s > 0 ? 0 : Math.PI, this.R.codigo);
    }
  }

  // ------------------------------------------------------------------ torre
  #tower() {
    const T = this.layout.buildings.torre, S = this.site, b = this.B.corpo.at(T.u, T.v), g = this.B.vidro.at(T.u, T.v), m = this.B.metal.at(T.u, T.v), d = this.D.corpo.at(T.u, T.v);
    const H = T.h - 6, wall = S.wall, trim = S.trim;
    b.box(0, 0, 0, T.w, 3.6, T.d, wall), b.box(0, 3.6, 0, T.w + 0.5, 0.3, T.d + 0.5, trim), g.box(0, 1, T.d / 2, 5, 1.6, 0.1, '#fff');
    if (S.tower === 'quadrada') {
      b.box(0, 3.9, 0, 5.4, H - 3.9, 5.4, wall);
      for (const x of [-2.75, 2.75]) for (const z of [-2.75, 2.75]) b.box(x, 3.9, z, 0.5, H - 3.9, 0.5, trim);
      for (let y = 6; y < H - 2; y += 3.4) for (const s of [-1, 1]) g.box(0, y, s * 2.72, 1.2, 1.7, 0.08, '#fff');
      b.box(0, H, 0, 8.6, 0.5, 8.6, trim, 0, true), g.cyl(0, H + 0.5, 0, 4.6, 5.3, 2.9, '#fff', 4), b.cyl(0, H + 3.4, 0, 6.6, 0.2, 2.6, S.roof, 4);
    } else if (S.tower === 'redonda') {
      b.cyl(0, 3.9, 0, 2.9, 2.5, H - 3.9, wall, 20);
      for (let y = 7; y < H - 2; y += 4) b.cyl(0, y, 0, 2.95, 2.95, 0.45, trim, 20);
      b.cyl(0, H - 1.6, 0, 2.5, 5.2, 1.6, wall, 20), b.cyl(0, H, 0, 5.4, 5.4, 0.45, trim, 20), g.cyl(0, H + 0.45, 0, 4.3, 5, 2.9, '#fff', 12), b.cyl(0, H + 3.35, 0, 5.7, 5.3, 0.7, S.roof, 20);
    } else {
      const R = [[3.3, 3.9], [2.1, 9], [1.8, H * 0.6], [2.4, H - 3], [5.2, H]];
      for (let i = 0; i < R.length - 1; i++) b.cyl(0, R[i][1], 0, R[i][0], R[i + 1][0], R[i + 1][1] - R[i][1], i === 3 ? trim : wall, 16, false);
      b.cyl(0, H, 0, 5.6, 5.6, 0.4, trim, 16), g.cyl(0, H + 0.4, 0, 4.4, 5.3, 3, '#fff', 8), b.cyl(0, H + 3.4, 0, 6, 5.2, 0.6, S.roof, 16);
    }
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2, a2 = (k + 1) / 12 * Math.PI * 2, r = 5.35; d.bar([Math.sin(a) * r, H + 1.45, Math.cos(a) * r], [Math.sin(a2) * r, H + 1.45, Math.cos(a2) * r], 0.07, '#d5dadd'); }
    m.cyl(0, H + 4, 0, 0.09, 0.05, 5, '#c9ced1', 6), m.cyl(1.4, H + 4, 0.8, 0.06, 0.04, 3.2, '#c9ced1', 6), m.box(-1.6, H + 4, 0, 0.3, 1.1, 0.3, '#c9ced1'), m.box(-1.6, H + 5, 0, 2.6, 0.5, 0.35, '#e9ecee');
    this.beacon = [T.u, H + 9.2, T.v];
  }

  // ------------------------------------------------------------------ hangares e loja (AirportBuildings.js)
  #saleSign(h) {
    const u = h.u, sale = new PanelBuf().panel(u, 2.6, FRONT + 1.46, 4.2, 1.7, 0, this.R.venda).panel(u, 2.6, FRONT - HANGAR.d - 0.2, 4.2, 1.7, Math.PI, this.R.venda).mesh(this.materials.placa);
    sale.visible = false;
    this.base.add(sale);
    this.sale.set(h.id, sale);
  }

  // ------------------------------------------------------------------ bombeiros, combustível, pátio e entrada
  #services() {
    const F = this.layout.buildings.bombeiros, C = this.layout.buildings.combustivel, S = this.site;
    let b = this.B.corpo.at(F.u, F.v), d = this.D.corpo.at(F.u, F.v);
    b.box(0, 0, 0, F.w, F.h - 0.6, F.d, S.wall), b.box(0, F.h - 0.6, 0, F.w + 1, 0.6, F.d + 1.4, S.roof === '#a5502f' ? S.trim : S.roof, 0, true);
    for (const x of [-9.5, 0, 9.5]) { b.box(x, 0, F.d / 2 + 0.03, 7.6, 4.6, 0.1, '#b3231f'); for (let y = 0.9; y < 4.4; y += 0.9) d.box(x, y, F.d / 2 + 0.1, 7.6, 0.05, 0.05, '#7d1512'); }
    this.signs.panel(F.u, 5.55, F.v + F.d / 2 + 0.06, 11, 1.3, 0, this.R.bombeiros);
    const m = this.B.metal.at(C.u, C.v);
    this.B.corpo.at(C.u, C.v).box(0, 0, 0, C.w, 0.35, C.d, '#8f8c85');
    for (const z of [-2.1, 2.1]) {
      const n = 14, R = (k, x, r = 1.5) => { const a = k / n * Math.PI * 2; return [x, 2.3 + Math.sin(a) * r, z + Math.cos(a) * r]; };
      for (let k = 0; k < n; k++) m.quad(R(k + 1, -4.6), R(k, -4.6), R(k, 4.6), R(k + 1, 4.6), '#e9ecee'), m.tri([4.6, 2.3, z], R(k + 1, 4.6), R(k, 4.6), '#d3d8db'), m.tri([-4.6, 2.3, z], R(k, -4.6), R(k + 1, -4.6), '#d3d8db');
      for (const x of [-3, 3]) m.box(x, 0.35, z, 0.4, 0.8, 2.2, '#8d9498');
    }
    this.signs.panel(C.u, 4.6, C.v + C.d / 2 + 0.1, 5, 1.1, 0, this.R.combustivel);
    // tratorzinho e carretas de bagagem, calços e cones junto ao terminal
    d = this.D.metal.at(this.layout.buildings.terminal.u + 30 * this.layout.k, -42, 0.5);
    d.box(0, 0.35, 0, 1.4, 0.8, 2.6, '#e8b81c'), d.box(0, 1.15, -0.5, 1.3, 0.9, 0.9, '#2b2f33');
    for (const z of [-3.4, -6.4]) d.box(0, 0.4, z, 1.5, 0.12, 2.4, '#8d9498'), d.box(0.1, 0.52, z, 1.2, 0.6, 1.8, z < -5 ? '#6b4a35' : '#34506b');
    for (const [x, z] of [[-0.6, 0.9], [0.6, 0.9], [-0.6, -0.9], [0.6, -0.9], [-0.6, -3], [0.6, -3], [-0.6, -6], [0.6, -6]]) d.box(x, 0, z, 0.25, 0.5, 0.5, '#17181a');
    d.at(0, 0);
    for (const h of this.layout.hangars) for (const s of [-1, 1]) d.cyl(h.u + s * (HANGAR.w / 2 + 3.2), 0, FRONT + 3.1, 0.24, 0.05, 0.75, '#ee5a1c', 8);
  }

  #yard() {
    const L = this.layout, m = this.B.metal.at(0, 0), d = this.D.metal.at(0, 0), lamps = this.map.lamps, up = this.B.aceso.at(0, 0);
    // refletores do pátio e postes do estacionamento: só o brilho (as lâmpadas iluminam os carros pela grade)
    const mast = (u, v, h, side) => {
      m.cyl(u, 0, v, 0.28, 0.14, h, '#aeb5b9', 8), m.box(u, h, v, 3.2, 0.35, 0.4, '#6d767b');
      for (const k of [-1, 0, 1]) up.box(u + k, h - 0.12, v + side * 0.25, 0.7, 0.3, 0.16, WHITE);
      const p = L.toWorld(u, v + side * 8);
      lamps.add(p.x, this.y + h, p.z, 30);
      this.points.add(u, h, v + side * 0.5, 1, 0.94, 0.8);
      const q = L.toWorld(u, v);
      this.map.addObstacle([q.x, q.z, L.c, L.s, 0.3, 0.3, this.y + h + 0.4]);
    };
    for (const [u, v] of [[-137, 2.9], [-74.4, 1.4], [82, 1.4], [142, 1.4], [186, 1.4]]) mast(u * L.k, FRONT + v, 15, 1);
    for (const p of L.parking) for (const u of [p.u0 + 6, p.u1 - 6]) mast(u, p.v0 - 1.2, 8, 1);
    // placas do taxiamento e da pista
    const sign = (u, v, w, rect, yaw) => { this.inner.panel(u, 0.85, v, w, 0.9, yaw, rect), this.inner.panel(u, 0.85, v, w, 0.9, yaw + Math.PI, rect), d.box(u, 0, v, w * 0.8, 0.4, 0.1, '#17181a', yaw); };
    TAXI.links.forEach((l, i) => { sign(l + 11.5, 58, 2.6, this.R.pistaA, Math.PI), sign(l + 11.5, 49.5, 1.6, this.R['taxi' + 'ABCD'[i]], Math.PI); });
    // portão de serviço (sempre aberto) e a placa da entrada
    const s = this.layout.serviceU;
    this.inner.panel(s + SERVICE.half + 2.4, 2.3, ROAD.v + 6.5, 3.4, 0.75, Math.PI, this.R.servico);
    for (const e of [-1, 1]) d.box(s + e * (SERVICE.half + 0.4), 0, FRONT - 14, 0.5, 1.1, 0.5, '#f0b91c');
    d.bar([s - SERVICE.half - 0.4, 1.1, FRONT - 14], [s - SERVICE.half - 0.9, 6.2, FRONT - 14], 0.12, '#d8232a');
    const a = this.site.access.u;
    this.signs.panel(a + 8.5, 3.6, -LOT.hv - 3, 6.4, 1.35, Math.PI, this.R.entrada), m.cyl(a + 6.2, 0, -LOT.hv - 2.9, 0.09, 0.09, 4.3, '#8d9498', 6), m.cyl(a + 10.8, 0, -LOT.hv - 2.9, 0.09, 0.09, 4.3, '#8d9498', 6);
    // PAPI: caixas ao lado da pista (as luzes mudam de cor em update)
    for (const e of [-1, 1]) for (let k = 0; k < 4; k++) d.box(e * (RUNWAY.hu - 170), 0.1, RUNWAY.v + e * -(RUNWAY.half + 6 + k * 3), 1.1, 0.5, 1.2, '#d0632a');
  }

  #fence() {
    const L = this.layout, m = this.D.metal.at(0, 0), gate = this.site.access.u, hu = LOT.hu, hv = LOT.hv, H = 2.2;
    const run = (u0, v0, u1, v1) => {
      const l = Math.hypot(u1 - u0, v1 - v0), n = Math.max(1, Math.round(l / 9));
      for (let i = 0; i <= n; i++) m.box(u0 + (u1 - u0) * i / n, 0, v0 + (v1 - v0) * i / n, 0.09, H + 0.15, 0.09, '#8d9498');
      m.bar([u0, H, v0], [u1, H, v1], 0.06, '#8d9498');
      for (let i = 0; i < n; i++) this.net.panel(u0 + (u1 - u0) * (i + 0.5) / n, H / 2, v0 + (v1 - v0) * (i + 0.5) / n, l / n, H, Math.abs(v1 - v0) < 0.1 ? 0 : Math.PI / 2, [0, 0, l / n / 0.32, H / 0.32]);
      const flat = Math.abs(v1 - v0) < 0.1, k = Math.max(1, Math.round(l / 60));
      for (let i = 0; i < k; i++) {
        const p = L.toWorld(u0 + (u1 - u0) * (i + 0.5) / k, v0 + (v1 - v0) * (i + 0.5) / k), half = l / k / 2;
        this.map.addObstacle([p.x, p.z, L.c, L.s, flat ? half : 0.12, flat ? 0.12 : half, this.y + H]);
      }
    };
    run(-hu, -hv, gate - 6.5, -hv), run(gate + 6.5, -hv, hu, -hv), run(-hu, hv, hu, hv), run(-hu, -hv, -hu, hv), run(hu, -hv, hu, hv);
  }

  // ------------------------------------------------------------------ luzes
  #lights() {
    const P = this.points, R = RUNWAY, y = 0.35;
    for (let u = -R.hu; u <= R.hu; u += 46) for (const s of [-1, 1]) { const last = Math.abs(u) > R.hu - 200; P.add(u, y, R.v + s * (R.half + 0.8), 1, last ? 0.75 : 0.95, last ? 0.3 : 0.85); }
    for (const e of [-1, 1]) {
      for (let k = -4; k <= 4; k++) P.add(e * (R.hu + 1.5), y, R.v + k * 4, 0.1, 1, 0.35), P.add(e * (R.hu + R.stop + 1), y, R.v + k * 4, 1, 0.12, 0.08);
      for (let k = 1; k <= 2; k++) for (const s of [-1, 0, 1]) P.add(e * (R.hu + R.stop + k * 7), 0.5, R.v + s * 2, 1, 1, 0.9);
    }
    for (let u = -450; u <= 450; u += 30) for (const s of [-1, 1]) if (!(s > 0 && TAXI.links.some(l => Math.abs(u - l) < 12)) && !(s < 0 && Math.abs(u) < 216)) P.add(u, 0.3, TAXI.v + s * (TAXI.half + 0.6), 0.15, 0.35, 1);
    this.papi = [-1, 1].map(e => ({ e, u: e * (R.hu - 170), at: [0, 1, 2, 3].map(k => P.add(e * (R.hu - 170), 0.55, R.v + e * -(R.half + 6 + k * 3), 1, 1, 1)) }));
    this.beaconAt = P.add(...this.beacon, 1, 1, 1);
  }

  #windsock() {
    const m = new Mesh(new ConeGeometry(0.5, 3.4, 10, 1, true).rotateZ(Math.PI / 2).translate(1.7, 0, 0), new MeshStandardMaterial({ color: 0xf0641e, side: 2, roughness: 0.8 }));
    const post = new ColorBuf().cyl(0, 0, 0, 0.12, 0.08, 6.4, '#e9ecee', 8).mesh(this.materials.metal, { cast: false });
    this.sock = new Group();
    this.sock.position.set(-240 * this.layout.k, 6.3, 60), post.position.set(-240 * this.layout.k, 0, 60);
    this.sock.add(m);
    this.detail.add(post, this.sock);
  }

  // ------------------------------------------------------------------ por quadro
  unfreeze() {
    this.sock.traverse(o => { o.matrixAutoUpdate = o.matrixWorldAutoUpdate = true; });
  }

  /** Abre ou fecha a porta de um hangar (animada em update). */
  setDoor(id, open) { const d = this.buildings.door(id); if (d) d.target = open ? 1 : 0; }
  doorOpen(id) { return (this.buildings.door(id)?.open ?? 0) > 0.8; }
  setForSale(id, on) { const s = this.sale.get(id); if (s) s.visible = on; }

  update(t, camera) {
    const dt = Math.min(0.1, Math.max(0, t - (this.last ?? t))), c = camera.position, p = this.layout.toLocal(c.x, c.z);
    this.last = t;
    const far = Math.hypot(Math.max(0, Math.abs(p.u) - LOT.hu), Math.max(0, Math.abs(p.v) - LOT.hv)), h = c.y - this.y;
    const town = Math.hypot(Math.max(0, Math.abs(p.u) - 220), p.v + 60, h);      // distância até a fileira de prédios
    this.root.visible = far < (this.viewDistance || 1200);
    if (!this.root.visible) return;
    this.detail.visible = town < DETAIL;
    const cast = town < SHADOW;
    if (cast !== this.casting) { this.casting = cast; for (const m of this.casters) m.castShadow = cast; }
    this.buildings.update(dt, { u: p.u, v: p.v, y: h > 12 ? h - 12 : 0 }, this.audio);
    this.sock.rotation.y = 0.5 + Math.sin(t * 0.7) * 0.12, this.sock.rotation.z = -0.12 + Math.sin(t * 2.3) * 0.05;
    // PAPI: vermelho abaixo da rampa, branco acima (2 e 2 na rampa de ~3,5°); farol da torre
    const col = this.pointMesh.geometry.attributes.color;
    let dirty = false;
    for (const s of this.papi) {
      const dist = Math.max(30, Math.hypot(p.u - s.u, p.v - RUNWAY.v)), ang = h / dist;
      s.at.forEach((i, k) => { const white = ang > 0.044 + k * 0.011 ? 1 : 0; if (col.getY(i) !== (white || 0.08)) col.setXYZ(i, 1, white || 0.08, white || 0.05), dirty = true; });
    }
    const flash = Math.floor(t * 1.2) % 2, on = (t * 1.2) % 1 < 0.35;
    const want = on ? (flash ? 1 : 0.2) : 0;
    if (col.getX(this.beaconAt) !== want) col.setXYZ(this.beaconAt, want, on ? 1 : 0, on ? (flash ? 0.95 : 0.4) : 0), dirty = true;
    if (dirty) col.needsUpdate = true;
  }

  setNight(night) {
    this.night = night;
    const M = this.materials;
    if (!M) return;
    M.night.value = night ? 1 : 0;
    this.buildings.setDaylight(...(this.daylight || [night ? 0 : 1, 0]));
    M.vidro.emissiveIntensity = night ? 0.55 : 0;
    M.placa.emissiveIntensity = night ? 0.8 : 0.05;
    M.aceso.color.setHex(night ? 0xfff0cf : 0xf4f2ea);
    this.pointMesh.material.opacity = night ? 1 : 0.35;
    this.pointMesh.material.size = night ? 5.5 : 2.6;
  }

  /** Ciclo de dia e noite: a luz natural dos interiores muda aos poucos. null: volta ao dia ou noite fixos. */
  setDaylight(light, tint) {
    this.daylight = light === null ? null : [light, tint];
    this.buildings?.setDaylight(...(this.daylight || [this.night ? 0 : 1, 0]));
  }

  // ------------------------------------------------------------------ mapas
  drawGround(g, P) {
    const L = this.layout, poly = (u0, u1, v0, v1, color) => {
      g.fillStyle = color, g.beginPath();
      [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].forEach(([u, v], i) => { const w = L.toWorld(u, v), [x, y] = P(w.x, w.z); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.closePath(), g.fill();
    };
    poly(-LOT.hu, LOT.hu, -LOT.hv, LOT.hv, this.site.raised ? '#6d7f5a' : 'rgba(88,104,84,.85)');
    poly(-460, 460, TAXI.v - TAXI.half, TAXI.v + TAXI.half, '#8b9096'), poly(APRON.u0, APRON.u1, APRON.v0, APRON.v1, '#a5a9ad');
    for (const l of TAXI.links) poly(l - 8, l + 8, TAXI.v, RUNWAY.v, '#8b9096');
    poly(-RUNWAY.hu, RUNWAY.hu, RUNWAY.v - RUNWAY.half, RUNWAY.v + RUNWAY.half, '#2d3035');
    for (let u = -400; u < 400; u += 80) poly(u, u + 45, RUNWAY.v - 1.6, RUNWAY.v + 1.6, '#ffffff');
  }

  drawMapTop(g, P, k) {
    const c = this.layout.toWorld(0, -60), [x, y] = P(c.x, c.z), r = Math.max(9, 30 * k);
    g.fillStyle = '#1f6fb5', g.strokeStyle = '#ffffff', g.lineWidth = 1.5;
    g.beginPath(), g.arc(x, y, r, 0, 7), g.fill(), g.stroke();
    g.fillStyle = '#ffffff', g.textAlign = 'center', g.textBaseline = 'middle', g.font = `${r * 1.35}px Arial, sans-serif`, g.fillText('✈', x, y + r * 0.08);
  }

  dispose() {
    this.buildings?.dispose();
    disposeObject3D(this.root);
    for (const m of Object.values(this.materials || {})) m.dispose?.();
  }
}

export { AirportLayout };
