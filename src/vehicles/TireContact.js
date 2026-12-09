/**
 * Altura de apoio de um pneu (círculo de raio R no plano em que ele rola, direção (ux, uz)) sobre o piso
 * do mapa. Num piso liso é a altura do piso; perto de um degrau (meio-fio, quina da calçada) o pneu se
 * apoia na quina antes de o centro chegar nela: a altura sobe (ou desce) seguindo o contorno do círculo,
 * de forma contínua. É o que deixa a subida no meio-fio progressiva, mais rápida quanto maior a velocidade.
 *
 * Custa 3 consultas ao piso num lugar plano; perto de um degrau, mais 7 (busca da quina).
 */
const STEP = 0.01;     // diferença mínima para considerar que há um degrau à frente/atrás

/**
 * Raio efetivo do contorno no sentido (ux, uz): o pneu vence o degrau no plano perpendicular à quina, então
 * chegando de viés a subida se espalha por um trecho maior (e a pancada é menor).
 * @param normalAt (x, z, out) => true e out.nx/out.nz se há um meio-fio perto (opcional)
 */
export function contourRadius(normalAt, x, z, ux, uz, R, tmp) {
  if (!normalAt || !normalAt(x, z, tmp)) return R;
  return R / Math.max(0.3, Math.abs(ux * tmp.nx + uz * tmp.nz));
}

export function contactHeight(groundAt, x, z, ux, uz, R) {
  const g0 = groundAt(x, z);
  let best = g0;
  for (let s = -1; s <= 1; s += 2) {
    const dx = ux * s, dz = uz * s;
    if (groundAt(x + dx * R, z + dz * R) <= g0 + STEP) continue;
    // o piso fica mais alto dentro do raio: procura a quina (primeiro ponto mais alto a partir do centro)
    let lo = 0, hi = R;
    for (let k = 0; k < 7; k++) {
      const m = (lo + hi) / 2;
      if (groundAt(x + dx * m, z + dz * m) > g0 + STEP) hi = m;
      else lo = m;
    }
    const d = (lo + hi) / 2, top = groundAt(x + dx * hi, z + dz * hi);
    best = Math.max(best, top - (R - Math.sqrt(Math.max(0, R * R - d * d))));
  }
  return best;
}
