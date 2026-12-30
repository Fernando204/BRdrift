import {
  Group, Mesh, CylinderGeometry, SphereGeometry, ConeGeometry, MeshStandardMaterial, BufferGeometry,
  Float32BufferAttribute, Line, LineBasicMaterial, Vector3,
} from 'three';
import { $ } from '../utils/Helpers.js';
import { angleDiff } from '../utils/MathUtils.js';
import { CameraMode } from '../core/Camera.js';
import { rollFish, castSpot, fishPrice, kgText, createFight, stepFight } from './FishRules.js';

/**
 * Pesca, no barco da Enseada do Sol ou a pé, na margem de qualquer lago ou mar (areia, píer, ponte, cais), menos na
 * Rodovia do Mar, onde é proibido (o mapa dela não tem waterAt). Com o barco quase parado, ou parado perto da água,
 * aparece "Pescar": a vara lança a boia para o lado direito do barco ou para a água à frente; depois de alguns segundos o peixe morde (a boia afunda) e é preciso
 * fisgar na hora. Na briga, segure o botão para recolher a linha e solte quando o peixe correr (senão
 * a linha arrebenta). Puxado para fora da água, o peixe vai para a caixa térmica (online) — no treino solo
 * e offline ele é solto. Quanto mais longe da margem, maiores e mais raros os peixes; os lagos têm espécies próprias.
 *
 * Online quem sorteia o peixe e confere os tempos é o servidor (FishService): /cast ao lançar,
 * /hook ao fisgar e /land ao tirar da água.
 */
const MAX_SPEED = 1.2;      // m/s: barco quase parado para lançar
const REEL_SPEED = 2.4;     // m/s: andando mais rápido que isso, a linha é recolhida
const CAST_TIME = 0.9;      // s da boia voando
const BITE_WINDOW = 1.6;    // s para fisgar depois da mordida
const RESULT_TIME = 4;      // s mostrando o peixe pescado
const CAST_DIST = 7;        // m do barco até a boia (lado direito)
const LINE_POINTS = 16;
const WALK_AWAY = 1.2;      // m: a pé, afastou-se de onde lançou: a linha é recolhida
const SPOT_EVERY = 200;     // ms entre as procuras de água por perto
const FISH_COLORS = {
  sardinha: 0x9fb7c9, tainha: 0x8c9aa5, corvina: 0xb9a27a, robalo: 0xaab4b8, pescada: 0xd6b24c,
  anchova: 0x5f7f9a, garoupa: 0x8a5a3b, bonito: 0x3f5f8f, dourado: 0xd8c23a,
  lambari: 0xc9ced0, tilapia: 0x7f8a86, traira: 0x5c4d38, pacu: 0x6b6f74, tucunare: 0xc8a63a,
};

const _a = new Vector3(), _b = new Vector3();
// a vara a pé, no espaço do corpo (+z à frente, -x à direita), e onde as mãos a seguram
const ROD_BASE = new Vector3(-0.16, 0.98, 0.24), ROD_DIR = new Vector3(0.05, 0.62, 0.78).normalize();
const ROD_GRIPS = { right: ROD_BASE.clone().addScaledVector(ROD_DIR, 0.08), left: ROD_BASE.clone().addScaledVector(ROD_DIR, 0.34) };

export class Fishing {
  constructor(game) {
    this.game = game;
    this.state = 'idle';       // idle · casting · waiting · bite · fight · result
    this.token = 0;            // invalida respostas do servidor de um lance antigo
    this.touchHold = false;
    this.shown = null;
    const hold = on => e => { e.preventDefault(); this.touchHold = on; };
    const btn = $('pesca-puxar');
    btn.addEventListener('pointerdown', hold(true));
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, hold(false));
  }

  /** Pescando a pé agora (Espaço puxa a linha em vez de pular; ver Game e FirstPersonController). */
  get onShore() { return this.state !== 'idle' && !!this.shore; }

  /** Água ao alcance de quem está a pé, parado e à vontade: castSpot() ou null. */
  shoreSpot() {
    const g = this.game, p = g.player, map = g.world.map;
    if (!map?.waterAt || !g.playing || !p || p.inVehicle || p.inPassengerSeat || this.game.aboard || !p.body.grounded
      || g.gym?.active || g.club.active || g.residence.active || g.garages.active || g.workshop.active) return this.spot = null;
    const now = performance.now(), b = p.body;
    if (now - (this.spotAt || 0) < SPOT_EVERY) return this.spot;
    this.spotAt = now;
    const first = g.cameraController.mode === CameraMode.COCKPIT;   // em 1ª pessoa vale para onde se olha
    return this.spot = castSpot((x, z) => map.waterAt(x, z), b.x, b.z, first ? p.firstPerson.yaw : b.h);
  }

  get boating() { return this.game.boating; }
  get boat() { return this.boating.boat; }
  get session() { return this.game.session; }
  get species() { return this.session.catalog?.fish || []; }
  get boxSize() { return this.session.catalog?.fishBoxSize ?? 10; }
  get box() { return this.session.profile?.fishBox || []; }
  /** O peixe fica com o jogador (vale moedas) nas salas online e no táxi; no treino solo e offline, é solto. */
  get keeps() { return this.session.loggedIn && !!this.game.mode && this.game.mode !== 'solo' && !this.game.offlineAccount; }
  get active() { return this.state !== 'idle'; }
  spec(id) { return this.species.find(s => s.id === id); }

  /** Botão de ação (null: nenhum). A pé, o primeiro lance é na tecla de ação ('pescar-margem': Espaço ali é pular). */
  action() {
    if (!this.species.length) return null;
    const key = this.game.input.label('pesca');
    if (!this.boating.active && !this.onShore) return this.shoreSpot() ? ['pescar-margem', 'Pescar', this.game.input.label('acao')] : null;
    switch (this.state) {
      case 'idle': return this.boat.speed < MAX_SPEED ? ['pescar', 'Pescar', key] : null;
      case 'waiting': case 'casting': return ['pescar', 'Recolher a linha', key];
      case 'bite': return ['pescar', 'Fisgar!', key];
      case 'result': return ['pescar', 'Pescar de novo', key];
      default: return null;
    }
  }

  /** Tecla/botão de pesca: lança, recolhe, fisga ou lança de novo, conforme o momento. */
  press() {
    if (!this.boating.active && !this.onShore) return;
    if (this.state === 'idle' || this.state === 'result') this.#cast();
    else if (this.state === 'waiting' || this.state === 'casting') this.cancel('Linha recolhida');
    else if (this.state === 'bite') this.#hook();
  }

  /** Lança a linha a pé, da margem. */
  castFromShore() {
    this.spotAt = 0;
    if (this.state === 'idle' && this.shoreSpot()) this.#cast();
  }

  /** Recolhe tudo (saiu do barco, fim de partida, troca de mapa). */
  cancel(message) {
    this.token++;
    this.state = 'idle';
    this.fight = null;
    this.shore = null;
    this.#gear(false);
    this.#panel(null);
    if (message) this.game.hud.message(message, 2.2);
    this.game.updateHelp?.();
  }

  // ------------------------------------------------------------------ etapas
  async #cast() {
    const g = this.game, boat = this.boat, coast = g.world.map?.coast;
    const afloat = this.boating.active;
    if (afloat && (!boat || !coast || boat.speed >= MAX_SPEED)) return g.hud.message('Pare o barco para pescar', 2);
    if (!afloat) this.spotAt = 0;
    const spot = afloat ? null : this.shoreSpot();
    if (!afloat && !spot) return this.cancel('Chegue mais perto da água, de frente para ela');
    if (this.keeps && this.box.length >= this.boxSize)
      return g.hud.message(`Caixa térmica cheia (${this.box.length}/${this.boxSize}): venda na peixaria ou solte peixes`, 3.5);
    const b = g.player.body, fresh = !!spot?.fresh;
    this.shore = spot && { ...spot, px: b.x, pz: b.z };
    const token = ++this.token, distance = afloat ? Math.max(0, boat.state.z - coast.shoreZ(boat.state.x)) : spot.distance;
    this.state = 'casting';
    this.timer = CAST_TIME;
    this.wait = null;
    this.fish = null;
    this.fight = null;
    this.#gear(true);
    this.#panel('Lançando…', '');
    g.updateHelp?.();
    if (!this.keeps) {
      this.wait = 3 + Math.random() * 9;
      this.local = rollFish(this.species, distance, Math.random, fresh);
      return;
    }
    try {
      const r = await g.api.fishCast(distance, fresh);
      if (token === this.token) this.wait = r.waitMs / 1000;
    } catch (err) {
      if (token === this.token) this.cancel(err.message);
    }
  }

  async #hook() {
    const token = this.token;
    this.state = 'fight';
    this.fight = null;
    this.#panel('Fisgou!', 'Segure para puxar, solte quando o peixe correr');
    if (!this.keeps) return this.#startFight(this.local);
    try {
      const r = await this.game.api.fishHook();
      if (token === this.token) this.#startFight(r);
    } catch (err) {
      if (token === this.token) this.cancel(err.message);
    }
  }

  #startFight(fish) {
    const spec = this.spec(fish.species);
    if (!spec) return this.cancel('Peixe desconhecido');
    this.fish = { ...fish, spec };
    this.fight = createFight(spec, fish.weightKg);
  }

  async #land() {
    const g = this.game, fish = this.fish, token = this.token, price = fishPrice(fish.spec, fish.weightKg);
    const worth = `vale ${price} moeda${price === 1 ? '' : 's'} na peixaria`;
    this.state = 'result';
    this.timer = RESULT_TIME;
    this.fight = null;
    this.#showFish(fish);
    const title = `${fish.spec.name} · ${kgText(fish.weightKg)}`;
    if (!this.keeps) {
      this.#panel(title, `${worth[0].toUpperCase() + worth.slice(1)} · ${this.session.loggedIn && !this.game.offlineAccount ? 'treino solo' : 'sem internet'}: o peixe foi solto`);
      return;
    }
    this.#panel(title, 'Guardando na caixa térmica…');
    try {
      const r = await g.api.fishLand();
      this.session.set(r.profile);
      if (token === this.token) this.#panel(title, `Na caixa térmica (${this.box.length}/${this.boxSize}) · ${worth}`);
    } catch (err) {
      if (token === this.token) this.#panel(title, err.message);
    }
  }

  #lose(reason) {
    this.state = 'result';
    this.timer = 2.5;
    this.fight = null;
    this.#gear(false);
    this.#panel(reason === 'broke' ? 'A linha arrebentou!' : 'O peixe escapou', reason === 'broke' ? 'Solte o botão quando o peixe correr' : 'Segure para puxar a linha');
  }

  // ------------------------------------------------------------------ quadro
  update(dt) {
    this.game.player.firstPerson.noJump = this.onShore;          // Espaço fisga e puxa a linha
    this.game.player.character.rodGrips = this.onShore && this.gearParts?.rod.visible ? ROD_GRIPS : null;
    if (this.state === 'idle') return;
    if (this.shore) {
      const p = this.game.player, b = p.body;
      if (p.inVehicle || p.inPassengerSeat || this.game.aboard || !this.game.world.map?.waterAt) return this.cancel();
      if (Math.hypot(b.x - this.shore.px, b.z - this.shore.pz) > WALK_AWAY) return this.cancel(this.state === 'result' ? '' : 'Você andou: linha recolhida');
      if (b.speed < 0.2) b.h += angleDiff(this.shore.h, b.h) * Math.min(1, dt * 8);      // de frente para a boia
    } else {
      const boat = this.boat;
      if (!this.boating.active || !boat) return this.cancel();
      if (this.state !== 'result' && boat.speed > REEL_SPEED) return this.cancel('O barco andou: linha recolhida');
    }
    const t = performance.now() / 1000;
    switch (this.state) {
      case 'casting':
        if ((this.timer -= dt) <= 0 && this.wait !== null) this.state = 'waiting', this.#panel('Esperando o peixe…', `${this.game.input.label('pesca')} recolhe a linha`);
        break;
      case 'waiting':
        if ((this.wait -= dt) <= 0) {
          this.state = 'bite';
          this.timer = BITE_WINDOW;
          this.#panel('Mordeu! Fisgue!', `Aperte ${this.game.input.label('pesca')} agora`);
          this.game.hud.message('Mordeu!', 1.2);
        }
        break;
      case 'bite':
        if ((this.timer -= dt) <= 0) {
          this.state = 'result';
          this.timer = 2.5;
          this.#gear(false);
          this.#panel('O peixe comeu a isca e fugiu', 'Fisgue assim que a boia afundar');
        }
        break;
      case 'fight':
        if (this.fight) {
          const hold = this.game.input.isDown('pesca') || this.touchHold;
          const result = stepFight(this.fight, dt, hold);
          if (result === 'landed') this.#land();
          else if (result) this.#lose(result);
        }
        break;
      case 'result':
        if ((this.timer -= dt) <= 0) {
          this.state = 'idle';
          this.shore = null;
          this.#gear(false);
          this.#panel(null);
          this.game.updateHelp?.();
        }
        break;
    }
    this.#drawGear(t);
    this.#drawBars();
  }

  // ------------------------------------------------------------------ vara, linha, boia e peixe
  #gear(on) {
    if (on) this.#buildGear();
    if (!this.gearParts) return;
    this.gearParts.rod.visible = on || this.state === 'result';
    this.gearParts.line.visible = this.gearParts.bobber.visible = on;
    this.gearParts.fish.visible = false;
  }

  #buildGear() {
    const boat = this.shore ? null : this.boat;
    if (this.gearParts && this.gearParts.boat === boat) return;
    this.#disposeGear();
    const rodMat = new MeshStandardMaterial({ color: 0x1d2a36, roughness: 0.4, metalness: 0.3 });
    // no barco, num suporte na borda direita, ao lado do leme, inclinada para fora; a pé, nas mãos, apontada para a frente
    // (coordenadas do corpo: +z é a frente, -x a direita)
    const k = boat?.kind, base = boat ? new Vector3(k.helm[0] - 0.55, k.helm[1] + 0.95, k.helm[2] + 0.25) : ROD_BASE.clone();
    const dir = (boat ? new Vector3(-0.78, 0.6, 0.18) : ROD_DIR.clone()).normalize(), length = 2.5;
    const holder = boat ? boat.model : new Group();
    const rod = new Group();
    const pole = new Mesh(new CylinderGeometry(0.008, 0.022, length, 8), rodMat);
    pole.position.y = length / 2;
    const reel = new Mesh(new CylinderGeometry(0.05, 0.05, 0.05, 12), new MeshStandardMaterial({ color: 0xb8bec4, metalness: 0.7, roughness: 0.3 }));
    reel.rotation.z = Math.PI / 2;
    reel.position.set(0.05, 0.35, 0);
    rod.add(pole, reel);
    rod.position.copy(base);
    rod.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir);
    holder.add(rod);
    const tip = base.clone().addScaledVector(dir, length);
    const line = new Line(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(new Float32Array(LINE_POINTS * 3), 3)),
      new LineBasicMaterial({ color: 0xe8edf0, transparent: true, opacity: 0.75 }));
    line.frustumCulled = false;
    const bobber = new Group();
    const top = new Mesh(new SphereGeometry(0.09, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new MeshStandardMaterial({ color: 0xe02a20, roughness: 0.5 }));
    const bottom = new Mesh(new SphereGeometry(0.09, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.5 }));
    bobber.add(top, bottom);
    const fish = new Group();
    const fishMat = new MeshStandardMaterial({ color: 0xaab4b8, roughness: 0.35, metalness: 0.25 });
    const body = new Mesh(new SphereGeometry(0.5, 14, 10), fishMat);
    body.scale.set(0.28, 0.5, 1);                 // corpo achatado, na vertical (pendurado pela boca)
    body.rotation.x = Math.PI / 2;
    const tail = new Mesh(new ConeGeometry(0.22, 0.3, 4), fishMat);
    tail.scale.set(0.25, 1, 1);
    tail.position.y = -0.62;
    fish.add(body, tail);
    fish.visible = false;
    const scene = this.game.scene;
    scene.add(line, bobber, fish);
    if (!boat) scene.add(holder);
    this.gearParts = { boat, holder, rod, tip, line, bobber, fish, fishMat, scene };
  }

  #disposeGear() {
    const p = this.gearParts;
    if (!p) return;
    p.rod.removeFromParent();
    if (!p.boat) p.holder.removeFromParent();
    for (const o of [p.line, p.bobber, p.fish]) o.removeFromParent();
    for (const root of [p.rod, p.line, p.bobber, p.fish]) root.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
    this.gearParts = null;
  }

  /** Mapa trocado / fim de partida: tira tudo da cena. */
  reset() {
    this.cancel();
    this.#disposeGear();
  }

  #drawGear(t) {
    const p = this.gearParts, shore = this.shore;
    if (!p || !shore === !p.boat) return;
    const near = this.fight ? 1 - this.fight.progress / 100 * 0.8 : 1;    // mais perto conforme o peixe vem
    const running = this.fight && this.fight.run > 0, sway = running ? Math.sin(t * 9) * 0.6 : 0;
    let bx, bz, by, heading;
    if (shore) {
      const b = this.game.player.body;
      p.holder.position.set(b.x, b.y, b.z), p.holder.rotation.y = heading = shore.h;
      const reach = Math.hypot(shore.x - shore.px, shore.z - shore.pz), d = Math.max(reach * near, Math.min(reach, 2.4));
      bx = shore.px + Math.sin(heading) * d + Math.cos(heading) * sway, bz = shore.pz + Math.cos(heading) * d - Math.sin(heading) * sway;
      by = Math.max(shore.fresh ? shore.y : this.game.world.map?.waterAt?.(bx, bz)?.y ?? shore.y, near < 1 ? this.game.world.map.surfaceHeight(bx, bz, shore.y) : -Infinity) + 0.03;
    } else {
      // boia ao lado direito do barco, boiando nas ondas
      const s = this.boat.state, sea = this.game.world.map?.coast?.sea, side = CAST_DIST * near + sway;
      heading = s.h;
      const rx = -Math.cos(s.h), rz = Math.sin(s.h), fx = Math.sin(s.h), fz = Math.cos(s.h);
      bx = s.x + rx * side - fx * 0.6, bz = s.z + rz * side - fz * 0.6;
      by = (sea?.heightAt(bx, bz, t) ?? 0) + 0.03;
    }
    p.holder.updateMatrixWorld();
    const tip = _a.copy(p.tip).applyMatrix4(p.holder.matrixWorld);
    if (this.state === 'bite') by -= 0.12 + 0.08 * Math.sin(t * 20);
    else if (this.state === 'fight') by -= 0.08 + (running ? 0.1 * Math.abs(Math.sin(t * 14)) : 0);
    else if (this.state === 'waiting') by += Math.sin(t * 2.3) * 0.015;
    if (this.state === 'casting') {                     // voando da ponta da vara até a água
      const k = 1 - Math.max(this.timer, 0) / CAST_TIME;
      bx = tip.x + (bx - tip.x) * k, bz = tip.z + (bz - tip.z) * k;
      by = tip.y + (by - tip.y) * k + Math.sin(k * Math.PI) * 1.5;
    }
    p.bobber.position.set(bx, by, bz);
    // linha: da ponta da vara até a boia, com barriga (frouxa esperando, esticada brigando)
    const sag = this.state === 'fight' ? 0.05 + (1 - (this.fight?.tension ?? 0.5)) * 0.25 : this.state === 'casting' ? 0 : 0.45;
    const pos = p.line.geometry.attributes.position;
    for (let i = 0; i < LINE_POINTS; i++) {
      const k = i / (LINE_POINTS - 1);
      _b.copy(tip).lerp(p.bobber.position, k);
      _b.y -= sag * 4 * k * (1 - k);
      pos.setXYZ(i, _b.x, _b.y, _b.z);
    }
    pos.needsUpdate = true;
    if (p.fish.visible) {                               // peixe pescado, pendurado na ponta da vara
      p.fish.position.set(tip.x, tip.y - 0.25 - p.fish.scale.y * 0.5, tip.z);
      p.fish.rotation.set(0, heading + Math.sin(t * 3) * 0.4, Math.sin(t * 7) * 0.12);
    }
  }

  #showFish(fish) {
    const p = this.gearParts;
    if (!p) return;
    p.line.visible = p.bobber.visible = false;
    p.rod.visible = true;
    const size = 0.22 + 0.16 * Math.cbrt(fish.weightKg);   // ~25 cm (sardinha) a ~70 cm (garoupa grande)
    p.fish.scale.setScalar(size);
    p.fishMat.color.setHex(FISH_COLORS[fish.species] ?? 0xaab4b8);
    p.fish.visible = true;
  }

  // ------------------------------------------------------------------ painel
  #panel(title, sub = '') {
    const key = title === null ? null : title + '|' + sub;
    if (key === this.shown) return;
    this.shown = key;
    $('pesca').hidden = key === null;
    if (key === null) return;
    $('pesca-title').textContent = title;
    $('pesca-sub').textContent = sub;
  }

  #drawBars() {
    const f = this.fight, show = this.state === 'fight';
    if (show !== this.barsShown) this.barsShown = show, $('pesca-bars').hidden = !show;
    if (!show) return;
    const tension = f ? f.tension : 0, progress = f ? f.progress : 25;
    $('pesca-tension').style.width = (tension * 100).toFixed(1) + '%';
    $('pesca-tension').className = tension > 0.8 ? 'alto' : tension > 0.55 ? 'medio' : '';
    $('pesca-progress').style.width = progress.toFixed(1) + '%';
    const running = f && f.run > 0;
    if (running !== this.runShown) {
      this.runShown = running;
      $('pesca-sub').textContent = running ? 'O peixe está correndo: solte!' : 'Segure para puxar, solte quando o peixe correr';
      $('pesca').classList.toggle('correndo', !!running);
    }
  }
}
