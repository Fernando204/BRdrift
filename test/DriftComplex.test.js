import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/environment/maps/highway/DriftLayout.js';
import { DriftCollision } from '../src/environment/maps/highway/DriftCollision.js';
import { driftWorkshopFrame, driftWorkshopRects, driftWorkshopSolids, DRIFT_GARAGE } from '../src/environment/workshop/DriftWorkshopLayout.js';
import { ENTRY_ZONE, GATE_POINT, LIFT_POINT, EXIT_POINT, PIRAPORA_FRAME } from '../src/environment/workshop/WorkshopLayout.js';
import { MOUTH as TREVO_MOUTH, auxWidth, reach } from '../src/environment/maps/highway/Interchange.js';
import { EXITS, JUNCTIONS, exitAuxWidth } from '../src/environment/maps/ExitRamps.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';

// Ilha do Drift (complexo de drift da Rodovia do Mar): traçado, piso, acesso, colisões, público e oficina.
const { ring, polar, toPolar, wrap, CENTER, surfaceKind, PAVED } = L;
const { PI, abs, hypot, sin, cos, atan2, min, max } = Math, TAU = PI * 2;
const solids = new DriftCollision(driftWorkshopRects(L.WORKSHOP_SITE));
const turns = Array.from({ length: 720 }, (_, i) => i / 720 * TAU);
/** O maior carro do jogo: o que cabe para ele cabe para todos. */
const CARS = Object.values(VEHICLES).map(v => v.bodyHalfSize).filter(Boolean);
const CAR = [max(...CARS.map(b => b[0])), max(...CARS.map(b => b[1]))];

/** Um carro (caixa) toca em alguma coisa em (u, v) com o rumo h? */
function hits(u, v, h, box = CAR) {
  for (const o of solids.near(u, v) || []) if (solids.hit(o, u, v, h, box, 0)) return o;
  return null;
}
/** Percorre os pontos [u, v] de meio em meio metro, com o rumo do trecho. */
function drive(pts, visit) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [u0, v0] = pts[i], [u1, v1] = pts[i + 1], d = hypot(u1 - u0, v1 - v0), h = atan2(u1 - u0, v1 - v0), n = max(1, Math.ceil(d / 0.5));
    if (d < 1e-6) continue;
    for (let k = 0; k <= n; k++) visit(u0 + (u1 - u0) * k / n, v0 + (v1 - v0) * k / n, h);
  }
}
/** O caminho está livre e todo no asfalto? */
function assertClear(pts, name, { paved = true, box = CAR } = {}) {
  drive(pts, (u, v, h) => {
    const o = hits(u, v, h, box), where = `${name} em (${u.toFixed(1)}, ${v.toFixed(1)})`;
    assert.equal(o, null, `${where}: bate em ${o?.tag}`);
    if (paved) assert.ok(PAVED[surfaceKind(u, v)], `${where}: piso ${surfaceKind(u, v)}`);
  });
}
const lap = (k, from = 0, to = TAU, n = 360) => Array.from({ length: n + 1 }, (_, i) => { const phi = from + (to - from) * i / n, p = polar(phi, ring.rc(phi) + ring.hw(phi) * k); return [p.u, p.v]; });

test('a pista é um anel grande e largo, que não é um círculo perfeito', () => {
  const rc = turns.map(ring.rc), width = turns.map(p => ring.hw(p) * 2);
  assert.ok(min(...rc) > 95 && max(...rc) < 135, `raio de ${min(...rc).toFixed(0)} a ${max(...rc).toFixed(0)} m`);
  assert.ok(max(...rc) - min(...rc) > 15, 'raio variável');
  assert.ok(min(...width) >= 20 && max(...width) - min(...width) > 4, `largura de ${min(...width).toFixed(1)} a ${max(...width).toFixed(1)} m`);
  const pts = lap(0);
  const length = pts.reduce((s, p, i) => s + (i ? hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
  assert.ok(length > 700 && length < 800, `volta de ${length.toFixed(0)} m`);
  // raio de curva de verdade (não o do anel): trechos rápidos e fechados
  const R = pts.slice(0, -1).map((_, i) => {
    const n = pts.length - 1, a = pts[(i - 4 + n) % n], b = pts[i], c = pts[(i + 4) % n];
    const t = wrap(atan2(c[0] - b[0], c[1] - b[1]) - atan2(b[0] - a[0], b[1] - a[1]));
    return hypot(c[0] - a[0], c[1] - a[1]) / 2 / t;
  });
  const tight = min(...R.filter(r => r > 0));
  assert.ok(tight > 30 && tight < 85, `curva mais fechada: ${tight.toFixed(0)} m`);
  assert.ok(R.some(r => r < 0 || r > 200), 'há um trecho quase reto ou que dobra para o outro lado');
});

test('as bordas da pista são suaves e o muro fica depois da área de escape', () => {
  const step = TAU / turns.length;
  for (const phi of turns) {
    for (const k of ['ri', 're', 'ra', 'rb']) assert.ok(abs(ring[k](phi + step) - ring[k](phi)) < 0.9, `${k} tem um salto em ${phi.toFixed(2)}`);
    assert.ok(ring.ra(phi) - ring.re(phi) > 6, 'área de escape asfaltada');
    assert.ok(ring.rb(phi) - ring.ra(phi) >= 1.3, 'folga até o muro');
  }
  for (const g of L.GRAVEL) assert.equal(surfaceKind(...Object.values(polar(g.phi, ring.ra(g.phi) + 2))), 'brita');
});

test('dá para fazer a volta inteira por dentro, no meio e por fora, e girar 360° no pátio', () => {
  for (const k of [-0.75, 0, 0.75]) {
    const pts = lap(k);
    assertClear(pts, `volta (${k})`);
    assertClear(pts.toReversed(), `volta ao contrário (${k})`);
  }
  // atravessado, como num drift, a volta toda
  for (const phi of turns) for (const a of [0.7, -0.9, PI / 2]) {
    const p = polar(phi, ring.rc(phi));
    assert.equal(hits(p.u, p.v, phi + PI / 2 + a), null, `atravessado em ${phi.toFixed(2)}`);
  }
  assert.ok(L.PAD.r >= 30);
  for (let r = L.XMAS_TREE.base + 0.2 + Math.hypot(...CAR); r <= L.PAD.r - 4; r += 3) for (let a = 0; a < TAU; a += 0.3) {
    const u = L.PAD.u + sin(a) * r, v = L.PAD.v + cos(a) * r;
    assert.equal(surfaceKind(u, v), 'pista');
    assert.equal(hits(u, v, a * 3), null, 'pátio livre em volta da árvore');
  }
});

test('as ligações do miolo emendam no anel e no pátio, sem grama no caminho', () => {
  assert.ok(L.LINKS.length >= 3);
  for (const link of L.LINKS) {
    const pts = link.pts.map(p => [p.u, p.v]);
    assertClear(pts, link.name);
    drive(pts, (u, v) => assert.equal(surfaceKind(u, v), 'pista', link.name));
    for (const p of link.pts) assert.ok(p.half >= 7.4, 'largura para derrapar');
  }
});

test('do trevo até a pista o asfalto é contínuo, e todos os lugares se ligam por rua', () => {
  assert.equal(L.MOUTH, TREVO_MOUTH, 'a avenida começa onde o trevo acaba');
  assert.equal(L.FLOOR_Y, 0.04, 'mesma altura do asfalto da rodovia');
  for (const side of [-2.4, 0, 2.4]) assertClear([[side, L.MOUTH - 1], [side, CENTER.v - ring.rc(PI)]], `avenida (${side})`);
  const B = L.BOULEVARD.v, at = ([a, b]) => (a + b) / 2;
  for (const t of L.LOT.throats) assertClear([[0, B], [t[0] > 150 ? 145 : at(t), B]], 'bulevar'), assertClear([[at(t), B - 3], [at(t), 246]], 'entrada do estacionamento');
  for (const t of L.PADDOCK.throats) assertClear([[at(t), B - 3], [at(t), 247]], 'entrada do pátio das equipes');
  assertClear(L.SERVICE_ROAD.map(p => [p.u, p.v]), 'via de serviço');
  const g = L.SERVICE_GATE.phi;
  assertClear([L.SERVICE_R, ring.rc(g)].map(r => { const p = polar(g, r); return [p.u, p.v]; }), 'portão de serviço');
});

test('o piso responde em todo o terreno cercado e só nele', () => {
  const kinds = new Set();
  for (let u = -196; u <= 196; u += 4) for (let v = L.PERIM.v0 + 2; v < CENTER.v + L.PERIM.r; v += 4) {
    const kind = surfaceKind(u, v);
    if (L.inPerimeter(u, v)) assert.ok(kind in PAVED, `(${u}, ${v}): ${kind}`), kinds.add(kind);
    else assert.equal(kind, null);
  }
  assert.deepEqual([...kinds].sort(), Object.keys(PAVED).sort());
  assert.equal(surfaceKind(30, 150), null, 'a rodovia não é do complexo');
});

test('muros e cerca: não há por onde sair, a não ser pela entrada', () => {
  // da pista para fora: em todo ângulo há muro, menos nos dois portões
  let open = 0;
  for (const phi of turns) {
    let wall = false;
    for (let r = ring.re(phi); r < ring.rb(phi) + 1.5 && !wall; r += 0.2) { const p = polar(phi, r); wall = !!solids.blocked(p.u, p.v, 0.2); }
    if (!wall) assert.ok(L.inGateGap(phi), `buraco no muro em ${phi.toFixed(2)}`), open++;
  }
  assert.ok(open > 8 && open < 80, 'os portões estão abertos');
  // cerca: do meio para fora, em todas as direções
  for (const phi of turns) {
    let hit = false;
    for (let r = 120; r < 420 && !hit; r += 0.2) { const p = polar(phi, r); if (!L.inPerimeter(p.u, p.v, -1.2)) hit = !!solids.blocked(p.u, p.v, 0.2); if (!hit && !L.inPerimeter(p.u, p.v, 3)) break; }
    if (!hit) assert.ok(abs(wrap(phi - PI)) < 0.03, `a cerca não fecha em ${phi.toFixed(2)}`);
  }
});

test('um carro que bate no muro é parado e devolvido para dentro, sem enroscar nas emendas', () => {
  for (const phi of turns.filter((_, i) => i % 6 === 0)) {
    if (L.inGateGap(phi) || L.inGateGap(phi + 0.03) || L.inGateGap(phi - 0.03)) continue;
    for (const angle of [0.25, 1.2]) for (const dir of [1, -1]) for (const box of [CAR, [0.82, 2.12]]) {   // raspando e quase de frente, nos dois sentidos
      const start = polar(phi, ring.rc(phi)), pos = { u: start.u, v: start.v }, h = phi + dir * (PI / 2 - angle);
      for (let i = 0; i < 700; i++) {
        pos.u += sin(h) * 0.25, pos.v += cos(h) * 0.25;                   // 15 m/s a 60 passos por segundo
        for (let k = 0; k < 3; k++) if (!solids.resolve(pos, h, box, 0, (nu, nv, d) => assert.ok(d < 0.35 && Number.isFinite(nu + nv), `empurrão de ${d.toFixed(2)} m em ${toPolar(pos.u, pos.v).phi.toFixed(2)}`))) break;
        const p = toPolar(pos.u, pos.v);
        if (L.inGateGap(p.phi)) break;                                    // saiu raspando até o portão
        assert.ok(p.r < ring.rb(p.phi) - box[0] + 0.35, `atravessou o muro em ${p.phi.toFixed(2)}`);
      }
    }
  }
});

test('arquibancadas: seguem boa parte da volta, sem invadir pista, portões nem uma à outra', () => {
  assert.ok(L.STANDS.length >= 24, `${L.STANDS.length} módulos`);
  assert.ok(L.CAPACITY > 5000, `${L.CAPACITY} lugares`);
  const covered = L.STANDS.length * 2 * Math.atan(L.STAND.width / 2 / 158);
  assert.ok(covered / TAU > 0.5, `${(covered / TAU * 100).toFixed(0)}% da volta`);
  for (const m of L.STANDS) {
    for (let x = -9.5; x <= 9.5; x += 1) for (const z of [0, m.depth]) {
      const p = L.standPoint(m, x, z), q = toPolar(p.u, p.v);
      assert.ok(q.r > ring.rb(q.phi) + 1.5, 'atrás do muro e da tela');
      assert.ok(abs(p.u) > L.GATE.open || p.v > CENTER.v, 'fora do portão da pista');
      assert.notEqual(surfaceKind(p.u, p.v), 'rua', `módulo ${m.index} em cima de uma rua`);
      assert.ok(solids.blocked(p.u, p.v, 0.3), 'sólida');
    }
    // de frente para a pista: o olhar de cada fileira passa por cima do muro (0,98 m)
    const back = L.standPoint(m, 0, 5), look = atan2(m.u - back.u, m.v - back.v);
    assert.ok(cos(look - atan2(CENTER.u - m.u, CENTER.v - m.v)) > 0.95);
    assert.ok(L.rowY(0) > 0.98);
    for (const n of L.STANDS) if (n.index > m.index) assert.ok(hypot(m.u - n.u, m.v - n.v) > L.STAND.width - 0.6, `módulos ${m.index} e ${n.index}`);
  }
});

test('nenhum carro entra nos vãos entre os módulos das arquibancadas', () => {
  for (const g of L.STAND_GATES) for (let k = 0; k <= 10; k++) {
    const u = g[0] + (g[2] - g[0]) * k / 10, v = g[1] + (g[3] - g[1]) * k / 10, d = hypot(g[2] - g[0], g[3] - g[1]);
    assert.ok(solids.blocked(u, v, 0.1), 'gradil sem furos');
    // vindo de trás, quase de frente para o vão, o carro para antes
    const nu = -(g[3] - g[1]) / d, nv = (g[2] - g[0]) / d, out = nu * (u - CENTER.u) + nv * (v - CENTER.v) > 0 ? 1 : -1;
    const pos = { u: u + nu * out * 8, v: v + nv * out * 8 }, h = atan2(-nu * out, -nv * out);
    for (let i = 0; i < 80; i++) {
      pos.u += sin(h) * 0.25, pos.v += cos(h) * 0.25;
      for (let j = 0; j < 3 && solids.resolve(pos, h, [0.82, 2.12], 0, () => {}); j++);
    }
    assert.ok((nu * (pos.u - u) + nv * (pos.v - v)) * out > 1.8, 'o carro atravessou o gradil');
  }
  assert.ok(L.STAND_GATES.length > 20);
});

test('público: um por assento, espalhado, com gente sentada e de pé, sempre igual', () => {
  const crowd = L.standCrowd();
  assert.ok(crowd.length > 600 && crowd.length < L.CAPACITY * 0.4, `${crowd.length} pessoas`);
  const standing = crowd.filter(p => p.standing).length / crowd.length;
  assert.ok(standing > 0.04 && standing < 0.3, `${(standing * 100).toFixed(0)}% de pé`);
  const per = L.STANDS.map(() => 0), seats = new Set();
  for (const p of crowd) {
    per[p.module]++;
    const m = L.STANDS[p.module], du = p.u - m.u, dv = p.v - m.v, x = du * cos(m.phi) - dv * sin(m.phi), z = du * sin(m.phi) + dv * cos(m.phi);
    assert.ok(abs(x) < L.STAND.width / 2 && z > 0.5 && z < m.depth, 'dentro da arquibancada');
    const row = Math.round((p.y - L.STAND.base) / L.STAND.rise), key = `${p.module}:${row}:${Math.round(x / L.STAND.seat * 2)}`;
    assert.ok(abs(L.rowY(row) - p.y) < 1e-6 && row >= 0 && row < m.rows, 'pisa num degrau');
    assert.ok(!seats.has(key), 'dois no mesmo assento'), seats.add(key);
    assert.ok(cos(p.h - atan2(CENTER.u - p.u, CENTER.v - p.v)) > 0.8, 'olha para a pista');
  }
  assert.ok(min(...per) > 0 && max(...per) < crowd.length * 0.12, 'nenhum módulo vazio nem concentrando o público');
  assert.deepEqual(L.standCrowd().slice(0, 40), crowd.slice(0, 40));
});

test('nada atravessa nada: os blocos e postes não se sobrepõem', () => {
  const rects = L.solidRects(), circles = L.solidCircles(), shop = driftWorkshopRects(L.WORKSHOP_SITE);
  const only = new DriftCollision(driftWorkshopRects(L.WORKSHOP_SITE));
  for (const c of circles) {
    if (c.tag === 'pneus') continue;
    const o = (only.near(c.u, c.v) || []).find(o => !(o.kind && abs(o.u - c.u) < 1e-6 && abs(o.v - c.v) < 1e-6) && only.hit(o, c.u, c.v, 0, null, c.r));
    assert.equal(o ?? null, null, `${c.tag} em (${c.u.toFixed(1)}, ${c.v.toFixed(1)}) dentro de ${o?.tag}`);
  }
  for (const r of rects) {
    if (r.tag === 'arquibancada') continue;
    for (const o of only.near(r.u, r.v) || []) {
      if (!o.kind && abs(o.u - r.u) < 1e-6 && abs(o.v - r.v) < 1e-6) continue;
      const n = only.hit(o, r.u, r.v, r.rot, [r.hw, r.hd], 0);
      assert.ok(!n || n.d < 0.05, `${r.tag} em (${r.u.toFixed(1)}, ${r.v.toFixed(1)}) dentro de ${o.tag}`);
    }
  }
  assert.ok(shop.length > 15);
  // pedestre passa entre as floreiras do bulevar, carro não
  const P = L.PLANTERS.filter(p => p.u > 0), gap = (P[0].u + P[1].u) / 2;
  assert.equal(solids.blocked(gap, P[0].v, 0.45), null);
  assert.ok(hits(gap, P[0].v, 0, [0.82, 2.12]));
});

test('estacionamento: carros nas vagas, corredores livres, e o trânsito entra, estaciona e sai', () => {
  const cars = L.parkedCars(), stalls = L.lotStalls();
  assert.ok(stalls.length > 150 && cars.length > 50 && cars.length < stalls.length * 0.35, `${cars.length} de ${stalls.length} vagas`);
  assert.ok(new Set(cars.map(c => c.style)).size >= 9, 'modelos variados');
  for (const c of cars) {
    const touching = (solids.near(c.u, c.v) || []).filter(o => solids.hit(o, c.u, c.v, c.h, [c.hw, c.hl], 0));
    assert.deepEqual(touching.map(o => o.tag), ['carro parado'], 'só o colisor dele mesmo: nada em cima de nada');
    assert.ok(stalls.some(s => abs(s.u - c.u) + c.hw < L.LOT.stallW / 2 && abs(s.v - c.v) < 0.3), 'dentro das faixas da vaga');
    for (const n of L.NPC_STALLS) assert.ok(hypot(c.u - n.u, c.v - n.v) > 3, 'vaga do trânsito livre');
  }
  const clearOfParked = (pts, name) => drive(pts, (u, v, h) => {
    for (const c of cars) if (hypot(c.u - u, c.v - v) < 6) for (const x of [-1, 0, 1]) for (const z of [-1, -0.5, 0, 0.5, 1]) {
      const pu = u + x * 0.85 * cos(h) + z * 2.1 * sin(h) - c.u, pv = v - x * 0.85 * sin(h) + z * 2.1 * cos(h) - c.v;
      assert.ok(abs(pu * cos(c.h) - pv * sin(c.h)) > c.hw || abs(pu * sin(c.h) + pv * cos(c.h)) > c.hl, `${name} bate num carro parado`);
    }
  });
  for (const stall of L.NPC_STALLS) {
    const r = L.visitRoute(stall), enter = [...r.enter, r.stop], leave = r.leave;
    for (const [pts, name] of [[enter, 'chegada'], [leave, 'saída']]) assertClear(pts, name, { box: [0.85, 2.1] }), clearOfParked(pts, name);
    assert.deepEqual([enter[0][1], leave.at(-1)[1]], [L.MOUTH - 2, L.MOUTH - 2], 'da boca do trevo e de volta a ela');
    assert.ok(enter[0][0] < 0 && leave.at(-1)[0] > 0, 'mão direita nos dois sentidos');
  }
});

test('carros parados são sólidos: o carro para encostado neles, sem atravessar nem ser arremessado', () => {
  const box = VEHICLES.chevette.bodyHalfSize;
  for (const c of L.parkedCars()) {
    // pela frente (do corredor) e de raspão, a 14 m/s, em passos de 1/120 s
    const row = L.LOT_ROWS[c.row].dir, inwards = row > 0 ? 0 : PI;
    for (const angle of [0, 0.5, -0.5]) {
      const h = inwards + angle, p = { u: c.u - sin(h) * 5.6, v: c.v - cos(h) * 5.6 }, vel = { u: sin(h) * 14, v: cos(h) * 14 };
      let touched = false;
      for (let i = 0; i < 120; i++) {
        p.u += vel.u / 120, p.v += vel.v / 120;
        solids.resolve(p, h, box, 1, (nu, nv, d) => {
          touched = true;
          assert.ok(d < 0.4, `empurrão de ${d.toFixed(2)} m`);
          const vn = vel.u * nu + vel.v * nv;
          if (vn < 0) vel.u -= 1.25 * vn * nu, vel.v -= 1.25 * vn * nv;   // HighwayMap.#pushDir
        });
      }
      assert.ok(touched, 'o jogador sente a batida');
      assert.ok(hypot(vel.u, vel.v) < 14.1, 'não ganha velocidade');
      for (const o of solids.near(p.u, p.v) || []) { const n = solids.hit(o, p.u, p.v, h, box, 0); assert.ok(!n || n.d < 0.15, `ficou dentro de ${o.tag}`); }
    }
  }
});

test('oficina: chega-se dirigindo, o portão e o elevador ficam livres e as paredes são sólidas', () => {
  // um complexo em qualquer rumo: o mesmo referencial que o jogo monta (DriftFrame)
  const rot = 0.83, c = cos(rot), s = sin(rot), complex = { rot, world: (u, v) => ({ x: 100 + u * c + v * s, z: -50 - u * s + v * c }) };
  const site = L.WORKSHOP_SITE, frame = driftWorkshopFrame(site, complex);
  const toComplex = p => { const w = frame.worldPoint(p.u, p.v), dx = w.x - 100, dz = w.z + 50; return [dx * c - dz * s, dx * s + dz * c]; };
  assert.equal(frame.name, 'Drift Garage');
  assert.notEqual(frame.name, PIRAPORA_FRAME.name);
  // o box do serviço tem as mesmas medidas da outra oficina: da avenida ao elevador, sem encostar em nada
  const path = [{ u: 0, v: 5.6 }, { u: 0, v: -6 }, GATE_POINT, LIFT_POINT].map(toComplex);
  assertClear(path, 'da avenida ao elevador');
  assert.equal(surfaceKind(...toComplex(EXIT_POINT)), 'rua');
  // a ação "ENTRAR NA OFICINA": só na frente do portão e devagar
  const at = p => frame.worldPoint(p.u, p.v), mid = { u: 0, v: (ENTRY_ZONE.v0 + ENTRY_ZONE.v1) / 2 };
  assert.ok(frame.atEntry(at(mid), 1));
  assert.ok(!frame.atEntry(at(mid), 9), 'rápido demais');
  assert.ok(!frame.atEntry(at({ u: 0, v: 4 }), 0), 'na avenida');
  assert.ok(!frame.atEntry(at({ u: 15, v: -6 }), 0), 'no segundo box');
  assert.ok(!PIRAPORA_FRAME.atEntry(at(mid), 0));
  for (const u of [ENTRY_ZONE.u0 + 1, 0, ENTRY_ZONE.u1 - 1]) assert.equal(hits(...toComplex({ u, v: mid.v }), frame.headingInto - rot), null, 'pátio livre');
  const back = frame.toLocal(at({ u: 3, v: -7 }).x, at({ u: 3, v: -7 }).z);
  assert.ok(abs(back.u - 3) < 1e-9 && abs(back.v + 7) < 1e-9);
  // paredes: em volta do prédio inteiro, menos nos dois portões
  const { building: B, gates } = DRIFT_GARAGE;
  const solidAt = (u, v) => !!solids.blocked(...toComplex({ u, v }), 0.15);
  for (let v = B.v0; v <= B.v1; v += 0.5) assert.ok(solidAt(B.u0 + 0.1, v) && solidAt(B.u1 - 0.1, v), 'lateral');
  for (let u = B.u0; u <= B.u1; u += 0.5) {
    assert.ok(solidAt(u, B.v0 + 0.1), 'fundos');
    const gate = gates.some(g => u > g.u0 - 0.3 && u < g.u1 + 0.3), inner = gates.some(g => u > g.u0 + 0.3 && u < g.u1 - 0.3);
    if (!gate) assert.ok(solidAt(u, B.v1 - 0.1), `fachada em ${u}`);
    if (inner) assert.ok(!solidAt(u, B.v1 - 0.1), `portão em ${u}`);
  }
  for (const r of driftWorkshopSolids()) assert.ok(r[2] > r[0] && r[3] > r[1] && r[0] >= B.u0 && r[2] <= B.u1, 'móveis dentro do prédio');
});

test('voltar à pista: sempre num lugar livre e asfaltado', () => {
  for (let u = -190; u <= 190; u += 9) for (let v = 218; v < 660; v += 9) {
    if (!L.inPerimeter(u, v)) continue;
    const p = L.respawnAt(u, v, 1);
    assert.ok(PAVED[surfaceKind(p.u, p.v)], `de (${u}, ${v})`);
    assert.equal(hits(p.u, p.v, p.h), null, `de (${u}, ${v}) cai em cima de algo`);
  }
});

test('o trevo do complexo tem saída longa e não mexe nos trevos das cidades', () => {
  const D = L.DRIFT_EXIT;
  assert.equal(JUNCTIONS[0], D);
  assert.ok(D.decel >= 250, 'desaceleração longa: dá para sair a 120 km/h sem frear forte');
  for (const e of EXITS) {
    assert.ok(abs(e.s - D.s) > reach(D.decel) + reach() + 100, `longe de ${e.name}`);
    for (let a = -reach(); a <= reach(); a += 5) for (const side of [-1, 1]) assert.equal(exitAuxWidth(e.s + a, side), auxWidth(a, side), e.name);
  }
  for (const side of [-1, 1]) {
    let prev = exitAuxWidth(D.s - reach(D.decel) - 5, side);
    assert.equal(prev, 0);
    const len = Array.from({ length: 1400 }, (_, i) => exitAuxWidth(D.s - 700 + i, side)).filter(w => w > 3).length;
    assert.ok(len > 400, `faixas auxiliares do lado ${side}: ${len} m`);
  }
  assert.ok(L.shorePoints().every(p => hypot(p.u - CENTER.u, p.v - CENTER.v) < L.ISLAND_R + 1), 'a ilha cabe no raio declarado');
});
