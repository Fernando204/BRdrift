import { ApiError } from '../ApiClient.js';
import * as Food from '../../delivery/DeliveryRules.js';
import * as Freight from '../../freight/FreightRules.js';
import { levelAt, skinAt } from '../../drift/Trail.js';
import { taxiCareerAfter, taxiFare, taxiLevel, taxiXp, plannedMeters } from './TaxiFares.js';

/** O que o servidor faz e o aparelho não pode fazer sozinho. */
const NEEDS_INTERNET = [
  [/^\/(dealer|motorcycles)/, 'Comprar veículos precisa de internet.'],
  [/^\/garages\/buy|^\/garage\/transport/, 'Comprar garagens e transportar carros precisa de internet.'],
  [/^\/garage\//, 'A oficina precisa de internet para vender.'],
  [/^\/aviation/, 'Os aviões precisam de internet.'],
  [/^\/fish/, 'Vender peixes precisa de internet.'],
  [/^\/leaderboard/, 'O ranking aparece quando houver internet.'],
];

const bad = (code, message) => new ApiError(400, code, message);
const conflict = (code, message) => new ApiError(409, code, message);
const round = v => Math.round(v * 100) / 100;

/**
 * O servidor de quem joga sem internet: responde aos pedidos do ApiClient em cima da cópia da conta, com as mesmas regras,
 * e anota cada atividade na fila (journal) que depois vai para o servidor de verdade. Lá ela é refeita e conferida
 * (OfflineService.java): os valores daqui são só para o jogador ver na hora.
 *
 * journal: { next: número da próxima atividade, at: hora da última, entries: [{ seq, at, k, ... }] }
 */
export class OfflineServer {
  constructor({ copy, journal = null, catalog = null, clock, date = () => Date.now(), onChange = () => {} }) {
    this.copy = copy;
    this.journal = journal || { next: 0, at: 0, entries: [] };
    this.journal.next = Math.max(this.journal.next, copy.seq + 1);
    this.catalog = catalog;
    this.clock = clock;
    this.date = date;                  // hora que o jogo usa nos prazos de frete e entrega
    this.onChange = onChange;
    this.burst = null;                 // nitro ligado: { carId, start, at }
  }

  get profile() { return this.copy.profile; }
  get pending() { return this.journal.entries.length; }

  /** Moedas ganhas (ou gastas) que o servidor ainda não conhece. */
  get pendingCoins() { return this.journal.entries.reduce((sum, e) => sum + (e.coins || 0), 0); }

  /** Anota uma atividade. replaces: chave das que só valem a última vez (posição, combustível). coins: só para mostrar. */
  record(k, data, { replaces = null, coins = 0 } = {}) {
    const J = this.journal;
    if (replaces) J.entries = J.entries.filter(e => e.key !== replaces);
    J.at = this.clock.now();
    J.entries.push({ seq: J.next++, at: J.at, k, ...data, ...(replaces && { key: replaces }), ...(coins && { coins }) });
    this.onChange();
  }

  /** O servidor já tratou tudo até seq. */
  acknowledge(seq) {
    this.journal.entries = this.journal.entries.filter(e => e.seq > seq);
    this.onChange();
  }

  /** Conta como ficou no servidor depois de receber a fila (o que só existe aqui continua). */
  adopt(copy) {
    this.copy = { ...copy, trailRun: this.copy.trailRun, delivery: { ...copy.delivery, recent: this.copy.delivery.recent } };
    this.onChange();
  }

  earn(coins) { this.profile.coins += coins; }

  async request(method, path, body = {}) {
    const route = this.routes[`${method} ${path}`];
    if (route) return structuredClone(route.call(this, body));
    const why = NEEDS_INTERNET.find(([re]) => re.test(path))?.[1] || 'Isto precisa de internet.';
    throw new ApiError(503, 'needs_internet', why);
  }

  routes = {
    'GET /me': () => this.profile,
    'GET /catalog': () => this.catalog,
    'GET /taxi/rates': () => this.copy.rules.taxi,
    'GET /taxi/career': () => this.copy.taxi,
    'GET /races/records': () => this.copy.races,
    'POST /position': p => {
      this.profile.position = { ...p, savedAt: new Date(this.date()).toISOString() };
      this.record('position', { position: p }, { replaces: 'position' });
      return null;
    },
    'POST /trailer': t => {
      this.profile.trailer = { ...t, savedAt: new Date(this.date()).toISOString() };
      this.record('trailer', { trailer: t }, { replaces: 'trailer' });
      return null;
    },
    'POST /score/drift': b => this.drift(b.points, b.durationMs),
    'POST /fuel/report': b => this.#fuel(b),
    'POST /fuel/refill': b => this.#refill(b),
    'POST /nitro': b => this.#nitro(b),
    'POST /garage/select': b => {
      const car = this.#car(b.carId);
      if (car.garage !== b.garage) throw bad('car_not_here', 'Esse carro está guardado em outra garagem.');
      this.profile.selectedCar = car.id;
      this.record('select', { carId: car.id, garage: b.garage });
      return this.profile;
    },
    'POST /garage/store': b => this.#store(b.garage),
    'POST /garage/skin': b => {
      const car = this.#car(b.carId);
      if (b.skin && !this.profile.trail.skins.includes(b.skin)) throw bad('skin_not_owned', 'Essa skin só sai na trilha do Guru do Drift.');
      if (car.kind === 'moto' || (b.skin && car.carId === 'actros')) throw bad('skin_incompatible', 'As skins são só para carros.');
      car.skin = b.skin || null;
      this.record('skin', { carId: car.id, skin: car.skin });
      return this.profile;
    },
    'POST /trail/start': b => this.#trailStart(b.level),
    'POST /trail/finish': b => this.#trailFinish(b),
    'GET /freight/active': () => ({ active: this.copy.freight }),
    'POST /freight/accept': c => this.#freightAccept(c),
    'POST /freight/deliver': b => this.#freightDeliver(b),
    'POST /freight/abandon': b => {
      const a = this.#freight(b.id), penalty = Math.min(this.profile.coins, Freight.abandonPenalty(a.contract));
      this.earn(-penalty);
      this.copy.freight = null;
      this.record('freight-abandon', { id: b.id }, { coins: -penalty });
      return { penalty, coins: this.profile.coins };
    },
    'GET /delivery/career': () => this.#deliveryState(),
    'POST /delivery/accept': o => this.#deliveryAccept(o),
    'POST /delivery/pickup': b => this.#deliveryPickup(b.id),
    'POST /delivery/deliver': b => this.#deliveryDeliver(b),
    'POST /delivery/cancel': b => {
      const a = this.#order(b.id), R = Food.RULES.rating;
      this.#closeOrder(a, a.pickedAt ? R.cancelAfter : R.cancelBefore);
      this.record('delivery-cancel', { id: b.id });
      return this.#deliveryState();
    },
  };

  // ------------------------------------------------------------------ carro
  #car(key) {
    const cars = this.profile.cars, car = cars.find(c => c.id === key) || cars.find(c => c.carId === key);
    if (!car) throw bad('not_owned', 'Você não tem esse carro.');
    return car;
  }

  get car() { return this.profile.cars.find(c => c.id === this.profile.selectedCar) || null; }

  #store(garage) {
    const car = this.car, P = this.profile;
    if (!car) throw bad('no_car', 'Você não está usando nenhum veículo.');
    if (!P.garages.includes(garage)) throw bad('garage_not_owned', 'Essa garagem não é sua.');
    if (car.garage === garage) throw conflict('already_here', 'Esse veículo já está guardado aqui.');
    const moto = car.kind === 'moto', spots = this.catalog?.garages?.[moto ? 'motoCapacity' : 'capacity'] ?? 4;
    const here = P.cars.filter(c => c.garage === garage && (c.kind === 'moto') === moto);
    if (here.length >= spots) throw bad('garage_full', `As vagas de ${moto ? 'moto' : 'carro'} desta garagem estão ocupadas.`);
    let bay = 0;
    while (here.some(c => c.bay === bay)) bay++;
    car.garage = garage, car.bay = bay;
    this.record('store', { garage });
    return P;
  }

  #fuel({ carId, liters, odometerKm }) {
    const P = this.profile, car = this.#car(carId), key = car.id;
    if (Number.isFinite(liters)) P.fuel[key] = Math.min(P.fuel[key] ?? liters, round(liters));
    const before = this.journal.entries.find(e => e.key === 'fuel-' + key)?.odometerKm;
    if (Number.isFinite(odometerKm)) P.odometer[key] = Math.max(P.odometer[key] ?? 0, round(odometerKm));
    // o servidor aceita até 100 km por aviso: um trecho longo vira mais de um
    if (before !== undefined && odometerKm - before > 60) this.journal.entries.find(e => e.key === 'fuel-' + key).key = null;
    this.record('fuel', { carId: key, liters, odometerKm }, { replaces: 'fuel-' + key });
    return { carId, fuel: P.fuel[key], odometer: P.odometer[key] };
  }

  #refill({ carId, currentLiters, liters }) {
    const P = this.profile, R = this.copy.rules, car = this.#car(carId);
    const tank = this.catalog?.cars.find(c => c.id === car.carId)?.tankLiters ?? this.catalog?.motorcycles?.find(m => m.id === car.carId)?.tankLiters ?? 50;
    const level = Math.min(P.fuel[car.id] ?? tank, round(currentLiters)), room = tank - level;
    if (room < 0.05) throw bad('tank_full', 'O tanque já está cheio.');
    let add = Math.min(round(liters), room), courtesy = false;
    if (P.coins < Math.ceil(add * R.fuelPricePerLiter - 1e-9)) {
      const affordable = Math.floor(P.coins / R.fuelPricePerLiter * 10) / 10;
      if (affordable < R.courtesyLiters && level < 1) add = Math.min(R.courtesyLiters, room), courtesy = true;
      else add = affordable;
    }
    if (add < 0.05) throw bad('insufficient_coins', 'Moedas insuficientes para abastecer.');
    const cost = courtesy ? 0 : Math.ceil(add * R.fuelPricePerLiter - 1e-9);
    this.earn(-cost);
    P.fuel[car.id] = round(level + add);
    this.record('refill', { carId: car.id, currentLiters, liters }, { coins: -cost });
    return { carId, liters: round(add), cost, courtesy, fuel: P.fuel[car.id], tank, coins: P.coins };
  }

  #nitro({ carId, on }) {
    const car = this.#car(carId), spec = this.catalog?.cars.find(c => c.id === car.carId)?.nitro || { tankKg: 0, flowKgS: 0 };
    if (on && !car.nitroKit) throw bad('nitro_kit_required', 'Instale o kit de nitro na oficina.');
    const now = this.clock.now();
    if (this.burst) {
      const b = this.burst, used = (now - b.at) / 1000 * b.flow;
      this.burst = null;
      const charge = this.#car(b.carId).nitro = Math.round(Math.max(0, b.start - used) * 1000) / 1000;
      this.record('nitro', { carId: b.carId, charge }, { replaces: 'nitro-' + b.carId });
    }
    if (on && !(car.nitro > 0)) throw bad('nitro_empty', 'Cilindro de nitro vazio: compre outro na oficina.');
    if (on) this.burst = { carId: car.id, start: car.nitro, at: now, flow: spec.flowKgS };
    return { carId, charge: car.nitro, tank: spec.tankKg, active: !!on };
  }

  // ------------------------------------------------------------------ drift e trilha
  /** live: jogando online, com a conexão caída (o pedido pode ter chegado ao servidor sem a resposta voltar). */
  drift(points, durationMs, live = false) {
    const P = this.profile, R = this.copy.rules;
    if (!(durationMs >= 500 && durationMs <= R.maxDriftSeconds * 1000) || !(points > 0 && points <= durationMs / 1000 * R.maxDriftPointsPerSecond))
      throw bad('invalid_drift', 'Pontuação inválida.');
    const coinsEarned = Math.floor(points * R.coinsPerPoint), newRecord = points > P.bestDrift;
    this.earn(coinsEarned);
    P.bestDrift = Math.max(P.bestDrift, points);
    P.totalDriftPoints += points;
    this.record('drift', { points, durationMs, ...(live && { live }) }, { coins: coinsEarned });
    return { coinsEarned, coins: P.coins, bestDrift: P.bestDrift, newRecord };
  }

  #trailStart(level) {
    if (!levelAt(level)) throw new ApiError(404, 'unknown_level', 'Esse nível ainda não existe.');
    if (this.car?.kind === 'moto') throw bad('car_only', 'A trilha do Guru é só de carro.');
    if (level > this.profile.trail.level + 1) throw bad('level_locked', 'Conclua o nível anterior primeiro.');
    this.copy.trailRun = { id: 'local-' + this.journal.next, level };
    this.record('trail-start', { level });
    return { run: this.copy.trailRun.id };
  }

  #trailFinish(report) {
    const run = this.copy.trailRun, T = this.profile.trail;
    if (!run || run.id !== report.run) throw conflict('no_run', 'Esse desafio já foi encerrado.');
    this.copy.trailRun = null;
    const n = run.level, first = n === T.level + 1, coins = first ? levelAt(n).reward : 0, key = 'n' + n, before = T.best[key] ?? 0;
    let skin = null;
    if (first) {
      T.level = n;
      this.earn(coins);
      skin = skinAt(n)?.id ?? null;
      if (skin && T.skins.includes(skin)) skin = null;
      if (skin) T.skins.push(skin);
    }
    T.best[key] = Math.max(before, report.points);
    this.record('trail-finish', { report }, { coins });
    return { outcome: { first, coins, skin, best: T.best[key], record: report.points > before }, profile: this.profile };
  }

  // ------------------------------------------------------------------ transporte de cargas
  #freight(id) {
    const a = this.copy.freight;
    if (!a || a.contract.id !== id) throw new ApiError(404, 'freight_none', 'Nenhum contrato em andamento com esse número.');
    return a;
  }

  #freightAccept(contract) {
    const why = Freight.validate(contract);
    if (why) throw bad('freight_invalid', why);
    if (this.copy.freight) throw conflict('freight_active', 'Termine ou abandone o contrato atual.');
    const now = this.date();
    this.copy.freight = { contract, stop: 0, earned: 0, startedAt: now, legAt: now, reward: Freight.rewardOf(contract) };
    this.record('freight-accept', { contract });
    return { active: this.copy.freight, coins: this.profile.coins };
  }

  #freightDeliver({ id, stop }) {
    const a = this.#freight(id), c = a.contract, now = this.date();
    if (stop !== a.stop) throw conflict('freight_stop', 'Essa parada já foi entregue ou ainda não é a vez dela.');
    if ((now - a.legAt) / 1000 < Math.floor(Freight.legsKm(c)[stop] * 500 / Freight.RULES.limits.maxSpeedMs))
      throw bad('freight_too_fast', 'Entrega rápida demais para a distância: o caminhão ainda não chegou.');
    const limit = Freight.stopDeadlineMin(c, stop), late = limit !== null && now - a.startedAt > limit * 60000;
    const paid = Freight.stopPay(c, stop, late);
    this.earn(paid);
    a.stop++, a.earned += paid, a.legAt = now;
    const done = a.stop >= c.stops.length;
    if (done) this.copy.freight = null;
    this.record('freight-deliver', { id, stop }, { coins: paid });
    return { paid, late, coins: this.profile.coins, done, earned: a.earned, active: done ? null : a };
  }

  // ------------------------------------------------------------------ entregas de comida
  #order(id) {
    const a = this.copy.delivery.active;
    if (!a || a.order.id !== id) throw new ApiError(404, 'delivery_none', 'Nenhum pedido em andamento com esse número.');
    return a;
  }

  #closeOrder(a, stars) {
    const D = this.copy.delivery;
    if (stars !== null) this.#career(Food.applyCancel(D.career, stars));
    D.active = null;
    D.recent = [...(D.recent || []), a.order.id].slice(-30);
  }

  /** Carreira com os nomes que o painel mostra (DeliveryService.view). */
  #career(c) {
    const now = Food.levelInfo(c.level), next = c.level < Food.MAX_LEVEL ? Food.levelInfo(c.level + 1) : null;
    this.copy.delivery.career = { ...c, levelName: now.name, nextLevelXp: next?.minXp ?? 0, nextLevelRating: next?.minRating ?? 0, nextLevelName: next?.name ?? null };
  }

  #deliveryState() {
    const D = this.copy.delivery, now = this.date();
    return { career: D.career, active: D.active && { ...D.active, serverNow: now }, coins: this.profile.coins, expired: null };
  }

  #deliveryAccept(order) {
    const D = this.copy.delivery, now = this.date();
    if (D.active) throw conflict('delivery_active', 'Termine ou cancele o pedido atual.');
    const why = Food.validateOrder(order, D.career, now);
    if (why) throw bad('delivery_invalid', why);
    if (D.recent?.includes(order.id)) throw conflict('delivery_done', 'Este pedido já foi encerrado.');
    D.active = { order, meters: order.meters, prep: Food.prepOf(order), acceptedAt: now, pickedAt: null, deadline: Food.deadlineOf(order) };
    this.record('delivery-accept', { order });
    return this.#deliveryState();
  }

  #deliveryPickup(id) {
    const a = this.#order(id), now = this.date();
    if (a.pickedAt) return this.#deliveryState();
    if (now < a.acceptedAt + a.prep * 800) throw conflict('delivery_preparing', 'A comida ainda está sendo preparada.');
    a.pickedAt = now;
    this.record('delivery-pickup', { id });
    return this.#deliveryState();
  }

  #deliveryDeliver({ id, impacts }) {
    const a = this.#order(id), D = this.copy.delivery, T = Food.RULES.time;
    if (!a.pickedAt) throw conflict('delivery_not_picked', 'Retire a comida no restaurante primeiro.');
    const elapsed = (this.date() - a.pickedAt) / 1000;
    if (elapsed < a.meters * 0.5 / T.maxSpeed) throw bad('delivery_too_fast', 'Entrega rápida demais para a distância.');
    if (elapsed > Food.deadlineOf(a.order) * T.expireFactor) {
      this.#closeOrder(a, Food.RULES.rating.expired);
      this.record('delivery-deliver', { id, impacts });
      return { outcome: 'expired', result: null, elapsed: Math.round(elapsed), levelUp: false, career: D.career, coins: this.profile.coins };
    }
    const before = D.career.level, result = Food.settle(a.order, D.career, elapsed, impacts);
    this.earn(result.pay);
    this.#career(Food.applyDelivery(D.career, a.order, result));
    this.#closeOrder(a, null);
    this.record('delivery-deliver', { id, impacts }, { coins: result.pay });
    return { outcome: 'done', result, elapsed: Math.round(elapsed), levelUp: D.career.level > before, career: D.career, coins: this.profile.coins };
  }

  // ------------------------------------------------------------------ táxi e corridas de rua (na partida, sem pedido REST)
  /** Corrida de táxi concluída (OfflineTaxi). Devolve o resultado como em taxi_end. */
  taxiDone({ map, from, to, straight, meters, seconds }) {
    const cfg = this.copy.rules.taxi, C = this.copy.taxi, level = taxiLevel(cfg, C.xp), planned = plannedMeters(cfg, straight);
    const billable = Math.max(straight, Math.min(meters, planned * 1.35));
    if (billable < cfg.minRideMeters || seconds < billable / cfg.maxAverageSpeed) throw bad('invalid_ride', 'Tempo de corrida inválido.');
    const coins = taxiFare(cfg, level, billable), xp = taxiXp(cfg, billable, planned, seconds), rounded = Math.round(billable);
    this.copy.taxi = taxiCareerAfter(cfg, C, { meters: rounded, seconds, coins, xp, level, at: this.date() });
    this.earn(coins);
    this.record('taxi', { map, from, to, meters: round(meters), seconds }, { coins });
    const after = this.copy.taxi.level;
    return { meters: rounded, seconds, coins, xp, levelBefore: level, level: after, levelUp: after > level, charged: 0, career: structuredClone(this.copy.taxi) };
  }

  /** Corrida de rua terminada. prize: do lugar ou da medalha. value: tempo (ms) ou pontos, para o recorde. */
  raceDone({ race, times, score, npcs, prize, place, value, higher }) {
    const R = this.copy.races, S = R.stats, best = R.mine[race];
    this.earn(prize);
    S.finishes++, S.coins += prize;
    if (place === 1) S.wins++;
    if (place <= 3) S.podiums++;
    const record = !best || (higher ? value > best : value < best);
    if (record) R.mine[race] = value;
    this.record('race', { race, times, score, npcs }, { coins: prize });
    return { coins: prize, balance: this.profile.coins, record, best: R.mine[race] };
  }
}
