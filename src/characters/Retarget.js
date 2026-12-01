import { AnimationClip, AnimationMixer, QuaternionKeyframeTrack, VectorKeyframeTrack, Quaternion, Vector3 } from 'three';

/**
 * Passa as animações do jogo (esqueleto da Quaternius, nomes "upperarm_l"...) para um esqueleto no padrão
 * Mixamo ("LeftArm"...), como o do modelo do jogador. Roda uma vez, ao carregar.
 *
 * Os dois esqueletos têm poses de referência diferentes (comprimentos, ângulos dos ossos, braços mais ou
 * menos abertos). Por isso o esqueleto de origem é primeiro "dobrado" até a pose de referência do destino
 * (cada osso apontando para o mesmo lado que o osso correspondente); a partir daí, cada quadro passa ao
 * destino a mesma rotação, no mundo, que a animação aplica sobre essa pose. A altura do quadril é escalada
 * pela razão entre as alturas dos dois.
 */
export const MIXAMO_MAP = {
  pelvis: 'Hips', spine_01: 'Spine', spine_02: 'Spine1', spine_03: 'Spine2', neck_01: 'Neck', Head: 'Head',
  clavicle_l: 'LeftShoulder', upperarm_l: 'LeftArm', lowerarm_l: 'LeftForeArm', hand_l: 'LeftHand',
  clavicle_r: 'RightShoulder', upperarm_r: 'RightArm', lowerarm_r: 'RightForeArm', hand_r: 'RightHand',
  thigh_l: 'LeftUpLeg', calf_l: 'LeftLeg', foot_l: 'LeftFoot', ball_l: 'LeftToeBase',
  thigh_r: 'RightUpLeg', calf_r: 'RightLeg', foot_r: 'RightFoot', ball_r: 'RightToeBase',
};
for (const [side, S] of [['l', 'Left'], ['r', 'Right']]) {
  for (const [f, F] of [['thumb', 'Thumb'], ['index', 'Index'], ['middle', 'Middle'], ['ring', 'Ring'], ['pinky', 'Pinky']]) {
    for (let i = 1; i <= 3; i++) MIXAMO_MAP[`${f}_0${i}_${side}`] = `${S}Hand${F}${i}`;
  }
}

/** Filho usado para dar a direção de cada osso (origem → destino). */
const AIM = {
  spine_01: 'spine_02', spine_02: 'spine_03', spine_03: 'neck_01', neck_01: 'Head',
  clavicle_l: 'upperarm_l', upperarm_l: 'lowerarm_l', lowerarm_l: 'hand_l', hand_l: 'middle_01_l',
  clavicle_r: 'upperarm_r', upperarm_r: 'lowerarm_r', lowerarm_r: 'hand_r', hand_r: 'middle_01_r',
  thigh_l: 'calf_l', calf_l: 'foot_l', foot_l: 'ball_l', thigh_r: 'calf_r', calf_r: 'foot_r', foot_r: 'ball_r',
};
for (const s of ['l', 'r']) for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
  AIM[`${f}_01_${s}`] = `${f}_02_${s}`;
  AIM[`${f}_02_${s}`] = `${f}_03_${s}`;
}

const _q = new Quaternion(), _q2 = new Quaternion(), _a = new Vector3(), _b = new Vector3(), _c = new Vector3();

function bonesByName(root) {
  const map = {};
  root.traverse(o => { if (o.isBone) map[o.name] = o; });
  return map;
}

/** Volta cada esqueleto (pode haver vários SkinnedMesh) para a pose de referência. */
function restPose(root) {
  root.traverse(o => { if (o.isSkinnedMesh) o.skeleton.pose(); });
  root.updateMatrixWorld(true);
}

/** Gira um osso no mundo, mantendo a hierarquia. */
function rotateWorld(bone, q) {
  bone.getWorldQuaternion(_q2);
  const parent = bone.parent.getWorldQuaternion(new Quaternion()).invert();
  bone.quaternion.copy(parent.multiply(q).multiply(_q2));
  bone.updateMatrixWorld(true);
}

/**
 * @param target cena (cópia) do modelo de destino · @param source cena (cópia) do modelo de origem
 * @param clips { nome: AnimationClip } da origem · @returns { nome: AnimationClip } para o destino
 */
export function retargetClips(target, source, clips, map = MIXAMO_MAP, fps = 30) {
  const T = bonesByName(target), S = bonesByName(source);
  const pairs = Object.entries(map).filter(([s, t]) => S[s] && T[t]).map(([s, t]) => [S[s], T[t], s]);
  restPose(target);
  restPose(source);
  const tRestWorld = new Map(), tRestLocal = new Map();
  target.traverse(o => { if (o.isBone) { tRestWorld.set(o, o.getWorldQuaternion(new Quaternion())); tRestLocal.set(o, o.quaternion.clone()); } });
  const hipsT = T[map.pelvis], hipsS = S.pelvis;
  const tHips = hipsT.getWorldPosition(new Vector3()), sHipsRest = hipsS.getWorldPosition(new Vector3());
  const scale = tHips.y / sHipsRest.y;
  const hipsParentInv = hipsT.parent.matrixWorld.clone().invert();

  // origem dobrada até a pose de referência do destino (pais antes dos filhos: ordem da hierarquia)
  const order = [];
  source.traverse(o => { if (o.isBone) order.push(o.name); });
  const inv = Object.fromEntries(Object.entries(map).map(([s, t]) => [s, t]));
  for (const name of order) {
    const child = AIM[name];
    if (!child || !S[child] || !T[inv[name]] || !T[inv[child]]) continue;
    S[name].getWorldPosition(_a);
    S[child].getWorldPosition(_b);
    T[inv[name]].getWorldPosition(_c);
    const want = T[inv[child]].getWorldPosition(new Vector3()).sub(_c).normalize();
    rotateWorld(S[name], _q.setFromUnitVectors(_b.sub(_a).normalize(), want));
  }
  const sRefWorld = new Map(pairs.map(([s]) => [s, s.getWorldQuaternion(new Quaternion())]));

  // quadros
  const targetOrder = [];
  target.traverse(o => { if (o.isBone) targetOrder.push(o); });
  const mapped = new Map(pairs.map(([s, t]) => [t, s]));
  const out = {};
  for (const [name, clip] of Object.entries(clips)) {
    const mixer = new AnimationMixer(source);
    mixer.clipAction(clip).play();
    const frames = Math.max(2, Math.round(clip.duration * fps) + 1);
    const times = new Float32Array(frames);
    const quats = new Map(targetOrder.filter(b => mapped.has(b)).map(b => [b, new Float32Array(frames * 4)]));
    const hips = new Float32Array(frames * 3);
    const world = new Map();
    for (let f = 0; f < frames; f++) {
      const t = Math.min(clip.duration, f / fps);
      times[f] = t;
      mixer.setTime(t);
      source.updateMatrixWorld(true);
      world.clear();
      for (const bone of targetOrder) {
        const parentWorld = world.get(bone.parent) || (bone.parent.isBone ? tRestWorld.get(bone.parent) : bone.parent.getWorldQuaternion(new Quaternion()));
        const s = mapped.get(bone);
        let w;
        if (s) {
          w = s.getWorldQuaternion(new Quaternion()).multiply(_q.copy(sRefWorld.get(s)).invert()).multiply(tRestWorld.get(bone));
          const local = parentWorld.clone().invert().multiply(w);
          local.toArray(quats.get(bone), f * 4);
        } else {
          w = parentWorld.clone().multiply(tRestLocal.get(bone));
        }
        world.set(bone, w);
      }
      // quadril: deslocamento da pelve escalado, no espaço do pai do quadril do destino
      hipsS.getWorldPosition(_a).sub(sHipsRest).multiplyScalar(scale).add(tHips).applyMatrix4(hipsParentInv).toArray(hips, f * 3);
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(source);
    const tracks = [...quats].map(([b, v]) => new QuaternionKeyframeTrack(`${b.name}.quaternion`, times, v));
    tracks.push(new VectorKeyframeTrack(`${hipsT.name}.position`, times, hips));
    out[name] = new AnimationClip(clip.name, clip.duration, tracks);
  }
  restPose(source);
  return out;
}
