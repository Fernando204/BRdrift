import {
  Group, Mesh, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial, BoxGeometry, PlaneGeometry, DoubleSide, AdditiveBlending,
} from 'three';
import { createCanvasTexture } from '../../environment/textures.js';
import { RENDER_LAYERS } from '../../utils/Constants.js';

const ROUTE_Y = 0.085;
const GATE_H = 5;

/**
 * O que só quem está correndo vê: a faixa do percurso no asfalto (setas laranja andando no sentido da corrida) e
 * dois portais de luz, no próximo checkpoint e no seguinte (o da chegada é quadriculado). Transparentes: ficam na
 * passada do carro, como a rota do GPS.
 */
export class RaceMarkers {
  constructor(scene) {
    this.ground = () => 0;   // relevo: altura do piso em (x, z, altura de referência) (o RaceSystem liga no mapa; plano: 0)
    this.scene = scene;
    this.root = new Group();
    this.root.name = 'Marcadores da corrida';
    this.arrows = createCanvasTexture(64, 64, (g, w, h) => {
      g.clearRect(0, 0, w, h), g.fillStyle = 'rgba(255,140,20,.45)', g.fillRect(0, 0, w, h);
      g.strokeStyle = '#ffe3b0', g.lineWidth = 9, g.lineJoin = 'round';
      g.beginPath(), g.moveTo(12, 44), g.lineTo(32, 20), g.lineTo(52, 44), g.stroke();
    });
    this.line = new Mesh(new BufferGeometry(), new MeshBasicMaterial({
      map: this.arrows, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
      polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8,
    }));
    this.line.frustumCulled = false;
    this.line.renderOrder = 3;
    const banner = (text, checkered) => createCanvasTexture(512, 96, (g, w, h) => {
      if (checkered) {
        const q = h / 3;
        for (let i = 0; i < w / q; i++) for (let j = 0; j < 3; j++) g.fillStyle = (i + j) % 2 ? '#111' : '#f5f5f5', g.fillRect(i * q, j * q, q, q);
        g.fillStyle = 'rgba(0,0,0,.6)', g.fillRect(w * 0.25, h * 0.12, w * 0.5, h * 0.76);
      } else {
        g.fillStyle = 'rgba(255,120,0,.85)', g.fillRect(0, 0, w, h);
      }
      g.fillStyle = '#fff', g.font = '900 54px "Arial Black", Arial, sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
      g.fillText(text, w / 2, h / 2 + 2);
    });
    this.textures = { cp: banner('CHECKPOINT', false), finish: banner('CHEGADA', true), lap: banner('VOLTA', true) };
    this.gates = [this.#gate(1), this.#gate(0.35)];
    this.root.add(this.line, ...this.gates.map(g => g.group));
    this.root.traverse(o => o.layers.set(RENDER_LAYERS.VEHICLE));
    this.root.visible = false;
    scene.add(this.root);
  }

  #gate(opacity) {
    const group = new Group();
    const post = new MeshBasicMaterial({ color: 0xff8a1a, transparent: true, opacity: 0.85 * opacity, depthWrite: false, blending: AdditiveBlending });
    const glow = new MeshBasicMaterial({ color: 0xff7a00, transparent: true, opacity: 0.16 * opacity, depthWrite: false, side: DoubleSide, forceSinglePass: true, blending: AdditiveBlending });
    const sign = new MeshBasicMaterial({ map: this.textures.cp, transparent: true, opacity, side: DoubleSide, forceSinglePass: true, depthWrite: false });
    const left = new Mesh(new BoxGeometry(0.35, GATE_H, 0.35), post), right = new Mesh(left.geometry, post);
    left.position.y = right.position.y = GATE_H / 2;
    const curtain = new Mesh(new PlaneGeometry(1, GATE_H), glow);
    curtain.position.y = GATE_H / 2;
    const board = new Mesh(new PlaneGeometry(1, 1), sign);
    board.position.y = GATE_H + 0.55;
    board.rotation.y = Math.PI;                       // de frente para quem chega (o portal olha para onde a pista vai)
    group.add(left, right, curtain, board);
    group.visible = false;
    return { group, left, right, curtain, board, sign };
  }

  /** Mostra a faixa do percurso (uma volta, ou a arrancada inteira). */
  setRoute(track) {
    this.track = track;
    const pos = [], uv = [], idx = [], hw = 0.9, p = {};
    const end = track.closed ? track.lap : track.total, step = 3;
    let k = 0;
    for (let s = track.closed ? 0 : -8; s <= end + 0.01; s += step, k++) {
      track.sample(Math.min(s, end), p);
      const nx = Math.cos(p.h), nz = -Math.sin(p.h), y = track.hasY ? p.y + 0.05 : this.ground(p.x, p.z, p.g) + ROUTE_Y;   // no prédio: no piso do andar
      pos.push(p.x - nx * hw, y, p.z - nz * hw, p.x + nx * hw, y, p.z + nz * hw);
      uv.push(0, s / 2.6, 1, s / 2.6);
      if (k) idx.push(k * 2 - 2, k * 2 - 1, k * 2, k * 2 - 1, k * 2 + 1, k * 2);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.line.geometry.dispose();
    this.line.geometry = geo;
    this.root.visible = true;
  }

  /**
   * Portais: next = { x, z, h, w, kind: 'cp'|'lap'|'finish' } do próximo checkpoint; after = o seguinte (ou null).
   * No circuito, a chegada de uma volta que não é a última aparece como VOLTA.
   */
  setGates(next, after) {
    const indoor = !!this.track?.hasY;                // dentro do prédio: portal baixo (cabe embaixo da laje), no andar
    [next, after].forEach((c, i) => {
      const g = this.gates[i];
      g.group.visible = !!c;
      if (!c) return;
      const half = indoor ? c.w - 0.2 : c.w + 0.6, k = indoor ? 3.1 / GATE_H : 1, board = Math.min(half * 2, indoor ? 4.5 : 7);
      g.group.position.set(c.x, indoor ? c.y : this.ground(c.x, c.z, c.g), c.z);
      g.group.rotation.y = c.h;
      g.left.position.x = half, g.right.position.x = -half;
      g.left.scale.y = g.right.scale.y = g.curtain.scale.y = k;
      g.left.position.y = g.right.position.y = g.curtain.position.y = GATE_H * k / 2;
      g.curtain.scale.x = half * 2;
      g.board.position.y = indoor ? GATE_H * k + 0.05 - board * 96 / 512 : GATE_H + 0.55;
      g.board.scale.set(board, board * 96 / 512, 1);
      g.sign.map = this.textures[c.kind] || this.textures.cp;
      g.group.updateMatrixWorld(true);
    });
  }

  update(dt) {
    if (this.root.visible) this.arrows.offset.y -= dt * 1.6;
  }

  hide() {
    this.root.visible = false;
    for (const g of this.gates) g.group.visible = false;
  }

  dispose() {
    this.root.removeFromParent();
    this.line.geometry.dispose();
    this.arrows.dispose();
    for (const t of Object.values(this.textures)) t.dispose();
  }
}
