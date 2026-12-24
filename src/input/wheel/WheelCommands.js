import { sameBinding } from './AxisChannel.js';
import { BUTTON_ACTIONS, PEDAL_ROLES } from './ProfileStore.js';
import { VEHICLE_ACTIONS, isWheelOnly, wheelPages } from '../gamepad/PadMapping.js';

/**
 * Comandos do volante, sem DOM: qual botão vale para cada comando (com os substitutos de quem tem poucos botões), quais
 * botões entram em conflito, o que o botão de ação faz agora e o conteúdo do menu rápido.
 *
 * Um botão pode ter uma função dirigindo e outra nos menus (nunca valem ao mesmo tempo); duas na mesma situação é conflito.
 */
const SCOPE = Object.fromEntries(BUTTON_ACTIONS.map(([id, , scope]) => [id, scope]));
const LABELS = Object.fromEntries(BUTTON_ACTIONS.map(([id, label]) => [id, label]));

/** Sem botão próprio, o comando usa o do outro (que só vale na outra situação). */
export const FALLBACK = { action: 'confirm', refuse: 'back', quick: 'dpadDown', confirm: 'action', back: 'refuse' };
/** Dois destes no mesmo botão (perfil importado): vale o primeiro. A partida nunca divide o botão com a ação. */
const EXCLUSIVE = ['ignition', 'action', 'refuse', 'vehicle', 'quick', 'taxi'];

export const scopesOverlap = (a, b) => SCOPE[a] === 'both' || SCOPE[b] === 'both' || SCOPE[a] === SCOPE[b];

/** Comandos que já usam este botão na mesma situação de `action`. */
export function conflictsOf(buttons, action, binding = buttons[action]) {
  if (binding === undefined || binding === null) return [];
  return Object.keys(buttons).filter(id => id !== action && SCOPE[id] && scopesOverlap(id, action) && sameBinding(buttons[id], binding));
}

/** Pedal ligado a este botão (pedais analógicos expostos como botão), ou null. */
export function pedalOn(profile, binding) {
  return PEDAL_ROLES.find(r => profile[r]?.src === 'button' && profile[r].index === binding) || null;
}

/**
 * Atribui o botão ao comando (altera `buttons`): quem o usava na mesma situação fica sem ele.
 * @returns ids dos comandos que perderam o botão
 */
export function assignBinding(buttons, action, binding) {
  const lost = conflictsOf(buttons, action, binding);
  for (const id of lost) delete buttons[id];
  buttons[action] = binding;
  return lost;
}

export const commandName = id => LABELS[id] || id;

/**
 * Botão que vale para cada comando: o do perfil ou o substituto.
 * `linear`: sem direcional, as borboletas (marchas) andam pelos menus: next / prev.
 * `holdQuick`: sem botão para o menu rápido, ele abre segurando o de ação.
 */
export function resolveBindings(buttons = {}) {
  const out = { ...buttons }, taken = (id, b) => Object.keys(out).some(o => o !== id && scopesOverlap(o, id) && sameBinding(out[o], b));
  for (let i = 1; i < EXCLUSIVE.length; i++) {
    const id = EXCLUSIVE[i];
    if (EXCLUSIVE.slice(0, i).some(o => sameBinding(out[o], out[id]))) delete out[id];
  }
  for (const id in FALLBACK) {
    const b = buttons[FALLBACK[id]];
    if (out[id] === undefined && b !== undefined && !taken(id, b)) out[id] = b;
  }
  const has = (...ids) => ids.every(id => buttons[id] !== undefined);
  const linear = !has('dpadUp', 'dpadDown') && !has('dpadLeft', 'dpadRight');
  const free = b => b !== undefined && !Object.keys(out).some(o => SCOPE[o] !== 'game' && sameBinding(out[o], b));
  const next = free(out.shiftUp) ? out.shiftUp : undefined, prev = free(out.shiftDown) ? out.shiftDown : undefined;
  if (linear) out.next = next, out.prev = prev;
  else out.tabNext = next, out.tabPrev = prev;
  return { bindings: out, linear, holdQuick: out.quick === undefined && out.action !== undefined };
}

const DPAD = [['dpadUp', '✚↑'], ['dpadDown', '✚↓'], ['dpadLeft', '✚←'], ['dpadRight', '✚→']];

/** Nome curto do botão nas dicas da tela: "Botão 5", "✚↓"; '' sem botão. */
export function shortLabel(buttons, binding) {
  if (binding === undefined || binding === null) return '';
  const arrow = DPAD.find(([id]) => sameBinding(buttons[id], binding));
  if (arrow) return arrow[1];
  return typeof binding === 'number' ? 'Botão ' + (binding + 1) : 'Direcional';
}

export const TAXI_ACCEPT = 'taxi-aceitar';
/** Nunca num toque do botão de ação: só no menu rápido (a pesca tem comando próprio). */
const QUICK_ONLY = a => isWheelOnly(a) || a[0] === 'pescar' || a[0] === 'partida';

/**
 * O que o botão de ação e o de entrar/sair fazem agora. A partida nunca entra aqui.
 * Sem botão próprio para o veículo, o de ação também entra e sai do carro (como sempre foi).
 * @param actions ações do momento [id, texto, …] na ordem da tela · @param taxiOffer há uma chamada de táxi na tela
 */
export function planActions(actions, { taxiOffer = false, ownVehicle = false } = {}) {
  const list = actions.filter(a => a[0] && !QUICK_ONLY(a)).map(a => a[0]);
  const vehicle = list.find(id => VEHICLE_ACTIONS.has(id)) || null;
  if (taxiOffer) {                         // depois do que está na tela, mas sempre antes de sair do carro
    const at = list.findIndex(id => VEHICLE_ACTIONS.has(id));
    list.splice(at < 0 ? list.length : at, 0, TAXI_ACCEPT);
  }
  const context = (ownVehicle ? list.find(id => !VEHICLE_ACTIONS.has(id)) : list[0]) || null;
  return { context, vehicle };
}

/** Páginas do menu rápido: as da roda do controle, com os serviços (táxi, entregas) logo depois do "Agora". */
export function quickPages(s = {}) {
  const services = [
    ...(s.services || []).map(h => ({ run: 'hud:' + h.id, icon: h.icon, text: h.text })),
    ...(s.delivering ? [{ run: 'work:stop', icon: '🍔', text: 'Encerrar o trabalho de entregas' }] : []),
  ];
  const pages = wheelPages({ ...s, services: [] });
  if (services.length) pages.splice(pages.findIndex(p => !p.title.startsWith('Agora')), 0, { title: 'Serviços', items: services });
  return pages;
}
