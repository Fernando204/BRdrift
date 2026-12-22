import { Group, Box3, Matrix4, Mesh, Vector3 } from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { tireSize } from './WheelSize.js';
import { toFloatGeometry } from './Vehicle.js';
import { lightMaterial } from './CityLight.js';
import { paintMaterial } from './Finishes.js';

/**
 * Troca de rodas, comum ao carro (Vehicle), aos eixos extras do caminhão e à carreta (TrailerRig).
 * Cada roda fica num pivô (Group no centro dela): a roda original é filha do pivô e gira em x; a roda da
 * biblioteca é redimensionada para o raio e a largura do pneu original e espelhada no lado direito (x negativo).
 * Com um aro escolhido (WheelSize.js), a original ou a da biblioteca é refeita com o diâmetro e o pneu daquela medida.
 */
const _size = new Vector3(), _center = new Vector3();

/**
 * Põe a roda (origem no centro) dentro de um pivô no mesmo lugar e no mesmo pai.
 * @returns { pivot, wheel, original, custom: null }
 */
export function wrapWheel(wheel) {
  const pivot = new Group();
  pivot.position.copy(wheel.position);
  wheel.parent.add(pivot);
  wheel.position.set(0, 0, 0);
  pivot.add(wheel);
  return { pivot, wheel, original: wheel, custom: null };
}

/** Medidas do pneu original (raio, largura e centro no eixo, em relação ao pivô), no referencial do pai do pivô. */
export function measureWheel(w) {
  w.pivot.parent.updateMatrixWorld(true);
  const box = new Box3().setFromObject(w.original), inv = w.pivot.parent.matrixWorld.clone().invert();
  box.applyMatrix4(inv).getSize(_size);
  w.fit = { radius: Math.max(_size.y, _size.z) / 2, width: _size.x, cx: box.getCenter(_center).x - w.pivot.position.x };
  return w.fit;
}

/**
 * Monta o desenho da biblioteca (ou volta à original com design null) numa roda já medida.
 * @param rim aro em polegadas (null: o conjunto com o diâmetro de fábrica, na proporção do próprio desenho)
 */
export function swapWheel(w, design, rim = null, config = null) {
  unpaint(w);
  if (w.custom) {
    w.custom.traverse(o => { if (o.isMesh) o.material.dispose(), w.resized && o.geometry.dispose(); });
    w.custom.removeFromParent();
    w.custom = null;
  }
  w.resized = false;
  w.radius = w.fit.radius;
  w.original.visible = !design && !rim;
  const spin = w.wheel.rotation.x;
  w.wheel = w.original;
  if (!design && !rim) return;
  const side = w.pivot.position.x >= 0 ? 1 : -1, fit = w.fit;
  const mirror = design ? side : 1;   // modelo da biblioteca = roda esquerda (+x), espelhada no lado direito; a original já é a do lado dela
  const tire = tireSize(config, rim);
  let node, c, radius, width, grow = 1, cx = fit.cx;
  if (design) {
    const size = design.box.getSize(_size);
    node = design.node, c = design.box.getCenter(new Vector3()), radius = Math.max(size.y, size.z) / 2, width = size.x;
  } else node = w.original, c = new Vector3(fit.cx, 0, 0), radius = fit.radius, width = fit.width;
  if (rim) {
    w.radius = fit.radius * tire.ratio, grow = tire.widthRatio;
    cx -= side * fit.width * (grow - 1) / 2;         // o pneu mais largo cresce para dentro: a face não passa do para-lama
    // a original guarda a proporção do modelo dela; a da biblioteca vai para o diâmetro do aro escolhido
    const flange = design ? design.flange : config.wheelSize.flange;
    const to = design ? radius * tire.flange / w.radius : radius - (radius - flange) * tire.sidewall / tire.ratio;
    node = design ? resizedDesign(design, radius, to) : resizeOriginal(w, radius, flange, to);
    w.resized = !design;                             // só as geometrias da original são desta roda
  }
  const sr = w.radius / radius, sx = fit.width * grow / width;
  const model = design ? node.clone(true) : node;
  model.position.set(cx - c.x * sx * mirror, -c.y * sr, -c.z * sr);
  model.rotation.set(0, 0, 0);
  model.scale.set(sx * mirror, sr, sr);
  const holder = new Group();
  holder.add(model);
  holder.rotation.x = spin;
  holder.traverse(o => {
    o.layers.set(RENDER_LAYERS.VEHICLE);
    if (o.isMesh) {
      o.material = o.material.clone();   // materiais próprios (o dispose do carro não afeta a biblioteca)
      o.castShadow = o.receiveShadow = true;
    }
  });
  w.pivot.add(holder);
  w.custom = w.wheel = holder;
}

// ------------------------------------------------------------------ cor

const RIM_MATERIAL = /^(Aro(_(?!Diamantado)|$)|Roda_Liga|Aco_Pintado|Calota|rims?_)/;

/** Material do aro: o que cobre mais triângulos (raios e disco). Lábio polido, parafusos, pneu e freio ficam como são. */
export function rimMaterial(node) {
  const size = new Map();
  node.traverse(o => {
    if (o.isMesh && !o.userData.baked && RIM_MATERIAL.test(o.material.name)) size.set(o.material.name, (size.get(o.material.name) || 0) + (o.geometry.index?.count ?? o.geometry.attributes.position.count));
  });
  return [...size].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

/** Pinta o aro da roda montada (hex null: a cor do modelo). Rodas sem material próprio de aro ficam como são. */
export function paintWheel(w, hex) {
  if (w.paint && (!hex || w.paint.node !== w.wheel)) unpaint(w);
  if (!hex) return;
  if (!w.paint) {
    const name = rimMaterial(w.wheel), meshes = [];
    if (!name) return;
    w.wheel.traverse(o => { if (o.isMesh && !o.userData.baked && o.material.name === name) meshes.push(o); });
    const stock = meshes[0].material, material = stock.clone();   // a original divide o material com as outras rodas
    material.map = null;                                          // a textura traz a cor de fábrica
    material.metalness = Math.min(stock.metalness, 0.35), material.roughness = 0.3;
    lightMaterial(material);
    for (const mesh of meshes) mesh.material = material;
    w.paint = { node: w.wheel, meshes, stock, material };
  }
  paintMaterial(w.paint.material, hex);
}

function unpaint(w) {
  if (!w.paint) return;
  for (const mesh of w.paint.meshes) mesh.material = w.paint.stock;
  w.paint.material.dispose();
  w.paint = null;
}

/** Desenho da biblioteca com outra proporção de aro: feito uma vez e dividido entre as rodas e os carros que o usam. */
function resizedDesign(design, radius, to) {
  const key = Math.round(to / radius * 500), cache = design.sizes ||= new Map();
  if (!cache.has(key)) cache.set(key, resizeWheel(design.node, design.node, radius, design.flange, key / 500 * radius));
  return cache.get(key);
}

/** A roda original refeita no referencial do pivô (sem o giro em que ela está). */
function resizeOriginal(w, radius, flange, to) {
  const spin = w.original.rotation.x;
  w.original.rotation.x = 0;
  const out = resizeWheel(w.original, w.pivot, radius, flange, to);
  w.original.rotation.x = spin;
  return out;
}

const _m = new Matrix4(), _p = new Vector3(), _n = new Vector3();

/**
 * Cópia da roda com outra proporção: até a aba do aro (raio `flange`) tudo cresce ou encolhe por igual (raios, disco, cubo); dali
 * até a banda de rodagem é o flanco do pneu que estica ou achata. O raio de fora não muda (quem monta escala o conjunto).
 * As geometrias devolvidas são novas: quem chama as libera.
 * @param frame nó em que a roda está centrada, com o eixo em x
 * @param to raio da aba do aro na roda nova
 */
function resizeWheel(node, frame, radius, flange, to) {
  const out = new Group(), inner = to / flange, outer = (radius - to) / (radius - flange);
  frame.updateMatrixWorld(true);
  const inv = frame.matrixWorld.clone().invert();
  node.traverse(o => {
    if (!o.isMesh) return;
    const geometry = toFloatGeometry(o.geometry), { position, normal } = geometry.attributes;
    geometry.applyMatrix4(_m.multiplyMatrices(inv, o.matrixWorld));
    for (let i = 0; i < position.count; i++) {
      _p.fromBufferAttribute(position, i);
      const r = Math.hypot(_p.y, _p.z), on = r > flange, r2 = on ? to + (r - flange) * outer : r * inner, k = r > 1e-6 ? r2 / r : inner;
      position.setXYZ(i, _p.x, _p.y * k, _p.z * k);
      if (!normal || r < 1e-6) continue;
      // normal: divide cada direção pelo quanto ela esticou (radial e tangencial; o eixo não muda)
      const c = _p.y / r, s = _p.z / r;
      _n.fromBufferAttribute(normal, i);
      const nr = (_n.y * c + _n.z * s) / (on ? outer : inner), nt = (_n.z * c - _n.y * s) / k;
      _n.set(_n.x, nr * c - nt * s, nr * s + nt * c).normalize();
      normal.setXYZ(i, _n.x, _n.y, _n.z);
    }
    geometry.boundingBox = geometry.boundingSphere = null;
    const mesh = new Mesh(geometry, o.material);
    mesh.name = o.name;
    mesh.visible = o.visible;
    out.add(mesh);
  });
  return out;
}
