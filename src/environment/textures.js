import { CanvasTexture, SRGBColorSpace, RepeatWrapping } from 'three';

/**
 * Texturas desenhadas uma vez: canvas na CPU. No acelerado, o navegador compila programas próprios no primeiro uso de cada tipo de
 * traço e segura o processo da placa de vídeo inteiro (até 170 ms sem um quadro, com o jogo rodando).
 */
export const CPU_CANVAS = Object.freeze({ willReadFrequently: true });

/** Pinta já o que foi desenhado: o navegador deixaria para o fim do quadro, onde o ritmo da montagem (Pacer.js) não vê o tempo passar. */
export function rasterize(g) {
  g.getImageData?.(0, 0, 1, 1);
}

/**
 * Textura procedural desenhada num canvas (o jogo não usa imagens externas).
 * Cada textura pertence ao objeto que a criou e é liberada junto com ele.
 */
export function createCanvasTexture(width, height, draw, repeatX = 1, repeatY = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d', CPU_CANVAS);
  draw(g, width, height);
  rasterize(g);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  return tex;
}

const pool = new Map();
/**
 * Textura igual em todos os mapas (asfalto, calçadas, letreiros): desenhada e mandada à GPU uma vez só, e usada por todos. Descartar
 * um mapa não a solta, porque o próximo e os guardados usam a mesma.
 */
export function sharedTexture(key, create) {
  let t = pool.get(key);
  if (!t) pool.set(key, t = create()), t.dispose = () => {};
  return t;
}

/**
 * Fundo com granulado (asfalto, terra, calçada): `count` pontos de 2 x 2 px, cinzas ao acaso com a opacidade `alpha`.
 * Feito direto nos pixels: milhares de fillRect custavam ~15 ms aqui e outro tanto na GPU, por textura.
 */
export function noiseFill(g, w, h, base, count, alpha) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  if (g.fillStyle[0] !== '#' || !g.putImageData) return noiseOver(g, w, h, count, alpha);      // sobre o que já está desenhado
  const img = new Uint8ClampedArray(w * h * 4);
  const [r, gr, b] = rgbOf(g.fillStyle), px = new Float32Array(w * h * 3);
  for (let i = 0; i < px.length; i += 3) px[i] = r, px[i + 1] = gr, px[i + 2] = b;
  for (let k = 0; k < count; k++) {
    const s = (Math.random() * 255) | 0, x = Math.random() * w, y = Math.random() * h, x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
    for (let j = 0; j < 3; j++) {               // posição fracionária: o ponto cobre em parte as bordas, como no canvas
      const cy = j === 0 ? 1 - fy : j === 1 ? 1 : fy, row = y0 + j;
      if (row >= h) break;
      for (let i = 0; i < 3; i++) {
        const col = x0 + i;
        if (col >= w) break;
        const a = alpha * cy * (i === 0 ? 1 - fx : i === 1 ? 1 : fx), at = (row * w + col) * 3;
        px[at] += (s - px[at]) * a, px[at + 1] += (s - px[at + 1]) * a, px[at + 2] += (s - px[at + 2]) * a;
      }
    }
  }
  for (let i = 0, j = 0; j < px.length; i += 4, j += 3) img[i] = px[j], img[i + 1] = px[j + 1], img[i + 2] = px[j + 2], img[i + 3] = 255;
  g.putImageData(new ImageData(img, w, h), 0, 0);
}

function noiseOver(g, w, h, count, alpha) {
  for (let k = 0; k < count; k++) {
    const s = (Math.random() * 255) | 0;
    g.fillStyle = `rgba(${s},${s},${s},${alpha})`;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

/** '#rrggbb' (o canvas normaliza assim toda cor opaca) -> [r, g, b]. */
const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
