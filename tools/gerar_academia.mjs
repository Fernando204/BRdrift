/**
 * O que o servidor precisa saber das academias, tirado do próprio jogo:
 *   server/src/main/resources/gym.json            exercícios, aparelhos e cidades
 *   server/src/test/resources/gym-vectors.json    tentativas na barra com o resultado do modelo em JavaScript (o Java tem de dar igual)
 *
 * Uso: node tools/gerar_academia.mjs   (rode depois de mexer em src/environment/gym/{GymExercises,GymLayout,GymCities,PullupModel}.js)
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EXERCISES, ENTER_SECONDS } from '../src/environment/gym/GymExercises.js';
import { STATIONS } from '../src/environment/gym/GymLayout.js';
import { GYM_CITIES } from '../src/environment/gym/GymCities.js';
import { replay } from '../src/environment/gym/PullupModel.js';

export function gymJson() {
  const exercises = Object.entries(EXERCISES).map(([id, e]) => ({
    id, name: e.name, group: e.group, cycle: e.cycle ?? 0, cap: e.cap ?? 0, maxSeconds: e.maxSeconds ?? 0, speed: e.speed ?? 0, enter: ENTER_SECONDS[id],
  }));
  return JSON.stringify({ exercises, stations: Object.fromEntries(STATIONS.map(s => [s.id, s.ex])), cities: GYM_CITIES }, null, 1) + '\n';
}

/** Tentativas variadas: ritmos, quiques, toques no meio do movimento e sorteio. */
export function gymVectors() {
  let seed = 7;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647, out = [];
  const add = (inputs, ms) => {
    const m = replay(inputs, ms);
    out.push({ inputs, ms, reps: m.reps, tick: m.tick, q: m.q, energy: m.energy, grip: m.grip, lastRep: m.lastRep, partial: m.partial, over: m.over });
  };
  for (const [up, down] of [[900, 900], [800, 950], [1000, 700], [500, 500], [2500, 900], [900, 4000]]) {
    const inputs = [];
    for (let t = 200; t < 100000; t += up + down) inputs.push([t, 1], [t + up, 0]);
    add(inputs, 100000);
  }
  for (let k = 0; k < 24; k++) {
    const inputs = [];
    for (let t = 0, on = 1; t < 60000; on ^= 1) t += Math.floor(rand() * (k % 2 ? 160 : 60)) * 10, inputs.push([t, on]);
    add(inputs, 60000 + k * 370);
  }
  add([], 300000);
  return JSON.stringify(out) + '\n';
}

const root = fileURLToPath(new URL('../server/src/', import.meta.url));
export const FILES = [[root + 'main/resources/gym.json', gymJson], [root + 'test/resources/gym-vectors.json', gymVectors]];
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(root + 'test/resources', { recursive: true });
  for (const [file, make] of FILES) writeFileSync(file, make()), console.log(file);
}
