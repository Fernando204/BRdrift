import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  RULES, PLACES, RESTAURANTS, newCareer, levelFor, generateOrders, validateOrder, settle, deadlineOf, applyDelivery, applyCancel,
  reachOf, spotOf, cycleAt, offersFor, specialsFor, estimatePay,
} from '../src/delivery/DeliveryRules.js';
import {
  siteLayout, frameOf, siteSolids, siteCircles, diningTables, inLot, atDoor, carAtRestaurant, entrancePoint, WALL,
} from '../src/delivery/RestaurantSites.js';
import { lotPieces } from '../src/delivery/RestaurantBuilder.js';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';

const json = p => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const CITIES = ['salto', 'praia', 'jua', 'tupi', 'maraca', 'pitanga', 'aurora', 'itavera'];
const MAPFILE = { salto: 'salto_de_pirapora', praia: 'enseada_do_sol', jua: 'jua', tupi: 'tupi', maraca: 'maraca', pitanga: 'pitanga', aurora: 'aurora', itavera: 'itavera' };
const site = r => ({ ...r.site, cat: r.cat });

test('as tabelas do jogo e do servidor são as mesmas', () => {
  assert.deepEqual(json('../src/delivery/delivery.rules.json'), json('../server/src/main/resources/delivery-rules.json'));
  assert.deepEqual(json('../src/delivery/delivery.places.json'), json('../server/src/main/resources/delivery-places.json'));
});

test('restaurantes nas oito cidades, das oito categorias, com identidade própria', () => {
  assert.equal(RESTAURANTS.length, 60);
  for (const city of CITIES) assert.ok(RESTAURANTS.filter(r => r.city === city).length >= 6, city);
  const cats = new Set(RESTAURANTS.map(r => r.cat));
  for (const c of ['hamburgueria', 'pizzaria', 'tradicional', 'lanchonete', 'mexicano', 'japones', 'fastfood', 'brasileira']) assert.ok(cats.has(c), c);
  assert.equal(new Set(RESTAURANTS.map(r => r.name)).size, RESTAURANTS.length, 'nomes únicos');
  assert.equal(new Set(RESTAURANTS.map(r => r.id)).size, RESTAURANTS.length);
  for (const r of RESTAURANTS) {
    assert.equal(r.colors.length, 3);
    assert.ok(r.logo && r.tagline, r.id);
    assert.ok(reachOf(r.id).length > 80, `${r.id} atende bairros da cidade inteira`);
  }
  assert.ok(RESTAURANTS.some(r => r.minLevel > 1), 'restaurantes exclusivos');
});

test('terreno: na calçada de uma rua, sem rua por dentro, entrada voltada para a rua, longe uns dos outros', () => {
  for (const city of CITIES) {
    const D = json(`../assets/maps/${MAPFILE[city]}/${MAPFILE[city]}.json`);
    const net = new RoadNetwork(D.ruas.map(r => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10) })), D.larguras);
    const list = RESTAURANTS.filter(r => r.city === city);
    for (const r of list) {
      const s = site(r), f = frameOf(s), L = siteLayout(s);
      for (let u = -s.w / 2 + 0.8; u < s.w / 2; u += 2) for (let v = 0.8; v < s.d; v += 2) {
        const p = f.toWorld(u, v);
        assert.ok(!net.isOnRoad(p.x, p.z), `${r.id}: rua dentro do terreno (${u}, ${v})`);
      }
      const e = entrancePoint(s), q = net.nearest(e.x, e.z);
      assert.ok(q && q[0] < q[2][4] + 1.5, `${r.id}: a entrada do estacionamento dá para a rua`);
      assert.ok(L.bays.length >= 2 && L.pickupBay.pickup, `${r.id}: vagas e vaga de retirada`);
      for (const o of list) if (o !== r) assert.ok(Math.hypot(o.site.x - r.site.x, o.site.z - r.site.z) > 120, `${r.id} perto de ${o.id}`);
    }
  }
});

test('planta: prédio, estacionamento e varanda dentro do lote; porta com balizadores (gente passa, carro não)', () => {
  for (const r of RESTAURANTS) {
    const s = site(r), L = siteLayout(s), B = L.building, D = L.door;
    assert.ok(B.u0 >= -s.w / 2 && B.u1 <= s.w / 2 && B.v1 <= s.d && B.v0 >= 2.5, r.id);
    assert.ok(L.parking.u1 <= B.u0 || L.parking.u0 >= B.u1, `${r.id}: estacionamento ao lado do prédio`);
    const [b0, b1] = L.bollards, gap = Math.abs(b1.u - b0.u) - b0.r - b1.r;
    assert.ok(gap > 2 * 0.32 && gap < 2 * 1.0, `${r.id}: vão entre balizadores ${gap.toFixed(2)}`);
    assert.ok(D.w - 2 * 1.05 > 0.3, 'a pessoa (raio 1,05 contra paredes) passa pela porta');
    // a porta é um vão na fachada (as paredes não fecham a porta)
    const solids = siteSolids(s);
    for (const [u0, v0, u1, v1] of solids) assert.ok(!(D.u > u0 && D.u < u1 && D.v + 0.1 > v0 && D.v + 0.1 < v1), `${r.id}: parede na porta`);
    // mesas do salão: entre a fachada e o balcão, com corredor de entrada (1ª fileira a 2,4 m da fachada)
    for (const [u, v] of diningTables(s)) {
      assert.ok(u > B.u0 + WALL && u < B.u1 - WALL && v < L.counter.v0 - 1.4, r.id);
      assert.ok(v - B.v0 >= 2.3, `${r.id}: corredor de entrada`);
    }
    assert.ok(siteCircles(s).length >= 4);
  }
});

test('chão do pátio em peças que não se sobrepõem (sem piso piscando) e que não entram no prédio nem no estacionamento', () => {
  const area = r => (r[2] - r[0]) * (r[3] - r[1]);
  const over = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  for (const r of RESTAURANTS) {
    const s = site(r), L = siteLayout(s), B = L.building, P = L.parking;
    const pieces = lotPieces(L, s);
    const others = [[B.u0, 0, B.u1, B.v1], [P.u0, P.v0, P.u1, P.v1]];   // varanda + prédio e estacionamento têm piso próprio
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) assert.equal(over(pieces[i], pieces[j]), 0, `${r.id}: peças ${i} e ${j}`);
      for (const o of others) assert.ok(over(pieces[i], o) < 1e-6, `${r.id}: pátio sobre outro piso`);
    }
    const total = pieces.reduce((a, p) => a + area(p), 0) + others.reduce((a, p) => a + area(p), 0);
    assert.ok(Math.abs(total - s.w * s.d) < 0.05, `${r.id}: o terreno inteiro tem piso (${total.toFixed(2)} de ${(s.w * s.d).toFixed(2)})`);
  }
});

test('interação: a pé na porta ou no balcão, de carro no pátio e devagar', () => {
  const r = RESTAURANTS[0], s = site(r), L = siteLayout(s), f = frameOf(s);
  const door = f.toWorld(L.door.u, L.door.v - 1.5), counter = f.toWorld((L.counter.u0 + L.counter.u1) / 2, L.counter.v0 - 1.2);
  assert.ok(atDoor(s, door.x, door.z));
  assert.ok(atDoor(s, counter.x, counter.z));
  const far = f.toWorld(0, -20);
  assert.ok(!atDoor(s, far.x, far.z));
  const bay = f.toWorld(L.pickupBay.u, L.pickupBay.v);
  assert.ok(carAtRestaurant(s, bay.x, bay.z, 0.5));
  assert.ok(!carAtRestaurant(s, bay.x, bay.z, 9), 'correndo não');
  assert.ok(inLot(s, bay.x, bay.z) && !inLot(s, far.x, far.z));
});

test('valores de referência iguais aos do servidor (DeliveryRulesTest.java)', () => {
  const A = { id: 'a', restaurant: 'salto-brasa-burger', city: 'salto', destCity: 'salto', spot: 5, meters: 1343, kind: 'hamburguer', size: 2, items: 'x', special: null, prep: 20, cycle: 1 };
  assert.equal(deadlineOf(A), 216);
  let s = settle(A, newCareer(), 216 * 0.5, 0);
  assert.deepEqual([s.pay, s.xp, s.stars, s.onTime], [76, 69, 5, true]);
  assert.deepEqual(s.parts, { base: 65, special: 0, time: 7, bonus: 4 });
  const B = { ...A, id: 'b', restaurant: 'jua-fogao-a-lenha', city: 'jua', destCity: 'jua', spot: 10, meters: 778, kind: 'marmita', size: 3, special: 'expresso' };
  assert.equal(deadlineOf(B), 110);
  s = settle(B, { ...newCareer(), level: 3, rating: 4.5, streak: 3 }, 110 * 1.25, 1);
  assert.deepEqual([s.pay, s.xp, s.stars, s.onTime], [75, 63, 2.5, false]);
  assert.deepEqual(s.parts, { base: 66, special: 20, time: -11, bonus: 0 });
  const C = { ...A, id: 'c', restaurant: 'praia-taco-surf', city: 'praia', destCity: 'praia', spot: 3, meters: 688, kind: 'mexicano', size: 4, special: 'fragil' };
  s = settle(C, { ...newCareer(), level: 4, rating: 4.8, streak: 7 }, 100, 2);
  assert.deepEqual([s.pay, s.xp, s.stars], [120, 82, 3]);
  assert.deepEqual(s.parts, { base: 73, special: 18, time: 9, bonus: 20 });
  assert.equal(levelFor(1500, 3.9, 1), 2);
  assert.equal(levelFor(1500, 4.0, 1), 3);
  assert.equal(levelFor(100, 5, 3), 3, 'nunca desce');
  assert.equal(applyCancel(newCareer(), 3).rating, 4.76);
});

test('pedidos variados por restaurante, distância, tamanho e especiais; sempre válidos para quem recebe', () => {
  const kinds = new Set(), sizes = new Set(), specials = new Set();
  let short = 0, long = 0;
  for (const r of RESTAURANTS) for (let cycle = 5000; cycle < 5012; cycle++) for (const level of [1, 3, 5]) {
    const career = { ...newCareer(), level, xp: [0, 0, 1500, 4000, 9000][level - 1], rating: 4.9 };
    const now = cycle * RULES.cycleSeconds * 1000 + 1000;
    const list = generateOrders(r.id, cycle, career);
    if (level < r.minLevel) { assert.equal(list.length, 0, `${r.id} é exclusivo`); continue; }
    assert.deepEqual(list, generateOrders(r.id, cycle, career), 'a mesma rodada dá os mesmos pedidos');
    assert.ok(list.length >= 1 && list.length <= offersFor(career));
    for (const o of list) {
      assert.equal(validateOrder(o, career, now), null, JSON.stringify(o));
      assert.equal(o.destCity, o.city, 'por enquanto, na mesma cidade');
      assert.ok(spotOf(o.destCity, o.spot), 'endereço existe');
      assert.ok(o.meters <= RULES.levels[level - 1].maxKm * 1000 && o.size <= RULES.levels[level - 1].maxSize);
      kinds.add(o.kind), sizes.add(o.size), o.special && specials.add(o.special);
      if (o.meters < 700) short++;
      if (o.meters > 2500) long++;
    }
  }
  for (const k of Object.keys(RULES.kinds)) assert.ok(kinds.has(k), `tem pedido de ${k}`);
  assert.equal(sizes.size, 5);
  assert.ok(specials.size >= 3, [...specials].join());
  assert.ok(short > 100 && long > 20, `curtas ${short}, longas ${long}`);
  // o iniciante não recebe especiais nem pedidos grandes
  assert.deepEqual(specialsFor(newCareer()), []);
});

test('validação: nível, alcance, tamanho, especiais e rodada velha', () => {
  const career = { ...newCareer(), level: 2, rating: 4.1 }, cycle = 9000, now = cycle * RULES.cycleSeconds * 1000;
  const [o] = generateOrders('salto-brasa-burger', cycle, career);
  assert.equal(validateOrder(o, career, now), null);
  assert.match(validateOrder({ ...o, restaurant: 'salto-sakura' }, career, now), /exclusivo|Endereço/);
  assert.match(validateOrder({ ...o, size: 4 }, career, now), /grande/);
  assert.match(validateOrder({ ...o, special: 'vip' }, career, now), /especial/);
  assert.match(validateOrder({ ...o, cycle: cycle - 5 }, career, now), /saiu da lista/);
  assert.match(validateOrder({ ...o, destCity: 'jua' }, career, now), /entre cidades/);
  assert.match(validateOrder({ ...o, meters: o.meters + 1 }, career, now), /fora da área/);
});

test('pagamento: atraso paga menos (até a metade), batida baixa a nota, teto respeitado, economia na faixa do táxi', () => {
  const [o] = generateOrders('salto-bella-pirapora', 7000, newCareer());
  const d = deadlineOf(o), c = newCareer();
  const early = settle(o, c, d * 0.5).pay, onTime = settle(o, c, d * 0.95).pay, late = settle(o, c, d * 1.5).pay, veryLate = settle(o, c, d * 2.5).pay;
  assert.ok(early > onTime && onTime > late && late > veryLate, [early, onTime, late, veryLate].join());
  assert.ok(veryLate >= Math.round(onTime * 0.5) - 2);
  assert.ok(settle(o, c, d * 0.9, 2).stars < settle(o, c, d * 0.9, 0).stars);
  for (const r of RESTAURANTS) for (const lv of [1, 5]) {
    const career = { ...newCareer(), level: lv, rating: 5, streak: 9 };
    for (const x of generateOrders(r.id, 7001, career)) {
      const p = settle(x, career, 1).pay;
      assert.ok(p <= RULES.pay.maxPay && p >= 1);
      if (lv === 1) assert.ok(p < 120, `${x.id}: iniciante ganha ${p}`);
    }
  }
  // por km, parecido com o táxi (40 moedas/km no nível 1): nem muito mais nem muito menos
  const perKm = estimatePay({ ...o, meters: 2000, size: 1, special: null }, 1) / 2;
  assert.ok(perKm > 25 && perKm < 60, perKm);
});

test('progressão: entregas sobem o XP e o nível; avaliação baixa segura a promoção', () => {
  let c = newCareer();
  const [o] = generateOrders('salto-brasa-burger', 7100, c);
  for (let i = 0; i < 40 && c.level < 2; i++) c = applyDelivery(c, o, settle(o, c, deadlineOf(o) * 0.6));
  assert.equal(c.level, 2);
  assert.ok(c.onTime === c.deliveries && c.streak === c.deliveries && c.coins > 0 && c.meters === o.meters * c.deliveries);
  // muita gente cancelada: avaliação cai e o nível 3 não vem só com XP
  let bad = { ...newCareer(), xp: 1600, level: 2, rating: 5 };
  for (let i = 0; i < 10; i++) bad = applyCancel(bad, 1);
  assert.ok(bad.rating < 4);
  assert.equal(levelFor(bad.xp, bad.rating, bad.level), 2);
  assert.equal(levelFor(bad.xp, 4.2, bad.level), 3);
});

test('rodadas de pedidos de 3 minutos', () => {
  assert.equal(cycleAt(0), 0);
  assert.equal(cycleAt(RULES.cycleSeconds * 1000 - 1), 0);
  assert.equal(cycleAt(RULES.cycleSeconds * 1000), 1);
  assert.ok(PLACES.spots.salto.length >= 250);
});
