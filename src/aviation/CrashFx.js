import { AdditiveBlending, CanvasTexture, NormalBlending, Sprite, SpriteMaterial, Vector3 } from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';

let puff = null;
function puffTexture() {
  if (puff) return puff;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  r.addColorStop(0, 'rgba(255,255,255,1)'), r.addColorStop(0.45, 'rgba(255,255,255,.55)'), r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r, g.fillRect(0, 0, 64, 64);
  return puff = new CanvasTexture(c);
}

/** Queda de avião: fogo e fumaça (em terra) ou uma coluna de água. As partículas só existem enquanto a queda dura. */
export class CrashFx {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
  }

  burst(at, water, scale = 1) {
    this.clear();
    const make = (color, blending, life, size, grow, speed, up, delay = 0) => {
      const s = new Sprite(new SpriteMaterial({ map: puffTexture(), color, blending, transparent: true, depthWrite: false, opacity: 0 }));
      const a = Math.random() * 6.283, v = new Vector3(Math.sin(a) * speed * Math.random(), up * (0.5 + Math.random()), Math.cos(a) * speed * Math.random());
      s.position.copy(at), s.layers.set(RENDER_LAYERS.VEHICLE), s.renderOrder = 6;
      s.material.rotation = Math.random() * 6.283;
      this.scene.add(s);
      this.items.push({ s, v, life: life * (0.7 + Math.random() * 0.6), t: -delay, size: size * scale, grow: grow * scale, top: blending === AdditiveBlending ? 0.38 : 0.6 });
    };
    if (water) {
      for (let i = 0; i < 22; i++) make(0xe6f4f8, NormalBlending, 1.6, 2.2, 5, 7, 13);
      return;
    }
    for (let i = 0; i < 12; i++) make(i % 3 ? 0xff8a1f : 0xffd24a, AdditiveBlending, 0.9, 3, 7, 9, 6);
    for (let i = 0; i < 18; i++) make(i % 2 ? 0x2a2826 : 0x4a4642, NormalBlending, 2.6, 3, 7, 4, 6, i * 0.05);
  }

  update(dt) {
    if (!this.items.length) return;
    this.items = this.items.filter(p => {
      p.t += dt;
      const k = Math.max(0, p.t / p.life);
      if (k >= 1) { p.s.removeFromParent(), p.s.material.dispose(); return false; }
      if (p.t > 0) p.s.position.addScaledVector(p.v, dt), p.v.multiplyScalar(Math.exp(-dt * 1.2));
      p.s.scale.setScalar(p.size + p.grow * k);
      p.s.material.opacity = p.t > 0 ? p.top * Math.min(1, k * 10) * (1 - k) : 0;
      return true;
    });
  }

  clear() {
    for (const p of this.items) p.s.removeFromParent(), p.s.material.dispose();
    this.items.length = 0;
  }
}
