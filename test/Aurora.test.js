import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITY_SITES, placeCityExtras } from '../src/environment/maps/citySites.js';
import { CLUB_LAYOUT, clubWorldPoint, clubToLocal, CLUB_HEADING_TO_BUILDING, clubHeading } from '../src/environment/club/ClubLayout.js';
import { RESIDENCE_LAYOUT, residenceWorldPoint } from '../src/environment/residence/ResidenceLayout.js';
import { DEALER_LAYOUT, dealerWorldPoint } from '../src/environment/dealer/DealerLayout.js';
import { WORKSHOP_LAYOUT, workshopWorldPoint, atWorkshopEntry, HEADING_INTO_SHOP } from '../src/environment/workshop/WorkshopLayout.js';
import { PARKING_SITE, toWorld as parkingWorld, LOT, DECK, HELIX } from '../src/environment/parking/ParkingLayout.js';
import { FREIGHT_SITES } from '../src/freight/FreightSites.js';
import { GARAGE_SITES } from '../src/environment/garage/GarageLayout.js';
import { MOTO_SHOP_LAYOUT, motoShopWorldPoint } from '../src/environment/motoshop/MotoShopLayout.js';
import { restaurantsIn } from '../src/delivery/DeliveryRules.js';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';

const json = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const D = json('../assets/maps/aurora/aurora.json');
const net = new RoadNetwork(D.ruas.map(r => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10) })), D.larguras);
const LIMIT = 3600;
after(() => placeCityExtras('salto'));

const EXTRAS = {
  boate: [CLUB_LAYOUT, clubWorldPoint, () => CLUB_LAYOUT.footprint],
  casa: [RESIDENCE_LAYOUT, residenceWorldPoint, () => RESIDENCE_LAYOUT.footprint],
  concessionária: [DEALER_LAYOUT, dealerWorldPoint, () => DEALER_LAYOUT.footprint],
  'loja de motos': [MOTO_SHOP_LAYOUT, motoShopWorldPoint, () => MOTO_SHOP_LAYOUT.footprint],
  oficina: [WORKSHOP_LAYOUT, workshopWorldPoint, () => WORKSHOP_LAYOUT.footprint],
  estacionamento: [PARKING_SITE, parkingWorld, () => ({ u0: LOT.u0, u1: HELIX.cu + HELIX.r1, v0: LOT.v0, v1: DECK.v1 })],
};

test('Monte Aurora é maior que Salto de Pirapora e tem parque com lago, autódromo e o túnel para a rodovia', () => {
  assert.ok(LIMIT > 3200 && D.meia > LIMIT);
  assert.equal(D.tunel.para, 'rodovia');
  const lake = D.aguas[0].pts.map(([x, z]) => Math.hypot(x, z));
  assert.ok(Math.min(...lake) > 250, 'um grande lago no centro');
  assert.ok(D.autodromo.comprimento > 3500);
  assert.ok(D.pracas.length > 100 && D.pracas.every(t => t.length >= 6), 'alamedas, calçadões e pátios têm piso');
  assert.equal(D.postos.length, 9);
  assert.equal(restaurantsIn('aurora').length, 10);
});

test('os extras mudam de lugar com o mapa e voltam para o de Salto', () => {
  const before = clubWorldPoint(3, -20);
  placeCityExtras('aurora');
  assert.equal(CLUB_LAYOUT.x, CITY_SITES.aurora.club.x);
  const p = clubWorldPoint(3, -20), q = clubToLocal(p.x, p.z);
  assert.ok(Math.abs(q.u - 3) < 1e-9 && Math.abs(q.v + 20) < 1e-9);
  assert.equal(CLUB_HEADING_TO_BUILDING, clubHeading(0, -1));
  const w = workshopWorldPoint(0, -6);
  assert.ok(atWorkshopEntry({ ...w, h: HEADING_INTO_SHOP }, 1), 'a oficina atende no lugar novo');
  placeCityExtras('jua');                                   // cidade sem extras: nada muda
  assert.equal(CLUB_LAYOUT.x, CITY_SITES.aurora.club.x);
  placeCityExtras('salto');
  assert.deepEqual(clubWorldPoint(3, -20), before);
});

test('nenhum extra encosta em rua, cada um dá para a rua dele, dentro da cidade', () => {
  placeCityExtras('aurora');
  for (const [name, [L, world, F]] of Object.entries(EXTRAS)) {
    const f = F(), parking = L === PARKING_SITE;
    for (let u = f.u0; u <= f.u1; u += 1) for (let v = f.v0 + (parking ? 0.6 : 0); v <= f.v1 - (parking ? 0 : 0.6); v += 1) {
      const p = world(u, v), q = net.nearest(p.x, p.z);
      assert.ok(!q || q[0] - q[2][4] > 1, `${name}: rua em ${u}, ${v}`);
      assert.ok(Math.hypot(p.x, p.z) < LIMIT - 300, name);
    }
    const front = world(0, parking ? LOT.v0 - 1 : f.v1 + 0.5), q = net.nearest(front.x, front.z);
    assert.equal(D.nomes[q[2][5]], L.street, name);
    assert.ok(q[0] - q[2][4] < L.sidewalk + 1, `${name}: longe da calçada`);
  }
  placeCityExtras('salto');
});

test('os serviços ficam espalhados: nenhum a menos de 200 m de outro e em todos os lados da cidade', () => {
  const S = CITY_SITES.aurora, F = FREIGHT_SITES.aurora;
  const all = [...Object.entries(S), ['carga', F.carga], ['descarga', F.descarga], ...GARAGE_SITES.aurora.map(g => [g.id, g]),
    ...restaurantsIn('aurora').map(r => [r.id, r.site]), ...D.postos.map(p => ['posto ' + p.id, p])];
  assert.equal(all.length, 6 + 2 + 3 + 10 + 9);
  for (const [a, p] of all) for (const [b, q] of all) if (a !== b) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 200, `${a} perto de ${b}: ${Math.hypot(p.x - q.x, p.z - q.z).toFixed(0)} m`);
  const quad = [0, 0, 0, 0];
  for (const [, p] of all) quad[(p.x > 0 ? 1 : 0) + (p.z > 0 ? 2 : 0)]++;
  assert.ok(Math.min(...quad) >= 5, 'quadrantes: ' + quad);
});
