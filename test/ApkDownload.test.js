import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assemble } from '../baixar/montar.mjs';

test('APK da página /baixar: remonta idêntico com os arquivos atuais do jogo e a página fala da mesma versão', () => {
  const recipe = JSON.parse(readFileSync(new URL('../baixar/app.json', import.meta.url), 'utf8'));
  const { name, bytes } = assemble();          // falhou aqui? um modelo ou música do APK mudou: gere outro e rode tools/publicar_apk.mjs
  assert.equal(bytes.length, recipe.size);
  assert.equal(name, `BRDrift-${recipe.version}.apk`);
  const page = readFileSync(new URL('../baixar.html', import.meta.url), 'utf8');
  assert.ok(page.includes(`href="baixar/${name}"`));
  assert.ok(page.includes(recipe.sha256));
});
