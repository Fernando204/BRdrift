import { engineFor } from './engine/EngineModel.js';
import { chassisFor } from './Chassis.js';
import { activeLights, indicatorsLive } from './VehicleElectrics.js';

/**
 * Estado e comandos do motorista: câmbio (manual/automático), partida, faróis, setas e modo de condução.
 * A dinâmica (forças e movimento) fica em PhysicsSystem; a parte visual em Vehicle.
 */
export class VehicleController {
  constructor(config) {
    this.config = config;
    // chassi de fábrica (Chassis.js): física, freios, pneus, embreagem e suspensão sem peças. Com tunagem, o
    // chassi efetivo vem em tuning.chassis (ver o setter de tuning); a carreta do caminhão troca physics
    this.stockChassis = chassisFor(config, {});
    this.chassis = this.stockChassis;
    this.physics = this.chassis.physics;
    // motor original modelado (EngineModel) dos carros com config.engine; null = física antiga
    this.stockEngine = engineFor(config, {});
    this.state = {
      x: 0, z: 0, h: 0,            // posição e rumo
      vx: 0, vz: 0,                // velocidade no mundo
      r: 0,                        // velocidade de guinada (rad/s)
      vf: 0,                       // velocidade longitudinal
      ax: 0, ay: 0,                // acelerações (para rolagem/arfagem e transferência de carga)
      steer: 0,                    // ângulo de esterço das rodas
      pitch: 0, roll: 0,
      slipFront: 0, slipRear: 0,   // quanto cada eixo está escorregando (marcas e fumaça)
      brake: false, reverse: false,
      tc: false, esc: false,       // controle de tração / estabilidade atuando
      escCut: 1, fyRear: 0, slipAngleFront: 0, slipAngleRear: 0,
      omega: null,                 // rotação de cada roda (rad/s): dianteiras esquerda e direita, traseiras esquerda e direita
    };
    this.gear = 1;
    this.manual = false;
    this.rpm = this.stockEngine?.idle ?? 900;
    this.throttle = 0;
    this.engineSound = 0.25;
    this.steerInput = 0;
    this.shiftTimer = 0;           // corte de torque durante a troca de marcha
    this.autoShiftTimer = 0;
    this.engineOn = false;
    this.startTimer = 0;           // > 0 enquanto o motor de arranque gira
    this.parked = false;           // trava P do câmbio automático (motor desligado e carro parado; ver PhysicsSystem)
    this.externalPower = false;    // oficina e estúdio do menu: luzes e neon sem o motor (VehicleElectrics.js)
    this.driftMode = false;
    this.lightsMode = 0;           // chave dos faróis: 0 apagados, 1 baixo, 2 alto (acesos de fato: activeLights)
    this.indicators = 0;           // 1 esquerda, 2 direita, 3 alerta
    this.cabinLight = false;       // luz interna (CabinLight.js); direto na bateria
    this.blinkTime = 0;
    this.blinkOn = false;
    this.onMessage = null;         // (texto, segundos) => void
    this.onBlink = null;           // (aceso) => void   (som do pisca)
    this.onEngineStart = null;
    // tunagem (Tuning.js): null = carro original; motor, turbo, nitro e peças mexem na física
    this._tuning = null;
    // freios: pressão do pedal e da alavanca (0..1, sobem com a resposta do sistema), temperatura dos discos
    // (°C), traseira travada pelo freio de mão, embreagem patinando (giro acima das rodas)
    this.brakePress = 0;
    this.hbPress = 0;
    this.brakeTemp = 40;
    this.clutchFlare = 0;
    this.clutchSlipping = false;
    this.kickRpm = 0;              // > 0: giro do motor com a embreagem patinando depois do freio de mão ("chute")
    this.wheelRpm = 0;             // giro que as rodas motrizes impõem ao motor na marcha engatada
    this.foot = 0;                 // pé no acelerador (o do teclado afunda aos poucos no modo drift)
    this.nitroOn = false;          // pedido do nitro neste quadro (NitroSystem: botão + acelerador + carga)
    this.nitroLevel = 0;           // 0..1, entra aos poucos
    this.boostFrac = 0;            // 0..1 da pressão máxima do turbo
    this.manifold = 0;             // bar no manômetro (negativo = vácuo)
    this.vacuum = 0;
    this.lastThrottle = 0;
    this.blowOffs = 0;             // contador de alívios da válvula (som)
    this.blowOffBar = 0;
    this.torqueMul = 1;
    this.engineTorque = 0;         // N·m no virabrequim (motor modelado)
    this.icHeat = 0;               // 0..1: intercooler aquecido por pressão alta prolongada
    // ultra propulsores (Thrusters.js): ligados pela tecla, proibidos agora (corrida, táxi) e o estado da turbina
    this.thrustersOn = false;
    this.thrustersBlocked = false;
    this.thrustLevel = 0;          // 0..1: a turbina enchendo (acelerador)
    this.thrust = 0;               // N de empuxo neste passo
    this.thrustFrac = 0;           // 0..1 do empuxo máximo
    this.thrustFuelLph = 0;        // L/h de diesel queimados pelos propulsores
  }

  get tuning() { return this._tuning; }

  /** Instala a tunagem: o chassi efetivo dela (ou o de fábrica) passa a valer na física. */
  set tuning(t) {
    this._tuning = t || null;
    this.chassis = t?.chassis || this.stockChassis;
    this.physics = this.chassis.physics;
  }

  /** Motor modelado em uso (com as peças instaladas) ou null nos carros com a física antiga. */
  get engine() {
    return this.tuning ? this.tuning.engine : this.stockEngine;
  }

  /** Velocidade em m/s. */
  get speedMs() {
    return Math.hypot(this.state.vx, this.state.vz);
  }

  get indicatorLeftOn() {
    return this.blinkOn && (this.indicators & 1) !== 0 && indicatorsLive(this);
  }

  get indicatorRightOn() {
    return this.blinkOn && (this.indicators & 2) !== 0 && indicatorsLive(this);
  }

  /** Farol aceso agora (0, 1 ou 2): a chave dos faróis, com o motor ligado. */
  get activeLights() {
    return activeLights(this);
  }

  resetMotion() {
    const s = this.state;
    s.vx = s.vz = s.steer = s.vf = s.r = s.ax = s.ay = 0;
    this.gear = 1;
    this.shiftTimer = 0;
    this.rpm = this.engine?.idle ?? 900;
    this.nitroOn = false;
    this.nitroLevel = this.boostFrac = this.manifold = this.vacuum = this.icHeat = 0;
    this.thrustLevel = this.thrust = this.thrustFrac = 0;
    this.torqueMul = 1;
    this.brakePress = this.hbPress = this.clutchFlare = 0;
    this.clutchSlipping = false;
    s.rearLocked = false;
    s.omega = null;                // rodas paradas: a física recomeça a girá-las pela velocidade do carro
    s.axLoad = s.ayLoad = s.caster = 0;
    this.kickRpm = this.wheelRpm = this.foot = 0;
  }

  // ------------------------------------------------------------------ câmbio
  setGear(g) {
    // troca com o pedal da embreagem: corte de torque (mais longo num câmbio manual de verdade)
    if (g !== this.gear) this.gear = g, this.shiftTimer = this.engine?.shiftTime ?? 0.15;
  }

  #toManual() {
    if (!this.manual) this.manual = true, this.onMessage?.('C\xE2mbio manual (T volta ao autom\xE1tico)', 2);
  }

  shiftUp() {
    this.#toManual();
    if (this.gear < this.physics.gearRatios.length - 2) this.setGear(this.gear + 1);   // 5 marchas (4 no Porsche)
  }

  shiftDown() {
    this.#toManual();
    if (this.gear === 0 && Math.abs(this.state.vf) > 3) {
      this.onMessage?.('Pare o carro para engatar a r\xE9', 1.5);
      return;
    }
    if (this.gear > -1) this.setGear(this.gear - 1);
  }

  toggleGearbox() {
    this.manual = !this.manual;
    this.onMessage?.(this.manual ? 'C\xE2mbio manual' : 'C\xE2mbio autom\xE1tico', 1.8);
  }

  // ------------------------------------------------------------------ motor
  /** Liga (com o motor de arranque girando por ~0,9 s) ou desliga o motor. */
  toggleIgnition() {
    if (this.engineOn) {
      this.stopEngine();
      this.onMessage?.('Motor desligado', 1.2);
      return false;
    }
    if (this.startTimer > 0) return false;
    this.startTimer = 0.9;
    this.setGear(0);
    return true;   // começou a dar partida
  }

  /** Apaga o motor e solta tudo o que ele estava fazendo: nenhum comando de antes continua valendo. */
  stopEngine() {
    this.engineOn = false;
    this.startTimer = 0;
    this.throttle = this.engineTorque = this.enginePower = 0;
    this.nitroOn = false;
    this.nitroLevel = this.boostFrac = 0;
    this.thrustLevel = this.thrust = this.thrustFrac = this.thrustFuelLph = 0;
    this.clutchFlare = 0;
    this.clutchSlipping = false;
  }

  /** Avança a partida e ajusta o giro do motor desligado (chamado a cada quadro). */
  updateEngine(dt) {
    if (this.startTimer > 0 && (this.startTimer -= dt) <= 0) {
      this.engineOn = true;
      this.rpm = 2600;
      this.onMessage?.('Motor ligado', 1.2);
      this.onEngineStart?.();
    }
    if (!this.engineOn) this.rpm = this.startTimer > 0 ? 250 + Math.random() * 120 : 0;
  }

  // ------------------------------------------------------------------ luzes
  cycleLights() {
    if (!this.engineOn && !this.externalPower) return void this.onMessage?.('Ligue o motor para acender os faróis', 1.8);
    this.lightsMode = (this.lightsMode + 1) % 3;
  }

  toggleIndicator(which) {
    this.indicators = this.indicators === which ? 0 : which;
    this.blinkTime = 0;
  }

  /** Pisca a ~1,5 Hz; avisa quando acende/apaga (para o som do relé). */
  updateIndicators(dt) {
    this.blinkTime += dt;
    const on = indicatorsLive(this) && this.blinkTime % 0.66 < 0.33;
    if (on !== this.blinkOn) {
      this.blinkOn = on;
      if (this.indicators) this.onBlink?.(on);
    }
  }

  setDriftMode(drift) {
    this.driftMode = !!drift && !this.config.physics.leans;   // moto: só o modo normal
    this.state.slipAngleFront = this.state.slipAngleRear = 0;
  }
}
