import test from 'node:test';
import assert from 'node:assert/strict';
import { CLUB_LAYOUT, clubBlocks, clubLotAt, clubToLocal, clubWorldPoint } from '../src/environment/ClubManager.js';

// mesmo teste de colisão do CityMap.collideBody (retângulo [x, z, cos, sin, meia largura, meia profundidade])
function insideRect(o, x, z) {
  const dx = x - o[0], dz = z - o[1], lx = dx * o[2] + dz * o[3], lz = -dx * o[3] + dz * o[2];
  return Math.abs(lx) <= o[4] && Math.abs(lz) <= o[5];
}

test('o obstáculo do prédio coincide com o prédio desenhado', () => {
  const c = Math.cos(CLUB_LAYOUT.rotation), s = Math.sin(CLUB_LAYOUT.rotation);
  const main = clubWorldPoint(0, CLUB_LAYOUT.buildingLocalZ);
  const rect = [main.x, main.z, c, -s, 16, 12];
  for (const [u, v] of [[15, -13], [-15, -13], [15, -35], [-15, -35], [0, -24]]) {
    const p = clubWorldPoint(u, v);
    assert.ok(insideRect(rect, p.x, p.z), `canto ${u},${v}`);
  }
  for (const [u, v] of [[18, -24], [0, -10], [0, -37]]) {
    const p = clubWorldPoint(u, v);
    assert.ok(!insideRect(rect, p.x, p.z), `fora ${u},${v}`);
  }
});

test('referencial local ida e volta', () => {
  const p = clubWorldPoint(5, -20), l = clubToLocal(p.x, p.z);
  assert.ok(Math.abs(l.u - 5) < 1e-9 && Math.abs(l.v + 20) < 1e-9);
});

test('estacionamento e terreno', () => {
  const lot = clubWorldPoint(0, -6), back = clubWorldPoint(0, -30), street = clubWorldPoint(0, 4);
  assert.ok(clubLotAt(lot.x, lot.z));
  assert.ok(!clubLotAt(back.x, back.z) && clubBlocks(back.x, back.z));
  assert.ok(!clubBlocks(street.x, street.z));
});
