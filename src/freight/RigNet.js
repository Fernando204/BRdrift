import { VARIANTS } from './CargoLayout.js';

/**
 * A carreta e a carga na rede: quatro números no fim do estado do jogador, [código, x, z, h] (x, z: pino-rei; h: rumo da
 * carreta). O código é 0 (sem carreta) ou 1 + 1000 × engatada + 100 × variante da carga (0 = vazia; 1..4 na ordem de
 * VARIANTS) + peças na carreta (0..28). Os outros jogadores desenham a carreta e a carga com isso (RemotePlayers).
 */
export const RIG_VALUES = 4;
const NAMES = Object.keys(VARIANTS);

export function encodeRig(coupled, variant, count) {
  const v = variant ? NAMES.indexOf(variant) + 1 : 0;
  return 1 + (coupled ? 1000 : 0) + Math.max(0, v) * 100 + Math.max(0, Math.min(99, count | 0));
}

export function decodeRig(code) {
  if (!(code >= 1)) return null;
  const n = Math.round(code) - 1, count = n % 100, v = Math.floor(n / 100) % 10;
  return { coupled: n >= 1000, variant: v > 0 ? NAMES[v - 1] || null : null, count: v > 0 ? count : 0 };
}
