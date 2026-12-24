import { engineFor } from './engine/EngineModel.js';
import { chassisFor, HANDBRAKE_STOCK } from './Chassis.js';
import { tuningFor, peakFigures } from './Tuning.js';
import { tireSize } from './WheelSize.js';
import { SLIDE } from './TireModel.js';
import { ENGINE_IDS, engineById, originalEngineId, swapId } from './engine/Engines.js';
import { PART_IDS, TURBO_TEXT, normalizeParts, partCategory, partName } from './engine/Parts.js';

/**
 * Avaliação de um carro para drift (o Guru do Drift, na Ilha). Só contas e textos, sem tela nem Three.js: os testes
 * usam direto.
 *
 * A nota nunca fica guardada: sai na hora da configuração instalada, pelos mesmos números que a física usa (curva
 * do motor montado, relações, embreagem, blocante, composto e largura dos pneus, ângulo de esterço, rolagem,
 * distribuição de peso). Cada componente vale de 0 a 1 e pesa conforme DRIFT_WEIGHTS (some 100).
 *
 * As recomendações também são medidas: cada peça da loja que não está no carro é "instalada" numa cópia da
 * configuração e a nota é refeita. Só aparece o que faz a nota subir, com o nome da loja.
 *
 * Tração: num carro de tração dianteira o motor puxa o carro para fora do ângulo em vez de sustentá-lo, então
 * potência e tração contam pouco e o freio de mão conta mais. Não é uma nota fixa: direção, pneus e suspensão valem igual.
 */
export const DRIFT_WEIGHTS = Object.freeze({
  power: 15, weight: 10, traction: 20, tires: 15, steering: 15, suspension: 15, transmission: 10,
});

export const DRIFT_COMPONENTS = Object.freeze([
  ['power', 'Potência e torque'], ['weight', 'Relação peso/potência'], ['traction', 'Tração e diferencial'], ['tires', 'Pneus'],
  ['steering', 'Direção e ângulo'], ['suspension', 'Suspensão e equilíbrio'], ['transmission', 'Câmbio, embreagem e freio de mão'],
]);

/** Classificação pela nota (a partir de `min`). */
export const DRIFT_CLASSES = Object.freeze([
  { id: 'inadequado', min: 0, name: 'Muito inadequado para drift' },
  { id: 'cru', min: 30, name: 'Precisa de bastante preparação' },
  { id: 'meio', min: 50, name: 'Preparação intermediária' },
  { id: 'bom', min: 70, name: 'Bom carro para drift' },
  { id: 'excelente', min: 85, name: 'Excelente preparação' },
  { id: 'maquina', min: 95, name: 'Máquina de drift' },
]);
export const driftClass = score => DRIFT_CLASSES.findLast(c => score >= c.min) || DRIFT_CLASSES[0];

const G = 9.81;
const FWD_ENGINE = 0.45;        // quanto o motor ajuda num drift de tração dianteira (só dá velocidade de entrada)
const MIN_GAIN = 0.7;           // pontos: menos que isso não vale recomendar
const CHASSIS_OPTIONS = ['differential', 'gearbox', 'finalDrive', 'clutch', 'handbrake', 'tires', 'suspension', 'steering'];

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const n = (v, d = 0) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
/** Curva por pontos [x, y] em ordem de x (reta entre eles, constante fora). */
function curve(x, points) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i], [x0, y0] = points[i - 1];
    if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  return points[points.length - 1][1];
}

/** Os números do carro que interessam ao drift, todos da física do jogo. */
export function driftFacts(config, setup = {}) {
  const C = chassisFor(config, setup), P = C.physics, E = engineFor(config, setup), fig = peakFigures(config, tuningFor(config, setup));
  const parts = normalizeParts(setup.parts), fwd = config.tuning?.drivetrain === 'FWD', gears = P.gearRatios;
  const limiter = E?.limiter ?? P.redlineRpm, r = P.wheelRadius, second = gears[3], third = gears[4] ?? second;
  const rearLoad = P.mass * G * P.cgToFront / P.wheelbase, tireR = C.tires.mu * C.gripR * C.tireR;
  const force = fig.torque * second * (E?.driveline ?? 0.9) / r;
  const lock = P.diff || { preload: 0, power: 0, coast: 0 };
  return {
    fwd, parts, mass: P.mass, powerCv: fig.powerCv, torque: fig.torque, kgPerCv: P.mass / Math.max(1, fig.powerCv),
    // força do motor em 2ª ÷ o que o eixo traseiro segura: acima de 1, dá para girar em falso só no acelerador
    spin: force / rearLoad, spinOnTires: force / (rearLoad * tireR),
    lock: lock.power >= 1 ? 1 : clamp(lock.power + lock.preload / 1000), welded: lock.power >= 1,
    steer: P.steerLock, mu: C.tires.mu, slide: tireSlide(parts), frontPct: C.mass.frontPct,
    widthF: tireSize(config, setup.rimFront), widthR: tireSize(config, setup.rimRear), stockWidth: P.tireWidth || null,
    roll: C.suspension.roll, lowering: +setup.lowering || 0, cgHeight: P.cgHeight, wheelbase: P.wheelbase,
    secondKmh: limiter / 9.549 / second * r * 3.6, gap: second / third,
    clutchCap: C.clutch.cap, handbrake: C.handbrake.ratio, stockHandbrake: C.handbrake.ratio <= HANDBRAKE_STOCK + 1e-6,
    limitedBy: E?.limitedBy || [], issues: E?.issues || [], turbo: !!E?.kit, spec: E?.spec || null, limiter,
  };
}
const tireSlide = parts => partCategory('tires').options[parts.tires || 0].fx?.slide ?? SLIDE;

/** Largura traseira ÷ dianteira dos pneus instalados. */
function stagger(f) {
  const [a, b] = f.stockWidth || [1, 1];
  return b * f.widthR.widthRatio / (a * f.widthF.widthRatio);
}

/** Cada componente de 0 a 1. */
const SCORE = {
  // potência demais também atrapalha: depois de ~650 cv o pedal vira interruptor
  power: f => (f.fwd ? FWD_ENGINE : 1) * (
    0.5 * curve(f.powerCv, [[45, 0.05], [75, 0.2], [100, 0.38], [150, 0.6], [200, 0.75], [260, 0.88], [340, 1], [650, 1], [850, 0.78], [1200, 0.5]])
    + 0.5 * curve(f.spin, [[0.35, 0.05], [0.6, 0.25], [0.8, 0.5], [1.05, 0.8], [1.35, 1], [3, 1], [4.5, 0.7]])),
  weight: f => (f.fwd ? FWD_ENGINE : 1) * curve(f.kgPerCv, [[0.9, 0.4], [1.5, 0.75], [2.1, 1], [4, 1], [5.5, 0.85], [7.5, 0.62], [10, 0.38], [14, 0.12], [20, 0]]),
  traction: f => (f.fwd ? 0.08 + 0.27 * brakeScore(f) : 0.3 + 0.7 * curve(f.lock, [[0, 0.1], [0.1, 0.25], [0.5, 0.7], [0.62, 0.86], [1, 1]])),
  // deslizamento progressivo (composto), motor para girar o pneu e traseira mais larga que a frente
  tires: f => {
    const smooth = clamp((f.slide - SLIDE) / 0.08), sticky = f.mu - 1;
    if (f.fwd) return clamp(0.42 + 0.3 * smooth - 1.0 * Math.max(0, sticky));
    const base = f.mu < 1 ? 0.62 + 0.38 * smooth - 0.15 * clamp((f.spin - 2.6) / 1.5)
      : 0.6 + sticky * curve(f.spin, [[0.8, -1.6], [1.5, 0.3], [2.2, 1.5]]);
    return clamp(0.72 * base + 0.28 * curve(f.spinOnTires, [[0.5, 0.1], [0.8, 0.55], [1.15, 1]]) + clamp((stagger(f) - 1) * 0.4, -0.12, 0.05));
  },
  steering: f => curve(f.steer, [[28, 0.05], [35, 0.3], [40, 0.5], [45, 0.68], [50, 0.84], [55, 0.96], [58, 1]]),
  // dura não é automaticamente melhor: a de competição só rende com motor para acordar o pneu
  suspension: f => {
    const race = f.roll < 0.6, stiff = f.roll >= 1 ? 0.42 : f.roll > 0.7 ? 0.66 : race ? curve(f.powerCv, [[120, 0.74], [320, 0.96]]) : 0.88;
    const low = 0.07 * Math.min(1, f.lowering / 0.4);
    return clamp(stiff + low - 2.2 * Math.max(0, 0.46 - f.frontPct, f.frontPct - 0.58) - 0.7 * Math.max(0, f.cgHeight - 0.65), 0.05);
  },
  transmission: f => 0.35 * curve(f.secondKmh, [[45, 0.2], [70, 1], [115, 1], [150, 0.4]])
    + 0.2 * curve(f.gap, [[1.25, 1], [1.45, 0.75], [1.7, 0.4]]) + (f.parts.gearbox === 2 ? 0.05 : 0)
    + 0.15 * clamp(1 - (f.torque / f.clutchCap - 1) * 4) + 0.25 * brakeScore(f),
};
const brakeScore = f => curve(f.handbrake, [[0.4, 0.05], [0.85, 0.3], [1.1, 0.5], [1.5, 0.9], [2.2, 1]]);

/** Só a nota (0 a 100, sem arredondar) e os componentes. */
export function driftScore(config, setup = {}, facts = driftFacts(config, setup)) {
  const components = {};
  let score = 0;
  for (const id in DRIFT_WEIGHTS) score += (components[id] = clamp(SCORE[id](facts))) * DRIFT_WEIGHTS[id];
  return { score, components };
}

// ------------------------------------------------------------------ o que o Guru vê em cada componente
const optionName = (f, id) => (f.parts[id] ? partName(partCategory(id).options[f.parts[id]], f.spec, f.turbo) : null);

const TEXT = {
  power(f) {
    const base = `${n(f.powerCv)} cv e ${n(f.torque)} N·m`;
    if (f.limitedBy.length) return `${base}, mas o motor já está no limite mecânico (${f.limitedBy.map(k => ({ pistons: 'pistões', rods: 'bielas', crank: 'virabrequim' }[k])).join(', ')}).`;
    if (f.fwd) return `${base} na dianteira: ajuda a chegar rápido na curva, mas não segura o carro de lado.`;
    if (f.powerCv > 700) return `${base}: sobra tanto que qualquer milímetro de pedal vira fumaça. Difícil de dosar.`;
    if (f.spin >= 1.3) return `${base}: em 2ª a traseira solta no pé, sem pedir licença.`;
    if (f.spin >= 0.9) return `${base}: gira os pneus em 2ª, com o giro lá em cima.`;
    return `${base}: em 2ª falta força para soltar a traseira só no acelerador.`;
  },
  weight(f) {
    const base = `${n(f.mass)} kg para ${n(f.powerCv)} cv (${n(f.kgPerCv, 1)} kg/cv)`;
    return f.kgPerCv < 1.6 ? `${base}: nervoso demais, vai exigir pé de veludo.` : f.kgPerCv <= 4.5 ? `${base}: relação excelente.`
      : f.kgPerCv <= 7.5 ? `${base}: dá para brincar bem.` : `${base}: muito peso para pouco motor.`;
  },
  traction(f) {
    const name = optionName(f, 'differential');
    if (f.fwd) return `Tração dianteira${name ? ` com ${lower(name)}` : ''}: o drift depende de velocidade, transferência de peso e freio de mão.`;
    if (f.welded) return `Tração traseira e ${lower(name || 'diferencial bloqueado')}: as duas rodas giram juntas, é o que segura o ângulo.`;
    if (f.lock >= 0.6) return `Tração traseira com ${lower(name || 'blocante')}: trava bem com o pé embaixo.`;
    if (f.lock >= 0.3) return 'Tração traseira com o blocante de fábrica: ajuda, mas ainda deixa a roda de dentro escapar.';
    return 'Tração traseira, mas com diferencial aberto: a roda de dentro gira sozinha e joga a força fora.';
  },
  tires(f) {
    const name = optionName(f, 'tires') || 'Pneu original de rua', s = stagger(f);
    const width = f.fwd ? '' : s > 1.03 ? ' Traseira mais larga que a frente, como tem que ser.' : s < 0.97 ? ' A frente está mais larga que a traseira: assim o carro fica arisco.' : '';
    const what = f.slide > SLIDE ? 'escorrega progressivo, fácil de dosar.'
      : f.mu > 1.03 ? (f.spin > 1.6 ? 'gruda bem e o motor dá conta de arrastar.' : 'gruda demais para o motor que tem.')
        : 'serve para começar, mas solta e agarra sem avisar muito.';
    return `${name}: ${what}${width}`;
  },
  steering(f) {
    const name = optionName(f, 'steering'), base = `${n(f.steer)}° de esterço${name ? ` com o ${lower(name)}` : ', de fábrica'}`;
    return f.steer >= 52 ? `${base}: dá para segurar ângulo de gente grande.` : f.steer >= 44 ? `${base}: bom ângulo, com folga para corrigir.`
      : `${base}: passou do ponto, o volante acaba e o carro roda.`;
  },
  suspension(f) {
    const name = optionName(f, 'suspension') || 'Suspensão original', front = Math.round(f.frontPct * 100);
    const what = f.roll >= 1 ? 'a carroceria balança e demora para trocar de lado'
      : f.roll < 0.6 ? (f.powerCv < 220 ? 'dura demais para esse motor, a traseira perde o jogo' : 'firme e rápida nas trocas de lado')
        : f.roll > 0.7 ? 'melhor que a de fábrica, ainda solta para trocar de lado' : 'controla o peso sem matar o movimento';
    const bias = f.frontPct < 0.46 ? ' O peso todo atrás vira pêndulo.' : f.frontPct > 0.58 ? ' A frente pesada puxa o carro para fora.' : '', high = f.cgHeight > 0.8 ? ' Centro de gravidade lá em cima.' : '';
    return `${name}${f.lowering > 0.05 ? ', rebaixada' : ''}: ${what}. ${front}% do peso na frente.${bias}${high}`;
  },
  transmission(f) {
    const out = [`2ª corta a ${n(f.secondKmh)} km/h`];
    if (f.secondKmh > 125) out[0] += ' (longa para drift)';
    else if (f.secondKmh < 62) out[0] += ' (curta demais)';
    if (f.torque > f.clutchCap) out.push(`a embreagem patina (aguenta ${n(f.clutchCap)} N·m)`);
    out.push(f.handbrake >= 1.5 ? 'o freio de mão trava a traseira na hora' : f.stockHandbrake ? 'o freio de mão original mal segura a traseira' : 'o freio de mão ajuda, sem travar de verdade');
    return cap(out.join('; ')) + '.';
  },
};
const lower = s => (/^[A-ZÀ-Ú][a-zà-ú]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const cap = s => s[0].toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ recomendações
/** Por que a peça ajuda este carro. */
const WHY = {
  differential: () => 'Trava as duas rodas de trás juntas: o ângulo se sustenta no acelerador.',
  steering: (a, b) => `O esterço vai de ${n(a.steer)}° para ${n(b.steer)}°: mais ângulo e mais margem para contra-esterçar.`,
  tires: (a, b) => (b.slide > a.slide ? 'Escorrega de forma progressiva: mais fácil dosar o ângulo.' : 'Com o motor que tem, dá para usar mais aderência e andar mais rápido de lado.'),
  suspension: () => 'Troca de lado mais rápida e peso mais controlado.',
  handbrake: () => 'Trava a traseira na hora: entrada de drift e ajuste de ângulo no freio de mão.',
  gearbox: () => 'As marchas ficam mais próximas: o motor não cai de giro na troca.',
  finalDrive: (a, b) => `Em 2ª o corte vai de ${n(a.secondKmh)} para ${n(b.secondKmh)} km/h, na faixa em que se faz drift.`,
  clutch: (a, b) => `A embreagem passa a aguentar ${n(b.clutchCap)} N·m sem patinar.`,
  engine: (a, b) => (b.powerCv < a.powerCv - 5 ? 'Menos cavalo, mais controle. ' : '') + `De ${n(a.powerCv)} para ${n(b.powerCv)} cv e de ${n(a.torque)} para ${n(b.torque)} N·m.`,
};

/** Configuração com a peça trocada. */
const withOption = (setup, id, option) => ({ ...setup, parts: { ...setup.parts, [id]: option } });

/** Tudo o que a loja vende e que mexe no drift: { key (a da loja), group, name, setup }. */
function* shopOptions(config, setup, facts) {
  const parts = facts.parts;
  for (const id of [...CHASSIS_OPTIONS, ...PART_IDS]) {
    const c = partCategory(id);
    for (let i = 1; i < c.options.length; i++) {
      if (i === parts[id]) continue;
      yield { key: `part:${id}:${i}`, group: id, why: PART_IDS.includes(id) ? 'engine' : id, name: partName(c.options[i], facts.spec, facts.turbo), part: partName(c, facts.spec, facts.turbo), setup: withOption(setup, id, i) };
    }
  }
  if (!facts.spec) return;                                     // o diesel do caminhão não aceita kit de turbo
  for (let level = 1; level <= 3; level++) {
    if (level === (setup.turbo | 0)) continue;
    yield { key: `turbo:${level}`, group: 'turbo', why: 'engine', name: TURBO_TEXT[level].name, part: 'Turbo', setup: { ...setup, turbo: level, boost: undefined } };
  }
}

/** Troca de motor que mais ajuda (só quando o motor é o ponto fraco): a mais barata entre as que ficam perto da melhor. */
function engineSwap(config, setup, now, priceOf) {
  const installed = swapId(config, setup.engine) || originalEngineId(config), options = [];
  for (const id of ENGINE_IDS) {
    if (id === installed) continue;
    const spec = engineById(id), next = { ...setup, engine: swapId(config, id) || undefined, boost: undefined };
    options.push({ key: `engine:${id}`, group: 'engine', why: 'engine', name: spec.name, part: 'Troca de motor', from: [spec.brand, spec.from].filter(Boolean).join(' · '), setup: next, gain: driftScore(config, next).score - now });
  }
  const best = Math.max(...options.map(o => o.gain));
  const cost = o => priceOf(o.key) ?? engineById(o.key.slice(7)).weight * 10 + peakFigures(config, tuningFor(config, o.setup)).powerCv;
  return options.filter(o => o.gain > best - 1.5).sort((a, b) => cost(a) - cost(b))[0];
}

/**
 * Peças da loja que mais sobem a nota deste carro, uma por categoria, da que mais ajuda para a que menos ajuda.
 * @param shop { price(key) → moedas (0: já é do jogador; undefined: sem preço) }
 */
export function recommendUpgrades(config, setup = {}, { shop = {}, limit = 5 } = {}) {
  const before = driftFacts(config, setup), now = driftScore(config, setup, before), best = new Map();
  const price = key => shop.price?.(key);
  const consider = o => {
    if (o.gain < MIN_GAIN) return;
    const old = best.get(o.group);
    // quase o mesmo ganho por uma opção mais simples: fica a mais simples
    if (!old || o.gain > old.gain + 0.35) best.set(o.group, o);
  };
  for (const o of shopOptions(config, setup, before)) consider({ ...o, gain: driftScore(config, o.setup).score - now.score });
  if (now.components.power < 0.62 && !before.fwd) {
    const swap = engineSwap(config, setup, now.score, price);
    if (swap) consider(swap);
  }
  return [...best.values()].sort((a, b) => b.gain - a.gain).slice(0, limit).map(o => {
    const cost = price(o.key), after = driftFacts(config, o.setup);
    return {
      key: o.key, group: o.group, part: o.part, name: o.name, from: o.from || '', gain: o.gain, price: cost, owned: cost === 0,
      why: WHY[o.why](before, after), priority: o.gain >= 5 ? 'alta' : o.gain >= 2 ? 'media' : 'baixa',
    };
  });
}

// ------------------------------------------------------------------ relatório
/**
 * Avaliação completa: nota, classe, componentes com texto, pontos fortes, problemas e recomendações.
 * @param setup a configuração instalada (Game.tuningSetup): motor, turbo, parts, boost, lowering, rimFront, rimRear
 */
export function evaluateDrift(config, setup = {}, options = {}) {
  const facts = driftFacts(config, setup), { score, components } = driftScore(config, setup, facts);
  const list = DRIFT_COMPONENTS.map(([id, name]) => ({
    id, name, weight: DRIFT_WEIGHTS[id], score: Math.round(components[id] * 100), text: TEXT[id](facts),
    level: components[id] >= 0.75 ? 'bom' : components[id] >= 0.5 ? 'medio' : 'fraco',
  }));
  const byLoss = [...list].sort((a, b) => b.weight * (100 - b.score) - a.weight * (100 - a.score));
  const total = Math.round(score);
  return {
    car: config.name, score: total, cls: driftClass(total), fwd: facts.fwd, facts, components: list,
    strengths: list.filter(c => c.level === 'bom').sort((a, b) => b.score * b.weight - a.score * a.weight).slice(0, 4),
    problems: byLoss.filter(c => c.level !== 'bom').slice(0, 4),
    recommendations: recommendUpgrades(config, setup, options),
  };
}

// ------------------------------------------------------------------ falas
const OPENING = {
  inadequado: [
    c => `Rapaz… ${c} de lado? Só se for no guincho.`, c => `Vou ser sincero: do jeito que está, o ${c} faz drift é na chuva, e sem querer.`,
    c => `O ${c} é bom carro. Para ir na padaria.`,
  ],
  cru: [
    c => `O ${c} tem vontade, mas ainda está muito na coleira.`, c => `Dá para sair caldo desse ${c}, só que tem serviço pela frente.`,
    c => `Ouvi o ${c} chegando e pensei: esse aí ainda não acordou.`,
  ],
  meio: [
    c => `Olha só, o ${c} já está pegando jeito.`, c => `Metade do caminho andado com o ${c}. Agora é capricho.`, c => `Esse ${c} já brinca. Falta parar de pedir desculpa na saída da curva.`,
  ],
  bom: [
    c => `Aí sim! O ${c} já anda de lado sem passar vergonha.`, c => `Gostei do ${c}. Esse eu dava uma volta sem reclamar.`, c => `O ${c} está no ponto. Daqui para frente é detalhe e braço.`,
  ],
  excelente: [
    c => `Que serviço caprichado nesse ${c}! Quem montou sabe o que faz.`, c => `O ${c} está fino. Se rodar agora, a culpa é do piloto.`, c => `Esse ${c} eu deixava estacionado na frente da oficina, só para mostrar.`,
  ],
  maquina: [
    c => `Não tenho mais o que ensinar para esse ${c}. É máquina de drift.`, c => `Meu amigo… esse ${c} já sai de lado da garagem.`, c => `Pode encostar o ${c} aí que eu quero tirar foto.`,
  ],
};
const ISSUE = {
  power: f => (f.fwd ? 'O motor puxa pela frente: aqui quem manda é o embalo.' : f.powerCv > 700 ? 'É cavalo demais: acalma esse pé ou a traseira te ultrapassa.' : 'Falta motor: a traseira só solta se você implorar.'),
  weight: f => (f.kgPerCv < 1.6 ? 'Está leve e forte demais, vai exigir muito pé.' : 'É muito peso para pouco cavalo.'),
  traction: f => (f.fwd ? 'Tração na frente não segura drift no acelerador: vai ter que ser no freio de mão.' : 'Esse diferencial joga metade da força fora.'),
  tires: f => (f.mu > 1.03 ? 'Está com pneu de quem quer grudar, e aqui a gente quer escorregar.' : 'O pneu ainda não conversa com você na hora de escorregar.'),
  steering: () => 'Falta volante: passou um pouco do ângulo, acabou a brincadeira.',
  suspension: f => (f.roll < 0.6 ? 'Suspensão de pedra não é sinônimo de drift.' : 'A suspensão balança mais que rede de praia.'),
  transmission: f => (f.torque > f.clutchCap ? 'A embreagem está pedindo socorro.' : 'O câmbio e o freio de mão ainda não acompanham.'),
};
const PRAISE = {
  power: 'motor não falta', weight: 'está leve para o motor que tem', traction: 'o diferencial está certinho', tires: 'o pneu é o certo',
  steering: 'ângulo tem de sobra', suspension: 'a suspensão está bem acertada', transmission: 'o câmbio casa com a pista',
};

/**
 * O que o Guru diz ao abrir a avaliação. `visit` (quantas vezes já conversaram) roda as frases; `previous` é a nota
 * que ele deu antes a este mesmo carro, nesta partida.
 */
export function guruSpeech(report, { visit = 0, previous = null } = {}) {
  const pool = OPENING[report.cls.id], out = [], diff = previous === null ? 0 : report.score - previous;
  if (diff >= 1) out.push(diff >= 10 ? `Agora sim, mexeu direito! Eram ${previous}, agora são ${report.score}.` : `Melhorou: de ${previous} para ${report.score}. É assim que se faz.`);
  else if (diff <= -1) out.push(`Ué, piorou? Eram ${previous}, agora são ${report.score}. Desfaz isso aí.`);
  else out.push(pool[visit % pool.length](report.car));
  const good = report.strengths[0], bad = report.problems[0];
  if (good) out.push(`${cap(PRAISE[good.id])}${bad ? ', isso eu reconheço.' : '.'}`);
  if (bad) out.push(ISSUE[bad.id](report.facts));
  const rec = report.recommendations.find(x => x.group !== 'engine') || report.recommendations[0];   // trocar de motor não é o primeiro conselho
  if (rec && report.score >= 95) out.push(`Se quiser frescura, ainda dá para pôr: ${rec.name}.`);
  else if (rec) out.push(visit % 2 ? `Se fosse meu, eu começava por aqui: ${rec.name}.` : `Meu conselho? ${rec.name}.`);
  else out.push('Na loja não tem mais nada que melhore isso para drift. Agora é treino.');
  return out.join(' ');
}
