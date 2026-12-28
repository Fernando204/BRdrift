import { clamp } from '../utils/MathUtils.js';
import { GRAVITY } from '../utils/Constants.js';
import { CollisionSystem } from './CollisionSystem.js';
import { powerMultiplier, engineTorque } from '../vehicles/Tuning.js';
import { thrusterStep } from '../vehicles/Thrusters.js';
import { lookup } from '../vehicles/engine/EngineModel.js';
import { contactHeight, contourRadius } from '../vehicles/TireContact.js';
import { padFriction } from '../vehicles/Chassis.js';
import { tire, tireForce, tireCurve, loadFactor, MU_LONG, ALPHA_PEAK, SLIP_FLOOR } from '../vehicles/TireModel.js';
import { axle, solveAxle } from '../vehicles/Differential.js';

/**
 * Dinâmica do carro: quatro rodas com rotação própria, pneus com escorregamento combinado (TireModel.js), transferência
 * de carga entre eixos e lados, diferencial (Differential.js), motor/câmbio e, no modo normal, controle de tração (TC)
 * e de estabilidade (ESC).
 *
 * O caminho da força: motor → embreagem → câmbio → diferencial → rodas. Cada roda acelera pelo torque que recebe menos o
 * que o chão e o freio seguram; a força no chão nasce da diferença entre a velocidade dela e a do carro e do ângulo em
 * que ela anda. O carro só acelera, freia e gira pela soma dessas quatro forças: o ângulo de drift é consequência, e
 * nada alinha o carro com a direção em que ele anda. O modo drift não muda a aderência nem empurra o carro: desliga TC
 * e ESC, dá mais curso ao contra-esterço e deixa as rodas soltas seguirem parte da deriva (cáster).
 *
 * Os números foram calibrados no jogo; mude com cuidado, teste nos dois modos (test/DriftPhysics.test.js) e gere de novo
 * os tempos das corridas e as classes (tools/gerar_corridas.mjs e tools/gerar_classes.mjs).
 *
 * Motor e transmissão: nos carros com motor modelado (ctrl.engine, ver engine/EngineModel.js) o torque vem
 * da curva calculada para as peças instaladas, as trocas do câmbio automático, o giro de arrancada e o corte
 * de giro vêm do motor, o freio-motor do atrito e do bombeamento, e entram o rendimento da transmissão, a
 * inércia do motor (na coroa: I_motor·relação²) e das rodas, o arrasto (½·ρ·Cx·A·v²) e a resistência à rolagem do
 * carro. Quem não tem motor modelado usa uma curva de torque genérica. O giro do motor engrenado é o das rodas motrizes.
 *
 * Chassi (ctrl.chassis, vehicles/Chassis.js): massa, centro de gravidade e inércia com o motor instalado, pneus
 * (aderência, rigidez e rolagem do composto, sensibilidade à carga por eixo), suspensão e freios.
 *
 * Freio de pé: a pressão sobe com o tempo de resposta do sistema; a força (pastilha × disco × pinça × servo) é
 * dividida pelo balanço e cada roda vai até 90% do que o pneu aguenta (ABS). O atrito da pastilha cai com a
 * velocidade e acima da temperatura de fadiga (os discos esquentam com a energia que dissipam e esfriam com o
 * ar). Peso, transferência de carga e aderência entram pelo limite de cada eixo.
 *
 * Freio de mão: força só nas rodas traseiras, sem ABS. Se passar do que o pneu traseiro aguenta no sentido
 * longitudinal (o que sobra do círculo de atrito com a força lateral que ele já faz, e com a carga que saiu da
 * traseira na freada), as rodas travam: o pneu desliza com o atrito de deslizamento, contra a velocidade do
 * ponto de contato, freando o carro e soltando a traseira (inicia e corrige drift). Destrava quando a força cai
 * abaixo do atrito de deslizamento. Com tração traseira, a embreagem abre enquanto ele está puxado; ao soltar com o motor
 * girando alto, a energia do volante do motor vai para as rodas (o "chute" de embreagem).
 *
 * Tração: o torque vai para o eixo motriz (FWD, RWD ou os dois, AWD) e o diferencial o divide entre as duas rodas; no
 * modo normal o controle de tração limita o torque ao que os pneus aguentam. A embreagem transmite no máximo o torque que aguenta (acima disso patina e o motor dispara).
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
  tires: { mu: 1, stiff: 1, crr: 1, offroad: 1, curve: tireCurve() }, suspension: { roll: 1, relax: 1, camber: 0, harsh: 1 },
  brakes: { force: 11e3, bias: 0.6, response: 0.12, heatCap: 7700, cool: 1 / 80, fadeT: 380, coldBite: 1 },
  handbrake: { ratio: 0.85, force: 0, response: 0.15 }, clutch: { cap: Infinity }, gripF: 1, gripR: 1, tireF: 1, tireR: 1,
  wheelInertia: 0.9,
};
const FULL_LOCK = 0.55;
/** Ângulo máximo das rodas no modo drift (graus) do carro sem physics.steerLock; o kit de ângulo da oficina soma ao do carro. */
const DRIFT_LOCK = 39;
/** Quanto as rodas soltas seguem a direção em que a dianteira anda (cáster), no modo drift e no normal. */
const CASTER = 0.5, CASTER_NORMAL = 0.3;
/** 1/s: com volante, em quanto tempo as rodas acompanham a derrapada (~25 ms: são leves e nada as segura). */
const CASTER_RATE_WHEEL = 40;
/**
 * Volante, modo drift: o quanto o cáster resiste (rad) quando a mão leva as rodas para além da direção em que a dianteira
 * anda, onde essa resistência chega à metade (rad depois dessa direção) e em que largura ela cresce (rad). A mão nunca
 * perde mais que HOLD / (2 · HOLD_WIDTH) da sensibilidade (~60%): não há zona morta nem atraso.
 */
const HOLD = 0.175, HOLD_AT = 0.087, HOLD_WIDTH = 0.14;
/** Fração do corte de giro a partir da qual a borboleta meio aberta começa a faltar ar. */
const CHOKE_FROM = 0.45;
const MU_LAT = 1.05;             // aderência lateral de pico sobre a do piso (a transferência de carga em curva come o resto)
const ABS = 0.9, TC = 0.92;      // fração do pico longitudinal que o ABS e o controle de tração usam
const STEER_USE = 1.1;             // teclado e controle: quanto do ângulo da curva mais forte possível as mãos usam no modo normal
const ESC_SLIP = 2;               // 1/s: quanto a deriva corrige a guinada pedida ao controle de estabilidade
const RELAX = 0.35;              // m: comprimento de relaxação do pneu
const LOAD_LAG = 0.07;           // s: a carroceria leva um instante para passar o peso de um lado (ou eixo) para o outro
const OPEN = { preload: 15, power: 0.04, coast: 0.04 };       // diferencial aberto: só o atrito das engrenagens
// contas por roda (0 e 1 dianteiras, 2 e 3 traseiras; pares à esquerda), reaproveitadas a cada passo
const _vx = new Float64Array(4), _den = new Float64Array(4), _mu = new Float64Array(4), _brk = new Float64Array(4);
const _fx = new Float64Array(4), _fy = new Float64Array(4), _b = new Float64Array(4), _k = new Float64Array(4), _dfx = new Float64Array(4), _room = new Float64Array(4);
/** Motor parado: a compressão nos cilindros resiste mais do que o atrito dele girando em marcha lenta. */
const COMPRESSION_HOLD = 2.5;

export class PhysicsSystem {
  /**
   * Um passo de simulação.
   * @param ctrl   VehicleController
   * @param input  { accel, brake, handbrake, steer (-1..1) } já filtrado (sem motorista = tudo zerado).
   *               Volante: steerDirect (sem o filtro do teclado), speedSens (0 = ângulo de roda proporcional ao volante,
   *               1 = curso reduzido com a velocidade), assist (0..1, quanto as rodas acompanham a derrapada pelo cáster),
   *               steerMax (rad: limite do jogador para o ângulo das rodas; o do carro vale se for menor) e smoothing (0..1: até 0,1 s de filtro no volante).
   * @param map    mapa ativo (piso, obstáculos, limites)
   */
  static step(ctrl, input, map, dt) {
    const K = ctrl.state, P = ctrl.physics, drift = ctrl.driftMode && !P.leans, E = ctrl.engine, C = ctrl.chassis || NEUTRAL;
    const mass = P.mass, wb = P.wheelbase, cgF = P.cgToFront, cgR = P.cgToRear, R = P.wheelRadius, ratios = P.gearRatios;
    const staticFront = mass * GRAVITY * cgR / wb, staticRear = mass * GRAVITY * cgF / wb;
    const T = C.tires, S = C.suspension, B = C.brakes;
    const H = C.handbrake.force ? C.handbrake : { ...C.handbrake, force: C.handbrake.ratio * 1.3 * 1.15 * staticRear };
    if (ctrl.brakePress === undefined) ctrl.brakePress = ctrl.hbPress = ctrl.clutchFlare = 0, ctrl.brakeTemp = 40;
    const rpmAt = (gear, v) => Math.abs(v) / R * Math.abs(ratios[gear + 1]) * 9.549;
    const fwd = E ? E.fwd : ctrl.config?.tuning?.drivetrain === 'FWD';
    const awd = ctrl.config?.tuning?.drivetrain === 'AWD', shareF = awd ? P.awdFront ?? 0.4 : fwd ? 1 : 0;     // torque na frente
    const Rf = P.wheelRadiusFront ?? R, Rr = P.wheelRadiusRear ?? R;

    const running = ctrl.engineOn !== false;
    // pedal do teclado e da tela de toque no modo drift: o pé leva ~0,2 s para afundar e ~0,15 s para sair, então toques
    // curtos dosam o acelerador (gatilho e pedal de verdade já são progressivos e passam direto)
    let accel = input.accel;
    if (input.digitalPedal && drift) {
      const foot = Math.min(+ctrl.foot || 0, 1), want = +accel || 0;
      accel = want > foot ? Math.min(want, foot + dt * 5) : Math.max(want, foot - dt * 7);
    }
    ctrl.foot = accel;
    const brake = input.brake;
    const handbrake = Math.min(1, +input.handbrake || 0);
    const direct = !!input.steerDirect;
    ctrl.shiftTimer = Math.max(0, ctrl.shiftTimer - dt);
    ctrl.autoShiftTimer = Math.max(0, ctrl.autoShiftTimer - dt);

    const sinH = Math.sin(K.h), cosH = Math.cos(K.h);
    let vLong = K.vx * sinH + K.vz * cosH, vLat = K.vx * cosH - K.vz * sinH, yaw = K.r;
    const speed = Math.hypot(vLong, vLat);
    // mãos no volante (teclado e controle): numa derrapada o cáster puxa as rodas para o contra-esterço, então ir para esse
    // lado é bem mais rápido do que fechar a curva contra ele
    const slide = drift && vLong > 3 ? vLat / Math.max(speed, 3) : 0, withPull = clamp(-(input.steer - ctrl.steerInput) * slide * 6, 0, 1);
    ctrl.steerInput += (input.steer - ctrl.steerInput) * Math.min(1, dt * (direct ? 1 / (1 / STEER_DIRECT_RATE + 0.1 * clamp(input.smoothing ?? 0, 0, 1)) : (input.steer ? 6 : 10) + 8 * withPull));
    // relevo (map.terrain): a gravidade ao longo da rampa e a carga normal (cos) entram só onde há terreno; num
    // mapa plano nenhum destes termos é calculado e a física fica bit a bit a mesma (test/SlopePhysics.test.js)
    const terrain = map.terrain?.active ? map.terrain : null;
    let gLong = 0, gLat = 0, cosSlope = 1;
    if (terrain) {
      // aceleração da gravidade no plano (x, z) em que o modelo integra: -g * grad / (1 + |grad|^2)
      terrain.gradientAt(K.x, K.z, _grad, K.groundY);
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
        // giro pela velocidade do carro (patinando, não sobe de marcha), mas troca antes se o escorregamento normal dos
        // pneus já levou o motor até perto do corte
        const rolling = rpmAt(ctrl.gear, speed), slipped = clamp(ctrl.wheelRpm || 0, rolling, rolling * 1.05);
        const rpm = slipped > (E ? E.limiter - 150 : 7e3) ? slipped : rolling, Sh = E?.shift, top = ctrl.gear >= ratios.length - 2;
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

    // esterço: o curso diminui com a velocidade. No modo drift, com o carro de lado, o contra-esterço ganha curso (as
    // rodas podem passar um pouco da direção em que a dianteira anda); para dentro da derrapada o ganho é menor.
    // Nada aqui gira o carro: o ângulo das rodas só muda a força dos pneus dianteiros
    const bodySlip = Math.atan2(vLat, Math.max(absLong, 2));
    const travel = Math.atan2(vLat + cgF * yaw, Math.max(absLong, 0.8));       // para onde a dianteira anda (+ esquerda)
    const driftLock = (P.steerLock ?? DRIFT_LOCK) * Math.PI / 180;
    let steerLimit = Math.min(0.6, 0.17 + 28 / (speed * speed + 30));
    if (drift && vLong > 3) {
      const counter = -ctrl.steerInput * travel > 0, open = Math.min(1, Math.abs(bodySlip) / 0.12), turn = Math.abs(travel);
      steerLimit = Math.max(steerLimit, counter ? Math.min(driftLock, (turn * 1.15 + 0.1) * open) : Math.min(0.5, 0.17 + 0.35 * turn));
    }
    // modo normal com teclado ou controle: acima de ~40 km/h as mãos param onde os pneus da frente rendem mais, em vez de
    // passar do pico e fazer a frente arrastar (o volante de verdade não tem esse limite)
    if (!drift && !direct && vLong > 8) {
      const enough = STEER_USE * grip * GRAVITY * wb * (1 / (speed * speed) + 1 / 420);       // ângulo que pede a curva mais forte possível
      const room = Math.min(enough, 1.15 * ALPHA_PEAK / T.stiff - Math.sign(ctrl.steerInput) * travel);
      if (room < steerLimit) steerLimit += (Math.max(0.03, room) - steerLimit) * Math.min(1, (vLong - 8) / 6);
    }
    // volante: o ângulo das rodas é proporcional ao do volante, igual para os dois lados e com qualquer derrapagem (só diminui
    // com a velocidade, se o jogador quiser). O piloto sabe quanto cada grau da mão vale
    const lockLimit = Math.min(drift ? driftLock : FULL_LOCK, direct ? input.steerMax ?? Infinity : Infinity);
    if (direct) steerLimit = lockLimit + (Math.min(lockLimit, 0.17 + 28 / (speed * speed + 30)) - lockLimit) * clamp(input.speedSens ?? 0.6, 0, 1);
    // cáster: o avanço do ponto de contato puxa as rodas para a direção em que a dianteira anda, e o volante "corre" sozinho
    // numa derrapada. O jogo não consegue girar o volante do jogador, então a parte que correria entra direto nas rodas, e a
    // mão do jogador soma ou tira daí. Isso deixa as rodas perto da faixa em que os pneus da frente mudam a guinada: fora
    // dela (rodas apontadas para dentro da derrapada) eles estão saturados e esterçar mais ou menos não muda nada. Não gira
    // o carro: só muda o ângulo das rodas. Teclado e controle já têm o curso ligado à derrapada e soltam o cáster ao esterçar
    // perto do reto o atrito da caixa de direção segura as rodas: com cáster inteiro ali, o carro balançaria em alta
    const help = clamp(input.assist ?? 0.5, 0, 1), free = 0.4 + 0.6 * Math.min(1, Math.abs(travel) / 0.15);
    const follow = !drift ? CASTER_NORMAL * (direct ? help : 1) : direct ? (1 - (1 - help) ** 2.3) * free : CASTER * (1 - Math.min(1, Math.abs(ctrl.steerInput)));
    // no modo drift o cáster já vale inteiro a ~11 km/h: ele depende da força no pneu, não da velocidade, e é num zerinho
    // (10 a 25 km/h) que as rodas mais precisam acompanhar a frente do carro
    const pull = vLong > (drift ? 0.5 : 3) ? follow * clamp(travel, -0.8, 0.8) * Math.min(1, vLong / (drift ? 3 : 8)) : 0;
    K.caster = (K.caster || 0) + (pull - (K.caster || 0)) * (1 - Math.exp(-dt * (direct ? CASTER_RATE_WHEEL : 14)));
    let steer = -ctrl.steerInput * steerLimit * (hbOn && !drift ? 0.65 : 1) + K.caster;
    // o cáster puxa as rodas PARA a direção do movimento, então também resiste a quem as leva para além dela. Sem isso ele só
    // somava à mão: o contra-esterço contava em dobro, as rodas passavam da direção do movimento e a dianteira, que segurava a
    // curva, virava força total para o outro lado em poucos graus de volante. A resistência satura com o pneu (a força que
    // alinha a roda para de crescer quando ele desliza), então o curso todo continua ao alcance. Devagar (zerinho)
    // ou com o cáster desligado pelo jogador (só a mão) não entra
    if (direct && drift && vLong > 0) {
      const out = travel < 0 ? -1 : 1, past = (steer - travel) * out;
      const w = Math.min(1, 2 * help) * clamp((Math.abs(travel) - 0.05) / 0.15, 0, 1) * clamp((speed - 8) / 5, 0, 1);
      steer -= out * w * HOLD / 2 * (1 + Math.tanh((past - HOLD_AT) / HOLD_WIDTH));
    }
    steer = clamp(steer, -lockLimit, lockLimit);
    K.steer = -steer;

    // cargas por eixo (a transferência depende da altura do centro de gravidade e da suspensão), motor e forças
    // a transferência vem da força específica (aceleração - gravidade): parado na ladeira, os freios seguram o peso e a
    // carga vai para o eixo de baixo; descendo solto, não há transferência
    const tMax = P.transferMax ?? 2e3;
    const lag = 1 - Math.exp(-dt / (LOAD_LAG * S.relax));
    K.axLoad = (K.axLoad || 0) + ((terrain ? K.ax - gLong : K.ax) - (K.axLoad || 0)) * lag;
    K.ayLoad = (K.ayLoad || 0) + ((K.ay || 0) - (K.ayLoad || 0)) * lag;
    const transfer = clamp(mass * K.axLoad * (P.transferHeight ?? 0.35) / wb, -tMax, tMax);
    const loadF = (terrain ? staticFront * cosSlope : staticFront) - transfer, loadR = (terrain ? staticRear * cosSlope : staticRear) + transfer;
    // rotação de cada roda (rad/s). Quem pôs o carro noutra velocidade de fora (vaga, corrida, teste) encontra as rodas rolando
    let W = K.omega;
    if (!W) W = K.omega = new Float64Array(4), K.slipLat = new Float64Array(4), K.tireLat = new Float64Array(4), K.lastVx = Infinity;
    if (!(Math.abs(K.vx - K.lastVx) + Math.abs(K.vz - K.lastVz) < 3) || !Number.isFinite(W[0] + W[1] + W[2] + W[3])) {
      W[0] = W[1] = vLong / Rf, W[2] = W[3] = vLong / Rr;
      K.slipLat.fill(0), K.tireLat.fill(0);
    }
    // giro do motor engrenado: o da coroa do diferencial (média das rodas motrizes), não o da velocidade do carro
    const crown = awd ? shareF * (W[0] + W[1]) / 2 + (1 - shareF) * (W[2] + W[3]) / 2 : fwd ? (W[0] + W[1]) / 2 : (W[2] + W[3]) / 2;
    const wheelRpm = Math.abs(crown * ratios[ctrl.gear + 1]) * 9.549;
    ctrl.wheelRpm = wheelRpm;
    const idle = E ? E.idle : 900, cut = E ? E.limiter : 7200, eff = E ? E.driveline : 0.9;
    const jets = ctrl.tuning?.thrusters;
    // propulsores: acima do corte na marcha engatada, embreagem aberta (sem tração do motor nem freio-motor);
    // freio de mão puxado com tração traseira: idem
    const freewheel = (!!jets && ctrl.gear >= 1 && wheelRpm > cut) || (clutchOpen && ctrl.gear !== 0);
    const ratio = freewheel ? 0 : ratios[ctrl.gear + 1];
    // em ponto morto o giro sobe livre; engrenado, o giro mínimo de arrancada é o da embreagem patinando (e, com
    // torque demais para ela, o motor dispara acima das rodas: clutchFlare)
    const engineRpm = ctrl.gear === 0 || freewheel ? idle + throttle * (cut - 100 - idle)
      : Math.max(wheelRpm + Math.min(ctrl.clutchFlare, Math.max(0, cut - 100 - wheelRpm)), ctrl.kickRpm || 0, idle + throttle * ((E ? E.launchRpm : 3500) - idle));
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
    // borboleta: meio aberta ela deixa passar uma vazão de ar quase fixa. Com o giro baixo o motor enche do mesmo jeito; com o
    // giro alto falta ar e o torque cai. É isso que faz o pé escolher a velocidade em que as rodas patinam, em vez de elas
    // só agarrarem ou dispararem até o corte. Com o pé no fundo (ou o giro baixo) nada muda
    const breath = engineRpm / (cut * CHOKE_FROM), choke = Math.min(1, 2 * (1 - throttle));
    const pull01 = throttle * (breath > 1 ? 1 - choke + choke / breath : 1);
    const engineOut = torque * pull01 * limiter;
    let slipping = engaged && engineOut > C.clutch.cap;
    let shaft = slipping ? C.clutch.cap : engineOut;
    const flare = slipping ? Math.min(1500, (engineOut / C.clutch.cap - 1) * 2500) : 0;
    ctrl.clutchFlare += (flare - ctrl.clutchFlare) * Math.min(1, dt * 6);
    // soltou o freio de mão com o motor girando acima das rodas: a embreagem patina passando tudo o que aguenta até os
    // giros se encontrarem, e a energia do volante do motor vai para as rodas (o "chute" de embreagem)
    if (clutchOpen) ctrl.kickRpm = ctrl.rpm;
    else if (ctrl.kickRpm > 0) {
      const cap = Math.min(C.clutch.cap, 2.5 * (E ? E.peak.torque : P.maxTorque));
      ctrl.kickRpm += E ? (engineOut - cap) / E.inertia * dt * 9.549 : -Infinity;
      if (engaged && throttle > 0.2 && ctrl.kickRpm > wheelRpm + 50) shaft = cap, slipping = true;
      else ctrl.kickRpm = 0;
    }
    ctrl.clutchSlipping = slipping;
    const kicking = ctrl.kickRpm > 0 && !clutchOpen;
    // torque na coroa (N·m): motor × relação × rendimento; daqui em diante quem decide a força no chão são os pneus
    let drive = ratio === 0 || ctrl.shiftTimer > 0 ? 0 : Math.sign(ratio) * shaft * Math.abs(ratio) * eff;
    if (ctrl.gear === -1) { drive *= 0.6; if (vLong < (P.leans ? -1.3 : -12)) drive = 0; }   // moto não tem ré: o piloto empurra com os pés
    // limitador de velocidade da ECU original (Mustang GT)
    if (E?.speedLimit && drive > 0) drive *= clamp(E.speedLimit / 3.6 - vLong, 0, 1);

    // ---- carga e aderência de cada roda: a curva passa peso para as rodas de fora, em cada eixo pela rigidez de rolagem
    const track = P.trackWidth || 1.45, rollF = P.rollFront ?? (fwd ? 0.52 : 0.56);
    // moto (leans): deita na curva e a força continua passando pela linha das rodas; não há lado de fora para receber peso
    const side = P.leans ? 0 : mass * K.ayLoad * (P.cgHeight || 0.5) / track;         // + tira peso das rodas da esquerda
    const sideF = clamp(side * rollF, -0.46 * loadF, 0.46 * loadF), sideR = clamp(side * (1 - rollF), -0.46 * loadR, 0.46 * loadR);
    const camber = MU_LAT * (1 + S.camber * Math.min(1, Math.abs(K.ay || 0) / 8));
    for (let i = 0; i < 4; i++) {
      const front = i < 2, load = Math.max(20, (front ? loadF : loadR) / 2 - (i % 2 ? -1 : 1) * (front ? sideF : sideR));
      _mu[i] = grip * load * loadFactor(load, (front ? staticFront : staticRear) / 2) * (front ? C.gripF * C.tireF : C.gripR * C.tireR);
    }
    // força longitudinal que ainda cabe em cada pneu com a lateral que ele já faz (ABS e controle de tração)
    for (let i = 0; i < 4; i++) {
      const used = K.tireLat[i] / (_mu[i] * camber);
      _room[i] = MU_LONG * _mu[i] * Math.sqrt(Math.max(0.04, 1 - used * used));
    }
    const capR = MU_LONG * (_mu[2] + _mu[3]), capF = MU_LONG * (_mu[0] + _mu[1]);

    // controle de tração (modo normal): o torque fica no que os pneus motrizes aguentam, e corta se uma roda dispara
    K.tc = false;
    if (!drift && drive > 0 && !hbOn) {
      let limit = 0, spin = 0;
      for (let i = fwd || awd ? 0 : 2; i < (fwd ? 2 : 4); i++) {
        const Ri = i < 2 ? Rf : Rr;
        limit += TC * _room[i] * Ri;
        spin = Math.max(spin, (W[i] * Ri - vLong) / Math.max(absLong, SLIP_FLOOR));
      }
      let cut = K.escCut || 1;
      if (spin > 0.12) cut *= clamp(1 - (spin - 0.12) / 0.15, 0.2, 1);
      const limited = Math.min(drive, limit) * cut;
      if (limited < drive - 1) K.tc = true;
      drive = limited;
    }
    // potência na saída do motor (W): torque que chega às rodas convertido de volta × giro (consumo de combustível);
    // com a embreagem patinando o motor entrega tudo (e o excesso vira calor no disco)
    ctrl.enginePower = ratio === 0 ? 0 : slipping ? torque * pull01 * engineRpm * Math.PI / 30
      : Math.abs(drive) / (Math.abs(ratio) * eff) * engineRpm * Math.PI / 30;
    // freio-motor: atrito e bombeamento com a borboleta fechada (motor modelado) e o corte acima do limite
    const engineBrake = ratio === 0 || kicking ? 0 : -clamp(crown, -1, 1) * ((1 - throttle) * (E ? lookup(E.table, E.table.brake, wheelRpm) * Math.abs(ratio) : (150 + wheelRpm * 0.12) * R) + Math.max(0, wheelRpm - cut) * 1.5 * R);
    ctrl.rpm += ((!running ? 0 : kicking ? ctrl.kickRpm : slipping ? Math.min(cut, wheelRpm + ctrl.clutchFlare) : engineRpm) - ctrl.rpm) * Math.min(1, dt * 10);
    const rolling = (E ? E.crr * mass * GRAVITY + 0.6 * E.cda * vLong * vLong : (P.rollingResistance ?? 150) + (P.aeroDrag ?? 0.42) * vLong * vLong);
    const resistance = -dir * longFade * (rolling + (T.crr - 1) * (E ? E.crr * mass * GRAVITY : P.rollingResistance ?? 150) + (surface.onRoad ? 0 : 900));
    // ultra propulsores: só com marcha à frente (ou ponto morto) e o acelerador apertado
    const thrust = jets ? thrusterStep(ctrl, jets, P, vLong, ctrl.gear >= 0 ? +accel || 0 : 0, surface.onRoad, dt) : 0;

    // ---- freio de pé: força nos dois eixos pelo balanço; cada eixo até 90% do que o pneu aguenta (ABS)
    const padMu = padFriction(B, ctrl.brakeTemp, absLong);
    const pedalF = pedal * (P.brakeForce ?? B.force) * padMu;
    const footF = Math.min(pedalF * B.bias, 0.9 * capF), footR = Math.min(pedalF * (1 - B.bias), 0.9 * capR);
    // ---- freio de mão: só nas rodas traseiras, sem ABS. Trava quando passa do que o chão consegue girar a roda (o pneu
    // que já trabalha de lado, ou com a traseira leve, trava antes); a roda travada desliza e quase não segura a traseira
    const hbF = ctrl.hbPress * H.force * (1 - 0.08 * Math.min(1, absLong / 50));
    for (let i = 0; i < 4; i++) {
      const Ri = i < 2 ? Rf : Rr, foot = Math.min((i < 2 ? footF : footR) / 2, ABS * _room[i]);
      const locking = absLong > 3 && W[i] * Ri * dir < 0.75 * absLong;                 // ABS: roda parando, alivia a pressão
      _brk[i] = (locking ? 0.35 : 1) * foot * Ri + (i < 2 ? 0 : hbF / 2 * Ri);
    }

    // controle de estabilidade (modo normal): compara a guinada com a que o esterço pede e freia as rodas de um lado, como
    // o de um carro de verdade. O momento que endireita o carro é o que os pneus conseguem fazer
    K.esc = false;
    K.escCut = 1;
    if (!drift && (!hbOn || P.leans) && vLong > 3) {
      const limit = 1.2 * GRAVITY * grip / vLong, asked = clamp(vLong * steer / (wb * (1 + vLong * vLong / 420)), -limit, limit);
      // e a deriva também conta: passando de ~4°, a guinada desejada diminui até o carro voltar a apontar para onde anda
      const ref = asked + ESC_SLIP * (bodySlip - clamp(bodySlip, -0.07, 0.07)), over = yaw - ref;
      if (over * yaw > 0 && Math.abs(over) > 0.06) {
        const k = clamp((Math.abs(over) - 0.06) / 0.15, 0, 1), moment = -over * 8 * k * P.yawInertia;
        // moto: as rodas ficam na mesma linha e frear um lado não gira nada; quem endireita é o piloto, com o corpo e o guidão
        if (P.leans) yaw += moment / P.yawInertia * dt;
        const right = moment < 0 ? 1 : 0, force = Math.abs(moment) / (track / 2);        // freia a direita: o carro gira para a direita
        if (!P.leans) {
          _brk[right] += Math.min(force * 0.6, ABS * _room[right]) * Rf;
          _brk[2 + right] += Math.min(force * 0.4, ABS * _room[2 + right]) * Rr;
        }
        K.esc = true;
        K.escCut = clamp(1 - k * 0.6, 0.3, 1);
      }
    }

    // ---- pneus e rodas: cada roda gira pelo que recebe do motor, do freio e do chão, e a força no chão vem da diferença
    // entre a velocidade dela e a do carro. Dois subpassos bastam (a rotação é integrada de forma implícita)
    const cs = Math.cos(steer), sn = Math.sin(steer), iw = E ? E.wheelInertia : C.wheelInertia ?? 0.9, D = P.diff || OPEN;
    const sub = Math.max(1, Math.ceil(dt / 0.0045)), h = dt / sub, inert = iw / h;
    for (let i = 0; i < 4; i++) {
      const front = i < 2, lat = i % 2 ? -track / 2 : track / 2, vl = vLong - yaw * lat, vt = vLat + yaw * (front ? cgF : -cgR);
      const vx = front ? vl * cs + vt * sn : vl, vy = front ? vt * cs - vl * sn : vt, den = Math.max(Math.abs(vx), SLIP_FLOOR);
      _vx[i] = vx, _den[i] = den;
      // relaxação: o pneu leva um pedaço de volta para se deformar; devagar o atraso é limitado para não oscilar parado
      const rate = Math.max(den / (RELAX * S.relax), 600 / den);
      K.slipLat[i] += (clamp(vy / den, -4, 4) - K.slipLat[i]) * (1 - Math.exp(-rate * dt));
      _fx[i] = _fy[i] = 0;
    }
    const spinI = engaged && !kicking ? (E ? E.inertia : 0) * ratio * ratio : 0;
    // perto do corte de giro o torque cai com a rotação: entra como amortecimento, para o motor "bater" no corte sem oscilar
    const soft = limiter > 0 && limiter < 1 && !kicking ? Math.abs(drive) / limiter * Math.abs(ratio) * 9.549 / (E ? 150 : 400) : 0;
    const input4 = drive + engineBrake, c4 = (spinI / h + soft) / 2;
    let frontRho = 0, rearRho = 0;
    for (let n = 0; n < sub; n++) {
      for (let i = 0; i < 4; i++) {
        const Ri = i < 2 ? Rf : Rr, w = W[i];
        tireForce(w * Ri, _vx[i], K.slipLat[i], _den[i], _mu[i], T.stiff, T.curve, Ri);
        _fx[i] += tire.fx / sub;
        _fy[i] += tire.fy * camber / sub;
        if (n === 0) i < 2 ? (frontRho = Math.max(frontRho, tire.rho)) : (rearRho = Math.max(rearRho, tire.rho));
        // freio: atrito seco, contra o giro; perto de parar vira um amortecedor forte (segura a roda travada sem oscilar)
        const br = _brk[i];
        _b[i] = -Ri * tire.fx - br * clamp(w, -1, 1);
        _dfx[i] = tire.dfx;
        _k[i] = inert + Ri * tire.dfx + (w > -1 && w < 1 ? br : 0);
      }
      for (let a = 0; a < 4; a += 2) {
        const share = a ? 1 - shareF : shareF;
        let d0, d1;
        if (share) {
          const inp = input4 * share, power = inp * crown > 0 ? D.power : D.coast;
          // no modo normal o controle de tração freia a roda que patina: vale como um blocante eletrônico
          const lock = D.preload / 2 + Math.max(power, K.tc ? 0.5 : 0) * Math.abs(inp) / 2;
          solveAxle(_b[a], _b[a + 1], _k[a], _k[a + 1], inp, c4 * share, W[a] - W[a + 1], lock);
          d0 = axle.d0, d1 = axle.d1;
        } else d0 = _b[a] / _k[a], d1 = _b[a + 1] / _k[a + 1];
        PhysicsSystem.#turn(W, a, d0, sub);
        PhysicsSystem.#turn(W, a + 1, d1, sub);
      }
    }
    const lonF = _fx[0] + _fx[1], latF = _fy[0] + _fy[1], longR = _fx[2] + _fx[3], latR = _fy[2] + _fy[3];
    for (let i = 0; i < 4; i++) K.tireLat[i] = _fy[i];

    // calor nos freios (a energia que eles dissipam) e arrefecimento pelo ar (mais rápido andando)
    let heat = 0;
    for (let i = 0; i < 4; i++) heat += _brk[i] * Math.abs(W[i]);
    ctrl.brakeTemp += (heat / B.heatCap - (ctrl.brakeTemp - 30) * B.cool * (1 + absLong / 40)) * dt;
    const locked = K.rearLocked = hbF > 1 && absLong > 0.4 && Math.min(Math.abs(W[2]), Math.abs(W[3])) * Rr < 0.25 * absLong;

    // integração no referencial do carro: soma das forças das quatro rodas, no ponto de contato de cada uma
    let forceLong = lonF * cs - latF * sn + longR + resistance + thrust;
    const sideForceF = latF * cs + lonF * sn;
    let accLat = (sideForceF + latR) / mass;
    // rodas de um lado empurrando mais que as do outro giram o carro (blocante, freio de um lado só, roda que patina)
    const twist = -track / 2 * ((_fx[0] - _fx[1]) * cs - (_fy[0] - _fy[1]) * sn + _fx[2] - _fx[3]);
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
    const accLong = forceLong / mass;
    const nl = vLong + accLong * dt, nt = vLat + accLat * dt, rc = Math.cos(yaw * dt), rs = Math.sin(yaw * dt);
    yaw += (cgF * sideForceF - cgR * latR + twist) / P.yawInertia * dt;
    vLong = nl * rc + nt * rs;
    vLat = nt * rc - nl * rs;

    K.fyRear = latR;
    K.fyFront = latF;
    K.slipAngleFront = Math.atan((K.slipLat[0] + K.slipLat[1]) / 2);
    K.slipAngleRear = Math.atan((K.slipLat[2] + K.slipLat[3]) / 2);

    if (held) vLong *= Math.exp(-(heldBrakes ? 30 : 4) * dt);   // freios ou rolamento segurando o carro na rampa
    // quase parado, sem acelerar: o carro assenta (a histerese da borracha, que o modelo de escorregamento não tem)
    const stop = throttle ? 0 : Math.max(0, 1 - speed / 1.5);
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

    CollisionSystem.vehicleVsObstacles(K, map, P.obstacleRadius);
    map.collideVehicle(K, surface, ctrl.config?.bodyHalfSize);
    if (P.collisionPoints && map.collideBody) PhysicsSystem.#collideAlongBody(K, P.collisionPoints, map);

    K.lastVx = K.vx, K.lastVz = K.vz;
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

    // escorregamento de cada eixo (marcas de pneu, fumaça e som): quanto o pneu passou do pico, pela velocidade com que raspa
    const moving = Math.min(1, Math.max(speed, Math.abs(W[2]) * Rr, Math.abs(W[0]) * Rf) / 1.5);
    let front = clamp((frontRho - 0.9) / 0.9, 0, 1) * moving, rear = clamp((rearRho - 0.9) / 0.9, 0, 1) * moving;
    if (locked && speed > 2) rear = 1;
    if (pedal > 0.5 && absLong > 18) front = Math.max(front, 0.35 * pedal), rear = Math.max(rear, 0.5 * pedal);
    K.slipFront = front;
    K.slipRear = rear;

    map.updateProgress(K);
    ctrl.engineSound = 0.25 + 0.75 * clamp(ctrl.rpm / (E ? E.limiter * 0.97 : 7e3), 0, 1.05);
  }

  /** Aplica a variação de giro de uma roda; o freio para a roda, mas nunca a faz girar ao contrário. */
  static #turn(W, i, d, sub) {
    const w = W[i], next = w + d;
    W[i] = _brk[i] > 0 && Math.abs(w) >= 1 && w * next < 0 ? 0 : next;
    // força no chão durante o passo (e não só no começo dele): a mesma que freou ou acelerou a roda
    _fx[i] += _dfx[i] * (W[i] - w) / sub;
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
      ctrl.groundAt = T ? (x, z) => map.surfaceHeight(x, z, K.groundY) - T.heightAt(x, z, K.groundY) : (x, z) => map.surfaceHeight(x, z, K.groundY);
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
