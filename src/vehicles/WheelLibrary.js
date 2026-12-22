import { Box3 } from 'three';

/** Raio da aba do aro (m, na escala do modelo) das rodas que vieram dos carros; as esportivas têm todas a mesma. */
const FLANGES = { chevette: 0.181, saveiro: 0.226, mustang: 0.186 }, SPORT_FLANGE = 0.2215;

/** Rodas que podem ir em qualquer carro: um nó "Roda_<id>" por modelo (ids no catálogo do servidor). */
export const WHEEL_LIBRARY = 'assets/models/wheels/rodas.glb';

/**
 * Biblioteca de rodas, carregada só quando algum carro usa uma roda que não é a original (e uma vez só,
 * para todos os carros). Cada modelo é a roda do lado esquerdo, com a face de fora em +x e o cubo na
 * origem; o Vehicle redimensiona para o pneu original do carro e espelha para o lado direito.
 */
class WheelLibrary {
  constructor() {
    this.assets = null;
    this.gltf = null;
    this.loading = null;
    this.designs = new Map();   // id -> { node, box, flange }
  }

  init(assets) {
    this.assets = assets;
  }

  load() {
    if (!this.loading) {
      this.loading = this.assets.loadGLTF(WHEEL_LIBRARY, { lods: true }).then(gltf => (this.gltf = gltf));
      this.loading.catch(() => { this.loading = null; });   // permite tentar de novo
    }
    return this.loading;
  }

  /** Modelo pronto para clonar e a caixa dele (medida na origem), ou null se ainda não carregou / não existe. */
  design(id) {
    if (!this.gltf) return null;
    if (this.designs.has(id)) return this.designs.get(id);
    const node = this.gltf.scene.getObjectByName('Roda_' + id);
    if (!node) return null;
    node.position.set(0, 0, 0);
    node.rotation.set(0, 0, 0);
    node.scale.set(1, 1, 1);
    node.updateMatrixWorld(true);
    const design = { node, box: new Box3().setFromObject(node), flange: FLANGES[id] ?? SPORT_FLANGE };
    this.designs.set(id, design);
    return design;
  }
}

export const wheelLibrary = new WheelLibrary();
