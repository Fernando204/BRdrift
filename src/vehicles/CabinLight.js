import { BoxGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Raycaster, Vector3, Vector4 } from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';

/**
 * Luz interna (de teto) do carro do jogador.
 *
 * Não é uma luz do Three.js: uma PointLight pesaria no shader de todo o cenário, mesmo apagada, e sem sombra vazaria pela
 * lataria. A conta entra no shader dos materiais dos carros (CityLight.js), no referencial do carro, e só vale dentro da caixa
 * da cabine; apagada, é um `if` num uniform. Cada superfície é iluminada pelo lado que olha para a lâmpada, então a parte de
 * fora das portas e do teto continua escura, e o que fica baixo (assoalho, pedais) recebe menos, à sombra dos bancos.
 *
 * A luminária fica no forro, no meio do carro, um pouco à frente dos olhos do motorista: a altura do forro é medida no modelo,
 * então carro novo não precisa de nada (`domeLight: [x, y, z]` na config troca o lugar).
 */
const COLOR = [1, 0.7, 0.42];              // lâmpada incandescente de 5 W (~2800 K), em cor linear
const POWER = 1.15;
const FADE = 7;                            // 1/s: o filamento esquenta e esfria, sem estalo
const AHEAD = 0.1;                         // m à frente dos olhos do motorista
const HOUSING = [0.17, 0.016, 0.085], LENS = [0.112, 0.012, 0.056];

const uniforms = {
  uCabinLamp: { value: new Vector4(0, 0, 0, 0) },   // posição no carro e força (0: apagada)
  uCabinBox: { value: new Vector4(0, 0, 0, 0) },    // meia largura, fundo, frente e assoalho
  uCabin: { value: new Matrix4() },                 // mundo -> carro
};

/** Trechos usados por cityLight(). */
export const CABIN_PARS = `
uniform vec4 uCabinLamp, uCabinBox;
uniform mat4 uCabin;
`;
export const CABIN_LIGHT = `
if (uCabinLamp.w > 0.0) {
  vec3 at = (uCabin * vec4(geometryPosition * mat3(viewMatrix) + cameraPosition, 1.0)).xyz, to = uCabinLamp.xyz - at;
  float inside = smoothstep(0.0, 0.05, uCabinBox.x - abs(at.x)) * smoothstep(0.0, 0.12, at.z - uCabinBox.y) * smoothstep(0.0, 0.15, uCabinBox.z - at.z) * step(-0.06, to.y);
  if (inside > 0.0) {
    // o lado que a câmera vê: há modelos com as faces do interior viradas ao contrário
    vec3 seen = cross(dFdx(vViewPosition), dFdy(vViewPosition));
    seen *= dot(seen, geometryViewDir) < 0.0 ? -1.0 : 1.0;
    vec3 n = mat3(uCabin) * ((dot(geometryNormal, seen) < 0.0 ? -geometryNormal : geometryNormal) * mat3(viewMatrix));
    float d2 = dot(to, to), low = mix(0.3, 1.0, smoothstep(uCabinBox.w, uCabinBox.w + 0.7, at.y));
    // a lente espalha a luz para baixo; o forro e os lados que a lâmpada não vê ficam com a luz que volta da cabine
    float facing = max(dot(n, to) * inversesqrt(d2), 0.0) * (0.35 + 0.65 * max(to.y, 0.0) * inversesqrt(d2));
    float inward = smoothstep(-0.1, 0.4, dot(n, normalize(vec3(0.0, uCabinLamp.y - 0.45, uCabinLamp.z - 0.35) - at)));
    vec3 glow = vec3(${COLOR.join(', ')}) * (uCabinLamp.w * inside * low);
    // plástico e tecido pretos de verdade devolvem uns 4% da luz (vários modelos usam preto puro); cores claras não estouram
    vec3 albedo = min(material.diffuseColor + 0.03, vec3(0.45));
    reflectedLight.directDiffuse += glow * (facing / (d2 + 0.25) + 0.16 * inward) * albedo;
  }
}
`;
export function bindCabinLight(shader) { Object.assign(shader.uniforms, uniforms); }

const _ray = new Raycaster(), _from = new Vector3(), _up = new Vector3();
_ray.layers.enableAll();

/** Altura do forro (m, no carro) sobre (x, z), ou null: a primeira superfície opaca acima dos olhos do motorista. */
function headliner(model, x, y, z) {
  model.updateWorldMatrix(true, true);
  _from.set(x, y, z).applyMatrix4(model.matrixWorld);
  _up.set(0, 1, 0).transformDirection(model.matrixWorld);
  _ray.set(_from, _up), _ray.far = 0.8;
  const hit = _ray.intersectObject(model, true).find(({ object: o }) => {
    const m = [].concat(o.material)[0];
    return !o.userData.baked && !m.transparent && m.visible;
  });
  return hit ? y + hit.distance : null;
}

/** Luminária de um carro. */
class DomeLamp {
  constructor(vehicle) {
    const { config, model } = vehicle, [, eyeY, eyeZ] = config.cockpitCamera, [halfWidth, halfLength] = config.bodyHalfSize || [0.9, 2.2];
    const [x, y, z] = config.domeLight || [0, headliner(model, 0, eyeY, eyeZ + AHEAD) ?? eyeY + 0.18, eyeZ + AHEAD];
    this.vehicle = vehicle;
    this.lamp = new Vector4(x, y - 0.03, z, 0);
    this.box = new Vector4(halfWidth - 0.06, Math.max(eyeZ - 1.75, 0.2 - halfLength), eyeZ + 1.05, eyeY - 0.95);
    this.level = 0;
    this.group = new Group();
    this.group.name = 'Luz interna';
    this.group.userData.dynamic = true;      // fora da fusão do nível de detalhe (CarBake.js)
    this.group.position.set(x, y, z);
    this.lens = new MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.45, emissive: 0xffc98a, emissiveIntensity: 0 });
    this.housing = new MeshStandardMaterial({ color: 0x8d897f, roughness: 0.7 });
    const add = (size, drop, material) => {
      const mesh = new Mesh(new BoxGeometry(...size), material);
      mesh.position.y = -drop;
      mesh.userData.dynamic = true;
      mesh.layers.set(RENDER_LAYERS.VEHICLE);
      this.group.add(mesh);
    };
    add(HOUSING, 0.006, this.housing), add(LENS, 0.014, this.lens);
    model.add(this.group);
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of this.group.children) mesh.geometry.dispose(), mesh.material.dispose();
  }
}

let dome = null;

/**
 * Chamado uma vez por quadro com o carro do jogador.
 * @param on ligada (controlador.cabinLight); inside: câmera dentro do carro (a luminária só é desenhada de dentro)
 */
export function updateCabinLight(vehicle, on, inside, dt) {
  if (dome && dome.vehicle !== vehicle) dome.dispose(), dome = null;
  if (!dome) {
    if (!vehicle || vehicle.disposed || !(on || inside)) return;
    dome = new DomeLamp(vehicle);
  }
  const target = on ? 1 : 0;
  dome.level += (target - dome.level) * Math.min(1, dt * FADE);
  if (Math.abs(target - dome.level) < 0.01) dome.level = target;
  dome.lens.emissiveIntensity = dome.level * 2.2;
  dome.group.visible = inside;
}

/** Antes de desenhar uma cena, com as matrizes já atualizadas (a conta é feita no referencial do carro). */
export function aimCabinLight(scene) {
  const { value: lamp } = uniforms.uCabinLamp;
  lamp.w = 0;
  if (!dome?.level) return;
  let top = dome.vehicle.model;
  while (top.parent) top = top.parent;
  if (top !== scene) return;
  lamp.copy(dome.lamp).w = dome.level * POWER;
  uniforms.uCabinBox.value.copy(dome.box);
  uniforms.uCabin.value.copy(dome.vehicle.model.matrixWorld).invert();
}

/** Depois de desenhar: as outras cenas (menus, interiores) não têm a luz deste carro. */
export function endCabinLight() { uniforms.uCabinLamp.value.w = 0; }

export const cabinLightState = () => ({ lamp: uniforms.uCabinLamp.value, dome });
