import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TerrainField, inflate } from '../src/environment/maps/terrain/TerrainField.js';
import { TerrainMesh, terrainGeometry } from '../src/environment/maps/terrain/TerrainMesh.js';
import { ChunkGrid } from '../src/environment/maps/city/ChunkGrid.js';
import { MeshBuckets } from '../src/environment/maps/city/MeshBuckets.js';
import { StreetSurfaces } from '../src/environment/maps/city/StreetSurfaces.js';
import { Group, MeshBasicMaterial } from 'three';

// etapa 2 do relevo: a malha do terreno e o chão drapeado (asfalto, pinturas) coerentes com a consulta de altura
const DIR = new URL('../assets/maps/salto_de_pirapora/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('salto_de_pirapora.terrain.json', DIR), 'utf8'));
const terrain = TerrainField.fromPacked(meta, await inflate(readFileSync(new URL('salto_de_pirapora.terrain.bin', DIR))));
const map = JSON.parse(readFileSync(new URL('salto_de_pirapora.json', DIR), 'utf8'));

let seed = 4242;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Altura da malha (triângulos da geometria) em (x, z), ou null fora dela. */
function meshHeight(geo, x, z, cellSize, x0, z0, nx) {
  const P = geo.attributes.position.array, I = geo.index.array;
  const c = Math.floor((x - x0) / cellSize), r = Math.floor((z - z0) / cellSize);
  const first = (r * (nx - 1) + c) * 6;
  for (const t of [first, first + 3]) {
    const [a, b, d] = [I[t], I[t + 1], I[t + 2]].map(v => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
    const den = (b[2] - d[2]) * (a[0] - d[0]) + (d[0] - b[0]) * (a[2] - d[2]);
    const w1 = ((b[2] - d[2]) * (x - d[0]) + (d[0] - b[0]) * (z - d[2])) / den;
    const w2 = ((d[2] - a[2]) * (x - d[0]) + (a[0] - d[0]) * (z - d[2])) / den;
    const w3 = 1 - w1 - w2;
    if (w1 >= -1e-6 && w2 >= -1e-6 && w3 >= -1e-6) return w1 * a[1] + w2 * b[1] + w3 * d[1];
  }
  return null;
}

test('malha de perto (4 m) = consulta de altura: mesma diagonal, ≤ 2 cm em 10 mil pontos', () => {
  for (const [x0, z0] of [[0, 0], [-1200, 800], [400, -1600], [-2800, 400]]) {
    const geo = terrainGeometry(terrain, x0, x0 + 400, z0, z0 + 400, 4, false);
    let worst = 0;
    for (let k = 0; k < 2500; k++) {
      const x = x0 + rnd() * 399.9, z = z0 + rnd() * 399.9;
      const h = meshHeight(geo, x, z, 4, x0, z0, 101);
      assert.notEqual(h, null);
      worst = Math.max(worst, Math.abs(h - terrain.heightAt(x, z)));
    }
    assert.ok(worst <= 0.0205, `região (${x0}, ${z0}): ${worst} m`);
  }
});

test('malha de longe (16 m) fica abaixo do terreno (nunca cobre ruas e calçadas)', () => {
  let above = 0, n = 0;
  for (const [x0, z0] of [[0, 0], [-1200, 800], [400, -1600]]) {
    const geo = terrainGeometry(terrain, x0, x0 + 400, z0, z0 + 400, 16, true);
    for (let k = 0; k < 3000; k++, n++) {
      const x = x0 + rnd() * 399.9, z = z0 + rnd() * 399.9;
      if (meshHeight(geo, x, z, 16, x0, z0, 26) > terrain.heightAt(x, z)) above++;
    }
  }
  assert.ok(above / n < 0.002, `${above} de ${n} pontos acima do terreno`);
});

test('saia: o contorno desce 3 m e as faces dela olham para fora', () => {
  const geo = terrainGeometry(terrain, 0, 400, 0, 400, 16, false);
  const nx = 26, top = nx * nx, P = geo.attributes.position.array;
  const border = 2 * (nx + nx) - 4;
  assert.equal(geo.attributes.position.count, top + border);
  for (let q = 0; q < border; q++) {
    const w = top + q;
    assert.ok(P[w * 3] === 0 || P[w * 3] === 400 || P[w * 3 + 2] === 0 || P[w * 3 + 2] === 400, 'vértice da saia na borda');
  }
  // as faces de cima apontam para cima (normal geométrica +y)
  const I = geo.index.array;
  for (let t = 0; t < (nx - 1) * (nx - 1) * 6; t += 3) {
    const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map(v => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
    const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    assert.ok(ny > 0);
  }
});

test('troca de LOD: 4 m perto da câmera, 8 m no resto do LOD próximo, 16 m longe; só as regiões visíveis montadas', () => {
  const group = new Group(), chunks = new ChunkGrid(400, group);
  chunks.configure({ viewDistance: 700, lodDistance: 320, farDensity: 1 });
  const mesh = new TerrainMesh(terrain, chunks, { material: new MeshBasicMaterial(), extent: 1200 });
  assert.equal(mesh.entries.length, 36);
  assert.ok(mesh.entries.every(e => !e.far && !e.near && !e.mid), 'nada montado antes de aparecer');
  const cx = 130, cz = 90;                            // câmera fora do centro: regiões do LOD próximo a distâncias diferentes
  chunks.update(cx, cz);
  for (let f = 0; f < 30; f++) mesh.update(cx, cz);
  const d = e => Math.hypot(Math.max(e.x0 - cx, 0, cx - e.x1), Math.max(e.z0 - cz, 0, cz - e.z1));
  const vis = mesh.entries.filter(e => e.chunk.group.visible), lod = vis.filter(e => e.chunk.near);
  const near = lod.filter(e => d(e) <= 250), mid = lod.filter(e => d(e) > 250);
  assert.ok(near.length > 0 && near.every(e => e.near?.visible && !e.far.visible && !e.mid?.visible), 'perto: malha de 4 m');
  assert.ok(mid.length > 0 && mid.every(e => e.mid?.visible && !e.near && !e.far.visible), 'meio: malha de 8 m');
  assert.ok(vis.filter(e => !e.chunk.near).every(e => e.far.visible && !e.near && !e.mid), 'longe: malha de 16 m');
  assert.ok(mesh.entries.filter(e => !e.chunk.group.visible).every(e => !e.far), 'fora da vista: nada montado');
  // a malha do meio fica abaixo do terreno (não cobre ruas nem calçadas)
  const P = mid[0].mid.geometry.attributes.position.array;
  for (let v = 0; v < 200; v++) assert.ok(P[v * 3 + 1] <= terrain.heightAt(P[v * 3], P[v * 3 + 2]) - 0.1 + 1e-4);
});

test('asfalto e pintura drapeados: acima do terreno, sem fresta, crescimento limitado', () => {
  const chunk = { group: { add() {} }, detail: [] };
  // as vias num raio de 600 m do Calçadão (o resto do mapa só deixaria o teste lento)
  const roads = map.ruas.map((r, i) => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10), i, pav: map.vias[i * 2] ?? 1, urban: !!map.vias[i * 2 + 1], trim0: 0, trim1: 0 }))
    .filter(r => Math.hypot(r.P[0], r.P[1]) < 600);
  const buckets = new MeshBuckets({ at: () => chunk }, terrain);
  const ss = new StreetSurfaces({}, map, roads, null);
  ss.buildRoads(buckets), ss.buildMarkings(buckets);
  const m = buckets.buckets.get(chunk);
  const before = new Map([...m].map(([k, b]) => [k, b.i.n / 3]));
  for (const b of m.values()) MeshBuckets.drape(b, terrain);
  for (const [k, b] of m) assert.ok(b.i.n / 3 <= before.get(k) * 9 + 4096, `${k}: ${before.get(k)} -> ${b.i.n / 3} triângulos`);
  // pontos ao acaso no asfalto: 4 cm (ROAD_Y) acima do terreno, com o erro do drapeamento (menos de 1 cm em quase tudo:
  // é o quanto um pneu parece afundar ou flutuar)
  let below = 0, off = 0, n = 0;
  for (const key of ['pav0', 'pav1']) {
    const b = m.get(key);
    if (!b) continue;
    const p = b.p.a, I = b.i.a, nt = b.i.n / 3;
    for (let s = 0; s < 5000; s++, n++) {
      const t = Math.floor(rnd() * nt) * 3;
      let u = rnd(), v = rnd();
      if (u + v > 1) u = 1 - u, v = 1 - v;
      const w = 1 - u - v, [a, bb, c] = [I[t], I[t + 1], I[t + 2]];
      const x = p[a * 3] * w + p[bb * 3] * u + p[c * 3] * v, y = p[a * 3 + 1] * w + p[bb * 3 + 1] * u + p[c * 3 + 1] * v;
      const z = p[a * 3 + 2] * w + p[bb * 3 + 2] * u + p[c * 3 + 2] * v;
      // a malha de perto fica 1 cm abaixo da consulta: o asfalto precisa estar acima dela
      const h = terrain.heightAt(x, z);
      if (y < h - 0.01) below++;
      if (Math.abs(y - h - 0.04) > 0.012) off++;
    }
  }
  assert.ok(n > 0 && below / n < 0.001, `${below} de ${n} pontos do asfalto abaixo da malha do terreno`);
  assert.ok(off / n < 0.03, `${off} de ${n} pontos do asfalto a mais de 1,2 cm da altura da física`);
  // vértices na altura local + terreno: os originais e os pontos médios das arestas que se afastam dele ficam exatos;
  // os pontos médios das arestas que não precisam ser divididas (ou com menos de 2 m) ficam na reta entre as pontas
  // (para o vizinho continuar encostado), a poucos centímetros do terreno
  const b = m.get('pav1'), p = b.p.a;
  let worst = 0, exact = 0;
  for (let v = 0; v < b.count; v++) {
    // cada via fica numa camada de 1,2 mm (0 a 5) acima dos 4 cm: nos cruzamentos uma cobre a outra sem tremer
    const over = p[v * 3 + 1] - 0.04 - terrain.heightAt(p[v * 3], p[v * 3 + 2]), layer = Math.min(5, Math.max(0, Math.round(over / 0.0012)));
    const d = Math.abs(over - layer * 0.0012);
    worst = Math.max(worst, d);
    if (d < 1e-4) exact++;
  }
  assert.ok(worst < 0.05, `vértice do asfalto a ${worst} m do terreno + 4 cm`);
  assert.ok(exact / b.count > 0.9, `só ${exact} de ${b.count} vértices exatamente sobre o terreno`);
});

test('chão montado aos poucos: as mesmas malhas, em fatias curtas, e a região do jogador inteira na hora', () => {
  const roads = map.ruas.map((r, i) => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10), i, pav: map.vias[i * 2] ?? 1, urban: !!map.vias[i * 2 + 1], trim0: 0, trim1: 0 }))
    .filter(r => Math.hypot(r.P[0], r.P[1]) < 600);
  const mat = new MeshBasicMaterial(), materials = new Proxy({}, { get: () => mat });
  const make = now => {
    const chunks = new ChunkGrid(400, new Group()), buckets = new MeshBuckets(chunks, terrain);
    const ss = new StreetSurfaces({}, map, roads, null);
    ss.buildRoads(buckets), ss.buildMarkings(buckets);
    const all = [...buckets.buckets.keys()];
    buckets.build(materials, {}, {}, now);
    return { buckets, all };
  };
  const shape = all => all.map(c => c.group.children.map(m => [m.name, m.geometry.attributes.position.array, m.geometry.index.array]));
  const whole = make(null), sliced = make(() => false);
  assert.ok(sliced.all.length > 4 && sliced.all.every(c => c.group.children.length === 0), 'nada montado ainda');
  // longe do jogador: a cada chamada, no máximo a região seguinte em parte; nunca uma malha pela metade
  let calls = 0, partial = 0;
  while (sliced.buckets.buildPending(1e5, 1e5, 0.2) && calls++ < 1e5) if (sliced.buckets.current) partial++;
  assert.ok(partial > sliced.all.length, `só ${partial} paradas no meio de uma região`);
  assert.deepEqual(shape(sliced.all), shape(whole.all));
  // perto do jogador: tudo na mesma chamada, sem olhar o tempo (mesmo com uma região longe já começada)
  const near = make(() => false);
  near.buckets.buildPending(1e5, 1e5, 0.2);
  assert.ok(near.buckets.current, 'uma região começada');
  near.buckets.buildPending(0, 0, 0.01, 5000);
  assert.equal(near.buckets.pending.length, 0);
  assert.equal(near.buckets.current, null);
  assert.deepEqual(shape(near.all), shape(whole.all));
});
