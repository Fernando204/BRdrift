import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { Vehicle } from '../src/vehicles/Vehicle.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';

const R = 0.313;   // raio do pneu do Astra (195/60 R15)

/** Só o que o setRideHeight usa: carroceria, raiz e os pivôs das rodas (como o #setupMovingParts monta). */
function fakeCar(config) {
  const root = new Group(), model = new Group();
  root.add(model);
  const wheels = {};
  for (const [slot, [x, z]] of Object.entries({ fl: [0.75, 1.227], fr: [-0.75, 1.227], rl: [0.726, -1.378], rr: [-0.713, -1.373] })) {
    const pivot = new Group();
    pivot.position.set(x, 0.307, z);
    pivot.userData.baseX = x;
    pivot.userData.baseY = 0.307;
    root.add(pivot);
    wheels[slot] = { pivot, front: slot[0] === 'f', fit: { radius: R, width: 0.199, cx: 0 } };
  }
  return { config, model, root, wheels };
}

/** Ponto do pneu (no referencial do pivô) levado para o referencial do carro. */
function at(pivot, x, y, z) {
  pivot.updateMatrixWorld(true);
  return new Vector3(x, y, z).applyMatrix4(pivot.matrixWorld);
}

test('Astra rebaixado: cambagem negativa proporcional, com o pé do pneu parado no chão', () => {
  const config = VEHICLES.astra, car = fakeCar(config);
  const { maxDrop, camber } = config.suspension;
  assert.ok(camber > 0, 'o Astra precisa de cambagem no rebaixamento');

  Vehicle.prototype.setRideHeight.call(car, maxDrop);
  assert.equal(car.model.position.y, -maxDrop);
  const th = camber * Math.PI / 180;
  for (const w of Object.values(car.wheels)) {
    const side = Math.sign(w.pivot.userData.baseX);
    const foot = at(w.pivot, 0, -R, 0), top = at(w.pivot, 0, R, 0);
    // o contato com o asfalto não sai do lugar (nem afunda nem sobe)
    assert.ok(Math.abs(foot.x - w.pivot.userData.baseX) < 1e-9);
    assert.ok(Math.abs(foot.y - (0.307 - R)) < 1e-9);
    // o topo vai para DENTRO do carro (para baixo do para-lama), 2·r·sen(cambagem)
    assert.ok(Math.abs((w.pivot.userData.baseX - top.x) * side - 2 * R * Math.sin(th)) < 1e-9);
  }

  // metade do rebaixamento, metade da cambagem
  Vehicle.prototype.setRideHeight.call(car, maxDrop / 2);
  assert.ok(Math.abs(car.wheels.fl.pivot.rotation.z - th / 2) < 1e-9);
  assert.ok(Math.abs(car.wheels.fr.pivot.rotation.z + th / 2) < 1e-9);

  // de volta à altura original: roda exatamente como no modelo
  Vehicle.prototype.setRideHeight.call(car, 0);
  for (const w of Object.values(car.wheels)) {
    assert.equal(w.pivot.rotation.z + 0, 0);   // + 0: lado direito dá -0
    assert.equal(w.pivot.position.x, w.pivot.userData.baseX);
    assert.equal(w.pivot.position.y, w.pivot.userData.baseY);
  }
});

test('carro sem cambagem configurada: rebaixar não mexe nas rodas', () => {
  const car = fakeCar({ suspension: { maxDrop: 0.05 } });
  Vehicle.prototype.setRideHeight.call(car, 0.2);   // acima do máximo: fica no máximo
  assert.equal(car.model.position.y, -0.05);
  for (const w of Object.values(car.wheels)) {
    assert.equal(w.pivot.rotation.z + 0, 0);   // + 0: lado direito dá -0
    assert.equal(w.pivot.position.x, w.pivot.userData.baseX);
    assert.equal(w.pivot.position.y, w.pivot.userData.baseY);
  }
});

test('Chevette no máximo: a saia do kit não entra no asfalto e volta ao tamanho original', () => {
  const config = VEHICLES.chevette, car = fakeCar(config), saia = new Group(), { span } = config.bodyKit.saias;
  car.bodyKit = [{ span, objects: [saia], rest: [[0, 1]] }];
  const y = v => saia.position.y + v * saia.scale.y - car.rideDrop;   // altura do chão
  Vehicle.prototype.setRideHeight.call(car, config.suspension.maxDrop);
  assert.ok(y(span[0]) > 0.014 && y(span[0]) < 0.016);
  assert.ok(Math.abs(y(span[1]) - (span[1] - car.rideDrop)) < 1e-9, 'o topo segue preso à lataria');
  Vehicle.prototype.setRideHeight.call(car, 0);
  assert.equal(saia.scale.y, 1);
  assert.ok(Math.abs(saia.position.y) < 1e-9);
});
