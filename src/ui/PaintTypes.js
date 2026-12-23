import { finishOf, PAINT_TYPES, swatchOf, withType } from '../vehicles/Finishes.js';

/** Botões do tipo de pintura, com a amostra na cor escolhida; prateado, cromado e dourado já são um acabamento e não têm tipo. */
export function renderPaintTypes(root, type, color) {
  if (!root) return;
  const fixed = !!finishOf(color);
  root.innerHTML = PAINT_TYPES.map(({ id, name }) => {
    const on = !fixed && id === type;
    return `<button type="button" data-type="${id}" class="${on ? 'on' : ''}" aria-pressed="${on}"${fixed ? ' disabled title="Esta cor já tem acabamento próprio"' : ''}>` +
      `<span class="dot" style="background:${swatchOf(withType(color, id))}"></span>${name}</button>`;
  }).join('');
}
