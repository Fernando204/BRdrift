import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  GARAGE_SITES, GARAGE_CAPACITY, GARAGE, GARAGE_BAYS, GARAGE_ZONE, BAY_EXIT_V, siteFrame, garageSite, garageBlocks,
  garageFloorAt, inGarageZone, garageSolids,
} from '../src/environment/garage/GarageLayout.js';
import {
  DEALER_LAYOUT as DL, DEALER_SPOTS, SPOT_RADIUS, dealerWorldPoint, dealerToLocal, dealerHeading, spotHeading, dealerBlocks,
  atDealerDesk, dealerSolids, spotRect,
} from '../src/environment/dealer/DealerLayout.js';
import { CLUB_LAYOUT } from '../src/environment/club/ClubLayout.js';
import { WORKSHOP_LAYOUT } from '../src/environment/workshop/WorkshopLayout.js';
import { RESIDENCE_LAYOUT } from '../src/environment/residence/ResidenceLayout.js';
import { POSTOS } from '../src/environment/maps/city/postos.js';
import { offlineStock } from '../src/environment/dealer/DealerStock.js';

const json = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const MAPS = { salto: json('../assets/maps/salto_de_pirapora/salto_de_pirapora.json'), praia: json('../assets/maps/enseada_do_sol/enseada_do_sol.json') };
const CATALOG = json('../server/src/main/resources/catalog.json');
const CAR_HALF = [0.88, 2.31];   // o maior carro do jogo (meia largura, meio comprimento)

/** Segmentos de rua do mapa com a largura da pista e da calçada (ou acostamento) de cada um. */
function roadsOf(D) {
  const out = [];
  D.ruas.forEach((r, i) => {
    const sw = D.versao >= 2 ? (D.vias[i * 2 + 1] ? D.calcadas[r[0]] : 1.3) : (r[0] === 7 ? 0 : D.calcada);
    for (let k = 2; k < r.length - 2; k += 2) out.push([r[k] / 10, r[k + 1] / 10, r[k + 2] / 10, r[k + 3] / 10, D.larguras[r[0]], D.nomes[r[1]], sw]);
  });
  return out;
}
const ROADS = { salto: roadsOf(MAPS.salto), praia: roadsOf(MAPS.praia) };

/** Folga (m) do ponto até o fim da calçada da rua mais perto, e o nome dessa rua. */
function nearestRoad(map, x, z) {
  let best = [Infinity, null];
  for (const [x0, z0, x1, z1, hw, name, sw] of ROADS[map]) {
    const dx = x1 - x0, dz = z1 - z0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)));
    const edge = Math.hypot(x0 + t * dx - x, z0 + t * dz - z) - hw - sw;
    if (edge < best[0]) best = [edge, name];
  }
  return best;
}

// mesmo teste de colisão do CityMap ([x, z, cos, sin, meia largura, meia profundidade])
function insideRect(o, x, z, margin = 0) {
  const dx = x - o[0], dz = z - o[1], lx = dx * o[2] + dz * o[3], lz = -dx * o[3] + dz * o[2];
  return Math.abs(lx) <= o[4] + margin && Math.abs(lz) <= o[5] + margin;
}

const allSites = Object.entries(GARAGE_SITES).flatMap(([map, list]) => list.map(site => ({ map, site })));

test('as garagens são as do servidor: 3 em cada cidade, 4 carros em cada (24 no máximo)', () => {
  const server = CATALOG.garages;
  assert.equal(server.capacity, GARAGE_CAPACITY);
  assert.deepEqual(server.list.map(g => g.id).sort(), allSites.map(s => s.site.id).sort());
  for (const g of server.list) assert.equal(garageSite(g.id) && allSites.find(s => s.site.id === g.id).map, g.map);
  assert.equal(GARAGE_SITES.salto.length, 3);
  assert.equal(GARAGE_SITES.praia.length, 3);
  assert.equal(server.list.length * server.capacity, 24);
  // começa com duas (uma em cada cidade); as outras custam 5000
  assert.deepEqual(server.starting, ['salto-1', 'praia-1']);
  assert.equal(server.price, 5000);
});

test('referencial do terreno: ida e volta; o carro pego sai de frente para a rua', () => {
  for (const { site } of allSites) {
    const f = siteFrame(site), p = f.toWorld(3, -12), l = f.toLocal(p.x, p.z);
    assert.ok(Math.abs(l.u - 3) < 1e-9 && Math.abs(l.v + 12) < 1e-9);
    const h = f.heading(0, 1), a = f.toWorld(0, -6), b = f.toLocal(a.x + Math.sin(h), a.z + Math.cos(h));
    assert.ok(Math.abs(b.u) < 1e-9 && Math.abs(b.v + 5) < 1e-9, site.id);
  }
});

test('nenhum terreno (garagens e concessionária) encosta em rua ou calçada, e cada um fica na sua rua', () => {
  const lots = [...allSites.map(({ map, site }) => ({ map, id: site.id, street: site.street, toWorld: siteFrame(site).toWorld, F: GARAGE.footprint })),
    { map: DL.map, id: 'concessionária', street: DL.street, toWorld: dealerWorldPoint, F: DL.footprint }];
  for (const lot of lots) {
    const F = lot.F;
    for (let u = F.u0; u <= F.u1 + 1e-9; u += 0.5) for (let v = F.v0; v <= F.v1 - 0.45; v += 0.5) {
      const p = lot.toWorld(u, v), [edge] = nearestRoad(lot.map, p.x, p.z);
      assert.ok(edge >= -0.05, `${lot.id} encosta numa rua em ${u},${v} (${edge.toFixed(2)} m)`);
    }
    const front = lot.toWorld(0, F.v1 + 0.5);
    assert.equal(nearestRoad(lot.map, front.x, front.z)[1], lot.street, lot.id);
  }
});

test('longe dos postos, da boate, da oficina, do prédio do protagonista e uns dos outros', () => {
  const salto = [...GARAGE_SITES.salto.map(s => siteFrame(s).toWorld(0, -10)), dealerWorldPoint(0, -16)];
  for (const c of salto) {
    for (const p of POSTOS) assert.ok(Math.hypot(p.x - c.x, p.z - c.z) > 60, `perto do posto ${p.id}`);
    for (const L of [CLUB_LAYOUT, RESIDENCE_LAYOUT]) assert.ok(Math.hypot(L.x - c.x, L.z - c.z) > 150);
    assert.ok(Math.hypot(WORKSHOP_LAYOUT.x - c.x, WORKSHOP_LAYOUT.z - c.z) > 60, 'colado na oficina');
  }
  for (const p of MAPS.praia.postos) for (const s of GARAGE_SITES.praia) {
    const c = siteFrame(s).toWorld(0, -10);
    assert.ok(Math.hypot(p.x - c.x, p.z - c.z) > 60);
  }
  for (const list of Object.values(GARAGE_SITES)) for (const a of list) for (const b of list) {
    if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 300, `${a.id} e ${b.id} muito perto`);
  }
  // a concessionária fica no lugar dela (a do pátio da oficina não sobrepõe)
  const w = WORKSHOP_LAYOUT;
  for (let u = DL.footprint.u0; u <= DL.footprint.u1; u += 1) for (let v = DL.footprint.v0; v <= DL.footprint.v1; v += 1) {
    const p = dealerWorldPoint(u, v), dx = p.x - w.x, dz = p.z - w.z;
    const lu = dx * Math.cos(w.rotation) - dz * Math.sin(w.rotation), lv = dx * Math.sin(w.rotation) + dz * Math.cos(w.rotation);
    assert.ok(!(lu > w.footprint.u0 && lu < w.footprint.u1 && lv > w.footprint.v0 && lv < w.footprint.v1), 'sobrepõe a oficina');
  }
});

test('garagem: pátio, boxes com folga para o maior carro e portões na fachada', () => {
  const B = GARAGE.building;
  assert.equal(GARAGE_BAYS.length, GARAGE_CAPACITY);
  for (const bay of GARAGE_BAYS) {
    // entre as divisórias (a cada 3,6 m) e dentro do galpão, com o carro inteiro
    assert.ok(bay.u - CAR_HALF[0] > Math.floor((bay.u + 7.2) / 3.6) * 3.6 - 7.2 + 0.1, `box ${bay.index} encosta na divisória`);
    assert.ok(bay.v - CAR_HALF[1] > B.v0 + B.wall && bay.v + CAR_HALF[1] < B.v1 - B.wall, `box ${bay.index} fora do galpão`);
    assert.ok(GARAGE.door.width > 2 * CAR_HALF[0] + 0.8, 'portão estreito');
    // o carro pego aparece no pátio, fora do galpão, dentro da zona do botão
    assert.ok(BAY_EXIT_V - CAR_HALF[1] > B.v1 + 0.3 && BAY_EXIT_V < 0);
  }
  for (const { site } of allSites) {
    const f = siteFrame(site), rects = garageSolids().map(r => f.rect(...r));
    for (const bay of GARAGE_BAYS) {
      const p = f.toWorld(bay.u, BAY_EXIT_V);
      assert.ok(inGarageZone(site, p.x, p.z), 'saída fora da zona do botão');
      assert.notEqual(garageFloorAt(site, p.x, p.z), null);
      for (const o of rects) assert.ok(!insideRect(o, p.x, p.z, 1.05 + 0.5), 'saída encostada na parede');
    }
    // a zona do botão é o pátio: da calçada não aparece, de dentro do galpão também não
    const street = f.toWorld(0, 3), inside = f.toWorld(0, -15);
    assert.ok(!inGarageZone(site, street.x, street.z) && !inGarageZone(site, inside.x, inside.z));
    assert.ok(garageBlocks(site, inside.x, inside.z) && !garageBlocks(site, street.x, street.z + 30));
  }
  assert.ok(GARAGE_ZONE.v0 >= B.v1 - 0.2 && GARAGE_ZONE.v1 <= GARAGE.lot.v1);
});

test('concessionária: 6 vagas da vitrine (as do servidor), plataformas sem encostar em nada e porta até o balcão', () => {
  assert.equal(DEALER_SPOTS.length, CATALOG.dealer.slots);
  const B = DL.building, solids = dealerSolids().map(r => [r, null]);
  const p = dealerWorldPoint(4, -20), l = dealerToLocal(p.x, p.z);
  assert.ok(Math.abs(l.u - 4) < 1e-9 && Math.abs(l.v + 20) < 1e-9);
  DEALER_SPOTS.forEach((spot, i) => {
    const r = SPOT_RADIUS;
    if (spot.inside) assert.ok(spot.u - r > B.u0 + B.wall && spot.u + r < B.u1 - B.wall && spot.v - r > B.v0 + B.wall && spot.v + r < B.v1 - B.wall, `plataforma ${i} fora do salão`);
    else assert.ok(spot.v - r > B.v1 && spot.v + r < DL.lot.v1 && Math.abs(spot.u) + r < DL.lot.u1, `base ${i} fora do pátio`);
    for (const [s] of solids) assert.ok(!(spot.u + r > s[0] && spot.u - r < s[2] && spot.v + r > s[1] && spot.v - r < s[3]), `vaga ${i} encosta em parede/balcão`);
    DEALER_SPOTS.forEach((o, j) => { if (j > i) assert.ok(Math.hypot(o.u - spot.u, o.v - spot.v) > 2 * r + 0.8, `vagas ${i} e ${j} juntas`); });
    // o carro (o maior) cabe na plataforma, em qualquer ângulo
    assert.ok(Math.hypot(...CAR_HALF) < r + 0.2);
    const h = spotHeading(spot), c = dealerWorldPoint(spot.u, spot.v), ahead = dealerToLocal(c.x + Math.sin(h), c.z + Math.cos(h));
    assert.ok(Math.abs(ahead.u - spot.u - Math.sin(spot.yaw)) < 1e-9 && Math.abs(ahead.v - spot.v - Math.cos(spot.yaw)) < 1e-9);
    assert.ok(insideRect(spotRect(spot), c.x, c.z));
  });
  // a pé: da porta até o balcão em linha reta, sem passar por carro, plataforma ou parede
  const rects = [...dealerSolids().map(r => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2, r]), ...DEALER_SPOTS.map(s => [s.u, s.v, null])];
  for (let v = B.v1 + 2; v >= DL.desk.v1 + 0.8; v -= 0.25) {
    for (const s of DEALER_SPOTS) assert.ok(Math.hypot(s.u, s.v - v) > SPOT_RADIUS + 0.5, 'caminho passa por uma plataforma');
    for (const r of dealerSolids()) assert.ok(!(0 > r[0] - 0.35 && 0 < r[2] + 0.35 && v > r[1] - 0.35 && v < r[3] + 0.35), `caminho bate em ${r} (v ${v})`);
  }
  assert.ok(rects.length > 6 && DL.door.u1 - DL.door.u0 > 1.2);
  const desk = dealerWorldPoint(0, DL.desk.v1 + 1.2), far = dealerWorldPoint(0, DL.desk.v1 + 5), behind = dealerWorldPoint(0, DL.desk.v0 - 0.6);
  assert.ok(atDealerDesk(desk.x, desk.z) && !atDealerDesk(far.x, far.z) && !atDealerDesk(behind.x, behind.z));
  assert.ok(dealerBlocks(desk.x, desk.z) && Math.abs(dealerHeading(0, 1) - dealerHeading(0, 1)) < 1e-12);
});

test('raridade do servidor: todos os carros do jogo têm peso; Mustangs e Porsche são os mais raros', () => {
  const weights = Object.assign({}, ...CATALOG.dealer.rarities.map(r => r.cars));
  for (const c of CATALOG.cars) assert.ok(weights[c.id] > 0, `${c.id} nunca aparece na concessionária`);
  const rare = ['mustang', 'porsche', 'mustang_rtr'], others = CATALOG.cars.map(c => c.id).filter(id => !rare.includes(id));
  for (const r of rare) for (const o of others) assert.ok(weights[r] < weights[o], `${r} não é mais raro que ${o}`);
  assert.ok(weights.gol_g5 === Math.max(...Object.values(weights)), 'o Gol é o mais comum');
  assert.ok(CATALOG.dealer.tunedChance > 0 && CATALOG.dealer.tunedChance <= 0.15, 'tunados: chance pequena');
});

test('vitrine offline (enfeite sem servidor): 6 carros conhecidos, igual no mesmo dia', () => {
  const a = offlineStock(123), b = offlineStock(123), c = offlineStock(124);
  assert.equal(a.length, DEALER_SPOTS.length);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});
