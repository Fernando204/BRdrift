import {
  AddEquation, BufferGeometry, CustomBlending, DoubleSide, Float32BufferAttribute, FrontSide, Mesh, MeshBasicMaterial, MultiplyBlending,
  OneFactor, OneMinusSrcColorFactor, Vector3,
} from 'three';

/**
 * Lentes de farol e lanterna. Nos modelos elas usam "transmission" (refração), que no Three.js redesenha todos os objetos
 * opacos da passada dos carros numa segunda textura, com antisserrilhado, a cada quadro: uma lente encarece o trânsito
 * inteiro. A lente é fina (thickness 0), então a refração não desloca nada; o que se vê é
 *
 *     o que está atrás × cor da lente × transmission  +  brilho e luz própria da lente
 *
 * e isso são duas camadas comuns com a mesma geometria: uma que multiplica o fundo e outra que soma o brilho. Antes delas, uma
 * malha só de profundidade com todas as lentes faz valer apenas a da frente (como antes: uma lente nunca aparecia atrás de outra).
 */
export const LENS_ORDER = 0.5;        // depois dos opacos, antes dos vidros do carro (renderOrder 2)

/**
 * Prepara os vidros e lentes de um objeto (carro inteiro ou modelo do trânsito): troca a refração pelas duas camadas e faz os
 * transparentes de duas faces serem desenhados uma vez só (o Three.js os desenha em duas passadas, trocando o shader entre
 * elas). Os materiais são alterados: passe cópias, não os do modelo carregado. O material da malha continua o mesmo objeto
 * (é o que acende com os faróis, freios e setas). Devolve as geometrias criadas, para quem é dono do objeto liberar.
 */
export function prepareGlass(root) {
  const lenses = [], tints = new Map();
  root.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (m.transmission > 0 || tints.has(m)) {
        if (!tints.has(m)) tints.set(m, convert(m));
        if (tints.get(m) && !Array.isArray(o.material)) lenses.push(o);
      } else if (m.transparent) m.forceSinglePass = true;
    }
  });
  if (!lenses.length) return [];
  const created = [], depth = lensDepthMaterial();
  for (const parent of new Set(lenses.map(l => l.parent))) {
    const front = new Mesh(positionsOf(lenses.filter(l => l.parent === parent)), depth);
    front.raycast = () => {};
    front.userData.lensLayer = true;
    front.name = 'LenteProfundidade';
    front.renderOrder = LENS_ORDER - 0.1;
    parent.add(front);
    created.push(front.geometry);
  }
  for (const mesh of lenses) {
    const layer = new Mesh(mesh.geometry, tints.get(mesh.material));
    layer.name = 'LenteTinta';
    layer.renderOrder = LENS_ORDER;
    layer.raycast = () => {};
    layer.userData.lensLayer = true;
    mesh.renderOrder = LENS_ORDER + 0.1;
    mesh.userData.lens = { tint: layer.material.color, solid: layer.material.userData.solid };
    layer.position.copy(mesh.position), layer.quaternion.copy(mesh.quaternion), layer.scale.copy(mesh.scale);
    mesh.parent.add(layer);
  }
  return created;
}

/** Só profundidade: faz valer apenas a superfície da frente entre todas as lentes. */
export const lensDepthMaterial = () => new MeshBasicMaterial({
  name: 'Lente_Profundidade', colorWrite: false, transparent: true, side: DoubleSide, forceSinglePass: true, fog: false,
  polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
});

/** Multiplica o que está atrás pela cor (vertexColors: a de cada vértice, para várias lentes numa malha só). */
export const lensTintMaterial = (color, vertexColors = false) => new MeshBasicMaterial({
  name: 'Lente_Tinta', color, vertexColors, side: DoubleSide, forceSinglePass: true, transparent: true, blending: MultiplyBlending,
  depthWrite: false, toneMapped: false, fog: false,
});

/** Uma geometria só com as posições das malhas (que têm o mesmo pai), no referencial do pai. */
function positionsOf(meshes) {
  const out = [], v = new Vector3();
  for (const mesh of meshes) {
    const { index, attributes: { position } } = mesh.geometry;
    mesh.updateMatrix();
    for (let i = 0, n = index ? index.count : position.count; i < n; i++) {
      v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrix);
      out.push(v.x, v.y, v.z);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(out, 3));
  return geometry;
}

/** Tira a refração do material; devolve o da camada que tinge, ou null se a lente já era translúcida no modelo. */
function convert(m) {
  const t = m.transmission;
  m.transmission = 0;
  m.forceSinglePass = true;
  m.needsUpdate = true;
  if (m.transparent && m.opacity < 1) return null;
  // com duas faces a luz atravessava a lente duas vezes: tinge em dobro, e a luz própria da face de trás soma à da frente
  const through = m.color.clone().multiplyScalar(t), twice = m.side === DoubleSide;
  if (twice && m.emissive) m.emissive.setRGB(m.emissive.r * (1 + through.r), m.emissive.g * (1 + through.g), m.emissive.b * (1 + through.b));
  const tint = lensTintMaterial(twice ? through.clone().multiply(through) : through);
  tint.side = m.side;
  // de longe a lente é uma superfície opaca (CarBake.js): a cor dela com o interior claro atrás
  tint.userData.solid = m.color.clone().multiplyScalar(0.55);
  m.color.multiplyScalar(1 - t);
  // a soma é feita na imagem já em sRGB: "screen" (a + b − ab) chega perto da soma de luz de verdade; somar puro estouraria.
  // Só a face de fora brilha (a lente é uma casca fechada: as duas faces dobrariam o reflexo)
  Object.assign(m, { transparent: true, shadowSide: m.side, side: FrontSide, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcColorFactor, depthWrite: false });
  return tint;
}
