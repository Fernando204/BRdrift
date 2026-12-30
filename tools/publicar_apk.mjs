// Prepara um APK novo para a página /baixar: separa o que já existe em assets/ do que é só do APK e atualiza a página.
// Uso: node tools/publicar_apk.mjs ../BRDriftMobile/app/build/outputs/apk/release/app-release.apk 1.2.0
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { assemble } from '../baixar/montar.mjs';

const [apkPath, version] = process.argv.slice(2);
if (!apkPath || !/^\d+\.\d+\.\d+$/.test(version || '')) throw new Error('Uso: node tools/publicar_apk.mjs <arquivo.apk> <versão, como 1.2.0>');
const apk = readFileSync(apkPath), PREFIX = 'assets/game/';
const BINARY = /\.(glb|mp3|jpg|png|webp|woff2)$/;             // texto fica de fora: o git pode trocar o fim de linha

// diretório central do zip: onde cada arquivo guardado sem compressão começa
const end = apk.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
const found = [];
for (let i = 0, p = apk.readUInt32LE(end + 16); i < apk.readUInt16LE(end + 10); i++) {
  const stored = apk.readUInt16LE(p + 10) === 0, size = apk.readUInt32LE(p + 20), nameLen = apk.readUInt16LE(p + 28);
  const name = apk.toString('utf8', p + 46, p + 46 + nameLen), local = apk.readUInt32LE(p + 42);
  const start = local + 30 + apk.readUInt16LE(local + 26) + apk.readUInt16LE(local + 28), file = name.slice(PREFIX.length);
  if (stored && size > 4096 && name.startsWith(PREFIX) && BINARY.test(file) && existsSync(file)
    && readFileSync(file).equals(apk.subarray(start, start + size))) found.push({ start, size, file });
  p += 46 + nameLen + apk.readUInt16LE(p + 30) + apk.readUInt16LE(p + 32);
}
found.sort((a, b) => a.start - b.start);

const parts = [], own = [];
let at = 0;
const keep = to => { if (to > at) parts.push([to - at]), own.push(apk.subarray(at, to)); at = to; };
for (const f of found) keep(f.start), parts.push([f.size, f.file]), at = f.start + f.size;
keep(apk.length);

const sha256 = createHash('sha256').update(apk).digest('hex'), file = `BRDrift-${version}.apk`;
writeFileSync('baixar/app.partes', Buffer.concat(own));
writeFileSync('baixar/app.json', JSON.stringify({ version, file, size: apk.length, sha256, parts }) + '\n');
const { bytes } = assemble();
if (!bytes.equals(apk)) throw new Error('O APK remontado saiu diferente');
writeFileSync('baixar/' + file, bytes);

const page = readFileSync('baixar.html', 'utf8')
  .replace(/baixar\/BRDrift-[\d.]+\.apk/g, 'baixar/' + file)
  .replace(/(<\w+ data-app="versao">)[^<]*/g, `$1${version}`)
  .replace(/(<\w+ data-app="tamanho">)[^<]*/g, `$1${Math.round(apk.length / 1e6)} MB`)
  .replace(/(<\w+ data-app="sha256">)[^<]*/g, `$1${sha256}`);
writeFileSync('baixar.html', page);
console.log(`${file}: ${(apk.length / 1e6).toFixed(1)} MB, dos quais ${(own.reduce((n, b) => n + b.length, 0) / 1e6).toFixed(1)} MB vão para o repositório`);
