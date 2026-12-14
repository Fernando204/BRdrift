/**
 * Ultra propulsores: duas turbinas a jato presas atrás da cabine do caminhão (só nos veículos com
 * config.thrusters), vendidas na aba Desempenho da oficina em quatro níveis.
 *
 * Não passam pelo motor, pelo câmbio nem pelos pneus: empurram o caminhão direto (empuxo). Por isso a velocidade
 * vai muito além do que as marchas alcançam (acima do corte de giro na última marcha, a embreagem abre e o motor
 * fica em "ponto morto": não freia nem estoura o giro). Ligam e desligam numa tecla (U); ligados, disparam com o
 * acelerador e entram aos poucos (a turbina leva ~0,3 s para encher).
 *
 * Empuxo pedido:  F = resistência(v) + m · a · rampa(v), no máximo Fmax = resistência(vmax) + m · a
 *  - resistência: rolagem + ar (+ terra fora do asfalto) da física em uso: cavalo sozinho ou com a carreta;
 *  - a: aceleração do nível (o mesmo "chute" com ou sem carreta: o empuxo cresce com a massa);
 *  - rampa: 1 longe da velocidade máxima, cai até 0 perto dela. Na velocidade máxima o empuxo é igual à
 *    resistência: o caminhão chega nela e fica (com ou sem carreta); acima dela (descida), o empuxo diminui.
 *
 * Combustível: queimam o diesel do tanque do caminhão (FuelSystem). Vazão = chama-piloto (ligados, mesmo sem
 * acelerar) + fuelLph × (empuxo ÷ empuxo máximo do cavalo sozinho). Com a carreta o mesmo empurrão pede mais
 * empuxo e gasta mais. Cada nível gasta bem mais que o anterior (~2,5×).
 */
export const THRUSTER_LEVELS = [
  null,
  { level: 1, topSpeedKmh: 200, accel: 3.5, fuelLph: 300, color: '#ffc928' },
  { level: 2, topSpeedKmh: 275, accel: 5.5, fuelLph: 800, color: '#ff8a1f' },
  { level: 3, topSpeedKmh: 340, accel: 8, fuelLph: 2000, color: '#ff3b3b' },
  { level: 4, topSpeedKmh: 400, accel: 11, fuelLph: 5000, color: '#b45cff' },
];
export const MAX_THRUSTER_LEVEL = THRUSTER_LEVELS.length - 1;

/** Textos (offline; online o nome, o preço e a descrição vêm do catálogo do servidor). */
export const THRUSTER_TEXT = [
  { name: 'Sem propulsores', description: 'Só o motor diesel original.' },
  { name: 'Ultra propulsores · nível 1', description: 'Par de turbinas a jato presas no chassi, logo atrás da cabine: empurrão forte e velocidade máxima de 200 km/h. Já bebem bem mais diesel que o motor.' },
  { name: 'Ultra propulsores · nível 2', description: 'Turbinas maiores com pós-combustão: arrancada violenta e 275 km/h. O consumo de diesel dispara.' },
  { name: 'Ultra propulsores · nível 3', description: 'Turbinas de caça adaptadas: o caminhão gruda o motorista no banco e chega a 340 km/h. Esvazia o tanque depressa.' },
  { name: 'Ultra propulsores · nível 4', description: 'O máximo: empuxo de foguete, mais de 1 g de aceleração e 400 km/h. Um tanque cheio dura poucos minutos de jato.' },
];

/** Vazão da chama-piloto (fração de fuelLph): ligados, sem acelerar. */
export const PILOT_FRACTION = 0.02;
const SPOOL_UP = 0.3;           // s: a turbina enche
const SPOOL_DOWN = 0.12;        // s: corta ao soltar
const OFF_ROAD = 900;           // N: o mesmo arrasto extra da física fora do asfalto

const clamp01 = x => (x <= 0 ? 0 : x >= 1 ? 1 : x);
/** Rolagem + arrasto do ar (N) da física em uso, na velocidade v (m/s). */
const resistance = (P, v) => (P.rollingResistance ?? 150) + (P.aeroDrag ?? 0.42) * v * v;

/** Nível instalado (0..4) a partir da configuração do carro (valores inválidos viram 0). */
export function thrusterLevel(level) {
  return Math.max(0, Math.min(MAX_THRUSTER_LEVEL, Math.trunc(Number(level) || 0)));
}

/**
 * Parâmetros prontos para a física (null: o veículo não aceita propulsores ou não tem nenhum instalado).
 * refForce: empuxo máximo do cavalo sozinho (base do consumo).
 */
export function thrustersFor(config, level) {
  const lv = config?.thrusters ? THRUSTER_LEVELS[thrusterLevel(level)] : null;
  if (!lv) return null;
  const P = config.physics, vmax = lv.topSpeedKmh / 3.6;
  return { ...lv, vmax, band: Math.max(3, vmax * 0.06), refForce: resistance(P, vmax) + P.mass * lv.accel };
}

/**
 * Um passo de física: enche/esvazia a turbina e devolve o empuxo (N, para a frente). Grava no controlador
 * thrustLevel (0..1, a turbina), thrust (N), thrustFrac (0..1 do empuxo máximo agora) e thrustFuelLph (L/h).
 * @param ctrl   VehicleController (thrustersOn: ligados pela tecla; thrustersBlocked: proibidos agora)
 * @param T      thrustersFor(...)
 * @param P      física em uso (com a carreta, a do conjunto)
 * @param vLong  velocidade longitudinal (m/s)
 * @param pedal  acelerador 0..1 (só com marcha à frente ou ponto morto)
 * @param onRoad no asfalto (fora dele há mais arrasto)
 */
export function thrusterStep(ctrl, T, P, vLong, pedal, onRoad, dt) {
  const armed = !!ctrl.thrustersOn && ctrl.engineOn && !ctrl.thrustersBlocked;
  const want = armed ? clamp01(pedal) : 0;
  const tau = want > ctrl.thrustLevel ? SPOOL_UP : SPOOL_DOWN;
  ctrl.thrustLevel += (want - ctrl.thrustLevel) * (1 - Math.exp(-dt / tau));
  if (ctrl.thrustLevel < 1e-3 && !want) ctrl.thrustLevel = 0;
  const v = Math.max(0, vLong), extra = onRoad ? 0 : OFF_ROAD;
  const ramp = clamp01((T.vmax - v) / T.band);
  const over = v > T.vmax ? clamp01(1 - (v - T.vmax) / T.band) : 1;    // acima da máxima (descida): alivia
  const fmax = resistance(P, T.vmax) + extra + P.mass * T.accel;
  const force = Math.min(fmax, (resistance(P, v) + extra) * over + P.mass * T.accel * ramp) * ctrl.thrustLevel;
  ctrl.thrust = force;
  ctrl.thrustFrac = force / fmax;
  ctrl.thrustFuelLph = armed ? T.fuelLph * (PILOT_FRACTION + force / T.refForce) : 0;
  return force;
}

/**
 * Consumo de referência na velocidade máxima, segurando o acelerador (para a oficina): litros por hora e km/l.
 * coupled: física com a carreta engatada (config.trailer.coupledPhysics).
 */
export function thrusterCruise(config, level, coupled = false) {
  const T = thrustersFor(config, level);
  if (!T) return null;
  const P = coupled && config.trailer?.coupledPhysics ? { ...config.physics, ...config.trailer.coupledPhysics } : config.physics;
  const lph = T.fuelLph * (PILOT_FRACTION + resistance(P, T.vmax) / T.refForce);
  return { lph, kmL: T.topSpeedKmh / lph, fullLph: T.fuelLph * (PILOT_FRACTION + (resistance(P, T.vmax) + P.mass * T.accel) / T.refForce) };
}
