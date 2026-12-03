import {
  Scene, Group, Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, ConeGeometry,
  HemisphereLight, AmbientLight, PointLight, MeshStandardMaterial, MeshBasicMaterial, FogExp2,
} from 'three';
import { MeshBatcher, canvasTexture, signTexture, freezeTree } from '../club/ClubGeometry.js';
import { mulberry32 } from '../club/ClubLayout.js';
import { acquireResidenceMaterials, releaseResidenceMaterials } from './ResidenceMaterials.js';
import { pushOutOfLocalRect } from './ResidenceLayout.js';
import { TILE, wallPlane, wallHoles, floor, ceiling, tiledBox, segmentHit } from './ResidenceInteriorGeometry.js';
import {
  FLOOR_HEIGHT as H, RISE, TREAD, RUN, STAIRS as S, STAIR_DOORS, STAIR_WALLS, stairFloorAt, stairCeilingAt, wallAt,
} from './ResidenceInteriorLayout.js';

const PI = Math.PI, HALF = PI / 2;
const BODY_R = 0.32;
const TOP = S.top;
const SLOPE = Math.atan2(RISE, TREAD);
/** Vaso de planta do corredor (o jogador contorna). */
const PLANT = [2.64, 2.72, 0.24];

/**
 * Áreas comuns do prédio (escadaria), como no vídeo de referência: um cenário próprio, montado perto
 * do prédio e liberado longe dele. Corredor do térreo com a porta de alumínio (por dentro), a porta do
 * apto 1 (madeira escura, puxador inox comprido), vaso de espada-de-são-jorge e interruptor; escada
 * em U com pisos e espelhos de cerâmica bege, rodapé cerâmico em degraus, laje inclinada sob os
 * lances, sem corrimão; patamares com portas de madeira escura (apto 2 com enfeite de Natal e o painel
 * de madeira em mosaico ao lado, apto 3 e, no último andar, o APARTAMENTO 4), meios-patamares com a
 * janela de caixilho branco e grade vertical. Paredes brancas nos lances e creme nos patamares.
 *
 * `map` é a interface de colisão do controle a pé (a mesma do CityMap): o piso depende da altura de
 * quem anda (andares empilhados) e as paredes só valem na faixa de altura delas.
 */
export class ResidenceStairwell {
  constructor(renderer) {
    this.scene = new Scene();
    this.scene.name = 'Residência: escadaria';
    this.scene.background = null;
    this.scene.fog = new FogExp2(0xe9e2d6, 0.012);
    this.shared = acquireResidenceMaterials(renderer);
    this.scene.environment = this.shared.environment;
    this.scene.environmentIntensity = 0.45;
    this.m = this.shared.m;
    this.own = [];                       // materiais e texturas só daqui (liberados no dispose)
    this.body = null;
    this.night = null;
    this.#lights();
    this.#floors();
    this.#flights();
    this.#walls();
    this.#doors();
    this.#details();
    freezeTree(this.scene);
    this.map = {
      surfaceHeight: (x, z) => stairFloorAt(x, z, this.body?.y ?? 0),
      isOutside: () => false,
      forEachObstacleNear: (x, z, fn) => {
        if ((this.body?.y ?? 0) < 1 && Math.abs(x - PLANT[0]) < 2 && Math.abs(z - PLANT[1]) < 2) fn(PLANT);
      },
      collideBody: body => collideWalls(body),
    };
  }

  /** O piso de quem anda depende da altura em que ele está (andares empilhados). */
  setPlayer(body) {
    this.body = body;
  }

  setNight(night) {
    if (night === this.night) return;
    this.night = night;
    this.hemi.intensity = night ? 0.45 : 0.8;
    this.hemi.color.setHex(night ? 0xc9d4ff : 0xfff6e6);
    for (const l of this.bulbs) l.intensity = night ? 9 : 4.5;
    this.windowGlass.color.setHex(night ? 0x2a3550 : 0xffffff);
    this.bulbMaterial.emissiveIntensity = night ? 2.4 : 1.2;
  }

  update() {}

  /**
   * Câmera em 3ª pessoa: não atravessa as paredes do andar em que o jogador está nem o teto. Em 1ª
   * pessoa (olho a menos de 0,4 m da câmera) não mexe em nada.
   */
  constrainCamera(camera, eye) {
    const p = camera.position, dx = p.x - eye.x, dz = p.z - eye.z, len = Math.hypot(dx, dz);
    if (len < 0.4) return;
    const y = this.body?.y ?? 0;
    let t = 1;
    for (const w of STAIR_WALLS) if (wallAt(w, y)) t = Math.min(t, segmentHit(eye.x, eye.z, dx, dz, w[0] - 0.18, w[1] - 0.18, w[2] + 0.18, w[3] + 0.18));
    if (t < 1) p.x = eye.x + dx * Math.max(0, t - 0.04), p.z = eye.z + dz * Math.max(0, t - 0.04);
    p.y = Math.max(y + 0.4, Math.min(stairCeilingAt(p.x, p.z, y) - 0.2, p.y));
    camera.updateMatrixWorld();
  }

  dispose() {
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    const shared = new Set(Object.values(this.m).flatMap(m => Object.values(m).filter(v => v?.isTexture)));
    for (const m of this.own) {
      for (const v of Object.values(m)) if (v?.isTexture && !shared.has(v)) v.dispose();
      m.dispose();
    }
    this.scene.clear();
    releaseResidenceMaterials();
  }

  // ------------------------------------------------------------------ luz
  #lights() {
    this.hemi = new HemisphereLight(0xfff6e6, 0x8f7a62, 0.8);
    this.scene.add(this.hemi, new AmbientLight(0xffffff, 0.12));
    this.bulbs = [];
    const mid = 8 * RISE;
    for (const [x, y, z] of [[3.19, 2.4, 0.6], [1.1, 2.35, -0.6], [1.1, H + 2.35, -0.6], [1.1, 2 * H + 2.35, -0.6], [1.1, mid + 2.0, 2.75], [1.1, H + mid + 2.0, 2.75]]) {
      const l = new PointLight(0xffe7c4, 4.5, 7.5, 1.6);
      l.position.set(x, y, z);
      this.scene.add(l);
      this.bulbs.push(l);
    }
  }

  #own(material) {
    this.own.push(material);
    return material;
  }

  // ------------------------------------------------------------------ pisos, lajes e forros
  #floors() {
    const m = this.m, b = new MeshBatcher(), c = S.corridor, L = S.landing, M = S.mid;
    floor(b, m.floor, 0, L.z0, c.x1, M.z1, 0);                                    // térreo (patamar e corredor)
    for (let n = 1; n < 3; n++) {
      floor(b, m.floor, L.x0, L.z0, L.x1, L.z1, n * H);                            // patamares dos andares
      b.span(m.white, L.x0, n * H - 0.19, -0.01, L.x1, n * H, 0);                  // borda da laje (espelho do vão)
      ceiling(b, m.ceiling, L.x0, L.z0, L.x1, L.z1, n * H - 0.2);
    }
    ceiling(b, m.ceiling, c.x0, c.z0, c.x1, c.z1, S.ceiling);                      // forro do corredor do térreo
    b.span(m.white, S.landing.x1, H - 0.28, L.z0, S.landing.x1 + 0.15, H - 0.19, 0);  // viga sobre a passagem patamar | corredor
    for (let n = 0; n < 2; n++) {
      const y = n * H + 8 * RISE;
      floor(b, m.floor, M.x0, M.z0, M.x1, M.z1, y);                                // meios-patamares
      b.span(m.white, M.x0, y - 0.2, M.z0, M.x1, y - 0.005, M.z1);                  // laje (a face de baixo é o forro)
    }
    ceiling(b, m.ceiling, -0.2, L.z0, 2.4, M.z1, TOP);                             // forro da caixa da escada
    b.build(this.scene, () => ({ receiveShadow: false }));
  }

  // ------------------------------------------------------------------ lances (degraus, laje inclinada, rodapé)
  #flights() {
    const m = this.m, b = new MeshBatcher(), skirt = new MeshBatcher();
    for (let n = 0; n < 2; n++) {
      const base = n * H;
      this.#flight(b, skirt, S.up.x0, S.up.x1, base, 1);                // sobe para a frente (+z)
      this.#flight(b, skirt, S.down.x0, S.down.x1, base + 8 * RISE, -1); // sobe para trás (-z)
    }
    // rodapé dos patamares e do corredor (cerâmica)
    const k = 0.08;
    for (let n = 0; n < 3; n++) {
      const y = n * H;
      skirt.span(m.step, S.landing.x0, y, S.landing.z0, S.landing.x1, y + k, S.landing.z0 + 0.012);
      skirt.span(m.step, 0, y, S.landing.z0, 0.012, y + k, 0);
      if (n) skirt.span(m.step, S.landing.x1 - 0.012, y, S.landing.z0, S.landing.x1, y + k, 0);
    }
    for (let n = 0; n < 2; n++) {
      const y = n * H + 8 * RISE;
      skirt.span(m.step, 0, y, S.mid.z1 - 0.012, S.mid.x1, y + k, S.mid.z1);
      skirt.span(m.step, 0, y, S.mid.z0, 0.012, y + k, S.mid.z1);
      skirt.span(m.step, S.mid.x1 - 0.012, y, S.mid.z0, S.mid.x1, y + k, S.mid.z1);
    }
    const c = S.corridor;
    skirt.span(m.step, 2.39, 0, 0, 2.402, k, c.z1);
    skirt.span(m.step, c.x1 - 0.012, 0, c.z0, c.x1, k, c.z1);
    skirt.span(m.step, 2.39, 0, c.z1 - 0.012, c.x1, k, c.z1);
    skirt.span(m.step, S.landing.x1, 0, S.landing.z0, c.x1, k, S.landing.z0 + 0.012);
    b.build(this.scene, () => ({ receiveShadow: false }));
    skirt.build(this.scene, () => ({ receiveShadow: false }));
  }

  /** Um lance de 8 espelhos: degraus de cerâmica, laje inclinada por baixo e o rodapé em degraus dos dois lados. */
  #flight(b, skirt, x0, x1, base, dir) {
    const m = this.m, w = x1 - x0, cx = (x0 + x1) / 2;
    for (let k = 1; k <= 7; k++) {
      const top = base + k * RISE, za = dir > 0 ? (k - 1) * TREAD : RUN - k * TREAD, zb = za + TREAD;
      const nose = dir > 0 ? za : zb;   // a quina do degrau (onde fica o espelho)
      b.add(m.step, tiledBox(w, 0.23, TREAD + 0.02, TILE), cx, top - 0.115, (za + zb) / 2 + (dir > 0 ? -0.01 : 0.01));
      // rodapé em degraus nas duas paredes
      for (const sx of [x0, x1]) {
        const xs = sx === x0 ? x0 : x1 - 0.012;
        skirt.span(m.step, xs, top, za, xs + 0.012, top + 0.08, zb);
        skirt.span(m.step, xs, top - RISE, nose - 0.01, xs + 0.012, top + 0.08, nose + 0.01);
      }
    }
    // espelho do último degrau (sobe até o patamar)
    const zEnd = dir > 0 ? RUN : 0;
    b.span(m.step, x0, base + 7 * RISE, zEnd - 0.012, x1, base + 8 * RISE, zEnd + 0.012);
    // laje inclinada (o "teto" visto do lance de baixo)
    // a face de cima passa um pouco acima dos cantos de baixo dos degraus (escondida por eles)
    const len = Math.hypot(RUN, 7 * RISE) + 0.25, thick = 0.18;
    const y = base + 3.5 * RISE - 0.23 + 0.05 - thick / 2 / Math.cos(SLOPE);
    b.add(m.white, new BoxGeometry(w, thick, len), cx, y, RUN / 2, dir > 0 ? -SLOPE : SLOPE, 0, 0);
  }

  // ------------------------------------------------------------------ paredes (brancas nos lances, creme nos patamares)
  #walls() {
    const m = this.m, b = new MeshBatcher(), c = S.corridor, L = S.landing, M = S.mid, top = TOP;
    // esquerda (x = 0): branca
    wallPlane(b, m.white, 'px', 0, L.z0, M.z1, 0, top);
    // parede entre os lances (as duas faces e as pontas)
    wallPlane(b, m.white, 'nx', S.core.x0, 0, RUN, 0, top);
    wallPlane(b, m.white, 'px', S.core.x1, 0, RUN, 0, top);
    wallPlane(b, m.white, 'nz', 0, S.core.x0, S.core.x1, 0, top);
    wallPlane(b, m.white, 'pz', RUN, S.core.x0, S.core.x1, 0, top);
    // frente (janelas dos meios-patamares): creme, com os vãos
    const holes = [0, 1].map(n => [0.78, 1.46, n * H + 8 * RISE + 0.95, n * H + 8 * RISE + 1.85]);
    wallHoles(b, m.cream, 'nz', M.z1, 0, S.landing.x1, 0, top, holes);
    // fundo dos patamares (portas 2 e 4): creme; no térreo vai até o fim do corredor
    wallPlane(b, m.cream, 'pz', L.z0, 0, L.x1, 0, top);
    wallPlane(b, m.cream, 'pz', L.z0, L.x1, c.x1, 0, S.ceiling);
    // direita (x = 2,24): branca; no térreo só ao lado do lance (o corredor fica do outro lado)
    wallPlane(b, m.white, 'nx', S.landing.x1, L.z0, M.z1, S.ceiling, top);
    wallPlane(b, m.white, 'nx', S.landing.x1, 0, M.z1, 0, S.ceiling);
    // corredor do térreo
    wallPlane(b, m.white, 'px', 2.39, 0, c.z1, 0, S.ceiling);
    wallPlane(b, m.cream, 'nx', c.x1, c.z0, c.z1, 0, S.ceiling);
    wallPlane(b, m.white, 'nz', c.z1, 2.39, c.x1, 0, S.ceiling);
    // fechamento sob o lance do térreo e a parede sobre o vão do último lance
    wallPlane(b, m.white, 'nz', 0, S.down.x0, S.down.x1, 0, 2.45);
    wallPlane(b, m.white, 'nz', 0, S.up.x0, S.up.x1, 2 * H - 0.2, top);
    wallPlane(b, m.white, 'pz', 0.12, S.up.x0, S.up.x1, 2 * H - 0.25, top);
    b.build(this.scene, () => ({ receiveShadow: false }));
  }

  // ------------------------------------------------------------------ portas
  #doors() {
    const m = this.m, b = new MeshBatcher();
    for (const d of STAIR_DOORS) {
      if (d.kind === 'aluminio') this.#aluminiumDoor(b, d);
      else this.#woodDoor(b, d);
    }
    b.build(this.scene, () => ({ receiveShadow: false }));
  }

  /** Porta de alumínio da entrada, vista por dentro (vidro canelado com a luz de fora, venezianas). */
  #aluminiumDoor(b, d) {
    const tex = canvasTexture(128, 256, (g, w, h) => {
      g.fillStyle = '#c8ccce', g.fillRect(0, 0, w, h);
      for (const [a, c] of [[18, 44], [52, 78], [86, 112], [120, 146]]) {
        const grad = g.createLinearGradient(0, a, 0, c);
        grad.addColorStop(0, '#f2f5f8'), grad.addColorStop(1, '#cfd8df');
        g.fillStyle = grad, g.fillRect(12, a, w - 24, c - a);
        g.fillStyle = 'rgba(120,130,140,0.25)';
        for (let x = 14; x < w - 12; x += 5) g.fillRect(x, a, 1.5, c - a);
      }
      for (let y = 156; y < h - 10; y += 8) g.fillStyle = '#e1e4e6', g.fillRect(12, y, w - 24, 4), g.fillStyle = '#9aa0a4', g.fillRect(12, y + 4, w - 24, 2);
    }, { wrap: false });
    const mat = this.#own(new MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.4, emissive: 0x777777, emissiveMap: tex }));
    const z = S.corridor.z1 - 0.01, w = d.x1 - d.x0, cx = (d.x0 + d.x1) / 2;
    b.plane(mat, w, 2.1, cx, 1.05, z, 0, PI, 0);
    for (const [x0, x1, y0, y1] of [[d.x0 - 0.05, d.x0, 0, 2.15], [d.x1, d.x1 + 0.05, 0, 2.15], [d.x0 - 0.05, d.x1 + 0.05, 2.1, 2.15]]) b.span(this.m.aluminium, x0, y0, z - 0.04, x1, y1, z);
    b.span(this.m.dark, d.x1 - 0.12, 1.0, z - 0.05, d.x1 - 0.09, 1.2, z - 0.01);
    b.span(this.m.mat, cx - 0.4, 0, z - 0.6, cx + 0.4, 0.012, z - 0.05);
  }

  /** Porta de madeira escura de apartamento, com batente, maçaneta (ou puxador inox) e número. */
  #woodDoor(b, d) {
    const m = this.m, base = d.level * H, DH = 2.1;
    // referencial da parede: a corre ao longo dela, n é a normal para o lado do patamar
    let ax, az, nx, nz, a0, a1, c;
    if (d.wall === 'back') ax = 1, az = 0, nx = 0, nz = 1, a0 = d.x0, a1 = d.x1, c = S.landing.z0;
    else if (d.wall === 'right') ax = 0, az = -1, nx = -1, nz = 0, a0 = -d.z1, a1 = -d.z0, c = S.landing.x1;
    else ax = 0, az = 1, nx = -1, nz = 0, a0 = d.z0, a1 = d.z1, c = S.corridor.x1;          // corridorRight
    const P = (a, off) => [ax * a + nx * off + (nx ? c : 0), az * a + nz * off + (nz ? c : 0)];
    const ry = Math.atan2(nx, nz);
    const box = (mat, aa, ab, y0, y1, o0, o1) => {
      const [x0, z0] = P(aa, o0), [x1, z1] = P(ab, o1);
      b.span(mat, Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1));
    };
    const w = a1 - a0, mid = (a0 + a1) / 2;
    box(m.doorWood, a0, a1, base, base + DH, 0.0, 0.035);                          // folha
    box(m.frameWood, a0 - 0.07, a0, base, base + DH + 0.07, 0, 0.05);              // batente
    box(m.frameWood, a1, a1 + 0.07, base, base + DH + 0.07, 0, 0.05);
    box(m.frameWood, a0 - 0.07, a1 + 0.07, base + DH, base + DH + 0.07, 0, 0.05);
    const handleA = a1 - 0.08;
    if (d.pull) box(m.steel, handleA - 0.02, handleA + 0.02, base + 0.6, base + 1.6, 0.035, 0.09);   // puxador inox comprido
    else {
      box(m.brass, handleA - 0.03, handleA + 0.03, base + 0.92, base + 1.14, 0.035, 0.045);          // espelho
      box(m.brass, handleA - 0.11, handleA + 0.01, base + 1.05, base + 1.08, 0.045, 0.085);          // alavanca
    }
    // número na porta (e a placa APARTAMENTO 4 ao lado)
    const sign = this.#own(new MeshStandardMaterial({ map: signTexture(d.id, { width: 128, height: 128, background: '#c9a44a', color: '#2a1a0a', font: 'bold 96px Georgia, serif' }), roughness: 0.35, metalness: 0.6 }));
    const [sx, sz] = P(mid, 0.04);
    b.plane(sign, 0.1, 0.1, sx, base + 1.62, sz, 0, ry, 0);
    if (d.mine) {
      const plate = this.#own(new MeshStandardMaterial({ map: signTexture(['APARTAMENTO', '4'], { width: 512, height: 256, background: '#1d1d1f', color: '#f2e2b0', font: 'bold 60px Arial, sans-serif', border: '#c9a44a' }), roughness: 0.4 }));
      const [px, pz] = P(a1 + 0.42, 0.012);
      b.plane(plate, 0.44, 0.22, px, base + 1.55, pz, 0, ry, 0);
    }
    if (d.wreath) this.#wreath(P(mid, 0.06), base + 1.3, ry);
    if (d.id !== '1') {   // capacho
      const [x0, z0] = P(mid - 0.38, 0.06), [x1, z1] = P(mid + 0.38, 0.55);
      b.span(m.mat, Math.min(x0, x1), base, Math.min(z0, z1), Math.max(x0, x1), base + 0.012, Math.max(z0, z1));
    }
  }

  /** Enfeite de Natal na porta do apto 2 (guirlanda com laço e um Papai Noel pendurado). */
  #wreath([x, z], y, ry) {
    const g = new Group();
    const green = this.#own(new MeshStandardMaterial({ color: 0x1f5a2a, roughness: 0.8 }));
    const red = this.#own(new MeshStandardMaterial({ color: 0xb3141b, roughness: 0.6 }));
    const white = this.#own(new MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.8 }));
    const ring = new Mesh(new TorusGeometry(0.13, 0.04, 8, 20), green);
    ring.position.set(0, 0.15, 0);
    const bow = new Mesh(new BoxGeometry(0.12, 0.06, 0.03), red);
    bow.position.set(0, 0.02, 0.03);
    const santa = new Mesh(new CylinderGeometry(0.05, 0.08, 0.2, 10), red);
    santa.position.set(0, -0.2, 0.03);
    const face = new Mesh(new SphereGeometry(0.05, 10, 8), white);
    face.position.set(0, -0.06, 0.03);
    const hat = new Mesh(new ConeGeometry(0.045, 0.1, 10), red);
    hat.position.set(0, 0.0, 0.03);
    g.add(ring, bow, santa, face, hat);
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.scene.add(g);
  }

  // ------------------------------------------------------------------ janelas, luminárias, planta, painel
  #details() {
    const m = this.m, b = new MeshBatcher(), glow = new MeshBatcher();
    this.windowGlass = this.#own(new MeshBasicMaterial({ map: m.daylight.map, color: 0xffffff }));
    for (let n = 0; n < 2; n++) {
      const y0 = n * H + 8 * RISE + 0.95, y1 = y0 + 0.9, z = S.mid.z1;
      glow.plane(this.windowGlass, 0.68, 0.9, 1.12, (y0 + y1) / 2, z + 0.08, 0, PI, 0);
      for (const [x0, x1, ya, yb] of [[0.78, 0.83, y0, y1], [1.41, 1.46, y0, y1], [0.78, 1.46, y1 - 0.05, y1], [0.78, 1.46, y0, y0 + 0.05]]) b.span(m.frame, x0, ya, z, x1, yb, z + 0.06);
      for (let x = 0.88; x < 1.42; x += 0.1) b.span(m.frame, x - 0.012, y0, z + 0.01, x + 0.012, y1, z + 0.035);   // grade vertical
      b.span(m.frame, 0.74, y0 - 0.04, z - 0.06, 1.5, y0, z + 0.06);    // peitoril
    }
    // luminárias (plafons) acesas
    this.bulbMaterial = this.#own(new MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1d6, emissiveIntensity: 1.2 }));
    const dome = () => new SphereGeometry(0.13, 14, 8, 0, PI * 2, PI / 2, PI / 2);
    for (const [x, y, z] of [[3.19, S.ceiling, 0.6], [1.1, H - 0.2, -0.75], [1.1, 2 * H - 0.2, -0.75], [1.1, TOP, -0.75]]) glow.add(this.bulbMaterial, dome(), x, y, z);
    for (let n = 0; n < 2; n++) glow.add(this.bulbMaterial, dome(), 1.12, n * H + 8 * RISE + 2.15, S.mid.z1, HALF, 0, 0);   // arandelas sobre as janelas
    // painel de madeira em mosaico ao lado da porta do apto 2 (1º andar, parede da esquerda)
    b.plane(m.mosaic, 1.0, 2.0, 0.012, H + 1.1, -0.8, 0, HALF, 0);
    // interruptor e campainha
    b.span(m.frame, 2.39, 1.1, 2.55, 2.405, 1.22, 2.63);
    for (const [x, y, z] of [[S.landing.x1 - 0.012, H + 1.3, -0.25], [0.012, 2 * H + 1.3, -1.25]]) b.span(m.frame, x - 0.006, y, z - 0.04, x + 0.006, y + 0.08, z + 0.04);
    b.build(this.scene, () => ({ receiveShadow: false }));
    glow.build(this.scene, () => ({ receiveShadow: false }));
    this.#plant(PLANT[0], PLANT[1]);
  }

  /** Vaso de espada-de-são-jorge (como o do corredor no vídeo). */
  #plant(x, z) {
    const g = new Group(), rand = mulberry32(17);
    const pot = new Mesh(new CylinderGeometry(0.17, 0.13, 0.32, 14), this.m.pot);
    pot.position.y = 0.16;
    g.add(pot);
    const leafGeo = new ConeGeometry(0.035, 1, 4);
    leafGeo.scale(1, 1, 0.25);
    for (let k = 0; k < 9; k++) {
      const leaf = new Mesh(leafGeo, this.m.plant);
      const hgt = 0.6 + rand() * 0.45, a = rand() * PI * 2, r = 0.03 + rand() * 0.08;
      leaf.scale.set(1, hgt, 1);
      leaf.position.set(Math.cos(a) * r, 0.3 + hgt / 2, Math.sin(a) * r);
      leaf.rotation.set((rand() - 0.5) * 0.25, a, (rand() - 0.5) * 0.25);
      g.add(leaf);
    }
    g.position.set(x, 0, z);
    this.scene.add(g);
  }
}

// ---------------------------------------------------------------------- colisão
/** Empurra o corpo para fora das paredes que valem na altura dele. */
function collideWalls(body) {
  const out = _push, y = body.y ?? 0;
  for (const w of STAIR_WALLS) {
    if (!wallAt(w, y) || pushOutOfLocalRect(body.x, body.z, BODY_R, w, out) <= 0) continue;
    body.x += out.u, body.z += out.v;
    const len = Math.hypot(out.u, out.v), nx = out.u / len, nz = out.v / len, vn = body.vx * nx + body.vz * nz;
    if (vn < 0) body.vx -= vn * nx, body.vz -= vn * nz;
  }
}
const _push = { u: 0, v: 0 };
