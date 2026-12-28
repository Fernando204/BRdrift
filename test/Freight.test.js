import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  RULES, CITIES, generateContracts, rewardOf, stopBase, stopPay, stopDeadlineMin, abandonPenalty, validate, legsKm, totalKm, tonsAtLeg,
  nextHop, remainingKm, cycleAt,
} from '../src/freight/FreightRules.js';
import { FREIGHT_SITES, HUB, siteFrame, allSites, CITY_NAMES } from '../src/freight/FreightSites.js';
import { layoutPieces, VARIANTS, MAX_PIECES, pieceHalf, bayCenters, stakePositions } from '../src/freight/CargoLayout.js';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { LogisticsHub } from '../src/freight/LogisticsHub.js';

const json = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const MAPFILE = { salto: 'salto_de_pirapora', praia: 'enseada_do_sol', jua: 'jua', tupi: 'tupi', maraca: 'maraca', pitanga: 'pitanga', aurora: 'aurora', itavera: 'itavera' };
const MAPS = Object.fromEntries(CITIES.map(c => [c, json(`../assets/maps/${MAPFILE[c]}/${MAPFILE[c]}.json`)]));
const LIMIT = { salto: 3200, praia: 1700, jua: 800, tupi: 800, maraca: 800, pitanga: 800, aurora: 3600, itavera: 2900 };

test('a tabela do jogo e a do servidor são a mesma (gerada por tools/gerar_fretes.mjs)', () => {
  assert.deepEqual(json('../src/freight/freight.rules.json'), json('../server/src/main/resources/freight.json'));
  assert.deepEqual(RULES.cities, CITIES);
  assert.equal(CITIES.length, 8);
});

test('distâncias: toda cidade chega em todas as outras e mais longe custa mais km', () => {
  for (const a of CITIES) for (const b of CITIES) {
    if (a === b) continue;
    assert.ok(RULES.km.carga[a][b] > 0 && RULES.km.descarga[a][b] > 0, `${a}→${b}`);
    assert.ok(RULES.exitKm.descarga[a][b] <= RULES.km.descarga[a][b] + 1e-9, 'a saída é parte do caminho');
  }
  assert.equal(RULES.km.carga.salto, RULES.km.carga.salto);
  assert.ok(RULES.km.descarga.jua.tupi < RULES.km.descarga.jua.pitanga, 'Pitanga é mais longe de Jua que Tupi');
  assert.ok(RULES.km.carga.salto.pitanga > RULES.km.carga.salto.jua);
});

test('contas de pagamento iguais às do servidor (valores de referência do FreightTest.java)', () => {
  const a = { id: 'x', cargo: 'madeira', variant: 'toras', origin: 'salto', stops: [{ city: 'tupi', tons: 10 }, { city: 'maraca', tons: 8 }], tons: 18, urgent: false };
  assert.equal(rewardOf(a), 821);
  assert.equal(stopBase(a, 0), 537);
  assert.equal(stopBase(a, 1), 284);
  assert.equal(abandonPenalty(a), 82);
  const b = { id: 'y', cargo: 'ferro', variant: 'barras', origin: 'praia', stops: [{ city: 'pitanga', tons: 12 }], tons: 12, urgent: true };
  assert.equal(rewardOf(b), 1191);
  assert.equal(stopPay(b, 0, true), 725);
  assert.equal(stopDeadlineMin(b, 0), 57);
  assert.equal(stopDeadlineMin(a, 0), null);
  assert.equal(tonsAtLeg(a, 0), 18);
  assert.equal(tonsAtLeg(a, 1), 8);
});

test('contratos: sempre entre cidades diferentes, quantidades somam, várias paradas, madeira e ferro, variedade entre ciclos', () => {
  const seen = new Set(), stopCounts = new Set(), cargos = new Set(), variants = new Set(), dests = new Set();
  for (let cycle = 1000; cycle < 1060; cycle++) for (const city of CITIES) {
    const list = generateContracts(city, cycle);
    assert.equal(list.length, 6);
    assert.equal(new Set(list.map(c => c.id)).size, 6, 'ids únicos');
    assert.deepEqual(list, generateContracts(city, cycle), 'o mesmo ciclo dá os mesmos contratos (vale para todos)');
    for (const c of list) {
      assert.equal(validate(c), null, JSON.stringify(c));
      assert.equal(c.origin, city);
      let prev = c.origin;
      for (const s of c.stops) assert.notEqual(s.city, prev), prev = s.city;
      assert.ok(c.stops.every(s => s.city !== c.origin), 'nunca volta para a cidade de origem');
      assert.equal(c.stops.reduce((n, s) => n + s.tons, 0), c.tons);
      assert.ok(c.tons >= RULES.limits.minTons && c.tons <= RULES.limits.maxTons);
      assert.ok(RULES.cargo[c.cargo].variants.includes(c.variant));
      assert.ok(rewardOf(c) > 0 && totalKm(c) > 0 && legsKm(c).length === c.stops.length);
      stopCounts.add(c.stops.length), cargos.add(c.cargo), variants.add(c.variant), dests.add(c.stops.map(s => s.city).join('>'));
      seen.add(`${c.cargo}|${c.variant}|${c.origin}|${c.stops.map(s => s.city + s.tons).join('>')}`);
    }
    // as 6 propostas de uma central cobrem as seis outras cidades como primeira parada e as duas mercadorias
    assert.equal(new Set(list.map(c => c.stops[0].city)).size, 6);
    assert.deepEqual([...new Set(list.map(c => c.cargo))].sort(), ['ferro', 'madeira']);
  }
  assert.deepEqual([...stopCounts].sort(), [1, 2, 3, 4], 'contratos de 1, 2, 3 e 4 paradas');
  assert.deepEqual([...cargos].sort(), ['ferro', 'madeira']);
  assert.equal(variants.size, 4);
  assert.ok(seen.size > 1500, 'não repete as mesmas combinações (' + seen.size + ' diferentes)');
  assert.ok(dests.size > 100);
});

test('contrato inválido é recusado: mesma cidade, parada repetida em seguida, carga demais', () => {
  const base = { id: 'a', cargo: 'ferro', variant: 'vigas', origin: 'jua', stops: [{ city: 'tupi', tons: 10 }], tons: 10, urgent: false };
  assert.equal(validate(base), null);
  assert.match(validate({ ...base, stops: [{ city: 'jua', tons: 10 }] }), /diferentes/);
  assert.match(validate({ ...base, stops: [{ city: 'tupi', tons: 5 }, { city: 'tupi', tons: 5 }] }), /diferentes/);
  assert.match(validate({ ...base, stops: [{ city: 'tupi', tons: 40 }], tons: 40 }), /limites/);
  assert.match(validate({ ...base, stops: [{ city: 'tupi', tons: 1 }, { city: 'maraca', tons: 9 }] }), /Quantidade/);
  assert.ok(validate({ ...base, cargo: 'ouro' }));
});

test('recompensa: mais longe, mais pesada, mais paradas e ferro pagam mais; nada desproporcional', () => {
  const mk = (cargo, stops) => ({ id: 'z', cargo, variant: cargo === 'ferro' ? 'vigas' : 'toras', origin: 'salto', stops, tons: stops.reduce((n, s) => n + s.tons, 0), urgent: false });
  assert.ok(rewardOf(mk('madeira', [{ city: 'pitanga', tons: 20 }])) > rewardOf(mk('madeira', [{ city: 'jua', tons: 20 }])));
  assert.ok(rewardOf(mk('madeira', [{ city: 'tupi', tons: 28 }])) > rewardOf(mk('madeira', [{ city: 'tupi', tons: 8 }])));
  assert.ok(rewardOf(mk('ferro', [{ city: 'tupi', tons: 10 }])) > rewardOf(mk('madeira', [{ city: 'tupi', tons: 10 }])));
  const max = Math.max(...Array.from({ length: 200 }, (_, i) => CITIES.flatMap(c => generateContracts(c, 5000 + i)).map(rewardOf)).flat());
  assert.ok(max <= 4000, 'o contrato mais rico paga no máximo metade do preço do caminhão (8000): ' + max);
});

test('navegação entre mapas: túneis, saídas da rodovia e distância que falta', () => {
  assert.deepEqual(nextHop('tupi', 'tupi'), { kind: 'hub' });
  assert.deepEqual(nextHop('tupi', 'jua'), { kind: 'tunnel', to: 'rodovia' });
  assert.deepEqual(nextHop('rodovia', 'jua'), { kind: 'exit', city: 'jua' });
  assert.deepEqual(nextHop('rodovia', 'aurora'), { kind: 'tunnel', to: 'aurora' });
  assert.deepEqual(nextHop('aurora', 'jua'), { kind: 'tunnel', to: 'rodovia' });
  assert.deepEqual(nextHop('rodovia', 'praia'), { kind: 'tunnel', to: 'salto' });
  assert.deepEqual(nextHop('salto', 'praia'), { kind: 'tunnel', to: 'praia' });
  assert.deepEqual(nextHop('salto', 'maraca'), { kind: 'tunnel', to: 'rodovia' });
  assert.deepEqual(nextHop('salto', 'itavera'), { kind: 'tunnel', to: 'itavera' });
  assert.deepEqual(nextHop('itavera', 'aurora'), { kind: 'tunnel', to: 'salto' });
  assert.deepEqual(nextHop('rodovia', 'itavera'), { kind: 'tunnel', to: 'salto' });
  assert.ok(remainingKm('rodovia', 'itavera', { s: 0 }) > RULES.entryKm.itavera, 'da rodovia, ainda atravessa Salto');
  assert.deepEqual(nextHop('praia', 'pitanga'), { kind: 'tunnel', to: 'salto' });
  // cada par de cidades chega ao destino em no máximo 4 saltos de mapa
  for (const a of CITIES) for (const b of CITIES) {
    let at = a, hops = 0;
    while (at !== b && hops < 6) {
      const h = nextHop(at, b);
      at = h.kind === 'tunnel' ? h.to : h.kind === 'exit' ? h.city : at;
      hops++;
    }
    assert.equal(at, b, `${a}→${b}`);
    assert.ok(hops <= 4);
  }
  assert.ok(remainingKm('rodovia', 'tupi', { s: 0 }) > remainingKm('rodovia', 'tupi', { s: 7000 }));
  assert.ok(remainingKm('salto', 'pitanga', { routeKm: 1 }) > remainingKm('salto', 'jua', { routeKm: 1 }));
  assert.equal(remainingKm('tupi', 'tupi', { routeKm: 0.5 }), 0.5);
});

// ------------------------------------------------------------------ centros logísticos
function networkOf(city) {
  const D = MAPS[city];
  const roads = D.ruas.map((r, i) => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10), i }));
  return { net: new RoadNetwork(roads, D.larguras), D };
}

test('16 centros logísticos: 2 em cada uma das 8 cidades, nomes de rua reais, sem repetir lugar', () => {
  const sites = allSites();
  assert.equal(sites.length, 16);
  for (const c of CITIES) {
    assert.ok(FREIGHT_SITES[c].carga && FREIGHT_SITES[c].descarga, c);
    assert.ok(CITY_NAMES[c]);
    const { D } = networkOf(c);
    for (const kind of ['carga', 'descarga']) assert.ok(D.nomes.includes(FREIGHT_SITES[c][kind].street), `${c}-${kind}: rua ${FREIGHT_SITES[c][kind].street}`);
    const A = FREIGHT_SITES[c].carga, B = FREIGHT_SITES[c].descarga;
    assert.ok(Math.hypot(A.x - B.x, A.z - B.z) > 100, 'carga e descarga bem separados em ' + c);
  }
});

test('terrenos: não encostam em outra rua, ficam dentro da área jogável e longe de postos, água e marcos', () => {
  for (const s of allSites()) {
    const { net, D } = networkOf(s.city), f = siteFrame(s), walk = D.calcada;
    for (let u = HUB.lot.u0; u <= HUB.lot.u1; u += 2) for (let v = 1.5; v <= HUB.lot.v1 + 2; v += 2) {
      const p = f.toWorld(u, v), near = net.nearest(p.x, p.z);
      assert.ok(!near || near[0] - near[2][4] >= walk + 0.6, `${s.id}: terreno encosta numa rua em (${u}, ${v})`);
      assert.ok(Math.hypot(p.x, p.z) < LIMIT[s.city] - 40, `${s.id}: fora da área jogável`);
    }
    for (const q of D.postos || []) assert.ok(Math.hypot(q.x - s.x, q.z - s.z) > 70, `${s.id}: perto do posto`);
    for (const m of D.marcos || []) assert.ok(Math.hypot(m.x - s.x, m.z - s.z) > Math.max(m.r || 0, (m.w || 0) / 2, (m.d || 0) / 2) + 30, `${s.id}: em cima de ${m.t}`);
    // a frente do terreno dá para a rua que o centro diz que é dela
    const front = f.toWorld(0, -2), near = net.nearest(front.x, front.z);
    assert.equal(D.nomes[near[2][5]], s.street, `${s.id}: rua`);
  }
});

test('vaga de estacionamento: cabe o conjunto inteiro (cavalo + carreta), paralelo à doca e livre do galpão e do pórtico', () => {
  const Z = HUB.zone, rig = HUB.rig.front - HUB.rig.rear - 1.6;
  assert.ok(Z.u1 - Z.u0 >= rig + 8, 'vaga comprida para o conjunto de ' + rig.toFixed(1) + ' m');
  assert.ok(Z.v1 - Z.v0 >= 8, 'vaga larga para manobrar e sobrar folga');
  assert.ok(Z.v1 < HUB.building.v0 - 2, 'a vaga termina antes do galpão');
  const C = HUB.crane;
  assert.ok(C.v - 6 > Z.v0 - 1.5 && C.v + 6 < Z.v1 + 3 + 1, 'colunas do pórtico ao redor da vaga, não dentro dela');
  assert.ok(C.u1 > Z.u1, 'o pórtico passa das pontas da vaga');
  assert.ok(HUB.driveways.every(u => u > HUB.lot.u0 + 4 && u < HUB.lot.u1 - 4));
  // quem para na vaga, paralelo, é aceito; torto, fora ou em movimento, não
  const hub = new LogisticsHub(null, 'tupi', 'carga'), mid = (Z.v0 + Z.v1) / 2, h = hub.heading(1);
  const front = hub.toWorld(5, mid), rear = hub.toWorld(5 - (HUB.rig.front - HUB.rig.rear), mid);
  assert.equal(hub.zoneProblem(front, rear, h, 0), null);
  assert.equal(hub.zoneProblem(front, rear, hub.heading(-1), 0), null, 'também vale parado no sentido contrário');
  assert.match(hub.zoneProblem(front, rear, h + 0.9, 0), /paralelo/);
  assert.match(hub.zoneProblem(front, rear, h, 3), /Pare/);
  assert.match(hub.zoneProblem(hub.toWorld(40, mid), rear, h, 0), /vaga/);
  assert.match(hub.zoneProblem(front, hub.toWorld(-30, mid), h, 0), /vaga/, 'a carreta também precisa estar dentro');
  assert.match(hub.zoneProblem(hub.toWorld(5, Z.v1 + 3), hub.toWorld(-9, Z.v1 + 3), h, 0), /vaga/);
  assert.ok(hub.inLot(front.x, front.z) && !hub.inLot(hub.toWorld(0, -10).x, hub.toWorld(0, -10).z));
});

test('carga na carreta: as 28 peças ficam sobre o piso e dentro da carroceria, em todas as variantes, e não se atravessam', () => {
  const deck = VEHICLES.actros.trailer.deck, bays = bayCenters(deck);
  assert.equal(bays.length, 2);
  for (const variant of Object.keys(VARIANTS)) {
    const pieces = layoutPieces(variant, deck, 7), half = pieceHalf(variant), V = VARIANTS[variant];
    assert.equal(pieces.length, MAX_PIECES, variant);
    for (const p of pieces) {
      assert.ok(Math.abs(p.x) + half.x <= deck.half + 0.02, `${variant}: sai pela lateral`);
      assert.ok(p.z - half.z >= deck.z1 - 0.05 && p.z + half.z <= deck.z0 + 0.05, `${variant}: sai pelo comprimento do piso`);
      assert.ok(p.y - (V.h ? V.h / 2 : V.d / 2) >= deck.y - 1e-6, `${variant}: atravessa o piso`);
    }
    // peças da mesma camada e baia não se sobrepõem; as de cima apoiam nas de baixo
    const cell = V.d ?? V.w;
    for (const a of pieces) for (const b of pieces) {
      if (a === b || a.bay !== b.bay || a.layer !== b.layer) continue;
      assert.ok(Math.abs(a.x - b.x) >= cell * 0.97 - 1e-6, `${variant}: peças se sobrepõem`);
    }
    // ordem de empilhar: de baixo para cima (descarregar tira as de cima primeiro)
    for (let i = 1; i < pieces.length; i++) assert.ok(pieces[i].layer >= pieces[i - 1].layer, `${variant}: ordem da pilha`);
    // altura total dentro do limite legal de 4,4 m
    assert.ok(Math.max(...pieces.map(p => p.y)) + (V.h ?? V.d) / 2 <= 4.4, `${variant}: alto demais`);
  }
  for (const s of stakePositions(deck)) assert.ok(Math.abs(s.x) > deck.half && s.z < deck.z0 && s.z > deck.z1);
  assert.deepEqual(layoutPieces('toras', deck, 1).map(p => p.layer), layoutPieces('toras', deck, 2).map(p => p.layer), 'a semente só varia folgas');
});

test('o ciclo dos contratos dura 20 minutos', () => {
  assert.equal(cycleAt(0), 0);
  assert.equal(cycleAt(20 * 60 * 1000 - 1), 0);
  assert.equal(cycleAt(20 * 60 * 1000), 1);
});

test('carreta e carga na rede: o código volta igual ao que foi enviado', async () => {
  const { encodeRig, decodeRig } = await import('../src/freight/RigNet.js');
  assert.equal(decodeRig(0), null);
  assert.deepEqual(decodeRig(encodeRig(true, null, 0)), { coupled: true, variant: null, count: 0 });
  for (const variant of Object.keys(VARIANTS)) for (const coupled of [true, false]) for (const count of [0, 1, 17, 28]) {
    assert.deepEqual(decodeRig(encodeRig(coupled, variant, count)), { coupled, variant, count });
  }
  assert.ok(encodeRig(true, 'barras', 28) < 4000, 'cabe no que o servidor repassa');
});
