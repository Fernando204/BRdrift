import { BufferAttribute, Group, Box3, Matrix4, Mesh, Vector3 } from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { tireSize } from './WheelSize.js';
import { toFloatGeometry } from './Vehicle.js';
import { lightMaterial } from './CityLight.js';
import { paintMaterial } from './Finishes.js';
import { releaseTire, tireGeometry, tireMaterial } from './TireDesigns.js';

/**
 * Troca de rodas, comum ao carro (Vehicle), aos eixos extras do caminhão e à carreta (TrailerRig).
 * Cada roda fica num pivô (Group no centro dela): a roda original é filha do pivô e gira em x; a roda da
 * biblioteca é redimensionada para o raio e a largura do pneu original e espelhada no lado direito (x negativo).
 * Com um aro escolhido (WheelSize.js), a original ou a da biblioteca é refeita com o diâmetro e o pneu daquela medida.
 * Com um modelo de pneu (TireDesigns.js), a borracha da roda montada dá lugar a ele, na mesma medida.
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
 * @param tire modelo de pneu (TIRE_DESIGNS) ou null: o que vem com a roda. Só o desenho: raio e largura não mudam
 */
export function swapWheel(w, design, rim = null, config = null, tire = null) {
  unpaint(w);
  if (w.custom) {
    dropTire(w);
    w.custom.traverse(o => { if (o.isMesh) o.material.dispose(), w.resized && o.geometry.dispose(); });
    for (const g of w.cut || []) g.dispose();
    w.custom.removeFromParent();
    w.custom = null;
  }
  w.resized = false;
  w.cut = null;
  w.radius = w.fit.radius;
  w.original.visible = !design && !rim && !tire;
  const spin = w.wheel.rotation.x;
  w.wheel = w.original;
  if (w.original.visible) return;
  const side = w.pivot.position.x >= 0 ? 1 : -1, fit = w.fit;
  const mirror = design ? side : 1;   // modelo da biblioteca = roda esquerda (+x), espelhada no lado direito; a original já é a do lado dela
  const size = tireSize(config, rim);
  let node, c, radius, width, grow = 1, cx = fit.cx;
  if (design) {
    design.box.getSize(_size);
    node = design.node, c = design.box.getCenter(new Vector3()), radius = Math.max(_size.y, _size.z) / 2, width = _size.x;
  } else node = w.original, c = new Vector3(fit.cx, 0, 0), radius = fit.radius, width = fit.width;
  let flange = design ? design.flange : config.wheelSize.flange;
  if (rim) {
    w.radius = fit.radius * size.ratio, grow = size.widthRatio;
    cx -= side * fit.width * (grow - 1) / 2;         // o pneu mais largo cresce para dentro: a face não passa do para-lama
    // a original guarda a proporção do modelo dela; a da biblioteca vai para o diâmetro do aro escolhido
    const to = design ? radius * size.flange / w.radius : radius - (radius - flange) * size.sidewall / size.ratio;
    node = design ? resizedDesign(design, radius, to) : resizeOriginal(w, radius, flange, to);
    w.resized = !design;                             // só as geometrias da original são desta roda
    flange = to;
  } else if (!design) {
    node = new Group();                              // a original de fábrica, sem o giro: só a borracha muda
    const copy = w.original.clone(true);
    copy.visible = true, copy.rotation.x = 0;
    node.add(copy);
  }
  const sr = w.radius / radius, sx = fit.width * grow / width;
  const model = design ? node.clone(true) : node;
  for (const o of model.getObjectsByProperty('isMesh', true)) if (o.userData.baked) o.removeFromParent();   // malhas da versão fundida (CarBake.js)
  model.position.set(cx - c.x * sx * mirror, -c.y * sr, -c.z * sr);
  model.rotation.set(0, 0, 0);
  model.scale.set(sx * mirror, sr, sr);
  const holder = new Group();
  holder.add(model);
  if (tire) mountTire(w, holder, tire, flange * sr);
  holder.rotation.x = spin;
  holder.traverse(o => {
    o.layers.set(RENDER_LAYERS.VEHICLE);
    if (o.isMesh) {
      if (o !== w.tire) o.material = o.material.clone();   // materiais próprios (o dispose do carro não afeta a biblioteca)
      lightMaterial(o.material);
      o.castShadow = o.receiveShadow = true;
    }
  });
  w.pivot.add(holder);
  w.custom = w.wheel = holder;
}

// ------------------------------------------------------------------ modelo de pneu

const RUBBER = /Pneu|Borracha|tyre|TireBlur/i;

/**
 * Tira a borracha da roda (o material dela ou, quando ele também cobre o aro, os triângulos fora da aba) e põe o modelo escolhido
 * com a mesma medida: raio e largura do pneu que saiu, assentado onde ele encontrava o aro.
 */
function mountTire(w, holder, id, flange) {
  holder.updateMatrixWorld(true);
  const meshes = holder.getObjectsByProperty('isMesh', true), box = { min: Infinity, max: -Infinity }, near = { min: Infinity, max: -Infinity };
  const measure = (geometry, matrix, list) => {
    for (const i of list) {
      _p.fromBufferAttribute(geometry.attributes.position, i).applyMatrix4(matrix);
      const r = Math.hypot(_p.y, _p.z), at = Math.abs(r - flange) < 0.012 ? near : null;
      box.min = Math.min(box.min, _p.x), box.max = Math.max(box.max, _p.x);
      if (at) at.min = Math.min(at.min, _p.x), at.max = Math.max(at.max, _p.x);
    }
  };
  w.cut = [];
  for (const mesh of meshes) {
    const { geometry } = mesh, P = geometry.attributes.position, list = geometry.index?.array ?? Uint32Array.from({ length: P.count }, (_, i) => i);
    if (RUBBER.test(mesh.material.name)) { measure(geometry, mesh.matrixWorld, list), mesh.removeFromParent(); continue; }
    const r = Float32Array.from({ length: P.count }, (_, i) => (_p.fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld), Math.hypot(_p.y, _p.z)));
    if (!list.some(i => r[i] > w.radius * 0.95)) continue;
    const keep = [], out = [];
    for (let i = 0; i < list.length; i += 3) (Math.min(r[list[i]], r[list[i + 1]], r[list[i + 2]]) > flange * 0.985 ? out : keep).push(list[i], list[i + 1], list[i + 2]);
    measure(geometry, mesh.matrixWorld, out);
    if (w.resized) geometry.dispose();
    mesh.geometry = geometry.clone().setIndex(new BufferAttribute(Uint32Array.from(keep), 1));
    w.cut.push(mesh.geometry);
  }
  const half = (box.max - box.min) / 2, seat = near.max > near.min ? (near.max - near.min) / 2 : half * 0.86;
  const fit = { radius: w.radius, bead: flange, seat: Math.min(Math.max(seat, half * 0.84), half * 0.97), half };
  const tire = new Mesh(tireGeometry(id, fit), tireMaterial(id, fit));
  tire.name = 'Pneu';
  tire.position.x = (box.min + box.max) / 2;
  holder.add(tire);
  w.tire = tire;
}

/** Solta o pneu escolhido (a malha é dividida entre as rodas; a textura sai da memória com a última). */
export function dropTire(w) {
  if (!w.tire) return;
  releaseTire(w.tire.material);
  w.tire.material.dispose();
  w.tire.removeFromParent();
  w.tire = null;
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
    if (!o.isMesh || o.userData.baked) return;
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
