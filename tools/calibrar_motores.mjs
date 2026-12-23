/**
 * Calibra os motores da troca (src/vehicles/engine/Engines.js) e os originais novos: procura o perfil do comando
 * (cam.rpm, cam.low, cam.high) e a qualidade da combustão (eff) que fazem o motor SEM peças bater a ficha real
 * (potência e torque máximos e os giros deles), com o mesmo EngineModel do jogo. A geometria, as perdas de vazão,
 * o turbo e o VE do comando ficam como estão no arquivo (são dados de projeto); só esses quatro números são
 * ajustados. Imprime os valores para colar no arquivo e o que conferir (detonação, carga nas peças).
 *
 *   node tools/calibrar_motores.mjs                 # todos os da biblioteca + originais sem calibração
 *   node tools/calibrar_motores.mjs bmw_s65_40 ...  # só estes
 */
import { buildEngine, CV } from '../src/vehicles/engine/EngineModel.js';
import { SWAP_ENGINES } from '../src/vehicles/engine/Engines.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';

const NEW_ORIGINALS = ['gol_g5', 'saveiro', 'golf_gti', 'escort_xr3', 'civic_type_r'];
/**
 * Torque a 2.000 rpm como fração do torque máximo (curvas de dinamômetro publicadas, aproximadas): evita que a
 * calibração acerte os picos com uma curva sem sentido (motor sem força nenhuma embaixo).
 */
const LOW_END = {
  vw_ea111_10: 0.9, vw_ea111_14: 0.9, toyota_4age: 0.78, vw_ap_18: 0.88, nissan_sr20de: 0.8, nissan_sr20det: 0.6,
  audi_25_tfsi: 1, nissan_rb25det: 0.65, bmw_m54b30: 0.88, toyota_2jzgte: 0.7, gm_250s_opala: 0.93, gm_38_v6: 0.87,
  nissan_vq35de: 0.82, porsche_m64_36: 0.8, gm_ls3_62: 0.84, mb_m156_63: 0.8, bmw_s65_40: 0.84, audi_52_v10: 0.76,
  vw_w12_60: 0.9, bugatti_w16_80: 0.78, vw_ea111_16_gol: 0.97, vw_ea211_16_saveiro: 0.86, vw_ea888_20_tsi: 1,
  ford_cht_16: 0.9, honda_k20c1: 0.8,
};
const all = { ...SWAP_ENGINES };
for (const car of NEW_ORIGINALS) all[VEHICLES[car].engine.id] = VEHICLES[car].engine;
const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(all);

function measure(spec, x) {
  const s = { ...spec, cam: { ...spec.cam, rpm: x[0], low: x[1], high: x[2], ve: x[4] }, eff: x[3] };
  const e = buildEngine(s, {}, spec.kitBars);
  return { e, p: e.peak };
}

function cost(spec, x, id) {
  const r = spec.ref;
  if (x[1] < 2000 || x[2] < 2000 || x[0] < 1800 || x[0] > spec.limiter || x[3] < 0.74 || x[3] > 0.88 || x[1] > 13000 || x[2] > 13000
    || x[4] < 0.85 || x[4] > 1.2) return 1e9;
  const { e, p } = measure(spec, x);
  const low = e.table.full[2000 / 50] / p.torque;
  return 30 * (p.powerCv / r.powerCv - 1) ** 2 + 30 * (p.torque / r.torque - 1) ** 2
    + ((p.powerRpm - r.powerRpm) / 1200) ** 2 + 0.6 * ((p.torqueRpm - r.torqueRpm) / 1200) ** 2
    + 8 * (low - (LOW_END[id] ?? 0.85)) ** 2;
}

/** Nelder-Mead simples. */
function minimize(f, x0, scale, iters = 500) {
  let simplex = [x0, ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + scale[j] : v)))].map(x => ({ x, f: f(x) }));
  for (let k = 0; k < iters; k++) {
    simplex.sort((a, b) => a.f - b.f);
    const n = x0.length, best = simplex[0], worst = simplex[n];
    const c = x0.map((_, j) => simplex.slice(0, n).reduce((s, p) => s + p.x[j], 0) / n);
    const at = t => c.map((v, j) => v + t * (worst.x[j] - v));
    const r = { x: at(-1) }; r.f = f(r.x);
    if (r.f < best.f) {
      const e = { x: at(-2) }; e.f = f(e.x);
      simplex[n] = e.f < r.f ? e : r;
    } else if (r.f < simplex[n - 1].f) simplex[n] = r;
    else {
      const ct = { x: at(0.5) }; ct.f = f(ct.x);
      if (ct.f < worst.f) simplex[n] = ct;
      else simplex = simplex.map((p, i) => (i ? (q => ({ x: q, f: f(q) }))(p.x.map((v, j) => best.x[j] + 0.5 * (v - best.x[j]))) : p));
    }
  }
  simplex.sort((a, b) => a.f - b.f);
  return simplex[0];
}

for (const id of ids) {
  const spec = all[id];
  if (!spec) { console.log(`${id}: desconhecido`); continue; }
  const r = spec.ref;
  let best = null;
  // alguns pontos de partida (o custo tem degraus de 50 rpm)
  const ve = spec.cam.ve;
  const starts = [
    [Math.min(spec.cam.rpm, spec.limiter - 200), Math.max(2100, spec.cam.low), Math.max(2100, spec.cam.high), Math.min(0.87, Math.max(0.75, spec.eff)), ve],
    [r.torqueRpm + 400, 5000, (r.powerRpm - r.torqueRpm) * 2 + 2000, 0.82, ve],
    [(r.torqueRpm + r.powerRpm) / 2, 7000, 4500, 0.8, ve],
    [r.torqueRpm, 4000, 6000, 0.84, ve],
    [r.torqueRpm + 200, 6000, 5000, 0.8, ve * 1.05],
  ];
  for (const x0 of starts) {
    if (cost(spec, x0, id) >= 1e9) continue;
    let m = minimize(x => cost(spec, x, id), x0, [500, 1500, 1500, 0.03, 0.04]);
    m = minimize(x => cost(spec, x, id), m.x, [150, 500, 500, 0.01, 0.01]);
    if (!best || m.f < best.f) best = m;
  }
  const [rpm, low, high, eff, veFit] = best.x;
  const { e, p } = measure(spec, best.x);
  let knock = 0;
  for (const pt of e.points) if (pt && pt.rpm <= e.limiter) knock = Math.max(knock, pt.knockIndex);
  const stress = Math.max(...Object.values(e.stress));
  console.log(`${id}: cam: { rpm: ${Math.round(rpm / 10) * 10}, ve: ${veFit.toFixed(3)}, low: ${Math.round(low / 10) * 10}, high: ${Math.round(high / 10) * 10} }, eff: ${eff.toFixed(3)}`);
  console.log(`   ${p.powerCv.toFixed(1)} cv @${p.powerRpm} (ficha ${r.powerCv} @${r.powerRpm}) · ${p.torque.toFixed(1)} N·m @${p.torqueRpm} (ficha ${r.torque} @${r.torqueRpm})`
    + ` · erro ${best.f.toFixed(4)} · índice de detonação ${knock.toFixed(2)} (limite ${spec.knockLimit}) · carga ${Math.round(stress * 100)}%`
    + (e.kit ? ` · ${e.maxBar.toFixed(2)} bar` : '') + (e.ecuLimitedFrom ? ` · ECU segura a partir de ${e.ecuLimitedFrom}` : '')
    + (e.issues.length ? ` · AVISOS: ${e.issues.map(i => i.text).join(' / ')}` : '')
    + ` · 2000 rpm: ${(e.table.full[40]).toFixed(0)} N·m (${Math.round(e.table.full[40] / p.torque * 100)}%, alvo ${Math.round((LOW_END[id] ?? 0.85) * 100)}%)`);
}
