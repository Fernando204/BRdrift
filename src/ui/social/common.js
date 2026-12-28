import { vehicleConfig } from '../../vehicles/registry.js';
import { swatchOf } from '../../vehicles/Finishes.js';
import { skinById } from '../../drift/Trail.js';
import { carPhoto } from '../CarSheet.js';
import { classBadge } from '../ClassBadge.js';
import { formatLapTime } from '../../utils/MathUtils.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const n = v => Math.round(v || 0).toLocaleString('pt-BR');
export const pts = v => n(v) + ' pts';
export const lap = ms => (Number.isFinite(ms) ? formatLapTime(ms) : '–');
export const plural = (k, one, many) => `${k} ${k === 1 ? one : many}`;
export const carLabel = id => vehicleConfig(id)?.name || 'Carro';

/** Foto do carro na cor em que ele está (a da primeira peça de lataria, como nas garagens). */
export function photo(session, car) {
  if (!car || !vehicleConfig(car.carId)) return '<span class="car-foto vazia"></span>';
  const part = session.carInfo(car.carId)?.parts[0]?.id;
  return carPhoto(car.carId, swatchOf(part ? session.colorOf(car.carId, part, car.colors || {}) : vehicleConfig(car.carId).colors[0]));
}

export const skinName = id => skinById(id)?.name || '';
export const carLine = car => (car ? `${esc(carLabel(car.carId))}${car.class ? ' ' + classBadge(car.class, car.note) : ''}` : '');

/** Texto de resultado: posição por extenso curto. */
export const ord = p => (p ? p + 'º' : '–');

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {                                  // sem permissão (ou página sem https): seleção à moda antiga
    const t = document.createElement('textarea');
    t.value = text, t.style.position = 'fixed', t.style.opacity = '0';
    document.body.appendChild(t);
    t.select();
    const ok = document.execCommand?.('copy');
    t.remove();
    return !!ok;
  }
}

/** Troca o HTML só quando mudou, e guarda a rolagem (as listas são refeitas a cada notícia do servidor). */
export function paint(el, html) {
  if (!el || el.paintedHtml === html) return false;
  const active = el.contains(document.activeElement) ? document.activeElement : null, key = active && JSON.stringify(active.dataset);
  el.paintedHtml = html;
  el.innerHTML = html;
  if (key && key !== '{}') [...el.querySelectorAll('button,input,select')].find(b => JSON.stringify(b.dataset) === key)?.focus({ preventScroll: true });
  return true;
}
