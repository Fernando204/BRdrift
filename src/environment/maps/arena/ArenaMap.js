import { Color, Group, HemisphereLight, Sphere, Vector3 } from 'three';
import { drawPlayers } from '../../../ui/PlayerMarkers.js';
import { disposeObject3D } from '../../../utils/Helpers.js';
import { addVehicleLight, removeVehicleLight } from '../../../core/VehicleLights.js';
import { themeSurroundings } from '../../../vehicles/CityLight.js';
import { TerrainField } from '../terrain/TerrainField.js';
import { LampField } from '../../LampField.js';
import { DriftCollision } from '../highway/DriftCollision.js';
import { DriftCrowd } from '../highway/DriftCrowd.js';
import { noiseTexture } from '../../surfaces.js';
import { seeded } from '../highway/DriftLayout.js';
import { ARENAS } from './arenas.config.js';
import { arenaCrowd, buildLayout, pitCrew, place } from './ArenaLayout.js';
import { arenaUniforms, Beams, drifters, Flames, GlowBuf, GlowField, Halos, neonMaterial, patchGlow, ScreenBuf, SKY_NOISE, ThemeSky } from './ArenaKit.js';
import { buildAtlas, buildBorders, buildFloor, buildGate, buildPits, buildSigns, buildStands, ColorBuf, CROWD_NEAR, finish, PanelBuf } from './ArenaParts.js';
import { THEMES } from './themes/index.js';

/**
 * Arena de drift: um mapa inteiro e independente, com a mesma interface de TrackMap e CityMap. O traçado vem de
 * arenas.config.js, as peças comuns de ArenaParts.js e a cara dela do tema. Só existe enquanto alguém está nela: World.setMap
 * monta ao entrar e chama dispose ao sair.
 */
const BODY_R = 0.45, CAR = [0.95, 2.25];
const IDENTITY = { x: 0, z: 0, rot: 0, c: 1, s: 0, world: (u, v, o = {}) => (o.x = u, o.z = v, o), local: (x, z, o = {}) => (o.u = x, o.v = z, o), heading: (du, dv) => Math.atan2(du, dv) };

export class ArenaMap {
  static async create(config, environment) {
    return new ArenaMap(ARENAS[config.id], environment.renderer);
  }

  constructor(spec, renderer) {
    const theme = THEMES[spec.theme], L = buildLayout(spec), U = arenaUniforms(theme);
    this.id = spec.id, this.arena = spec, this.theme = theme, this.layout = L, this.uniforms = U;
    this.terrain = TerrainField.FLAT;
    this.hidesGround = true;                          // o gramado infinito do jogo não aparece aqui
    this.title = spec.name + ' · ' + spec.place, this.credit = 'Pista de drift livre · saída pelo portal';
    this.welcome = spec.name + ': pista livre, treine à vontade';
    this.returnHint = 'volte para a pista';
    this.fogFar = 700, this.groundScale = 1, this.bodyClass = 'cidade';
    this.atmosphere = theme.atmosphere;
    this.group = new Group(), this.group.name = spec.name;
    this.lamps = new LampField(), this.lamps.palette = theme.lamps;
    this.spawnPoint = L.spawn;
    this.guruSpot = { x: spec.guru[0], z: spec.guru[1], y: 0, rest: spec.guru[2], stack: spec.guru[2] + 1.2 };
    this.#build(spec, theme, L, U, renderer);
  }

  #build(spec, theme, L, U, renderer) {
    const atlas = buildAtlas(spec, theme), group = this.group;
    U.uNoise.value = noiseTexture();
    const cx = this.cx = {
      spec, theme, L, U, group, renderer, rand: seeded(spec.id.length * 977 + 31), glow: new GlowField(L.bounds), lamps: this.lamps, atlas: atlas.texture, rects: atlas.rects, sponsors: theme.sponsors.length, textures: [],
      solid: new ColorBuf(), steel: new ColorBuf(), soft: new ColorBuf(), shell: new ColorBuf(), kerb: new ColorBuf(), neon: new GlowBuf(), signs: new PanelBuf(), paint: new PanelBuf(), screens: new ScreenBuf(), halos: new Halos(), flames: new Flames(), beams: new Beams(),
      mat: { neon: neonMaterial(U) }, updaters: [], drifters: [],
      block: (o, x, z, hw, hd, tag) => { const q = place(o, x, z); L.solids.rects.push({ u: q.x, v: q.z, hw, hd, rot: o.rot, tag }); },
      // peças que andam (o trem): fora do congelamento das matrizes
      moving: (meshes, step) => { const g = new Group(); g.add(...meshes), group.add(g), cx.updaters.push((_dt, t) => step(g, t)); },
      drift: o => drifters(U, { rand: cx.rand, ...o }),
      post: (x, z, r, tag) => L.solids.circles.push({ u: x, v: z, r, tag }),
    };
    buildFloor(cx), buildBorders(cx), buildStands(cx), buildPits(cx), buildGate(cx), buildSigns(cx);
    theme.build(cx);
    finish(cx);
    U.uGlow.value = cx.glow.texture();
    U.uGlowBox.value.set(cx.glow.x0, cx.glow.z0, 1 / cx.glow.w, 1 / cx.glow.h);
    this.sky = new ThemeSky(renderer, theme.sky, theme.skyOptions);
    group.add(this.sky.mesh);
    for (const d of cx.drifters) group.add(d.mesh);
    this.surroundings = themeSurroundings(renderer, SKY_NOISE, theme.around || theme.sky);
    this.lamps.surroundings = this.surroundings;      // o que a lataria reflete aqui
    // público: figuras de perto e as tiras pintadas ao longe (ArenaParts)
    this.collision = new DriftCollision([], L.solids);
    const b = L.bounds, c = new Vector3((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
    this.bounds = new Sphere(c, Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2 + 40);
    this.crowd = new DriftCrowd({ frame: IDENTITY, bounds: this.bounds, mid: group, night: true, onTrack: (x, z) => L.field.at(x, z) < 0 }, {
      people: [...arenaCrowd(L.stands, spec.id.length), ...pitCrew(L.pits), ...(cx.people || [])], caps: { near: 80, mid: 760, far: 420 }, far: CROWD_NEAR + 6, plaza: false, light: s => patchGlow(s, U, { k: theme.style.stand.crowdLight ?? 1, drop: 0.03 }),
    });
    U.uCheer = this.crowd.uniforms.uCheer;
    group.traverse(o => { const u = o.material?.uniforms; if (u?.uCheer) u.uCheer = U.uCheer; });
    // luz do lugar sobre o carro: existe sempre com a arena, muda só a cor e a força (nenhum shader é refeito)
    this.carLight = new HemisphereLight(0xffffff, 0x202028, 0);
    addVehicleLight(this.carLight);
    // claridade do lugar para quem não usa a luz pré-calculada: o Guru, o jogador a pé e o motorista
    const [r, g, bl] = theme.ambient, top = Math.max(r, g, bl), air = new HemisphereLight(new Color(r / top, g / top, bl / top).lerp(new Color(1, 1, 1), 0.55), new Color(r, g, bl), theme.air ?? 1.5);
    group.add(this.carLight, air);
    for (const o of group.children) if (o.isMesh && o !== this.sky.mesh) o.updateMatrixWorld(true), o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false;
    this.path = null;
  }

  // ------------------------------------------------------------------ por quadro
  #tint = new Color();
  updateView(camera, focus) {
    const p = camera.position;
    this.sky.follow(p);
    this.cx.flora?.update(p.x, p.z, focus);
    this.crowd.updateView({ u: p.x, v: p.z }, camera, Math.hypot(p.x - this.bounds.center.x, p.z - this.bounds.center.z) - 300);
    for (const d of this.cx.drifters) d.follow(p);
    const c = this.cx.glow.sample(focus.x, focus.z, this.#tint), max = Math.max(c.r, c.g, c.b, 0.001), force = 0.6 * Math.min(this.theme.carLight.max, this.theme.carLight.min + max * this.uniforms.uGlowPower.value * 1.4);
    c.multiplyScalar(1 / max).lerp(this.white ||= new Color(1, 1, 1), 0.45);
    this.carLight.color.lerp(c, 0.06), this.carLight.groundColor.copy(this.carLight.color).multiplyScalar(0.35);
    this.carLight.intensity += (force - this.carLight.intensity) * 0.06;
  }

  updateLife(dt, game, focus) {
    this.uniforms.uTime.value = (this.uniforms.uTime.value + dt) % 3600;
    if (this.theme.pulse) this.uniforms.uGlowPower.value = this.theme.glow * this.theme.pulse(this.uniforms.uTime.value, this.crowd.cheer);
    this.crowd.update(dt, game, focus);
    for (const f of this.cx.updaters) f(dt, this.uniforms.uTime.value, this.crowd.cheer);
  }

  // ------------------------------------------------------------------ piso, colisões e limites
  surfaceUnder(state, out) {
    out.distance = 0, out.height = 0, out.onRoad = this.layout.field.at(state.x, state.z) < 1;
    return out;
  }
  surfaceHeight() { return 0; }
  isOnRoad(x, z) { return this.layout.field.at(x, z) < 1; }
  forEachObstacleNear() {}
  isOutside(x, z) { return this.layout.field.at(x, z) > 3.2; }

  #at = { u: 0, v: 0 };
  #resolve(body, h, box, r) {
    const p = this.#at;
    p.u = body.x, p.v = body.z;
    this.collision.resolve(p, h, box, r, (nx, nz, depth) => {
      body.x += nx * depth, body.z += nz * depth;
      if (body.vx === undefined) return;
      const vn = body.vx * nx + body.vz * nz;
      if (vn >= 0) return;
      const k = 0.985 - Math.min(0.3, -vn * 0.012);    // a mesma resposta das muretas da rodovia
      body.vx = (body.vx - 1.25 * vn * nx) * k, body.vz = (body.vz - 1.25 * vn * nz) * k;
      if (body.r) body.r *= 0.7;
    });
  }
  collideVehicle(state, _surface, half = CAR) { this.#resolve(state, state.h, half, 0); }
  collideBody(body) { this.#resolve(body, 0, null, BODY_R); }

  /** Largada na entrada; "voltar à pista": o ponto do traçado mais perto, no sentido em que o carro estava. */
  spawn(state, nearCurrent) {
    const S = this.spawnPoint;
    if (!nearCurrent) return void (state.x = S.x, state.z = S.z, state.h = S.h);
    const L = this.layout;
    if (L.field.at(state.x, state.z) < -2.8) return;                              // já está num lugar bom: só desvira
    const p = L.nearest(state.x, state.z), pit = Math.hypot(S.x - state.x, S.z - state.z);
    if (pit < Math.hypot(p.x - state.x, p.z - state.z)) return void (state.x = S.x, state.z = S.z, state.h = S.h);
    state.x = p.x, state.z = p.z, state.h = Math.cos(state.h - p.h) >= 0 ? p.h : p.h + Math.PI;
  }
  /** Largada dos desafios do Guru. */
  get startLine() { return this.layout.start; }

  // ------------------------------------------------------------------ portal de saída
  tunnelAt(state) {
    const g = this.layout.gate, dx = state.x - g.x, dz = state.z - g.z, z = dx * Math.sin(g.rot) + dz * Math.cos(g.rot), x = dx * Math.cos(g.rot) - dz * Math.sin(g.rot);
    if (z > -2.5 || z < -30 || Math.abs(x) > g.half + 3) return null;
    return this.portal ||= { to: 'rodovia', name: 'Portal da Ilha do Drift', world: (_l, d) => place(g, 0, d + 4) };
  }
  tunnelArrival() { return this.layout.spawn; }

  // ------------------------------------------------------------------ HUD e minimapa
  resetLaps() {}
  shiftTimers() {}
  updateProgress() {}
  get currentLap() { return 1; }
  timerText() { return this.arena.name; }
  setNight() {}

  drawMinimap(g, canvas, focus, remote) {
    const W = canvas.width, b = this.layout.bounds, s = (W - 34) / Math.max(b.x1 - b.x0, b.z1 - b.z0), ox = W / 2 - (b.x0 + b.x1) / 2 * s, oz = W / 2 - (b.z0 + b.z1) / 2 * s, P = (x, z) => [x * s + ox, z * s + oz];
    if (this.path?.W !== W) {
      const p = new Path2D();
      for (const r of this.layout.rings) r.forEach(([x, z], i) => { const [a, c] = P(x, z); i ? p.lineTo(a, c) : p.moveTo(a, c); }), p.closePath();
      this.path = { W, p };
    }
    g.clearRect(0, 0, W, canvas.height);
    g.fillStyle = 'rgba(10,12,18,.72)', g.beginPath(), g.arc(W / 2, W / 2, W / 2, 0, 7), g.fill();
    g.fillStyle = this.arena.color + '55', g.fill(this.path.p, 'evenodd'), g.strokeStyle = this.arena.color, g.lineWidth = 1.5, g.stroke(this.path.p);
    const [ex, ez] = P(this.layout.gate.x, this.layout.gate.z);
    g.fillStyle = '#3ddc84', g.fillRect(ex - 3, ez - 3, 6, 6);
    drawPlayers(g, remote, P, { size: 6 });
    this.overlay?.(g, P, s, false);
    const [x, z] = P(focus.x, focus.z);
    g.fillStyle = '#fff', g.strokeStyle = '#ff4d3a', g.lineWidth = 2, g.beginPath(), g.arc(x, z, 4.5, 0, 7), g.fill(), g.stroke();
  }

  dispose() {
    removeVehicleLight(this.carLight);
    this.crowd.dispose();
    this.sky.dispose();
    this.lamps.surroundings = null, this.surroundings.dispose();
    disposeObject3D(this.group);
    for (const t of [this.uniforms.uGlow.value, this.uniforms.uNoise.value, this.cx.atlas, ...this.cx.textures]) t.dispose();
    this.cx = this.layout = this.collision = this.crowd = null;
  }
}
