// Etapa 4 do relevo: os lotes de Salto sobre os platôs (BuildingKit) e o terreno abaixo deles (tools/gerar_terreno.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TerrainField, inflate } from '../src/environment/maps/terrain/TerrainField.js';

const DIR = new URL('../assets/maps/salto_de_pirapora/', import.meta.url);

// os materiais dos letreiros desenham num canvas: um contexto 2D que não faz nada basta aqui
const ctx2d = new Proxy({}, { get: (t, k) => k === 'measureText' ? () => ({ width: 0 }) : t[k] ?? (() => {}), set: (t, k, v) => (t[k] = v, true) });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };
const { BuildingKit } = await import('../src/environment/maps/city/BuildingKit.js');

const chunk = { group: { add() {} }, detail: [] };
const stubMap = terrain => ({ chunks: { at: () => chunk }, palette: null, windowUniform: { value: 0 }, terrain });

/** Instâncias do kit por tipo de peça: matrizes (16 números cada), na ordem em que foram postas. */
function pieces(kit) {
  const out = {};
  for (const lists of kit.perChunk.values()) for (const [kind, L] of Object.entries(lists)) out[kind] = L.m.a.subarray(0, L.m.n);
  return out;
}

const D = JSON.parse(readFileSync(new URL('salto_de_pirapora.json', DIR), 'utf8'));
const lotesPerto = (() => {           // os lotes a até 350 m do Calçadão (uns 1.500)
  const out = [];
  for (let k = 0; k < D.lotes.length; k += 11) if (Math.hypot(D.lotes[k], D.lotes[k + 1]) < 3500) out.push(...D.lotes.slice(k, k + 11));
  return out;
})();
const SIDEWALK = () => 0.17;

test('com relevo, cada peça de um lote é a do mapa plano, só que na cota do platô', () => {
  const flat = new BuildingKit(stubMap(TerrainField.FLAT));
  flat.buildLots({ lotes: lotesPerto }, () => false, SIDEWALK);
  // relevo de mentira: todo lote a 5 m, o terreno 10 cm abaixo do piso deles
  const terrain = { active: true, lotHeight: () => 5, heightAt: () => 5 + 0.17 - 0.1 };
  const relief = new BuildingKit(stubMap(terrain));
  relief.buildLots({ lotes: lotesPerto }, () => false, SIDEWALK);
  const a = pieces(flat), b = pieces(relief);
  assert.ok(Object.keys(a).length > 5);
  for (const kind of Object.keys(a)) {
    assert.ok(b[kind].length >= a[kind].length, kind);
    for (let i = 0; i < a[kind].length; i++) {
      if (i % 16 === 13) assert.ok(Math.abs(b[kind][i] - a[kind][i] - 5) < 1e-4, `${kind}: y ${a[kind][i]} -> ${b[kind][i]}`);
      else assert.equal(b[kind][i], a[kind][i], `${kind}[${i}]`);
    }
  }
  assert.equal(flat.lotFloors.length, 0, 'sem relevo, nenhum piso de lote a mais');
  assert.equal(relief.lotFloors.length, lotesPerto.length / 11);
  for (const [i, p] of flat.lotPlates.entries()) assert.ok(Math.abs(relief.lotPlates[i][7] - p[7] - 5) < 1e-9);
  // terreno plano a 10 cm do piso e os vizinhos na mesma cota: só saias de grama, nenhum muro de arrimo
  assert.equal(relief.retaining, 0);
  assert.ok(relief.lotSkirts.length > 0);
});

test('dois lotes vizinhos com 2 m de desnível: muro de arrimo só no de cima, do terreno até acima do piso de cima', () => {
  // casas de 10 x 20 m lado a lado (frente para z negativo); a de x = 10 fica 2 m acima
  const lot = (x, seed) => [x * 10, 0, 0, 100, 200, 0, 1, 30, seed, 50, 0];
  const terrain = { active: true, lotHeight: k => (k === 1 ? 2 : 0), heightAt: x => (x >= 5 ? 2 : 0) - 0.05 };   // o canto em x = 5 é do de cima
  const kit = new BuildingKit(stubMap(terrain));
  kit.buildLots({ lotes: [...lot(0, 11), ...lot(10, 12)] }, () => false, SIDEWALK);
  assert.equal(kit.retaining, 1);
  const walls = pieces(kit).wallSmall, w = walls.subarray(walls.length - 16);
  // na borda x = 5, por dentro do lote de cima; 20 m ao longo de z; do terreno debaixo do piso de baixo (-0,05) menos
  // 0,3 m até 12 cm acima do piso de cima (2,17)
  assert.ok(Math.abs(w[12] - 5.15) < 1e-6, `x ${w[12]}`);
  assert.ok(Math.abs(w[14]) < 1e-6, `z ${w[14]}`);
  assert.ok(Math.abs(w[13] - (-0.05 - 0.3)) < 1e-5, `base ${w[13]}`);
  assert.ok(Math.abs(w[13] + w[5] - (2.17 + 0.12)) < 1e-5, `topo ${w[13] + w[5]}`);
  assert.ok(Math.abs(Math.hypot(w[0], w[2]) - 20.02) < 1e-4, `comprimento ${Math.hypot(w[0], w[2])}`);
  // e o carro não sobe nele
  const o = kit.obstacles.at(-1);
  assert.ok(Math.abs(o[0] - 5.15) < 1e-6 && Math.abs(o[4] - 10) < 1e-6 && Math.abs(o[5] - 0.15) < 1e-9);
  // pisos: um por lote, na cota + calçada (menos 8 mm, debaixo dos terrenos e estacionamentos)
  assert.deepEqual(kit.lotFloors.map(f => +f[5].toFixed(3)), [0.162, 2.162]);
  // na frente, o degrau baixo (0,22 m até o terreno) é um embasamento de concreto, sem obstáculo; nos lados e no fundo,
  // saia de grama: 3 por lote (o lado encostado no vizinho de cima não tem degrau)
  assert.equal(kit.lotSkirts.length, 2 + 3 - 1);
  assert.equal(kit.obstacles.filter(o => o[5] === 0.15).length, 1, 'só o muro alto é obstáculo');
});

test('Salto: o terreno fica abaixo do piso dos lotes (menos de 0,5% dos pontos, só junto às esquinas)', async () => {
  const meta = JSON.parse(readFileSync(new URL('salto_de_pirapora.terrain.json', DIR), 'utf8'));
  const T = TerrainField.fromPacked(meta, await inflate(readFileSync(new URL('salto_de_pirapora.terrain.bin', DIR))));
  assert.ok(T.checkLots(D.lotes));
  let pts = 0, fura = 0, furaMiolo = 0;
  const L = D.lotes;
  for (let k = 0; k < L.length; k += 11) {
    const x = L[k] / 10, z = L[k + 1] / 10, a = L[k + 2] / 10 * Math.PI / 180, w = L[k + 3] / 10, d = L[k + 4] / 10;
    const c = Math.cos(a), s = Math.sin(a), P = T.lotHeight(k / 11);
    for (let i = 0; i <= 6; i++) for (let j = 0; j <= 10; j++) {
      const u = (i / 3 - 1) * w / 2 * 0.98, v = (j / 5 - 1) * d / 2 * 0.98;
      const over = T.heightAt(x + c * u - s * v, z + s * u + c * v) - P;
      pts++;
      if (over > 0.01) {
        fura++;
        // longe das laterais e do fundo (onde o gerador mediu a cota), só os lotes com a subida limitada a 1,2 m
        if (Math.abs(u) < w / 2 - 1.5 && v < d / 2 - 1.5) furaMiolo++;
      }
    }
  }
  assert.ok(fura / pts < 0.005, `${(fura / pts * 100).toFixed(2)}% dos pontos furam o piso`);
  assert.ok(furaMiolo / pts < 0.002, `${(furaMiolo / pts * 100).toFixed(2)}% no miolo`);
});
