import { PAINT_TYPES } from '../vehicles/Finishes.js';
import { storage } from '../utils/Helpers.js';
import { STORAGE_KEYS } from '../utils/Constants.js';
import { clamp } from '../utils/MathUtils.js';
import { normalizeParts } from '../vehicles/engine/Parts.js';
import { engineById } from '../vehicles/engine/Engines.js';
import { thrusterLevel } from '../vehicles/Thrusters.js';
import { DEFAULT_NEON_COLOR } from '../vehicles/Neon.js';
import { normalizeFairyLights } from '../vehicles/FairyLights.js';
import { RADIO_SONGS, RADIO_STATIONS } from '../systems/MusicSystem.js';

/**
 * Opções do jogador salvas entre partidas.
 * Mantém o mesmo formato já gravado no navegador (chave "opts"), para não perder as preferências.
 */
export class Settings {
  constructor(colorCount) {
    const saved = storage.get(STORAGE_KEYS.options, {}) || {};
    this.manualGearbox = !!saved.manual;
    this.night = !!saved.night;
    this.colorIndex = Number.isInteger(saved.pi) && saved.pi >= 0 && saved.pi < colorCount ? saved.pi : 0;
    this.paintType = PAINT_TYPES.some(t => t.id === saved.ptype) ? saved.ptype : 'normal';   // tipo de pintura (jogo offline)
    this.volume = typeof saved.vol === 'number' ? clamp(saved.vol, 0, 1) : 0.7;
    this.musicVolume = typeof saved.mus === 'number' ? clamp(saved.mus, 0, 1) : 0.45;   // volume do rádio
    this.radioStation = Object.hasOwn(RADIO_STATIONS, saved.radio) ? saved.radio : 'mix';      // rádio: estação e música
    this.radioSong = Object.hasOwn(RADIO_SONGS, saved.radioM) ? saved.radioM : 'random';
    // a Rodovia do Mar só se alcança pelo túnel de Salto: quem parou lá volta a Salto ao abrir o jogo
    this.mapId = ['circuito', 'salto', 'praia', 'itavera'].includes(saved.map) ? saved.map : saved.map === 'rodovia' || saved.map === 'aurora' || saved.mapa ? 'salto' : 'circuito';
    this.vehicleId = typeof saved.car === 'string' ? saved.car : null;   // validado pelo Game
    // rebaixamento por carro, de 0 (original) a 1 (máximo do carro)
    this.lowering = {};
    if (saved.low && typeof saved.low === 'object') {
      for (const [id, v] of Object.entries(saved.low)) if (typeof v === 'number') this.lowering[id] = clamp(v, 0, 1);
    }
    this.neon = {};
    if (saved.neon && typeof saved.neon === 'object') {
      for (const [id, v] of Object.entries(saved.neon)) {
        if (!v || typeof v !== 'object') continue;
        this.neon[id] = {
          enabled: !!v.enabled,
          color: typeof v.color === 'string' && /^#[\da-f]{6}$/i.test(v.color) ? v.color : DEFAULT_NEON_COLOR,
        };
      }
    }
    // pisca-pisca de cada carro ("cores:efeito"; jogo offline)
    this.fairyLights = {};
    if (saved.fairy && typeof saved.fairy === 'object') {
      for (const [id, v] of Object.entries(saved.fairy)) if (normalizeFairyLights(v)) this.fairyLights[id] = v;
    }
    this.driftMode = !!saved.drift;
    // litros no tanque de cada carro (jogo offline; online o nível fica na conta)
    this.fuel = {};
    if (saved.fuel && typeof saved.fuel === 'object') {
      for (const [id, v] of Object.entries(saved.fuel)) if (typeof v === 'number' && v >= 0) this.fuel[id] = v;
    }
    // hodômetro de cada carro (km, jogo offline)
    this.odometer = {};
    if (saved.odo && typeof saved.odo === 'object') {
      for (const [id, v] of Object.entries(saved.odo)) if (typeof v === 'number' && v >= 0) this.odometer[id] = v;
    }
    this.graphicsQuality = ['low', 'medium', 'high'].includes(saved.gfx) ? saved.gfx : 'medium';
    // sombras: desligadas ou qualidade própria (antes só havia ligado/desligado em "shadow")
    this.shadowQuality = ['off', 'low', 'medium', 'high'].includes(saved.shadowQ)
      ? saved.shadowQ
      : saved.shadow === false ? 'off' : this.graphicsQuality;
    this.resolutionScale = typeof saved.res === 'number' ? clamp(saved.res, 0.5, 1) : 1;
    this.diagnostics = !!saved.diag;
    // efeitos de velocidade na câmera (pós-processamento): desligados, reduzidos ou completos
    this.speedEffects = ['off', 'low', 'high'].includes(saved.speedFx) ? saved.speedFx : 'high';
    this.firstPersonCamera = saved.cam1 === true;   // câmera preferida no Android (Game.defaultCameraMode)
    this.gamepadCameraSensitivity = typeof saved.padCam === 'number' ? clamp(saved.padCam, 0.25, 3) : 1;
    this.gamepadDeadzone = typeof saved.padDz === 'number' ? clamp(saved.padDz, 0, 0.5) : 0.16;
    this.gamepadInvertY = !!saved.padInvY;
    this.gamepadRumble = saved.padRumble !== false;   // vibração do controle (batidas, nitro, peixe na linha)
    this.gamepadSteeringSensitivity = typeof saved.padSteer === 'number' ? clamp(saved.padSteer, 0.25, 2) : 1;
    // desempenho de cada carro no jogo offline (online fica na conta): motor trocado (id de engine/Engines.js;
    // ausente: o original), nível do turbo, kit e kg de nitro, peças de motor e de chassi instaladas ({categoria:
    // opção}), a pressão ajustada na ECU programável (bar; ausente: a do kit) e o nível dos ultra propulsores
    // (caminhão; ausente: nenhum)
    this.tuning = {};
    if (saved.tune && typeof saved.tune === 'object') {
      for (const [id, t] of Object.entries(saved.tune)) {
        if (!t || typeof t !== 'object') continue;
        this.tuning[id] = {
          turbo: clamp(Math.trunc(+t.turbo || 0), 0, 3),
          nitroKit: !!t.nitroKit,
          nitro: typeof t.nitro === 'number' && t.nitro >= 0 ? t.nitro : 0,
          parts: normalizeParts(t.parts),
        };
        if (typeof t.boost === 'number' && Number.isFinite(t.boost)) this.tuning[id].boost = clamp(t.boost, 0.2, 2.2);
        if (t.thrusters) this.tuning[id].thrusters = thrusterLevel(t.thrusters);
        if (typeof t.engine === 'string' && engineById(t.engine)) this.tuning[id].engine = t.engine;
      }
    }
    this.renderDistance = typeof saved.renderDistance === 'number'
      ? clamp(saved.renderDistance, 250, 1200)
      : 700;
  }

  get shadows() {
    return this.shadowQuality !== 'off';
  }

  save() {
    storage.set(STORAGE_KEYS.options, {
      manual: this.manualGearbox,
      night: this.night,
      pi: this.colorIndex,
      ptype: this.paintType,
      vol: this.volume,
      mus: this.musicVolume,
      radio: this.radioStation,
      radioM: this.radioSong,
      mapa: this.mapId === 'circuito' ? 0 : 1,
      map: this.mapId,
      car: this.vehicleId,
      low: this.lowering,
      neon: this.neon,
      fairy: this.fairyLights,
      drift: this.driftMode ? 1 : 0,
      fuel: this.fuel,
      odo: this.odometer,
      gfx: this.graphicsQuality,
      shadow: this.shadows,
      shadowQ: this.shadowQuality,
      res: this.resolutionScale,
      renderDistance: this.renderDistance,
      diag: this.diagnostics,
      speedFx: this.speedEffects,
      cam1: this.firstPersonCamera,
      padCam: this.gamepadCameraSensitivity,
      padDz: this.gamepadDeadzone,
      padInvY: this.gamepadInvertY,
      padRumble: this.gamepadRumble,
      padSteer: this.gamepadSteeringSensitivity,
      tune: this.tuning,
    });
  }
}
