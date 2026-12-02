/**
 * Prepara um personagem com esqueleto padrão Mixamo (gerado no Ara 3D Gen) para o jogo: o modelo do
 * jogador ("The DJ") e o Guto, dono da boate (mesmo esqueleto, outra aparência).
 *
 *   node tools/build_player_model.mjs [entrada.glb] [saída.glb] [--name Nome] [--face 2048]
 *   padrão: blender/import/player/The_DJ.glb → assets/characters/player/dj.glb   (atalho: npm run player)
 *   Guto:   blender/import/npc/GUTO.glb → assets/characters/npc/guto.glb       (atalho: npm run npc:guto)
 *
 * --name: nome das malhas ("Nome" e "NomeLOD"; padrão Player). --face: resolução da pele e dos detalhes
 * do rosto (padrão 1024), para quem é visto de perto e precisa manter os traços do modelo original.
 *
 * O que muda (a aparência fica a mesma):
 * - Dos 34 morph targets (expressões e visemas, sobre 47 mil vértices) ficam só os 2 de piscar.
 * - Dentes e língua (dentro da boca fechada; a textura dos dentes era 2048 px) saem.
 * - Cada parte (pele, roupa, cabelo...) fica só com os vértices que usa; a corrente é simplificada.
 * - "<Nome>LOD": cópia simplificada (~25%) das partes grandes, para longe e para a sombra.
 * - Texturas reduzidas (no máximo 1024 px; JPEG onde não há transparência).
 * - As animações do arquivo (Idle/Walk/Run) saem: o jogo usa a biblioteca de animações dele, passada para
 *   este esqueleto em tempo de carga (src/characters/Retarget.js).
 * - Compressão Meshopt (o jogo já decodifica).
 */
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { prune, dedup, compactPrimitive, simplifyPrimitive, quantize, reorder } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), positional = [];
const options = { name: 'Player', face: 1024 };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--name') options.name = args[++i];
  else if (args[i] === '--face') options.face = +args[++i];
  else positional.push(args[i]);
}
const input = resolve(positional[0] || join(ROOT, 'blender/import/player/The_DJ.glb'));
const output = resolve(positional[1] || join(ROOT, 'assets/characters/player/dj.glb'));
const NAME = options.name, LOD_NAME = NAME + 'LOD';

const DROP = /^(Teeth|Tongue)$/;                          // partes que saem
const KEEP_TARGETS = ['eyeBlinkLeft', 'eyeBlinkRight'];
const LOD_PARTS = /^(Skin|Outfit|Shoes|Hair|Beard|Cuban chain|Aviators frame)$/;
const TEXTURE_SIZE = { Skin: options.face, Outfit: 1024, Hair: 1024, Beard: 512, Shoes: 512, Eyes: 256, Mouth: 256, 'Skin details': options.face, Eyebrows: 256, Eyelashes: 256 };

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(input);
const root = doc.getRoot(), scene = root.listScenes()[0];

for (const a of root.listAnimations()) {
  for (const c of a.listChannels()) c.dispose();
  for (const smp of a.listSamplers()) smp.dispose();
  a.dispose();
}

const meshNode = root.listNodes().find(n => n.getMesh() && n.getSkin());
const mesh = meshNode.getMesh();
const names = mesh.getExtras()?.targetNames || [];
const keep = KEEP_TARGETS.map(n => names.indexOf(n)).filter(i => i >= 0);
const weights = mesh.getWeights();

for (const prim of mesh.listPrimitives()) {
  const name = prim.getMaterial()?.getName() || '';
  if (DROP.test(name)) {
    for (const t of prim.listTargets()) t.dispose();   // senão os 34 morph targets originais continuam no arquivo
    mesh.removePrimitive(prim);
    prim.dispose();
    continue;
  }
  const targets = prim.listTargets();
  targets.forEach((t, i) => { if (!keep.includes(i)) { prim.removeTarget(t); t.dispose(); } });
  compactPrimitive(prim);
  if (name === 'Cuban chain') simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: 0.4, error: 0.01 });
}
mesh.setWeights(keep.map(i => weights[i] ?? 0));
mesh.setExtras({ targetNames: keep.map(i => names[i]) });
mesh.setName(NAME);
meshNode.setName(NAME);

// LOD: partes grandes simplificadas, sem morph targets
const lod = doc.createMesh(LOD_NAME);
for (const prim of mesh.listPrimitives()) {
  if (!LOD_PARTS.test(prim.getMaterial()?.getName() || '')) continue;
  const copy = prim.clone();
  for (const t of copy.listTargets()) { copy.removeTarget(t); t.dispose(); }
  for (const s of copy.listSemantics()) copy.setAttribute(s, copy.getAttribute(s).clone());
  copy.setIndices(copy.getIndices().clone());
  simplifyPrimitive(copy, { simplifier: MeshoptSimplifier, ratio: 0.25, error: 0.005 });
  compactPrimitive(copy);
  lod.addPrimitive(copy);
}
scene.addChild(doc.createNode(LOD_NAME).setMesh(lod).setSkin(meshNode.getSkin()));

// texturas menores
for (const mat of root.listMaterials()) {
  const size = TEXTURE_SIZE[mat.getName()] ?? 512, alpha = mat.getAlphaMode() !== 'OPAQUE';
  for (const tex of [mat.getBaseColorTexture(), mat.getNormalTexture(), mat.getMetallicRoughnessTexture()]) {
    if (!tex || tex.getExtras().resized) continue;
    const png = alpha && tex === mat.getBaseColorTexture();
    tex.setImage(resize(tex.getImage(), tex === mat.getMetallicRoughnessTexture() ? Math.min(size, 256) : size, png))
      .setMimeType(png ? 'image/png' : 'image/jpeg').setExtras({ resized: true });
  }
}
for (const t of root.listTextures()) t.setExtras({});

await doc.transform(
  prune({ propertyTypes: [PropertyType.MATERIAL, PropertyType.TEXTURE, PropertyType.ACCESSOR, PropertyType.ANIMATION] }),
  dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE] }),

  prune({ propertyTypes: [PropertyType.ACCESSOR] }),   // acessores que ficaram órfãos ao compactar
  reorder({ encoder: MeshoptEncoder, target: 'size' }),
  quantize({ pattern: /^(NORMAL|TEXCOORD_\d+)$/, quantizeNormal: 10, quantizeTexcoord: 12 }),
);
// o prune não remove os morph targets descartados (compartilhados por todas as partes): remove aqui
for (const a of root.listAccessors()) if (a.listParents().every(p => p.propertyType === 'Root')) a.dispose();
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true)
  .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
mkdirSync(dirname(output), { recursive: true });
await io.write(output, doc);

const tris = m => m.listPrimitives().reduce((s, p) => s + p.getIndices().getCount() / 3, 0);
console.log(`${input} (${(statSync(input).size / 1e6).toFixed(1)} MB) -> ${output} (${(statSync(output).size / 1e6).toFixed(2)} MB)`);
console.log(`  ${NAME}: ${tris(mesh)} tri em ${mesh.listPrimitives().length} partes · ${LOD_NAME}: ${tris(lod)} tri · morph targets: ${keep.map(i => names[i]).join(', ')}`);

/** Reduz uma imagem (Pillow, como as outras ferramentas): PNG se tem transparência, senão JPEG. */
function resize(bytes, size, png) {
  const code = 'import sys,io\nfrom PIL import Image\nim=Image.open(io.BytesIO(sys.stdin.buffer.read()))\n'
    + 's=int(sys.argv[1])\nif max(im.size)>s: im=im.resize((s,s), Image.LANCZOS)\nb=io.BytesIO()\n'
    + 'if sys.argv[2]=="1": im.save(b,"PNG",optimize=True)\nelse: im.convert("RGB").save(b,"JPEG",quality=88,optimize=True)\n'
    + 'sys.stdout.buffer.write(b.getvalue())';
  return new Uint8Array(execFileSync('python', ['-c', code, String(size), png ? '1' : '0'], { input: Buffer.from(bytes), maxBuffer: 64 << 20 }));
}
