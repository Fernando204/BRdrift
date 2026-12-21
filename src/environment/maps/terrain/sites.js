/**
 * Sítios do relevo: o terreno de um extra (boate, oficina, garagens...), de um posto ou de um túnel, que fica plano
 * na cota da entrada (TerrainField.addSite). Cada extra descreve o seu com siteRect, no referencial dele.
 */

/**
 * Retângulo [u0, u1] x [v0, v1] do referencial `toWorld(u, v) -> { x, z }` (ortonormal, qualquer orientação) como
 * sítio: centro, eixo u = (c, s), meias medidas e o ponto da entrada ({ x, z } ou [x, z]: a calçada ou o meio-fio em
 * frente; a cota do sítio é o relevo ali).
 */
export function siteRect(name, toWorld, { u0, u1, v0, v1 }, entrance) {
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2, o = { ...toWorld(um, vm) }, e = { ...toWorld(um + 1, vm) };
  const c = e.x - o.x, s = e.z - o.z, k = 1 / Math.hypot(c, s);
  return {
    name, x: o.x, z: o.z, c: c * k, s: s * k, hu: Math.abs(u1 - u0) / 2, hv: Math.abs(v1 - v0) / 2,
    entrance: Array.isArray(entrance) ? { x: entrance[0], z: entrance[1] } : { x: entrance.x, z: entrance.z },
  };
}
