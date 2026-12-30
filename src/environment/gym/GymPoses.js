/**
 * Movimentos dos exercícios, como dados (sem Three.js): as poses-chave do corpo e, junto delas, as das peças móveis do aparelho.
 * O corpo é assado em clipes por GymClips; o aparelho lê as mesmas chaves (`partsAt`) a cada quadro, na mesma fase do clipe:
 * a barra está sempre exatamente onde as mãos estão.
 *
 * Espaço da estação: origem no chão, frente +Z, cima +Y, esquerda do corpo +X. Medidas em metros.
 * - `enter`: do corpo em pé no ponto `stand` até a posição inicial (chaves no tempo, em segundos). Sair é o mesmo caminho ao
 *   contrário, menos na barra fixa, que tem `exit` próprio (soltar, cair e amortecer).
 * - `rep`: a repetição pela posição q: 0 = começo (barra fixa: pendurado; supino: braços estendidos), 1 = fim do curso.
 *   Ir de 0 a 1 e voltar é uma repetição. `cycle: true` (bicicleta): q dá voltas.
 *
 * Campos de uma chave (o que falta vem da anterior):
 *   hip [x,y,z] pelve · rot [inclinação à frente, giro] · back [flexão da coluna, cabeça para baixo, ombros erguidos]
 *   hl/hr [x,y,z] onde a mão segura · hlf/hrf direção dos dedos · hln/hrn para onde a palma aponta · hlp/hrp lado do cotovelo
 *   hw peso das mãos no alvo (0 = braços soltos) · hg mão fechada · hs 1 = alvo relativo à cabeça
 *   fl/fr [x,y,z] tornozelos · flt/frt [giro, ponta do pé para cima] · fw peso · kl/kr lado do joelho
 *   qualquer outro nome é peça do aparelho.
 */
const PI = Math.PI, H = PI / 2;

/** Campos simétricos: descreve o lado esquerdo e espelha o direito. */
const mx = v => [-v[0], v[1], v[2]];
function sym({ h, hf, hn, hp, f, ft, k, ...rest }) {
  const o = { ...rest };
  if (h) o.hl = h, o.hr = mx(h);
  if (hf) o.hlf = hf, o.hrf = mx(hf);
  if (hn) o.hln = hn, o.hrn = mx(hn);
  if (hp) o.hlp = hp, o.hrp = mx(hp);
  if (f) o.fl = f, o.fr = mx(f);
  if (ft) o.flt = ft, o.frt = [-ft[0], ft[1]];
  if (k) o.kl = k, o.kr = mx(k);
  return o;
}
/** Em pé, parado, no ponto (x, z), virado para yaw: a pose em que o jogador para de andar. */
const STAND_Z = -0.04, STAND_Y = 0.92, ANKLE = 0.064;
const stand = (x, z, yaw = 0) => ({
  hip: [x + Math.sin(yaw) * STAND_Z, STAND_Y, z + Math.cos(yaw) * STAND_Z], rot: [0, yaw], back: [0, 0, 0], hw: [0], fw: [0], hg: [0], hs: [0],
});
const DEFAULTS = {
  hip: [0, STAND_Y, STAND_Z], rot: [0, 0], back: [0, 0, 0], hw: [0], hg: [0], hs: [0], fw: [0],
  ...sym({ h: [0.33, 0.85, 0.05], hf: [0, -1, 0], hn: [-1, 0, 0], hp: [0.3, -0.4, -0.5], f: [0.14, ANKLE, 0.02], ft: [0.12, 0], k: [0.12, 0, 1] }),
};
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------------- receitas
const PRESS = { hf: [0, 0.5, -0.85], hn: [0, 0.85, 0.5] };            // empurrando deitado
const OVER = { hf: [0, 0.78, -0.62], hn: [0, 0.62, 0.78] };           // empurrando acima da cabeça
const HANG = { hf: [0, 1, 0], hn: [0, 0, 1] };                        // pendurado, palmas para a frente

/** Barra com as mãos nela: `w` = meia distância entre as mãos. */
const hold = (y, z, w) => ({ h: [w, y, z], bar: [y, z] });

// supino reto: banco ao longo de Z, cabeça para −Z, suporte atrás da cabeça
const SUPINO_RACK = [0.92, -0.4];
const supinoLying = { hip: [0, 0.565, 0.2], rot: [-H, 0], back: [0, 0.12, 0], f: [0.27, ANKLE, 0.7], ft: [0.3, 0], k: [0.35, 1, 0.5], fw: [1] };
const supino = {
  stand: [0, 1.05, 0],
  enter: [
    [0, sym({ ...stand(0, 1.05), bar: SUPINO_RACK })],
    [0.35, sym({ hip: [0, 0.88, 0.95], rot: [0.25, 0], f: [0.2, ANKLE, 1.0], ft: [0.15, 0], fw: [1] })],
    [1.05, sym({ hip: [0, 0.58, 0.47], rot: [0.32, 0], f: [0.2, ANKLE, 1.0], ft: [0.15, 0] })],
    [1.45, sym({ hip: [0, 0.57, 0.44], rot: [-0.05, 0], f: [0.23, ANKLE, 0.95], back: [0.1, 0, 0], hw: [0], ...PRESS, h: [0.38, 0.95, -0.35], hp: [0.7, -0.5, 0.2] })],
    [2.35, sym({ ...supinoLying, hw: [0.35] })],
    [2.85, sym({ ...PRESS, h: [0.36, ...SUPINO_RACK], hw: [1], hg: [0.2] })],
    [3.15, sym({ h: [0.36, ...SUPINO_RACK], hg: [1], bar: SUPINO_RACK })],
    [3.5, sym(hold(0.985, -0.37, 0.36))],
    [3.95, sym(hold(0.985, -0.25, 0.36))],
  ],
  rep: [0, 0.25, 0.5, 0.75, 1].map(q => [q, sym({
    ...supinoLying, ...PRESS, hw: [1], hg: [1], hp: [0.75, -0.45, 0.25], back: [-0.05 * q, 0.12, 0], ...hold(0.985 - 0.235 * q, -0.25 + 0.13 * q * q, 0.36),
  })]),
};

// rosca direta: barra num cavalete baixo à frente; cotovelos parados ao lado do corpo
const ROSCA_RACK = [0.86, 0.42];
const curl = q => {
  const a = lerp(0.3, 2.5, q), c = Math.cos(a), s = Math.sin(a), R = 0.29;
  return sym({
    hip: [0, 0.92, -0.04 - 0.012 * Math.sin(q * PI)], rot: [-0.05 * Math.sin(q * PI), 0], back: [0, 0.06, 0], fw: [1], hw: [1], hg: [1],
    hf: [0, -c, s], hn: [0, s, c], hp: [0.04, -0.3, -0.1], ...hold(1.145 - R * c, 0.07 + R * s + 0.02 * (1 - q), 0.23),
  });
};
const rosca = {
  stand: [0, 0, 0],
  enter: [
    [0, sym({ ...stand(0, 0), bar: ROSCA_RACK, hf: [0, -0.7, 0.7], hn: [0, 0.7, 0.7], h: [0.23, 0.9, 0.3], hp: [0.1, -0.3, -0.4] })],
    [0.45, sym({ hip: [0, 0.89, -0.1], rot: [0.3, 0], back: [0.12, 0.2, 0], fw: [1], hw: [0.75], h: [0.23, 0.86, 0.36] })],
    [0.75, sym({ hip: [0, 0.88, -0.1], rot: [0.42, 0], back: [0.2, 0.2, 0], h: [0.23, ...ROSCA_RACK], hw: [1], hg: [0.3] })],
    [1.0, sym({ h: [0.23, ...ROSCA_RACK], bar: ROSCA_RACK, hg: [1] })],
    [1.3, sym({ hip: [0, 0.905, -0.08], rot: [0.2, 0], back: [0.06, 0.12, 0], ...hold(0.92, 0.37, 0.23) })],
    [1.85, curl(0)],
  ],
  rep: [0, 0.2, 0.4, 0.6, 0.8, 1].map(q => [q, curl(q)]),
};

// desenvolvimento de ombros sentado, na barra guiada: estacionada em cima, com os braços estendidos
const OMBROS_TOP = 1.465, OMBROS_Z = 0.12;
const ombrosSeat = { hip: [0, 0.57, -0.1], rot: [-0.08, 0], f: [0.24, ANKLE, 0.36], ft: [0.25, 0], fw: [1], k: [0.3, 0.2, 1] };
const ombros = {
  stand: [0, 0.72, 0],
  enter: [
    [0, sym({ ...stand(0, 0.72), bar: [OMBROS_TOP, OMBROS_Z], ...OVER, h: [0.33, 1.3, 0.3], hp: [0.7, -0.5, 0.1] })],
    [0.4, sym({ hip: [0, 0.84, 0.5], rot: [0.45, 0], back: [0.2, 0.1, 0], f: [0.2, ANKLE, 0.62], ft: [0.15, 0], fw: [1] })],
    [1.05, sym({ hip: [0, 0.6, 0.0], rot: [0.5, 0], back: [0.15, 0, 0], f: [0.2, ANKLE, 0.62] })],
    [1.55, sym({ ...ombrosSeat, back: [0, -0.1, 0], hw: [0.15] })],
    [2.1, sym({ h: [0.33, OMBROS_TOP - 0.02, OMBROS_Z], hw: [1], hg: [0.2], back: [0, -0.25, 0.14] })],
    [2.45, sym({ ...hold(OMBROS_TOP, OMBROS_Z, 0.33), hg: [1], back: [0, -0.05, 0.16] })],
  ],
  rep: [0, 0.25, 0.5, 0.75, 1].map(q => [q, sym({
    ...ombrosSeat, ...OVER, hw: [1], hg: [1], hp: [0.75, -0.6, 0.12], back: [-0.06 * q, -0.05 - 0.1 * Math.sin(q * PI), 0.16 * (1 - q)], ...hold(OMBROS_TOP - 0.32 * q, OMBROS_Z, 0.33),
  })]),
};

// puxada na polia alta: sentado de frente para a torre, coxas sob o rolo
const PUXADA_PARK = [1.8, 0.1], PUXADA_TOP = [1.51, 0.12];
const puxadaSeat = { hip: [0, 0.585, -0.06], f: [0.2, ANKLE, 0.3], ft: [0.12, 0], fw: [1], k: [0.2, 0.3, 1] };
const puxada = {
  stand: [0, -0.72, 0],
  enter: [
    [0, sym({ ...stand(0, -0.72), bar: PUXADA_PARK, ...HANG, h: [0.4, 1.5, 0.0], hp: [0.6, -0.7, 0.2] })],
    [0.3, sym({ hip: [0, 0.91, -0.6], fl: [0.24, 0.2, -0.35], fr: [-0.18, ANKLE, -0.7], fw: [1] })],
    [0.6, sym({ hip: [0, 0.9, -0.38], fl: [0.27, ANKLE, 0.02], fr: [-0.22, 0.12, -0.5], hw: [0.1] })],
    [0.95, sym({ hip: [0, 0.91, -0.12], f: [0.27, ANKLE, 0.04], hw: [0.7], back: [0, -0.3, 0.1] })],
    [1.2, sym({ h: [0.38, ...PUXADA_PARK], hw: [1], hg: [0.3], back: [0, -0.35, 0.2] })],
    [1.4, sym({ hip: [0, 0.91, -0.1], ...hold(...PUXADA_PARK, 0.38), hg: [1] })],
    [2.15, sym({ ...puxadaSeat, rot: [0.06, 0], back: [0, -0.2, 0.2], ...hold(...PUXADA_TOP, 0.38) })],
  ],
  rep: [0, 0.25, 0.5, 0.75, 1].map(q => [q, sym({
    ...puxadaSeat, ...HANG, rot: [0.06 - 0.32 * q, 0], back: [-0.1 * q, -0.2 + 0.1 * q, 0.2 * (1 - q)], hw: [1], hg: [1], hp: [0.6, -0.8, -0.02],
    ...hold(lerp(PUXADA_TOP[0], 1.13, q), PUXADA_TOP[1], 0.38),
  })]),
};

// agachamento livre: barra nas costas; sai do suporte de costas e volta a ele
const SQUAT_RACK = [1.385, 0], SQUAT_Z = -0.4;
/** Onde a barra fica nas costas para esta pelve e inclinação. */
const onBack = (y, z, p) => [y + 0.475 * Math.cos(p) + 0.1 * Math.sin(p), z + 0.475 * Math.sin(p) - 0.1 * Math.cos(p)];
const YOKE = { hf: [0, 0.86, 0.5], hn: [0, -0.5, 0.86], hp: [0.35, -0.9, -0.25] };
const squatAt = (y, z, p, extra = {}) => ({ hip: [0, y, z], rot: [p, 0], ...hold(...onBack(y, z, p), 0.4), ...extra });
const squat = q => sym({
  ...squatAt(lerp(0.905, 0.5, q), SQUAT_Z - 0.05 - 0.27 * Math.sin(q * H), 0.06 + 0.6 * Math.sin(q * H)), ...YOKE, back: [-0.05, -0.25 * q, 0.05],
  f: [0.22, ANKLE, SQUAT_Z + 0.02], ft: [0.35, 0], k: [0.45, 0.1, 1], fw: [1], hw: [1], hg: [1],
});
const agachamento = {
  stand: [0, -0.62, 0],
  enter: [
    [0, sym({ ...stand(0, -0.62), bar: SQUAT_RACK, ...YOKE, h: [0.4, 1.3, -0.2] })],
    [0.5, sym({ hip: [0, 0.9, -0.6], rot: [0.08, 0], hw: [1], hg: [0.6], h: [0.4, ...SQUAT_RACK], fw: [1], f: [0.15, ANKLE, -0.55] })],
    [0.95, sym({ hip: [0, 0.72, -0.42], rot: [0.62, 0], back: [0.2, 0.25, 0], h: [0.4, ...SQUAT_RACK], hg: [1], fl: [0.16, 0.13, -0.25], fr: [-0.15, ANKLE, -0.5] })],
    [1.35, sym({ hip: [0, 0.76, -0.04], rot: [0.3, 0], back: [0.1, 0, 0], h: [0.4, ...SQUAT_RACK], bar: SQUAT_RACK, fl: [0.17, ANKLE, 0.04], fr: [-0.16, 0.1, -0.2] })],
    [1.65, sym({ hip: [0, 0.855, 0.05], rot: [0.12, 0], back: [0, 0, 0.05], h: [0.4, ...SQUAT_RACK], bar: SQUAT_RACK, f: [0.17, ANKLE, 0.05] })],
    [2.0, sym({ ...squatAt(0.915, 0.05, 0.05), f: [0.17, ANKLE, 0.05] })],
    [2.35, sym({ ...squatAt(0.9, -0.12, 0.06), fl: [0.18, 0.13, -0.15], fr: [-0.17, ANKLE, 0.05] })],
    [2.65, sym({ ...squatAt(0.9, -0.28, 0.06), fl: [0.22, ANKLE, SQUAT_Z + 0.02], fr: [-0.18, 0.13, -0.15] })],
    [2.95, sym({ ...squatAt(0.905, SQUAT_Z - 0.05, 0.06), f: [0.22, ANKLE, SQUAT_Z + 0.02], ft: [0.35, 0] })],
    [3.1, squat(0)],
  ],
  rep: [0, 0.2, 0.4, 0.6, 0.8, 1].map(q => [q, squat(q)]),
};

// leg press 45°: o carrinho corre no trilho empurrado pelos pés
const D45 = Math.SQRT1_2, LEG_HIP = [0, 0.43, -0.42];
const legFoot = (q, x = 0.17) => { const d = lerp(0.845, 0.5, q); return [x, LEG_HIP[1] + 0.02 + d * D45, LEG_HIP[2] + d * D45]; };
const legSled = q => [(0.845 - lerp(0.845, 0.5, q))];                  // m que o carrinho desceu
const legSeat = { hip: LEG_HIP, rot: [-0.88, 0], h: [0.31, 0.4, -0.45], hf: [0, -1, 0.1], hn: [-1, 0, 0], hp: [0.5, -0.1, -0.6], hg: [1] };
const legpress = {
  stand: [0.86, -0.3, H],
  enter: [
    [0, { ...stand(0.86, -0.3, H), sled: legSled(0.35), ...sym({ h: legSeat.h, hf: legSeat.hf, hn: legSeat.hn, hp: legSeat.hp }), fl: [0.9, ANKLE, -0.45], fr: [0.9, ANKLE, -0.15], flt: [H, 0], frt: [H, 0], kl: [1, 0, 0], kr: [1, 0, 0] }],
    [0.3, { hip: [0.72, 0.86, -0.32], rot: [0.25, H], fw: [1] }],
    [0.95, { hip: [0.2, 0.47, -0.36], rot: [0.15, H], back: [0.1, 0, 0], fl: [0.88, ANKLE, -0.45], fr: [0.86, ANKLE, -0.15], flt: [H, 0], frt: [H, 0], kl: [1, 0.4, 0], kr: [1, 0.4, 0] }],
    [1.5, { hip: [0.06, 0.45, -0.4], rot: [-0.5, H * 0.45], back: [0.2, 0, 0], fl: [0.55, 0.4, 0.25], fr: [0.3, 0.6, 0.2], flt: [0.6, 1], frt: [0.6, 1], kl: [0.5, 0.8, 0.6], kr: [0.3, 1, 0.6], hw: [0.2] }],
    [2.05, sym({ ...legSeat, back: [0.05, 0.1, 0], hw: [1], f: legFoot(0.35), ft: [0, 3 * PI / 4], k: [0.25, 1, 0.2] })],
    [2.25, sym({ sled: legSled(0.35), f: legFoot(0.35) })],
    [2.9, sym({ sled: legSled(0), f: legFoot(0) })],
  ],
  rep: [0, 0.25, 0.5, 0.75, 1].map(q => [q, sym({
    ...legSeat, back: [0.05, 0.12, 0], hw: [1], fw: [1], f: legFoot(q), ft: [0, 3 * PI / 4], k: [0.3, 1, 0.2], sled: legSled(q),
  })]),
};

// flexão de braços: corpo reto, girando na ponta dos pés
const FLEX_FEET = [0.1, 0.115, -0.8], FLEX_HANDS = { h: [0.27, 0.02, 0.5], hf: [-0.1, 0, 1], hn: [0, -1, 0], hp: [0.65, 0.35, -0.6] };
const plank = q => {
  const a = lerp(0.3, 0.085, q);                                     // ângulo do corpo com o chão
  return sym({ hip: [0, FLEX_FEET[1] + 0.885 * Math.sin(a), FLEX_FEET[2] + 0.885 * Math.cos(a)], rot: [H - a, 0], back: [0, -0.35, 0], hw: [1], fw: [1], hg: [0], ...FLEX_HANDS, f: FLEX_FEET, ft: [0, -1.25], k: [0.05, -1, 0.1] });
};
const flexao = {
  stand: [0, -0.3, 0],
  enter: [
    [0, sym({ ...stand(0, -0.3), ...FLEX_HANDS, hp: [0.5, 0, -0.6] })],
    [0.3, sym({ hip: [0, 0.84, -0.4], rot: [0.35, 0], fw: [1], f: [0.13, ANKLE, -0.26] })],
    [0.95, sym({ hip: [0, 0.42, -0.42], rot: [1.12, 0], back: [0.35, -0.2, 0], hw: [1], f: [0.13, 0.12, -0.26], ft: [0.1, -0.6], k: [0.35, 0.1, 1] })],
    [1.3, sym({ hip: [0, 0.44, -0.2], rot: [1.25, 0], back: [0.2, -0.3, 0], fl: [0.12, 0.16, -0.55], flt: [0, -1.1], fr: [-0.13, 0.12, -0.26], k: [0.15, -0.2, 1] })],
    [1.6, sym({ hip: [0, 0.42, -0.06], rot: [1.25, 0], back: [0.08, -0.35, 0], fl: FLEX_FEET, flt: [0, -1.25], fr: [-0.11, 0.18, -0.5], frt: [0, -1.1], k: [0.05, -0.6, 0.6] })],
    [2.0, plank(0)],
  ],
  rep: [0, 0.25, 0.5, 0.75, 1].map(q => [q, plank(q)]),
};

// abdominal: deitado, joelhos dobrados, pontas dos dedos ao lado da cabeça
const ABS_HANDS = { h: [0.13, 0.07, 0.0], hf: [-0.35, 0.65, -0.6], hn: [-0.9, 0.1, -0.3], hp: [0.7, 0.1, 0.12] };
const absFeet = { f: [0.15, ANKLE, 0.62], ft: [0.1, 0], k: [0.1, 1, 0.3], fw: [1] };
const situp = q => sym({
  hip: [0, 0.125, 0.12], rot: [lerp(-H, -0.42, q), 0], back: [0.12 + 0.62 * Math.sin(q * PI * 0.62), 0.22, 0], hw: [1], hs: [1], hg: [0.25], ...ABS_HANDS, ...absFeet,
});
const abdominal = {
  stand: [0, 0.6, 0],
  enter: [
    [0, sym({ ...stand(0, 0.6), ...ABS_HANDS, hs: [1] })],
    [0.35, sym({ hip: [0, 0.8, 0.42], rot: [0.4, 0], back: [0.15, 0, 0], fw: [1], f: [0.15, ANKLE, 0.62], ft: [0.1, 0] })],
    [1.15, sym({ hip: [0, 0.16, 0.14], rot: [0.12, 0], back: [0.4, 0, 0], ...absFeet })],
    [1.45, sym({ hip: [0, 0.125, 0.12], rot: [-0.35, 0], back: [0.45, 0.1, 0], hw: [0.1] })],
    [2.3, situp(0)],
  ],
  rep: [0, 0.2, 0.4, 0.6, 0.8, 1].map(q => [q, situp(q)]),
};

// bicicleta ergométrica: pés presos aos pedais, que giram com o pedivela
export const CRANK = { y: 0.34, z: 0.02, r: 0.165, x: 0.13 };
const pedal = a => [CRANK.y + CRANK.r * Math.cos(a) + 0.075, CRANK.z + CRANK.r * Math.sin(a) - 0.075];
const ride = q => {
  const a = q * 2 * PI, [ly, lz] = pedal(a), [ry, rz] = pedal(a + PI), sway = Math.sin(a);
  return {
    hip: [0.012 * sway, 1.045, -0.24], rot: [0.5, 0], back: [0.1, -0.35, 0], hw: [1], hg: [1], fw: [1],
    ...sym({ h: [0.23, 1.16, 0.4], hf: [0, -0.15, 1], hn: [0, -1, -0.15], hp: [0.35, -0.8, -0.1], k: [0.06, 0.4, 1] }),
    fl: [CRANK.x, ly, lz], fr: [-CRANK.x, ry, rz], flt: [0.05, -0.16 - 0.14 * Math.cos(a - 0.9)], frt: [-0.05, -0.16 + 0.14 * Math.cos(a - 0.9)], crank: [a],
  };
};
const bicicleta = {
  stand: [0.5, -0.28, 0],
  enter: [
    [0, { ...ride(0), ...stand(0.5, -0.28), crank: [0], fl: [0.62, ANKLE, -0.24], fr: [0.45, ANKLE, -0.26], flt: [0.1, 0], frt: [0, 0] }],
    [0.45, { hip: [0.5, 0.91, -0.28], rot: [0.2, -0.15], hw: [0.4], hg: [0.8], fw: [1] }],
    [0.8, { hip: [0.42, 0.95, -0.3], rot: [0.36, -0.1], hw: [0.65], fr: [0.3, 0.5, -0.85], frt: [0.3, -0.7], kr: [-0.3, 0, 0.6] }],
    [1.15, { hip: [0.24, 1.06, -0.28], rot: [0.48, 0], hw: [0.8], fl: [0.5, 0.075, -0.2], fr: [-0.3, 0.72, -0.62], frt: [0, -0.7], kr: [-0.8, 0.2, 0.5] }],
    [1.6, { hip: [0.04, 1.06, -0.25], rot: [0.5, 0], hw: [1], fl: [0.36, 0.3, -0.05], flt: [0.05, -0.3], fr: ride(0).fr, frt: ride(0).frt, kr: ride(0).kr, hg: [1] }],
    [2.1, ride(0)],
  ],
  rep: Array.from({ length: 17 }, (_, i) => [i / 16, ride(i / 16)]),
  cycle: true,
};

// barra fixa: pegada pronada, da suspensão completa ao queixo acima da barra
export const BAR_Y = 2.35;
const GRIP_W = 0.31;
const pullLegs = (y, z, bend = 0) => ({ fl: [0.09, y - 0.8 + bend, z - 0.24 - bend * 0.5], fr: [-0.06, y - 0.83 + bend, z - 0.17 - bend * 0.5], flt: [0, -0.75], frt: [0, -0.75], kl: [0.12, 0, 1], kr: [-0.12, 0, 1], fw: [1] });
/** Inclinação da mão sobre a barra ao longo da subida (0 = pendurada, 1 = por cima). */
const overBar = q => { const a = 1.05 * q * q; return { hf: [0, Math.cos(a), Math.sin(a)], hn: [0, -Math.sin(a), Math.cos(a)] }; };
const PULL = [                       // q, altura da pelve, z da pelve, inclinação, cabeça, ombros
  [0, 1.33, -0.07, 0.02, -0.12, 0.3],
  [0.12, 1.375, -0.09, -0.02, -0.3, 0.14],
  [0.35, 1.49, -0.13, -0.17, -0.38, 0.05],
  [0.6, 1.625, -0.165, -0.26, -0.3, 0],
  [0.8, 1.735, -0.17, -0.24, -0.12, 0],
  [1, 1.835, -0.155, -0.17, 0.02, 0.03],
];
const pullup = ([q, y, z, p, neck, clav]) => ({
  ...sym({ hip: [0, y, z], rot: [p, 0], back: [-0.1 * Math.sin(q * PI), neck, clav], hw: [1], hg: [1], h: [GRIP_W, BAR_Y, 0], hp: [0.5, -0.9, -0.05], ...overBar(q) }),
  ...pullLegs(y, z, 0.05 * Math.sin(q * PI)),
});
const barra = {
  stand: [0, -0.06, 0],
  enter: [
    [0, sym({ ...stand(0, -0.06), ...HANG, h: [GRIP_W, 1.75, 0.12], hp: [0.5, -0.6, 0.3] })],
    [0.4, sym({ hip: [0, 0.91, -0.09], back: [0, -0.45, 0.1], hw: [0.35], fw: [1], f: [0.14, ANKLE, -0.05] })],                // olha para a barra e ergue os braços
    [0.72, sym({ hip: [0, 0.76, -0.14], rot: [0.16, 0], back: [0.05, -0.5, 0.1], hw: [0.85], h: [GRIP_W, 1.72, 0.06] })],     // agacha
    [0.92, sym({ hip: [0, 1.02, -0.08], rot: [0.02, 0], back: [-0.03, -0.5, 0.25], hw: [1], h: [GRIP_W, 2.08, 0.02], f: [0.12, 0.13, -0.08], ft: [0, -0.7] })],   // impulso
    [1.12, { ...sym({ hip: [0, 1.36, -0.07], back: [0, -0.35, 0.28], h: [GRIP_W, BAR_Y, 0], hg: [0.5] }), ...pullLegs(1.38, -0.07) }],
    [1.22, sym({ hip: [0, 1.365, -0.06], hg: [1] })],
    [1.5, { ...sym({ hip: [0, 1.325, 0.0], rot: [-0.09, 0], back: [0, -0.15, 0.3] }), ...pullLegs(1.34, 0.12) }],               // o corpo assenta na suspensão, com um leve balanço
    [1.85, { ...sym({ hip: [0, 1.33, -0.1], rot: [0.05, 0] }), ...pullLegs(1.33, -0.15) }],
    [2.15, pullup(PULL[0])],
  ],
  rep: PULL.map(k => [k[0], pullup(k)]),
  exit: [
    [0, pullup(PULL[0])],
    [0.14, sym({ hip: [0, 1.32, -0.07], hg: [0.1], h: [GRIP_W + 0.01, BAR_Y - 0.01, -0.02] })],                                  // abre as mãos
    [0.28, sym({ hip: [0, 1.2, -0.07], hw: [0.8], h: [0.36, 2.02, 0.08], back: [0, 0.25, 0.1], f: [0.13, 0.4, -0.08], ft: [0.1, -0.5] })],
    [0.42, sym({ hip: [0, 0.98, -0.07], hw: [0.4], h: [0.42, 1.55, 0.2], back: [0, 0.3, 0], f: [0.15, 0.12, -0.05], ft: [0.1, -0.25] })],
    [0.6, sym({ hip: [0, 0.73, -0.13], rot: [0.28, 0], back: [0.12, 0.1, 0], hw: [0.1], f: [0.16, ANKLE, -0.05], ft: [0.12, 0] })],   // amortece
    [1.0, sym({ hip: [0, 0.9, -0.1], rot: [0.03, 0], back: [0, 0, 0], hw: [0], fw: [1] })],
    [1.25, { ...stand(0, -0.06) }],
  ],
};

// paralelas: apoio com os braços estendidos, desce até o cotovelo dobrar 90° e sobe
export const DIP_Y = 1.28, DIP_X = 0.3;
const DIP_HANDS = { h: [DIP_X, DIP_Y, 0.02], hf: [0.7, -0.7, 0.12], hn: [-0.7, -0.7, 0] };
const dip = q => {
  const y = lerp(1.38, 1.16, q), z = -0.05 - 0.05 * q;
  return {
    ...sym({ hip: [0, y, z], rot: [0.1 + 0.36 * q, 0], back: [0.05, 0.1 - 0.15 * q, -0.06 * (1 - q)], hw: [1], hg: [1], ...DIP_HANDS, hp: [0.18, 0.1, -1] }),
    fl: [0.09, y - 0.66, z - 0.42], fr: [-0.06, y - 0.7, z - 0.36], flt: [0, -0.9], frt: [0, -0.9], kl: [0.1, -0.3, 1], kr: [-0.1, -0.3, 1], fw: [1],
  };
};
const paralelas = {
  stand: [0, 0, 0],
  enter: [
    [0, sym({ ...stand(0, 0), ...DIP_HANDS, hp: [0.18, 0.1, -1] })],
    [0.45, sym({ hip: [0, 0.91, -0.05], hw: [1], hg: [0.4], fw: [1], f: [0.13, ANKLE, 0.0], back: [0, 0.2, 0.1] })],
    [0.75, sym({ hip: [0, 0.8, -0.09], rot: [0.1, 0], hg: [1], back: [0.05, 0.1, 0.25] })],
    [0.95, sym({ hip: [0, 1.02, -0.07], rot: [0.16, 0], f: [0.12, 0.14, -0.05], ft: [0, -0.7] })],
    [1.3, { ...dip(0.12), hg: [1] }],
    [1.6, dip(0)],
  ],
  rep: [0, 0.25, 0.5, 0.75, 1].map(q => [q, dip(q)]),
};

export const MOVES = { supino, rosca, ombros, puxada, agachamento, legpress, flexao, abdominal, bicicleta, barra, paralelas };
// a entrada acaba exatamente na pose em que a repetição começa (senão os cotovelos dão um tranco na troca)
for (const m of Object.values(MOVES)) { const last = m.enter[m.enter.length - 1]; last[1] = { ...last[1], ...m.rep[0][1] }; }

// ---------------------------------------------------------------------- curvas
/**
 * Uma curva por campo, por interpolação cúbica monótona (PCHIP): passa pelas chaves sem parar em cada uma e nunca passa do
 * ponto. O mesmo cálculo serve ao corpo e às peças, então mão e barra coincidem em todo instante.
 */
class Curves {
  constructor(keys) {
    const T = keys.map(k => k[0]), full = [];
    let last = DEFAULTS;
    for (const [, spec] of keys) full.push(last = { ...last, ...spec });
    // uma peça que só aparece depois vale desde o começo
    for (let i = full.length - 2; i >= 0; i--) full[i] = { ...full[i + 1], ...full[i] };
    this.T = T;
    this.duration = T[T.length - 1];
    this.fields = {};
    for (const name of Object.keys(full[0])) {
      const n = full[0][name].length;
      this.fields[name] = Array.from({ length: n }, (_, c) => track(T, full.map(k => k[name][c])));
    }
  }

  /** Valores de um campo no instante t. */
  read(name, t, out = []) {
    const f = this.fields[name];
    for (let c = 0; c < f.length; c++) out[c] = sample(this.T, f[c], t);
    return out;
  }

  at(t, names = Object.keys(this.fields)) {
    const out = {};
    for (const n of names) out[n] = this.read(n, t);
    return out;
  }
}

function track(T, V) {
  const n = T.length, d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((V[i + 1] - V[i]) / (T[i + 1] - T[i]));
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) continue;
    const h0 = T[i] - T[i - 1], h1 = T[i + 1] - T[i], w0 = 2 * h1 + h0, w1 = h1 + 2 * h0;
    m[i] = (w0 + w1) / (w0 / d[i - 1] + w1 / d[i]);
  }
  return { V, m };
}

function sample(T, { V, m }, t) {
  const n = T.length;
  if (t <= T[0]) return V[0];
  if (t >= T[n - 1]) return V[n - 1];
  let i = 0;
  while (t > T[i + 1]) i++;
  const h = T[i + 1] - T[i], s = (t - T[i]) / h, s2 = s * s, s3 = s2 * s;
  return V[i] * (2 * s3 - 3 * s2 + 1) + m[i] * h * (s3 - 2 * s2 + s) + V[i + 1] * (3 * s2 - 2 * s3) + m[i + 1] * h * (s3 - s2);
}

const cache = new Map();
/** Curvas de uma etapa (`enter`, `rep` ou `exit`) de um exercício. */
export function curves(id, stage) {
  const key = id + '.' + stage;
  if (!cache.has(key)) cache.set(key, MOVES[id]?.[stage] ? new Curves(MOVES[id][stage]) : null);
  return cache.get(key);
}

const BODY = new Set(Object.keys(DEFAULTS));
/** Nomes das peças móveis do exercício. */
export const partNames = id => Object.keys(curves(id, 'rep').fields).filter(n => !BODY.has(n));
/** Posição das peças móveis em t (s em enter/exit; q em rep). */
export const partsAt = (id, stage, t) => curves(id, stage).at(t, partNames(id));
