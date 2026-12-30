import { AnimationClip, AnimationMixer, QuaternionKeyframeTrack, VectorKeyframeTrack, Quaternion, Vector3 } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { solveTwoBone, rotateAboutWorld } from './CharacterIK.js';

/**
 * Animações geradas no próprio jogo, a partir do esqueleto e dos clipes que já existem (sem arquivos
 * novos): variações de dança, o DJ mixando, o bartender trabalhando e o Guto com a cerveja.
 *
 * Cada clipe é "assado" uma vez por corpo: uma cópia do corpo é posta numa pose-base (um quadro de um
 * clipe existente, ou o clipe inteiro), recebe ajustes no espaço do personagem (rotações no mundo, IK
 * de braços e pernas, deslocamento do quadril) e cada quadro vira trilhas de rotação, como um clipe
 * comum. No jogo, tocar esses clipes custa o mesmo que tocar qualquer outro (nada é calculado por quadro).
 *
 * Espaço do personagem: frente +Z, cima +Y, esquerda +X (a cópia fica na origem, sem giro).
 * Os nomes de ossos são os do código (Quaternius); corpos com esqueleto Mixamo usam o `alias`.
 */
const FPS = 30;
const BEAT = 0.5;                 // 120 BPM (a pista da boate pulsa nessa faixa)
export const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const TAU = Math.PI * 2;
const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** 1 no tempo forte de cada batida, 0 no contratempo. */
const onBeat = (t, offset = 0) => 0.5 + 0.5 * Math.cos(TAU * (t / BEAT - offset));
/** Janela suave: 0 fora de [a, b], 1 no meio, com rampas de `ramp` s. */
const span = (t, a, b, ramp) => smooth((t - a) / ramp) * smooth((b - t) / ramp);

// ---------------------------------------------------------------------- cópia de trabalho
class Rig {
  constructor(body) {
    this.root = cloneSkinned(body.scene);
    this.root.position.set(0, 0, 0);
    this.root.quaternion.identity();
    this.root.scale.set(1, 1, 1);
    this.alias = body.alias || {};
    this.order = [];
    this.byName = {};
    this.root.traverse(o => { if (o.isBone) { this.order.push(o); this.byName[o.name] = o; } });
    this.skeletons = [];
    this.root.traverse(o => { if (o.isSkinnedMesh && !this.skeletons.includes(o.skeleton)) this.skeletons.push(o.skeleton); });
    this.mixer = new AnimationMixer(this.root);
    this.pelvis = this.bone('pelvis');
  }

  bone(name) {
    return this.byName[this.alias[name] ?? name];
  }

  /** Pose de referência e, por cima, o clipe no instante t (ou só a referência, sem clipe). */
  pose(clip, t = 0) {
    for (const s of this.skeletons) s.pose();
    this.mixer.stopAllAction();
    if (clip) {
      this.mixer.clipAction(clip).play();
      this.mixer.setTime(((t % clip.duration) + clip.duration) % clip.duration);
    }
    this.root.updateMatrixWorld(true);
  }

  at(name, out = new Vector3()) {
    return this.bone(name).getWorldPosition(out);
  }

  /** Estado atual de todos os ossos (rotação local) e da pelve (posição local). */
  record(frame, quats, hips) {
    this.order.forEach((b, i) => b.quaternion.toArray(quats[i], frame * 4));
    this.pelvis.position.toArray(hips, frame * 3);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}

/** Ferramentas passadas a cada quadro para quem descreve a pose. */
class Poser {
  constructor(rig) {
    this.rig = rig;
    this.v = new Vector3();
    this.feet = { l: new Vector3(), r: new Vector3() };
  }

  /** Guarda onde estão os pés (para mantê-los no chão depois de mexer no quadril). */
  saveFeet() {
    this.rig.at('foot_l', this.feet.l);
    this.rig.at('foot_r', this.feet.r);
  }

  /** Desloca o quadril (m, espaço do personagem), com o resto do corpo junto. */
  hips(dx, dy, dz) {
    const p = this.rig.pelvis, w = p.getWorldPosition(this.v);
    w.x += dx, w.y += dy, w.z += dz;
    p.parent.updateMatrixWorld(true);
    p.position.copy(p.parent.worldToLocal(w));
    p.updateMatrixWorld(true);
  }

  rotate(name, axis, angle) {
    rotateAboutWorld(this.rig.bone(name), axis, angle);
  }

  /** Leva a mão ('l' ou 'r') até target, com o cotovelo para o lado de `pole` (ponto no espaço do personagem). */
  reach(side, target, pole = null) {
    const b = n => this.rig.bone(`${n}_${side}`);
    solveTwoBone(b('upperarm'), b('lowerarm'), b('hand'), target, 1, pole);
  }

  /** Pés de volta onde estavam (joelhos dobram para frente). */
  plantFeet() {
    for (const side of ['l', 'r']) {
      const thigh = this.rig.bone(`thigh_${side}`), calf = this.rig.bone(`calf_${side}`), foot = this.rig.bone(`foot_${side}`);
      const knee = calf.getWorldPosition(new Vector3());
      solveTwoBone(thigh, calf, foot, this.feet[side], 1, knee.add(new Vector3(0, -0.1, 0.6)));
    }
  }

  /** Ponto no espaço do personagem relativo a um osso. */
  from(name, dx, dy, dz) {
    return this.rig.at(name, new Vector3()).add(new Vector3(dx, dy, dz));
  }
}

/**
 * Assa um clipe: `base` é o clipe da pose-base (animado se `animatedBase`, senão só o 1º quadro) e
 * `pose(p, t)` ajusta cada quadro. A duração deve fechar o ciclo dos ajustes (e da base, se animada).
 */
export function bakeClip(body, name, duration, base, pose, { animatedBase = false } = {}) {
  const rig = new Rig(body), poser = new Poser(rig);
  const frames = Math.round(duration * FPS) + 1;
  const times = new Float32Array(frames), hips = new Float32Array(frames * 3);
  const quats = rig.order.map(() => new Float32Array(frames * 4));
  for (let f = 0; f < frames; f++) {
    const t = Math.min(duration, f / FPS);
    times[f] = t;
    rig.pose(base, animatedBase ? t : 0);
    poser.saveFeet();
    pose(poser, t);
    rig.root.updateMatrixWorld(true);
    rig.record(f, quats, hips);
  }
  rig.dispose();
  const tracks = rig.order.map((b, i) => new QuaternionKeyframeTrack(`${b.name}.quaternion`, times, quats[i]));
  tracks.push(new VectorKeyframeTrack(`${rig.pelvis.name}.position`, times, hips));
  return new AnimationClip(name, duration, tracks);
}

/**
 * Espelha um clipe (esquerda ↔ direita): o movimento de cada osso em relação à pose de referência, no
 * mundo, é refletido no plano x = 0 e aplicado ao osso do outro lado. Funciona mesmo que os ossos dos
 * dois lados não tenham eixos espelhados.
 */
export function mirrorClip(body, clip, name) {
  const rig = new Rig(body);
  const twinName = n => /_l$/.test(n) ? n.slice(0, -2) + '_r' : /_r$/.test(n) ? n.slice(0, -2) + '_l'
    : /^Left/.test(n) ? 'Right' + n.slice(4) : /^Right/.test(n) ? 'Left' + n.slice(5) : n;
  const twin = b => rig.byName[twinName(b.name)] || b;
  rig.pose(null);
  const rest = new Map(rig.order.map(b => [b, b.getWorldQuaternion(new Quaternion())]));
  const restInv = new Map([...rest].map(([b, q]) => [b, q.clone().invert()]));
  const frames = Math.round(clip.duration * FPS) + 1;
  const times = new Float32Array(frames), hips = new Float32Array(frames * 3);
  const quats = rig.order.map(() => new Float32Array(frames * 4));
  const world = new Map(), mirrored = new Map(), q = new Quaternion(), p = new Vector3();
  for (let f = 0; f < frames; f++) {
    const t = Math.min(clip.duration, f / FPS);
    times[f] = t;
    rig.pose(clip, t);
    for (const b of rig.order) world.set(b, b.getWorldQuaternion(new Quaternion()));
    for (const b of rig.order) {
      const src = twin(b);
      q.copy(world.get(src)).multiply(restInv.get(src));   // giro do osso de origem em relação à referência
      q.y = -q.y, q.z = -q.z;                               // refletido no plano x = 0
      mirrored.set(b, q.clone().multiply(rest.get(b)));
    }
    rig.order.forEach((b, i) => {
      const parent = b.parent.isBone ? mirrored.get(b.parent) : b.parent.getWorldQuaternion(new Quaternion());
      parent.clone().invert().multiply(mirrored.get(b)).toArray(quats[i], f * 4);
    });
    const pelvis = rig.pelvis;
    pelvis.getWorldPosition(p);
    p.x = -p.x;
    pelvis.parent.worldToLocal(p).toArray(hips, f * 3);
  }
  rig.dispose();
  const tracks = rig.order.map((b, i) => new QuaternionKeyframeTrack(`${b.name}.quaternion`, times, quats[i]));
  tracks.push(new VectorKeyframeTrack(`${rig.pelvis.name}.position`, times, hips));
  return new AnimationClip(name, clip.duration, tracks);
}

// ---------------------------------------------------------------------- receitas
/**
 * Clipes da boate e da oficina para um corpo-base (masculino/feminino). Devolve { nome: clipe }.
 * `clips` são os clipes que o corpo já tem (idle, dance...).
 */
export function* clubClips(body, clips) {
  const out = {}, idle = clips.idle;
  yield 'clipes da boate';
  if (clips.dance) out.danceMirror = mirrorClip(body, clips.dance, 'Dance_Mirror');

  // "quica" no tempo forte, punhos subindo alternados na altura do peito, cabeça marcando o ritmo
  yield 'clipes da boate';
  out.danceBounce = bakeClip(body, 'Dance_Bounce', 4 * BEAT * 2, idle, (p, t) => {
    const down = onBeat(t), sway = Math.sin(TAU * t / (2 * BEAT));
    p.hips(0.03 * sway, -0.06 * down, 0);
    p.rotate('spine_01', Z, -0.06 * sway);
    p.rotate('spine_02', Y, 0.12 * sway);
    p.plantFeet();
    for (const [side, s] of [['l', 1], ['r', -1]]) {
      const pump = Math.max(0, Math.sin(TAU * t / (2 * BEAT) + (s > 0 ? 0 : Math.PI)));
      const target = p.from(`upperarm_${side}`, s * 0.06, -0.2 + 0.24 * pump, 0.3 + 0.05 * pump);
      p.reach(side, target, p.from(`upperarm_${side}`, s * 0.5, -0.6, -0.3));
    }
    p.rotate('Head', X, 0.14 * down);
  });

  // balanço de um lado para o outro (peso passando de uma perna à outra), braços soltos, giro do tronco
  yield 'clipes da boate';
  out.danceSway = bakeClip(body, 'Dance_Sway', 4 * BEAT * 2, idle, (p, t) => {
    const s = Math.sin(TAU * t / (2 * BEAT)), c = Math.cos(TAU * t / (2 * BEAT)), down = onBeat(t);
    p.hips(0.07 * s, -0.035 - 0.025 * down, 0.015 * c);
    p.rotate('spine_01', Z, 0.1 * s);
    p.rotate('spine_02', Y, -0.22 * s);
    p.rotate('spine_03', Z, -0.07 * s);
    p.plantFeet();
    p.reach('l', p.from('upperarm_l', 0.12 + 0.06 * s, -0.36 + 0.12 * Math.max(0, s), 0.18 + 0.1 * c), p.from('upperarm_l', 0.6, -0.4, -0.4));
    p.reach('r', p.from('upperarm_r', -0.12 + 0.06 * s, -0.36 + 0.12 * Math.max(0, -s), 0.18 - 0.1 * c), p.from('upperarm_r', -0.6, -0.4, -0.4));
    p.rotate('Head', Z, -0.08 * s);
    p.rotate('Head', X, 0.08 * down);
  });

  // mãos para o alto, balançando de um lado para o outro, pulinhos no tempo
  yield 'clipes da boate';
  out.danceHandsUp = bakeClip(body, 'Dance_HandsUp', 4 * BEAT * 2, idle, (p, t) => {
    const s = Math.sin(TAU * t / (4 * BEAT)), down = onBeat(t);
    p.hips(0.02 * s, -0.05 * down, 0);
    p.rotate('spine_02', Z, 0.05 * s);
    p.rotate('spine_03', X, -0.06);
    p.plantFeet();
    for (const [side, k] of [['l', 1], ['r', -1]]) {
      const target = p.from(`upperarm_${side}`, k * 0.14 + 0.16 * s, 0.5 + 0.04 * down, 0.08);
      p.reach(side, target, p.from(`upperarm_${side}`, k * 0.8, 0.2, -0.3));
    }
    p.rotate('Head', X, -0.12 + 0.1 * down);
  });
  return out;
}

/** Clipes de trabalho (DJ e bartender), assados num corpo-base. */
export function* staffClips(body, clips) {
  const out = {}, idle = clips.idle;
  // DJ: inclinado sobre os toca-discos; mão esquerda no prato (scratch), direita no mixer e, a cada
  // compasso, para o alto; cabeça e corpo no ritmo. Mãos à altura do tampo (1,17 m do piso do palco).
  yield 'clipes da boate';
  out.djMix = bakeClip(body, 'DJ_Mix', 16 * BEAT, idle, (p, t) => {
    const down = onBeat(t), bar = t % (8 * BEAT);
    p.hips(0, -0.035 * down, -0.02);
    p.rotate('spine_01', X, 0.16);
    p.rotate('spine_02', Y, 0.05 * Math.sin(TAU * t / (4 * BEAT)));
    p.plantFeet();
    const scratch = Math.sin(TAU * t / BEAT * 2) * 0.05;
    p.reach('l', new Vector3(0.3 + scratch * 0.3, 1.17, 0.47 + scratch), new Vector3(0.9, 0.9, -0.2));
    const hype = span(bar, 5 * BEAT, 7 * BEAT, 0.3), fader = 0.05 * Math.sin(TAU * t / (2 * BEAT));
    const mixer = new Vector3(-0.08 + fader, 1.17, 0.44), air = new Vector3(-0.32, 2.05, 0.18);
    p.reach('r', mixer.lerp(air, hype), new Vector3(-0.9, 0.9 + hype, -0.3));
    p.rotate('Head', X, 0.18 * down + 0.15 - 0.2 * hype);
  });

  // bartender: coqueteleira (as duas mãos juntas na frente do peito, sacudindo)
  yield 'clipes da boate';
  out.bartendShake = bakeClip(body, 'Bartend_Shake', 4 * BEAT, idle, (p, t) => {
    const k = Math.sin(TAU * 2.5 * t), center = new Vector3(0.02, 1.3 + 0.07 * k, 0.27 + 0.03 * k);
    p.rotate('spine_02', Y, 0.08 * k);
    p.reach('l', center.clone().add(new Vector3(0.05, -0.07, 0)), new Vector3(0.7, 0.8, -0.2));
    p.reach('r', center.clone().add(new Vector3(-0.04, 0.07, 0.01)), new Vector3(-0.7, 0.8, -0.2));
    p.rotate('Head', X, 0.12);
  });

  // bartender: passando o pano no balcão (círculos) com a outra mão apoiada
  yield 'clipes da boate';
  out.bartendWipe = bakeClip(body, 'Bartend_Wipe', 2, idle, (p, t) => {
    const a = TAU * t;
    p.rotate('spine_01', X, 0.2);
    p.plantFeet();
    p.reach('r', new Vector3(-0.12 + 0.11 * Math.cos(a), 1.17, 0.48 + 0.09 * Math.sin(a)), new Vector3(-0.8, 0.9, -0.2));
    p.reach('l', new Vector3(0.26, 1.17, 0.42), new Vector3(0.8, 0.9, -0.2));
    p.rotate('Head', X, 0.25);
  });
  return out;
}

/**
 * Guto sentado com a cerveja na mão direita (apoiada no joelho) e, de tempos em tempos, um gole
 * (garrafa à boca, cabeça para trás). Base: os clipes sentado e sentado conversando, inteiros.
 */
export function sittingBeerClips(body, clips) {
  const out = {};
  const hold = (p, drink) => {
    const knee = p.rig.at('calf_r', new Vector3());
    const rest = knee.add(new Vector3(0.02, 0.13, -0.08));
    const mouth = p.from('Head', -0.02, -0.02, 0.17);
    p.reach('r', rest.lerp(mouth, drink), p.from('upperarm_r', -0.6, -0.5, -0.2));
    if (drink > 0) {
      p.rotate('hand_r', X, -0.9 * drink);
      p.rotate('Head', X, -0.28 * drink);
    }
  };
  if (clips.sit) {
    const loops = Math.max(1, Math.round(5 / clips.sit.duration));
    const d = clips.sit.duration * loops;
    out.sitBeer = bakeClip(body, 'Sit_Beer', d, clips.sit, (p, t) => hold(p, span(t, d * 0.45, d * 0.78, 0.4)), { animatedBase: true });
  }
  if (clips.sitTalk) {
    const d = clips.sitTalk.duration * 2;
    out.sitTalkBeer = bakeClip(body, 'Sit_Talk_Beer', d, clips.sitTalk, p => hold(p, 0), { animatedBase: true });
  }
  return out;
}
