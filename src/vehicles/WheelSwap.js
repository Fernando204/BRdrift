import { Group, Box3, Vector3 } from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';

/**
 * Troca de rodas, comum ao carro (Vehicle), aos eixos extras do caminhão e à carreta (TrailerRig).
 * Cada roda fica num pivô (Group no centro dela): a roda original é filha do pivô e gira em x; a roda da
 * biblioteca é redimensionada para o raio e a largura do pneu original e espelhada no lado direito (x negativo).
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

/** Monta o desenho da biblioteca (ou volta à original com design null) numa roda já medida. */
export function swapWheel(w, design) {
  if (w.custom) {
    w.custom.traverse(o => { if (o.isMesh) o.material.dispose(); });
    w.custom.removeFromParent();
    w.custom = null;
  }
  w.original.visible = !design;
  const spin = w.wheel.rotation.x;
  w.wheel = w.original;
  if (!design) return;
  const box = design.box, size = box.getSize(_size), c = box.getCenter(new Vector3());
  const radius = Math.max(size.y, size.z) / 2, sr = w.fit.radius / radius, sx = w.fit.width / size.x;
  const mirror = w.pivot.position.x >= 0 ? 1 : -1;   // modelo = roda esquerda (+x); lado direito: espelha
  const model = design.node.clone(true);
  model.position.set(w.fit.cx - c.x * sx * mirror, -c.y * sr, -c.z * sr);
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
