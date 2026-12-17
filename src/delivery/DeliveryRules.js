import RULES from './delivery.rules.json' with { type: 'json' };
import PLACES from './delivery.places.json' with { type: 'json' };

/**
 * Regras das entregas de comida, sem Three.js (os testes usam direto): níveis, geração dos pedidos, prazo, pagamento,
 * avaliação e progressão. As tabelas (delivery.rules.json e delivery.places.json) são as mesmas do servidor
 * (server/src/main/resources/delivery-rules.json e delivery-places.json) e as contas também (DeliveryRules.java):
 * test/Delivery.test.js e DeliveryRulesTest.java conferem os mesmos valores de referência.
 *
 * Online quem paga é o servidor: ele refaz as contas com o relógio dele. Offline, a carreira fica no navegador.
 *
 * Pedido: { id, restaurant, city, destCity, spot, meters, kind, size, items, special, prep, cycle }
 *  - restaurant: id do restaurante; city: cidade dele; destCity: cidade do cliente (hoje sempre a mesma: o campo já
 *    existe para as entregas entre cidades);
 *  - spot: índice do endereço do cliente em PLACES.spots[destCity]; meters: distância pelas ruas (tabela);
 *  - kind/size/items: o que foi pedido (tipo de comida, tamanho 1..5 e a descrição); special: null ou um dos especiais;
 *  - prep: segundos de preparo (a comida só sai depois disso); cycle: a "rodada" de pedidos do restaurante.
 */
export { RULES, PLACES };

export const LEVELS = RULES.levels;
export const MAX_LEVEL = LEVELS.length;
export const CATEGORY_NAMES = Object.fromEntries(Object.entries(RULES.categories).map(([k, v]) => [k, v.name]));
export const KIND_NAMES = RULES.kinds;
export const CITY_NAMES = Object.fromEntries(Object.entries(PLACES.cities).map(([k, v]) => [k, v.name]));
export const RESTAURANTS = PLACES.restaurants;
const BY_ID = new Map(RESTAURANTS.map(r => [r.id, r]));

export const restaurantById = id => BY_ID.get(id) || null;
export const restaurantsIn = city => RESTAURANTS.filter(r => r.city === city);
export const levelInfo = level => LEVELS[Math.max(1, Math.min(MAX_LEVEL, level || 1)) - 1];
export const cycleAt = (now = Date.now()) => Math.floor(now / 1000 / RULES.cycleSeconds);
export const round3 = v => Math.round(v * 1000) / 1000;

/** Endereço do cliente: { x, z, f (rumo de quem olha para a rua), rx, rz (onde o carro para), street, number, kind, address }. */
export function spotOf(city, index) {
  const s = PLACES.spots[city]?.[index];
  if (!s) return null;
  const street = PLACES.cities[city].streets[s[5]];
  const kind = PLACES.kinds[s[7]];
  const complement = kind === 'predio' ? ` · ap. ${(s[6] % 9 + 1) * 10 + (s[6] % 4 + 1)}` : kind === 'escritorio' ? ` · sala ${s[6] % 30 + 101}` : '';
  return { x: s[0], z: s[1], f: s[2], rx: s[3], rz: s[4], street, number: s[6], kind, address: `${street}, ${s[6]}${complement}` };
}

/** Endereços que o restaurante atende: [[índice, metros], ...] (tabela do gerador). */
export function reachOf(restaurantId) {
  const flat = PLACES.reach[restaurantId] || [];
  const out = [];
  for (let k = 0; k < flat.length; k += 2) out.push([flat[k], flat[k + 1]]);
  return out;
}

export function metersTo(restaurantId, spot) {
  const flat = PLACES.reach[restaurantId] || [];
  for (let k = 0; k < flat.length; k += 2) if (flat[k] === spot) return flat[k + 1];
  return null;
}

// ------------------------------------------------------------------------------------------------ carreira
/** Carreira nova (a mesma forma que o servidor devolve). */
export function newCareer() {
  return { xp: 0, level: 1, rating: RULES.rating.start, deliveries: 0, onTime: 0, coins: 0, meters: 0, cancels: 0, streak: 0, bestStreak: 0 };
}

/**
 * Nível pelo XP e pela avaliação: sobe para o maior nível cujo XP mínimo e avaliação mínima o entregador tem. Nunca
 * desce (prev): uma avaliação ruim só segura a próxima promoção.
 */
export function levelFor(xp, rating, prev = 1) {
  let level = 1;
  for (const L of LEVELS) if (xp >= L.minXp && rating >= L.minRating - 1e-9) level = L.level;
  return Math.max(prev || 1, level);
}

/** Próximo nível: { level, name, xp (que falta), rating (necessária), blockedByRating } ou null no máximo. */
export function nextLevel(career) {
  if (career.level >= MAX_LEVEL) return null;
  const N = LEVELS[career.level];
  return { level: N.level, name: N.name, minXp: N.minXp, xpLeft: Math.max(0, N.minXp - career.xp), minRating: N.minRating,
    blockedByRating: career.xp >= N.minXp && career.rating < N.minRating };
}

/** O que cada nível libera (texto para o painel). */
export function unlocksOf(level) {
  const L = levelInfo(level), specials = Object.entries(RULES.specials).filter(([, s]) => s.minLevel === level).map(([, s]) => s.name);
  const exclusive = RESTAURANTS.filter(r => r.minLevel === level && level > 1).map(r => r.name);
  const sizeNames = ['individuais', 'para 2', 'para a família', 'grandes', 'de festa'];
  const out = [`entregas até ${L.maxKm.toFixed(1).replace('.', ',')} km`, `pedidos ${sizeNames[L.maxSize - 1]}`, `pagamento ×${L.payMult.toFixed(2).replace('.', ',')}`];
  if (specials.length) out.push(...specials.map(s => s.toLowerCase()));
  if (exclusive.length) out.push(`restaurantes exclusivos: ${exclusive.join(', ')}`);
  return out;
}

// ------------------------------------------------------------------------------------------------ pedidos
function hash(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h;
}

function mulberry(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Especiais que o entregador pode receber agora. */
export function specialsFor(career) {
  return Object.entries(RULES.specials).filter(([, s]) => career.level >= s.minLevel && career.rating >= s.minRating - 1e-9).map(([k]) => k);
}

/** Quantos pedidos o restaurante oferece por rodada: mais com avaliação alta, menos com baixa. */
export function offersFor(career) {
  const base = levelInfo(career.level).offers;
  return Math.max(1, Math.min(5, base + (career.rating >= 4.5 ? 1 : 0) - (career.rating < 3.5 ? 1 : 0)));
}

/**
 * Pedidos de um restaurante numa rodada (cycle): os mesmos para todos os jogadores do mesmo nível. Variados por
 * distância (perto/no bairro, médio e longe, até o alcance do nível), tamanho (até o do nível), tipo de comida e
 * especiais (pelo nível e pela avaliação).
 */
export function generateOrders(restaurantId, cycle, career = newCareer()) {
  const rest = restaurantById(restaurantId);
  if (!rest || career.level < rest.minLevel) return [];
  const L = levelInfo(career.level), maxM = L.maxKm * 1000;
  const reach = reachOf(restaurantId).filter(([, m]) => m <= maxM);
  if (!reach.length) return [];
  const rand = mulberry(hash(`${restaurantId}|${cycle}|${career.level}`));
  const cat = RULES.categories[rest.cat], specials = specialsFor(career), count = offersFor(career);
  const top = Math.max(...reach.map(r => r[1]));
  const bands = [[0, Math.max(700, top * 0.35)], [Math.max(600, top * 0.3), Math.max(1200, top * 0.7)], [top * 0.6, top + 1]];
  const orders = [], used = new Set();
  for (let i = 0; i < count; i++) {
    const [lo, hi] = bands[i % 3];
    let pool = reach.filter(([s, m]) => m >= lo && m <= hi && !used.has(s));
    if (!pool.length) pool = reach.filter(([s]) => !used.has(s));
    if (!pool.length) break;
    const [spot, meters] = pool[Math.floor(rand() * pool.length)];
    used.add(spot);
    // tamanho: os pequenos são mais comuns
    let size = 1 + Math.floor(Math.pow(rand(), 1.6) * L.maxSize);
    let special = null;
    if (specials.length && rand() < 0.3) {
      const pick = specials[Math.floor(rand() * specials.length)], S = RULES.specials[pick];
      if (L.maxSize >= S.minSize) special = pick, size = Math.max(size, S.minSize);
    }
    size = Math.min(size, L.maxSize);
    // prato: do tamanho sorteado (ou o maior abaixo dele); às vezes o prato da casa
    const menu = cat.menu.filter(m => m[1] <= size);
    const best = Math.max(...menu.map(m => m[1]));
    const options = menu.filter(m => m[1] === best), food = options.filter(m => m[0] !== 'bebidas');
    // só bebidas: um pedido em cada cinco (quando o cardápio tem)
    const list = food.length && (food.length === options.length || rand() < 0.8) ? food : options;
    let [kind, , items] = list[Math.floor(rand() * list.length)];
    if (rest.signature && size === 2 && rand() < 0.5) kind = cat.menu[0][0], items = rest.signature;
    const prep = RULES.time.prepMin + Math.floor(rand() * (RULES.time.prepMax - RULES.time.prepMin)) + size * RULES.time.prepPerSize;
    orders.push({ id: `${restaurantId}~${cycle}~${i}`, restaurant: restaurantId, city: rest.city, destCity: rest.city, spot, meters, kind, size, items, special, prep, cycle });
  }
  return orders.sort((a, b) => a.meters - b.meters);
}

/** Faixa de distância (texto do painel). */
export function distanceBand(meters) {
  return meters <= 700 ? 'Perto · no bairro' : meters <= 1800 ? 'Distância média' : 'Entrega longa';
}

/** Prazo (s) contado da retirada: rota na velocidade média + margem, mais curto nas expressas e para VIP. */
export function deadlineOf(order) {
  const T = RULES.time, S = order.special ? RULES.specials[order.special] : null;
  return Math.round((order.meters / T.avgSpeed + T.margin) * (S ? S.timeFactor : 1));
}

/** Preparo dentro dos limites (o servidor usa o mesmo corte). */
export function prepOf(order) {
  const T = RULES.time;
  return Math.max(T.prepMin, Math.min(T.prepMax + 5 * T.prepPerSize, Math.round(order.prep || 0)));
}

/** Valor base (sem prazo nem bônus) já com o nível e o especial: o "valor previsto" do painel. */
export function baseValue(order, level) {
  const P = RULES.pay, cat = RULES.categories[restaurantById(order.restaurant)?.cat] || { mult: 1 };
  const base = (P.flat + P.perKm * order.meters / 1000) * P.sizeMult[order.size - 1] * cat.mult;
  const S = order.special ? RULES.specials[order.special] : null;
  return { base, level: levelInfo(level).payMult, special: S ? S.bonus : 0 };
}

export function estimatePay(order, level) {
  const b = baseValue(order, level);
  return Math.min(RULES.pay.maxPay, Math.round(b.base * b.level * (1 + b.special)));
}

/**
 * Resultado de uma entrega feita `elapsed` s depois da retirada, com `impacts` batidas fortes no caminho.
 * career: carreira ANTES da entrega (nível, avaliação e sequência no prazo valem para o bônus).
 * Retorna { pay, xp, stars, onTime, ratio, deadline, parts: { base, special, time, bonus }, bonusRating, bonusStreak }.
 */
export function settle(order, career, elapsed, impacts = 0) {
  const P = RULES.pay, X = RULES.xp, Rt = RULES.rating;
  const S = order.special ? RULES.specials[order.special] : null;
  const b = baseValue(order, career.level), deadline = deadlineOf(order);
  const ratio = Math.max(0, elapsed) / deadline;
  const timeFactor = ratio <= P.earlyFrac ? 1 + P.earlyBonus : ratio <= 1 ? 1 : Math.max(P.lateFloor, 1 - (ratio - 1) / P.lateSpan * (1 - P.lateFloor));
  let lateStep = 0;
  for (const s of Rt.lateSteps) if (ratio > s) lateStep++;
  const hits = Math.max(0, Math.min(10, Math.floor(impacts || 0)));
  const raw = 5 - lateStep - hits * Rt.impact * (S?.impactMult ?? 1);
  const stars = Math.round(Math.max(1, Math.min(5, raw)) * 2) / 2;
  const onTime = ratio <= 1;
  const bonusRating = career.rating >= P.ratingBonusMin - 1e-9 && stars >= 4 ? P.ratingBonus : 0;
  const bonusStreak = onTime ? P.streakBonus * Math.min(career.streak || 0, P.streakMax) : 0;
  const levelBase = b.base * b.level, withSpecial = levelBase * (1 + b.special), timed = withSpecial * timeFactor;
  const pay = Math.max(1, Math.min(P.maxPay, Math.round(timed * (1 + bonusRating + bonusStreak))));
  const km = order.meters / 1000;
  const xp = Math.round((X.flat + X.perKm * km) * P.sizeMult[order.size - 1] * (onTime ? X.onTime : 1) * (S ? X.special : 1));
  const parts = {
    base: Math.round(levelBase), special: Math.round(withSpecial - levelBase), time: Math.round(timed - withSpecial),
  };
  parts.bonus = pay - parts.base - parts.special - parts.time;
  return { pay, xp, stars, onTime, ratio: round3(ratio), deadline, parts, bonusRating, bonusStreak };
}

/** Carreira depois de uma entrega (offline; online quem faz isso é o servidor). */
export function applyDelivery(career, order, result) {
  const c = { ...career };
  c.deliveries++;
  c.coins += result.pay;
  c.meters += order.meters;
  c.xp += result.xp;
  if (result.onTime) c.onTime++, c.streak++;
  else c.streak = 0;
  c.bestStreak = Math.max(c.bestStreak, c.streak);
  c.rating = round3(c.rating + RULES.rating.alpha * (result.stars - c.rating));
  c.level = levelFor(c.xp, c.rating, c.level);
  return c;
}

/** Pedido cancelado (antes ou depois de pegar a comida) ou vencido: a avaliação cai e a sequência zera. */
export function applyCancel(career, stars) {
  const c = { ...career };
  c.cancels++;
  c.streak = 0;
  c.rating = round3(c.rating + RULES.rating.alpha * (stars - c.rating));
  return c;
}

/**
 * Confere um pedido antes de aceitar (as mesmas regras do servidor). Retorna o motivo de recusa ou null.
 * now: para conferir a rodada (pedidos de rodadas velhas não valem).
 */
export function validateOrder(order, career, now = Date.now()) {
  if (!order || typeof order.id !== 'string' || order.id.length > 80) return 'Pedido inválido.';
  const rest = restaurantById(order.restaurant);
  if (!rest || rest.city !== order.city) return 'Restaurante inválido.';
  if (career.level < rest.minLevel) return `Restaurante exclusivo para ${levelInfo(rest.minLevel).name.toLowerCase()} ou acima.`;
  if (order.destCity !== order.city) return 'Entregas entre cidades ainda não estão abertas.';
  const meters = metersTo(rest.id, order.spot);
  if (meters === null || meters !== order.meters) return 'Endereço fora da área de entrega.';
  const L = levelInfo(career.level);
  if (meters > L.maxKm * 1000) return 'Entrega longa demais para o seu nível.';
  if (!(order.size >= 1 && order.size <= L.maxSize)) return 'Pedido grande demais para o seu nível.';
  const cat = RULES.categories[rest.cat];
  if (!cat.menu.some(m => m[0] === order.kind)) return 'Prato inválido.';
  if (order.special) {
    const S = RULES.specials[order.special];
    if (!S || career.level < S.minLevel || career.rating < S.minRating - 1e-9 || order.size < S.minSize) return 'Entrega especial indisponível.';
  }
  const cycle = cycleAt(now);
  if (!(order.cycle >= cycle - 2 && order.cycle <= cycle + 1)) return 'Este pedido já saiu da lista.';
  return null;
}

// ------------------------------------------------------------------------------------------------ textos
const FIRST = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elaine', 'Fábio', 'Gabriela', 'Heitor', 'Isabela', 'João', 'Karina', 'Lucas', 'Marina', 'Nelson',
  'Olívia', 'Paulo', 'Quésia', 'Rafael', 'Sabrina', 'Tiago', 'Úrsula', 'Vinícius', 'Wesley', 'Yasmin', 'Zé Carlos', 'Patrícia', 'Renata', 'Sérgio',
  'Teresa', 'Murilo', 'Letícia', 'Caio', 'Débora', 'Everton', 'Fernanda', 'Gustavo', 'Helena', 'Igor', 'Jéssica', 'Leandro'];
const LAST = ['S.', 'O.', 'M.', 'R.', 'A.', 'L.', 'P.', 'C.', 'F.', 'B.', 'T.', 'G.'];

/** Nome do cliente (o mesmo para o mesmo pedido, em qualquer cliente). */
export function customerName(order) {
  const h = hash(order.id);
  return `${FIRST[h % FIRST.length]} ${LAST[(h >>> 8) % LAST.length]}`;
}

export const reais = coins => 'R$ ' + (coins / 5).toFixed(2).replace('.', ',');
export const clock = s => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
