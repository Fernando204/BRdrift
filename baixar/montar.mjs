// Remonta o APK do Android a partir da receita (app.json), dos bytes próprios dele (app.partes) e dos arquivos do jogo.
// O APK passa do limite de 100 MB do GitHub, mas quase tudo nele são os modelos e as músicas de assets/, que já estão aqui.
// O resultado é idêntico ao original (a assinatura do Android vale) ou nada é gravado.
// Uso, na raiz do jogo: node baixar/montar.mjs   (o Dockerfile roda isto na publicação)
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = new URL('./', import.meta.url), ROOT = new URL('../', import.meta.url);

/** Devolve { nome, bytes } ou lança dizendo o que mudou. parts: [tamanho] = bytes próprios; [tamanho, arquivo] = arquivo do jogo inteiro. */
export function assemble(here = HERE, root = ROOT) {
  const recipe = JSON.parse(readFileSync(new URL('app.json', here), 'utf8')), own = readFileSync(new URL('app.partes', here));
  const hash = createHash('sha256'), chunks = [];
  let at = 0;
  for (const [size, file] of recipe.parts) {
    let chunk;
    if (file) {
      const url = new URL(file, root);
      if (!existsSync(url)) throw new Error(`${file} não existe mais`);
      chunk = readFileSync(url);
      if (chunk.length !== size) throw new Error(`${file} mudou de tamanho`);
    } else chunk = own.subarray(at, at += size);
    hash.update(chunk);
    chunks.push(chunk);
  }
  if (hash.digest('hex') !== recipe.sha256) throw new Error('um arquivo de assets/ mudou depois que o APK foi gerado');
  return { name: recipe.file, bytes: Buffer.concat(chunks) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { name, bytes } = assemble();
    writeFileSync(new URL(name, HERE), bytes);
    console.log(`${name}: ${(bytes.length / 1e6).toFixed(1)} MB, conferido`);
  } catch (e) {
    // o jogo não pode deixar de ser publicado por causa do APK: a página avisa que o download está indisponível
    console.error(`APK NÃO PUBLICADO: ${e.message}. Gere um APK novo e rode: node tools/publicar_apk.mjs <arquivo.apk>`);
  }
}
