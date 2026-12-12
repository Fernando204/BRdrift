import { Mesh, MeshStandardMaterial, BoxGeometry, Color } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Lanternas acrescentadas por configuração (config.lamps / config.trailer.lamps) a modelos que não trazem as próprias
 * (o caminhão): caixas finas com material emissivo, uma malha por tipo. Cada lâmpada: { k, p: [x, y, z], s: [l, a, p] }
 * e é espelhada para o outro lado (x negativo). Tipos: head (farol), ind (seta: x > 0 é o lado esquerdo, como nos
 * outros carros), tail (lanterna/freio), rev (ré).
 */
const KINDS = {
  head: { color: 0xd8d8d0, emissive: 0xfff2d6, base: 0.05 },
  ind: { color: 0x8a4a06, emissive: 0xff5a00, base: 0 },
  tail: { color: 0x5a0808, emissive: 0xff1010, base: 0.15 },
  rev: { color: 0xcfcfcf, emissive: 0xffffff, base: 0 },
};

/** Devolve { meshes, geometries, materials: { head, reverse, tail: [], indicators: { L, R } } }; o chamador põe as malhas no modelo. */
export function buildLamps(specs) {
  const parts = { head: [], indL: [], indR: [], tail: [], rev: [] };
  for (const sp of specs) {
    const sides = sp.p[0] === 0 ? [1] : [1, -1];
    for (const side of sides) {
      const geo = new BoxGeometry(sp.s[0], sp.s[1], sp.s[2]);
      geo.translate(sp.p[0] * side, sp.p[1], sp.p[2]);
      const key = sp.k === 'ind' ? (side > 0 ? 'indL' : 'indR') : sp.k;
      parts[key].push(geo);
    }
  }
  const out = { meshes: [], geometries: [], materials: { tail: [], indicators: {} } };
  const make = (key, kind, assign) => {
    if (!parts[key].length) return;
    const K = KINDS[kind];
    const material = new MeshStandardMaterial({ color: K.color, emissive: new Color(K.emissive), emissiveIntensity: K.base, roughness: 0.3, metalness: 0.1 });
    const geometry = mergeGeometries(parts[key], false);
    parts[key].forEach(g => g.dispose());
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = false;
    out.meshes.push(mesh);
    out.geometries.push(geometry);
    assign(material);
  };
  make('head', 'head', m => { out.materials.head = m; });
  make('indL', 'ind', m => { out.materials.indicators.L = m; });
  make('indR', 'ind', m => { out.materials.indicators.R = m; });
  make('tail', 'tail', m => { out.materials.tail.push(m); });
  make('rev', 'rev', m => { out.materials.reverse = m; });
  return out;
}

/** Acende as lanternas conforme o estado (mesmas intensidades dos carros do jogo). */
export function driveLamps(m, { brake, lights, reverse, left, right }) {
  for (const t of m.tail) t.emissiveIntensity = brake ? 3 : lights ? 0.7 : 0.15;
  if (m.head) m.head.emissiveIntensity = [0.05, 2.5, 4][lights];
  if (m.reverse) m.reverse.emissiveIntensity = reverse ? 2 : 0;
  if (m.indicators.L) m.indicators.L.emissiveIntensity = left ? 4 : 0;
  if (m.indicators.R) m.indicators.R.emissiveIntensity = right ? 4 : 0;
}
