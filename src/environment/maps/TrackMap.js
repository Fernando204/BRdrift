import { drawPlayers } from '../../ui/PlayerMarkers.js';
import {
  Group, Vector3, Mesh, BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, CylinderGeometry, BoxGeometry, CatmullRomCurve3,
} from 'three';
import { createCanvasTexture, noiseFill } from '../textures.js';
import { surface } from '../surfaces.js';
import { TreeField, leafTint } from '../flora.js';
import { disposeObject3D, storage, freezeStatic } from '../../utils/Helpers.js';
import { formatLapTime } from '../../utils/MathUtils.js';
import { STORAGE_KEYS } from '../../utils/Constants.js';
import { TerrainField } from './terrain/TerrainField.js';

export const CONTROL_POINTS = [
  [0, -170], [95, -175], [175, -115], [185, -25], [120, 35], [135, 115], [65, 180],
  [-45, 150], [-75, 80], [-155, 60], [-195, -30], [-135, -120], [-60, -105],
];
const SAMPLES = 700;          // pontos ao longo da pista
const ROAD_HALF_WIDTH = 8.2;  // até onde conta como asfalto (inclui a zebra)
/** Altura do piso pela distância ao eixo: asfalto (fita a 2 cm), zebra (3 cm) e gramado (0). */
const trackHeight = d => (d < 7 ? 0.02 : d < 8.3 ? 0.03 : 0);
const TREE_COUNT = 620;
/** Linha de borracha que passeia pela pista, marbles e poeira nas beiradas (vMapUv.x de borda a borda, 12 m por repetição). */
const RACE_LINE = `float x = vMapUv.x, m = vMapUv.y * 12.0;
float d1 = (x - 0.3 - 0.3 * (sRuido(vSp.xz * 0.0046).a - 0.5)) / 0.1, d2 = (x - 0.66 - 0.26 * (sRuido(vSp.zx * 0.0061 + 0.2).r - 0.5)) / 0.14;
float bor = (exp(-d1 * d1) * 0.75 + exp(-d2 * d2)) * (0.35 + 0.85 * sRuido(vec2(x * 3.0, m * 0.012)).g) * (0.6 + 0.8 * sRuido(vec2(x * 9.0, m * 0.03)).a);
c = mix(c, S_BORRACHA, clamp(bor * 0.6, 0.0, 0.8));
c = sPoeira(c, (1.0 - smoothstep(0.0, 0.08, min(x, 1.0 - x))) * (0.12 + 0.45 * nB.g));`;
const CURB_WEAR = 'c = mix(c, S_BORRACHA * 2.0, smoothstep(0.45, 0.8, sRuido(vec2(vMapUv.x * 0.7, vMapUv.y * 0.12)).g) * 0.55); c = sPoeira(c, 0.18 * nB.g);';

/** Circuito fechado com zebras, pórtico de largada, árvores e contagem de voltas. */
export class TrackMap {
  static async create() {
    return new TrackMap();
  }

  constructor() {
    this.id = 'circuito';
    this.terrain = TerrainField.FLAT;            // mapa plano (ver CityMap.terrain)
    this.returnHint = 'volte para a pista';   // aviso de fim do mapa (Boundary)
    this.fogFar = 700;
    this.groundScale = 1;
    this.bodyClass = '';
    this.group = new Group();

    const curve = new CatmullRomCurve3(CONTROL_POINTS.map(p => new Vector3(p[0], 0, p[1])), true, 'centripetal');
    this.length = curve.getLength();
    this.points = curve.getSpacedPoints(SAMPLES).slice(0, SAMPLES);
    this.tangents = this.points.map((_, i) => curve.getTangentAt(i / SAMPLES));
    this.normals = this.tangents.map(t => new Vector3(t.z, 0, -t.x));
    this.index = 0;              // índice do ponto da pista mais próximo do carro

    this.#buildRoad();
    this.#buildGate();
    this.#buildTrees();
    this.#buildMinimapPath();
    freezeStatic(this.group);   // pista, portal e árvores não se movem

    this.best = +storage.get(STORAGE_KEYS.bestLap, 0) || 0;
    this.resetLaps();
    this.onLap = null;           // (mensagem, recorde?) => void
  }

  // ------------------------------------------------------------------ construção
  #ribbon(from, to, y, texture, offset, kind, extra) {
    const pos = [], uv = [], idx = [];
    for (let h = 0; h <= SAMPLES; h++) {
      const p = this.points[h % SAMPLES], n = this.normals[h % SAMPLES];
      pos.push(p.x + n.x * from, y, p.z + n.z * from, p.x + n.x * to, y, p.z + n.z * to);
      uv.push(0, h / SAMPLES, 1, h / SAMPLES);
      if (h < SAMPLES) { const d = h * 2; idx.push(d, d + 1, d + 2, d + 1, d + 3, d + 2); }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    if (geo.attributes.normal.getY(0) < 0) { geo.setIndex(idx.reverse()); geo.computeVertexNormals(); }
    const mesh = new Mesh(geo, surface(new MeshStandardMaterial({
      map: texture, roughness: 0.93, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset,
    }), kind, { wear: 0.45, key: 'circuito', extra }));
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  #buildRoad() {
    const asphalt = createCanvasTexture(256, 256, (g, w, h) => {
      noiseFill(g, w, h, '#4d4b49', 3e3, 0.05);
      g.fillStyle = '#e8e8e8', g.fillRect(w * 0.035, 0, 7, h), g.fillRect(w * 0.965 - 7, 0, 7, h), g.fillRect(w / 2 - 3, 0, 6, h * 0.5);
    }, 1, this.length / 12);
    const curb = createCanvasTexture(64, 64, (g, w, h) => {
      g.fillStyle = '#dcdcdc', g.fillRect(0, 0, w, h), g.fillStyle = '#c8191f', g.fillRect(0, 0, w, h / 2);
    }, 1, this.length / 2.6);
    this.#ribbon(-7, 7, 0.02, asphalt, -2, 'asfalto', RACE_LINE);
    this.#ribbon(7, 8.3, 0.03, curb, -3, 'pintura', CURB_WEAR);
    this.#ribbon(-8.3, -7, 0.03, curb, -3, 'pintura', CURB_WEAR);
  }

  #buildGate() {
    const gate = new Group();
    const metal = new MeshStandardMaterial({ color: 14540253, metalness: 0.6, roughness: 0.4 });
    const postGeo = new CylinderGeometry(0.25, 0.25, 7);
    for (const x of [-8.8, 8.8]) {
      const post = new Mesh(postGeo, metal);
      post.position.set(x, 3.5, 0);
      post.castShadow = true;
      gate.add(post);
    }
    const checker = createCanvasTexture(256, 32, (g) => {
      for (let a = 0; a < 32; a++) for (let c = 0; c < 4; c++) g.fillStyle = (a + c) % 2 ? '#fff' : '#111', g.fillRect(a * 8, c * 8, 8, 8);
    });
    const banner = new Mesh(new BoxGeometry(18, 1.4, 0.3), new MeshStandardMaterial({ map: checker }));
    banner.position.y = 6.6;
    banner.castShadow = true;
    gate.add(banner);
    gate.position.copy(this.points[0]);
    gate.rotation.y = Math.atan2(this.tangents[0].x, this.tangents[0].z);
    this.group.add(gate);
  }

  #buildTrees() {
    this.trees = [];   // [x, z, raio]
    this.flora = new TreeField(this.group, { shadows: 60 });
    for (let t = 0; t < TREE_COUNT;) {
      const x = (Math.random() - 0.5) * 840, z = (Math.random() - 0.5) * 840;
      this.index = 0;
      if (this.distanceToTrack(x, z) < 18) continue;
      const r = 0.8 + Math.random() * 0.8, v = Math.random(), k = r * 1.2;
      this.flora.add(v < 0.34 ? 'pine' : v < 0.66 ? 'tree' : v < 0.9 ? 'tall' : 'wide', x, 0, z, k, v * 60, leafTint(Math.random(), Math.random()), k * (0.9 + 0.25 * Math.random()));
      this.trees.push([x, z, 0.4 * r]);
      t++;
    }
    this.index = 0;
    this.flora.build();
  }

  /** A cada quadro: árvores de perto e de longe, e as que projetam sombra. */
  updateView(camera, focus) {
    this.flora.update(camera.position.x, camera.position.z, focus);
  }

  setDetail({ lodDistance, shadows }) {
    if (lodDistance) this.flora.setDetail(lodDistance);
    if (shadows !== undefined) this.flora.casters.setEnabled(shadows);
  }

  #buildMinimapPath() {
    let minX = 1e9, minZ = 1e9, maxX = -1e9, maxZ = -1e9;
    for (const p of this.points) minX = Math.min(minX, p.x), maxX = Math.max(maxX, p.x), minZ = Math.min(minZ, p.z), maxZ = Math.max(maxZ, p.z);
    this.mini = { minX, minZ, scale: 0, path: null, size: 0 };
    this.miniBounds = { minX, minZ, maxX, maxZ };
  }

  // ------------------------------------------------------------------ consultas da pista
  /** Distância até a linha central; atualiza o índice do ponto mais próximo (busca local, depois global). */
  distanceToTrack(x, z) {
    let best = 1e9, bestIdx = this.index;
    const test = r => {
      const p = this.points[r], d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < best) best = d, bestIdx = r;
    };
    for (let r = -25; r <= 25; r++) test((this.index + r + SAMPLES) % SAMPLES);
    if (best > 900) for (let r = 0; r < SAMPLES; r++) test(r);
    this.index = bestIdx;
    return Math.sqrt(best);
  }

  /** Igual a distanceToTrack, mas sem mexer no índice (usado pelas marcas de pneu). */
  #localDistance(x, z) {
    let best = 1e9;
    for (let n = -25; n <= 25; n++) {
      const p = this.points[(this.index + n + SAMPLES) % SAMPLES], d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  isOnRoad(x, z) {
    return this.#localDistance(x, z) < ROAD_HALF_WIDTH;
  }

  /** Antes do passo da física: em que tipo de piso o carro está. */
  surfaceUnder(state, out) {
    out.distance = this.distanceToTrack(state.x, state.z);
    out.onRoad = out.distance < ROAD_HALF_WIDTH;
    out.height = trackHeight(out.distance);
    return out;
  }

  /** Altura do piso em (x, z) (carros remotos). */
  surfaceHeight(x, z) {
    return trackHeight(this.distanceToTrack(x, z));
  }

  forEachObstacleNear(x, z, fn) {
    for (const t of this.trees) fn(t);
  }

  /** Longe demais da pista: o jogo leva o jogador de volta para trás (Boundary). */
  isOutside(x, z) {
    return this.#localDistance(x, z) > 150;
  }

  /** Rede de segurança: se o carro passou de 160 m da pista, puxa de volta para perto dela. */
  collideVehicle(state, surface) {
    if (surface.distance <= 160) return;
    const p = this.points[this.index], dx = p.x - state.x, dz = p.z - state.z, d = Math.hypot(dx, dz);
    state.x += dx / d * (surface.distance - 160);
    state.z += dz / d * (surface.distance - 160);
    state.vx *= 0.5;
    state.vz *= 0.5;
  }

  collideBody() { /* o circuito não tem construções */ }

  /** Posiciona o carro: na largada, ou no ponto da pista mais próximo (tecla "voltar à pista"). */
  spawn(state, nearCurrent) {
    const i = nearCurrent ? this.index : SAMPLES - 6;
    const p = this.points[i], t = this.tangents[i];
    state.x = p.x;
    state.z = p.z;
    state.h = Math.atan2(t.x, t.z);
    this.index = i;
  }

  // ------------------------------------------------------------------ voltas
  resetLaps() {
    this.sectors = 7;
    this.lapRunning = false;
    this.lapStart = 0;
    this.lapsDone = 0;
  }

  /** Compensa o tempo em que o jogo ficou pausado. */
  shiftTimers(ms) {
    if (this.lapRunning) this.lapStart += ms;
  }

  /** Chamado após cada passo da física: setores, volta completa e recorde. */
  updateProgress(state) {
    const prev = this.index, N = SAMPLES;
    this.distanceToTrack(state.x, state.z);
    const i = this.index;
    if (i > N * 0.25 && i < N * 0.5) this.sectors |= 1;
    if (i > N * 0.5 && i < N * 0.75) this.sectors |= 2;
    if (i > N * 0.75 && i < N * 0.95) this.sectors |= 4;
    if (!(prev > N * 0.9 && i < N * 0.1 && this.sectors === 7)) return;
    const now = performance.now();
    if (this.lapRunning) {
      const lapMs = now - this.lapStart;
      this.lapsDone++;
      let text = 'Volta ' + this.lapsDone + ': ' + formatLapTime(lapMs);
      const record = !this.best || lapMs < this.best;
      if (record) {
        this.best = lapMs;
        storage.set(STORAGE_KEYS.bestLap, lapMs);
        text += ' – novo recorde!';
      }
      this.onLap?.(text);
    }
    this.lapRunning = true;
    this.lapStart = now;
    this.sectors = 0;
  }

  get currentLap() {
    return this.lapsDone + 1;
  }

  timerText(now) {
    return this.lapRunning ? formatLapTime(now - this.lapStart) : '0:00.000';
  }

  // ------------------------------------------------------------------ minimapa
  drawMinimap(g, canvas, focus, remote) {
    const W = canvas.width;
    if (this.mini.size !== W) {
      const b = this.miniBounds, scale = (W - 20) / Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
      const path = new Path2D();
      this.points.forEach((p, i) => {
        const x = (p.x - b.minX) * scale + 10, y = (p.z - b.minZ) * scale + 10;
        i ? path.lineTo(x, y) : path.moveTo(x, y);
      });
      path.closePath();
      this.mini = { scale, path, size: W };
    }
    const b = this.miniBounds, s = this.mini.scale;
    g.clearRect(0, 0, W, canvas.height);
    g.lineWidth = 5;
    g.strokeStyle = 'rgba(255,255,255,.75)';
    g.stroke(this.mini.path);
    const out = this.miniOut || (this.miniOut = [0, 0]);
    this.miniProject ||= (x, z) => (out[0] = (x - this.miniBounds.minX) * this.mini.scale + 10, out[1] = (z - this.miniBounds.minZ) * this.mini.scale + 10, out);
    drawPlayers(g, remote, this.miniProject, { size: 6 });
    this.overlay?.(g, this.miniProject, s, false);   // corrida: barreiras, próximo checkpoint
    g.fillStyle = '#ff4d3a';
    g.beginPath();
    g.arc((focus.x - b.minX) * s + 10, (focus.z - b.minZ) * s + 10, 4.5, 0, 7);
    g.fill();
  }

  setNight() {}

  dispose() {
    disposeObject3D(this.group);
    this.trees = this.points = this.tangents = this.normals = null;
  }
}
