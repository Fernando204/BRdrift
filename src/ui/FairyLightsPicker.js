import { DEFAULT_FAIRY_LIGHTS, FAIRY_COLORS, FAIRY_EFFECTS, parseFairyLights } from '../vehicles/FairyLights.js';

/** Nome da escolha para o carrinho: "Colorido · Piscando" ou "desativado". */
export function fairyLightsName(value) {
  const style = parseFairyLights(value);
  return style ? `${style.colors.name} · ${style.effect.name}` : 'desativado';
}

/**
 * Escolha do pisca-pisca na oficina (a mesma no painel online e no offline): liga/desliga, cores e efeito.
 * onChange recebe "cores:efeito" ou null. Desligar e ligar de novo volta à última escolha.
 */
export class FairyLightsPicker {
  constructor(root, onChange) {
    this.root = root;
    this.last = DEFAULT_FAIRY_LIGHTS;
    const option = (kind, o, dots = '') => `<button type="button" data-${kind}="${o.id}">${dots}<span>${o.name}</span></button>`;
    root.innerHTML = '<div class="section-title">Efeitos · pisca-pisca de Natal</div>' +
      '<label class="check"><input type="checkbox"><span>Pôr pisca-pisca no carro</span></label>' +
      '<div class="fairy-options"><div class="fairy-colors" role="group" aria-label="Cores do pisca-pisca">' +
      FAIRY_COLORS.map(o => option('colors', o, `<i>${[0, 1, 2, 3].map(k => `<b style="background:${o.colors[k % o.colors.length]}"></b>`).join('')}</i>`)).join('') +
      '</div><div class="seg fairy-effects" role="group" aria-label="Efeito do pisca-pisca">' + FAIRY_EFFECTS.map(o => option('effect', o)).join('') + '</div></div>';
    this.check = root.querySelector('input');
    this.check.addEventListener('change', () => onChange(this.check.checked ? this.last : null));
    root.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      const [colors, effect] = this.last.split(':');
      onChange(`${b.dataset.colors || colors}:${b.dataset.effect || effect}`);   // escolher uma opção já liga
    });
  }

  render(value) {
    if (parseFairyLights(value)) this.last = value;
    const [colors, effect] = this.last.split(':');
    this.check.checked = !!value;
    this.root.querySelector('.fairy-options').classList.toggle('off', !value);
    for (const b of this.root.querySelectorAll('button')) {
      const on = !!value && (b.dataset.colors === colors || b.dataset.effect === effect);
      b.classList.toggle('on', on), b.setAttribute('aria-pressed', on);
    }
  }
}
