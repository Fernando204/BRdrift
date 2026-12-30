import { MeshDepthMaterial, RGBADepthPacking } from 'three';

/**
 * O Three.js desenha todas as sombras com um material só, e o shader dele muda entre malha comum, com esqueleto e instanciada:
 * a cada troca no meio da passada o material é reavaliado (até 19 vezes por quadro com outros jogadores por perto). Aqui cada
 * tipo ganha o seu; o shader é o mesmo. As malhas comuns ficam com o do Three.js, e as recortadas por textura
 * (alphaTest) também, porque ele já dá um para cada uma.
 */
const kinds = new Map();

export function shadowKind(mesh) {
  const m = mesh.material;
  if (Array.isArray(m) || m.alphaTest > 0 || m.displacementMap) return;
  const morphs = mesh.geometry.morphAttributes.position?.length || 0;
  const key = (mesh.isSkinnedMesh ? 1 : 0) + (mesh.isInstancedMesh ? 2 : 0) + (mesh.instanceColor ? 4 : 0) + morphs * 8;
  if (!key) return;
  if (!kinds.has(key)) kinds.set(key, new MeshDepthMaterial({ depthPacking: RGBADepthPacking }));
  mesh.customDepthMaterial = kinds.get(key);
}
