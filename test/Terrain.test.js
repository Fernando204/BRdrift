import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TerrainField, inflate, lotSum, terrainRequested } from '../src/environment/maps/terrain/TerrainField.js';

// relevo real de Salto de Pirapora (tools/gerar_terreno.py; docs/terreno/01-etapa-0-dados-do-relevo.md)
const DIR = new URL('../assets/maps/salto_de_pirapora/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('salto_de_pirapora.terrain.json', DIR), 'utf8'));
const terrain = TerrainField.fromPacked(meta, await inflate(readFileSync(new URL('salto_de_pirapora.terrain.bin', DIR))));
const map = JSON.parse(readFileSync(new URL('salto_de_pirapora.json', DIR), 'utf8'));

let seed = 12345;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const g = {};

test('terreno plano (objeto nulo): altura 0, normal para cima, sem cotas de lote', () => {
  const flat = TerrainField.FLAT;
  assert.equal(flat.active, false);
  for (const [x, z] of [[0, 0], [1234.5, -987.6], [1e5, -1e5]]) {
    assert.equal(flat.heightAt(x, z), 0);
    assert.deepEqual({ ...flat.gradientAt(x, z, {}) }, { gx: 0, gz: 0 });
    const n = flat.normalAt(x, z, {});
    assert.deepEqual([n.x, n.y, n.z], [-0, 1, -0]);
    assert.equal(flat.slopeAt(x, z), 0);
  }
  assert.equal(flat.checkLots(map.lotes), false);
  assert.ok(Number.isNaN(flat.lotHeight(0)));
});

test('relevo: vale o padrão do mapa, e ?terreno=1 ou ?terreno=0 na URL troca', () => {
  assert.equal(terrainRequested(''), false);
  assert.equal(terrainRequested('?terreno=1'), true);
  assert.equal(terrainRequested('?debug&terreno=1'), true);
  assert.equal(terrainRequested('?terreno=0'), false);
  assert.equal(terrainRequested('?terreno'), false);
  // com o relevo ligado por padrão no mapa, só ?terreno=0 desliga
  assert.equal(terrainRequested('', true), true);
  assert.equal(terrainRequested('?debug', true), true);
  assert.equal(terrainRequested('?terreno=0', true), false);
  assert.equal(terrainRequested('?terreno=1', false), true);
});

test('heightmap decodificado: tamanho, Calçadão em y = 0 e os pontos de referência do gerador', () => {
  assert.equal(terrain.active, true);
  assert.equal(terrain.fine.v.length, meta.fina.n ** 2);
  assert.equal(terrain.coarse.v.length, meta.grossa.n ** 2);
  assert.ok(Math.abs(terrain.heightAt(0, 0)) < 0.005, 'o datum é o Calçadão');
  // o gerador grava a altura de cada ponto com 0,1 m de precisão
  for (const p of meta.verificacao.pontos) assert.ok(Math.abs(terrain.heightAt(p.x, p.z) - p.y) <= 0.06, p.nome);
  // faixa plausível para a região: fundo da cava a -110 m; o horizonte (grade grossa, até 4,2 km) chega aos morros
  // de ~800 m de altitude a sudeste (y ~ +175 m)
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < 20000; k++) {
    const y = terrain.heightAt((rnd() - 0.5) * 8400, (rnd() - 0.5) * 8400);
    assert.ok(Number.isFinite(y));
    lo = Math.min(lo, y), hi = Math.max(hi, y);
  }
  assert.ok(lo > -115 && hi < 180, `${lo} .. ${hi}`);
});

test('altura contínua: sem degrau nas bordas das células, na diagonal dos triângulos e na emenda fina/grossa', () => {
  const eps = 1e-6, F = terrain.fine;
  let pior = 0;
  for (let k = 0; k < 4000; k++) {
    // borda vertical e horizontal de uma célula qualquer, e um ponto na diagonal dela
    const j = 1 + Math.floor(rnd() * (F.n - 3)), i = 1 + Math.floor(rnd() * (F.n - 3)), t = rnd();
    const x = -F.meia + j * F.passo, z = -F.meia + (i + t) * F.passo;
    pior = Math.max(pior, Math.abs(terrain.heightAt(x - eps, z) - terrain.heightAt(x + eps, z)));
    pior = Math.max(pior, Math.abs(terrain.heightAt(z, x - eps) - terrain.heightAt(z, x + eps)));
    const dxz = -F.meia + (j + t) * F.passo, dzz = -F.meia + (i + t) * F.passo;
    pior = Math.max(pior, Math.abs(terrain.heightAt(dxz + eps, dzz - eps) - terrain.heightAt(dxz - eps, dzz + eps)));
  }
  for (let z = -3290; z <= 3290; z += 3.7) {
    for (const b of [F.meia, F.meia - terrain.coarse.passo]) for (const s of [-1, 1]) {
      pior = Math.max(pior, Math.abs(terrain.heightAt(s * (b - eps), z) - terrain.heightAt(s * (b + eps), z)));
      pior = Math.max(pior, Math.abs(terrain.heightAt(z, s * (b - eps)) - terrain.heightAt(z, s * (b + eps))));
    }
  }
  assert.ok(pior < 1e-3, `maior degrau: ${pior} m`);
});

test('nos vértices da grade a altura é exatamente a amostra (a malha usa os mesmos pontos)', () => {
  const F = terrain.fine;
  for (let k = 0; k < 500; k++) {
    const i = Math.floor(rnd() * F.n), j = Math.floor(rnd() * F.n);
    const x = -F.meia + j * F.passo, z = -F.meia + i * F.passo;
    if (terrain.fineWeight(x, z) < 1) continue;
    assert.ok(Math.abs(terrain.heightAt(x, z) - (terrain.k0 + terrain.k1 * F.v[i * F.n + j])) < 1e-9);
  }
});

test('gradiente e normal: batem com a diferença finita e a normal é unitária e para cima', () => {
  const erros = [];
  for (let k = 0; k < 2000; k++) {
    const x = (rnd() - 0.5) * 6400, z = (rnd() - 0.5) * 6400;
    terrain.gradientAt(x, z, g);
    const fx = (terrain.heightAt(x + 4, z) - terrain.heightAt(x - 4, z)) / 8;
    const fz = (terrain.heightAt(x, z + 4) - terrain.heightAt(x, z - 4)) / 8;
    erros.push(Math.hypot(g.gx - fx, g.gz - fz));
    const n = terrain.normalAt(x, z, {});
    assert.ok(Math.abs(Math.hypot(n.x, n.y, n.z) - 1) < 1e-9 && n.y > 0.5);
    assert.ok(Math.abs(terrain.slopeAt(x, z) - Math.hypot(n.gx, n.gz)) < 1e-12);
  }
  erros.sort((a, b) => a - b);
  assert.ok(erros[erros.length >> 1] < 0.005, `mediana ${erros[erros.length >> 1]}`);
  assert.ok(erros[Math.floor(erros.length * 0.95)] < 0.03, `p95 ${erros[Math.floor(erros.length * 0.95)]}`);
  // declividade finita e plausível: os degraus entre platôs de lotes chegam a 9,7 m numa célula de 4 m
  let maior = 0;
  for (let k = 0; k < 20000; k++) maior = Math.max(maior, terrain.slopeAt((rnd() - 0.5) * 4000, (rnd() - 0.5) * 4000));
  assert.ok(Number.isFinite(maior) && maior < 3, `declividade máxima no centro: ${maior}`);
});

test('escala vertical: dobra as alturas e o gradiente, mantém o Calçadão em 0', () => {
  const t2 = new TerrainField(meta, new Uint16Array([...terrain.fine.v, ...terrain.coarse.v]), { verticalScale: 2 });
  for (const [x, z] of [[0, 0], [-2700, 600], [1400, -200], [-400, -2500]]) {
    assert.ok(Math.abs(t2.heightAt(x, z) - 2 * terrain.heightAt(x, z)) < 1e-9);
    assert.ok(Math.abs(t2.slopeAt(x, z) - 2 * terrain.slopeAt(x, z)) < 1e-9);
  }
});

test('cotas dos lotes: só valem para os lotes do mapa para que foram geradas', () => {
  assert.equal(lotSum(map.lotes), meta.mapa.soma_lotes, 'mesma conta do gerador em Python');
  const t = TerrainField.fromPacked(meta, packed());   // e de quebra: codificar e decodificar dá a mesma grade
  assert.deepEqual(t.fine.v, terrain.fine.v);
  assert.equal(t.checkLots(map.lotes), true);
  assert.equal(meta.lotes_cota_cm.length, map.lotes.length / 11);
  for (const k of [0, 1000, 14816]) assert.ok(Number.isFinite(t.lotHeight(k)) && Math.abs(t.lotHeight(k)) < 120);
  const outro = map.lotes.slice();
  outro[0] += 10;                                    // um lote mexido = mapa gerado de novo sem o relevo
  assert.equal(t.checkLots(outro), false);
  assert.ok(Number.isNaN(t.lotHeight(0)));
});

test('só Salto de Pirapora e Itaverá têm relevo na configuração dos mapas, ligado por padrão', async () => {
  const src = readFileSync(new URL('../src/environment/maps/maps.config.js', import.meta.url), 'utf8');
  assert.equal(src.match(/terrain:\s*{/g)?.length, 2);
  assert.match(src.slice(src.indexOf('salto: {'), src.indexOf('praia: {')), /terrain:\s*{[^}]*salto_de_pirapora\.terrain\.bin[^}]*default: true/);
  assert.match(src.slice(src.indexOf('itavera: {')), /terrain:\s*{[^}]*itavera\.terrain\.bin[^}]*default: true/);
});

/** Bytes descomprimidos do relevo (para montar um TerrainField novo nos testes). */
function packed() {
  const raw = new Int16Array(terrain.fine.v.length + terrain.coarse.v.length);
  let o = 0;
  for (const G of [terrain.fine, terrain.coarse]) {
    for (let i = 0; i < G.n; i++, o += G.n) {
      let prev = 0;
      for (let j = 0; j < G.n; j++) { const v = G.v[i * G.n + j]; raw[o + j] = v - prev; prev = v; }
    }
  }
  return raw.buffer;
}
