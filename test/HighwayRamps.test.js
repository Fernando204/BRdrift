import test from 'node:test';
import assert from 'node:assert/strict';
import { Interchange } from '../src/environment/maps/highway/Interchange.js';
import { RestComplex } from '../src/environment/maps/highway/RestComplex.js';
import { Mapper } from '../src/environment/maps/highway/RestKit.js';
import { S0, VIA_W, buildViaductA, mirrorReverse } from '../src/environment/maps/highway/RestLayout.js';

// Rampas da Rodovia do Mar: o piso que a física lê tem de ser liso como o que se vê (sem degraus entre os trechos).
const hw = { world: (s, l, out = {}) => Object.assign(out, { x: l, z: s, h: 0 }), frame: () => ({ h: 0 }) };   // rodovia reta

/** Anda pelo traçado nos dois sentidos e em várias faixas; devolve a maior mudança de altura num passo de 5 cm. */
function roughest(pts, halfOf, heightAt) {
  let worst = 0, where = '';
  for (const k of [-0.9, -0.5, 0, 0.5, 0.9]) {
    const lane = pts.map((p, i) => {                 // a faixa: cada ponto deslocado de lado, sem saltos nas curvas
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], h = Math.atan2(b.x - a.x, b.z - a.z), off = k * halfOf(p);
      return { x: p.x + Math.cos(h) * off, z: p.z - Math.sin(h) * off, y: p.y };
    });
    for (const line of [lane, [...lane].reverse()]) {
      let y = line[0].y, prev = null;
      for (let i = 0; i < line.length - 1; i++) {
        const a = line[i], b = line[i + 1], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05);
        for (let j = 0; j < n; j++) {
          const g = heightAt(a.x + (b.x - a.x) * j / n, a.z + (b.z - a.z) * j / n, y);
          assert.notEqual(g, null, `sem piso em ${i} (faixa ${k})`);
          if (prev !== null && Math.abs(g - prev) > worst) worst = Math.abs(g - prev), where = `trecho ${i}, faixa ${k}, ${g.toFixed(2)} m`;
          prev = y = g;
        }
      }
    }
  }
  return { worst, where };
}

test('rampas dos trevos: sem degraus entre os trechos, nos dois sentidos e em todas as faixas', () => {
  const inter = new Interchange({ s: 0 }, hw, {}), out = {};
  for (const P of inter.paths) {
    const pts = P.x.map((x, i) => ({ x, z: P.z[i], y: P.y[i], half: Math.min(P.hl[i], P.hr[i]) }));
    const { worst, where } = roughest(pts, p => p.half, (x, z, y) => (inter.surface(x, z, y, out) ? out.height : null));
    assert.ok(worst < 0.012, `${P.id}: degrau de ${(worst * 100).toFixed(1)} cm (${where})`);
  }
});

/** Só os viadutos do posto, sem construir o cenário. */
function viaducts() {
  const rest = Object.create(RestComplex.prototype), M = new Mapper(hw), A = buildViaductA();
  rest.vias = [['A', A], ['B', mirrorReverse(A)]].map(([id, path]) => ({ id, pts: M.path(path.pts) }));
  return Object.assign(rest, { walls: [], rects: [], circles: [] });
}

test('viadutos do posto: rampas lisas', () => {
  const rest = viaducts();
  for (const v of rest.vias) {
    const { worst, where } = roughest(v.pts, () => VIA_W / 2 - 0.2, (x, z, y) => rest.viaductAt(x, z, y, 0)?.y ?? null);
    assert.ok(worst < 0.012, `${v.id}: degrau de ${(worst * 100).toFixed(1)} cm (${where})`);
  }
});

test('pilar do viaduto barra quem está embaixo, nunca quem passa por cima', () => {
  const rest = viaducts();
  for (const v of rest.vias) for (const p of v.pts) {
    if (p.y < 1.8) continue;
    rest.circles = [[p.x, p.z, 0.7, p.y]];
    let pushed = 0;
    const at = groundY => (pushed = 0, rest.collide({ x: p.x + 0.5, z: p.z, h: 0, groundY }, () => 1, 1, { s: S0, l: 40 }, () => pushed++), pushed);
    assert.equal(at(p.y), 0, `em cima, a ${p.y.toFixed(2)} m`);
    if (p.y > 3) assert.equal(at(0.04), 1, `embaixo da pista a ${p.y.toFixed(2)} m`);
  }
});
