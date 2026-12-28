import RULES from './freight.rules.json' with { type: 'json' };
import { CITIES, CITY_NAMES } from './FreightSites.js';
import { seededRandom } from '../utils/MathUtils.js';

/**
 * Regras do transporte de cargas, sem Three.js (os testes usam direto): tabela de distâncias e pagamento (a mesma
 * do servidor: freight.json, gerada por tools/gerar_fretes.mjs), cálculo da recompensa e geração dos contratos.
 *
 * Contrato: { id, cargo, variant, origin, stops: [{ city, tons }], tons, urgent }.
 *  - a carga sai do centro de CARGA de `origin` e cada parada é o centro de DESCARGA da cidade dela;
 *  - nenhuma parada é a cidade de origem, nem a mesma cidade da parada anterior;
 *  - 1 t = 1 peça visível na carreta (toras, vigas...), então `tons` também é o tamanho da pilha.
 *
 * O servidor refaz estas contas ao aceitar e ao entregar: quem paga é ele.
 */
export { RULES, CITIES, CITY_NAMES };
export const CYCLE_MS = 20 * 60 * 1000;      // os contratos da central mudam a cada 20 minutos
export const CONTRACTS_PER_CITY = 6;
export const MAX_CONTRACT_KM = 70;           // rota mais longa que isso perde paradas (frete de horas e muito dinheiro)

export const cargoName = id => RULES.cargo[id]?.name || id;

/** Trechos do contrato em km: carga -> 1ª parada, depois descarga -> descarga. */
export function legsKm(c) {
  const legs = [];
  let from = c.origin, kind = 'carga';
  for (const s of c.stops) {
    legs.push(RULES.km[kind][from][s.city]);
    from = s.city, kind = 'descarga';
  }
  return legs;
}

export const totalKm = c => legsKm(c).reduce((a, b) => a + b, 0);

/** Toneladas que ainda estão no caminhão ao sair para a parada i (a parada i ainda não entregue). */
export function tonsAtLeg(c, i) {
  let t = 0;
  for (let k = i; k < c.stops.length; k++) t += c.stops[k].tons;
  return t;
}

/** Pagamento da parada i (moedas), sem o prazo: o trecho até ela, pela carga que o caminhão leva nele. */
export function stopBase(c, i) {
  const P = RULES.pay, km = legsKm(c)[i];
  const load = P.loadFloor + (1 - P.loadFloor) * Math.min(1, tonsAtLeg(c, i) / RULES.limits.maxTons);
  const complex = 1 + P.extraStop * (c.stops.length - 1);
  return Math.round((P.perKm * RULES.cargo[c.cargo].mult * km * load + P.stopFee) * complex);
}

/** Prazo da parada i, em minutos desde que o contrato foi aceito (cumulativo), ou null (contrato sem prazo). */
export function stopDeadlineMin(c, i) {
  if (!c.urgent) return null;
  const D = RULES.deadline;
  const km = legsKm(c).slice(0, i + 1).reduce((a, b) => a + b, 0);
  return Math.ceil(km / D.kmh * 60 + D.perStopMin * (i + 1));
}

/** Pagamento da parada i: no prazo (ou sem prazo) vale o normal; contrato com prazo cumprido ganha bônus; atrasada, paga menos. */
export function stopPay(c, i, late = false) {
  const base = stopBase(c, i);
  if (!c.urgent) return base;
  return Math.round(base * (late ? RULES.pay.lateFactor : 1 + RULES.pay.urgentBonus));
}

/** Estimativa para a vitrine: tudo entregue no prazo. */
export function rewardOf(c) {
  return c.stops.reduce((sum, _, i) => sum + stopPay(c, i, false), 0);
}

export function abandonPenalty(c) {
  const A = RULES.abandon;
  return Math.round(Math.min(A.max, Math.max(A.min, rewardOf(c) * A.frac)));
}

/** Validação (cliente e servidor): contrato bem formado. Retorna o motivo do erro ou null. */
export function validate(c) {
  const L = RULES.limits;
  if (!c || !RULES.cargo[c.cargo] || !CITIES.includes(c.origin)) return 'Contrato inválido.';
  if (!Array.isArray(c.stops) || !c.stops.length || c.stops.length > L.maxStops) return 'Número de paradas inválido.';
  let prev = c.origin, sum = 0;
  for (const s of c.stops) {
    if (!CITIES.includes(s.city) || s.city === prev) return 'Origem e destino precisam ser cidades diferentes.';
    if (!Number.isInteger(s.tons) || s.tons < L.minStopTons) return 'Quantidade inválida.';
    sum += s.tons, prev = s.city;
  }
  if (sum < L.minTons || sum > L.maxTons) return 'Carga fora dos limites.';
  return null;
}

const pick = (rand, list) => list[Math.floor(rand() * list.length)];

/**
 * Contratos que a central de uma cidade oferece no ciclo `cycle` (o mesmo para todos, como a vitrine da loja).
 * Variedade garantida: as primeiras paradas cobrem as outras cidades antes de repetir, e as cargas se alternam.
 */
export function generateContracts(city, cycle, count = CONTRACTS_PER_CITY) {
  const rand = seededRandom((cycle * 7919 + CITIES.indexOf(city) * 104729 + 12345) >>> 0);
  const others = CITIES.filter(c => c !== city);
  for (let i = others.length - 1; i > 0; i--) {     // embaralha (Fisher–Yates)
    const j = Math.floor(rand() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  const L = RULES.limits, cargos = Object.keys(RULES.cargo), shift = Math.floor(rand() * 2);
  const out = [];
  for (let k = 0; k < count; k++) {
    const cargo = cargos[(k + shift) % cargos.length];
    const r = rand();
    const want = Math.min(L.maxStops, k === 0 ? 1 : r < 0.3 ? 1 : r < 0.62 ? 2 : r < 0.88 ? 3 : 4);
    const stops = [others[k % others.length]];
    while (stops.length < want) {
      const c = pick(rand, others);
      if (c !== stops[stops.length - 1]) stops.push(c);
    }
    while (stops.length > 1 && totalKm({ origin: city, stops: stops.map(c => ({ city: c })) }) > MAX_CONTRACT_KM) stops.pop();
    const nStops = stops.length;
    const tons = L.minTons + Math.floor(rand() * (L.maxTons - L.minTons + 1)) + (nStops - 1) * 0;
    const total = Math.max(tons, nStops * L.minStopTons + 2);
    // reparte as toneladas entre as paradas (cada uma com pelo menos minStopTons)
    const parts = stops.map(() => L.minStopTons);
    for (let left = total - L.minStopTons * nStops; left > 0; left--) parts[Math.floor(rand() * nStops)]++;
    const c = {
      id: `${cycle}-${city}-${k}`, cargo, variant: pick(rand, RULES.cargo[cargo].variants), origin: city,
      stops: stops.map((s, i) => ({ city: s, tons: parts[i] })), tons: total, urgent: rand() < RULES.deadline.chance,
    };
    out.push(c);
  }
  return out;
}

export const cycleAt = now => Math.floor(now / CYCLE_MS);
export const cycleEndsAt = cycle => (cycle + 1) * CYCLE_MS;

// ------------------------------------------------------------------ navegação entre os mapas
/**
 * Próximo passo para chegar na cidade `target` estando no mapa `map` (cidade ou rodovia): { kind: 'hub' } (já é a cidade:
 * o GPS vai ao centro), { kind: 'tunnel', to } (o túnel que leva ao mapa `to`) ou { kind: 'exit', city } (na rodovia: a saída).
 * Topologia: Salto liga à Enseada (túnel leste), a Itaverá (túnel do norte) e à Rodovia do Mar (túnel noroeste); quatro cidades saem dela pelos
 * trevos e Monte Aurora fica no fim (Túnel da Aurora, depois do retorno).
 */
const VIA_SALTO = new Set(['praia', 'itavera']);   // só têm o túnel para Salto
export function nextHop(map, target) {
  if (map === target) return { kind: 'hub' };
  if (map === 'rodovia') return target === 'salto' || VIA_SALTO.has(target) ? { kind: 'tunnel', to: 'salto' }
    : target === 'aurora' ? { kind: 'tunnel', to: 'aurora' } : { kind: 'exit', city: target };
  if (map === 'salto') return { kind: 'tunnel', to: VIA_SALTO.has(target) ? target : 'rodovia' };
  return { kind: 'tunnel', to: VIA_SALTO.has(map) ? 'salto' : 'rodovia' };
}

/**
 * Km que faltam até o centro de descarga de `target`, para o painel (o GPS mede o trecho do mapa atual: `routeKm`).
 * `map` é o mapa onde o jogador está; `s` (m), na rodovia, a posição dele nela.
 */
export function remainingKm(map, target, { routeKm = 0, s = 0 } = {}) {
  const R = RULES;
  if (map === target) return routeKm;
  if (map === 'rodovia') {
    const exit = R.highwayKm[target];
    if (exit !== undefined) return Math.abs(exit * 1000 - s) / 1000 + R.rampKm + R.entryKm[target];
    return s / 1000 + (R.crossKm[target] ?? 0) + R.entryKm[target];
  }
  return routeKm + Math.max(0, R.km.descarga[map][target] - R.exitKm.descarga[map][target]);
}
