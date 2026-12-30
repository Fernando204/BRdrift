import { Group, Mesh, MeshStandardMaterial, TorusGeometry, CylinderGeometry, Vector2, Vector3, Quaternion, Color, SpotLight, DoubleSide, Float32BufferAttribute, BufferAttribute, Box3, BoxGeometry, PlaneGeometry, ShaderMaterial, MeshBasicMaterial, AdditiveBlending } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { wheelLibrary } from './WheelLibrary.js';
import { dropTire, wrapWheel, measureWheel, paintWheel, swapWheel } from './WheelSwap.js';
import { isTire } from './TireDesigns.js';
import { axleRadii, dropLimit, wheelSetup } from './WheelSize.js';
import { paintMaskFor, applyPaintMask, MaskPaintColor } from './PaintMask.js';
import { Suspension } from './Suspension.js';
import { buildLamps } from './Lamps.js';
import { prepareGlass } from './Lens.js';
import { DEFAULT_NEON_COLOR, NEON_GRID, NEON_INTENSITY, liftSteps, neonLayout, normalizeNeonColor } from './Neon.js';
import { CarFairyLights } from './FairyBulbs.js';
import { ThrusterPods } from './ThrusterPods.js';
import { thrusterLevel } from './Thrusters.js';
import { CarLod } from './CarLod.js';
import { Openings } from './Openings.js';
import { EngineBay } from './engine/EngineBay.js';
import { electricalState } from './VehicleElectrics.js';
import { copyMaterial, lightCar, polishPaint } from './CityLight.js';
import { paintMaterial, legendPaint } from './Finishes.js';
import { lodsOf, mapLods, mergeLods, setLods } from './GeometryLods.js';

const KEEP_ATTRIBUTES = ['position', 'normal', 'uv'];
const UP = new Vector3(0, 1, 0);
const _q = new Quaternion();
const _center = new Vector3();
const _size = new Vector3();
const KIT_CLEARANCE = 0.015;    // m: folga mínima do chão das peças do kit que encurtam (setRideHeight)

const NO_LIFT = Object.freeze({ front: 0, rear: 0, pitch: 0, body: 0 });   // pneus com o raio de fábrica

/** Altura e inclinação da carroceria em repouso (rebaixamento e pneus de cada eixo), mais `extra` m da suspensão. */
function poseBody(car, extra) {
  const lift = car.axleLift || NO_LIFT;
  car.model.position.y = lift.body - (car.rideDrop || 0) + extra;
  car.model.rotation.x = lift.pitch;
}

/**
 * Parte visual de um veículo: monta o modelo glTF (rodas, volante e porta móveis; o resto é
 * fundido por material para reduzir chamadas de desenho), luzes e animações.
 */
export class Vehicle {
  /**
   * @param gltf   modelo carregado (não é alterado: cada carro trabalha numa cópia própria)
   * @param remote true para carros de outros jogadores (sem holofotes, que forçariam recompilar shaders)
   */
  constructor(gltf, config, { remote = false, assets = null } = {}) {
    this.config = config;
    this.remote = remote;
    this.assets = assets;
    this.root = new Group();          // posição/rumo no mundo
    // cópia da cena: geometrias compartilhadas com o modelo carregado, materiais próprios (luzes e
    // pintura de um carro não afetam os outros)
    this.model = gltf.scene.clone(true);   // inclinação da carroceria (rolagem/arfagem)
    this.ownedGeometries = new Set();
    const materialCopies = new Map();
    const copy = m => materialCopies.get(m) || materialCopies.set(m, copyMaterial(m, config.paintMaterial)).get(m);
    this.model.traverse(o => {
      if (!o.isMesh) return;
      o.material = Array.isArray(o.material)
        ? o.material.map(copy)
        : copy(o.material);
    });
    this.root.add(this.model);

    this.#setupMovingParts();
    this.#prepareCustomizableParts();
    this.#preparePaintMask();
    this.#prepareBodyKit();
    this.#mergeStaticMeshes();
    for (const g of prepareGlass(this.root)) this.ownedGeometries.add(g);   // vidros e lentes sem a passada de refração do Three.js
    for (const m of this.paintMaterials) polishPaint(m);
    lightCar(this.root);
    this.#prepareNeon();   // depois da fusão: o neon fica na raiz, fora das malhas que são fundidas
    this.#setupHeadlights();
    this.root.traverse(o => o.layers.set(RENDER_LAYERS.VEHICLE));
    for (const light of this.headlights) light.layers.enable(RENDER_LAYERS.WORLD);

    this.lod = new CarLod(this.root, config.bodyHalfSize || [0.9, 2.2], remote ? 1 : 0, () => this.#lodFrames(), () => this.openings.anyOpen);
    this.spin = new Float64Array(4);     // ângulo de cada roda (rad): fl, fr, rl, rr
    this.axleMounted = { front: '||', rear: '||' };           // 'roda|aro|pneu' montados em cada eixo
    this.axleRadius = { front: config.physics.wheelRadius, rear: config.physics.wheelRadius };
    this.axleLift = NO_LIFT;
    this.steeringAngle = 0;          // ângulo animado do volante (com mola)
    this.steeringVelocity = 0;
    this.electrics = {};             // o que está aceso neste quadro (VehicleElectrics.js)
    this.engineSetup = {};           // motor, turbo e peças instalados (o cofre mostra o motor certo)
    this.engineBay = null;           // montado na primeira vez que o capô abre
  }

  // ---- porta do motorista e do passageiro pelo nome antigo: entrar, sair, táxi e oficina usam estas
  get door() { return this.openings.get('fl').group; }
  get doorAngle() { return this.openings.get('fl').amount; }
  get doorTarget() { return this.openings.get('fl').target; }
  set doorTarget(v) { this.openings.get('fl').target = v; }
  get passengerDoor() { return this.openings.get('fr')?.group || null; }
  get passengerDoorAngle() { return this.openings.get('fr')?.amount || 0; }
  get passengerDoorTarget() { return this.openings.get('fr')?.target || 0; }
  set passengerDoorTarget(v) { const o = this.openings.get('fr'); if (o) o.target = v; }

  /** Motor, turbo e peças instalados no carro, para o cofre do motor. */
  setEngine(setup) {
    const { engine = null, turbo = 0 } = setup || {};
    if (this.engineSetup.engine === engine && this.engineSetup.turbo === turbo) return;
    this.engineSetup = { engine, turbo };
    this.engineBay?.dispose();
    this.engineBay = null;          // a próxima abertura (ou o próximo quadro, com o capô aberto) monta o novo
  }

  /** O cofre só existe depois de aberto pela primeira vez e só é desenhado com o capô aberto: fechado, não custa nada. */
  #updateEngineBay(dt, ctrl) {
    const hood = this.openings.get('hood'), show = !!hood && !hood.closed;
    if (show && !this.engineBay) {
      this.engineBay = new EngineBay(this.config, this.engineSetup, this.#bodyPaint(), Math.max(...Object.values(this.wheels).map(w => w.pivot.position.z)));
      this.engineBay.group.traverse(o => o.layers.set(RENDER_LAYERS.VEHICLE));
      this.model.add(this.engineBay.group);
      lightCar(this.engineBay.group);
    }
    if (!this.engineBay) return;
    this.engineBay.group.visible = show;
    const { fill, modelEngine } = this.openings, built = show && !this.engineBay.modelEngine;
    if (fill) fill.visible = !built;
    if (modelEngine) modelEngine.visible = !built;
    if (show) this.engineBay.update(dt, hood, ctrl);
  }

  /** Pintura da carroceria (a chapa do cofre é da cor do carro). */
  #bodyPaint() {
    const part = this.customizableParts.find(p => p.objectName === 'Carroceria') || this.customizableParts[0];
    const material = part?.paintMaterials[0];
    return material?.isMaterial ? material : null;
  }

  /** O que se mexe sozinho no carro: carroceria, volante, rodas e pinças (cada um vira uma malha fundida, ver CarLod.js). */
  #lodFrames() {
    const wheels = [...this.wheelList, ...this.extraWheels], frames = [
      { node: this.model, skip: new Set([this.steeringWheel, this.thrusterPods?.group, ...this.extraWheels.map(w => w.pivot)]) },
      { node: this.steeringWheel },
    ];
    for (const w of wheels) {
      frames.push({ node: w.wheel });
      if (w.pivot.children.some(o => o !== w.original && o !== w.custom && !o.userData.baked)) frames.push({ node: w.pivot, skip: new Set([w.original, w.custom]) });
    }
    return frames;
  }

  /** Liga/desliga a sombra que o carro projeta. */
  setCastShadow(on) {
    this.lod.setCastShadow(on);
  }

  /** (x, z) => altura do piso do mapa, para a suspensão por roda (o Game liga ao mapa atual). */
  static groundAt = null;
  /** (x, z, out) => normal do meio-fio mais perto (out.nx, out.nz), se houver. */
  static stepNormal = null;

  /** Quantos materiais deste carro usam "transmission" (para testes: o certo é zero). */
  get transmissiveMaterials() {
    const found = new Set();
    this.root.traverse(o => {
      if (o.isMesh) for (const m of [].concat(o.material)) if (m.transmission > 0) found.add(m);
    });
    return found.size;
  }

  #setupMovingParts() {
    const scene = this.model, cfg = this.config;
    this.wheels = {};
    for (const [slot, name] of Object.entries(cfg.wheels)) {
      const wheel = scene.getObjectByName(name), pivot = new Group();
      pivot.position.copy(wheel.position);
      pivot.userData.baseY = wheel.position.y;     // altura do eixo (fica fixa: a roda não sobe nem desce)
      pivot.userData.baseX = wheel.position.x;     // bitola original (a cambagem do rebaixamento recolhe a roda)
      wheel.position.set(0, 0, 0);
      // as rodas ficam na raiz do carro, fora da carroceria: a carroceria inclina (rolagem nas curvas,
      // arfagem ao frear/acelerar) e as rodas continuam apoiadas no chão, sem afundar no asfalto
      this.root.add(pivot);
      pivot.add(wheel);
      this.wheels[slot] = { pivot, wheel, original: wheel, custom: null, front: slot[0] === 'f', restY: pivot.position.y };
    }
    // pinças de freio (opcional, origem no centro da roda): presas ao pivô, esterçam com a roda mas não giram
    for (const [slot, name] of Object.entries(cfg.calipers || {})) {
      const caliper = scene.getObjectByName(name), w = this.wheels[slot];
      if (!caliper || !w) continue;
      caliper.position.set(0, 0, 0);
      w.pivot.add(caliper);
    }
    // medidas do pneu original (raio, largura e centro no eixo), para encaixar rodas de outros modelos
    this.root.updateMatrixWorld(true);
    for (const w of Object.values(this.wheels)) {
      const box = new Box3().setFromObject(w.wheel);
      box.getSize(_size);
      w.fit = { radius: Math.max(_size.y, _size.z) / 2, width: _size.x, cx: box.getCenter(_center).x - w.pivot.position.x };
    }
    // suspensão por roda: cada roda segue o piso embaixo dela (meio-fio, rampas), a carroceria acompanha
    this.wheelList = Object.values(this.wheels);
    this.suspension = new Suspension(this.wheelList.map(w => ({ lx: w.pivot.userData.baseX, lz: w.pivot.position.z })), cfg.physics?.wheelRadius);
    this.steeringWheel = scene.getObjectByName(cfg.steeringWheel);
    if (!this.steeringWheel) {                                                // modelo sem volante separado (caminhão)
      scene.add(this.steeringWheel = new Group());
      if (cfg.steeringWheelSpec) this.#buildSteeringWheel(this.steeringWheel, cfg.steeringWheelSpec);
    }
    this.steeringRest = this.steeringWheel.quaternion.clone();
    scene.updateMatrixWorld(true);

    // portas, capô e o que mais abrir: cada um no seu eixo (Openings.js)
    this.openings = new Openings(scene, cfg, this.ownedGeometries);
    const hood = this.openings.get('hood');
    if (hood && cfg.hood.carries?.includes('volante')) hood.group.attach(this.steeringWheel);   // cabine basculante
    // rodas extras (config.extraWheels: os outros eixos de um caminhão): só giram, com a origem no centro de cada uma;
    // ficam num pivô como as outras para a troca de rodas valer para todos os eixos
    this.extraWheels = (cfg.extraWheels || []).map(name => scene.getObjectByName(name)).filter(Boolean).map(wrapWheel);
    for (const w of this.extraWheels) measureWheel(w);
    this.movingParts = new Set([this.steeringWheel, ...this.openings.groups, ...Object.values(this.wheels).map(w => w.pivot), ...this.extraWheels.map(w => w.pivot)]);
  }

  /**
   * Modelo cuja pintura está na textura (config.paintMask: o caminhão): vira uma peça pintável (spec.part) que troca só os
   * pixels da cor de fábrica. A peça entra em customizableParts e paintMaterials como as outras (cor em .color).
   */
  #preparePaintMask() {
    const spec = this.config.paintMask;
    if (!spec) return;
    const materials = new Set();
    this.model.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.map && !/Vidro/i.test(m.name)) materials.add(m); });
    let color = null;
    for (const m of materials) {
      const mask = paintMaskFor(m.map, spec);
      if (!mask) continue;
      color ||= new MaskPaintColor(mask.original);
      applyPaintMask(m, mask, color.uniforms);
    }
    if (!color) return;
    const object = this.model.getObjectByName(spec.part) || this.model, paint = { color };
    this.customizableParts.push({ objectName: spec.part, name: spec.name, object, meshes: [], materials: [], paintMaterials: [paint], originalColor: '#' + color.original });
    this.paintMaterials.push(paint);
  }

  #prepareCustomizableParts() {
    const definitions = new Map((this.config.customizableParts || []).map(part => [part.objectName, part]));
    const found = new Set();
    this.customizableParts = [];
    this.paintMaterials = [];
    this.model.traverse(object => {
      const definition = definitions.get(object.name);
      if (!definition) return;
      found.add(definition.objectName);
      const meshes = [];
      if (object.isMesh) meshes.push(object);
      else object.traverse(child => { if (child.isMesh) meshes.push(child); });
      // pedaços desta peça que abrem com uma porta ou com a tampa do motor: a mesma pintura
      for (const { mesh, from } of this.openings.pieces) if (from === object.name && !meshes.includes(mesh)) meshes.push(mesh);

      const partMaterials = [], paintMaterials = [], meshMaterials = [];
      for (const mesh of meshes) {
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const clones = materials.map(material => material.clone());
        meshMaterials.push([mesh, clones]);
        partMaterials.push(...clones);
        paintMaterials.push(...clones.filter(material => material.name === definition.materialName));
      }
      if (!paintMaterials.length) {
        console.warn(`A peça "${definition.objectName}" não possui o material "${definition.materialName}".`);
        partMaterials.forEach(material => material.dispose());
        return;
      }
      for (const [mesh, clones] of meshMaterials) mesh.material = Array.isArray(mesh.material) ? clones : clones[0];

      const part = {
        ...definition,
        object,
        meshes,
        materials: partMaterials,
        paintMaterials,
        originalColor: definition.originalColor || '#' + paintMaterials[0].color.getHexString(),
      };
      object.userData.customizablePart = part;
      for (const mesh of meshes) mesh.userData.customizablePart = part;
      this.customizableParts.push(part);
      if (definition.materialName === this.config.paintMaterial) this.paintMaterials.push(...paintMaterials);
    });

    for (const definition of definitions.values()) {
      if (!found.has(definition.objectName)) console.warn(`Peça personalizável não encontrada no modelo: "${definition.objectName}".`);
    }
  }

  /**
   * Peças do body-kit: ficam fora da fusão de malhas (aparecem e somem conforme o que o jogador
   * instalou), assim como as originais que elas substituem. A pintura de cada peça é própria: a cor
   * salva com o id da peça ou, sem ela, a da peça indicada em paintFrom; os refletores não acendem
   * junto com as lanternas.
   */
  #prepareBodyKit() {
    const { bodyKit = {}, paintMaterial: paintName, lights } = this.config;
    this.bodyKit = [];
    const find = name => {
      const object = this.model.getObjectByName(name);
      if (!object) console.warn(`Objeto do body-kit não encontrado no modelo: "${name}".`);
      return object;
    };
    for (const [id, def] of Object.entries(bodyKit)) {
      const objects = def.objects.map(find).filter(Boolean);
      const replaces = (def.replaces || []).map(find).filter(Boolean);
      const paintMaterials = [];
      for (const object of objects) {
        object.visible = false;
        object.traverse(mesh => {
          if (!mesh.isMesh) return;
          mesh.userData.bodyKit = id;
          const own = m => {
            if (m.name !== paintName && !isTail(lights, m.name)) return m;
            const copy = m.clone();
            if (m.name === paintName) paintMaterials.push(copy);
            return copy;
          };
          mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
        });
      }
      for (const object of replaces) object.traverse(o => { if (o.isMesh) o.userData.bodyKit = id; });

      if (def.model && this.assets) {
        const holder = new Group();
        holder.name = `BodyKit_${id}`;
        holder.visible = false;
        holder.userData.bodyKit = id;
        this.model.add(holder);
        objects.push(holder);
        this.assets.loadGLTF(def.model).then(gltf => {
          if (this.disposed) return;
          const source = gltf.scene.clone(true);
          const box = new Box3().setFromObject(source);
          const size = box.getSize(_size), center = box.getCenter(_center);
          const transform = def.modelTransform || {};
          const scale = (transform.width || 1.45) / Math.max(size.x, size.y, size.z);
          const rotationY = transform.rotationY || 0;
          holder.rotation.y = rotationY;
          holder.scale.setScalar(scale);
          const position = new Vector3(...(transform.position || [0, 1.2, -1.75]));
          const rotatedCenter = center.clone().multiplyScalar(scale).applyAxisAngle(UP, rotationY);
          holder.position.copy(position).sub(rotatedCenter);
          holder.add(source);
          source.traverse(mesh => {
            if (!mesh.isMesh) return;
            mesh.userData.bodyKit = id;
            mesh.material = Array.isArray(mesh.material)
              ? mesh.material.map(material => {
                  const copy = material.clone();
                  paintMaterials.push(copy);
                  return copy;
                })
              : (() => {
                  const copy = mesh.material.clone();
                  paintMaterials.push(copy);
                  return copy;
                })();
            mesh.castShadow = mesh.receiveShadow = true;
          });
          const host = this.customizableParts.find(part => part.objectName === def.paintFrom);
          const hex = this.bodyKitColors?.[id] || this.bodyKitColors?.[def.paintFrom] || host?.originalColor;
          if (hex) for (const material of paintMaterials) polishPaint(material), paintMaterial(material, hex);
          holder.traverse(object => { object.layers.set(RENDER_LAYERS.VEHICLE); });
          this.root.updateMatrixWorld(true);
          this.paintMaterials.push(...paintMaterials);
          holder.visible = !!this.bodyKitInstalled?.has(id);
          if (this.fairyLights?.style) this.setFairyLights(this.fairyLights.style);   // a peça chegou depois: ganha lâmpadas também
        }).catch(error => console.warn(`Não foi possível carregar o aerofólio "${id}"`, error));
      }
      if (objects.length) this.bodyKit.push({ id, objects, replaces, paintMaterials, paintFrom: def.paintFrom, span: def.span, wheelOut: def.wheelOut || 0, rest: objects.map(o => [o.position.y, o.scale.y]) });
      this.paintMaterials.push(...paintMaterials);
    }
  }

  /**
   * Neon inferior, sem nenhuma luz real na cena (duas chamadas de desenho por carro, e só se o neon estiver ligado):
   *  1. um plano no asfalto com shader: a distância até o retângulo dos tubos vira um halo difuso que perde força
   *     com a distância (forte junto à saia, fraco embaixo do carro, nada longe). É ele que "ilumina" o chão;
   *  2. os quatro tubos, numa malha só de caixas finas, que aparecem sob a saia quando a câmera está baixa.
   * Tudo fica na raiz do carro, e não na carroceria: acompanha posição e rumo, mas não balança com a
   * rolagem/arfagem, não desce junto com o rebaixamento (o halo fica no chão, sobre guias e ladeiras: #drapeNeon) e não entra nas medidas do modelo.
   * As medidas vêm de neonLayout(config): cada carro usa as dele.
   */
  #prepareNeon() {
    const L = neonLayout(this.config);
    const uniforms = {
      uColor: { value: new Color(DEFAULT_NEON_COLOR) },
      uStrength: { value: NEON_INTENSITY.day },
      uHalf: { value: new Vector2(L.halfWidth, L.halfLength) },
      uRadius: { value: L.radius },
      uCorner: { value: L.corner },
      uReach: { value: L.margin },
    };
    this.neon = new Group();
    this.neon.name = 'Underglow';
    this.neon.visible = false;
    this.neon.renderOrder = 3;
    this.root.add(this.neon);

    const glow = new Mesh(new PlaneGeometry(2 * (L.halfWidth + L.margin), 2 * (L.halfLength + L.margin), NEON_GRID[0], NEON_GRID[1]), new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -12, polygonOffsetUnits: -12,   // por cima do asfalto (-6), das pinturas (-9) e das poças de luz (-10)
      uniforms,
      vertexShader: `
        varying vec2 vLocal;
        void main() {
          vLocal = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec2 vLocal;
        uniform vec3 uColor;
        uniform vec2 uHalf;
        uniform float uStrength, uRadius, uCorner, uReach;
        void main() {
          // distância até o retângulo arredondado dos tubos (negativa dentro dele)
          vec2 q = abs(vLocal) - (uHalf - vec2(uCorner));
          float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uCorner;
          float away = max(d, 0.0);
          // só a luz no chão, sem traço: sob o carro uma poça que cresce até a borda dos tubos e, fora, um halo que
          // cai devagar (sem o núcleo fino de antes, que desenhava o contorno dos tubos no asfalto)
          float glow = 0.6 * exp(-away / (uRadius * 0.65)) + 0.4 * exp(-away / (uRadius * 1.3));
          glow *= mix(0.55, 1.0, smoothstep(-0.9, 0.0, d));
          glow *= 1.0 - smoothstep(uReach * 0.55, uReach, away);                              // some antes da borda do plano
          gl_FragColor = vec4(uColor, 0.85 * glow * uStrength);
          #include <colorspace_fragment>
        }`,
    }));
    glow.name = 'UnderglowGround';
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(0, 0.02, L.centerZ);
    this.neon.add(glow);
    this.neonGlow = glow;
    this.neonDrape = { heights: new Float32Array((NEON_GRID[0] + 1) * (NEON_GRID[1] + 1)), x: NaN, z: NaN, h: NaN, y: NaN, flat: true };

    const tube = 0.045, parts = [];
    for (const side of [-1, 1]) {
      parts.push(new BoxGeometry(tube, tube, 2 * L.halfLength).translate(side * L.halfWidth, L.y, L.centerZ));   // laterais
      parts.push(new BoxGeometry(2 * L.halfWidth, tube, tube).translate(0, L.y, side > 0 ? L.front : L.rear));   // frente e trás
    }
    const tubes = new Mesh(mergeGeometries(parts, false), new MeshBasicMaterial({
      color: DEFAULT_NEON_COLOR, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    parts.forEach(g => g.dispose());
    tubes.name = 'UnderglowTubes';
    tubes.visible = false;   // os tubos não aparecem: fica só o brilho no chão
    this.neon.add(tubes);

    this.neonUniforms = uniforms;
    this.neonTubes = tubes;
    this.neonNight = false;
    this.neonEnabled = false;
    this.neonColor = DEFAULT_NEON_COLOR;
  }

  /**
   * Volante de caminhão (o modelo não traz): aro, miolo e 3 raios, com o eixo no y local como nos outros carros, para o
   * giro do volante e as mãos do motorista (Character) funcionarem igual. spec: { pos, radius, tilt (rad em torno de x) }.
   */
  #buildSteeringWheel(group, spec) {
    const dark = new MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.55, metalness: 0.15 });
    const part = (name, geometry, x = 0, y = 0, z = 0) => {
      const mesh = new Mesh(geometry, dark);
      mesh.name = name;
      mesh.position.set(x, y, z);
      mesh.castShadow = false;
      group.add(mesh);
      this.ownedGeometries.add(geometry);
      return mesh;
    };
    const R = spec.radius;
    part('Aro', new TorusGeometry(R, R * 0.11, 10, 28).rotateX(Math.PI / 2));
    part('Miolo', new CylinderGeometry(R * 0.2, R * 0.24, R * 0.18, 14));
    for (const a of [Math.PI / 2, -Math.PI / 2, Math.PI]) {   // raios: os dois das laterais e o de baixo (o eixo aponta para o motorista)
      const spoke = part('Raio', new BoxGeometry(R * 0.12, R * 0.07, R * 0.86).translate(0, 0, R * 0.43));
      spoke.rotation.y = a;
    }
    group.position.set(...spec.pos);
    group.rotation.x = spec.tilt;
  }

  /** Funde todas as malhas estáticas que usam o mesmo material numa só (menos chamadas de desenho). */
  #mergeStaticMeshes() {
    const scene = this.model, lights = this.config.lights;
    const isMoving = obj => { for (; obj; obj = obj.parent) if (this.movingParts.has(obj)) return true; return false; };
    const byMaterial = new Map(), merged = [], indicatorSides = {};
    scene.traverse(mesh => {
      if (!mesh.isMesh || isMoving(mesh)) return;
      if (mesh.userData.customizablePart || mesh.userData.bodyKit) return;
      const geo = toFloatGeometry(mesh.geometry);
      geo.applyMatrix4(mesh.matrixWorld);
      if (mesh.matrixWorld.determinant() < 0) flipWinding(geo);
      // setas esquerda/direita piscam separadamente: cada triângulo vai para o lado em que está
      // (um modelo pode trazer as duas setas num objeto só)
      const parts = mesh.material.name === lights.indicator ? splitBySide(geo) : [[null, geo]];
      for (const [side, part] of parts) {
        const material = side ? indicatorSides[side] || (indicatorSides[side] = mesh.material.clone()) : mesh.material;
        if (!byMaterial.has(material)) byMaterial.set(material, []);
        byMaterial.get(material).push(part);
      }
      merged.push(mesh);
    });
    merged.forEach(m => m.removeFromParent());   // a geometria original continua no modelo carregado

    this.materials = { indicators: indicatorSides, tail: [] };
    for (const [material, geometries] of byMaterial) {
      const mesh = new Mesh(mergeGeometries(geometries, false), material);
      mergeLods(mesh.geometry, geometries);
      this.ownedGeometries.add(mesh.geometry);
      geometries.forEach(g => g.dispose());
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      const name = material.name;
      if (/Vidro/.test(name)) {
        const { opacity = 0.3, color = 726560, metalness = 0.2 } = this.config.glass || {};
        Object.assign(material, { transparent: true, opacity, depthWrite: false, side: DoubleSide, roughness: 0.04, metalness });
        material.color.set(color);
        mesh.renderOrder = 2;
      }
      if (isTail(lights, name)) {   // lanternas (pode haver mais de um material, ex.: a faixa traseira do Porsche)
        Object.assign(material, { emissive: new Color(16718352), emissiveIntensity: 0.15 });
        if (material.map) material.emissiveMap = material.map;   // acende só o que é vermelho na textura
        this.materials.tail.push(material);
      }
      if (name === lights.reverse) material.emissive = new Color(16777215), material.emissiveIntensity = 0, this.materials.reverse = material;
      if (name === lights.head) material.emissive = new Color(16773846), material.emissiveIntensity = 0.05, this.materials.head = material;
      if (name === lights.indicator) material.emissive = new Color(16742912), material.emissiveIntensity = 0;
      if (name === this.config.paintMaterial) this.materials.paint = material;
    }
    if (this.config.lamps) {   // modelo sem lanternas próprias (caminhão): faróis, setas, lanternas e ré acrescentados por configuração
      const lamps = buildLamps(this.config.lamps), m = this.materials;
      for (const mesh of lamps.meshes) scene.add(mesh);
      lamps.geometries.forEach(g => this.ownedGeometries.add(g));
      Object.assign(m.indicators, lamps.materials.indicators);
      m.tail.push(...lamps.materials.tail);
      if (lamps.materials.head) m.head = lamps.materials.head;
      if (lamps.materials.reverse) m.reverse = lamps.materials.reverse;
    }
    if (this.materials.paint) this.paintMaterials.push(this.materials.paint);
  }

  #setupHeadlights() {
    const [x, y, z] = this.config.lights.headlightOffset;
    this.headlights = [];
    if (this.remote) return;                     // carros remotos: só a lente acesa (uma luz a mais recompilaria todos os shaders)
    for (const side of [-1, 1]) {
      const light = new SpotLight(16773846, 0, 70, 0.5, 0.7, 2);
      light.userData.side = side;
      light.visible = false;                     // acende em update()
      light.position.set(side * x, y, z);
      this.model.add(light, light.target);
      this.headlights.push(light);
    }
  }

  /**
   * Rebaixamento: desce a carroceria inteira (interior, faróis, motorista, câmera de cockpit); as rodas,
   * que ficam fora da carroceria, continuam apoiadas no chão.
   * Com config.suspension.camber, as rodas ganham cambagem negativa proporcional ao rebaixamento (graus no
   * máximo), girando no ponto de contato com o chão: o topo do pneu entra para baixo do para-lama em vez de
   * atravessar a borda dele, como num carro rebaixado de verdade. suspension.tuck (m) recolhe a roda inteira.
   * @param drop metros, limitado a config.suspension.maxDrop
   */
  setRideHeight(drop) {
    const suspension = this.config.suspension || {}, max = suspension.maxDrop ?? 0;
    // aros por eixo: o eixo sobe o que o raio do pneu cresceu, e a carroceria vai junto (inclinada, se um eixo cresceu mais)
    const lift = this.axleLift || NO_LIFT;
    this.rideDrop = Math.min(Math.max(drop, 0), dropLimit(this.config, Math.max(lift.front, lift.rear)));
    poseBody(this, 0);      // só a carroceria desce; as rodas (na raiz) ficam no chão
    const k = max > 0 ? this.rideDrop / max : 0;
    const camber = (suspension.camber ?? 0) * Math.PI / 180 * k, tuck = (suspension.tuck ?? 0) * k;
    for (const w of Object.values(this.wheels)) {
      const side = Math.sign(w.pivot.userData.baseX) || 1, r = w.radius ?? w.fit.radius, out = this.kitWheelOut || 0;   // alargadores: roda mais para fora
      w.pivot.rotation.z = side * camber;       // topo para dentro (o esterço, em y, é aplicado depois da cambagem)
      w.pivot.position.x = w.pivot.userData.baseX - side * (r * Math.sin(camber) + tuck - out);
      w.pivot.position.y = w.restY = w.pivot.userData.baseY + r - w.fit.radius - r * (1 - Math.cos(camber));
    }
    // peças do kit com `span` [base, topo]: encurtam a partir do topo para ficar a KIT_CLEARANCE do chão
    for (const { span, objects, rest } of this.bodyKit || []) {
      if (!span) continue;
      const [low, top] = span, f = Math.min(1, (top - this.rideDrop - KIT_CLEARANCE) / (top - low));
      objects.forEach((o, i) => { o.position.y = top + (rest[i][0] - top) * f, o.scale.y = rest[i][1] * f; });
    }
    // a pose acima já é a de repouso: a suspensão recomeça dela
    this.suspension?.setTravel(this.rideDrop);
    this.suspension?.reset();
    this.suspended = false;
    this.root.updateMatrixWorld(true);
  }

  /** Suspensão em repouso (carro posto no estúdio, teletransportado, na oficina). */
  settle() {
    this.suspension?.reset();
    poseBody(this, 0);
    for (const w of Object.values(this.wheels)) w.pivot.position.y = w.restY;
    this.root.updateMatrixWorld(true);
  }

  /** Piso de cada roda e carroceria sobre as molas (só no mapa; desligada na oficina). */
  #updateSuspension(dt, s) {
    const sus = this.suspension;
    if (!sus || !Vehicle.groundAt || this.suspensionOff || s.groundY === undefined) return null;
    // piso perto da altura do carro (prédios com andares): a mesma função para o centro e as rodas
    this.groundRef = s.groundY;
    const groundAt = this.groundFn || (this.groundFn = (x, z) => Vehicle.groundAt(x, z, this.groundRef));
    const center = groundAt(s.x, s.z), e = center - s.groundY;
    if (Math.abs(e) > 0.35) return sus.reset(), null;     // fora do piso do mapa (elevador, teletransporte)
    if (dt > 0) sus.update(Math.min(dt, 0.05), s, groundAt, center, Vehicle.stepNormal);
    // a raiz fica na altura suavizada da física; a diferença até o piso real no centro entra aqui
    poseBody(this, e + sus.h);
    for (let i = 0; i < this.wheelList.length; i++) this.wheelList[i].pivot.position.y = this.wheelList[i].restY + e + sus.offset[i];
    return sus;
  }

  /**
   * Molda o halo do neon ao piso do mapa (ladeiras, guias, calçadas, rampas): plano, ele entrava no chão mais alto e
   * aparecia cortado. Só recalcula quando o carro sai do lugar; sem piso de mapa (oficina, estúdio) fica plano.
   */
  #drapeNeon(s, onMap) {
    const D = this.neonDrape, P = this.neonGlow.geometry.attributes.position;
    if (!onMap) {
      if (D.flat) return;
      for (let i = 0; i < P.count; i++) P.setZ(i, 0);
      P.needsUpdate = D.flat = true, D.x = NaN;
      return;
    }
    if (Math.abs(s.x - D.x) < 0.04 && Math.abs(s.z - D.z) < 0.04 && Math.abs(s.h - D.h) < 0.01 && Math.abs(s.groundY - D.y) < 0.004) return;
    D.x = s.x, D.z = s.z, D.h = s.h, D.y = s.groundY, D.flat = false;
    const H = D.heights, ch = Math.cos(s.h), sh = Math.sin(s.h), cz = this.neonGlow.position.z;
    for (let i = 0; i < P.count; i++) {
      const lx = P.getX(i), lz = cz - P.getY(i);      // o plano está deitado: o y dele aponta para trás do carro
      const y = this.groundFn(s.x + lx * ch + lz * sh, s.z - lx * sh + lz * ch) - s.groundY;
      H[i] = Math.max(-0.6, Math.min(0.6, y));
    }
    liftSteps(H, NEON_GRID[0] + 1, NEON_GRID[1] + 1);
    for (let i = 0; i < P.count; i++) P.setZ(i, H[i]);
    P.needsUpdate = true;
  }

  setColor(hex) {
    for (const material of this.paintMaterials) paintMaterial(material, hex);
  }

  /** Liga/desliga o neon inferior e escolhe a cor ("#rrggbb"; cor inválida volta para a padrão). */
  setNeon(enabled, hex = DEFAULT_NEON_COLOR) {
    if (!this.neon) return;
    this.neonEnabled = !!enabled;
    this.#showNeon();
    this.neonColor = normalizeNeonColor(hex);
    this.neonUniforms.uColor.value.set(this.neonColor);
    this.neonTubes.material.color.set(this.neonColor);
    this.#applyNeonIntensity();
  }

  /**
   * Pisca-pisca de Natal na lataria ("cores:efeito" de FairyLights.js, ou null). Tem bateria própria: fica aceso com o motor
   * desligado. Só é montado na primeira vez que aparece.
   */
  setFairyLights(style) {
    if (!this.fairyLights) {
      if (!style) return;
      this.fairyLights = new CarFairyLights(this);
      this.fairyLights.setNight(this.neonNight);
      this.model.add(this.fairyLights.group);
    }
    this.fairyLights.set(style);
  }

  /** Aceso só se estiver instalado e o carro tiver energia. */
  #showNeon() {
    this.neon.visible = this.neonEnabled && this.electrics.neon !== false;
  }

  /** À noite o neon aparece com força total; de dia fica mais contido. */
  setNeonNight(night) {
    this.neonNight = !!night;
    this.fairyLights?.setNight(this.neonNight);
    this.#applyNeonIntensity();
  }

  #applyNeonIntensity() {
    if (!this.neon) return;
    const k = this.neonNight ? NEON_INTENSITY.night : NEON_INTENSITY.day;
    this.neonUniforms.uStrength.value = k;
    this.neonTubes.material.opacity = 0.9 * k;
  }

  /**
   * Aparência vinda do servidor: pintura, body-kit, altura, rodas, neon e pisca-pisca.
   * @param look { colors: {peça: '#rrggbb' ou '#rrggbb:tipo' (Finishes.js)}, kit: ['aerofolio', ...], lowering: 0..1, neonEnabled: boolean, neonColor: '#rrggbb', fairyLights: 'colorido:pisca' ou null }
   */
  applyLook(look) {
    const skin = this.skin = this.config.id !== 'actros' && look?.skin || null, colors = skin ? this.#skinColors(skin) : look?.colors || {};
    for (const part of this.customizableParts) {
      const hex = colors[part.objectName] || part.originalColor;
      for (const m of part.paintMaterials) paintMaterial(m, hex);
    }
    this.setBodyKit(look?.kit, colors);
    this.setWheels(look);
    this.setRideHeight(this.rideWanted = (look?.lowering || 0) * (this.config.suspension?.maxDrop ?? 0));
    this.setNeon(!!look?.neonEnabled, look?.neonColor || DEFAULT_NEON_COLOR);
    this.setFairyLights(look?.fairyLights);        // depois do kit e da altura: as lâmpadas seguem a lataria montada
    this.setThrusters(look?.thrusters);
    this.setEngine(look);
  }

  /** Skin lendária da trilha do Guru (id) por cima da pintura, na lataria toda e nas peças do kit; null: volta às cores originais. */
  setSkin(id) {
    this.skin = id;
    const colors = id ? this.#skinColors(id) : {};
    for (const part of this.customizableParts) for (const m of part.paintMaterials) paintMaterial(m, colors[part.objectName] || part.originalColor);
    this.setBodyKit([...this.bodyKitInstalled || []], colors);
  }

  #skinColors(id) {
    const paint = legendPaint(id);
    return paint ? Object.fromEntries([...this.customizableParts.map(p => p.objectName), ...this.bodyKit.filter(k => k.paintFrom).map(k => k.id)].map(k => [k, paint])) : {};
  }

  /** Ultra propulsores instalados (0 = nenhum): as turbinas só são montadas na primeira vez que aparecem. */
  setThrusters(level) {
    level = this.config.thrusters ? thrusterLevel(level) : 0;
    if (!level && !this.thrusterPods) return;
    if (!this.thrusterPods) {
      this.thrusterPods = new ThrusterPods(this.config.thrusters, this.ownedGeometries);
      this.thrusterPods.group.traverse(o => o.layers.set(RENDER_LAYERS.VEHICLE));
      this.model.add(this.thrusterPods.group);
    }
    this.thrusterPods.setLevel(level);
  }

  /** Chama dos propulsores neste quadro: armed (ligados), f 0..1 (turbina), time (s). */
  updateThrusters(armed, f, time) {
    this.thrusterPods?.update(armed, f, time);
  }

  /** Saídas dos bocais (referencial do modelo) para as partículas, ou null sem propulsores. */
  get thrusterNozzles() {
    return this.thrusterPods?.level ? this.thrusterPods.nozzles : null;
  }

  /**
   * Rodas de cada eixo: modelo da biblioteca (rodas.glb) ou o original, e o aro (WheelSize.js). A biblioteca é baixada na
   * primeira vez que alguém usa uma roda trocada; até lá o carro fica com as originais, já no tamanho escolhido.
   * @param look { wheels, wheelsRear, rimFront, rimRear, wheelColor, wheelColorRear, tireLook, tireLookRear }
   */
  setWheels(look) {
    const want = this.wheelsWanted = wheelSetup(this.config, look), { front, rear } = want;
    const ready = id => !id || wheelLibrary.design(id);
    this.#mountWheels(want);
    if (ready(front.id) && ready(rear.id)) return;
    wheelLibrary.load().then(() => {
      if (!this.disposed && this.wheelsWanted === want) this.#mountWheels(want), this.setRideHeight(this.rideWanted || 0);
    }).catch(err => console.warn('Rodas: não foi possível carregar a biblioteca', err));
  }

  /**
   * Troca as rodas de cada eixo (e dos eixos extras do caminhão, que seguem a traseira): a roda é redimensionada para o pneu do
   * carro, centralizada no mesmo cubo e espelhada no lado direito (x negativo). Gira e esterça como a original.
   */
  #mountWheels({ front, rear }) {
    const axle = (key, { id, rim, color, tire }, wheels) => {
      mount(key, id, rim, isTire(tire) ? tire : null, wheels);
      for (const w of wheels) paintWheel(w, color);
    };
    const mount = (key, id, rim, tire, wheels) => {
      const design = id ? wheelLibrary.design(id) : null, mounted = `${design ? id : ''}|${rim || ''}|${tire || ''}`;
      if (this.axleMounted[key] === mounted) return;
      this.axleMounted[key] = mounted;
      for (const w of wheels) swapWheel(w, design, rim, this.config, tire);
    };
    const all = Object.values(this.wheels);
    axle('front', front, all.filter(w => w.front));
    axle('rear', rear, [...all.filter(w => !w.front), ...this.extraWheels]);
    this.wheelsMounted = this.axleMounted.rear.split('|')[0] || null;     // a carreta usa as mesmas da traseira do caminhão
    this.wheelColor = rear.color;
    // raio de cada eixo na física, e quanto a carroceria sobe e inclina com ele
    const R = this.axleRadius = axleRadii(this.config, { rimFront: front.rim, rimRear: rear.rim }), R0 = this.config.physics.wheelRadius;
    const z = f => { const at = all.filter(w => w.front === f); return at.reduce((n, w) => n + w.pivot.position.z, 0) / at.length; };
    const f = R.front - R0, r = R.rear - R0, zf = z(true), zr = z(false);
    this.axleLift = { front: f, rear: r, pitch: Math.atan2(r - f, zf - zr), body: r + (f - r) * -zr / (zf - zr) };
    this.suspension.setRadii(this.wheelList.map(w => (w.front ? R.front : R.rear)));
    this.root.updateMatrixWorld(true);
  }

  /**
   * Mostra as peças do body-kit instaladas (e esconde as originais que elas substituem); as que não
   * estão na lista voltam a ser as originais.
   * @param installed ids das peças (ex.: ['aerofolio', 'saias'])
   * @param colors    cores salvas: a da peça do kit (pelo id) ou, sem ela, a de paintFrom
   */
  setBodyKit(installed = [], colors = {}) {
    const on = new Set(installed || []), hidden = new Set();
    this.bodyKitInstalled = on;
    this.bodyKitColors = colors;
    for (const piece of this.bodyKit) {
      const visible = on.has(piece.id);
      for (const object of piece.objects) object.visible = visible;
      if (visible) piece.replaces.forEach(o => hidden.add(o));
      const host = this.customizableParts.find(p => p.objectName === piece.paintFrom);
      const hex = colors[piece.id] || colors[piece.paintFrom] || host?.originalColor;   // cor própria ou a da peça de origem
      if (hex) for (const m of piece.paintMaterials) paintMaterial(m, hex);
    }
    for (const piece of this.bodyKit) for (const object of piece.replaces) object.visible = !hidden.has(object);
    // alargadores de para-lama: as rodas acompanham (só na aparência)
    const out = Math.max(0, ...this.bodyKit.map(piece => (on.has(piece.id) ? piece.wheelOut : 0)));
    if (out !== (this.kitWheelOut || 0)) this.kitWheelOut = out, this.setRideHeight(this.rideDrop || 0);
  }

  /** Cor atual de uma peça personalizável (para a oficina). */
  partColor(objectName) {
    const part = this.customizableParts.find(p => p.objectName === objectName);
    return part ? '#' + part.paintMaterials[0].color.getHexString() : null;
  }

  /** Posição, rodas, volante, porta e luzes a partir do estado do controlador. */
  update(dt, ctrl) {
    const s = ctrl.state;
    this.openings.update(dt, s.vf);
    this.#updateEngineBay(dt, ctrl);
    this.fairyLights?.update();

    this.root.position.set(s.x, s.groundY || 0, s.z);    // altura do piso (asfalto acima do gramado)
    this.root.rotation.y = s.h;
    const sus = this.#updateSuspension(dt, s);
    if (!sus && this.suspended) this.settle();
    this.suspended = !!sus;
    if (this.neonEnabled && this.neon.visible) this.#drapeNeon(s, !!sus);
    this.model.rotation.set(s.pitch + (sus ? sus.p : 0) + this.axleLift.pitch, 0, s.roll + (sus ? sus.r : 0));
    // cada roda gira o que a física calculou para ela (patinando, travada, a de dentro da curva mais devagar); carros sem
    // essa conta (outros jogadores, NPCs) giram pela velocidade, com o raio do pneu de cada eixo
    const W = s.omega, wheels = this.wheels, spin = this.spin;
    spin[0] += (W ? W[0] : s.vf / this.axleRadius.front) * dt, spin[1] += (W ? W[1] : s.vf / this.axleRadius.front) * dt;
    spin[2] += (W ? W[2] : s.vf / this.axleRadius.rear) * dt, spin[3] += (W ? W[3] : s.vf / this.axleRadius.rear) * dt;
    wheels.fl.wheel.rotation.x = spin[0], wheels.fr.wheel.rotation.x = spin[1];
    wheels.rl.wheel.rotation.x = spin[2], wheels.rr.wheel.rotation.x = spin[3];
    // o esterço é desenhado um pouco maior que o real, sem passar do que cabe na caixa de roda
    wheels.fl.pivot.rotation.y = wheels.fr.pivot.rotation.y = -Math.max(-0.7, Math.min(0.7, s.steer * 1.2));
    for (const w of this.extraWheels) w.wheel.rotation.x = spin[2];

    // volante: segue o esterço com uma mola amortecida (integração em passos de 20 ms)
    const target = -s.steer / 0.45 * 2.8, step = 0.02;
    for (let t = 0; t < dt; t += step) {
      this.steeringVelocity += ((target - this.steeringAngle) * 140 - this.steeringVelocity * 15) * step;
      this.steeringAngle += this.steeringVelocity * step;
    }
    this.steeringWheel.quaternion.copy(this.steeringRest).multiply(_q.setFromAxisAngle(UP, this.steeringAngle));

    this.applyElectrics(ctrl, dt);
    this.model.updateWorldMatrix(true, false);      // raiz e carroceria, que a câmera e os efeitos leem; as ~350 peças, uma vez só, no desenho (SceneWalk)
  }

  /** Acende e apaga tudo conforme o estado elétrico: faróis, lanternas, freio, ré, setas e neon saem todos daqui. */
  applyElectrics(ctrl, dt = 1) {
    const on = electricalState(ctrl, this.electrics), mode = on.lights, high = mode === 2, m = this.materials;
    this.#showNeon();
    for (const tail of m.tail) tail.emissiveIntensity = on.brake ? 3 : mode ? 0.7 : 0.15;
    if (m.head) m.head.emissiveIntensity = [0.05, 2.5, 4][mode];     // modelos sem lente de farol própria (caminhão) só têm os holofotes
    for (const light of this.headlights) {
      const side = light.userData.side;
      light.intensity += ([0, 3e3, 1.4e4][mode] - light.intensity) * Math.min(1, dt * 12);
      // apagado de fato: o Three.js deixa de calcular os 2 holofotes em todos os pixels da cena
      // (as duas variantes dos shaders são pré-compiladas em Game.prewarmShaders, sem travadas)
      light.visible = mode > 0 || light.intensity > 1;
      // baixo: poça de luz larga a ~14 m; alto: mais forte e mirado no asfalto a ~30 m (ilumina a rua
      // mais longe; mirado quase na horizontal, como antes, só pegava paredes e deixava o chão escuro)
      light.angle = high ? 0.42 : 0.5;
      light.distance = high ? 140 : 70;
      light.target.position.set(side * (high ? 0.4 : 0.5), 0, high ? 30 : 14);
    }
    if (m.reverse) m.reverse.emissiveIntensity = on.reverse ? 2 : 0;
    if (m.indicators.L) m.indicators.L.emissiveIntensity = on.left ? 4 : 0;
    if (m.indicators.R) m.indicators.R.emissiveIntensity = on.right ? 4 : 0;
  }

  /** Libera só o que é deste carro (geometrias fundidas e materiais copiados); o modelo carregado fica. */
  dispose() {
    this.disposed = true;
    this.lod.dispose();
    this.engineBay?.dispose();
    this.fairyLights?.dispose();
    // personagens sentados usam materiais compartilhados com os outros: saem antes de liberar o carro
    for (const o of [...this.model.children]) if (o.userData.isCharacter) o.removeFromParent();
    for (const w of Object.values(this.wheels)) dropTire(w);
    const materials = new Set();
    this.root.traverse(o => {
      if (o.material) for (const m of [].concat(o.material)) materials.add(m);
    });
    this.neon?.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
    for (const m of materials) m.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    this.root.removeFromParent();
  }
}

/**
 * Cópia da geometria só com posição/normal/UV em Float32 (desfaz a quantização do Meshopt),
 * para poder aplicar a matriz do objeto e fundir malhas com segurança.
 */
export function toFloatGeometry(source) {
  const geo = source.clone();
  setLods(geo, lodsOf(source));
  for (const name of Object.keys(geo.attributes)) if (!KEEP_ATTRIBUTES.includes(name)) geo.deleteAttribute(name);
  for (const name of KEEP_ATTRIBUTES) {
    const attr = geo.getAttribute(name);
    if (!attr || (attr.array instanceof Float32Array && !attr.normalized && !attr.isInterleavedBufferAttribute)) continue;
    const size = attr.itemSize, out = new Float32Array(attr.count * size);
    for (let i = 0; i < attr.count; i++) {
      out[i * size] = attr.getX(i);
      if (size > 1) out[i * size + 1] = attr.getY(i);
      if (size > 2) out[i * size + 2] = attr.getZ(i);
      if (size > 3) out[i * size + 3] = attr.getW(i);
    }
    geo.setAttribute(name, new BufferAttribute(out, size));
  }
  if (!geo.attributes.uv) geo.setAttribute('uv', new Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
  if (!geo.index) geo.setIndex([...Array(geo.attributes.position.count).keys()]);
  return geo;
}

/** lights.tail: nome do material da lanterna, ou uma lista deles. */
const isTail = (lights, name) => (Array.isArray(lights.tail) ? lights.tail.includes(name) : name === lights.tail);

/** Divide uma geometria indexada pelo lado do carro (centro do triângulo em x > 0 = esquerda): [[lado, geometria]]. */
export function splitBySide(geo) {
  const pos = geo.attributes.position, split = idx => {
    const sides = { L: [], R: [] };
    for (let i = 0; i < idx.length; i += 3) {
      const x = pos.getX(idx[i]) + pos.getX(idx[i + 1]) + pos.getX(idx[i + 2]);
      sides[x > 0 ? 'L' : 'R'].push(idx[i], idx[i + 1], idx[i + 2]);
    }
    return sides;
  };
  const sides = split(geo.index.array), lods = lodsOf(geo)?.map(split);
  if (!sides.L.length || !sides.R.length) return [[sides.L.length ? 'L' : 'R', geo]];
  const out = ['L', 'R'].map(side => {
    const part = geo.clone();
    part.setIndex(sides[side]);
    setLods(part, lods?.map(l => l[side]));
    return [side, part];
  });
  geo.dispose();
  return out;
}

export function flipWinding(geo) {
  const flip = array => {
    const idx = array.slice();
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 2]; idx[i + 2] = t; }
    return idx;
  };
  geo.setIndex(Array.from(flip(geo.index.array)));
  mapLods(geo, flip);
}
