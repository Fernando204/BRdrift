import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AIRPORTS } from '../src/environment/airport/airports.config.js';
import { AirportLayout, withAirport, HANGAR, LOT, RUNWAY, TAXI } from '../src/environment/airport/AirportLayout.js';
import { assinatura, assinaturaDaLuz, lerLuz } from '../src/environment/airport/Obra.js';
import { buildHangar, hangarColors, HANGAR_BLOCKS, LEAF, leafX } from '../src/environment/airport/HangarModel.js';
import { buildShop, shopColors, SHOP_BLOCKS } from '../src/environment/airport/ShopModel.js';
import { AIRCRAFT } from '../src/aviation/aircraft.config.js';

const FILE = { salto: 'salto_de_pirapora/salto_de_pirapora', praia: 'enseada_do_sol/enseada_do_sol' };
const map = id => JSON.parse(readFileSync(new URL(`../assets/maps/${FILE[id] || id + '/' + id}.json`, import.meta.url)));
const all = Object.keys(AIRPORTS);

test('as oito cidades têm aeroporto, cada um com nome, sigla e aparência próprios', () => {
  assert.deepEqual(all.slice().sort(), ['aurora', 'itavera', 'jua', 'maraca', 'pitanga', 'praia', 'salto', 'tupi']);
  for (const k of ['name', 'code']) assert.equal(new Set(all.map(id => AIRPORTS[id][k])).size, all.length, k);
  assert.equal(new Set(all.map(id => AIRPORTS[id].wall + AIRPORTS[id].trim)).size, all.length);
});

for (const id of all) test(`${id}: nenhuma rua da cidade dentro do aeroporto nem na pista, e o acesso sai de uma rua que existe`, () => {
  const D = map(id), L = new AirportLayout(id), inside = new Set();
  let start = Infinity;
  D.ruas.forEach((r, i) => {
    for (let k = 2; k < r.length - 2; k += 2) {
      const n = Math.ceil(Math.hypot(r[k + 2] - r[k], r[k + 3] - r[k + 1]) / 50) || 1;
      for (let j = 0; j <= n; j++) {
        const x = (r[k] + (r[k + 2] - r[k]) * j / n) / 10, z = (r[k + 1] + (r[k + 3] - r[k + 1]) * j / n) / 10;
        if (L.contains(x, z)) inside.add(i);
        start = Math.min(start, Math.hypot(x - L.access[0][0], z - L.access[0][1]));
      }
    }
  });
  assert.equal(inside.size, 0, `ruas ${[...inside].slice(0, 5)}`);
  assert.ok(start < 3, `o acesso começa a ${start.toFixed(1)} m da rua mais próxima`);
  // a via entra na rede de ruas da cidade, com os vetores paralelos do mesmo tamanho
  const { data } = withAirport(D, id);
  assert.ok(data.ruas.length > D.ruas.length);
  assert.equal(data.vias.length, data.ruas.length * 2);
  assert.equal(data.cortes.length, data.ruas.length * 2);
});

test('as construções do aeroporto ficam fora da pista, do taxiamento e da frente dos hangares', () => {
  const wing = Math.max(...Object.values(AIRCRAFT).map(c => c.span)) / 2;
  for (const id of all) {
    const L = new AirportLayout(id);
    for (const [u, v, hu, hv] of L.solids) {
      assert.ok(v + hv < TAXI.v - TAXI.half - wing + 0.01 || v - hv > RUNWAY.v + RUNWAY.half + wing, `${id}: construção em ${u}, ${v}`);
      assert.ok(Math.abs(u) + hu < LOT.hu && Math.abs(v) + hv < LOT.hv);
    }
    for (const h of L.hangars) {
      const e = L.hangarExit(h), p = L.toLocal(e.x, e.z);
      assert.equal(L.pavement(p.u, p.v), 'patio');
      assert.equal(L.hangarAt(e.x, e.z, true), h);
      for (const [u, v, hu, hv] of L.solids) assert.ok(Math.abs(u - p.u) > hu + wing || Math.abs(v - p.v) > hv + 11, `${id}: ${u}, ${v} diante do hangar`);
    }
  }
});

test('todo avião passa pela porta do hangar e as três vagas cabem lado a lado', () => {
  for (const [id, c] of Object.entries(AIRCRAFT)) {
    assert.ok(c.span < HANGAR.door && c.height < HANGAR.doorH, `${id} não passa pela porta`);
    assert.ok(c.length < HANGAR.d, id);
    assert.ok(c.span <= HANGAR.bays[1] - HANGAR.bays[0], `${id}: ${c.span} m numa vaga de ${HANGAR.bays[1] - HANGAR.bays[0]} m`);
  }
});

test('pista: comprida para todos, com táxi nas duas pontas e números opostos', () => {
  for (const id of all) {
    const L = new AirportLayout(id), [a, b] = L.thresholds;
    assert.equal((+a.number + 18 - +b.number) % 36, 0, `${a.number}/${b.number}`);
    for (const l of TAXI.links) for (let v = TAXI.v; v <= RUNWAY.v; v += 2) assert.ok(L.pavement(l, v), `ligação ${l}`);
  }
  for (const c of Object.values(AIRCRAFT)) assert.ok(c.runway < RUNWAY.hu * 2);
});

test('árvores, casas e postes respeitam o terreno e as aproximações', () => {
  for (const id of all) {
    const L = new AirportLayout(id);
    for (const e of [-1, 1]) for (let d = 0; d < 200; d += 20) { const p = L.toWorld(e * (LOT.hu + d), RUNWAY.v); assert.ok(L.reserved(p.x, p.z), id); }
    const far = L.toWorld(0, -LOT.hv - 400);
    assert.ok(!L.reserved(far.x, far.z) || L.accessDistance(far.x, far.z) < 9);
  }
});

// ------------------------------------------------------------------ hangares e loja trabalhados
test('luz pré-calculada dos prédios: feita para os modelos atuais (senão, rode tools/assar_luz_aeroporto.mjs)', () => {
  const C = AIRPORTS.salto;                    // (as cores não contam: a mesma luz serve às oito cidades)
  for (const [nome, bufs] of [['hangar', buildHangar(hangarColors(C))], ['loja', buildShop(shopColors(C))]]) {
    const f = readFileSync(new URL(`../assets/maps/aeroporto/${nome}.luz.bin`, import.meta.url)), b = f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
    assert.equal(assinaturaDaLuz(b), assinatura(bufs), `${nome}: a luz é de outra versão do modelo`);
    assert.deepEqual(lerLuz(b).map(l => l.length / 4), bufs.map(x => x.count), nome);
  }
});

test('porta do hangar: fechada cobre o vão sem frestas, aberta o deixa livre para o maior avião', () => {
  const half = LEAF.w / 2, folhas = gap => Array.from({ length: LEAF.n }, (_, k) => leafX(k, gap)).sort((a, b) => a - b);
  const fechada = folhas(0);
  assert.ok(fechada[0] - half <= 0.01 && fechada.at(-1) + half >= HANGAR.door / 2 - 0.01);
  for (let k = 1; k < fechada.length; k++) assert.ok(fechada[k] - fechada[k - 1] <= LEAF.w + 0.001, 'fresta entre as folhas');
  assert.ok(folhas(HANGAR.door / 2)[0] - half >= HANGAR.door / 2 - 0.05, 'folha sobrando no vão');
  for (let g = 0; g < HANGAR.door / 2; g += 0.5) assert.ok(folhas(g)[0] - half >= g - 0.05, 'a folha invade o vão que a colisão dá como livre');
});

test('móveis e equipamentos: fora das vagas dos aviões, do balcão e da entrada da loja', () => {
  for (const x of HANGAR.bays) for (const [bx, bz, hu, hv] of HANGAR_BLOCKS) assert.ok(Math.abs(bx - x) > hu + 3 || Math.abs(bz) > hv + 7, `equipamento em ${bx}, ${bz} na vaga ${x}`);
  for (const [x, z, hu, hv] of SHOP_BLOCKS) assert.ok(Math.abs(x) - Math.max(hu, hv) > 2 || z > -4, `móvel em ${x}, ${z} no caminho da entrada ao balcão`);
});
