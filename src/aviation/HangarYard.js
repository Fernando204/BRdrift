import { CPU_CANVAS } from '../environment/textures.js';
import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three';
import { FRONT, HANGAR, PAVE_Y } from '../environment/airport/AirportLayout.js';
import { HangarPanel } from '../ui/HangarPanel.js';
import { AircraftView } from './AircraftView.js';

const OPEN_AT = 42;                             // m da porta em que ela abre para o dono (a pé, de carro ou de avião)
const SHOW_AT = 60, HIDE_AT = 85;               // m: aviões guardados carregados só com o dono por perto
const _p = new Vector3(), _q = new Quaternion(), UP = new Vector3(0, 1, 0);
const STILL = { engine: false, throttle: 0, gear: 1, flaps: 0, surfaces: { pitch: 0, roll: 0, yaw: 0 }, spin: [0, 0, 0], compress: [0.06, 0.06, 0.06], steer: 0 };

/** Sombra de contato do avião guardado (lá dentro o sol não chega): fuselagem, asa e cauda borradas, uma textura para todos. */
let contact = null;
function contactShadow(cfg) {
  if (!contact) {
    const S = 128, c = document.createElement('canvas'), x = c.getContext('2d', CPU_CANVAS);
    c.width = c.height = S;
    for (let k = 14; k > 0; k--) {                      // camadas concêntricas: mais escuro no meio
      const e = k / 14 * 9;
      x.fillStyle = 'rgba(10,12,14,0.055)';
      for (const [cx, cy, rx, ry] of [[64, 60, 3, 44], [64, 58, 48, 4], [64, 108, 16, 2]]) x.beginPath(), x.ellipse(cx, cy, rx + e, ry + e, 0, 0, 7), x.fill();
    }
    const g = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    contact = [g, new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })];
  }
  const m = new Mesh(...contact);
  m.scale.set(cfg.span * 1.2, 1, cfg.length * 1.2), m.position.y = 0.035, m.renderOrder = 2;
  return m;
}

/**
 * Hangares do aeroporto da cidade: a porta abre para o dono, a placa À VENDA nos que ele não tem, e os aviões guardados, em
 * cena só com o dono junto do hangar (parados, sem física). O resto é só cadastro.
 */
export class HangarYard {
  constructor(aviation) {
    this.aviation = aviation;
    this.game = aviation.game;
    this.panel = new HangarPanel(this.game, aviation);
    this.shown = new Map();                     // hangar → [{ id, view }]
    this.wanted = new Map();                    // hangar → versão pedida (descarta cargas que ficaram velhas)
    this.serial = 0;
  }

  get airport() { return this.aviation.airport; }

  setMap() {
    if (this.airport) this.airport.audio = this.game.audio;       // som da porta
    this.reset();
    this.onData();
  }

  reset() {
    this.panel.close();
    for (const id of [...this.shown.keys()]) this.#hide(id);
    this.wanted.clear();
  }

  /** Mudou o que a conta tem. */
  onData() {
    const A = this.airport;
    if (!A) return;
    for (const h of A.layout.hangars) {
      A.setForSale(h.id, !this.aviation.ownsHangar(h.id));
      if (this.wanted.has(h.id)) this.#show(h);
    }
  }

  // ------------------------------------------------------------------ por quadro
  update() {
    const A = this.airport, g = this.game;
    if (!A) return;
    const f = g.focus, p = A.layout.toLocal(f.x, f.z);
    for (const h of A.layout.hangars) {
      const mine = this.aviation.ownsHangar(h.id), du = Math.max(0, Math.abs(p.u - h.u) - HANGAR.w / 2);
      const dv = p.v > FRONT ? p.v - FRONT : p.v < FRONT - HANGAR.d ? FRONT - HANGAR.d - p.v : 0, d = Math.hypot(du, dv);
      A.setDoor(h.id, mine && d < OPEN_AT && p.v > FRONT - HANGAR.d - 1);
      const on = this.wanted.has(h.id);
      if (mine && !on && d < SHOW_AT) this.#show(h);
      else if (on && (!mine || d > HIDE_AT)) this.wanted.delete(h.id), this.#hide(h.id);
    }
  }

  async #show(h) {
    const v = this.aviation, serial = ++this.serial, A = this.airport, out = v.data?.aircraftOut;
    this.wanted.set(h.id, serial);
    const list = v.aircraftIn(h.id).filter(a => a.id !== out && a.id !== v.plane?.id), old = this.shown.get(h.id) || [];
    for (const s of old) if (!list.some(a => a.id === s.id && a.bay === s.bay)) this.#drop(s);
    const keep = old.filter(s => s.view);
    this.shown.set(h.id, keep);
    for (const a of list) {
      if (keep.some(s => s.id === a.id)) continue;
      let gltf;
      try { gltf = await v.library.acquire(a.model); } catch (err) { console.warn('Avião do hangar:', err); continue; }
      if (this.wanted.get(h.id) !== serial || this.airport !== A) { v.library.release(a.model); return; }
      const view = new AircraftView(gltf, a.model, { color: a.color }), spot = A.layout.hangarBay(h, a.bay);
      view.place(_p.set(spot.x, A.y + PAVE_Y, spot.z), _q.setFromAxisAngle(UP, spot.h));
      view.apply(STILL, 0.016);
      const shadow = contactShadow(view.config);
      shadow.position.add(view.root.position), shadow.quaternion.copy(view.root.quaternion);
      this.game.scene.add(view.root, shadow);
      keep.push({ id: a.id, bay: a.bay, model: a.model, view, shadow });
    }
  }

  #drop(s) {
    if (!s.view) return;
    s.view.dispose(), s.view = null;
    s.shadow.removeFromParent();
    this.aviation.library.release(s.model);
  }

  #hide(id) {
    for (const s of this.shown.get(id) || []) this.#drop(s);
    this.shown.delete(id);
  }

  forEachParked(fn) {
    for (const list of this.shown.values()) for (const s of list) if (s.view) fn(s.view.root.position, s.view.root.quaternion, s.view.config);
  }

  updateLod(camera) {
    for (const list of this.shown.values()) for (const s of list) s.view?.updateLod(camera);
  }

  // ------------------------------------------------------------------ uso
  /** Hangar junto do jogador a pé, para abrir a gestão. */
  get here() {
    const g = this.game, b = g.player.body;
    if (!this.airport || g.player.inVehicle || this.aviation.active) return null;
    return this.airport.layout.hangarAt(b.x, b.z);
  }

  action() {
    const h = this.here;
    if (!h) return null;
    const mine = this.aviation.ownsHangar(h.id);
    return ['aviao-hangar', mine ? `HANGAR ${h.number}` : `HANGAR ${h.number} · À VENDA`, this.game.input.label('acao')];
  }

  open() {
    const h = this.here;
    if (h) this.panel.show(h);
  }
}
