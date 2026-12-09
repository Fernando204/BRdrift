import { canvasTexture, noise } from '../club/ClubGeometry.js';

/**
 * Texturas do edifício-garagem, desenhadas em canvas (nada para baixar): concreto do piso, das paredes e do teto,
 * faixas zebradas, marcas de pneu, grafites, placas dos andares, setas, o letreiro VERTICAL PARK e o placar.
 * As texturas de superfície usam UV em metros (repeat 1 = a cada `size` metros, ver ParkingStructure).
 */

/** Concreto polido do piso (4 m): manchas de óleo, juntas de dilatação e o desgaste no meio da faixa. */
export function floorConcrete() {
  return canvasTexture(512, 512, (g, w, h) => {
    noise(g, w, h, '#8d8f90', 9000, 0.07, 2);
    for (let i = 0; i < 26; i++) {                     // manchas claras e escuras grandes (concreto)
      const x = Math.random() * w, y = Math.random() * h, r = 30 + Math.random() * 90;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = Math.random() < 0.6;
      grad.addColorStop(0, dark ? 'rgba(40,40,42,.10)' : 'rgba(255,255,255,.07)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad, g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 5; i++) {                      // óleo
      const x = Math.random() * w, y = Math.random() * h, r = 8 + Math.random() * 20;
      g.fillStyle = 'rgba(25,22,20,.28)';
      g.beginPath(), g.ellipse(x, y, r, r * 0.6, Math.random() * 3, 0, 7), g.fill();
    }
    g.strokeStyle = 'rgba(40,40,40,.5)', g.lineWidth = 2;   // juntas a cada 4 m (a textura cobre 4 m)
    g.beginPath(), g.moveTo(0, 1), g.lineTo(w, 1), g.moveTo(1, 0), g.lineTo(1, h), g.stroke();
  });
}

/** Concreto aparente das paredes, pilares e vigas (4 m): marcas das fôrmas e os furos dos tirantes. */
export function wallConcrete() {
  return canvasTexture(512, 512, (g, w, h) => {
    noise(g, w, h, '#a4a29d', 8000, 0.08, 2);
    for (let i = 0; i < 18; i++) {
      const x = Math.random() * w, y = Math.random() * h, r = 40 + Math.random() * 120;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, Math.random() < 0.5 ? 'rgba(60,58,55,.10)' : 'rgba(255,255,250,.06)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad, g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.strokeStyle = 'rgba(60,60,58,.35)', g.lineWidth = 2;
    for (let k = 0; k <= 4; k++) g.beginPath(), g.moveTo(0, k * h / 4), g.lineTo(w, k * h / 4), g.stroke();
    for (let k = 0; k <= 2; k++) g.beginPath(), g.moveTo(k * w / 2, 0), g.lineTo(k * w / 2, h), g.stroke();
    g.fillStyle = 'rgba(40,40,40,.45)';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) g.beginPath(), g.arc(w / 8 + i * w / 4, h / 8 + j * h / 4, 3, 0, 7), g.fill();
    for (let i = 0; i < 7; i++) {                       // escorridos de umidade
      const x = Math.random() * w, len = 60 + Math.random() * 200;
      const grad = g.createLinearGradient(0, 0, 0, len);
      grad.addColorStop(0, 'rgba(50,48,45,.18)'), grad.addColorStop(1, 'rgba(50,48,45,0)');
      g.fillStyle = grad, g.fillRect(x, 0, 3 + Math.random() * 6, len);
    }
  });
}

/** Teto (parte de baixo das lajes): concreto mais escuro com as linhas das fôrmas. */
export function ceilingConcrete() {
  return canvasTexture(256, 256, (g, w, h) => {
    noise(g, w, h, '#6e6e6c', 3000, 0.08, 2);
    g.strokeStyle = 'rgba(30,30,30,.35)', g.lineWidth = 2;
    for (let k = 0; k <= 4; k++) g.beginPath(), g.moveTo(0, k * h / 4), g.lineTo(w, k * h / 4), g.stroke();
  });
}

/** Faixa zebrada amarela e preta (bases de pilares, bordas das rampas, batentes). */
export function hazard() {
  return canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#16161a', g.fillRect(0, 0, w, h);
    g.fillStyle = '#f2c018';
    for (let k = -2; k < 4; k++) {
      g.beginPath(), g.moveTo(k * 64, h), g.lineTo(k * 64 + 32, h), g.lineTo(k * 64 + 32 + h, 0), g.lineTo(k * 64 + h, 0), g.fill();
    }
  });
}

/** Marcas de pneu (decalque escuro, transparente), em faixas curvas como as de uma curva de drift. */
export function tireMarks() {
  return canvasTexture(512, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let n = 0; n < 9; n++) {
      const cx = w / 2 + (Math.random() - 0.5) * 120, cy = h * 1.05, r = h * (0.45 + Math.random() * 0.45);
      const a0 = Math.PI * (1.1 + Math.random() * 0.2), a1 = Math.PI * (1.7 + Math.random() * 0.2);
      for (const off of [0, 16]) {
        g.strokeStyle = `rgba(12,12,12,${0.18 + Math.random() * 0.25})`;
        g.lineWidth = 9 + Math.random() * 5;
        g.beginPath(), g.arc(cx, cy, r + off, a0, a1), g.stroke();
      }
    }
  }, { wrap: false });
}

/** Pintura de piso (fundo transparente): linhas das vagas, setas e números. */
export function floorPaint(draw, width = 256, height = 256) {
  return canvasTexture(width, height, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    draw(g, w, h);
  }, { wrap: false });
}

export const arrowPaint = () => floorPaint((g, w, h) => {
  g.fillStyle = 'rgba(245,245,240,.92)';
  g.beginPath();
  g.moveTo(w * 0.5, h * 0.05), g.lineTo(w * 0.86, h * 0.45), g.lineTo(w * 0.62, h * 0.45), g.lineTo(w * 0.62, h * 0.95);
  g.lineTo(w * 0.38, h * 0.95), g.lineTo(w * 0.38, h * 0.45), g.lineTo(w * 0.14, h * 0.45), g.closePath(), g.fill();
});

export const bayPaint = () => floorPaint((g, w, h) => {
  g.fillStyle = 'rgba(240,240,236,.9)';
  g.fillRect(0, 0, 10, h), g.fillRect(w - 10, 0, 10, h);
}, 128, 256);

export const textPaint = (text, color = 'rgba(245,245,240,.92)', size = 150) => floorPaint((g, w, h) => {
  g.fillStyle = color, g.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
  g.textAlign = 'center', g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2);
}, 512, 256);

/** Placa de andar (luminosa): número grande, nome do andar e seta. */
export function levelSign(code, name, accent) {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#111317', g.fillRect(0, 0, w, h);
    g.fillStyle = accent, g.fillRect(0, 0, w, 26), g.fillRect(0, h - 10, w, 10);
    g.fillStyle = '#ffffff', g.textAlign = 'center', g.textBaseline = 'middle';
    g.font = '900 120px "Arial Black", Arial, sans-serif';
    g.fillText(code, w / 2, h * 0.47);
    g.font = 'bold 30px Arial, sans-serif';
    g.fillStyle = accent;
    g.fillText(name, w / 2, h * 0.8);
  }, { wrap: false });
}

/** Placa de direção pendurada: texto e seta. */
export function directionSign(text, arrow, color = '#2bd96b') {
  return canvasTexture(512, 128, (g, w, h) => {
    g.fillStyle = '#0f1114', g.fillRect(0, 0, w, h);
    g.strokeStyle = color, g.lineWidth = 6, g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#ffffff', g.font = 'bold 56px Arial, sans-serif', g.textBaseline = 'middle', g.textAlign = 'left';
    g.fillText(text, 30, h / 2 + 2);
    g.fillStyle = color, g.font = '900 72px Arial, sans-serif', g.textAlign = 'right';
    g.fillText(arrow, w - 26, h / 2 + 4);
  }, { wrap: false });
}

const SPRAY = ['#ff2e88', '#19e3ff', '#ffd400', '#7cff3a', '#ff6a00', '#a64dff', '#ffffff', '#ff3030'];
/**
 * Grafite (fundo transparente): letras gordas com contorno, sombra, brilhos e escorridos; às vezes pichações
 * (assinaturas finas) em volta. Cada um sai diferente.
 */
export function graffiti(word, seed = 1) {
  let s = seed >>> 0;
  const rand = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const pick = list => list[Math.floor(rand() * list.length)];
  return canvasTexture(1024, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const fill = pick(SPRAY), line = pick(SPRAY.filter(c => c !== fill)), size = Math.min(330, (w * 0.92) / Math.max(3, word.length) * 1.55);
    g.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
    g.textAlign = 'center', g.textBaseline = 'middle';
    const cx = w / 2, cy = h * 0.5;
    g.save();
    g.translate(cx, cy), g.rotate((rand() - 0.5) * 0.18), g.transform(1, 0, (rand() - 0.5) * 0.4, 1, 0, 0);
    // nuvem de fundo
    g.fillStyle = pick(['rgba(20,20,30,.55)', 'rgba(60,0,80,.45)', 'rgba(0,40,70,.45)']);
    g.beginPath();
    for (let i = 0; i < 14; i++) g.ellipse((rand() - 0.5) * w * 0.8, (rand() - 0.5) * h * 0.5, 60 + rand() * 120, 50 + rand() * 80, 0, 0, 7);
    g.fill();
    g.lineJoin = 'round';
    g.strokeStyle = '#0a0a0a', g.lineWidth = size * 0.22, g.strokeText(word, 8, 10);   // sombra
    g.strokeStyle = line, g.lineWidth = size * 0.14, g.strokeText(word, 0, 0);
    const grad = g.createLinearGradient(0, -size / 2, 0, size / 2);
    grad.addColorStop(0, '#ffffff'), grad.addColorStop(0.25, fill), grad.addColorStop(1, pick(SPRAY));
    g.fillStyle = grad, g.fillText(word, 0, 0);
    g.fillStyle = 'rgba(255,255,255,.85)';                                              // brilhos
    for (let i = 0; i < 6; i++) g.beginPath(), g.arc((rand() - 0.5) * size * word.length * 0.5, (rand() - 0.5) * size * 0.5, 4 + rand() * 6, 0, 7), g.fill();
    g.restore();
    g.fillStyle = fill;                                                                 // escorridos
    for (let i = 0; i < 9; i++) {
      const x = w * (0.15 + rand() * 0.7), y = h * (0.55 + rand() * 0.15), len = 20 + rand() * 90;
      g.fillRect(x, y, 3 + rand() * 3, len), g.beginPath(), g.arc(x + 2.5, y + len, 4, 0, 7), g.fill();
    }
    g.strokeStyle = pick(['#111', '#eee', '#f33']), g.lineWidth = 4, g.lineCap = 'round';    // pichação
    for (let t = 0; t < 2; t++) {
      let x = rand() * w * 0.7, y = rand() < 0.5 ? h * 0.12 : h * 0.88;
      g.beginPath(), g.moveTo(x, y);
      for (let i = 0; i < 14; i++) x += 10 + rand() * 18, g.lineTo(x, y + (rand() - 0.5) * 36);
      g.stroke();
    }
  }, { wrap: false });
}

/** Placar de recordes (redesenhado quando os recordes chegam). */
export function drawScoreboard(g, w, h, rows, night) {
  g.fillStyle = '#07080b', g.fillRect(0, 0, w, h);
  g.strokeStyle = '#ff2e88', g.lineWidth = 8, g.strokeRect(6, 6, w - 12, h - 12);
  g.fillStyle = '#ff2e88', g.font = '900 54px "Arial Black", Arial, sans-serif', g.textAlign = 'center', g.textBaseline = 'top';
  g.fillText('RECORDES', w / 2, 22);
  g.font = 'bold 26px Arial, sans-serif', g.fillStyle = '#19e3ff', g.fillText('VERTICAL PARK · PROVAS DO PRÉDIO', w / 2, 82);
  g.textAlign = 'left', g.textBaseline = 'middle';
  const top = 140, step = (h - top - 24) / Math.max(1, rows.length);
  rows.forEach((r, i) => {
    const y = top + step * (i + 0.5);
    g.fillStyle = i % 2 ? 'rgba(255,255,255,.04)' : 'rgba(255,255,255,.08)';
    g.fillRect(24, y - step / 2 + 3, w - 48, step - 6);
    g.font = 'bold 30px Arial, sans-serif', g.fillStyle = '#ffffff', g.fillText(r.name, 40, y);
    g.textAlign = 'right', g.fillStyle = '#ffd400', g.font = 'bold 30px "Courier New", monospace';
    g.fillText(r.value, w - 40, y);
    g.font = '24px Arial, sans-serif', g.fillStyle = '#b8bcc6', g.fillText(r.holder, w - 260, y);
    g.textAlign = 'left';
  });
  if (!night) { g.fillStyle = 'rgba(0,0,0,.15)', g.fillRect(0, 0, w, h); }
}
