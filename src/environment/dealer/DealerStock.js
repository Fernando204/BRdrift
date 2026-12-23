import { VEHICLES } from '../../vehicles/vehicles.config.js';
import { mulberry32 } from '../club/ClubLayout.js';
import { DEALER_SPOTS, DEALER_FIXED_SPOTS } from './DealerLayout.js';

/** Pesos da vitrine offline (os do servidor ficam em catalog.json): só para a loja não ficar vazia sem conta. */
const OFFLINE_WEIGHTS = { gol_g5: 30, chevette: 26, saveiro: 24, astra: 14, civic: 11, escort_xr3: 11, golf_gti: 9, mustang: 3, porsche: 2.5, mustang_rtr: 2, civic_type_r: 2 };
/** Carros sempre à venda (iguais ao dealer.permanent do servidor), nas vagas fixas depois das sorteadas. */
const OFFLINE_FIXED = ['actros'];

/** Vitrine de enfeite do modo offline (sem servidor não há compra): sorteada pelo dia, com as cores do jogo. */
export function offlineStock(day) {
  const rand = mulberry32((day * 2654435761) >>> 0), ids = Object.keys(OFFLINE_WEIGHTS).filter(id => VEHICLES[id]);
  const total = ids.reduce((s, id) => s + OFFLINE_WEIGHTS[id], 0), out = [];
  for (let slot = 0; slot < DEALER_SPOTS.length; slot++) {
    let x = rand() * total, carId = ids[ids.length - 1];
    for (const id of ids) if ((x -= OFFLINE_WEIGHTS[id]) < 0) { carId = id; break; }
    const colors = VEHICLES[carId].colors, color = colors[Math.floor(rand() * colors.length)];
    const look = { carId, colors: Object.fromEntries((VEHICLES[carId].customizableParts || []).map(p => [p.objectName || p, color])), lowering: 0, kit: [], wheels: null, neonEnabled: false };
    out.push({ slot, carId, name: VEHICLES[carId].name, color, rarity: '', rarityName: '', tuned: false, mods: [], price: 0, look });
  }
  OFFLINE_FIXED.slice(0, DEALER_FIXED_SPOTS.length).forEach((carId, i) => {
    if (!VEHICLES[carId]) return;
    const color = VEHICLES[carId].colors[0];
    out.push({ slot: DEALER_SPOTS.length + i, carId, name: VEHICLES[carId].name, color, rarity: 'fixo', rarityName: 'Sempre à venda', tuned: false, mods: [], price: 0, look: { carId, colors: {}, lowering: 0, kit: [], wheels: null, neonEnabled: false } });
  });
  return out;
}
