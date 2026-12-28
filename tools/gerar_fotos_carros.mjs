/**
 * Fotos dos carros e das motos para as telas (concessionária, loja de motos, garagem, escolha inicial): assets/ui/cars/<id>.webp (lataria branca,
 * fundo transparente e sombra no chão) e <id>-tinta.webp (máscara de onde há tinta, para a tela aplicar a cor por cima).
 *
 *   node tools/gerar_fotos_carros.mjs http://localhost:9333 "http://localhost:8080/index.html?debug"
 *
 * Precisa do servidor do jogo no ar, de um Chrome aberto com --remote-debugging-port e do playwright-core instalado
 * (NODE_PATH ou na pasta). Rode de novo quando entrar um carro novo ou um modelo mudar.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';

const [, , cdp = 'http://localhost:9333', url = 'http://localhost:8080/index.html?debug', only] = process.argv;
const { chromium } = createRequire(process.env.PLAYWRIGHT_DIR ? process.env.PLAYWRIGHT_DIR + '/' : import.meta.url)('playwright-core');
const out = new URL('../assets/ui/cars/', import.meta.url);
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.connectOverCDP(cdp), context = browser.contexts()[0], page = await context.newPage();
await page.setViewportSize({ width: 1280, height: 720 });
await page.goto(url);
await page.waitForFunction(() => window.__game?.vehicle && window.__game.iface?.screen, null, { timeout: 120000 });
const ids = only ? only.split(',') : ['chevette', 'saveiro', 'mustang', 'civic', 'porsche', 'mustang_rtr', 'golf_gti', 'gol_g5', 'astra', 'escort_xr3', 'civic_type_r', 'actros',
  'scooter_50', 'scooter_retro', 'seventy_two', 'fat_boy', 'yzf_r1'];
for (const id of ids) {
  const [photo, mask] = await page.evaluate(async id => {
    const g = window.__game, show = g.showroom, moto = ['scooter_50', 'scooter_retro', 'seventy_two', 'fat_boy', 'yzf_r1'].includes(id), W = 1280, H = 720, w = 720, h = 405;
    await g.selectVehicle(id);
    show.show(g.vehicle);
    g.player.character.root.visible = !moto;
    for (const o of show.scene.children) if (o.isMesh && o !== show.shadow) o.visible = false;   // sem chão nem placas
    const cam = show.camera, scale = show.carScale, bg = show.scene.background, fog = show.scene.fog;
    show.scene.fog = null, show.shadow.scale.set((moto ? 0.2 : 0.42) * Math.min(1.5, scale), (moto ? 0.45 : 0.92) * scale, 1);
    const shot = (paint, back) => {
      g.vehicle.setColor(paint), g.vehicle.setNeon(false), bg.set(back);
      const r = (id === 'actros' ? 7.4 : moto ? 3 : 5.7) * scale, a = moto ? 1.05 : 0.72;
      cam.clearViewOffset();
      cam.position.set(Math.sin(a) * r, moto ? 1.05 : 1.5 + 0.05 * r, Math.cos(a) * r), cam.lookAt(0, (id === 'actros' ? 1.0 : 0.56) * scale, 0);
      g.vehicle.root.updateMatrixWorld(true);
      show.render(g.renderer.renderer);
      const c = document.createElement('canvas');
      c.width = w, c.height = h;
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high', x.drawImage(g.renderer.renderer.domElement, 0, 0, w, h);
      return x.getImageData(0, 0, w, h);
    };
    const white = shot('#f2f2f0', 0x000000).data, onWhite = shot('#f2f2f0', 0xffffff), dark = shot('#101010', 0x000000).data;
    const full = onWhite.data[0];                    // o branco do fundo depois do mapeamento de tons
    const photo = new ImageData(w, h), mask = new ImageData(w, h);
    for (let i = 0; i < photo.data.length; i += 4) {
      const a = Math.max(0, Math.min(1, 1 - (onWhite.data[i + 1] - white[i + 1]) / full));
      for (let k = 0; k < 3; k++) photo.data[i + k] = a > 0.01 ? Math.min(255, white[i + k] / a) : 0;
      photo.data[i + 3] = a * 255;
      const diff = Math.max(0, white[i + 1] - dark[i + 1]) / Math.max(24, white[i + 1]);
      mask.data[i] = mask.data[i + 1] = mask.data[i + 2] = 255, mask.data[i + 3] = Math.min(1, diff * 1.5) * a * 255;
    }
    const url = d => { const c = document.createElement('canvas'); c.width = w, c.height = h, c.getContext('2d').putImageData(d, 0, 0); return c.toDataURL('image/webp', 0.86); };
    show.scene.fog = fog, bg.set(0x0f1213);
    return [url(photo), url(mask)];
  }, id);
  for (const [name, data] of [[id, photo], [id + '-tinta', mask]]) fs.writeFileSync(new URL(name + '.webp', out), Buffer.from(data.split(',')[1], 'base64'));
  console.log(id);
}
await page.close();
process.exit(0);
