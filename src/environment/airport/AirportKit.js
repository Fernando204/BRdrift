import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, MeshBasicMaterial, MeshStandardMaterial, Points, PointsMaterial } from 'three';
import { ColorBuf, PanelBuf, Atlas, fitText } from '../maps/highway/DriftKit.js';
import { surface } from '../surfaces.js';
import { createCanvasTexture } from '../textures.js';
import { radialGlowTexture } from '../club/ClubGeometry.js';

/**
 * Materiais, placas e malhas dos aeroportos. Tudo que é parado vira uma malha por material (cor por vértice).
 *
 * Luz da noite: os refletores do pátio não são luzes de verdade (cada luz a mais pesa em todos os pixels do mapa); os
 * materiais somam a própria cor × `uNoite`, e à noite só esse número muda.
 */
export { ColorBuf, PanelBuf, fitText };

function lit(params, night, k) {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...params });
  m.onBeforeCompile = sh => {
    sh.uniforms.uNoite = night;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNoite;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * uNoite * ${k.toFixed(3)};`);
  };
  m.customProgramCacheKey = () => 'aeroporto-' + k;
  return m;
}

export function createAirportMaterials(layout, signs) {
  const night = { value: 0 }, off = n => ({ polygonOffset: true, polygonOffsetFactor: n, polygonOffsetUnits: n });
  const { c, s, site } = layout, f = v => v.toFixed(5);
  // posição no terreno (u, v), para juntas e marcas de borracha seguirem a pista e não o norte
  const local = `vec2 q = vSp.xz - vec2(${f(site.x)}, ${f(site.z)}); vec2 l = vec2(dot(q, vec2(${f(c)}, ${f(s)})), dot(q, vec2(${f(-s)}, ${f(c)})));`;
  const M = {
    asfalto: surface(lit(off(-2), night, 0.12), 'asfalto', {
      wear: 0.45, key: 'aero-' + layout.id,
      extra: `${local} float eixo = abs(l.y - 88.0);
if (eixo < 18.0) { float toque = smoothstep(300.0, 360.0, abs(l.x)) * (1.0 - smoothstep(405.0, 440.0, abs(l.x)));
  float faixa = exp(-pow((eixo - 3.2) / 2.6, 2.0)); c = mix(c, vec3(0.016), clamp(faixa * toque * (0.35 + 0.65 * nB.g), 0.0, 0.8)); }`,
    }),
    concreto: surface(lit(off(-1), night, 0.42), 'piso', {
      key: 'aero-' + layout.id,
      extra: `${local} vec2 j = abs(fract(l / 6.0 + 0.5) - 0.5) * 6.0; float w = max(fwidth(l.x), fwidth(l.y));
c *= 1.0 - 0.45 * (1.0 - smoothstep(0.02, 0.05 + w, min(j.x, j.y))) * (1.0 - smoothstep(0.3, 1.2, w)); c *= 0.94 + 0.12 * fract(sin(dot(floor(l / 6.0 + 0.5), vec2(12.99, 78.23))) * 43758.5);`,
    }),
    grama: surface(lit(off(0), night, 0.02), 'grama'),
    pintura: surface(lit(off(-4), night, 0.3), 'pintura'),
    corpo: surface(lit({}, night, 0.3), 'desgaste', { wear: 0.5 }),
    interno: lit({ roughness: 0.75 }, night, 0.62),
    metal: lit({ roughness: 0.42, metalness: 0.55 }, night, 0.25),
    vidro: new MeshStandardMaterial({ color: 0x22323d, roughness: 0.06, metalness: 0.75, emissive: 0xffd9a0, emissiveIntensity: 0 }),
    vitrine: new MeshStandardMaterial({ color: 0x9fb8c4, roughness: 0.04, metalness: 0.4, transparent: true, opacity: 0.2, depthWrite: false, side: DoubleSide }),
    aceso: new MeshBasicMaterial({ color: 0xfff4dc }),
    placa: new MeshStandardMaterial({ map: signs.texture, roughness: 0.6, emissiveMap: signs.texture, emissive: 0xffffff, emissiveIntensity: 0.05, side: DoubleSide }),
    tela: new MeshStandardMaterial({ map: fenceTexture(), alphaTest: 0.35, side: DoubleSide, roughness: 0.6, metalness: 0.3 }),
  };
  return { ...M, night };
}

function fenceTexture() {
  return createCanvasTexture(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#9aa3a6', g.lineWidth = 5;
    for (const k of [-1, 0, 1]) g.beginPath(), g.moveTo(k * w, 0), g.lineTo((k + 1) * w, h), g.moveTo((k + 1) * w, 0), g.lineTo(k * w, h), g.stroke();
  }, 1, 1);
}

/** Letreiros e placas do aeroporto num atlas só. */
export function buildSigns(layout) {
  const A = new Atlas(2048), R = {}, S = layout.site;
  const board = (name, w, h, bg, fg, lines, { border = null, size = 0.62, font } = {}) => {
    R[name] = A.add(name, w, h, g => {
      g.fillStyle = bg, g.fillRect(0, 0, w, h);
      if (border) g.strokeStyle = border, g.lineWidth = h * 0.05, g.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
      g.fillStyle = fg;
      lines.forEach((t, i) => fitText(g, t, w / 2, h * (i + 0.54) / lines.length, w * 0.9, h * size / lines.length, font));
    });
  };
  const plain = 'bold {}px Arial, sans-serif', roads = 'bold {}px Arial, sans-serif';
  board('nome', 2040, 150, S.trim, '#ffffff', [S.name.toUpperCase()], { font: plain, size: 0.6 });
  board('codigo', 420, 150, S.accent, '#ffffff', [S.code], { font: plain });
  board('loja', 1240, 150, '#10202e', '#ffffff', ['ASAS DO SUL · AERONAVES'], { font: plain, size: 0.6 });
  board('embarque', 420, 90, '#14161b', '#ffd23f', ['EMBARQUE'], { font: plain });
  board('desembarque', 420, 90, '#14161b', '#ffd23f', ['DESEMBARQUE'], { font: plain });
  board('bombeiros', 620, 90, '#a81e1e', '#ffffff', ['BOMBEIROS DO AEROPORTO'], { font: plain });
  board('combustivel', 420, 90, '#1c3f7c', '#ffffff', ['AVGAS · QAV'], { font: plain });
  layout.hangars.forEach(h => board('hangar' + h.number, 420, 120, S.trim, '#ffffff', ['HANGAR ' + h.number], { font: plain }));
  board('venda', 420, 170, '#d8232a', '#ffffff', ['À VENDA', 'fale na placa'], { font: plain, size: 0.7 });
  const [t0, t1] = layout.thresholds;
  board('pistaA', 260, 90, '#a81e1e', '#ffffff', [`${t0.number}-${t1.number}`], { font: roads });
  for (const k of 'ABCD') board('taxi' + k, 160, 90, '#f2c230', '#14161b', [k + ' →'], { font: roads });
  board('servico', 420, 90, '#0b6a39', '#ffffff', ['PÁTIO · VEÍCULOS'], { font: roads, border: '#ffffff' });
  board('entrada', 620, 130, '#0b6a39', '#ffffff', ['✈ AEROPORTO', S.name.replace(/^Aer\S+ (Internacional de |de )?/, '')], { font: roads, border: '#ffffff', size: 0.72 });
  // quadros da loja: a silhueta de cada avião visto de cima
  const plane = (g, w, h, wing, len, sweep) => {
    g.save(), g.translate(w / 2, h * 0.52), g.fillStyle = '#f4f4f2';
    g.beginPath(), g.ellipse(0, 0, 9, len, 0, 0, 7), g.fill();
    g.beginPath(), g.moveTo(-6, -14), g.lineTo(-wing, sweep), g.lineTo(-wing, sweep + 16), g.lineTo(0, 22), g.lineTo(wing, sweep + 16), g.lineTo(wing, sweep), g.lineTo(6, -14), g.fill();
    g.beginPath(), g.moveTo(-4, len * 0.68), g.lineTo(-wing * 0.36, len * 0.9), g.lineTo(-wing * 0.36, len), g.lineTo(wing * 0.36, len), g.lineTo(wing * 0.36, len * 0.9), g.lineTo(4, len * 0.68), g.fill();
    g.restore();
  };
  [['#1f4e8c', 'SABIÁ S-172', 118, 78, -8], ['#c8151b', 'CARCARÁ X-330', 96, 74, -4], ['#23324a', 'ALBATROZ AX-300', 122, 92, 26]].forEach(([bg, name, wing, len, sweep], i) => {
    R['quadro' + i] = A.add('quadro' + i, 300, 260, (g, w, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, bg), grad.addColorStop(1, '#0c1118');
      g.fillStyle = grad, g.fillRect(0, 0, w, h);
      plane(g, w, h * 0.88, wing, len, sweep);
      g.fillStyle = '#ffffff', fitText(g, name, w / 2, h * 0.92, w * 0.9, 24, plain);
    });
  });
  for (const t of [t0, t1]) R['num' + t.end] = A.add('num' + t.end, 200, 150, (g, w, h) => { g.fillStyle = '#ffffff', fitText(g, t.number, w / 2, h * 0.54, w * 0.96, 150, plain); });
  return { texture: A.texture(), rects: R };
}

/** Luzes como pontos: um desenho só para todas as da pista, do taxiamento e das cabeceiras. */
export class LightPoints {
  constructor() { this.p = [], this.c = []; }
  add(u, y, v, r, g, b) { this.p.push(u, y, v), this.c.push(r, g, b); return this.p.length / 3 - 1; }
  mesh(size) {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    geo.setAttribute('color', new Float32BufferAttribute(this.c, 3));
    const mat = new PointsMaterial({ size, map: radialGlowTexture(64), vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false });
    // de longe a luz não some: o ponto nunca fica menor que ~2,5 px
    mat.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <logdepthbuf_vertex>', 'gl_PointSize = clamp(gl_PointSize, 3.0, 46.0);\n#include <logdepthbuf_vertex>'); };
    mat.customProgramCacheKey = () => 'luz-de-pista';
    const m = new Points(geo, mat);
    m.renderOrder = 5;
    return m;
  }
}
