/**
 * Peças de preparação do motor: o que cada uma é e o que muda no modelo físico (EngineModel.js).
 *
 * Cada categoria tem a opção 0 (original) e uma ou mais opções de peça. Os efeitos ("fx") são parâmetros
 * físicos, não percentuais de potência: vazão de admissão/escape, perfil do comando, taxa de compressão,
 * resistência dos componentes, vazão de combustível, qualidade da calibração da ECU, eficiência do
 * intercooler. O ganho de cada peça sai do modelo e depende do resto do conjunto (um escape livre rende
 * pouco num motor original e muito num motor com comando e turbo; bicos maiores sem remapeamento não
 * fazem nada; um comando bravo precisa de molas e de corte de giro mais alto para aparecer).
 *
 * O turbo (três kits) e o nitro já existiam na oficina e continuam com as mesmas regras de compra; aqui eles
 * ganham a descrição técnica (tamanho da turbina, intercooler, wastegate). Os preços ficam no catálogo
 * do servidor (server/src/main/resources/catalog.json → performance.parts); offline tudo é de graça.
 *
 * Nomes por sistema de alimentação: os motores de carburador (Chevette, Mustang 1965) e o K-Jetronic do
 * Porsche chamam algumas peças de outro jeito (ex.: "bicos" viram carburador/injeção).
 */

import { CHASSIS_CATEGORIES, CHASSIS_PART_IDS } from '../ChassisParts.js';

/** Grupos da oficina, na ordem em que aparecem. */
export const PART_GROUPS = [
  { id: 'air', name: 'Admissão e escape' },
  { id: 'head', name: 'Cabeçote e comando' },
  { id: 'bottom', name: 'Motor por dentro' },
  { id: 'fuel', name: 'Alimentação' },
  { id: 'ecu', name: 'Eletrônica' },
  { id: 'boost', name: 'Indução forçada' },
];

export const PART_CATEGORIES = [
  {
    id: 'intake', group: 'air', name: 'Admissão',
    options: [
      { name: 'Original', description: 'Caixa de filtro e tomada de ar de fábrica.' },
      {
        name: 'Filtro esportivo e tomada de ar frio',
        description: 'Filtro de alta vazão buscando ar fora do cofre: menos restrição e ar alguns graus mais frio. Ganha mais quanto mais ar o motor pede.',
        fx: { intakeFlow: 1.22, coldAir: 6 },
      },
      {
        name: 'Admissão completa: borboleta maior e coletor de dutos longos',
        names: { carb: 'Admissão completa: filtro, coletor polido e espaçador' },
        description: 'Corpo de borboleta maior e coletor com dutos sintonizados: tira a restrição de cima e enche melhor os cilindros na faixa de força do comando.',
        fx: { intakeFlow: 1.45, coldAir: 6, runner: 0.015 },
      },
    ],
  },
  {
    id: 'exhaust', group: 'air', name: 'Escape',
    options: [
      { name: 'Original', description: 'Coletor de ferro fundido, catalisador e abafadores de fábrica.' },
      {
        name: 'Escape esportivo (tubo maior, abafador direto)',
        description: 'Tubulação de diâmetro maior e abafador de passagem direta: menos contrapressão em giro alto. Com turbo, a turbina "respira" melhor e enche mais cedo.',
        fx: { exhaustFlow: 1.4 },
      },
      {
        name: 'Coletor dimensionado e escape completo',
        names: { turbo: 'Downpipe de 3" e escape completo', V8: 'Headers dimensionados e escape duplo 2,5"' },
        description: 'Coletor com tubos do mesmo comprimento (4-2-1) e escape inteiro: os pulsos ajudam a esvaziar os cilindros numa faixa de giro. Com turbo vira o downpipe largo, que baixa a contrapressão depois da turbina.',
        fx: { exhaustFlow: 1.7, header: 0.03 },
      },
    ],
  },
  {
    id: 'head', group: 'head', name: 'Cabeçote',
    options: [
      { name: 'Original', description: 'Dutos fundidos, válvulas e molas de fábrica.' },
      {
        name: 'Cabeçote preparado',
        description: 'Dutos retrabalhados e polidos, válvulas maiores, câmara corrigida e molas reforçadas: passa mais ar em giro alto, aguenta mais rotação sem flutuar válvula e detona um pouco menos.',
        fx: { headFlow: 1.25, valvetrainRpm: 900, knock: 0.3 },
      },
    ],
  },
  {
    id: 'cam', group: 'head', name: 'Comando de válvulas',
    options: [
      { name: 'Original', description: 'Perfil de fábrica, pensado em torque embaixo e economia.' },
      {
        name: 'Comando esportivo (272°)',
        names: { vtec: 'Comando VTEC esportivo (perfil alto 272°)' },
        description: 'Mais duração e levante: a faixa de força sobe uns 600 rpm e o motor enche melhor em cima, perdendo um pouco embaixo. Pede corte de giro mais alto para render.',
        fx: { camShift: 600, camVe: 1.025, camLow: 0.9, camHigh: 1.05, overlap: 0.3 },
      },
      {
        name: 'Comando de competição (292°)',
        names: { vtec: 'Comando VTEC de competição (perfil alto 292°)' },
        description: 'Perfil bravo, de corrida: muito mais fôlego em giro alto, marcha lenta irregular e pouca força embaixo. Com turbo, o cruzamento grande desperdiça pressão. Precisa de molas (cabeçote) e corte alto.',
        fx: { camShift: 1200, camVe: 1.04, camLow: 0.75, camHigh: 1.08, overlap: 0.7 },
      },
    ],
  },
  {
    id: 'pistons', group: 'bottom', name: 'Pistões',
    options: [
      { name: 'Original', description: 'Pistões fundidos de fábrica.' },
      {
        name: 'Pistões forjados de alta compressão (+1,5:1)',
        description: 'Para preparação aspirada: taxa mais alta queima melhor a mistura (mais torque em toda a faixa) e o forjado aguenta muito mais pressão. Com turbo, detona cedo: a ECU atrasa o ponto.',
        fx: { compression: 1.5, pistons: 1.9 },
      },
      {
        name: 'Pistões forjados de baixa compressão (−1,2:1)',
        description: 'Para turbo: taxa menor afasta a detonação e deixa usar mais pressão com o ponto certo; sozinha, a taxa menor perde um pouco de torque. Forjados, aguentam muita pressão.',
        fx: { compression: -1.2, pistons: 2.1 },
      },
    ],
  },
  {
    id: 'rods', group: 'bottom', name: 'Bielas',
    options: [
      { name: 'Original', description: 'Bielas de aço sinterizado ou forjado leve, de fábrica.' },
      {
        name: 'Bielas forjadas (perfil H)',
        description: 'Bielas forjadas com parafusos de alta resistência: o elo fraco dos motores originais com turbo. Aguentam o dobro de torque e mais rotação.',
        fx: { rods: 2.0, rodsRpm: 1200 },
      },
    ],
  },
  {
    id: 'crank', group: 'bottom', name: 'Virabrequim',
    options: [
      { name: 'Original', description: 'Virabrequim de fábrica.' },
      {
        name: 'Virabrequim forjado e balanceado',
        description: 'Aço forjado, balanceado com volante mais leve: mais resistência e rotação, menos atrito e o giro sobe mais rápido.',
        fx: { crank: 1.7, crankRpm: 1000, inertia: 0.85, friction: 0.97 },
      },
    ],
  },
  {
    id: 'injectors', group: 'fuel', name: 'Bicos injetores',
    names: { carb: 'Carburação', cis: 'Injeção mecânica' },
    options: [
      { name: 'Original', names: { carb: 'Carburador original' }, description: 'Vazão de combustível de fábrica.' },
      {
        name: 'Bicos injetores maiores (+50%)',
        names: { carb: 'Carburador maior (corpo duplo 40 mm), giclês recalibrados', cis: 'Distribuidor de combustível recalibrado (+50%)' },
        description: 'Mais combustível para mais ar. Na injeção, a ECU original não sabe usar bicos maiores: precisa de remapeamento.',
        fx: { injectors: 1.5, carbFlow: 1.3 },
      },
      {
        name: 'Bicos de alta vazão (+120%)',
        names: { carb: 'Conversão para injeção eletrônica (bicos, flauta e borboleta)', cis: 'Conversão para injeção eletrônica sequencial' },
        description: 'Vazão para preparação forte com turbo. No motor de carburador, troca o carburador por injeção eletrônica: some o venturi que restringe o ar e a ECU programável passa a funcionar.',
        fx: { injectors: 2.4, carbFlow: 1.75, efi: true },
      },
    ],
  },
  {
    id: 'fuelPump', group: 'fuel', name: 'Bomba de combustível',
    options: [
      { name: 'Original', description: 'Bomba de fábrica: sobra pouco além do motor original.' },
      {
        name: 'Bomba de alta vazão (255 L/h)',
        description: 'Garante pressão na linha com o motor pedindo muito combustível. Não adianta bico grande com bomba pequena (nem o contrário).',
        fx: { pump: 2.2 },
      },
    ],
  },
  {
    id: 'ecu', group: 'ecu', name: 'Gerenciamento',
    options: [
      { name: 'Original', names: { carb: 'Distribuidor original' }, description: 'Calibração de fábrica, conservadora: ponto e mistura feitos para o motor original.' },
      {
        name: 'Remapeamento (chip)',
        names: { carb: 'Ignição eletrônica mapeada', cis: 'Ajuste da injeção mecânica e do distribuidor' },
        description: 'Ponto de ignição e mistura refeitos para as peças instaladas, corte de giro 300 rpm mais alto e uso dos bicos maiores.',
        fx: { ecu: 1 },
      },
      {
        name: 'ECU programável com acerto em dinamômetro',
        description: 'Mapa feito no dinamômetro: ponto no limite da detonação, mistura certa, corte de giro no limite mecânico e controle eletrônico da pressão do turbo (regulável na oficina). Em motor de carburador ou injeção mecânica, precisa da conversão para injeção eletrônica.',
        fx: { ecu: 2 },
      },
    ],
  },
  {
    id: 'intercooler', group: 'boost', name: 'Intercooler',
    options: [
      { name: 'Original', description: 'O do kit de turbo (os kits intermediário e avançado trazem um pequeno).' },
      {
        name: 'Intercooler frontal',
        description: 'Esfria o ar comprimido pelo turbo: ar mais denso (mais potência) e menos detonação. Só funciona com turbo.',
        fx: { ic: 0.7, icDrop: 0.05, icMass: 1 },
      },
      {
        name: 'Intercooler frontal grande',
        description: 'Colmeia maior: esfria mais e demora muito mais para esquentar em puxadas longas (potência constante). Só funciona com turbo.',
        fx: { ic: 0.8, icDrop: 0.07, icMass: 1.9 },
      },
    ],
  },
];

/**
 * Kits de turbo (níveis 1–3, já vendidos na oficina). Cada kit é dimensionado para o motor em que é montado:
 * as vazões são frações da vazão de ar do motor original aspirado no giro de potência máxima (ṁref), então
 * "pequeno" num 1.6 é uma turbina tipo T25 e num V8 é bem maior. A pressão da wastegate de cada carro fica em
 * vehicles.config.js (tuning.turbo.bar), pensada para o motor original aguentar.
 *  - choke: vazão máxima do compressor (× ṁref; perto dela a eficiência cai e a pressão não se mantém);
 *  - full / onset: vazão de gás (× ṁref) em que a turbina sustenta 1 bar / começa a encher (fração de full);
 *    a pressão sustentada cresce com a vazão até o alvo da wastegate: turbina maior enche mais tarde;
 *  - eta: eficiência do compressor; turbine: restrição da turbina (contrapressão no coletor de escape);
 *  - maxBar: pressão máxima do controle eletrônico (ECU programável); lag: constante de tempo da turbina (s);
 *  - ic: eficiência do intercooler que vem no kit (0 = sem); fuel: o regulador progressivo de combustível do kit
 *    aumenta a vazão dos bicos sob pressão.
 */
export const TURBO_KITS = [
  null,
  { level: 1, size: 'pequena', wastegate: 'interna', choke: 1.6, full: 0.55, onset: 0.42, eta: 0.7, turbine: 1.5, maxBar: 1.1, lag: 0.28, ic: 0, fuel: 1.2 },
  { level: 2, size: 'média', wastegate: 'interna', choke: 2.2, full: 0.7, onset: 0.45, eta: 0.73, turbine: 1.2, maxBar: 1.5, lag: 0.4, ic: 0.6, fuel: 1.2 },
  { level: 3, size: 'grande', wastegate: 'externa', choke: 3.0, full: 0.85, onset: 0.48, eta: 0.75, turbine: 1.0, maxBar: 2.2, lag: 0.55, ic: 0.6, fuel: 1.2 },
];

export const TURBO_TEXT = [
  { name: 'Sem turbo', description: 'Motor como veio de fábrica.' },
  { name: 'Turbo básico', description: 'Turbina pequena, wastegate interna e válvula de alívio: enche cedo e dá fôlego nas retomadas, mas engasga em giro alto. Sem intercooler.' },
  { name: 'Turbo intermediário', description: 'Turbina média, intercooler pequeno e válvula de alívio: bem mais forte em giro alto, com um pouco mais de atraso.' },
  { name: 'Turbo avançado', description: 'Turbina grande, wastegate externa e intercooler: muito mais força em cima, enche mais tarde (mais atraso). Para render tudo, precisa de alimentação, ECU e motor forjado.' },
];

/** Peças de motor (as que EngineModel lê) e todas as peças guardadas no carro (motor + chassi). */
const CATEGORY = Object.fromEntries([...PART_CATEGORIES, ...CHASSIS_CATEGORIES].map(c => [c.id, c]));
export const PART_IDS = PART_CATEGORIES.map(c => c.id);
export const ALL_PART_IDS = [...PART_IDS, ...CHASSIS_PART_IDS];

export function partCategory(id) {
  return CATEGORY[id] || null;
}

/** Opção instalada (0 = original) de uma categoria, limitada às que existem. */
export function partLevel(parts, id) {
  const c = CATEGORY[id], v = Math.trunc(Number(parts?.[id]) || 0);
  return c ? Math.max(0, Math.min(c.options.length - 1, v)) : 0;
}

/** Peças instaladas (motor e chassi), só com as categorias conhecidas e opções válidas (o resto vira original). */
export function normalizeParts(parts) {
  const out = {};
  for (const id of ALL_PART_IDS) {
    const v = partLevel(parts, id);
    if (v) out[id] = v;
  }
  return out;
}

/** Nome de uma categoria/opção para o motor (carburador, injeção mecânica, VTEC, V8, com turbo). */
export function partName(entry, engine, turbo = false) {
  const n = entry?.names || {};
  const keys = [turbo && 'turbo', engine?.vtec && 'vtec', engine?.layout === 'V8' && 'V8', engine?.fuelSystem];
  for (const k of keys) if (k && n[k]) return n[k];
  return entry?.name || '';
}

/**
 * Chave estável de uma configuração completa (cache das medições de desempenho): motor trocado, turbo, nitro,
 * todas as peças (motor e chassi), pressão e rebaixamento (muda o centro de gravidade) e aro de
 * cada eixo (muda o raio dos pneus).
 */
export function setupKey(setup = {}) {
  const parts = normalizeParts(setup.parts);
  const p = ALL_PART_IDS.map(id => parts[id] || 0).join('');
  const boost = typeof setup.boost === 'number' ? Math.round(setup.boost * 100) : '-';
  const low = Math.round((+setup.lowering || 0) * 20);
  return `${setup.engine || '-'}|${setup.turbo | 0}|${setup.nitroKit ? 1 : 0}|${p}|${boost}|${low}|${setup.rimFront || 0}/${setup.rimRear || 0}`;
}

/**
 * Chave do motor montado (cache de EngineModel): só o que muda a curva, as trocas de marcha e a inércia (motor,
 * turbo, peças de motor, pressão, câmbio, diferencial e embreagem). Trocar freio ou pneu não remonta o motor.
 */
export function engineKey(setup = {}) {
  const parts = normalizeParts(setup.parts);
  const p = [...PART_IDS, 'gearbox', 'finalDrive', 'clutch'].map(id => parts[id] || 0).join('');
  const boost = typeof setup.boost === 'number' ? Math.round(setup.boost * 100) : '-';
  return `${setup.engine || '-'}|${setup.turbo | 0}|${p}|${boost}`;
}
