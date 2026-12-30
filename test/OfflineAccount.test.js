import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfflineAccount } from '../src/net/offline/OfflineAccount.js';
import { OfflineClock } from '../src/net/offline/OfflineClock.js';
import { OfflineServer } from '../src/net/offline/OfflineServer.js';
import { OfflineStore } from '../src/net/offline/OfflineStore.js';
import { OfflineTaxi, readSpots } from '../src/net/offline/OfflineTaxi.js';
import { taxiFare, taxiLevel, taxiXp } from '../src/net/offline/TaxiFares.js';
import { ApiClient } from '../src/net/ApiClient.js';
import { cycleAt, generateOrders, newCareer, RESTAURANTS } from '../src/delivery/DeliveryRules.js';
import { generateContracts, legsKm, rewardOf } from '../src/freight/FreightRules.js';
import { levelAt } from '../src/drift/Trail.js';

const catalog = JSON.parse(readFileSync('server/src/main/resources/catalog.json', 'utf8'));
const TAXI = {   // game.taxi do application.yml
  levels: [[0, 8], [1500, 10], [5000, 13], [12000, 16], [25000, 20]].map(([minXp, reaisPerKm], i) => ({ name: 'N' + (i + 1), minXp, reaisPerKm })),
  coinsPerReal: 5, routeDetour: 1.3, avgSpeed: 11, maxAverageSpeed: 45, minRideMeters: 250, maxRideMeters: 4500, maxMinutes: 30, pickupMaxMinutes: 10,
  boardRadius: 11, arriveRadius: 16, maxNpcs: 14, npcsPerPlayer: 2, spawnSeconds: 7, xp: { flat: 25, perKm: 75, maxKm: 8, speedBonusMax: 0.35, slowPenalty: 0.2 },
};

const freshCopy = () => ({
  seq: 0, serverNow: 0,
  profile: {
    username: 'Piloto', playerId: 'BR-AAAA-0001', coins: 1000, selectedCar: 'c1', bestDrift: 100, totalDriftPoints: 100, garages: ['salto-1', 'salto-2'],
    cars: [{ id: 'c1', carId: 'chevette', garage: 'salto-1', bay: 0, kind: 'carro', nitroKit: true, nitro: 2.3 }, { id: 'c2', carId: 'saveiro', garage: 'salto-1', bay: 1, kind: 'carro' }],
    fuel: { c1: 30, c2: 30 }, odometer: { c1: 5, c2: 0 }, trail: { level: 0, best: {}, skins: [] }, position: null,
  },
  taxi: { xp: 0, level: 1, rides: 0, meters: 0, seconds: 0, coins: 0, bestRideXp: 0, history: [] },
  delivery: { career: newCareer(), active: null }, freight: null,
  races: { top: {}, mine: {}, stats: { finishes: 0, wins: 0, podiums: 0, coins: 0 } },
  rules: { coinsPerPoint: 0.02, maxDriftSeconds: 120, maxDriftPointsPerSecond: 3500, fuelPricePerLiter: 6, courtesyLiters: 5, taxi: TAXI },
});

function setup() {
  let time = 1_800_000_000_000;
  const now = () => time, clock = { now };
  const server = new OfflineServer({ copy: freshCopy(), catalog, clock, date: now });
  const api = new ApiClient();
  api.local = server;
  return { server, api, pass: s => { time += s * 1000; }, now, kinds: () => server.journal.entries.map(e => e.k) };
}

test('drift sem internet paga na hora e entra na fila em ordem', async () => {
  const { server, api, pass } = setup();
  const r = await api.bankDrift(10000, 8000);
  assert.deepEqual(r, { coinsEarned: 200, coins: 1200, bestDrift: 10000, newRecord: true });
  pass(20);
  await api.bankDrift(500, 1000);
  assert.deepEqual(server.journal.entries.map(e => [e.seq, e.k, e.points]), [[1, 'drift', 10000], [2, 'drift', 500]]);
  assert.equal(server.pendingCoins, 210);
  assert.equal((await api.me()).coins, 1210);
  await assert.rejects(api.bankDrift(9e6, 1000), { status: 400 });
});

test('posição e combustível só guardam o último aviso', async () => {
  const { server, api, kinds } = setup();
  for (let i = 0; i < 5; i++) await api.savePosition({ map: 'salto', carX: i }), await api.fuelReport('c1', 29 - i, 6 + i);
  assert.deepEqual(kinds(), ['position', 'fuel']);
  assert.equal(server.journal.entries[0].position.carX, 4);
  assert.equal(server.journal.next, 11, 'o número de uma atividade nunca é usado de novo');
  await api.fuelReport('c1', 20, 90);
  assert.deepEqual(kinds(), ['position', 'fuel', 'fuel'], 'trecho longo: o servidor aceita até 100 km por aviso');
  const r = await api.fuelRefill('c1', 20, 5);
  assert.deepEqual([r.cost, r.fuel, r.coins], [30, 25, 970]);
});

test('entrega de comida inteira: aceitar, retirar, entregar', async () => {
  const { api, pass, now, kinds } = setup();
  const rest = RESTAURANTS.find(r => r.minLevel <= 1), order = generateOrders(rest.id, cycleAt(now()), newCareer())[0];
  assert.ok((await api.deliveryAccept(order)).active);
  await assert.rejects(api.deliveryPickup(order.id), { code: 'delivery_preparing' });
  pass(order.prep + 1);
  await api.deliveryPickup(order.id);
  await assert.rejects(api.deliveryDeliver(order.id, 0), { code: 'delivery_too_fast' });
  pass(order.meters / 11);
  const r = await api.deliveryDeliver(order.id, 0);
  assert.equal(r.outcome, 'done');
  assert.equal(r.coins, 1000 + r.result.pay);
  assert.equal(r.career.deliveries, 1);
  assert.equal((await api.deliveryState()).active, null);
  await assert.rejects(api.deliveryAccept(order), { code: 'delivery_done' });
  assert.deepEqual(kinds(), ['delivery-accept', 'delivery-pickup', 'delivery-deliver']);
});

test('frete com todas as paradas', async () => {
  const { api, pass, kinds } = setup(), c = { ...generateContracts('salto', 5)[0], urgent: false };
  await api.freightAccept(c);
  await assert.rejects(api.freightDeliver(c.id, 0), { code: 'freight_too_fast' });
  let last;
  for (let i = 0; i < c.stops.length; i++) pass(legsKm(c)[i] * 60 + 60), last = await api.freightDeliver(c.id, i);
  assert.equal(last.done, true);
  assert.equal(last.coins, 1000 + rewardOf(c));
  assert.equal((await api.freightActive()).active, null);
  assert.equal(kinds().length, 1 + c.stops.length);
});

test('trilha do Guru avança e paga uma vez', async () => {
  const { api } = setup();
  await assert.rejects(api.trailStart(3), { code: 'level_locked' });
  const { run } = await api.trailStart(1), r = await api.trailFinish({ run, points: 60000 });
  assert.equal(r.outcome.coins, levelAt(1).reward);
  assert.equal(r.profile.trail.level, 1);
  await assert.rejects(api.trailFinish({ run, points: 60000 }), { code: 'no_run' });
});

test('carros: trocar, guardar, nitro; loja pede internet', async () => {
  const { api, pass } = setup();
  assert.equal((await api.selectCar('c2', 'salto-1')).selectedCar, 'c2');
  const stored = (await api.storeCar('salto-2')).cars.find(c => c.id === 'c2');
  assert.deepEqual([stored.garage, stored.bay], ['salto-2', 0]);
  await api.nitro('c1', true);
  pass(5);
  const spec = catalog.cars.find(c => c.id === 'chevette').nitro;
  assert.ok(Math.abs((await api.nitro('c1', false)).charge - (2.3 - 5 * spec.flowKgS)) < 0.002);
  for (const call of [api.dealer(), api.turbo('c1', 1), api.aviation(), api.fishCast(3), api.leaderboard(), api.rooms()]) await assert.rejects(call, { code: 'needs_internet' });
});

test('prova de rua: prêmio, recorde e estatísticas', () => {
  const { server } = setup();
  const r = server.raceDone({ race: 'salto-centro', times: [1, 2], score: 0, npcs: [9], prize: 4000, place: 1, value: 2, higher: false });
  assert.deepEqual([r.balance, r.record, r.best], [5000, true, 2]);
  assert.equal(server.raceDone({ race: 'salto-centro', times: [1, 3], score: 0, npcs: [], prize: 0, place: 4, value: 3, higher: false }).record, false);
  assert.deepEqual(server.copy.races.stats, { finishes: 2, wins: 1, podiums: 1, coins: 4000 });
});

test('contas do táxi iguais às do servidor', () => {
  assert.equal(taxiLevel(TAXI, 1499), 1);
  assert.equal(taxiLevel(TAXI, 25000), 5);
  assert.equal(taxiFare(TAXI, 1, 1000), 40);
  assert.equal(taxiFare(TAXI, 5, 1000), 100);
  assert.equal(taxiXp(TAXI, 1000, 1000, 1000 / 11), 100);
  assert.equal(taxiXp(TAXI, 1000, 1000, 30), 135);
  assert.equal(taxiXp(TAXI, 1000, 1000, 300), 80);
});

test('pontos do táxi do jogo são os do servidor', () => {
  const mine = readSpots(JSON.parse(readFileSync('assets/maps/pontos-taxi.json', 'utf8')));
  const theirs = JSON.parse(readFileSync('server/src/main/resources/taxi-spots.json', 'utf8'));
  assert.deepEqual(mine, Object.fromEntries(Object.entries(theirs).map(([m, l]) => [m, l.map(({ kind, ...s }) => s)])));
});

test('táxi sem internet: aceitar, embarcar, levar e receber', async () => {
  const { server, pass, now } = setup(), sent = [];
  const spots = readSpots(JSON.parse(readFileSync('assets/maps/pontos-taxi.json', 'utf8')));
  const car = { map: 'salto', x: 0, z: 0, speed: 0, onFoot: false };
  const taxi = new OfflineTaxi({ where: () => car, done: r => server.taxiDone(r), send: m => sent.push(m), cfg: () => TAXI, xp: () => server.copy.taxi.xp, name: () => 'Piloto', clock: now, load: async () => spots });
  const last = t => sent.filter(m => m.t === t).at(-1);
  await taxi.start();
  taxi.update(1);
  const npcs = sent.filter(m => m.t === 'taxi_npc');
  assert.equal(npcs.length, 4);
  taxi.taxiToggle(true);
  assert.equal(last('taxi_driver').on, true);
  const n = npcs[0].npc;
  taxi.taxiAccept('N' + n.id);
  assert.equal(last('taxi_ride').ride.phase, 'pickup');
  taxi.taxiBoard();
  assert.equal(last('taxi_error').message, 'Pare ao lado do passageiro para embarcar.');
  Object.assign(car, { x: n.x + 3, z: n.z });
  taxi.taxiBoard();
  assert.equal(last('taxi_ride').ride.phase, 'ride');
  const steps = Math.ceil(Math.hypot(n.dx - car.x, n.dz - car.z) / 15), dx = (n.dx - car.x) / steps, dz = (n.dz - car.z) / steps;
  car.speed = 15;
  for (let i = 0; i < steps; i++) car.x += dx, car.z += dz, pass(1), taxi.update(1);
  assert.equal(last('taxi_end'), undefined, 'chegou correndo: ainda não parou');
  car.speed = 0;
  taxi.update(1);
  const end = last('taxi_end');
  assert.equal(end.outcome, 'done');
  assert.equal(server.profile.coins, 1000 + end.result.coins);
  assert.ok(end.result.coins >= 10);
  const e = server.journal.entries.at(-1);
  assert.deepEqual([e.k, e.map, spots.salto[e.from].x, spots.salto[e.to].rx], ['taxi', 'salto', n.x, n.dx]);
  assert.equal(taxi.ride, null);
  // teleporte: chega sem rodar
  const m = [...taxi.npcs.values()].find(x => x.state === 'wait');
  taxi.taxiAccept('N' + m.id);
  Object.assign(car, { x: m.spot.x, z: m.spot.z });
  taxi.taxiBoard();
  Object.assign(car, { x: m.dest.rx, z: m.dest.rz });
  taxi.update(1);
  assert.equal(last('taxi_end').outcome, 'invalid');
  // mudança de cidade cancela
  const k = [...taxi.npcs.values()].find(x => x.state === 'wait');
  taxi.taxiAccept('N' + k.id);
  car.map = 'jua';
  taxi.update(1);
  assert.equal(last('taxi_end').outcome, 'cancelled');
});

test('relógio da fila só anda para a frente e ignora acertos do aparelho', () => {
  let wall = 1000, tick = 0;
  const c = new OfflineClock(5000, () => wall, () => tick);
  assert.equal(c.now(), 5000);
  wall += 2000, tick += 2000;
  assert.equal(c.now(), 7000);
  wall -= 1e9, tick += 1000;
  assert.equal(c.now(), 8000, 'relógio atrasado no meio do jogo');
  wall += 1e12, tick += 1000;
  assert.equal(c.now(), 9000 + 3600e3, 'salto enorme conta no máximo uma hora');
});

// ---------------------------------------------------------------------------------------------- guardar e enviar
const memory = () => { const m = new Map(); return { m, loadData: k => m.get(k) ?? null, saveData: (k, v) => (v === null ? m.delete(k) : m.set(k, v), true) }; };

/** Servidor de mentira: guarda até onde recebeu e paga as moedas que a cópia diria. */
function fakeRemote() {
  const S = { copy: freshCopy(), calls: [], down: false, dropReply: false };
  S.remote = async (path, body) => {
    if (S.down) throw Object.assign(new Error('sem rede'), { status: 0 });
    S.calls.push([path, structuredClone(body)]);
    if (path === '/offline/pass') return structuredClone(S.copy);
    const before = S.copy.profile.coins, fresh = body.entries.filter(e => e.seq > S.copy.seq);
    for (const e of fresh) if (e.k === 'drift') S.copy.profile.coins += Math.floor(e.points * 0.02);
    S.copy.seq = Math.max(S.copy.seq, ...body.entries.map(e => e.seq));
    if (S.dropReply) { S.dropReply = false; throw Object.assign(new Error('caiu'), { status: 0 }); }
    return { applied: fresh.length, coins: S.copy.profile.coins - before, refused: [], copy: structuredClone(S.copy) };
  };
  return S;
}

test('online guarda a conta; sem internet joga nela; ao voltar, envia uma vez só', async () => {
  const native = memory(), S = fakeRemote(), told = [], account = local => new OfflineAccount({ store: new OfflineStore(native), remote: S.remote, local, tell: t => told.push(t) });
  // 1. online
  const online = account(false);
  assert.equal(online.saved, false);
  await online.signedIn(S.copy.profile, catalog);
  await new Promise(r => setTimeout(r, 20));
  online.profileChanged({ ...S.copy.profile, coins: 1500 });
  S.copy.profile.coins = 1500;
  online.save();
  // 2. app aberto sem internet
  S.down = true;
  const offline = account(true), profile = offline.restore();
  assert.equal(profile.coins, 1500);
  await offline.server.request('POST', '/score/drift', { points: 10000, durationMs: 8000 });
  offline.save();
  assert.equal(await offline.sync(), false);
  assert.equal(offline.pending, 1);
  // 3. fechou e abriu de novo: a fila continua
  const again = account(true);
  assert.equal(again.restore().coins, 1700);
  await again.server.request('POST', '/score/drift', { points: 5000, durationMs: 8000 });
  assert.deepEqual(again.server.journal.entries.map(e => e.seq), [1, 2]);
  // 4. internet volta, a resposta se perde e a fila é reenviada
  S.down = false, S.dropReply = true;
  assert.equal(await again.sync(), false);
  assert.equal(await again.sync(), true);
  assert.equal(S.copy.profile.coins, 1800);
  assert.equal(again.pending, 0);
  assert.equal(again.server.profile.coins, 1800);
  assert.ok(S.calls.at(-1)[1].entries.every(e => e.coins === undefined), 'o servidor recebe o que foi feito, não quanto vale');
  // 5. a próxima atividade segue a numeração
  await again.server.request('POST', '/score/drift', { points: 5000, durationMs: 8000 });
  assert.equal(again.server.journal.entries[0].seq, 3);
  again.save();
  // 6. entrou online com fila: envia antes e recebe o perfil novo
  const back = account(false);
  assert.equal((await back.signedIn(S.copy.profile, catalog)).coins, 1900);
  assert.ok(told.at(-1).includes('+100 moedas'));
  // 7. saiu da conta: some do aparelho
  back.signedOut();
  assert.equal(account(true).restore(), null);
});

test('atividade feita durante o envio não se perde', async () => {
  const native = memory(), S = fakeRemote();
  native.saveData('atual', '"BR-AAAA-0001"');
  native.saveData('conta-br-aaaa-0001', JSON.stringify({ copy: S.copy, journal: null }));
  const a = new OfflineAccount({ store: new OfflineStore(native), local: true, remote: async (p, b) => { const r = await S.remote(p, b); if (S.calls.length === 1) a.server.drift(5000, 8000); return r; } });
  a.restore();
  a.server.drift(10000, 8000);
  assert.equal(await a.sync(), true);
  assert.equal(S.copy.profile.coins, 1300);
  assert.equal(a.server.profile.coins, 1300);
});

test('sair com fila pendente não apaga o que falta enviar; outra conta não mistura', async () => {
  const native = memory(), S = fakeRemote(), a = new OfflineAccount({ store: new OfflineStore(native), remote: S.remote, local: false });
  await a.signedIn(S.copy.profile, catalog);
  await new Promise(r => setTimeout(r, 20));
  assert.ok(a.bankLost(10000, 8000.4));
  assert.equal(a.server.journal.entries[0].live, true);
  a.signedOut();
  assert.equal(a.saved, false);
  await a.signedIn({ ...S.copy.profile, playerId: 'BR-BBBB-0002' }, catalog);
  assert.equal(a.pending, 0);
  assert.equal((await a.signedIn(S.copy.profile, catalog)).coins, 1200);
});

test('conta antiga sem carro não abre offline', () => {
  const native = memory(), copy = freshCopy();
  copy.profile.cars = [];
  native.saveData('atual', '"BR-AAAA-0001"');
  native.saveData('conta-br-aaaa-0001', JSON.stringify({ copy }));
  assert.equal(new OfflineAccount({ store: new OfflineStore(native), local: true }).restore(), null);
});
