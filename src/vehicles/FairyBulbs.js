import { BufferGeometry, Color, CustomBlending, Float32BufferAttribute, Group, LineSegments, Matrix4, OneFactor, OneMinusSrcAlphaFactor, Points, ShaderMaterial, Vector2 } from 'three';
import { FAIRY_EFFECTS, parseFairyLights, placeBulbs } from './FairyLights.js';
import { lodsOf } from './GeometryLods.js';
import { RENDER_LAYERS } from '../utils/Constants.js';

/**
 * Desenho das lâmpadas de pisca-pisca: um ponto por lâmpada (bulbo e brilho no mesmo ponto), todas numa chamada de desenho,
 * e o fio em outra. Não há luz de verdade na cena; o piscar é feito no shader, pelo relógio, sem mexer em nenhum buffer.
 */
const MAX_COLORS = 6, MAX_PARTS = 8;
const _size = new Vector2();

const VERTEX = `
  attribute vec3 aNormal;
  attribute float aPart, aSeq, aSeed;
  uniform mat4 uParts[${MAX_PARTS}];
  uniform vec3 uColors[${MAX_COLORS}];
  uniform float uTime, uSize, uHeight, uCount, uEffect, uPush, uFacing;
  varying vec3 vColor;
  varying float vOn, vFade;
  void main() {
    mat4 part = uParts[int(aPart + 0.5)];
    vec4 mv = modelViewMatrix * part * vec4(position, 1.0);
    vec3 eye = normalize(mv.xyz), n = normalize(normalMatrix * mat3(part) * aNormal);
    float k = floor(fract(aSeed * 7.31 + aSeq * 0.618) * uCount);
    vColor = uColors[int(min(k, uCount - 1.0) + 0.5)];
    float on = 1.0;
    if (uEffect > 2.5) on = smoothstep(0.35, 0.6, fract(aSeq * 0.125 - uTime * 0.9)) * (1.0 - smoothstep(0.93, 1.0, fract(aSeq * 0.125 - uTime * 0.9)));
    else if (uEffect > 1.5) on = 0.12 + 0.88 * smoothstep(-0.55, 0.75, sin(uTime * 1.7 + k * 6.2832 / max(uCount, 3.0) + aSeed * 0.9));
    else if (uEffect > 0.5) { float t = fract(uTime * (0.45 + 0.35 * aSeed) + aSeed * 13.7); on = smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(0.66, 0.74, t)); }
    vOn = on;
    // de costas para a câmera a lâmpada fica escondida pela própria peça (chapa fina não segura o brilho)
    vFade = mix(1.0, smoothstep(-0.12, 0.12, -dot(n, eye)), uFacing);
    mv.xyz -= eye * uPush;                       // o brilho passa por cima da curva da lataria, em vez de ser cortado por ela
    gl_Position = projectionMatrix * mv;
    float px = uSize * projectionMatrix[1][1] * uHeight * 0.5 / max(-mv.z, 0.01);
    gl_PointSize = clamp(px, 2.0, 256.0);
    vFade *= min(1.0, px / 2.0);                 // longe: menor que um ponto, mais fraca (e não maior)
    if (vFade < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const FRAGMENT = `
  uniform float uGlow, uShade;
  varying vec3 vColor;
  varying float vOn, vFade;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float bulb = 1.0 - smoothstep(0.17, 0.24, d), halo = pow(1.0 - d, 2.6) * uGlow;
    vec3 lit = mix(vColor, vec3(1.0), 0.6 * (1.0 - smoothstep(0.0, 0.13, d)));
    float glow = halo * vOn * (1.0 - bulb);
    vec3 color = bulb * mix(vColor * 0.16, lit, vOn) + vColor * glow;
    // cor já multiplicada: o bulbo cobre a pintura; o brilho escurece e tinge o que está atrás (só somar deixaria o
    // carro branco sem cor; ao vivo é a vista, ofuscada pelas lâmpadas, que vê a pintura mais escura)
    gl_FragColor = vec4(color * vFade, max(bulb * 0.95, max(glow * 0.85, (1.0 - d) * uShade)) * vFade);
    #include <colorspace_fragment>
  }`;
const WIRE_VERTEX = `
  attribute float aPart;
  uniform mat4 uParts[${MAX_PARTS}];
  varying float vFade;
  void main() {
    vec4 mv = modelViewMatrix * uParts[int(aPart + 0.5)] * vec4(position, 1.0);
    mv.xyz -= normalize(mv.xyz) * 0.012;
    vFade = 1.0 - smoothstep(4.0, 11.0, -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const WIRE_FRAGMENT = 'varying float vFade; void main() { gl_FragColor = vec4(0.004, 0.02, 0.008, 0.75 * vFade); }';

/**
 * Lâmpadas prontas para a cena: { points, wires, setStyle, setNight, parts, dispose }.
 * @param data { count, position, normal, part, seq, wires } (placeBulbs ou uma lista feita à mão)
 * @param size m: diâmetro do brilho (o bulbo tem 1/5 disso); push: m à frente da superfície
 */
export function createBulbs(data, { size = 0.155, push = 0.05, facing = true } = {}) {
  const g = new BufferGeometry(), n = data.count, seed = Float32Array.from({ length: n }, (_, i) => { const x = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); });
  g.setAttribute('position', new Float32BufferAttribute(data.position, 3));
  g.setAttribute('aNormal', new Float32BufferAttribute(data.normal, 3));
  g.setAttribute('aPart', new Float32BufferAttribute(data.part || new Float32Array(n), 1));
  g.setAttribute('aSeq', new Float32BufferAttribute(data.seq, 1));
  g.setAttribute('aSeed', new Float32BufferAttribute(seed, 1));
  g.computeBoundingSphere();
  g.boundingSphere.radius += 0.8;                // portas e capô abertos saem do volume
  const parts = Array.from({ length: MAX_PARTS }, () => new Matrix4());
  const uniforms = {
    uParts: { value: parts }, uColors: { value: Array.from({ length: MAX_COLORS }, () => new Color()) }, uCount: { value: 1 }, uEffect: { value: 1 },
    uTime: { value: 0 }, uSize: { value: size }, uHeight: { value: 720 }, uPush: { value: push }, uFacing: { value: facing ? 1 : 0 }, uGlow: { value: 1 }, uShade: { value: 0 },
  };
  const material = new ShaderMaterial({
    uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
  });
  const points = new Points(g, material);
  points.name = 'PiscaPisca';
  points.renderOrder = 4;
  points.raycast = () => {};                     // clicar na lataria continua escolhendo a peça
  points.onBeforeRender = renderer => {
    const target = renderer.getRenderTarget();
    uniforms.uHeight.value = target ? target.height : renderer.getDrawingBufferSize(_size).y;
    uniforms.uTime.value = performance.now() / 1000 % 3600;
    material.uniformsNeedUpdate = true;
  };
  let wires = null;
  if (data.wires?.length) {
    const w = new BufferGeometry();
    w.setAttribute('position', g.attributes.position), w.setAttribute('aPart', g.attributes.aPart), w.setIndex(data.wires);
    w.boundingSphere = g.boundingSphere;
    wires = new LineSegments(w, new ShaderMaterial({ uniforms: { uParts: uniforms.uParts }, vertexShader: WIRE_VERTEX, fragmentShader: WIRE_FRAGMENT, transparent: true, depthWrite: false }));
    wires.name = 'PiscaPiscaFio';
    wires.renderOrder = 3;
    wires.raycast = () => {};
  }
  return {
    points, wires, parts,
    setStyle(value) {
      const style = parseFairyLights(value);
      if (!style) return;
      style.colors.colors.forEach((c, i) => uniforms.uColors.value[i].set(c));
      uniforms.uCount.value = style.colors.colors.length;
      uniforms.uEffect.value = FAIRY_EFFECTS.indexOf(style.effect);
    },
    /** De dia o brilho em volta some no sol; o bulbo continua colorido. */
    setNight(night) { uniforms.uGlow.value = night ? 0.95 : 0.4, uniforms.uShade.value = facing ? (night ? 0.62 : 0.2) : 0; },
    dispose() { g.dispose(), material.dispose(), wires?.geometry.dispose(), wires?.material.dispose(); },
  };
}

// ------------------------------------------------------------------ carros
const cache = new Map();                         // modelo + peças montadas -> lâmpadas (iguais em todos os carros assim)
const CACHE_MAX = 24;
const LOD = 2;                                   // malha com erro de 3 mm: sobra para achar a lataria

/** Pisca-pisca de um Vehicle: as lâmpadas acompanham a lataria do modelo com o body-kit do momento, as portas e o capô. */
export class CarFairyLights {
  constructor(vehicle) {
    this.vehicle = vehicle;
    this.group = new Group();
    this.group.name = 'PiscaPiscaDoCarro';
    this.group.userData.dynamic = true;          // fora da versão fundida do carro (CarBake.js)
    this.style = null;
    this.night = false;
    this.key = null;
    this.bulbs = null;
    this.moved = false;
  }

  /** @param style "cores:efeito" ou null para tirar */
  set(style) {
    this.style = parseFairyLights(style) ? style : null;
    this.group.visible = !!this.style;
    if (!this.style) return;
    this.#build();
    this.bulbs.setStyle(this.style);
  }

  setNight(night) {
    this.night = !!night;
    this.bulbs?.setNight(this.night);
  }

  /** Portas e capô: só há contas enquanto algum está aberto. */
  update() {
    const { openings } = this.vehicle;
    if (!this.style || !this.bulbs || (!openings.anyOpen && !this.moved)) return;
    this.moved = openings.anyOpen;
    openings.list.forEach((o, i) => { if (i + 1 < MAX_PARTS) this.bulbs.parts[i + 1].multiplyMatrices(this.#toModel(o.group), this.rest[i]); });
  }

  #toModel(node) {
    const m = new Matrix4();
    for (let o = node; o && o !== this.vehicle.model; o = o.parent) o.updateMatrix(), m.premultiply(o.matrix);
    return m;
  }

  #build() {
    const { vehicle } = this, kit = vehicle.bodyKit.filter(k => k.objects.some(o => o.visible && (o.isMesh || o.children.length)));
    const key = [vehicle.config.name, ...kit.map(k => k.id), kit.some(k => k.span) ? (vehicle.rideDrop || 0).toFixed(3) : ''].join('|');
    if (key === this.key) return;
    this.#clear();
    this.key = key;
    // medido com tudo fechado
    const list = vehicle.openings.list, turn = list.map(o => o.group.rotation[o.axis]);
    for (const o of list) o.group.rotation[o.axis] = 0;
    this.rest = list.map(o => this.#toModel(o.group).invert());
    let data = cache.get(key);
    if (!data) {
      data = placeBulbs(this.#surfaces());
      cache.set(key, data);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    }
    list.forEach((o, i) => { o.group.rotation[o.axis] = turn[i]; });
    vehicle.model.updateMatrixWorld(true);
    this.bulbs = createBulbs(data);
    this.bulbs.setNight(this.night);
    this.group.add(...[this.bulbs.points, this.bulbs.wires].filter(Boolean));
    this.group.traverse(o => o.layers.set(RENDER_LAYERS.VEHICLE));
    this.moved = true;                           // refaz as matrizes no próximo quadro
    this.update();
  }

  /** Malhas visíveis do carro, no referencial da carroceria, com a peça que as move e se são lataria. */
  #surfaces() {
    const { model, config, openings, steeringWheel, extraWheels } = this.vehicle, out = [], own = new Set([steeringWheel, ...extraWheels.map(w => w.pivot), this.group]);
    const groups = new Map(openings.list.map((o, i) => [o.group, i + 1]));
    const visit = (node, matrix, part) => {
      if ((!node.visible && node !== model) || own.has(node) || node.userData.dynamic || node.userData.baked || node.userData.isCharacter) return;
      let m = matrix;
      if (node !== model) node.updateMatrix(), m = matrix.clone().multiply(node.matrix);
      if (groups.has(node)) part = groups.get(node);
      if (node.isMesh) {
        const material = [].concat(node.material)[0], name = material.name, paint = config.paintMaterial;
        // sem material de pintura (caminhão, com a cor na textura), vale tudo que não é vidro
        // também as peças pintáveis de outro material (para-choque de borracha) e as do body-kit
        const solid = !/Vidro|Glass/i.test(name) && !material.transparent;
        out.push(surface(node.geometry, m, solid && ((paint ? name === paint : !!material.map) || name === node.userData.customizablePart?.materialName || !!node.userData.bodyKit), part));
      }
      for (const c of node.children) visit(c, m, part);
    };
    visit(model, new Matrix4(), 0);
    return out;
  }

  #clear() {
    this.bulbs?.dispose();
    this.bulbs = null;
    this.group.clear();
  }

  dispose() {
    this.#clear();
    this.group.removeFromParent();
  }
}

function surface(geometry, matrix, paint, part) {
  const P = geometry.attributes.position, positions = new Float32Array(P.count * 3), e = matrix.elements;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    for (let k = 0; k < 3; k++) positions[i * 3 + k] = e[k] * x + e[k + 4] * y + e[k + 8] * z + e[k + 12];
  }
  const index = lodsOf(geometry)?.[LOD] || geometry.index?.array || Uint32Array.from({ length: P.count }, (_, i) => i);
  return { positions, index, paint, part };
}
