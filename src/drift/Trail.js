import TRAIL from './trail.json' with { type: 'json' };
import { ARENAS } from '../environment/maps/arena/arenas.config.js';

/**
 * Trilha do Guru do Drift: consultas sobre src/drift/trail.json (gerado por tools/gerar_trilha.mjs, igual ao do servidor).
 * Mais níveis, capítulos e skins entram pelo gerador: nada aqui nem na interface conta com 50.
 */
export { TRAIL };
export const LEVELS = TRAIL.levels, SKINS = TRAIL.skins, MILESTONE = TRAIL.milestone, LAST = LEVELS.length;
export const levelAt = n => LEVELS[n - 1] || null;
export const skinAt = n => SKINS.find(s => s.level === n) || null;
export const skinById = id => SKINS.find(s => s.id === id) || null;
export const chapterOf = n => TRAIL.chapters.find(c => n >= c.from && n <= c.to) || null;
/** Próximo marco (múltiplo de 50) que ainda não foi concluído. */
export const nextMilestone = level => (Math.floor(level / MILESTONE) + 1) * MILESTONE;
/** A skin já tem os níveis que a liberam publicados? */
export const skinReachable = s => s.level <= LAST;

/** Onde o desafio acontece: 'ilha' é a pista da Ilha do Drift, no mapa da rodovia. */
export const mapOf = level => (level.arena === 'ilha' ? 'rodovia' : level.arena);
export const placeOf = level => (level.arena === 'ilha' ? 'Ilha do Drift' : ARENAS[level.arena]?.name || level.arena);
export const colorOf = level => (level.arena === 'ilha' ? '#ff4d3a' : ARENAS[level.arena]?.color || '#ff4d3a');

const nf = v => Math.round(v).toLocaleString('pt-BR');
export const clock = s => { const t = Math.max(0, Math.ceil(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
export { nf };

/** Exigências do nível, na ordem em que aparecem: { key, label, need, text(valor) }. need: quanto falta juntar (clean: 0 batidas). */
export function goalsOf(level) {
  const g = level.goals, list = [{ key: 'points', label: `${nf(g.points)} pontos`, short: 'Pontos', need: g.points, text: v => `${nf(v)} / ${nf(g.points)}` }];
  if (g.single) list.push({ key: 'single', label: `Um drift de ${nf(g.single)} pontos`, short: 'Melhor drift', need: g.single, text: v => `${nf(v)} / ${nf(g.single)}` });
  if (g.combo) list.push({ key: 'combo', label: `Combo ×${g.combo}`, short: 'Combo', need: g.combo, text: v => `×${v} / ×${g.combo}` });
  if (g.drifts) list.push({ key: 'drifts', label: `${g.drifts.n} drifts de ${nf(g.drifts.min)}+ pontos`, short: `Drifts de ${nf(g.drifts.min)}+`, need: g.drifts.n, text: v => `${v} / ${g.drifts.n}` });
  if (g.hold) list.push({ key: 'hold', label: `${g.hold} s no mesmo drift`, short: 'Drift contínuo', need: g.hold, text: v => `${v.toFixed(1).replace('.', ',')} / ${g.hold} s` });
  if (g.angle) list.push({ key: 'angleSecs', label: `${g.angle.secs} s acima de ${g.angle.deg}°`, short: `Acima de ${g.angle.deg}°`, need: g.angle.secs, text: v => `${v.toFixed(1).replace('.', ',')} / ${g.angle.secs} s` });
  if (g.speed) list.push({ key: 'speedSecs', label: `${g.speed.secs} s de lado a ${g.speed.kmh}+ km/h`, short: `De lado a ${g.speed.kmh}+`, need: g.speed.secs, text: v => `${v.toFixed(1).replace('.', ',')} / ${g.speed.secs} s` });
  if (g.clean) list.push({ key: 'crashes', label: 'Sem bater', short: 'Sem bater', need: 0, clean: true, text: v => (v ? 'Bateu' : 'Limpo') });
  return list;
}
