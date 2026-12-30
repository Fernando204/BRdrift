/** Contas do táxi iguais às do servidor (taxi/TaxiRules.java): cfg é a tabela de /api/taxi/rates. */
const HISTORY = 20;

export function taxiLevel(cfg, xp) {
  let level = 1;
  cfg.levels.forEach((l, i) => { if (xp >= l.minXp) level = i + 1; });
  return level;
}

export const plannedMeters = (cfg, straight) => straight * cfg.routeDetour;

export function taxiFare(cfg, level, meters) {
  return Math.max(1, Math.floor(cfg.levels[level - 1].reaisPerKm * cfg.coinsPerReal * meters / 1000));
}

export function taxiXp(cfg, billable, planned, seconds) {
  const x = cfg.xp, base = x.flat + x.perKm * Math.min(x.maxKm, billable / 1000);
  const secs = Math.max(seconds, billable / cfg.maxAverageSpeed);
  const efficiency = planned / cfg.avgSpeed / Math.max(1, secs);
  let factor = 1 + Math.max(0, Math.min(1, (efficiency - 1) / 0.5)) * x.speedBonusMax;
  if (efficiency < 0.5) factor *= 1 - x.slowPenalty;
  return Math.round(base * factor);
}

/** Carreira depois de uma corrida (a mesma forma de /api/taxi/career). */
export function taxiCareerAfter(cfg, career, { meters, seconds, coins, xp, level, at }) {
  const total = career.xp + xp, now = taxiLevel(cfg, total), info = cfg.levels[now - 1];
  return {
    ...career, xp: total, level: now, levelName: info.name, levelMinXp: info.minXp, nextLevelXp: cfg.levels[now]?.minXp ?? 0,
    reaisPerKm: info.reaisPerKm, coinsPerKm: info.reaisPerKm * cfg.coinsPerReal,
    rides: career.rides + 1, meters: career.meters + meters, seconds: career.seconds + seconds, coins: career.coins + coins,
    bestRideXp: Math.max(career.bestRideXp, xp),
    history: [{ at, kind: 'npc', meters, seconds, coins, xp, level }, ...(career.history || [])].slice(0, HISTORY),
  };
}
