import { CPU_CANVAS } from '../textures.js';
import { Mesh, Sprite, SpriteMaterial, CanvasTexture, SRGBColorSpace, Vector3, BoxGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, MeshStandardMaterial, DoubleSide } from 'three';
import { Character } from '../../characters/Character.js';
import { Appearance } from '../../characters/Appearance.js';
import { characterLibrary } from '../../characters/CharacterLibrary.js';
import { GuruPanel } from '../../ui/GuruPanel.js';
import { GURU_SPOT, WORKSHOP_FLOOR_Y } from '../workshop/DriftWorkshopLayout.js';

const SPAWN = 130, DESPAWN = 165;      // m do jogador: ele só existe perto da oficina da Ilha
const TALK_RANGE = 3.4;                // m: botão FALAR COM O GURU
const NOTICE = 9;                      // m: vira para quem chega e cumprimenta
const TAG_RANGE = 45;                  // m: nome em cima da cabeça
const TOP = 1.81 - 0.04;               // altura do boné na pose de referência
const LOOK = {
  body: 'male', skin: 0xc89470, hair: 'Hair_Buzzed', hairColor: 0x8a8a86, beard: true, shirt: 0x191a1e, pants: 0x26344d, shoes: 0x2b2b2e,
  longSleeves: false, shorts: false, scale: 0.98, walkStyle: 'normal',
};

/**
 * Guru do Drift: mecânico e piloto das antigas, em pé na frente da Drift Garage, na Ilha do Drift. Parado, observa o
 * pátio e de vez em quando mexe na pilha de pneus ao lado; acena para quem chega a pé e conversa enquanto a
 * avaliação está aberta (GuruPanel). O mapa informa a oficina em `map.workshop`; só a da Ilha tem o Guru (`guru: true`).
 */
export class DriftGuru {
  constructor(game) {
    this.game = game;
    this.site = null;
    this.npc = null;
    this.panel = new GuruPanel(game, this);
  }

  get open() { return this.panel.open; }

  setMap(map) {
    this.reset();
    const shop = map?.workshop?.guru ? map.workshop : null;
    this.map = map;
    // na Ilha, na frente da oficina dele; nas arenas, no lugar que o mapa diz (map.guruSpot)
    this.site = shop ? { floor: () => (shop.root?.position.y || 0) + WORKSHOP_FLOOR_Y, rest: shop.frame.heading(0, 1), stack: shop.frame.heading(1, 0) }
      : map?.guruSpot ? { floor: () => map.guruSpot.y, rest: map.guruSpot.rest, stack: map.guruSpot.stack } : null;
    this.spot = shop ? shop.frame.worldPoint(GURU_SPOT.u, GURU_SPOT.v) : map?.guruSpot;
  }

  reset() {
    this.panel.close();
    this.#remove();
  }

  get #floor() { return this.site?.floor() ?? 0; }

  /**
   * Botões do Guru: FALAR COM ELE (a pé, perto; ou de dentro do carro parado ao lado) e, no painel da praça da Ilha,
   * VER AS PISTAS. De dentro do carro eles não usam a tecla de ação, que continua sendo a de sair.
   */
  availableAction() {
    const g = this.game;
    if (this.open || !g.playing || g.trail.active || g.player.inPassengerSeat || g.aboard) return null;
    if (g.player.inVehicle) {
      const s = g.controller.state;
      if (Math.hypot(s.vx, s.vz) > 3) return null;
      if (this.npc && Math.hypot(s.x - this.spot.x, s.z - this.spot.z) < 9) return ['guru', 'FALAR COM O GURU DO DRIFT', ''];
      return this.map?.atTerminal?.(s.x, s.z) ? ['guru-pistas', 'VER PISTAS DE DRIFT', ''] : null;
    }
    if (this.map?.atTerminal?.(g.player.body.x, g.player.body.z)) return ['guru-pistas', 'VER PISTAS DE DRIFT', g.input.label('acao')];
    if (!this.npc) return null;
    const b = g.player.body;
    return Math.hypot(b.x - this.spot.x, b.z - this.spot.z) < TALK_RANGE ? ['guru', 'FALAR COM O GURU DO DRIFT', g.input.label('acao')] : null;
  }

  run(id) {
    if (this.availableAction()?.[0] !== id) return;
    if (this.game.vehicle?.isMotorcycle) return void this.game.hud.message('Guru do Drift: “Moto não faz drift comigo, não! Volta com um carro.”', 4);
    this.panel.show(id === 'guru-pistas' ? 'pistas' : 'trilha');
  }

  update(dt) {
    if (!this.site) return;
    const g = this.game, focus = g.focus, p = this.spot, d = Math.hypot(focus.x - p.x, focus.z - p.z);
    if (!this.npc) return void (d < SPAWN && characterLibrary.ready && this.#spawn());
    if (d > DESPAWN) return this.#remove();
    const s = this.npc, b = g.player.body, near = !g.player.inVehicle && Math.hypot(b.x - p.x, b.z - p.z) < NOTICE;
    if (near && !s.near) s.wave = 1.8;                         // cumprimenta quem acabou de chegar
    s.near = near;
    s.wave = Math.max(0, s.wave - dt);
    s.timer -= dt;
    if (near || this.open) s.busy = false, s.timer = 5;
    else if (s.timer <= 0) s.busy = !s.busy, s.timer = s.busy ? 4 + Math.random() * 3 : 7 + Math.random() * 8;
    const face = near ? Math.atan2(b.x - p.x, b.z - p.z) : s.busy ? s.stack : s.rest, turn = Math.atan2(Math.sin(face - s.heading), Math.cos(face - s.heading));
    s.heading += turn * Math.min(1, dt * 4);
    s.char.moveTo(p.x, p.z, s.heading, 0, this.#floor);
    const wave = s.wave > 0 && !this.open ? 'wave' : null, clip = this.open ? 'talk' : 'idle', pose = s.busy && Math.abs(turn) < 0.3 ? 'interact' : null;
    if (wave !== s.gesture) s.char.setGesture(s.gesture = wave);
    if (clip !== s.clip) s.char.setIdleClip(s.clip = clip);
    if (pose !== s.pose) s.char.setPose(s.pose = pose, { start: 0 });
    s.tag.visible = d < TAG_RANGE && !g.interfaceHidden && !this.open;
  }

  #spawn() {
    const char = new Character(Appearance.fromSeed('guru-do-drift', LOOK)), owned = [];
    const mat = (color, roughness = 0.75, metalness = 0) => { const m = new MeshStandardMaterial({ color, roughness, metalness }); owned.push(m); return m; };
    const mesh = (geometry, material) => { owned.push(geometry); return new Mesh(geometry, material); };
    // boné vermelho de copa redonda e aba preta curva
    const red = mat(0xc4161c), dark = mat(0x17181c), cap = mesh(new SphereGeometry(0.118, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), red);
    cap.scale.set(0.92, 0.8, 1.04);
    const visor = mesh(new CylinderGeometry(0.092, 0.092, 0.01, 20, 1, false, -Math.PI / 2, Math.PI), dark), button = mesh(new SphereGeometry(0.012, 8, 6), dark);
    visor.position.set(0, 0.008, 0.085), visor.rotation.x = 0.16, visor.scale.z = 1.15;
    button.position.y = 0.118;
    cap.add(visor, button);
    char.attach('Head', cap, new Vector3(0, TOP - 0.042, -0.005));
    // colete de box aberto na frente, com faixas claras
    const cloth = mat(0x8f1217, 0.85), stripe = mat(0xe8e6df, 0.7), gap = 1.15;
    cloth.side = stripe.side = DoubleSide;
    const vest = mesh(new CylinderGeometry(0.225, 0.2, 0.4, 28, 1, true, gap / 2, Math.PI * 2 - gap), cloth);
    for (const y of [-0.13, 0.02]) { const band = mesh(new CylinderGeometry(0.214 + y * 0.0625, 0.2125 + y * 0.0625, 0.03, 28, 1, true, gap / 2, Math.PI * 2 - gap), stripe); band.position.y = y; vest.add(band); }
    vest.scale.z = 0.68;
    char.attach('spine_02', vest, new Vector3(0, 1.17, 0.01));
    // fone de box pendurado no pescoço, flanela no bolso e a chave de boca na mão
    const band = mesh(new TorusGeometry(0.1, 0.014, 8, 20, Math.PI * 1.35), mat(0x202227, 0.5));
    band.rotation.set(Math.PI / 2, 0, Math.PI * 0.825 + Math.PI / 2);
    for (const side of [-1, 1]) { const cup = mesh(new SphereGeometry(0.038, 12, 8), red); cup.position.set(side * 0.055, 0.1, 0); cup.scale.set(1, 1, 0.75); band.add(cup); }
    char.attach('spine_03', band, new Vector3(0, 1.45, 0.02));
    const rag = mesh(new BoxGeometry(0.12, 0.2, 0.02), mat(0xd8a31a, 0.9));
    char.attach('pelvis', rag, new Vector3(-0.1, 0.92, -0.14));
    const steel = mat(0xb9bec6, 0.3, 0.8), wrench = mesh(new CylinderGeometry(0.009, 0.009, 0.2, 8), steel), jaw = mesh(new TorusGeometry(0.018, 0.007, 6, 12, Math.PI * 1.5), steel);
    jaw.position.y = 0.115;
    wrench.add(jaw);
    char.holdInHand('l', wrench);
    char.lookAtViewer = true;
    const tag = nameTag(owned), { rest, stack } = this.site;
    char.standIn(this.game.scene, this.spot.x, this.spot.z, rest, this.#floor);
    tag.position.set(this.spot.x, this.#floor + 2.16, this.spot.z);
    this.game.scene.add(tag);
    this.npc = { char, tag, owned, rest, stack, heading: rest, near: false, busy: false, timer: 4, wave: 0, gesture: null, clip: 'idle', pose: null };
  }

  #remove() {
    if (!this.npc) return;
    this.npc.char.dispose();
    this.npc.tag.removeFromParent();
    for (const o of this.npc.owned) o.dispose();
    this.npc = null;
  }
}

/** Nome em cima da cabeça. */
function nameTag(owned) {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d', CPU_CANVAS);
  canvas.width = 512, canvas.height = 112;
  c.fillStyle = 'rgba(11,15,23,.82)';
  c.beginPath();
  c.roundRect(4, 4, 504, 104, 26);
  c.fill();
  c.fillStyle = '#ff4d3a';
  c.fillRect(28, 32, 10, 48);
  c.fillStyle = '#fff';
  c.font = '700 54px "Segoe UI", system-ui, sans-serif';
  c.textBaseline = 'middle';
  c.fillText('Guru do Drift', 60, 58, 425);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const material = new SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false });
  owned.push(map, material);
  const tag = new Sprite(material);
  tag.scale.set(1.15, 0.25, 1);
  return tag;
}
