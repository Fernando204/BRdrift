import { LANE } from '../../core/streaming/Errands.js';
import { PointLight, HemisphereLight, Vector3 } from 'three';
import { WorkshopMechanic } from './WorkshopMechanic.js';
import {
  WORKSHOP_LAYOUT as L, WORKSHOP_FLOOR_Y, GATE_POINT, LIFT_POINT, EXIT_POINT, CITY_FRAME,
} from './WorkshopLayout.js';
import { CameraMode } from '../../core/Camera.js';
import { addVehicleLight, removeVehicleLight } from '../../core/VehicleLights.js';
import { $ } from '../../utils/Helpers.js';
import { PerformanceShop } from '../../ui/PerformanceShop.js';
import { DEFAULT_NEON_COLOR, NEON_PALETTE } from '../../vehicles/Neon.js';
import { FairyLightsPicker } from '../../ui/FairyLightsPicker.js';
import { colorName, swatchOf } from '../../vehicles/Finishes.js';
import { renderPaintTypes } from '../../ui/PaintTypes.js';

const FADE_MS = 280;
const PREPARE_DISTANCE = 90;   // m: o carro que chega já vai sendo preparado para a câmera do serviço
const DRIVE_IN = 3.4;        // s do portão até o elevador
const LIFT_UP = 2.0, LIFT_DOWN = 1.6;
const DRIVE_OUT = 3.2;       // s de ré do elevador até o pátio
const REACH = 60;            // m: o Guru do Drift manda buscar o carro parado no pátio até esta distância
const ORBIT_SPEED = 0.12;    // rad/s: a câmera gira devagar em volta do carro no elevador

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const ease = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const _target = new Vector3(), _pos = new Vector3();

/**
 * Oficina física (Auto Mecânica Pirapora, na cidade, e Drift Garage, na Ilha do Drift): substitui a antiga tela
 * "Oficina" do menu. O mapa informa a oficina dele em `map.workshop` (referencial `frame`, elevador e piso).
 *
 * Com o carro devagar diante do portão aparece ENTRAR NA OFICINA. Ao entrar, a tela escurece por um
 * instante, o carro aparece no portão e entra sozinho até o elevador (o jogador continua ao volante),
 * o elevador sobe e abre a personalização: a mesma oficina de antes (pintura por peça ou inteira,
 * body-kit, rodas e suspensão, com preços, carrinho, Confirmar e Desfazer), agora aplicada ao próprio
 * carro em cima do elevador, com a câmera girando em volta dele. Sair fecha a interface, desce o
 * elevador e o carro sai de ré até o pátio; o que foi confirmado fica no carro (e na conta).
 *
 * Enquanto o carro está nas mãos da oficina a física dele fica parada (o movimento é feito aqui) e o
 * carro e o mecânico recebem três luzes próprias, só na camada do carro: o resto da cidade não muda.
 */
export class WorkshopManager {
  constructor(game) {
    this.game = game;
    this.site = null;
    this.phase = null;           // null | fade | in | up | service | down | out
    this.t = 0;
    this.mechanic = new WorkshopMechanic(game.scene);
    this.lights = null;
    this.angle = 0;
    this.camPos = new Vector3();
    this.camLook = new Vector3();
    this.panel = null;
    this.epoch = 0;
    this.performance = new PerformanceShop(game);   // aba Desempenho: turbo e nitro
    this.#bindPanel();
  }

  /** O carro está sob controle da oficina (entrando, no elevador ou saindo): sem física nem controles. */
  get active() { return this.phase !== null; }
  get inService() { return this.phase === 'service'; }
  /** Referencial da oficina deste mapa. */
  get frame() { return this.site?.frame ?? CITY_FRAME; }

  setMap(map) {
    this.reset();
    this.site = map?.workshop || null;
    this.mechanic.dispose();       // ele reaparece na oficina do mapa novo quando o jogador chega perto
  }

  // ------------------------------------------------------------------ botão e entrada
  /** Botão da interface: ENTRAR NA OFICINA (no carro, devagar, diante do portão) ou SAIR (no serviço). */
  availableAction() {
    const g = this.game;
    if (this.inService) return ['oficina-sair', 'Sair da oficina', 'Esc'];
    if (this.active || !this.site || !g.player.inVehicle || g.gym.active || g.club.active) return null;
    const ctrl = g.controller;
    if (!this.frame.atEntry(ctrl.state, ctrl.speedMs)) return null;
    return ['oficina-entrar', 'ENTRAR NA OFICINA', g.input.label('acao')];
  }

  /**
   * O carro pode ir para o elevador sem passar pelo portão (pedido do Guru do Drift)? Precisa estar parado no pátio
   * desta oficina, sem carreta e fora de uma garagem.
   * @returns { ok, text (por que não) }
   */
  reach() {
    const g = this.game, s = g.controller?.state;
    if (!this.site || !s || this.active) return { ok: false, text: '' };
    if (g.vehicle.isMotorcycle) return { ok: false, text: 'Moto só recebe pintura: volte com um carro para instalar as peças.' };
    if (g.garages.stored) return { ok: false, text: 'Seu carro está guardado na garagem: traga ele até a Drift Garage para instalar as peças.' };
    if (g.player.inPassengerSeat) return { ok: false, text: 'Você está de carona: venha com o seu carro para instalar as peças.' };
    if (g.trailer.coupled) return { ok: false, text: 'Desengate a carreta para o cavalo caber no elevador.' };
    const p = this.frame.worldPoint(0, -12), d = Math.hypot(s.x - p.x, s.z - p.z);
    if (d > REACH) return { ok: false, text: `Seu carro está a ${Math.round(d)} m: estacione na frente da ${this.frame.name} para instalar as peças.` };
    return { ok: g.controller.speedMs < 1, text: '' };
  }

  /** Entra na oficina: pelo portão ou, com `item` (chave da loja, ver PerformanceShop.goTo), direto do pátio e já na peça. */
  async enter({ item = null } = {}) {
    const g = this.game;
    if (this.active || !(item ? this.reach().ok : this.availableAction()?.[0])) return;
    this.item = item;
    const epoch = ++this.epoch;
    this.phase = 'fade';
    g.input.releaseAll();
    g.hud.setActions?.([]);
    await this.#fade(true);
    if (epoch !== this.epoch) return;
    if (!g.player.inVehicle) g.vehicleCustomization.close(), g.player.enter(g.vehicle, g.controller, false), g.player.firstPerson.setEnabled(false);
    this.cameraMode = g.cameraController.mode;
    g.cameraController.mode = CameraMode.CHASE;      // câmera de fora: o motorista aparece no carro
    // o carro aparece alinhado no portão; luzes do serviço e shaders compilados com a tela escura
    const s = g.controller.state, p = this.frame.worldPoint(GATE_POINT.u, GATE_POINT.v);
    g.vehicle.openings.reset();
    g.vehicle.suspensionOff = true;                  // no elevador a suspensão do mapa não vale
    this.#dismount(true);
    Object.assign(s, { x: p.x, z: p.z, h: this.frame.headingInto, vx: 0, vz: 0, vf: 0, r: 0, omega: null, steer: 0, pitch: 0, roll: 0, groundY: this.#siteY() + WORKSHOP_FLOOR_Y, brake: false, reverse: false });
    this.#addLights();
    this.#placeCamera(true);
    g.vehicle.update(0, g.controller);
    await this.#prewarm();
    if (epoch !== this.epoch) return;
    this.phase = 'in';
    this.t = 0;
    this.mechanic.setCar(true);
    g.hud.message(this.frame.name, 2.5);
    await this.#fade(false);
  }

  /** Sai do serviço: fecha a interface (o que não foi confirmado volta como estava), desce e sai de ré. */
  exit() {
    if (!this.inService) return;
    this.#closePanel();
    this.phase = 'down';
    this.t = 0;
    this.mechanic.setCar(false);
  }

  /** Fim de partida, troca de mapa ou carro: devolve tudo na hora. */
  reset() {
    this.epoch++;
    if (this.inService) this.#closePanel();
    if (this.active) this.#finish(false);
    this.phase = null;
    const el = $('fade');
    if (el) el.style.transition = el.style.opacity = '';
  }

  // ------------------------------------------------------------------ por quadro
  /** Mecânico (perto da oficina) e o carro durante a entrada e a saída. */
  update(dt) {
    const g = this.game;
    this.mechanic.update(dt, g.focus, this.site);
    if (!this.active) this.#prepareCar();
    if (!this.active || this.phase === 'fade') return;
    this.t += dt;
    const s = g.controller.state;
    if (this.phase === 'in') {
      const k = ease(this.t / DRIVE_IN);
      this.#moveCar(GATE_POINT, LIFT_POINT, k, (ease((this.t + dt) / DRIVE_IN) - k) / Math.max(dt, 1e-4));
      if (this.t >= DRIVE_IN) this.phase = 'up', this.t = 0, s.vf = 0, g.controller.stopEngine?.();
    } else if (this.phase === 'up') {
      this.#setLift(ease(this.t / LIFT_UP) * this.#rise);
      if (this.t >= LIFT_UP || !this.#rise) this.phase = 'service', this.#openPanel();
    } else if (this.phase === 'down') {
      this.#setLift((1 - ease(this.t / LIFT_DOWN)) * this.#rise);
      if (this.t >= LIFT_DOWN || !this.#rise) this.phase = 'out', this.t = 0;
    } else if (this.phase === 'out') {
      const k = ease(this.t / DRIVE_OUT);
      s.reverse = true;
      this.#moveCar(LIFT_POINT, EXIT_POINT, k, -(ease((this.t + dt) / DRIVE_OUT) - k) / Math.max(dt, 1e-4));
      if (this.t >= DRIVE_OUT) this.#finish(true);
    }
  }

  /** Câmera durante a oficina: entrada cinematográfica, órbita em volta do elevador e saída pelo portão. */
  updateCamera(camera, dt) {
    if (!this.active) return;
    this.#placeCamera(false, dt);
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
    camera.fov = innerHeight > innerWidth ? 72 : 50;
    // no serviço, com tela larga, o carro fica à direita do painel e acima da ficha
    if (this.inService && innerWidth >= innerHeight) camera.setViewOffset(innerWidth, innerHeight, -innerWidth * (innerWidth > 1180 ? 0.2 : 0.24), innerHeight * (innerWidth < 1000 ? 0.06 : 0.13), innerWidth, innerHeight);
    else if (this.inService && innerHeight > innerWidth) camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.24, innerWidth, innerHeight);   // em pé: painel embaixo
    else if (camera.view?.enabled) camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  // ------------------------------------------------------------------ carro e elevador
  /** Relevo: cota do terreno da oficina (o grupo dela fica lá; no mapa plano, 0). */
  #siteY() {
    return this.site?.root?.position.y || 0;
  }

  #moveCar(from, to, k, speed) {
    const s = this.game.controller.state, a = this.frame.worldPoint(from.u, from.v), b = this.frame.worldPoint(to.u, to.v);
    s.x = a.x + (b.x - a.x) * k;
    s.z = a.z + (b.z - a.z) * k;
    s.h = this.frame.headingInto;
    s.vf = speed * Math.hypot(b.x - a.x, b.z - a.z);   // só para as rodas girarem (vx/vz zerados: nada de drift)
    s.vx = s.vz = 0;
    s.groundY = this.#siteY() + WORKSHOP_FLOOR_Y + (this.site?.liftHeight || 0);
  }

  /** Moto não sobe no elevador: fica no descanso, no chão, sem o piloto na frente da pintura. */
  #dismount(on) {
    const g = this.game;
    if (!g.vehicle) return;
    if (g.vehicle.isMotorcycle) g.vehicle.parked = on;
    g.player.character.root.visible = !(on && g.vehicle.isMotorcycle);
  }

  get #rise() { return this.game.vehicle?.isMotorcycle ? 0 : L.lift.rise; }

  #setLift(h) {
    this.site?.setLift(h);
    this.game.controller.state.groundY = this.#siteY() + WORKSHOP_FLOOR_Y + h;
  }

  /** Terminou a saída: carro parado no pátio, controle de volta ao jogador. */
  #finish(normal) {
    const g = this.game, s = g.controller.state;
    this.#setLift(0);
    this.#dismount(false);
    this.#removeLights();
    s.reverse = false;
    g.controller.resetMotion();
    s.groundY = this.#siteY() + WORKSHOP_FLOOR_Y;
    if (!normal) {   // interrompido: põe o carro no pátio
      const p = this.frame.worldPoint(EXIT_POINT.u, EXIT_POINT.v);
      s.x = p.x, s.z = p.z, s.h = this.frame.headingInto;
    }
    this.phase = null;
    if (g.vehicle) g.vehicle.suspensionOff = false;
    this.mechanic.setCar(false);
    g.cameraController.mode = g.cameraModeAfter(this.cameraMode ?? CameraMode.CHASE);
    g.cameraController.reset(s.h);
    g.cameraController.camera.clearViewOffset();
    g.hud.show();
    g.updateHelp();
    if (normal) g.hud.message('Volte sempre! ' + g.input.label('partida') + ' dá partida', 3);
  }

  #placeCamera(snap, dt = 0) {
    const g = this.game, s = g.controller.state, cc = g.cameraController;
    const car = _target.set(s.x, (s.groundY || 0) + 0.75, s.z);
    let pos;
    if (this.phase === 'in' || this.phase === 'fade') {
      const p = this.frame.worldPoint(-6.4, -15.2);
      pos = _pos.set(p.x, this.#siteY() + 2.3, p.z);
    } else if (this.phase === 'down' || this.phase === 'out') {
      const p = this.frame.worldPoint(4.2, -4.2);
      pos = _pos.set(p.x, this.#siteY() + 2.2, p.z);
    } else {
      // órbita: gira devagar sozinha; arrastar (lookYaw/lookPitch da câmera do jogo) e a roda do mouse ajustam
      this.angle += dt * ORBIT_SPEED * (cc.dragging ? 0 : 1);
      const yaw = this.angle - cc.lookYaw, r = 5.4 * Math.min(Math.max(cc.zoom, 0.7), 1.25);
      const pitch = Math.min(Math.max(0.28 + cc.lookPitch, 0.05), 0.9);
      const c = this.frame.worldPoint(LIFT_POINT.u, LIFT_POINT.v);
      pos = _pos.set(c.x + Math.sin(yaw) * Math.cos(pitch) * r, car.y + 0.4 + Math.sin(pitch) * r, c.z + Math.cos(yaw) * Math.cos(pitch) * r);
      pos.y = Math.min(pos.y, this.#siteY() + L.building.height - 0.6);
    }
    const k = snap ? 1 : 1 - Math.exp(-dt * 3);
    this.camPos.lerp(pos, k);
    this.camLook.lerp(car, snap ? 1 : 1 - Math.exp(-dt * 6));
    if (snap) this.camPos.copy(pos), this.camLook.copy(car);
  }

  // ------------------------------------------------------------------ luzes do serviço (camada do carro)
  #addLights() {
    if (this.lights) return;
    const at = (u, v, y, light) => {
      const p = this.frame.worldPoint(u, v);
      light.position.set(p.x, this.#siteY() + y, p.z);
      addVehicleLight(light);
      return light;
    };
    this.lights = [
      at(-2.4, LIFT_POINT.v + 2.2, 3.8, new PointLight(0xf4f7ff, 34, 13, 1.5)),
      at(2.4, LIFT_POINT.v - 2.4, 3.8, new PointLight(0xf4f7ff, 30, 13, 1.5)),
      at(0, LIFT_POINT.v, 5.5, new HemisphereLight(0xe6edff, 0x2a2a2e, 0.85)),
    ];
  }

  #removeLights() {
    if (!this.lights) return;
    for (const l of this.lights) removeVehicleLight(l);
    this.lights = null;
  }

  /** Chegando de carro: a câmera do serviço mostra o carro inteiro de perto, com peças que na rua ficam fundidas. */
  #prepareCar() {
    const g = this.game, car = g.vehicle, s = g.controller?.state;
    if (!this.site || !car || !s || !g.player.inVehicle || this.prepared === car) return this.carReady;
    const p = this.frame.worldPoint(0, -12);
    if (!this.active && Math.hypot(s.x - p.x, s.z - p.z) > PREPARE_DISTANCE) return null;
    this.prepared = car;
    car.lod?.prepare();
    return this.carReady = g.world.prepareInStreet('carro na oficina', car.root, LANE.NOW);
  }

  /** O mecânico pode ainda não ter aparecido: vai à GPU com a tela escura, e um quadro inteiro da oficina é desenhado antes de clarear. */
  async #prewarm() {
    const g = this.game, root = this.mechanic.char?.root;
    const ready = [this.#prepareCar(), root?.parent && g.world.prepareInStreet('mecânico', root, LANE.NOW)];
    // fora de cena enquanto isso: o quadro (a tela está escura) esperaria cada shader que ainda falta
    const car = g.vehicle.root;
    car.visible = false;
    g.world.errands.boost();
    try { await Promise.all(ready); } finally { car.visible = true; }
    await Promise.race([new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), wait(250)]);
  }

  // ------------------------------------------------------------------ interface
  #bindPanel() {
    $('workshop-exit')?.addEventListener('click', () => this.exit());
    const neonPalette = $('workshop-neon-palette');
    for (const color of NEON_PALETTE) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.neon = color;
      button.title = color;
      button.setAttribute('aria-label', `Neon ${color}`);
      button.style.background = color;
      neonPalette?.appendChild(button);
    }
    $('workshop-colors')?.addEventListener('click', e => {
      const b = e.target.closest('button[data-color]');
      if (!b) return;
      this.game.setColor(+b.dataset.color);
      this.game.saveSettings();
      this.#renderOffline();
    });
    $('workshop-paint-type')?.addEventListener('click', e => {
      const b = e.target.closest('button[data-type]');
      if (!b) return;
      this.game.settings.paintType = b.dataset.type;
      this.game.setColor(this.game.settings.colorIndex);
      this.game.saveSettings();
      this.#renderOffline();
    });
    $('workshop-lowering')?.addEventListener('input', e => {
      this.game.setLowering(+e.target.value / 100);
      this.game.saveSettings();
      this.#renderOffline();
    });
    $('workshop-neon-enabled')?.addEventListener('change', e => {
      const carId = this.game.vehicleId, neon = this.game.settings.neon[carId] || { enabled: false, color: DEFAULT_NEON_COLOR };
      this.game.settings.neon[carId] = { ...neon, enabled: e.target.checked };
      this.game.vehicle?.setNeon(e.target.checked, neon.color);
      this.game.saveSettings();
      this.#renderOffline();
    });
    $('workshop-neon-palette')?.addEventListener('click', e => {
      const button = e.target.closest('button[data-neon]');
      if (!button) return;
      this.#setOfflineNeonColor(button.dataset.neon);
    });
    $('workshop-neon-color')?.addEventListener('input', e => this.#setOfflineNeonColor(e.target.value));
    this.fairy = new FairyLightsPicker($('workshop-fairy'), style => {
      const g = this.game;
      if (style) g.settings.fairyLights[g.vehicleId] = style;
      else delete g.settings.fairyLights[g.vehicleId];
      g.vehicle?.setFairyLights(style);
      g.saveSettings();
      this.#renderOffline();
    });
  }

  #openPanel() {
    const g = this.game, online = g.session.loggedIn && !!g.session.catalog;
    this.panel = $('workshop');
    $('workshop-online').hidden = !online;
    $('workshop-offline').hidden = online;
    $('workshop-title').textContent = this.frame.name;
    $('workshop-car').textContent = g.vehicles.config?.name || '';
    this.performance.open();
    const item = this.item;
    this.item = null;
    if (online) {
      g.iface.garage.open();
      $('workshop-coins').textContent = g.session.coins.toLocaleString('pt-BR');
      $('workshop-coins').hidden = false;
    } else {
      $('workshop-coins').hidden = true;
      this.#renderOffline();
    }
    this.coinsOff = g.session.onChange(p => { if (p) $('workshop-coins').textContent = p.coins.toLocaleString('pt-BR'); });
    g.hud.hide();
    this.panel.hidden = false;
    if (item) this.performance.goTo(item);
    g.cameraController.lookYaw = g.cameraController.lookPitch = 0;
    g.updateHelp();
  }

  #closePanel() {
    const g = this.game;
    if (g.session.loggedIn && g.session.catalog) g.iface.garage.reset();   // prévia não confirmada volta ao que foi pago
    this.coinsOff?.();
    this.coinsOff = null;
    if (this.panel) this.panel.hidden = true;
    g.hud.show();
    g.hud.setCarPanel(true);
  }

  /** Sem conta (modo offline): cor e rebaixamento de graça, como nas opções offline (nada vai para a conta). */
  #renderOffline() {
    const g = this.game, colors = g.vehicleColors, current = g.settings.colorIndex;
    $('workshop-colors').innerHTML = colors.map((c, i) =>
      `<button type="button" data-color="${i}" class="${i === current ? 'on' : ''}" style="background:${swatchOf(c)}" title="${colorName(c)}"></button>`).join('');
    renderPaintTypes($('workshop-paint-type'), g.settings.paintType, colors[current]);
    const pct = Math.round((g.settings.lowering[g.vehicleId] ?? 0) * 100);
    $('workshop-lowering').value = pct;
    $('workshop-lowering-value').value = g.loweringCm ? `−${g.loweringCm} cm` : 'Original';
    const neon = g.settings.neon[g.vehicleId] || { enabled: false, color: DEFAULT_NEON_COLOR };
    $('workshop-neon-enabled').checked = neon.enabled;
    $('workshop-neon-color').value = neon.color;
    this.fairy.render(g.settings.fairyLights[g.vehicleId] || null);
    for (const button of $('workshop-neon-palette').querySelectorAll('button[data-neon]')) {
      button.classList.toggle('on', button.dataset.neon.toLowerCase() === neon.color.toLowerCase());
    }
  }

  #setOfflineNeonColor(color) {
    if (!/^#[\da-f]{6}$/i.test(color)) return;
    const carId = this.game.vehicleId, neon = this.game.settings.neon[carId] || { enabled: false, color: DEFAULT_NEON_COLOR };
    this.game.settings.neon[carId] = { ...neon, color };
    this.game.vehicle?.setNeon(neon.enabled, color);
    this.game.saveSettings();
    this.#renderOffline();
  }

  /** Tela escura (true) ou clara (false), com transição suave (a mesma da boate). */
  async #fade(dark) {
    const el = $('fade');
    if (!el) return;
    el.style.transition = `opacity ${FADE_MS}ms ease`;
    el.style.opacity = dark ? '1' : '0';
    await wait(FADE_MS + 30);
    if (!dark) el.style.transition = el.style.opacity = '';
  }
}
