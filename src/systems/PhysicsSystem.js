import { clamp } from '../utils/MathUtils.js';
import { GRAVITY } from '../utils/Constants.js';
import { CollisionSystem } from './CollisionSystem.js';
import { powerMultiplier, engineTorque } from '../vehicles/Tuning.js';
import { thrusterStep } from '../vehicles/Thrusters.js';
import { lookup } from '../vehicles/engine/EngineModel.js';
import { contactHeight, contourRadius } from '../vehicles/TireContact.js';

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
 * Ultra propulsores (caminhão, vehicles/Thrusters.js): empuxo direto no chassi, somado às forças sem passar pelos
 * pneus. Com eles instalados, acima do corte de giro na marcha engatada a embreagem abre (o motor fica como em
 * ponto morto): o jato leva o caminhão além do que as marchas alcançam sem o motor frear ou estourar o giro.
 */
const tireDrift = (load, shape, slip) => -load * Math.sin(shape * Math.atan(11 * slip));
const surface = { onRoad: true, distance: 0, height: 0 };   // reaproveitado a cada passo (sem alocação)
const _n = { nx: 0, nz: 0 };
const _body = { x: 0, z: 0, vx: 0, vz: 0, r: 0, groundY: 0 };   // ponto de colisão auxiliar (collisionPoints)
// esterço direto (volante): o filtro do teclado (taxa 6/s) atrasaria o contra-esterço; aqui só suaviza a quantização
const STEER_DIRECT_RATE = 50;
const FULL_LOCK = 0.55;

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
    const K = ctrl.state, P = ctrl.physics, drift = ctrl.driftMode, E = ctrl.engine;
    const mass = P.mass, wb = P.wheelbase, cgF = P.cgToFront, cgR = P.cgToRear, R = P.wheelRadius, ratios = P.gearRatios;
    const staticFront = mass * GRAVITY * cgR / wb, staticRear = mass * GRAVITY * cgF / wb;
    const rpmAt = (gear, v) => Math.abs(v) / R * Math.abs(ratios[gear + 1]) * 9.549;

    const accel = input.accel, brake = input.brake, handbrake = input.handbrake;
    const direct = !!input.steerDirect;
    ctrl.steerInput += (input.steer - ctrl.steerInput) * Math.min(1, dt * (direct ? STEER_DIRECT_RATE : input.steer ? 6 : 10));
    ctrl.shiftTimer = Math.max(0, ctrl.shiftTimer - dt);
    ctrl.autoShiftTimer = Math.max(0, ctrl.autoShiftTimer - dt);

    const sinH = Math.sin(K.h), cosH = Math.cos(K.h);
    let vLong = K.vx * sinH + K.vz * cosH, vLat = K.vx * cosH - K.vz * sinH, yaw = K.r;
    const speed = Math.hypot(vLong, vLat);
    surface.height = 0;
    map.surfaceUnder(K, surface);
    // altura do piso sob o carro (o asfalto é desenhado um pouco acima do chão): sem isso os pneus afundam
    K.groundY = K.groundY === undefined ? surface.height : K.groundY + (surface.height - K.groundY) * Math.min(1, dt * 15);
    const grip = surface.onRoad ? 1.15 : 0.7;
    const dir = vLong >= 0 ? 1 : -1, absLong = Math.abs(vLong);
    const latFade = Math.min(1, speed / 1.5), longFade = Math.min(1, absLong / 0.5);
    const hb = handbrake ? 1 : 0;

    // câmbio automático
    if (!ctrl.manual) {
      // volante (manualReverse): a ré só entra por escolha do jogador; o ponto morto ainda engata a 1ª ao acelerar
      if (ctrl.gear < 1 && accel && vLong > -1.5 && (!input.manualReverse || ctrl.gear === 0)) ctrl.setGear(1);
      else if (brake && !accel && vLong < 1.5 && ctrl.gear !== -1 && !input.manualReverse) ctrl.setGear(-1);
      if (ctrl.gear >= 1 && ctrl.autoShiftTimer <= 0) {
        const rpm = rpmAt(ctrl.gear, speed), S = E?.shift, top = ctrl.gear >= ratios.length - 2;
        if (S) {
          // motor modelado: como um automático de verdade, a troca depende do pé. Pé no fundo troca no giro de
          // melhor aceleração; acelerando de leve (ou sem acelerar) troca cedo, desde que o giro na marcha de
          // cima não fique baixo demais; reduz só com o giro baixo ou com o pé no fundo (kickdown)
          const pedal = Math.min(1, +accel || 0), up = S.cruise + (S.up[ctrl.gear] - S.cruise) * pedal * pedal;
          if (!top && rpm > up && rpmAt(ctrl.gear + 1, speed) > S.downLow + 300) ctrl.setGear(ctrl.gear + 1), ctrl.autoShiftTimer = 0.5;
          else if (ctrl.gear > 1 && (rpm < S.downLow || (pedal > 0.85 && rpm < S.kick && rpmAt(ctrl.gear - 1, speed) < S.up[ctrl.gear - 1] - 300))) ctrl.setGear(ctrl.gear - 1), ctrl.autoShiftTimer = 0.5;
        } else {
          if (!top && rpm > 6300) ctrl.setGear(ctrl.gear + 1), ctrl.autoShiftTimer = 0.5;
          else if (ctrl.gear > 1 && (rpm < 2e3 || (accel && rpm < 3200 && rpmAt(ctrl.gear - 1, speed) < 6e3))) ctrl.setGear(ctrl.gear - 1), ctrl.autoShiftTimer = 0.5;
        }
      }
    }
    let throttle = 0, braking = 0;
    if (ctrl.gear === -1 && input.manualReverse) {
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
    let steer = -ctrl.steerInput * steerLimit * (handbrake ? 0.65 : 1);
    if (vLong > 3) steer += assist * (drift ? 0.9 * (1 - userSteer) : 0.3) * bodySlip * Math.min(1, vLong / 8);
    steer = clamp(steer, -0.55, 0.55);
    K.steer = -steer;

    // cargas por eixo, motor e forças longitudinais
    const transfer = clamp(mass * K.ax * 0.35 / wb, -2e3, 2e3);
    const loadF = staticFront - transfer, loadR = staticRear + transfer;
    const wheelRpm = rpmAt(ctrl.gear, vLong);
    const idle = E ? E.idle : 900, cut = E ? E.limiter : 7200, eff = E ? E.driveline : 0.9;
    const jets = ctrl.tuning?.thrusters;
    // propulsores: acima do corte na marcha engatada, embreagem aberta (sem tração do motor nem freio-motor)
    const freewheel = !!jets && ctrl.gear >= 1 && wheelRpm > cut;
    const ratio = freewheel ? 0 : ratios[ctrl.gear + 1];
    // em ponto morto o giro sobe livre; engrenado, o giro mínimo de arrancada é o da embreagem patinando
    const engineRpm = ctrl.gear === 0 || freewheel ? idle + throttle * (cut - 100 - idle) : Math.max(wheelRpm, idle + throttle * ((E ? E.launchRpm : 3500) - idle));
    const limiter = clamp((cut - engineRpm) / (E ? 150 : 400), 0, 1);
    const engaged = ratio !== 0 && ctrl.shiftTimer <= 0;
    let power = 1, torque;
    if (E) torque = engineTorque(ctrl, E, throttle, engineRpm, engaged, dt);
    else {
      // física antiga: curva genérica; turbo e nitro (Tuning.js) multiplicam o torque (sem tunagem, 1)
      if (ctrl.tuning) power = powerMultiplier(ctrl, throttle, engineRpm, engaged, dt);
      torque = P.maxTorque * Math.max(0.25, 1 - ((engineRpm - 4800) / 4200) ** 2) * power;
    }
    let drive = ratio === 0 || ctrl.shiftTimer > 0 ? 0 : Math.sign(ratio) * torque * throttle * Math.abs(ratio) * eff / R * limiter;
    if (ctrl.gear === -1) { drive *= 0.6; if (vLong < -12) drive = 0; }
    // limitador de velocidade da ECU original (Mustang GT)
    if (E?.speedLimit && drive > 0) drive *= clamp(E.speedLimit / 3.6 - vLong, 0, 1);
    // tração dianteira: a força fica limitada pela aderência do eixo da frente (que alivia ao acelerar)
    if (drive > 0 && (E ? E.fwd : power > 1 && ctrl.tuning.fwd)) drive = Math.max(E ? 0 : drive / power, Math.min(drive, 0.9 * 1.3 * grip * loadF));

    // controle de tração (modo normal): respeita o círculo de atrito traseiro e corta torque se a traseira escorrega
    K.tc = false;
    if (!drift && drive > 0 && !handbrake) {
      const limit = Math.sqrt(Math.max(0, (1.2 * grip * loadR) ** 2 - (K.fyRear || 0) ** 2));
      let cut = K.escCut || 1;
      const rearSlip = Math.abs(K.slipAngleRear || 0);
      if (rearSlip > 0.12) cut *= clamp(1 - (rearSlip - 0.12) / 0.1, 0.25, 1);
      const limited = Math.min(drive * cut, Math.max(limit, 350));
      if (limited < drive - 1) K.tc = true;
      drive = limited;
    }
    // potência na saída do motor (W): torque que chega às rodas convertido de volta × giro (consumo de combustível)
    ctrl.enginePower = ratio === 0 ? 0 : Math.abs(drive) * R / (Math.abs(ratio) * eff) * engineRpm * Math.PI / 30;
    // freio-motor: atrito e bombeamento com a borboleta fechada (motor modelado) e o corte acima do limite
    const engineBrake = ratio === 0 ? 0 : -dir * longFade * ((1 - throttle) * (E ? lookup(E.table, E.table.brake, wheelRpm) * Math.abs(ratio) / R : 150 + wheelRpm * 0.12) + Math.max(0, wheelRpm - cut) * 1.5);
    ctrl.rpm += (engineRpm - ctrl.rpm) * Math.min(1, dt * 10);
    const rolling = E ? E.crr * mass * GRAVITY + 0.6 * E.cda * vLong * vLong : (P.rollingResistance ?? 150) + (P.aeroDrag ?? 0.42) * vLong * vLong;
    const resistance = -dir * longFade * (rolling + (surface.onRoad ? 0 : 900));
    // ultra propulsores: só com marcha à frente (ou ponto morto) e o acelerador apertado
    const thrust = jets ? thrusterStep(ctrl, jets, P, vLong, ctrl.gear >= 0 ? +accel || 0 : 0, surface.onRoad, dt) : 0;
    const brakeForce = -dir * longFade * braking * (P.brakeForce ?? 11e3);
    const capF = 1.3 * grip * loadF, capR = 1.3 * grip * loadR;
    const longF = clamp(brakeForce * 0.6, -0.9 * capF, 0.9 * capF);
    const longR = clamp(drive + brakeForce * 0.4 - dir * longFade * hb * 1500, -0.9 * capR, 0.9 * capR);

    // forças laterais (círculo de atrito) e ângulos de deriva
    const slipLoss = 1 - 0.25 * clamp((Math.abs(bodySlip) - 0.1) / 0.4, 0, 1);
    const latCapF = Math.max(0.25 * grip * loadF, grip * loadF * Math.sqrt(Math.max(0, 1 - (longF / capF) ** 2))) * slipLoss;
    const latCapR = Math.max(0.2 * grip * loadR, grip * loadR * Math.sqrt(Math.max(0, 1 - (longR / capR) ** 2))) * (hb ? (drift ? 0.6 : 0.75) : 1) * slipLoss;
    const slipF = Math.atan((vLat + cgF * yaw) / slipDen) - dir * steer;
    const slipR = Math.atan((vLat - cgR * yaw) / slipDen);
    // comprimento de relaxação (~0,35 m): o pneu leva um instante para responder (modo normal)
    const relax = Math.min(1, speed * dt / 0.35 + 0.02);
    const aF = drift ? slipF : (K.slipAngleFront += (slipF - K.slipAngleFront) * relax);
    const aR = drift ? slipR : (K.slipAngleRear += (slipR - K.slipAngleRear) * relax);
    const latF = (drift ? tireDrift(latCapF, 1.4, aF) : -latCapF * Math.sin(1.3 * Math.atan(9.5 * aF))) * latFade;
    const latR = (drift ? tireDrift(latCapR, 1.45, aR) : -latCapR * 1.06 * Math.sin(1.22 * Math.atan(10 * aR))) * latFade;

    // integração no referencial do carro
    const cs = Math.cos(steer), sn = Math.sin(steer);
    // massa equivalente: o motor (engrenado) e as rodas também precisam ser acelerados
    const massLong = E ? mass + ((engaged ? E.inertia * ratio * ratio : 0) + 4 * E.wheelInertia) / (R * R) : mass;
    const accLong = (longF * cs - latF * sn + longR + resistance + engineBrake + thrust) / massLong;
    const accLat = (latF * cs + longF * sn + latR) / mass;
    const nl = vLong + accLong * dt, nt = vLat + accLat * dt, rc = Math.cos(yaw * dt), rs = Math.sin(yaw * dt);
    yaw += (cgF * (latF * cs + longF * sn) - cgR * latR) / P.yawInertia * dt;
    vLong = nl * rc + nt * rs;
    vLat = nt * rc - nl * rs;

    // controle de estabilidade (modo normal): compara a guinada com a do modelo de referência
    K.fyRear = latR;
    K.esc = false;
    K.escCut = 1;
    if (!drift && !hb && vLong > 3) {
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

    // freio de mão em baixa velocidade e parada suave
    const handbrakeSlide = hb && speed < 14;
    if (handbrakeSlide) yaw -= ctrl.steerInput * (throttle ? 4 : 1.6) * (drift ? 1 : 0.5) * dt;
    yaw *= Math.exp(-(handbrakeSlide ? 1.2 : 0.3) * dt);
    const stop = hb && throttle ? 0 : Math.max(0, 1 - speed / 2.5);
    vLat *= Math.exp(-8 * stop * dt);
    yaw *= Math.exp(-6 * stop * dt);
    if (!throttle && !braking && speed < 0.3) vLong *= Math.exp(-4 * dt), vLat *= Math.exp(-4 * dt);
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
    map.collideVehicle(K, surface);
    if (P.collisionPoints && map.collideBody) PhysicsSystem.#collideAlongBody(K, P.collisionPoints, map);

    K.ax = accLong;
    K.ay = accLat;
    K.vf = vLong;
    K.pitch += (clamp(-accLong * 0.004, -0.05, 0.05) - K.pitch) * Math.min(1, dt * 6);
    K.roll += (clamp(accLat * 0.0025, -0.07, 0.07) - K.roll) * Math.min(1, dt * 6);
    ctrl.throttle = throttle;
    K.brake = !!brake;
    K.reverse = vLong < -0.5;

    // escorregamento de cada eixo (para marcas de pneu e fumaça)
    const slipAmount = a => clamp((Math.abs(a) - 0.13) / 0.14, 0, 1) * latFade;
    let front = slipAmount(slipF), rear = slipAmount(slipR);
    if (hb && speed > 2) rear = 1;
    if (throttle > 0 && Math.abs(drive) > 0.88 * capR && absLong < 14) rear = Math.max(rear, 0.6);
    if (braking && absLong > 18) front = Math.max(front, 0.35), rear = Math.max(rear, 0.5);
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
    const K = ctrl.state, P = ctrl.physics, m = P.mass;
    if (ctrl.groundMap !== map) {                   // funções presas ao mapa atual (sem alocar a cada passo)
      ctrl.groundMap = map;
      ctrl.groundAt = (x, z) => map.surfaceHeight(x, z, K.groundY);   // andares: o piso perto da altura do carro
      ctrl.normalAt = map.curbNormal ? (x, z, o) => map.curbNormal(x, z, o) : null;
      ctrl.wheelX = undefined;
    }
    const ga = ctrl.groundAt;
    const prev = ctrl.wheelGround || (ctrl.wheelGround = new Float64Array(4).fill(NaN));
    const jumped = ctrl.wheelX === undefined || Math.hypot(K.x - ctrl.wheelX, K.z - ctrl.wheelZ) > 3;
    ctrl.wheelX = K.x, ctrl.wheelZ = K.z;
    if (jumped) prev.fill(NaN);
    const half = (P.trackWidth || 1.45) / 2, R = P.wheelRadius * 1.5;     // pneu deformável: contorno mais suave que o aro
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
      const Ru = contourRadius(ctrl.normalAt, x, z, ux, uz, R * (0.45 + 0.55 * Math.abs(cl)), _n);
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
      let J = load * d / s + impact * (d > 0 ? 0.8 : 0.25) * mi * Math.abs(d) / Ru * speed;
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
