import { Group, Vector3, Box3, Matrix4, Quaternion } from 'three';
import { characterLibrary } from './CharacterLibrary.js';
import { CharacterModel } from './CharacterModel.js';
import { CharacterAnimator } from './CharacterAnimator.js';
import { Appearance } from './Appearance.js';
import { solveTwoBone, turnHead, rotateAboutWorld } from './CharacterIK.js';
import { characterManager } from './CharacterManager.js';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { angleDiff } from '../utils/MathUtils.js';

const _v = new Vector3(), _w = new Vector3(), _m = new Matrix4(), _q = new Quaternion(), _p = new Vector3(), _hip = new Vector3();
const TURN_RATE = 9;            // rad/s girando o corpo andando
const TURN_IN_PLACE = 5;        // rad/s girando parado (com passinhos)
const TELEPORT = 4;             // m: distância em que o personagem "pula" em vez de deslizar

const ease = t => t * t * (3 - 2 * t);

/**
 * Personagem humanoide 3D do jogo (jogador, outros jogadores e NPCs).
 *
 * `root` é o objeto que vai para a cena (ou para dentro do carro); dentro dele fica o modelo, que é
 * montado assim que a biblioteca de personagens termina de carregar (carregamento assíncrono, uma vez
 * para todos). Quem controla o personagem só diz onde ele está e o que está fazendo; o corpo vira na
 * direção do movimento, as animações acompanham a velocidade e as transições são suaves.
 */
export class Character {
  /** @param look aparência (Appearance.random()/fromSeed()); @param options { npc } */
  constructor(look = Appearance.random(), { npc = true } = {}) {
    this.look = look;
    this.npc = npc;
    this.root = new Group();
    this.root.name = 'Personagem';
    this.root.userData.isCharacter = true;
    this.model = null;
    this.animator = null;
    this.yaw = 0;
    this.targetYaw = 0;
    this.speed = 0;
    this.grounded = true;
    this.turning = false;
    this.mode = 'full';
    this.layer = RENDER_LAYERS.WORLD;
    this.seat = null;              // { vehicle, kind } sentado
    this.transition = null;        // entrando/saindo do carro
    this.gesture = null;           // 'wave'
    this.gestureWeight = 0;
    this.steeringWeight = 0;
    this.lookYaw = 0;
    this.pose = null;              // clipe em loop (estado "pose")
    this.attachments = [];
    this.disposed = false;
    this.lod = 0;
    characterManager.add(this);
    if (characterLibrary.ready) this.#build();
    else characterLibrary.load()?.then(() => this.#build());
  }

  get ready() { return !!this.model; }
  /** Altura real (m), já com a escala da aparência. */
  get height() { return (this.model?.height ?? 1.8) * this.look.scale; }

  #build() {
    if (this.disposed || this.model) return;
    if (!characterLibrary.has(this.look.body)) this.look = { ...this.look, body: 'male' };   // modelo do jogador não carregou
    this.model = new CharacterModel(this.look);
    this.model.scene.scale.setScalar(this.look.scale);
    this.model.scene.rotation.y = this.yaw;
    this.root.add(this.model.scene);
    this.animator = new CharacterAnimator(this.model);
    this.model.setMode(this.mode);
    this.model.setLayer(this.layer);
    this.#applyState();
    for (const a of this.attachments) this.model.attach(a.bone, a.object, a.world);
    if (this.seat) this.#placeInSeat(this.root, this.seat.vehicle, this.seat.kind, 0);   // sentou antes do modelo carregar
    if (this.sitting) this.#placeSitting();
    this.animator.update(0);
  }

  /** Troca a aparência (ex.: jogador entrou na conta): remonta o modelo no mesmo lugar e estado. */
  setLook(look) {
    if (Appearance.key(look) === Appearance.key(this.look) && look.hair === this.look.hair && look.scale === this.look.scale) return;
    this.look = look;
    if (!this.model) return;
    this.animator.dispose();
    this.model.dispose();
    this.model = this.animator = null;
    this.savedPose = null;
    this.poseDirty = false;
    this.#build();
  }

  // ------------------------------------------------------------------ no mundo
  /** Em pé na cena, em (x, y, z), olhando para heading. */
  standIn(scene, x, z, heading, y = 0) {
    this.#cancelSeat();
    this.sitting = null;
    if (this.root.parent !== scene) scene.add(this.root);
    this.root.position.set(x, y, z);
    this.root.rotation.set(0, 0, 0);
    this.yaw = this.targetYaw = heading;
    this.speed = 0;
    this.#setLayer(RENDER_LAYERS.WORLD);
    this.#applyState();
  }

  /**
   * NPC andando ou parado: posição, direção e velocidade (m/s) desta vez.
   * O corpo gira suavemente até heading; a animação segue a velocidade.
   */
  moveTo(x, z, heading, speed = 0, y = 0) {
    if (this.seat || this.transition) return;
    this.root.position.set(x, y, z);
    this.targetYaw = heading;
    this.speed = speed;
    this.grounded = true;
  }

  /**
   * Jogador a pé: segue o corpo físico (posição, velocidade e direção do corpo body.h, que o controle
   * a pé já gira suavemente para onde o jogador anda). Andando, o personagem fica sempre de frente
   * para o movimento (nunca de costas nem de lado); parado e girando, dá passinhos no lugar.
   */
  follow(body) {
    if (this.seat || this.track) return;
    const vx = body.vx || 0, vz = body.vz || 0, speed = Math.hypot(vx, vz);
    const facing = body.h ?? (speed > 0.3 ? Math.atan2(vx, vz) : this.yaw);
    this.grounded = body.grounded !== false;
    if (this.transition?.kind === 'exit') {
      this.transition.to.set(body.x, body.y || 0, body.z);
      this.transition.toYaw = facing;
      if (speed > 0.6) this.#finishTransition();   // saiu andando: corta a animação de levantar
      else return;
    }
    if (this.transition) return;
    const p = this.root.position;
    if (Math.hypot(p.x - body.x, p.z - body.z) > TELEPORT) this.yaw = facing;
    p.set(body.x, body.y || 0, body.z);
    this.targetYaw = facing;
    this.speed = speed;
    const off = Math.abs(angleDiff(facing, this.yaw));
    this.turning = speed < 0.3 && off > 0.15;
  }

  /** Jogador remoto a pé: estado já interpolado (posição, direção do corpo, velocidade com sinal). */
  setNetState(x, y, z, yaw, speed, air) {
    if (this.seat || this.track || this.transition?.kind === 'enter') return;
    if (this.transition?.kind === 'exit') {
      this.transition.to.set(x, y, z);
      this.transition.toYaw = yaw;
      if (Math.abs(speed) > 0.6) this.#finishTransition();
      else return;
    }
    const p = this.root.position;
    if (Math.hypot(p.x - x, p.z - z) > TELEPORT) this.yaw = yaw;
    p.set(x, y, z);
    this.targetYaw = yaw;
    this.speed = speed;
    this.grounded = !air;
  }

  /** Para o jogador local: direção atual do corpo e velocidade com sinal (é o que vai para a rede). */
  get netYaw() { return this.yaw; }
  get netSpeed() { return this.speed; }

  /**
   * Num aparelho da academia: raiz fixa em (x, y, z) virada para yaw e o corpo no instante `time` do clipe (ver
   * CharacterAnimator.track). Enquanto durar, follow() e setNetState() não mexem nele; releaseTrack() devolve.
   */
  setTrack(clip, time, x, y, z, yaw) {
    if (!this.track && this.model) this.model.scene.traverse(o => {
      if (o.isSkinnedMesh && o.boundingSphere) o.boundingSphere.center.y = 1.3, o.boundingSphere.radius = 2;   // pendurado na barra ou deitado
    });
    this.track = { clip, time };
    this.root.position.set(x, y, z);
    this.yaw = this.targetYaw = yaw;
    this.speed = 0, this.grounded = true, this.turning = false;
  }

  releaseTrack() {
    if (!this.track) return;
    this.track = null;
    this.animator?.untrack();
  }

  // ------------------------------------------------------------------ carro
  /** Sentado no carro (sem animação de entrada): motorista (com as mãos no volante) ou passageiro. */
  sitIn(vehicle, kind = 'driver') {
    this.transition = null;
    this.seat = { vehicle, kind };
    vehicle.model.add(this.root);
    this.#placeInSeat(this.root, vehicle, kind, 0);
    this.yaw = this.targetYaw = 0;
    this.speed = 0;
    this.#setLayer(RENDER_LAYERS.VEHICLE);
    this.#applyState();
  }

  /** Anima a entrada: vira de costas para o banco ao lado da porta, senta e gira para frente. */
  enterVehicle(vehicle, kind = 'driver', scene = vehicle.model.parent) {
    const fromSeat = this.seat;
    this.#cancelSeat();
    if (fromSeat || !this.model || this.root.parent !== scene) return void this.sitIn(vehicle, kind);
    const side = kind === 'driver' ? 1 : -1;
    const carYaw = this.#vehicleYaw(vehicle);
    this.transition = {
      kind: 'enter', vehicle, seatKind: kind, t: 0, side,
      from: this.root.position.clone(), fromYaw: this.yaw, outYaw: carYaw + side * Math.PI / 2,
      turn: 0.25, move: this.animator ? this.animator.duration('sitEnter') * 0.85 : 1, settle: 0.35,
    };
    this.speed = 0;
    this.#applyState();
  }

  /** Anima a saída: gira para a porta, levanta e fica em pé em (x, y, z) olhando para heading. */
  exitVehicle(scene, x, y, z, heading) {
    const seat = this.seat;
    if (!seat || !this.model) {
      this.standIn(scene, x, z, heading, y);
      return;
    }
    const vehicle = seat.vehicle, side = seat.kind === 'driver' ? 1 : -1, carYaw = this.#vehicleYaw(vehicle);
    // posição atual no banco, no mundo
    vehicle.model.updateWorldMatrix(true, false);
    const start = this.root.getWorldPosition(new Vector3());
    this.seat = null;
    scene.add(this.root);
    this.root.position.copy(start);
    this.root.rotation.set(0, 0, 0);
    this.yaw = carYaw;
    this.#setLayer(RENDER_LAYERS.WORLD);
    this.transition = {
      kind: 'exit', vehicle, seatKind: seat.kind, t: 0, side,
      from: start, to: new Vector3(x, y, z), toYaw: heading, outYaw: carYaw + side * Math.PI / 2, fromYaw: carYaw,
      turn: 0.3, move: this.animator ? this.animator.duration('sitExit') * 0.9 : 0.9,
    };
    this.#applyState();
  }

  /** Larga o carro sem animação (troca de carro, fim de partida). */
  detach() {
    this.#cancelSeat();
    this.root.removeFromParent();
  }

  #cancelSeat() {
    this.releaseTrack();
    this.seat = null;
    this.transition = null;
  }

  #vehicleYaw(vehicle) {
    vehicle.model.updateWorldMatrix(true, false);
    vehicle.model.getWorldQuaternion(_q);
    _v.set(0, 0, 1).applyQuaternion(_q);
    return Math.atan2(_v.x, _v.z);
  }

  /**
   * Coloca o personagem no banco: a pelve (na pose sentada) vai para o "quadril" do banco do carro.
   * yawOffset gira o corpo em torno da pelve (virar para a porta ao entrar/sair).
   */
  #placeInSeat(target, vehicle, kind, yawOffset, world = false) {
    const hip = _hip.copy(seatHip(vehicle.config, kind));
    if (kind === 'driver') hip.z += this.#seatSlide(vehicle);
    const pelvis = this.model ? this.model.body.seatPelvis : _w.set(0, 0.55, 0.05);
    const s = this.look.scale;
    _v.set(pelvis.x * s, pelvis.y * s, pelvis.z * s).applyAxisAngle(Y_AXIS, yawOffset);
    _p.copy(hip).sub(_v);
    if (world) {
      vehicle.model.updateWorldMatrix(true, false);
      _p.applyMatrix4(vehicle.model.matrixWorld);
      target.copy(_p);
      return target;
    }
    target.position.copy(_p);
    target.rotation.set(0, 0, 0);
    return target;
  }

  /**
   * Quanto o banco "corre" para frente (m) para este personagem alcançar o volante com os braços um
   * pouco dobrados e o tronco pouco inclinado: depende do carro e do tamanho do personagem (como
   * regular o banco). Calculado uma vez por carro.
   */
  #seatSlide(vehicle) {
    if (this.slide?.vehicle === vehicle) return this.slide.value;
    let value = 0;
    const grip = gripPoints(vehicle), body = this.model?.body;
    if (grip && body) {
      const s = this.look.scale, hip = seatHip(vehicle.config, 'driver');
      const off = _w.copy(body.seatShoulders).sub(body.seatPelvis).multiplyScalar(s);
      const torso = off.length(), lean = 0.3;                 // inclinação "confortável" (rad)
      const reach = body.armLength * s * 0.9;
      for (value = 0; value < 0.12; value += 0.01) {           // no máximo 12 cm: continua encostado no banco
        _v.set(hip.x, hip.y + off.y - torso * (1 - Math.cos(lean)), hip.z + value + off.z + torso * Math.sin(lean));
        if (_v.distanceTo(grip.center) <= reach) break;
      }
    }
    if (grip && body) this.slide = { vehicle, value };   // sem o modelo ainda: calcula de novo depois
    return value;
  }

  #finishTransition() {
    const tr = this.transition;
    this.transition = null;
    if (tr.kind === 'enter') this.sitIn(tr.vehicle, tr.seatKind);
    else {
      this.root.position.copy(tr.to);
      this.targetYaw = tr.toYaw;
      this.#applyState();
    }
  }

  #updateTransition(dt) {
    const tr = this.transition;
    tr.t += dt;
    if (tr.kind === 'enter') {
      if (tr.t < tr.turn) {                                  // vira de costas para o carro
        this.targetYaw = tr.outYaw;
        this.animator?.setState('move');
        return;
      }
      if (tr.t < tr.turn + tr.move) {                        // senta, deslizando para o banco
        const k = ease((tr.t - tr.turn) / tr.move);
        this.#placeInSeat(_w, tr.vehicle, tr.seatKind, tr.outYaw - this.#vehicleYaw(tr.vehicle), true);
        this.root.position.lerpVectors(tr.from, _w, k);
        this.yaw = this.targetYaw = tr.outYaw;
        this.animator?.setState('enter');
        return;
      }
      if (tr.t < tr.turn + tr.move + tr.settle) {            // gira para frente, já sentado
        const k = ease((tr.t - tr.turn - tr.move) / tr.settle), carYaw = this.#vehicleYaw(tr.vehicle);
        const yaw = tr.outYaw + angleDiff(carYaw, tr.outYaw) * k;
        this.#placeInSeat(_w, tr.vehicle, tr.seatKind, yaw - carYaw, true);
        this.root.position.copy(_w);
        this.yaw = this.targetYaw = yaw;
        this.animator?.setState(tr.seatKind === 'driver' ? 'drive' : 'sit');
        return;
      }
      this.#finishTransition();
      return;
    }
    // saída
    const carYaw = this.#vehicleYaw(tr.vehicle);
    if (tr.t < tr.turn) {                                    // gira para a porta, ainda sentado
      const k = ease(tr.t / tr.turn), yaw = carYaw + angleDiff(tr.outYaw, carYaw) * k;
      this.#placeInSeat(_w, tr.vehicle, tr.seatKind, yaw - carYaw, true);
      this.root.position.copy(_w);
      tr.from.copy(_w);
      this.yaw = this.targetYaw = yaw;
      this.animator?.setState('sit');
      return;
    }
    if (tr.t < tr.turn + tr.move) {                          // levanta e sai pela porta
      const k = ease((tr.t - tr.turn) / tr.move);
      this.root.position.lerpVectors(tr.from, tr.to, k);
      this.yaw = this.targetYaw = tr.outYaw;
      this.animator?.setState('exit');
      return;
    }
    this.#finishTransition();
  }

  // ------------------------------------------------------------------ pose e gestos
  /**
   * Clipe em loop no lugar da locomoção (ex.: 'interact', 'talk', 'dance'); null volta ao normal.
   * rate: velocidade de reprodução (variação entre NPCs); start: ponto de partida (0..1) do clipe.
   */
  setPose(clip, { rate = 1, start = null } = {}) {
    this.pose = clip;
    this.poseRate = rate;
    this.poseStart = start;
    this.#applyState();
  }

  /**
   * Sentado num banco/sofá: a pelve (na pose sentada) fica em (x, y, z) do mundo, de frente para yaw.
   * `clip`: 'sit', 'sitTalk' ou um clipe sentado do próprio corpo (ex.: 'sitBeer').
   */
  sitAt(scene, x, y, z, yaw, clip = 'sit', options) {
    this.#cancelSeat();
    if (this.root.parent !== scene) scene.add(this.root);
    this.sitting = { x, y, z, yaw };
    this.yaw = this.targetYaw = yaw;
    this.speed = 0;
    this.#placeSitting();
    this.#setLayer(this.layer);
    this.setPose(clip, options);
  }

  /** Levanta (fica em pé onde está a raiz, de frente para yaw). */
  standUp(scene, x, z, yaw, y = 0) {
    this.sitting = null;
    this.standIn(scene, x, z, yaw, y);
    this.setPose(null);
  }

  /** Onde fica a raiz para a pelve (na pose sentada) ficar em (x, y, z), de frente para yaw. */
  seatedRoot(x, y, z, yaw, out = new Vector3()) {
    const s = this.look.scale, pelvis = this.model?.body.sitPelvis || _w.set(0, 0.5, -0.1);
    _v.set(pelvis.x * s, pelvis.y * s, pelvis.z * s).applyAxisAngle(Y_AXIS, yaw);
    return out.set(x - _v.x, y - _v.y, z - _v.z);
  }

  #placeSitting() {
    const st = this.sitting;
    this.seatedRoot(st.x, st.y, st.z, st.yaw, this.root.position);
    this.root.rotation.set(0, 0, 0);
  }

  /** 'wave' (acenar com o braço direito) ou null. */
  setGesture(name) {
    this.gesture = name;
  }

  /** Clipe de "parado" (NPCs: 'talk' gesticula conversando). */
  setIdleClip(clip) {
    this.idleClip = clip;
    if (this.animator) this.animator.idleClip = clip;
  }

  /** Prende um objeto a um osso; `world` = posição na pose de referência (em pé, escala 1). */
  attach(bone, object, world = null) {
    this.attachments.push({ bone, object, world });
    if (this.model) this.model.attach(bone, object, world);
  }

  /**
   * Põe um objeto na mão fechada ('l' ou 'r'), como quem segura uma garrafa: o eixo do objeto (+Y) fica
   * no sentido do polegar, à frente da palma. Calculado a partir da pose de referência do próprio
   * esqueleto (dedos, polegar), então serve a qualquer modelo. `size`: tamanho real (m) do objeto em 1:1.
   * Precisa do modelo montado (personagens criados com a biblioteca já carregada).
   */
  holdInHand(side, object, { along = 0.075, palm = 0.03, tilt = 0 } = {}) {
    const m = this.model;
    if (!m) return false;
    const hand = m.restPosition(`hand_${side}`), mid = m.restPosition(`middle_01_${side}`), thumb = m.restPosition(`thumb_01_${side}`);
    if (!hand || !mid || !thumb) return false;
    const k = 1 / this.look.scale;                                     // metros reais → unidades do modelo
    const fingers = mid.clone().sub(hand).normalize();
    const toThumb = thumb.clone().sub(hand);
    const axis = toThumb.clone().addScaledVector(fingers, -toThumb.dot(fingers)).normalize();   // sentido do polegar
    // normal da palma: na pose de referência (T ou A) as palmas ficam viradas para baixo
    const palmN = new Vector3().crossVectors(fingers, axis).normalize();
    if (palmN.y > 0) palmN.negate();
    const grip = new Group();
    object.quaternion.setFromUnitVectors(Y_AXIS, axis);
    if (tilt) object.quaternion.premultiply(new Quaternion().setFromAxisAngle(fingers, tilt));
    object.scale.setScalar(k);
    grip.add(object);
    const at = hand.clone().addScaledVector(fingers, along * k).addScaledVector(palmN, palm * k);
    this.attach(`hand_${side}`, grip, at);
    return true;
  }

  /** full · shadow (só a sombra: primeira pessoa a pé) · headless (sem cabeça: primeira pessoa no carro). */
  setMode(mode) {
    this.mode = mode;
    this.model?.setMode(mode);
  }

  /** Camada de renderização (WORLD normalmente; VEHICLE para receber a luz da oficina, como o carro). */
  setLayer(layer) {
    this.#setLayer(layer);
  }

  #setLayer(layer) {
    this.layer = layer;
    this.model?.setLayer(layer);
  }

  #applyState() {
    const a = this.animator;
    if (!a) return;
    if (this.idleClip) a.idleClip = this.idleClip;
    if (this.transition) return;
    if (this.track && a.track(this.track.clip, this.track.time)) return;
    if (this.seat) a.setState(this.seat.kind === 'driver' ? 'drive' : 'sit', this.seat.kind === 'driver' ? null : (this.pose === 'talk' ? 'sitTalk' : 'sit'));
    else if (this.pose) a.setState('pose', this.pose, this.poseRate, this.poseStart);
    else a.setState('move');
  }

  // ------------------------------------------------------------------ quadro
  /**
   * Chamado pelo CharacterManager. dt: tempo real do quadro (posição, giro, transições);
   * animDt: tempo acumulado para a animação (0 = este personagem não anima neste quadro).
   */
  tick(dt, animDt, near, viewer) {
    if (!this.model) return;
    if (this.transition) this.#updateTransition(dt);
    else if (!this.seat) this.#applyState();
    // giro do corpo
    const diff = angleDiff(this.targetYaw, this.yaw);
    if (diff) {
      const rate = (Math.abs(this.speed) > 0.3 || this.transition ? TURN_RATE : TURN_IN_PLACE) * dt;
      this.yaw += Math.abs(diff) <= rate ? diff : Math.sign(diff) * rate;
    }
    this.model.scene.rotation.y = this.seat ? 0 : this.yaw;
    if (!animDt) return;
    const a = this.animator;
    // parado virando: passinhos no lugar
    a.speed = this.turning && Math.abs(this.speed) < 0.3 && Math.abs(diff) > 0.15 ? 0.9 : this.speed;
    a.grounded = this.grounded;
    this.#restorePose();
    a.update(animDt);
    if (!near) return;
    // piscar (modelos com morph targets de olhos): a cada 2–6 s, uma piscada de 0,16 s
    if (this.model.morphs.length) {
      this.blinkIn = (this.blinkIn ?? 1 + Math.random() * 3) - animDt;
      let w = 0.12;
      if (this.blinkIn < 0) {
        const k = -this.blinkIn / 0.16;
        if (k < 1) w = 0.12 + 0.88 * Math.sin(k * Math.PI);
        else this.blinkIn = 2 + Math.random() * 4;
      }
      this.model.setBlink(w);
    }
    this.#savePose();
    this.root.updateWorldMatrix(true, true);
    // sentado: pés nos pedais/assoalho e, ao volante, tronco inclinado e mãos no aro
    const tr = this.transition, settled = tr?.kind === 'enter' && (a.state === 'drive' || a.state === 'sit');
    const seat = this.seat || (settled ? { vehicle: tr.vehicle, kind: tr.seatKind } : null);
    this.seatWeight = (this.seatWeight || 0) + ((seat ? 1 : 0) - (this.seatWeight || 0)) * Math.min(1, animDt * 6);
    this.steeringWeight += ((seat?.kind === 'driver' ? 1 : 0) - this.steeringWeight) * Math.min(1, animDt * 6);
    if (seat && this.seatWeight > 0.01) this.#seatedPose(seat.vehicle, seat.kind);
    // aceno
    this.gestureWeight += ((this.gesture === 'wave' ? 1 : 0) - this.gestureWeight) * Math.min(1, animDt * 5);
    if (this.gestureWeight > 0.01) this.#wave();
    // vara de pesca nas mãos (rodGrips: pontos no espaço do corpo, +z à frente; null solta)
    this.rodWeight = (this.rodWeight || 0) + ((this.rodGrips && !seat ? 1 : 0) - (this.rodWeight || 0)) * Math.min(1, animDt * 8);
    if (this.rodGrips) this.lastGrips = this.rodGrips;
    if (this.rodWeight > 0.01 && this.lastGrips) this.#holdRod(this.lastGrips, this.rodWeight);
    // NPC olha para quem chega perto (ou para quem ele está acompanhando: lookTarget)
    const look = this.lookTarget || (this.lookAtViewer !== false ? viewer : null);
    if (this.npc && look && !this.seat && !this.transition) {
      const dx = look.x - this.root.position.x, dz = look.z - this.root.position.z, d = Math.hypot(dx, dz);
      let want = 0;
      if (d < 9 && Math.abs(this.speed) < 0.5) {
        want = angleDiff(Math.atan2(dx, dz), this.yaw);
        if (Math.abs(want) > (this.lookLimit ?? 1.3)) want = 0;
      }
      this.lookYaw += (want - this.lookYaw) * Math.min(1, animDt * 3);
      const bones = this.model.bones;
      turnHead(bones.neck_01, bones.Head, this.lookYaw);
    }
  }

  /**
   * Ajusta a pose sentada ao carro: as animações são de alguém sentado numa cadeira (joelhos a 90°),
   * então as pernas vão por IK até os pedais (motorista) ou para frente no assoalho (passageiro); o
   * motorista inclina o tronco o necessário para alcançar o volante e as mãos seguem o aro (girando com ele).
   */
  /**
   * O mixer do Three.js só reescreve um osso quando o valor animado muda; ossos com trilha constante
   * guardariam os ajustes procedurais (IK) e eles se acumulariam. Então a pose que sai do mixer é
   * guardada antes dos ajustes e restaurada antes da próxima atualização da animação.
   */
  #savePose() {
    const b = this.model.bones;
    if (!this.savedPose) this.savedPose = PROCEDURAL_BONES.map(n => b[n]?.quaternion.clone() ?? null);
    else PROCEDURAL_BONES.forEach((n, i) => this.savedPose[i]?.copy(b[n].quaternion));
    this.poseDirty = true;
  }

  #restorePose() {
    if (!this.poseDirty) return;
    const b = this.model.bones;
    PROCEDURAL_BONES.forEach((n, i) => this.savedPose[i] && b[n].quaternion.copy(this.savedPose[i]));
    this.poseDirty = false;
  }

  #seatedPose(vehicle, kind) {
    if (vehicle.isMotorcycle) return this.#ridePose(vehicle, kind);
    const b = this.model.bones, m = vehicle.model, w = this.seatWeight, s = this.look.scale;
    const hip = _hip.copy(seatHip(vehicle.config, kind)), grip = kind === 'driver' ? gripPoints(vehicle) : null;
    hip.z += this.#seatSlide(vehicle);
    m.updateWorldMatrix(true, false);
    // pés: alvo no espaço do carro, trazido para perto o bastante para os joelhos ficarem um pouco dobrados
    for (const [side, thigh, calf, foot] of [[1, b.thigh_l, b.calf_l, b.foot_l], [-1, b.thigh_r, b.calf_r, b.foot_r]]) {
      if (!thigh) continue;
      thigh.getWorldPosition(_p);
      calf.getWorldPosition(_w);
      const reach = _p.distanceTo(_w) + _w.distanceTo(foot.getWorldPosition(_v));
      const ahead = grip ? grip.pedalZ - hip.z : 0.95 * s;
      _v.set(hip.x + side * 0.1 * s - (kind === 'driver' && side < 0 ? 0.03 : 0), hip.y - 0.1 * s, hip.z + ahead).applyMatrix4(m.matrixWorld);
      // não estica a perna inteira: no máximo 92% do alcance
      _w.subVectors(_v, _p);
      const d = _w.length();
      if (d > reach * 0.92) _v.copy(_p).addScaledVector(_w, reach * 0.92 / d);
      _q.setFromRotationMatrix(m.matrixWorld);
      solveTwoBone(thigh, calf, foot, _v, w, _w.set(0, 1, 0.6).applyQuaternion(_q).multiplyScalar(2).add(_p));
    }
    if (!grip || this.steeringWeight < 0.01) return;
    // tronco: inclina para frente (em torno do eixo lateral do carro) se o volante estiver longe
    const wheel = vehicle.steeringWheel;
    wheel.updateWorldMatrix(true, false);
    const target = _p.copy(grip.left).add(grip.right).multiplyScalar(0.5).applyMatrix4(wheel.matrixWorld);
    b.upperarm_l.getWorldPosition(_v);
    b.upperarm_r.getWorldPosition(_w);
    const shoulders = _v.add(_w).multiplyScalar(0.5);
    const arm = b.lowerarm_l.position.length() + b.hand_l.position.length();
    const armLen = arm * s;
    const gap = shoulders.distanceTo(target) - armLen * 0.88;
    if (gap > 0) {
      const lean = Math.min(0.42, gap / (0.5 * s)) * this.steeringWeight;
      _q.setFromRotationMatrix(m.matrixWorld);
      const axis = _w.set(1, 0, 0).applyQuaternion(_q);
      for (const name of ['spine_01', 'spine_02', 'spine_03']) rotateAboutWorld(b[name], axis, lean / 3);
    }
    const sw = this.steeringWeight;
    solveTwoBone(b.upperarm_l, b.lowerarm_l, b.hand_l, _v.copy(grip.left).applyMatrix4(wheel.matrixWorld), sw);
    solveTwoBone(b.upperarm_r, b.lowerarm_r, b.hand_r, _v.copy(grip.right).applyMatrix4(wheel.matrixWorld), sw);
  }

  /**
   * Pilotando uma moto (config.rider): pés nas pedaleiras ou no assoalho, joelhos para fora do tanque, tronco inclinado o
   * bastante para os braços chegarem aos punhos, que giram com o guidão. Parada, o pé esquerdo desce e apoia no chão.
   * Na garupa (rider.pillion): pés nas pedaleiras de trás e mãos na cintura de quem pilota.
   */
  #ridePose(vehicle, kind) {
    const b = this.model.bones, m = vehicle.model, w = this.seatWeight, s = this.look.scale, rides = kind === 'driver', R = rides ? vehicle.config.rider : pillionPose(vehicle.config.rider);
    if (!b.thigh_l) return;
    m.updateWorldMatrix(true, false);
    _rideQ.setFromRotationMatrix(m.matrixWorld);
    for (const [side, thigh, calf, foot] of [[1, b.thigh_l, b.calf_l, b.foot_l], [-1, b.thigh_r, b.calf_r, b.foot_r]]) {
      const down = rides && side > 0 ? vehicle.footDown : 0, [px, py, pz] = R.peg, [gx, gy, gz] = R.ground;
      _v.set(side * (px + (gx - px) * down), py + (gy - py) * down, pz + (gz - pz) * down).applyMatrix4(m.matrixWorld);
      thigh.getWorldPosition(_p);
      calf.getWorldPosition(_w);
      const reach = (_p.distanceTo(_w) + _w.distanceTo(foot.getWorldPosition(_ride))) * 0.985, d = _p.distanceTo(_v);
      if (d > reach) _v.sub(_p).multiplyScalar(reach / d).add(_p);
      solveTwoBone(thigh, calf, foot, _v, w, _w.set(side * 0.35, 0.55, 1).applyQuaternion(_rideQ).multiplyScalar(2).add(_p));
    }
    const sw = rides ? this.steeringWeight : w, held = rides ? vehicle.gripMatrix : m.matrixWorld;
    if (sw < 0.01) return;
    const grip = side => _ride.set(side * R.grip[0], R.grip[1], R.grip[2]).applyMatrix4(held);
    b.upperarm_l.getWorldPosition(_v), b.upperarm_r.getWorldPosition(_w);
    const shoulders = _v.add(_w).multiplyScalar(0.5), hips = b.thigh_l.getWorldPosition(_w).add(b.thigh_r.getWorldPosition(_p)).multiplyScalar(0.5);
    const hands = _p.set(0, R.grip[1], R.grip[2]).applyMatrix4(held);
    // inclinação do tronco: o menor ângulo que deixa os punhos ao alcance dos braços um pouco dobrados
    const arm = (b.lowerarm_l.position.length() + b.hand_l.position.length()) * s * 0.86, across = Math.max(0, R.grip[0] - 0.17 * s);
    const want = Math.sqrt(Math.max(0.01, arm * arm - across * across)), axis = _axis.set(1, 0, 0).applyQuaternion(_rideQ), spine = shoulders.sub(hips);
    let lean = 0;
    while (lean < R.lean && _ride.copy(spine).applyAxisAngle(axis, lean).add(hips).distanceTo(hands) > want) lean += 0.03;
    if (lean) {
      for (const name of ['spine_01', 'spine_02', 'spine_03']) rotateAboutWorld(b[name], axis, lean * sw / 3);
      for (const name of ['neck_01', 'Head']) rotateAboutWorld(b[name], axis, -lean * sw * 0.4);   // olhando para a frente
    }
    for (const [side, upper, lower, hand] of [[1, b.upperarm_l, b.lowerarm_l, b.hand_l], [-1, b.upperarm_r, b.lowerarm_r, b.hand_r]]) {
      upper.getWorldPosition(_p);
      const pole = _w.set(side * 0.8, -0.7, -0.2).applyQuaternion(_rideQ).add(_p);                // cotovelos para fora e para baixo
      solveTwoBone(upper, lower, hand, grip(side), sw, pole);
    }
  }

  #holdRod(grips, weight) {
    const b = this.model.bones, o = this.root.position;
    for (const [upper, lower, hand, p, side] of [[b.upperarm_r, b.lowerarm_r, b.hand_r, grips.right, -1], [b.upperarm_l, b.lowerarm_l, b.hand_l, grips.left, 1]]) {
      if (!upper) continue;
      _v.copy(p).applyAxisAngle(Y_AXIS, this.yaw).add(o);
      _w.set(side * 0.45, 0.7, -0.35).applyAxisAngle(Y_AXIS, this.yaw).add(o);   // cotovelos para baixo e um pouco para fora
      solveTwoBone(upper, lower, hand, _v, weight, _w);
    }
  }

  #wave() {
    const b = this.model.bones;
    if (!b.upperarm_r) return;
    const t = performance.now() / 1000, s = this.look.scale;
    // mão acima e ao lado do ombro direito, balançando de um lado para o outro
    b.clavicle_r.getWorldPosition(_p);
    _v.set(-0.28 + Math.sin(t * 7) * 0.12, 0.42, 0.12).multiplyScalar(s).applyAxisAngle(Y_AXIS, this.yaw).add(_p);
    _w.set(-0.6, -0.4, -0.2).multiplyScalar(s).applyAxisAngle(Y_AXIS, this.yaw).add(_p);   // cotovelo para fora
    solveTwoBone(b.upperarm_r, b.lowerarm_r, b.hand_r, _v, this.gestureWeight, _w);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    characterManager.remove(this);
    this.root.removeFromParent();
    this.animator?.dispose();
    this.model?.dispose();
    this.model = this.animator = null;
  }
}

const Y_AXIS = new Vector3(0, 1, 0);
const _ride = new Vector3(), _axis = new Vector3(), _rideQ = new Quaternion();   // pose na moto

/** Ossos que recebem ajustes procedurais (IK das mãos e pés, inclinação do tronco, olhar). */
const PROCEDURAL_BONES = ['spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'upperarm_l', 'lowerarm_l', 'upperarm_r',
  'lowerarm_r', 'thigh_l', 'calf_l', 'thigh_r', 'calf_r'];

/**
 * "Quadril" do banco (espaço do modelo do carro): de config.driverPose.hip, ou estimado a partir do
 * driverSeat antigo (raiz do personagem de blocos + 0,92 m até o quadril, inclinado). Passageiro: espelhado.
 */
export function seatHip(cfg, kind = 'driver') {
  let hip = cfg._hip;
  if (!hip) {
    if (cfg.driverPose?.hip) hip = new Vector3().fromArray(cfg.driverPose.hip);
    else {
      const seat = cfg.driverSeat, s = seat.scale ?? 1;
      hip = new Vector3(0, 0.92 * s, 0).applyAxisAngle(new Vector3(1, 0, 0), seat.tilt || 0).add(new Vector3().fromArray(seat.position));
    }
    Object.defineProperty(cfg, '_hip', { value: hip, enumerable: false });
  }
  if (kind !== 'driver' && cfg.rider) return _hipMirror.set(0, ...cfg.rider.pillion.hip);   // garupa
  return kind === 'driver' ? hip : _hipMirror.set(-hip.x, hip.y, hip.z);
}

const pillions = new WeakMap();
/** Pose da garupa no formato de config.rider: as mãos seguram a cintura de quem pilota. */
function pillionPose(rider) {
  if (!pillions.has(rider)) pillions.set(rider, { peg: rider.pillion.peg, ground: rider.pillion.peg, grip: [0.16, rider.hip[0] + 0.13, rider.hip[1] + 0.02], lean: 0.5 });
  return pillions.get(rider);
}
const _hipMirror = new Vector3();

/**
 * Pontos onde as mãos seguram o volante (10h e 2h), no espaço do próprio volante (giram com ele).
 * Calculado uma vez por carro, na posição de repouso do volante.
 */
function gripPoints(vehicle) {
  if (vehicle._grip !== undefined) return vehicle._grip;
  const wheel = vehicle.steeringWheel;
  if (!wheel || !vehicle.steeringRest) return (vehicle._grip = null);
  const saved = wheel.quaternion.clone();
  wheel.quaternion.copy(vehicle.steeringRest);
  wheel.updateWorldMatrix(true, true);
  const inv = new Matrix4().copy(wheel.matrixWorld).invert(), box = new Box3(), tmp = new Box3();
  // só o aro (a coluna de direção, se for filha do volante, deslocaria o centro)
  let rim = [];
  wheel.traverse(o => { if (o.isMesh) rim.push(o); });
  if (rim.some(o => /aro|rim/i.test(o.name))) rim = rim.filter(o => /aro|rim/i.test(o.name));
  for (const o of rim) {
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    box.union(tmp.copy(o.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(inv, o.matrixWorld)));
  }
  // "cima" e "esquerda" do carro vistos no plano do volante (eixo do volante = y local)
  vehicle.model.updateWorldMatrix(true, false);
  const toLocal = new Matrix4().copy(inv).multiply(vehicle.model.matrixWorld);
  const rot = new Quaternion().setFromRotationMatrix(toLocal);
  const up = new Vector3(0, 1, 0).applyQuaternion(rot).setY(0).normalize();
  const left = new Vector3(1, 0, 0).applyQuaternion(rot).setY(0).normalize();
  const size = box.getSize(new Vector3()), center = box.getCenter(new Vector3());
  const r = Math.max(size.x, size.z) / 2 * 0.9;
  const at = sign => center.clone().addScaledVector(up, -r * 0.17).addScaledVector(left, sign * r * 0.985);   // "9h15": o aro é inclinado, a parte de baixo fica mais perto
  wheel.quaternion.copy(saved);
  wheel.updateWorldMatrix(false, true);
  // pedais: ~38 cm à frente do volante (no espaço do carro)
  const toModel = new Matrix4().copy(toLocal).invert(), gl = at(1), gr = at(-1);
  const mid = gl.clone().add(gr).multiplyScalar(0.5).applyMatrix4(toModel);
  const hub = center.clone().applyMatrix4(toModel);
  return (vehicle._grip = { left: gl, right: gr, center: mid, pedalZ: hub.z + 0.38 });
}
