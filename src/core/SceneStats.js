import { characterManager } from '../characters/CharacterManager.js';

/** Contagens e estimativas para o painel de desempenho (F3). Só são chamadas com o painel aberto. */

/** O que está ativo no mundo agora. */
export function sceneCensus(game) {
  let objects = 0, lights = 0;
  game.scene.traverseVisible(o => { objects++; if (o.isLight) lights++; });
  return {
    vehicles: game.traffic.slots.filter(car => car.active).length + game.race.rivals.list.filter(r => r.vehicle).length,
    players: game.remote.count,
    people: characterManager.stats.total - characterManager.stats.hidden,
    lights, objects,
  };
}

/** Memória de vídeo estimada: vértices e índices das malhas da cena e texturas (4 bytes por ponto, com mipmaps). */
export function sceneMemory(scene) {
  const buffers = new Set(), textures = new Set();
  const addTexture = t => { if (t?.isTexture) textures.add(t.source || t); };
  scene.traverse(o => {
    const g = o.geometry;
    if (g?.attributes) {
      if (g.index) buffers.add(g.index.array);
      for (const a of Object.values(g.attributes)) buffers.add((a.data || a).array);
    }
    if (o.instanceMatrix) buffers.add(o.instanceMatrix.array);
    for (const m of o.material ? [].concat(o.material) : []) for (const value of Object.values(m)) addTexture(value);
  });
  let geometryMB = 0, textureMB = 0;
  for (const array of buffers) geometryMB += (array?.byteLength || 0) / 1048576;
  for (const source of textures) {
    const image = source.data || source.image;
    if (image?.width) textureMB += image.width * image.height * 4 * 1.33 / 1048576;
  }
  return { geometryMB, textureMB };
}
