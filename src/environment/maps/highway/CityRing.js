import {
  Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, PlaneGeometry, MeshStandardMaterial,
} from 'three';
import { createCanvasTexture } from '../../textures.js';
import { put, ribbon, stripe, annulus } from './RestKit.js';

/**
 * Rotatória na entrada de cada cidade (Jua, Tupi, Maracá e Pitanga). A alça da saída (ExitRamps.js) chega
 * pela direita da rodovia, entra na rotatória de frente e o túnel da cidade fica do outro lado do anel,
 * "em frente" (meia volta de anel). Circula-se no sentido horário visto de cima (mão direita: quem entra
 * vira à direita), a ilha central tem meio-fio, gramado, arbustos e as placas de sentido (setas), a
 * entrada tem "dentes de tubarão" (dê a preferência a quem já circula), placa R-2 e a placa da cidade.
 *
 * O anel fica sobre uma plataforma de terra (a "ilha da rotatória") ao pé do morro do túnel: plano a
 * 0,03 m, com muretas nas bordas e saia de rocha (a mesma da ilha do túnel). Colisões exatas: a ilha
 * central é um círculo, as bordas da plataforma são retas no referencial do túnel.
 */
export const RING = {
  island: 8.5,          // raio da ilha central
  lane: 16,             // raio externo da pista do anel (pista de 7,5 m)
  curb: 17.2,           // raio externo do meio-fio
  entry: 81,            // da ponta da alça até a boca do túnel
  centerD: 65.7,        // do centro do anel até a boca do túnel
  padW: 44, padBack: 98, padFront: 22,
};
const CY = new CylinderGeometry(1, 1, 1, 40), BX = new BoxGeometry(1, 1, 1), SP = new SphereGeometry(1, 8, 6);

export class CityRing {
  constructor(exit, tunnel, half) {
    this.exit = exit, this.T = tunnel, this.HW = half;
    const T = tunnel, c = T.world(0, -RING.centerD);
    this.cx = c.x, this.cz = c.z;
    this.fx = T.fx, this.fz = T.fz;                    // para o túnel ("em frente")
    this.rx = -T.fz, this.rz = T.fx;                   // à direita de quem entra: sentido de circulação na entrada
  }

  /** Ponto do anel no ângulo θ (0 = lado da entrada; θ cresce no sentido de circulação) e raio r. */
  at(theta, r) {
    const c = Math.cos(theta), s = Math.sin(theta);
    return { x: this.cx + r * (-c * this.fx + s * this.rx), z: this.cz + r * (-c * this.fz + s * this.rz) };
  }

  // ------------------------------------------------------------------ construção
  /** `B`: { road, paint, conc, metal, lamp, stripes } (Bufs da saída); `kit`: kit da HighwayMap. */
  build(B, kit, group) {
    const { road, paint, conc, metal, lamp } = B, T = this.T, HW = this.HW, Y = kit.ROAD_Y;
    const sin = Math.sin, cos = Math.cos;
    const ringPts = r => Array.from({ length: 97 }, (_, k) => this.at(k / 96 * Math.PI * 2, r));

    // asfalto do anel e da perna do túnel
    annulus(road, this.cx, this.cz, RING.island, RING.lane, Y, 72, 1 / 6);
    const legA = T.world(0, -RING.centerD + Math.sqrt(RING.lane * RING.lane - HW * HW) - 0.05), legB = T.world(0, -0.6);
    ribbon(road, [legA, legB], HW, Y, { uvScale: 1 / 6 });
    // fecho entre a ponta da alça e o círculo (a borda do anel é curva)
    const e0 = T.world(0, -RING.entry), e1 = T.world(0, -RING.centerD - Math.sqrt(RING.lane * RING.lane - HW * HW) + 0.05);
    ribbon(road, [e0, e1], HW, Y, { uvScale: 1 / 6 });

    // marcações: bordas do anel, bordas e eixo da perna do túnel, dentes de tubarão na entrada
    stripe(paint, ringPts(RING.island + 0.5), 0, 0.15, Y + 0.004);
    stripe(paint, ringPts(RING.lane - 0.4), 0, 0.15, Y + 0.004);
    const leg = Array.from({ length: 50 }, (_, k) => T.world(0, -RING.centerD + RING.lane + k));
    stripe(paint, leg, HW - 0.5, 0.16, Y + 0.004), stripe(paint, leg, -(HW - 0.5), 0.16, Y + 0.004);
    stripe(paint, leg, 0, 0.14, Y + 0.004, { dash: 3, gap: 6 });
    const gap = 2.2;   // dentes: bases voltadas ao anel, pontas voltadas a quem chega
    for (let k = 0; k < 6; k++) {
      const l = -HW + 0.9 + k * (HW * 2 - 1.8) / 5;
      const tip = T.world(l, -RING.entry + gap - 1.3);
      const a = T.world(l - 0.4, -RING.entry + gap), b = T.world(l + 0.4, -RING.entry + gap);
      const i0 = paint.vert(a.x, Y + 0.005, a.z, 0, 0), i1 = paint.vert(b.x, Y + 0.005, b.z, 0, 0), i2 = paint.vert(tip.x, Y + 0.005, tip.z, 0, 0);
      paint.upTri(i0, i1, i2);
    }

    // meio-fio em volta do anel (abertura na entrada e na saída do túnel) e a ilha central
    const gapA = (HW + 1.4) / ((RING.lane + RING.curb) / 2);
    const rc = (RING.lane + RING.curb) / 2, segs = 72;
    for (let k = 0; k < segs; k++) {
      const th = (k + 0.5) / segs * Math.PI * 2;
      if (Math.abs(th - 0) < gapA || Math.abs(th - Math.PI) < gapA || Math.abs(th - Math.PI * 2) < gapA) continue;
      const p = this.at(th, rc), tx = sin(th) * this.fx + cos(th) * this.rx, tz = sin(th) * this.fz + cos(th) * this.rz;
      conc.add(BX, put(p.x, 0.1, p.z, Math.atan2(tx, tz), RING.curb - RING.lane, 0.2, 2 * Math.PI * rc / segs + 0.12));
    }
    conc.add(CY, put(this.cx, 0.17, this.cz, 0, RING.island, 0.34, RING.island));
    // gramado e arbustos da ilha
    const green = new MeshStandardMaterial({ color: 0x4d7c36, roughness: 1 });
    const grass = new Mesh(CY, green);
    grass.scale.set(RING.island - 0.35, 0.05, RING.island - 0.35), grass.position.set(this.cx, 0.34, this.cz), grass.receiveShadow = true;
    group.add(grass);
    const bushes = new MeshStandardMaterial({ color: 0x2f6b2a, roughness: 1 });
    const bush = new (kit.Buf)();
    for (let k = 0; k < 11; k++) {
      const th = k / 11 * Math.PI * 2 + 0.2, rr = 3.2 + (k % 3) * 1.6, p = this.at(th, rr), s = 0.55 + (k % 4) * 0.12;
      bush.add(SP, put(p.x, 0.4 + s * 0.45, p.z, 0, s * 1.3, s, s * 1.3));
    }
    const bm = bush.mesh(bushes);
    if (bm) group.add(bm);
    // monumento: pilar com o nome da cidade, de frente para quem chega
    const c = { x: this.cx, z: this.cz }, face = Math.atan2(-this.fx, -this.fz);
    metal.add(BX, put(c.x, 1.7, c.z, face, 0.5, 3.0, 0.5));
    const board = new Mesh(new PlaneGeometry(6.6, 1.9), kit.sign(this.exit.name.toUpperCase(), this.exit.info));
    board.position.set(c.x - this.fx * 0.3, 3.6, c.z - this.fz * 0.3), board.rotation.y = face;
    metal.add(BX, put(c.x, 3.6, c.z, face, 6.8, 2.1, 0.2));
    group.add(board);
    // setas de sentido (chevrons) na borda da ilha voltada para quem chega
    const chev = new MeshStandardMaterial({ map: chevronTexture(), roughness: 0.6 });
    for (const a of [-0.45, -0.15, 0.15, 0.45]) {
      const th = a < 0 ? a + Math.PI * 2 : a, p = this.at(th, RING.island - 0.5);
      const nx = p.x - this.cx, nz = p.z - this.cz, nl = Math.hypot(nx, nz), yaw = Math.atan2(nx / nl, nz / nl);
      const m = new Mesh(new PlaneGeometry(1.5, 1.5), chev);
      m.position.set(p.x, 1.35, p.z), m.rotation.y = yaw;
      group.add(m);
      metal.add(BX, put(p.x - nx / nl * 0.08, 0.7, p.z - nz / nl * 0.08, yaw, 0.1, 1.4, 0.1));
    }
    // placas na chegada: "dê a preferência" (R-2) e "rotatória", e a da cidade na perna do túnel
    const yield2 = new MeshStandardMaterial({ map: yieldTexture(), roughness: 0.6 });
    const heading = T.h;
    for (const [d, lat] of [[-RING.entry - 30, -(HW + 1.8)], [-RING.entry - 3, -(HW + 1.8)]]) {
      const p = T.world(lat, d);
      metal.add(BX, put(p.x, 1.6, p.z, heading, 0.12, 3.2, 0.12));
      const m = new Mesh(new PlaneGeometry(1.2, 1.2), yield2);
      m.position.set(p.x, 3.4, p.z), m.rotation.y = heading + Math.PI;
      group.add(m);
    }
    {
      const p = T.world(HW + 2.4, -RING.entry - 22);
      metal.add(BX, put(p.x, 2.2, p.z, heading, 0.14, 4.4, 0.14));
      const m = new Mesh(new PlaneGeometry(4.6, 1.5), kit.sign('ROTATÓRIA', `${this.exit.name} · 1ª saída em frente`));
      m.position.set(p.x, 4.4, p.z), m.rotation.y = heading + Math.PI;
      group.add(m);
      metal.add(BX, put(p.x, 4.4, p.z, heading, 4.8, 1.7, 0.1));
    }
    {
      const p = T.world(-(HW + 2.4), -RING.centerD + RING.curb + 5);
      metal.add(BX, put(p.x, 2.0, p.z, heading, 0.14, 4.0, 0.14));
      const m = new Mesh(new PlaneGeometry(4.6, 1.5), kit.sign(this.exit.name.toUpperCase(), 'Centro · túnel'));
      m.position.set(p.x, 4.0, p.z), m.rotation.y = heading + Math.PI;
      group.add(m);
      metal.add(BX, put(p.x, 4.0, p.z, heading, 4.8, 1.7, 0.1));
    }
    // postes de luz em volta (braço sobre o anel)
    for (const th of [0.75, 1.57, 2.4, 3.9, 4.71, 5.55]) {
      const p = this.at(th, RING.curb + 1.0), arm = this.at(th, RING.curb - 1.4);
      metal.add(BX, put(p.x, 3.5, p.z, 0, 0.22, 7, 0.22));
      metal.add(BX, put((p.x + arm.x) / 2, 7.0, (p.z + arm.z) / 2, Math.atan2(arm.x - p.x, arm.z - p.z), 0.14, 0.14, 2.6));
      lamp.add(BX, put(arm.x, 6.9, arm.z, Math.atan2(arm.x - p.x, arm.z - p.z), 0.5, 0.2, 1.0));
    }

    // plataforma de terra: topo gramado, laterais de rocha, muretas nas bordas
    const rock = new MeshStandardMaterial({ color: 0x8a857a, roughness: 1 });
    const top = new MeshStandardMaterial({ color: 0x5a8040, roughness: 1 });
    const depth = RING.padBack - RING.padFront;
    const pad = new Mesh(new BoxGeometry(RING.padW * 2, 1.6, depth), [rock, rock, top, rock, rock, rock]);
    const pc = T.world(0, -(RING.padBack + RING.padFront) / 2);
    pad.position.set(pc.x, 0.03 - 0.8, pc.z), pad.rotation.y = T.h, pad.receiveShadow = true;
    group.add(pad);
    group.add(this.exit.pedestal(RING.padW, -RING.padBack - 4, -RING.padFront, 7));
    const wall = (l, d, wl, wd) => {
      const p = T.world(l, d);
      conc.add(BX, put(p.x, 0.45, p.z, T.h, wl, 0.9, wd));
    };
    const off = RING.padW - 0.3, mid = -(RING.padBack + RING.padFront) / 2;
    wall(off, mid, 0.6, depth), wall(-off, mid, 0.6, depth);
    const side = (RING.padW - HW - 0.7);
    wall((RING.padW + HW + 0.7) / 2, -RING.padBack + 0.3, side, 0.6), wall(-(RING.padW + HW + 0.7) / 2, -RING.padBack + 0.3, side, 0.6);
  }

  // ------------------------------------------------------------------ consultas
  /** Sobre o asfalto do anel ou da perna do túnel? */
  onRoad(x, z, slack = 0) {
    const d = Math.hypot(x - this.cx, z - this.cz);
    if (d <= RING.lane + slack && d >= RING.island - slack) return true;
    const p = this.T.local(x, z);
    return p.d > -RING.centerD && p.d < 0 && Math.abs(p.l) <= this.HW + slack;
  }

  /** Dentro da plataforma (e não na boca da alça). */
  onPad(p, margin = 0) {
    return p.d > -RING.padBack - margin && p.d < -RING.padFront && Math.abs(p.l) < RING.padW + margin;
  }

  /** Muretas da plataforma e a ilha central. true se tratou o corpo (está na plataforma). */
  collide(body, extent, pushDir) {
    const T = this.T, p = T.local(body.x, body.z);
    if (!this.onPad(p, 3)) return false;
    const a = body.h === undefined ? 0 : body.h - T.h;
    if (p.d < -RING.padBack + 0.5 && Math.abs(p.l) < this.HW + 2) return false;   // na boca da alça: valem as muretas dela
    const ext = extent(a), lim = RING.padW - 0.6 - ext;
    if (p.l > lim) pushDir(body, -T.lx, -T.lz, p.l - lim);
    else if (p.l < -lim) pushDir(body, T.lx, T.lz, -lim - p.l);
    const back = -RING.padBack + 0.6 + ext;
    if (p.d < back && Math.abs(p.l) > this.HW + 0.7) pushDir(body, T.fx, T.fz, back - p.d);
    const dx = body.x - this.cx, dz = body.z - this.cz, dist = Math.hypot(dx, dz), rr = RING.island + 0.15 + Math.max(extent(0), extent(Math.PI / 2));
    if (dist < rr && dist > 1e-3) pushDir(body, dx / dist, dz / dist, rr - dist);
    return true;
  }

  drawMap(g, P, width) {
    const [x, y] = P(this.cx, this.cz), [x2, y2] = P(this.cx + (RING.island + RING.lane) / 2, this.cz);
    const e = this.T.world(0, 0), mouth = P(e.x, e.z);
    g.lineTo(...mouth);
    g.moveTo(x + Math.hypot(x2 - x, y2 - y), y);
    g.arc(x, y, Math.hypot(x2 - x, y2 - y), 0, Math.PI * 2);
    g.lineWidth = width;
  }
}

function chevronTexture() {
  return createCanvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#f4c20d', g.fillRect(0, 0, w, h);
    g.strokeStyle = '#111', g.lineWidth = 8, g.strokeRect(4, 4, w - 8, h - 8);
    g.lineWidth = 16, g.lineCap = 'butt', g.lineJoin = 'miter';
    g.beginPath(), g.moveTo(36, 24), g.lineTo(84, 64), g.lineTo(36, 104), g.stroke();
  });
}

function yieldTexture() {
  return createCanvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = 'rgba(0,0,0,0)', g.clearRect(0, 0, w, h);
    g.fillStyle = '#fff', g.fillRect(0, 0, w, h);
    g.fillStyle = '#d3151b';
    g.beginPath(), g.moveTo(6, 14), g.lineTo(122, 14), g.lineTo(64, 118), g.closePath(), g.fill();
    g.fillStyle = '#fff';
    g.beginPath(), g.moveTo(26, 26), g.lineTo(102, 26), g.lineTo(64, 94), g.closePath(), g.fill();
  });
}

