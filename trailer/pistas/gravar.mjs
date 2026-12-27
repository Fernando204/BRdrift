/**
 * Grava as cenas: node gravar.mjs <endereço do jogo> <previa|final> <pista ...>
 * Precisa do playwright-core (PLAYWRIGHT aponta para o módulo) e de um servidor que sirva o jogo e aceite POST em /__f.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { CENAS, CAMERAS } from './cenas.mjs';
import { ring } from '../../src/environment/maps/highway/DriftLayout.js';
const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright-core');

const [url, mode, ...ids] = process.argv.slice(2), final = mode === 'final';
const CAR = 3.5, AIR = 5.2, FPS = 30, t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...a);
const rc = Array.from({ length: 721 }, (_, k) => ring.rc(k / 720 * Math.PI * 2));
for (const id of ids) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: false, args: ['--mute-audio', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
  try {
    const page = await browser.newPage({ viewport: final ? { width: 1920, height: 1080 } : { width: 640, height: 360 } }), scene = CENAS[id];
    page.on('pageerror', e => log(id, 'ERRO', e.message.slice(0, 200)));
    page.on('crash', () => log(id, 'ABA CAIU'));
    await page.goto(url + '/?debug');
    await page.waitForFunction(() => window.__game?.vehicleReady && !window.__game.loadingMap, null, { timeout: 240000, polling: 300 });
    await page.evaluate(t => { window.__ringRc = phi => t[Math.round(phi / (Math.PI * 2) * 720)]; }, rc);
    await page.addScriptTag({ content: readFileSync(new URL('./estudio.js', import.meta.url), 'utf8') });
    log(id, JSON.stringify(await page.evaluate(([s, q]) => estudio.setup(s, q), [scene, final ? 'high' : 'medium'])));
    const film = async (name, shot) => {
      await page.evaluate(o => estudio.begin(o), shot);
      const n = Math.round(shot.seconds * FPS);
      if (final) for (let i = 0; i < n; i += 15) await page.evaluate(([d, a, c]) => estudio.record(d, a, c), [`${id}/${name}`, i, Math.min(15, n - i)]);
      else await page.evaluate(async ([d, n]) => { for (let i = 0; i < n; i++) { estudio.step(); if ([0.15, 0.5, 0.85].some(f => Math.round(f * n) === i)) await estudio.grab(`previa/${d}_${i > n * 0.6 ? 2 : i > n * 0.3 ? 1 : 0}.jpg`, 0.85); } }, [`${id}_${name}`, n]);
    };
    for (const [c, car] of scene.cars.entries()) {
      const missing = await page.evaluate(o => estudio.car(o), car);
      if (missing.length) log(id, 'peças que não existem:', missing.join());
      if (!c) await film('aerea', { cam: 'aerea', at: scene.air ?? scene.at[0], seconds: AIR });
      for (const [k, cam] of CAMERAS[c].entries()) await film(`${car.id}_${k}`, { cam, at: scene.at[c * 3 + k], seconds: CAR, side: k === 2 ? -1 : 1, lead: cam === 'fixa' ? 0.7 : 0.55 });
      log(id, car.id, 'ok');
    }
  } catch (e) { log(id, 'FALHOU', e.message.slice(0, 400)); process.exitCode = 1; }
  await browser.close();
}
