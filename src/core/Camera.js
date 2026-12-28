import { PerspectiveCamera, Vector3, Quaternion } from 'three';
import { clamp, angleDiff } from '../utils/MathUtils.js';

export const CameraMode = { CHASE: 0, COCKPIT: 1 };

const _eye = new Vector3();
const _nose = new Vector3(), _top = new Vector3(), _side = new Vector3();
const _quat = new Quaternion();
const _turnY = new Quaternion();
const _tiltX = new Quaternion();
const FLIP = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
const AXIS_X = new Vector3(1, 0, 0), AXIS_Y = new Vector3(0, 1, 0);
const MIN_CAMERA_FAR = 1000; // O céu tem raio 900 e precisa ficar dentro do frustum.
const TERRAIN_MARGIN = 0.6;   // m: o quanto a câmera de fora e a linha até o alvo ficam acima do terreno

/**
 * Relevo: sobe a câmera (posição `cam`, olhando para o alvo t) o necessário para ela e a linha até o alvo ficarem
 * TERRAIN_MARGIN acima do terreno (`groundAt`, amostrado em 40%, 70% e 100% do caminho do alvo até a câmera):
 * num vale estreito ou no pé de uma ladeira, a câmera de perseguição não entra no morro. Devolve quanto subiu.
 */
export function clearTerrain(cam, tx, ty, tz, groundAt, margin = TERRAIN_MARGIN) {
  let y = cam.y;
  for (const t of [0.4, 0.7, 1]) {
    const g = groundAt(tx + (cam.x - tx) * t, tz + (cam.z - tz) * t) + margin;
    if (ty + (y - ty) * t < g) y = ty + (g - ty) / t;
  }
  const lift = y - cam.y;
  cam.y = y;
  return lift;
}

/**
 * Câmera do jogo: perseguição (com arrasto para olhar em volta e zoom), primeira pessoa no banco
 * do motorista, terceira pessoa a pé e uma órbita lenta enquanto o menu está aberto.
 */
export class CameraController {
  constructor(canvas) {
    this.camera = new PerspectiveCamera(62, 1, 0.1, 1200);
    this.mode = CameraMode.CHASE;
    this.heading = 0;        // rumo suavizado que a câmera segue
    this.lookYaw = 0;        // giro manual (arrasto)
    this.lookPitch = 0;
    this.zoom = 1;
    this.dragging = false;
    this.idleTime = 0;
    this.menuAngle = 0;
    /** (dx, dy, evento) => true se o arrasto já foi usado (ex.: 1ª pessoa no toque, a pé ou no carro). */
    this.onDrag = null;
    this.flight = { set: false, dir: new Vector3(0, 0, 1), up: new Vector3(0, 1, 0) };   // avião: direção e topo suavizados
    this.#bindPointer(canvas);
  }

  #bindPointer(canvas) {
    let pointerId = -1, lastX = 0, lastY = 0;
    canvas.style.cursor = 'grab';
    // o navegador não pode tratar o jogo como imagem: arrastar (Firefox oferece "definir como
    // plano de fundo" ao soltar) nem abrir o menu de imagem no botão direito
    canvas.draggable = false;
    canvas.addEventListener('dragstart', e => e.preventDefault());
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') e.preventDefault();   // sem arrastar/selecionar nativo
      if (pointerId >= 0) return;
      pointerId = e.pointerId, lastX = e.clientX, lastY = e.clientY, this.dragging = true;
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('pointermove', e => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX, lastY = e.clientY, this.idleTime = 0;
      if (this.onDrag?.(dx, dy, e)) return;
      this.lookYaw += dx * 0.006;
      this.lookPitch = clamp(this.lookPitch + dy * 0.004, -0.35, 0.9);
    });
    for (const type of ['pointerup', 'pointercancel']) {
      canvas.addEventListener(type, e => {
        if (e.pointerId === pointerId) pointerId = -1, this.dragging = false, canvas.style.cursor = 'grab';
      });
    }
    canvas.addEventListener('wheel', e => {
      this.zoom = clamp(this.zoom * (1 + e.deltaY * 0.001), 0.5, 2.5);
      e.preventDefault();
    }, { passive: false });
  }

  toggleMode() {
    this.mode ^= 1;
  }

  /** Recentraliza a câmera atrás de um rumo (ao entrar/sair do carro, reiniciar etc.). */
  reset(heading) {
    this.heading = heading;
    this.lookYaw = this.lookPitch = 0;
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setRenderDistance(distance) {
    this.camera.far = Math.max(distance, MIN_CAMERA_FAR);
    this.camera.updateProjectionMatrix();
  }

  /**
   * @param ctx { menuOpen, vehicleState, vehicleModel, cockpitOffset, onFoot, playerBody }
   */
  update(dt, ctx) {
    const cam = this.camera, K = ctx.vehicleState, speed = Math.hypot(K.vx, K.vz);
    // com o menu aberto em telas largas, o carro aparece à direita do painel
    if (ctx.menuOpen && innerWidth >= 900) cam.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.2, 0, innerWidth, innerHeight);
    else if (cam.view && cam.view.enabled) cam.clearViewOffset();
    // depois de 1,2 s sem arrastar, o olhar volta devagar para a frente
    if (!ctx.onFoot && !this.dragging && (this.idleTime += dt) > 1.2) {
      const k = Math.exp(-dt * 3);
      this.lookYaw *= k;
      this.lookPitch *= k;
    }

    if (ctx.flight && !ctx.menuOpen) this.#fly(dt, ctx);
    else if (ctx.menuOpen) {
      this.menuAngle += dt * 0.25;
      const base = ctx.terrainAt ? ctx.terrainAt(K.x, K.z) : 0;   // relevo: a órbita acompanha o chão do carro
      cam.position.set(K.x + Math.sin(this.menuAngle) * 7.5, base + 2.3, K.z + Math.cos(this.menuAngle) * 7.5);
      cam.lookAt(K.x, base + 0.8, K.z);
      cam.fov = 45;
    } else if (ctx.onFoot) {
      const b = ctx.playerBody;
      // a pé, o rumo da câmera é o da mira (mouse), e NÃO o do corpo: o corpo vira para onde o jogador
      // anda, e uma câmera que seguisse o corpo faria A/D girarem em círculos
      const aim = ctx.fpsYaw ?? b.h;
      this.heading = aim;
      if (this.mode === CameraMode.COCKPIT) {
        const eye = ctx.fpsYaw === undefined ? null : ctx;
        const yaw = eye ? ctx.fpsYaw : b.h + this.lookYaw;
        const pitch = eye ? ctx.fpsPitch : this.lookPitch;
        cam.position.set(ctx.fpsEye?.x ?? b.x, ctx.fpsEye?.y ?? b.y + 1.67, ctx.fpsEye?.z ?? b.z);
        cam.lookAt(
          b.x + Math.sin(yaw),
          (ctx.fpsEye?.y ?? b.y + 1.67) + Math.sin(pitch),
          b.z + Math.cos(yaw),
        );
        cam.fov = 72;
      } else {
        // mouse (com o ponteiro preso) gira a mira; arrastar soma um ajuste; olhar para cima abaixa a câmera
        const dist = 4.3 * this.zoom, yaw = aim - this.lookYaw, by = b.y || 0;
        const pitch = clamp(0.3 - (ctx.fpsPitch || 0) * 0.85 + this.lookPitch, 0.05, 1.3), c = Math.cos(pitch);
        cam.position.set(b.x - Math.sin(yaw) * c * dist, by + 1.25 + Math.sin(pitch) * dist, b.z - Math.cos(yaw) * c * dist);
        if (ctx.terrainAt) clearTerrain(cam.position, b.x, by + 1.4, b.z, ctx.terrainAt);
        this.#underCeiling(ctx, by + 1.5);
        cam.lookAt(b.x, by + 1.4, b.z);
        cam.fov = 60;
      }
    } else if (this.mode === CameraMode.CHASE || ctx.forceChase) {
      const target = speed > 8 ? K.h + angleDiff(Math.atan2(K.vx, K.vz), K.h) * 0.35 : K.h;
      this.heading += angleDiff(target, this.heading) * Math.min(1, dt * 3.5);
      const dist = ((ctx.chaseDistance ?? 6.8) + speed * 0.03) * this.zoom, yaw = this.heading - this.lookYaw, lookY = ctx.chaseLookY ?? 1.1;
      const pitch = clamp(0.2 + this.lookPitch + speed * 0.0015, 0.02, 1.3), c = Math.cos(pitch);
      const ahead = Math.max(0, 1 - Math.abs(this.lookYaw) * 1.5) * 3, gy = ctx.forceChase && !ctx.watching ? 0 : K.groundY || 0;   // andar do carro
      cam.position.set(K.x - Math.sin(yaw) * c * dist, gy + lookY + Math.sin(pitch) * dist, K.z - Math.cos(yaw) * c * dist);
      if (ctx.terrainAt && (!ctx.forceChase || ctx.watching)) clearTerrain(cam.position, K.x, gy + lookY, K.z, ctx.terrainAt);
      this.#underCeiling(ctx, gy + 1.3);
      cam.lookAt(K.x + Math.sin(this.heading) * ahead, gy + lookY, K.z + Math.cos(this.heading) * ahead);
      cam.fov = 62 + Math.min(speed, 50) * 0.4 + (ctx.fovKick || 0);
    } else {
      const model = ctx.vehicleModel;
      cam.position.copy(_eye.fromArray(ctx.cockpitOffset).applyMatrix4(model.matrixWorld));
      model.getWorldQuaternion(_quat);
      cam.quaternion.copy(_quat).multiply(FLIP).multiply(_turnY.setFromAxisAngle(AXIS_Y, this.lookYaw)).multiply(_tiltX.setFromAxisAngle(AXIS_X, this.lookPitch));
      cam.fov = 72 + (ctx.fovKick || 0);
    }
    if (!ctx.flight) cam.near = 0.1;
    cam.updateProjectionMatrix();
  }

  /**
   * Avião. De fora: atrás do nariz e da trajetória, com o horizonte quase nivelado (acompanha só parte da rolagem, e o avião
   * inteiro quando ele aponta para cima ou para baixo, para um looping não virar a câmera de uma vez). De dentro: nos olhos
   * do piloto, presa à cabine.
   */
  #fly(dt, { flight: f, terrainAt }) {
    const cam = this.camera, F = this.flight;
    if (this.mode === CameraMode.COCKPIT) {
      cam.position.copy(f.eye), cam.near = 0.12, cam.fov = 70;
      cam.quaternion.copy(f.q).multiply(FLIP).multiply(_turnY.setFromAxisAngle(AXIS_Y, this.lookYaw)).multiply(_tiltX.setFromAxisAngle(AXIS_X, this.lookPitch));
      F.set = false;
      return;
    }
    _nose.set(0, 0, 1).applyQuaternion(f.q), _top.set(0, 1, 0).applyQuaternion(f.q);
    const steep = _nose.y * _nose.y, k = F.set ? 1 - Math.exp(-dt * 3.6) : 1, rush = Math.min(1, f.speed / f.top);
    F.set = true;
    F.dir.lerp(_nose, k).normalize();
    _side.set(0, 1 - steep * 0.95, 0).addScaledVector(_top, 0.22 + 0.78 * steep);
    F.up.lerp(_side.normalize(), 1 - Math.exp(-dt * 4)).normalize();
    _side.crossVectors(F.up, F.dir).normalize();                         // esquerda do piloto
    _top.crossVectors(F.dir, _side).normalize();
    const dist = f.distance * (1 + rush * 0.28) * this.zoom, yaw = this.lookYaw, pitch = clamp(Math.atan2(f.height, f.distance) + this.lookPitch, -0.6, 1.4), c = Math.cos(pitch);
    cam.position.copy(f.pos).addScaledVector(F.dir, -Math.cos(yaw) * c * dist).addScaledVector(_side, Math.sin(yaw) * c * dist).addScaledVector(_top, Math.sin(pitch) * dist);
    if (terrainAt) cam.position.y = Math.max(cam.position.y, terrainAt(cam.position.x, cam.position.z) + 1);
    cam.near = 0.5, cam.fov = 60 + rush * 14;
    const ahead = Math.max(0, 1 - Math.abs(yaw)) * f.distance * 0.35;
    cam.up.copy(F.up);
    cam.lookAt(_eye.copy(f.pos).addScaledVector(_top, f.height * 0.34).addScaledVector(F.dir, ahead));
    cam.up.set(0, 1, 0);
  }

  /** Embaixo de uma laje (estacionamento vertical): a câmera de fora não atravessa o teto. */
  #underCeiling(ctx, minY) {
    if (!ctx.ceilingAt) return;
    const cam = this.camera, top = ctx.ceilingAt(cam.position.x, cam.position.z) - 0.35;
    if (cam.position.y > top) cam.position.y = Math.max(minY, top);
  }
}
