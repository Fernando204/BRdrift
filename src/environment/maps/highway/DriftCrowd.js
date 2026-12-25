import { BufferGeometry, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, DynamicDrawUsage, Color, DoubleSide } from 'three';
import { Character } from '../../../characters/Character.js';
import { Appearance } from '../../../characters/Appearance.js';
import { characterLibrary } from '../../../characters/CharacterLibrary.js';
import { angleDiff } from '../../../utils/MathUtils.js';
import { RENDER_LAYERS } from '../../../utils/Constants.js';
import { patchLit } from './DriftKit.js';
import { standCrowd, seeded, FLOOR_Y, TABLES, FOOD_TRUCKS, wrap } from './DriftLayout.js';

/**
 * Público da Ilha do Drift.
 *
 * - Arquibancadas (~1.400 pessoas) e rodinhas na praça: figuras de poucos polígonos em instâncias, com três níveis de
 *   detalhe (perto, médio e longe) e a animação toda no shader (respirar, mexer a cabeça para acompanhar o carro do
 *   jogador, bater palma, levantar os braços, filmar com o celular). Uma lista com quem está à vista é refeita poucas
 *   vezes por segundo; fora dela ninguém custa nada.
 * - Quem o jogador encontra de perto na praça (até 6): os personagens completos do jogo (Character), só com ele por perto.
 *
 * O público reage ao jogador: quanto mais longo o drift, mais gente comemora; uma batida faz todo mundo levantar a mão.
 */
const NEAR = 24, MID = 85, FAR = 420, NIGHT_FAR = 300;
const CAP = { near: 90, mid: 520, far: 1500 };

// ------------------------------------------------------------------ modelo
/** Partes: 0 pele, 1 camisa, 2 calça, 3 cabelo curto, 4 sapato, 5 cabelo comprido, 6 boné, 7 celular. Ossos: 0 corpo, 1 cabeça, 2 braço esq., 3 braço dir. */
class Figure {
  constructor() { this.p = [], this.a = [], this.i = []; }
  /** Tubo por anéis [x, y, z, rx, rz], com tampas. */
  loft(rings, seg, part, bone) {
    const i0 = this.p.length / 3, n = rings.length;
    for (const [x, y, z, rx, rz] of rings) for (let k = 0; k < seg; k++) { const t = (k + 0.5) / seg * Math.PI * 2; this.p.push(x + Math.sin(t) * rx, y, z + Math.cos(t) * rz), this.a.push(part, bone); }
    for (let r = 0; r < n - 1; r++) for (let k = 0; k < seg; k++) {
      const a = i0 + r * seg + k, b = i0 + r * seg + (k + 1) % seg;
      rings[r + 1][1] >= rings[r][1] ? this.i.push(a, b, a + seg, b, b + seg, a + seg) : this.i.push(a, a + seg, b, b, a + seg, b + seg);
    }
    for (const [r, up] of [[0, false], [n - 1, true]]) for (let k = 1; k < seg - 1; k++) { const a = i0 + r * seg, flip = (rings[n - 1][1] >= rings[0][1]) === up; flip ? this.i.push(a, a + k, a + k + 1) : this.i.push(a, a + k + 1, a + k); }
    return this;
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3)), g.setAttribute('aPart', new Float32BufferAttribute(this.a, 2));
    g.setIndex(this.i), g.computeVertexNormals();
    return g;
  }
}

/** Pessoa olhando para +z, com os pés em y = 0 (sentada: o assento a 0,45). lod: 0 perto, 1 médio, 2 longe. */
function person(seated, lod) {
  const F = new Figure(), S = [9, 6, 4][lod], L = [6, 4, 3][lod], hip = seated ? 0.5 : 0.92, sh = hip + 0.5, hd = sh + 0.235, z0 = seated ? -0.02 : 0;
  // tronco
  F.loft(lod < 2 ? [[0, hip - 0.06, z0, 0.15, 0.11], [0, hip + 0.1, z0, 0.165, 0.115], [0, sh - 0.12, z0, 0.19, 0.125], [0, sh + 0.02, z0, 0.15, 0.095], [0, sh + 0.075, z0, 0.06, 0.055]] : [[0, hip - 0.06, z0, 0.19, 0.13], [0, sh + 0.03, z0, 0.21, 0.13]], S, 1, 0);
  // cabeça, cabelo e boné
  if (lod < 2) {
    F.loft([[0, sh + 0.05, z0, 0.05, 0.05], [0, hd - 0.1, z0 + 0.012, 0.062, 0.07], [0, hd, z0 + 0.012, 0.082, 0.098], [0, hd + 0.09, z0, 0.068, 0.082], [0, hd + 0.125, z0, 0.02, 0.03]], S, 0, 1);
    F.loft([[0, hd - 0.035, z0 - 0.03, 0.086, 0.082], [0, hd + 0.05, z0 - 0.016, 0.093, 0.1], [0, hd + 0.115, z0 - 0.01, 0.07, 0.082], [0, hd + 0.145, z0 - 0.01, 0.02, 0.025]], S, 3, 1);
    F.loft([[0, hd - 0.2, z0 - 0.075, 0.1, 0.045], [0, hd - 0.02, z0 - 0.045, 0.1, 0.075], [0, hd + 0.08, z0 - 0.02, 0.096, 0.1], [0, hd + 0.15, z0 - 0.01, 0.03, 0.04]], S, 5, 1);
    F.loft([[0, hd + 0.045, z0 + 0.075, 0.085, 0.11], [0, hd + 0.062, z0 + 0.07, 0.085, 0.11]], S, 6, 1).loft([[0, hd + 0.04, z0, 0.1, 0.112], [0, hd + 0.12, z0 - 0.005, 0.088, 0.1], [0, hd + 0.155, z0 - 0.01, 0.03, 0.035]], S, 6, 1);
  } else F.loft([[0, hd - 0.13, z0, 0.075, 0.08], [0, hd + 0.05, z0, 0.095, 0.1]], S, 0, 1).loft([[0, hd + 0.02, z0 - 0.015, 0.1, 0.105], [0, hd + 0.15, z0 - 0.015, 0.07, 0.08]], S, 3, 1);
  // braços: manga, antebraço e mão (dobrados no colo; de pé, ao lado do corpo)
  for (const s of [-1, 1]) {
    const x = s * 0.215, b = s > 0 ? 2 : 3;
    if (lod < 2) {
      F.loft([[x * 0.93, sh, z0, 0.06, 0.06], [x * 1.08, sh - 0.14, z0 + (seated ? 0.02 : 0), 0.05, 0.05]], L, 1, b);
      F.loft(seated ? [[x * 1.08, sh - 0.12, z0 + 0.02, 0.04, 0.04], [x * 1.1, sh - 0.29, z0 + 0.06, 0.036, 0.04], [x * 0.75, sh - 0.33, z0 + 0.27, 0.03, 0.05], [x * 0.62, sh - 0.35, z0 + 0.36, 0.035, 0.045]]
        : [[x * 1.08, sh - 0.12, z0, 0.04, 0.04], [x * 1.13, sh - 0.3, z0 + 0.01, 0.035, 0.037], [x * 1.08, sh - 0.52, z0 + 0.06, 0.03, 0.032], [x * 1.05, sh - 0.62, z0 + 0.075, 0.03, 0.042]], L, 0, b);
    } else F.loft(seated ? [[x, sh, z0, 0.06, 0.06], [x, sh - 0.3, z0 + 0.12, 0.05, 0.07]] : [[x, sh, z0, 0.06, 0.06], [x * 1.05, sh - 0.55, z0 + 0.04, 0.045, 0.05]], L, 1, b);
  }
  if (lod < 2) F.loft([[-0.225, sh - 0.68, z0 + 0.085, 0.045, 0.012], [-0.225, sh - 0.55, z0 + 0.085, 0.045, 0.012]], 4, 7, 3);   // celular na mão direita (só em quem filma)
  // pernas e sapatos
  for (const s of [-1, 1]) {
    const x = s * 0.09;
    if (seated) {
      F.loft(lod < 2 ? [[x, 0.09, 0.42, 0.045, 0.05], [x, 0.4, 0.42, 0.06, 0.065], [x, 0.53, 0.4, 0.065, 0.06]] : [[x, 0.05, 0.42, 0.055, 0.055], [x, 0.53, 0.42, 0.065, 0.065]], L, 2, 0);
      F.loft([[x, 0.45, 0.2, 0.075, 0.24], [x, 0.585, 0.19, 0.06, 0.2]], lod < 2 ? S : 4, 2, 0);
      if (lod < 2) F.loft([[x, 0, 0.47, 0.048, 0.125], [x, 0.09, 0.44, 0.045, 0.09]], L, 4, 0);
    } else {
      F.loft(lod < 2 ? [[x, 0.08, 0, 0.05, 0.055], [x, 0.48, 0.015, 0.06, 0.065], [x * 0.95, 0.9, 0, 0.085, 0.1]] : [[x, 0.02, 0, 0.06, 0.07], [x, 0.9, 0, 0.09, 0.1]], L, 2, 0);
      if (lod < 2) F.loft([[x, 0, 0.045, 0.048, 0.13], [x, 0.09, 0.01, 0.045, 0.08]], L, 4, 0);
    }
  }
  const g = F.geometry();
  g.userData.shoulder = [sh - 0.02, z0], g.userData.neck = [sh + 0.05, z0];
  return g;
}

const SKIN = ['#f0c8a4', '#e0ac84', '#c98d63', '#a56b43', '#7c4a2c', '#5a3520'], HAIR = ['#17120f', '#2a1c14', '#4a2f1c', '#6b4526', '#a57b45', '#8d8d8d', '#1c1c22'];
const SHIRTS = ['#d8232a', '#ffc91f', '#1b4fa8', '#f1f1ee', '#17181c', '#2f8f4e', '#e8590c', '#7d3fa3', '#63a8d8', '#c9c4b5', '#8a1f3a', '#2c5f63', '#e58fb0', '#565d66'];
const PANTS = ['#26344e', '#1d2330', '#3b4a66', '#4a4336', '#2b2b2e', '#6d6a5f', '#8b7c5d', '#20304a'];
const DARK_CAP = ['#d8232a', '#14161b', '#1b4fa8', '#ffc91f', '#f1f1ee'];

/** Gente em pé na praça: rodinhas de conversa, filas dos food trucks e quem olha o mapa. { u, v, y, h, standing, seed } */
export function plazaCrowd() {
  const rand = seeded(8088), out = [], add = (u, v, h) => out.push({ u, v, y: FLOOR_Y, h: wrap(h), standing: true, seed: rand(), module: -1 });
  for (const t of FOOD_TRUCKS) for (let k = 0; k < 4; k++) add(t.u - 1.2 + (rand() - 0.5) * 0.4 + (k > 1 ? 0.5 : 0), t.v - 2.1 - k * 0.8, (rand() - 0.5) * 0.4);
  for (const [u, v, n] of [[20, 279, 3], [-14, 281, 4], [-22, 284, 3], [-50, 281, 4], [-70, 286.5, 3], [68, 285, 3], [84, 283.5, 4], [100, 280, 3], [-92, 283.5, 3], [-40, 299, 3], [30, 305, 4], [-66, 307, 3], [64, 306, 4], [110, 288, 3], [-29, 281, 2], [9.4, 304, 3], [-9.6, 306, 3]]) {
    const a0 = rand() * 6.28, r = 0.55 + n * 0.09;
    for (let k = 0; k < n; k++) { const a = a0 + k / n * Math.PI * 2 + (rand() - 0.5) * 0.4; add(u + Math.sin(a) * r, v + Math.cos(a) * r, a + Math.PI + (rand() - 0.5) * 0.5); }
  }
  return out;
}

export class DriftCrowd {
  /**
   * @param options outro lugar (as arenas): people (a lista), caps (figuras por nível de detalhe), far (m até onde aparecem),
   *   light (shader) => void no lugar da luz da Ilha e plaza: false (sem os personagens completos da praça)
   */
  constructor(cx, { people = [...standCrowd(), ...plazaCrowd()], caps = CAP, far = 0, light = null, plaza = true } = {}) {
    this.cx = cx;
    this.people = people, this.caps = caps, this.far = far, this.light = light, this.plaza = plaza;
    this.uniforms = { uTime: { value: 0 }, uCheer: { value: 0 }, uFocus: { value: { x: 0, y: 0 } } };
    this.cheer = 0, this.time = 0, this.stamp = -1;
    this.agents = [], this.active = false;
    this.#instances();
    this.#traits();
  }

  // ------------------------------------------------------------------ malhas
  #material(g) {
    const m = new MeshLambertMaterial({ color: 0xffffff, side: DoubleSide }), U = this.uniforms, [sy, sz] = g.userData.shoulder, [ny, nz] = g.userData.neck;
    m.onBeforeCompile = shader => {
      this.light ? this.light(shader) : patchLit(shader, 0.9, true);
      Object.assign(shader.uniforms, U);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
        attribute vec2 aPart; attribute vec3 aShirt, aPants, aSkin, aHair; attribute vec4 aLook;
        uniform float uTime, uCheer; uniform vec2 uFocus; varying vec3 vTint;
        vec2 rot2(vec2 p, float a) { float s = sin(a), c = cos(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
        float part = 0., bone = 0.; float headYaw = 0., armL = 0., armR = 0., clapIn = 0., bob = 0.;
        void crowdPose() {
          part = aPart.x, bone = aPart.y;
          float ph = aLook.x * 6.2831, wait = aLook.y;
          float on = clamp((uCheer * 1.25 - wait) * 5., 0., 1.);
          on = max(on, smoothstep(.985, .995, sin(uTime * (.11 + aLook.x * .05) + ph * 7.)));       // de vez em quando alguém se anima sozinho
          vec2 fwd = normalize(vec2(instanceMatrix[2][0], instanceMatrix[2][2])), to = uFocus - vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
          float dist = length(to); to /= max(dist, .01);
          float yaw = atan(to.x * fwd.y - to.y * fwd.x, dot(to, fwd));
          float idle = sin(uTime * .35 + ph) * .35 + sin(uTime * .13 + ph * 3.) * .3;
          float follow = abs(yaw) < 1.9 && dist < 330. && aLook.w > .12 ? 1. : 0.;
          headYaw = mix(idle, clamp(yaw, -1.05, 1.05) + idle * .12, follow);
          float beat = uTime * (6.5 + aLook.x * 1.6) + ph;
          if (aLook.w > .9) armR = -1.9 - .06 * sin(uTime * .9 + ph), armL = on * -.4;               // filmando com o celular
          else if (aLook.w > .52) armL = armR = on * (-1.15 + .05 * sin(beat)), clapIn = on * (.55 + .35 * sin(beat * 1.6));   // palmas
          else armL = on * (-2.65 + .28 * sin(beat)), armR = on * (-2.65 + .28 * sin(beat + (aLook.w < .3 ? 0. : 2.4)));       // braços para cima
          bob = on * .03 * abs(sin(beat)) + .006 * sin(uTime * 1.5 + ph);
        }`)
        .replace('#include <begin_vertex>', `crowdPose();
          vec3 transformed = position;
          vTint = part < .5 ? aSkin : part < 1.5 ? aShirt : part < 2.5 ? aPants : part < 3.5 ? aHair : part < 4.5 ? vec3(.05, .05, .06) : part < 5.5 ? aHair : part < 6.5 ? aPants.zxy + .25 * aShirt : vec3(.02, .025, .03);
          bool hide = (part > 4.5 && part < 5.5 && aLook.z < .62) || (part > 5.5 && part < 6.5 && (aLook.z > .3 || aLook.z < .06)) || (part > 6.5 && aLook.w <= .9) || (part > 2.5 && part < 3.5 && aLook.z < .06);
          if (hide) transformed = vec3(0., ${ny.toFixed(3)}, ${nz.toFixed(3)});
          else {
            if (bone > .5 && bone < 1.5) { transformed.xz -= vec2(0., ${nz.toFixed(3)}); transformed.xz = rot2(transformed.xz, -headYaw); transformed.xz += vec2(0., ${nz.toFixed(3)}); }
            else if (bone > 1.5) {
              float a = bone < 2.5 ? armL : armR; vec2 q = transformed.yz - vec2(${sy.toFixed(3)}, ${sz.toFixed(3)});
              transformed.yz = rot2(q, a) + vec2(${sy.toFixed(3)}, ${sz.toFixed(3)});
              float reach = clamp(length(q) * 2., 0., 1.);
              transformed.x -= sign(transformed.x) * clapIn * .2 * reach;
            }
            if (position.y > .55) { float tw = headYaw * .22; transformed.xz = rot2(transformed.xz, -tw); transformed.y += bob; }
          }`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTint;').replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vTint;');
    };
    m.customProgramCacheKey = () => `drift-crowd-${this.light ? 'arena-' : ''}${sy}-${sz}`;
    return m;
  }

  #instances() {
    this.sets = [];
    ['near', 'mid', 'far'].forEach((name, lod) => {
      for (const seated of [true, false]) {
        const g = person(seated, lod), cap = seated ? this.caps[name] : Math.ceil(this.caps[name] * (lod ? 0.35 : 0.8)), mesh = new InstancedMesh(g, this.#material(g), cap), data = {};
        for (const [k, n] of [['aShirt', 3], ['aPants', 3], ['aSkin', 3], ['aHair', 3], ['aLook', 4]]) { data[k] = new InstancedBufferAttribute(new Float32Array(cap * n), n), data[k].setUsage(DynamicDrawUsage), g.setAttribute(k, data[k]); }
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.count = 0, mesh.visible = false, mesh.boundingSphere = this.cx.bounds, mesh.castShadow = false, mesh.receiveShadow = lod < 2;
        this.cx.mid.add(mesh);
        this.sets.push({ lod, seated, mesh, cap, data, n: 0 });
      }
    });
  }

  /** Aparência fixa de cada pessoa (a mesma sempre), já no formato dos atributos. */
  #traits() {
    const c = new Color(), rgb = hex => { c.set(hex); return [c.r, c.g, c.b]; };
    const N = this.people.length;
    this.M = new Float32Array(N * 16), this.T = new Float32Array(N * 16);
    this.people.forEach((p, i) => {
      const r = seeded(Math.floor(p.seed * 4e9) + i), pick = L => L[Math.floor(r() * L.length)], look = r();
      const T = [...rgb(pick(SHIRTS)), ...rgb(look < 0.3 && r() < 0.4 ? pick(DARK_CAP) : pick(PANTS)), ...rgb(pick(SKIN)), ...rgb(pick(HAIR)), r(), 0.12 + r() * 0.95, look, r()];
      this.T.set(T, i * 16);
      const s = 0.93 + r() * 0.14, w = s * (0.92 + r() * 0.22), ch = Math.cos(p.h), sh = Math.sin(p.h);
      this.M.set([w * ch, 0, -w * sh, 0, 0, s, 0, 0, w * sh, 0, w * ch, 0, p.u, p.y - (p.standing ? 0 : 0.45 * s - 0.45), p.v, 1], i * 16);
    });
  }

  // ------------------------------------------------------------------ quem aparece
  #last = { u: 1e9, v: 1e9, du: 0, dv: 0, t: 0 };
  updateView(cam, camera, d) {
    const now = performance.now() / 1000, L = this.#last, e = camera.matrixWorld.elements, F = this.cx.frame;
    const fx = -e[8], fz = -e[10], fl = Math.hypot(fx, fz) || 1, du = (fx * F.c - fz * F.s) / fl, dv = (fx * F.s + fz * F.c) / fl;   // para onde a câmera olha, no complexo
    if (d > 640) { for (const s of this.sets) s.mesh.visible = false; L.u = 1e9; return; }
    const moved = Math.hypot(cam.u - L.u, cam.v - L.v), turned = du * L.du + dv * L.dv;
    if (moved < 0.4 && turned > 0.9998) return;
    if (now - L.t < 0.12 && moved < 6 && turned > 0.97) return;
    L.u = cam.u, L.v = cam.v, L.du = du, L.dv = dv, L.t = now;
    const cos = Math.cos(Math.min(1.45, Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect) + 0.3)), M = this.M, T = this.T, far = this.far || (this.cx.night ? NIGHT_FAR : FAR), y = camera.position.y;
    for (const s of this.sets) s.n = 0;
    for (let i = 0; i < this.people.length; i++) {
      const o = i * 16, dx = M[o + 12] - cam.u, dz = M[o + 14] - cam.v, dy = M[o + 13] - y, r = Math.hypot(dx, dz);
      if (r > far || (r > 6 && dx * du + dz * dv < r * cos)) continue;
      const q = Math.hypot(r, dy);
      let lod = q < NEAR ? 0 : q < MID ? 1 : 2, S = null;
      for (; lod < 3; lod++) { S = this.sets[lod * 2 + (this.people[i].standing ? 1 : 0)]; if (S.n < S.cap) break; S = null; }
      if (!S) continue;
      const k = S.n++, D = S.data, IM = S.mesh.instanceMatrix.array;
      for (let j = 0; j < 16; j++) IM[k * 16 + j] = M[o + j];
      for (let j = 0; j < 3; j++) D.aShirt.array[k * 3 + j] = T[o + j], D.aPants.array[k * 3 + j] = T[o + 3 + j], D.aSkin.array[k * 3 + j] = T[o + 6 + j], D.aHair.array[k * 3 + j] = T[o + 9 + j];
      for (let j = 0; j < 4; j++) D.aLook.array[k * 4 + j] = T[o + 12 + j];
    }
    for (const s of this.sets) {
      s.mesh.count = s.n, s.mesh.visible = s.n > 0;
      if (!s.n) continue;
      for (const a of [s.mesh.instanceMatrix, ...Object.values(s.data)]) a.clearUpdateRanges(), a.addUpdateRange(0, s.n * a.itemSize), a.needsUpdate = true;
    }
  }

  /** Quantas figuras estão sendo desenhadas (perto, médio, longe). */
  get shown() { return [0, 1, 2].map(l => this.sets.filter(s => s.lod === l).reduce((n, s) => n + s.mesh.count, 0)); }

  // ------------------------------------------------------------------ vida
  update(dt, game, focus) {
    const U = this.uniforms, F = this.cx.frame, p = F.local(focus.x, focus.z);
    this.time += dt;
    U.uTime.value = this.time % 3600;
    const k = Math.min(1, dt * 3);
    U.uFocus.value.x += (p.u - U.uFocus.value.x) * k, U.uFocus.value.y += (p.v - U.uFocus.value.y) * k;
    const d = game.drift, onTrack = this.cx.onTrack(p.u, p.v);
    const want = d?.active && onTrack ? Math.min(1, 0.3 + d.points / 9000 + (d.combo - 1) * 0.18) : 0;
    if (this.prev > 1500 && !d?.active && onTrack) this.burst = 1;        // acabou um drift bom: aplauso
    this.prev = d?.active ? d.points : 0;
    this.burst = Math.max(0, (this.burst || 0) - dt / 5);
    this.cheer += (Math.max(want, this.burst * 0.9) - this.cheer) * Math.min(1, dt * (want > this.cheer ? 1.6 : 0.7));
    U.uCheer.value = this.cheer;
    if (this.plaza) this.#characters(dt, game, focus);
  }

  // ------------------------------------------------------------------ personagens completos na praça
  #characters(dt, game, focus) {
    const c = this.cx.frame.world(48, 280), d = Math.hypot(focus.x - c.x, focus.z - c.z);
    if (!this.active && d < 70 && characterLibrary.ready) this.#spawn(game);
    else if (this.active && d > 120) return this.#clear();
    if (this.active) for (const a of this.agents) this.#step(a, dt);
  }

  /** Personagens na camada do carro: recebem a luz dos refletores (DriftComplex.carLight) à noite. */
  #person() {
    const c = new Character(Appearance.random());
    c.setLayer(RENDER_LAYERS.VEHICLE);
    return c;
  }

  #spawn(game) {
    this.active = true;
    const F = this.cx.frame, scene = game.scene, seat = (t, side) => {
      const T = TABLES[t], w = F.world(T.u + side * 0.78, T.v), h = F.heading(-side, 0), char = this.#person();
      char.sitAt(scene, w.x, FLOOR_Y + 0.47, w.z, h, side > 0 ? 'sitTalk' : 'sit', { rate: 0.9 + Math.random() * 0.2, start: Math.random() });
      this.agents.push({ char, kind: 'seated' });
    };
    seat(1, 1), seat(1, -1), seat(3, 1), seat(5, -1);
    for (const route of [[[24, 276.4], [40, 276.2], [62, 276.6], [82, 276.4], [62, 276.6], [40, 276.2]], [[-12, 276.4], [-34, 276.6], [-56, 277.5], [-34, 276.6]]]) {
      const w = F.world(...route[0]), char = this.#person();
      char.standIn(scene, w.x, w.z, 0, FLOOR_Y);
      this.agents.push({ char, kind: 'walk', route, i: 1, u: route[0][0], v: route[0][1], h: 0, wait: Math.random() * 3 });
    }
  }

  #step(a, dt) {
    if (a.kind !== 'walk') return;
    const F = this.cx.frame, put = speed => { const w = F.world(a.u, a.v); a.char.moveTo(w.x, w.z, a.h, speed, FLOOR_Y); };
    if (a.wait > 0) { if ((a.wait -= dt) <= 0) a.char.setPose(null); return put(0); }
    const [u, v] = a.route[a.i], du = u - a.u, dv = v - a.v, d = Math.hypot(du, dv);
    if (d < 0.2) { a.i = (a.i + 1) % a.route.length; if (Math.random() < 0.5) a.wait = 2 + Math.random() * 5, a.char.setPose('talk', { rate: 1 }); return; }
    const step = Math.min(d, 1.2 * dt);
    a.u += du / d * step, a.v += dv / d * step, a.h += angleDiff(F.heading(du, dv), a.h) * Math.min(1, dt * 6);
    put(1.2);
  }

  #clear() {
    for (const a of this.agents) a.char.dispose();
    this.agents.length = 0, this.active = false;
  }

  dispose() { this.#clear(); }
}
