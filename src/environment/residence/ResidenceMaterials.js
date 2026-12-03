import {
  Scene, PMREMGenerator, MeshStandardMaterial, MeshBasicMaterial, PlaneGeometry, Mesh, Color, DoubleSide,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { canvasTexture, noise } from '../club/ClubGeometry.js';
import { mulberry32 } from '../club/ClubLayout.js';

/**
 * Materiais e texturas dos interiores da residência (escadaria e apartamento 4), criados uma vez e
 * compartilhados pelos dois cenários (contagem de referências: o último a sair libera tudo). Tudo é
 * desenhado em canvas: cerâmica bege dos pisos e degraus, pinturas branca e creme, madeira escura das
 * portas, madeira clara das portas internas, azulejos da cozinha e do banheiro, painel de madeira em
 * mosaico, vidro claro das janelas (a luz do dia) e o reflexo de ambiente (uma sala neutra).
 */
let shared = null, users = 0;

export function acquireResidenceMaterials(renderer) {
  users++;
  if (!shared) shared = build(renderer);
  return shared;
}

export function releaseResidenceMaterials() {
  if (--users > 0 || !shared) return;
  for (const m of Object.values(shared.m)) {
    for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
    m.dispose();
  }
  shared.environment.dispose();
  shared = null;
  users = 0;
}

function build(renderer) {
  const rand = mulberry32(404);
  const std = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.8, ...extra });
  const paint = base => canvasTexture(256, 256, (g, w, h) => noise(g, w, h, base, 5000, 0.025, 2));
  const ceramic = (n, tones, grout, size = 256) => canvasTexture(size, size, (g, w, h) => {
    const s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const [r, gg, b] = tones[Math.floor(rand() * tones.length)], k = rand() * 14 - 7;
      g.fillStyle = `rgb(${r + k | 0},${gg + k | 0},${b + k | 0})`;
      g.fillRect(i * s, j * s, s, s);
      for (let q = 0; q < 90; q++) {          // manchas do esmalte (cerâmica "marmorizada" barata)
        const c = rand() * 30 - 15;
        g.fillStyle = `rgba(${r - 40 + c | 0},${gg - 40 + c | 0},${b - 40 + c | 0},0.08)`;
        g.beginPath(), g.ellipse(i * s + rand() * s, j * s + rand() * s, 2 + rand() * 9, 1 + rand() * 5, rand() * 3, 0, 7), g.fill();
      }
    }
    g.strokeStyle = grout, g.lineWidth = Math.max(1.5, w / 160);
    for (let k = 0; k <= n; k++) g.beginPath(), g.moveTo(0, k * s), g.lineTo(w, k * s), g.moveTo(k * s, 0), g.lineTo(k * s, h), g.stroke();
  });
  const wood = (base, dark, grain = 90) => canvasTexture(256, 512, (g, w, h) => {
    g.fillStyle = base, g.fillRect(0, 0, w, h);
    for (let k = 0; k < grain; k++) {         // veios longos (portas de madeira envernizada)
      const x = rand() * w, amp = 4 + rand() * 18, f = 0.004 + rand() * 0.01;
      g.strokeStyle = `rgba(${dark},${0.08 + rand() * 0.22})`;
      g.lineWidth = 0.6 + rand() * 2.2;
      g.beginPath();
      for (let y = 0; y <= h; y += 8) {
        const xx = x + Math.sin(y * f + k) * amp;
        y ? g.lineTo(xx, y) : g.moveTo(xx, y);
      }
      g.stroke();
    }
    const shine = g.createLinearGradient(0, 0, w, 0);
    shine.addColorStop(0, 'rgba(255,255,255,0)'), shine.addColorStop(0.5, 'rgba(255,240,220,0.06)'), shine.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = shine, g.fillRect(0, 0, w, h);
  }, { wrap: false });
  const mosaic = canvasTexture(256, 256, (g, w, h) => {   // painel de madeira em mosaico (como no 1º andar)
    const s = w / 10, tones = ['#5a3a22', '#7a5233', '#a77b4f', '#c9a273', '#3f281a', '#8d6a49', '#e0c39a'];
    for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) {
      g.fillStyle = tones[Math.floor(rand() * tones.length)];
      g.fillRect(i * s + 1, j * s + 1, s - 2, s - 2);
      g.fillStyle = 'rgba(0,0,0,0.25)', g.fillRect(i * s + 1, j * s + s - 4, s - 2, 3);
    }
  }, { wrap: false });
  const wallTile = canvasTexture(256, 256, (g, w, h) => {  // azulejo branco 30 × 40 (cozinha, banheiro)
    noise(g, w, h, '#eeeeea', 3000, 0.03, 1);
    g.strokeStyle = '#c8c8c2', g.lineWidth = 2;
    for (let k = 0; k <= 3; k++) g.beginPath(), g.moveTo(k * w / 3, 0), g.lineTo(k * w / 3, h), g.stroke();
    for (let k = 0; k <= 2; k++) g.beginPath(), g.moveTo(0, k * h / 2), g.lineTo(w, k * h / 2), g.stroke();
  });
  const frosted = canvasTexture(64, 64, (g, w, h) => {      // vidro canelado/fosco (luz do dia)
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#f4f8ff'), grad.addColorStop(1, '#d6e2ee');
    g.fillStyle = grad, g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 1.5, h);
  });
  const floor = ceramic(4, [[214, 182, 146], [222, 190, 152], [206, 172, 138], [218, 176, 140]], '#cfc6b6');
  const environment = roomEnvironment(renderer);
  const m = {
    floor: std(0xffffff, { map: floor, roughness: 0.32, envMapIntensity: 0.6 }),
    step: std(0xffffff, { map: floor, roughness: 0.32, envMapIntensity: 0.6 }),
    white: std(0xffffff, { map: paint('#efede6'), roughness: 0.92 }),
    cream: std(0xffffff, { map: paint('#efdfbd'), roughness: 0.92 }),
    ceiling: std(0xf3f2ee, { roughness: 0.95 }),
    doorWood: std(0xffffff, { map: wood('#5c2417', '40,10,5'), roughness: 0.45 }),
    lightWood: std(0xffffff, { map: wood('#c49a6c', '90,55,25', 60), roughness: 0.55 }),
    frameWood: std(0x4a1c12, { roughness: 0.5 }),
    mosaic: std(0xffffff, { map: mosaic, roughness: 0.6 }),
    wallTile: std(0xffffff, { map: wallTile, roughness: 0.25, envMapIntensity: 0.8 }),
    steel: std(0xd9dcdf, { roughness: 0.22, metalness: 0.9 }),
    brass: std(0xc9a44a, { roughness: 0.3, metalness: 0.9 }),
    aluminium: std(0xd2d5d7, { roughness: 0.35, metalness: 0.7 }),
    frame: std(0xf2f1ec, { roughness: 0.5 }),
    daylight: new MeshBasicMaterial({ map: frosted, color: new Color(0xffffff) }),
    dark: std(0x1c1d1f, { roughness: 0.5 }),
    mat: std(0x5a4132, { roughness: 1 }),
    plant: std(0x2f6b2f, { roughness: 0.7, side: DoubleSide }),
    pot: std(0x8a4a2a, { roughness: 0.8 }),
  };
  return { m, environment, textures: { floor, wallTile } };
}

/** Reflexos: a sala neutra do Three.js (paredes claras, luz de teto), filtrada uma vez. */
function roomEnvironment(renderer) {
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const texture = pmrem.fromScene(room, 0.04).texture;
  room.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); });
  pmrem.dispose();
  return texture;
}

/**
 * Paisagem vista pelas janelas (um plano do lado de fora): céu, telhados e muros do bairro. De noite,
 * céu escuro com algumas janelas acesas. Os interiores trocam o material conforme o horário.
 */
export function windowViewMaterials() {
  const draw = night => canvasTexture(512, 256, (g, w, h) => {
    const rand = mulberry32(night ? 9 : 7);
    const sky = g.createLinearGradient(0, 0, 0, h);
    if (night) sky.addColorStop(0, '#0b1426'), sky.addColorStop(1, '#253650');
    else sky.addColorStop(0, '#7fb0e6'), sky.addColorStop(1, '#d8e8f5');
    g.fillStyle = sky, g.fillRect(0, 0, w, h);
    if (!night) {
      g.fillStyle = 'rgba(255,255,255,0.75)';
      for (let k = 0; k < 5; k++) { const x = rand() * w, y = rand() * h * 0.35; g.beginPath(), g.ellipse(x, y, 40 + rand() * 50, 10 + rand() * 8, 0, 0, 7), g.fill(); }
    }
    // casas do bairro: paredes coloridas, telhados de barro, uma árvore
    let x = -20;
    while (x < w) {
      const bw = 50 + rand() * 80, bh = 50 + rand() * 70, y = h - bh;
      const walls = night ? ['#2b2f38', '#33302c', '#2a3136'] : ['#e9e2d0', '#d7c9a8', '#9fc1d6', '#e8d3c6', '#c9d6b0'];
      g.fillStyle = walls[Math.floor(rand() * walls.length)], g.fillRect(x, y, bw, bh);
      g.fillStyle = night ? '#2a1b16' : '#b5532f';
      g.beginPath(), g.moveTo(x - 6, y), g.lineTo(x + bw / 2, y - 18 - rand() * 12), g.lineTo(x + bw + 6, y), g.fill();
      for (let k = 0; k < 2; k++) {
        const lit = night && rand() > 0.5;
        g.fillStyle = lit ? '#ffd58a' : night ? '#14171c' : '#5a6b78';
        g.fillRect(x + 10 + k * (bw / 2), y + 18, bw / 4, bh / 4);
      }
      x += bw + 4;
    }
    g.fillStyle = night ? '#101a10' : '#3f7a35';
    g.beginPath(), g.arc(w * 0.72, h * 0.62, 34, 0, 7), g.arc(w * 0.75, h * 0.55, 26, 0, 7), g.fill();
  }, { wrap: false });
  return {
    day: new MeshBasicMaterial({ map: draw(false) }),
    night: new MeshBasicMaterial({ map: draw(true) }),
  };
}

/** Plano da paisagem atrás de uma janela (virado para dentro: ry gira o plano em pé, que olha para +z). */
export function windowViewPlane(material, w, h, x, y, z, ry) {
  const mesh = new Mesh(new PlaneGeometry(w, h), material);
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  return mesh;
}

export { Scene };
