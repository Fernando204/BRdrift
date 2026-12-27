import { CIRCUITS } from './circuits.data.js';
import { RACES } from '../systems/race/races.data.js';
import { RaceTrack } from '../systems/race/RaceTrack.js';

/** Pistas das competições entre amigos (tools/gerar_circuitos.mjs). O id da prova no servidor é `amigos-<pista>`. */
const PREFIX = 'amigos-';
export const circuits = CIRCUITS;
export const circuitOf = id => CIRCUITS.find(c => c.id === (id?.startsWith(PREFIX) ? id.slice(PREFIX.length) : id)) || null;
export const isFriendRace = raceId => !!raceId?.startsWith(PREFIX);

/** A pista no formato de RaceTrack e RaceSystem, com as voltas escolhidas. */
export function circuitDef(id, laps) {
  const c = circuitOf(id);
  if (!c) return null;
  const { barriers: _b, closed: _c, ...shape } = c;
  return { ...(c.base ? RACES.find(r => r.id === c.base) : null), ...shape, id: PREFIX + c.id, laps: c.kind === 'circuit' ? laps || c.laps : 1, mode: 'friends', prize: null };
}

const cache = new Map();
export function circuitTrack(id, laps) {
  const def = circuitDef(id, laps), key = def && def.id + ':' + def.laps;
  if (!def) return null;
  if (!cache.has(key)) cache.size > 6 && cache.clear(), cache.set(key, new RaceTrack(def));
  return cache.get(key);
}
