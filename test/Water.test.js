import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Town } from '../src/environment/maps/city/Town.js';

const load = id => JSON.parse(readFileSync(new URL(`../assets/maps/${id}/${id}.json`, import.meta.url)));
const flat = { terrain: { heightAt: () => 0 } };
const center = P => P.reduce((c, p) => [c[0] + p[0] / P.length, c[1] + p[1] / P.length], [0, 0]);
const person = (x, z) => ({ x, z, vx: 0, vz: 0, grounded: true, phase: 0 });
const car = (x, z) => ({ x, z, vx: 0, vz: 0, r: 0 });
const settle = (town, b) => { for (let i = 0; i < 20; i++) town.collide(b); return b; };

for (const [id, fresh] of [['tupi', true], ['aurora', true], ['itavera', true], ['maraca', false]])
  test(`${id}: há água para pescar, ${fresh ? 'doce' : 'salgada'}, e nada em terra`, () => {
    const D = load(id), town = new Town(flat, D), P = D.aguas[0].pts, [cx, cz] = center(P);
    let found = 0;
    for (const [x, z] of P) {
      const d = Math.hypot(cx - x, cz - z), w = town.waterAt(x + (cx - x) / d * 9, z + (cz - z) / d * 9);
      if (w) found++, assert.equal(w.fresh, fresh), assert.ok(w.distance > 0);
    }
    assert.ok(found > P.length / 3, `${found} de ${P.length}`);
    assert.equal(town.waterAt(P[0][0] + 5000, P[0][1]), null);
  });

test('na prainha de Itaverá a pessoa molha os pés e o carro para na beira', () => {
  const D = load('itavera'), town = new Town(flat, D), P = D.aguas[0].pts, [cx, cz] = center(P), [x, z] = P[36];
  const d = Math.hypot(cx - x, cz - z), at = k => [x + (cx - x) / d * k, z + (cz - z) / d * k];
  const dist = b => town.waterAt(b.x, b.z)?.distance ?? 0;
  assert.deepEqual([settle(town, person(...at(2))).x], [at(2)[0]]);
  const deep = settle(town, person(...at(12))), wheel = settle(town, car(...at(12)));
  assert.ok(Math.hypot(deep.x - x, deep.z - z) > Math.hypot(wheel.x - x, wheel.z - z) || dist(deep) >= dist(wheel));
  assert.ok(dist(deep) < 3.5 && dist(wheel) < 0.8);
});

test('quem está no píer fica nele, e quem pisa fora volta para cima dele', () => {
  const D = load('itavera'), town = new Town(flat, D), m = D.marcos.find(k => k.t === 'trapiche');
  const deck = () => { const [x0, z0] = at(0, 0), [x1, z1] = at(0, m.comp); town.walks.push({ x0, z0, x1, z1, w: m.larg, h0: 0.3, h1: 0.3, arch: 0 }); };
  const at = (u, v) => [m.x + Math.cos(m.a) * u + Math.sin(m.a) * v, m.z - Math.sin(m.a) * u + Math.cos(m.a) * v];
  deck();
  const [x, z] = at(0, 30), on = settle(town, person(x, z));
  assert.ok(Math.hypot(on.x - x, on.z - z) < 1e-9);
  const off = settle(town, person(...at(m.larg / 2 + 0.6, 30)));
  assert.ok(Math.hypot(off.x - x, off.z - z) <= m.larg / 2 + 1e-6);
});

test('nas ilhas dos lagos dá para andar, e quem cai da beira volta para a ilha', () => {
  const D = load('tupi'), town = new Town(flat, D), m = D.marcos.find(k => k.t === 'ilha');
  town.islands.push({ x: m.x, z: m.z, r: 8, h: 0.5 });
  const b = settle(town, person(m.x + 7, m.z)), c = settle(town, person(m.x + 9, m.z));
  assert.equal(b.x, m.x + 7);
  assert.ok(Math.hypot(c.x - m.x, c.z - m.z) <= 8);
});

test('nenhuma construção especial da cidade fica em cima de uma rua', () => {
  for (const id of ['tupi', 'jua', 'pitanga', 'aurora', 'maraca', 'itavera', 'enseada_do_sol']) {
    const D = load(id), town = new Town(flat, D), hits = [];
    for (const [c, , ...pts] of D.ruas) {
      const half = D.larguras[c];
      if (!half) continue;                      // viadutos passam por cima
      for (let k = 0; k + 3 < pts.length; k += 2) {
        const [ax, az, bx, bz] = pts.slice(k, k + 4).map(v => v / 10), L = Math.hypot(bx - ax, bz - az) || 1;
        for (let s = 0; s <= L; s += 3) for (const o of [-half, 0, half]) {
          const x = ax + (bx - ax) * s / L - (bz - az) / L * o, z = az + (bz - az) * s / L + (bx - ax) / L * o;
          if (town.solidHit(x, z, -0.3)) hits.push([Math.round(x), Math.round(z), c]);
        }
      }
    }
    assert.deepEqual(hits.slice(0, 5), [], `${id}: ${hits.length}`);
  }
});
