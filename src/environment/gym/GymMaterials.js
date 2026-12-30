import { Color, DoubleSide, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { canvasTexture, noise } from '../club/ClubGeometry.js';
import { mulberry32 } from '../club/ClubLayout.js';

/** Cores da marca Ferro & Giz: ferro escuro, giz e o amarelo de placa do jogo. */
export const BRAND = { ferro: '#1b1e20', ferro2: '#2a2e31', giz: '#f1eee6', placa: '#ffc400', brasa: '#e2502c' };
export const FONT = '"BR Drift","Bahnschrift","Arial Narrow",sans-serif';

/** Marca escrita: FERRO & GIZ, com o "&" em amarelo. */
export function drawBrand(g, x, y, size, { align = 'center', giz = BRAND.giz, placa = BRAND.placa, sub = null } = {}) {
  g.save();
  g.font = `800 ${size}px ${FONT}`;
  g.textBaseline = 'middle', g.textAlign = 'left';
  const parts = [['FERRO', giz], [' & ', placa], ['GIZ', giz]], total = parts.reduce((s, [t]) => s + g.measureText(t).width, 0);
  let cx = align === 'center' ? x - total / 2 : x;
  for (const [t, c] of parts) g.fillStyle = c, g.fillText(t, cx, y), cx += g.measureText(t).width;
  if (sub) {
    g.font = `600 ${size * 0.26}px ${FONT}`, g.fillStyle = giz, g.globalAlpha = 0.8;
    g.textAlign = align === 'center' ? 'center' : 'left';
    g.fillText(sub, x, y + size * 0.72);
  }
  g.restore();
  return total;
}

/** Texturas e materiais do interior (criados com ele, soltos com ele), uma textura por etapa. */
export function* gymMaterials() {
  const std = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.6, ...extra });
  const led = (color, scale) => new MeshBasicMaterial({ color: new Color(color).multiplyScalar(scale) });
  const rand = mulberry32(11);
  // piso emborrachado: preto com grânulos cinza e amarelos, em placas de 1 m
  yield 'academia: texturas';
  const rubber = canvasTexture(512, 512, (g, w, h) => {
    noise(g, w, h, '#3a3e41', 9000, 0.05, 1);
    for (let i = 0; i < 2600; i++) {
      const c = rand();
      g.fillStyle = c < 0.7 ? `rgba(150,156,160,${0.25 + rand() * 0.4})` : c < 0.86 ? 'rgba(214,166,20,.55)' : 'rgba(10,11,12,.8)';
      g.fillRect(rand() * w, rand() * h, 1 + rand() * 2.4, 1 + rand() * 2);
    }
    g.strokeStyle = 'rgba(0,0,0,.55)', g.lineWidth = 3, g.strokeRect(0, 0, w, h);
  });
  yield 'academia: texturas';
  const concrete = canvasTexture(512, 512, (g, w, h) => {
    noise(g, w, h, '#8d8f8e', 14000, 0.035, 2);
    for (let i = 0; i < 60; i++) {
      const x = rand() * w, y = rand() * h, r = 30 + rand() * 90, d = g.createRadialGradient(x, y, 0, x, y, r);
      const s = rand() < 0.5 ? '40,42,44' : '190,190,186';
      d.addColorStop(0, `rgba(${s},.10)`), d.addColorStop(1, `rgba(${s},0)`);
      g.fillStyle = d, g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    g.strokeStyle = 'rgba(40,42,44,.55)', g.lineWidth = 2, g.strokeRect(0, 0, w, h);
  });
  yield 'academia: texturas';
  const brick = canvasTexture(512, 512, (g, w, h) => {               // tijolo pintado de grafite
    noise(g, w, h, '#2a2e31', 6000, 0.05, 2);
    for (let r = 0; r < 16; r++) for (let c = -1; c < 8; c++) {
      const v = 58 + rand() * 18;
      g.fillStyle = `rgb(${v},${v + 3},${v + 5})`;
      g.fillRect(c * 64 + (r % 2) * 32 + 2, r * 32 + 2, 60, 28);
      g.fillStyle = 'rgba(255,255,255,.05)', g.fillRect(c * 64 + (r % 2) * 32 + 2, r * 32 + 2, 60, 2);
    }
  });
  yield 'academia: texturas';
  const wood = canvasTexture(512, 512, (g, w, h) => {
    for (let k = 0; k < 8; k++) {
      const v = 0.86 + rand() * 0.2;
      g.fillStyle = `rgb(${150 * v},${104 * v},${64 * v})`, g.fillRect(k * 64, 0, 64, h);
      for (let i = 0; i < 26; i++) g.fillStyle = `rgba(60,34,14,${0.05 + rand() * 0.12})`, g.fillRect(k * 64 + rand() * 60, 0, 1 + rand() * 1.5, h);
      g.fillStyle = 'rgba(20,10,4,.6)', g.fillRect(k * 64, 0, 2, h);
      g.fillRect(k * 64, rand() * h, 64, 2);
    }
  });
  yield 'academia: texturas';
  const tile = canvasTexture(256, 256, (g, w, h) => {
    noise(g, w, h, '#d6d7d3', 2500, 0.04, 1);
    g.strokeStyle = '#8f9390', g.lineWidth = 2;
    for (let k = 0; k <= 4; k++) g.beginPath(), g.moveTo(0, k * 64), g.lineTo(w, k * 64), g.moveTo(k * 64, 0), g.lineTo(k * 64, h), g.stroke();
  });
  yield 'academia: texturas';
  const leather = canvasTexture(128, 128, (g, w, h) => noise(g, w, h, '#ffffff', 5000, 0.06, 1));
  yield 'academia: texturas';
  const ao = canvasTexture(128, 128, (g, w, h) => {                  // sombra de contato sob os aparelhos
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = Math.max(0, Math.abs(x / (w - 1) * 2 - 1) - 0.62) / 0.38, dy = Math.max(0, Math.abs(y / (h - 1) * 2 - 1) - 0.62) / 0.38;
      const a = Math.max(0, 1 - Math.hypot(dx, dy));
      img.data[(y * w + x) * 4 + 3] = 150 * a * a * (3 - 2 * a);
    }
    g.putImageData(img, 0, 0);
  }, { wrap: false, anisotropy: 2 });
  yield 'academia: texturas';
  const stack = canvasTexture(64, 256, (g, w, h) => {                // pilha de pesos: placas numeradas
    for (let i = 0; i < 16; i++) {
      const y = i * 16;
      g.fillStyle = '#3a3f42', g.fillRect(0, y, w, 15), g.fillStyle = '#5d6467', g.fillRect(0, y, w, 2), g.fillStyle = '#101213', g.fillRect(0, y + 14, w, 2);
      g.fillStyle = '#e9e6dd', g.font = 'bold 10px Arial', g.textAlign = 'center', g.fillText(String((i + 1) * 5), w / 2, y + 11);
      g.fillStyle = '#ffc400', g.fillRect(8, y + 5, 5, 5);
    }
  });
  yield 'academia: texturas';
  // espelho das pias: o vestiário do outro lado, desenhado (um espelho de verdade ali custaria outra cena inteira)
  const wash = canvasTexture(512, 192, (g, w, h) => {
    g.filter = 'blur(2px)';
    g.fillStyle = '#c3c8c8', g.fillRect(0, 0, w, h), g.fillStyle = '#e2e5e4', g.fillRect(0, 0, w, h * 0.12);
    g.fillStyle = '#aab0b0';
    for (let x = 0; x < w; x += 40) g.fillRect(x, h * 0.12, 1.5, h);
    for (let y = h * 0.12; y < h; y += 40) g.fillRect(0, y, w, 1.5);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) g.fillStyle = (i + j) % 4 ? '#59636a' : '#cfa01c', g.fillRect(70 + i * 46, h * (0.42 + j * 0.3), 43, h * 0.28);
    g.filter = 'none';
    const s = g.createLinearGradient(0, 0, w, h);
    s.addColorStop(0.2, 'rgba(255,255,255,0)'), s.addColorStop(0.3, 'rgba(255,255,255,.22)'), s.addColorStop(0.42, 'rgba(255,255,255,0)');
    g.fillStyle = s, g.fillRect(0, 0, w, h);
  }, { wrap: false });
  yield 'academia: texturas';
  return {
    washMirror: new MeshBasicMaterial({ map: wash, color: 0xc8cccc }),
    rubber: std(0xffffff, { map: rubber, roughness: 0.94, metalness: 0 }),
    concrete: std(0xffffff, { map: concrete, roughness: 0.34, metalness: 0.05, envMapIntensity: 0.7 }),
    brick: std(0xffffff, { map: brick, roughness: 0.88 }),
    wood: std(0xffffff, { map: wood, roughness: 0.55 }),
    tile: std(0xffffff, { map: tile, roughness: 0.25 }),
    plaster: std(0xb9bab4, { roughness: 0.92 }),
    dark: std(0x1b1e20, { roughness: 0.9 }),
    ceiling: std(0x4b5054, { roughness: 0.96 }),
    frame: std(0x3c4347, { roughness: 0.42, metalness: 0.55 }),            // aço pintado
    yellow: std(0xffc400, { roughness: 0.4, metalness: 0.15 }),
    chrome: std(0xe0e4e8, { roughness: 0.18, metalness: 1, envMapIntensity: 1.25 }),
    steel: std(0x8c9398, { roughness: 0.38, metalness: 0.9 }),
    pad: std(0x2a2d30, { map: leather, roughness: 0.5 }),
    plastic: std(0x24282a, { roughness: 0.35, metalness: 0.1 }),
    grey: std(0x5b6266, { roughness: 0.6, metalness: 0.2 }),
    matBlue: std(0x2f3a40, { roughness: 0.9 }),
    sofa: std(0x5b5f58, { map: leather, roughness: 0.82 }),
    white: std(0xeceae3, { roughness: 0.35 }),
    porcelain: std(0xf4f4f1, { roughness: 0.12 }),
    leaf: std(0x3d6b35, { roughness: 0.75, side: DoubleSide }),
    soil: std(0x2a1f16, { roughness: 1 }),
    belt: std(0x1c1f21, { roughness: 0.8 }),
    stack: std(0xffffff, { map: stack, roughness: 0.5, metalness: 0.4 }),
    glass: std(0xbfd4d8, { roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
    mirror: std(0xcfd8dc, { roughness: 0.04, metalness: 1, envMapIntensity: 1.15 }),
    moving: std(0xffffff, { vertexColors: true, roughness: 0.38, metalness: 0.6 }),   // peças móveis: a cor vem dos vértices
    ao: new MeshBasicMaterial({ color: 0x000000, map: ao, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    ledWhite: led(0xf5f3ea, 1.7), ledYellow: led(0xffc400, 1.5), ledScreen: led(0x9fd6ff, 0.9),
  };
}
