import { Group, Mesh, PlaneGeometry, Vector3 } from 'three';
import { Appearance } from './Appearance.js';
import { CharacterModel } from './CharacterModel.js';
import { characterLibrary } from './CharacterLibrary.js';

/**
 * Um homem e uma mulher que nunca aparecem no jogo: entram só nos quadros de preparação dos shaders (Game.prewarmShaders),
 * que não vão para a tela. Sem eles, a primeira pessoa a surgir na rua pararia o jogo por mais de meio segundo, compilando
 * o material do corpo, do cabelo e dos olhos. Ficam na memória porque o Three.js descarta o shader que ninguém usa.
 */
let cast = null;
const samples = new Group(), sheet = new PlaneGeometry(0.01, 0.01);

const ahead = new Vector3();

/**
 * Põe o elenco na frente da câmera (null enquanto os personagens não carregaram).
 * @param materials outros materiais que ainda não apareceram (salões dos restaurantes, relevo)
 */
export function shaderCast(camera, materials = []) {
  if (!characterLibrary.ready) return null;
  if (!cast) {
    cast = new Group();
    for (const body of ['male', 'female']) cast.add(new CharacterModel(Appearance.fromSeed('elenco', { body, beard: true })).scene);
    cast.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
  }
  samples.clear();
  for (const material of materials) {
    const mesh = new Mesh(sheet, material);
    mesh.frustumCulled = false;
    samples.add(mesh);
  }
  cast.add(samples);
  cast.position.copy(camera.position).add(camera.getWorldDirection(ahead).multiplyScalar(8));
  return cast;
}
