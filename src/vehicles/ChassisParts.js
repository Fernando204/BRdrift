/**
 * Peças de chassi da oficina: freios (pé e mão), pneus, transmissão e suspensão. Só dados: o efeito físico de
 * cada opção ("fx") é aplicado por Chassis.js (uma vez por configuração, não a cada quadro) e usado por
 * PhysicsSystem. Ficam guardadas no mesmo mapa das peças de motor (setup.parts / OwnedCar.parts no servidor):
 * {categoria: opção}, a 0 é a original. Os preços ficam no catálogo do servidor (performance.parts.categories).
 *
 * Cada opção traz, além do nome e da descrição, os prós e contras mostrados na oficina. Os números vêm de
 * componentes reais (atrito de pastilha, raio do disco, área dos pistões da pinça, massa térmica, composto
 * do pneu, relações de câmbio), não de "+X% de desempenho".
 */

/** Grupos de chassi na oficina (categorias da aba Desempenho). */
export const CHASSIS_GROUPS = [
  { id: 'brakes', name: 'Freios' },
  { id: 'tires', name: 'Pneus' },
  { id: 'transmission', name: 'Transmissão' },
  { id: 'suspension', name: 'Suspensão' },
  { id: 'steering', name: 'Direção' },
];

export const CHASSIS_CATEGORIES = [
  // ------------------------------------------------------------------ freio de pé
  {
    id: 'brakeDiscs', group: 'brakes', name: 'Discos de freio',
    options: [
      { name: 'Original', description: 'Discos (e tambores) de fábrica: pouca massa para guardar calor.' },
      {
        name: 'Discos ventilados e perfurados',
        description: 'Aletas internas e furos: o disco troca muito mais calor com o ar e esquenta menos a cada frenagem forte.',
        pros: ['Esquenta menos (+45% de massa térmica)', 'Esfria 60% mais rápido'], cons: ['Não aumenta a força de frenagem'],
        fx: { radius: 1, heat: 1.45, cool: 1.6 },
      },
      {
        name: 'Discos maiores ventilados e ranhurados (+2")',
        description: 'Disco de diâmetro maior com suporte de pinça: mais braço de alavanca (mais torque de frenagem com a mesma pressão) e bem mais massa para o calor.',
        pros: ['+16% de torque de frenagem', 'Massa térmica dobrada'], cons: ['Mais peso não suspenso (rodas maiores recomendadas)'],
        fx: { radius: 1.16, heat: 2.1, cool: 2.0 },
      },
      {
        name: 'Discos de carbono-cerâmica',
        description: 'Os de supercarro: diâmetro grande, aguentam temperaturas altíssimas sem perder atrito e quase não sofrem fadiga.',
        pros: ['+20% de torque de frenagem', 'Fadiga só acima de ~700 °C'], cons: ['Caros', 'Pouca diferença com pastilha original'],
        fx: { radius: 1.2, heat: 1.7, cool: 2.4, fade: 300 },
      },
    ],
  },
  {
    id: 'brakePads', group: 'brakes', name: 'Pastilhas',
    options: [
      { name: 'Original', description: 'Composto orgânico de rua: silencioso, morde bem frio, mas perde atrito ("fadiga") acima de ~380 °C.' },
      {
        name: 'Pastilhas esportivas (cerâmicas)',
        description: 'Composto cerâmico de maior atrito e que aguenta mais temperatura antes de perder eficiência.',
        pros: ['Atrito 0,45 (original 0,38): +18% de força', 'Fadiga só acima de ~520 °C'], cons: ['Mais pó nas rodas'],
        fx: { mu: 0.45, fadeT: 520 },
      },
      {
        name: 'Pastilhas de competição (sinterizadas)',
        description: 'Composto metálico de pista: atrito altíssimo quente, mas morde menos com o freio frio (abaixo de ~150 °C).',
        pros: ['Atrito 0,52: +37% de força', 'Fadiga só acima de ~680 °C'], cons: ['Frias, freiam 15% menos', 'Gastam o disco'],
        fx: { mu: 0.52, fadeT: 680, coldBite: 0.85 },
      },
    ],
  },
  {
    id: 'brakeCalipers', group: 'brakes', name: 'Pinças',
    options: [
      { name: 'Original', description: 'Pinça flutuante de um pistão.' },
      {
        name: 'Pinças fixas de 4 pistões',
        description: 'Mais área de pistão apertando a pastilha (mais força com a mesma pressão) e pinça rígida: pedal firme.',
        pros: ['+30% de força de aperto'], cons: [],
        fx: { clamp: 1.3 },
      },
      {
        name: 'Pinças fixas de 6 pistões',
        description: 'Pinças de competição em alumínio forjado, com pastilha maior: o máximo de força e de rigidez.',
        pros: ['+55% de força de aperto'], cons: ['Precisa de roda aro 17 ou maior (visual)'],
        fx: { clamp: 1.55 },
      },
    ],
  },
  {
    id: 'brakeSystem', group: 'brakes', name: 'Sistema de freio',
    options: [
      { name: 'Original', description: 'Mangueiras de borracha, fluido DOT 4 e servo de fábrica.' },
      {
        name: 'Flexíveis em aço trançado e fluido DOT 5.1',
        description: 'As mangueiras não incham com a pressão: o freio responde mais rápido. O fluido ferve mais tarde (atrasa a fadiga).',
        pros: ['Resposta 40% mais rápida', 'Fadiga 40 °C mais tarde'], cons: [],
        fx: { response: 0.07, fade: 40 },
      },
      {
        name: 'Servo maior e válvula de balanço ajustável',
        description: 'Mais pressão no sistema e a divisão de força entre os eixos acertada para o peso que o carro tem agora (inclusive com outro motor).',
        pros: ['+12% de pressão', 'Balanço ideal para a distribuição de peso', 'Resposta rápida (inclui os flexíveis)'], cons: [],
        fx: { response: 0.07, fade: 40, force: 1.12, idealBias: true },
      },
    ],
  },
  {
    id: 'handbrake', group: 'brakes', name: 'Freio de mão',
    options: [
      { name: 'Original (cabo)', description: 'Alavanca com cabo nas rodas traseiras: segura bem e freia o carro, mas em reta e em velocidade não chega a travar as rodas. Em curva (pneus já trabalhando de lado) ou freando junto, solta a traseira.' },
      {
        name: 'Cabo reforçado e pastilhas traseiras esportivas',
        description: 'Cabo sem folga e material de atrito melhor: trava as rodas traseiras em velocidades baixas e médias.',
        pros: ['+40% de força', 'Trava a traseira até ~80 km/h em reta'], cons: [],
        fx: { force: 1.2, response: 0.12 },
      },
      {
        name: 'Freio de mão hidráulico (drift)',
        description: 'Alavanca vertical com cilindro próprio ligado às pinças traseiras: trava a traseira na hora, em qualquer velocidade. A ferramenta para iniciar e corrigir drift.',
        pros: ['Trava a traseira em qualquer velocidade', 'Resposta quase instantânea'], cons: ['Com tração traseira, abre a embreagem enquanto puxado'],
        fx: { force: 1.8, min: 1.5, response: 0.05 },
      },
      {
        name: 'Hidráulico com pinça dupla de competição',
        description: 'Segunda pinça só para o freio de mão, com pastilha de competição: trava a traseira mesmo em carros pesados e com muita carga no eixo.',
        pros: ['Força máxima: trava até com motor pesado atrás'], cons: [],
        fx: { force: 2.6, min: 2.2, response: 0.04 },
      },
    ],
  },
  // ------------------------------------------------------------------ pneus
  {
    id: 'tires', group: 'tires', name: 'Composto dos pneus',
    options: [
      { name: 'Original (rua)', description: 'Pneu de passeio: dura muito, roda leve e aceita terra e chuva.' },
      {
        name: 'Esportivo (UHP)',
        description: 'Pneu de alto desempenho de rua: borracha mais macia e carcaça mais rígida.',
        pros: ['+7% de aderência', 'Resposta de direção mais rápida'], cons: ['Um pouco mais de resistência à rolagem', 'Pior na terra'],
        fx: { mu: 1.07, stiff: 1.08, crr: 1.04, offroad: 0.95 },
      },
      {
        name: 'Semi-slick (track day)',
        description: 'Pouco sulco e composto de pista homologado para rua.',
        pros: ['+15% de aderência', 'Esterço muito preciso'], cons: ['Mais rolagem (gasta mais)', 'Ruim fora do asfalto'],
        fx: { mu: 1.15, stiff: 1.15, crr: 1.08, offroad: 0.82 },
      },
      {
        name: 'Slick de competição',
        description: 'Sem sulco nenhum: o máximo de borracha no chão.',
        pros: ['+24% de aderência', 'Frenagem e curva no limite do carro'], cons: ['Muita rolagem', 'Perigoso na terra (−35%)'],
        fx: { mu: 1.24, stiff: 1.22, crr: 1.12, offroad: 0.65 },
      },
      {
        name: 'Pneu de drift (composto duro)',
        description: 'Composto duro e liso, feito para escorregar de forma progressiva e durar em fumaça: a traseira solta fácil e segura o ângulo.',
        pros: ['Solta a traseira com facilidade', 'Escorregamento progressivo'], cons: ['−8% de aderência', 'Freia menos'],
        fx: { mu: 0.92, stiff: 0.9, crr: 0.96, offroad: 1, slide: 0.86 },
      },
    ],
  },
  // ------------------------------------------------------------------ transmissão
  {
    id: 'gearbox', group: 'transmission', name: 'Câmbio',
    options: [
      { name: 'Original', description: 'Relações de fábrica, espaçadas para economia e conforto.' },
      {
        name: 'Câmbio de relações curtas (close-ratio)',
        description: 'Mesma última marcha, as outras mais próximas: o giro cai menos a cada troca e o motor fica na faixa de força.',
        pros: ['Giro cai menos nas trocas', 'Retomadas mais fortes'], cons: ['1ª marcha mais longa (saída mais lenta sem diferencial curto)'],
        fx: { close: 0.82 },
      },
      {
        name: 'Câmbio sequencial de competição (dog-box)',
        description: 'Engates de dente, sem sincronizador: troca de marcha em ~70 ms e relações próximas.',
        pros: ['Trocas 4× mais rápidas', 'Relações próximas'], cons: ['Barulhento e caro'],
        fx: { close: 0.8, shiftTime: 0.07 },
      },
    ],
  },
  {
    id: 'finalDrive', group: 'transmission', name: 'Diferencial (relação final)',
    options: [
      { name: 'Original', description: 'Coroa e pinhão de fábrica.' },
      {
        name: 'Relação curta (+15%)',
        description: 'Todas as marchas 15% mais curtas: mais força na roda e aceleração, menos velocidade máxima por marcha.',
        pros: ['+15% de força na roda'], cons: ['Menor velocidade final', 'Giro mais alto na estrada (gasta mais)'],
        fx: { final: 1.15 },
      },
      {
        name: 'Relação longa (−12%)',
        description: 'Todas as marchas 12% mais longas: giro mais baixo na estrada e mais velocidade final se o motor tiver fôlego.',
        pros: ['Mais velocidade final com motor forte', 'Gasta menos na estrada'], cons: ['−12% de força na roda'],
        fx: { final: 0.88 },
      },
    ],
  },
  {
    id: 'differential', group: 'transmission', name: 'Blocante do diferencial',
    options: [
      { name: 'Original', description: 'O diferencial de fábrica do carro: aberto na maioria (a roda de dentro da curva patina e a de fora fica sem força) ou blocante nos esportivos que já saem com ele.' },
      {
        name: 'Blocante de discos (LSD 1,5 via)',
        description: 'Discos de atrito travam as duas rodas motrizes quando há torque: a que patina passa força para a que tem chão. Na curva, com o pé leve, elas ainda giram diferente.',
        pros: ['As duas rodas empurram na saída de curva', 'Drift sustentado e progressivo'], cons: ['Traseira mais solta ao tirar o pé'],
        fx: { lock: { preload: 120, power: 0.5, coast: 0.3 } },
      },
      {
        name: 'Diferencial bloqueado (soldado)',
        description: 'As duas rodas motrizes giram sempre juntas: derrapam ao mesmo tempo, como nos carros de drift de entrada. Em curva fechada devagar os pneus arrastam.',
        pros: ['A traseira solta inteira, de uma vez', 'Ângulo grande com pouca potência'], cons: ['Sai de frente em curva de baixa', 'Arrasta pneu em manobra'],
        fx: { lock: { preload: 1e6, power: 1, coast: 1 } },
      },
    ],
  },
  {
    id: 'clutch', group: 'transmission', name: 'Embreagem',
    options: [
      { name: 'Original', description: 'Disco orgânico e platô de fábrica, dimensionados para o motor original com alguma folga.' },
      {
        name: 'Embreagem reforçada (cerametálica)',
        description: 'Platô de carga alta e disco cerametálico: aguenta muito mais torque sem patinar.',
        pros: ['Aguenta 1,5× o original (no mínimo 450 N·m)'], cons: ['Pedal mais duro'],
        fx: { capMul: 1.5, capMin: 450 },
      },
      {
        name: 'Embreagem bi-disco de competição',
        description: 'Dois discos e volante leve: aguenta o torque de motores grandes e o giro sobe mais rápido.',
        pros: ['Aguenta 2,2× o original (no mínimo 950 N·m)', 'Conjunto 8% mais leve para girar'], cons: ['Engate seco'],
        fx: { capMul: 2.2, capMin: 950, inertia: 0.92 },
      },
      {
        name: 'Embreagem tri-disco de carbono',
        description: 'Para os motores mais fortes do jogo (V10, W12, W16 com turbo e nitro).',
        pros: ['Aguenta no mínimo 1.700 N·m', 'Conjunto 15% mais leve para girar'], cons: ['Cara'],
        fx: { capMul: 3, capMin: 1700, inertia: 0.85 },
      },
    ],
  },
  // ------------------------------------------------------------------ suspensão (aba Estética, mas é física)
  {
    id: 'suspension', group: 'suspension', name: 'Molas e amortecedores',
    options: [
      { name: 'Original', description: 'Molas e amortecedores de fábrica: confortáveis, o carro inclina bastante em curva e freada.' },
      {
        name: 'Molas esportivas e amortecedores',
        description: 'Molas 30% mais firmes e amortecedores a gás: menos rolagem da carroceria, pneus trabalhando mais retos.',
        pros: ['−20% de rolagem e arfagem', '+1,5% de aderência em curva', 'Resposta mais rápida'], cons: ['Mais duro nas lombadas'],
        fx: { roll: 0.8, relax: 0.92, camber: 0.015, harsh: 1.1, transfer: 0.97 },
      },
      {
        name: 'Coilover de rua (rosca, regulável)',
        description: 'Conjunto mola-amortecedor regulável em altura e carga: carro firme e estável.',
        pros: ['−35% de rolagem e arfagem', '+3% de aderência em curva', 'Transferência de peso mais controlada'], cons: ['Duro em meio-fio e buracos'],
        fx: { roll: 0.65, relax: 0.85, camber: 0.03, harsh: 1.25, transfer: 0.94 },
      },
      {
        name: 'Coilover de competição',
        description: 'Suspensão de pista: quase nenhuma rolagem e resposta imediata ao volante.',
        pros: ['−50% de rolagem e arfagem', '+4,5% de aderência em curva', 'Resposta imediata'], cons: ['Muito duro: perde velocidade em meio-fio e lombada'],
        fx: { roll: 0.5, relax: 0.78, camber: 0.045, harsh: 1.5, transfer: 0.9 },
      },
    ],
  },
  // ------------------------------------------------------------------ direção
  {
    id: 'steering', group: 'steering', name: 'Ângulo de esterço',
    options: [
      { name: 'Original', description: 'Mangas de eixo e batentes de fábrica: o ângulo que basta para manobrar, mas pouco para segurar o carro muito de lado.' },
      {
        name: 'Kit de ângulo (mangas de eixo encurtadas)',
        description: 'Mangas de eixo encurtadas e batentes recuados: as rodas da frente viram mais e a direção fica mais rápida. No modo drift o contra-esterço alcança ângulos maiores antes de bater no fim do curso.',
        pros: ['+8° de esterço no modo drift', 'Segura ângulos maiores sem rodar'], cons: ['Direção mais sensível'],
        fx: { lock: 8 },
      },
      {
        name: 'Kit de ângulo de competição',
        description: 'Bandejas, mangas e terminais próprios, como nos carros de campeonato: ângulo de sobra para recuperar o carro quase atravessado.',
        pros: ['+17° de esterço no modo drift', 'Recupera ângulos em que o original rodaria'], cons: ['Direção bem mais sensível: exige mão leve', 'Caro'],
        fx: { lock: 17 },
      },
    ],
  },
];

const BY_ID = Object.fromEntries(CHASSIS_CATEGORIES.map(c => [c.id, c]));
export const CHASSIS_PART_IDS = CHASSIS_CATEGORIES.map(c => c.id);

/** Opção instalada (0 = original) de uma categoria de chassi. */
export function chassisLevel(parts, id) {
  const c = BY_ID[id], v = Math.trunc(Number(parts?.[id]) || 0);
  return c ? Math.max(0, Math.min(c.options.length - 1, v)) : 0;
}

/** Efeito da opção instalada (objeto vazio na original). */
export function chassisFx(parts, id) {
  return BY_ID[id]?.options[chassisLevel(parts, id)]?.fx || {};
}

/**
 * Relações de marcha com o câmbio e o diferencial instalados (com o diferencial: [ré, neutro, 1ª...]).
 * Relações curtas: a última marcha fica igual e as outras se aproximam dela (r' = r_última · (r / r_última)^k).
 */
export function gearRatiosFor(physics, parts) {
  const base = physics.gearRatios, box = chassisFx(parts, 'gearbox'), fd = chassisFx(parts, 'finalDrive').final || 1;
  if (!box.close && fd === 1) return base;
  const top = base[base.length - 1];
  return base.map((r, i) => {
    if (i < 2) return r * fd;                          // ré e neutro
    const g = box.close ? top * (r / top) ** box.close : r;
    return Math.round(g * fd * 1000) / 1000;
  });
}
