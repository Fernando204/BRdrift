/**
 * Os exercícios da academia: nomes, ritmo e limites. Puro (sem Three.js): o servidor usa a mesma tabela (server/src/main/
 * resources/gym.json, gerada por tools/gerar_academia.mjs) para contar as repetições por conta própria.
 *
 * - `enter`/`exit` s: ir para a posição e voltar (fora da contagem).
 * - `cycle` s: uma repetição completa. A barra fixa não tem ciclo: quem sobe e desce é o jogador (PullupModel.js).
 * - `cap`: repetições de uma série (depois dela o exercício termina sozinho); nos aparelhos de cardio, `maxSeconds`.
 * - `turn`: fração do ciclo parada no começo e no fim do curso.
 */
export const EXERCISES = {
  barra: { name: 'Barra fixa', group: 'calistenia', manual: true, maxSeconds: 300, verb: 'Fazer barra fixa' },
  paralelas: { name: 'Paralelas', group: 'calistenia', cycle: 2.2, cap: 30, verb: 'Fazer paralelas' },
  flexao: { name: 'Flexão de braços', group: 'calistenia', cycle: 1.8, cap: 50, verb: 'Fazer flexões' },
  abdominal: { name: 'Abdominal', group: 'calistenia', cycle: 2.2, cap: 50, verb: 'Fazer abdominais' },
  supino: { name: 'Supino reto', group: 'musculacao', cycle: 2.8, cap: 20, verb: 'Treinar supino' },
  rosca: { name: 'Rosca direta', group: 'musculacao', cycle: 2.6, cap: 20, verb: 'Treinar rosca direta' },
  ombros: { name: 'Desenvolvimento de ombros', group: 'musculacao', cycle: 2.7, cap: 20, verb: 'Treinar ombros' },
  puxada: { name: 'Puxada na polia', group: 'musculacao', cycle: 2.7, cap: 20, verb: 'Treinar puxada' },
  agachamento: { name: 'Agachamento', group: 'musculacao', cycle: 3, cap: 20, verb: 'Treinar agachamento' },
  legpress: { name: 'Leg press', group: 'musculacao', cycle: 3, cap: 20, verb: 'Treinar leg press' },
  esteira: { name: 'Esteira', group: 'cardio', cardio: true, speed: 2.9, maxSeconds: 1800, verb: 'Correr na esteira' },
  bicicleta: { name: 'Bicicleta ergométrica', group: 'cardio', cardio: true, cycle: 0.8, speed: 7.2, maxSeconds: 1800, verb: 'Pedalar' },
};
export const EXERCISE_IDS = Object.keys(EXERCISES);
export const GROUPS = { calistenia: 'Calistenia', musculacao: 'Musculação', cardio: 'Cardio' };

/** Tempo na posição antes de a contagem começar (o mesmo nos dois lados da rede). */
export const ENTER_SECONDS = { barra: 2.15, paralelas: 1.6, flexao: 2, abdominal: 2.3, supino: 3.95, rosca: 1.85, ombros: 2.45, puxada: 2.15, agachamento: 3.1, legpress: 2.9, esteira: 1.6, bicicleta: 2.1 };
export const EXIT_RATE = 1.2;        // sair é o caminho da entrada ao contrário, um pouco mais rápido

const smooth = t => t * t * (3 - 2 * t);
/** Posição q (0..1) de uma repetição automática na fase p (0..1): vai, segura um instante, volta com controle, segura. */
export function repPosition(p) {
  if (p < 0.4) return smooth(p / 0.4);
  if (p < 0.47) return 1;
  if (p < 0.93) return 1 - smooth((p - 0.47) / 0.46);
  return 0;
}

/** Repetições completas de um exercício automático `s` segundos depois de começar a contar. */
export function repsAt(id, s) {
  const e = EXERCISES[id];
  if (e.manual || e.cardio || s <= 0) return 0;
  return Math.min(e.cap, Math.floor(s / e.cycle + 1e-9));
}
/** Segundos até a série terminar sozinha. */
export const seriesSeconds = id => { const e = EXERCISES[id]; return e.maxSeconds ?? e.cap * e.cycle; };
/** Metros percorridos nos aparelhos de cardio (a esteira leva 3 s para chegar ao ritmo). */
export function metersAt(id, s) {
  const e = EXERCISES[id];
  if (!e.cardio || s <= 0) return 0;
  const ramp = 3, t = Math.min(s, ramp);
  return e.speed * (t * t / (2 * ramp) + Math.max(0, s - ramp));
}
export const beltSpeed = (id, s) => EXERCISES[id].speed * Math.min(1, Math.max(0, s / 3));
