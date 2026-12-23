import { VEHICLES } from '../vehicles.config.js';

/**
 * Biblioteca de motores para a troca de motor (swap). Só dados técnicos: quem calcula torque e potência é
 * EngineModel.js (o mesmo modelo físico dos motores originais), e quem aplica peso, centro de gravidade e
 * inércia no carro é Chassis.js.
 *
 * Cada motor tem o mesmo formato de config.engine (ver vehicles.config.js): geometria (cilindros, diâmetro e
 * curso em mm, taxa de compressão), alimentação (carb | mpfi | cis | di), marcha lenta e corte de giro da ECU
 * original, perfil do comando (cam: giro de melhor enchimento, VE no pico, abas abaixo/acima), perdas de
 * vazão na potência máxima (flow), qualidade da combustão (eff), atrito, detonação tolerada, limites
 * mecânicos (torque que pistões, bielas e virabrequim aguentam; giros das molas, bielas e virabrequim),
 * inércia do conjunto girante e o turbo de fábrica (se houver). Mais os dados da troca:
 *  - weight: peso do conjunto (motor completo com coletores, turbo, alternador e volante; kg);
 *  - size: porte do motor para caber no cofre (1 pequeno 4 cil. · 2 4 cil. · 3 5 cil./V6/boxer · 4 6 em linha
 *    e V8 · 5 V10/W12 · 6 W16): acima do cofre do carro (config.engineBay.size) a oficina adapta (custa mais
 *    e põe reforços no chassi);
 *  - kitBars: pressão da wastegate de cada kit de turbo (básico, intermediário, avançado) pensada para o motor;
 *  - ecuTorque: torque máximo liberado pela ECU original (motores turbo modernos entregam um "platô" de
 *    torque controlado pela ECU; o remapeamento sobe esse limite e a ECU programável tira);
 *  - ref: ficha do motor real (cv, N·m e giros), com a fonte; os números do jogo ficam a até 6% dela.
 *
 * Os números de cam e eff foram calibrados com tools/calibrar_motores.mjs (o motor sem peças bate a ficha).
 * Os preços ficam no catálogo do servidor (performance.engines), com o mesmo size (testado).
 */

/** Grupos da lista de motores na oficina (filtro). */
export const ENGINE_GROUPS = [
  { id: 'small', name: '4 cilindros', test: e => e.cylinders === 4 && !e.turbo },
  { id: 'turbo', name: 'Turbo', test: e => !!e.turbo },
  { id: 'six', name: '5 e 6 cilindros', test: e => (e.cylinders === 5 || e.cylinders === 6) && !e.turbo },
  { id: 'v8', name: 'V8', test: e => e.cylinders === 8 },
  { id: 'exotic', name: 'V10, W12, W16', test: e => e.cylinders >= 10 },
];

/** Nomes do porte (size). */
export const SIZE_NAMES = ['', 'compacto', '4 cilindros', 'médio (5 cil., V6, boxer)', 'grande (6 em linha, V8)', 'muito grande (V10, W12)', 'gigante (W16)'];

export const SWAP_ENGINES = {
  vw_ea111_10: {
    name: 'VW EA111 1.0 8V', brand: 'Volkswagen', from: 'Gol G4 1.0',
    layout: 'I4', cylinders: 4, bore: 67.1, stroke: 70.6, compression: 11,
    fuelSystem: 'mpfi', idle: 850, limiter: 6500,
    cam: { rpm: 5570, ve: 1.040, low: 9760, high: 2120 },
    flow: { intake: 0.07, head: 0.07, exhaust: 0.07 },
    eff: 0.840, friction: 1, knockLimit: 11.4,
    limits: { pistons: 150, rods: 140, crank: 180, valvetrainRpm: 6800, rodsRpm: 7200, crankRpm: 7500 },
    inertia: 0.08, weight: 95, size: 1, nitroShotCv: 30, kitBars: [0.4, 0.7, 1.0],
    ref: { powerCv: 70, powerRpm: 5750, torque: 93, torqueRpm: 3250, source: 'VW EA111 1.0 8V MI (Gol G4, gasolina): ~70 cv a 5.750 rpm e 9,5 kgfm a 3.250 rpm' },
  },
  vw_ea111_14: {
    name: 'VW EA111 1.4 8V', brand: 'Volkswagen', from: 'Fox 1.4',
    layout: 'I4', cylinders: 4, bore: 76.5, stroke: 75.6, compression: 10.8,
    fuelSystem: 'mpfi', idle: 850, limiter: 6300,
    cam: { rpm: 4260, ve: 0.987, low: 6250, high: 4860 },
    flow: { intake: 0.07, head: 0.07, exhaust: 0.07 },
    eff: 0.832, friction: 1, knockLimit: 11.2,
    limits: { pistons: 190, rods: 180, crank: 230, valvetrainRpm: 6600, rodsRpm: 7000, crankRpm: 7300 },
    inertia: 0.09, weight: 105, size: 1, nitroShotCv: 35, kitBars: [0.4, 0.7, 1.0],
    ref: { powerCv: 80, powerRpm: 5500, torque: 122, torqueRpm: 3000, source: 'VW EA111 1.4 8V (Fox 1.4, gasolina): 80 cv a 5.500 rpm e 12,4 kgfm a 3.000 rpm' },
  },
  toyota_4age: {
    name: 'Toyota 4A-GE 1.6 16V', brand: 'Toyota', from: 'Corolla AE86',
    layout: 'I4', cylinders: 4, bore: 81, stroke: 77, compression: 9.4,
    fuelSystem: 'mpfi', idle: 850, limiter: 7600,
    cam: { rpm: 6350, ve: 1.176, low: 7670, high: 2130 },
    flow: { intake: 0.05, head: 0.045, exhaust: 0.06 },
    eff: 0.767, friction: 0.95, knockLimit: 9.9,
    limits: { pistons: 230, rods: 220, crank: 280, valvetrainRpm: 7900, rodsRpm: 8200, crankRpm: 8600 },
    inertia: 0.1, weight: 125, size: 2, nitroShotCv: 50, kitBars: [0.35, 0.6, 0.9],
    ref: { powerCv: 125, powerRpm: 6600, torque: 145, torqueRpm: 5200, source: 'Toyota 4A-GE "blue top" (AE86): 130 PS brutos a 6.600 rpm e 15,2 kgfm a 5.200 rpm; números líquidos aproximados' },
  },
  vw_ap_18: {
    name: 'VW AP-1800 8V', brand: 'Volkswagen', from: 'Gol GTS',
    layout: 'I4', cylinders: 4, bore: 81, stroke: 86.4, compression: 9,
    fuelSystem: 'carb', idle: 850, limiter: 6300,
    cam: { rpm: 4730, ve: 1.074, low: 5990, high: 4430 },
    flow: { intake: 0.1, head: 0.09, exhaust: 0.08 },
    eff: 0.798, friction: 1, knockLimit: 9.6,
    limits: { pistons: 220, rods: 220, crank: 280, valvetrainRpm: 6600, rodsRpm: 7000, crankRpm: 7400 },
    inertia: 0.13, weight: 130, size: 2, nitroShotCv: 45, kitBars: [0.35, 0.6, 0.9],
    ref: { powerCv: 99, powerRpm: 5600, torque: 146, torqueRpm: 3400, source: 'VW AP-1800 (Gol GTS 1987, carburador): 99 cv a 5.600 rpm e 14,9 kgfm a 3.400 rpm' },
  },
  nissan_sr20de: {
    name: 'Nissan SR20DE 2.0 16V', brand: 'Nissan', from: 'Silvia S14',
    layout: 'I4', cylinders: 4, bore: 86, stroke: 86, compression: 9.5,
    fuelSystem: 'mpfi', idle: 800, limiter: 7500,
    cam: { rpm: 6140, ve: 1.105, low: 7700, high: 2310 },
    flow: { intake: 0.05, head: 0.04, exhaust: 0.06 },
    eff: 0.845, friction: 0.95, knockLimit: 10.1,
    limits: { pistons: 300, rods: 280, crank: 360, valvetrainRpm: 7800, rodsRpm: 8000, crankRpm: 8400 },
    inertia: 0.12, weight: 140, size: 2, nitroShotCv: 60, kitBars: [0.4, 0.7, 1.0],
    ref: { powerCv: 160, powerRpm: 6400, torque: 188, torqueRpm: 4800, source: 'Nissan SR20DE (Silvia S14 Q\'s): 160 PS a 6.400 rpm e 19,2 kgfm a 4.800 rpm' },
  },
  nissan_sr20det: {
    name: 'Nissan SR20DET 2.0 16V turbo', brand: 'Nissan', from: 'Silvia S15 Spec-R',
    layout: 'I4', cylinders: 4, bore: 86, stroke: 86, compression: 8.5,
    fuelSystem: 'mpfi', idle: 850, limiter: 7500,
    cam: { rpm: 6300, ve: 0.982, low: 10900, high: 2000 },
    turbo: { bar: 0.8, ic: 0.65, kitScale: 1.2, kit: { level: 0, size: 'Garrett T28 de fábrica', wastegate: 'interna', choke: 2.2, full: 0.62, onset: 0.42, eta: 0.72, turbine: 1.3, maxBar: 1.4, lag: 0.42, ic: 0.65 } },
    flow: { intake: 0.05, head: 0.04, exhaust: 0.06 },
    eff: 0.819, friction: 0.95, knockLimit: 13.6,
    limits: { pistons: 420, rods: 380, crank: 480, valvetrainRpm: 7800, rodsRpm: 8000, crankRpm: 8400 },
    inertia: 0.12, weight: 160, size: 2, nitroShotCv: 80, kitBars: [0.2, 0.4, 0.6],
    ref: { powerCv: 250, powerRpm: 6400, torque: 275, torqueRpm: 4800, source: 'Nissan SR20DET (Silvia S15 Spec-R): 250 PS a 6.400 rpm e 28 kgfm a 4.800 rpm, 0,8 bar' },
  },
  audi_25_tfsi: {
    name: 'Audi 2.5 TFSI 5 cil. turbo', brand: 'Audi', from: 'RS 3 Sportback',
    layout: 'I5', cylinders: 5, bore: 82.5, stroke: 92.8, compression: 10,
    fuelSystem: 'di', idle: 750, limiter: 7200,
    cam: { rpm: 1920, ve: 1.164, low: 7250, high: 9640 },
    turbo: { bar: 1.3, ic: 0.75, kitScale: 1.2, kit: { level: 0, size: 'BorgWarner K16 de fábrica', wastegate: 'eletrônica', choke: 2.6, full: 0.42, onset: 0.42, eta: 0.74, turbine: 1.2, maxBar: 1.8, lag: 0.38, ic: 0.75 } },
    flow: { intake: 0.04, head: 0.035, exhaust: 0.055 },
    eff: 0.841, friction: 0.9, knockLimit: 19.4, ecuTorque: 480,
    limits: { pistons: 800, rods: 780, crank: 950, valvetrainRpm: 7600, rodsRpm: 7800, crankRpm: 8200 },
    inertia: 0.16, weight: 175, size: 3, nitroShotCv: 110, kitBars: [0.2, 0.35, 0.5],
    ref: { powerCv: 400, powerRpm: 6400, torque: 480, torqueRpm: 1800, source: 'Audi 2.5 TFSI EA855 evo (RS 3 8V): 400 PS a 5.850–7.000 rpm e 480 N·m a 1.700–5.850 rpm' },
  },
  nissan_rb25det: {
    name: 'Nissan RB25DET NEO 2.5 6 cil. turbo', brand: 'Nissan', from: 'Skyline R34 GT-T',
    layout: 'I6', cylinders: 6, bore: 86, stroke: 71.7, compression: 9,
    fuelSystem: 'mpfi', idle: 750, limiter: 7200,
    cam: { rpm: 4990, ve: 0.953, low: 13000, high: 5380 },
    turbo: { bar: 0.7, ic: 0.65, kitScale: 1.2, kit: { level: 0, size: 'Garrett T3 de fábrica', wastegate: 'interna', choke: 2.1, full: 0.55, onset: 0.4, eta: 0.72, turbine: 1.3, maxBar: 1.5, lag: 0.45, ic: 0.65 } },
    flow: { intake: 0.05, head: 0.04, exhaust: 0.06 },
    eff: 0.830, friction: 0.95, knockLimit: 14,
    limits: { pistons: 500, rods: 470, crank: 620, valvetrainRpm: 7600, rodsRpm: 7800, crankRpm: 8200 },
    inertia: 0.18, weight: 230, size: 4, nitroShotCv: 90, kitBars: [0.25, 0.45, 0.65],
    ref: { powerCv: 280, powerRpm: 6400, torque: 343, torqueRpm: 3200, source: 'Nissan RB25DET NEO (Skyline R34 GT-T): 280 PS a 6.400 rpm e 35 kgfm a 3.200 rpm' },
  },
  bmw_m54b30: {
    name: 'BMW M54B30 3.0 6 cil.', brand: 'BMW', from: '330i (E46)',
    layout: 'I6', cylinders: 6, bore: 84, stroke: 89.6, compression: 10.2,
    fuelSystem: 'mpfi', idle: 700, limiter: 6500,
    cam: { rpm: 5500, ve: 1.194, low: 9420, high: 2780 },
    flow: { intake: 0.05, head: 0.04, exhaust: 0.06 },
    eff: 0.793, friction: 0.92, knockLimit: 10.8,
    limits: { pistons: 420, rods: 400, crank: 520, valvetrainRpm: 7000, rodsRpm: 7400, crankRpm: 7800 },
    inertia: 0.16, weight: 170, size: 4, nitroShotCv: 80, kitBars: [0.35, 0.6, 0.85],
    ref: { powerCv: 231, powerRpm: 5900, torque: 300, torqueRpm: 3500, source: 'BMW M54B30 (330i E46): 231 PS a 5.900 rpm e 300 N·m a 3.500 rpm, taxa 10,2:1' },
  },
  toyota_2jzgte: {
    name: 'Toyota 2JZ-GTE 3.0 biturbo', brand: 'Toyota', from: 'Supra RZ (A80)',
    layout: 'I6', cylinders: 6, bore: 86, stroke: 86, compression: 8.5,
    fuelSystem: 'mpfi', idle: 700, limiter: 6800,
    cam: { rpm: 3760, ve: 0.911, low: 4690, high: 5270 },
    turbo: { bar: 0.8, ic: 0.7, kitScale: 1.25, kit: { level: 0, size: 'dois CT20 sequenciais de fábrica', wastegate: 'interna', choke: 2.2, full: 0.52, onset: 0.4, eta: 0.72, turbine: 1.25, maxBar: 1.8, lag: 0.4, ic: 0.7 } },
    flow: { intake: 0.05, head: 0.04, exhaust: 0.06 },
    eff: 0.879, friction: 0.95, knockLimit: 13.6,
    // bloco de ferro e virabrequim forjado: o motor original aguenta muito mais do que entrega
    limits: { pistons: 850, rods: 900, crank: 1200, valvetrainRpm: 7400, rodsRpm: 7800, crankRpm: 8200 },
    inertia: 0.2, weight: 260, size: 4, nitroShotCv: 120, kitBars: [0.3, 0.6, 0.9],
    ref: { powerCv: 280, powerRpm: 5600, torque: 451, torqueRpm: 3600, source: 'Toyota 2JZ-GTE (Supra RZ A80, Japão): 280 PS a 5.600 rpm e 46 kgfm a 3.600 rpm, biturbo sequencial' },
  },
  gm_250s_opala: {
    name: 'Chevrolet 250-S 4.1 6 cil.', brand: 'Chevrolet', from: 'Opala SS',
    layout: 'I6', cylinders: 6, bore: 98.4, stroke: 89.7, compression: 8.5,
    fuelSystem: 'carb', idle: 700, limiter: 5200,
    cam: { rpm: 2840, ve: 0.882, low: 2430, high: 6590 },
    flow: { intake: 0.1, head: 0.09, exhaust: 0.09 },
    eff: 0.818, friction: 1, knockLimit: 9,
    limits: { pistons: 400, rods: 380, crank: 480, valvetrainRpm: 5500, rodsRpm: 5800, crankRpm: 6200 },
    inertia: 0.3, weight: 255, size: 4, nitroShotCv: 70, kitBars: [0.3, 0.5, 0.75],
    ref: { powerCv: 146, powerRpm: 4800, torque: 290, torqueRpm: 2600, source: 'Chevrolet 250-S (Opala SS 4100): 171 cv e 32,5 kgfm brutos (SAE) a 4.800 e 2.600 rpm; números líquidos aproximados' },
  },
  gm_38_v6: {
    name: 'Chevrolet 3.8 V6', brand: 'Chevrolet', from: 'Omega CD 3.8',
    layout: 'V6', cylinders: 6, bore: 96.5, stroke: 86.4, compression: 9.4,
    fuelSystem: 'mpfi', idle: 650, limiter: 5800,
    cam: { rpm: 4690, ve: 1.032, low: 5310, high: 2700 },
    flow: { intake: 0.07, head: 0.07, exhaust: 0.07 },
    eff: 0.797, friction: 0.95, knockLimit: 9.9,
    limits: { pistons: 440, rods: 420, crank: 520, valvetrainRpm: 6100, rodsRpm: 6400, crankRpm: 6800 },
    inertia: 0.22, weight: 175, size: 3, nitroShotCv: 75, kitBars: [0.3, 0.55, 0.8],
    ref: { powerCv: 200, powerRpm: 5200, torque: 310, torqueRpm: 4000, source: 'Chevrolet Omega CD 3.8 V6 (1999): 200 cv a 5.200 rpm e 31,6 kgfm a 4.000 rpm' },
  },
  nissan_vq35de: {
    name: 'Nissan VQ35DE 3.5 V6', brand: 'Nissan', from: '350Z',
    layout: 'V6', cylinders: 6, bore: 95.5, stroke: 81.4, compression: 10.3,
    fuelSystem: 'mpfi', idle: 650, limiter: 6600,
    cam: { rpm: 5600, ve: 1.119, low: 6740, high: 3080 },
    flow: { intake: 0.05, head: 0.04, exhaust: 0.06 },
    eff: 0.858, friction: 0.92, knockLimit: 10.9,
    limits: { pistons: 520, rods: 500, crank: 640, valvetrainRpm: 7100, rodsRpm: 7400, crankRpm: 7800 },
    inertia: 0.18, weight: 165, size: 3, nitroShotCv: 90, kitBars: [0.35, 0.6, 0.85],
    ref: { powerCv: 280, powerRpm: 6200, torque: 363, torqueRpm: 4800, source: 'Nissan VQ35DE (350Z 2003): 280 PS a 6.200 rpm e 37 kgfm a 4.800 rpm' },
  },
  porsche_m64_36: {
    name: 'Porsche M64 3.6 boxer 6', brand: 'Porsche', from: '911 Carrera (993)',
    layout: 'F6', cylinders: 6, bore: 100, stroke: 76.4, compression: 11.3,
    fuelSystem: 'mpfi', idle: 800, limiter: 6700,
    cam: { rpm: 5960, ve: 1.074, low: 7150, high: 2000 },
    flow: { intake: 0.05, head: 0.04, exhaust: 0.06 },
    eff: 0.797, friction: 0.95, knockLimit: 11.8,
    limits: { pistons: 470, rods: 470, crank: 600, valvetrainRpm: 7200, rodsRpm: 7500, crankRpm: 7900 },
    inertia: 0.16, weight: 200, size: 3, nitroShotCv: 90, kitBars: [0.3, 0.55, 0.8],
    ref: { powerCv: 272, powerRpm: 6100, torque: 330, torqueRpm: 5000, source: 'Porsche M64/05 (911 Carrera 993, 1994): 272 PS a 6.100 rpm e 330 N·m a 5.000 rpm' },
  },
  gm_ls3_62: {
    name: 'Chevrolet LS3 6.2 V8', brand: 'Chevrolet', from: 'Camaro SS',
    layout: 'V8', cylinders: 8, bore: 103.25, stroke: 92, compression: 10.7,
    fuelSystem: 'mpfi', idle: 650, limiter: 6600,
    cam: { rpm: 5550, ve: 1.092, low: 6830, high: 2450 },
    flow: { intake: 0.05, head: 0.045, exhaust: 0.06 },
    eff: 0.796, friction: 0.88, knockLimit: 11.3,
    limits: { pistons: 820, rods: 800, crank: 1000, valvetrainRpm: 7000, rodsRpm: 7300, crankRpm: 7800 },
    inertia: 0.26, weight: 190, size: 4, nitroShotCv: 150, kitBars: [0.35, 0.6, 0.85],
    ref: { powerCv: 432, powerRpm: 5900, torque: 569, torqueRpm: 4600, source: 'Chevrolet LS3 6.2 (Camaro SS 2010): 426 hp a 5.900 rpm e 420 lb·ft a 4.600 rpm, taxa 10,7:1' },
  },
  mb_m156_63: {
    name: 'Mercedes-AMG M156 6.2 V8', brand: 'Mercedes-Benz', from: 'C 63 AMG',
    layout: 'V8', cylinders: 8, bore: 102.2, stroke: 94.6, compression: 11.3,
    fuelSystem: 'mpfi', idle: 650, limiter: 7200,
    cam: { rpm: 5340, ve: 1.033, low: 6110, high: 5660 },
    flow: { intake: 0.045, head: 0.035, exhaust: 0.055 },
    eff: 0.828, friction: 0.88, knockLimit: 11.9,
    limits: { pistons: 840, rods: 820, crank: 1040, valvetrainRpm: 7600, rodsRpm: 7800, crankRpm: 8200 },
    inertia: 0.26, weight: 199, size: 4, nitroShotCv: 160, kitBars: [0.35, 0.6, 0.85],
    ref: { powerCv: 457, powerRpm: 6800, torque: 600, torqueRpm: 5000, source: 'Mercedes-AMG M156 (C 63 AMG W204): 457 PS a 6.800 rpm e 600 N·m a 5.000 rpm, taxa 11,3:1' },
  },
  bmw_s65_40: {
    name: 'BMW S65 4.0 V8', brand: 'BMW', from: 'M3 (E92)',
    layout: 'V8', cylinders: 8, bore: 92, stroke: 75.2, compression: 12,
    fuelSystem: 'mpfi', idle: 700, limiter: 8400,
    cam: { rpm: 6150, ve: 1.079, low: 12630, high: 13000 },
    flow: { intake: 0.04, head: 0.035, exhaust: 0.055 },
    eff: 0.805, friction: 0.85, knockLimit: 12.5,
    limits: { pistons: 560, rods: 560, crank: 700, valvetrainRpm: 8800, rodsRpm: 9000, crankRpm: 9300 },
    inertia: 0.2, weight: 202, size: 4, nitroShotCv: 140, kitBars: [0.3, 0.55, 0.8],
    ref: { powerCv: 420, powerRpm: 8300, torque: 400, torqueRpm: 3900, source: 'BMW S65B40 (M3 E92): 420 PS a 8.300 rpm e 400 N·m a 3.900 rpm, corte a 8.400 rpm' },
  },
  audi_52_v10: {
    name: 'Audi 5.2 FSI V10', brand: 'Audi', from: 'R8 V10',
    layout: 'V10', cylinders: 10, bore: 84.5, stroke: 92.8, compression: 12.5,
    fuelSystem: 'di', idle: 800, limiter: 8700,
    cam: { rpm: 7640, ve: 1.097, low: 9180, high: 2790 },
    flow: { intake: 0.04, head: 0.035, exhaust: 0.055 },
    eff: 0.828, friction: 0.85, knockLimit: 13,
    limits: { pistons: 760, rods: 760, crank: 940, valvetrainRpm: 9000, rodsRpm: 9200, crankRpm: 9500 },
    inertia: 0.24, weight: 240, size: 5, nitroShotCv: 180, kitBars: [0.3, 0.55, 0.8],
    ref: { powerCv: 525, powerRpm: 8000, torque: 530, torqueRpm: 6500, source: 'Audi 5.2 FSI V10 (R8 V10, 2009): 525 PS a 8.000 rpm e 530 N·m a 6.500 rpm, taxa 12,5:1' },
  },
  vw_w12_60: {
    name: 'Volkswagen W12 6.0', brand: 'Volkswagen', from: 'Phaeton W12',
    layout: 'W12', cylinders: 12, bore: 84, stroke: 90.2, compression: 10.75,
    fuelSystem: 'mpfi', idle: 650, limiter: 6500,
    cam: { rpm: 5490, ve: 1.001, low: 10380, high: 3400 },
    flow: { intake: 0.05, head: 0.04, exhaust: 0.06 },
    eff: 0.844, friction: 0.9, knockLimit: 11.3,
    limits: { pistons: 800, rods: 780, crank: 980, valvetrainRpm: 7000, rodsRpm: 7300, crankRpm: 7600 },
    inertia: 0.3, weight: 245, size: 5, nitroShotCv: 170, kitBars: [0.3, 0.5, 0.75],
    ref: { powerCv: 420, powerRpm: 6000, torque: 550, torqueRpm: 3250, source: 'VW W12 6.0 (Phaeton W12, 2003): 420 PS a 6.000 rpm e 550 N·m a 3.250 rpm' },
  },
  bugatti_w16_80: {
    name: 'Bugatti W16 8.0 quadriturbo', brand: 'Bugatti', from: 'Veyron 16.4',
    layout: 'W16', cylinders: 16, bore: 86, stroke: 86, compression: 9,
    fuelSystem: 'mpfi', idle: 750, limiter: 6600,
    cam: { rpm: 3630, ve: 0.881, low: 4900, high: 6480 },
    turbo: { bar: 1.25, ic: 0.8, kitScale: 1.15, kit: { level: 0, size: 'quatro turbos de fábrica', wastegate: 'eletrônica', choke: 2.6, full: 0.42, onset: 0.42, eta: 0.74, turbine: 1.15, maxBar: 2.0, lag: 0.45, ic: 0.8 } },
    flow: { intake: 0.04, head: 0.035, exhaust: 0.05 },
    eff: 0.859, friction: 0.9, knockLimit: 16.9, ecuTorque: 1250,
    limits: { pistons: 1900, rods: 1950, crank: 2300, valvetrainRpm: 7000, rodsRpm: 7300, crankRpm: 7600 },
    inertia: 0.5, weight: 420, size: 6, nitroShotCv: 300, kitBars: [0.15, 0.3, 0.45],
    ref: { powerCv: 1001, powerRpm: 6000, torque: 1250, torqueRpm: 2400, source: 'Bugatti W16 8.0 (Veyron 16.4): 1.001 PS a 6.000 rpm e 1.250 N·m a 2.200–5.500 rpm, quatro turbos' },
  },
};

for (const [id, e] of Object.entries(SWAP_ENGINES)) e.id = id;

const BRANDS = { chevette: 'Chevrolet', saveiro: 'Volkswagen', mustang: 'Ford', civic: 'Honda', porsche: 'Porsche', mustang_rtr: 'Ford', golf_gti: 'Volkswagen', gol_g5: 'Volkswagen', astra: 'Chevrolet', escort_xr3: 'Ford', civic_type_r: 'Honda' };

/** Motor original de cada carro (o config.engine dele, com id e a pressão dos kits de turbo pensada para ele). */
function originals() {
  const out = {};
  for (const [carId, cfg] of Object.entries(VEHICLES)) {
    if (!cfg.engine?.id) continue;
    const brand = cfg.engine.brand || BRANDS[carId] || '';
    out[cfg.engine.id] = { ...cfg.engine, brand, from: cfg.engine.from || cfg.name, original: carId, kitBars: cfg.engine.kitBars || cfg.tuning?.turbo?.bar };
  }
  return out;
}

const ALL = { ...originals(), ...SWAP_ENGINES };

/** Todos os motores que podem ir em qualquer carro: os originais dos carros e os da biblioteca. */
export const ENGINE_IDS = Object.keys(ALL);

export function engineById(id) {
  return (id && ALL[id]) || null;
}

/** Id do motor original do carro (null: carro com a física antiga, sem motor modelado). */
export function originalEngineId(config) {
  return config?.engine?.id || null;
}

/** Id do motor instalado: o escolhido na oficina (se existir e não for o original) ou null (original). */
export function swapId(config, engineId) {
  return engineId && ALL[engineId] && engineId !== originalEngineId(config) ? engineId : null;
}

/**
 * Dados do chassi (não do motor) que o modelo de motor usa: arrasto, rolagem, inércia das rodas, rendimento da
 * transmissão e tempo de troca. Ficam no carro mesmo com outro motor: vêm de config.chassis ou, nos carros que
 * já tinham motor modelado, do próprio config.engine.
 */
export function chassisData(config) {
  const c = config.chassis || config.engine || {};
  return { aero: c.aero, wheelInertia: c.wheelInertia, driveline: c.driveline, shiftTime: c.shiftTime };
}

/**
 * Especificação do motor que está no carro (para EngineModel.buildEngine): o original (config.engine) ou o da
 * troca, com os dados do chassi do carro. O limitador de velocidade é da ECU original do carro: some na troca.
 */
export function engineSpecFor(config, engineId) {
  const id = swapId(config, engineId);
  if (!id) return config?.engine || null;
  const spec = { ...ALL[id], ...chassisData(config) };
  delete spec.speedLimit;
  return spec;
}

/** Peso (kg) e porte do motor original do carro (o do caminhão fica em config.chassis.engine). */
export function originalEngineInfo(config) {
  const e = config.engine || config.chassis?.engine || {};
  return { weight: e.weight ?? 150, size: e.size ?? 2, name: e.name || '' };
}
