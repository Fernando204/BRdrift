import { Color } from 'three';
import { Obra } from './Obra.js';
import { HANGAR as G } from './AirportLayout.js';

/**
 * Hangar: pórticos de aço com telhado de uma água, base de concreto, painéis metálicos isolados, faixas translúcidas e porta
 * de dez folhas que correm para fora, em bolsões nos dois lados.
 *
 * Só geometria, no referencial do prédio (x: largura, z: profundidade, porta em z = +14), sem nada do navegador: a ferramenta
 * que calcula a luz monta a mesma malha. Mudou algo aqui: rodar `node tools/assar_luz_aeroporto.mjs`.
 */
export const W = G.w / 2, D = G.d / 2;
export const LEAF = Object.freeze({ n: 5, w: G.door / 10, h: G.doorH + 0.06, t: 0.12, gap: 0.27, z: D + 0.24 });
/** Altura de baixo da telha em z: alto na frente, baixo no fundo. */
export const roofY = z => 8.1 + (z + D) / (2 * D) * 1.5;
export const HANGAR_SALA = Object.freeze({ caixa: [W, 8.4, D], grade: [8.4, 7, 0.36, 0.36], vaos: [0.05, G.doorH, 6.1, 7.1] });
const FRAMES = [-26, -16.8, -8.4, 0, 8.4, 16.8, 26], LAMP_X = [-21, -12.6, -4.2, 4.2, 12.6, 21], LAMP_Z = [-10.5, -3.5, 3.5, 10.5];

const mix = (a, b, t) => '#' + new Color(a).lerp(new Color(b), t).getHexString();
/** Cores do hangar a partir da identidade do aeroporto. */
export function hangarColors(site) {
  return { painel: mix(site.hangar, '#d9dcda', 0.72), telha: mix(site.hangar, '#c2c7c8', 0.6), porta: mix(site.hangar, '#aab2b5', 0.45), escuro: mix(site.trim, '#23282c', 0.78), trim: site.trim, destaque: site.accent, aco: '#8d989d' };
}

/** @returns [casca (sempre à vista), miúdos de fora (perto), interior (perto, com a porta aberta)] */
export function buildHangar(C) {
  return [casca(C), fora(C), interior(C)];
}

function casca(C) {
  const o = new Obra(1.7);
  // embasamento de concreto e paredes de painel; a borda de cima acompanha o telhado
  o.de('concreto');
  for (const s of [-1, 1]) o.box(s * (W - 0.18), 0, -0.2, 0.42, 1.15, G.d - 0.4, '#a19f98');
  o.box(0, 0, -D + 0.18, G.w, 1.15, 0.42, '#a19f98');
  for (const s of [-1, 1]) o.box(s * (W - 0.9), 0, D - 0.3, 1.8, G.doorH + 0.1, 0.6, '#a8a69f');
  const side = (s, z0, z1, y0, y1, kind, color) => {
    o.de(kind);
    const x = s * W, top = z => y1 ?? roofY(z), q = [[x, y0, z0], [x, y0, z1], [x, top(z1), z1], [x, top(z0), z0]];
    s > 0 ? o.quad(q[1], q[0], q[3], q[2], color) : o.quad(...q, color);
  };
  for (const s of [-1, 1]) {
    side(s, -D, D, 1.15, 5.7, 'painel', C.painel), side(s, -D, -11.6, 5.7, 6.9, 'painel', C.painel), side(s, 11.6, D, 5.7, 6.9, 'painel', C.painel);
    side(s, -11.6, 11.6, 5.7, 6.9, 'translucido', '#dfe8e6'), side(s, -D, D, 6.9, null, 'painel', C.painel);
  }
  const back = (x0, x1, y0, y1, kind, color) => { o.de(kind); o.quad([x1, y0, -D], [x0, y0, -D], [x0, y1, -D], [x1, y1, -D], color); };
  back(-W, W, 1.15, 6.1, 'painel', C.painel), back(-W, -24, 6.1, 7.1, 'painel', C.painel), back(24, W, 6.1, 7.1, 'painel', C.painel);
  back(-24, 24, 6.1, 7.1, 'translucido', '#dfe8e6'), back(-W, W, 7.1, roofY(-D), 'painel', C.painel);
  o.de('painel').box(0, 4.7, -D - 0.03, G.w + 0.1, 0.34, 0.08, C.trim);
  for (const s of [-1, 1]) o.box(s * (W + 0.03), 4.7, 0, 0.08, 0.34, G.d + 0.1, C.trim);
  // telhado: telha com três faixas translúcidas, cumeeira junto à platibanda, calha no fundo
  const edges = [-W - 0.35, -13.3, -11.9, -0.7, 0.7, 11.9, 13.3, W + 0.35], z0 = -D - 0.55, z1 = D;
  for (let k = 0; k < edges.length - 1; k++) {
    const x0 = edges[k], x1 = edges[k + 1], sky = k % 2 === 1, a = roofY(z0) + 0.22, b = roofY(z1) + 0.22;
    if (!sky) o.de('telha').quad([x0, b, z1], [x1, b, z1], [x1, a, z0], [x0, a, z0], C.telha);
    else {
      const m0 = -10.5, m1 = 10, ya = roofY(m0) + 0.25, yb = roofY(m1) + 0.25;
      o.de('translucido').quad([x0, yb, m1], [x1, yb, m1], [x1, ya, m0], [x0, ya, m0], '#dfe8e6');
      o.de('telha').quad([x0, b, z1], [x1, b, z1], [x1, yb - 0.03, m1], [x0, yb - 0.03, m1], C.telha).quad([x0, ya - 0.03, m0], [x1, ya - 0.03, m0], [x1, a, z0], [x0, a, z0], C.telha);
    }
  }
  o.de('aco').box(0, roofY(z0) - 0.1, z0 - 0.08, G.w + 1, 0.3, 0.26, C.escuro, 0, true);
  for (const s of [-1, 1]) o.bar([s * (W + 0.37), roofY(z0) + 0.1, z0], [s * (W + 0.37), roofY(z1) + 0.1, z1], 0.34, C.escuro);
  // platibanda de painel composto escuro, com o friso da cor do aeroporto, e a viga da porta sobre os bolsões
  o.de('painel').box(0, 7.55, D - 0.1, G.w + 0.8, 3.15, 0.8, C.escuro, 0, true);
  o.de('aco').box(0, 7.72, D + 0.33, G.w + 0.86, 0.16, 0.08, C.trim);
  o.box(0, 10.7, D - 0.1, G.w + 0.9, 0.1, 0.9, '#8f989c');
  const reach = G.door / 2 + LEAF.w + 0.32;
  o.box(0, G.doorH + 0.08, D + 0.82, reach * 2, 0.62, 1.62, C.aco, 0, true);
  o.box(0, G.doorH + 0.02, D + 1.66, reach * 2, 0.74, 0.08, C.escuro);
  for (const s of [-1, 1]) for (const z of [D + 0.1, D + 1.55]) o.box(s * (reach - 0.1), 0, z, 0.18, G.doorH + 0.1, 0.18, C.escuro);
  // porta de serviço e veneziana no fundo
  o.de('aco').box(5.2, 0, -D - 0.06, 1.3, 2.35, 0.12, C.escuro), o.box(5.2, 0.03, -D - 0.1, 1.05, 2.18, 0.1, C.porta);
  return o;
}

function fora(C) {
  const o = new Obra(1.6), reach = G.door / 2 + LEAF.w + 0.3;
  // soleira de concreto com os cinco trilhos embutidos e a faixa de segurança
  o.de('calcada').plano(-reach, reach, D, D + 1.75, 0.045, '#9b9993');
  o.de('inox').passo(6);
  for (let k = 0; k < LEAF.n; k++) o.box(0, 0.04, LEAF.z + k * LEAF.gap, reach * 2 - 0.3, 0.028, 0.055, '#9aa1a4');
  o.passo(1.6).de('faixa').plano(-G.door / 2, G.door / 2, D + 1.78, D + 2.13, 0.05, '#ffffff');
  // passeio em volta, tubos de queda, calhas e luminárias de parede (acendem à noite)
  o.de('calcada').plano(-W - 1.6, -W - 0.02, -D - 1.6, D - 0.1, 0.05, '#a3a19a').plano(W + 0.02, W + 1.6, -D - 1.6, D - 0.1, 0.05, '#a3a19a').plano(-W, W, -D - 1.6, -D - 0.02, 0.05, '#a3a19a');
  o.de('galvanizado');
  for (const x of [-25.5, -9, 9, 25.5]) { o.box(x, 0.12, -D - 0.12, 0.14, roofY(-D) - 0.2, 0.12, '#aab1b4'); for (const y of [1.6, 4.2, 6.6]) o.box(x, y, -D - 0.12, 0.22, 0.05, 0.15, '#8a9296'); }
  const wall = (x, y, z, nx, nz) => {
    o.de('aco').box(x + nx * 0.12, y, z + nz * 0.12, nx ? 0.24 : 0.5, 0.16, nx ? 0.5 : 0.24, '#23282c', 0, true);
    o.luz(x + nx * 0.3, y - 0.05, z + nz * 0.3, 0.3, 0.3, 9, { channel: 'a', n: [nx * 0.35, -0.94, nz * 0.35] });
  };
  for (const s of [-1, 1]) for (const z of [-8, 2, 11]) wall(s * W, 5.25, z, s, 0);
  for (const x of [-21, -7, 5.2, 21]) wall(x, x === 5.2 ? 3.1 : 5.25, -D, 0, -1);
  // refletores da fachada: lavam a platibanda por baixo e a soleira por cima
  for (let x = -24; x <= 24; x += 8) {
    o.de('aco').box(x, 7.42, D + 1.75, 0.5, 0.14, 0.2, '#23282c', 0, true);
    o.luz(x, 7.62, D + 1.5, 0.4, 0.1, 5, { channel: 'a', n: [0, 0.9, -0.43] }).luz(x, 7.0, D + 1.95, 0.4, 0.2, 16, { channel: 'a', n: [0, -0.97, 0.24] });
  }
  // condensadoras, quadro de força, hidrante, defensas e bicicletário do fundo
  for (const x of [12.4, 14.2]) { o.de('pintura').box(x, 0.18, -D - 0.62, 1.05, 1.1, 0.55, '#d6d7d2'); o.de('borracha').cyl(x, 0.35, -D - 0.62, 0.02, 0.02, 0.02, '#111', 4); for (let k = 0; k < 7; k++) o.box(x - 0.1, 0.32 + k * 0.12, -D - 0.905, 0.72, 0.05, 0.02, '#3a3f42'); }
  o.de('aco').box(-13.2, 0.9, -D - 0.16, 0.9, 1.3, 0.3, '#8d9498'), o.de('galvanizado').box(-13.2, 2.2, -D - 0.12, 0.09, 3.6, 0.09, '#a5acaf');
  o.de('aco').cyl(-16.4, 0, -D - 0.8, 0.13, 0.13, 0.75, '#b3231f', 10).cyl(-16.4, 0.75, -D - 0.8, 0.17, 0.07, 0.16, '#b3231f', 10);
  for (const s of [-1, 1]) for (const x of [reach + 0.42]) for (const z of [D + 0.3, D + 1.7]) o.de('aco').cyl(s * x, 0, z, 0.11, 0.11, 1.05, '#d9a514', 10), o.de('borracha').cyl(s * x, 0.62, z, 0.114, 0.114, 0.18, '#17181a', 10);
  return o;
}

/** Uma folha da porta, com o centro embaixo em (0, 0, 0): quadro de aço, telha, faixa translúcida, rodízios. Repetida dez vezes. */
export function buildLeaf(C) {
  const o = new Obra(9), w = LEAF.w, h = LEAF.h, f = C.escuro;
  const panel = (y0, y1, kind, color) => { o.de(kind); o.quad([-w / 2, y0, 0.04], [w / 2, y0, 0.04], [w / 2, y1, 0.04], [-w / 2, y1, 0.04], color).quad([w / 2, y0, -0.04], [-w / 2, y0, -0.04], [-w / 2, y1, -0.04], [w / 2, y1, -0.04], color); };
  panel(0.12, 0.5, 'faixa', '#ffffff'), panel(0.5, 4.35, 'telha', C.porta), panel(4.35, 5.35, 'translucido', '#dfe8e6'), panel(5.35, h, 'telha', C.porta);
  o.de('aco');
  for (const s of [-1, 1]) o.box(s * (w / 2 - 0.05), 0.08, 0, 0.1, h - 0.08, LEAF.t, f);
  for (const y of [0.08, 0.46, 4.3, 5.32, h - 0.12]) o.box(0, y, 0, w, 0.1, LEAF.t, f, 0, true);
  for (const x of [-w / 4, 0, w / 4]) o.box(x, 4.35, 0, 0.05, 1, 0.1, f);
  for (const s of [-1, 1]) o.bar([s * (w / 2 - 0.1), 0.55, -0.05], [-s * (w / 2 - 0.1), 4.3, -0.05], 0.05, f);
  for (const s of [-1, 1]) { o.box(s * (w / 2 - 0.7), 0.02, 0, 0.5, 0.14, 0.15, '#2b2f32'); o.de('inox').tubo([s * (w / 2 - 0.7), 0.1, -0.05], [s * (w / 2 - 0.7), 0.1, 0.05], 0.1, '#9aa1a4', 10, true).de('aco'); }
  o.de('inox').box(w / 2 - 0.3, 1.0, 0.09, 0.04, 0.5, 0.05, '#c3c8ca').box(w / 2 - 0.3, 1.0, -0.09, 0.04, 0.5, 0.05, '#c3c8ca');
  return o;
}

/** Afastamento do centro de cada folha (k = 0 a de fora) para `gap` metros de vão livre de cada lado: a de dentro puxa as outras. */
export const leafX = (k, gap) => G.door / 2 + LEAF.w / 2 - Math.min((k + 1) * LEAF.w, G.door / 2 - gap);

// ------------------------------------------------------------------ interior
function interior(C) {
  const o = new Obra(1.1), IN = W - 0.4, BK = -D + 0.4;
  o.de('piso', true);
  // o piso tem a grade mais fina: é nele que aparecem as sombras dos móveis
  o.passo(0.55).plano(-IN, IN, BK, -8.4, 0.045, '#b9bab4').passo(0.95).plano(-IN, IN, -8.4, D, 0.045, '#b9bab4');
  marcas(o, C);
  // paredes: blocos pintados até 2,6 m, friso, telha por dentro e as faixas translúcidas
  o.passo(1.1);
  const back = (y0, y1, kind, color, x0 = -IN, x1 = IN) => o.de(kind, true).quad([x0, y0, BK], [x1, y0, BK], [x1, y1, BK], [x0, y1, BK], color);
  back(0, 0.42, 'bloco', '#4a5359'), back(0.42, 2.66, 'bloco', '#c9ccc6'), back(2.66, 6.1, 'telha', '#c6cbca'), back(6.1, 7.1, 'telha', '#c6cbca', -IN, -24), back(6.1, 7.1, 'telha', '#c6cbca', 24, IN);
  back(6.1, 7.1, 'translucido', '#e6eeea', -24, 24), back(7.1, roofY(BK), 'telha', '#c6cbca');
  const side = (s, y0, y1, kind, color, z0 = BK, z1 = D - 0.6) => {
    o.de(kind, true);
    const x = s * IN, top = z => y1 ?? roofY(z), q = [[x, y0, z1], [x, y0, z0], [x, top(z0), z0], [x, top(z1), z1]];
    s > 0 ? o.quad(q[1], q[0], q[3], q[2], color) : o.quad(q[0], q[1], q[2], q[3], color);
  };
  // (de frente para o centro: na parede direita a normal é -x)
  o.passo(0.7);
  for (const s of [-1, 1]) {
    side(s, 0, 0.42, 'bloco', '#4a5359'), side(s, 0.42, 2.66, 'bloco', '#c9ccc6'), side(s, 2.66, 5.7, 'telha', '#c6cbca'), side(s, 5.7, 6.9, 'telha', '#c6cbca', BK, -11.6), side(s, 5.7, 6.9, 'telha', '#c6cbca', 11.6, D - 0.6);
    side(s, 5.7, 6.9, 'translucido', '#e6eeea', -11.6, 11.6), side(s, 6.9, null, 'telha', '#c6cbca');
  }
  o.de('pintura', true).box(0, 2.6, BK + 0.03, IN * 2, 0.12, 0.06, C.trim);
  for (const s of [-1, 1]) o.box(s * (IN - 0.03), 2.6, 0, 0.06, 0.12, G.d - 1, C.trim);
  // forro: a própria telha, com as faixas de luz do telhado
  const edges = [-IN, -13.3, -11.9, -0.7, 0.7, 11.9, 13.3, IN];
  o.passo(1.6);
  for (let k = 0; k < edges.length - 1; k++) {
    const x0 = edges[k], x1 = edges[k + 1], roof = (za, zb, kind, c, e = 0) => o.de(kind, true).quad([x0, roofY(za) + e, za], [x1, roofY(za) + e, za], [x1, roofY(zb) + e, zb], [x0, roofY(zb) + e, zb], c);
    if (k % 2 === 0) roof(BK, D - 0.5, 'telha', '#cdd2d1');
    else roof(BK, -10.5, 'telha', '#cdd2d1'), roof(-10.5, 10, 'translucido', '#e6eeea', 0.02), roof(10, D - 0.5, 'telha', '#cdd2d1');
  }
  // testeira da porta por dentro
  o.de('telha', true).quad([IN, G.doorH, D - 0.5], [-IN, G.doorH, D - 0.5], [-IN, roofY(D - 0.5), D - 0.5], [IN, roofY(D - 0.5), D - 0.5], '#c6cbca');
  for (const s of [-1, 1]) o.de('concreto', true).box(s * (W - 1.1), 0, D - 0.52, 1.4, G.doorH, 0.16, '#a8a69f');
  estrutura(o, C);
  luminarias(o);
  oficina(o, C);
  laterais(o, C);
  return o;
}

function marcas(o, C) {
  const y = 0.058, line = (x0, x1, z0, z1, c) => o.plano(x0, x1, z0, z1, y, c), Y = '#e8b412', Wt = '#e6e5dd', R = '#b3231f';
  o.passo(1.2).de('marca', true);
  for (const x of G.bays) {
    line(x - 0.075, x + 0.075, -6.4, D - 0.05, Y), line(x - 1.1, x + 1.1, -6.55, -6.4, Y);
    for (const z of [2.2, 4.8]) line(x - 0.55, x + 0.55, z, z + 0.12, Y);
    // caixa da envergadura, tracejada
    for (let k = 0; k < 11; k++) { const z = -9 + k * 1.9; for (const s of [-1, 1]) line(x + s * 7.95 - 0.05, x + s * 7.95 + 0.05, z, z + 1.1, Wt); }
    for (let k = 0; k < 9; k++) { const u = x - 7.9 + k * 1.86; line(u, u + 1, -9.05, -8.95, Wt); }
  }
  // corredor de pedestres junto às bancadas e a área dos extintores
  o.de('marca', true).plano(-IN_WALK, IN_WALK, -10.75, -9.75, 0.054, mix(C.destaque, '#6d7674', 0.62)), line(-IN_WALK, IN_WALK, -9.75, -9.66, Wt), line(-IN_WALK, IN_WALK, -10.84, -10.75, Wt);
  for (const s of [-1, 1]) { const x = s * 25.75; line(x - 0.8, x + 0.8, 4.6, 4.7, R), line(x - 0.8, x + 0.8, 6.3, 6.4, R), line(x - s * 0.8 - 0.05, x - s * 0.8 + 0.05, 4.6, 6.4, R); for (let k = 0; k < 5; k++) line(x - 0.7, x + 0.7, 4.85 + k * 0.3, 4.95 + k * 0.3, R); }
  o.de('faixa', true).plano(-25.1, 25.1, D - 0.95, D - 0.6, y, '#ffffff');
}
const IN_WALK = 24.4;

function estrutura(o, C) {
  const c = C.aco;
  o.passo(1.8).de('aco', true);
  for (const x of FRAMES) {
    const y = z => roofY(z) - 0.32;
    // pilar do fundo, viga de altura variável, mísulas e pilar da frente (só nas pontas: o vão da porta é livre)
    o.perfil([x, 0, -D + 0.75], [x, 7.5, -D + 0.75], 0.5, 0.3, c, 0.04);
    o.perfil([x, y(-D + 0.6) - 0.16, -D + 0.6], [x, y(-4) - 0.02, -4], 0.95, 0.28, c, 0.04, 0.5), o.perfil([x, y(-4) - 0.02, -4], [x, y(6), 6], 0.5, 0.28, c, 0.04), o.perfil([x, y(6), 6], [x, y(12.4) - 0.14, 12.4], 0.5, 0.28, c, 0.04, 0.85);
    if (Math.abs(x) > 20) o.perfil([x, 0, 12.4], [x, 8.6, 12.4], 0.5, 0.3, c, 0.04);
    o.box(x, 0.045, -D + 0.75, 0.55, 0.04, 0.7, '#4a5359');
    for (const dx of [-0.2, 0.2]) o.passo(9).de('inox', true).cyl(x + dx, 0.08, -D + 1.02, 0.025, 0.025, 0.05, '#8d9498', 6).passo(1.8).de('aco', true);
  }
  // terças
  for (let z = -12.6; z < 12; z += 2.05) o.passo(4.2).box(0, roofY(z) - 0.2, z, G.w - 1, 0.18, 0.07, '#8d979c', 0, true);
  // treliça da porta: banzos, montantes e diagonais
  const zt = 12.9, lo = 7.0, hi = 8.75, n = 18, X = k => -25.6 + 51.2 * k / n;
  for (const y of [lo, hi]) for (const dz of [-0.16, 0.16]) o.box(0, y, zt + dz, 51.4, 0.16, 0.12, c, 0, true);
  o.passo(2.4);
  for (let k = 0; k <= n; k++) { o.box(X(k), lo, zt, 0.11, hi - lo, 0.2, c); if (k < n) k % 2 ? o.bar([X(k), hi, zt], [X(k + 1), lo + 0.1, zt], 0.12, c) : o.bar([X(k), lo + 0.1, zt], [X(k + 1), hi, zt], 0.12, c); }
  // contraventamento e tirantes
  for (const [a, b] of [[-16.8, -8.4], [8.4, 16.8]]) for (const [z0, z1] of [[-12, -4], [-4, 4], [4, 12]]) o.bar([a, roofY(z0) - 0.4, z0], [b, roofY(z1) - 0.4, z1], 0.04, '#8d979c'), o.bar([b, roofY(z0) - 0.4, z0], [a, roofY(z1) - 0.4, z1], 0.04, '#8d979c');
  // instalações: água dos sprinklers (vermelha), eletrocalha e duto de exaustão com grelhas
  o.passo(2.4).de('pintura', true);
  for (const z of [-7, 0, 7]) { o.tubo([-25.8, roofY(z) - 0.85, z], [25.8, roofY(z) - 0.85, z], 0.045, '#a5231e', 6); for (let x = -23; x <= 23; x += 4.6) o.passo(9).cyl(x, roofY(z) - 1.0, z, 0.03, 0.012, 0.13, '#b9bec0', 5).passo(2.4); }
  o.tubo([-25.8, 0.2, -11.9], [-25.8, roofY(-7) - 0.85, -11.9], 0.07, '#a5231e', 8), o.tubo([-25.8, roofY(-7) - 0.85, -11.9], [-25.8, roofY(7) - 0.85, 7], 0.055, '#a5231e', 6);
  o.de('galvanizado', true).box(0, 6.95, -12.2, 51, 0.07, 0.32, '#9ea6a9', 0, true).tubo([-24.5, 7.0, -9.4], [24.5, 7.0, -9.4], 0.3, '#b2b9bb', 12);
  for (let x = -20; x <= 20; x += 8) o.passo(9).box(x, 6.62, -9.4, 0.5, 0.12, 0.3, '#8d9498', 0, true).bar([x + 3, 7.28, -9.4], [x + 3, roofY(-9.4), -9.4], 0.03, '#8d9498').passo(2.4);
}

function luminarias(o) {
  for (const x of LAMP_X) for (const z of LAMP_Z) {
    const y = 6.55, top = roofY(z) - 0.2;
    o.passo(9).de('aco', true).bar([x, y + 0.45, z], [x, top, z], 0.03, '#2b2f32').cyl(x, y + 0.3, z, 0.13, 0.09, 0.2, '#2b2f32', 10).cyl(x, y, z, 0.4, 0.13, 0.3, '#3a4044', 14);
    o.luz(x, y - 0.03, z, 0.7, 0.7, 30).luz(x, y + 0.6, z, 0.3, 0.3, 7, { n: [0, 1, 0] });     // o refletor deixa passar um pouco para o teto
  }
}

/** Peças repetidas da oficina, no referencial corrente. */
const gaveteiro = (o, x, z, w, h, color, wheels = true) => {
  const y = wheels ? 0.18 : 0.045;
  o.passo(1.2).de('pintura', true).box(x, y, z, w, h, 0.5, color);
  const n = Math.round(h / 0.17);
  o.passo(9);
  for (let k = 0; k < n; k++) o.box(x, y + 0.04 + k * (h - 0.06) / n, z + 0.255, w - 0.06, (h - 0.06) / n - 0.025, 0.02, mix(color, '#ffffff', 0.06)), o.de('inox', true).box(x, y + (k + 0.86) * (h - 0.06) / n, z + 0.275, w - 0.16, 0.018, 0.02, '#c8cdcf').de('pintura', true);
  o.de('borracha', true).box(x, y + h, z, w + 0.02, 0.03, 0.52, '#1c1e20');
  if (wheels) for (const dx of [-1, 1]) for (const dz of [-0.17, 0.17]) o.tubo([x + dx * (w / 2 - 0.1), 0.115, z + dz - 0.025], [x + dx * (w / 2 - 0.1), 0.115, z + dz + 0.025], 0.07, '#17181a', 8, true);
};
const extintor = (o, x, z, y = 0.55) => { o.passo(9).de('pintura', true).cyl(x, y, z, 0.09, 0.09, 0.46, '#b3231f', 10).cyl(x, y + 0.46, z, 0.09, 0.03, 0.08, '#b3231f', 10).de('borracha', true).box(x, y + 0.54, z, 0.05, 0.08, 0.14, '#17181a').bar([x + 0.05, y + 0.55, z], [x + 0.12, y + 0.12, z + 0.02], 0.025, '#17181a'); };
const caixa = (o, x, y, z, w, h, d, ry = 0, c = '#a98556') => o.passo(9).de('tecido', true).box(x, y, z, w, h, d, c, ry).box(x, y + 0.001, z, 0.07, h + 0.002, d + 0.004, '#c9b48c', ry);

function oficina(o, C) {
  const z = -D + 0.98, F = 0.045;
  // três bancadas com painel de ferramentas, luz de tarefa e gaveteiros
  for (const x of [-22.4, -19.4, -12.6]) {
    o.passo(0.9).de('aco', true);
    for (const s of [-1, 1]) for (const dz of [-0.36, 0.36]) o.box(x + s * 1.24, F, z + dz, 0.07, 0.86, 0.07, '#4a5359');
    o.box(x, 0.24, z, 2.5, 0.04, 0.74, '#6d767b', 0, true);
    o.de('madeira', true).box(x, 0.9, z, 2.7, 0.07, 0.84, '#a98250', 0, true);
    o.de('aco', true).box(x, 1.3, BKW, 2.6, 1.05, 0.05, '#5d686f');
    o.passo(9).box(x, 2.42, BKW + 0.3, 2.3, 0.07, 0.16, '#2b2f32', 0, true).luz(x, 2.38, BKW + 0.34, 2.1, 0.12, 4.5);
    gaveteiro(o, x + 0.85, z + 0.02, 0.6, 0.6, C.destaque, false);
    caixa(o, x - 0.6, 0.28, z, 0.5, 0.3, 0.45), caixa(o, x - 0.02, 0.28, z + 0.04, 0.42, 0.24, 0.4, 0.2, '#8f9aa0');
  }
  // morsa, furadeira de bancada, peças e bandeja
  o.passo(9).de('aco', true).box(-23.2, 0.97, z + 0.22, 0.16, 0.14, 0.3, '#2f5d8a').box(-23.2, 1.11, z + 0.32, 0.2, 0.1, 0.07, '#2f5d8a').box(-23.2, 1.11, z + 0.16, 0.2, 0.1, 0.07, '#2f5d8a').de('inox', true).tubo([-23.2, 1.06, z + 0.37], [-23.2, 1.06, z + 0.56], 0.016, '#c3c8ca', 6);
  o.de('aco', true).box(-18.7, 0.97, z, 0.32, 0.05, 0.42, '#3a4044').cyl(-18.7, 1.0, z - 0.12, 0.04, 0.04, 0.75, '#aab1b4', 8).box(-18.7, 1.6, z + 0.02, 0.2, 0.26, 0.42, '#2f6b4f').cyl(-18.7, 1.42, z + 0.14, 0.012, 0.03, 0.18, '#c3c8ca', 6);
  o.de('inox', true).box(-12.9, 0.975, z + 0.05, 0.55, 0.03, 0.35, '#aab1b4').de('pintura', true).box(-12.0, 0.975, z + 0.05, 0.42, 0.2, 0.24, '#b3231f').box(-21.8, 0.975, z, 0.36, 0.22, 0.3, '#d9a514');
  // cilindro de hélice em conserto na bancada do meio
  o.de('inox', true).tubo([-19.9, 1.12, z - 0.12], [-19.9, 1.12, z + 0.2], 0.13, '#b2b9bb', 14, true);
  // carrinhos de ferramentas e armários de aço
  gaveteiro(o, -16.6, z + 0.15, 0.95, 0.82, '#a5231e'), gaveteiro(o, -10.2, z + 0.1, 0.95, 0.82, '#a5231e');
  for (const x of [-8.6, -7.6]) { o.passo(1).de('pintura', true).box(x, F, z - 0.1, 0.96, 2.0, 0.55, '#7d8a90'); o.passo(9).box(x - 0.235, F + 0.06, z + 0.182, 0.45, 1.88, 0.02, '#87949a').box(x + 0.235, F + 0.06, z + 0.182, 0.45, 1.88, 0.02, '#87949a').de('inox', true).box(x - 0.04, 1.0, z + 0.2, 0.02, 0.16, 0.03, '#d5dadc').box(x + 0.04, 1.0, z + 0.2, 0.02, 0.16, 0.03, '#d5dadc'); }
  // compressor
  o.de('aco', true).tubo([-15.1, 0.5, z], [-13.95, 0.5, z], 0.3, '#2f5d8a', 14, true).box(-14.55, 0.8, z, 0.5, 0.36, 0.34, '#2b2f32').box(-14.95, 0.045, z, 0.06, 0.3, 0.4, '#2b2f32').box(-14.1, 0.045, z, 0.06, 0.3, 0.4, '#2b2f32').de('borracha', true).tubo([-14.95, 1.0, z + 0.2], [-14.95, 1.0, z + 0.26], 0.2, '#17181a', 12, true);
  // porta de serviço, com barra antipânico
  o.passo(1.2).de('aco', true).box(5.2, F, BKW - 0.02, 1.34, 2.36, 0.12, C.escuro), o.box(5.2, F, BKW + 0.03, 1.06, 2.2, 0.08, '#8fa09b'), o.de('inox', true).passo(9).box(5.2, 1.02, BKW + 0.1, 0.86, 0.07, 0.07, '#c3c8ca');
  extintor(o, 6.35, BKW + 0.16);
  // quadro elétrico e primeiros socorros
  o.passo(9).de('pintura', true).box(3.5, 1.1, BKW + 0.05, 0.75, 1.1, 0.2, '#9aa3a6').box(2.6, 1.35, BKW + 0.03, 0.42, 0.42, 0.14, '#e9ebe8').box(2.6, 1.51, BKW + 0.105, 0.26, 0.08, 0.01, '#2f8a4c').box(2.6, 1.42, BKW + 0.105, 0.08, 0.26, 0.01, '#2f8a4c');
  // porta-paletes com caixas, tambores e pneus
  for (const [x0, x1] of [[8.2, 11], [11.2, 14]]) {
    o.passo(1.4).de('aco', true);
    for (const x of [x0, x1]) for (const dz of [-0.4, 0.4]) o.box(x, F, z + dz, 0.09, 2.7, 0.08, '#2f5d8a');
    for (const y of [1.15, 2.2]) { for (const dz of [-0.42, 0.42]) o.box((x0 + x1) / 2, y, z + dz, x1 - x0, 0.12, 0.06, '#d3761c'); o.de('madeira', true).box((x0 + x1) / 2, y + 0.12, z, x1 - x0 - 0.1, 0.03, 0.9, '#a98b62', 0, true).de('aco', true); }
  }
  caixa(o, 8.8, 1.3, z, 0.8, 0.55, 0.7), caixa(o, 9.8, 1.3, z, 0.75, 0.4, 0.6, 0.1), caixa(o, 10.4, 1.3, z - 0.1, 0.4, 0.5, 0.5, 0, '#8f9aa0'), caixa(o, 9.2, 2.35, z, 1.1, 0.5, 0.75), caixa(o, 10.4, 2.35, z, 0.6, 0.4, 0.6);
  caixa(o, 11.9, 1.3, z, 0.9, 0.6, 0.7), caixa(o, 13.2, 1.3, z, 0.8, 0.45, 0.7, -0.08), caixa(o, 12.4, 2.35, z, 1.3, 0.45, 0.7);
  o.passo(9);
  for (const x of [11.75, 12.45, 13.15]) o.de('borracha', true).tubo([x, 0.42, z - 0.12], [x, 0.42, z + 0.12], 0.3, '#1b1c1e', 14, true).de('inox', true).tubo([x, 0.42, z - 0.13], [x, 0.42, z + 0.13], 0.13, '#aab1b4', 10, true);
  for (const [x, c] of [[8.75, '#2f5d8a'], [9.45, '#2f5d8a'], [10.2, '#b3231f']]) o.de('aco', true).cyl(x, F, z, 0.29, 0.29, 0.86, c, 14).cyl(x, 0.32, z, 0.305, 0.305, 0.03, c, 14).cyl(x, 0.6, z, 0.305, 0.305, 0.03, c, 14);
  escritorio(o, C);
}
const BKW = -D + 0.46;
export const OFFICE = Object.freeze({ x0: 16.6, x1: 25.4, z1: -11.0, h: 2.9 });

/** Sala da manutenção: divisória com vidro, luz acesa por dentro. */
function escritorio(o, C) {
  const { x0, x1, z1, h } = OFFICE, z0 = -D + 0.4, w = x1 - x0, cx = (x0 + x1) / 2;
  o.passo(0.9).de('pintura', true);
  o.box(cx, h, (z0 + z1) / 2, w + 0.3, 0.16, z1 - z0 + 0.3, C.escuro, 0, true);
  o.box(cx + 0.7, 0.045, z1, w - 1.4, 0.98, 0.1, '#dfe0da'), o.box(cx + 0.7, 2.45, z1, w - 1.4, h - 2.45, 0.1, '#dfe0da');
  o.box(x0, 0.045, (z0 + z1) / 2, 0.1, h - 0.045, z1 - z0, '#dfe0da'), o.box(x1, 0.045, (z0 + z1) / 2, 0.1, h - 0.045, z1 - z0, '#dfe0da');
  o.de('aco', true).passo(3);
  for (let k = 0; k <= 5; k++) o.box(x0 + 1.4 + (w - 1.4) * k / 5, 1.0, z1, 0.07, 1.48, 0.13, C.escuro);
  o.box(cx + 0.7, 1.0, z1, w - 1.4, 0.06, 0.14, C.escuro), o.box(cx + 0.7, 2.42, z1, w - 1.4, 0.06, 0.14, C.escuro);
  o.box(x0 + 0.7, 0.045, z1, 1.4, h - 0.05, 0.08, '#dfe0da'), o.box(x0 + 0.7, 0.05, z1 + 0.03, 1.0, 2.15, 0.09, C.destaque), o.de('inox', true).box(x0 + 1.1, 1.02, z1 + 0.1, 0.12, 0.03, 0.05, '#d5dadc');
  o.de('madeira', true).passo(9).box(cx + 1.4, 0.74, -D + 1.15, 2.2, 0.05, 0.8, '#b08a5a', 0, true), o.de('borracha', true).box(cx + 1.4, 0.8, -D + 1.0, 0.6, 0.38, 0.04, '#121315').box(cx + 1.4, 0.45, -D + 1.9, 0.5, 0.08, 0.5, '#22262a').box(cx + 1.4, 0.6, -D + 2.12, 0.46, 0.5, 0.06, '#22262a');
  o.luz(cx, h - 0.06, (z0 + z1) / 2, 4, 0.3, 14);
}

function laterais(o, C) {
  // esquerda: fonte externa (GPU), garfo de reboque na parede, carretel de mangueira e extintores
  o.passo(1).de('pintura', true).box(-25.35, 0.38, 9.6, 1.1, 0.85, 1.9, '#d9a514'), o.passo(9).box(-25.35, 1.23, 9.6, 1.14, 0.05, 1.94, '#2b2f32').de('borracha', true);
  for (let k = 0; k < 6; k++) o.box(-24.79, 0.6 + k * 0.08, 9.3, 0.02, 0.035, 0.8, '#17181a');
  for (const dx of [-0.42, 0.42]) for (const dz of [-0.62, 0.62]) o.tubo([-25.35 + dx - 0.05, 0.24, 9.6 + dz], [-25.35 + dx + 0.05, 0.24, 9.6 + dz], 0.2, '#17181a', 10, true);
  o.de('aco', true).bar([-25.35, 0.35, 8.6], [-25.35, 0.3, 7.6], 0.06, '#3a4044').de('borracha', true).bar([-24.78, 0.95, 10.2], [-24.7, 0.3, 10.35], 0.05, '#17181a').bar([-24.7, 0.3, 10.35], [-24.8, 0.9, 10.45], 0.05, '#17181a');
  o.de('pintura', true).tubo([-26.35, 1.35, -7], [-26.35, 1.35, -2.6], 0.045, '#d9a514', 8).bar([-26.35, 1.35, -2.6], [-26.2, 1.35, -2.1], 0.08, '#d9a514').de('aco', true);
  for (const z of [-6, -3.6]) o.box(-26.45, 1.25, z, 0.25, 0.06, 0.06, '#4a5359');
  for (const s of [-1, 1]) {
    for (const z of [5.1, 5.9]) extintor(o, s * 26.3, z);
    o.passo(9).de('pintura', true).tubo([s * 26.3, 1.55, 2.6], [s * 26.5, 1.55, 2.6], 0.36, '#a5231e', 16, true).de('borracha', true).tubo([s * 26.26, 1.55, 2.6], [s * 26.4, 1.55, 2.6], 0.27, '#22262a', 14, true);
  }
  // direita: escada-plataforma, macacos, calços e tambor de estopa
  const x = 25.1, z = 8;
  o.de('pintura', true).passo(9);
  for (const dx of [-0.42, 0.42]) { o.bar([x + dx, 0.12, z + 1.2], [x + dx, 2.0, z - 0.1], 0.06, '#d9a514').bar([x + dx, 0.12, z - 1.0], [x + dx, 3.0, z - 1.0], 0.05, '#d9a514').bar([x + dx, 2.0, z - 0.1], [x + dx, 3.0, z - 0.1], 0.05, '#d9a514').bar([x + dx, 3.0, z - 0.1], [x + dx, 3.0, z - 1.0], 0.05, '#d9a514').bar([x + dx, 0.12, z + 1.2], [x + dx, 0.12, z - 1.0], 0.06, '#d9a514').bar([x + dx, 1.1, z + 1.35], [x + dx, 3.0, z - 0.1], 0.04, '#d9a514'); }
  o.de('galvanizado', true);
  for (let k = 1; k < 7; k++) o.box(x, 0.12 + k * 0.29, z + 1.2 - k * 0.2, 0.84, 0.035, 0.24, '#aab1b4', 0, true);
  o.box(x, 2.0, z - 0.55, 0.88, 0.05, 0.95, '#aab1b4', 0, true);
  o.de('borracha', true);
  for (const dx of [-0.46, 0.46]) for (const dz of [-0.9, 1.1]) o.tubo([x + dx - 0.03, 0.1, z + dz], [x + dx + 0.03, 0.1, z + dz], 0.09, '#17181a', 8, true);
  for (const [jx, jz] of [[25.6, -2.4], [25.6, -3.8], [25.6, -5.2]]) {
    o.de('pintura', true);
    for (let k = 0; k < 3; k++) { const a = k / 3 * 6.283 + 0.4; o.bar([jx, 1.0, jz], [jx + Math.sin(a) * 0.45, 0.05, jz + Math.cos(a) * 0.45], 0.05, '#2f5d8a'); }
    o.cyl(jx, 0.3, jz, 0.08, 0.08, 0.85, '#2f5d8a', 8).de('inox', true).cyl(jx, 1.15, jz, 0.04, 0.04, 0.3, '#c3c8ca', 8);
  }
  o.de('pintura', true).cyl(25.9, 0.045, 11.1, 0.27, 0.27, 0.75, '#6b7479', 12).cyl(25.9, 0.79, 11.1, 0.28, 0.2, 0.08, '#4a5359', 12);
  for (const bx of G.bays) for (const s of [-1, 1]) o.passo(9).de('pintura', true).box(bx + s * 0.9, 0.045, 9.4, 0.32, 0.14, 0.12, '#d9a514').box(bx + s * 0.9, 0.045, 9.65, 0.32, 0.14, 0.12, '#d9a514').bar([bx + s * 0.9, 0.1, 9.4], [bx + s * 0.9, 0.1, 9.65], 0.025, '#e6e5dd');
}

/** Discos de luz acesos (malha própria, sem iluminação): [x, y, z, meia largura x, meia largura z]. */
export const hangarLamps = () => [
  ...LAMP_X.flatMap(x => LAMP_Z.map(z => [x, 6.545, z, 0.36, 0.36])),
  ...[-22.4, -19.4, -12.6].map(x => [x, 2.415, BKW + 0.3, 1.1, 0.06]), [21, OFFICE.h - 0.03, -12.3, 2, 0.15],
];
/** Luminárias de fora, acesas só à noite. */
export const hangarNightLamps = () => [
  ...[-1, 1].flatMap(s => [-8, 2, 11].map(z => [s * (W + 0.13), 5.245, z, 0.08, 0.2])),
  ...[-21, -7, 5.2, 21].map(x => [x, x === 5.2 ? 3.095 : 5.245, -D - 0.13, 0.2, 0.08]), ...[-24, -16, -8, 0, 8, 16, 24].map(x => [x, 7.415, D + 1.75, 0.2, 0.07]),
];
/** Obstáculos do interior e dos bolsões da porta: [x, z, meia largura, meia profundidade, altura]. */
export const HANGAR_BLOCKS = Object.freeze([
  [-17.2, -D + 1, 9.4, 0.55, 1.6], [11.1, -D + 1, 3, 0.5, 2.7], [(OFFICE.x0 + OFFICE.x1) / 2, (-D + OFFICE.z1) / 2, 4.5, 1.55, 3], [-25.4, 9.6, 0.65, 1.05, 1.3], [25.1, 8.1, 0.55, 1.35, 3], [25.6, -3.8, 0.4, 1.8, 1.4],
]);
