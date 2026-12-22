import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Mesh, MeshStandardMaterial, Object3D, Scene } from 'three';
import { aimCabinLight, cabinLightState, endCabinLight, updateCabinLight } from '../src/vehicles/CabinLight.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';
import { electricalState } from '../src/vehicles/VehicleElectrics.js';
import { ACTIONS } from '../src/systems/InputSystem.js';

const lamp = () => cabinLightState().lamp;
function car(id, roof) {
  const model = new Object3D(), top = new Mesh(new BoxGeometry(1.6, 0.04, 3), new MeshStandardMaterial());
  top.position.set(0, roof + 0.02, VEHICLES[id].cockpitCamera[2]);
  model.add(top);
  const scene = new Scene();
  scene.add(model);
  return { vehicle: { config: VEHICLES[id], model }, scene, model };
}
const settle = (v, on, inside) => { for (let i = 0; i < 120; i++) updateCabinLight(v, on, inside, 1 / 60); };

test('a luminária fica no forro, acompanha o carro e apaga de vez', () => {
  for (const id of Object.keys(VEHICLES)) {
    const eye = VEHICLES[id].cockpitCamera, { vehicle, scene, model } = car(id, eye[1] + 0.2);
    settle(vehicle, true, true);
    model.position.set(500, 3, -200), scene.updateMatrixWorld();
    aimCabinLight(scene);
    assert.ok(lamp().w > 0, id);
    assert.ok(Math.abs(lamp().y - (eye[1] + 0.17)) < 0.01, `${id}: logo abaixo do forro`);
    assert.equal(lamp().x, 0, 'no meio do carro');
    endCabinLight();
    assert.equal(lamp().w, 0, 'as outras cenas não têm a luz deste carro');
    aimCabinLight(new Scene());
    assert.equal(lamp().w, 0);
    settle(vehicle, false, true), aimCabinLight(scene);
    assert.equal(lamp().w, 0, 'apagada: o shader pula a conta');
  }
});

test('de fora a luz continua acesa, sem desenhar a luminária; trocar de carro tira a do carro antigo', () => {
  const a = car('chevette', 1.35), b = car('civic', 1.4);
  settle(a.vehicle, true, true);
  const { dome } = cabinLightState();
  settle(a.vehicle, true, false), aimCabinLight(a.scene);
  assert.ok(lamp().w > 0 && !dome.group.visible);
  updateCabinLight(b.vehicle, false, false, 1 / 60);
  assert.equal(dome.group.parent, null);
  assert.equal(cabinLightState().dome, null, 'nada é criado sem precisar');
});

test('a luz interna é da bateria: vale com o motor desligado, e tem uma tecla só dela', () => {
  const ctrl = new VehicleController(VEHICLES.chevette);
  assert.equal(electricalState(ctrl).cabin, false);
  ctrl.cabinLight = true;
  assert.equal(ctrl.engineOn, false);
  assert.equal(electricalState(ctrl).cabin, true);
  assert.deepEqual(ACTIONS.filter(a => a[2].includes('KeyK')).map(a => a[0]), ['cabine']);
});
