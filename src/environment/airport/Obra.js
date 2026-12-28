import { Float32BufferAttribute, MeshStandardMaterial, ShaderChunk, Uint8BufferAttribute, Vector4, Color } from 'three';
import { ColorBuf } from '../maps/highway/DriftKit.js';
import { noiseTexture } from '../surfaces.js';

/**
 * Obra: a malha e o material dos prédios do aeroporto (hangares e loja).
 *
 * Um prédio usa um material só. Cada vértice diz de que é feito (MAT) e se fica do lado de dentro; o padrão (juntas do
 * concreto, ondas da telha, veio da madeira) e o acabamento (aspereza, metal, relevo) são calculados no shader, sem texturas
 * novas, e somem com a distância antes de tremer.
 *
 * Luz pré-calculada: tools/assar_luz_aeroporto.mjs traça raios na mesma malha e grava quatro valores por vértice (aLuz):
 *   r  céu que chega pelas aberturas fixas (do lado de fora: quanto do céu se vê, com a sombra de beirais e recuos)
 *   g  céu que entra só com a porta do hangar aberta
 *   b  luminárias gerais
 *   a  luzes de destaque (loja) ou os refletores da fachada (só à noite, do lado de fora)
 * No jogo só se multiplica pela hora do dia: nenhuma luz dinâmica. O sol que entra pelas portas e janelas é o do jogo, com a
 * sombra dele.
 */
export const MAT = Object.freeze({
  pintura: 0, concreto: 1, piso: 2, painel: 3, telha: 4, aco: 5, galvanizado: 6, madeira: 7, tecido: 8, borracha: 9, inox: 10,
  folha: 11, bloco: 12, faixa: 13, translucido: 14, marca: 15, calcada: 16, latao: 17,
});
const INSIDE = 32;
export const LUZ_MAX = 2.4;                       // aLuz² × LUZ_MAX = iluminação

export class Obra extends ColorBuf {
  constructor(step = 1.4) { super(); this.t = [], this.step = step, this.kind = 0, this.lights = []; }

  /** Material das próximas peças; dentro: recebem só a luz interna pré-calculada. */
  de(kind, inside = this.inside) { this.kind = MAT[kind], this.inside = !!inside; return this; }
  passo(step) { this.step = step; return this; }

  vert(x, y, z, color) { this.t?.push(this.kind + (this.inside ? INSIDE : 0)); return super.vert(x, y, z, color); }

  /** Como o quad de sempre, mas os grandes viram grade: a luz fica nos vértices. */
  quad(a, b, c, d, color) {
    const S = this.step, l = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    const nu = Math.max(1, Math.ceil(Math.max(l(a, b), l(d, c)) / S - 0.01)), nv = Math.max(1, Math.ceil(Math.max(l(b, c), l(a, d)) / S - 0.01));
    if (nu * nv === 1) return super.quad(a, b, c, d, color);
    const n = this.count, mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    for (let j = 0; j <= nv; j++) { const p = mix(a, d, j / nv), q = mix(b, c, j / nv); for (let i = 0; i <= nu; i++) { const v = mix(p, q, i / nu); this.vert(v[0], v[1], v[2], color); } }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = n + j * (nu + 1) + i; this.i.push(k, k + 1, k + nu + 2, k, k + nu + 2, k + nu + 1); }
    return this;
  }

  /** Piso ou forro retangular; up: para cima. */
  plano(x0, x1, z0, z1, y, color, up = true) {
    return up ? this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color) : this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], color);
  }

  /** Perfil I de pé ou deitado entre dois pontos: alma e duas mesas; h: altura do perfil, w: largura da mesa. */
  perfil(a, b, h, w, color, t = 0.05, h2 = h) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d), f = d.map(q => q / l);
    const vertical = Math.abs(f[1]) > 0.7, up = vertical ? [0, 0, 1] : [-f[1] * f[0], 1 - f[1] * f[1], -f[1] * f[2]], ul = Math.hypot(...up), U = up.map(q => q / ul);
    const R = [f[1] * U[2] - f[2] * U[1], f[2] * U[0] - f[0] * U[2], f[0] * U[1] - f[1] * U[0]];
    const P = (o, i, j) => [o[0] + R[0] * i + U[0] * j, o[1] + R[1] * i + U[1] * j, o[2] + R[2] * i + U[2] * j];
    const slab = (i0, i1, a0, a1, b0, b1) => {
      const S = [[i0, a0, b0], [i1, a0, b0], [i1, a1, b1], [i0, a1, b1]];
      for (let k = 0; k < 4; k++) { const [i, ja, jb] = S[k], [m, ka, kb] = S[(k + 1) % 4]; this.quad(P(a, m, ka), P(a, i, ja), P(b, i, jb), P(b, m, kb), color); }
    };
    slab(-w / 2, w / 2, h / 2 - t, h / 2, h2 / 2 - t, h2 / 2), slab(-w / 2, w / 2, -h / 2, -h / 2 + t, -h2 / 2, -h2 / 2 + t);
    slab(-t / 2, t / 2, -h / 2 + t, h / 2 - t, -h2 / 2 + t, h2 / 2 - t);
    return this;
  }

  /** Barra de seção quadrada (a de ColorBuf deixa as faces viradas para dentro, e aqui a luz é por face). */
  bar(a, b, t, color) {
    const i = this.i.length;
    super.bar(a, b, t, color);
    for (let k = i; k < this.i.length; k += 3) [this.i[k + 1], this.i[k + 2]] = [this.i[k + 2], this.i[k + 1]];
    return this;
  }

  /** Cilindro deitado ou inclinado entre dois pontos. */
  tubo(a, b, r, color, seg = 8, cap = false) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1, f = d.map(q => q / l), up = Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let R = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
    const rl = Math.hypot(...R); R = R.map(q => q / rl);
    const U = [R[1] * f[2] - R[2] * f[1], R[2] * f[0] - R[0] * f[2], R[0] * f[1] - R[1] * f[0]];
    const P = (o, k) => { const t = k / seg * Math.PI * 2, c = Math.cos(t) * r, s = Math.sin(t) * r; return [o[0] + R[0] * c + U[0] * s, o[1] + R[1] * c + U[1] * s, o[2] + R[2] * c + U[2] * s]; };
    for (let k = 0; k < seg; k++) {
      this.quad(P(a, k + 1), P(a, k), P(b, k), P(b, k + 1), color);
      if (cap) this.tri(b, P(b, k + 1), P(b, k), color), this.tri(a, P(a, k), P(a, k + 1), color);
    }
    return this;
  }

  /** Luminária para o cálculo da luz: retângulo sx × sz em (x, y, z), virado para `n`; canal 'b' (geral) ou 'a' (destaque). */
  luz(x, y, z, sx, sz, power, { channel = 'b', n = [0, -1, 0], cone = 1 } = {}) { this.lights.push({ p: [this.u + x, y, this.v + z], sx, sz, power, channel, n, cone }); return this; }

  /** @param luz Uint8Array (4 por vértice) ou null: sem o arquivo, uma luz lisa. */
  geometry(luz = null) {
    const g = super.geometry(), n = this.count;
    g.setAttribute('aTipo', new Float32BufferAttribute(this.t, 1));
    g.setAttribute('aLuz', new Uint8BufferAttribute(luz?.length === n * 4 ? luz : Uint8Array.from({ length: n * 4 }, (_, k) => [this.t[k >> 2] >= INSIDE ? 70 : 160, 40, 110, 0][k & 3]), 4, true));
    return g;
  }
}

/** Resumo da malha: se mudar, a luz gravada não serve mais (test/Airport.test.js avisa). */
export function assinatura(bufs) {
  let h = 2166136261;
  for (const b of bufs) { for (const v of b.p) h = Math.imul(h ^ Math.round(v * 200), 16777619); for (const t of b.t) h = Math.imul(h ^ t, 16777619); }
  return h >>> 0;
}

/** Arquivo da luz: 'LUZ1', assinatura, vértices por malha e os bytes. */
export function lerLuz(buffer) {
  const v = new DataView(buffer), out = [];
  if (v.getUint32(0) !== 0x4c555a31) throw new Error('arquivo de luz inválido');
  // (as contagens vêm depois da assinatura; os bytes, depois delas: a soma fecha o tamanho do arquivo)
  for (let n = 1; n < 6; n++) {
    let total = 0;
    for (let i = 0; i < n; i++) total += v.getUint32(8 + i * 4);
    if (8 + n * 4 + total * 4 !== buffer.byteLength) continue;
    for (let i = 0, at = 8 + n * 4; i < n; i++) { const l = v.getUint32(8 + i * 4) * 4; out.push(new Uint8Array(buffer, at, l)), at += l; }
    return out;
  }
  throw new Error('arquivo de luz cortado');
}
export const assinaturaDaLuz = buffer => new DataView(buffer).getUint32(4);

// (sem `flat`: no Windows ele obriga a placa a uma etapa a mais por triângulo, e aqui os vértices já são de cada face)
const VERT = `
attribute float aTipo;
attribute vec4 aLuz;
varying vec4 vLuz;
varying vec3 vL;
varying float vTipo;
varying vec3 vN;`;

const PARS = `
varying vec4 vLuz;
varying vec3 vL;
varying float vTipo;
varying vec3 vN;
uniform mat3 normalMatrix;
uniform sampler2D uNoise;
uniform vec3 uCeu, uGeral, uDestaque, uFora, uPatio;
uniform vec4 uCaixa;      // meia largura, altura do forro, meia profundidade, porta aberta (0..1)
uniform vec4 uGrade;      // luminárias: passo x, passo z, meia largura x, meia largura z
uniform vec4 uVaos;       // aberturas: altura de baixo e de cima na frente, idem no fundo
int oT; bool oDentro; float oAspero, oMetal; vec3 oRelevo; vec4 oLuz;
vec4 oR(vec2 p) { return texture2D(uNoise, p); }
/** Junta de largura w a cada passo p, com o filtro da distância. */
float oJunta(float x, float p, float w, float fw) { float d = abs(fract(x / p + 0.5) - 0.5) * p; return (1.0 - smoothstep(w, w + fw * 1.3, d)) * min(1.0, 2.0 * w / max(fw, 1e-4) + 0.12) * (1.0 - smoothstep(p * 0.2, p * 0.5, fw)); }`;

const COLOR = `
{
  oT = int(vTipo + 0.5); oDentro = oT >= ${INSIDE}; if (oDentro) oT -= ${INSIDE};
  oLuz = vLuz * vLuz * ${LUZ_MAX.toFixed(2)};
  vec3 c = diffuseColor.rgb, an = abs(vN);
  bool deitado = an.y > 0.7, lado = an.x > an.z;
  vec2 q = deitado ? vL.xz : vec2(lado ? vL.z : vL.x, vL.y);
  vec3 tH = lado && !deitado ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec2 fw = max(fwidth(q), vec2(1e-4)); float fm = max(fw.x, fw.y);
  vec4 r1 = oR(q * 0.043 + 0.17), r2 = oR(q.yx * 0.31 + 0.41), r3 = oR(q * 2.1);
  float perto = 1.0 - smoothstep(0.012, 0.05, fm);
  oAspero = 0.7; oMetal = 0.0; oRelevo = vec3(0.0);
  float suja = 1.0 + (r1.r - 0.5) * 0.12 + (r2.g - 0.5) * 0.08;
  if (oT == 0) { c *= suja; oAspero = 0.62 + 0.18 * r2.r; }
  else if (oT == 1) {                                  // concreto aparente: placas, furos da fôrma, manchas e escorridos
    float j = max(oJunta(q.x, 2.4, 0.008, fw.x), oJunta(q.y - 0.02, 1.2, 0.006, fw.y));
    vec2 f = abs(fract(vec2(q.x / 1.2, q.y / 1.2) + vec2(0.0, 0.5)) - 0.5) * 1.2; float furo = 1.0 - smoothstep(0.018, 0.024 + fm, length(f));
    float placa = fract(sin(dot(floor(q / vec2(2.4, 1.2) + 0.5), vec2(12.99, 78.23))) * 4375.5);
    c *= (0.86 + 0.2 * r1.r) * (0.9 + 0.16 * r2.g) * (0.94 + 0.12 * r3.b) * (0.95 + 0.1 * placa);
    c = mix(c, c * vec3(0.7, 0.69, 0.66), smoothstep(0.55, 0.9, oR(vec2(q.x * 0.4, q.y * 0.03)).g) * 0.35);
    c *= 1.0 - 0.55 * j - 0.6 * furo * perto - 0.35 * smoothstep(0.8, 0.95, r3.g) * perto;
    oAspero = 0.78 + 0.16 * r2.g;
  } else if (oT == 2) {                                // piso de concreto polido: agregado, nuvens, juntas serradas, marcas de uso
    float j = max(oJunta(q.x, 4.5, 0.004, fw.x), oJunta(q.y, 4.5, 0.004, fw.y));
    c *= (0.8 + 0.34 * r1.r) * (0.88 + 0.22 * r2.g);
    c *= 1.0 + perto * (0.14 * (r3.b - 0.5) + 0.1 * (oR(q * 3.7 + 0.3).g - 0.5));
    c = mix(c, c * vec3(0.62, 0.6, 0.57), smoothstep(0.68, 0.9, oR(q * 0.09 + 0.6).a) * 0.4);
    c *= 1.0 - 0.5 * j;
    oAspero = clamp(0.24 + 0.2 * r2.g + 0.16 * r1.a + 0.3 * j + 0.08 * r3.b, 0.0, 1.0);
  } else if (oT == 3) {                                // painel metálico isolado: módulos deitados de 1 m, microfrisos
    float j = max(oJunta(q.y, 1.0, 0.011, fw.y), oJunta(q.x, 6.0, 0.012, fw.x)), s = fract(q.y / 0.125);
    c *= (0.95 + 0.08 * r1.r) * (0.97 + 0.05 * fract(sin(floor(q.y) * 91.7 + floor(q.x / 6.0) * 17.3) * 437.5));
    c = mix(c, c * vec3(0.78, 0.76, 0.72), smoothstep(0.6, 0.95, oR(vec2(q.x * 0.5, q.y * 0.025)).g) * 0.22);
    c *= 1.0 - 0.6 * j;
    oRelevo.y = ((s < 0.12 ? 1.0 : 0.0) - (s > 0.88 ? 1.0 : 0.0)) * 0.22 * (1.0 - smoothstep(0.008, 0.03, fw.y));
    oAspero = 0.42 + 0.14 * r2.g; oMetal = 0.25;
  } else if (oT == 4) {                                // telha trapezoidal
    float p = 0.33, s = fract(q.x / p), a = smoothstep(0.1, 0.12, s) - smoothstep(0.22, 0.24, s), b = smoothstep(0.6, 0.62, s) - smoothstep(0.72, 0.74, s), k = 1.0 - smoothstep(0.03, 0.11, fw.x);
    float vale = smoothstep(0.17, 0.24, s) - smoothstep(0.6, 0.67, s);
    c *= (0.94 + 0.1 * r1.r) * (0.96 + 0.08 * r2.g) * (1.0 - 0.2 * vale * k) * (1.0 - 0.07 * (1.0 - k));
    c = mix(c, c * vec3(0.76, 0.73, 0.68), smoothstep(0.62, 0.95, oR(deitado ? vec2(q.x * 0.45, q.y * 0.03) : vec2(q.x * 0.45, q.y * 0.03)).g) * 0.25);
    oRelevo = tH * (a - b) * 0.75 * k;
    oAspero = 0.46 + 0.16 * r2.g; oMetal = 0.3;
  } else if (oT == 5) { c *= (0.92 + 0.14 * r1.r) * (0.95 + 0.1 * r3.b * perto); oAspero = 0.44 + 0.2 * r2.g; oMetal = 0.35; }
  else if (oT == 6) {                                  // galvanizado: flor de zinco
    vec4 z = oR(q * 0.9 + r2.rg * 0.6); c *= (0.82 + 0.3 * z.g) * (0.92 + 0.14 * r1.r);
    oAspero = 0.36 + 0.24 * z.r; oMetal = 0.72;
  } else if (oT == 7) {                                // madeira: veio ao longo da peça
    vec2 g = deitado ? q : q.yx; float tab = floor(g.y / 0.16), id = fract(sin(tab * 127.1) * 4375.5);
    float veio = oR(vec2(g.x * 0.12 + id * 3.0, g.y * 2.2)).g, fino = oR(vec2(g.x * 0.5 + id, g.y * 9.0)).b;
    c *= (0.72 + 0.46 * veio) * (0.9 + 0.2 * id) * (1.0 + (fino - 0.5) * 0.3 * perto) * (1.0 - 0.35 * oJunta(g.y, 0.16, 0.003, deitado ? fw.y : fw.x));
    oAspero = 0.46 + 0.2 * veio;
  } else if (oT == 8) { float tr = oR(q * 4.0).b; c *= (0.86 + 0.28 * mix(0.5, tr, perto)) * (0.94 + 0.12 * r2.g); oAspero = 0.95; }
  else if (oT == 9) { c *= 0.85 + 0.3 * r2.g; oAspero = 0.8; }
  else if (oT == 10) { c *= 0.92 + 0.14 * oR(vec2(q.x * 0.2, q.y * 6.0)).b; oAspero = 0.3 + 0.12 * r2.g; oMetal = 0.85; }
  else if (oT == 11) { c *= 0.7 + 0.6 * r3.g; oAspero = 0.75; }
  else if (oT == 12) {                                 // alvenaria de blocos pintada
    float fi = floor(q.y / 0.2), j = max(oJunta(q.y, 0.2, 0.004, fw.y), oJunta(q.x + mod(fi, 2.0) * 0.2, 0.4, 0.004, fw.x) * step(0.03, 1.0 - fm));
    c *= (0.93 + 0.1 * r1.r) * (0.96 + 0.08 * r2.g) * (1.0 - 0.24 * j);
    c = mix(c, c * vec3(0.74, 0.72, 0.68), smoothstep(0.5, 0.0, q.y) * (0.25 + 0.35 * r2.g));
    oAspero = 0.72;
  } else if (oT == 13) { float s = step(0.5, fract((q.x + q.y) / 0.6)); c = mix(vec3(0.018), vec3(0.72, 0.43, 0.012), s) * (0.78 + 0.3 * r2.g); oAspero = 0.62; }
  else if (oT == 14) { c *= 0.96 + 0.06 * r1.r; c *= 1.0 - 0.3 * oJunta(q.x, 1.0, 0.012, fw.x); oAspero = 0.35; }
  else if (oT == 15) { float g = smoothstep(0.62, 0.86, r3.g * 0.5 + r2.g * 0.5); c = mix(c * (0.86 + 0.2 * r2.r), vec3(0.24, 0.24, 0.235), g * 0.6); oAspero = 0.45 + 0.2 * r2.g; }
  else if (oT == 16) {                                 // calçada: placas de 1,5 m
    float j = max(oJunta(q.x, 1.5, 0.006, fw.x), oJunta(q.y, 1.5, 0.006, fw.y));
    c *= (0.84 + 0.26 * r1.r) * (0.88 + 0.2 * r2.g) * (0.94 + 0.12 * r3.b) * (1.0 - 0.45 * j); oAspero = 0.86;
  } else { oAspero = 0.28 + 0.12 * r2.g; oMetal = 0.8; }
  diffuseColor.rgb = c;
}`;

/** Troca a luz do céu do jogo pela pré-calculada do lado de dentro; do lado de fora, sombreia a do céu. */
const LIGHT = `
{
  vec3 nL = normalize(vN + oRelevo), base = oLuz.b * uGeral;
  float r = material.roughness;
  if (oDentro) {
    vec3 E = uCeu * (oLuz.r + oLuz.g * uCaixa.w) + base + oLuz.a * uDestaque;
    E *= 0.86 + 0.14 * nL.y + 0.5 * dot(oRelevo, vec3(0.6, 0.8, 0.5));
    iblIrradiance = E * PI;
    radiance = E * mix(0.45, 0.95, metalnessFactor);
    if (r < 0.62 && nL.y > -0.2 && vL.y < uCaixa.y - 0.4) {                                    // reflexo do próprio ambiente: forro, luminárias e vãos de luz
      radiance = E * 0.36;
      vec3 I = transpose(normalMatrix) * normalize(-geometryViewDir), R = reflect(I, nL);
      vec3 t = (sign(R) * vec3(uCaixa.x, 0.0, uCaixa.z) - vL) / (abs(R) + 1e-4) * sign(R);
      float ty = (R.y > 0.0 ? uCaixa.y - vL.y : -vL.y) / (abs(R.y) + 1e-4) * sign(R.y);
      float tt = min(ty, min(abs(t.x), abs(t.z)));
      vec3 h = vL + R * tt;
      float b = 0.06 + r * r * tt * 1.5;
      if (tt == ty && R.y > 0.0) {
        vec2 m = abs(fract(h.xz / uGrade.xy) - 0.5) * uGrade.xy, k = smoothstep(uGrade.zw + b, uGrade.zw - b, m) * (uGrade.zw / (uGrade.zw + b));
        radiance = E * 0.36 + uGeral * 3.2 * k.x * k.y;
      } else if (tt == abs(t.z)) {
        vec2 v = h.z > 0.0 ? uVaos.xy : uVaos.zw; float a = h.z > 0.0 ? uCaixa.w : 1.0;
        radiance = mix(E * 0.36, uCeu * 1.1, a * smoothstep(uCaixa.x, uCaixa.x - 3.0 - b * 4.0, abs(h.x)) * smoothstep(v.x - b, v.x + b, h.y) * smoothstep(v.y + b, v.y - b, h.y));
      }
    }
  } else {
    float ao = min(1.0, oLuz.r);
    iblIrradiance *= ao; radiance *= ao * ao;
    vec3 E = (base * 0.75 + oLuz.a * uFora + uPatio * ao * (oT == 16 ? 1.0 : 0.62)) * (0.9 + 0.1 * nL.y + 0.4 * dot(oRelevo, vec3(0.6, 0.8, 0.5)));
    iblIrradiance += E * PI; radiance += E * 0.35;
  }
}`;

/**
 * O sol que entra: só passa o raio que sai do prédio por um vão (porta aberta ou vidraça). A sombra do jogo cuida do resto
 * (esquadrias, móveis, aviões); isto evita que ela vaze pelo telhado onde o mapa de sombra é grosseiro ou está desligado.
 */
const SUN = `
float oSol = 1.0;
#if NUM_DIR_LIGHTS > 0
if (oDentro) {
  vec3 s = transpose(normalMatrix) * directionalLights[0].direction, o = vL + vN * 0.02;
  float tz = (sign(s.z) * uCaixa.z - o.z) / (abs(s.z) < 1e-3 ? 1e-3 : s.z);
  vec3 h = o + s * tz; vec2 v = s.z > 0.0 ? uVaos.xy : uVaos.zw;
  float w = s.z > 0.0 ? uCaixa.x * uCaixa.w : uCaixa.x;
  if (s.z < 0.0 && uVaos.z > 3.0) w = 0.0;                                     // hangar: atrás só há a faixa translúcida
  oSol = step(abs(h.x), w) * step(v.x - 0.2, h.y) * step(h.y, v.y);
}
#endif
`;

/** Material de um tipo de prédio (o programa é o mesmo para todos). */
export function obraMaterial(sala) {
  const m = new MeshStandardMaterial({ vertexColors: true });
  const u = m.userData.u = {
    uCeu: { value: new Color() }, uGeral: { value: new Color() }, uDestaque: { value: new Color() }, uFora: { value: new Color() }, uPatio: { value: new Color() },
    uCaixa: { value: new Vector4(...sala.caixa, 0) }, uGrade: { value: new Vector4(...sala.grade) }, uVaos: { value: new Vector4(...sala.vaos) },
    uTrans: { value: new Color() },
  };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u, { uNoise: { value: noiseTexture() } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + VERT)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvN = objectNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vTipo = aTipo; vLuz = aLuz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + PARS + '\nuniform vec3 uTrans;')
      .replace('#include <color_fragment>', '#include <color_fragment>' + COLOR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = oAspero;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = oMetal;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (dot(oRelevo, oRelevo) > 0.0) normal = normalize(normalMatrix * normalize(vN + oRelevo));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (oT == 14) totalEmissiveRadiance += diffuseColor.rgb * uTrans;')
      .replace('#include <lights_fragment_begin>', SUN + ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= oSol; directLight.visible = directLight.visible && oSol > 0.0;'))
      .replace('#include <lights_fragment_maps>', 'if (!oDentro) {\n#include <lights_fragment_maps>\n}' + LIGHT)      // dentro o céu não chega: nem o consulta;
  };
  m.customProgramCacheKey = () => 'obra-aeroporto';
  return m;
}
