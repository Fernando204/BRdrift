import { FRONT, HANGAR } from '../environment/airport/AirportLayout.js';

/**
 * O mapa visto pela física do voo (FlightModel): o chão, a água e o que há para bater.
 *
 * As construções são as mesmas dos carros (retângulos girados), aqui com o topo delas; as árvores viram um tronco com a copa.
 * Nada é criado por consulta: a física pergunta umas mil vezes por segundo perto do chão.
 */
const DEFAULT_TOP = 7;          // m: obstáculo sem altura anotada (muros, quiosques, marcos)
const CLEAR = 170;              // m acima do chão em que não há construção nem árvore
const RING = 4;

export class FlightWorld {
  constructor(map) {
    this.map = map;
    this.out = Array.from({ length: RING }, () => ({ y: 0, water: false, rough: false }));
    this.turn = 0;
    this.query = { x: 0, z: 0, groundY: 0 };
    this.surface = { onRoad: false, height: 0, distance: 0, kind: 0, base: 0 };
    this.at = null;
    this.tree = t => {
      const p = this.at, d = Math.hypot(p.x - t[0], p.z - t[1]), s = t[2] / 0.4;
      if (t[2] >= 3) return;                                // rotatórias e canteiros grandes: só o chão
      const h = p.y - p.floor;
      if (t[2] < 0.24) { if (d < t[2] + 0.25 && h < 8.5) this.found = true; return; }    // postes e placas
      if (h < 1.6 * s + 1 ? d < t[2] + 0.3 : h < 7.4 * s && d < 2.1 * s) this.found = true;
    };
  }

  ground(x, z, y) {
    const o = this.out[this.turn = (this.turn + 1) % RING], q = this.query, s = this.surface;
    q.x = x, q.z = z, q.groundY = y;
    s.onRoad = false, s.height = 0;
    this.map.surfaceUnder(q, s);
    o.y = s.height, o.rough = !s.onRoad, o.water = false;
    const w = this.map.waterAt(x, z);
    if (w && o.y <= w.y + 0.5) o.y = w.y, o.water = true;
    return o;
  }

  /** Altura do chão sem as construções. */
  height(x, z, y) { return this.ground(x, z, y).y; }

  hit(x, y, z) {
    const map = this.map, floor = map.terrain.heightAt(x, z, y);
    if (y - floor > CLEAR) return false;
    for (const o of map.obstaclesAt(x, z)) {
      const top = o[6] ?? floor + DEFAULT_TOP;
      if (y >= top) continue;
      const dx = x - o[0], dz = z - o[1];
      if (Math.abs(dx * o[2] + dz * o[3]) < o[4] && Math.abs(-dx * o[3] + dz * o[2]) < o[5]) return true;
    }
    const L = map.airport?.layout;
    if (L && L.contains(x, z)) {
      const p = L.toLocal(x, z);
      if (y < map.airport.y + HANGAR.h + 1.2 && p.v < FRONT && p.v > FRONT - HANGAR.d && L.hangars.some(h => Math.abs(p.u - h.u) < HANGAR.w / 2)) return true;
    }
    if (map.viaducts && y > map.viaducts.underside(x, z, y - 1.7) && y < map.surfaceHeight(x, z, y + 3) - 0.4) return true;
    this.at = { x, y, z, floor }, this.found = false;
    map.forEachObstacleNear(x, z, this.tree);
    return this.found;
  }
}
