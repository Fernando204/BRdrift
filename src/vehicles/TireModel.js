/**
 * Pneu com escorregamento combinado (Magic Formula simplificada), uma roda por vez.
 *
 * A força nasce da diferença entre o que a roda faz e o que o chão passa embaixo dela:
 *   κ = (ω·R − v_x) / |v_x|     escorregamento longitudinal (a roda gira mais que o carro anda, ou menos na freada)
 *   tan α = v_y / |v_x|         deriva: a roda aponta para um lado e anda para outro
 * Os dois são medidos em "picos" (1 = onde o pneu rende o máximo) e somados como vetor, ρ = √(κ² + α²). A força
 * total segue uma curva só, D(ρ) = sen(C·atan(B·ρ)): sobe quase reta, chega a 1 em ρ = 1 e cai aos poucos até o
 * atrito de deslizamento (SLIDE). Por isso uma roda que patina perde força de lado, a perda é progressiva e o pneu
 * nunca entrega aceleração e curva máximas ao mesmo tempo.
 *
 * Passado o pico, a força vira atrito de borracha deslizando: a direção dela passa a ser a contrária à da velocidade
 * com que o pneu escorrega no chão (roda travada, borrachão, carro atravessado).
 *
 * Sem alocação: o resultado fica em `tire` (fx, fy, dfx = dF_x/dω, rho).
 */
export const KAPPA_PEAK = 0.11;       // κ em que o pneu original rende o máximo
export const ALPHA_PEAK = 0.17;       // tan α no pico (~9,6°)
export const MU_LONG = 1.3;           // aderência longitudinal ÷ lateral
export const SLIDE = 0.78;            // atrito deslizando ÷ pico, no pneu original
export const LOAD_SENS = 0.1;         // a aderência cai 10% com o dobro da carga
/** m/s: abaixo disso o escorregamento é medido contra esta velocidade (parado, κ e α não têm sentido). */
export const SLIP_FLOOR = 3.5;

/** Curva do pneu a partir do atrito de deslizamento: C e B que dão pico 1 em ρ = 1 e `slide` no infinito. */
export function tireCurve(slide = SLIDE) {
  const C = 2 - Math.asin(slide) * 2 / Math.PI;
  return { C, B: Math.tan(Math.PI / (2 * C)) };
}

/** Fração da força máxima em ρ (escorregamento em picos). */
export const tireShape = (curve, rho) => Math.sin(curve.C * Math.atan(curve.B * rho));

/** A aderência por newton diminui com a carga (e cresce um pouco na roda aliviada). */
export function loadFactor(load, rated) {
  const f = 1 - LOAD_SENS * (load / rated - 1);
  return f < 0.75 ? 0.75 : f > 1.08 ? 1.08 : f;
}

export const tire = { fx: 0, fy: 0, dfx: 0, rho: 0 };

/**
 * @param omegaR velocidade da banda de rodagem (ω·R, m/s)
 * @param vx     velocidade do contato no sentido em que a roda aponta (m/s)
 * @param tanA   deriva da roda (já com o atraso de relaxação)
 * @param den    |v_x| com o piso SLIP_FLOOR
 * @param muN    aderência × carga (N): a força lateral máxima
 * @param stiff  rigidez do composto (o pico vem antes no pneu mais rígido)
 * @param R      raio (m), para a derivada em ω
 */
export function tireForce(omegaR, vx, tanA, den, muN, stiff, curve, R) {
  const kPeak = KAPPA_PEAK / stiff, aPeak = ALPHA_PEAK / stiff;
  const kappa = (omegaR - vx) / den, sy = tanA / aPeak;
  let sx = kappa / kPeak;
  const rho = Math.sqrt(sx * sx + sy * sy);
  tire.rho = rho;
  const grip = MU_LONG * muN;
  if (rho < 1e-6) {
    tire.fx = tire.fy = 0;
    tire.dfx = grip * curve.C * curve.B / (kPeak * den) * R;
    return tire;
  }
  const D = Math.sin(curve.C * Math.atan(curve.B * rho));
  // deslizando: a força vira contra a velocidade de escorregamento (κ e tan α na mesma escala)
  let sxd = sx;
  if (rho > 1) sxd *= 1 - (1 - KAPPA_PEAK / ALPHA_PEAK) * Math.min(1, (rho - 1) / 4);
  const inv = 1 / Math.sqrt(sxd * sxd + sy * sy || 1e-12), nx = sxd * inv, ny = sy * inv;
  tire.fx = grip * D * nx;
  tire.fy = -muN * D * ny;
  // inclinação para o passo implícito da roda; depois do pico ela é negativa e conta como zero (passo explícito)
  const slope = rho < 1 ? curve.C * Math.sqrt(1 - D * D) * curve.B / (1 + curve.B * curve.B * rho * rho) : 0;
  tire.dfx = grip * (slope * nx * nx + D / rho * ny * ny) / (kPeak * den) * R;
  return tire;
}
