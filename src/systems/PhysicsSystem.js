import { clamp } from '../utils/MathUtils.js';
import { GRAVITY } from '../utils/Constants.js';
import { CollisionSystem } from './CollisionSystem.js';
import { powerMultiplier, engineTorque } from '../vehicles/Tuning.js';
import { thrusterStep } from '../vehicles/Thrusters.js';
import { lookup } from '../vehicles/engine/EngineModel.js';
import { contactHeight, contourRadius } from '../vehicles/TireContact.js';
import { padFriction } from '../vehicles/Chassis.js';

/**
 * Dinâmica do carro: modelo de bicicleta com pneus (Magic Formula simplificada), transferência de carga,
 * círculo de atrito, motor/câmbio e, no modo normal, controle de tração (TC) e de estabilidade (ESC).
 *
 * Os números foram calibrados no jogo; mude com cuidado e teste nos dois modos.
 *
 * Motor e transmissão: nos carros com motor modelado (ctrl.engine, ver engine/EngineModel.js) o torque vem
 * da curva calculada para as peças instaladas, as trocas do câmbio automático, o giro de arrancada e o corte
 * de giro vêm do motor, o freio-motor do atrito e do bombeamento, e entram o rendimento da transmissão, a
 * inércia do motor e das rodas (massa equivalente: m + (I_motor·relação² + 4·I_roda) / raio²), o arrasto
 * (½·ρ·Cx·A·v²) e a resistência à rolagem do carro. Os outros carros seguem com a física antiga.
 *
 * Chassi (ctrl.chassis, vehicles/Chassis.js): massa, centro de gravidade e inércia com o motor instalado, pneus
 * (aderência, rigidez e rolagem do composto, sensibilidade à carga por eixo), suspensão e freios.
 *
 * Freio de pé: a pressão sobe com o tempo de resposta do sistema; a força (pastilha × disco × pinça × servo) é
 * dividida pelo balanço e cada eixo vai até 90% do que o pneu aguenta (ABS). O atrito da pastilha cai com a
 * velocidade e acima da temperatura de fadiga (os discos esquentam com a energia que dissipam e esfriam com o
 * ar). Peso, transferência de carga e aderência entram pelo limite de cada eixo.
 *
 * Freio de mão: força só nas rodas traseiras, sem ABS. Se passar do que o pneu traseiro aguenta no sentido
 * longitudinal (o que sobra do círculo de atrito com a força lateral que ele já faz, e com a carga que saiu da
 * traseira na freada), as rodas travam: o pneu desliza com o atrito de deslizamento, contra a velocidade do
 * ponto de contato, freando o carro e soltando a traseira (inicia e corrige drift). Destrava quando a força cai
 * abaixo do atrito de deslizamento. Com tração traseira, a embreagem abre enquanto ele está puxado.
 *
 * Tração: a força do motor vai para o eixo motriz (dianteiro ou traseiro), com o controle de tração no círculo
 * de atrito dele. A embreagem transmite no máximo o torque que aguenta (acima disso patina e o motor dispara).
 *
 * Motor desligado (ctrl.engineOn === false): não há combustão, então nenhum pedal vira torque e o câmbio automático não
 * escolhe marcha (o freio, parado, engatava a ré e o carro saía andando para trás com o motor apagado). O pedal de
 * freio só freia. No automático a transmissão solta as rodas (ponto morto: o carro segue por inércia, desacelerado só
 * pelo rolamento e pelo ar) e, ao parar, a trava de estacionamento (P) segura o eixo motriz; no manual, a marcha que
 * ficou engatada arrasta o motor (freio-motor) e, parado, a compressão segura o carro até onde aguenta. Gravidade,
 * inércia, freios e colisões continuam iguais. Quem não tem partida (testes, estimativas) conta como ligado.
 *
 * Ultra propulsores (caminhão, vehicles/Thrusters.js): empuxo direto no chassi, somado às forças sem passar pelos
 * pneus. Com eles instalados, acima do corte de giro na marcha engatada a embreagem abre (o motor fica como em
 * ponto morto): o jato leva o caminhão além do que as marchas alcançam sem o motor frear ou estourar o giro.
 */
const tireDrift = (load, shape, slip) => -load * Math.sin(shape * Math.atan(11 * slip));
const surface = { onRoad: true, distance: 0, height: 0 };   // reaproveitado a cada passo (sem alocação)
const _n = { nx: 0, nz: 0 };
const _body = { x: 0, z: 0, vx: 0, vz: 0, r: 0, groundY: 0 };   // ponto de colisão auxiliar (collisionPoints)
const _grad = { gx: 0, gz: 0 };   // gradiente do terreno sob o carro (relevo)
// esterço direto (volante): o filtro do teclado (taxa 6/s) atrasaria o contra-esterço; aqui só suaviza a quantização
const STEER_DIRECT_RATE = 50;
/**
 * Chassi de quem não tem um (controladores montados à mão nos testes): pneus, suspensão e freios neutros, com a
 * força de freio antiga (11 kN) e o freio de mão original.
 */
const NEUTRAL = {
  tires: { mu: 1, stiff: 1, crr: 1, offroad: 1 }, suspension: { roll: 1, relax: 1, camber: 0, harsh: 1 },
  brakes: { force: 11e3, bias: 0.6, response: 0.12, heatCap: 7700, cool: 1 / 80, fadeT: 380, coldBite: 1 },
  handbrake: { ratio: 0.85, force: 0, response: 0.15 }, clutch: { cap: Infinity }, gripF: 1, gripR: 1,
};
const FULL_LOCK = 0.55;
/** Motor parado: a compressão nos cilindros resiste mais do que o atrito dele girando em marcha lenta. */
const COMPRESSION_HOLD = 2.5;

export class PhysicsSystem {
  /**
   * Um passo de simulação.
   * @param ctrl   VehicleController
   * @param input  { accel, brake, handbrake, steer (-1..1) } já filtrado (sem motorista = tudo zerado).
   *               Volante: steerDirect (sem o filtro do teclado), speedSens (0 = ângulo de roda proporcional ao volante,
   *               1 = curso reduzido com a velocidade como no teclado) e assist (0..1) do contra-esterço automático.
   * @param map    mapa ativo (piso, obstáculos, limites)
   */
  static step(ctrl, input, map, dt) {
    const K = ctrl.state, P = ctrl.physics, drift = ctrl.driftMode, E = ctrl.engine, C = ctrl.chassis || NEUTRAL;
    const mass = P.mass, wb = P.wheelbase, cgF = P.cgToFront, cgR = P.cgToRear, R = P.wheelRadius, ratios = P.gearRatios;
    const staticFront = mass * GRAVITY * cgR / wb, staticRear = mass * GRAVITY * cgF / wb;
    const T = C.tires, S = C.suspension, B = C.brakes;
    const H = C.handbrake.force ? C.handbrake : { ...C.handbrake, force: C.handbrake.ratio * 1.3 * 1.15 * staticRear };
    if (ctrl.brakePress === undefined) ctrl.brakePress = ctrl.hbPress = ctrl.clutchFlare = 0, ctrl.brakeTemp = 40;
    const rpmAt = (gear, v) => Math.abs(v) / R * Math.abs(ratios[gear + 1]) * 9.549;
    const fwd = E ? E.fwd : ctrl.config?.tuning?.drivetrain === 'FWD';

    const running = ctrl.engineOn !== false;
    const accel = input.accel, brake = input.brake;
    const handbrake = Math.min(1, +input.handbrake || 0);
    const direct = !!input.steerDirect;
    ctrl.steerInput += (input.steer - ctrl.steerInput) * Math.min(1, dt * (direct ? STEER_DIRECT_RATE : input.steer ? 6 : 10));
    ctrl.shiftTimer = Math.max(0, ctrl.shiftTimer - dt);
    ctrl.autoShiftTimer = Math.max(0, ctrl.autoShiftTimer - dt);

    const sinH = Math.sin(K.h), cosH = Math.cos(K.h);
    let vLong = K.vx * sinH + K.vz * cosH, vLat = K.vx * cosH - K.vz * sinH, yaw = K.r;
    const speed = Math.hypot(vLong, vLat);
    // relevo (map.terrain): a gravidade ao longo da rampa e a carga normal (cos) entram só onde há terreno; num
    // mapa plano nenhum destes termos é calculado e a física fica bit a bit a mesma (test/SlopePhysics.test.js)
    const terrain = map.terrain?.active ? map.terrain : null;
    let gLong = 0, gLat = 0, cosSlope = 1;
    if (terrain) {
      // aceleração da gravidade no plano (x, z) em que o modelo integra: -g * grad / (1 + |grad|^2)
      terrain.gradientAt(K.x, K.z, _grad);
      const p2 = _grad.gx * _grad.gx + _grad.gz * _grad.gz, k = -GRAVITY / (1 + p2), ax = k * _grad.gx, az = k * _grad.gz;
      gLong = ax * sinH + az * cosH;
      gLat = ax * cosH - az * sinH;
      cosSlope = 1 / Math.sqrt(1 + p2);
    }
    surface.height = 0;
    surface.base = 0;
    map.surfaceUnder(K, surface);
    // altura do piso sob o carro (o asfalto é desenhado um pouco acima do chão): sem isso os pneus afundam. O terreno
    // (base) entra sem atraso; só o piso local (meio-fio, rampas e andares dos extras) passa pelo filtro. Se alguém de
    // fora pôs o carro noutra altura (vaga de largada num prédio, elevador), o filtro continua dali
    const base = surface.base || 0;
    if (K.groundY === undefined) K.groundLocal = surface.height - base;
    else {
      if (K.groundY !== K.groundSet) K.groundLocal = K.groundY - base;
      K.groundLocal += (surface.height - base - K.groundLocal) * Math.min(1, dt * 15);
    }
    K.groundY = K.groundSet = base + K.groundLocal;
    // aderência do piso × composto do pneu (slick é ótimo no asfalto e ruim na terra)
    const grip = surface.onRoad ? 1.15 * T.mu : 0.7 * T.mu * T.offroad;
    const dir = vLong >= 0 ? 1 : -1, absLong = Math.abs(vLong);
    const latFade = Math.min(1, speed / 1.5), longFade = Math.min(1, absLong / 0.5);

    // alavanca do freio de mão: a força sobe com o tempo de resposta (cabo ou hidráulico) e alivia rápido; puxado
    // conta a partir de 15% (o pedal de freio, abaixo, depois de saber se ele freia ou dá ré)
    ctrl.hbPress += (handbrake - ctrl.hbPress) * (1 - Math.exp(-dt / (handbrake > ctrl.hbPress ? H.response : 0.06)));
    if (ctrl.hbPress < 1e-3 && !handbrake) ctrl.hbPress = 0;
    const hbOn = ctrl.hbPress > 0.15;
    // tração traseira com o freio de mão puxado: a embreagem abre (o motor não briga com o freio, como o piloto
    // pisando na embreagem); ao soltar, a força volta com o giro que estiver (o "chute" de embreagem)
    const clutchOpen = !fwd && handbrake > 0.1;

    // câmbio automático (sem motor não há pressão no conversor: fica solto, e parado entra a trava P)
    if (!running && !ctrl.manual) {
      ctrl.gear = 0;
      if (absLong < 0.3) ctrl.parked = true;
    }
    if (running && !ctrl.manual) {
      // volante (manualReverse): a ré só entra por escolha do jogador; o ponto morto ainda engata a 1ª ao acelerar
      if (ctrl.gear < 1 && accel && vLong > -1.5 && (!input.manualReverse || ctrl.gear === 0)) ctrl.setGear(1);
      else if (brake && !accel && vLong < 1.5 && ctrl.gear !== -1 && !input.manualReverse) ctrl.setGear(-1);
      if (ctrl.gear >= 1 && ctrl.autoShiftTimer <= 0) {
        const rpm = rpmAt(ctrl.gear, speed), Sh = E?.shift, top = ctrl.gear >= ratios.length - 2;
        if (Sh) {
          // motor modelado: como um automático de verdade, a troca depende do pé. Pé no fundo troca no giro de
          // melhor aceleração; acelerando de leve (ou sem acelerar) troca cedo, desde que o giro na marcha de
          // cima não fique baixo demais; reduz só com o giro baixo ou com o pé no fundo (kickdown)
          const pedal = Math.min(1, +accel || 0), up = Sh.cruise + (Sh.up[ctrl.gear] - Sh.cruise) * pedal * pedal;
          if (!top && rpm > up && rpmAt(ctrl.gear + 1, speed) > Sh.downLow + 300) ctrl.setGear(ctrl.gear + 1), ctrl.autoShiftTimer = 0.5;
          else if (ctrl.gear > 1 && (rpm < Sh.downLow || (pedal > 0.85 && rpm < Sh.kick && rpmAt(ctrl.gear - 1, speed) < Sh.up[ctrl.gear - 1] - 300))) ctrl.setGear(ctrl.gear - 1), ctrl.autoShiftTimer = 0.5;
        } else {
          if (!top && rpm > 6300) ctrl.setGear(ctrl.gear + 1), ctrl.autoShiftTimer = 0.5;
          else if (ctrl.gear > 1 && (rpm < 2e3 || (accel && rpm < 3200 && rpmAt(ctrl.gear - 1, speed) < 6e3))) ctrl.setGear(ctrl.gear - 1), ctrl.autoShiftTimer = 0.5;
        }
      }
    }
    if (ctrl.parked && (ctrl.manual || ctrl.gear !== 0 || absLong > 1)) ctrl.parked = false;   // engatou uma marcha: solta a trava
    let throttle = 0, braking = 0;
    if (!running) braking = brake;               // sem motor: os pedais não produzem torque, o freio só freia
    else if (ctrl.gear === -1 && input.manualReverse) {
      // ré escolhida: os pedais funcionam como num carro de verdade (acelerador dá ré, freio freia)
      throttle = accel; braking = brake;
    } else if (ctrl.gear === -1) {
      throttle = brake && vLong <= 0.5 ? brake : 0;
      braking = brake && vLong > 0.5 ? 1 : accel && vLong < -1 ? 1 : 0;
    } else if (ctrl.manual) throttle = accel, braking = brake;
    else {
      throttle = accel, braking = brake;
      if (accel && vLong < -1) throttle = 0, braking = 1;
    }
    // pressão do freio de pé: sobe com o tempo de resposta do sistema (mangueiras, servo) e alivia rápido
    const brakeTarget = Math.min(1, +braking || 0);
    ctrl.brakePress += (brakeTarget - ctrl.brakePress) * (1 - Math.exp(-dt / (brakeTarget > ctrl.brakePress ? B.response : 0.05)));
    if (ctrl.brakePress < 1e-3 && !brakeTarget) ctrl.brakePress = 0;
    const pedal = ctrl.brakePress;

    // esterço: limitado com a velocidade; contra-esterço automático (forte no drift, leve no normal)
    const slipDen = Math.max(absLong, 1.5);
    const bodySlip = clamp(Math.atan2(vLat, Math.max(absLong, 2)), -0.8, 0.8);
    let steerLimit = Math.min(0.6, 0.17 + 28 / (speed * speed + 30));
    // drift: com a traseira escorregando, o volante ganha curso proporcional à deriva (dá para
    // contra-esterçar de verdade ou fechar mais o drift) e o contra-esterço automático só age com o
    // volante solto, sumindo conforme o jogador esterça: quem manda nas rodas é o jogador
    const userSteer = Math.abs(ctrl.steerInput);
    if (drift && vLong > 3) steerLimit = Math.max(steerLimit, Math.min(0.55, Math.abs(bodySlip) * 1.1 + 0.12));
    if (direct) steerLimit = FULL_LOCK + (steerLimit - FULL_LOCK) * clamp(input.speedSens ?? 0.6, 0, 1);
    const assist = direct ? clamp(input.assist ?? 0.5, 0, 1) : 1;
    let steer = -ctrl.steerInput * steerLimit * (hbOn ? 0.65 : 1);
    if (vLong > 3) steer += assist * (drift ? 0.9 * (1 - userSteer) : 0.3) * bodySlip * Math.min(1, vLong / 8);
    steer = clamp(steer, -0.55, 0.55);
    K.steer = -steer;

    // cargas por eixo (a transferência depende da altura do centro de gravidade e da suspensão), motor e forças
    // a transferência vem da força específica (aceleração - gravidade): parado na ladeira, os freios seguram o peso e a
    // carga vai para o eixo de baixo; descendo solto, não há transferência
    const tMax = P.transferMax ?? 2e3;
    const transfer = clamp(mass * (terrain ? K.ax - gLong : K.ax) * (P.transferHeight ?? 0.35) / wb, -tMax, tMax);
    const loadF = (terrain ? staticFront * cosSlope : staticFront) - transfer, loadR = (terrain ? staticRear * cosSlope : staticRear) + transfer;
    const wheelRpm = rpmAt(ctrl.gear, vLong);
    const idle = E ? E.idle : 900, cut = E ? E.limiter : 7200, eff = E ? E.driveline : 0.9;
    const jets = ctrl.tuning?.thrusters;
    // propulsores: acima do corte na marcha engatada, embreagem aberta (sem tração do motor nem freio-motor);
    // freio de mão puxado com tração traseira: idem
    const freewheel = (!!jets && ctrl.gear >= 1 && wheelRpm > cut) || (clutchOpen && ctrl.gear !== 0);
    const ratio = freewheel ? 0 : ratios[ctrl.gear + 1];
    // em ponto morto o giro sobe livre; engrenado, o giro mínimo de arrancada é o da embreagem patinando (e, com
    // torque demais para ela, o motor dispara acima das rodas: clutchFlare)
    const engineRpm = ctrl.gear === 0 || freewheel ? idle + throttle * (cut - 100 - idle)
      : Math.max(wheelRpm + Math.min(ctrl.clutchFlare, Math.max(0, cut - 100 - wheelRpm)), idle + throttle * ((E ? E.launchRpm : 3500) - idle));
    const limiter = clamp((cut - engineRpm) / (E ? 150 : 400), 0, 1);
    const engaged = ratio !== 0 && ctrl.shiftTimer <= 0;
    let power = 1, torque;
    if (E) torque = engineTorque(ctrl, E, throttle, engineRpm, engaged, dt);
    else {
      // física antiga: curva genérica; turbo e nitro (Tuning.js) multiplicam o torque (sem tunagem, 1)
      if (ctrl.tuning) power = powerMultiplier(ctrl, throttle, engineRpm, engaged, dt);
      torque = P.maxTorque * Math.max(0.25, 1 - ((engineRpm - 4800) / 4200) ** 2) * power;
    }
    // embreagem: passa no máximo o torque que aguenta; o resto faz o motor disparar (patinando) até o corte de giro,
    // que segura o motor ali entregando o que a embreagem deixa passar
    const engineOut = torque * throttle * limiter;
    const slipping = engaged && engineOut > C.clutch.cap;
    const shaft = slipping ? C.clutch.cap : engineOut;
    const flare = slipping ? Math.min(1500, (engineOut / C.clutch.cap - 1) * 2500) : 0;
    ctrl.clutchFlare += (flare - ctrl.clutchFlare) * Math.min(1, dt * 6);
    ctrl.clutchSlipping = slipping;
    let drive = ratio === 0 || ctrl.shiftTimer > 0 ? 0 : Math.sign(ratio) * shaft * Math.abs(ratio) * eff / R;
    if (ctrl.gear === -1) { drive *= 0.6; if (vLong < -12) drive = 0; }
    // limitador de velocidade da ECU original (Mustang GT)
    if (E?.speedLimit && drive > 0) drive *= clamp(E.speedLimit / 3.6 - vLong, 0, 1);
    const capF = 1.3 * grip * loadF * C.gripF, capR = 1.3 * grip * loadR * C.gripR;
    // tração dianteira: a força fica limitada pela aderência do eixo da frente (que alivia ao acelerar)
    if (drive > 0 && (E ? E.fwd : power > 1 && ctrl.tuning.fwd)) drive = Math.max(E ? 0 : drive / power, Math.min(drive, 0.9 * capF));

    // controle de tração (modo normal): respeita o círculo de atrito do eixo motriz e corta torque se a traseira escorrega
    K.tc = false;
    if (!drift && drive > 0 && !hbOn) {
      const fy = fwd ? K.fyFront || 0 : K.fyRear || 0, cap = 1.2 * grip * (fwd ? loadF * C.gripF : loadR * C.gripR);
      const limit = Math.sqrt(Math.max(0, cap * cap - fy * fy));
      let cut = K.escCut || 1;
      const rearSlip = Math.abs(K.slipAngleRear || 0);
      if (rearSlip > 0.12) cut *= clamp(1 - (rearSlip - 0.12) / 0.1, 0.25, 1);
      const limited = Math.min(drive * cut, Math.max(limit, 350));
      if (limited < drive - 1) K.tc = true;
      drive = limited;
    }
    // potência na saída do motor (W): torque que chega às rodas convertido de volta × giro (consumo de combustível);
    // com a embreagem patinando o motor entrega tudo (e o excesso vira calor no disco)
    ctrl.enginePower = ratio === 0 ? 0 : slipping ? torque * throttle * engineRpm * Math.PI / 30
      : Math.abs(drive) * R / (Math.abs(ratio) * eff) * engineRpm * Math.PI / 30;
    // freio-motor: atrito e bombeamento com a borboleta fechada (motor modelado) e o corte acima do limite
    const engineBrake = ratio === 0 ? 0 : -dir * longFade * ((1 - throttle) * (E ? lookup(E.table, E.table.brake, wheelRpm) * Math.abs(ratio) / R : 150 + wheelRpm * 0.12) + Math.max(0, wheelRpm - cut) * 1.5);
    ctrl.rpm += ((!running ? 0 : slipping ? Math.min(cut, wheelRpm + ctrl.clutchFlare) : engineRpm) - ctrl.rpm) * Math.min(1, dt * 10);
    const rolling = (E ? E.crr * mass * GRAVITY + 0.6 * E.cda * vLong * vLong : (P.rollingResistance ?? 150) + (P.aeroDrag ?? 0.42) * vLong * vLong);
    const resistance = -dir * longFade * (rolling + (T.crr - 1) * (E ? E.crr * mass * GRAVITY : P.rollingResistance ?? 150) + (surface.onRoad ? 0 : 900));
    // ultra propulsores: só com marcha à frente (ou ponto morto) e o acelerador apertado
    const thrust = jets ? thrusterStep(ctrl, jets, P, vLong, ctrl.gear >= 0 ? +accel || 0 : 0, surface.onRoad, dt) : 0;

    // ---- freio de pé: força nos dois eixos pelo balanço; cada eixo até 90% do que o pneu aguenta (ABS)
    const padMu = padFriction(B, ctrl.brakeTemp, absLong);
    const pedalF = pedal * (P.brakeForce ?? B.force) * padMu;
    const footF = Math.min(pedalF * B.bias, 0.9 * capF), footR = Math.min(pedalF * (1 - B.bias), 0.9 * capR);
    // ---- freio de mão: só nas rodas traseiras, sem ABS. Trava quando a força passa do que sobra para o pneu no
    // sentido longitudinal (o círculo de atrito: a força lateral que ele já faz come parte); destrava quando cai
    // abaixo do atrito de deslizamento (pneu travado escorrega com ~78% da aderência de pico)
    const hbF = ctrl.hbPress * H.force * (1 - 0.08 * Math.min(1, absLong / 50));
    const latUse = Math.min(0.95, Math.abs(K.fyRear || 0) / Math.max(1, grip * loadR * C.gripR));
    const longAvail = capR * Math.sqrt(1 - latUse * latUse);
    const driveRear = fwd ? 0 : drive;
    const rearDemand = hbF + footR - Math.max(0, driveRear * dir);
    if (!K.rearLocked) K.rearLocked = hbF > 1 && absLong > 0.4 && rearDemand > longAvail;
    else if (rearDemand < 0.78 * capR * Math.sqrt(1 - latUse * latUse) || hbF < 1 || absLong < 0.2) K.rearLocked = false;
    const locked = K.rearLocked;

    const driveF = fwd ? drive : 0;
    const longF = clamp(driveF - dir * longFade * footF, -0.9 * capF, 0.9 * capF);
    let longR = locked ? 0 : clamp(driveRear - dir * longFade * (footR + hbF), -0.9 * capR, 0.9 * capR);

    // calor nos freios (a energia que eles dissipam) e arrefecimento pelo ar (mais rápido andando)
    const heat = (footF + footR + (locked ? 0 : hbF)) * absLong;
    ctrl.brakeTemp += (heat / B.heatCap - (ctrl.brakeTemp - 30) * B.cool * (1 + absLong / 40)) * dt;

    // forças laterais (círculo de atrito) e ângulos de deriva; a suspensão firme segura a cambagem em curva
    const slipLoss = 1 - 0.25 * clamp((Math.abs(bodySlip) - 0.1) / 0.4, 0, 1);
    const camber = 1 + S.camber * Math.min(1, Math.abs(K.ay || 0) / 8);
    const latCapF = Math.max(0.25 * grip * loadF, grip * loadF * Math.sqrt(Math.max(0, 1 - (longF / capF) ** 2))) * slipLoss * C.gripF * camber;
    const latCapR = Math.max(0.2 * grip * loadR, grip * loadR * Math.sqrt(Math.max(0, 1 - (longR / capR) ** 2))) * slipLoss * C.gripR * camber;
    const slipF = Math.atan((vLat + cgF * yaw) / slipDen) - dir * steer;
    const slipR = Math.atan((vLat - cgR * yaw) / slipDen);
    // comprimento de relaxação (~0,35 m; menor com suspensão firme): o pneu leva um instante para responder (modo normal)
    const relax = Math.min(1, speed * dt / (0.35 * S.relax) + 0.02);
    const aF = drift ? slipF : (K.slipAngleFront += (slipF - K.slipAngleFront) * relax);
    const aR = drift ? slipR : (K.slipAngleRear += (slipR - K.slipAngleRear) * relax);
    const latF = (drift ? tireDrift(latCapF, 1.4, aF * T.stiff) : -latCapF * Math.sin(1.3 * Math.atan(9.5 * T.stiff * aF))) * latFade;
    let latR = (drift ? tireDrift(latCapR, 1.45, aR * T.stiff) : -latCapR * 1.06 * Math.sin(1.22 * Math.atan(10 * T.stiff * aR))) * latFade;
    if (locked) {
      // pneus traseiros travados: deslizam, e a força (atrito de deslizamento) é contrária à velocidade do contato
      // deles: freia o carro e quase não segura a traseira de lado (ela sai e o carro gira com o volante)
      const vtr = vLat - cgR * yaw, vr = Math.max(0.5, Math.hypot(vLong, vtr)), Fk = 0.78 * capR;
      longR = -Fk * vLong / vr * longFade;
      latR = -Fk * vtr / vr * latFade;
    }

    // integração no referencial do carro
    const cs = Math.cos(steer), sn = Math.sin(steer);
    // massa equivalente: o motor (engrenado) e as rodas também precisam ser acelerados
    const massLong = E ? mass + ((engaged ? E.inertia * ratio * ratio : 0) + 4 * E.wheelInertia) / (R * R) : mass;
    let forceLong = longF * cs - latF * sn + longR + resistance + engineBrake + thrust;
    let accLat = (latF * cs + longF * sn + latR) / mass;
    let held = false, heldBrakes = false;
    if (terrain) {
      // parado na ladeira sem acelerar: os freios (de pé ou de mão, até o limite dos pneus) e a resistência ao
      // rolamento seguram o peso; numa rampa mais forte que isso, ou acelerando, a gravidade age e o carro desce
      const brakes = (pedal > 0.15 ? footF + footR : 0) + (hbOn ? Math.min(hbF, capR) : 0);
      const roll0 = (E ? E.crr * mass * GRAVITY : P.rollingResistance ?? 150) * T.crr + (surface.onRoad ? 0 : 900);
      heldBrakes = brakes > 0;
      // trava de estacionamento (automático) ou motor parado com marcha engatada (manual): seguram pelo eixo motriz
      const driveline = ctrl.parked ? 0.9 * (fwd ? capF : capR)
        : !running && ratio !== 0 ? Math.min(fwd ? capF : capR, (E ? lookup(E.table, E.table.brake, idle) * COMPRESSION_HOLD : 90) * Math.abs(ratio) / R) : 0;
      held = !throttle && absLong < (heldBrakes ? (K.held ? 1 : 0.5) : 0.3) && Math.abs(mass * gLong) <= brakes + roll0 + driveline;
      K.held = held;
      if (!held) forceLong += mass * gLong;
      // de lado: parado, os pneus seguram o carro (a força lateral do modelo de deriva some em baixa velocidade)
      accLat += gLat * latFade;
    }
    const accLong = forceLong / massLong;
    const nl = vLong + accLong * dt, nt = vLat + accLat * dt, rc = Math.cos(yaw * dt), rs = Math.sin(yaw * dt);
    yaw += (cgF * (latF * cs + longF * sn) - cgR * latR) / P.yawInertia * dt;
    vLong = nl * rc + nt * rs;
    vLat = nt * rc - nl * rs;

    // controle de estabilidade (modo normal): compara a guinada com a do modelo de referência
    K.fyRear = latR;
    K.fyFront = latF;
    K.esc = false;
    K.escCut = 1;
    if (!drift && !hbOn && vLong > 3) {
      const limit = 1.2 * GRAVITY * grip / Math.max(vLong, 3);
      const ref = clamp(vLong * steer / (wb * (1 + vLong * vLong / 420)), -limit, limit);
      const excess = Math.abs(yaw) - Math.abs(ref) - 0.06;
      const opposite = Math.sign(yaw) !== Math.sign(ref) && Math.abs(yaw) > 0.08;
      if (excess > 0 || opposite) {
        const k = clamp((opposite ? Math.abs(yaw) : excess) / 0.15, 0, 1);
        yaw -= (yaw - ref) * Math.min(1, dt * 6) * k;
        vLong -= Math.min(Math.max(vLong, 0), 1.4 * k * dt);
        vLat *= Math.exp(-1.5 * k * dt);
        K.esc = true;
        K.escCut = clamp(1 - k * 0.6, 0.3, 1);
      }
    }

    if (held) vLong *= Math.exp(-(heldBrakes ? 30 : 4) * dt);   // freios ou rolamento segurando o carro na rampa
    // parada suave em baixa velocidade
    yaw *= Math.exp(-0.3 * dt);
    const stop = hbOn && throttle ? 0 : Math.max(0, 1 - speed / 2.5);
    vLat *= Math.exp(-8 * stop * dt);
    yaw *= Math.exp(-6 * stop * dt);
    if (!throttle && !braking && speed < 0.3) {
      if (!terrain || held) vLong *= Math.exp(-4 * dt);   // no relevo, solto numa rampa forte, ele não para: desce
      vLat *= Math.exp(-4 * dt);
    }
    yaw = clamp(yaw, -7, 7);
    K.r = yaw;
    K.h += yaw * dt;

    const s2 = Math.sin(K.h), c2 = Math.cos(K.h);
    K.vx = s2 * vLong + c2 * vLat;
    K.vz = c2 * vLong - s2 * vLat;
    K.x += K.vx * dt;
    K.z += K.vz * dt;
    if (map.surfaceHeight) PhysicsSystem.#wheelSteps(ctrl, map, dt, staticFront, staticRear);

    CollisionSystem.vehicleVsObstacles(K, map);
    map.collideVehicle(K, surface, ctrl.config?.bodyHalfSize);
    if (P.collisionPoints && map.collideBody) PhysicsSystem.#collideAlongBody(K, P.collisionPoints, map);

    K.ax = accLong;
    K.ay = accLat;
    K.vf = vLong;
    K.loadF = loadF, K.loadR = loadR;
    // inclinação da carroceria pela força específica (menor com molas firmes); a da rampa vem da suspensão
    const specLong = terrain ? accLong - gLong : accLong, specLat = terrain ? accLat - gLat : accLat;
    K.pitch += (clamp(-specLong * 0.004 * S.roll, -0.05, 0.05) - K.pitch) * Math.min(1, dt * 6);
    K.roll += (clamp(specLat * 0.0025 * S.roll, -0.07, 0.07) - K.roll) * Math.min(1, dt * 6);
    ctrl.throttle = throttle;
    K.brake = !!brake;
    K.reverse = vLong < -0.5;

    // escorregamento de cada eixo (para marcas de pneu e fumaça)
    const slipAmount = a => clamp((Math.abs(a) - 0.13) / 0.14, 0, 1) * latFade;
    let front = slipAmount(slipF), rear = slipAmount(slipR);
    if (locked && speed > 2) rear = 1;
    else if (hbOn && speed > 2) rear = Math.max(rear, 0.5 * clamp(rearDemand / Math.max(1, longAvail), 0, 1));
    if (throttle > 0 && Math.abs(drive) > 0.88 * (fwd ? capF : capR) && absLong < 14) fwd ? (front = Math.max(front, 0.6)) : (rear = Math.max(rear, 0.6));
    if (pedal > 0.5 && absLong > 18) front = Math.max(front, 0.35 * pedal), rear = Math.max(rear, 0.5 * pedal);
    K.slipFront = front;
    K.slipRear = rear;

    map.updateProgress(K);
    ctrl.engineSound = 0.25 + 0.75 * clamp(ctrl.rpm / (E ? E.limiter * 0.97 : 7e3), 0, 1.05);
  }

  /**
   * Carros compridos (caminhão): além do centro, a carroceria também bate nas construções em outros pontos ao longo
   * do carro (z em metros, a partir do centro). Cada ponto é um círculo como o do centro; a correção move o carro todo.
   * Cada ponto leva a altura do carro (groundY): sem ela, num viaduto (a rampa do posto da rodovia) o ponto era testado
   * no chão, embaixo dele, e a mureta da ponte lá embaixo empurrava o caminhão para fora da rampa.
   */
  static #collideAlongBody(K, points, map) {
    const sh = Math.sin(K.h), ch = Math.cos(K.h), body = _body;
    for (const dz of points) {
      const px = K.x + sh * dz, pz = K.z + ch * dz;
      body.x = px, body.z = pz, body.vx = K.vx, body.vz = K.vz, body.r = K.r, body.groundY = K.groundY ?? 0;
      map.collideBody(body);
      K.x += body.x - px;
      K.z += body.z - pz;
      K.vx = body.vx, K.vz = body.vz, K.r = body.r;
    }
  }

  /**
   * Meio-fio, rampas e degraus, roda por roda: cada pneu (círculo no sentido em que a roda anda) sobe ou
   * desce o piso embaixo dele. Subir custa o trabalho de erguer o peso daquela roda (força = peso x
   * inclinação do contorno do pneu: devagar, o motor precisa empurrar) mais a perda do impacto, que cresce
   * com a velocidade e com a altura do degrau. Descer devolve parte da energia e dá um tranco menor. As
   * forças entram no ponto de cada roda: bater só com um lado no meio-fio também gira o carro.
   */
  static #wheelSteps(ctrl, map, dt, staticFront, staticRear) {
    const K = ctrl.state, P = ctrl.physics, m = P.mass, harsh = ctrl.chassis?.suspension.harsh ?? 1;
    if (ctrl.groundMap !== map) {                   // funções presas ao mapa atual (sem alocar a cada passo)
      ctrl.groundMap = map;
      // andares: o piso perto da altura do carro. Com relevo, só o piso LOCAL (sem o terreno): a rampa do terreno já
      // entra como gravidade em step(); aqui ficam os degraus (meio-fio, rampas e andares dos extras)
      const T = map.terrain?.active ? map.terrain : null;
      ctrl.groundAt = T ? (x, z) => map.surfaceHeight(x, z, K.groundY) - T.heightAt(x, z) : (x, z) => map.surfaceHeight(x, z, K.groundY);
      ctrl.normalAt = map.curbNormal ? (x, z, o) => map.curbNormal(x, z, o) : null;
      ctrl.wheelX = undefined;
    }
    const ga = ctrl.groundAt;
    const prev = ctrl.wheelGround || (ctrl.wheelGround = new Float64Array(4).fill(NaN));
    const jumped = ctrl.wheelX === undefined || Math.hypot(K.x - ctrl.wheelX, K.z - ctrl.wheelZ) > 3;
    ctrl.wheelX = K.x, ctrl.wheelZ = K.z;
    if (jumped) prev.fill(NaN);
    const half = (P.trackWidth || 1.45) / 2, Rf = (P.wheelRadiusFront ?? P.wheelRadius) * 1.5, Rr = (P.wheelRadiusRear ?? P.wheelRadius) * 1.5;     // pneu deformável: contorno mais suave que o aro
    const sh = Math.sin(K.h), ch = Math.cos(K.h);
    let vLong = K.vx * sh + K.vz * ch, vLat = K.vx * ch - K.vz * sh, jl = 0, jt = 0, torque = 0;
    for (let i = 0; i < 4; i++) {
      const front = i < 2, long = front ? P.cgToFront : -P.cgToRear, lat = i % 2 ? -half : half;
      const x = K.x + lat * ch + long * sh, z = K.z - lat * sh + long * ch;
      // velocidade da roda no referencial do carro (translação + giro) e direção em que ela anda
      const vl = vLong - K.r * lat, vt = vLat + K.r * long, speed = Math.hypot(vl, vt);
      const cl = speed > 0.3 ? vl / speed : (vl < 0 ? -1 : 1), ct = speed > 0.3 ? vt / speed : 0;
      const ux = cl * sh + ct * ch, uz = cl * ch - ct * sh;
      // de lado o pneu é mais "quadrado": contorno mais curto (a quina pega seco numa derrapada)
      const Ru = contourRadius(ctrl.normalAt, x, z, ux, uz, (front ? Rf : Rr) * (0.45 + 0.55 * Math.abs(cl)), _n);
      const g = contactHeight(ga, x, z, ux, uz, Ru);
      const before = prev[i];
      prev[i] = g;
      const d = g - before;
      if (!(Math.abs(d) > 1e-5) || Math.abs(d) > 0.5 || speed < 0.05) continue;
      const load = (front ? staticFront : staticRear) / 2, mi = m / 4, s = Math.max(speed, 0.3);
      // impulso contra o movimento da roda: trabalho para erguer o peso + perda no impacto. O impacto é de
      // degrau (meio-fio, quina): numa rampa lisa (inclinação de até ~15% entre um passo e outro) não há
      // pancada, só o peso a erguer (ou que ajuda, descendo)
      const steep = Math.abs(d) / Math.max(1e-4, speed * dt), impact = clamp((steep - 0.15) / 0.25, 0, 1);
      // suspensão firme repassa mais do tranco (perde mais velocidade no meio-fio)
      let J = load * d / s + impact * (d > 0 ? 0.8 : 0.25) * harsh * mi * Math.abs(d) / Ru * speed;
      J = clamp(J, -mi * 0.6, mi * speed);          // no máximo para a roda (não devolve o carro para trás)
      const Jl = -J * cl, Jt = -J * ct;
      jl += Jl, jt += Jt;
      torque += long * Jt - lat * Jl;
    }
    if (!jl && !jt) return;
    vLong += jl / m, vLat += jt / m;
    K.r += torque / P.yawInertia;
    K.vx = sh * vLong + ch * vLat;
    K.vz = ch * vLong - sh * vLat;
    K.curbHit = Math.max(K.curbHit || 0, Math.hypot(jl, jt) / m);   // para som/tremida da câmera (m/s perdidos)
  }
}
