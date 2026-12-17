import { CanvasTexture, SRGBColorSpace, ClampToEdgeWrapping } from 'three';
import { RULES, CATEGORY_NAMES } from './DeliveryRules.js';

/**
 * Identidade visual de cada restaurante desenhada num único canvas (atlas de 1024 × 1024): uma textura por restaurante
 * serve à placa da fachada, ao logotipo (totem, quadros, copos), ao cardápio do balcão e aos adesivos da porta.
 *
 *  - SIGN  (0, 0, 1024, 256):   placa da fachada (logotipo, nome e frase);
 *  - LOGO  (0, 256, 512, 512):  selo redondo com o logotipo;
 *  - MENU  (512, 256, 512, 512): cardápio (pratos da categoria, com preço);
 *  - DOOR  (0, 768, 1024, 256): "ABERTO", horário e "DELIVERY" (adesivos do vidro e a plaquinha da vaga de retirada).
 *
 * Os logotipos são desenhos vetoriais simples (hambúrguer, pizza, panela, peixe...), nas cores da marca.
 */
export const ATLAS = Object.freeze({
  SIGN: [0, 0, 1024, 256], LOGO: [0, 256, 512, 512], MENU: [512, 256, 512, 512], DOOR: [0, 768, 1024, 256],
  OPEN: [0, 768, 512, 256], DELIVERY: [512, 768, 512, 256],
});

/** Fonte da placa por categoria (todas existem no Windows; no Android caem nas equivalentes). */
const FONTS = {
  hamburgueria: ['900', '"Arial Black", Impact, sans-serif', true],
  pizzaria: ['italic 700', 'Georgia, "Times New Roman", serif', false],
  tradicional: ['700', 'Georgia, "Times New Roman", serif', false],
  lanchonete: ['800', '"Trebuchet MS", "Segoe UI", sans-serif', false],
  mexicano: ['900', '"Arial Black", Impact, sans-serif', true],
  japones: ['300', '"Segoe UI Light", "Segoe UI", sans-serif', true],
  fastfood: ['italic 900', '"Arial Black", Impact, sans-serif', true],
  brasileira: ['700', 'Georgia, "Times New Roman", serif', true],
};

/** UV de um retângulo do atlas (canvas com y para baixo; textura com flipY). */
export function atlasUV(rect, size = 1024) {
  const [x, y, w, h] = rect;
  return [x / size, 1 - (y + h) / size, (x + w) / size, 1 - y / size];
}

export function restaurantAtlas(rest) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const g = canvas.getContext('2d');
  const [main, dark, accent] = rest.colors;
  drawSign(g, rest, main, dark, accent);
  drawBadge(g, rest, main, dark, accent);
  drawMenu(g, rest, main, dark, accent);
  drawDoor(g, rest, main, dark, accent);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------------------------------------ partes do atlas
function fitText(g, text, maxW, size, weight, family) {
  let s = size;
  do g.font = `${weight} ${s}px ${family}`; while (g.measureText(text).width > maxW && (s -= 4) > 18);
  return s;
}

function drawSign(g, rest, main, dark, accent) {
  const [x, y, w, h] = ATLAS.SIGN, [weight, family, upper] = FONTS[rest.cat] || FONTS.lanchonete;
  g.save();
  g.translate(x, y);
  // fundo: a cor escura da marca com uma faixa da cor principal (letreiro em caixa iluminada)
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, shade(dark, 18)), grad.addColorStop(1, dark);
  g.fillStyle = grad, g.fillRect(0, 0, w, h);
  g.fillStyle = main, g.fillRect(0, h - 26, w, 26);
  g.fillStyle = accent, g.fillRect(0, h - 32, w, 6);
  g.strokeStyle = accent, g.lineWidth = 6, g.strokeRect(5, 5, w - 10, h - 10);
  // logotipo à esquerda, num círculo
  g.save();
  g.translate(128, 112);
  g.fillStyle = main, g.beginPath(), g.arc(0, 0, 86, 0, Math.PI * 2), g.fill();
  g.strokeStyle = accent, g.lineWidth = 7, g.stroke();
  drawLogo(g, rest.logo, 62, '#ffffff', accent, dark);
  g.restore();
  // nome e frase
  const name = upper ? rest.name.toUpperCase() : rest.name;
  g.fillStyle = '#ffffff', g.textBaseline = 'middle', g.textAlign = 'left';
  const size = fitText(g, name, w - 270, 96, weight, family);
  g.shadowColor = 'rgba(0,0,0,.45)', g.shadowBlur = 8;
  g.fillText(name, 240, 96 + (96 - size) * 0.1);
  g.shadowBlur = 0;
  g.fillStyle = accent;
  fitText(g, rest.tagline, w - 280, 34, '600', '"Segoe UI", Arial, sans-serif');
  g.fillText(rest.tagline, 242, 178);
  g.restore();
}

function drawBadge(g, rest, main, dark, accent) {
  const [x, y, w] = ATLAS.LOGO, r = w / 2;
  g.save();
  g.translate(x + r, y + r);
  g.fillStyle = dark, g.fillRect(-r, -r, w, w);
  g.fillStyle = main, g.beginPath(), g.arc(0, 0, r - 14, 0, Math.PI * 2), g.fill();
  g.strokeStyle = accent, g.lineWidth = 14, g.stroke();
  g.strokeStyle = '#ffffff', g.lineWidth = 4, g.beginPath(), g.arc(0, 0, r - 40, 0, Math.PI * 2), g.stroke();
  g.save();
  g.translate(0, -30);
  drawLogo(g, rest.logo, 120, '#ffffff', accent, dark);
  g.restore();
  // nome curto embaixo do desenho
  const short = rest.name.replace(/^(Pizzaria|Churrascaria|Lanchonete|Pastelaria|Restaurante)\s+/i, '').toUpperCase();
  g.fillStyle = '#ffffff', g.textAlign = 'center', g.textBaseline = 'middle';
  const [weight, family] = FONTS[rest.cat] || FONTS.lanchonete;
  fitText(g, short, 330, 50, weight, family);
  g.fillText(short, 0, 150);
  g.restore();
}

function drawMenu(g, rest, main, dark, accent) {
  const [x, y, w, h] = ATLAS.MENU, cat = RULES.categories[rest.cat];
  const chalk = ['tradicional', 'pizzaria', 'brasileira', 'mexicano'].includes(rest.cat);
  g.save();
  g.translate(x, y);
  g.fillStyle = chalk ? '#1f2a24' : '#101218', g.fillRect(0, 0, w, h);
  if (chalk) {
    g.strokeStyle = '#7a5532', g.lineWidth = 18, g.strokeRect(9, 9, w - 18, h - 18);    // moldura de madeira da lousa
  } else {
    g.fillStyle = main, g.fillRect(0, 0, w, 74);                                        // painel digital
  }
  g.textAlign = 'center', g.textBaseline = 'middle';
  g.fillStyle = chalk ? '#f3efe2' : '#ffffff';
  g.font = `${chalk ? 'italic 700' : '900'} 44px ${chalk ? 'Georgia, serif' : '"Arial Black", sans-serif'}`;
  g.fillText('CARDÁPIO', w / 2, 42);
  const items = cat.menu.slice(0, 6).map(m => m[2]);
  if (rest.signature) items.splice(1, 0, rest.signature + ' ★');
  g.textAlign = 'left';
  items.slice(0, 7).forEach((text, i) => {
    const yy = 110 + i * 56, price = 18 + ((text.length * 7 + i * 13) % 60) + (i ? 0 : 0);
    g.fillStyle = chalk ? '#f3efe2' : '#e8ecf2';
    fitText(g, text, w - 170, 25, '600', '"Segoe UI", Arial, sans-serif');
    g.fillText(text, 30, yy);
    g.fillStyle = chalk ? '#f2c14e' : accent;
    g.font = '800 27px "Segoe UI", Arial, sans-serif';
    g.textAlign = 'right';
    g.fillText(`R$ ${price},90`, w - 26, yy);
    g.textAlign = 'left';
    g.strokeStyle = chalk ? 'rgba(243,239,226,.25)' : 'rgba(255,255,255,.12)', g.lineWidth = 2;
    g.beginPath(), g.moveTo(30, yy + 26), g.lineTo(w - 26, yy + 26), g.stroke();
  });
  g.restore();
}

function drawDoor(g, rest, main, dark, accent) {
  const [x, y, w, h] = ATLAS.DOOR;
  g.save();
  g.translate(x, y);
  g.clearRect(0, 0, w, h);
  // ABERTO + horário (adesivo do vidro)
  g.fillStyle = 'rgba(10,12,16,.92)', roundRect(g, 16, 16, 480, h - 32, 26), g.fill();
  g.strokeStyle = '#38d96b', g.lineWidth = 8, roundRect(g, 30, 30, 452, 110, 18), g.stroke();
  g.fillStyle = '#38d96b', g.textAlign = 'center', g.textBaseline = 'middle';
  g.font = '900 76px "Arial Black", sans-serif', g.fillText('ABERTO', 256, 88);
  g.fillStyle = '#ffffff', g.font = '600 36px "Segoe UI", Arial, sans-serif';
  g.fillText(rest.cat === 'fastfood' ? '24 horas · drive-thru' : 'Todos os dias · 11h às 23h', 256, 186);
  // DELIVERY (vaga de retirada e porta)
  g.fillStyle = main, roundRect(g, 528, 16, 480, h - 32, 26), g.fill();
  g.strokeStyle = accent, g.lineWidth = 8, roundRect(g, 540, 28, 456, h - 56, 20), g.stroke();
  g.save();
  g.translate(620, 128);
  drawBag(g, 52, '#ffffff', dark);
  g.restore();
  g.fillStyle = '#ffffff', g.textAlign = 'left';
  g.font = '900 58px "Arial Black", sans-serif', g.fillText('DELIVERY', 690, 104);
  g.font = '700 30px "Segoe UI", Arial, sans-serif', g.fillText('Retirada de pedidos', 694, 160);
  g.restore();
}

// ------------------------------------------------------------------------------------------------ desenhos
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y), g.arcTo(x + w, y, x + w, y + h, r), g.arcTo(x + w, y + h, x, y + h, r), g.arcTo(x, y + h, x, y, r), g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16), c = v => Math.max(0, Math.min(255, v + amount));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

function drawBag(g, s, fill, ink) {
  g.fillStyle = fill;
  roundRect(g, -s * 0.6, -s * 0.45, s * 1.2, s * 1.05, s * 0.12), g.fill();
  g.strokeStyle = fill, g.lineWidth = s * 0.12;
  g.beginPath(), g.arc(0, -s * 0.45, s * 0.32, Math.PI, 0), g.stroke();
  g.fillStyle = ink, g.fillRect(-s * 0.4, -s * 0.12, s * 0.8, s * 0.1);
}

/** Logotipo centrado em (0, 0), tamanho ~2s. */
export function drawLogo(g, kind, s, fill, accent, dark) {
  g.save();
  g.fillStyle = fill, g.strokeStyle = fill, g.lineCap = g.lineJoin = 'round';
  const circle = (x, y, r) => (g.beginPath(), g.arc(x, y, r, 0, Math.PI * 2), g.fill());
  switch (kind) {
    case 'burger': {
      g.beginPath(), g.ellipse(0, -s * 0.22, s * 0.8, s * 0.48, 0, Math.PI, 0), g.fill();             // pão de cima
      g.fillStyle = accent, g.fillRect(-s * 0.86, -s * 0.18, s * 1.72, s * 0.16);                       // queijo
      g.fillStyle = dark, roundRect(g, -s * 0.82, 0, s * 1.64, s * 0.24, s * 0.1), g.fill();            // carne
      g.fillStyle = fill, roundRect(g, -s * 0.78, s * 0.32, s * 1.56, s * 0.26, s * 0.12), g.fill();     // pão de baixo
      g.fillStyle = dark;
      for (const [x, y] of [[-0.35, -0.42], [0, -0.52], [0.35, -0.42], [-0.15, -0.3], [0.2, -0.3]]) circle(x * s, y * s, s * 0.04);
      break;
    }
    case 'pizza': {
      g.beginPath(), g.moveTo(0, s * 0.8), g.lineTo(-s * 0.72, -s * 0.5), g.quadraticCurveTo(0, -s * 0.9, s * 0.72, -s * 0.5), g.closePath(), g.fill();
      g.fillStyle = accent;
      for (const [x, y] of [[-0.25, -0.3], [0.22, -0.35], [0, 0.05], [-0.1, 0.38], [0.3, -0.05]]) circle(x * s, y * s, s * 0.11);
      g.strokeStyle = dark, g.lineWidth = s * 0.08, g.beginPath(), g.moveTo(-s * 0.72, -s * 0.5), g.quadraticCurveTo(0, -s * 0.9, s * 0.72, -s * 0.5), g.stroke();
      break;
    }
    case 'pot': {
      roundRect(g, -s * 0.75, -s * 0.2, s * 1.5, s * 0.85, s * 0.2), g.fill();
      g.fillRect(-s * 0.95, -s * 0.3, s * 1.9, s * 0.16);
      g.lineWidth = s * 0.1;
      for (const x of [-0.3, 0, 0.3]) g.beginPath(), g.moveTo(x * s, -s * 0.45), g.bezierCurveTo((x - 0.15) * s, -s * 0.6, (x + 0.15) * s, -s * 0.75, x * s, -s * 0.9), g.stroke();
      g.fillStyle = accent, g.fillRect(-s * 0.75, s * 0.1, s * 1.5, s * 0.12);
      break;
    }
    case 'sandwich': case 'cheese': case 'pastel': {
      if (kind === 'pastel') {
        g.beginPath(), g.moveTo(-s * 0.9, s * 0.3), g.quadraticCurveTo(0, -s * 1.2, s * 0.9, s * 0.3), g.closePath(), g.fill();
        g.strokeStyle = accent, g.lineWidth = s * 0.06;
        for (let k = -4; k <= 4; k++) g.beginPath(), g.moveTo(k * s * 0.19, s * 0.3), g.lineTo(k * s * 0.19, s * 0.15), g.stroke();
      } else if (kind === 'cheese') {
        for (const [x, y, r] of [[-0.42, 0.18, 0.34], [0.4, 0.2, 0.32], [0, -0.28, 0.38]]) circle(x * s, y * s, r * s);
        g.fillStyle = accent;
        for (const [x, y] of [[-0.45, 0.1], [0.32, 0.12], [0.05, -0.35]]) circle(x * s, y * s, s * 0.07);
      } else {
        g.beginPath(), g.moveTo(-s * 0.9, s * 0.1), g.lineTo(0, -s * 0.75), g.lineTo(s * 0.9, s * 0.1), g.closePath(), g.fill();
        g.fillStyle = accent, g.fillRect(-s * 0.82, s * 0.12, s * 1.64, s * 0.14);
        g.fillStyle = fill, g.fillRect(-s * 0.9, s * 0.3, s * 1.8, s * 0.3);
      }
      break;
    }
    case 'flag': {
      g.lineWidth = s * 0.1, g.beginPath(), g.moveTo(-s * 0.7, s * 0.9), g.lineTo(-s * 0.7, -s * 0.8), g.stroke();
      const cw = s * 0.28;
      for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
        g.fillStyle = (i + j) % 2 ? dark : fill;
        g.fillRect(-s * 0.65 + i * cw, -s * 0.8 + j * cw + Math.sin(i * 0.9) * s * 0.06, cw, cw);
      }
      break;
    }
    case 'sakura': case 'flower': {
      for (let k = 0; k < 5; k++) {
        g.save(), g.rotate(k * Math.PI * 2 / 5);
        g.beginPath(), g.ellipse(0, -s * 0.48, s * 0.3, s * 0.44, 0, 0, Math.PI * 2), g.fill();
        g.restore();
      }
      g.fillStyle = accent, circle(0, 0, s * 0.22);
      break;
    }
    case 'chili': {
      g.fillStyle = accent;
      g.beginPath(), g.moveTo(-s * 0.6, -s * 0.5), g.bezierCurveTo(-s * 0.2, -s * 0.7, s * 0.9, -s * 0.2, s * 0.6, s * 0.8);
      g.bezierCurveTo(s * 0.2, s * 0.2, -s * 0.5, -s * 0.1, -s * 0.6, -s * 0.5), g.fill();
      g.fillStyle = fill, g.lineWidth = s * 0.1, g.beginPath(), g.moveTo(-s * 0.6, -s * 0.5), g.lineTo(-s * 0.85, -s * 0.85), g.stroke();
      g.beginPath(), g.ellipse(-s * 0.55, -s * 0.52, s * 0.2, s * 0.1, -0.5, 0, Math.PI * 2), g.fill();
      break;
    }
    case 'taco': {
      g.beginPath(), g.arc(0, s * 0.25, s * 0.85, Math.PI, 0), g.closePath(), g.fill();
      g.fillStyle = accent;
      for (const x of [-0.5, -0.15, 0.2, 0.52]) circle(x * s, -s * 0.25, s * 0.17);
      g.fillStyle = dark, g.fillRect(-s * 0.85, s * 0.2, s * 1.7, s * 0.08);
      break;
    }
    case 'bull': {
      g.beginPath(), g.ellipse(0, s * 0.1, s * 0.5, s * 0.6, 0, 0, Math.PI * 2), g.fill();
      g.lineWidth = s * 0.16;
      g.beginPath(), g.moveTo(-s * 0.42, -s * 0.3), g.quadraticCurveTo(-s * 0.95, -s * 0.35, -s * 0.85, -s * 0.85), g.stroke();
      g.beginPath(), g.moveTo(s * 0.42, -s * 0.3), g.quadraticCurveTo(s * 0.95, -s * 0.35, s * 0.85, -s * 0.85), g.stroke();
      g.fillStyle = dark;
      circle(-s * 0.2, s * 0.05, s * 0.07), circle(s * 0.2, s * 0.05, s * 0.07);
      g.fillStyle = accent, g.beginPath(), g.ellipse(0, s * 0.48, s * 0.3, s * 0.16, 0, 0, Math.PI * 2), g.fill();
      break;
    }
    case 'fish': case 'koi': {
      g.beginPath(), g.ellipse(-s * 0.1, 0, s * 0.62, s * 0.36, 0, 0, Math.PI * 2), g.fill();
      g.beginPath(), g.moveTo(s * 0.45, 0), g.lineTo(s * 0.92, -s * 0.38), g.lineTo(s * 0.92, s * 0.38), g.closePath(), g.fill();
      g.fillStyle = kind === 'koi' ? accent : dark;
      if (kind === 'koi') for (const [x, y] of [[-0.3, -0.1], [0.05, 0.12], [0.2, -0.12]]) circle(x * s, y * s, s * 0.11);
      g.fillStyle = dark, circle(-s * 0.48, -s * 0.06, s * 0.06);
      break;
    }
    case 'sun': {
      circle(0, 0, s * 0.45);
      g.lineWidth = s * 0.1;
      for (let k = 0; k < 10; k++) {
        const a = k * Math.PI / 5;
        g.beginPath(), g.moveTo(Math.cos(a) * s * 0.58, Math.sin(a) * s * 0.58), g.lineTo(Math.cos(a) * s * 0.88, Math.sin(a) * s * 0.88), g.stroke();
      }
      g.fillStyle = accent, g.beginPath(), g.arc(0, s * 0.05, s * 0.25, 0, Math.PI), g.fill();
      break;
    }
    case 'wave': {
      g.lineWidth = s * 0.16;
      for (const y of [-0.3, 0.1, 0.5]) {
        g.beginPath();
        for (let k = 0; k <= 20; k++) { const x = -0.9 + k * 0.09; g.lineTo(x * s, (y + Math.sin(k * 0.95) * 0.12) * s); }
        g.stroke();
      }
      g.fillStyle = accent, circle(s * 0.55, -s * 0.7, s * 0.16);
      break;
    }
    case 'coconut': {
      g.lineWidth = s * 0.1, g.beginPath(), g.moveTo(0, s * 0.9), g.quadraticCurveTo(s * 0.15, 0, -s * 0.05, -s * 0.3), g.stroke();
      for (const a of [-2.6, -2.0, -1.2, -0.5, 0.1]) {
        g.beginPath(), g.ellipse(Math.cos(a) * s * 0.42, -s * 0.35 + Math.sin(a) * s * 0.3, s * 0.48, s * 0.12, a, 0, Math.PI * 2), g.fill();
      }
      g.fillStyle = accent, circle(-s * 0.12, -s * 0.18, s * 0.13), circle(s * 0.12, -s * 0.15, s * 0.13);
      break;
    }
    case 'flame': {
      g.fillStyle = accent;
      g.beginPath(), g.moveTo(0, -s * 0.95), g.bezierCurveTo(s * 0.7, -s * 0.2, s * 0.6, s * 0.75, 0, s * 0.75), g.bezierCurveTo(-s * 0.6, s * 0.75, -s * 0.7, -s * 0.1, 0, -s * 0.95), g.fill();
      g.fillStyle = fill;
      g.beginPath(), g.moveTo(0, -s * 0.3), g.bezierCurveTo(s * 0.35, s * 0.1, s * 0.3, s * 0.6, 0, s * 0.6), g.bezierCurveTo(-s * 0.3, s * 0.6, -s * 0.35, s * 0.1, 0, -s * 0.3), g.fill();
      break;
    }
    case 'bolt': {
      g.beginPath(), g.moveTo(s * 0.2, -s * 0.95), g.lineTo(-s * 0.5, s * 0.1), g.lineTo(-s * 0.02, s * 0.1), g.lineTo(-s * 0.25, s * 0.95);
      g.lineTo(s * 0.55, -s * 0.15), g.lineTo(s * 0.05, -s * 0.15), g.closePath(), g.fill();
      break;
    }
    case 'anchor': {
      g.lineWidth = s * 0.13;
      g.beginPath(), g.arc(0, -s * 0.68, s * 0.16, 0, Math.PI * 2), g.stroke();
      g.beginPath(), g.moveTo(0, -s * 0.5), g.lineTo(0, s * 0.75), g.stroke();
      g.beginPath(), g.moveTo(-s * 0.4, -s * 0.25), g.lineTo(s * 0.4, -s * 0.25), g.stroke();
      g.beginPath(), g.arc(0, s * 0.15, s * 0.62, 0.15 * Math.PI, 0.85 * Math.PI), g.stroke();
      break;
    }
    case 'leaf': {
      g.beginPath(), g.moveTo(-s * 0.7, s * 0.7), g.bezierCurveTo(-s * 0.8, -s * 0.4, s * 0.2, -s * 0.9, s * 0.8, -s * 0.8);
      g.bezierCurveTo(s * 0.7, -s * 0.1, s * 0.3, s * 0.7, -s * 0.7, s * 0.7), g.fill();
      g.strokeStyle = accent, g.lineWidth = s * 0.07, g.beginPath(), g.moveTo(-s * 0.7, s * 0.7), g.quadraticCurveTo(0, 0, s * 0.6, -s * 0.6), g.stroke();
      break;
    }
    case 'cherry': {
      g.lineWidth = s * 0.07, g.beginPath(), g.moveTo(-s * 0.3, s * 0.2), g.quadraticCurveTo(0, -s * 0.6, s * 0.35, -s * 0.85), g.stroke();
      g.beginPath(), g.moveTo(s * 0.35, s * 0.3), g.quadraticCurveTo(s * 0.4, -s * 0.3, s * 0.35, -s * 0.85), g.stroke();
      g.fillStyle = accent, circle(-s * 0.32, s * 0.38, s * 0.32), circle(s * 0.36, s * 0.48, s * 0.32);
      g.fillStyle = fill, circle(-s * 0.42, s * 0.28, s * 0.07), circle(s * 0.26, s * 0.38, s * 0.07);
      break;
    }
    default: circle(0, 0, s * 0.6);
  }
  g.restore();
}

/** Nome da categoria em maiúsculas (selo nos painéis). */
export const categoryLabel = cat => (CATEGORY_NAMES[cat] || cat).toUpperCase();

/** Ícone pequeno (minimapa e mapa do GPS): círculo da cor da marca com o logotipo. */
export function drawMapIcon(g, rest, x, y, r, locked = false) {
  const [main, dark, accent] = rest.colors;
  g.save();
  g.translate(x, y);
  g.fillStyle = locked ? '#5b6170' : main, g.strokeStyle = '#ffffff', g.lineWidth = Math.max(1.5, r * 0.16);
  g.beginPath(), g.arc(0, 0, r, 0, Math.PI * 2), g.fill(), g.stroke();
  drawLogo(g, rest.logo, r * 0.62, '#ffffff', locked ? '#cfd3dc' : accent, dark);
  g.restore();
}
