/**
 * Rotação das duas rodas de um eixo num passo, com o diferencial entre elas.
 *
 *   I·dω/dt = T_semieixo − R·F_x(ω) − T_freio          (cada roda)
 *   T_esq + T_dir = T_entrada − I_motor·dω_coroa/dt    (coroa: média das duas rodas)
 *
 * O diferencial aberto divide o torque ao meio: a roda leve (de dentro da curva) patina e a outra recebe só o que ela
 * aguenta. O blocante passa até `lock` N·m da roda que gira mais para a que gira menos (discos com pré-carga e parte
 * do torque de entrada); se isso basta para igualar as duas, elas giram juntas. Bloqueado é o mesmo com lock infinito:
 * em curva as rodas têm de escorregar, e o carro resiste a girar.
 *
 * A força do pneu varia muito rápido com ω, então o passo é implícito (F_x linearizada em ω): estável com qualquer
 * passo de tempo do jogo e sem subpassos de microssegundos. Solução fechada, sem iterar e sem alocar.
 */
export const axle = { d0: 0, d1: 0, transfer: 0 };

/**
 * @param b0,b1  torque líquido em cada roda sem o do motor (−R·F_x − freio), N·m
 * @param k0,k1  inércia da roda ÷ dt + derivada de R·F_x (e do freio) em ω
 * @param input  torque na coroa (N·m, já com as relações)
 * @param c      (inércia do motor na coroa ÷ dt + amortecimento do corte de giro) ÷ 2
 * @param slip   ω da roda 0 − ω da roda 1 antes do passo
 * @param lock   diferença de torque máxima que o blocante transfere (N·m por roda)
 * Resultado em axle: variação de ω de cada roda e o torque transferido da 0 para a 1.
 */
export function solveAxle(b0, b1, k0, k1, input, c, slip, lock) {
  const i0 = 1 / k0, i1 = 1 / k1;
  const den = 1 / (1 + 0.5 * c * (i0 + i1));
  // com torque t passando da roda 0 para a 1: Δω0 = (S/2 − t + b0)/k0, Δω1 = (S/2 + t + b1)/k1, S = entrada − c·(Δω0 + Δω1)
  const s0 = (input - c * (b0 * i0 + b1 * i1)) * den, st = -c * (i1 - i0) * den;
  const base = slip + (s0 / 2 + b0) * i0 - (s0 / 2 + b1) * i1;       // diferença de giro no fim do passo com t = 0
  const gain = (st / 2 - 1) * i0 - (st / 2 + 1) * i1;                // quanto ela muda por N·m transferido (< 0)
  let t = -base / gain;
  if (t > lock) t = lock;
  else if (t < -lock) t = -lock;
  const half = (s0 + st * t) / 2;
  axle.d0 = (half - t + b0) * i0;
  axle.d1 = (half + t + b1) * i1;
  axle.transfer = t;
  return axle;
}
