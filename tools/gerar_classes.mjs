/**
 * Gera a tabela da classificação dos carros (src/systems/race/classes.data.js e server/src/main/resources/classes.json).
 * Rode depois de mudar a física, os motores, as peças, os carros ou os percursos: node tools/gerar_classes.mjs (~1 min).
 *
 * A nota vem do tempo do carro num conjunto de percursos de referência (RaceTrack.parTime com a aceleração medida na
 * física e a aderência dos pneus). O servidor não roda a física: a tabela guarda a nota de cada carro com cada motor e
 * turbo, sem peças e com todas (com e sem a embreagem de corrida), e o peso de cada peça é ajustado por mínimos quadrados em configurações sorteadas.
 */
import { writeFileSync } from 'node:fs';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { accelerationCurve, estimateGrip } from '../src/vehicles/PerformanceEstimate.js';
import { RACES } from '../src/systems/race/races.data.js';
import { RaceTrack } from '../src/systems/race/RaceTrack.js';
import { ENGINE_IDS } from '../src/vehicles/engine/Engines.js';
import { ALL_PART_IDS, partCategory } from '../src/vehicles/engine/Parts.js';

const CLASSES = [{ id: 'D', from: 0 }, { id: 'C', from: 240 }, { id: 'B', from: 400 }, { id: 'A', from: 570 }, { id: 'S', from: 690 }];
const TOP = 860;                                      // fim da faixa S (os carros mais preparados)
const REFS = ['salto-centro', 'salto-anel', 'praia-beiramar', 'praia-palmeiras', 'aurora-lago'];
const GRIP = ['tires', 'suspension'];                 // mudam a curva, não a potência: entram somados
const BRAKES = ['brakeDiscs', 'brakePads', 'brakeCalipers', 'brakeSystem', 'handbrake'];   // não mudam o tempo de referência
const NITRO = 30;                                     // um cilindro dura poucos segundos: vale pouco na prova inteira
const SAMPLES = 1500;

const tracks = Object.fromEntries(RACES.map(r => { const t = new RaceTrack(r); return [r.id, { t, vmax: Float64Array.from(t.vmax) }]; }));
const time = (raceId, curve, grip) => {
  const { t, vmax } = tracks[raceId], g = Math.sqrt(grip / 1.15);
  for (let i = 0; i < vmax.length; i++) t.vmax[i] = vmax[i] * g;
  return t.parTime(curve);
};
const refTime = (curve, grip) => Math.exp(REFS.reduce((s, id) => s + Math.log(time(id, curve, grip)), 0) / REFS.length);
const zero = refTime(accelerationCurve(VEHICLES.chevette), 1.15);
const measure = (id, setup, options) => {
  const curve = accelerationCurve(VEHICLES[id], setup, options), grip = estimateGrip(VEHICLES[id], setup);
  return { curve, grip, note: (100 * zero / refTime(curve, grip) - 88) * 14 };
};
/** O kit de ângulo só age no modo drift: fica fora das notas de corrida (que são no modo normal). */
const RACE_PARTS = ALL_PART_IDS.filter(id => id !== 'steering');
const levels = Object.fromEntries(RACE_PARTS.map(id => [id, partCategory(id).options.length - 1]));
const CLUTCH = [0, 0.75, 0.97, 1];                  // parte do ganho da embreagem de corrida em cada opção (segura o torque dos motores grandes)
const allPower = Object.fromEntries(RACE_PARTS.filter(id => id !== 'clutch' && !GRIP.includes(id)).map(id => [id, levels[id]]));

const cars = {};
for (const id of Object.keys(VEHICLES)) {
  cars[id] = {};
  for (const engine of ['original', ...ENGINE_IDS]) {
    const e = engine === 'original' ? {} : { engine };
    cars[id][engine] = [{}, allPower, { clutch: 3 }, { ...allPower, clutch: 3 }].map(parts => [0, 1, 2, 3].map(turbo => Math.round(measure(id, { ...e, turbo, parts }).note)));
  }
}

let seed = 77;
const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const ids = Object.keys(VEHICLES), samples = [];
for (let i = 0; i < SAMPLES; i++) {
  const id = ids[i % ids.length], engine = rand() < 0.5 ? null : ENGINE_IDS[Math.floor(rand() * ENGINE_IDS.length)], fill = rand();
  const parts = {};
  for (const p of RACE_PARTS) if (rand() < fill) parts[p] = 1 + Math.floor(rand() * levels[p]);
  const setup = { ...(engine ? { engine } : {}), turbo: Math.floor(rand() * 4), parts };
  samples.push({ id, setup, ...measure(id, setup) });
}

// pesos: nota − base = ganho × Σ peso[peça][opção] + Σ soma[pneu ou suspensão][opção]
const cols = [];
for (const p of RACE_PARTS) if (p !== 'clutch' && !BRAKES.includes(p)) for (let l = 1; l <= levels[p]; l++) cols.push([p, l]);
const n = cols.length, A = Array.from({ length: n }, () => new Float64Array(n + 1));
for (let i = 0; i < n; i++) A[i][i] = GRIP.includes(cols[i][0]) ? 1 : 2e4;      // peças sem efeito ficam perto de zero
for (const s of samples) {
  if (s.note < 0) continue;                           // a nota para no zero
  const t = cars[s.id][s.setup.engine || 'original'].map(v => v[s.setup.turbo]), c = CLUTCH[s.setup.parts.clutch || 0];
  const b = t[0] + (t[2] - t[0]) * c, gain = t[1] + (t[3] - t[1]) * c - b;
  const x = cols.map(([p, l]) => (s.setup.parts[p] === l ? (GRIP.includes(p) ? 1 : gain) : 0)), y = s.note - b;
  for (let i = 0; i < n; i++) if (x[i]) { for (let j = 0; j < n; j++) A[i][j] += x[i] * x[j]; A[i][n] += x[i] * y; }
}
for (let i = 0; i < n; i++) {
  let m = i;
  for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
  [A[i], A[m]] = [A[m], A[i]];
  for (let r = 0; r < n; r++) if (r !== i && A[r][i]) { const f = A[r][i] / A[i][i]; for (let c = i; c <= n; c++) A[r][c] -= f * A[i][c]; }
}
const parts = {};
cols.forEach(([p, l], i) => {
  const v = A[i][n] / A[i][i];
  (parts[p] ||= [])[l - 1] = GRIP.includes(p) ? [0, Math.round(v)] : [Math.round(v * 1000) / 1000, 0];
});
for (const p of Object.keys(parts)) if (parts[p].every(([a, b]) => Math.abs(a) < 0.015 && !b)) delete parts[p];

const truck = measure('actros', {}).note;
const thrusters = [0, 1, 2, 3, 4].map(l => (l ? Math.round(measure('actros', { thrusters: l }, { thrusters: true }).note - truck) : 0));

// tempo por nota em cada percurso: reta por mínimos quadrados em volta de cada ponto, nunca crescente
const ladder = {};
for (const r of RACES) {
  const pts = samples.filter((_, i) => i % 3 === 0).map(s => [s.note, time(r.id, s.curve, s.grip)]), out = [];
  for (const id of ids) { const m = measure(id, {}); for (let k = 0; k < 5; k++) pts.push([m.note, time(r.id, m.curve, m.grip)]); }
  for (let note = 0; note <= 900; note += 100) {
    let w = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [x, y] of pts) { const u = x - note, k = Math.exp(-u * u / (2 * 70 * 70)) + 1e-6; w += k, sx += k * u, sy += k * y, sxx += k * u * u, sxy += k * u * y; }
    const v = (sy * sxx - sx * sxy) / (w * sxx - sx * sx);
    out.push(Math.round(Math.min(out.at(-1) ?? Infinity, v) * 1000) / 1000);
  }
  ladder[r.id] = out;
}

const data = { classes: CLASSES, top: TOP, nitro: NITRO, clutch: CLUTCH, thrusters, parts, cars, ladder };
writeFileSync('src/systems/race/classes.data.js',
  '// Gerado por tools/gerar_classes.mjs: não edite à mão (o servidor tem a cópia em server/src/main/resources/classes.json).\n' +
  `export const CLASS_DATA = ${JSON.stringify(data)};\n`);
const { carNote, classOf } = await import('../src/systems/race/CarClass.js');
// exemplos conferidos pelos testes dos dois lados (test/CarClass.test.js e RaceClassesTest.java)
data.examples = samples.slice(0, 60).map((s, i) => {
  const setup = { ...s.setup, nitroKit: i % 4 === 0, thrusters: i % 5 };
  return { carId: s.id, ...setup, note: carNote(s.id, setup), physics: Math.round(s.note) };
});
writeFileSync('server/src/main/resources/classes.json', JSON.stringify(data));

const err = samples.map(s => carNote(s.id, s.setup) - Math.max(0, s.note)).sort((a, b) => a - b);
console.log(`erro da tabela contra a física (${SAMPLES} preparações): 5% ${err[Math.floor(SAMPLES * 0.05)].toFixed(0)}, mediana ${err[SAMPLES >> 1].toFixed(0)}, 95% ${err[Math.floor(SAMPLES * 0.95)].toFixed(0)}, extremos ${err[0].toFixed(0)} e ${err.at(-1).toFixed(0)}`);
console.log(ids.map(id => `${id} ${carNote(id)} ${classOf(carNote(id))}`).join(' · '));
console.log('peças', JSON.stringify(parts), 'propulsores', thrusters.join(' '));
for (const r of RACES.slice(0, 8)) console.log(r.id.padEnd(18), ladder[r.id].join(' '));
