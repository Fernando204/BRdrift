import { EXERCISES } from './GymExercises.js';

/**
 * Planta do interior das academias Ferro & Giz (uma só para todas as cidades). Puro, sem Three.js.
 *
 * x: esquerda (−) → direita (+) de quem olha do fundo para a rua; z: fundo (−) → porta de entrada (+). Metros.
 * Fundo ao centro: barra fixa (a atração da casa) e calistenia; fundo à esquerda e lateral esquerda: pesos livres, com a
 * parede de espelho; fundo à direita: máquinas; lateral direita: cardio; frente: recepção, descanso e vestiários.
 */
export const GYM = { halfX: 18, halfZ: 13, height: 5.2, spawn: { x: 0, z: 11.3, h: Math.PI }, door: { x: 0, halfWidth: 1.6 } };
export const LOCKERS = { x0: -18, x1: -9, z0: 4.6, z1: 13, mid: -13.5, ceiling: 2.9 };
const W = 0.12, H = Math.PI / 2;

/** Porta de dentro (z = +halfZ): zona do botão SAIR. */
export const atGymExit = (x, z) => z > GYM.halfZ - 1.75 && Math.abs(x - GYM.door.x) < 1.9;

// ---------------------------------------------------------------------- estações
/** Área ocupada pelo aparelho no espaço da estação [x0, z0, x1, z1]; null: não barra (colchonetes). */
export const FOOTPRINT = {
  barra: null, flexao: null, abdominal: null,
  paralelas: [-0.4, -0.6, 0.4, 0.6], supino: [-0.62, -0.95, 0.62, 0.62], rosca: [-0.5, 0.38, 0.5, 0.78], ombros: [-0.95, -0.75, 0.95, 0.3],
  puxada: [-0.45, -0.24, 0.45, 1.1], agachamento: [-0.72, 0.02, 0.72, 0.42], legpress: [-0.45, -1.15, 0.45, 1.35],
  esteira: [-0.46, -0.95, 0.46, 0.95], bicicleta: [-0.14, -0.6, 0.14, 0.62],
};
/** Onde o jogador fica ao terminar, se não for no próprio ponto de partida do movimento. */
const LEAVE = { paralelas: [0, 1.05], esteira: [0, -1.4] };
/** De onde cada movimento parte, no espaço da estação: [x, z, giro] (o `stand` de GymPoses; a esteira sobe andando). */
const START = {
  barra: [0, -0.06, 0], paralelas: [0, -1.05, 0], flexao: [0, -0.3, 0], abdominal: [0, 0.6, 0], supino: [0, 1.05, 0], rosca: [0, 0, 0], ombros: [0, 0.72, 0],
  puxada: [0, -0.72, 0], agachamento: [0, -0.62, 0], legpress: [0.86, -0.3, H], esteira: [0, -1.4, 0], bicicleta: [0.5, -0.28, 0],
};

const row = (ex, list) => list.map(([x, z, h], i) => ({ id: `${ex}-${i + 1}`, ex, x, z, h }));
export const STATIONS = [
  ...row('barra', [-4.5, -2.7, -0.9, 0.9, 2.7, 4.5].map(x => [x, -9.6, 0])),
  ...row('paralelas', [[-7.2, -9.5, 0], [7.2, -9.5, 0]]),
  ...row('flexao', [[-5.2, -5.7, 0], [-3.4, -5.7, 0]]),
  ...row('abdominal', [[3.4, -5.9, 0], [5.2, -5.9, 0]]),
  ...row('supino', [[-14.4, -4.4, H], [-14.4, -1.5, H], [-14.4, 1.4, H]]),
  ...row('rosca', [[-9.9, -3.4, -H], [-9.9, -1.2, -H]]),
  ...row('ombros', [[-9.9, -11.4, 0], [9.9, -11.4, 0]]),
  ...row('puxada', [[12.5, -11.0, Math.PI], [14.4, -11.0, Math.PI]]),
  ...row('agachamento', [[-15.9, -11.4, Math.PI], [-12.9, -11.4, Math.PI]]),
  ...row('legpress', [[10.0, -6.6, 0], [12.4, -6.6, 0]]),
  ...row('esteira', [-0.3, 1.2, 2.7, 4.2, 5.7].map(z => [15.7, z, H])),
  ...row('bicicleta', [-0.1, 1.2, 2.5, 3.8].map(z => [12.3, z, H])),
];
export const STATION = Object.fromEntries(STATIONS.map(s => [s.id, s]));
export const BARS = STATIONS.filter(s => s.ex === 'barra').map(s => s.id);

/** Do espaço da estação para o da academia (giro em torno de Y: frente +Z → heading). */
export function toRoom(s, x, z, out = {}) {
  const c = Math.cos(s.h), n = Math.sin(s.h);
  out.x = s.x + x * c + z * n, out.z = s.z - x * n + z * c;
  return out;
}
/** Ponto e direção de onde o movimento começa, e onde o jogador fica ao terminar. */
export const startOf = s => { const [x, z, yaw] = START[s.ex]; return { ...toRoom(s, x, z), h: s.h + yaw }; };
export const leaveOf = s => { const p = LEAVE[s.ex]; return p ? { ...toRoom(s, ...p), h: s.h } : startOf(s); };

function rectOf(s, [x0, z0, x1, z1]) {
  const a = toRoom(s, x0, z0), b = toRoom(s, x1, z1);
  return [Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z)];
}

// ---------------------------------------------------------------------- o que não é estação
/** Aparelhos de cenário (sem exercício): [tipo, x, z, giro, meia largura x, meia profundidade z no espaço deles]. */
export const MACHINES = [
  ['remada', 16.4, -10.9, Math.PI, 0.45, 0.95], ['crossover', 16.9, -6.4, -H, 1.75, 0.45],
  ['extensora', 10.0, -3.3, 0, 0.5, 0.7], ['flexora', 12.3, -3.3, 0, 0.45, 0.95], ['triceps', 14.5, -3.3, 0, 0.45, 0.6],
  ['eliptico', 12.3, 5.2, H, 0.34, 0.9], ['eliptico', 12.3, 6.5, H, 0.34, 0.9],
];
/** Suportes de halteres encostados no espelho (centro z, comprimento 2,3 m). */
export const DUMBBELL_RACKS = [-5.2, -2.6, 0, 2.6];
export const RACK_X = -17.35;
export const PLATE_TREES = [[-10.9, -9.2], [-17.2, -8.7], [-11.6, 2.6]];
export const COUNTER = { x0: -6.0, x1: -5.25, z0: 7.9, z1: 11.3 };
export const RECEPTION = { x: -6.75, z: 9.7, h: H };
export const KIOSK = { x: 0, z: -6.3 };
export const SOFAS = [[7.0, 11.6, 2.4, 0.9, Math.PI], [10.6, 9.6, 0.9, 2.2, -H]];
export const COFFEE = [7.4, 9.8];
export const PLANTS = [[4.9, 12.2], [11.9, 12.2], [-2.5, 12.3], [2.5, 12.3], [-8.4, 7.9], [17.3, 7.9], [8.35, -12.3], [-8.35, -12.3]];
export const FOUNTAINS = [[-8.8, 5.6], [-8.8, 6.5]];
export const SHELF = { x0: 13.2, x1: 16.8, z0: 12.35, z1: 12.85 };        // loja de suplementos
export const PARTITIONS = [[-8.94, 7.3, -2.4, 7.4], [2.4, 7.3, 8.6, 7.4]];
export const COLUMNS = [[-8.5, -7.6], [8.5, -7.6], [-8.5, 3.4], [8.5, 3.4]];

/** Zona do painel de rankings. */
export const atKiosk = (x, z) => Math.hypot(x - KIOSK.x, z - KIOSK.z) < 1.7;

/** Paredes internas (vestiários): [x0, z0, x1, z1]; portas são os vãos entre elas. */
const L = LOCKERS;
export const DOORS = [{ x0: -16.2, x1: -15.0, label: 'masculino' }, { x0: -12.0, x1: -10.8, label: 'feminino' }];
export const WALLS = [
  [L.x0, L.z0 - W, DOORS[0].x0, L.z0], [DOORS[0].x1, L.z0 - W, DOORS[1].x0, L.z0], [DOORS[1].x1, L.z0 - W, L.x1, L.z0],
  [L.x1 - W, L.z0, L.x1, L.z1], [L.mid - W / 2, L.z0, L.mid + W / 2, L.z1],
];
/** Vestiários: cada um espelha o outro em torno da parede do meio. [x0, z0, x1, z1] do masculino (parede de fora em x = −18). */
export const LOCKER_ROOM = {
  lockers: [-17.95, 5.4, -17.4, 8.6], bench: [-16.4, 6.4, -15.95, 8.6], sinks: [-14.1, 5.6, -13.6, 8.2],
  stalls: [[-17.95, 11.2, -16.75, 12.95], [-16.7, 11.2, -15.5, 12.95]], showers: [[-15.0, 11.2, -13.6, 12.95]],
};
const mirrored = ([x0, z0, x1, z1]) => [2 * L.mid - x1, z0, 2 * L.mid - x0, z1];
export const lockerRects = side => { const m = side ? mirrored : r => r, R = LOCKER_ROOM; return { lockers: m(R.lockers), bench: m(R.bench), sinks: m(R.sinks), stalls: R.stalls.map(m), showers: R.showers.map(m) }; };

// ---------------------------------------------------------------------- colisão
export const SOLIDS = [
  ...STATIONS.filter(s => FOOTPRINT[s.ex]).map(s => [...rectOf(s, FOOTPRINT[s.ex]), s.id]),
  ...STATIONS.filter(s => s.ex === 'supino').map(s => rectOf(s, [-1.12, -0.62, 1.12, -0.2])),           // pontas das barras
  ...STATIONS.filter(s => s.ex === 'agachamento').map(s => rectOf(s, [-1.12, -0.12, 1.12, 0.42])),
  ...MACHINES.map(([, x, z, h, hw, hd]) => rectOf({ x, z, h }, [-hw, -hd, hw, hd])),
  ...DUMBBELL_RACKS.map(z => [-18, z - 1.2, RACK_X + 0.35, z + 1.2]),
  [COUNTER.x0, COUNTER.z0, COUNTER.x1, COUNTER.z1], [-8.94, COUNTER.z0 - 0.0, COUNTER.x0, COUNTER.z0 + 0.1],
  [KIOSK.x - 0.5, KIOSK.z - 0.28, KIOSK.x + 0.5, KIOSK.z + 0.28],
  ...SOFAS.map(([x, z, w, d]) => [x - w / 2, z - d / 2, x + w / 2, z + d / 2]),
  [COFFEE[0] - 0.55, COFFEE[1] - 0.35, COFFEE[0] + 0.55, COFFEE[1] + 0.35],
  [SHELF.x0, SHELF.z0, SHELF.x1, SHELF.z1], ...PARTITIONS,
  ...COLUMNS.map(([x, z]) => [x - 0.22, z - 0.22, x + 0.22, z + 0.22]),
  ...[0, 1].flatMap(k => { const r = lockerRects(k); return [r.lockers, r.bench, r.sinks, ...r.stalls]; }),
];
/** Obstáculos redondos [x, z, raio]: postes da barra fixa, vasos, árvores de anilhas, bebedouros. */
export const CIRCLES = [
  ...[-5.4, -3.6, -1.8, 0, 1.8, 3.6, 5.4].map(x => [x, -9.6, 0.07]),
  ...PLANTS.map(([x, z]) => [x, z, 0.3]), ...PLATE_TREES.map(([x, z]) => [x, z, 0.32]), ...FOUNTAINS.map(([x, z]) => [x, z, 0.24]),
];

function pushOut(body, x0, z0, x1, z1, R) {
  const px = Math.max(x0, Math.min(x1, body.x)), pz = Math.max(z0, Math.min(z1, body.z));
  const dx = body.x - px, dz = body.z - pz, d = Math.hypot(dx, dz);
  if (d >= R) return;
  if (d > 1e-5) return void (body.x = px + dx / d * R, body.z = pz + dz / d * R);
  const l = body.x - x0, r = x1 - body.x, b = body.z - z0, f = z1 - body.z, m = Math.min(l, r, b, f);
  if (m === l) body.x = x0 - R;
  else if (m === r) body.x = x1 + R;
  else if (m === b) body.z = z0 - R;
  else body.z = z1 + R;
}

/** Tira o corpo de paredes e aparelhos; `skip`: estação em que ele está entrando (não barra). */
export function collideGym(body, R = 0.34, skip = null) {
  for (const w of WALLS) pushOut(body, w[0], w[1], w[2], w[3], R);
  for (const s of SOLIDS) if (!skip || s[4] !== skip) pushOut(body, s[0], s[1], s[2], s[3], R);
  body.x = Math.max(-GYM.halfX + R, Math.min(GYM.halfX - R, body.x));
  body.z = Math.max(-GYM.halfZ + R, Math.min(GYM.halfZ - R, body.z));
}

/** Estação oferecida a quem está em (x, z), olhando para h: a mais perto, das que `free` aceita. */
export function stationNear(x, z, free = () => true) {
  let best = null, bd = 1e9;
  for (const s of STATIONS) {
    const a = startOf(s), d = Math.min(Math.hypot(a.x - x, a.z - z), Math.hypot(s.x - x, s.z - z) * 0.9);
    if (d < bd && d < (EXERCISES[s.ex].group === 'musculacao' ? 1.35 : 1.15) && free(s)) best = s, bd = d;
  }
  return best;
}
