import test from 'node:test';
import assert from 'node:assert/strict';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';

const BODY = { mass: 1000, yawInertia: 1300 };

test('vehicle contact transfers momentum according to configured mass with low restitution', () => {
  const player = { x: 1.5, z: 0, h: 0, vx: -10, vz: 0, r: 0 };
  const traffic = { x: 0, z: 0, h: 0, vx: 0, vz: 0, r: 0 };
  const contact = CollisionSystem.vehicleVsVehicle(player, [0.9, 2.2], traffic, [0.9, 2.2]);

  assert.ok(contact);
  assert.ok(contact.nx > 0);
  const impulse = CollisionSystem.resolveVehicleContact(
    player,
    { mass: 1680, yawInertia: 2950 },
    traffic,
    BODY,
    contact,
  );

  assert.ok(impulse > 0);
  assert.ok(player.vx > -10);
  assert.ok(traffic.vx < 0);
  assert.ok(Math.abs(traffic.vx) > Math.abs(player.vx + 10));
  assert.ok(Math.abs(player.vz) < 0.01);
});

test('separating bodies receive no extra impulse and shallow overlap correction stays small', () => {
  const player = { x: 1.5, z: 0, h: 0, vx: 1, vz: 0, r: 0 };
  const traffic = { x: 0, z: 0, h: 0, vx: 0, vz: 0, r: 0 };
  const contact = CollisionSystem.vehicleVsVehicle(player, [0.9, 2.2], traffic, [0.9, 2.2]);
  const before = player.x;

  assert.ok(contact);
  assert.equal(CollisionSystem.resolveVehicleContact(player, BODY, traffic, BODY, contact), 0);
  assert.equal(player.vx, 1);
  assert.ok(player.x - before < 0.03);
});

test('low-speed contact produces a proportionally small velocity change', () => {
  const player = { x: 1.5, z: 0, h: 0, vx: -0.5, vz: 0, r: 0 };
  const traffic = { x: 0, z: 0, h: 0, vx: 0, vz: 0, r: 0 };
  const contact = CollisionSystem.vehicleVsVehicle(player, [0.9, 2.2], traffic, [0.9, 2.2]);

  CollisionSystem.resolveVehicleContact(player, BODY, traffic, BODY, contact);

  assert.ok(Math.abs(player.vx + 0.5) < 0.5);
  assert.ok(Math.abs(traffic.vx) < 0.5);
});

test('a stopped player is pushed by traffic and an off-center contact transfers yaw', () => {
  const player = { x: 1.5, z: 1.3, h: 0, vx: 0, vz: 0, r: 0 };
  const traffic = { x: 0, z: 0, h: 0, vx: 8, vz: 0, r: 0 };
  const contact = CollisionSystem.vehicleVsVehicle(player, [0.9, 2.2], traffic, [0.9, 2.2]);

  CollisionSystem.resolveVehicleContact(
    player,
    { mass: 1680, yawInertia: 2950 },
    traffic,
    BODY,
    contact,
  );

  assert.ok(player.vx > 0);
  assert.ok(traffic.vx < 8);
  assert.notEqual(player.r, 0);
  assert.notEqual(traffic.r, 0);
});

test('a vehicle with an invalid (NaN) or distant position never produces a contact', () => {
  // NaN passava pelos eixos de separação como sobreposição e a correção espalhava NaN (tela preta na cabine)
  const a = { x: 0, z: 0, h: 0 };
  assert.equal(CollisionSystem.vehicleVsVehicle(a, [0.9, 2.2], { x: NaN, z: NaN, h: 0 }, [0.9, 2.2]), null);
  assert.equal(CollisionSystem.vehicleVsVehicle(a, [0.9, 2.2], { x: 30, z: 0, h: 0 }, [0.9, 2.2]), null);
});
