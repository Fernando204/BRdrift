import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { FirstPersonController, cameraBasis, moveIntent } from '../src/player/FirstPersonController.js';

/** Câmera olhando na direção (rumo yaw, inclinação pitch), como as do jogo. */
function cameraLooking(yaw, pitch = 0) {
  const cam = new PerspectiveCamera();
  cam.position.set(0, 1.6, 0);
  cam.lookAt(Math.sin(yaw) * Math.cos(pitch), 1.6 + Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  cam.updateMatrixWorld();
  return cam;
}

const close = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('a base de movimento é a direção horizontal da câmera (inclinação ignorada)', () => {
  for (const yaw of [0, Math.PI / 2, Math.PI, -0.7]) {
    for (const pitch of [0, -0.8, 0.6]) {
      const b = cameraBasis(cameraLooking(yaw, pitch), 123);
      assert.ok(close(b.fx, Math.sin(yaw)) && close(b.fz, Math.cos(yaw)), `frente com yaw ${yaw} pitch ${pitch}`);
      assert.ok(close(Math.hypot(b.fx, b.fz), 1) && close(Math.hypot(b.rx, b.rz), 1));
      assert.ok(close(b.fx * b.rx + b.fz * b.rz, 0), 'direita perpendicular à frente');
    }
  }
});

test('"direita" da base é a direita da tela (a mesma da câmera do Three.js)', () => {
  const cam = cameraLooking(0.9, -0.2), b = cameraBasis(cam, 0);
  const right = cam.matrixWorld.elements.slice(0, 3);   // eixo X local da câmera, no mundo
  assert.ok(close(b.rx, right[0], 1e-6) && close(b.rz, right[2], 1e-6));
});

test('câmera olhando na vertical: usa o rumo de reserva', () => {
  const cam = new PerspectiveCamera();
  cam.position.set(0, 10, 0);
  cam.up.set(0, 0, 1);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  const b = cameraBasis(cam, Math.PI / 2);
  assert.ok(close(b.fx, 1) && close(b.fz, 0, 1e-9));
});

test('WASD e diagonais relativos à câmera, sempre normalizados', () => {
  const basis = cameraBasis(cameraLooking(Math.PI / 2), 0);   // câmera virada 90° (olhando para +x)
  const m = (f, r) => moveIntent(f, r, basis);
  assert.deepEqual([m(1, 0).x, m(1, 0).z].map(v => +v.toFixed(6) + 0), [1, 0]);          // W: para onde a câmera olha
  assert.deepEqual([m(-1, 0).x, m(-1, 0).z].map(v => +v.toFixed(6) + 0), [-1, 0]);       // S: para trás da câmera
  // olhando para +x com o "cima" em +y, a direita da tela é +z (frente × cima)
  assert.deepEqual([m(0, 1).x, m(0, 1).z].map(v => +v.toFixed(6) + 0), [0, 1]);          // D: direita da câmera
  assert.deepEqual([m(0, -1).x, m(0, -1).z].map(v => +v.toFixed(6) + 0), [0, -1]);       // A: esquerda
  const diag = m(1, 1);
  assert.ok(close(Math.hypot(diag.x, diag.z), 1) && diag.amount === 1, 'diagonal não é mais rápida');
  assert.equal(m(0, 0).amount, 0);
});

/** Mapa vazio (sem obstáculos) e teclado falso para rodar o controle a pé. */
const emptyMap = { forEachObstacleNear() {}, collideBody() {}, surfaceHeight: () => 0 };
const keys = down => ({ isDown: a => down.includes(a) });
const farCar = { x: 1e7, z: 1e7, h: 0 };

function walk(cameraYaw, pressed, frames = 90, firstPerson = false) {
  const fp = new FirstPersonController({ addEventListener() {} });
  fp.enabled = true;
  fp.yaw = cameraYaw;
  const body = { x: 0, y: 0, z: 0, h: 0, vx: 0, vz: 0, vy: 0, grounded: true };
  const cam = cameraLooking(cameraYaw, -0.25);
  const headings = [];
  for (let i = 0; i < frames; i++) {
    fp.update(1 / 60, keys(pressed), emptyMap, farCar, { bodyHalfSize: [1, 2] }, body, cam, firstPerson);
    headings.push(body.h);
  }
  return { body, headings };
}

test('W anda para onde a câmera olha, em qualquer rumo da câmera; o corpo vira para o movimento', () => {
  for (const yaw of [0, Math.PI / 2, Math.PI, -2.2]) {
    const { body } = walk(yaw, ['accel']);
    const len = Math.hypot(body.x, body.z);
    assert.ok(len > 3, 'andou');
    assert.ok(close(body.x / len, Math.sin(yaw), 1e-3) && close(body.z / len, Math.cos(yaw), 1e-3), `direção com câmera em ${yaw}`);
    assert.ok(Math.abs(Math.atan2(Math.sin(body.h - yaw), Math.cos(body.h - yaw))) < 0.01, 'corpo de frente para o movimento');
  }
});

test('S e A/D: o personagem vira e anda de frente (nunca de costas nem de lado)', () => {
  for (const [pressed, want] of [[['brake'], Math.PI], [['right'], -Math.PI / 2], [['left'], Math.PI / 2], [['accel', 'right'], -Math.PI / 4]]) {
    const { body } = walk(0, pressed);
    const moveYaw = Math.atan2(body.x, body.z);
    assert.ok(Math.abs(Math.atan2(Math.sin(moveYaw - want), Math.cos(moveYaw - want))) < 1e-3, `${pressed} na direção certa`);
    assert.ok(Math.abs(Math.atan2(Math.sin(body.h - moveYaw), Math.cos(body.h - moveYaw))) < 0.01, `${pressed}: corpo virado para onde anda`);
  }
});

test('o giro do corpo é suave (sem virar de uma vez)', () => {
  const { headings } = walk(0, ['brake'], 30);
  const steps = headings.map((h, i) => Math.abs(Math.atan2(Math.sin(h - (headings[i - 1] ?? 0)), Math.cos(h - (headings[i - 1] ?? 0)))));
  assert.ok(Math.max(...steps) <= 14 / 60 + 1e-6, 'no máximo 14 rad/s');
  assert.ok(Math.abs(headings[headings.length - 1]) > 3, 'terminou virado para trás');
});

test('velocidade a pé mantida (andar ~4,4 m/s; diagonal igual)', () => {
  const straight = walk(0, ['accel'], 120).body, diag = walk(0, ['accel', 'left'], 120).body;
  const v1 = Math.hypot(straight.vx, straight.vz), v2 = Math.hypot(diag.vx, diag.vz);
  assert.ok(Math.abs(v1 - 4.4) < 0.05 && Math.abs(v2 - 4.4) < 0.05, `${v1} ${v2}`);
});
