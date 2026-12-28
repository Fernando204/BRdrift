import { BoxGeometry, BufferGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { createCanvasTexture, noiseFill } from '../environment/textures.js';
import { DriftCollision } from '../environment/maps/highway/DriftCollision.js';

const BLOCK = 2.4;                    // m de cada bloco de concreto
const STACK = 0.68;                   // m entre pilhas de pneus
const BOARD_EVERY = 14;               // m entre placas de seta num fechamento comprido
const HALF = { m: 0.3, p: 0.32 };     // meia espessura na colisão
/** Perfil do bloco de concreto: [meia largura, altura]. */
const PROFILE = [[0.3, 0], [0.3, 0.1], [0.15, 0.36], [0.1, 0.84]];

/**
 * Fechamentos de uma corrida entre amigos: blocos de concreto, pilhas de pneus e placas de seta, nos lugares escolhidos
 * para cada pista por tools/gerar_circuitos.mjs. Só existem durante a corrida: o RaceSystem cria quando ela começa e
 * descarta (dispose) no fim, e o cenário fica como era. Três malhas instanciadas, sem nada para atualizar por quadro.
 * Cada segmento anda no sentido da corrida, então as setas das placas apontam para onde ir.
 */
export class RaceBarriers {
  constructor(scene, map, circuit, track) {
    this.scene = scene;
    this.meshes = [];
    this.trash = [];
    const list = circuit?.barriers || [];
    this.list = list;
    if (!list.length) return;
    this.collision = new DriftCollision([], { rects: [], circles: [], walls: list.map(b => [b[0], b[1], b[2], b[3], HALF[b[4]] || HALF.m, b[4]]) });
    const height = (x, z) => map.surfaceHeight?.(x, z, track.hasY ? track.sample(0).y : track.groundNear?.(x, z)) ?? 0;
    const blocks = [], stacks = [], boards = [];
    let run = BOARD_EVERY, tire = 0, last = null;
    for (const [x0, z0, x1, z1, kind] of list) {
      const L = Math.hypot(x1 - x0, z1 - z0);
      if (L < 0.05) continue;
      if (!last || Math.hypot(x0 - last[0], z0 - last[1]) > 0.5) run = BOARD_EVERY, tire = 0;
      last = [x1, z1];
      if (kind === 'p') {
        for (; tire < L; tire += STACK) stacks.push({ x: x0 + (x1 - x0) * tire / L, z: z0 + (z1 - z0) * tire / L });
        tire -= L;
        continue;
      }
      const n = Math.max(1, Math.round(L / BLOCK));
      for (let k = 0; k < n; k++) blocks.push([k / n, (k + 1) / n].map(t => [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]));
      run += L;
      if (run >= BOARD_EVERY && L > 1.2) run = 0, boards.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, dx: (x1 - x0) / L, dz: (z1 - z0) / L });
    }
    this.#blocks(blocks, height);
    this.#stacks(stacks, height);
    this.#boards(boards, height);
  }

  #add(geometry, material, count, place, shadow = true) {
    this.trash.push(geometry, material, ...(material.map ? [material.map] : []));
    if (!count) return null;
    const mesh = new InstancedMesh(geometry, material, count), m = new Matrix4();
    for (let i = 0; i < count; i++) place(i, m), mesh.setMatrixAt(i, m);
    mesh.computeBoundingSphere();
    mesh.castShadow = mesh.receiveShadow = shadow;
    mesh.name = 'Barreiras da corrida';
    this.scene.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  #blocks(blocks, height) {
    const map = createCanvasTexture(256, 128, (g, w, h) => {
      noiseFill(g, w, h, '#b9b7b0', 5000, 0.1);
      g.fillStyle = 'rgba(60,58,54,.35)', g.fillRect(0, 0, 3, h), g.fillRect(w - 3, 0, 3, h);
      for (let k = 0; k < 4; k++) g.fillStyle = k % 2 ? '#e9e7e0' : '#c8301f', g.fillRect(k * w / 4, h * 0.12, w / 4, h * 0.3);   // faixa vermelha e branca, como as zebras
      g.fillStyle = 'rgba(50,48,44,.3)', g.fillRect(0, h * 0.9, w, h * 0.1);
    });
    const X = new Vector3(), Y = new Vector3(), Z = new Vector3();
    this.#add(blockGeometry(), new MeshStandardMaterial({ map, roughness: 0.9 }), blocks.length, (i, m) => {
      const [[ax, az], [bx, bz]] = blocks[i], ay = height(ax, az), by = height(bx, bz);
      X.set(bx - ax, by - ay, bz - az);                                    // o comprimento do trecho entra na escala do eixo
      Z.set(-(bz - az), 0, bx - ax).normalize();
      Y.crossVectors(Z, X).normalize();
      m.makeBasis(X, Y, Z).setPosition((ax + bx) / 2, (ay + by) / 2 - 0.02, (az + bz) / 2);
    });
  }

  #stacks(stacks, height) {
    const map = createCanvasTexture(64, 128, (g, w, h) => {
      for (let k = 0; k < 4; k++) {
        g.fillStyle = k % 2 ? '#e4e2da' : '#17181b', g.fillRect(0, k * h / 4, w, h / 4);
        g.fillStyle = 'rgba(0,0,0,.55)', g.fillRect(0, k * h / 4, w, 4);
        g.fillStyle = 'rgba(0,0,0,.18)', g.fillRect(0, k * h / 4 + 14, w, 3);
      }
    });
    const geometry = new CylinderGeometry(0.33, 0.33, 0.88, 12, 1);
    this.#add(geometry, new MeshStandardMaterial({ map, roughness: 0.95 }), stacks.length, (i, m) => m.makeTranslation(stacks[i].x, height(stacks[i].x, stacks[i].z) + 0.44, stacks[i].z));
  }

  #boards(boards, height) {
    const map = createCanvasTexture(256, 64, (g, w, h) => {
      g.fillStyle = '#14130f', g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffc400';
      for (let k = 0; k < 4; k++) {
        const x = 12 + k * 62;
        g.beginPath(), g.moveTo(x, 6), g.lineTo(x + 22, 6), g.lineTo(x + 48, h / 2), g.lineTo(x + 22, h - 6), g.lineTo(x, h - 6), g.lineTo(x + 26, h / 2), g.fill();
      }
    });
    const q = new Quaternion(), UP = new Vector3(0, 1, 0), one = new Vector3(1, 1, 1), at = new Vector3();
    const place = y => (i, m) => {
      const b = boards[i];
      q.setFromAxisAngle(UP, Math.atan2(-b.dz, b.dx));                     // eixo x da placa = sentido da corrida
      m.compose(at.set(b.x, height(b.x, b.z) + y, b.z), q, one);
    };
    this.#add(boardGeometry(), new MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.35, roughness: 0.6, side: DoubleSide }), boards.length, place(1.3));
    this.#add(new BoxGeometry(0.07, 0.5, 0.07), new MeshStandardMaterial({ color: 0x5b6063, roughness: 0.6 }), boards.length, place(0.92), false);
  }

  #at = { u: 0, v: 0 };
  /** Carro contra as barreiras (dentro do passo da física), com a mesma resposta das muretas das arenas. */
  collide(state, half) {
    if (!this.collision) return;
    const p = this.#at;
    p.u = state.x, p.v = state.z;
    this.collision.resolve(p, state.h, half, 0, (nx, nz, depth) => {
      state.x += nx * depth, state.z += nz * depth;
      const vn = state.vx * nx + state.vz * nz;
      if (vn >= 0) return;
      const k = 0.985 - Math.min(0.3, -vn * 0.012);
      state.vx = (state.vx - 1.25 * vn * nx) * k, state.vz = (state.vz - 1.25 * vn * nz) * k;
      if (state.r) state.r *= 0.7;
    });
  }

  /** Traços no minimapa e no mapa do GPS. */
  draw(g, P, full) {
    if (!this.list.length) return;
    g.strokeStyle = '#ff4230', g.lineWidth = full ? 3 : 2, g.lineCap = 'butt';
    g.beginPath();
    for (const [x0, z0, x1, z1] of this.list) {
      let o = P(x0, z0);
      g.moveTo(o[0], o[1]);
      o = P(x1, z1);
      g.lineTo(o[0], o[1]);
    }
    g.stroke();
  }

  dispose() {
    for (const m of this.meshes) this.scene.remove(m), m.dispose();
    for (const t of this.trash) t.dispose();
    this.meshes = this.trash = [];
    this.collision = null;
  }
}

/** Bloco de 1 m no eixo x (a instância estica até o tamanho do trecho), com o perfil das barreiras de estrada. */
function blockGeometry() {
  const pos = [], uv = [], idx = [];
  const ring = [...PROFILE.map(([z, y]) => [z, y]), ...PROFILE.map(([z, y]) => [-z, y]).reverse()];
  const quad = (a, b, c, d, u) => {
    const i = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d), uv.push(...u), idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  for (let k = 0; k < ring.length - 1; k++) {
    const [z0, y0] = ring[k], [z1, y1] = ring[k + 1], v0 = y0 / 0.84, v1 = y1 / 0.84;
    quad([-0.5, y0, z0], [0.5, y0, z0], [0.5, y1, z1], [-0.5, y1, z1], [0, v0, 1, v0, 1, v1, 0, v1 === v0 ? v0 - 0.02 : v1]);
  }
  for (const s of [1, -1]) {                                               // as duas pontas
    for (let k = 0; k < PROFILE.length - 1; k++) {
      const [z0, y0] = PROFILE[k], [z1, y1] = PROFILE[k + 1];
      const a = [s * 0.5, y0, z0 * s], b = [s * 0.5, y0, -z0 * s], c = [s * 0.5, y1, -z1 * s], d = [s * 0.5, y1, z1 * s];
      quad(a, b, c, d, [0.02, 0.6, 0.1, 0.6, 0.1, 0.5, 0.02, 0.5]);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  g.dispose();
  flat.computeVertexNormals();
  return flat;
}

/** Placa de 2,2 × 0,55 m em pé, de frente para o eixo z. */
function boardGeometry() {
  const g = new BufferGeometry(), w = 1.1, h = 0.275;
  g.setAttribute('position', new Float32BufferAttribute([-w, -h, 0, w, -h, 0, w, h, 0, -w, h, 0], 3));
  g.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
