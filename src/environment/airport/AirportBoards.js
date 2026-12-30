import { CPU_CANVAS } from '../textures.js';
import { CanvasTexture, SRGBColorSpace } from 'three';
import { AIRPORTS } from './airports.config.js';
import { AIRCRAFT } from '../../aviation/aircraft.config.js';

/**
 * Comunicação visual dos hangares e da loja num atlas só: letreiros, painéis das aeronaves, carta de rotas, sinalização de
 * segurança e o quadro de ferramentas. A mesma família em tudo: grafite, branco e a cor do aeroporto.
 */
const AW = 2048, AH = 1600, INK = '#1d2327', SANS = 'bold {}px "Segoe UI", Arial, sans-serif', LIGHT = '{}px "Segoe UI", Arial, sans-serif';
/** Resumo de cada aeronave no painel (o preço fica com o vendedor: quem manda nele é o servidor). */
const MODELS = [
  ['sabia', 'SABIÁ S-172', 'MONOMOTOR · ESCOLA E PASSEIO', '#2f6ea8'],
  ['carcara', 'CARCARÁ X-330', 'ACROBÁTICO · ESPORTIVO', '#c8352b'],
  ['albatroz', 'ALBATROZ AX-300', 'JATO EXECUTIVO', '#b08d52'],
];
const NUM = new Intl.NumberFormat('pt-BR');

export function buildBoards(layout) {
  const canvas = document.createElement('canvas'), R = {}, S = layout.site;
  canvas.width = AW, canvas.height = AH;
  const ctx = canvas.getContext('2d', CPU_CANVAS);
  let x = 0, y = 0, row = 0;
  const add = (name, w, h, draw) => {
    if (x + w > AW) x = 0, y += row + 4, row = 0;
    if (y + h > AH) console.warn('Atlas do aeroporto cheio:', name);
    const at = [x, y];
    ctx.save(), ctx.translate(x, y), ctx.beginPath(), ctx.rect(0, 0, w, h), ctx.clip(), draw(ctx, w, h), ctx.restore();
    x += w + 4, row = Math.max(row, h);
    R[name] = [(at[0] + 1) / AW, 1 - (at[1] + h - 1) / AH, (at[0] + w - 1) / AW, 1 - (at[1] + 1) / AH];
    return at;
  };
  const text = (g, t, px, py, size, color, { font = SANS, align = 'left', max = 9999, gap = 0 } = {}) => {
    g.fillStyle = color, g.textBaseline = 'middle', g.letterSpacing = gap + 'px';
    do g.font = font.replace('{}', size); while (g.measureText(t).width > max && --size > 8);
    g.textAlign = align, g.fillText(t, px, py), g.letterSpacing = '0px';
  };

  // ------------------------------------------------ painéis das aeronaves
  const spots = MODELS.map(([id, name, kind, color]) => [id, color, add('painel_' + id, 640, 394, (g, w, h) => {
    const c = AIRCRAFT[id], bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#f1f0ec'), bg.addColorStop(1, '#cfd3d3');
    g.fillStyle = bg, g.fillRect(0, 0, w, h);
    // malha de prancheta e o rumo ao fundo
    g.strokeStyle = 'rgba(29,35,39,.07)', g.lineWidth = 1;
    for (let k = 0; k < w; k += 20) g.beginPath(), g.moveTo(k, 0), g.lineTo(k, h), g.moveTo(0, k), g.lineTo(w, k), g.stroke();
    g.strokeStyle = 'rgba(29,35,39,.13)', g.lineWidth = 1.5;
    for (const r of [96, 128, 160]) g.beginPath(), g.arc(w * 0.63, 176, r, 0, 7), g.stroke();
    for (let k = 0; k < 36; k++) { const a = k * Math.PI / 18, l = k % 3 ? 5 : 12; g.beginPath(), g.moveTo(w * 0.63 + Math.cos(a) * 160, 176 + Math.sin(a) * 160), g.lineTo(w * 0.63 + Math.cos(a) * (160 - l), 176 + Math.sin(a) * (160 - l)), g.stroke(); }
    g.fillStyle = color, g.fillRect(0, 0, 12, h);
    text(g, name, 36, 40, 38, INK, { max: 380 }), text(g, kind, 37, 73, 15, color, { gap: 1.5 });
    g.fillStyle = INK, g.fillRect(12, 304, w, 90);
    [['CRUZEIRO', NUM.format(Math.round(c.speeds.cruise * 3.6)) + ' km/h'], ['LUGARES', String(c.specs.lugares)], ['ENVERGADURA', NUM.format(c.span) + ' m'], ['PISTA', NUM.format(c.runway) + ' m']].forEach(([k, v], i) => {
      const px = 38 + i * 150;
      text(g, k, px, 331, 12, '#9aa5aa', { gap: 1 }), text(g, v, px, 360, 26, '#ffffff', { max: 132 });
      if (i) g.fillStyle = '#3a444a', g.fillRect(px - 18, 322, 1.5, 54);
    });
  })]);
  // ------------------------------------------------ marca da loja e carta de rotas
  const wings = (g, cx, cy, k, color) => {
    g.fillStyle = color;
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const y0 = cy - 15 * k + i * 13 * k, l = (92 - i * 24) * k; g.beginPath(), g.moveTo(cx + s * 13 * k, y0 + 3 * k), g.quadraticCurveTo(cx + s * l * 0.6, y0 - 7 * k, cx + s * l, y0 - 13 * k), g.quadraticCurveTo(cx + s * l * 0.72, y0 + 5 * k, cx + s * 13 * k, y0 + 12 * k), g.fill(); }
    g.beginPath(), g.moveTo(cx, cy - 26 * k), g.lineTo(cx + 9 * k, cy + 20 * k), g.lineTo(cx, cy + 13 * k), g.lineTo(cx - 9 * k, cy + 20 * k), g.fill();
  };
  add('marca', 900, 250, (g, w, h) => { wings(g, w / 2, 62, 1.35, '#d9b36a'), text(g, 'ASAS DO SUL', w / 2, 152, 84, '#f4f2ec', { align: 'center', gap: 10 }), text(g, 'AERONAVES  ·  VENDAS E HANGARAGEM', w / 2, 218, 26, '#b9b6ad', { font: LIGHT, align: 'center', gap: 5 }); });
  add('rotas', 860, 330, (g, w, h) => {
    g.fillStyle = '#1b2429', g.fillRect(0, 0, w, h), g.strokeStyle = 'rgba(200,214,220,.1)', g.lineWidth = 1;
    for (let k = 0; k < w; k += 43) g.beginPath(), g.moveTo(k, 0), g.lineTo(k, h), g.moveTo(0, k), g.lineTo(w, k), g.stroke();
    text(g, 'REDE DE AEROPORTOS', 26, 32, 24, '#ffffff', { gap: 3 }), text(g, 'ASAS DO SUL', 26, 58, 14, '#d9b36a', { gap: 3 });
    const P = Object.entries(AIRPORTS).map(([id, a]) => [id, a.code, 430 + a.chart[0] * 105, 128 + (a.chart[1] + 0.4) * 47, a.name.replace(/^\S+ (Internacional de |de )?/, '')]);
    g.strokeStyle = 'rgba(217,179,106,.55)', g.lineWidth = 1.6, g.setLineDash([7, 5]);
    P.forEach((a, i) => P.slice(i + 1).forEach(b => { if (Math.hypot(a[2] - b[2], a[3] - b[3]) < 330) g.beginPath(), g.moveTo(a[2], a[3]), g.quadraticCurveTo((a[2] + b[2]) / 2, (a[3] + b[3]) / 2 - 22, b[2], b[3]), g.stroke(); }));
    g.setLineDash([]);
    for (const [id, code, px, py, nm] of P) { const here = id === layout.id; g.fillStyle = here ? '#e8b84a' : '#dfe6e8', g.beginPath(), g.arc(px, py, here ? 8 : 5, 0, 7), g.fill(); if (here) g.strokeStyle = '#e8b84a', g.lineWidth = 2, g.beginPath(), g.arc(px, py, 14, 0, 7), g.stroke(); const right = px < 640; text(g, code, px + (right ? 17 : -17), py - 6, 16, '#ffffff', { align: right ? 'left' : 'right' }), text(g, nm, px + (right ? 17 : -17), py + 10, 12, '#9fb0b6', { font: LIGHT, align: right ? 'left' : 'right' }); }
  });
  // ------------------------------------------------ hangares: fachada, número pintado na parede e no piso
  const outline = (g, t, px, py, size, color, o) => text(g, t, px, py, size, color, o);
  layout.hangars.forEach(h => {
    add('fachada' + h.number, 760, 150, (g, w, hh) => { outline(g, 'HANGAR ' + h.number, 6, 60, 108, '#f3f4f2', { gap: 6 }), text(g, `${S.code}  ·  AVIAÇÃO GERAL`, 12, 130, 30, '#dfe3e4', { font: LIGHT, gap: 6 }); });
    add('parede' + h.number, 250, 200, (g, w, hh) => { text(g, 'H' + h.number, w / 2, hh / 2 + 6, 190, S.trim, { align: 'center' }); });
  });
  add('fachadaLoja', 1000, 130, (g, w, h) => { wings(g, 120, 66, 1.1, '#e3bd75'), text(g, 'ASAS DO SUL', 246, 68, 88, '#f6f5f0', { gap: 8, max: 560 }), g.fillStyle = '#8b959a', g.fillRect(830 - 10, 34, 2, 66), text(g, 'AERO', 838, 52, 32, '#d5dadb', { font: LIGHT, gap: 5 }), text(g, 'NAVES', 838, 86, 32, '#d5dadb', { font: LIGHT, gap: 5 }); });
  // ------------------------------------------------ quadro de ferramentas
  add('ferramentas', 512, 200, (g, w, h) => {
    g.fillStyle = '#8b979c', g.fillRect(0, 0, w, h), g.fillStyle = 'rgba(20,26,30,.4)';
    for (let a = 8; a < w; a += 14) for (let b = 8; b < h; b += 14) g.beginPath(), g.arc(a, b, 1.7, 0, 7), g.fill();
    const steel = '#e3e7e8', dark = '#262c30', red = '#b3231f';
    g.lineCap = 'round';
    for (let k = 0; k < 9; k++) { const l = 44 + k * 7, px = 26 + k * 19; g.strokeStyle = steel, g.lineWidth = 5 + k * 0.4, g.beginPath(), g.moveTo(px, 30), g.lineTo(px, 30 + l), g.stroke(), g.lineWidth = 4, g.beginPath(), g.arc(px, 24, 6 + k * 0.4, 0.6, 5.7), g.stroke(), g.beginPath(), g.arc(px, 38 + l, 6 + k * 0.4, 0, 7), g.stroke(); }
    for (let k = 0; k < 6; k++) { const px = 222 + k * 20; g.strokeStyle = steel, g.lineWidth = 4, g.beginPath(), g.moveTo(px, 60), g.lineTo(px, 106), g.stroke(), g.strokeStyle = k % 2 ? red : '#d9a514', g.lineWidth = 10, g.beginPath(), g.moveTo(px, 24), g.lineTo(px, 52), g.stroke(); }
    for (const px of [366, 404]) { g.strokeStyle = steel, g.lineWidth = 6, g.beginPath(), g.moveTo(px - 5, 22), g.lineTo(px, 46), g.lineTo(px + 5, 22), g.stroke(), g.strokeStyle = red, g.lineWidth = 8, g.beginPath(), g.moveTo(px, 50), g.quadraticCurveTo(px - 14, 76, px - 9, 104), g.moveTo(px, 50), g.quadraticCurveTo(px + 14, 76, px + 9, 104), g.stroke(); }
    g.strokeStyle = '#b98a52', g.lineWidth = 9, g.beginPath(), g.moveTo(452, 40), g.lineTo(452, 116), g.stroke(), g.fillStyle = dark, g.fillRect(430, 22, 46, 20);
    for (let k = 0; k < 12; k++) g.fillStyle = steel, g.beginPath(), g.arc(222 + k * 22, 158, 5 + k * 0.45, 0, 7), g.fill(), g.fillStyle = dark, g.beginPath(), g.arc(222 + k * 22, 158, 2.4 + k * 0.2, 0, 7), g.fill();
    g.fillStyle = dark, g.fillRect(206, 174, 280, 5);
  });
  // ------------------------------------------------ sinalização: faixa de cabeçalho + texto
  const sign = (name, head, color, lines, w = 250, h = 168) => add(name, w, h, g => {
    g.fillStyle = '#f2f2ee', g.fillRect(0, 0, w, h), g.fillStyle = color, g.fillRect(0, 0, w, h * 0.32), g.strokeStyle = 'rgba(29,35,39,.55)', g.lineWidth = 3, g.strokeRect(2, 2, w - 4, h - 4);
    text(g, head, w / 2, h * 0.17, h * 0.17, '#fff', { align: 'center', max: w * 0.88 });
    lines.forEach((t, i) => text(g, t, w / 2, h * (0.32 + 0.68 * (i + 0.5) / lines.length), Math.min(28, h * 0.52 / lines.length), INK, { align: 'center', max: w * 0.88 }));
  });
  sign('restrita', 'ÁREA RESTRITA', '#b3231f', ['ACESSO SOMENTE DE', 'PESSOAL AUTORIZADO']);
  sign('epi', 'USO OBRIGATÓRIO', '#1d5fa0', ['PROTETOR AURICULAR', 'ÓCULOS · CALÇADO']);
  sign('fumar', 'PROIBIDO FUMAR', '#b3231f', ['COMBUSTÍVEL', 'DE AVIAÇÃO']);
  sign('helice', 'ATENÇÃO', '#d19a0c', ['CUIDADO COM', 'AS HÉLICES']);
  const strip = (name, t, bg, fg, w = 300, h = 74) => add(name, w, h, g => { g.fillStyle = bg, g.fillRect(0, 0, w, h), text(g, t, w / 2, h / 2 + 2, h * 0.5, fg, { align: 'center', max: w * 0.88, gap: 2 }); });
  strip('saida', 'SAÍDA', '#0d7a3e', '#ffffff', 220), strip('extintor', 'EXTINTOR', '#b3231f', '#ffffff', 220), strip('manutencao', 'MANUTENÇÃO', INK, '#ffffff', 340), strip('servico', 'ACESSO DE SERVIÇO', INK, '#ffffff', 340);
  add('avisos', 340, 190, (g, w, h) => { g.fillStyle = '#a07a4e', g.fillRect(0, 0, w, h), g.strokeStyle = '#5b4630', g.lineWidth = 9, g.strokeRect(4, 4, w - 8, h - 8); [[22, 22, 82, 108, '#f4f2ec'], [118, 26, 96, 66, '#e8e2c8'], [230, 20, 84, 112, '#dfe8ee'], [122, 106, 92, 62, '#f4f2ec'], [28, 142, 74, 32, '#f0d977']].forEach(([a, b, c, d, f], i) => { g.fillStyle = f, g.fillRect(a, b, c, d), g.fillStyle = 'rgba(29,35,39,.55)'; for (let k = 0; k < d / 13 - 1; k++) g.fillRect(a + 8, b + 9 + k * 12, (c - 16) * (0.6 + 0.4 * ((k * 7 + i) % 3) / 2), 3.5); g.fillStyle = '#b3231f', g.beginPath(), g.arc(a + c / 2, b + 3, 3.5, 0, 7), g.fill(); }); });
  for (const n of '123') add('vaga' + n, 100, 130, (g, w, h) => text(g, n, w / 2, h / 2 + 8, 150, '#e8b412', { align: 'center' }));
  add('tablet', 200, 130, (g, w, h) => { g.fillStyle = '#10161a', g.fillRect(0, 0, w, h), text(g, 'FALE COM O VENDEDOR', w / 2, 40, 16, '#ffffff', { align: 'center', max: w * 0.88 }), text(g, 'veja o avião em 3D', w / 2, 66, 14, '#d9b36a', { font: LIGHT, align: 'center' }), g.strokeStyle = '#54636b', g.lineWidth = 2, g.strokeRect(12, 12, w - 24, h - 24), wings(g, w / 2, 98, 0.45, '#8fa0a8'); });

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace, texture.anisotropy = 8;
  // as fotos (as mesmas do painel de compra) entram quando chegam
  for (const [id, , [px, py]] of spots) {
    const img = new Image();
    img.onload = () => { const w = 440, h = w * img.height / img.width, k = Math.min(1, 200 / h); ctx.save(), ctx.shadowColor = 'rgba(0,0,0,.35)', ctx.shadowBlur = 14, ctx.shadowOffsetY = 12, ctx.drawImage(img, px + 403 - w * k / 2, py + 192 - h * k / 2, w * k, h * k), ctx.restore(), texture.needsUpdate = true; };
    img.src = `assets/ui/aircraft/${id}.webp`;
  }
  return { texture, rects: R };
}
