/**
 * Ilhas elevadas da rodovia (ilhas das rotatórias, separadores triangulares, ilha do farol no retorno, anéis do posto):
 * são como as calçadas da cidade, não paredes. O meio-fio tem 15 cm (as calçadas da cidade têm de 12 a 18 cm): o carro
 * sobe e desce pela física das rodas (PhysicsSystem e a suspensão, pela altura do piso e pela normal do meio-fio), e a
 * pessoa a pé anda por cima. Só o que está de verdade em cima delas é sólido: postes, placas, o farol, os amortecedores.
 */
export const ROAD_Y = 0.04;                    // asfalto (como nas cidades)
export const CURB_H = 0.15;                    // altura do meio-fio acima do asfalto
export const ISLAND_TOP = ROAD_Y + CURB_H;     // topo do meio-fio e piso da ilha
export const CURB_REACH = 1.2;                 // até onde a normal do meio-fio vale (m), como na cidade

/** (x, z) dentro do triângulo w = [{x, z} × 3] (qualquer sentido)? */
export function inTriangle(x, z, w) {
  const d0 = cross(w[0], w[1], x, z), d1 = cross(w[1], w[2], x, z), d2 = cross(w[2], w[0], x, z);
  return (d0 >= 0 && d1 >= 0 && d2 >= 0) || (d0 <= 0 && d1 <= 0 && d2 <= 0);
}
const cross = (a, b, x, z) => (b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x);

/** Distância de (x, z) ao segmento a–b; out: { d, x, z } (ponto mais perto). */
export function segPoint(x, z, ax, az, bx, bz, out) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
  out.x = ax + dx * t, out.z = az + dz * t;
  out.d = Math.hypot(x - out.x, z - out.z);
  return out;
}

const _p = { d: 0, x: 0, z: 0 };

/**
 * Normal do meio-fio de um triângulo (perpendicular à borda mais perto), se o ponto está a até `reach` dela.
 * Para a física só importa a direção (o pneu vence o degrau no plano perpendicular à quina).
 */
export function triangleCurbNormal(x, z, w, reach, out) {
  let best = reach, found = false;
  for (let k = 0; k < 3; k++) {
    const a = w[k], b = w[(k + 1) % 3];
    segPoint(x, z, a.x, a.z, b.x, b.z, _p);
    if (_p.d >= best) continue;
    const ex = b.x - a.x, ez = b.z - a.z, l = Math.hypot(ex, ez) || 1;
    best = _p.d, found = true, out.nx = -ez / l, out.nz = ex / l;
  }
  return found;
}

/** Normal do meio-fio de uma ilha redonda (radial), se o ponto está a até `reach` da borda. */
export function circleCurbNormal(x, z, cx, cz, r, reach, out) {
  const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
  if (Math.abs(d - r) > reach || d < 1e-3) return false;
  out.nx = dx / d, out.nz = dz / d;
  return true;
}

/**
 * Obstáculo fino de verdade (poste, placa, amortecedor): a cápsula do segmento a–b com raio `rad`. Empurra o corpo
 * para fora como as muretas: extent(ângulo entre o corpo e a "parede") é a meia largura do corpo naquela direção.
 * pushDir(body, nx, nz, profundidade).
 */
export function pushCapsule(body, ax, az, bx, bz, rad, extent, pushDir) {
  segPoint(body.x, body.z, ax, az, bx, bz, _p);
  if (_p.d > rad + 3) return;
  let nx, nz;
  if (_p.d > 1e-4) nx = (body.x - _p.x) / _p.d, nz = (body.z - _p.z) / _p.d;
  else { const l = Math.hypot(bx - ax, bz - az); nx = l > 1e-4 ? -(bz - az) / l : 1, nz = l > 1e-4 ? (bx - ax) / l : 0; }
  const ext = body.h === undefined ? extent(0) : extent(body.h - Math.atan2(nz, -nx));
  if (_p.d < rad + ext) pushDir(body, nx, nz, rad + ext - _p.d);
}

/**
 * Face do meio-fio em volta de uma ilha redonda (faixa vertical de y0 a y1, virada para fora), num Buf (vert/i).
 */
export function curbBand(B, cx, cz, r, y0, y1, n = 64) {
  const i0 = B.count;
  for (let k = 0; k <= n; k++) {
    const t = k / n * Math.PI * 2, x = cx + Math.sin(t) * r, z = cz + Math.cos(t) * r, u = t * r / 2;
    B.vert(x, y0, z, u, 0), B.vert(x, y1, z, u, 0.15);
  }
  for (let k = 0; k < n; k++) {
    const a = i0 + k * 2, b = a + 2;
    B.i.push(a, b, b + 1, a, b + 1, a + 1);
  }
}
