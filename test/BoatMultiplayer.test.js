import test from 'node:test';
import assert from 'node:assert/strict';
import { Boat } from '../src/environment/maps/city/Boat.js';

test('estado replicado do barco preserva física, animação e transformação do casco', () => {
  const boat = new Boat({}, { x: 0, z: 0, h: 0, rope: [0, 0, 0] });
  const values = [12, 24, 0.4, 3, 4, 5, 0.2, 0.3, 0.1, 0.05, 0.02, -0.03, -0.01, 0.7, -0.4];
  const next = [-2, 8, -0.2, -1, 2, 3, 0.1, 0.15, 0.05, 0.02, 0.01, -0.01, -0.005, 0.5, 0.25];

  Object.assign(boat.state, Object.fromEntries([
    'x', 'z', 'h', 'vx', 'vz', 'vf', 'av', 'y', 'vy', 'p', 'pv', 'r', 'rv',
  ].map((key, index) => [key, values[index]])));
  boat.throttle = values[13];
  boat.rudder = values[14];
  assert.deepEqual(boat.networkState(), values);

  boat.applyNetworkState(next);
  assert.deepEqual(Object.values(boat.state), next.slice(0, 13));
  assert.equal(boat.root.position.x, next[0]);
  assert.equal(boat.root.position.z, next[1]);
  assert.equal(boat.model.rotation.y, next[2]);
  assert.equal(boat.remoteThrottle, next[13]);
  assert.equal(boat.remoteRudder, next[14]);
});
