/**
 * Gera os personagens 3D do jogo a partir dos pacotes gratuitos (CC0) da Quaternius:
 *   - Universal Base Characters [Standard]  → corpos masculino e feminino, cabelos, olhos e sobrancelhas
 *   - Universal Animation Library [Standard] → animações (mesmo esqueleto humanoide de 65 ossos)
 * Créditos e licenças: assets/characters/CREDITS.md
 *
 *   node tools/build_characters.mjs [pasta-dos-pacotes] [--animations]      (atalho: npm run characters)
 *   --animations refaz só assets/characters/animations/humanoid.glb (atalho: npm run characters:animations)
 *
 * A pasta (padrão blender/import/characters) deve conter as duas pastas extraídas dos .zip, com os nomes
 * originais. Saída:
 *   assets/characters/base/male.glb, female.glb   corpo (1 malha, 1 material) + LOD + olhos + cabelos
 *   assets/characters/animations/humanoid.glb     esqueleto + clipes usados pelo jogo (sem malha)
 *
 * O que o script faz com o corpo:
 * - Os corpos-base vêm só de roupa íntima. Cada vértice ganha uma "região" (_REGION: pele, camiseta,
 *   manga, antebraço, calça, canela, tênis) a partir dos ossos que o movem e da altura no corpo; o jogo
 *   pinta cada região com uma cor (roupa) ou com a textura de pele, num só material e numa só chamada de
 *   desenho. As regiões de roupa são infladas alguns milímetros (tecido por cima da pele).
 * - LOD1: o mesmo corpo simplificado (~30% dos triângulos) para personagens distantes.
 * - Cabelos: os modelos "Rigged to Head Bone" são re-encaixados no esqueleto do corpo (pelo nome dos ossos).
 * - Texturas reduzidas (pele 1024, cabelo 512) e convertidas para JPEG; atributos não usados são removidos.
 * Nas animações: só os clipes usados; sem trilhas de escala e de translação (exceto a pelve, que leva a
 * altura do quadril), para os clipes servirem a corpos de proporções diferentes. A velocidade de cada
 * clipe de locomoção (m/s, medida na versão com root motion) vai em extras.clipSpeeds.
 */
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { prune, dedup, resample, simplifyPrimitive, quantize, reorder } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import { Matrix4, Vector3, Quaternion } from 'three';
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || join(ROOT, 'blender/import/characters'));
const UBC = join(SRC, 'Universal Base Characters[Standard]');
const UAL = join(SRC, 'Universal Animation Library[Standard]');
const OUT = join(ROOT, 'assets/characters');

/** Regiões do corpo (mesma tabela em src/characters/CharacterModel.js). */
const R = { SKIN: 0, SHIRT: 1, SLEEVE: 2, FOREARM: 3, PANTS: 4, SHIN: 5, SHOES: 6 };
/** Quanto cada roupa fica acima da pele (m). */
const INFLATE = { [R.SHIRT]: 0.007, [R.SLEEVE]: 0.007, [R.FOREARM]: 0.004, [R.PANTS]: 0.006, [R.SHIN]: 0.006, [R.SHOES]: 0.011 };

const BODIES = [
  {
    id: 'male',
    file: 'Base Characters/Godot - UE/Superhero_Male_FullBody.gltf',
    skin: 'Base Characters/Textures/T_Superhero_Male_Ligh.png',
    normal: 'Base Characters/Textures/Normals Unity - Godot/T_Superhero_Male_Normal.png',
    hairs: ['Hair_Buzzed', 'Hair_SimpleParted', 'Hair_Beard'],
  },
  {
    id: 'female',
    file: 'Base Characters/Godot - UE/Superhero_Female_FullBody.gltf',
    skin: 'Base Characters/Textures/T_Superhero_Female_Light_BaseColor.png',
    normal: 'Base Characters/Textures/Normals Unity - Godot/T_Superhero_Female_Normal.png',
    hairs: ['Hair_Long', 'Hair_Buns', 'Hair_BuzzedFemale'],
  },
];
const HAIR_DIR = 'Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)';
const HAIR_TEX = { 1: 'Hairstyles/Textures/T_Hair_1_BaseColor.png', 2: 'Hairstyles/Textures/T_Hair_2_BaseColor.png' };
const EYE_TEX = 'Base Characters/Godot - UE/T_Eye_Brown.png';

/** Clipes usados pelo jogo (nomes originais da Universal Animation Library). */
const CLIPS = [
  'Idle_Loop', 'Idle_Talking_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Walk_Formal_Loop',
  'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Driving_Loop', 'Sitting_Enter', 'Sitting_Exit', 'Sitting_Idle_Loop',
  'Sitting_Talking_Loop', 'Interact', 'PickUp_Table',
  'Dance_Loop', 'Fixing_Kneeling',          // boate (pista de dança) e oficina (mecânico)
];
const LOCOMOTION = ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Walk_Formal_Loop'];

if (!existsSync(UBC) || !existsSync(UAL)) {
  console.error(`Pacotes não encontrados em ${SRC}.\nBaixe (grátis, CC0) e extraia nessa pasta:\n` +
    '  https://quaternius.itch.io/universal-base-characters\n  https://quaternius.itch.io/universal-animation-library');
  process.exit(1);
}

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

mkdirSync(join(OUT, 'base'), { recursive: true });
mkdirSync(join(OUT, 'animations'), { recursive: true });

// --animations: refaz só a biblioteca de animações (os corpos continuam como estão)
if (!process.argv.includes('--animations')) for (const body of BODIES) await buildBody(body);
await buildAnimations();

// ------------------------------------------------------------------ corpo
async function buildBody(spec) {
  const doc = await readGltf(join(UBC, spec.file));
  const root = doc.getRoot(), buffer = root.listBuffers()[0];
  const nodes = root.listNodes();
  const bodyNode = nodes.filter(n => n.getMesh() && n.getSkin())
    .sort((a, b) => count(b) - count(a))[0];
  const skin = bodyNode.getSkin(), joints = skin.listJoints().map(j => j.getName());
  const jointIndex = new Map(joints.map((n, i) => [n, i]));
  const bindWorld = bindPose(skin);                       // posição de cada osso no corpo (pose de referência)
  const Y = name => bindWorld[jointIndex.get(name)].elements[13];

  // ---- materiais finais (texturas novas, reduzidas)
  const tex = (file, size, quality = 88) => doc.createTexture(file.split('/').pop())
    .setImage(toJpeg(join(UBC, file), size, quality)).setMimeType('image/jpeg');
  const bodyMat = doc.createMaterial('Body').setBaseColorTexture(tex(spec.skin, 1024))
    .setNormalTexture(tex(spec.normal, 1024, 90)).setRoughnessFactor(0.62).setMetallicFactor(0);
  const hairTex = {};
  const hairMat = n => doc.createMaterial('Hair_' + n).setBaseColorTexture(hairTex[n] ||= tex(HAIR_TEX[n], 512))
    .setRoughnessFactor(0.75).setMetallicFactor(0).setDoubleSided(true);
  const hairMats = {};
  const eyeMat = doc.createMaterial('Eyes').setBaseColorTexture(tex(EYE_TEX, 128)).setRoughnessFactor(0.3).setMetallicFactor(0);

  // ---- corpo: regiões de roupa
  const prim = bodyNode.getMesh().listPrimitives()[0];
  const region = classify(prim, joints, {
    waist: Y('pelvis') + 0.075, collar: Y('neck_01') + 0.015, ankle: Y('foot_l') + 0.045,
  });
  const out = splitRegions(doc, buffer, prim, region);
  const oldMesh = bodyNode.getMesh();
  const bodyMesh = doc.createMesh('Body');
  bodyMesh.addPrimitive(out.setMaterial(bodyMat));
  bodyNode.setMesh(bodyMesh).setName('Body');
  for (const p of oldMesh.listPrimitives()) p.dispose();   // senão o material original (texturas 2048) continua no arquivo
  oldMesh.dispose();

  // LOD1 (distante): cópia simplificada; as costuras entre regiões ficam travadas
  const lodPrim = out.clone();
  for (const s of lodPrim.listSemantics()) lodPrim.setAttribute(s, lodPrim.getAttribute(s).clone());
  lodPrim.setIndices(lodPrim.getIndices().clone());
  simplifyPrimitive(lodPrim, { simplifier: MeshoptSimplifier, ratio: 0.3, error: 0.004, lockBorder: true });
  const lodNode = doc.createNode('Body_LOD1').setMesh(doc.createMesh('Body_LOD1').addPrimitive(lodPrim)).setSkin(skin);
  sceneOf(doc).addChild(lodNode);

  // ---- olhos e sobrancelhas (sobrancelha usa o material do cabelo: mesma cor)
  for (const node of nodes) {
    if (!node.getMesh() || node === bodyNode) continue;
    const p = node.getMesh().listPrimitives()[0], old = p.getMaterial()?.getName() || '';
    cleanAttributes(p);
    if (/Eye/i.test(old) || /Eye/i.test(node.getName()) && !/brow/i.test(node.getName())) { p.setMaterial(eyeMat); node.setName('Eyes'); }
    else { const n = old.includes('2') ? 2 : 1; p.setMaterial(hairMats[n] ||= hairMat(n)); node.setName('Eyebrows'); }
  }

  // ---- cabelos re-encaixados no esqueleto do corpo
  const ibm = inverseBinds(skin);
  for (const name of spec.hairs) {
    const hdoc = await readGltf(join(UBC, HAIR_DIR, name + ".gltf"));
    const hnode = hdoc.getRoot().listNodes().find(n => n.getMesh() && n.getSkin());
    const hp = hnode.getMesh().listPrimitives()[0], hskin = hnode.getSkin();
    const hjoints = hskin.listJoints().map(j => j.getName()), hibm = inverseBinds(hskin);
    const pos = hp.getAttribute('POSITION').getArray(), nor = hp.getAttribute('NORMAL').getArray();
    const uv = hp.getAttribute('TEXCOORD_0').getArray(), J = hp.getAttribute('JOINTS_0').getArray(), W = hp.getAttribute('WEIGHTS_0').getArray();
    const n = pos.length / 3, P = new Float32Array(n * 3), N = new Float32Array(n * 3), J2 = new Uint8Array(n * 4);
    const m = new Matrix4(), acc = new Vector3(), accN = new Vector3(), v = new Vector3(), q = new Quaternion();
    for (let i = 0; i < n; i++) {
      acc.set(0, 0, 0), accN.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = W[i * 4 + k];
        const bi = jointIndex.get(hjoints[J[i * 4 + k]]);
        J2[i * 4 + k] = bi ?? 0;
        if (!w) continue;
        // posição relativa ao osso no cabelo → mesma posição relativa ao osso do corpo
        m.copy(ibm[bi]).invert().multiply(hibm[J[i * 4 + k]]);
        acc.addScaledVector(v.fromArray(pos, i * 3).applyMatrix4(m), w);
        m.decompose(v, q, new Vector3());
        accN.addScaledVector(v.fromArray(nor, i * 3).applyQuaternion(q), w);
      }
      acc.toArray(P, i * 3);
      accN.normalize().toArray(N, i * 3);
    }
    const texN = hp.getMaterial().getName().includes('2') ? 2 : 1;
    const np = doc.createPrimitive()
      .setAttribute('POSITION', acc3(doc, buffer, P))
      .setAttribute('NORMAL', acc3(doc, buffer, N))
      .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buffer))
      .setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(J2).setBuffer(buffer))
      .setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(new Float32Array(W)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(hp.getIndices().getArray())).setBuffer(buffer))
      .setMaterial(hairMats[texN] ||= hairMat(texN));
    const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(np)).setSkin(skin);
    sceneOf(doc).addChild(node);
  }

  // extras: alturas úteis para o jogo (encaixe no banco, câmera)
  sceneOf(doc).setExtras({ height: maxY(out), pelvis: Y('pelvis'), eye: Y('Head') + 0.09 });

  await doc.transform(
    prune({ keepAttributes: true, keepLeaves: true, propertyTypes: [PropertyType.MATERIAL, PropertyType.TEXTURE, PropertyType.ACCESSOR, PropertyType.MESH] }),
    dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE] }),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ pattern: /^(NORMAL|TEXCOORD_\d+)$/, quantizeNormal: 10, quantizeTexcoord: 12 }),
  );
  await write(doc, join(OUT, 'base', spec.id + '.glb'));
  const tris = p => p.getIndices().getCount() / 3;
  console.log(`  ${spec.id}: corpo ${tris(out)} tri, LOD1 ${tris(lodPrim)} tri, cabelos ${spec.hairs.join(', ')}`);
}

/** Região de cada vértice pelos ossos que mais o movem e pela altura (cintura, gola, tornozelo). */
function classify(prim, joints, { waist, collar, ankle }) {
  const pos = prim.getAttribute('POSITION').getArray(), J = prim.getAttribute('JOINTS_0').getArray(), W = prim.getAttribute('WEIGHTS_0').getArray();
  const n = pos.length / 3, region = new Uint8Array(n);
  const group = name => {
    if (/^(hand|index|middle|ring|pinky|thumb)/.test(name)) return 'hand';
    if (name.startsWith('lowerarm')) return 'forearm';
    if (name.startsWith('upperarm')) return 'upperarm';
    if (/^(clavicle|spine)/.test(name)) return 'torso';
    if (name === 'pelvis' || name === 'root') return 'pelvis';
    if (name.startsWith('thigh')) return 'thigh';
    if (name.startsWith('calf')) return 'calf';
    if (/^(foot|ball)/.test(name)) return 'foot';
    if (name.startsWith('neck')) return 'neck';
    return 'head';
  };
  const groups = joints.map(group);
  for (let i = 0; i < n; i++) {
    const score = {};
    for (let k = 0; k < 4; k++) { const w = W[i * 4 + k]; if (w) score[groups[J[i * 4 + k]]] = (score[groups[J[i * 4 + k]]] || 0) + w; }
    const g = Object.entries(score).sort((a, b) => b[1] - a[1])[0][0], y = pos[i * 3 + 1];
    region[i] =
      g === 'hand' || g === 'head' ? R.SKIN
      : g === 'forearm' ? R.FOREARM
      : g === 'upperarm' ? R.SLEEVE
      : g === 'torso' ? (y < waist ? R.PANTS : R.SHIRT)
      : g === 'neck' ? (y < collar ? R.SHIRT : R.SKIN)
      : g === 'pelvis' ? (y < waist ? R.PANTS : R.SHIRT)
      : g === 'thigh' ? R.PANTS
      : g === 'calf' ? (y < ankle ? R.SHOES : R.SHIN)
      : R.SHOES;
  }
  return region;
}

/**
 * Novo primitivo com o atributo _REGION: cada triângulo fica com a região da maioria dos vértices;
 * vértices na fronteira entre regiões são duplicados, e os de roupa são empurrados para fora (normal).
 */
function splitRegions(doc, buffer, prim, vregion) {
  cleanAttributes(prim);
  const idx = prim.getIndices().getArray(), sem = prim.listSemantics();
  const src = Object.fromEntries(sem.map(s => [s, prim.getAttribute(s)]));
  const map = new Map(), out = Object.fromEntries(sem.map(s => [s, []])), regions = [], indices = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = vregion[idx[t]], b = vregion[idx[t + 1]], c = vregion[idx[t + 2]];
    const r = a === b || a === c ? a : b === c ? b : Math.max(a, b, c) === R.SKIN ? R.SKIN : clothPriority(a, b, c);
    for (let k = 0; k < 3; k++) {
      const v = idx[t + k], key = v * 8 + r;
      let ni = map.get(key);
      if (ni === undefined) {
        ni = regions.length;
        map.set(key, ni);
        regions.push(r);
        for (const s of sem) out[s].push(...src[s].getElement(v, []));
      }
      indices.push(ni);
    }
  }
  // tecido por cima da pele
  const P = out.POSITION, N = out.NORMAL;
  for (let i = 0; i < regions.length; i++) {
    const d = INFLATE[regions[i]] || 0;
    if (d) for (let k = 0; k < 3; k++) P[i * 3 + k] += N[i * 3 + k] * d;
  }
  const np = doc.createPrimitive();
  for (const s of sem) {
    const a = src[s], Arr = a.getArray().constructor;
    np.setAttribute(s, doc.createAccessor().setType(a.getType()).setArray(new Arr(out[s])).setNormalized(a.getNormalized()).setBuffer(buffer));
  }
  np.setAttribute('_REGION', doc.createAccessor().setType('SCALAR').setArray(new Float32Array(regions)).setBuffer(buffer));
  np.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(indices)).setBuffer(buffer));
  return np;
}

/** Triângulo com três regiões diferentes: fica com a roupa "de cima" (camiseta > calça > tênis...). */
function clothPriority(...r) {
  for (const x of [R.SHIRT, R.PANTS, R.SLEEVE, R.SHOES, R.SHIN, R.FOREARM]) if (r.includes(x)) return x;
  return R.SKIN;
}

/** Só posição, normal, UV, ossos e pesos (o resto não é usado pelo jogo). */
function cleanAttributes(prim) {
  for (const s of prim.listSemantics()) {
    if (!/^(POSITION|NORMAL|TEXCOORD_0|JOINTS_0|WEIGHTS_0|_REGION)$/.test(s)) prim.setAttribute(s, null);
  }
}

// ------------------------------------------------------------------ animações
async function buildAnimations() {
  const doc = await io.read(join(UAL, 'Unreal-Godot/UAL1_Standard.glb'));
  const root = doc.getRoot();
  for (const node of root.listNodes()) if (node.getMesh()) node.setMesh(null).setSkin(null);
  for (const a of root.listAnimations()) {
    if (!CLIPS.includes(a.getName())) { a.dispose(); continue; }
    for (const ch of a.listChannels()) {
      const path = ch.getTargetPath(), name = ch.getTargetNode()?.getName();
      if (path === 'scale' || (path === 'translation' && name !== 'pelvis')) {
        const s = ch.getSampler();
        ch.dispose();
        if (s && !s.listParents().some(p => p !== a)) s.dispose();
      }
    }
  }
  root.setExtras({ clipSpeeds: await measureSpeeds(), source: 'Quaternius Universal Animation Library (CC0)' });
  await doc.transform(resample(), prune({ keepLeaves: true }), dedup());
  await write(doc, join(OUT, 'animations', 'humanoid.glb'));
  console.log(`  animações: ${root.listAnimations().map(a => a.getName()).join(', ')}`);
}

/** Velocidade (m/s) de cada clipe de locomoção: deslocamento do root motion / duração. */
async function measureSpeeds() {
  const doc = await io.read(join(UAL, 'Unreal-Godot/UAL1_Standard_RM.glb'));
  const speeds = {};
  for (const a of doc.getRoot().listAnimations()) {
    if (!LOCOMOTION.includes(a.getName())) continue;
    const ch = a.listChannels().find(c => c.getTargetPath() === 'translation' && c.getTargetNode().getName() === 'root');
    if (!ch) continue;
    const inp = ch.getSampler().getInput().getArray(), out = ch.getSampler().getOutput().getArray();
    const n = inp.length, dur = inp[n - 1] - inp[0];
    const dx = out[(n - 1) * 3] - out[0], dy = out[(n - 1) * 3 + 1] - out[1], dz = out[(n - 1) * 3 + 2] - out[2];
    speeds[a.getName()] = +(Math.hypot(dx, dy, dz) / dur).toFixed(3);
  }
  return speeds;
}

// ------------------------------------------------------------------ utilidades
/**
 * Lê um .gltf do pacote. Alguns apontam para imagens que não vieram no .zip (ex.: T_Eye_Normal_png.png);
 * como todas as texturas são trocadas aqui, as que faltam entram vazias.
 */
async function readGltf(file) {
  const json = JSON.parse(readFileSync(file, 'utf8')), dir = dirname(file), resources = {};
  for (const item of [...(json.buffers || []), ...(json.images || [])]) {
    if (!item.uri || item.uri.startsWith('data:')) continue;
    const path = join(dir, decodeURIComponent(item.uri));
    resources[item.uri] = existsSync(path) ? new Uint8Array(readFileSync(path)) : new Uint8Array(0);
  }
  return io.readJSON({ json, resources });
}

function count(node) {
  return node.getMesh().listPrimitives().reduce((s, p) => s + p.getAttribute('POSITION').getCount(), 0);
}

function sceneOf(doc) {
  return doc.getRoot().listScenes()[0];
}

function inverseBinds(skin) {
  const a = skin.getInverseBindMatrices().getArray();
  return skin.listJoints().map((_, i) => new Matrix4().fromArray(a, i * 16));
}

/** Matriz de cada osso no espaço do corpo, na pose de referência (inversa da "inverse bind matrix"). */
function bindPose(skin) {
  return inverseBinds(skin).map(m => m.clone().invert());
}

function maxY(prim) {
  return +prim.getAttribute('POSITION').getMax([])[1].toFixed(3);
}

function acc3(doc, buffer, arr) {
  return doc.createAccessor().setType('VEC3').setArray(arr).setBuffer(buffer);
}

/** PNG grande → JPEG menor (Pillow, o mesmo Python usado pelas outras ferramentas). */
function toJpeg(file, size, quality) {
  const code = 'import sys,io\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert("RGB")\n'
    + 'im=im.resize((int(sys.argv[2]),)*2, Image.LANCZOS)\nb=io.BytesIO()\nim.save(b,"JPEG",quality=int(sys.argv[3]),optimize=True)\n'
    + 'sys.stdout.buffer.write(b.getvalue())';
  return new Uint8Array(execFileSync('python', ['-c', code, file, String(size), String(quality)], { maxBuffer: 64 << 20 }));
}

async function write(doc, file) {
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(file, doc);
  console.log(`${file.replace(ROOT + '\\', '').replace(ROOT + '/', '')}: ${(statSync(file).size / 1024).toFixed(0)} KB`);
}
