import { Color, Vector4 } from 'three';

/**
 * Luz de teto dos salões (restaurantes) calculada dentro do material, e não como PointLight na cena.
 *
 * Uma PointLight entra na conta de TODOS os materiais da passada em que está (no caso, a dos carros), mesmo apagada e a
 * quilômetros, e obriga o Three.js a reavaliar os shaders a cada quadro quando as passadas têm luzes diferentes. Aqui só
 * quem pode estar dentro de um salão (personagens e os materiais do próprio salão) carrega a conta, e ela só roda para os
 * pontos que caem no terreno de um salão aceso: a luz não vaza para a calçada nem para os carros na rua.
 *
 * A fórmula é a mesma das luzes do Three.js (atenuação e RE_Direct), então a imagem dentro do salão não muda.
 */
export const ROOMS = 2;                     // salões acesos ao mesmo tempo
export const LIGHTS_PER_ROOM = 2;
const RANGE = 15, DECAY = 1.6;

const uniforms = {
  roomLights: { value: Array.from({ length: ROOMS * LIGHTS_PER_ROOM }, () => new Vector4()) },   // x, y, z, intensidade
  roomFrames: { value: Array.from({ length: ROOMS }, () => new Vector4()) },                      // origem x, z, cos, sen
  roomRects: { value: Array.from({ length: ROOMS }, () => new Vector4()) },                       // u0, v0, u1, v1
  roomColor: { value: new Color(0xffdcae) },
  roomCount: { value: 0 },
};

const PARS = `
uniform vec4 roomLights[${ROOMS * LIGHTS_PER_ROOM}];
uniform vec4 roomFrames[${ROOMS}];
uniform vec4 roomRects[${ROOMS}];
uniform vec3 roomColor;
uniform int roomCount;`;

const LIGHT = `
if (roomCount > 0) {
  vec3 roomPoint = cameraPosition + geometryPosition * mat3(viewMatrix);   // ponto no mundo
  for (int r = 0; r < ${ROOMS}; r++) {
    if (r >= roomCount) break;
    vec4 F = roomFrames[r], Q = roomRects[r];
    vec2 d = roomPoint.xz - F.xy, uv = vec2(d.x * F.z + d.y * F.w, d.y * F.z - d.x * F.w);
    if (uv.x < Q.x || uv.y < Q.y || uv.x > Q.z || uv.y > Q.w) continue;
    for (int k = 0; k < ${LIGHTS_PER_ROOM}; k++) {
      vec4 L = roomLights[r * ${LIGHTS_PER_ROOM} + k];
      vec3 toLight = (viewMatrix * vec4(L.xyz, 1.0)).xyz - geometryPosition;
      float away = length(toLight);
      directLight.direction = toLight / away;
      directLight.color = roomColor * L.w * getDistanceAttenuation(away, ${RANGE.toFixed(1)}, ${DECAY.toFixed(1)});
      directLight.visible = true;
      RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    }
  }
}`;

const patched = new WeakSet();

/** Faz o material (Standard/Physical) receber a luz dos salões. Pode ser chamado de novo no mesmo material. */
export function roomLit(material) {
  if (!material?.isMeshStandardMaterial || patched.has(material)) return material;
  patched.add(material);
  const compile = material.onBeforeCompile;
  const base = material.customProgramCacheKey();   // o padrão do Three.js é o texto do onBeforeCompile: guardar antes de trocá-lo
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>' + PARS)
      .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>' + LIGHT);
  };
  material.customProgramCacheKey = () => 'salao|' + base;
  return material;
}

/**
 * Salões acesos agora (no máximo ROOMS).
 * @param rooms [{ x, z, cos, sin, rect: [u0, v0, u1, v1], lights: [[x, y, z, intensidade], ...] }]
 */
export function setRooms(rooms) {
  const n = uniforms.roomCount.value = Math.min(rooms.length, ROOMS);
  for (let r = 0; r < n; r++) {
    const room = rooms[r];
    uniforms.roomFrames.value[r].set(room.x, room.z, room.cos, room.sin);
    uniforms.roomRects.value[r].fromArray(room.rect);
    for (let k = 0; k < LIGHTS_PER_ROOM; k++) uniforms.roomLights.value[r * LIGHTS_PER_ROOM + k].fromArray(room.lights[k]);
  }
}

export const litRooms = () => uniforms.roomCount.value;
