import {
  BoxGeometry, PlaneGeometry, CylinderGeometry, Mesh, Matrix4, Quaternion, Euler, Vector3,
  CanvasTexture, SRGBColorSpace, RepeatWrapping, ClampToEdgeWrapping,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CPU_CANVAS, noiseFill, rasterize } from '../textures.js';

const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3();

/**
 * Junta peças estáticas por material: no fim, cada material vira UMA malha (geometrias fundidas).
 * Toda a arquitetura da boate (centenas de caixas e planos) fica em poucas chamadas de desenho.
 * Só use primitivas indexadas (Box, Plane, Cylinder, Circle, Sphere, Torus, Cone).
 */
export class MeshBatcher {
  constructor() {
    this.parts = new Map();   // material -> [geometrias já posicionadas]
  }

  /** Geometria posicionada (rotação em radianos, ordem XYZ; escala opcional). */
  add(material, geometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    geometry.applyMatrix4(_m);
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push(geometry);
    this.last = geometry;
    return this;
  }

  /** Caixa de w × h × d com a BASE em y (mais fácil de empilhar). */
  box(material, w, h, d, x, y, z, ry = 0) {
    return this.add(material, new BoxGeometry(w, h, d), x, y + h / 2, z, 0, ry, 0);
  }

  /** Caixa entre dois cantos (x0, y0, z0) e (x1, y1, z1), alinhada aos eixos. */
  span(material, x0, y0, z0, x1, y1, z1) {
    const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), d = Math.abs(z1 - z0);
    return this.add(material, new BoxGeometry(w, h, d), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }

  /**
   * Plano w × h; por padrão de pé, virado para +z. tile > 0: a textura se repete a cada `tile` metros
   * (UV em metros), então o mesmo material serve para planos de tamanhos diferentes sem esticar.
   */
  plane(material, w, h, x, y, z, rx = 0, ry = 0, rz = 0, tile = 0) {
    return this.add(material, tiled(new PlaneGeometry(w, h), w, h, tile), x, y, z, rx, ry, rz);
  }

  /** Plano deitado (virado para cima) no nível y. */
  floor(material, w, d, x, y, z, ry = 0, tile = 0) {
    return this.add(material, tiled(new PlaneGeometry(w, d), w, d, tile), x, y, z, -Math.PI / 2, 0, 0).rotateLast(ry, x, z);
  }

  /** Cilindro de pé com a base em y. */
  cylinder(material, rTop, rBottom, h, x, y, z, segments = 12) {
    return this.add(material, new CylinderGeometry(rTop, rBottom, h, segments), x, y + h / 2, z);
  }

  /** Gira a última peça adicionada em torno do eixo vertical que passa por (x, z). */
  rotateLast(ry, x, z) {
    if (ry && this.last) this.last.translate(-x, 0, -z).rotateY(ry).translate(x, 0, z);
    return this;
  }

  /**
   * Cria as malhas fundidas dentro de parent. options(material) pode devolver
   * { castShadow, receiveShadow, renderOrder, list } (list: array onde a malha também é guardada).
   */
  build(parent, options = () => ({})) {
    const meshes = [];
    for (const [material, list] of this.parts) {
      if (!list.length) continue;
      const geometry = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (list.length > 1) list.forEach(g => g.dispose());
      const mesh = new Mesh(geometry, material);
      const o = options(material) || {};
      mesh.castShadow = !!o.castShadow;
      mesh.receiveShadow = o.receiveShadow !== false;
      if (o.renderOrder) mesh.renderOrder = o.renderOrder;
      if (o.visible === false) mesh.visible = false;
      o.list?.push(mesh);
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.parts.clear();
    return meshes;
  }
}

function tiled(geometry, w, h, tile) {
  if (!tile) return geometry;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / tile, uv.getY(i) * h / tile);
  return geometry;
}

/** Textura desenhada num canvas (sRGB). repeat: quantas vezes se repete na peça. */
export function canvasTexture(width, height, draw, { repeat = [1, 1], wrap = true, anisotropy = 8 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d', CPU_CANVAS);
  draw(g, width, height);
  rasterize(g);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = wrap ? RepeatWrapping : ClampToEdgeWrapping;
  texture.repeat.set(repeat[0], repeat[1]);
  texture.anisotropy = anisotropy;
  return texture;
}

/**
 * Letreiro de neon sobre fundo transparente.
 * - mode 'tube': só os tubos (cor + núcleo claro). Serve de map e de emissiveMap: de dia, sem emissão,
 *   o tubo aparece apagado; à noite, aceso.
 * - mode 'halo': o mesmo traço borrado e largo, para um plano aditivo atrás (o brilho em volta).
 */
export function neonTextTexture(text, { width = 1024, height = 256, color = '#ff3b9a', size = 170, font = '"Arial Black", Arial, sans-serif', weight = 900, stroke = 0.1, mode = 'tube', lines = null } = {}) {
  return canvasTexture(width, height, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.font = `${weight} ${size}px ${font}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = g.lineCap = 'round';
    const rows = lines || [text], step = h / rows.length;
    const draw = fn => rows.forEach((row, i) => fn(row, w / 2, step * (i + 0.5)));
    if (mode === 'halo') {
      g.filter = `blur(${Math.round(size * 0.16)}px)`;
      g.strokeStyle = color;
      g.lineWidth = size * stroke * 3.2;
      draw((t, x, y) => g.strokeText(t, x, y));
      g.filter = 'none';
      return;
    }
    g.strokeStyle = color;
    g.lineWidth = size * stroke;
    draw((t, x, y) => g.strokeText(t, x, y));
    g.strokeStyle = 'rgba(255,236,248,0.95)';
    g.lineWidth = size * stroke * 0.38;
    draw((t, x, y) => g.strokeText(t, x, y));
  }, { wrap: false });
}

/** Placa com texto chapado (fundo e letras sólidos). */
export function signTexture(lines, { width = 512, height = 128, background = '#0b0b10', color = '#ffffff', font = 'bold 64px Arial, sans-serif', border = null } = {}) {
  return canvasTexture(width, height, (g, w, h) => {
    g.fillStyle = background;
    g.fillRect(0, 0, w, h);
    if (border) {
      const m = h * 0.07;
      g.strokeStyle = border, g.lineWidth = h * 0.05;
      g.strokeRect(m, m, w - 2 * m, h - 2 * m);
    }
    g.fillStyle = color;
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const list = [].concat(lines), step = h / (list.length + 1);
    list.forEach((line, i) => g.fillText(line, w / 2, step * (i + 1)));
  }, { wrap: false });
}

/** Gradiente radial suave (brilho no chão, halos): branco no centro, transparente na borda. */
export function radialGlowTexture(size = 128) {
  return canvasTexture(size, size, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  }, { wrap: false, anisotropy: 1 });
}

/** Facho de luz: forte em cima (v = 1), some embaixo, com bordas laterais suaves. */
export function beamTexture() {
  return canvasTexture(64, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const fade = Math.pow(1 - y / (h - 1), 1.6);           // topo da imagem (y = 0) forte
      for (let x = 0; x < w; x++) {
        const across = 1 - Math.pow(Math.abs(x / (w - 1) * 2 - 1), 2.2);
        const a = Math.max(0, Math.min(1, fade * across));
        const k = (y * w + x) * 4;
        img.data[k] = img.data[k + 1] = img.data[k + 2] = 255;
        img.data[k + 3] = a * 255;
      }
    }
    g.putImageData(img, 0, 0);
  }, { wrap: false, anisotropy: 1 });
}

/** Ruído granulado (asfalto, concreto). */
export function noise(g, w, h, base, count, alpha, size = 2) {
  if (size === 2) return noiseFill(g, w, h, base, count, alpha);
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let k = 0; k < count; k++) {
    const s = (Math.random() * 255) | 0;
    g.fillStyle = `rgba(${s},${s},${s},${alpha})`;
    g.fillRect(Math.random() * w, Math.random() * h, size, size);
  }
}

/** Torna estáticos (matrizes calculadas uma vez) todos os filhos de root, menos os de `except`. */
export function freezeTree(root, except = new Set()) {
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (o === root) return;
    for (let p = o; p; p = p.parent) if (except.has(p)) return;
    o.matrixAutoUpdate = false;
  });
}
