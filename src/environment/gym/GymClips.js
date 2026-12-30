import { AnimationClip, AnimationMixer, Matrix4, QuaternionKeyframeTrack, VectorKeyframeTrack, Quaternion, Vector3 } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { solveTwoBone, rotateAboutWorld } from '../../characters/CharacterIK.js';
import { MOVES, curves } from './GymPoses.js';

/**
 * Clipes dos exercícios, assados uma vez por corpo a partir de GymPoses: cada quadro põe o corpo na pose pedida (pelve, coluna,
 * mãos e pés por IK, dedos fechados na barra) e vira trilhas de rotação comuns. No jogo, um exercício custa o mesmo que andar.
 *
 * O clipe da repetição é indexado pela posição q (0..1 em 1 s), não pelo tempo: quem toca escolhe o quadro, então o corpo anda
 * junto com a contagem e com o aparelho.
 */
const FPS = 30;
const Y = new Vector3(0, 1, 0);
const PALM_ALONG = 0.07, PALM_OUT = 0.03;       // m: do punho ao centro do que a mão segura
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'].flatMap(f => [1, 2, 3].map(i => `${f}_0${i}`));
const _v = new Vector3(), _w = new Vector3(), _p = new Vector3(), _q = new Quaternion(), _r = new Quaternion(), _pq = new Quaternion(), _wq = new Quaternion(), _m = new Matrix4();
const vec = a => new Vector3(a[0], a[1], a[2]);

/** Nome do clipe no corpo: 'gym:barra:rep'. */
export const clipName = (id, stage) => `gym:${id}:${stage}`;

export class GymRig {
  constructor(body) {
    this.body = body;
    this.root = cloneSkinned(body.scene);
    this.root.position.set(0, 0, 0), this.root.quaternion.identity(), this.root.scale.set(1, 1, 1);
    this.order = [];
    const by = {};
    this.root.traverse(o => { if (o.isBone) this.order.push(o), by[o.name] = o; });
    this.bone = n => by[body.alias?.[n] ?? n];
    this.skeletons = [];
    this.root.traverse(o => { if (o.isSkinnedMesh && !this.skeletons.includes(o.skeleton)) this.skeletons.push(o.skeleton); });
    this.mixer = new AnimationMixer(this.root);
    // pose de referência: por onde os eixos de mãos e pés são conhecidos
    this.pose(null);
    this.headRest = this.bone('Head').getWorldQuaternion(new Quaternion()).invert();   // da cabeça em pé (frente +Z) ao osso
    this.hands = {}, this.feet = {};
    for (const s of ['l', 'r']) {
      const at = n => this.bone(`${n}_${s}`).getWorldPosition(new Vector3());
      const hand = at('hand'), f = at('middle_01').sub(hand).normalize(), thumb = at('thumb_01').sub(hand);
      const axis = thumb.addScaledVector(f, -thumb.dot(f)).normalize();
      const n = new Vector3().crossVectors(f, axis).multiplyScalar(s === 'l' ? 1 : -1);        // palma esquerda = dedos × polegar
      this.hands[s] = { frame: basis(f, n).invert().multiply(this.bone(`hand_${s}`).getWorldQuaternion(new Quaternion())), open: this.#fingers(s) };
      const foot = this.bone(`foot_${s}`);
      this.feet[s] = foot.getWorldQuaternion(new Quaternion());
    }
    this.pose(body.clips.drive);                                                                // mãos no volante: dedos fechados
    for (const s of ['l', 'r']) this.hands[s].closed = this.#fingers(s);
    this.pose(body.clips.idle);
    this.base = this.order.map(b => b.quaternion.clone());
    this.pelvis = this.bone('pelvis');
    this.pelvisRest = this.pelvis.getWorldQuaternion(new Quaternion());
    this.hipScale = this.pelvis.getWorldPosition(_v).y / 0.92;                                  // corpos-base: pelve em outra altura
  }

  #fingers(s) { return FINGERS.map(n => this.bone(`${n}_${s}`)?.quaternion.clone()); }

  pose(clip) {
    for (const s of this.skeletons) s.pose();
    this.mixer.stopAllAction();
    if (clip) this.mixer.clipAction(clip).play(), this.mixer.setTime(0);
    this.root.updateMatrixWorld(true);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }

  /** Põe o corpo na pose `k` (campos de GymPoses). Devolve quanto as mãos ficaram longe do alvo (m; para os testes). */
  apply(k) {
    this.order.forEach((b, i) => b.quaternion.copy(this.base[i]));
    const [pitch, yaw] = k.rot, turn = new Quaternion().setFromAxisAngle(Y, yaw);
    const side = new Vector3(1, 0, 0).applyQuaternion(turn), R = new Quaternion().setFromAxisAngle(side, pitch).multiply(turn);
    const front = new Vector3(0, 0, 1).applyQuaternion(R);
    // pelve
    const p = this.pelvis;
    p.parent.updateWorldMatrix(true, false);
    p.quaternion.copy(p.parent.getWorldQuaternion(_pq).invert()).multiply(R).multiply(this.pelvisRest);
    p.position.copy(p.parent.worldToLocal(vec(k.hip)));
    p.updateMatrixWorld(true);
    // coluna, cabeça e ombros
    for (const n of ['spine_01', 'spine_02', 'spine_03']) rotateAboutWorld(this.bone(n), side, k.back[0] / 3);
    for (const n of ['neck_01', 'Head']) rotateAboutWorld(this.bone(n), side, k.back[1] / 2);
    if (k.back[2]) rotateAboutWorld(this.bone('clavicle_l'), front, k.back[2]), rotateAboutWorld(this.bone('clavicle_r'), front, -k.back[2]);
    // pés
    if (k.fw[0] > 0.001) for (const s of ['l', 'r']) this.#foot(s, k['f' + s], k[`f${s}t`], k['k' + s], Math.min(1, k.fw[0]));
    let miss = 0;
    if (k.hw[0] > 0.001) for (const s of ['l', 'r']) miss = Math.max(miss, this.#hand(s, k, Math.min(1, k.hw[0])));
    return miss;
  }

  #foot(s, at, [toeYaw, toeUp], pole, w) {
    const thigh = this.bone(`thigh_${s}`), calf = this.bone(`calf_${s}`), foot = this.bone(`foot_${s}`);
    const from = foot.getWorldQuaternion(new Quaternion()), target = foot.getWorldPosition(new Vector3()).lerp(_v.fromArray(at), w);
    solveTwoBone(thigh, calf, foot, target, 1, thigh.getWorldPosition(new Vector3()).add(_w.fromArray(pole)));
    const want = new Quaternion().setFromAxisAngle(Y, toeYaw).multiply(_r.setFromAxisAngle(_v.set(1, 0, 0), -toeUp)).multiply(this.feet[s]);
    setWorldQuaternion(foot, from.slerp(want, w));
  }

  #hand(s, k, w) {
    const h = 'h' + s, upper = this.bone(`upperarm_${s}`), lower = this.bone(`lowerarm_${s}`), hand = this.bone(`hand_${s}`);
    const at = vec(k[h]), f = vec(k[h + 'f']).normalize(), n = vec(k[h + 'n']), pole = vec(k[h + 'p']);
    if (k.hs[0] > 0.5) {                                    // relativo à cabeça (mãos na nuca)
      const head = this.bone('Head'), Q = head.getWorldQuaternion(new Quaternion()).multiply(this.headRest);
      at.applyQuaternion(Q).add(head.getWorldPosition(_v)), f.applyQuaternion(Q), n.applyQuaternion(Q), pole.applyQuaternion(Q);
    }
    n.addScaledVector(f, -n.dot(f)).normalize();
    const wrist = at.clone().addScaledVector(f, -PALM_ALONG).addScaledVector(n, -PALM_OUT);
    const from = hand.getWorldQuaternion(new Quaternion()), target = hand.getWorldPosition(new Vector3()).lerp(wrist, w);
    const fk = lower.getWorldPosition(new Vector3()), shoulder = upper.getWorldPosition(new Vector3());
    solveTwoBone(upper, lower, hand, target, 1, fk.lerp(_p.copy(shoulder).add(pole), w));
    const miss = w > 0.999 ? hand.getWorldPosition(_v).distanceTo(target) : 0;
    const want = from.slerp(basis(f, n).multiply(this.hands[s].frame), w);
    // metade da torção da mão vai para o antebraço, como no corpo de verdade
    const axis = hand.getWorldPosition(new Vector3()).sub(lower.getWorldPosition(_v)).normalize();
    const rel = want.clone().multiply(hand.getWorldQuaternion(_q).invert());
    if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
    const twist = 2 * Math.atan2(rel.x * axis.x + rel.y * axis.y + rel.z * axis.z, rel.w);
    rotateAboutWorld(lower, axis, Math.max(-1.6, Math.min(1.6, twist * 0.5)));
    setWorldQuaternion(hand, want);
    const g = k.hg[0] * w, { open, closed } = this.hands[s];
    FINGERS.forEach((name, i) => { const b = this.bone(`${name}_${s}`); if (b && open[i]) b.quaternion.slerpQuaternions(open[i], closed[i], g * 0.95 + 0.05 + (w < 1 ? 0.25 * (1 - w) : 0)); });
    hand.updateMatrixWorld(true);
    return miss;
  }
}

/** Orientação com os dedos em f e a palma em n (perpendiculares). */
function basis(f, n) {
  const x = new Vector3().crossVectors(f, n);
  return new Quaternion().setFromRotationMatrix(_m.makeBasis(x, f, n));
}

function setWorldQuaternion(bone, q) {
  bone.quaternion.copy(bone.parent.getWorldQuaternion(_wq).invert()).multiply(q);
  bone.updateMatrixWorld(true);
}

/** Assa uma etapa de um exercício (em fatias). */
function* bake(rig, id, stage) {
  const c = curves(id, stage), duration = c.duration, frames = Math.round(duration * FPS) + 1;
  const times = new Float32Array(frames), hips = new Float32Array(frames * 3), quats = rig.order.map(() => new Float32Array(frames * 4));
  let miss = 0;
  for (let i = 0; i < frames; i++) {
    const t = duration * i / (frames - 1);
    times[i] = t;
    miss = Math.max(miss, rig.apply(c.at(t)));
    rig.order.forEach((b, j) => b.quaternion.toArray(quats[j], i * 4));
    rig.pelvis.position.toArray(hips, i * 3);
    if (i % 3 === 2) yield 'academia: exercícios';
  }
  // o mesmo quaternion com sinal trocado faria a interpolação dar a volta pelo lado errado
  for (const v of quats) for (let i = 4; i < v.length; i += 4) {
    if (v[i] * v[i - 4] + v[i + 1] * v[i - 3] + v[i + 2] * v[i - 2] + v[i + 3] * v[i - 1] < 0) for (let j = 0; j < 4; j++) v[i + j] = -v[i + j];
  }
  const tracks = rig.order.map((b, j) => new QuaternionKeyframeTrack(`${b.name}.quaternion`, times, quats[j]));
  tracks.push(new VectorKeyframeTrack(`${rig.pelvis.name}.position`, times, hips));
  const clip = new AnimationClip(clipName(id, stage), duration, tracks);
  clip.userData = { miss };
  return clip;
}

/** Todos os clipes dos exercícios para um corpo; guarda em body.clips. Refazer não custa nada (já estão lá). */
export function* gymClipSteps(body, ids = Object.keys(MOVES)) {
  const todo = ids.flatMap(id => ['enter', 'rep', 'exit'].filter(s => MOVES[id][s]).map(s => [id, s])).filter(([id, s]) => !body.clips[clipName(id, s)]);
  if (!todo.length) return;
  const rig = new GymRig(body);
  try {
    for (const [id, s] of todo) body.clips[clipName(id, s)] = yield* bake(rig, id, s);
  } finally {
    rig.dispose();
  }
}
