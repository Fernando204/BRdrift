import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  RESIDENCE_LAYOUT as L, GATES, GARAGE_BAYS, DEBUG_SPOT, DOOR_ZONE, DOOR_OUTSIDE, HEADING_TO_BUILDING,
  residenceWorldPoint, residenceToLocal, residenceHeading, residenceBlocks, residenceLocalFloor, residenceSolids,
  gateLeafSegment, gateInReach, atBuildingDoor, pushOutOfLocalRect, pushOutOfSegment,
} from '../src/environment/residence/ResidenceLayout.js';
import {
  FLOOR_HEIGHT, STEP_UP, STAIR_WALLS, STAIRS_SPAWN, STAIRS_EXIT_ZONE, APT4_DOOR_ZONE, APT4_DOOR_OUTSIDE,
  stairFloorAt, wallAt, APARTMENT, APARTMENT_SPAWN, APARTMENT_EXIT_ZONE, apartmentWalls, APARTMENT_FURNITURE,
  APARTMENT_CIRCLES, APARTMENT_DOOR_LEAVES,
} from '../src/environment/residence/ResidenceInteriorLayout.js';
import { CLUB_LAYOUT } from '../src/environment/club/ClubLayout.js';
import { WORKSHOP_LAYOUT } from '../src/environment/workshop/WorkshopLayout.js';
import { POSTOS } from '../src/environment/maps/city/postos.js';

const D = JSON.parse(readFileSync(new URL('../assets/maps/salto_de_pirapora/salto_de_pirapora.json', import.meta.url)));
const F = L.footprint;
const CAR_HALF = [0.88, 2.31];   // o maior carro do jogo (meia largura, meio comprimento)

test('referencial do lote: ida e volta; rumo de quem olha o prédio', () => {
  const p = residenceWorldPoint(2, -7), l = residenceToLocal(p.x, p.z);
  assert.ok(Math.abs(l.u - 2) < 1e-9 && Math.abs(l.v + 7) < 1e-9);
  const a = residenceWorldPoint(0, 4), b = residenceToLocal(a.x + Math.sin(HEADING_TO_BUILDING), a.z + Math.cos(HEADING_TO_BUILDING));
  assert.ok(Math.abs(b.u) < 1e-9 && Math.abs(b.v - 3) < 1e-9);
  assert.ok(Math.abs(residenceHeading(0, -1) - HEADING_TO_BUILDING) < 1e-12);
});

// ruas do mapa (segmentos) e a distância até a borda da pista mais próxima
const segments = [];
D.ruas.forEach((r, i) => { const sw = D.vias[i * 2 + 1] ? D.calcadas[r[0]] : 1.3; for (let k = 2; k < r.length - 2; k += 2) segments.push([r[k] / 10, r[k + 1] / 10, r[k + 2] / 10, r[k + 3] / 10, D.larguras[r[0]], D.nomes[r[1]], sw]); });
function nearest(x, z) {
  let best = [Infinity, null];
  for (const [x0, z0, x1, z1, hw, name, sw] of segments) {
    const dx = x1 - x0, dz = z1 - z0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)));
    // folga até o fim da calçada (ou do acostamento) da rua
    const edge = Math.hypot(x0 + t * dx - x, z0 + t * dz - z) - hw - sw;
    if (edge < best[0]) best = [edge, name, sw];
  }
  return best;
}

test('o lote fica na Rua Mário Antunes dos Santos, rente à calçada, sem invadir rua nem calçada', () => {
  for (let u = F.u0; u <= F.u1; u += 0.5) for (let v = F.v0; v <= 0; v += 0.5) {
    const p = residenceWorldPoint(u, v), [edge] = nearest(p.x, p.z);
    assert.ok(edge >= -0.05, `lote encosta numa rua em ${u},${v} (${edge.toFixed(2)} m além da calçada)`);
  }
  const front = residenceWorldPoint(0, 0), [edge, name] = nearest(front.x, front.z);
  assert.equal(name, L.street);
  assert.ok(Math.abs(edge) < 0.1, `a frente do lote fica no fim da calçada (${edge.toFixed(2)})`);
  // a rampa atravessa só a parte de dentro da calçada: o pé dela fica fora da pista
  const foot = residenceWorldPoint((L.ramp.u0 + L.ramp.u1) / 2, L.ramp.v1), [footEdge, , sw] = nearest(foot.x, foot.z);
  assert.ok(footEdge + sw > 0.5);
});

test('dentro da cidade, longe da mata, dos postos, da boate e da oficina', () => {
  for (const [u, v] of [[F.u0, F.v0], [F.u1, F.v0], [F.u0, F.v1], [F.u1, F.v1]]) {
    const p = residenceWorldPoint(u, v);
    assert.ok(Math.hypot(p.x, p.z) < 3080 - 40, 'perto demais da mata');
  }
  const c = residenceWorldPoint(0, -10);
  for (const p of POSTOS) assert.ok(Math.hypot(p.x - c.x, p.z - c.z) > 80, `perto do posto ${p.id}`);
  assert.ok(Math.hypot(CLUB_LAYOUT.x - c.x, CLUB_LAYOUT.z - c.z) > 300);
  assert.ok(Math.hypot(WORKSHOP_LAYOUT.x - c.x, WORKSHOP_LAYOUT.z - c.z) > 300);
});

test('só os lotes gerados no lugar do prédio saem; os vizinhos ficam', () => {
  const B = D.lotes, removed = [];   // [x, z, ângulo, largura, profundidade, tipo, ...] (dm)
  let neighbours = 0;
  for (let k = 0; k < B.length; k += 11) {
    const x = B[k] / 10, z = B[k + 1] / 10, a = B[k + 2] / 10 * Math.PI / 180, w = B[k + 3] / 10, d = B[k + 4] / 10;
    const rect = [x, z, Math.cos(a), Math.sin(a), w / 2, d / 2];
    if (residenceBlocks(x, z, Math.hypot(w, d) / 2, rect)) removed.push([x, z]);
    else if (Math.hypot(x - L.x, z - L.z) < 25) neighbours++;
  }
  // o terreno do prédio (11 x 26 m) cobre o lote dele e pedaços dos lotes do fundo
  assert.ok(removed.length >= 1 && removed.length <= 4, `lotes removidos: ${JSON.stringify(removed)}`);
  assert.ok(neighbours >= 2, 'as casas vizinhas continuam');
  const A = D.arvores;
  for (let k = 0; k < A.length; k += 3) assert.ok(!residenceBlocks(A[k] / 10, A[k + 1] / 10, 2), 'árvore dentro do lote');
});

// carro como três círculos ao longo do comprimento (como o ResidenceExterior faz)
function carHits(u, v, du, dv, leaves = []) {
  const r = CAR_HALF[0], off = CAR_HALF[1] - CAR_HALF[0];
  for (const k of [-off, 0, off]) {
    const cu = u + du * k, cv = v + dv * k;
    for (const s of residenceSolids()) if (pushOutOfLocalRect(cu, cv, r, s) > 0.02) return `parede ${s}`;
    for (const s of leaves) if (pushOutOfSegment(cu, cv, r, s) > 0.02) return 'folha do portão';
  }
  return null;
}

test('com o portão aberto, o carro vai da rua até cada vaga sem bater', () => {
  const open = GATES.car.leaves.map(l => gateLeafSegment(l, 1));
  for (const bay of GARAGE_BAYS) {
    const path = [[bay.u, DEBUG_SPOT.v], [bay.u, bay.v]];
    for (let k = 0; k <= 80; k++) {
      const u = path[0][0], v = path[0][1] + (path[1][1] - path[0][1]) * k / 80;
      const hit = carHits(u, v, 0, -1, open);
      assert.equal(hit, null, `vaga ${bay.id} em v = ${v.toFixed(2)}: ${hit}`);
      if (v < 0) assert.notEqual(residenceLocalFloor(u, v), null);
    }
  }
});

test('portão fechado barra o carro; as folhas abertas não invadem as vagas', () => {
  const closed = GATES.car.leaves.map(l => gateLeafSegment(l, 0));
  assert.notEqual(carHits(GARAGE_BAYS[0].u, -0.25, 0, -1, closed), null);
  const open = GATES.car.leaves.map(l => gateLeafSegment(l, 1));
  for (const bay of GARAGE_BAYS) assert.equal(carHits(bay.u, bay.v, 0, -1, open), null);
});

test('a pé: do portão social até a porta de alumínio (ENTRAR) sem bater em nada', () => {
  const open = GATES.walk.leaves.map(l => gateLeafSegment(l, 1));
  const path = [[1.15, 2], [1.15, -1.5], [DOOR_OUTSIDE.u, -3], [DOOR_OUTSIDE.u, DOOR_OUTSIDE.v]];
  for (let i = 0; i + 1 < path.length; i++) for (let k = 0; k <= 40; k++) {
    const u = path[i][0] + (path[i + 1][0] - path[i][0]) * k / 40, v = path[i][1] + (path[i + 1][1] - path[i][1]) * k / 40;
    for (const s of residenceSolids()) assert.equal(pushOutOfLocalRect(u, v, 0.32, s), 0, `parede em ${u.toFixed(2)},${v.toFixed(2)}`);
    for (const s of open) assert.equal(pushOutOfSegment(u, v, 0.32, s), 0, 'folha do portão social');
  }
  const door = residenceWorldPoint(DOOR_OUTSIDE.u, DOOR_OUTSIDE.v);
  assert.ok(atBuildingDoor(door.x, door.z));
  const street = residenceWorldPoint(DOOR_OUTSIDE.u, 3);
  assert.ok(!atBuildingDoor(street.x, street.z));
  assert.ok(DOOR_ZONE.v0 >= L.garage.v0 - 0.01);
});

test('controle do portão: de carro perto da frente (devagar); a pé, junto ao portão certo', () => {
  const car = residenceWorldPoint(-2.3, 5);
  assert.equal(gateInReach({ ...car }, true, 2), 'car');
  assert.equal(gateInReach({ ...car }, true, 12), null, 'rápido demais');
  const walk = residenceWorldPoint(1.15, 0.6), drive = residenceWorldPoint(-2.3, 0.6), far = residenceWorldPoint(-2.3, 8);
  assert.equal(gateInReach(walk, false), 'walk');
  assert.equal(gateInReach(drive, false), 'car');
  assert.equal(gateInReach(far, false), null);
});

// ---------------------------------------------------------------------- escadaria
const inZone = (z, x, zz, y = 0) => x >= z.x0 && x <= z.x1 && zz >= z.z0 && zz <= z.z1 && (z.y0 === undefined || y >= z.y0) && (z.y1 === undefined || y <= z.y1);

/** Anda pela escada (círculo r = 0,32) seguindo os pontos; devolve a altura final. */
function walkStairs(points, y0) {
  let y = y0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.05);
    for (let k = 1; k <= n; k++) {
      const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
      const floor = stairFloorAt(x, z, y);
      assert.ok(floor - y <= STEP_UP + 1e-9, `degrau alto demais em ${x.toFixed(2)},${z.toFixed(2)} (y ${y.toFixed(2)} → ${floor.toFixed(2)})`);
      assert.ok(y - floor < 0.5, `queda em ${x.toFixed(2)},${z.toFixed(2)} (y ${y.toFixed(2)} → ${floor.toFixed(2)})`);
      y = floor;
      for (const w of STAIR_WALLS) if (wallAt(w, y)) {
        assert.equal(pushOutOfLocalRect(x, z, 0.3, w), 0, `parede ${w} em ${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`);
      }
    }
  }
  return y;
}

const UP_ONE_FLOOR = [[0.55, -0.6], [0.55, 2.5], [1.7, 2.5], [1.7, -0.6]];

test('escadaria: da porta de alumínio sobe até a porta do apartamento 4 e desce de volta', () => {
  const S = STAIRS_SPAWN;
  assert.ok(inZone(STAIRS_EXIT_ZONE, S.x, S.z, S.y), 'aparece junto à porta (SAIR)');
  const path = [[S.x, S.z], [3.19, -0.7], [0.55, -0.7], ...UP_ONE_FLOOR, [0.55, -0.6], [0.55, 2.5], [1.7, 2.5], [1.7, -0.6], [0.6, -0.75]];
  const top = walkStairs(path, 0);
  assert.ok(Math.abs(top - 2 * FLOOR_HEIGHT) < 1e-9, `chega ao 2º andar (${top})`);
  assert.ok(inZone(APT4_DOOR_ZONE, 0.6, -0.75, top), 'ENTRAR na porta do apartamento 4');
  assert.ok(!inZone(APT4_DOOR_ZONE, 0.6, -0.75, FLOOR_HEIGHT), 'no 1º andar a porta não é a do apto 4');
  const back = walkStairs([[0.6, -0.75], [1.7, -0.6], [1.7, 2.5], [0.55, 2.5], [0.55, -0.6], [1.7, -0.6], [1.7, 2.5], [0.55, 2.5], [0.55, -0.6], [3.19, -0.7], [S.x, S.z]], top);
  assert.equal(back, 0);
  const O = APT4_DOOR_OUTSIDE;
  assert.equal(stairFloorAt(O.x, O.z, O.y), O.y);
});

test('escadaria: o vão do último lance tem parede; sob o lance do térreo é fechado', () => {
  const top = 2 * FLOOR_HEIGHT;
  assert.ok(STAIR_WALLS.some(w => wallAt(w, top) && pushOutOfLocalRect(0.5, 0.05, 0.3, w) > 0), 'parede sobre o vão no último andar');
  assert.ok(STAIR_WALLS.some(w => wallAt(w, 0) && pushOutOfLocalRect(1.7, 0.05, 0.3, w) > 0), 'fechamento sob o lance');
  assert.ok(!STAIR_WALLS.some(w => wallAt(w, 2.2) && pushOutOfLocalRect(1.7, 0.4, 0.3, w) > 0), 'o lance de cima está livre');
});

// ---------------------------------------------------------------------- apartamento 4
/** Células livres para o jogador (r = 0,32) e busca em largura a partir da porta. */
function reachable() {
  const A = APARTMENT, step = 0.05, R = 0.32;
  const walls = apartmentWalls(), solids = [...Object.values(APARTMENT_FURNITURE), ...Object.values(APARTMENT_DOOR_LEAVES)];
  const free = (x, z) => walls.every(w => pushOutOfLocalRect(x, z, R, w) === 0)
    && solids.every(s => pushOutOfLocalRect(x, z, R, s) === 0)
    && APARTMENT_CIRCLES.every(([cx, cz, r]) => Math.hypot(x - cx, z - cz) >= r + R);
  const nx = Math.round(A.width / step), nz = Math.round(A.depth / step), seen = new Uint8Array((nx + 1) * (nz + 1));
  const key = (i, j) => j * (nx + 1) + i, queue = [];
  const i0 = Math.round(APARTMENT_SPAWN.x / step), j0 = Math.round(APARTMENT_SPAWN.z / step);
  assert.ok(free(i0 * step, j0 * step), 'o ponto de entrada está livre');
  seen[key(i0, j0)] = 1, queue.push([i0, j0]);
  while (queue.length) {
    const [i, j] = queue.pop();
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + a, jj = j + b;
      if (ii < 0 || jj < 0 || ii > nx || jj > nz || seen[key(ii, jj)] || !free(ii * step, jj * step)) continue;
      seen[key(ii, jj)] = 1, queue.push([ii, jj]);
    }
  }
  return (x, z) => !!seen[key(Math.round(x / step), Math.round(z / step))];
}

test('apartamento 4: da porta se chega a todos os cômodos e diante de cada móvel', () => {
  const ok = reachable();
  const spots = {
    'sofá': [1.3, 6.5], 'TV': [4.5, 5.7], 'pia da cozinha': [3.1, 1.0], 'fogão': [3.95, 0.97], 'geladeira': [2.1, 1.05],
    'tanque': [0.95, 0.5], 'máquina de lavar': [1.0, 1.3], 'vaso sanitário': [6.4, 1.1], 'pia do banheiro': [7.45, 1.75],
    'box': [7.0, 0.6], 'cama': [6.0, 5.1], 'guarda-roupa': [7.4, 3.65], 'escrivaninha': [6.2, 6.2], 'janela da sala': [2.6, 7.4],
    'janela do quarto': [7.4, 7.45],
  };
  for (const [name, [x, z]] of Object.entries(spots)) assert.ok(ok(x, z), `não chega: ${name}`);
  const S = APARTMENT_SPAWN, E = APARTMENT_EXIT_ZONE;
  assert.ok(S.x >= E.x0 && S.x <= E.x1 && S.z >= E.z0 && S.z <= E.z1, 'aparece junto à porta (SAIR)');
});

test('apartamento 4: móveis dentro dos próprios cômodos, sem atravessar paredes', () => {
  const A = APARTMENT, walls = apartmentWalls();
  for (const [name, [x0, z0, x1, z1]] of Object.entries(APARTMENT_FURNITURE)) {
    assert.ok(x0 >= -1e-9 && z0 >= -1e-9 && x1 <= A.width + 1e-9 && z1 <= A.depth + 1e-9, `${name} fora do apartamento`);
    for (const w of walls) {
      const overlap = Math.min(x1, w[2]) - Math.max(x0, w[0]) > 0.01 && Math.min(z1, w[3]) - Math.max(z0, w[1]) > 0.01;
      assert.ok(!overlap, `${name} atravessa a parede ${w}`);
    }
  }
});
