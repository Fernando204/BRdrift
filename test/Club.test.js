import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CLUB_LAYOUT, CLUB_BAYS, BAY, INTERIOR, INTERIOR_WALLS, INTERIOR_SOLIDS, INTERIOR_CIRCLES,
  clubWorldPoint, clubToLocal, clubRect, clubHeading, clubBlocks, clubLotAt, clubFloorAt,
  atExteriorDoor, atInteriorExit, interiorFloorAt, pushOutOfRect, CLUB_LOT_Y, CLUB_WALK_Y,
} from '../src/environment/club/ClubLayout.js';
import { planParkedCars, PARKED_MIN, PARKED_MAX } from '../src/environment/club/ClubParking.js';
import { collideInterior } from '../src/environment/club/ClubInterior.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';

// mesmo teste de colisão do CityMap.collideBody (retângulo [x, z, cos, sin, meia largura, meia profundidade])
function insideRect(o, x, z) {
  const dx = x - o[0], dz = z - o[1], lx = dx * o[2] + dz * o[3], lz = -dx * o[3] + dz * o[2];
  return Math.abs(lx) <= o[4] + 1e-9 && Math.abs(lz) <= o[5] + 1e-9;
}

test('referencial do terreno: ida e volta e rumo para a fachada', () => {
  const p = clubWorldPoint(5, -20), l = clubToLocal(p.x, p.z);
  assert.ok(Math.abs(l.u - 5) < 1e-9 && Math.abs(l.v + 20) < 1e-9);
  // andar no rumo "para o prédio" a partir do pátio diminui v
  const h = clubHeading(0, -1), a = clubWorldPoint(0, -5);
  const b = clubToLocal(a.x + Math.sin(h), a.z + Math.cos(h));
  assert.ok(Math.abs(b.u) < 1e-9 && Math.abs(b.v - -6) < 1e-9);
});

test('o obstáculo do prédio coincide com o prédio desenhado', () => {
  const B = CLUB_LAYOUT.building, rect = clubRect(B.u0, B.v0, B.u1, B.v1);
  for (const [u, v] of [[B.u0 + 0.1, B.v1 - 0.1], [B.u1 - 0.1, B.v0 + 0.1], [0, (B.v0 + B.v1) / 2]]) {
    const p = clubWorldPoint(u, v);
    assert.ok(insideRect(rect, p.x, p.z), `dentro ${u},${v}`);
  }
  for (const [u, v] of [[B.u1 + 0.5, -24], [0, B.v1 + 0.5], [0, B.v0 - 0.5]]) {
    const p = clubWorldPoint(u, v);
    assert.ok(!insideRect(rect, p.x, p.z), `fora ${u},${v}`);
  }
});

test('o terreno da boate fica ao lado da Rua Sorocaba, sem invadir nenhuma rua nem calçada', () => {
  const D = JSON.parse(readFileSync(new URL('../assets/maps/salto_de_pirapora/salto_de_pirapora.json', import.meta.url)));
  const segments = [];
  D.ruas.forEach((r, i) => { const sw = D.vias[i * 2 + 1] ? D.calcadas[r[0]] : 1.3; for (let k = 2; k < r.length - 2; k += 2) segments.push([r[k] / 10, r[k + 1] / 10, r[k + 2] / 10, r[k + 3] / 10, D.larguras[r[0]], D.nomes[r[1]], sw]); });
  const nearest = (x, z) => {
    let best = [Infinity, null];
    for (const [x0, z0, x1, z1, hw, name, sw] of segments) {
      const dx = x1 - x0, dz = z1 - z0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)));
      // folga até o fim da calçada (ou do acostamento) da rua
      const edge = Math.hypot(x0 + t * dx - x, z0 + t * dz - z) - hw - sw;
      if (edge < best[0]) best = [edge, name];
    }
    return best;
  };
  const F = CLUB_LAYOUT.footprint;
  for (let u = F.u0; u <= F.u1; u += 0.5) for (let v = F.v0; v <= F.v1; v += 0.5) {
    const p = clubWorldPoint(u, v), [edge] = nearest(p.x, p.z);
    assert.ok(edge >= -0.05, `terreno encosta numa rua em ${u},${v} (${edge.toFixed(2)} m além da calçada)`);
  }
  const front = clubWorldPoint(0, CLUB_LAYOUT.lot.v1);
  assert.equal(nearest(front.x, front.z)[1], 'Rua Sorocaba');
});

test('piso: estacionamento, calçada da fachada e terreno reservado', () => {
  const lot = clubWorldPoint(0, -6), walk = clubWorldPoint(0, -15.5), back = clubWorldPoint(0, -30), street = clubWorldPoint(0, 5);
  assert.ok(clubLotAt(lot.x, lot.z));
  assert.equal(clubFloorAt(lot.x, lot.z), CLUB_LOT_Y);
  assert.equal(clubFloorAt(walk.x, walk.z), CLUB_WALK_Y);
  assert.equal(clubFloorAt(back.x, back.z), null);
  assert.ok(clubBlocks(back.x, back.z));
  assert.ok(!clubBlocks(street.x, street.z));
  assert.equal(clubFloorAt(0, 0), null);   // longe da boate: nem calcula
});

test('botão ENTRAR só na calçada diante da porta (nunca atrás da parede)', () => {
  const at = (u, v, y = CLUB_WALK_Y) => { const p = clubWorldPoint(u, v); return atExteriorDoor(p.x, p.z, y); };
  assert.ok(at(0, -15.5));
  assert.ok(at(1.8, -14.2, CLUB_LOT_Y));
  assert.ok(!at(4, -15.5));        // longe da porta, na calçada
  assert.ok(!at(0, -18));          // dentro do prédio / atrás da fachada
  assert.ok(!at(0, -25));
  assert.ok(!at(0, -8));           // no meio do estacionamento
  assert.ok(!at(0, -15.5, 3));     // pulando em cima de algo
});

test('carros estacionados: quantidade, vagas, variedade e semente', () => {
  const ids = Object.keys(VEHICLES).filter(id => VEHICLES[id].model && !VEHICLES[id].oversized);
  const counts = new Set();
  for (let seed = 1; seed <= 300; seed++) {
    const plan = planParkedCars(seed);
    counts.add(plan.length);
    assert.ok(plan.length >= PARKED_MIN && plan.length <= PARKED_MAX);
    assert.equal(new Set(plan.map(c => c.bay.index)).size, plan.length, 'uma vaga por carro');
    const combos = new Set(plan.map(c => c.id + c.color));
    assert.equal(combos.size, plan.length, 'sem modelo+cor repetidos');
    for (const car of plan) {
      assert.ok(ids.includes(car.id));
      assert.ok(VEHICLES[car.id].colors.includes(car.color));
      // dentro da vaga, com folga para as faixas e o batente
      assert.ok(Math.abs(car.u - car.bay.u) + car.half[0] < BAY.width / 2 - 0.1, `largura ${car.id}`);
      assert.ok(car.v - car.half[1] > BAY.v0 && car.v + car.half[1] < BAY.v1, `comprimento ${car.id}`);
      if (ids.length > 1) {
        const neighbor = plan.find(o => o !== car && o.bay.side === car.bay.side && Math.abs(o.bay.slot - car.bay.slot) === 1 && o.id === car.id);
        assert.ok(!neighbor, 'mesmo modelo lado a lado');
      }
    }
  }
  assert.ok(counts.size >= 4, 'a quantidade varia entre carregamentos');
  assert.deepEqual(planParkedCars(1234), planParkedCars(1234), 'mesma semente, mesmo estacionamento');
});

test('vagas não invadem a faixa de pedestres nem saem do terreno', () => {
  for (const bay of CLUB_BAYS) {
    assert.ok(Math.abs(bay.u) - BAY.width / 2 >= 2.4);
    assert.ok(Math.abs(bay.u) + BAY.width / 2 <= CLUB_LAYOUT.lot.u1);
  }
});

test('empurra carro/pessoa para fora de um carro estacionado', () => {
  const car = planParkedCars(7)[0], rect = clubRect(car.u - car.half[0], car.v - car.half[1], car.u + car.half[0], car.v + car.half[1]);
  const p = clubWorldPoint(car.u, car.v), body = { x: p.x, z: p.z, vx: 0, vz: 0 };
  pushOutOfRect(body, rect, 1.05);
  assert.ok(!insideRect(rect, body.x, body.z));
});

test('interior: porta de saída, nascimento e pisos', () => {
  const S = INTERIOR.spawn;
  assert.ok(!atInteriorExit(S.x, S.z), 'ao entrar o botão SAIR não aparece de cara');
  assert.ok(atInteriorExit(0, -10.2));
  assert.ok(!atInteriorExit(4, -10.2));
  assert.equal(interiorFloorAt(0, 1), INTERIOR.danceFloor.y);
  assert.equal(interiorFloorAt(0, 9), INTERIOR.stage.y);
  assert.equal(interiorFloorAt(-12, 4), INTERIOR.vip.y);
  assert.equal(interiorFloorAt(10, -9), 0);
  // escadas sobem degrau a degrau
  const st = INTERIOR.stageSteps, z = (st.z0 + st.z1) / 2;
  assert.deepEqual([st.x1 - 0.1, (st.x0 + st.x1) / 2, st.x0 + 0.1].map(x => interiorFloorAt(x, z)), [0.2, 0.4, 0.6]);
  const vs = INTERIOR.vipSteps, vz = (vs.z0 + vs.z1) / 2;
  assert.deepEqual([vs.x1 - 0.1, vs.x0 + 0.1].map(x => interiorFloorAt(x, vz)), [0.15, 0.3]);
});

test('interior: o nascimento e a saída estão livres, e as paredes seguram o jogador', () => {
  const free = (x, z, y = 0) => {
    const body = { x, z, y };
    collideInterior(body);
    return Math.hypot(body.x - x, body.z - z) < 1e-6;
  };
  assert.ok(free(INTERIOR.spawn.x, INTERIOR.spawn.z));
  assert.ok(free(0, -10.3));
  assert.ok(free(0, -6.5), 'arco entre o hall e o salão');
  assert.ok(free(-12.75, -4.5), 'porta do banheiro masculino');
  assert.ok(free(-8.25, -4.5), 'porta do banheiro feminino');
  assert.ok(free(0, 1), 'pista');
  assert.ok(free(-7.6, -1.4, 0.3), 'escada do VIP');
  // não atravessa a parede do hall nem sai do salão
  const b = { x: -4, z: -6.5, y: 0 };
  collideInterior(b);
  assert.ok(Math.abs(b.z + 6.5) > 0.4);
  const out = { x: 40, z: -40, y: 0 };
  collideInterior(out);
  assert.ok(Math.abs(out.x) < INTERIOR.halfX && Math.abs(out.z) < INTERIOR.halfZ);
  // palco: barra quem está no chão, libera quem subiu
  assert.ok(!free(0, 7.6, 0));
  assert.ok(free(0, 7.6, 0.8));
});

test('interior: móveis e paredes cabem no salão', () => {
  const inside = (x0, z0, x1, z1) => x0 >= -INTERIOR.halfX - 1e-9 && x1 <= INTERIOR.halfX + 1e-9 && z0 >= -INTERIOR.halfZ - 1e-9 && z1 <= INTERIOR.halfZ + 1e-9;
  for (const r of [...INTERIOR_WALLS, ...INTERIOR_SOLIDS]) assert.ok(inside(r[0], r[1], r[2], r[3]) && r[0] < r[2] && r[1] < r[3], r.join(','));
  for (const [x, z, r] of INTERIOR_CIRCLES) assert.ok(inside(x - r, z - r, x + r, z + r));
});
