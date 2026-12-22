import {
  BoxGeometry, PlaneGeometry, CylinderGeometry, ConeGeometry, SphereGeometry, IcosahedronGeometry, BufferGeometry, Float32BufferAttribute,
  Mesh, Matrix4, Quaternion, Euler, Vector3, Color, MeshStandardMaterial, MeshBasicMaterial, DoubleSide, AdditiveBlending,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canvasTexture, noise, radialGlowTexture } from '../environment/club/ClubGeometry.js';
import { roomLit } from '../environment/RoomLight.js';

const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3(), _c = new Color();

/**
 * Junta as peças de um restaurante por material, com a cor de cada peça no próprio vértice: centenas de caixas, cilindros
 * e planos (paredes, mesas, luminárias...) viram poucas malhas (uma por material), então cada restaurante custa poucas
 * chamadas de desenho. Coordenadas no referencial do terreno: x = u (ao longo da rua), z = v (para dentro), y para cima.
 * tile > 0: UV em metros (a textura se repete a cada `tile` m, sem esticar).
 */
export class PartBatch {
  constructor() {
    this.parts = new Map();
  }

  #push(mat, geo, color) {
    const n = geo.attributes.position.count, col = new Float32Array(n * 3);
    _c.set(color);
    for (let i = 0; i < n; i++) col[i * 3] = _c.r, col[i * 3 + 1] = _c.g, col[i * 3 + 2] = _c.b;
    geo.setAttribute('color', new Float32BufferAttribute(col, 3));
    if (!geo.index) {   // tudo indexado (mergeGeometries não mistura)
      const idx = new Uint32Array(n);
      for (let i = 0; i < n; i++) idx[i] = i;
      geo.setIndex(Array.from(idx));
    }
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, list = []);
    list.push(geo);
    return geo;
  }

  /** Geometria posicionada (rotação XYZ). */
  put(mat, color, geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    geo.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'XYZ')), _s.set(sx, sy, sz)));
    return this.#push(mat, geo, color);
  }

  /** Como put, mas inclina (rx) antes de girar no eixo vertical (ry): peças inclinadas em qualquer direção. */
  tilt(mat, color, geo, x, y, z, rx, ry) {
    geo.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, 0, 'YXZ')), _s.set(1, 1, 1)));
    return this.#push(mat, geo, color);
  }

  /** Caixa entre dois cantos (alinhada aos eixos do terreno). */
  box(mat, color, u0, y0, v0, u1, y1, v1, tile = 0) {
    const w = Math.abs(u1 - u0), h = Math.abs(y1 - y0), d = Math.abs(v1 - v0);
    if (w < 1e-3 || h < 1e-3 || d < 1e-3) return null;
    return this.put(mat, color, tileBox(new BoxGeometry(w, h, d), w, h, d, tile), (u0 + u1) / 2, (y0 + y1) / 2, (v0 + v1) / 2);
  }

  /** Caixa w × h × d com a base em y, girada ry em torno do eixo vertical. */
  boxAt(mat, color, u, y, v, w, h, d, ry = 0, tile = 0) {
    return this.put(mat, color, tileBox(new BoxGeometry(w, h, d), w, h, d, tile), u, y + h / 2, v, 0, ry, 0);
  }

  cyl(mat, color, u, y, v, r0, r1, h, seg = 10) {
    return this.put(mat, color, new CylinderGeometry(r0, r1, h, seg), u, y + h / 2, v);
  }

  cone(mat, color, u, y, v, r, h, seg = 12) {
    return this.put(mat, color, new ConeGeometry(r, h, seg), u, y + h / 2, v);
  }

  sphere(mat, color, u, y, v, r, seg = 10) {
    return this.put(mat, color, new SphereGeometry(r, seg, Math.max(4, seg >> 1)), u, y, v);
  }

  bush(mat, color, u, y, v, r) {
    return this.put(mat, color, new IcosahedronGeometry(r, 1), u, y + r * 0.8, v, 0, u * 1.7, 0, 1, 0.85, 1);
  }

  /** Plano vertical w × h (virado para +v por padrão; ry = π: virado para a rua). uv: retângulo do atlas. */
  plane(mat, color, w, h, u, y, v, ry = 0, uv = null, tile = 0, rx = 0) {
    const g = new PlaneGeometry(w, h);
    if (uv) setUV(g, uv);
    else if (tile) scaleUV(g, w / tile, h / tile);
    return this.put(mat, color, g, u, y, v, rx, ry, 0);
  }

  /** Piso: retângulo deitado no nível y. */
  floor(mat, color, u0, v0, u1, v1, y, tile = 0, uv = null) {
    const w = Math.abs(u1 - u0), d = Math.abs(v1 - v0), g = new PlaneGeometry(w, d);
    if (uv) setUV(g, uv);
    else if (tile) scaleUV(g, w / tile, d / tile);
    return this.put(mat, color, g, (u0 + u1) / 2, y, (v0 + v1) / 2, -Math.PI / 2, 0, 0);
  }

  /** Geometria própria já posicionada no terreno. */
  raw(mat, color, geo) {
    return this.#push(mat, geo, color);
  }

  /**
   * Parede reta entre (u0, v0) e (u1, v1) do chão (y0) até y1, com espessura t para o lado de dentro (n), com vãos
   * [a0, a1, b0, b1] (posição ao longo da parede e alturas). Devolve os vãos (para os vidros).
   */
  wall(mat, color, axis, a0, a1, at, y0, y1, t, holes = [], tile = 0) {
    const piece = (p0, p1, h0, h1) => {
      if (p1 - p0 < 0.01 || h1 - h0 < 0.01) return;
      if (axis === 'u') this.box(mat, color, p0, h0, at, p1, h1, at + t, tile);
      else this.box(mat, color, at, h0, p0, at + t, h1, p1, tile);
    };
    const hs = holes.slice().sort((a, b) => a[0] - b[0]);
    let cur = a0;
    for (const [h0, h1, b0, b1] of hs) {
      piece(cur, h0, y0, y1);
      piece(h0, h1, y0, b0);
      piece(h0, h1, b1, y1);
      cur = h1;
    }
    piece(cur, a1, y0, y1);
  }

  /** Cria as malhas (uma por material) dentro de parent. opts(material) -> { castShadow, receiveShadow, list, renderOrder }. */
  build(parent, opts = () => ({})) {
    const meshes = [];
    for (const [mat, list] of this.parts) {
      if (!list.length) continue;
      const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (list.length > 1) for (const g of list) g.dispose();
      geo.computeBoundingSphere();
      const mesh = new Mesh(geo, mat), o = opts(mat) || {};
      mesh.castShadow = !!o.castShadow;
      mesh.receiveShadow = o.receiveShadow !== false;
      if (o.renderOrder) mesh.renderOrder = o.renderOrder;
      if (o.layer !== undefined) mesh.layers.set(o.layer);
      o.list?.push(mesh);
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.parts.clear();
    return meshes;
  }
}

/** UV da caixa em metros: cada face com o tamanho dela. */
function tileBox(g, w, h, d, tile) {
  if (!tile) return g;
  const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
  }
  return g;
}

function scaleUV(g, su, sv) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
}

function setUV(g, [u0, v0, u1, v1]) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
}

/** Telhado de 4 águas (ou de 2, com ridge = metade do comprimento) sobre o retângulo, com beiral. */
export function hipRoof(u0, v0, u1, v1, y, rise, overhang, gable = false) {
  const a0 = u0 - overhang, a1 = u1 + overhang, b0 = v0 - overhang, b1 = v1 + overhang;
  const w = a1 - a0, d = b1 - b0, cu = (a0 + a1) / 2, cv = (b0 + b1) / 2;
  // cumeeira ao longo do lado maior
  const alongU = w >= d, half = (alongU ? d : w) / 2, ridge = gable ? (alongU ? w : d) / 2 : Math.max(0, (alongU ? w : d) / 2 - half);
  const R = alongU ? [[cu - ridge, cv], [cu + ridge, cv]] : [[cu, cv - ridge], [cu, cv + ridge]];
  const top = y + rise, P = [];
  const corners = [[a0, b0], [a1, b0], [a1, b1], [a0, b1]];
  const push = (...pts) => { for (const [x, yy, z] of pts) P.push(x, yy, z); };
  if (alongU) {
    push([a0, y, b0], [R[0][0], top, R[0][1]], [R[1][0], top, R[1][1]], [a0, y, b0], [R[1][0], top, R[1][1]], [a1, y, b0]);   // frente
    push([a1, y, b1], [R[1][0], top, R[1][1]], [R[0][0], top, R[0][1]], [a1, y, b1], [R[0][0], top, R[0][1]], [a0, y, b1]);   // fundos
    push([a0, y, b1], [R[0][0], top, R[0][1]], [a0, y, b0]);                                                                  // pontas
    push([a1, y, b0], [R[1][0], top, R[1][1]], [a1, y, b1]);
  } else {
    push([a1, y, b0], [R[0][0], top, R[0][1]], [R[1][0], top, R[1][1]], [a1, y, b0], [R[1][0], top, R[1][1]], [a1, y, b1]);
    push([a0, y, b1], [R[1][0], top, R[1][1]], [R[0][0], top, R[0][1]], [a0, y, b1], [R[0][0], top, R[0][1]], [a0, y, b0]);
    push([a0, y, b0], [R[0][0], top, R[0][1]], [a1, y, b0]);
    push([a1, y, b1], [R[1][0], top, R[1][1]], [a0, y, b1]);
  }
  void corners;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(P, 3));
  // UV em metros (telhas): projeção no plano do chão
  const uv = [];
  for (let i = 0; i < P.length; i += 3) uv.push(P[i] * 0.7 + P[i + 1] * 0.6, P[i + 2] * 0.7);
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  // o telhado é visto por cima e por baixo (beiral): sem índice aqui, PartBatch cria
  return g;
}

/** Fios de luz (lâmpadas) em catenária entre dois pontos: posições das lâmpadas. */
export function catenary(a, b, sag, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]);
  }
  return pts;
}

// ------------------------------------------------------------------------------------------------ materiais da cidade
/** Materiais de dentro do salão: recebem a luz de teto (RoomLight.js). */
export const INTERIOR_MATERIALS = ['inPaint', 'inWood', 'inTiled', 'inMetal', 'inFabric', 'inGlass', 'inBrick', 'inPlant', 'floorWood', 'floorTiled'];

/**
 * Materiais compartilhados por todos os restaurantes de uma cidade (texturas procedurais em metros, tingidas pela cor do
 * vértice). lighting: ExteriorLighting (emissivos que acendem à noite).
 */
export function createRestaurantMaterials(lighting) {
  const std = (extra = {}) => new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, ...extra });
  const brick = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#bdb7ad', g.fillRect(0, 0, w, h);
    const rows = 8, bh = h / rows;
    for (let r = 0; r < rows; r++) for (let c = -1; c < 5; c++) {
      const x = c * 64 + (r % 2) * 32, l = 200 + ((r * 7 + c * 13) % 5) * 11;
      g.fillStyle = `rgb(${l},${l - 6},${l - 10})`;
      g.fillRect(x + 2, r * bh + 2, 60, bh - 4);
    }
  });
  const wood = canvasTexture(256, 256, (g, w, h) => {
    for (let k = 0; k < 8; k++) {
      const l = 205 + ((k * 37) % 5) * 9;
      g.fillStyle = `rgb(${l},${l - 4},${l - 10})`, g.fillRect(0, k * 32, w, 32);
      g.fillStyle = 'rgba(0,0,0,.28)', g.fillRect(0, k * 32, w, 2);
      g.strokeStyle = 'rgba(0,0,0,.07)';
      for (let s = 0; s < 6; s++) g.beginPath(), g.moveTo(0, k * 32 + 6 + s * 4), g.bezierCurveTo(80, k * 32 + 2 + s * 5, 170, k * 32 + 10 + s * 3, w, k * 32 + 5 + s * 4), g.stroke();
    }
  });
  const stone = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#8f8a84', g.fillRect(0, 0, w, h);
    for (let k = 0; k < 46; k++) {
      const x = (k * 97) % w, y = (k * 53) % h, rw = 34 + (k * 13) % 30, rh = 22 + (k * 7) % 18, l = 175 + (k * 31) % 60;
      g.fillStyle = `rgb(${l},${l - 4},${l - 9})`;
      g.beginPath(), g.ellipse(x, y, rw / 2, rh / 2, 0, 0, Math.PI * 2), g.fill();
    }
  });
  const tiles = canvasTexture(256, 256, (g, w, h) => {         // telha de barro (vista de cima, fileiras)
    g.fillStyle = '#c9c4be', g.fillRect(0, 0, w, h);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 9; c++) {
      const x = c * 32 + (r % 2) * 16, y = r * 32, l = 215 + ((r + c * 3) % 4) * 10;
      const grd = g.createLinearGradient(x, 0, x + 30, 0);
      grd.addColorStop(0, `rgb(${l - 40},${l - 44},${l - 48})`), grd.addColorStop(0.5, `rgb(${l},${l - 4},${l - 8})`), grd.addColorStop(1, `rgb(${l - 40},${l - 44},${l - 48})`);
      g.fillStyle = grd, g.fillRect(x, y, 30, 30);
    }
  });
  const pavers = canvasTexture(256, 256, (g, w, h) => {
    noise(g, w, h, '#d6d3cc', 3000, 0.07);
    g.strokeStyle = 'rgba(60,55,50,.35)', g.lineWidth = 2;
    for (let k = 0; k <= 4; k++) g.beginPath(), g.moveTo(0, k * 64), g.lineTo(w, k * 64), g.moveTo(k * 64, 0), g.lineTo(k * 64, h), g.stroke();
  });
  const asphalt = canvasTexture(256, 256, (g, w, h) => noise(g, w, h, '#5d5f64', 9000, 0.12));
  const plaster = canvasTexture(256, 256, (g, w, h) => noise(g, w, h, '#ececea', 5000, 0.05, 3));
  const tilesWall = canvasTexture(128, 128, (g, w, h) => {      // azulejo (lanchonete, cozinha)
    g.fillStyle = '#dcdcdc', g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) g.fillRect(c * 32 + 1, r * 32 + 1, 30, 30);
  });
  const corrugated = canvasTexture(128, 128, (g, w, h) => {
    for (let x = 0; x < w; x++) { const l = 190 + Math.round(Math.sin(x / w * Math.PI * 8) * 40); g.fillStyle = `rgb(${l},${l},${l})`, g.fillRect(x, 0, 1, h); }
  });
  const thatch = canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#b08d57', g.fillRect(0, 0, w, h);
    for (let k = 0; k < 400; k++) { const x = Math.random() * w, l = 150 + Math.random() * 80; g.strokeStyle = `rgba(${l},${l - 30},${l - 80},.7)`, g.beginPath(), g.moveTo(x, 0), g.lineTo(x + Math.random() * 6 - 3, h), g.stroke(); }
  });
  const glowTex = radialGlowTexture(128);
  const m = {
    paint: std({ map: plaster }),
    brick: std({ map: brick, roughness: 0.92 }),
    wood: std({ map: wood, roughness: 0.75 }),
    stone: std({ map: stone, roughness: 0.95 }),
    tile: std({ map: tiles, roughness: 0.8, side: DoubleSide }),
    pavers: std({ map: pavers, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    asphalt: std({ map: asphalt, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    paintLine: std({ roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 }),
    tiled: std({ map: tilesWall, roughness: 0.35 }),
    metal: std({ roughness: 0.4, metalness: 0.55 }),
    corrugated: std({ map: corrugated, roughness: 0.5, metalness: 0.45, side: DoubleSide }),
    fabric: std({ roughness: 0.95, side: DoubleSide }),
    thatch: std({ map: thatch, roughness: 1, side: DoubleSide }),
    plant: std({ roughness: 0.95, flatShading: true }),
    glass: new MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.25, transparent: true, opacity: 0.3, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
    // luminárias, neon e lâmpadas: cor no vértice; apagadas de dia (um pouco de brilho), acesas à noite
    lamp: tintedEmissive(lighting, 0.12, 1.7),
    // "luz" de dentro: materiais do salão com um pouco de emissão (o salão parece aceso sem luzes novas na cena)
    inPaint: std({ map: plaster }), inWood: std({ map: wood, roughness: 0.7 }), inTiled: std({ map: tilesWall, roughness: 0.3 }),
    // piso do salão e da cozinha: acima de qualquer chão da cidade que sobre embaixo do terreno (prioridade de desenho maior)
    floorWood: std({ map: wood, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    floorTiled: std({ map: tilesWall, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    inMetal: std({ roughness: 0.3, metalness: 0.6 }), inFabric: std({ roughness: 0.9 }),
    // janela acesa à noite quando o salão não está montado (de longe)
    window: tintedEmissive(lighting, 0.0, 0.9, { transparent: true, opacity: 0.85, depthWrite: false }),
    glow: lighting.glow(0xffd39a, glowTex, 0.55),
  };
  for (const k of ['inPaint', 'inWood', 'inTiled', 'inMetal', 'inFabric', 'floorWood', 'floorTiled']) litInside(m[k], lighting);
  // peças de dentro do salão recebem a luz de teto; as que existem também do lado de fora têm uma versão própria para o salão
  Object.assign(m, { inGlass: m.glass.clone(), inBrick: m.brick.clone(), inPlant: m.plant.clone() });
  for (const k of INTERIOR_MATERIALS) roomLit(m[k]);
  return m;
}

/** Emissivo com a cor do vértice (uma malha só para lâmpadas de várias cores). */
function tintedEmissive(lighting, day, night, extra = {}) {
  const mat = lighting.emissive(0xffffff, { day, night, base: 0x222222, roughness: 0.4, vertexColors: true, ...extra });
  mat.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vColor.rgb;');
  };
  mat.customProgramCacheKey = () => 'tintedEmissive';
  return mat;
}

/** Salão iluminado por dentro: um pouco de emissão (12% da própria cor de dia, 20% à noite), além das luzes de teto. */
function litInside(mat, lighting) {
  mat.emissive = new Color(0xffffff);
  mat.emissiveIntensity = 0.12;
  mat.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= diffuseColor.rgb;');
  };
  mat.customProgramCacheKey = () => 'litInside';
  lighting.entries.push([mat, 0.12, 0.2]);   // a luz de verdade vem do teto (RestaurantLife); isto é só o "rebote" das paredes
}

export function glowMaterialBasic(color) {
  return new MeshBasicMaterial({ color, transparent: true, opacity: 0.6, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true });
}
