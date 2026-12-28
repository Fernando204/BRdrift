import { CanvasTexture, SRGBColorSpace } from 'three';

const W = 512, H = 256, SKY = '#2f86c9', EARTH = '#8a5a2b';

/** Horizonte artificial: usado no HUD e na tela do painel do avião. */
export function drawHorizon(g, cx, cy, r, pitch, bank, scale = 2.1) {
  const px = pitch * 180 / Math.PI * r / 45 * scale / 2.1;
  g.save();
  g.translate(cx, cy), g.rotate(-bank);
  g.fillStyle = SKY, g.fillRect(-r * 2, -r * 3 + px, r * 4, r * 3);
  g.fillStyle = EARTH, g.fillRect(-r * 2, px, r * 4, r * 3);
  g.strokeStyle = g.fillStyle = '#fff', g.lineWidth = Math.max(1, r / 45);
  g.beginPath(), g.moveTo(-r * 2, px), g.lineTo(r * 2, px), g.stroke();
  g.font = `600 ${Math.round(r / 6.5)}px sans-serif`, g.textAlign = 'center', g.textBaseline = 'middle';
  for (let d = -80; d <= 80; d += 10) {
    if (!d) continue;
    const y = px - d * r / 45 * scale / 2.1, w = d % 20 ? r * 0.18 : r * 0.3;
    if (Math.abs(y) > r * 0.92) continue;
    g.beginPath(), g.moveTo(-w, y), g.lineTo(w, y), g.stroke();
    if (d % 20 === 0) g.fillText(Math.abs(d), -w - r * 0.14, y);
  }
  // índice de rolagem, preso ao horizonte
  g.beginPath(), g.moveTo(0, -r * 0.96), g.lineTo(-r * 0.06, -r * 0.84), g.lineTo(r * 0.06, -r * 0.84), g.closePath(), g.fill();
  g.restore();
  g.strokeStyle = '#ffc400', g.lineWidth = Math.max(2, r / 20);
  g.beginPath(), g.moveTo(cx - r * 0.5, cy), g.lineTo(cx - r * 0.18, cy), g.lineTo(cx - r * 0.1, cy + r * 0.1);
  g.moveTo(cx + r * 0.5, cy), g.lineTo(cx + r * 0.18, cy), g.lineTo(cx + r * 0.1, cy + r * 0.1), g.stroke();
  g.fillStyle = '#ffc400', g.fillRect(cx - r * 0.025, cy - r * 0.025, r * 0.05, r * 0.05);
}

/** Telas do painel do avião pilotado: voo à esquerda, navegação e motor à direita. Só se redesenham na câmera interna. */
export class FlightDeck {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W, this.canvas.height = H;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.flipY = false;
    this.next = 0;
  }

  /** @param i leituras (ver Aviation.readings) */
  draw(i, now) {
    if (now < this.next) return;
    this.next = now + 80;
    const g = this.canvas.getContext('2d');
    g.fillStyle = '#05080b', g.fillRect(0, 0, W, H);
    g.save(), g.beginPath(), g.rect(46, 8, 164, 178), g.clip();
    drawHorizon(g, 128, 96, 92, i.pitch, i.bank);
    g.restore();
    const box = (x, y, w, h, text, size = 22) => {
      g.fillStyle = '#0b1217', g.fillRect(x, y, w, h), g.strokeStyle = '#8fa3ad', g.lineWidth = 1, g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      g.fillStyle = '#fff', g.font = `700 ${size}px sans-serif`, g.textAlign = 'center', g.textBaseline = 'middle', g.fillText(text, x + w / 2, y + h / 2 + 1);
    };
    box(2, 82, 50, 30, i.kmh), box(204, 82, 50, 30, i.altitude, 19);
    g.fillStyle = '#9fb3bd', g.font = '600 12px sans-serif', g.textAlign = 'center';
    g.fillText('km/h', 27, 122), g.fillText('m', 229, 122);
    box(98, 196, 60, 26, String(i.heading).padStart(3, '0') + '°', 18);
    g.fillStyle = i.vs > 1 ? '#5fe38f' : i.vs < -5 ? '#ff7a66' : '#dfe8ec', g.font = '600 15px sans-serif', g.fillText((i.vs > 0 ? '+' : '') + i.vs.toFixed(1) + ' m/s', 220, 210);
    if (i.warning) g.fillStyle = '#e02b1d', g.fillRect(66, 20, 124, 24), g.fillStyle = '#fff', g.font = '700 15px sans-serif', g.fillText(i.warning, 128, 33);
    // navegação: rosa dos ventos com o aeroporto
    const cx = 340, cy = 106, r = 82, a = i.heading * Math.PI / 180;
    g.strokeStyle = '#51636d', g.lineWidth = 1.5, g.beginPath(), g.arc(cx, cy, r, 0, 7), g.stroke();
    g.fillStyle = '#dfe8ec', g.font = '700 16px sans-serif';
    ['N', 'L', 'S', 'O'].forEach((t, k) => { const b = k * Math.PI / 2 - a; g.fillText(t, cx + Math.sin(b) * (r - 13), cy - Math.cos(b) * (r - 13)); });
    if (i.target) {
      const b = i.target.bearing;
      g.strokeStyle = '#d48cff', g.lineWidth = 4, g.beginPath(), g.moveTo(cx - Math.sin(b) * r * 0.5, cy + Math.cos(b) * r * 0.5), g.lineTo(cx + Math.sin(b) * r * 0.62, cy - Math.cos(b) * r * 0.62), g.stroke();
      g.fillStyle = '#d48cff', g.font = '600 14px sans-serif', g.fillText(i.target.text, cx, 206);
    }
    g.fillStyle = '#ffc400', g.beginPath(), g.moveTo(cx, cy - 11), g.lineTo(cx + 8, cy + 9), g.lineTo(cx - 8, cy + 9), g.closePath(), g.fill();
    // motor, trem e flapes
    g.fillStyle = '#9fb3bd', g.font = '600 13px sans-serif', g.fillText('POT', 470, 16);
    g.strokeStyle = '#51636d', g.strokeRect(458, 26, 24, 150);
    g.fillStyle = i.power > 0.95 ? '#ff7a4d' : '#5fe38f', g.fillRect(460, 174 - 146 * i.power, 20, 146 * i.power);
    g.fillStyle = '#fff', g.font = '700 15px sans-serif', g.fillText(Math.round(i.power * 100) + '%', 470, 190);
    g.fillStyle = i.gear === 'baixo' ? '#5fe38f' : i.gear === 'fixo' ? '#9fb3bd' : i.gear === 'movendo' ? '#ffc400' : '#51636d', g.fillText('TREM', 300, 234);
    g.fillStyle = i.flaps > 0.05 ? '#5fe38f' : '#51636d', g.fillText('FLAPES', 380, 234);
    this.texture.needsUpdate = true;
  }

  dispose() { this.texture.dispose(); }
}
