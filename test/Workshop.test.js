import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  WORKSHOP_LAYOUT as L, ENTRY_ZONE, GATE_POINT, LIFT_POINT, EXIT_POINT, HEADING_INTO_SHOP, WORKSHOP_BAYS,
  workshopWorldPoint, workshopToLocal, workshopHeading, workshopRect, workshopBlocks, workshopFloorAt, atWorkshopEntry,
  workshopSolids,
} from '../src/environment/workshop/WorkshopLayout.js';
import { CLUB_LAYOUT, clubWorldPoint } from '../src/environment/club/ClubLayout.js';
import { POSTOS } from '../src/environment/maps/city/postos.js';

const D = JSON.parse(readFileSync(new URL('../assets/maps/salto_de_pirapora/salto_de_pirapora.json', import.meta.url)));
const F = L.footprint;

// mesmo teste de colisão do CityMap.collideBody (retângulo [x, z, cos, sin, meia largura, meia profundidade])
function insideRect(o, x, z, margin = 0) {
  const dx = x - o[0], dz = z - o[1], lx = dx * o[2] + dz * o[3], lz = -dx * o[3] + dz * o[2];
  return Math.abs(lx) <= o[4] + margin && Math.abs(lz) <= o[5] + margin;
}

test('referencial do terreno: ida e volta; rumo de quem entra no galpão', () => {
  const p = workshopWorldPoint(3, -20), l = workshopToLocal(p.x, p.z);
  assert.ok(Math.abs(l.u - 3) < 1e-9 && Math.abs(l.v + 20) < 1e-9);
  const a = workshopWorldPoint(0, -10), b = workshopToLocal(a.x + Math.sin(HEADING_INTO_SHOP), a.z + Math.cos(HEADING_INTO_SHOP));
  assert.ok(Math.abs(b.u) < 1e-9 && Math.abs(b.v + 11) < 1e-9);
  assert.ok(Math.abs(workshopHeading(0, -1) - HEADING_INTO_SHOP) < 1e-12);
});

test('o terreno fica ao lado da Rua Belarmino Cerqueira César, sem encostar em nenhuma rua ou calçada', () => {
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
  for (let u = F.u0; u <= F.u1; u += 0.5) for (let v = F.v0; v <= F.v1; v += 0.5) {
    const p = workshopWorldPoint(u, v), [edge] = nearest(p.x, p.z);
    assert.ok(edge >= -0.05, `terreno encosta numa rua em ${u},${v} (${edge.toFixed(2)} m além da calçada)`);
  }
  const front = workshopWorldPoint(0, F.v1);
  assert.equal(nearest(front.x, front.z)[1], L.street);
});

test('lote livre: nenhum lote nem árvore do mapa é removido pela oficina', () => {
  const B = D.lotes;   // [x, z, ângulo, largura, profundidade, tipo, ...] (dm)
  for (let k = 0; k < B.length; k += 11) {
    const x = B[k] / 10, z = B[k + 1] / 10, w = B[k + 3] / 10, d = B[k + 4] / 10;
    assert.ok(!workshopBlocks(x, z, Math.hypot(w, d) / 2 + 1), `lote em ${x},${z} dentro do terreno da oficina`);
  }
  const A = D.arvores;
  for (let k = 0; k < A.length; k += 3) assert.ok(!workshopBlocks(A[k] / 10, A[k + 1] / 10, 2), 'árvore dentro do terreno');
});

test('longe dos postos e da boate (nenhum extra sobreposto)', () => {
  const c = workshopWorldPoint(0, (F.v0 + F.v1) / 2);
  for (const p of POSTOS) assert.ok(Math.hypot(p.x - c.x, p.z - c.z) > 60, `perto do posto ${p.id}`);
  const club = clubWorldPoint(0, -20);
  assert.ok(Math.hypot(club.x - c.x, club.z - c.z) > 200);
  assert.ok(Math.hypot(CLUB_LAYOUT.x - L.x, CLUB_LAYOUT.z - L.z) > 200);
});

test('caminho do carro (portão → elevador → pátio) livre de paredes e equipamentos', () => {
  const R = 1.05;   // raio do carro contra construções no CityMap
  const rects = workshopSolids().map(r => workshopRect(...r));
  for (const [a, b] of [[GATE_POINT, LIFT_POINT], [LIFT_POINT, EXIT_POINT]]) {
    for (let k = 0; k <= 50; k++) {
      const u = a.u + (b.u - a.u) * k / 50, v = a.v + (b.v - a.v) * k / 50, p = workshopWorldPoint(u, v);
      for (const o of rects) assert.ok(!insideRect(o, p.x, p.z, R), `bate em equipamento em ${u.toFixed(1)},${v.toFixed(1)}`);
      assert.notEqual(workshopFloorAt(p.x, p.z), null, 'fora do piso');
    }
  }
});

test('o portão é a única abertura da fachada e cabe o carro', () => {
  const B = L.building, G = L.gate;
  assert.ok(G.u1 - G.u0 > 2 * 1.05 + 2, 'portão largo para o carro');
  const rects = workshopSolids().map(r => workshopRect(...r));
  const wall = u => rects.some(o => { const p = workshopWorldPoint(u, B.v1 - 0.1); return insideRect(o, p.x, p.z); });
  for (let u = B.u0 + 0.2; u < B.u1 - 0.2; u += 0.25) {
    if (Math.abs(u - G.u0) < 0.05 || Math.abs(u - G.u1) < 0.05) continue;   // batente
    assert.equal(wall(u), u < G.u0 || u > G.u1, `fachada em u = ${u.toFixed(2)}`);
  }
});

test('botão ENTRAR NA OFICINA: só no pátio diante do portão e devagar', () => {
  const inZone = workshopWorldPoint(0, (ENTRY_ZONE.v0 + ENTRY_ZONE.v1) / 2);
  assert.ok(atWorkshopEntry({ ...inZone, h: HEADING_INTO_SHOP }, 2));
  assert.ok(!atWorkshopEntry({ ...inZone, h: HEADING_INTO_SHOP }, 9), 'rápido demais');
  const street = workshopWorldPoint(0, 6), inside = workshopWorldPoint(0, -20);
  assert.ok(!atWorkshopEntry({ ...street, h: 0 }, 0));
  assert.ok(!atWorkshopEntry({ ...inside, h: 0 }, 0));
  // a zona fica no pátio, à frente da fachada
  assert.ok(ENTRY_ZONE.v1 <= L.lot.v1 && ENTRY_ZONE.v0 >= L.building.v1);
});

test('vagas do pátio fora da faixa do portão e dentro do terreno', () => {
  for (const b of WORKSHOP_BAYS) {
    assert.ok(Math.abs(b.u) - 1.3 > L.gate.u1 - 1, 'vaga na frente do portão');
    assert.ok(Math.abs(b.u) + 1.3 <= L.lot.u1 && b.v > L.building.v1);
  }
});
