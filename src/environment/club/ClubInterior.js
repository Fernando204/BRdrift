import {
  Scene, FogExp2, Group, Mesh, InstancedMesh, Color, Matrix4, Vector3, Quaternion, Euler,
  MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, AdditiveBlending, DoubleSide, BackSide,
  BoxGeometry, PlaneGeometry, CylinderGeometry, CircleGeometry, TorusGeometry, IcosahedronGeometry,
  PMREMGenerator,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  MeshBatcher, canvasTexture, neonTextTexture, signTexture, beamTexture, noise, freezeTree,
} from './ClubGeometry.js';
import { InteriorLighting } from './ClubLighting.js';
import { ClubCrowd } from './ClubCrowd.js';
import { SOFA } from './ClubNavigation.js';
import {
  INTERIOR as I, INTERIOR_WALLS, INTERIOR_SOLIDS, INTERIOR_CIRCLES, VIP_BOOTHS, VIP_POUFS, POUF, interiorFloorAt, mulberry32,
} from './ClubLayout.js';

const BODY_R = 0.34;          // raio do jogador contra móveis e paredes (o controle usa 0,32)
const PI = Math.PI, HALF = PI / 2;
const STOOLS = INTERIOR_CIRCLES.filter(c => c[0] === 9.85);
const COCKTAIL = [[8.2, -1], [8.2, 3], [-3.8, -5], [3.8, -5]];
const HEADS = [-3.6, 0, 3.6].flatMap(x => [[x, -3.35], [x, 6.35]]);

/**
 * Interior do Astral Night Club: um cenário independente (Scene própria), montado só quando o jogador
 * chega perto da boate e liberado quando ele vai embora. Hall de recepção, pista de LED com treliça,
 * moving heads e globo espelhado, palco com cabine de DJ, telão de LED e caixas de som, bar com
 * prateleiras iluminadas, área VIP elevada com sofás e banheiros masculino e feminino.
 *
 * Desempenho: a arquitetura é fundida por material (poucas chamadas de desenho), repetições usam
 * instancing (pastilhas da pista, banquetas, garrafas), a luz vem de 7 luzes sem sombra + emissivos,
 * e os reflexos (piso, metais, espelhos) vêm de um mapa de ambiente gerado uma vez.
 *
 * `map` é a interface de colisão que o controle em primeira pessoa usa (mesma do CityMap).
 */
export class ClubInterior {
  constructor(renderer, { quality = 'medium', seed = null } = {}) {
    this.scene = new Scene();
    this.scene.name = 'Interior do Astral Night Club';
    // Sem scene.background: uma cor de fundo faz o Three.js limpar a tela em toda passada, e o
    // Renderer do jogo desenha a cena em duas passadas (cenário e carro). A segunda apagaria a primeira.
    this.scene.background = null;
    this.scene.fog = new FogExp2(0x0b0712, 0.017);
    this.time = 0;
    this.tileTimer = 0;
    this.uTime = { value: 0 };
    this.uOn = { value: 1 };        // telão e frente da cabine: ligados (noite) ou apagados (dia)
    this.isOpen = true;
    this.animated = new Set();
    this.disposables = new Set();
    this.#environment(renderer);
    this.lighting = new InteriorLighting(this.scene);
    this.m = this.#materials();
    this.#shell();
    this.#lobby();
    this.#restrooms();
    this.#danceFloor();
    this.#stage();
    this.#bar();
    this.#vip();
    freezeTree(this.scene, this.animated);
    this.crowd = new ClubCrowd(this.scene, { quality, seed });
    this.map = {
      surfaceHeight: (x, z) => interiorFloorAt(x, z),
      isOutside: () => false,
      forEachObstacleNear: (x, z, fn) => {
        for (const c of INTERIOR_CIRCLES) if (Math.abs(c[0] - x) < 2.5 && Math.abs(c[1] - z) < 2.5) fn(c);
        this.crowd.forEachCircle(x, z, fn);          // o jogador não atravessa as pessoas da boate
      },
      collideBody: body => collideInterior(body),
    };
    this.setOpen(false);
  }

  /**
   * Boate funcionando (noite) ou fechada (dia): à noite, luzes coloridas no ritmo, pista de LED, moving
   * heads com fachos, globo girando, telão e cabine acesos; de dia, só a luz branca de serviço, tudo parado.
   * Só cor e intensidade das luzes mudam (o número de luzes é o mesmo): nada recompila.
   */
  setOpen(open) {
    this.isOpen = open;
    this.uOn.value = open ? 1 : 0;
    this.lighting.setOpen(open);
    // fitas e letreiros de LED coloridos: acesos à noite, quase apagados de dia (a luz de serviço fica)
    const m = this.m;
    for (const key of ['ledPink', 'ledPurple', 'ledBlue', 'ledRed', 'ledCyan', 'ledGreen', 'logo', 'bar', 'vipSign']) {
      const mat = m[key];
      mat.userData.on ||= mat.color.clone();
      mat.color.copy(mat.userData.on).multiplyScalar(open ? 1 : 0.18);
    }
    m.halo.opacity = open ? 0.6 : 0;
    for (const h of this.heads) h.cone.visible = open;
    if (!open) {
      const c = this.tileColor ||= new Color();
      for (let k = 0; k < this.tilePos.length; k++) this.tiles.setColorAt(k, c.setHex(0x161618));
      this.tiles.instanceColor.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------------ por quadro
  /** player: corpo do jogador (as pessoas desviam dele). */
  update(dt, player = null) {
    this.crowd.update(dt, player);
    if (!this.isOpen) return;
    const t = (this.time += dt);
    this.uTime.value = t;
    this.lighting.update(t);
    this.ball.rotation.y += dt * 0.55;
    HEADS.forEach((_, i) => {
      const h = this.heads[i];
      h.pan.rotation.y = Math.sin(t * 0.55 + i * 1.3) * 0.9;
      h.tilt.rotation.x = 0.32 + Math.sin(t * 0.9 + i * 0.8) * 0.3;
    });
    const k = Math.floor(t / 2.4) % this.beamColors.length;
    if (k !== this.beamIndex) {
      this.beamIndex = k;
      this.beamMaterials.forEach((m, i) => m.color.setHex(this.beamColors[(k + i) % this.beamColors.length]));
    }
    if ((this.tileTimer -= dt) <= 0) this.tileTimer = 0.09, this.#paintTiles(t);
  }

  /**
   * Câmera em 3ª pessoa: não atravessa paredes (recua até a parede entre o jogador e a câmera) e fica
   * abaixo do teto. Em 1ª pessoa (olho a menos de 0,4 m da câmera) não mexe em nada.
   */
  constrainCamera(camera, eye) {
    const p = camera.position, dx = p.x - eye.x, dz = p.z - eye.z, len = Math.hypot(dx, dz);
    if (len < 0.4) return;
    let t = 1;
    for (const w of INTERIOR_WALLS) t = Math.min(t, segmentHit(eye.x, eye.z, dx, dz, w[0] - 0.2, w[1] - 0.2, w[2] + 0.2, w[3] + 0.2));
    if (t < 1) p.x = eye.x + dx * Math.max(0, t - 0.04), p.z = eye.z + dz * Math.max(0, t - 0.04);
    p.x = Math.max(-I.halfX + 0.25, Math.min(I.halfX - 0.25, p.x));
    p.z = Math.max(-I.halfZ + 0.25, Math.min(I.halfZ - 0.25, p.z));
    const low = inBox(I.lobby, p.x, p.z) ? I.lobby.ceiling : inBox(I.restrooms, p.x, p.z) ? I.restrooms.ceiling : I.height;
    p.y = Math.max(0.3, Math.min(low - 0.25, p.y));
    camera.updateMatrixWorld();
  }

  dispose() {
    this.crowd.dispose();
    this.scene.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.isInstancedMesh) o.dispose();
      for (const m of [].concat(o.material || [])) this.disposables.add(m);
    });
    for (const m of this.disposables) {
      if (m.isMaterial) for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
      if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u.value?.isTexture) u.value.dispose();
      m.dispose?.();
    }
    this.scene.environment?.dispose();
    this.scene.clear();
  }

  // ------------------------------------------------------------------ ambiente (reflexos)
  /** Mapa de reflexos: uma sala escura com faixas de LED coloridas, renderizada uma vez. */
  #environment(renderer) {
    const env = new Scene(), geometries = [];
    const add = (geometry, material, x, y, z, ry = 0) => {
      const mesh = new Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      env.add(mesh);
      geometries.push(geometry, material);
    };
    add(new BoxGeometry(30, 7, 22), new MeshBasicMaterial({ color: 0x07060a, side: BackSide }), 0, 3.5, 0);
    const strip = (color, scale) => new MeshBasicMaterial({ color: new Color(color).multiplyScalar(scale) });
    add(new BoxGeometry(12, 0.2, 0.2), strip(0xff2d95, 3), 0, 5.8, 0);
    add(new BoxGeometry(0.2, 0.2, 10), strip(0x2d7bff, 3), -6, 5.8, 2);
    add(new BoxGeometry(0.2, 0.2, 10), strip(0x9b3dff, 3), 6, 5.8, 2);
    add(new BoxGeometry(12, 4, 0.1), strip(0x6a2dff, 1.2), 0, 3.4, 10.8);
    add(new BoxGeometry(0.1, 2.5, 9), strip(0xffb15c, 1.4), 14.8, 2.2, 0.5);
    add(new BoxGeometry(6, 0.1, 6), strip(0xfff2e0, 2), 0, 6.8, -2);
    const pmrem = new PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(env, 0.035).texture;
    this.scene.environmentIntensity = 0.75;
    pmrem.dispose();
    for (const g of geometries) g.dispose();
  }

  // ------------------------------------------------------------------ materiais
  #materials() {
    const std = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.6, ...extra });
    const led = (color, scale = 2.2) => new MeshBasicMaterial({ color: new Color(color).multiplyScalar(scale) });
    const epoxy = canvasTexture(256, 256, (g, w, h) => {
      noise(g, w, h, '#17141c', 2500, 0.04, 1);
      g.strokeStyle = 'rgba(0,0,0,.55)', g.lineWidth = 2;
      g.strokeRect(1, 1, w - 2, h - 2);
    });
    const acoustic = canvasTexture(256, 256, (g, w, h) => {      // painéis acústicos de tecido escuro
      noise(g, w, h, '#241e2e', 6000, 0.05, 1);
      g.fillStyle = '#0b0a0f';
      g.fillRect(0, 0, w, 6), g.fillRect(0, 0, 6, h), g.fillRect(0, h / 2 - 3, w, 6);
    });
    const marble = canvasTexture(512, 512, (g, w, h) => {        // mármore preto com veios
      noise(g, w, h, '#17151b', 3000, 0.04, 2);
      const rand = mulberry32(7);
      for (let k = 0; k < 26; k++) {
        g.strokeStyle = `rgba(${170 + rand() * 60},${160 + rand() * 50},${150 + rand() * 40},${0.08 + rand() * 0.18})`;
        g.lineWidth = 0.6 + rand() * 1.8;
        g.beginPath();
        let x = rand() * w, y = rand() * h;
        g.moveTo(x, y);
        for (let s = 0; s < 6; s++) {
          const nx = x + (rand() - 0.3) * 140, ny = y + (rand() - 0.5) * 120;
          g.quadraticCurveTo((x + nx) / 2 + (rand() - 0.5) * 60, (y + ny) / 2 + (rand() - 0.5) * 60, nx, ny);
          x = nx, y = ny;
        }
        g.stroke();
      }
    });
    const tiles = canvasTexture(256, 256, (g, w, h) => {          // porcelanato grafite (banheiros)
      noise(g, w, h, '#2b2d33', 3000, 0.05, 1);
      g.strokeStyle = '#8a8f99', g.lineWidth = 2;
      for (let k = 0; k <= 2; k++) g.beginPath(), g.moveTo(0, k * 128), g.lineTo(w, k * 128), g.moveTo(k * 128, 0), g.lineTo(k * 128, h), g.stroke();
    });
    const floorTiles = canvasTexture(256, 256, (g, w, h) => {
      noise(g, w, h, '#b9bcc2', 3000, 0.06, 1);
      g.strokeStyle = '#6d7078', g.lineWidth = 2;
      for (let k = 0; k <= 4; k++) g.beginPath(), g.moveTo(0, k * 64), g.lineTo(w, k * 64), g.moveTo(k * 64, 0), g.lineTo(k * 64, h), g.stroke();
    });
    const tufted = canvasTexture(256, 256, (g, w, h) => {          // estofado capitonê (VIP)
      g.fillStyle = '#2a0b33', g.fillRect(0, 0, w, h);
      for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
        const cx = x * 64 + (y % 2) * 32, cy = y * 64;
        const grad = g.createRadialGradient(cx, cy, 2, cx, cy, 40);
        grad.addColorStop(0, '#12041a'), grad.addColorStop(0.15, '#3a1146'), grad.addColorStop(1, '#2a0b33');
        g.fillStyle = grad, g.fillRect(cx - 40, cy - 40, 80, 80);
      }
    });
    const carpet = canvasTexture(256, 256, (g, w, h) => {
      noise(g, w, h, '#24102b', 9000, 0.06, 1);
      g.strokeStyle = 'rgba(190,120,255,.18)', g.lineWidth = 3;
      for (let k = -1; k < 5; k++) g.beginPath(), g.moveTo(k * 64, 0), g.lineTo(k * 64 + h, h), g.moveTo(k * 64 + h, 0), g.lineTo(k * 64, h), g.stroke();
    });
    const granite = canvasTexture(256, 256, (g, w, h) => noise(g, w, h, '#0e0e11', 9000, 0.09, 1));
    const lattice = canvasTexture(128, 64, (g, w, h) => {         // treliça de alumínio (recortada pelo alphaTest)
      g.clearRect(0, 0, w, h);
      g.strokeStyle = '#fff', g.lineWidth = 7;
      g.beginPath(), g.moveTo(0, 4), g.lineTo(w, 4), g.moveTo(0, h - 4), g.lineTo(w, h - 4), g.stroke();
      g.lineWidth = 4;
      g.beginPath(), g.moveTo(0, h), g.lineTo(w / 2, 0), g.lineTo(w, h), g.stroke();
    });
    const tile = canvasTexture(64, 64, (g, w, h) => {              // pastilha da pista de LED
      g.fillStyle = '#050506', g.fillRect(0, 0, w, h);
      const grad = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w * 0.62);
      grad.addColorStop(0, '#ffffff'), grad.addColorStop(0.7, '#9a9a9a'), grad.addColorStop(1, '#3a3a3a');
      g.fillStyle = grad;
      g.beginPath(), g.roundRect(4, 4, w - 8, h - 8, 8), g.fill();
    }, { wrap: false, anisotropy: 4 });
    const shader = (mode, logo) => new ShaderMaterial({
      uniforms: { uTime: this.uTime, uLogo: { value: logo }, uMode: { value: mode }, uOn: this.uOn },
      vertexShader: LED_VERTEX,
      fragmentShader: LED_FRAGMENT,
    });
    const logoTube = neonTextTexture('ASTRAL', { color: '#ff2d95' });
    return {
      epoxy: std(0xffffff, { map: epoxy, roughness: 0.32, metalness: 0.3, envMapIntensity: 1.1 }),
      acoustic: std(0xffffff, { map: acoustic, roughness: 0.92 }),
      marble: std(0xffffff, { map: marble, roughness: 0.16, metalness: 0.15 }),
      core: std(0x0c0b10, { roughness: 0.7 }),
      ceiling: std(0x09080c, { roughness: 0.95 }),
      tiles: std(0xffffff, { map: tiles, roughness: 0.28, metalness: 0.1, emissive: 0x161820, emissiveMap: tiles, emissiveIntensity: 0.55 }),
      floorTiles: std(0xffffff, { map: floorTiles, roughness: 0.3, emissive: 0x2a2c30, emissiveIntensity: 0.25 }),
      porcelain: std(0xf1f2f4, { roughness: 0.15, emissive: 0x30323a, emissiveIntensity: 0.25 }),
      mirror: std(0xdfe6ee, { roughness: 0.02, metalness: 1, envMapIntensity: 1.6 }),
      chrome: std(0xe5e8ed, { roughness: 0.12, metalness: 1, envMapIntensity: 1.4 }),
      steel: std(0x9aa1a8, { roughness: 0.35, metalness: 0.9 }),
      black: std(0x0b0b0e, { roughness: 0.2, metalness: 0.55 }),
      matte: std(0x121216, { roughness: 0.85 }),
      granite: std(0xffffff, { map: granite, roughness: 0.12, metalness: 0.25 }),
      velvetPurple: std(0x7a2c98, { roughness: 0.78 }),
      cushion: std(0x5a1f73, { roughness: 0.85 }),
      velvetRed: std(0x7a0f26, { roughness: 0.8 }),
      leather: std(0x8a1029, { roughness: 0.42 }),
      tufted: std(0xffffff, { map: tufted, roughness: 0.85 }),
      carpet: std(0xffffff, { map: carpet, roughness: 1 }),
      runner: std(0x6f0b1b, { roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      glassRail: std(0x9fc4ff, { roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.18, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
      truss: std(0xc0c5cc, { map: lattice, alphaTest: 0.5, side: DoubleSide, roughness: 0.35, metalness: 0.85 }),
      ball: std(0xffffff, { roughness: 0.06, metalness: 1, flatShading: true, envMapIntensity: 2.4 }),
      bottle: std(0xffffff, { roughness: 0.12, metalness: 0.15, emissive: 0x111111 }),
      // LEDs e letreiros (sem iluminação: brilham por conta própria)
      ledPink: led(0xff2d95), ledPurple: led(0x9b3dff), ledBlue: led(0x2d8bff), ledRed: led(0xff2d3b),
      ledCyan: led(0x00d2ff), ledWarm: led(0xffcf99, 1.8), ledWhite: led(0xf2f6ff, 1.6), ledGreen: led(0x1ee07a, 1.6),
      ledPanel: led(0xe8eeff, 1.05),
      tile: new MeshBasicMaterial({ map: tile }),
      ledWall: shader(0, logoTube),
      ledBooth: shader(1, logoTube),
      logo: new MeshBasicMaterial({ map: logoTube, color: new Color(1.8, 1.8, 1.8), transparent: true, depthWrite: false }),
      halo: new MeshBasicMaterial({ map: neonTextTexture('ASTRAL', { mode: 'halo', color: '#ff2d95' }), transparent: true, opacity: 0.6, blending: AdditiveBlending, depthWrite: false }),
      bar: new MeshBasicMaterial({ map: neonTextTexture('BAR', { color: '#ffb15c', size: 180 }), color: new Color(1.8, 1.8, 1.8), transparent: true, depthWrite: false }),
      vipSign: new MeshBasicMaterial({ map: neonTextTexture('VIP', { color: '#c77dff', size: 190 }), color: new Color(1.9, 1.9, 1.9), transparent: true, depthWrite: false }),
      exit: new MeshBasicMaterial({ map: signTexture('SAÍDA', { width: 256, height: 96, background: '#0b7a3b', font: 'bold 54px Arial' }), color: new Color(1.5, 1.5, 1.5) }),
      staff: std(0xffffff, { map: signTexture('PRIVATIVO', { width: 256, height: 64, background: '#15151a', color: '#d0d0d0', font: 'bold 34px Arial' }) }),
      male: new MeshBasicMaterial({ map: signTexture(['♂ MASCULINO'], { width: 512, height: 128, background: '#06060a', color: '#58b4ff', font: 'bold 56px Arial', border: '#58b4ff' }), color: new Color(1.4, 1.4, 1.4) }),
      female: new MeshBasicMaterial({ map: signTexture(['♀ FEMININO'], { width: 512, height: 128, background: '#06060a', color: '#ff6fb5', font: 'bold 56px Arial', border: '#ff6fb5' }), color: new Color(1.4, 1.4, 1.4) }),
    };
  }

  /** Malhas fundidas, já na cena. */
  #flush(b, options = {}) {
    return b.build(this.scene, () => options);
  }

  // ------------------------------------------------------------------ casca: piso, teto e paredes
  #shell() {
    const m = this.m, b = new MeshBatcher(), X = I.halfX, Z = I.halfZ, H = I.height;
    b.floor(m.epoxy, 2 * X, 2 * Z, 0, 0, 0, 0, 2);
    b.plane(m.ceiling, 2 * X, 2 * Z, 0, H - 0.01, 0, HALF);
    // núcleo das paredes internas (as faces visíveis recebem acabamento por cima)
    for (const [x0, z0, x1, z1] of INTERIOR_WALLS) {
      const tall = !(x0 === -10.65);
      b.span(m.core, x0, 0, z0, x1, tall ? H : I.restrooms.ceiling, z1);
    }
    for (const x of [[-13.3, -12.2], [-8.8, -7.7]]) b.span(m.core, x[0], 2.3, -4.65, x[1], H, -4.35);   // sobre as portas dos banheiros
    b.span(m.core, -2, 3.2, -6.65, 2, H, -6.35);                                                         // sobre o arco
    b.span(m.ceiling, I.lobby.x0, I.lobby.ceiling, I.lobby.z0, I.lobby.x1, I.lobby.ceiling + 0.12, I.lobby.z1);
    b.span(m.ceiling, I.restrooms.x0, I.restrooms.ceiling, I.restrooms.z0, I.restrooms.x1, I.restrooms.ceiling + 0.12, I.restrooms.z1);

    // salão: painéis acústicos
    const A = m.acoustic, wall = (mat, w, h, x, y, z, ry, tile) => b.plane(mat, w, h, x, y, z, 0, ry, 0, tile);
    wall(A, 2 * X, H, 0, H / 2, Z - 0.01, PI, 2);
    wall(A, 17.5, H, X - 0.01, H / 2, 2.25, -HALF, 2);
    wall(A, 15.5, H, -X + 0.01, H / 2, 3.25, HALF, 2);
    wall(A, 4, H, -4, H / 2, -6.34, 0, 2);
    wall(A, 4, H, 4, H / 2, -6.34, 0, 2);
    wall(A, 4, H - 3.2, 0, (H + 3.2) / 2, -6.34, 0, 2);
    wall(A, 9, H, 10.5, H / 2, -6.34, 0, 2);
    wall(A, 2, H, -5.84, H / 2, -5.5, HALF, 2);
    for (const [x0, x1] of [[-15, -13.3], [-12.2, -8.8], [-7.7, -6]]) wall(A, x1 - x0, H, (x0 + x1) / 2, H / 2, -4.34, 0, 2);
    for (const [x0, x1] of [[-13.3, -12.2], [-8.8, -7.7]]) wall(A, x1 - x0, H - 2.3, (x0 + x1) / 2, (H + 2.3) / 2, -4.34, 0, 2);
    // hall: mármore preto
    const M = m.marble, LH = I.lobby.ceiling;
    wall(M, 4.6, LH, -3.7, LH / 2, -10.99, 0, 3);
    wall(M, 4.6, LH, 3.7, LH / 2, -10.99, 0, 3);
    wall(M, 2.8, LH - 2.9, 0, (LH + 2.9) / 2, -10.99, 0, 3);
    wall(M, 4.5, LH, -5.84, LH / 2, -8.75, HALF, 3);
    wall(M, 4.5, LH, 5.84, LH / 2, -8.75, -HALF, 3);
    wall(M, 4, LH, -4, LH / 2, -6.66, PI, 3);
    wall(M, 4, LH, 4, LH / 2, -6.66, PI, 3);
    // banheiros: porcelanato
    const T = m.tiles, RH = I.restrooms.ceiling;
    for (const [x0, x1] of [[-15, -10.5], [-10.5, -6]]) wall(T, x1 - x0, RH, (x0 + x1) / 2, RH / 2, -10.99, 0, 1.2);
    wall(T, 6.5, RH, -14.99, RH / 2, -7.75, HALF, 1.2);
    wall(T, 6.5, RH, -10.66, RH / 2, -7.75, -HALF, 1.2);
    wall(T, 6.5, RH, -10.34, RH / 2, -7.75, HALF, 1.2);
    wall(T, 6.5, RH, -6.16, RH / 2, -7.75, -HALF, 1.2);
    for (const [x0, x1] of [[-15, -13.3], [-12.2, -10.5], [-10.5, -8.8], [-7.7, -6]]) wall(T, x1 - x0, RH, (x0 + x1) / 2, RH / 2, -4.66, PI, 1.2);
    for (const [x0, x1] of [[-13.3, -12.2], [-8.8, -7.7]]) wall(T, x1 - x0, RH - 2.3, (x0 + x1) / 2, (RH + 2.3) / 2, -4.66, PI, 1.2);
    for (const [x0, x1] of [[-15, -10.5], [-10.5, -6]]) b.floor(m.floorTiles, x1 - x0, 6.5, (x0 + x1) / 2, 0.004, -7.75, 0, 0.6);
    this.#flush(b, { receiveShadow: false });

    // LEDs do teto: anéis sobre a pista e linhas no salão
    const leds = new MeshBatcher();
    leds.add(m.ledPink, new TorusGeometry(4.3, 0.05, 6, 96), 0, H - 0.3, 1.5, HALF, 0, 0);
    leds.add(m.ledBlue, new TorusGeometry(3.5, 0.04, 6, 96), 0, H - 0.25, 1.5, HALF, 0, 0);
    for (const x of [-12, -9, 9, 12]) leds.span(m.ledPurple, x - 0.03, H - 0.06, -6, x + 0.03, H - 0.02, 10.6);
    // fitas verticais nas paredes do salão (vermelho, roxo, azul)
    const colors = [m.ledRed, m.ledPurple, m.ledBlue];
    [-14.2, -11.5, -8.5, 8.5, 11.5, 14.2].forEach((x, i) => leds.span(colors[i % 3], x - 0.04, 0.2, Z - 0.06, x + 0.04, H - 0.3, Z - 0.02));
    [6.5, 9.5].forEach((z, i) => leds.span(colors[(i + 1) % 3], X - 0.06, 0.2, z - 0.04, X - 0.02, H - 0.3, z + 0.04));
    [-3.6].forEach(z => leds.span(m.ledRed, -X + 0.02, 0.2, z - 0.04, -X + 0.06, H - 0.3, z + 0.04));
    [9, 13].forEach((x, i) => leds.span(colors[i % 3], x - 0.04, 0.2, -6.33, x + 0.04, H - 0.3, -6.29));
    [-14.5, -10.5].forEach((x, i) => leds.span(colors[(i + 1) % 3], x - 0.04, 0.2, -4.33, x + 0.04, H - 0.3, -4.29));
    // rodapé de LED no salão
    leds.span(m.ledPurple, -X + 0.02, 0.06, Z - 0.05, X - 0.02, 0.1, Z - 0.02);
    this.#flush(leds);
  }

  // ------------------------------------------------------------------ hall de entrada e recepção
  #lobby() {
    const m = this.m, b = new MeshBatcher(), leds = new MeshBatcher(), Z0 = I.lobby.z0, LH = I.lobby.ceiling;
    b.floor(m.runner, 2, I.lobby.z1 - Z0, 0, 0.004, (Z0 + I.lobby.z1) / 2);
    // porta de saída (folhas pretas com barra antipânico) e placa SAÍDA
    for (const s of [-1, 1]) {
      b.span(m.black, s * 0.03, 0, Z0 + 0.03, s * 1.2, 2.75, Z0 + 0.09);
      b.add(m.chrome, new CylinderGeometry(0.03, 0.03, 0.95, 10), s * 0.62, 1.05, Z0 + 0.16, 0, 0, HALF);
      b.span(m.black, s * 1.2, 0, Z0 + 0.01, s * 1.4, 2.9, Z0 + 0.14);
    }
    b.span(m.black, -1.4, 2.75, Z0 + 0.01, 1.4, 2.9, Z0 + 0.14);
    leds.plane(m.exit, 0.75, 0.28, 0, 3.05, Z0 + 0.03);
    for (const s of [-1, 1]) leds.span(m.ledPink, s * 1.43, 0, Z0 + 0.08, s * 1.48, 2.95, Z0 + 0.13);
    leds.span(m.ledPink, -1.48, 2.9, Z0 + 0.08, 1.48, 2.95, Z0 + 0.13);
    // recepção: balcão preto com tampo de granito e frente iluminada
    b.span(m.black, 3.4, 0, -10.2, 4.4, 1.05, -7.4);
    b.span(m.granite, 3.3, 1.05, -10.3, 4.5, 1.1, -7.3);
    leds.span(m.ledPink, 3.37, 0.06, -10.15, 3.39, 0.1, -7.45);
    leds.span(m.ledPink, 3.27, 1.0, -10.25, 3.29, 1.04, -7.35);
    leds.plane(m.logo, 1.6, 0.4, 3.385, 0.6, -8.8, 0, -HALF, 0);
    b.span(m.matte, 3.65, 1.1, -9.4, 3.95, 1.16, -9.1);                     // maquininha
    b.span(m.matte, 3.7, 1.1, -8.4, 4.1, 1.13, -7.9);                       // livro de reservas
    // parede atrás da recepção: logo ASTRAL em neon
    leds.plane(m.logo, 3.4, 0.85, 5.82, 2.05, -8.8, 0, -HALF, 0);
    const halo = new MeshBatcher();
    halo.plane(m.halo, 4.4, 1.5, 5.8, 2.05, -8.8, 0, -HALF, 0);
    // banco de veludo e espelho com moldura de LED do outro lado
    b.span(m.velvetRed, -5.84, 0, -10, -5.2, 0.45, -7.8);
    b.span(m.velvetRed, -5.84, 0.45, -10, -5.7, 1.1, -7.8);
    b.plane(m.mirror, 1.8, 1.2, -5.83, 1.95, -8.9, 0, HALF, 0);
    for (const z of [-9.82, -7.98]) leds.span(m.ledWhite, -5.83, 1.33, z - 0.02, -5.8, 2.57, z + 0.02);
    for (const y of [1.33, 2.57]) leds.span(m.ledWhite, -5.83, y - 0.02, -9.82, -5.8, y + 0.02, -7.98);
    // sanca de LED no teto do hall, spots e contorno do arco que leva ao salão
    for (const s of [-1, 1]) leds.span(m.ledPink, s * 5.8 - 0.03, LH - 0.06, Z0 + 0.1, s * 5.8 + 0.03, LH - 0.02, I.lobby.z1 - 0.2);
    for (const [x, z] of [[-3, -9.6], [3, -9.6], [-3, -7.6], [3, -7.6], [0, -8.6]]) leds.add(m.ledWarm, new CircleGeometry(0.11, 16), x, LH - 0.005, z, HALF, 0, 0);
    for (const z of [-6.68, -6.32]) {               // friso de LED nas duas faces do arco (não no vão)
      const z0 = z < -6.5 ? z : z - 0.02, z1 = z < -6.5 ? z + 0.02 : z;
      for (const s of [-1, 1]) leds.span(m.ledPurple, s * 2.02, 0, z0, s * 2.08, 3.26, z1);
      leds.span(m.ledPurple, -2.08, 3.2, z0, 2.08, 3.26, z1);
    }
    // porta da área de funcionários (fechada)
    b.span(m.black, 9.5, 0, -6.34, 10.5, 2.2, -6.28);
    b.plane(m.staff, 0.8, 0.2, 10, 1.85, -6.27);
    // extintor junto à saída
    b.cylinder(m.velvetRed, 0.09, 0.09, 0.55, -1.75, 0.35, -10.85, 12);
    this.#flush(b);
    this.#flush(leds);
    this.#flush(halo, { renderOrder: 3 });
  }

  // ------------------------------------------------------------------ banheiros
  #restrooms() {
    const m = this.m, b = new MeshBatcher(), leds = new MeshBatcher();
    const room = (x0, x1, stallsWest) => {
      // bancada de granito com duas cubas, torneiras e espelho com LED
      const sx0 = stallsWest ? x0 + 0.15 : x0 + 0.3, sx1 = stallsWest ? x1 - 0.5 : x1 - 0.3;
      b.span(m.black, sx0, 0, -10.85, sx1, 0.85, -10.3);
      b.span(m.granite, sx0 - 0.05, 0.85, -10.9, sx1 + 0.05, 0.9, -10.25);
      const cx = (sx0 + sx1) / 2;
      for (const dx of [-0.8, 0.8]) {
        b.span(m.porcelain, cx + dx - 0.25, 0.9, -10.75, cx + dx + 0.25, 0.97, -10.4);
        b.cylinder(m.chrome, 0.02, 0.02, 0.25, cx + dx, 0.9, -10.8, 8);
        b.add(m.chrome, new CylinderGeometry(0.015, 0.015, 0.14, 8), cx + dx, 1.13, -10.73, HALF, 0, 0);
      }
      b.plane(m.mirror, sx1 - sx0 - 0.2, 1.0, cx, 1.75, -10.98);
      leds.span(m.ledWhite, sx0 + 0.05, 2.27, -10.98, sx1 - 0.05, 2.31, -10.95);
      // cabines: divisórias pretas, portas entreabertas e vasos
      const wx0 = stallsWest ? x0 + 0.15 : x1 - 1.7, wx1 = stallsWest ? x0 + 1.7 : x1 - 0.15;
      for (const z of [-9.65, -8.2, -6.75]) b.span(m.black, wx0, 0.12, z - 0.03, wx1, 2.1, z + 0.03);
      const front = stallsWest ? wx1 : wx0;
      for (const [z0, z1] of [[-9.65, -8.2], [-8.2, -6.75]]) {
        b.span(m.black, front - 0.03, 0.12, z0, front + 0.03, 2.1, z0 + 0.15);
        const hinge = z1 - 0.05, angle = stallsWest ? 0.9 : -0.9;
        b.add(m.black, new BoxGeometry(0.04, 1.98, 1.2), front, 1.11, hinge - 0.6, 0, 0, 0).rotateLast(angle, front, hinge);
        const tx = stallsWest ? wx0 + 0.45 : wx1 - 0.45, tz = (z0 + z1) / 2;
        b.span(m.porcelain, tx - 0.2, 0, tz - 0.17, tx + 0.2, 0.42, tz + 0.17);
        b.span(m.porcelain, stallsWest ? wx0 + 0.02 : wx1 - 0.2, 0.42, tz - 0.22, stallsWest ? wx0 + 0.2 : wx1 - 0.02, 0.85, tz + 0.22);
      }
      // luminárias lineares no teto
      for (const z of [-9.2, -6.6]) leds.span(m.ledPanel, x0 + 1.0, I.restrooms.ceiling - 0.03, z - 0.07, x1 - 1.0, I.restrooms.ceiling - 0.01, z + 0.07);
    };
    room(-15, -10.5, true);
    room(-10.5, -6, false);
    // mictórios na parede do masculino
    for (const z of [-9.2, -8.2]) {
      b.span(m.porcelain, -10.95, 0.45, z - 0.22, -10.66, 1.15, z + 0.22);
      b.cylinder(m.chrome, 0.02, 0.02, 0.3, -10.75, 1.15, z, 8);
    }
    // portas abertas para dentro e placas de identificação (lado do salão)
    for (const [x0, x1, sign] of [[-13.3, -12.2, m.male], [-8.8, -7.7, m.female]]) {
      b.add(m.black, new BoxGeometry(1.05, 2.25, 0.05), (x0 + x1) / 2, 1.13, -4.5, 0, 0, 0).rotateLast(1.3, x0, -4.5);
      b.span(m.chrome, x0 - 0.05, 0, -4.36, x0, 2.35, -4.3);
      b.span(m.chrome, x1, 0, -4.36, x1 + 0.05, 2.35, -4.3);
      leds.plane(sign, 1.5, 0.375, (x0 + x1) / 2, 2.75, -4.32);
    }
    this.#flush(b);
    this.#flush(leds);
  }

  // ------------------------------------------------------------------ pista de LED, treliça, moving heads e globo
  #danceFloor() {
    const m = this.m, D = I.danceFloor, b = new MeshBatcher(), cols = 11, rows = 9;
    b.span(m.black, D.x0 - 0.1, 0, D.z0 - 0.1, D.x1 + 0.1, 0.02, D.z1 + 0.1);
    for (const [x0, z0, x1, z1] of [[D.x0 - 0.12, D.z0 - 0.12, D.x1 + 0.12, D.z0], [D.x0 - 0.12, D.z1, D.x1 + 0.12, D.z1 + 0.12],
      [D.x0 - 0.12, D.z0, D.x0, D.z1], [D.x1, D.z0, D.x1 + 0.12, D.z1]]) b.span(m.chrome, x0, 0, z0, x1, D.y + 0.01, z1);
    // pastilhas (uma malha instanciada; a cor de cada uma muda no ritmo)
    const tiles = new InstancedMesh(new BoxGeometry(0.96, 0.03, 0.96), m.tile, cols * rows);
    const mat = new Matrix4(), c = new Color(0x222222);
    this.tilePos = [];
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const k = i * rows + j, x = D.x0 + 0.5 + i, z = D.z0 + 0.5 + j;
      mat.makeTranslation(x, D.y - 0.015, z);
      tiles.setMatrixAt(k, mat);
      tiles.setColorAt(k, c);
      this.tilePos.push([x, z, i, j]);
    }
    tiles.computeBoundingSphere();
    this.tiles = tiles;
    this.scene.add(tiles);
    this.#paintTiles(0);

    // treliça quadrada sobre a pista, com 4 torres
    const T = new MeshBatcher(), y = 5.0, ext = [-5.85, 5.85], dep = [-3.35, 6.35];
    const beam = (len, along) => uvStretch(new BoxGeometry(along === 'x' ? len : 0.3, along === 'y' ? len : 0.3, along === 'z' ? len : 0.3), len / 0.6, along);
    for (const z of dep) T.add(m.truss, beam(11.7, 'x'), 0, y, z);
    for (const x of ext) T.add(m.truss, beam(9.7, 'z'), x, y, 1.5);
    for (const x of ext) for (const z of dep) {
      T.add(m.truss, beam(y, 'y'), x, y / 2, z);
      b.span(m.black, x - 0.35, 0, z - 0.35, x + 0.35, 0.04, z + 0.35);
    }
    this.#flush(T);
    // PAR LEDs nas laterais da treliça (lentes coloridas)
    const pars = new MeshBatcher(), lenses = [m.ledPink, m.ledBlue, m.ledPurple, m.ledCyan];
    [-1.5, 1.5, 4.5].forEach((z, i) => ext.forEach((x, s) => {
      pars.cylinder(m.black, 0.13, 0.13, 0.32, x, y - 0.5, z, 12);
      pars.add(lenses[(i + s) % 4], new CircleGeometry(0.11, 14), x, y - 0.51, z, HALF, 0, 0);
    }));
    this.#flush(pars);

    // moving heads penduradas na treliça (pan/tilt animados) com fachos aditivos
    this.heads = [];
    this.beamColors = [0xff2d95, 0x2d7bff, 0x9b3dff, 0x00d2ff, 0xff3b3b, 0xffffff];
    this.beamMaterials = [0, 1, 2].map(i => new MeshBasicMaterial({
      map: this.beamTexture ||= beamTexture(), color: this.beamColors[i], transparent: true, opacity: 0.42,
      blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true, fog: false,
    }));
    const coneGeo = new CylinderGeometry(0.06, 0.95, 5.0, 20, 1, true).translate(0, -2.5, 0);
    const bodyGeo = new BoxGeometry(0.34, 0.3, 0.34), yokeGeo = new BoxGeometry(0.42, 0.08, 0.12), lensGeo = new CircleGeometry(0.11, 16);
    HEADS.forEach(([x, z], i) => {
      const pan = new Group();
      pan.position.set(x, y - 0.2, z);
      pan.add(new Mesh(yokeGeo, m.black));
      const tilt = new Group();
      tilt.position.y = -0.25;
      const body = new Mesh(bodyGeo, m.black);
      const lens = new Mesh(lensGeo, m.ledWhite);
      lens.rotation.x = HALF;
      lens.position.y = -0.16;
      const cone = new Mesh(coneGeo, this.beamMaterials[i % 3]);
      cone.position.y = -0.16;
      cone.renderOrder = 4;
      tilt.add(body, lens, cone);
      pan.add(tilt);
      this.scene.add(pan);
      this.animated.add(pan);
      this.heads.push({ pan, tilt, cone });
    });

    // globo espelhado
    this.ball = new Mesh(new IcosahedronGeometry(0.5, 2), m.ball);
    this.ball.position.set(0, 4.55, 1.5);
    this.scene.add(this.ball);
    this.animated.add(this.ball);
    b.cylinder(m.steel, 0.012, 0.012, I.height - 5.05, 0, 5.05, 1.5, 6);
    this.#flush(b);
  }

  /** Padrões da pista: ondas que saem do centro, com a paleta girando. */
  #paintTiles(t) {
    const palette = [0xff2d95, 0x9b3dff, 0x2d7bff, 0x00d2ff, 0xff3b3b];
    const c = this.tileColor ||= new Color(), a = this.tileA ||= new Color(), d = this.tileB ||= new Color();
    const mode = Math.floor(t / 8) % 3;
    for (let k = 0; k < this.tilePos.length; k++) {
      const [x, z, i, j] = this.tilePos[k];
      const r = Math.hypot(x, z - 1.5);
      let v, hue;
      if (mode === 0) v = 0.5 + 0.5 * Math.sin(r * 1.3 - t * 5), hue = r * 0.25 + t * 0.3;
      else if (mode === 1) v = (i + j + Math.floor(t * 4)) % 4 === 0 ? 1 : 0.12, hue = (i * 0.4 + t * 0.5);
      else v = 0.5 + 0.5 * Math.sin(x * 0.9 + t * 3.2) * Math.cos(z * 0.9 - t * 2.1), hue = (x + z) * 0.08 + t * 0.2;
      const h = ((hue % palette.length) + palette.length) % palette.length, n = Math.floor(h);
      c.lerpColors(a.setHex(palette[n]), d.setHex(palette[(n + 1) % palette.length]), h - n).multiplyScalar(0.18 + v * 1.6);
      this.tiles.setColorAt(k, c);
    }
    this.tiles.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------------ palco, DJ, telão e som
  #stage() {
    const m = this.m, S = I.stage, b = new MeshBatcher(), leds = new MeshBatcher();
    b.span(m.black, S.x0, 0, S.z0, S.x1, S.y, S.z1);
    b.floor(m.matte, S.x1 - S.x0, S.z1 - S.z0, 0, S.y + 0.002, (S.z0 + S.z1) / 2);
    leds.span(m.ledPink, S.x0, S.y - 0.06, S.z0 - 0.02, S.x1, S.y - 0.02, S.z0);
    leds.span(m.ledBlue, S.x0, 0.03, S.z0 - 0.02, S.x1, 0.07, S.z0);
    // escada lateral (degraus de 0,2 m) com focinho de LED
    const St = I.stageSteps, w = (St.x1 - St.x0) / 3;
    [0.6, 0.4, 0.2].forEach((h, k) => {
      b.span(m.black, St.x0 + k * w, 0, St.z0, St.x0 + (k + 1) * w, h, St.z1);
      leds.span(m.ledWhite, St.x0 + (k + 1) * w - 0.03, h - 0.03, St.z0, St.x0 + (k + 1) * w, h, St.z1);
    });
    // cabine do DJ: frente de LED animada, tampo, CDJs e mixer
    b.span(m.black, -2, S.y, 8.3, 2, 1.9, 9.1);
    b.span(m.granite, -2.1, 1.9, 8.25, 2.1, 1.95, 9.15);
    leds.plane(m.ledBooth, 3.8, 0.9, 0, 1.38, 8.29, 0, PI, 0);
    for (const x of [-0.5, 0.5]) {
      b.span(m.matte, x - 0.17, 1.95, 8.5, x + 0.17, 2.03, 8.95);
      b.cylinder(m.steel, 0.115, 0.115, 0.015, x, 2.03, 8.75, 20);
      leds.span(m.ledCyan, x - 0.08, 2.03, 8.53, x + 0.08, 2.04, 8.6);
    }
    b.span(m.matte, -0.2, 1.95, 8.5, 0.2, 2.02, 8.95);
    for (let k = 0; k < 4; k++) leds.span(k % 2 ? m.ledPink : m.ledGreen, -0.14 + k * 0.09, 2.02, 8.62, -0.11 + k * 0.09, 2.03, 8.85);
    // controlador de pads e notebook num suporte, nas pontas da cabine
    b.span(m.matte, -1.55, 1.95, 8.48, -0.95, 1.99, 8.9);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) leds.span([m.ledPink, m.ledBlue, m.ledPurple, m.ledCyan][(i + j) % 4], -1.5 + i * 0.13, 1.99, 8.55 + j * 0.15, -1.41 + i * 0.13, 2.0, 8.64 + j * 0.15);
    b.span(m.steel, 1.05, 1.95, 8.6, 1.55, 2.12, 8.9);
    b.add(m.black, new BoxGeometry(0.46, 0.015, 0.32), 1.3, 2.13, 8.72, -0.12, 0, 0);
    b.add(m.black, new BoxGeometry(0.46, 0.3, 0.012), 1.3, 2.28, 8.55, 0.25, 0, 0);
    leds.add(m.ledBlue, new PlaneGeometry(0.42, 0.26), 1.3, 2.28, 8.563, 0.25, 0, 0);   // tela virada para o DJ
    // telão de LED atrás do palco
    b.span(m.black, -6.3, 1.0, 10.82, 6.3, 5.8, 10.98);
    leds.plane(m.ledWall, 12, 4.4, 0, 3.4, 10.81, 0, PI, 0);
    // subwoofers e line arrays
    for (const s of [-1, 1]) {
      const x = s * 7.1;
      for (const y of [0, 0.9]) {
        b.span(m.matte, x - 0.5, y, 9.4, x + 0.5, y + 0.88, 10.8);
        b.add(m.black, new CircleGeometry(0.33, 24), x, y + 0.44, 9.39, 0, PI, 0);
        b.add(m.steel, new CircleGeometry(0.1, 16), x, y + 0.44, 9.385, 0, PI, 0);
      }
      for (let k = 0; k < 6; k++) {
        const yy = 5.5 - k * 0.34, tiltX = -0.04 * k * k * 0.4;
        b.add(m.matte, new BoxGeometry(1.0, 0.3, 0.55), x, yy, 9.1 - k * 0.02, tiltX, s * -0.15, 0);
        b.add(m.black, new PlaneGeometry(0.92, 0.22), x, yy, 9.1 - k * 0.02 - 0.28, tiltX, PI - s * 0.15, 0);
      }
      b.cylinder(m.steel, 0.015, 0.015, 0.45, x, 5.6, 9.1, 6);
    }
    // caixas de som de parede distribuídas pelo salão
    for (const [x, z, ry] of [[-14.65, 10.3, HALF - 0.6], [14.65, 10.3, -HALF + 0.6], [-14.65, -3.9, HALF + 0.5], [14.65, -5.8, -HALF - 0.5]]) {
      b.add(m.matte, new BoxGeometry(0.55, 0.85, 0.42), x, 4.3, z, 0, ry, 0);
    }
    this.#flush(b);
    this.#flush(leds);
  }

  // ------------------------------------------------------------------ bar
  #bar() {
    const m = this.m, B = I.bar, b = new MeshBatcher(), leds = new MeshBatcher(), shelf = new MeshBatcher();
    // balcão: frente preta frisada, tampo de granito, LED no rodapé e sob o tampo
    b.span(m.black, B.x0, 0, B.z0, B.x1, 1.05, B.z1);
    for (let z = B.z0 + 0.25; z < B.z1; z += 0.5) b.span(m.steel, B.x0 - 0.02, 0.15, z - 0.02, B.x0, 0.95, z + 0.02);
    b.span(m.granite, B.x0 - 0.18, 1.05, B.z0 - 0.1, B.x1 + 0.1, 1.12, B.z1 + 0.1);
    leds.span(m.ledBlue, B.x0 - 0.03, 0.05, B.z0, B.x0 - 0.01, 0.09, B.z1);
    leds.span(m.ledBlue, B.x0 - 0.17, 1.0, B.z0 - 0.08, B.x0 - 0.15, 1.04, B.z1 + 0.08);
    // bancada do fundo, espelho, prateleiras iluminadas e o letreiro BAR
    b.span(m.black, 14.2, 0, -4.5, 14.85, 0.9, 5.5);
    b.span(m.granite, 14.15, 0.9, -4.55, 14.9, 0.95, 5.55);
    b.plane(m.mirror, 10, 2.5, 14.98, 2.3, 0.5, 0, -HALF, 0);
    const levels = [1.35, 1.95, 2.55];
    for (const y of levels) {
      shelf.span(m.chrome, 14.45, y - 0.02, -4.4, 14.97, y, 5.4);
      leds.span(m.ledWarm, 14.47, y - 0.04, -4.4, 14.5, y - 0.02, 5.4);
    }
    leds.plane(m.bar, 3.2, 0.9, 14.97, 4.1, 0.5, 0, -HALF, 0);
    // garrafas (instanciadas): corpo e gargalo numa geometria só, cor por instância
    const body = new CylinderGeometry(0.045, 0.045, 0.24, 10).translate(0, 0.12, 0);
    const neck = new CylinderGeometry(0.016, 0.03, 0.1, 8).translate(0, 0.29, 0);
    const bottleGeo = mergeGeometries([body, neck], false);
    body.dispose(), neck.dispose();
    const spots = [];
    const rand = mulberry32(42);
    for (const y of levels) for (let z = -4.2; z < 5.25; z += 0.21) if (rand() > 0.18) spots.push([14.72 + (rand() - 0.5) * 0.08, y, z]);
    for (const c of VIP_BOOTHS) spots.push([-11.85, I.vip.y + 0.55, c + 0.15]);
    for (const [x, z] of COCKTAIL) spots.push([x + 0.1, 1.08, z]);
    spots.push([10.9, 1.12, -1.2], [10.85, 1.12, 2.6]);
    const glassColors = [0x8a4a12, 0x2f6b2f, 0xd9e6f2, 0x1e4fa0, 0x9b1b30, 0xc79a2a, 0x5a2a7a];
    const bottles = new InstancedMesh(bottleGeo, m.bottle, spots.length);
    const mat = new Matrix4(), col = new Color();
    spots.forEach(([x, y, z], k) => {
      bottles.setMatrixAt(k, mat.makeTranslation(x, y, z));
      bottles.setColorAt(k, col.setHex(glassColors[Math.floor(rand() * glassColors.length)]));
    });
    bottles.computeBoundingSphere();
    this.scene.add(bottles);
    // pendentes sobre o balcão
    for (const z of [-2.8, -0.4, 2.0, 4.2]) {
      b.cylinder(m.steel, 0.008, 0.008, I.height - 3.2, 10.9, 3.2, z, 4);
      b.cylinder(m.black, 0.08, 0.2, 0.28, 10.9, 2.95, z, 16);
      leds.add(m.ledWarm, new CircleGeometry(0.17, 16), 10.9, 2.945, z, HALF, 0, 0);
    }
    // banquetas (instanciadas: assento de couro + estrutura cromada)
    const seat = new CylinderGeometry(0.22, 0.2, 0.09, 16).translate(0, 0.78, 0);
    const pole = new CylinderGeometry(0.03, 0.03, 0.74, 8).translate(0, 0.37, 0);
    const base = new CylinderGeometry(0.2, 0.22, 0.03, 16).translate(0, 0.015, 0);
    const ring = new TorusGeometry(0.17, 0.012, 6, 20).rotateX(HALF).translate(0, 0.3, 0);
    const frame = mergeGeometries([pole, base, ring], false);
    [pole, base, ring].forEach(g => g.dispose());
    const seats = new InstancedMesh(seat, m.leather, STOOLS.length), frames = new InstancedMesh(frame, m.chrome, STOOLS.length);
    STOOLS.forEach(([x, z], k) => {
      mat.makeTranslation(x, 0, z);
      seats.setMatrixAt(k, mat);
      frames.setMatrixAt(k, mat);
    });
    seats.computeBoundingSphere(), frames.computeBoundingSphere();
    this.scene.add(seats, frames);
    // mesas altas em volta da pista
    for (const [x, z] of COCKTAIL) {
      b.cylinder(m.chrome, 0.22, 0.25, 0.03, x, 0, z, 16);
      b.cylinder(m.chrome, 0.035, 0.035, 1.02, x, 0.03, z, 8);
      b.cylinder(m.granite, 0.36, 0.36, 0.04, x, 1.04, z, 20);
      leds.add(m.ledPurple, new TorusGeometry(0.36, 0.012, 6, 28), x, 1.06, z, HALF, 0, 0);
    }
    this.#flush(b);
    this.#flush(shelf);
    this.#flush(leds);
  }

  // ------------------------------------------------------------------ área VIP
  #vip() {
    const m = this.m, V = I.vip, b = new MeshBatcher(), leds = new MeshBatcher(), glass = new MeshBatcher();
    b.span(m.black, V.x0, 0, V.z0, V.x1, V.y, V.z1);
    b.floor(m.carpet, V.x1 - V.x0, V.z1 - V.z0, (V.x0 + V.x1) / 2, V.y + 0.002, (V.z0 + V.z1) / 2, 0, 1.5);
    leds.span(m.ledPurple, V.x1, 0.05, V.z0, V.x1 + 0.02, 0.1, V.z1);
    leds.span(m.ledPurple, V.x0, 0.05, V.z0 - 0.02, V.x1, 0.1, V.z0);
    // escada (0,15 m por degrau)
    const S = I.vipSteps, mid = (S.x0 + S.x1) / 2;
    b.span(m.black, S.x0, 0, S.z0, mid, 0.3, S.z1);
    b.span(m.black, mid, 0, S.z0, S.x1, 0.15, S.z1);
    leds.span(m.ledPurple, mid - 0.03, 0.27, S.z0, mid, 0.3, S.z1);
    leds.span(m.ledPurple, S.x1 - 0.03, 0.12, S.z0, S.x1, 0.15, S.z1);
    // guarda-corpo de vidro com corrimão cromado (aberto na escada)
    const rail = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0), alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
      glass.span(m.glassRail, alongX ? x0 : x0 - 0.01, V.y, alongX ? z0 - 0.01 : z0, alongX ? x1 : x0 + 0.01, V.y + 1.0, alongX ? z0 + 0.01 : z1);
      b.add(m.chrome, new CylinderGeometry(0.03, 0.03, len, 8), (x0 + x1) / 2, V.y + 1.02, (z0 + z1) / 2, alongX ? 0 : HALF, 0, alongX ? HALF : 0);
      for (let k = 0; k <= Math.round(len / 1.5); k++) {
        const f = k / Math.max(1, Math.round(len / 1.5));
        b.cylinder(m.chrome, 0.025, 0.025, 1.02, x0 + (x1 - x0) * f, V.y, z0 + (z1 - z0) * f, 8);
      }
    };
    rail(V.x0, V.z0, V.x1, V.z0);
    rail(V.x1, V.z0, V.x1, S.z0);
    rail(V.x1, S.z1, V.x1, V.z1 - 0.1);
    // sofás em U de veludo roxo, mesas com borda de LED e baldes de gelo
    for (const c of VIP_BOOTHS) {
      b.span(m.velvetPurple, -14.3, V.y, c - 1.4, -13.3, V.y + 0.45, c + 1.4);
      b.span(m.velvetPurple, -14.9, V.y, c - 1.6, -14.3, V.y + 1.05, c + 1.6);
      b.span(m.cushion, -14.3, V.y + 0.45, c - 1.25, SOFA.cushion, V.y + 0.98, c + 1.25);   // almofadas do encosto
      for (const z of [[c - 1.6, c - 1.25], [c + 1.25, c + 1.6]]) b.span(m.velvetPurple, -14.3, V.y, z[0], -12.5, V.y + 0.7, z[1]);
      b.cylinder(m.chrome, 0.08, 0.1, 0.5, -12, V.y, c, 10);
      b.cylinder(m.granite, 0.55, 0.55, 0.05, -12, V.y + 0.5, c, 24);
      leds.add(m.ledPurple, new TorusGeometry(0.55, 0.015, 6, 32), -12, V.y + 0.53, c, HALF, 0, 0);
      b.cylinder(m.chrome, 0.1, 0.08, 0.2, -12.15, V.y + 0.55, c - 0.2, 12);
    }
    // pufes de veludo do outro lado de cada mesa (com friso de LED na base)
    for (const [x, z] of VIP_POUFS) {
      b.cylinder(m.velvetRed, POUF.radius, POUF.radius * 0.92, POUF.height, x, V.y, z, 20);
      leds.add(m.ledPurple, new TorusGeometry(POUF.radius * 0.93, 0.01, 6, 24), x, V.y + 0.02, z, HALF, 0, 0);
    }
    // parede capitonê, sanca de LED e letreiro VIP
    b.plane(m.tufted, V.z1 - V.z0, 2.6, V.x0 + 0.015, V.y + 1.3, (V.z0 + V.z1) / 2, 0, HALF, 0, 2.6);
    leds.span(m.ledPurple, V.x0 + 0.02, V.y + 2.62, V.z0, V.x0 + 0.06, V.y + 2.67, V.z1);
    leds.plane(m.vipSign, 3.2, 1.2, V.x0 + 0.03, 4.4, 4.4, 0, HALF, 0);
    // pedestais com corda na entrada do VIP
    for (const z of [S.z0 - 0.25, S.z1 + 0.25]) {
      b.cylinder(m.chrome, 0.14, 0.14, 0.03, S.x1 + 0.3, 0, z, 14);
      b.cylinder(m.chrome, 0.028, 0.028, 0.95, S.x1 + 0.3, 0, z, 8);
    }
    this.#flush(b);
    this.#flush(leds);
    this.#flush(glass, { renderOrder: 2 });
  }

}

// ---------------------------------------------------------------------- colisão
const inBox = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

function pushOutOfBox(body, x0, z0, x1, z1, R) {
  const px = Math.max(x0, Math.min(x1, body.x)), pz = Math.max(z0, Math.min(z1, body.z));
  const dx = body.x - px, dz = body.z - pz, d = Math.hypot(dx, dz);
  if (d >= R) return;
  if (d > 1e-5) {
    body.x = px + dx / d * R;
    body.z = pz + dz / d * R;
    return;
  }
  // centro dentro da caixa: sai pelo lado mais próximo
  const left = body.x - x0, right = x1 - body.x, back = body.z - z0, front = z1 - body.z, min = Math.min(left, right, back, front);
  if (min === left) body.x = x0 - R;
  else if (min === right) body.x = x1 + R;
  else if (min === back) body.z = z0 - R;
  else body.z = z1 + R;
}

/** Paredes, móveis e limites do salão (o palco só barra quem está embaixo dele). R: raio de quem colide. */
export function collideInterior(body, R = BODY_R) {
  const y = body.y ?? 0;
  for (const w of INTERIOR_WALLS) pushOutOfBox(body, w[0], w[1], w[2], w[3], R);
  for (const s of INTERIOR_SOLIDS) if (s[4] === undefined || y < s[4]) pushOutOfBox(body, s[0], s[1], s[2], s[3], R);
  body.x = Math.max(-I.halfX + R, Math.min(I.halfX - R, body.x));
  body.z = Math.max(-I.halfZ + R, Math.min(I.halfZ - R, body.z));
}

/** Fração (0..1) do segmento (x, z) + t·(dx, dz) até entrar na caixa; 1 se não cruza. */
function segmentHit(x, z, dx, dz, x0, z0, x1, z1) {
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[x, dx, x0, x1], [z, dz, z0, z1]]) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return 1;
      continue;
    }
    let a = (lo - p) / d, c = (hi - p) / d;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a), t1 = Math.min(t1, c);
    if (t0 > t1) return 1;
  }
  return t0 > 0 ? t0 : 1;   // o olho já dentro de uma parede (não acontece): ignora
}

/** Estica o UV de uma caixa ao longo do eixo comprido (treliça repetida em vez de esticada). */
function uvStretch(geometry, repeat, along) {
  const uv = geometry.attributes.uv, n = geometry.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    // em cada face, o eixo u da face corre ao longo de x (faces ±y, ±z) ou de z (faces ±x)
    const faceU = nx > 0.5 ? 'z' : 'x', faceV = ny > 0.5 ? 'z' : 'y';
    if (faceU === along) uv.setX(i, uv.getX(i) * repeat);
    else if (faceV === along) uv.setY(i, uv.getY(i) * repeat);
  }
  return geometry;
}

// ---------------------------------------------------------------------- shader do telão de LED
const LED_VERTEX = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const LED_FRAGMENT = /* glsl */`
uniform float uTime;
uniform float uMode;
uniform float uOn;
uniform sampler2D uLogo;
varying vec2 vUv;
void main() {
  if (uOn < 0.5) {            // apagado: tela preta com reflexo fraco
    gl_FragColor = vec4(vec3(0.012, 0.012, 0.016) + 0.01 * vUv.y, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  vec2 res = uMode < 0.5 ? vec2(150.0, 56.0) : vec2(96.0, 22.0);
  vec2 cellUv = (floor(vUv * res) + 0.5) / res;
  vec2 f = fract(vUv * res);
  float pixel = smoothstep(0.0, 0.18, f.x) * smoothstep(1.0, 0.82, f.x) * smoothstep(0.0, 0.18, f.y) * smoothstep(1.0, 0.82, f.y);
  float bars = uMode < 0.5 ? 30.0 : 24.0;
  float bi = floor(cellUv.x * bars);
  float level = 0.18 + 0.62 * abs(sin(uTime * (1.4 + mod(bi, 5.0) * 0.33) + bi * 1.7)) * (0.65 + 0.35 * sin(uTime * 2.3 + bi * 0.6));
  float bar = step(cellUv.y, level) * step(0.12, fract(cellUv.x * bars));
  vec3 grad = mix(vec3(1.0, 0.12, 0.55), vec3(0.18, 0.5, 1.0), clamp(cellUv.y / max(level, 0.01), 0.0, 1.0));
  vec3 back = (0.5 + 0.5 * cos(uTime * 0.7 + cellUv.x * 5.0 + vec3(0.0, 2.1, 4.2))) * 0.06;
  vec3 color = back + bar * grad;
  if (uMode < 0.5) {
    vec2 logoUv = (cellUv - vec2(0.5, 0.56)) * vec2(1.6, 2.2) + 0.5;
    float inside = step(0.0, logoUv.x) * step(logoUv.x, 1.0) * step(0.0, logoUv.y) * step(logoUv.y, 1.0);
    float logo = texture2D(uLogo, logoUv).a * inside;
    float pulse = 0.55 + 0.45 * sin(uTime * 2.0);
    color = mix(color * 0.45, vec3(1.0, 0.22, 0.66) * (1.2 + pulse), logo);
  }
  gl_FragColor = vec4(color * pixel * 1.6, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
