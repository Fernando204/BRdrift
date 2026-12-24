import {
  Color, DataTexture, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, LinearFilter,
  LinearMipmapLinearFilter, Mesh, ShaderMaterial, UniformsLib, UniformsUtils,
} from 'three';
import { RENDER_LAYERS } from '../../utils/Constants.js';

/**
 * Fumaça e poeira dos pneus, de todos os carros, em uma única chamada de desenho.
 *
 * Cada partícula é gravada uma vez, ao nascer (lugar, velocidade, tamanho, duração, densidade, tom); o movimento, a
 * expansão e o sumiço são contas do shader a partir da idade dela, então o quadro só envia à placa as que nasceram. O
 * conjunto é fixo e circular: cheio, os carros soltam menos partículas em vez de apagar as que ainda aparecem.
 *
 * O volume vem de um atlas de quatro tufos de ruído com a própria sombra (claros em cima, acinzentados embaixo). Ao
 * envelhecer, o tufo se desfaz pelas partes mais finas, e não por igual. Perto do chão e da câmera a borda é suave.
 */
const POOL = 960;
const RATE = 62;                    // partículas por segundo de uma roda queimando tudo
const DRAG = 1.7;                   // 1/s: o ar segura a fumaça em ~0,6 s
const WIND = [0.55, 0.2];           // m/s: brisa no mesmo sentido em que as nuvens andam (Sky.js)
const FAR = 140;                    // m: além disso os outros carros não soltam fumaça
const TILE = 96;
const rnd = (a, b) => a + Math.random() * (b - a);

/** Quatro tufos (2 × 2): R = densidade, G = luz (o que a fumaça de cima deixa passar). */
function puffAtlas() {
  const size = TILE * 2, data = new Uint8Array(size * size * 4), GRID = 64, grid = new Float32Array(GRID * GRID);
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const at = (x, y) => grid[(y & (GRID - 1)) * GRID + (x & (GRID - 1))];
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
  };
  const fbm = (x, y) => noise(x, y) * 0.5 + noise(x * 2.1 + 9, y * 2.1) * 0.27 + noise(x * 4.3, y * 4.3 + 17) * 0.15 + noise(x * 8.7 + 3, y * 8.7) * 0.08;
  const density = new Float32Array(TILE * TILE);
  for (let tile = 0; tile < 4; tile++) {
    const ox = tile * 13.7, oy = tile * 7.3;
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const u = (x + 0.5) / TILE * 2 - 1, v = (y + 0.5) / TILE * 2 - 1;
      // contorno irregular: o raio é empurrado por ruído de baixa frequência
      const r = Math.hypot(u, v) + (fbm(u * 1.6 + ox, v * 1.6 + oy) - 0.5) * 0.75;
      const body = Math.max(0, 1 - Math.max(0, r) ** 2 * 1.35), n = fbm(u * 3 + oy + 20, v * 3 + ox + 5);
      const edge = Math.max(0, 1 - Math.hypot(u, v) ** 4);
      density[y * TILE + x] = Math.min(1, Math.max(0, body * (0.25 + 1.35 * n))) * edge;
    }
    for (let x = 0; x < TILE; x++) {
      let above = 0;
      for (let y = TILE - 1; y >= 0; y--) {                             // v cresce para cima: a luz desce
        const d = density[y * TILE + x], i = ((y + (tile >> 1) * TILE) * size + x + (tile & 1) * TILE) * 4;
        data[i] = d * 255;
        data[i + 1] = Math.exp(-above * 0.045) * 255;
        data[i + 3] = 255;
        above += d;
      }
    }
  }
  const tex = new DataTexture(data, size, size);
  tex.magFilter = LinearFilter, tex.minFilter = LinearMipmapLinearFilter, tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const VERTEX = /* glsl */`
  attribute vec4 aBorn;    // x, y (chão), z, instante
  attribute vec4 aMove;    // velocidade x, y, z; duração
  attribute vec4 aLook;    // tamanho inicial, final, densidade, sorteio (a parte inteira escolhe a cor: 1 = poeira)
  uniform float uTime;
  uniform vec2 uWind;
  varying vec2 vUv, vTile;
  varying float vAlpha, vAge, vHeight, vTone, vDust;
  #include <fog_pars_vertex>
  void main() {
    float t = uTime - aBorn.w, age = t / aMove.w;
    if (age < 0.0 || age >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float seed = fract(aLook.w), a1 = seed * 6.2832, a2 = fract(seed * 7.13) * 6.2832;
    vDust = floor(aLook.w);
    float size = mix(aLook.x, aLook.y, pow(age, 0.42 + 0.22 * fract(seed * 3.7)));
    // o ar freia o impulso da saída e a brisa assume; turbulência que cresce com a idade
    float gone = (1.0 - exp(-${DRAG.toFixed(2)} * t)) / ${DRAG.toFixed(2)};
    vec3 p = vec3(aBorn.x, aBorn.y + size * 0.34, aBorn.z) + aMove.xyz * gone;
    p.xz += uWind * (t - gone);
    p.y += 0.16 * t * (1.0 - 0.8 * vDust);
    float swirl = 0.26 * smoothstep(0.05, 0.9, age);
    p += swirl * vec3(sin(t * 1.9 + a1) + 0.5 * sin(t * 4.1 + a2), 0.35 * sin(t * 2.3 + a2), cos(t * 1.6 + a2) + 0.5 * cos(t * 3.7 + a1));
    vec4 mv = viewMatrix * vec4(p, 1.0);
    // giro leve (a luz vem de cima, então nada de tufo de cabeça para baixo) e espelho em metade delas
    float spin = (seed - 0.5) * (0.7 + 0.9 * age), c = cos(spin), s = sin(spin);
    vec2 q = position.xy;
    vec2 corner = vec2(c * q.x - s * q.y, s * q.x + c * q.y) * size;
    mv.xy += corner;
    vHeight = ((vec4(corner, 0.0, 0.0) * viewMatrix).y + p.y - aBorn.y) / size;
    vUv = q + 0.5;
    if (fract(seed * 11.3) > 0.5) vUv.x = 1.0 - vUv.x;
    vTile = floor(vec2(fract(seed * 5.7), fract(seed * 17.9)) * 2.0) * 0.5;
    vAge = age;
    vTone = fract(seed * 23.1);
    float near = -mv.z;
    vAlpha = aLook.z * smoothstep(0.0, 0.07, age) * pow(1.0 - age, 1.25) * (0.35 + 0.65 * smoothstep(1.2, 5.5, near)) * smoothstep(0.4, 1.3, near);
    vec4 mvPosition = mv;
    gl_Position = projectionMatrix * mv;
    #include <fog_vertex>
  }`;

const FRAGMENT = /* glsl */`
  uniform sampler2D uPuff;
  uniform vec3 uLight, uShade;
  varying vec2 vUv, vTile;
  varying float vAlpha, vAge, vHeight, vTone, vDust;
  #include <fog_pars_fragment>
  void main() {
    vec4 puff = texture2D(uPuff, vTile + clamp(vUv, 0.01, 0.99) * 0.5);
    float thin = 0.42 * vAge;                                    // desfaz-se pelas partes finas
    float a = smoothstep(thin, thin + 0.75, puff.r) * vAlpha * smoothstep(-0.02, 0.3, vHeight);
    if (a < 0.004) discard;
    vec3 base = mix(mix(vec3(0.74, 0.75, 0.77), vec3(0.93, 0.93, 0.92), vTone), vec3(0.52, 0.41, 0.28) * (0.8 + 0.4 * vTone), vDust);
    gl_FragColor = vec4(base * mix(uShade, uLight, puff.g), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

export class TireSmoke {
  constructor(scene) {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.attrs = ['aBorn', 'aMove', 'aLook'].map(name => {
      const a = new InstancedBufferAttribute(new Float32Array(POOL * 4), 4).setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    });
    this.attrs[0].array.fill(-1e3);
    g.instanceCount = POOL;
    this.uniforms = UniformsUtils.merge([UniformsLib.fog, {
      uTime: { value: 0 }, uWind: { value: WIND }, uLight: { value: new Color(1, 1, 1) }, uShade: { value: new Color(0.6, 0.6, 0.6) },
    }]);
    this.uniforms.uPuff = { value: puffAtlas() };
    this.material = new ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, fog: true });
    this.mesh = new Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.layers.set(RENDER_LAYERS.VEHICLE);   // transparente: ordenado junto com o carro
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.time = 0;
    this.next = 0;
    this.alive = 0;
    this.dies = new Float64Array(POOL);            // instante em que cada uma some
    this.trails = new WeakMap();                   // por carro: última posição e sobra de partícula de cada roda
    this.eye = { x: 0, z: 0 };
  }

  /**
   * Fumaça de um carro neste quadro, uma origem por roda.
   * @param key      o carro (guarda de onde cada roda vinha, para a trilha não ter degraus em alta velocidade)
   * @param contacts tireContacts: [[x lateral, z, 0 dianteira | 1 traseira], ...] no referencial do carro
   * @param state    { x, z, h, vx, vz, groundY }
   * @param burn     TireHeat, ou { level, vx, vz, rub } com os mesmos quatro valores por roda
   * @param paved    (x, z, y) => asfalto?
   */
  emitCar(key, contacts, state, burn, paved, dt) {
    let trail = this.trails.get(key);
    if (!trail) this.trails.set(key, trail = contacts.map(() => ({ x: 0, z: 0, carry: 0, on: false })));
    const sh = Math.sin(state.h), ch = Math.cos(state.h), y = state.groundY ?? 0;
    const room = Math.min(1, 1.6 * (1 - this.alive / POOL)), far = Math.hypot(state.x - this.eye.x, state.z - this.eye.z);
    const speed = Math.hypot(state.vx, state.vz), share = far > FAR ? 0 : room * (far > 45 ? 0.55 : 1);
    const wake = 0.3 + Math.min(1.3, speed * 0.075);                  // m/s: o ar revolto atrás do carro abre a fumaça
    for (let n = 0; n < contacts.length; n++) {
      const [lx, lz, rear] = contacts[n], i = (rear ? 2 : 0) + (lx < 0 ? 1 : 0), w = trail[n];
      const x = state.x + sh * lz + ch * lx, z = state.z + ch * lz - sh * lx, px = w.x, pz = w.z;
      const jump = Math.hypot(x - px, z - pz) > 4;
      w.x = x, w.z = z;
      let level = burn.level[i];
      if (!share || (level < 0.015 && burn.rub[i] < 1)) { w.on = false; continue; }
      const road = paved(x, z, y);
      if (!road) level = Math.min(0.8, burn.rub[i] / 12);             // terra e grama: poeira na hora, sem esperar o pneu esquentar
      if (level < 0.015) continue;
      if (!w.on || jump) { w.on = true, w.carry = Math.random(); continue; }
      w.carry = Math.min(4, w.carry + RATE * (0.14 + 0.86 * level) * (0.8 + Math.min(1, speed / 18)) * share * dt);
      for (; w.carry >= 1; w.carry--) {
        const k = Math.random(), tread = Math.hypot(burn.vx[i], burn.vz[i]) || 1, push = Math.min(tread * 0.28, 4.2) * rnd(0.5, 1.15);
        const dx = burn.vx[i] / tread, dz = burn.vz[i] / tread, out = Math.sign(lx) * rnd(0, 0.45);
        // sai de trás do contato, no sentido em que a borracha raspa, e leva parte do movimento do carro
        this.#spawn(px + (x - px) * k + dx * 0.16 + rnd(-0.07, 0.07), y, pz + (z - pz) * k + dz * 0.16 + rnd(-0.07, 0.07),
          state.vx * rnd(0.2, 0.42) + dx * push + ch * out + rnd(-wake, wake), rnd(0.15, 0.55) + (0.5 * level + 0.7 * wake) * Math.random(),
          state.vz * rnd(0.2, 0.42) + dz * push - sh * out + rnd(-wake, wake), level, !road, wake);
      }
    }
  }

  #spawn(x, y, z, vx, vy, vz, level, dust, wake) {
    let i = this.next, tries = 0;
    while (this.dies[i] > this.time) {                               // as durações variam: procura uma vaga à frente
      if (++tries > 80) return;                                      // cheio: não apaga quem ainda aparece
      i = (i + 1) % POOL;
    }
    this.next = (i + 1) % POOL;
    const life = (0.7 + 1.75 * level) * rnd(0.65, 1.3) * (dust ? 0.75 : 1), wisp = Math.random() < 0.3 ? 0.65 : 1;
    const [born, move, look] = this.attrs, j = i * 4;
    born.array.set([x, y, z, this.time], j);
    move.array.set([vx, vy, vz, life], j);
    look.array.set([rnd(0.18, 0.34) * (0.8 + 0.7 * wake), (0.65 + 1.75 * level) * rnd(0.65, 1.25) * wisp, (dust ? 0.45 : 0.18 + 0.5 * level * level + 0.1 * level) * rnd(0.55, 1.15), Math.random() * 0.999 + (dust ? 1 : 0)], j);
    for (const a of this.attrs) a.addUpdateRange(j, 4), a.needsUpdate = true;
    this.dies[i] = this.time + life;
  }

  /**
   * @param camera  de onde se vê (carros longe soltam menos)
   * @param daylight 0 (noite) a 1 (dia), e tint: laranja do nascer e do pôr do sol
   */
  update(dt, camera, daylight = 1, tint = 0) {
    this.eye = camera.position;
    this.time += dt;
    let alive = 0;
    for (let i = 0; i < POOL; i++) if (this.dies[i] > this.time) alive++;
    this.alive = alive;
    this.mesh.visible = alive > 0;
    if (!alive) return void (this.time > 600 && this.clear());      // sem ninguém vivo, o relógio volta a zero (precisão)
    this.uniforms.uTime.value = this.time;
    const l = 0.13 + 0.87 * daylight, warm = tint * daylight;
    this.uniforms.uLight.value.setRGB(l, l * (1 - 0.18 * warm), l * (1.04 - 0.4 * warm));
    this.uniforms.uShade.value.setRGB(l * 0.68, l * 0.7, l * 0.74);
  }

  clear() {
    this.time = 0;
    this.alive = 0;
    this.dies.fill(0);
    this.attrs[0].array.fill(-1e3);
    this.attrs[0].clearUpdateRanges();
    this.attrs[0].needsUpdate = true;
    this.mesh.visible = false;
    this.trails = new WeakMap();
  }

  /** Compila o shader de antemão (a primeira derrapada não trava o jogo). */
  prewarm(renderer, camera, scene) {
    this.mesh.visible = true;
    renderer.compile(this.mesh, camera, scene);
    this.mesh.visible = this.alive > 0;
  }
}
