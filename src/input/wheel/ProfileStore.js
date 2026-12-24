import { storage } from '../../utils/Helpers.js';
import { STORAGE_KEYS } from '../../utils/Constants.js';
import { sanitizeSteer, sanitizePedal, sanitizeBinding, clamp } from './AxisChannel.js';

/**
 * Comandos que podem ser ligados a botões do volante/controle: [id, descrição, situação, grupo do painel].
 * Situação: 'game' (jogando), 'menu' (telas abertas) ou 'both'. O mesmo botão pode ter uma função em cada uma.
 */
export const BUTTON_ACTIONS = [
  ['shiftUp', 'Subir marcha', 'game', 'drive'],
  ['shiftDown', 'Descer marcha', 'game', 'drive'],
  ['reverse', 'Ré (alternar ré / frente)', 'game', 'drive'],
  ['handbrake', 'Freio de mão', 'game', 'drive'],
  ['ignition', 'Dar partida / desligar o motor', 'game', 'drive'],
  ['nitro', 'Nitro (segurar)', 'game', 'drive'],
  ['camera', 'Trocar câmera', 'game', 'drive'],
  ['lights', 'Faróis', 'game', 'drive'],
  ['sigL', 'Seta esquerda', 'game', 'drive'],
  ['sigR', 'Seta direita', 'game', 'drive'],
  ['hazard', 'Pisca-alerta', 'game', 'drive'],
  ['map', 'Mapa / GPS', 'game', 'drive'],
  ['pause', 'Pausar', 'both', 'drive'],
  ['action', 'Ação do momento (aceitar, embarcar, retirar, entregar)', 'game', 'services'],
  ['refuse', 'Recusar oferta / cancelar serviço (segurar)', 'game', 'services'],
  ['quick', 'Menu rápido (táxi, entregas e mais)', 'game', 'services'],
  ['vehicle', 'Entrar / sair do carro', 'game', 'services'],
  ['taxi', 'Ligar / desligar o modo táxi', 'game', 'services'],
  ['dpadUp', 'Direcional ↑', 'menu', 'menus'],
  ['dpadDown', 'Direcional ↓', 'menu', 'menus'],
  ['dpadLeft', 'Direcional ←', 'menu', 'menus'],
  ['dpadRight', 'Direcional →', 'menu', 'menus'],
  ['confirm', 'Confirmar', 'menu', 'menus'],
  ['back', 'Voltar', 'menu', 'menus'],
];

/** Botões que o assistente pergunta (os demais ficam para a lista de botões do painel). */
export const WIZARD_BUTTONS = ['shiftUp', 'shiftDown', 'reverse', 'ignition', 'action', 'refuse', 'quick', 'vehicle', 'camera', 'nitro', 'pause',
  'dpadUp', 'dpadDown', 'dpadLeft', 'dpadRight', 'confirm', 'back'];

export const PEDAL_ROLES = ['throttle', 'brake', 'clutch', 'handbrake'];
export const PROFILE_VERSION = 1;
/** Limite do jogador para o ângulo das rodas no modo drift (graus): 60 = todo o curso que o carro (e o kit de ângulo) tiver. */
export const STEER_LOCK_DEG = 60;
const OLD_LOCK_DEG = 39;     // padrão antigo, de quando todo carro tinha o mesmo curso: vira "todo o curso"

export function defaultProfile(key = '', label = '') {
  return {
    version: PROFILE_VERSION, key, label, role: 'auto',
    steer: null, throttle: null, brake: null, clutch: null, handbrake: null,
    buttons: {},
    tuning: { speedSensitivity: 0.6, assist: 0.5, steerLockDeg: STEER_LOCK_DEG, smoothing: 0 },
  };
}

/** Valida/normaliza um perfil lido do disco; nunca lança e nunca descarta o que estiver válido. */
export function sanitizeProfile(raw, key = '') {
  const base = defaultProfile(raw?.key || key, typeof raw?.label === 'string' ? raw.label : '');
  if (!raw || typeof raw !== 'object') return base;
  base.role = ['auto', 'wheel', 'gamepad'].includes(raw.role) ? raw.role : 'auto';
  base.steer = sanitizeSteer(raw.steer);
  for (const r of PEDAL_ROLES) base[r] = sanitizePedal(raw[r]);
  if (raw.buttons && typeof raw.buttons === 'object') {
    for (const [action] of BUTTON_ACTIONS) {
      const v = sanitizeBinding(raw.buttons[action]);
      if (v !== null) base.buttons[action] = v;
    }
  }
  const t = raw.tuning || {};
  base.tuning.speedSensitivity = typeof t.speedSensitivity === 'number' ? clamp(t.speedSensitivity, 0, 1) : 0.6;
  base.tuning.assist = typeof t.assist === 'number' ? clamp(t.assist, 0, 1) : 0.5;
  base.tuning.steerLockDeg = typeof t.steerLockDeg === 'number' && t.steerLockDeg !== OLD_LOCK_DEG ? clamp(t.steerLockDeg, 25, STEER_LOCK_DEG) : STEER_LOCK_DEG;
  base.tuning.smoothing = typeof t.smoothing === 'number' ? clamp(t.smoothing, 0, 1) : 0;
  return base;
}

/** Um perfil conta como configurado se tiver ao menos um eixo/pedal ou botão atribuído. */
export function isConfigured(p) {
  return !!(p && (p.steer || PEDAL_ROLES.some(r => p[r]) || Object.keys(p.buttons).length));
}

/** Perfis por dispositivo (chave vendor:product) em uma única chave do localStorage, versionada. */
export class ProfileStore {
  constructor(store = storage, key = STORAGE_KEYS.wheel) {
    this.store = store;
    this.key = key;
    const saved = store.get(key, null);
    this.profiles = new Map();
    if (saved && typeof saved === 'object' && saved.profiles && typeof saved.profiles === 'object') {
      for (const [k, v] of Object.entries(saved.profiles)) this.profiles.set(k, sanitizeProfile(v, k));
    }
    this.version = 0;   // sobe a cada mudança (invalida caches de classificação)
  }

  get(key) {
    return this.profiles.get(key) || null;
  }

  /** Perfil existente ou um novo (ainda não gravado). */
  ensure(key, label = '') {
    return this.profiles.get(key) || defaultProfile(key, label);
  }

  set(profile) {
    const clean = sanitizeProfile(profile, profile.key);
    this.profiles.set(clean.key, clean);
    this.version++;
    this.#write();
    return clean;
  }

  remove(key) {
    if (this.profiles.delete(key)) this.version++, this.#write();
  }

  exportJson(key) {
    const p = this.get(key);
    return p ? JSON.stringify(p) : '';
  }

  /** Importa um perfil (JSON); a chave do dispositivo atual substitui a do arquivo. */
  importJson(text, key) {
    let data;
    try { data = JSON.parse(text); } catch { return null; }
    if (!data || typeof data !== 'object') return null;
    return this.set({ ...sanitizeProfile(data, key), key });
  }

  #write() {
    const profiles = {};
    for (const [k, v] of this.profiles) profiles[k] = v;
    this.store.set(this.key, { version: PROFILE_VERSION, profiles });
  }
}
