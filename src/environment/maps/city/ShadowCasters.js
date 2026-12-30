import { InstancedMesh, DynamicDrawUsage } from 'three';
import { RENDER_LAYERS } from '../../../utils/Constants.js';
import { finish } from '../../../core/streaming/Pacer.js';

const CELL = 50;

/**
 * Sombras da cidade só com o que está perto do jogador.
 *
 * O mapa de sombra do sol cobre ±35 m em volta do jogador, mas cada malha instanciada da cidade
 * reúne centenas de instâncias; desenhá-las inteiras no mapa de sombra desperdiçava GPU.
 * Aqui, para cada tipo de objeto (paredes, telhados, lajes, troncos, copas) há uma InstancedMesh
 * "só de sombra" (camada SHADOW_ONLY: a câmera principal não a vê) com as instâncias num raio
 * que cobre tudo o que pode lançar sombra dentro dessa área. As malhas visíveis não projetam sombra.
 */
export class ShadowCasters {
  /**
   * @param kinds  { nome: { geometry, material, matrices: Float32Array (16 por instância), x: Float32Array, z: Float32Array } }
   * @param radius raio (m) a partir do jogador com as instâncias que projetam sombra
   * @param farRadius raio das que entram só no mapa de sombra de longe (Lighting.js), refeito de vez em quando
   */
  constructor(kinds, parent, radius, farRadius = 210) {
    this.radius = radius;
    this.farRadius = farRadius;
    this.lastX = Infinity;
    this.lastZ = Infinity;
    this.enabled = true;
    this.pools = [];
    if (kinds) finish(this.#gather(kinds, parent));
  }

  /** O mesmo, em etapas (gerador que devolve o conjunto pronto). */
  static *create(kinds, parent, radius, farRadius) {
    const casters = new ShadowCasters(null, parent, radius, farRadius);
    yield* casters.#gather(kinds, parent);
    return casters;
  }

  *#gather(kinds, parent) {
    // tipos com a mesma geometria (paredes, muros e lajes são a mesma caixa) viram uma malha só
    const byGeo = new Map();
    for (const k of Object.values(kinds)) {
      if (!k.x.length) continue;
      const list = byGeo.get(k.geometry);
      list ? list.push(k) : byGeo.set(k.geometry, [k]);
    }
    const merged = [...byGeo.values()].map(list => list.length === 1 ? list[0] : {
      geometry: list[0].geometry, material: list[0].material,
      matrices: concat(list.map(k => k.matrices)), x: concat(list.map(k => k.x)), z: concat(list.map(k => k.z)),
    });
    for (const kind of merged) {
      const n = kind.x.length;
      if (!n) continue;
      const cells = new Map();   // célula -> índices das instâncias
      for (let i = 0; i < n; i++) {
        if (!(i & 4095)) yield;
        const k = Math.floor(kind.x[i] / CELL) * 100003 + Math.floor(kind.z[i] / CELL);
        const list = cells.get(k);
        list ? list.push(i) : cells.set(k, [i]);
      }
      const capacity = Math.min(n, 4096);
      const mesh = new InstancedMesh(kind.geometry, kind.material, capacity);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.count = 0;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      mesh.layers.set(RENDER_LAYERS.SHADOW_ONLY);
      parent.add(mesh);
      // as instâncias de perto vêm primeiro na lista: o mapa de sombra de perto desenha só elas
      const pool = { kind, cells, mesh, capacity, near: 0, total: 0 };
      mesh.onBeforeShadow = (_r, _o, _c, shadowCamera) => { mesh.count = shadowCamera.userData.far ? pool.total : pool.near; };
      mesh.onAfterShadow = () => { mesh.count = pool.total; };
      this.pools.push(pool);
    }
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    for (const p of this.pools) p.mesh.visible = enabled && p.mesh.count > 0;
    this.lastX = Infinity;
  }

  /** Reúne as instâncias próximas quando o jogador anda mais de 10 m. */
  update(x, z) {
    if (!this.enabled || (Math.abs(x - this.lastX) < 10 && Math.abs(z - this.lastZ) < 10)) return;
    this.lastX = x;
    this.lastZ = z;
    const R = this.farRadius, R2 = R * R, N2 = this.radius ** 2;
    const i0 = Math.floor((x - R) / CELL), i1 = Math.floor((x + R) / CELL);
    const j0 = Math.floor((z - R) / CELL), j1 = Math.floor((z + R) / CELL);
    for (const p of this.pools) {
      const { kind, cells, mesh, capacity } = p, src = kind.matrices, dst = mesh.instanceMatrix.array;
      let count = 0;
      for (const ring of [0, 1]) {           // 0: até o raio de perto; 1: o resto
        for (let i = i0; i <= i1 && count < capacity; i++) {
          for (let j = j0; j <= j1 && count < capacity; j++) {
            const list = cells.get(i * 100003 + j);
            if (!list) continue;
            for (const idx of list) {
              const dx = kind.x[idx] - x, dz = kind.z[idx] - z, d2 = dx * dx + dz * dz;
              if (d2 > R2 || (d2 > N2) !== (ring === 1)) continue;
              const o = idx * 16, q = count * 16;
              for (let e = 0; e < 16; e++) dst[q + e] = src[o + e];
              if (++count === capacity) break;
            }
          }
        }
        if (!ring) p.near = count;
      }
      p.total = mesh.count = count;
      mesh.visible = count > 0;            // sem instâncias perto: nem entra na lista de desenho
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

function concat(arrays) {
  const out = new Float32Array(arrays.reduce((t, a) => t + a.length, 0));
  let o = 0;
  for (const a of arrays) out.set(a, o), o += a.length;
  return out;
}
