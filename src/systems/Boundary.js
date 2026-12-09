import { $ } from '../utils/Helpers.js';

/**
 * Fim do mapa sem parede invisível: quem sai da área jogável (de carro ou a pé) é levado de volta
 * para trás, a um ponto por onde passou há pouco, virado para dentro, com um piscar de tela.
 * A área jogável é a do mapa (isOutside): floresta e bordas da cidade, o mar e a serra na praia,
 * a distância até a pista no circuito.
 */
const SAMPLE_EVERY = 0.3;     // s entre pontos guardados do caminho
const KEEP = 60;              // pontos guardados (~18 s)
const BACK = 20;              // m: volta pelo menos isso para trás
const JUMP = 80;              // m: salto maior que isso entre dois pontos = teleporte (guincho, túnel, "voltar à rua")

export class Boundary {
  constructor(game) {
    this.game = game;
    this.trail = [];
    this.timer = 0;
    this.cooldown = 0;
    this.key = '';
  }

  reset() {
    this.trail.length = 0;
  }

  update(dt) {
    const g = this.game, map = g.world.map;
    if (!map?.isOutside || g.traveling) return;
    const boat = !!g.boating?.active, inCar = g.player.inVehicle;
    const body = boat ? g.boating.state : inCar ? g.controller.state : g.player.body;
    const key = g.world.mapId + (boat ? ':barco' : inCar ? ':carro' : ':pe');
    const outside = boat ? (x, z) => map.coast.isOutsideBoat(x, z) : (x, z) => map.isOutside(x, z, !inCar);
    if (key !== this.key) this.key = key, this.reset();
    this.cooldown -= dt;
    const last = this.trail[this.trail.length - 1];
    if (last && Math.hypot(body.x - last.x, body.z - last.z) > JUMP) this.reset();
    if (outside(body.x, body.z)) {
      if (this.cooldown <= 0) this.#sendBack(map, body, inCar, boat, outside);
      return;
    }
    if ((this.timer -= dt) <= 0) {
      this.timer = SAMPLE_EVERY;
      this.trail.push({ x: body.x, z: body.z, y: body.y || 0 });
      if (this.trail.length > KEEP) this.trail.shift();
    }
  }

  #sendBack(map, body, inCar, boat, outside) {
    const g = this.game;
    let index = -1;
    for (let i = this.trail.length - 1; i >= 0; i--) {
      const p = this.trail[i];
      if (Math.hypot(p.x - body.x, p.z - body.z) >= BACK && !outside(p.x, p.z)) { index = i; break; }
    }
    if (index < 0) index = this.trail.findIndex(p => !outside(p.x, p.z));
    this.cooldown = 0.8;
    if (boat) {
      if (index >= 0) {
        const p = this.trail[index];
        body.h = Math.atan2(p.x - body.x, p.z - body.z), body.x = p.x, body.z = p.z;
        body.vx = body.vz = body.av = 0;
      } else {
        g.boating.boat.moor();
      }
      g.cameraController.heading = body.h;
    } else if (inCar) {
      const s = body, from = { x: s.x, z: s.z };
      if (index >= 0) {
        const p = this.trail[index];
        s.x = p.x, s.z = p.z, s.h = Math.atan2(p.x - from.x, p.z - from.z);   // de frente para dentro
      } else {
        map.spawn(s, true);                                                   // sem caminho guardado: rua mais perto
      }
      g.controller.resetMotion();
      g.cameraController.heading = s.h;
    } else {
      const p = index >= 0 ? this.trail[index] : g.controller.state;          // sem caminho: perto do carro
      const yaw = Math.atan2(p.x - body.x, p.z - body.z);
      body.x = p.x + (index >= 0 ? 0 : 2.5), body.z = p.z;
      body.vx = body.vz = body.vy = 0;
      body.y = map.surfaceHeight?.(body.x, body.z, body.y) ?? 0;
      g.player.firstPerson.yaw = yaw;
    }
    if (index >= 0) this.trail.length = index + 1;
    flash();
    g.hud.message(boat ? 'Fim do mapa: volte para a praia' : inCar ? 'Fim do mapa: ' + (map.returnHint || 'volte pela estrada') : 'Fim do mapa', 2.2);
  }
}

/** Piscar de tela (escurece e volta), para o salto não parecer um engasgo. */
function flash() {
  const el = $('fade');
  if (!el) return;
  el.classList.remove('on');
  void el.offsetWidth;          // reinicia a animação
  el.classList.add('on');
}
