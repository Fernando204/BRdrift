import { LEGEND_COATS, PEARL_COAT } from './CityLight.js';
import TRAIL from '../drift/trail.json' with { type: 'json' };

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

/**
 * Tipos de pintura da carroceria. O tipo vai junto com a cor ("#b01522:fosca"; sem nada, normal), então a conta, a rede e a
 * concessionária o guardam como parte dela. As cores de FINISHES já são um acabamento e não têm tipo. Os ids valem também no
 * servidor (GarageService.PAINT). clearcoat da fosca: zero na prática, sem trocar de shader (e sem separar as malhas fundidas).
 */
export const PAINT_TYPES = Object.freeze([
  { id: 'normal', name: 'Normal' },
  { id: 'brilhante', name: 'Brilhante', surface: { metalness: 0.28, roughness: 0.12, clearcoat: 1 } },
  { id: 'fosca', name: 'Fosca', surface: { metalness: 0, roughness: 0.82, clearcoat: 0.001 } },
  { id: 'metalica', name: 'Metálica', surface: { metalness: 0.72, roughness: 0.4, clearcoat: 1 } },
  { id: 'perolizada', name: 'Perolizada', surface: { metalness: 0.3, roughness: 0.36, clearcoat: PEARL_COAT } },
]);
/** Skins lendárias da trilha do Guru do Drift: tipos reservados ("lenda-*"), que não se compram (o servidor recusa pintar com eles). */
const LEGENDS = [
  { id: 'lenda-fenix', name: 'Fênix Holográfica', surface: { metalness: 0.55, roughness: 0.24, clearcoat: LEGEND_COATS.fenix } },
  { id: 'lenda-aurora', name: 'Cromo Aurora', surface: { metalness: 1, roughness: 0.07, clearcoat: LEGEND_COATS.aurora } },
  { id: 'lenda-nebulosa', name: 'Nebulosa', surface: { metalness: 0.1, roughness: 0.3, clearcoat: LEGEND_COATS.nebulosa } },
  { id: 'lenda-kintsugi', name: 'Samurai Kintsugi', surface: { metalness: 0.05, roughness: 0.3, clearcoat: LEGEND_COATS.kintsugi } },
];
const byType = new Map([...PAINT_TYPES, ...LEGENDS].map(t => [t.id, t]));
/** Pintura ("#cor:lenda-...") de uma skin pelo id, ou null. */
export const legendPaint = skin => TRAIL.skins.find(s => s.id === skin)?.paint || null;
const SHEEN = {   // brilho da amostra de cada tipo, por cima da cor
  brilhante: 'radial-gradient(circle at 32% 28%,#fff 0 10%,rgba(255,255,255,.35) 18%,transparent 42%)',
  perolizada: 'linear-gradient(135deg,rgba(255,120,220,.45),rgba(255,255,255,.55) 40%,rgba(90,220,255,.45) 75%,rgba(120,90,255,.4))',
  metalica: 'linear-gradient(135deg,rgba(0,0,0,.45),rgba(255,255,255,.5) 45%,rgba(0,0,0,.1) 62%,rgba(0,0,0,.4))',
};

export const hexOf = paint => String(paint).split(':')[0];
export const typeOf = paint => byType.get(String(paint).split(':')[1]) || PAINT_TYPES[0];
export const finishOf = paint => byHex.get(hexOf(paint).toLowerCase()) || null;
/** A cor com o tipo de pintura (id de PAINT_TYPES); prateado, cromado e dourado ficam como são. */
export const withType = (paint, type) => (type && type !== 'normal' && PAINT_TYPES.some(t => t.id === type) && !finishOf(paint) ? `${hexOf(paint)}:${type}` : hexOf(paint));
/** Fundo CSS de uma amostra de cor. */
export const swatchOf = paint => finishOf(paint)?.swatch || (SHEEN[typeOf(paint).id] ? `${SHEEN[typeOf(paint).id]},${hexOf(paint)}` : hexOf(paint));
export const colorName = paint => finishOf(paint)?.name || (typeOf(paint).surface ? `${hexOf(paint)} (${typeOf(paint).name.toLowerCase()})` : hexOf(paint));

const painted = new WeakMap();   // material -> última pintura
/** Tipo da pintura que está no material. */
export const typeOn = m => typeOf(painted.get(m)).id;

/** Pinta um material com a cor (e o acabamento ou tipo dela); a pintura normal devolve o brilho que o material tinha. */
export function paintMaterial(m, paint) {
  m.color.set(hexOf(paint));
  painted.set(m, paint);
  const surface = finishOf(paint) || typeOf(paint).surface;
  if (m.color.setFinish) return void m.color.setFinish(surface);   // pintura por máscara na textura (PaintMask.js)
  if (m.metalness === undefined) return;
  const base = m.userData.stockFinish ||= { metalness: m.metalness, roughness: m.roughness, clearcoat: m.clearcoat };
  m.metalness = surface ? surface.metalness : base.metalness;
  m.roughness = surface ? surface.roughness : base.roughness;
  if (base.clearcoat !== undefined) m.clearcoat = surface?.clearcoat ?? base.clearcoat;
}
