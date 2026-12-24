import { CLASS_DATA } from './classes.data.js';
import { partLevel } from '../../vehicles/engine/Parts.js';

/**
 * Classificação dos carros nas corridas. Cada carro tem uma nota (0 a 999) pelo tempo que faz num conjunto de percursos
 * de referência, medido com a física do jogo; a nota muda com o motor trocado, o turbo e as peças. A faixa da nota é a
 * classe: D, C, B, A ou S.
 *
 * O servidor não roda a física, então a conta usa uma tabela (classes.data.js, gerada por tools/gerar_classes.mjs, com a
 * cópia em server/src/main/resources/classes.json) e é a mesma em race/CarClasses.java: mudou aqui, muda lá.
 *
 *   nota = base[carro][motor][turbo] + ganho com todas as peças × parte das peças instaladas + pneus e suspensão + nitro
 *   (a embreagem interpola as duas pontas: sem ela, os motores grandes não passam o torque para o chão)
 */
export const CLASSES = CLASS_DATA.classes;           // [{ id: 'D', from: 0 }, ...] em ordem
export const MAX_NOTE = 999;
const MAX_SHIFT = 40;                                // nota: o quanto o meio da classe puxa os rivais

/** Nota de um carro com o que está instalado nele (setup: { engine, turbo, parts, nitroKit, thrusters }). */
export function carNote(carId, setup = {}) {
  const car = CLASS_DATA.cars[carId] || CLASS_DATA.cars.chevette;
  const table = car[setup.engine] || car.original, clutch = CLASS_DATA.clutch[partLevel(setup.parts, 'clutch')];
  const turbo = Math.max(0, Math.min(3, Math.trunc(Number(setup.turbo) || 0)));
  let share = 0, extra = 0;
  for (const [id, levels] of Object.entries(CLASS_DATA.parts)) {
    const level = partLevel(setup.parts, id);
    if (level) share += levels[level - 1][0], extra += levels[level - 1][1];
  }
  const stock = table[0][turbo] + (table[2][turbo] - table[0][turbo]) * clutch, full = table[1][turbo] + (table[3][turbo] - table[1][turbo]) * clutch;
  let note = stock + (full - stock) * Math.max(0, Math.min(1, share)) + extra;
  if (setup.nitroKit) note += CLASS_DATA.nitro;
  if (carId === 'actros') note += CLASS_DATA.thrusters[Math.max(0, Math.min(4, Math.trunc(Number(setup.thrusters) || 0)))];
  return Math.max(0, Math.min(MAX_NOTE, Math.round(note)));
}

/** Classe de uma nota: 'D' .. 'S'. */
export function classOf(note) {
  let id = CLASSES[0].id;
  for (const c of CLASSES) if (note >= c.from) id = c.id;
  return id;
}

/** Posição da classe (0 = D): para saber quem é de classe maior. */
export const classRank = id => CLASSES.findIndex(c => c.id === id);

/** Faixa de notas da classe: [de, até). */
export function classBand(id) {
  const i = Math.max(0, classRank(id));
  return [CLASSES[i].from, CLASSES[i + 1]?.from ?? CLASS_DATA.top];
}

/** Tempo (s) que um carro com essa nota faz no percurso (linha entre os pontos da tabela, de 100 em 100). */
function ladder(raceId, note) {
  const t = CLASS_DATA.ladder[raceId];
  if (!t) return 1;
  const f = Math.max(0, Math.min(t.length - 1, note / 100)), i = Math.min(t.length - 2, Math.floor(f));
  return t[i] + (t[i + 1] - t[i]) * (f - i);
}

/** Tempo de referência do carro preparado: o do carro original (par) corrigido pela diferença de nota. */
export function parForNote(raceId, carId, par, note) {
  return par * ladder(raceId, note) / ladder(raceId, carNote(carId));
}

/**
 * Tempo de referência dos rivais de um carro: o dele, puxado um pouco para o meio da classe. No topo da classe o carro
 * leva uma pequena vantagem; recém-chegado nela, uma pequena desvantagem (preparar o carro continua valendo a pena).
 */
export function rivalPar(raceId, carId, par, note) {
  const [lo, hi] = classBand(classOf(note)), shift = Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, ((lo + hi) / 2 - note) / 2));
  return parForNote(raceId, carId, par, note + shift);
}

/** Modelos dos pilotos NPC de uma classe: os que saem de fábrica nela e, se forem poucos, os de nota mais próxima. */
export function rivalCars(classId) {
  const [lo, hi] = classBand(classId), mid = (lo + hi) / 2;
  const cars = Object.keys(CLASS_DATA.cars).filter(id => id !== 'actros').map(id => ({ id, note: carNote(id) }));
  const inside = cars.filter(c => classOf(c.note) === classId);
  const list = inside.length >= 3 ? inside
    : cars.sort((a, b) => Math.abs(a.note - mid) - Math.abs(b.note - mid) || (a.id < b.id ? -1 : 1)).slice(0, 3);
  return list.map(c => c.id).sort();
}
