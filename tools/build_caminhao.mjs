/**
 * Prepara o caminhão (Mercedes-Benz Actros com semirreboque prancha) para o jogo a partir do modelo do Sketchfab,
 * que vem numa peça só, de cabeça para baixo (eixo z para cima) e sem rodas separadas. Gera DOIS modelos: o cavalo
 * mecânico (o veículo que se dirige) e a carreta (o semirreboque, que se engata e desengata: ver Trailer.js).
 *
 *   node tools/build_caminhao.mjs <entrada.glb> <cavalo.glb> <carreta.glb>
 *   (atalho: npm run import:actros)
 *
 * O que faz:
 *  - Aplica a transformação da raiz (Z para cima -> Y para cima) e a escala (o modelo está em ~1/7,3 do tamanho
 *    real: o pneu tem 0,144 de diâmetro e o do Actros real, 1,05 m). O carro fica com a frente em +z, o lado do
 *    motorista em +x e o chão em y = 0.
 *  - A origem do cavalo é o centro de gravidade da física (ver physics em vehicles.config.js); a da carreta é o
 *    pino-rei (o ponto de engate, na altura do chão: o jogo põe a carreta com a origem sobre a quinta roda).
 *  - Separa as rodas (os pneus do cavalo e da prancha são componentes conexas da malha) em nós com a origem no
 *    centro de cada uma, para o jogo girar e esterçar:
 *      Roda_Dianteira_Esquerda/Direita  eixo da frente (esterça);
 *      Roda_Traseira_Esquerda/Direita   2º eixo do truck (tração);
 *      Roda_Extra_N                     1º eixo do truck e os 3 eixos da prancha (só giram; config.extraWheels).
 *  - Dá o nome "Vidro_Cabine" ao material translúcido (o jogo escurece e deixa transparente o que tem "Vidro").
 *  - O modelo não tem volante nem porta separados: o jogo aceita carros sem eles (e sem luzes próprias).
 *  - Comprime como os outros carros (ver optimize_glb.mjs).
 */
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { reorder, quantize, dedup, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { statSync } from 'node:fs';

const [input, outTractor, outTrailer] = process.argv.slice(2);
if (!input || !outTractor || !outTrailer) {
  console.error('Uso: node tools/build_caminhao.mjs <entrada.glb> <cavalo.glb> <carreta.glb>');
  process.exit(1);
}

const SCALE = 7.3;                 // modelo original -> metros
const GROUND = -0.2327;            // z (original) do fundo dos pneus
// z (em metros, no referencial do modelo original centrado na carreta inteira) que vira a origem de cada modelo
const ORIGINS = { cavalo: 5.3, carreta: 3.7 };
const TRAILER_MESH = 3;            // índice da malha da prancha no modelo original (as outras são o cavalo)
const WHEEL_DIAMETERS = [0.144, 0.103], DIAMETER_TOLERANCE = 0.012;   // cavalo e prancha (unidades originais)
const MIN_WHEEL_TRIS = 250;

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

async function build(role, output) {
  const doc = await io.read(input);
  const root = doc.getRoot(), buffer = root.listBuffers()[0], originZ = ORIGINS[role];
  // original (x, y, z) -> jogo (x, y = z, z = -y), em metros, com o chão em y = 0 e a origem do modelo
  const toGame = (x, y, z) => [x * SCALE, (z - GROUND) * SCALE, -y * SCALE - originZ];
  const normalToGame = (x, y, z) => [x, z, -y];
  const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);

  const bodyPrims = [], wheels = [];
  root.listMeshes().forEach((mesh, meshIndex) => {
    if ((meshIndex === TRAILER_MESH) !== (role === 'carreta')) return;
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION').getArray(), N = prim.getAttribute('NORMAL')?.getArray();
      const UV = prim.getAttribute('TEXCOORD_0')?.getArray(), I = prim.getIndices().getArray();
      const count = P.length / 3;
      // componentes conexas (vértices soldados por posição)
      const rep = new Int32Array(count), seen = new Map();
      for (let i = 0; i < count; i++) {
        const key = `${Math.round(P[i * 3] * 1e4)},${Math.round(P[i * 3 + 1] * 1e4)},${Math.round(P[i * 3 + 2] * 1e4)}`;
        if (!seen.has(key)) seen.set(key, i);
        rep[i] = seen.get(key);
      }
      const parent = Int32Array.from({ length: count }, (_, i) => i);
      const find = a => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
      for (let t = 0; t < I.length; t += 3) {
        const a = find(rep[I[t]]);
        parent[find(rep[I[t + 1]])] = a;
        parent[find(rep[I[t + 2]])] = a;
      }
      const comps = new Map();
      for (let t = 0; t < I.length; t += 3) {
        const r = find(rep[I[t]]);
        let c = comps.get(r);
        if (!c) comps.set(r, c = { tris: [], min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] });
        c.tris.push(t);
        for (let k = 0; k < 3; k++) for (let d = 0; d < 3; d++) {
          const v = P[I[t + k] * 3 + d];
          if (v < c.min[d]) c.min[d] = v;
          if (v > c.max[d]) c.max[d] = v;
        }
      }
      const isWheel = c => {
        const sx = c.max[0] - c.min[0], sy = c.max[1] - c.min[1], sz = c.max[2] - c.min[2];
        if (c.tris.length < MIN_WHEEL_TRIS || Math.abs(sy - sz) > 0.006 || sx > sy) return false;
        if (!WHEEL_DIAMETERS.some(d => Math.abs(sy - d) < DIAMETER_TOLERANCE)) return false;
        return Math.abs(c.min[2] - GROUND) < 0.012;      // encostada no chão (o estepe fica de fora)
      };
      const wheelComps = [], bodyTris = [];
      for (const c of comps.values()) {
        if (isWheel(c)) wheelComps.push(c);
        else for (const t of c.tris) bodyTris.push(t);
      }
      const pos = new Float32Array(P.length), nor = N ? new Float32Array(N.length) : null;
      for (let i = 0; i < count; i++) {
        pos.set(toGame(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]), i * 3);
        if (nor) nor.set(normalToGame(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]), i * 3);
      }
      // a troca de eixos (x, y, z) -> (x, z, -y) tem determinante +1: o sentido dos triângulos não muda
      bodyPrims.push({
        material: prim.getMaterial(), position: pos, normal: nor, uv: UV,
        indices: Uint32Array.from(bodyTris.flatMap(t => [I[t], I[t + 1], I[t + 2]])),
      });
      for (const c of wheelComps) {
        const remap = new Map(), idx = [], wp = [], wn = [], wu = [];
        const mn = toGame(...c.min), mx = toGame(...c.max);
        const lo = mn.map((v, i) => Math.min(v, mx[i])), hi = mn.map((v, i) => Math.max(v, mx[i]));
        const center = lo.map((v, i) => (v + hi[i]) / 2);
        for (const t of c.tris) for (let k = 0; k < 3; k++) {
          const v = I[t + k];
          if (!remap.has(v)) {
            remap.set(v, wp.length / 3);
            const g = toGame(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
            wp.push(g[0] - center[0], g[1] - center[1], g[2] - center[2]);
            if (N) wn.push(...normalToGame(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]));
            if (UV) wu.push(UV[v * 2], UV[v * 2 + 1]);
          }
          idx.push(remap.get(v));
        }
        wheels.push({
          material: prim.getMaterial(), center, tris: c.tris.length,
          position: Float32Array.from(wp), normal: N ? Float32Array.from(wn) : null, uv: UV ? Float32Array.from(wu) : null,
          indices: Uint32Array.from(idx),
        });
      }
    }
  });

  const makePrim = d => {
    const prim = doc.createPrimitive().setMaterial(d.material)
      .setAttribute('POSITION', accessor('VEC3', d.position))
      .setIndices(accessor('SCALAR', d.indices));
    if (d.normal) prim.setAttribute('NORMAL', accessor('VEC3', d.normal));
    if (d.uv) prim.setAttribute('TEXCOORD_0', accessor('VEC2', d.uv));
    return prim;
  };

  // ---------------------------------------------------------------- nomes das rodas
  let named;
  const byX = (a, b) => b.center[0] - a.center[0];
  if (role === 'cavalo') {
    const front = wheels.filter(w => w.center[2] > 0).sort(byX);          // eixo da frente
    const tandem = wheels.filter(w => w.center[2] <= 0);                  // 2 eixos de tração
    const rearZ = Math.min(...tandem.map(w => w.center[2]));
    const rear = tandem.filter(w => Math.abs(w.center[2] - rearZ) < 0.2).sort(byX);
    const extras = tandem.filter(w => !rear.includes(w));
    if (front.length !== 2 || rear.length !== 2 || extras.length !== 2) throw new Error(`Rodas do cavalo inesperadas: ${front.length}/${rear.length}/${extras.length}`);
    named = [['Roda_Dianteira_Esquerda', front[0]], ['Roda_Dianteira_Direita', front[1]], ['Roda_Traseira_Esquerda', rear[0]],
      ['Roda_Traseira_Direita', rear[1]], ['Roda_Extra_1', extras[0]], ['Roda_Extra_2', extras[1]]];
  } else {
    if (wheels.length !== 6) throw new Error(`Rodas da carreta inesperadas: ${wheels.length}`);
    named = wheels.sort((a, b) => b.center[2] - a.center[2] || byX(a, b)).map((w, i) => [`Roda_${i + 1}`, w]);
  }

  // ---------------------------------------------------------------- reconstrói a cena
  const scene = root.listScenes()[0];
  for (const node of root.listNodes()) node.dispose();
  for (const mesh of root.listMeshes()) mesh.dispose();
  const glass = root.listMaterials().find(m => m.getAlpha() < 1);
  if (glass) glass.setName('Vidro_Cabine').setAlphaMode('BLEND');

  const body = doc.createMesh('Carroceria');
  for (const d of bodyPrims) body.addPrimitive(makePrim(d));
  scene.addChild(doc.createNode('Carroceria').setMesh(body));
  for (const [name, w] of named) {
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(makePrim(w))).setTranslation(w.center));
  }

  await doc.transform(
    prune(),
    dedup({ propertyTypes: [PropertyType.ACCESSOR] }),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ pattern: /^(NORMAL|TEXCOORD_\d+)$/, quantizeNormal: 10, quantizeTexcoord: 12 }),
  );
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(output, doc);
  console.log(`${role}: ${(statSync(output).size / 1024).toFixed(0)} KB -> ${output}`);
  for (const [name, w] of named) console.log('  ', name.padEnd(26), w.center.map(v => v.toFixed(2)).join(' ').padEnd(22), w.tris, 'tris');
}

await build('cavalo', outTractor);
await build('carreta', outTrailer);
