import { Mesh, SphereGeometry, ShaderMaterial, BackSide, Color, Vector3 } from 'three';

/**
 * Céu inteiro num único shader, sem texturas: gradiente (horizonte → zênite), brilho alaranjado do
 * nascer/pôr do sol, disco do sol com halo, lua com fase, estrelas procedurais e uma camada de nuvens
 * (ruído fbm projetado num "teto" plano). A faixa do horizonte se mistura com a cor da neblina para o
 * cenário distante sumir no céu, de acordo com a distância de visão.
 *
 * O domo acompanha a câmera e é desenhado depois dos opacos (renderOrder), com teste de profundidade:
 * o shader só roda nos pixels em que o céu aparece de fato.
 */
const MOON_RADIUS = 0.034;     // raio angular (rad) da lua; o do sol fica no shader (disco ~1,6°)

const vertexShader = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w * 0.999999;   // sempre atrás de tudo: voando, vê-se além do raio do domo
}`;

const fragmentShader = /* glsl */`
uniform vec3 uZenith, uHorizon, uDusk, uDuskZenith, uFogColor;
uniform float uTint, uLight, uFogBand;
uniform vec3 uSunDir, uSunColor, uMoonDir, uMoonRight, uMoonUp;
uniform float uSunVis, uSunDisk, uMoonVis, uMoonPhase, uStars, uStarAngle, uTime;
uniform vec3 uCloudLit, uCloudShade;
uniform float uCloudCover;
varying vec3 vDir;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y, up = max(h, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.5));

  // nascer/pôr do sol: laranja no horizonte, mais forte do lado do sol
  if (uTint > 0.001) {
    float facing = max(dot(d.xz, normalize(uSunDir.xz + vec2(1e-4))), 0.0);
    vec3 warm = mix(uDusk, uDuskZenith, pow(up, 0.6)) * (0.25 + 0.75 * uLight);
    col = mix(col, warm, min(1.0, uTint * (0.35 + 0.65 * facing) * pow(1.0 - up, 1.2)));
  }

  float horizon = smoothstep(0.0, 0.12, h);     // some com o que está rente ao horizonte

  // estrelas: uma célula de uma grade 3D por estrela, girando devagar em torno do eixo norte-sul
  if (uStars > 0.003 && h > 0.0) {
    float c = cos(uStarAngle), s = sin(uStarAngle);
    vec3 sd = vec3(c * d.x - s * d.y, s * d.x + c * d.y, d.z) * 110.0;
    vec3 cell = floor(sd), f = fract(sd) - 0.5;
    float r = hash13(cell);
    if (r > 0.82) {
      vec3 off = vec3(hash13(cell + 7.1), hash13(cell + 3.7), hash13(cell + 1.3)) - 0.5;
      float size = 0.07 + 0.16 * fract(r * 37.0);
      float star = smoothstep(size, size * 0.2, length(f - off * 0.6));
      float twinkle = 0.7 + 0.3 * sin(uTime * (1.5 + 3.0 * fract(r * 91.0)) + r * 60.0);
      vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.75), fract(r * 13.0));
      col += tint * star * twinkle * uStars * horizon * (0.6 + 2.4 * fract(r * 53.0));
    }
  }

  // lua: disco com fase (a parte iluminada é um hemisfério virado para o sol)
  float md = dot(d, uMoonDir);
  if (uMoonVis > 0.003 && md > 0.99) {
    vec2 q = vec2(dot(d, uMoonRight), dot(d, uMoonUp)) / ${MOON_RADIUS.toFixed(3)};
    float r2 = dot(q, q);
    float disk = smoothstep(1.0, 0.9, r2);
    if (disk > 0.0) {
      vec3 n = vec3(q, sqrt(max(1.0 - r2, 0.0)));
      float a = uMoonPhase * 6.2831853;
      float lit = smoothstep(-0.04, 0.12, dot(n, vec3(sin(a), 0.0, -cos(a))));
      float maria = 0.62 + 0.38 * smoothstep(0.25, 0.75, noise(q * 2.2 + 4.0) * 0.65 + noise(q * 5.0 + 9.0) * 0.35);
      vec3 moon = vec3(0.92, 0.93, 1.0) * (lit * maria * (0.6 + 0.4 * n.z) * 0.95 + 0.03);
      col = mix(col, max(col, moon), disk * uMoonVis * smoothstep(-0.02, 0.03, h));
    }
  }
  col += vec3(0.5, 0.6, 0.8) * pow(max(md, 0.0), 300.0) * 0.12 * uMoonVis * horizon;

  // nuvens: ruído num teto plano, deslizando com o vento
  float dens = 0.0;
  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.06) * 0.55 + vec2(uTime * 0.0035, uTime * 0.0012);
    float n = fbm(uv);
    dens = smoothstep(uCloudCover, uCloudCover + 0.2, n) * smoothstep(0.0, 0.2, h);
    if (dens > 0.0) {
      float sunSide = pow(max(dot(d, uSunDir), 0.0), 6.0) * uSunVis;
      vec3 cloud = mix(uCloudLit, uCloudShade, smoothstep(0.1, 0.9, dens) * 0.65) + uSunColor * sunSide * 0.25;
      col = mix(col, cloud, dens * 0.95);
    }
  }

  // neblina: a faixa do horizonte assume a cor da neblina (mais larga com a visão curta)
  float fog = 1.0 - smoothstep(-0.01, uFogBand, h);
  col = mix(col, uFogColor, fog);

  // sol: disco brilhante e halo (atravessa um pouco a neblina, como no fim de tarde)
  float sd2 = dot(d, uSunDir);
  if (uSunVis > 0.003 && sd2 > 0.0) {
    float disk = smoothstep(0.99955, 0.99972, sd2) * smoothstep(-0.015, 0.01, h);
    float halo = pow(sd2, 10.0) * 0.22 + (pow(sd2, 180.0) * 0.6 + pow(sd2, 1500.0) * 1.5) * uSunDisk * 0.07;
    float k = uSunVis * (1.0 - 0.6 * fog) * (1.0 - 0.85 * dens);
    col = mix(col + uSunColor * halo * k, uSunColor * uSunDisk, disk * k);
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const DAY = { horizon: new Color(13624306), zenith: new Color(3108804) };
const DUSK = { horizon: new Color(0xff9a5c), zenith: new Color(0x4b5a94) };
const SUN = { noon: new Color(1.0, 0.92, 0.78), low: new Color(1.0, 0.3, 0.05) };
const CLOUD = {
  day: [new Color(1.0, 1.0, 1.0), new Color(0.68, 0.73, 0.8)],
  dusk: [new Color(1.0, 0.6, 0.38), new Color(0.42, 0.3, 0.4)],
  night: [new Color(0.045, 0.05, 0.07), new Color(0.02, 0.024, 0.035)],
};
const NIGHT_SKY = 0.06;            // brilho do céu à noite (fração do dia)
const _up = new Vector3(0, 1, 0), _a = new Color(), _b = new Color();

export class Sky {
  constructor(radius = 900) {
    this.uniforms = {
      uZenith: { value: DAY.zenith.clone() }, uHorizon: { value: DAY.horizon.clone() },
      uDusk: { value: DUSK.horizon.clone() }, uDuskZenith: { value: DUSK.zenith.clone() },
      uFogColor: { value: new Color() }, uFogBand: { value: 0.06 },
      uTint: { value: 0 }, uLight: { value: 1 },
      uSunDir: { value: new Vector3(0, 1, 0) }, uSunColor: { value: SUN.noon.clone() }, uSunVis: { value: 1 }, uSunDisk: { value: 14 },
      uMoonDir: { value: new Vector3(0, -1, 0) }, uMoonRight: { value: new Vector3(1, 0, 0) }, uMoonUp: { value: new Vector3(0, 1, 0) },
      uMoonVis: { value: 0 }, uMoonPhase: { value: 0.6 },
      uStars: { value: 0 }, uStarAngle: { value: 0 }, uTime: { value: 0 },
      uCloudLit: { value: CLOUD.day[0].clone() }, uCloudShade: { value: CLOUD.day[1].clone() }, uCloudCover: { value: 0.5 },
    };
    this.mesh = new Mesh(new SphereGeometry(radius, 32, 16), new ShaderMaterial({
      uniforms: this.uniforms, vertexShader, fragmentShader, side: BackSide, depthWrite: false, fog: false,
    }));
    this.time = 0;
  }

  /**
   * @param light 0 (noite) a 1 (dia)
   * @param tint  0 a 1, laranja do nascer/pôr do sol
   * @param sun   direção (normalizada) do sol de verdade, que fica abaixo do horizonte à noite
   * @param moon  direção (normalizada) da lua
   * @param phase fase da lua: 0 nova, 0,5 cheia
   */
  set(light, tint, sun, moon, phase) {
    const u = this.uniforms, k = NIGHT_SKY + (1 - NIGHT_SKY) * light;
    u.uLight.value = light;
    u.uTint.value = tint;
    u.uZenith.value.copy(DAY.zenith).multiplyScalar(k);
    u.uHorizon.value.copy(DAY.horizon).multiplyScalar(k);
    u.uSunDir.value.copy(sun);
    const low = 1 - smoothstep(0.02, 0.4, sun.y);          // sol baixo: alaranjado
    u.uSunColor.value.lerpColors(SUN.noon, SUN.low, low);
    u.uSunDisk.value = 14 - 11.5 * low;                    // sol baixo: menos ofuscante, para o laranja aparecer
    u.uSunVis.value = smoothstep(-0.06, 0.02, sun.y);
    u.uMoonDir.value.copy(moon);
    u.uMoonRight.value.crossVectors(moon, _up).normalize();
    u.uMoonUp.value.crossVectors(u.uMoonRight.value, moon);
    u.uMoonPhase.value = phase;
    u.uMoonVis.value = smoothstep(-0.05, 0.05, moon.y) * (1 - 0.75 * light);
    u.uStars.value = 1 - smoothstep(0.03, 0.45, light);
    u.uStarAngle.value = Math.atan2(-sun.y, -sun.x);    // as estrelas giram com a noite
    // nuvens: anoitecido → claro → alaranjado no crepúsculo
    const warm = tint * (0.35 + 0.65 * Math.min(1, light * 2));
    for (let i = 0; i < 2; i++) {
      _a.lerpColors(CLOUD.night[i], CLOUD.day[i], light);
      _b.copy(CLOUD.dusk[i]).multiplyScalar(0.3 + 0.7 * light);
      (i ? u.uCloudShade : u.uCloudLit).value.copy(_a.lerp(_b, warm));
    }
  }

  /** Cor da neblina e distância de visão: quanto mais curta, mais larga a faixa enevoada do horizonte. */
  setFog(color, far) {
    this.uniforms.uFogColor.value.copy(color);
    this.uniforms.uFogBand.value = Math.min(0.3, Math.max(0.035, 40 / far));
  }

  /** Acompanha a câmera e anima nuvens e estrelas. */
  update(camera, dt) {
    this.mesh.position.copy(camera.position);
    this.time += dt;
    this.uniforms.uTime.value = this.time;
  }
}

function smoothstep(a, b, x) {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}
