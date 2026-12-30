import { Group, MeshStandardMaterial, MeshBasicMaterial, DoubleSide } from 'three';
import { MeshBatcher, canvasTexture } from '../club/ClubGeometry.js';
import { ROAD_Y } from '../maps/city/Curbs.js';
import { RACES } from '../../systems/race/races.data.js';
import { RaceTrack, TRACK } from '../../systems/race/RaceTrack.js';

const ARCH_H = 6.2;          // altura dos pilares do pórtico
const SIDE = 0.9;            // pilares a 0,9 m da borda do asfalto (na calçada)
const STATE_COLORS = { idle: 0xffb020, lobby: 0x2bd96b, run: 0xff3030 };

/**
 * Largadas das corridas de rua (um "extra" do CityMap): em cada percurso do mapa, pórtico sobre a rua com a faixa
 * LARGADA e o nome da corrida, linha quadriculada no asfalto, as 6 vagas do grid pintadas atrás dela e uma barra de
 * luz que diz o estado (âmbar: livre; verde: corrida aberta esperando pilotos; vermelho: correndo). No minimapa e no
 * mapa do GPS, bandeira quadriculada. Os percursos (RaceTrack) ficam aqui para o RaceSystem usar.
 */
export class RaceStarts {
  constructor(map) {
    this.map = map;
    this.list = RACES.filter(r => r.map === map.id).map(def => {
      const track = new RaceTrack(def), p = track.sample(0);
      return { def, track, x: p.x, z: p.z, y: p.y, h: p.h, w: p.w, state: 'idle', light: null, indoor: !!def.indoor };
    });
  }

  /** Percurso e pórtico de uma corrida pelo id. */
  get(id) {
    return this.list.find(r => r.def.id === id) || null;
  }

  // ------------------------------------------------------------------ ganchos do CityMap
  /** Construções e árvores geradas não nascem em cima dos pilares. */
  blocks(x, z, r) {
    if (!this.pillars) {                       // as largadas não saem do lugar: a conta é feita uma vez (a montagem pergunta milhares)
      this.pillars = [];
      for (const s of this.list) if (!s.indoor) for (const side of [-1, 1])
        this.pillars.push(s.x + Math.cos(s.h) * side * (s.w + SIDE), s.z - Math.sin(s.h) * side * (s.w + SIDE));
    }
    const P = this.pillars, R2 = (r + 1.5) ** 2;
    for (let i = 0; i < P.length; i += 2) if ((x - P[i]) ** 2 + (z - P[i + 1]) ** 2 < R2) return true;
    return false;
  }

  build() {
    const m = this.#materials();
    for (const s of this.list) {
      // relevo: dentro do prédio (edifício-garagem), as alturas dos andares somam a cota do sítio dele; na rua, a
      // largada fica no terreno
      const S = s.indoor ? this.map.siteY?.(s.x, s.z) ?? 0 : 0;
      if (S && s.track.y) {
        for (let i = 0; i < s.track.y.length; i++) s.track.y[i] += S;
        s.y += S;
      }
      // relevo: na rua, o perfil de velocidade (NPCs, medalhas) conta com as rampas do percurso
      if (!s.indoor && this.map.terrain?.active) s.track.setGrade((x, z, ref) => this.map.terrain.heightAt(x, z, ref));
      const root = new Group();
      root.name = 'Largada ' + s.def.id;
      root.position.set(s.x, s.indoor ? s.y - ROAD_Y : this.map.terrain?.heightAt(s.x, s.z) ?? 0, s.z);
      root.rotation.y = s.h;
      // dentro do prédio: pórtico baixo (cabe embaixo da laje), pilares na borda da pista e sem colisão
      const H = s.indoor ? 3.4 : ARCH_H;
      const b = new MeshBatcher(), half = s.indoor ? s.w + 0.1 : s.w + SIDE, span = half * 2 + 0.5;
      // pilares (listras quadriculadas embaixo) e treliça
      for (const side of [-1, 1]) {
        b.box(m.metal, s.indoor ? 0.25 : 0.5, H, s.indoor ? 0.25 : 0.5, side * half, 0, 0);
        if (s.indoor) continue;
        b.box(m.base, 0.9, 0.35, 0.9, side * half, 0, 0);
        b.plane(m.checkerSmall, 0.52, 1.6, side * half, 1.3, 0.26, 0, 0, 0);
        b.plane(m.checkerSmall, 0.52, 1.6, side * half, 1.3, -0.26, 0, Math.PI, 0);
        const p = this.#world(s, side * half, 0);
        this.map.addCircle([p.x, p.z, 0.45]);
      }
      b.box(m.metal, span, 0.25, 0.5, 0, H - 1.55, 0);
      b.box(m.metal, span, 0.25, 0.5, 0, H - 0.05, 0);
      // faixa: de frente para quem chega à largada e de frente para quem vem no outro sentido
      const banner = this.#banner(s.def.name);
      b.plane(banner, span - 0.3, 1.25, 0, H - 0.8, -0.27, 0, Math.PI, 0);
      b.plane(banner, span - 0.3, 1.25, 0, H - 0.8, 0.27, 0, 0, 0);
      // linha de largada e vagas do grid pintadas no asfalto (coordenadas locais do pórtico)
      b.floor(m.checker, s.w * 2, 1.1, 0, ROAD_Y + 0.012, 0, 0);
      for (let i = 0; i < TRACK.SLOTS; i++) {
        const g = s.track.gridSlot(i), local = this.#local(s, g.x, g.z);
        if (s.indoor && Math.abs(g.y - s.y) > 0.05) continue;          // vaga numa rampa: sem pintura (não fica no plano)
        b.floor(m.slot, 2.3, 4.8, local.x, ROAD_Y + 0.011, local.z, g.h - s.h);
      }
      b.build(root, mat => ({ castShadow: mat === m.metal, receiveShadow: mat !== m.slot && mat !== m.checker }));
      // barra de luz do estado (material próprio: muda de cor)
      const light = new MeshBasicMaterial({ color: STATE_COLORS.idle });
      const bar = new MeshBatcher();
      bar.box(light, span - 0.6, 0.12, 0.56, 0, H - 1.72, 0);
      bar.build(root);
      s.light = light;
      this.map.chunks.at(s.x, s.z).group.add(root);
    }
  }

  /** Estado de uma largada: 'idle' | 'lobby' | 'run' (cor da barra de luz e do ícone no mapa). */
  setState(id, state) {
    const s = this.get(id);
    if (!s || s.state === state) return;
    s.state = state;
    s.light?.color.setHex(STATE_COLORS[state] ?? STATE_COLORS.idle);
  }

  update(t) {
    for (const s of this.list) {
      if (s.state !== 'lobby' || !s.light) continue;   // esperando pilotos: pisca
      s.light.color.setHex(Math.sin(t * 6) > 0 ? STATE_COLORS.lobby : 0x0b3d1d);
    }
  }

  setNight(night) {
    for (const mat of this.banners || []) mat.emissiveIntensity = night ? 0.9 : 0.25;
  }

  /** Bandeira quadriculada num círculo (borda verde: corrida aberta; vermelha: correndo). */
  drawMapTop(g, P2, k) {
    for (const s of this.list) {
      if (s.indoor) continue;                                       // as do prédio ficam no ícone dele
      const [x, y] = P2(s.x, s.z), r = Math.max(6, 8 * k * 4);
      g.fillStyle = '#1b1b1f';
      g.strokeStyle = s.state === 'lobby' ? '#2bd96b' : s.state === 'run' ? '#ff3030' : '#ffffff';
      g.lineWidth = Math.max(1.5, r * 0.18);
      g.beginPath(), g.arc(x, y, r, 0, Math.PI * 2), g.fill(), g.stroke();
      const q = r * 0.3, x0 = x - r * 0.42, y0 = y - r * 0.5;
      g.fillStyle = '#ffffff';
      g.fillRect(x0 - r * 0.12, y0, r * 0.1, r * 1.1);            // mastro
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        g.fillStyle = (i + j) % 2 ? '#1b1b1f' : '#ffffff';
        g.fillRect(x0 + i * q, y0 + j * q, q, q);
      }
      g.strokeStyle = '#ffffff', g.lineWidth = Math.max(1, r * 0.06);
      g.strokeRect(x0, y0, q * 3, q * 2);
    }
  }

  dispose() {
    for (const m of [...Object.values(this.m || {}), ...(this.banners || [])]) { m.map?.dispose(); m.dispose(); }
    for (const s of this.list) s.light?.dispose();
  }

  // ------------------------------------------------------------------ utilidades
  #world(s, lx, lz) {
    const c = Math.cos(s.h), n = Math.sin(s.h);
    return { x: s.x + lx * c + lz * n, z: s.z - lx * n + lz * c };
  }

  #local(s, x, z) {
    const dx = x - s.x, dz = z - s.z, c = Math.cos(s.h), n = Math.sin(s.h);
    return { x: dx * c - dz * n, z: dx * n + dz * c };
  }

  #banner(name) {
    const tex = canvasTexture(1024, 160, (g, w, h) => {
      g.fillStyle = '#121216', g.fillRect(0, 0, w, h);
      const q = h / 4;
      for (let i = 0; i < 4; i++) for (const x0 of [0, w - q * 2]) for (let j = 0; j < 2; j++) {
        g.fillStyle = (i + j) % 2 ? '#121216' : '#f2f2f2';
        g.fillRect(x0 + j * q, i * q, q, q);
      }
      g.fillStyle = '#ffc21a', g.textAlign = 'center', g.textBaseline = 'middle';
      g.font = '900 64px "Arial Black", Arial, sans-serif';
      g.fillText('LARGADA', w / 2, h * 0.36);
      g.fillStyle = '#ffffff', g.font = 'bold 40px Arial, sans-serif';
      let size = 40;
      while (g.measureText(name.toUpperCase()).width > w - q * 5 && size > 20) g.font = `bold ${--size}px Arial, sans-serif`;
      g.fillText(name.toUpperCase(), w / 2, h * 0.78);
    }, { wrap: false });
    const mat = new MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.6, side: DoubleSide });
    (this.banners ||= []).push(mat);
    return mat;
  }

  #materials() {
    if (this.m) return this.m;
    const checker = n => canvasTexture(128, 128, (g, w, h) => {
      const q = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        g.fillStyle = (i + j) % 2 ? '#141414' : '#f4f4f4';
        g.fillRect(i * q, j * q, q, q);
      }
    }, { repeat: [1, 1] });
    const checkerRoad = canvasTexture(512, 32, (g, w, h) => {
      const q = h / 2;
      for (let i = 0; i < w / q; i++) for (let j = 0; j < 2; j++) {
        g.fillStyle = (i + j) % 2 ? '#1a1a1a' : '#efefef';
        g.fillRect(i * q, j * q, q, q);
      }
    }, { wrap: false });
    const slot = canvasTexture(128, 256, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.strokeStyle = 'rgba(245,245,245,.9)', g.lineWidth = 9;
      g.beginPath(), g.moveTo(6, 40), g.lineTo(6, h - 6), g.lineTo(w - 6, h - 6), g.lineTo(w - 6, 40), g.stroke();
    }, { wrap: false });
    const flat = (map, extra = {}) => new MeshStandardMaterial({
      map, roughness: 0.85, transparent: !!extra.transparent, depthWrite: !extra.transparent,
      polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10, ...extra,   // acima do asfalto (-6) e das faixas (-9)
    });
    this.m = {
      metal: new MeshStandardMaterial({ color: 0x2b2d33, roughness: 0.45, metalness: 0.6 }),
      base: new MeshStandardMaterial({ color: 0x8e8e8a, roughness: 0.9 }),
      checkerSmall: new MeshStandardMaterial({ map: checker(4), roughness: 0.6 }),
      checker: flat(checkerRoad),
      slot: flat(slot, { transparent: true }),
    };
    return this.m;
  }
}
