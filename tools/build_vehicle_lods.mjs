/**
 * Níveis de detalhe dos carros e das rodas (a carreta tem só 4 mil triângulos e fica de fora): para cada modelo .glb gera "<modelo>.lod.bin", com versões simplificadas dos
 * índices de cada malha. O modelo não muda: os vértices são os mesmos (posição, normal, UV) e, de longe, o jogo só desenha
 * menos triângulos entre eles. O erro de cada nível é medido em metros de verdade, então o jogo sabe a partir de que
 * distância ele fica menor que um pixel (src/vehicles/CarLod.js).
 *
 * Do segundo nível em diante saem também os triângulos que não se veem de fora ou só aparecem por uma fresta (forros, dobras e
 * chapas internas): além de custarem, com a simplificação eles atravessariam a pintura. No último, em que o jogo desenha os vidros opacos, sai todo o
 * interior.
 *
 * Uso:  node tools/build_vehicle_lods.mjs            (todos os modelos; depois: python tools/embed_assets.py)
 *       node tools/build_vehicle_lods.mjs chevette   (só os que têm esse nome)
 * Rode de novo sempre que mudar um modelo. Um arquivo que não confere com o modelo é ignorado pelo jogo (carro completo).
 *
 * Formato: u32 "BRLD", u32 tamanho do cabeçalho JSON, cabeçalho, índices comprimidos (EXT_meshopt_compression).
 * Cabeçalho: { errors: [m, ...], prims: [[malha, primitiva, vértices, índices, [[índices, bytes], ...por nível]], ...] }
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { MOTORCYCLES } from '../src/vehicles/motorcycles.config.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = [
  { error: 0.0003, normals: 0.02, flags: ['ErrorAbsolute'] },     // câmera de dentro do carro
  { error: 0.0007, normals: 0.02, flags: ['ErrorAbsolute'] },
  { error: 0.003, normals: 0.02, flags: ['ErrorAbsolute', 'Prune'], seen: { below: true, throughGlass: true, views: 1 } },
  { error: 0.012, normals: 0.02, flags: ['ErrorAbsolute', 'Prune'], seen: { below: false, throughGlass: true, views: 4 } },
  // o de longe pode errar 3 cm, mas é feito com 1,5: com mais, as camadas da lataria se cruzariam
  { error: 0.03, simplify: 0.015, normals: 0.03, flags: ['ErrorAbsolute', 'Prune', 'Permissive'], seen: { below: false, throughGlass: false, views: 6, share: 0.12 } },
];

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

const files = readdirSync(join(ROOT, 'assets/models'), { recursive: true }).map(f => join(ROOT, 'assets/models', f))
  .filter(f => /[\\/](vehicles|wheels)[\\/].*\.glb$/.test(f) && !/carreta/.test(f) && (process.argv.length < 3 || process.argv.slice(2).some(n => f.includes(n))));
for (const file of files) await build(file);

function simplify(index, pos, nor, { error, simplify: exact = error, normals, flags }) {
  return MeshoptSimplifier.simplifyWithAttributes(index, pos, 3, nor, 3, [normals, normals, normals], null, 0, exact, flags)[0];
}

async function build(file) {
  const doc = await io.read(file), root = doc.getRoot(), meshes = root.listMeshes();
  const scale = new Map();   // malha -> maior escala com que aparece na cena (os vértices são quantizados: a escala está no nó)
  const visit = (node, s) => {
    s *= Math.max(...node.getScale().map(Math.abs));
    if (node.getMesh()) scale.set(node.getMesh(), Math.max(s, scale.get(node.getMesh()) || 0));
    for (const child of node.listChildren()) visit(child, s);
  };
  for (const scene of root.listScenes()) for (const node of scene.listChildren()) visit(node, 1);

  const list = [], prims = [], payload = [], totals = [0, ...LEVELS.map(() => 0)];
  meshes.forEach((mesh, m) => mesh.listPrimitives().forEach((prim, p) => {
    const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), I = prim.getIndices();
    if (prim.getMode() !== 4 || !P || !I || !scale.has(mesh)) return;
    const n = P.getCount(), s = scale.get(mesh), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), e = [];
    for (let i = 0; i < n; i++) {
      P.getElement(i, e), pos.set([e[0] * s, e[1] * s, e[2] * s], i * 3);
      if (N) N.getElement(i, e), nor.set(e, i * 3);
    }
    const full = new Uint32Array(I.getArray());
    totals[0] += full.length / 3;
    list.push({ m, p, n, count: full.length, pos, nor, mesh, prim, scale: s, index: simplify(full, pos, nor, LEVELS[0]) });
  }));
  const own = v => file.replaceAll('\\', '/').endsWith(v.model), moto = Object.values(MOTORCYCLES).find(own);
  // moto: o garfo e o descanso se mexem como as peças soltas de um carro
  const config = moto ? { wheels: { f: moto.wheels.front.name, r: moto.wheels.rear.name }, steeringWheel: 'Guidao', calipers: { d: 'Cavalete' } } : Object.values(VEHICLES).find(own);

  // cada nível parte do anterior: usa um subconjunto dos vértices dele, e o jogo guarda um conjunto de vértices só
  for (const part of list) part.levels = [part.index];
  for (const level of LEVELS.slice(1)) {
    const seen = config && level.seen ? visibleTriangles(root, list, config, level.seen) : null;
    for (const part of list) {
      if (seen?.has(part)) part.index = part.index.filter((_, i) => seen.get(part)[i / 3 | 0]);
      if (part.index.length) part.index = simplify(part.index, part.pos, part.nor, level);
      part.levels.push(part.index);
    }
  }
  for (const { m, p, n, count, levels: indices } of list) {
    const levels = indices.map((index, k) => {
      totals[k + 1] += index.length / 3;
      if (!index.length) return [0, 0];
      const small = n < 65536, bytes = small ? new Uint8Array(new Uint16Array(index).buffer) : new Uint8Array(index.slice().buffer);
      const packed = MeshoptEncoder.encodeGltfBuffer(bytes, index.length, small ? 2 : 4, 'TRIANGLES');
      payload.push(packed);
      return [index.length, packed.length];
    });
    prims.push([m, p, n, count, levels]);
  }

  const header = Buffer.from(JSON.stringify({ errors: LEVELS.map(l => l.error), prims }));
  const head = Buffer.alloc(8);
  head.write('BRLD', 0, 'latin1');
  head.writeUInt32LE(header.length, 4);
  const out = file.replace(/\.glb$/, '.lod.bin'), data = Buffer.concat([head, header, ...payload]);
  writeFileSync(out, data);
  console.log(relative(ROOT, out).replaceAll('\\', '/').padEnd(62), (data.length / 1024 | 0) + ' KB (modelo ' + (readFileSync(file).length / 1024 | 0) + ' KB)  triângulos ' + totals.join(' → '));
}

/**
 * Triângulos que aparecem, olhando o carro de fora por todos os lados. Rodas, peças de body-kit e as originais que elas trocam não entram na conta: mudam de lugar ou somem, então
 * não escondem nada e ficam inteiras.
 * @param views em quantas direções (de 160 na esfera) o triângulo precisa aparecer pela metade ou mais; 1: basta um pedaço
 * @param share parte mínima da área que precisa aparecer, somando as direções em que ele está de frente
 * @param below olhar também por baixo
 * @param throughGlass vidros transparentes; false: opacos, e as rodas também escondem o que está atrás delas
 * @returns Map parte -> Uint8Array (1 = aparece), só com as partes que podem perder triângulos
 */
function visibleTriangles(root, list, config, { below, throughGlass, views, share = 0 }) {
  const wheels = [...Object.values(config.wheels || {}), ...(config.extraWheels || [])], names = [...Object.values(config.calipers || {}), config.steeringWheel];
  for (const kit of Object.values(config.bodyKit || {})) names.push(...kit.objects, ...(kit.replaces || []));
  const free = new Set(throughGlass ? [...names, ...wheels] : names), pieces = [];
  const visit = (node, matrix, loose) => {
    loose ||= free.has(node.getName());
    matrix = multiply(matrix, node.getMatrix());
    for (const part of list) {
      if (part.mesh !== node.getMesh()) continue;
      const { pos, index, scale, prim } = part, n = pos.length / 3, world = new Float32Array(n * 3), e = matrix, s = 1 / scale;
      for (let i = 0; i < n; i++) {
        const x = pos[i * 3] * s, y = pos[i * 3 + 1] * s, z = pos[i * 3 + 2] * s;
        for (let c = 0; c < 3; c++) world[i * 3 + c] = e[c] * x + e[4 + c] * y + e[8 + c] * z + e[12 + c];
      }
      const material = prim.getMaterial(), clear = throughGlass && material && (material.getAlphaMode() !== 'OPAQUE' || material.getExtension('KHR_materials_transmission') || /Vidro|Lente/.test(material.getName()));
      pieces.push({ part, world, index, loose, solid: !loose && !clear });
    }
    for (const child of node.listChildren()) visit(child, matrix, loose);
  };
  for (const scene of root.listScenes()) for (const node of scene.listChildren()) visit(node, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], false);

  const seen = new Map();
  for (const piece of pieces) {
    piece.views = new Uint8Array(piece.index.length / 3), piece.shown = new Float32Array(piece.index.length / 3 * 2), piece.total = new Float32Array(piece.index.length / 3 * 2);
    if (!seen.has(piece.part)) seen.set(piece.part, new Uint8Array(piece.index.length / 3));
    if (piece.loose) seen.get(piece.part).fill(1);
  }
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const { world } of pieces) for (let i = 0; i < world.length; i++) min[i % 3] = Math.min(min[i % 3], world[i]), max[i % 3] = Math.max(max[i % 3], world[i]);
  const centre = min.map((v, i) => (v + max[i]) / 2), radius = Math.hypot(...max.map((v, i) => v - min[i])) / 2, SIZE = 1024, VIEWS = 160, px = 2 * radius / SIZE;
  const depth = new Float32Array(SIZE * SIZE);
  for (let view = 0; view < VIEWS; view++) {   // direções espalhadas por igual na esfera
    const y = 1 - 2 * (view + 0.5) / VIEWS, r = Math.sqrt(1 - y * y), a = view * Math.PI * (3 - Math.sqrt(5));
    if (!below && y > 0.25) continue;          // d é para onde se olha: y > 0 olha de baixo para cima
    const d = [r * Math.cos(a), y, r * Math.sin(a)], u = Math.abs(y) > 0.95 ? unit([0, -d[2], d[1]]) : unit([d[2], 0, -d[0]]);
    const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    for (const piece of pieces) {
      const { world } = piece, out = piece.screen ||= new Float32Array(world.length);
      for (let i = 0; i < world.length; i += 3) {
        const X = world[i] - centre[0], Y = world[i + 1] - centre[1], Z = world[i + 2] - centre[2];
        out[i] = (X * u[0] + Y * u[1] + Z * u[2] + radius) / px, out[i + 1] = (X * w[0] + Y * w[1] + Z * w[2] + radius) / px;
        out[i + 2] = -(X * d[0] + Y * d[1] + Z * d[2]);
      }
    }
    depth.fill(Infinity);
    for (const { screen, index, solid } of pieces) if (solid) for (let t = 0; t < index.length; t += 3) raster(screen, index, t, (at, z) => { if (z < depth[at]) depth[at] = z; });
    for (const piece of pieces) {
      const { screen, index } = piece;
      if (piece.loose) continue;
      for (let t = 0; t < index.length; t += 3) {
        let shown = 0, total = 0, side = 0;
        raster(screen, index, t, (at, z, slope, back) => { total++, side = back; if (z <= depth[at] + 0.0005 + slope) shown++; });
        if (shown && (views === 1 || shown * 2 >= total)) piece.views[t / 3]++;
        piece.shown[t / 3 * 2 + side] += shown, piece.total[t / 3 * 2 + side] += total;
      }
    }
  }
  for (const piece of pieces) {
    const marks = seen.get(piece.part);
    for (let t = 0; t < marks.length; t++) {
      const part = Math.max(...[t * 2, t * 2 + 1].map(i => piece.shown[i] / (piece.total[i] || 1)));
      if (piece.views[t] >= views && part >= share) marks[t] = 1;
    }
  }
  return seen;

  /** Percorre os pixels do triângulo (ou o centro dele, se for menor que um pixel). */
  function raster(s, index, t, fn) {
    const i = index[t] * 3, j = index[t + 1] * 3, k = index[t + 2] * 3;
    const ax = s[i], ay = s[i + 1], az = s[i + 2], bx = s[j] - ax, by = s[j + 1] - ay, bz = s[j + 2] - az, cx = s[k] - ax, cy = s[k + 1] - ay, cz = s[k + 2] - az;
    const area = bx * cy - by * cx, back = area < 0 ? 1 : 0;
    let any = false;
    if (Math.abs(area) > 1e-6) {
      const gx = (bz * cy - cz * by) / area, gy = (cz * bx - bz * cx) / area, slope = (Math.abs(gx) + Math.abs(gy)) / 2;
      const x0 = Math.max(0, Math.ceil(ax + Math.min(0, bx, cx) - 0.5)), x1 = Math.min(SIZE - 1, Math.floor(ax + Math.max(0, bx, cx) - 0.5));
      const y0 = Math.max(0, Math.ceil(ay + Math.min(0, by, cy) - 0.5)), y1 = Math.min(SIZE - 1, Math.floor(ay + Math.max(0, by, cy) - 0.5));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5 - ax, py = y + 0.5 - ay, v = (px * cy - py * cx) / area, w = (bx * py - by * px) / area;
        if (v >= 0 && w >= 0 && v + w <= 1) any = true, fn(y * SIZE + x, az + v * bz + w * cz, 0, back);
      }
      const mx = Math.floor(ax + (bx + cx) / 3), my = Math.floor(ay + (by + cy) / 3);
      // menor que um pixel: só conta visto de frente, com a folga da inclinação dentro do pixel
      if (!any && slope < px / 2 && mx >= 0 && my >= 0 && mx < SIZE && my < SIZE ) fn(my * SIZE + mx, az + (bz + cz) / 3, slope, back);
    }
  }
}

function unit(v) {
  const l = Math.hypot(...v);
  return v.map(x => x / l);
}

function multiply(a, b) {
  const out = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return out;
}
