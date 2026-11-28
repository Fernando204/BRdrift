/**
 * Prepara um modelo de barco (GLB) para o jogo:
 *
 *   node tools/import_boat.mjs <entrada.glb> <saída.glb>
 *   (atalho: npm run import:boat)
 *
 * O modelo original traz as texturas em KTX2/Basis (KHR_texture_basisu), que precisariam do
 * transcodificador WASM no navegador (e não funcionariam abrindo o jogo direto do disco). Aqui elas
 * são decodificadas com o mesmo transcodificador do three.js e regravadas como imagens comuns
 * (cor e rugosidade em JPEG, mapa de normais em PNG), no máximo 1024 px. A geometria continua
 * quantizada e comprimida (EXT_meshopt_compression), como nos carros.
 */
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error('Uso: node tools/import_boat.mjs <entrada.glb> <saída.glb>');
  process.exit(1);
}
const MAX_SIZE = 1024;

// transcodificador Basis do three.js (Emscripten): o arquivo não é um módulo ES, então é avaliado aqui
const basisDir = new URL('../node_modules/three/examples/jsm/libs/basis/', import.meta.url);
const basisFile = fileURLToPath(new URL('basis_transcoder.js', basisDir));
const BASIS = new Function('module', 'exports', 'require', '__dirname', '__filename', readFileSync(basisFile, 'utf8') + '\nreturn BASIS;')(
  {}, {}, createRequire(import.meta.url), dirname(basisFile), basisFile);
const basis = await BASIS({ wasmBinary: readFileSync(fileURLToPath(new URL('basis_transcoder.wasm', basisDir))) });
basis.initializeBasis();

/** KTX2 (Basis) -> RGBA 8 bits. */
function decodeKTX2(bytes) {
  const ktx2 = new basis.KTX2File(new Uint8Array(bytes));
  try {
    if (!ktx2.isValid()) throw new Error('KTX2 inválido');
    const width = ktx2.getWidth(), height = ktx2.getHeight(), format = basis.transcoder_texture_format.cTFRGBA32.value;
    if (!ktx2.startTranscoding()) throw new Error('falha ao iniciar a transcodificação');
    const rgba = new Uint8Array(ktx2.getImageTranscodedSizeInBytes(0, 0, 0, format));
    if (!ktx2.transcodeImage(rgba, 0, 0, 0, format, 0, -1, -1)) throw new Error('falha ao transcodificar');
    return { width, height, rgba };
  } finally {
    ktx2.close();
    ktx2.delete();
  }
}

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(input);

// que uso cada textura tem (normal em PNG, sem perda; as outras em JPEG)
const normals = new Set(doc.getRoot().listMaterials().map(m => m.getNormalTexture()).filter(Boolean));
for (const tex of doc.getRoot().listTextures()) {
  if (tex.getMimeType() !== 'image/ktx2') continue;
  const { width, height, rgba } = decodeKTX2(tex.getImage());
  let img = sharp(Buffer.from(rgba), { raw: { width, height, channels: 4 } });
  if (Math.max(width, height) > MAX_SIZE) img = img.resize(MAX_SIZE, MAX_SIZE, { fit: 'inside' });
  const isNormal = normals.has(tex);
  const out = isNormal ? await img.removeAlpha().png({ compressionLevel: 9 }).toBuffer() : await img.removeAlpha().jpeg({ quality: 88 }).toBuffer();
  tex.setImage(new Uint8Array(out)).setMimeType(isNormal ? 'image/png' : 'image/jpeg');
  console.log(`textura ${tex.getName() || '(sem nome)'}: ${width}x${height} KTX2 -> ${isNormal ? 'PNG' : 'JPEG'} ${(out.length / 1024).toFixed(0)} KB`);
}
doc.getRoot().listExtensionsUsed().find(e => e.extensionName === 'KHR_texture_basisu')?.dispose();

await doc.transform(prune());
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(output, doc);
const kb = f => (statSync(f).size / 1024).toFixed(0) + ' KB';
console.log(`${input} (${kb(input)}) -> ${output} (${kb(output)})`);
