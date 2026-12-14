import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutAB, LAYOUT, auxWidth, NOSES, FACE } from '../src/environment/maps/highway/Interchange.js';

// Trevos das cidades da Rodovia do Mar: geometria em (a, b) (a ao longo da rodovia, b para a esquerda da ida).
const paths = layoutAB();
const CLEAR = 4.8;          // desnível mínimo piso a piso para passar por baixo (laje de 1 m: sobra ~4,8 m)

/** Pontos onde as alças se encontram de propósito: o fim da haste (P3 chega, P4 sai). */
const S = { a: 0, b: LAYOUT.BS };
const nearS = p => Math.hypot(p.a - S.a, p.b - S.b) < 30;

test('as alças não se cruzam nem se encostam sem desnível (fora do fim da haste, onde se encontram)', () => {
  for (let i = 0; i < paths.length; i++) for (let j = i + 1; j < paths.length; j++) {
    const A = paths[i], B = paths[j];
    let worst = Infinity, where = null;
    for (const p of A.pts) for (const q of B.pts) {
      if (Math.abs(p.y - q.y) >= CLEAR) continue;
      const meet = ['stem', 'P3', 'P4'].includes(A.id) && ['stem', 'P3', 'P4'].includes(B.id) && nearS(p) && nearS(q);
      if (meet) continue;
      const gap = Math.hypot(p.a - q.a, p.b - q.b) - p.half - q.half;
      if (gap < worst) worst = gap, where = `${A.id} (${p.a.toFixed(0)}, ${p.b.toFixed(0)}) × ${B.id} (${q.a.toFixed(0)}, ${q.b.toFixed(0)})`;
    }
    assert.ok(worst > 1.5, `${A.id} × ${B.id}: folga ${worst.toFixed(2)} m em ${where}`);
  }
});

test('o que passa por cima da rodovia tem altura livre; no nível dela, as alças ficam fora das pistas', () => {
  for (const P of paths) {
    for (const p of P.pts) {
      const side = p.b < 0 ? -1 : 1, edge = FACE + auxWidth(p.a, side);
      if (p.y > 0.5 && Math.abs(p.b) - p.half < edge + 0.5) assert.ok(p.y >= LAYOUT.VIA_Y - 1e-6, `${P.id} baixo sobre a rodovia em (${p.a.toFixed(0)}, ${p.b.toFixed(0)}): ${p.y.toFixed(2)} m`);
      if (p.y <= 0.5) assert.ok(Math.abs(p.b) - p.half >= FACE - 0.05, `${P.id} invade a pista em (${p.a.toFixed(0)}, ${p.b.toFixed(0)})`);
    }
  }
});

test('rampas com inclinação de rodovia (até 9%) e curvas com raio de alça', () => {
  for (const P of paths) {
    let maxGrade = 0;
    for (let k = 1; k < P.pts.length; k++) {
      const p = P.pts[k - 1], q = P.pts[k], d = q.d - p.d;
      if (d > 0.5) maxGrade = Math.max(maxGrade, Math.abs(q.y - p.y) / d);
    }
    assert.ok(maxGrade <= 0.09, `${P.id}: ${(maxGrade * 100).toFixed(1)}%`);
    // raio pelos ângulos entre segmentos (pontos de ~3 m): nada mais fechado que o laço (45 m)
    for (let k = 2; k < P.pts.length; k++) {
      const a = P.pts[k - 2], b = P.pts[k - 1], c = P.pts[k];
      const h1 = Math.atan2(b.b - a.b, b.a - a.a), h2 = Math.atan2(c.b - b.b, c.a - b.a), turn = Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)));
      const ds = (c.d - a.d) / 2;
      if (turn > 1e-4) assert.ok(ds / turn > 43, `${P.id}: raio ${(ds / turn).toFixed(1)} m perto de (${b.a.toFixed(0)}, ${b.b.toFixed(0)})`);
    }
  }
});

test('cada alça encosta na faixa auxiliar certa e as faixas auxiliares nascem e morrem suaves', () => {
  const byId = Object.fromEntries(paths.map(p => [p.id, p]));
  const first = id => byId[id].pts[0], last = id => byId[id].pts[byId[id].pts.length - 1];
  // saídas começam na ponta (a faixa auxiliar acaba ali) e entradas terminam na ponta (a faixa começa ali)
  assert.ok(Math.abs(first('P1').a - NOSES[-1][0]) < 1e-6 && Math.abs(last('P2').a - NOSES[-1][1]) < 1e-6);
  assert.ok(Math.abs(first('P3').a - NOSES[1][0]) < 1e-6 && Math.abs(last('P4').a - NOSES[1][1]) < 1e-6);
  for (const [side, noses] of Object.entries(NOSES)) {
    for (const n of noses) {
      const w = [auxWidth(n - 1, +side), auxWidth(n + 1, +side)];
      assert.ok(Math.max(...w) > 6.9 && Math.min(...w) === 0, `ponta ${n}: ${w}`);
    }
  }
  // sem degraus ao longo da faixa
  for (const side of [-1, 1]) for (let a = -600; a < 600; a += 1) assert.ok(Math.abs(auxWidth(a + 1, side) - auxWidth(a, side)) < 0.3 || NOSES[side].some(n => Math.abs(a + 0.5 - n) < 1));
  // o laço desce do fim da haste até o nível do mar antes de passar por baixo dela
  assert.ok(first('P4').y > 5.7 && byId.P4.pts.find(p => p.b < 16 && p.a < 5).y < 0.05);
});
