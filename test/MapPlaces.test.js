import test from 'node:test';
import assert from 'node:assert/strict';
import { collectPlaces, placeAtScreen } from '../src/environment/maps/city/MapPlaces.js';
import { RestaurantDistrict } from '../src/delivery/RestaurantDistrict.js';
import { restaurantsIn } from '../src/delivery/DeliveryRules.js';

const project = s => (x, z) => [640 + x * s, 360 + z * s];

test('lugar sob o ponteiro: o ícone mais perto dentro do círculo dele, senão nenhum', () => {
  const places = [
    { x: 0, z: 0, name: 'A', size: () => 14 },
    { x: 40, z: 0, name: 'B', size: () => 14 },
  ];
  const P = project(1);
  assert.equal(placeAtScreen(places, 640, 360, P, 1).name, 'A');
  assert.equal(placeAtScreen(places, 640 + 16, 360, P, 1).name, 'A', 'folga para o dedo');
  assert.equal(placeAtScreen(places, 640 + 29, 360, P, 1).name, 'B', 'o mais perto ganha');
  assert.equal(placeAtScreen([...places, { x: 6, z: 0, name: 'D', size: () => 14 }], 640 + 4, 360, P, 1).name, 'D', 'dois círculos: o centro mais perto');
  assert.equal(placeAtScreen(places, 640 + 15, 400, P, 1), null, 'longe dos dois');
  // ícone que cresce com o zoom: com zoom maior, o círculo de clique também cresce
  const grows = [{ x: 0, z: 0, name: 'C', size: s => Math.max(6, 36 * s) }];
  assert.equal(placeAtScreen(grows, 640 + 20, 360, project(0.2), 0.2), null, 'cidade inteira: ícone pequeno');
  assert.equal(placeAtScreen(grows, 640 + 20, 360, P, 1).name, 'C', 'zoom de perto: ícone grande');
});

test('restaurantes viram lugares do mapa: nome, descrição com categoria e rua, destino na rua da entrada', () => {
  for (const city of ['salto', 'praia', 'jua', 'tupi', 'maraca', 'pitanga', 'aurora']) {
    const district = new RestaurantDistrict({ v2: city !== 'praia' }, city);
    const places = collectPlaces({ restaurants: district, names: [] }).filter(p => p.kind === 'restaurante');
    const list = restaurantsIn(city);
    assert.equal(places.length, list.length, city);
    for (const r of list) {
      const p = places.find(q => q.name === r.name);
      assert.ok(p, r.name);
      assert.match(p.sub, new RegExp(r.site.street), 'a rua aparece na descrição');
      assert.deepEqual([p.dest.x, p.dest.z], r.entrance, 'o GPS leva até a entrada do estacionamento');
      if (r.minLevel > 1) assert.match(p.sub, /exclusivo/);
      // o ícone (meio do prédio) fica dentro do terreno, a poucos metros da entrada
      assert.ok(Math.hypot(p.x - r.entrance[0], p.z - r.entrance[1]) < 40, r.name);
    }
  }
});
