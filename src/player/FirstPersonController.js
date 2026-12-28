import { Vector3 } from 'three';
import { clamp, angleDiff } from '../utils/MathUtils.js';
import { CollisionSystem } from '../systems/CollisionSystem.js';

const STEP_MAX = 0.42;        // degrau mais alto que o personagem sobe andando (m)
const STEP_RATE = 2.6;        // velocidade da subida do degrau (m/s)
const STEP_LOOKAHEAD = 0.3;   // distância à frente em que ele "enxerga" o degrau (m)

const _look = new Vector3();

export const FPS_CONFIG = Object.freeze({
  walkSpeed: 4.4,
  runSpeed: 5.8,
  acceleration: 14,
  deceleration: 16,
  gravity: 20,
  jumpSpeed: 7.2,
  eyeHeight: 1.67,
  bodyRadius: 0.32,
  mouseSensitivity: 0.0022,
  pitchLimit: Math.PI / 2 - 0.01,
  bobWalk: 0.035,
  bobRun: 0.055,
  turnSmoothing: 12,          // 1/s: o corpo vira suavemente para a direção do movimento (~0,1 s)
  maxTurnRate: 14,            // rad/s: limite do giro do corpo (nada de meia-volta instantânea)
  turnInPlace: 0.9,           // rad: parado em 1ª pessoa, o corpo só acompanha a mira além deste ângulo
  touchTurnRate: 2.1,         // rad/s: ◀ ▶ da tela de toque em 1ª pessoa (~120°/s)
});

/**
 * Base horizontal da câmera: frente = direção em que a câmera olha projetada no chão (y = 0),
 * normalizada; direita = frente girada 90° no sentido horário visto de cima. Olhando quase na
 * vertical (a projeção some), usa o rumo `fallbackYaw`.
 */
export function cameraBasis(camera, fallbackYaw, out = { fx: 0, fz: 1, rx: -1, rz: 0 }) {
  let fx = Math.sin(fallbackYaw), fz = Math.cos(fallbackYaw);
  if (camera) {
    camera.getWorldDirection(_look);
    const len = Math.hypot(_look.x, _look.z);
    if (len > 1e-3) fx = _look.x / len, fz = _look.z / len;
  }
  out.fx = fx, out.fz = fz;
  out.rx = -fz, out.rz = fx;   // (sen h, cos h) → (−cos h, sen h): mesma "direita" da câmera do Three.js
  return out;
}

/**
 * Direção (unitária) e intensidade (0..1) do movimento pedido pelas teclas WASD, relativa à câmera.
 * W/S = frente/trás da câmera, A/D = esquerda/direita dela; diagonais normalizadas (nunca mais rápidas).
 */
export function moveIntent(forwardInput, rightInput, basis, out = { x: 0, z: 0, amount: 0 }) {
  let x = basis.fx * forwardInput + basis.rx * rightInput;
  let z = basis.fz * forwardInput + basis.rz * rightInput;
  const len = Math.hypot(x, z);
  if (len > 1e-6) x /= len, z /= len;
  out.x = x, out.z = z, out.amount = Math.min(1, len);
  return out;
}

/**
 * Movimento a pé: Pointer Lock (o mouse gira a câmera), WASD relativo à direção HORIZONTAL em que a
 * câmera está olhando (1ª ou 3ª pessoa), pulo e colisões físicas. O corpo (body.h) vira suavemente
 * para onde o personagem anda: ele sempre caminha de frente, nunca de costas ou deslizando de lado.
 */
export class FirstPersonController {
  constructor(canvas) {
    this.canvas = canvas;
    this.enabled = false;
    this.yaw = 0;
    this.pitch = 0;
    this.jumpHeld = false;
    this.bobPhase = 0;
    this.bobAmount = 0;

    canvas.addEventListener('click', () => {
      if (this.enabled && !document.pointerLockElement && this.canvas.requestPointerLock) {
        const request = this.canvas.requestPointerLock();
        request?.catch?.(error => console.warn('Não foi possível capturar o mouse:', error));
      }
    });
  }

  get pointerLocked() {
    return document.pointerLockElement === this.canvas;
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled && this.pointerLocked) this.exitPointerLock();
  }

  exitPointerLock() {
    if (this.pointerLocked) document.exitPointerLock();
  }

  bindMouse() {
    document.removeEventListener('mousemove', this.#onMouseMove);
    document.addEventListener('mousemove', this.#onMouseMove);
  }

  #onMouseMove = e => {
    if (!this.enabled || !this.pointerLocked) return;
    this.yaw -= e.movementX * FPS_CONFIG.mouseSensitivity;
    this.pitch -= e.movementY * FPS_CONFIG.mouseSensitivity;
    this.pitch = clamp(this.pitch, -FPS_CONFIG.pitchLimit, FPS_CONFIG.pitchLimit);
  };

  reset(heading) {
    this.yaw = heading;
    this.pitch = 0;
  }

  /**
   * Mantém os controles reais do personagem separados da física do carro.
   * @param camera câmera usada no último quadro (a base do movimento é a direção horizontal dela)
   * @param firstPersonView câmera na cabeça: parado, o corpo acompanha a mira (em 3ª pessoa ele fica como está)
   */
  update(dt, input, map, vehicleState, vehicleConfig, body, camera = null, firstPersonView = true) {
    if (!this.enabled) {
      this.jumpHeld = input.isDown('hb');
      return;
    }

    // tela de toque em 1ª pessoa: ◀ ▶ giram a visão (o arrasto na tela ajusta a mira); andar de lado
    // fica para o teclado e o analógico. Em 3ª pessoa eles continuam movendo o personagem.
    const touchTurn = firstPersonView && input.touched
      ? (input.touched('left') ? 1 : 0) - (input.touched('right') ? 1 : 0) : 0;
    if (touchTurn) this.yaw += touchTurn * FPS_CONFIG.touchTurnRate * dt;
    const movement = input.movement?.(!firstPersonView);
    const forwardInput = movement ? movement.forward : (input.isDown('accel') ? 1 : 0) - (input.isDown('brake') ? 1 : 0);
    const rightInput = movement ? movement.right : (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0);
    const basis = cameraBasis(camera, this.yaw, this.basis || (this.basis = {}));
    const move = moveIntent(forwardInput, rightInput, basis, this.move || (this.move = {}));
    const moving = move.amount > 0;

    // o personagem sempre anda de frente: correr vale em qualquer direção (ele vira para ela)
    const running = input.isDown('run') && moving;
    // analógico pouco inclinado anda devagar (teclado e toque: sempre 1)
    const targetSpeed = (running ? FPS_CONFIG.runSpeed : FPS_CONFIG.walkSpeed) * (moving ? Math.max(0.3, move.amount) : 1);
    const targetVX = move.x * targetSpeed;
    const targetVZ = move.z * targetSpeed;
    const blend = Math.min(1, dt * (moving ? FPS_CONFIG.acceleration : FPS_CONFIG.deceleration));
    body.vx += (targetVX - body.vx) * blend;
    body.vz += (targetVZ - body.vz) * blend;
    if (!moving && Math.hypot(body.vx, body.vz) < 0.02) body.vx = body.vz = 0;
    this.#turnBody(dt, body, moving ? Math.atan2(move.x, move.z) : null, firstPersonView);

    body.x += body.vx * dt;
    CollisionSystem.circleVsVehicle(body, FPS_CONFIG.bodyRadius, vehicleState, vehicleConfig.bodyHalfSize);
    CollisionSystem.circleVsObstacles(body, FPS_CONFIG.bodyRadius, map);
    map.collideBody(body);

    body.z += body.vz * dt;
    CollisionSystem.circleVsVehicle(body, FPS_CONFIG.bodyRadius, vehicleState, vehicleConfig.bodyHalfSize);
    CollisionSystem.circleVsObstacles(body, FPS_CONFIG.bodyRadius, map);
    map.collideBody(body);

    if (map.half) {
      const limit = map.half - 8;
      body.x = clamp(body.x, -limit, limit);
      body.z = clamp(body.z, -limit, limit);
    } else if (map.distanceToTrack) {
      const distance = map.distanceToTrack(body.x, body.z);
      if (distance > 160 && map.points?.[map.index]) {
        const p = map.points[map.index], dx = p.x - body.x, dz = p.z - body.z, d = Math.hypot(dx, dz) || 1;
        body.x = p.x - dx / d * 20;
        body.z = p.z - dz / d * 20;
      }
    }

    body.y ??= 0;
    body.vy ??= 0;
    const jumpPressed = input.isDown('hb') && !this.jumpHeld && !this.noJump;
    if (jumpPressed && body.grounded) {
      body.vy = FPS_CONFIG.jumpSpeed;
      body.grounded = false;
    }
    this.jumpHeld = input.isDown('hb');

    const floor = map.surfaceHeight?.(body.x, body.z, body.y) ?? 0;   // deck do pier, calçadas, andares...
    // degraus baixos (meio-fio, soleiras): andando, o corpo começa a subir um pouco antes da quina e sobe
    // numa velocidade limitada, sem salto de um quadro para o outro e sem o pé atravessar a calçada
    let support = floor;
    const planar = Math.hypot(body.vx, body.vz);
    if (body.grounded && planar > 0.1) {
      const k = STEP_LOOKAHEAD / planar, ahead = map.surfaceHeight?.(body.x + body.vx * k, body.z + body.vz * k, body.y) ?? floor;
      if (ahead > floor + 0.01 && ahead - floor < STEP_MAX) support = ahead;
    }
    if (body.grounded && body.vy <= 0 && support > body.y + 0.002 && support - body.y < STEP_MAX) {
      body.y = Math.max(floor - 0.04, Math.min(support, body.y + STEP_RATE * dt));
      body.vy = 0;
    } else {
      body.vy -= FPS_CONFIG.gravity * dt;
      body.y += body.vy * dt;
      if (body.y <= floor) {
        body.y = floor;
        body.vy = 0;
        body.grounded = true;
      }
    }

    body.speed = Math.hypot(body.vx, body.vz);
    if (body.speed > 0.05 && body.grounded) {
      this.bobPhase += body.speed * dt * (running ? 1.75 : 1.35);
      this.bobAmount += ((running ? FPS_CONFIG.bobRun : FPS_CONFIG.bobWalk) - this.bobAmount) * Math.min(1, dt * 8);
    } else {
      this.bobAmount *= Math.exp(-dt * 8);
    }
  }

  /**
   * Direção do corpo (body.h): andando, gira suavemente (exponencial, com limite de velocidade) até a
   * direção do movimento; parado em 1ª pessoa, acompanha a mira só quando ela se afasta bastante
   * (como quem vira o corpo depois de olhar para o lado). Parado em 3ª pessoa, fica como está.
   */
  #turnBody(dt, body, moveYaw, firstPersonView) {
    let target = moveYaw;
    if (target === null && firstPersonView) {
      const off = Math.abs(angleDiff(this.yaw, body.h ?? this.yaw));
      if (off > FPS_CONFIG.turnInPlace) this.turningInPlace = true;
      if (off < 0.06) this.turningInPlace = false;
      if (this.turningInPlace) target = this.yaw;
    } else if (target !== null) {
      this.turningInPlace = false;
    }
    if (body.h === undefined || Number.isNaN(body.h)) body.h = this.yaw;
    if (target === null) return;
    const diff = angleDiff(target, body.h), max = FPS_CONFIG.maxTurnRate * dt;
    const step = diff * Math.min(1, dt * FPS_CONFIG.turnSmoothing);
    body.h += Math.abs(step) > max ? Math.sign(step) * max : step;
    if (Math.abs(diff) < 1e-4) body.h = target;
  }

  /** Posição do olho (objeto reaproveitado; não guarde a referência entre quadros). */
  getCameraPosition(body) {
    const bob = Math.sin(this.bobPhase) * this.bobAmount, eye = this.eye || (this.eye = { x: 0, y: 0, z: 0 });
    eye.x = body.x, eye.y = body.y + FPS_CONFIG.eyeHeight + bob, eye.z = body.z;
    return eye;
  }

  resolveSafeSpawnPoint(body, point, map, vehicleState, vehicleConfig) {
    const candidates = [{ x: point.x, z: point.z }];
    for (let radius = 0.55; radius <= 1.8; radius += 0.55) {
      for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8;
        candidates.push({ x: point.x + Math.cos(a) * radius, z: point.z + Math.sin(a) * radius });
      }
    }
    for (const candidate of candidates) {
      const test = { x: candidate.x, z: candidate.z, vx: 0, vz: 0, r: 0 };
      CollisionSystem.circleVsVehicle(test, FPS_CONFIG.bodyRadius, vehicleState, vehicleConfig.bodyHalfSize);
      CollisionSystem.circleVsObstacles(test, FPS_CONFIG.bodyRadius, map);
      map.collideBody(test);
      if (Math.hypot(test.x - candidate.x, test.z - candidate.z) < 0.02) {
        body.x = candidate.x;
        body.z = candidate.z;
        body.vx = body.vz = body.vy = 0;
        body.y = 0;
        body.grounded = true;
        return;
      }
    }
  }
}
