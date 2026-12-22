/**
 * Acabamentos metálicos da pintura (carroceria, peças e rodas). Cada um é uma cor reservada da paleta: o que se guarda na conta,
 * viaja na rede e aparece na lista de peças continua sendo só a cor, e quem pinta reconhece o acabamento por ela.
 */
export const FINISHES = Object.freeze([
  { hex: '#b7bcc3', name: 'Prateado', metalness: 0.88, roughness: 0.3, swatch: 'linear-gradient(135deg,#8d9299,#e6e9ec 45%,#a3a8ae 60%,#cfd3d7)' },
  { hex: '#e8ebee', name: 'Cromado', metalness: 1, roughness: 0.04, swatch: 'linear-gradient(160deg,#fff 8%,#6f7780 46%,#22272d 52%,#dfe4e8 62%,#8c949c)' },
  { hex: '#d9a23a', name: 'Dourado', metalness: 1, roughness: 0.17, swatch: 'linear-gradient(135deg,#8a5a12,#ffe08a 45%,#b8801f 60%,#f0c457)' },
]);
const byHex = new Map(FINISHES.map(f => [f.hex, f]));

export const finishOf = hex => byHex.get(String(hex).toLowerCase()) || null;
/** Fundo CSS de uma amostra de cor. */
export const swatchOf = hex => finishOf(hex)?.swatch || hex;
export const colorName = hex => finishOf(hex)?.name || hex;

/** Pinta um material com a cor (e o acabamento dela); outra cor devolve o brilho que o material tinha. */
export function paintMaterial(m, hex) {
  m.color.set(hex);
  const finish = finishOf(hex);
  if (m.color.setFinish) return void m.color.setFinish(finish);   // pintura por máscara na textura (PaintMask.js)
  if (m.metalness === undefined) return;
  const base = m.userData.stockFinish ||= { metalness: m.metalness, roughness: m.roughness };
  m.metalness = finish ? finish.metalness : base.metalness;
  m.roughness = finish ? finish.roughness : base.roughness;
}
