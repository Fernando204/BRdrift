/**
 * Fotos dos aviões para os painéis: assets/ui/aircraft/<id>.webp, tiradas no estúdio da loja com fundo transparente.
 *
 *   node tools/gerar_fotos_avioes.mjs "http://localhost:8080/index.html?debug"
 *
 * Precisa do servidor do jogo no ar, do Chrome e do playwright-core instalado (na pasta ou em PLAYWRIGHT_DIR). Rode de novo
 * quando entrar um avião novo ou um modelo mudar.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';

const [, , url = 'http://localhost:8080/index.html?debug'] = process.argv;
const { chromium } = createRequire(process.env.PLAYWRIGHT_DIR ? process.env.PLAYWRIGHT_DIR + '/' : import.meta.url)('playwright-core');
const catalog = JSON.parse(fs.readFileSync(new URL('../server/src/main/resources/aviation.json', import.meta.url)));
const out = new URL('../assets/ui/aircraft/', import.meta.url);
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: false });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(url);
  await page.waitForFunction(() => window.__game?.vehicleReady && !window.__game.loadingMap, null, { polling: 300, timeout: 120000 });
  for (const { id, colors } of catalog.aircraft) {
    const data = await page.evaluate(([id, color]) => window.__game.aviation.photo(id, color), [id, colors[0]]);
    const bytes = Buffer.from(data.split(',')[1], 'base64');
    fs.writeFileSync(new URL(id + '.webp', out), bytes);
    console.log(id, Math.round(bytes.length / 1024) + ' KB');
  }
} finally {
  await browser.close();
}
