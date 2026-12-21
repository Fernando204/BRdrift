// Etapa 5 do relevo: sítios planos (extras, postos e túneis) no TerrainField, a malha do terreno recortada neles e
// as bordas (muro de arrimo segurando a calçada quando ela fica acima do sítio).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TerrainField, inflate } from '../src/environment/maps/terrain/TerrainField.js';
import { terrainGeometry } from '../src/environment/maps/terrain/TerrainMesh.js';
import { siteRect } from '../src/environment/maps/terrain/sites.js';

const DIR = new URL('../assets/maps/salto_de_pirapora/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('salto_de_pirapora.terrain.json', DIR), 'utf8'));
const bin = await inflate(readFileSync(new URL('salto_de_pirapora.terrain.bin', DIR)));
const fresh = () => TerrainField.fromPacked(meta, bin);

// um terreno de 30 x 20 m girado 0,4 rad numa encosta de verdade (perto do Calçadão)
const site = (T, y = null) => {
  const a = 0.4, w = (u, v) => ({ x: 105 + Math.cos(a) * u - Math.sin(a) * v, z: 37 + Math.sin(a) * u + Math.cos(a) * v });
  const st = siteRect('teste', w, { u0: -15, u1: 15, v0: 0, v1: 20 }, w(0, -1));
  st.y = y ?? T.rawHeightAt(st.entrance.x, st.entrance.z);
  T.addSite(st);
  return st;
};

test('sítio: dentro dele a altura é a cota e o gradiente é zero; fora, o relevo de sempre', () => {
  const T = fresh(), ref = fresh(), st = site(T);
  const local = (u, v) => ({ x: st.x + st.c * u - st.s * v, z: st.z + st.s * u + st.c * v });
  for (const [u, v] of [[0, 0], [14.9, 9.9], [-14.9, -9.9], [5, -3]]) {
    const p = local(u, v), g = T.gradientAt(p.x, p.z, {});
    assert.equal(T.heightAt(p.x, p.z), st.y);
    assert.equal(g.gx, 0), assert.equal(g.gz, 0);
    assert.equal(T.rawHeightAt(p.x, p.z), ref.heightAt(p.x, p.z), 'rawHeightAt ignora o sítio');
  }
  for (const [u, v] of [[15.2, 0], [0, -10.3], [40, 40]]) {
    const p = local(u, v);
    assert.equal(T.heightAt(p.x, p.z), ref.heightAt(p.x, p.z));
  }
  assert.equal(T.siteAt(local(15.5, 0).x, local(15.5, 0).z), null);
  assert.equal(T.siteAt(local(15.5, 0).x, local(15.5, 0).z, 1), T.sites[0]);
  // sem relevo, nada disso existe
  assert.equal(TerrainField.FLAT.heightAt(105, 37), 0);
  assert.equal(TerrainField.FLAT.siteAt(105, 37), null);
});

test('malha do terreno recortada no sítio: nada dentro, o resto inteiro, na altura do relevo e sem vértices soltos', () => {
  const T = fresh(), st = site(T, 30);   // cota bem acima do terreno: qualquer pedaço dentro apareceria
  for (const [step, far] of [[4, false], [16, true]]) {
    const g = terrainGeometry(T, 64, 160, -32, 64, step, far), P = g.attributes.position.array, I = g.index.array;
    let inside = 0, area = 0;
    for (let k = 0; k < I.length; k += 3) {
      const [a, b, c] = [I[k], I[k + 1], I[k + 2]].map(i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
      // saia (vertical): área no chão ~0; o resto é piso
      const A = Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2;
      if (A < 1e-6) continue;
      area += A;
      const cx = (a[0] + b[0] + c[0]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
      if (T.siteAt(cx, cz, -0.01)) inside++;
      for (const v of [a, b, c]) assert.ok(Number.isFinite(v[1]) && !(v[0] === 0 && v[2] === 0), 'vértice solto na origem');
    }
    assert.equal(inside, 0, `${far ? 'longe' : 'perto'}: triângulos dentro do sítio`);
    const expected = 96 * 96 - 30 * 20;    // a região toda menos o sítio (que cabe nela)
    assert.ok(Math.abs(area - expected) / expected < 0.002, `${far ? 'longe' : 'perto'}: área ${area.toFixed(1)} x ${expected}`);
    // fora do sítio, a malha de perto é o relevo (menos os 2 cm de folga)
    if (!far) for (let i = 0; i < P.length / 3; i++) {
      const x = P[i * 3], z = P[i * 3 + 2];
      if (x < 64 || x > 160 || z < -32 || z > 64 || T.siteAt(x, z, -0.01)) continue;
      if (P[i * 3 + 1] < T.rawHeightAt(x, z) - 1) continue;   // vértices da saia
      assert.ok(Math.abs(P[i * 3 + 1] - (T.rawHeightAt(x, z) - 0.02)) < 2e-3, `(${x.toFixed(1)}, ${z.toFixed(1)})`);
    }
  }
});

// ---------------------------------------------------------------------- bordas (BuildingKit.siteGround)
const ctx2d = new Proxy({}, { get: (t, k) => k === 'measureText' ? () => ({ width: 0 }) : t[k] ?? (() => {}), set: (t, k, v) => (t[k] = v, true) });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };
const { BuildingKit } = await import('../src/environment/maps/city/BuildingKit.js');

test('borda do sítio: a calçada acima dele ganha muro de arrimo em degraus; abaixo, embasamento na frente e muro nos lados', () => {
  // sítio de 24 x 20 m na cota 0, frente para z negativo; fora: uma rua que sobe 10% para +x (calçada em -z) e o
  // terreno 1,5 m abaixo nos outros lados
  const st = { x: 0, z: 10, c: 1, s: 0, hu: 12, hv: 10, y: 0, entrance: { x: 0, z: -1 } };
  const terrain = { active: true, heightAt: (x, z) => (z < 0 ? 0.1 * x : -1.5), lotHeight: () => NaN, sites: [] };
  const chunk = {}, kit = new BuildingKit({ chunks: { at: () => chunk }, palette: null, windowUniform: { value: 0 }, terrain });
  kit.buildLots({ lotes: [] }, () => false, () => 0.17, (x, z) => terrain.heightAt(x, z));
  const floors = kit.siteGround([st]);
  assert.deepEqual(floors.map(f => f.map(v => +v.toFixed(3))), [[0, 10, 0, 12, 10, 0]]);
  const walls = [], L = kit.perChunk.values().next().value.wallSmall.m;
  for (let i = 0; i < L.n; i += 16) walls.push({ x: L.a[i + 12], y0: L.a[i + 13], y1: L.a[i + 13] + L.a[i + 5], z: L.a[i + 14] });
  const front = walls.filter(w => Math.abs(w.z - 0.15) < 1e-6).sort((a, b) => a.x - b.x);
  // frente: x de -12 a 12 em pedaços de 4 m; onde a rua passa de 0,25 m acima (x > 2,5), muro segurando a calçada
  // com o topo 12 cm acima dela no ponto mais alto do pedaço (degraus); abaixo da cota, embasamento até 3 cm acima
  const cut = front.filter(w => w.y1 > 0.2);
  assert.ok(cut.length >= 2, 'muros de corte na frente');
  for (const w of cut) {
    const high = 0.1 * (w.x + 2);           // ponta mais alta do pedaço de 4 m
    assert.ok(Math.abs(w.y1 - (high + 0.12)) < 1e-4, `topo ${w.y1} em x ${w.x}`);
    assert.ok(Math.abs(w.y0 + 0.3) < 1e-6);
  }
  for (let i = 1; i < cut.length; i++) assert.ok(cut[i].y1 > cut[i - 1].y1, 'em degraus, subindo com a rua');
  // abaixo da cota: de x = -12 a -4 a rua fica 0,8 a 1,2 m abaixo (muro até 12 cm acima do piso, pé 0,3 m abaixo da
  // rua); de -4 a 0, até 0,4 m abaixo: embasamento rente ao piso do sítio (3 cm acima; acima de 0,3 m o carro não sobe:
  // obstáculo)
  const low = front.filter(w => w.y1 <= 0.2);
  assert.equal(low.length, 2);
  assert.ok(Math.abs(low[0].x + 8) < 1e-6 && Math.abs(low[0].y1 - 0.12) < 1e-5 && Math.abs(low[0].y0 + 1.5) < 1e-6, 'muro');
  assert.ok(Math.abs(low[1].x + 2) < 1e-6 && Math.abs(low[1].y1 - 0.03) < 1e-5 && Math.abs(low[1].y0 + 0.7) < 1e-6, 'embasamento');
  // lados e fundo: terreno 1,5 m abaixo -> muro de arrimo (com obstáculo) do terreno - 0,3 até 12 cm acima
  const sides = walls.filter(w => Math.abs(w.z - 0.15) > 1e-6);
  assert.equal(sides.length, 3);
  for (const w of sides) assert.ok(Math.abs(w.y0 + 1.8) < 1e-6 && Math.abs(w.y1 - 0.12) < 1e-5);
  assert.ok(kit.retaining >= 3 + cut.filter(w => w.y1 - 0.12 > 0.5).length);
  // obstáculos: os 3 muros dos lados e do fundo, o da frente de baixo, o embasamento (0,4 m) e os cortes acima de 0,5 m
  assert.equal(kit.obstacles.length, 3 + 1 + 1 + cut.filter(w => w.y1 - 0.12 > 0.5).length);
});
