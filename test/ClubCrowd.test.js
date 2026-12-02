import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NAV_NODES, NAV_EDGES, NPC_RADIUS, blockedAt, segmentClear, findPath, danceSlots, BAR_SPOTS, TABLE_SPOTS, VIP_SEATS,
  GUTO_SEATS, BARTENDER_STATIONS, RESTROOM_SPOTS, VIP_RAIL_SPOTS, DJ_SPOT, DJ_ROUTE, CLUB_ENTRY, crowdSize,
} from '../src/environment/club/ClubNavigation.js';
import { INTERIOR, interiorFloorAt } from '../src/environment/club/ClubLayout.js';

const inside = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

test('todo ponto de passagem fica num lugar livre', () => {
  for (const [id, [x, z]] of Object.entries(NAV_NODES)) assert.ok(!blockedAt(x, z), `ponto ${id} bloqueado`);
});

test('toda aresta do grafo é andável (sem parede, móvel ou degrau alto no meio)', () => {
  for (const [a, b] of NAV_EDGES) {
    const [ax, az] = NAV_NODES[a], [bx, bz] = NAV_NODES[b];
    assert.ok(segmentClear(ax, az, bx, bz), `aresta ${a} → ${b} passa por obstáculo`);
  }
});

test('o grafo é conexo: de qualquer ponto se chega a qualquer outro', () => {
  const ids = Object.keys(NAV_NODES), seen = new Set([ids[0]]), queue = [ids[0]];
  while (queue.length) {
    const cur = queue.shift();
    for (const [a, b] of NAV_EDGES) {
      const next = a === cur ? b : b === cur ? a : null;
      if (next && !seen.has(next)) seen.add(next), queue.push(next);
    }
  }
  assert.deepEqual([...seen].sort(), ids.sort());
});

test('caminhos da porta até cada atividade: só trechos livres, chegando no destino', () => {
  const targets = [
    ...BAR_SPOTS, ...TABLE_SPOTS.flat(), ...VIP_RAIL_SPOTS, ...RESTROOM_SPOTS,
    ...VIP_SEATS.map(s => ({ x: s.approach[0], z: s.approach[1] })),
    ...danceSlots().map(([x, z]) => ({ x, z })),
    ...BARTENDER_STATIONS,
  ];
  for (const t of targets) {
    const path = findPath(CLUB_ENTRY.x, CLUB_ENTRY.z, t.x, t.z);
    let px = CLUB_ENTRY.x, pz = CLUB_ENTRY.z;
    for (const [x, z] of path) {
      assert.ok(segmentClear(px, pz, x, z), `trecho bloqueado a caminho de ${t.x},${t.z}: ${px},${pz} → ${x},${z}`);
      px = x, pz = z;
    }
    assert.deepEqual(path[path.length - 1], [t.x, t.z]);
  }
});

test('lugares de pé ficam livres e no piso certo', () => {
  for (const s of [...BAR_SPOTS, ...TABLE_SPOTS.flat(), ...VIP_RAIL_SPOTS, ...RESTROOM_SPOTS, ...BARTENDER_STATIONS]) {
    assert.ok(!blockedAt(s.x, s.z, 0.2), `lugar ${s.x},${s.z} bloqueado`);
  }
  for (const s of VIP_RAIL_SPOTS) assert.equal(interiorFloorAt(s.x, s.z), INTERIOR.vip.y);
  // bartender: entre o balcão e a bancada do fundo
  for (const s of BARTENDER_STATIONS) assert.ok(s.x > INTERIOR.bar.x1 && s.x < 14.2);
});

test('vagas da pista: dentro da pista, espaçadas, em número suficiente', () => {
  const slots = danceSlots(), D = INTERIOR.danceFloor;
  assert.ok(slots.length >= 30, `${slots.length} vagas`);
  for (const [x, z] of slots) assert.ok(x > D.x0 + 0.3 && x < D.x1 - 0.3 && z > D.z0 + 0.3 && z < D.z1 - 0.3, `vaga fora da pista ${x},${z}`);
  for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
    assert.ok(Math.hypot(slots[i][0] - slots[j][0], slots[i][1] - slots[j][1]) >= 0.8, 'vagas sobrepostas');
  }
});

test('Guto e acompanhantes sentados no camarote do VIP, sem sobreposição', () => {
  const all = [GUTO_SEATS.guto, ...GUTO_SEATS.hosts];
  for (const s of all) assert.ok(inside(INTERIOR.vip, s.x, s.z), 'fora do VIP');
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    assert.ok(Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z) >= 0.6, 'assentos colados');
  }
  // as acompanhantes do sofá ficam viradas para o Guto
  for (const h of GUTO_SEATS.hosts.slice(0, 2)) {
    const toward = Math.sign(GUTO_SEATS.guto.z - h.z), facing = Math.cos(h.h);
    assert.equal(Math.sign(facing), toward);
  }
});

test('DJ: atrás da cabine, no palco, alcançável pela escada lateral', () => {
  assert.ok(inside(INTERIOR.stage, DJ_SPOT.x, DJ_SPOT.z));
  assert.ok(DJ_SPOT.z > 9.1, 'DJ dentro da cabine');
  for (let i = 1; i < DJ_ROUTE.length; i++) {
    const [ax, az] = DJ_ROUTE[i - 1], [bx, bz] = DJ_ROUTE[i];
    // no palco o NPC anda acima da altura do palco (não colide com ele), então confere só degraus
    let last = interiorFloorAt(ax, az);
    for (let k = 1; k <= 20; k++) {
      const y = interiorFloorAt(ax + (bx - ax) * k / 20, az + (bz - az) * k / 20);
      assert.ok(Math.abs(y - last) <= 0.21, `degrau alto na rota do DJ (${ax},${az} → ${bx},${bz})`);
      last = y;
    }
  }
});

test('lotação varia com a hora e com a qualidade gráfica, dentro de limites', () => {
  assert.ok(crowdSize(1) > crowdSize(20));
  assert.ok(crowdSize(1, 'low') < crowdSize(1, 'high'));
  for (let h = 0; h < 24; h += 0.5) {
    const n = crowdSize(h);
    assert.ok(n >= 6 && n <= 26);
  }
  assert.ok(crowdSize(null) >= 6);
  assert.ok(NPC_RADIUS > 0.2 && NPC_RADIUS < 0.35);
});
