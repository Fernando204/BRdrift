import { PART_IDS, partLevel, partCategory, normalizeParts, engineKey, TURBO_KITS } from './Parts.js';
import { engineSpecFor, swapId } from './Engines.js';
import { gearRatiosFor, chassisFx } from '../ChassisParts.js';

/**
 * Modelo de motor: o único lugar onde potência e torque são calculados (dinamômetro da oficina, física,
 * números de desempenho e testes usam este mesmo cálculo).
 *
 * Em vez de "peça X dá +Y%", o torque sai da física do motor a cada giro, como num dinamômetro:
 *
 *  1. Ar que entra: eficiência volumétrica (VE) do comando de válvulas (curva com pico no giro em que o
 *     comando enche melhor os cilindros; o VTEC troca de perfil), mais os ganhos de ressonância do coletor
 *     de admissão e do coletor de escape dimensionado.
 *  2. Restrições: cada parte do caminho do ar (filtro/borboleta ou carburador, cabeçote, escape) perde pressão
 *     com o quadrado da vazão: Δp/p = (ṁ / capacidade)². A capacidade original de cada motor vem da perda
 *     típica dele na potência máxima (spec.flow); as peças aumentam a capacidade. Por isso um escape livre
 *     num motor original rende pouco (pouca vazão) e muito num motor com turbo e comando (muita vazão).
 *  3. Turbo: a turbina só sustenta a pressão quando há gás de escape suficiente (vazão por litro acima do
 *     ponto de "encher" do kit: turbina grande enche mais tarde); o compressor tem vazão máxima (perto
 *     dela a pressão cai: turbo pequeno "engasga" em giro alto) e esquenta o ar:
 *        T2 = T1 · (1 + (PR^0,286 − 1) / ηc)          (compressão adiabática com eficiência ηc)
 *     O intercooler devolve parte do calor: Tcarga = T2 − ε·(T2 − Tamb). A turbina gera contrapressão no
 *     coletor de escape: P3 = P4 · relação de expansão da turbina, com P4 a pressão no escape depois dela
 *     (por isso o downpipe livre baixa P3). Com P3 > P2, sobra gás queimado no cilindro e o motor gasta
 *     trabalho para expulsar os gases (perda de bombeamento); com turbina grande e downpipe livre, P3 < P2 e o
 *     comando com cruzamento grande "lava" o cilindro.
 *  4. Combustão: energia do ar admitido (mistura estequiométrica) × rendimento do ciclo Otto (1 − TC^−0,3,
 *     sobe com a taxa de compressão) × qualidade da combustão do motor (calibrada na ficha original) ×
 *     acerto da ECU × fator da mistura (rica com turbo para esfriar).
 *  5. Detonação: índice ≈ TC · (P2/P0)^0,75 · √(Tcarga/315 K). Acima do limite do motor (câmara, octanagem
 *     da gasolina), a ECU atrasa o ponto e o torque cai (~4% por unidade; ECU original corrige pior).
 *  6. Combustível: bicos (ou carburador) e bomba têm vazão máxima; se o motor pede mais, a mistura empobrece
 *     e a ECU/acerto limita a carga (torque limitado pelo combustível).
 *  7. Atrito (FMEP, bar) = (0,55 + 0,06·Vp + 0,0012·Vp²) · fator do motor, com Vp a velocidade média do
 *     pistão (m/s); torque perdido = FMEP · Vd / 4π.
 *  8. Limites mecânicos: pistões, bielas e virabrequim aguentam um torque máximo; a ECU/acerto não deixa
 *     passar dele (o "limitado por" aparece na oficina, e o esforço fica guardado para um futuro desgaste).
 *     O corte de giro é o da ECU, nunca acima do limite das molas de válvula, bielas e virabrequim.
 *  9. ECU original dos turbo modernos (spec.ecuTorque): entrega um "platô" de torque controlado (a pressão é
 *     reduzida para não passar dele). O remapeamento sobe o limite em 18%; a ECU programável tira.
 *
 * O motor pode ser o original do carro ou outro da biblioteca (engine/Engines.js, troca de motor): a conta é a
 * mesma, com os dados de chassi (arrasto, rodas, transmissão) do carro.
 *
 * Unidades: N·m, rpm, bar absoluto, K, kg/s. Potência: cv = N·m × rpm / 7023 (hp = / 7127).
 */

export const P0 = 1.013;                 // bar (nível do mar)
export const T_AMB = 298;                // K (25 °C)
const R_AIR = 287;                       // J/(kg·K)
const E_AIR = 2.89e6;                    // J por kg de ar com mistura estequiométrica (43 MJ/kg ÷ 14,7)
const T_UNDERHOOD = 12;                  // K: a tomada de ar original puxa ar já aquecido pelo cofre
const KNOCK_REF_T = 315;                 // K
export const RPM_STEP = 50;
export const CV = 7023;                  // N·m × rpm / CV = cv
export const HP = 7127;                  // N·m × rpm / HP = hp

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const bump = (rpm, at, width) => Math.exp(-(((rpm - at) / width) ** 2));

/** Cilindrada em m³. */
export const displacement = e => e.cylinders * Math.PI / 4 * (e.bore / 1000) ** 2 * (e.stroke / 1000);

/** Atrito (bar) pela velocidade média do pistão. */
export function fmep(e, rpm, scale = 1) {
  const sp = 2 * (e.stroke / 1000) * rpm / 60;
  return (0.55 + 0.06 * sp + 0.0012 * sp * sp) * (e.friction || 1) * scale;
}

/**
 * VE de um perfil de comando: parábola com abas diferentes abaixo e acima do pico, com piso. Um comando mais
 * bravo leva o pico para cima (shift) sem levar junto toda a aba de baixo: ela se alonga pelo mesmo tanto
 * (o motor perde força embaixo aos poucos, mais quanto mais bravo o comando, via low).
 */
function profileVe(rpm, c, shift = 0, peak = 1, low = 1, high = 1) {
  const at = c.rpm + shift, w = rpm < at ? (c.low + shift) * low : c.high * high;
  return c.ve * peak * Math.max(0.3, 1 - ((rpm - at) / w) ** 2);
}

/** Eficiência do compressor pela fração da vazão máxima (pico em ~60%, cai perto do limite). */
const compressorEta = (kit, x) => kit.eta * clamp(1 - 0.35 * ((x - 0.6) / 0.4) ** 2, 0.55, 1);

/** Efeito somado das peças instaladas (multiplicadores e somas, cada um com um sentido físico). */
function collectFx(parts) {
  const fx = {
    intakeFlow: 1, exhaustFlow: 1, headFlow: 1, coldAir: 0, runner: 0, header: 0,
    camShift: 0, camVe: 1, camLow: 1, camHigh: 1, overlap: 0, compression: 0, knock: 0,
    pistons: 1, rods: 1, crank: 1, valvetrainRpm: 0, rodsRpm: 0, crankRpm: 0, inertia: 1, friction: 1,
    injectors: 1, carbFlow: 1, efi: false, pump: 1, ecu: 0, ic: 0, icDrop: 0, icMass: 0,
  };
  for (const id of PART_IDS) {
    const lv = partLevel(parts, id);
    const o = lv && partCategory(id).options[lv].fx;
    if (!o) continue;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'boolean') fx[k] = fx[k] || v;
      else if (['compression', 'coldAir', 'runner', 'header', 'camShift', 'overlap', 'knock', 'valvetrainRpm', 'rodsRpm', 'crankRpm', 'ecu', 'ic', 'icDrop', 'icMass'].includes(k)) fx[k] += v;
      else fx[k] *= v;
    }
  }
  return fx;
}

/**
 * Monta o motor com as peças: parâmetros efetivos, avisos (peça que não funciona sem outra) e a curva
 * completa em regime (dinamômetro), em passos de RPM_STEP.
 * @param spec   config.engine (vehicles.config.js)
 * @param setup  { turbo: 0..3, parts: {categoria: opção}, boost: bar (só com ECU programável) }
 * @param kitBars pressão da wastegate de cada kit de turbo (config.tuning.turbo.bar), somada à do turbo de fábrica
 */
export function buildEngine(spec, setup = {}, kitBars = [0.35, 0.6, 0.9]) {
  const parts = normalizeParts(setup.parts);
  const fx = collectFx(parts);
  const issues = [];
  const level = clamp(Math.trunc(Number(setup.turbo) || 0), 0, 3);
  const vd = displacement(spec), liters = vd * 1000;

  // ---- sistema de combustível e eletrônica
  const carb = spec.fuelSystem === 'carb', cis = spec.fuelSystem === 'cis';
  const efi = !carb && !cis || fx.efi;                       // injeção eletrônica (original ou convertida)
  let ecu = fx.ecu;
  if (ecu === 2 && !efi) {
    ecu = 1;
    issues.push({ part: 'ecu', text: carb ? 'A ECU programável precisa da conversão para injeção eletrônica (Carburação, opção 2): funciona só como ignição mapeada.' : 'A ECU programável precisa da conversão para injeção eletrônica (Injeção mecânica, opção 2): funciona só como ajuste da injeção.' });
  }
  // a ECU original não sabe usar bicos maiores (injeção eletrônica)
  const injectorScale = carb && !fx.efi ? fx.carbFlow : ecu === 0 && efi && fx.injectors > 1 ? 1 : fx.injectors;
  if (ecu === 0 && efi && !carb && fx.injectors > 1 && !fx.efi) issues.push({ part: 'injectors', text: 'Os bicos maiores precisam de remapeamento ou ECU programável: com a ECU original não fazem efeito.' });
  if (fx.efi && ecu === 0) issues.push({ part: 'injectors', text: 'A conversão para injeção eletrônica precisa de um gerenciamento (remapeamento ou ECU programável): sem ele, roda com o mapa básico.' });

  // ---- indução forçada: kit (níveis 1–3) ou o turbo de fábrica (Porsche)
  const stock = spec.turbo || null;
  const kitDef = level ? TURBO_KITS[level] : stock?.kit || null;
  const ref = stockAirflow(spec);
  // kits para um motor que já tem turbo de fábrica vazam mais que o original (kitScale no compressor); a turbina
  // moderna enche com a vazão do kit (o turbo de fábrica antigo, maior e mais lento, tem o próprio full)
  const scale = level && stock ? stock.kitScale || 1 : 1;
  // num motor com turbo de fábrica o kit é um turbo maior que o original: o compressor nunca é menor que o dele
  const choke = kitDef && Math.max(kitDef.choke * scale, level && stock ? stock.kit.choke * (1 + 0.12 * level) : 0);
  const kit = kitDef && { ...kitDef, choke: choke * ref.naFlow, full: kitDef.full * ref.naFlow, eta: Math.max(kitDef.eta, level && stock ? stock.kit.eta : 0) };
  const wastegate = level ? kitBars[level - 1] + (stock?.bar || 0) : stock?.bar || 0;
  let boostTarget = wastegate;
  if (kit && ecu === 2 && typeof setup.boost === 'number') boostTarget = clamp(setup.boost, 0.2, kit.maxBar);
  else if (kit && typeof setup.boost === 'number' && Math.abs(setup.boost - wastegate) > 0.01) issues.push({ part: 'ecu', text: 'Ajustar a pressão do turbo precisa da ECU programável (controle eletrônico da wastegate).' });
  const icEff = kit ? Math.max(kit.ic || 0, stock?.ic || 0, fx.ic ? clamp(fx.ic, 0, 0.85) : 0) : 0;
  // massa térmica do intercooler: o do kit é pequeno (esquenta rápido numa puxada longa)
  const icMass = !icEff ? 0 : fx.ic ? fx.icMass : 0.6;
  if (!kit && fx.ic) issues.push({ part: 'intercooler', text: 'O intercooler só funciona com turbo.' });
  const kitFuel = level ? kit.fuel || 1 : 1;

  // ---- parâmetros efetivos
  const compression = spec.compression + fx.compression;
  const mech = {
    pistons: spec.limits.pistons * fx.pistons,
    rods: spec.limits.rods * fx.rods,
    crank: spec.limits.crank * fx.crank,
  };
  const rpmMech = {
    valvetrain: spec.limits.valvetrainRpm + fx.valvetrainRpm - (fx.camShift > 1000 && !fx.valvetrainRpm ? 300 : 0),
    rods: spec.limits.rodsRpm + fx.rodsRpm,
    crank: spec.limits.crankRpm + fx.crankRpm,
  };
  if (fx.camShift > 1000 && !fx.valvetrainRpm) issues.push({ part: 'cam', text: 'O comando de competição com as molas originais flutua válvula mais cedo: instale o cabeçote preparado.' });
  const mechRpm = Math.min(rpmMech.valvetrain, rpmMech.rods, rpmMech.crank);
  const ecuLimiter = ecu === 2 ? mechRpm - 100 : ecu === 1 ? spec.limiter + 300 : spec.limiter;
  const limiter = Math.round(Math.min(ecuLimiter, mechRpm - 50) / 50) * 50;
  const mechCap = Math.min(mech.pistons, mech.rods, mech.crank);
  const ecuCap = spec.ecuTorque ? spec.ecuTorque * [1, 1.18, Infinity][ecu] : Infinity;
  const torqueCap = Math.min(mechCap, ecuCap);

  const b = {
    spec, setup, parts, fx, issues, level, kit, ecu, efi, carb, cis, vd, liters, compression,
    boostTarget, wastegate, icEff, icMass, limiter, torqueCap, mechCap, ecuCap, mech, rpmMech, mechRpm,
    tIntake: T_AMB + T_UNDERHOOD - fx.coldAir,
    sparkEff: [spec.ecuStock ?? 0.97, 0.99, 1][ecu],
    knockEcu: [1.15, 1, 0.85][ecu],
    // vazão de ar do motor original em cada giro: a ECU original foi calibrada para ela
    stockFlow: ecu === 0 && (level || Object.keys(parts).length) ? stockBuild(spec).flow : null,
    overlap: (spec.vtec ? 0.15 : 0) + fx.overlap,
  };

  // ---- capacidades de vazão: as originais vêm da perda típica do motor de fábrica na potência máxima
  b.capIntake = ref.mdot / Math.sqrt(spec.flow.intake) * fx.intakeFlow * (carb && fx.efi ? 1.35 : carb ? fx.carbFlow ** 0.5 : 1);
  b.capHead = ref.mdot / Math.sqrt(spec.flow.head) * fx.headFlow;
  b.capExhaust = ref.mdot * 1.07 / Math.sqrt(spec.flow.exhaust) * fx.exhaustFlow;
  // combustível: os bicos originais trabalham a ~80% na potência máxima; a bomba tem mais folga
  b.fuelInjectors = ref.fuel * (spec.fuel?.injectors ?? 1.25) * injectorScale * kitFuel;
  b.fuelPump = ref.fuel * (spec.fuel?.pump ?? 1.5) * fx.pump;
  b.fuelCap = Math.min(b.fuelInjectors, b.fuelPump);
  b.fuelBy = b.fuelInjectors <= b.fuelPump ? (carb && !fx.efi ? 'carburador' : 'bicos injetores') : 'bomba de combustível';

  b.inertia = spec.inertia * fx.inertia;
  b.frictionScale = fx.friction;
  // ---- curva em regime
  const top = Math.max(limiter + 300, spec.limiter + 300);
  const n = Math.floor(top / RPM_STEP) + 1;
  const na = new Float32Array(n), full = new Float32Array(n), boost = new Float32Array(n), brake = new Float32Array(n);
  const info = [];
  let stress = { pistons: 0, rods: 0, crank: 0 }, fuelLimited = 0, knockMax = 0, iatMax = 0, chokeAt = 0, ecuLimited = 0;
  for (let i = 0; i < n; i++) {
    const rpm = i * RPM_STEP;
    const p = rpm < 400 ? null : point(b, rpm, true);
    const pn = rpm < 400 ? null : kit ? point(b, rpm, false) : p;
    na[i] = pn ? pn.torque : 0;
    full[i] = p ? p.torque : 0;
    boost[i] = p ? p.boost : 0;
    // freio-motor: atrito + bombeamento com a borboleta fechada (~0,85 bar de vácuo e perdas nas válvulas)
    brake[i] = (fmep(spec, rpm, b.frictionScale) + 0.85) * 1e5 * vd / (4 * Math.PI);
    if (p && rpm <= limiter) {
      for (const k of ['pistons', 'rods', 'crank']) stress[k] = Math.max(stress[k], p.demand / mech[k]);
      if (p.fuelLimited) fuelLimited = fuelLimited || rpm;
      knockMax = Math.max(knockMax, p.knockLoss);
      iatMax = Math.max(iatMax, p.tCharge);
      if (p.choked && !chokeAt) chokeAt = rpm;
      if (p.demand > ecuCap + 0.5 && ecuCap < mechCap) ecuLimited = ecuLimited || rpm;
    }
    info.push(p);
  }
  b.table = { na, full, boost, brake, step: RPM_STEP, size: n };
  b.points = info;
  b.stress = stress;
  b.fuelLimitedFrom = fuelLimited;
  b.knockMax = knockMax;
  b.iatMax = iatMax;
  b.chokeFrom = chokeAt;
  b.limitedBy = Object.entries(stress).filter(([, s]) => s > 1).sort((a, c) => c[1] - a[1]).map(([k]) => k);
  b.ecuLimitedFrom = ecuLimited;       // giro a partir do qual a ECU original segura o torque (0: não segura)
  // pressão máxima mostrada no manômetro
  b.maxBar = kit ? Math.max(0.05, ...Array.from(boost.subarray(0, Math.floor(limiter / RPM_STEP) + 1))) : 0;
  b.gauge = !!kit;
  b.lag = kit?.lag ?? 0;
  b.peak = peakOf(b);
  b.idle = spec.idle;
  b.nitroShotCv = spec.nitroShotCv;
  b.nitroFromRpm = spec.nitroFromRpm ?? 3000;
  b.nitroPeak = nitroPeak(b);
  // aquecimento do intercooler numa puxada longa: perde parte do ganho do turbo (menos com colmeia maior)
  b.soak = icMass ? 0.1 / icMass : 0;
  b.soakTime = 20 * (icMass || 1);
  b.speedLimit = ecu === 0 ? spec.speedLimit || 0 : 0;
  b.driveline = spec.driveline ?? 0.9;
  b.shiftTime = spec.shiftTime ?? 0.3;                // s sem torque numa troca de marcha (câmbio manual)
  b.cda = spec.aero?.cda ?? 0.7;
  b.crr = spec.aero?.crr ?? 0.013;
  b.wheelInertia = spec.wheelInertia ?? 0.9;
  // giro de arrancada: metade do giro de potência máxima (ou onde o turbo já enche bem)
  let spoolRpm = 0;
  if (kit) for (let i = 0; i < n; i++) if (boost[i] >= 0.5 * b.maxBar) { spoolRpm = i * RPM_STEP; break; }
  b.launchRpm = clamp(Math.max(0.5 * b.peak.powerRpm, spoolRpm * 0.85), spec.idle + 1500, limiter - 1500);
  return b;
}

/** Motor original (sem peças) de uma especificação, com a vazão de ar por giro. */
const stockCache = new WeakMap();
function stockBuild(spec) {
  let s = stockCache.get(spec);
  if (!s) {
    const e = buildEngine(spec, {});
    s = { flow: Float32Array.from(e.points, p => (p ? p.mdot : 0)) };
    stockCache.set(spec, s);
  }
  return s;
}

/** Vazão de ar e de combustível do motor original na potência máxima de ficha (base das capacidades). */
function stockAirflow(spec) {
  const vd = displacement(spec), rpm = spec.ref.powerRpm;
  const c = spec.vtec && rpm >= spec.vtec.rpm ? spec.vtec.cam : spec.cam;
  const pr = spec.turbo ? (P0 + spec.turbo.bar) / P0 * 0.85 : 1;   // turbo de fábrica: ar mais denso (já resfriado em parte)
  const naFlow = P0 * 1e5 / (R_AIR * (T_AMB + T_UNDERHOOD)) * profileVe(rpm, c) * vd * rpm / 120;
  const mdot = naFlow * pr;
  return { mdot, naFlow, fuel: mdot / (spec.turbo ? 11.8 : 12.8) };
}

/** Torque e estado do motor num giro, em regime, acelerador no fundo. */
function point(b, rpm, withBoost) {
  const { spec, fx, vd } = b;
  // VE do comando (com VTEC: a ECU usa o perfil que enche mais) + ressonâncias de admissão e escape
  const camArgs = [fx.camShift, fx.camVe, fx.camLow, fx.camHigh];
  let ve = profileVe(rpm, spec.cam, ...camArgs);
  if (spec.vtec && rpm >= spec.vtec.rpm) ve = Math.max(ve, profileVe(rpm, spec.vtec.cam, ...camArgs));
  const tuneRpm = (spec.vtec?.cam.rpm ?? spec.cam.rpm) + fx.camShift;
  if (fx.runner) ve *= 1 + fx.runner * bump(rpm, tuneRpm, 1800);
  // o coletor dimensionado só existe no aspirado (com turbo, a peça vira o downpipe: menos contrapressão)
  if (fx.header && !(withBoost && b.kit)) ve *= 1 + fx.header * bump(rpm, tuneRpm + (spec.headerOffset ?? 700), 1500);

  const kit = withBoost ? b.kit : null;
  const rho0 = P0 * 1e5 / (R_AIR * b.tIntake);
  const naFlow = rho0 * ve * vd * rpm / 120;
  // turbo: quanto da pressão a turbina sustenta neste giro (vazão de gás por litro, com ajuda do escape livre)
  let avail = 0;
  if (kit) {
    // escape livre depois da turbina: mais queda de pressão nela com a mesma vazão (enche antes)
    const q = naFlow * (1 + 0.15 * (fx.exhaustFlow - 1));
    // pressão que a turbina sustenta com essa vazão de gás (1 bar em kit.full; cresce com a vazão), até o alvo
    const r = (q - kit.onset * kit.full) / (kit.full - kit.onset * kit.full);
    avail = Math.min(b.boostTarget, r > 0 ? r ** 1.3 : 0);
  }

  let p2 = P0, p3 = P0, tc = b.tIntake, mdot = naFlow, boost = avail, choked = false, etaC = 0;
  for (let it = 0; it < 8; it++) {
    const lossI = Math.min(0.5, (mdot / b.capIntake) ** 2);
    const lossH = Math.min(0.4, (mdot / b.capHead) ** 2);
    const lossE = Math.min(0.8, (mdot * 1.07 / b.capExhaust) ** 2);
    if (kit) {
      const p1 = P0 * (1 - lossI);
      // compressor no limite de vazão: a pressão cai até a vazão caber nele (vazão ∝ pressão)
      const x = mdot / kit.choke;
      const fit = x > 0.95 ? (P0 + boost) * 0.95 / x - P0 : avail;
      choked = fit < avail - 0.01;
      boost = Math.max(0, Math.min(avail, boost + (fit - boost) * 0.8));
      p2 = P0 + boost;
      const pr = (p2 + (fx.icDrop || 0.03) * boost) / p1;
      etaC = compressorEta(kit, Math.min(x, 1.1));
      const t2 = b.tIntake * (1 + (Math.max(1, pr) ** 0.2857 - 1) / etaC);
      tc = t2 - b.icEff * (t2 - T_AMB);
      // pressão antes da turbina = pressão depois dela (escape) × relação de expansão da turbina
      p3 = P0 * (1 + lossE) * (1 + kit.turbine * boost * (0.4 + 0.5 * Math.min(1.2, x)) / P0);
    } else {
      p2 = P0 * (1 - lossI);
      p3 = P0 * (1 + lossE);
      tc = b.tIntake;
    }
    // gás residual: contrapressão acima da admissão piora o enchimento (pior com cruzamento de válvulas
    // grande); com P2 > P3 o cruzamento "lava" o cilindro
    const dp = (p3 - p2) / p2;
    const resid = dp > 0 ? 1 - 0.25 * (1 + b.overlap) * dp : 1 + 0.08 * b.overlap * Math.min(0.5, -dp);
    const next = p2 * 1e5 / (R_AIR * tc) * ve * (1 - lossH) * resid * vd * rpm / 120;
    mdot += (next - mdot) * 0.7;
  }

  // combustão
  const lambdaAfr = kit && boost > 0.05 ? 12.8 - 1.2 * Math.min(1, boost / 1) : 12.8;
  const afrFactor = 1 - 3 * (lambdaAfr / 14.7 - 0.87) ** 2;
  const otto = 1 - b.compression ** -0.3;
  const knockIndex = b.compression * (p2 / P0) ** 0.75 * Math.sqrt(tc / KNOCK_REF_T);
  const knockLoss = clamp(0.03 * (knockIndex - (spec.knockLimit + fx.knock)) * b.knockEcu, 0, 0.35);
  // ECU original com bem mais ar que o motor de fábrica: o mapa de ponto e mistura não acompanha
  const offMap = b.stockFlow ? clamp(0.25 * (mdot / Math.max(1e-6, b.stockFlow[Math.round(rpm / RPM_STEP)]) - 1.1), 0, 0.05) : 0;
  // combustível: vazão pedida × disponível
  const fuelNeed = mdot / lambdaAfr;
  const fuelScale = Math.min(1, b.fuelCap / fuelNeed);
  const airCycle = mdot * 120 / rpm;
  const tInd = spec.eff * otto * (b.sparkEff - offMap) * afrFactor * (1 - knockLoss) * fuelScale * airCycle * E_AIR / (4 * Math.PI);
  const tPump = (p2 - p3) * 1e5 * vd / (4 * Math.PI);
  const tFric = fmep(spec, rpm, b.frictionScale) * 1e5 * vd / (4 * Math.PI);
  const demand = Math.max(0, tInd + tPump - tFric);
  const torque = Math.min(demand, b.torqueCap);
  return {
    rpm, torque, demand, boost: kit ? p2 - P0 : 0, p2, p3, tCharge: tc, ve, mdot, etaC, choked,
    knockIndex, knockLoss, fuelLimited: fuelScale < 0.999, fuelNeed, capped: demand > b.torqueCap + 0.5,
  };
}

/** Picos de torque e potência até o corte de giro. */
function peakOf(b) {
  const t = b.table, last = Math.min(t.size - 1, Math.floor(b.limiter / RPM_STEP));
  let torque = 0, torqueRpm = 0, power = 0, powerRpm = 0;
  for (let i = 1; i <= last; i++) {
    const rpm = i * RPM_STEP, T = t.full[i], P = T * rpm / CV;
    if (T > torque) torque = T, torqueRpm = rpm;
    if (P > power) power = P, powerRpm = rpm;
  }
  // faixa útil: giros com pelo menos 90% da potência máxima
  let from = powerRpm, to = powerRpm;
  for (let i = 1; i <= last; i++) {
    if (t.full[i] * i * RPM_STEP / CV >= 0.9 * power) { from = Math.min(from, i * RPM_STEP); to = Math.max(to, i * RPM_STEP); }
  }
  return { torque, torqueRpm, powerCv: power, powerHp: power * CV / HP, powerKw: power * 0.7355, powerRpm, band: [from, to] };
}

/**
 * Torque extra do nitro (N·m) num giro: o kit injeta uma potência constante (o "shot", em cv), então o
 * torque é potência ÷ rotação, liberado acima de um giro mínimo (interruptor de giro dos kits reais).
 */
export function nitroTorque(e, rpm) {
  if (!e.nitroShotCv || rpm < 500) return 0;
  return e.nitroShotCv * CV / rpm * smooth((rpm - e.nitroFromRpm + 300) / 600);
}

/** Picos com o nitro ligado (respeitando o limite mecânico). */
function nitroPeak(b) {
  const t = b.table, last = Math.min(t.size - 1, Math.floor(b.limiter / RPM_STEP));
  let torque = 0, power = 0, powerRpm = 0;
  for (let i = 1; i <= last; i++) {
    const rpm = i * RPM_STEP, T = Math.min(b.torqueCap, t.full[i] + nitroTorque(b, rpm)), P = T * rpm / CV;
    if (T > torque) torque = T;
    if (P > power) power = P, powerRpm = rpm;
  }
  return { torque, powerCv: power, powerRpm };
}

/** Interpola uma tabela da curva no giro (rpm). */
export function lookup(table, arr, rpm) {
  const x = clamp(rpm / table.step, 0, table.size - 1.001), i = Math.floor(x), f = x - i;
  return arr[i] + (arr[i + 1] - arr[i]) * f;
}

const cache = new Map();
/**
 * Motor montado (com cache) para o carro: o original (config.engine) ou o da troca (setup.engine, um id de
 * engine/Engines.js), com as peças, o turbo e a pressão do setup. Câmbio e diferencial mudam as trocas de
 * marcha do automático; o câmbio sequencial, o tempo de troca; a embreagem multidisco, a inércia.
 * null: carro com a física antiga e o motor original (o caminhão).
 */
export function engineFor(config, setup = {}) {
  const spec = config ? engineSpecFor(config, setup.engine) : null;
  if (!spec) return null;
  const key = config.name + '|' + engineKey({ ...setup, engine: swapId(config, setup.engine) });
  let e = cache.get(key);
  if (!e) {
    e = buildEngine(spec, setup, spec.kitBars || config.tuning?.turbo?.bar);
    const parts = normalizeParts(setup.parts), box = chassisFx(parts, 'gearbox'), clutch = chassisFx(parts, 'clutch');
    e.ratios = gearRatiosFor(config.physics, parts);
    e.shift = shiftPoints(e, e.ratios);
    e.fwd = config.tuning?.drivetrain === 'FWD';
    e.swapped = !!swapId(config, setup.engine);
    if (box.shiftTime) e.shiftTime = box.shiftTime;
    if (clutch.inertia) e.inertia *= clutch.inertia;
    if (cache.size > 300) cache.clear();
    cache.set(key, e);
  }
  return e;
}

/**
 * Giro de troca de marcha do câmbio automático: troca quando a força na roda na marcha de cima passa a
 * ser maior que na de baixo (curva com o turbo cheio), ou no corte de giro.
 */
export function shiftPoints(e, ratios) {
  const up = [], t = e.table;
  for (let g = 1; g < ratios.length - 2; g++) {
    const r1 = Math.abs(ratios[g + 1]), r2 = Math.abs(ratios[g + 2]);
    let at = e.limiter - 150;
    for (let rpm = e.peak.torqueRpm; rpm < e.limiter - 150; rpm += RPM_STEP) {
      if (lookup(t, t.full, rpm) * r1 < lookup(t, t.full, rpm * r2 / r1) * r2) { at = rpm; break; }
    }
    up[g] = Math.max(at, e.idle + 2000);
  }
  return {
    up,
    downLow: Math.max(e.idle + 700, 0.28 * e.limiter),
    cruise: Math.max(e.idle + 1200, 0.36 * e.limiter),     // tirando o pé, sobe a marcha se ficar acima disto
    kick: 0.44 * e.limiter,
  };
}

/** Torque (N·m) e potência (cv) na curva em regime, para gráficos. */
export function dynoCurve(e, { from = 1000, step = 250 } = {}) {
  const out = [];
  for (let rpm = from; rpm <= e.limiter; rpm += step) {
    const T = lookup(e.table, e.table.full, rpm);
    out.push({ rpm, torque: T, cv: T * rpm / CV, boost: lookup(e.table, e.table.boost, rpm) });
  }
  if (out.at(-1)?.rpm !== e.limiter) {
    const T = lookup(e.table, e.table.full, e.limiter);
    out.push({ rpm: e.limiter, torque: T, cv: T * e.limiter / CV, boost: lookup(e.table, e.table.boost, e.limiter) });
  }
  return out;
}
