import { Color } from 'three';
import { Obra } from './Obra.js';
import { SHOP as S, FRONT } from './AirportLayout.js';

/**
 * Showroom da loja de aviões: laje em balanço com forro de madeira, vidro do piso ao teto para o pátio e para a rua, empena de
 * concreto, parede de ripas, nuvens de madeira com luz indireta, galeria dos três modelos, balcão e lounge.
 *
 * Só geometria (ver HangarModel.js). x: largura; z: -14 é a entrada, do lado da cidade; +14 a vitrine do pátio.
 * Mudou algo aqui: rodar `node tools/assar_luz_aeroporto.mjs`.
 */
const W = S.w / 2, D = S.d / 2, H = 5.9;                // H: vidro e pé-direito até as vigas
const DESK = S.desk.v - (FRONT - S.d / 2);               // balcão no referencial do prédio
export const SHOP_SALA = Object.freeze({ caixa: [W, 5.6, D], grade: [5, 7, 0.9, 0.05], vaos: [0.15, H, 0.15, H] });
const FL = 0.045;
const mix = (a, b, t) => '#' + new Color(a).lerp(new Color(b), t).getHexString();
export const shopColors = site => ({ destaque: site.accent, trim: site.trim, escuro: '#24292d', madeira: '#8a5c36', clara: '#b98c5c' });

/** Totens da galeria: [x, z, rumo da frente]. */
export const STATIONS = Object.freeze([[-14.6, -8.2, 2.35], [-16.6, -1.6, 2.0], [-14.6, 5.2, 1.65]]);
export const PANEL = Object.freeze({ w: 3.9, h: 2.4, y: 1.75 });
export const WALL = Object.freeze({ w: 10.5, h: 4.3, z: D - 4.2 });
const LINES_X = [-17.5, -12.5, 7.5, 12.5, 17.5], LINES_Z = [-10.5, -3.5, 3.5, 10.5];
const RAFTS = [[0, -5.2, 8.6, 8.4], [-15.2, -1.5, 9.6, 17], [14.6, -5.6, 9.8, 10.4]];
const PLANTS = [[-20.4, 11.6, 1.15], [20.4, 11.6, 1.1], [20.6, -12.4, 1], [5.2, 11.9, 0.95]];
const TABLES = [[11.2, 4.6], [16.6, 6.4]];

/** @returns [casca, interior] */
export function buildShop(C) { return [casca(C), interior(C)]; }

function casca(C) {
  const o = new Obra(1.8);
  // empenas: concreto à esquerda, avançando como uma lâmina; painel escuro à direita
  o.de('concreto').box(-W - 0.02, 0, -1.2, 0.36, H + 0.35, S.d + 3.4, '#a7a59e');
  o.de('painel').box(W + 0.02, 0, 0, 0.36, H + 0.35, S.d - 0.1, C.escuro);
  // laje em balanço: forro de madeira embaixo, testeira metálica e o filete aceso
  const x = W + 1.9, z0 = -D - 3.6, z1 = D + 2.6, y = H + 0.3;
  o.de('madeira').passo(1.3).plano(-x + 0.2, x - 0.2, z0 + 0.2, -D + 0.1, y, C.madeira, false).plano(-x + 0.2, x - 0.2, D - 0.1, z1 - 0.2, y, C.madeira, false);
  for (const s of [-1, 1]) s > 0 ? o.plano(W, x - 0.2, -D + 0.1, D - 0.1, y, C.madeira, false) : o.plano(-x + 0.2, -W, -D + 0.1, D - 0.1, y, C.madeira, false);
  o.de('aco').passo(2.4);
  o.box(0, y - 0.04, z0 + 0.1, x * 2, 1.24, 0.2, C.escuro, 0, true).box(0, y - 0.04, z1 - 0.1, x * 2, 1.24, 0.2, C.escuro, 0, true);
  for (const s of [-1, 1]) o.box(s * (x - 0.1), y - 0.04, (z0 + z1) / 2, 0.2, 1.24, z1 - z0 - 0.4, C.escuro, 0, true);
  o.de('concreto').plano(-x + 0.2, x - 0.2, z0 + 0.2, z1 - 0.2, y + 1.0, '#8f9190');
  o.de('aco').passo(9);
  for (const px of [-9, 3, 12]) o.box(px, y + 1.0, 3, 2.2, 0.9, 1.5, '#9aa1a3');
  o.passo(2.4).de('latao').box(0, y - 0.05, z0 - 0.01, x * 2, 0.05, 0.03, '#a8854a');
  // pilares de aço das varandas
  o.de('aco');
  for (const px of [-19.8, -6.6, 6.6, 19.8]) { o.cyl(px, 0, z1 - 0.75, 0.13, 0.13, y, C.escuro, 12); if (Math.abs(px) > 7) o.cyl(px, 0, z0 + 0.75, 0.13, 0.13, y, C.escuro, 12); }
  // esquadrias: montantes e travessas dos dois lados; soleira
  o.passo(3);
  for (const s of [-1, 1]) for (let k = 0; k <= 20; k++) {
    const mx = -W + 0.2 + (S.w - 0.4) * k / 20;
    if (s < 0 && Math.abs(mx) < S.door + 0.35) continue;
    o.box(mx, 0.05, s * (D - 0.12), 0.07, H - 0.05, 0.2, C.escuro);
  }
  for (const ty of [0.05, 2.95, H - 0.08]) o.box(0, ty, D - 0.12, S.w - 0.4, 0.09, 0.16, C.escuro, 0, true);
  for (const s of [-1, 1]) for (const ty of [0.05, 2.95]) o.box(s * (S.door + 0.4 + (W - S.door - 0.5) / 2), ty, -D + 0.12, W - S.door - 0.7, 0.09, 0.16, C.escuro, 0, true);
  o.box(0, H - 0.08, -D + 0.12, S.w - 0.4, 0.09, 0.16, C.escuro, 0, true);
  // pórtico da entrada, revestido de madeira por dentro
  const pw = S.door + 0.3, pd = 1.9, pz = -D - pd / 2 + 0.3;
  o.de('aco').passo(1.4);
  for (const s of [-1, 1]) o.box(s * (pw + 0.12), 0, pz, 0.24, 3.4, pd, C.escuro);
  o.box(0, 3.2, pz, pw * 2 + 0.48, 0.42, pd, C.escuro, 0, true);
  o.de('madeira').plano(-pw, pw, pz - pd / 2 + 0.02, pz + pd / 2 - 0.02, 3.19, C.clara, false);
  o.passo(0.6);
  for (const s of [-1, 1]) for (let k = 0; k < 7; k++) o.box(s * (pw - 0.02), 0.12, pz - pd / 2 + 0.16 + k * (pd - 0.3) / 6, 0.07, 3.06, 0.21, C.clara);
  // folhas de vidro da porta automática, recolhidas: só os perfis
  o.de('inox').passo(9);
  for (const s of [-1, 1]) for (const e of [0, 1]) o.box(s * (pw + 0.35 + e * 1.9), 0.08, -D + 0.32, 0.05, 2.85, 0.05, '#b9bec0');
  o.box(0, 2.96, -D + 0.32, 8.8, 0.16, 0.14, '#8f9699');
  // calçadas, com a trilha de chegada mais clara, e floreiras
  o.de('calcada').passo(1.4).plano(-x, -3.2, z0 - 0.6, -D + 0.02, 0.05, '#9a978f').plano(3.2, x, z0 - 0.6, -D + 0.02, 0.05, '#9a978f').plano(-3.2, 3.2, z0 - 0.6, -D + 0.02, 0.05, '#c2bfb6').plano(-x, x, D - 0.02, z1 + 0.2, 0.05, '#9a978f');
  for (const s of [-1, 1]) {
    o.de('concreto').passo(1.4).box(s * 11.5, 0, -D - 2.2, 9, 0.5, 0.9, '#a7a59e');
    o.de('folha').passo(9);
    for (let k = 0; k < 26; k++) { const t = k / 25, a = k * 2.4; tufo(o, s * 11.5 - 4.2 + 8.4 * t, 0.48, -D - 2.2 + Math.sin(a) * 0.22, 0.5 + 0.18 * Math.sin(a * 1.7), a, 5); }
    for (const px of [4.4, 5.6]) o.de('inox').cyl(s * px, 0, -D - 3.4, 0.07, 0.07, 0.95, '#aeb4b6', 10);
  }
  // luzes do balanço: embutidos no forro da varanda (à noite)
  for (const px of [-19, -13.5, -8, 0, 8, 13.5, 19]) o.luz(px, y - 0.02, -D - 1.9, 0.25, 0.25, 13, { channel: 'a' }).luz(px, y - 0.02, D + 1.3, 0.25, 0.25, 11, { channel: 'a' });
  for (const px of [-1.2, 1.2]) o.luz(px, 3.17, pz, 0.2, 0.2, 9, { channel: 'a' });
  return o;
}

/** Touceira: lâminas curvas em volta de um ponto. */
function tufo(o, x, y, z, h, turn, n = 9) {
  for (let k = 0; k < n; k++) {
    const a = turn + k / n * 6.283, lean = 0.35 + 0.25 * ((k * 7) % 5) / 5, c = Math.cos(a), s = Math.sin(a), w = 0.035 + h * 0.035, hh = h * (0.75 + 0.3 * ((k * 3) % 4) / 4);
    const P = (t, side) => { const r = lean * hh * t * t, ww = w * (1 - t * 0.85) * side; return [x + s * r + c * ww, y + hh * (t - 0.22 * t * t * lean), z + c * r - s * ww]; };
    const color = ['#3f6b38', '#4d7a3e', '#345a31'][k % 3];
    for (const [t0, t1] of [[0, 0.55], [0.55, 1]]) o.quad(P(t0, -1), P(t0, 1), P(t1, 1), P(t1, -1), color).quad(P(t0, 1), P(t0, -1), P(t1, -1), P(t1, 1), color);
  }
}

function interior(C) {
  const o = new Obra(1);
  o.inside = true;
  // piso de concreto polido com filetes de latão que levam ao balcão
  o.de('piso', true).passo(0.42).plano(-W + 0.16, W - 0.16, -D, D, FL, '#8f8b84');
  o.de('latao', true).passo(1.5);
  for (const s of [-1, 1]) o.plano(s * 2.7 - 0.02, s * 2.7 + 0.02, -D + 0.3, DESK - 1.4, FL + 0.006, '#b08d52');
  for (let z = -12; z < DESK - 2.4; z += 2.4) o.plano(-0.05, 0.05, z, z + 1.2, FL + 0.006, '#b08d52');
  // paredes: concreto à esquerda, ripas de madeira à direita
  o.passo(0.9).de('concreto', true).quad([-W + 0.17, 0, D], [-W + 0.17, 0, -D], [-W + 0.17, H + 0.3, -D], [-W + 0.17, H + 0.3, D], '#b3b0a8');
  const rx = W - 0.18;
  o.de('pintura', true).quad([rx, 0, -D], [rx, 0, D], [rx, H + 0.3, D], [rx, H + 0.3, -D], '#2b2723');
  o.de('madeira', true).passo(1.6);
  for (let z = -D + 0.3; z < D - 0.2; z += 0.3) o.box(rx - 0.05, 0.12, z, 0.1, H - 0.1, 0.17, mix(C.madeira, C.clara, 0.15 + 0.25 * Math.abs(Math.sin(z * 9.1))));
  o.de('aco', true).box(rx - 0.03, FL, 0, 0.06, 0.09, S.d - 0.4, C.escuro).box(-W + 0.2, FL, 0, 0.05, 0.09, S.d - 0.4, C.escuro);
  forro(o, C);
  galeria(o, C);
  balcao(o, C);
  lounge(o, C);
  return o;
}

function forro(o, C) {
  // laje à vista, escura, com vigas; as nuvens de ripas ficam penduradas nela
  o.passo(1.8).de('pintura', true).plano(-W + 0.16, W - 0.16, -D + 0.1, D - 0.1, H + 0.28, '#777b7c', false);
  o.de('aco', true).passo(2.2);
  for (let x = -16.5; x <= 16.5; x += 5.5) o.perfil([x, H + 0.05, -D + 0.2], [x, H + 0.05, D - 0.2], 0.42, 0.22, '#474d51', 0.035);
  o.de('galvanizado', true).tubo([-20.6, H - 0.15, -12.6], [-20.6, H - 0.15, 12.6], 0.2, '#7e8689', 12).tubo([6.2, H - 0.15, -12.6], [6.2, H - 0.15, 12.6], 0.2, '#7e8689', 12);
  for (const [cx, cz, w, d] of RAFTS) {
    const y = 4.75, x0 = cx - w / 2, z0 = cz - d / 2, n = Math.round(d / 0.34);
    o.de('madeira', true).passo(1.7);
    for (let k = 0; k < n; k++) o.box(cx, y, z0 + (k + 0.5) * d / n, w, 0.16, 0.13, mix(C.madeira, C.clara, 0.35 + 0.3 * Math.abs(Math.sin(k * 5.3))), 0, true);
    o.de('aco', true);
    for (const s of [-1, 1]) o.box(cx, y - 0.02, cz + s * (d / 2 + 0.04), w + 0.16, 0.24, 0.07, C.escuro, 0, true), o.box(cx + s * (w / 2 + 0.04), y - 0.02, cz, 0.07, 0.24, d + 0.02, C.escuro, 0, true);
    for (const sx of [-0.35, 0.35]) for (const sz of [-0.35, 0.35]) o.passo(9).bar([cx + sx * w, y + 0.2, cz + sz * d], [cx + sx * w, H + 0.2, cz + sz * d], 0.02, '#6d767b').passo(1.7);
    // linhas de luz embutidas entre as ripas
    for (const [x, z, l] of embutidas([[cx, cz, w, d]])) o.luz(x, y - 0.02, z, l, 0.1, 19);
    // luz indireta: fita sobre a moldura, virada para a laje
    for (const s of [-1, 1]) o.luz(cx, y + 0.28, cz + s * (d / 2 - 0.1), w, 0.08, 9, { n: [0, 1, 0] }), o.luz(cx + s * (w / 2 - 0.1), y + 0.28, cz, 0.08, d, 9, { n: [0, 1, 0] });
  }
  // luminárias lineares
  for (const [x, z] of linhas()) { o.de('aco', true).passo(2).box(x, 4.42, z, 1.9, 0.09, 0.1, '#1d2023', 0, true).passo(9).bar([x - 0.8, 4.5, z], [x - 0.8, H + 0.2, z], 0.012, '#4a5359').bar([x + 0.8, 4.5, z], [x + 0.8, H + 0.2, z], 0.012, '#4a5359'); o.luz(x, 4.4, z, 1.8, 0.08, 15); }
  // trilhos com spots: galeria, balcão e lounge
  o.de('aco', true).passo(3);
  o.box(-11.2, 4.62, -1.5, 0.05, 0.05, 17, '#16181a', 0, true), o.box(0, 4.62, DESK - 2.6, 9, 0.05, 0.05, '#16181a', 0, true);
  o.passo(9);
  for (const [x, y, z, n] of spots()) {
    o.tubo([x, y + 0.1, z], [x + n[0] * 0.2, y + 0.1 + n[1] * 0.2, z + n[2] * 0.2], 0.055, '#16181a', 10);
    o.luz(x + n[0] * 0.24, y + 0.1 + n[1] * 0.24, z + n[2] * 0.24, 0.09, 0.09, 26, { channel: 'a', n, cone: 9 });
  }
}
export const embutidas = (rafts = RAFTS) => rafts.flatMap(([cx, cz, w, d]) => { const n = Math.round(d / 0.34), rows = Math.max(3, Math.round(d / 2.8)); return Array.from({ length: rows }, (_, k) => [cx, cz - d / 2 + Math.round((k + 0.5) * n / rows) * d / n, w - 1.2]); });
export const linhas = () => LINES_X.flatMap(x => LINES_Z.map(z => [x, z])).filter(([x, z]) => !(x < 0 && z > -11 && z < 4) && !(x > 7 && z < 0 && x < 18));
/** Spots: [x, y, z, direção]. Um par por totem, quatro no balcão, na marca e no lounge. */
export function spots() {
  const out = [], aim = (x, y, z, tx, ty, tz) => { const d = [tx - x, ty - y, tz - z], l = Math.hypot(...d); out.push([x, y, z, d.map(q => q / l)]); };
  for (const [x, z, r] of STATIONS) for (const s of [-1, 1]) aim(-11.2, 4.5, z + s * 1.1, x + Math.cos(r) * s * 1.0, 1.7, z - Math.sin(r) * s * 1.0);
  for (const x of [-3.6, -1.2, 1.2, 3.6]) aim(x, 4.5, DESK - 2.6, x * 0.75, 0.9, DESK);
  for (const x of [-3, 0, 3]) aim(x, 4.5, DESK - 2.6, x, 3.0, WALL.z);
  for (const [x, z] of [[11.6, -7.2], [16.4, -7.2], [14, -3.4]]) aim(x, 4.5, z, x, 0, z + 0.6);
  return out;
}

function galeria(o, C) {
  for (const [x, z, r] of STATIONS) {
    o.at(x, z, r);
    // base de concreto, montantes, caixa do painel com moldura e mesa de consulta inclinada
    o.de('concreto', true).passo(0.7).box(0, FL, 0, 4.5, 0.16, 1.5, '#8f8d87');
    o.de('latao', true).passo(2).box(0, FL + 0.16, 0.74, 4.5, 0.012, 0.02, '#b08d52');
    o.de('aco', true).passo(1.4);
    for (const s of [-1, 1]) o.box(s * (PANEL.w / 2 + 0.07), 0.2, -0.15, 0.09, 2.95, 0.16, '#1c1f22');
    o.box(0, PANEL.y - PANEL.h / 2 - 0.07, -0.15, PANEL.w + 0.1, 0.07, 0.16, '#1c1f22', 0, true), o.box(0, PANEL.y + PANEL.h / 2, -0.15, PANEL.w + 0.1, 0.07, 0.16, '#1c1f22', 0, true);
    o.de('madeira', true).box(0, PANEL.y - PANEL.h / 2, -0.17, PANEL.w, PANEL.h, 0.1, C.madeira);
    o.de('aco', true).passo(9).box(1.35, 0.2, 0.48, 0.1, 0.85, 0.1, '#1c1f22').quad([1.02, 1.0, 0.68], [1.68, 1.0, 0.68], [1.68, 1.2, 0.3], [1.02, 1.2, 0.3], '#1c1f22').quad([1.68, 0.96, 0.68], [1.02, 0.96, 0.68], [1.02, 1.16, 0.3], [1.68, 1.16, 0.3], '#1c1f22').quad([1.02, 0.96, 0.68], [1.68, 0.96, 0.68], [1.68, 1.0, 0.68], [1.02, 1.0, 0.68], '#1c1f22');
    o.at(0, 0);
  }
  // hélice de três pás num pedestal, junto à vitrine do pátio: a peça de exposição da casa
  const x = -8.6, z = 9.6;
  o.de('concreto', true).passo(0.7).cyl(x, FL, z, 0.75, 0.75, 0.34, '#8f8d87', 24);
  o.de('aco', true).passo(9).cyl(x, 0.38, z, 0.07, 0.05, 1.35, '#1c1f22', 10).de('inox', true).tubo([x, 1.78, z + 0.14], [x, 1.78, z - 0.2], 0.15, '#c3c8ca', 16, true);
  for (let k = 0; k < 3; k++) {
    const a = k / 3 * 6.283 + 0.35, c = Math.cos(a), s = Math.sin(a), P = (r, w, e) => [x + s * r + c * w, 1.78 + c * r - s * w, z - 0.03 + e], R = [[0.1, 0.05, 0.05], [0.35, 0.1, 0.045], [0.75, 0.11, 0.025], [1.0, 0.07, 0.01]];
    for (let j = 0; j < 3; j++) {
      const [r0, w0, t0] = R[j], [r1, w1, t1] = R[j + 1], col = j === 2 ? '#d9a514' : '#1f2326';
      o.de(j === 2 ? 'pintura' : 'aco', true).quad(P(r0, w0, t0), P(r0, -w0, -t0), P(r1, -w1, -t1), P(r1, w1, t1), col).quad(P(r0, -w0, -t0 - 0.02), P(r0, w0, t0 - 0.02), P(r1, w1, t1 - 0.02), P(r1, -w1, -t1 - 0.02), col);
    }
  }
}

function balcao(o, C) {
  const z = DESK, { w, d } = S.desk;
  // balcão: frente de ripas, tampo de pedra, rodapé recuado com filete de luz
  o.de('aco', true).passo(0.8).box(0, FL, z + 0.04, w - 0.3, 0.1, d - 0.24, '#16181a');
  o.de('madeira', true).box(0, 0.145, z + 0.02, w - 0.08, 0.86, d - 0.12, mix(C.madeira, '#1a120b', 0.35));
  o.passo(1.2);
  for (let k = 0; k < 34; k++) o.box(-w / 2 + 0.1 + k * (w - 0.2) / 33, 0.16, z - d / 2 + 0.05, 0.085, 0.84, 0.06, mix(C.madeira, C.clara, 0.4 + 0.25 * Math.sin(k * 4.7)));
  o.de('pintura', true).passo(0.8).box(0, 1.005, z, w + 0.2, 0.07, d + 0.2, '#dcd8ce', 0, true);
  o.de('aco', true).passo(9).box(1.4, 1.075, z + 0.18, 0.22, 0.02, 0.16, '#1c1f22').box(1.4, 1.09, z + 0.2, 0.04, 0.16, 0.03, '#1c1f22').box(1.4, 1.2, z + 0.18, 0.62, 0.36, 0.03, '#111315');
  o.box(-1.7, 1.075, z - 0.1, 0.3, 0.02, 0.22, '#e6e3da').box(-1.68, 1.095, z - 0.1, 0.28, 0.015, 0.2, C.destaque).box(-1.25, 1.075, z - 0.12, 0.16, 0.1, 0.12, '#1c1f22');
  // três pendentes sobre o balcão
  for (const x of [-1.6, 0, 1.6]) { o.de('aco', true).bar([x, 2.32, z - 0.1], [x, 4.7, z - 0.1], 0.012, '#1c1f22').de('latao', true).cyl(x, 2.06, z - 0.1, 0.17, 0.05, 0.26, '#a8854a', 14); o.luz(x, 2.06, z - 0.1, 0.22, 0.22, 7, { channel: 'a' }); }
  // parede de fundo: painel escuro com moldura de madeira, aparador e o rasgo de luz no alto
  const { w: ww, h, z: wz } = WALL;
  o.de('pintura', true).passo(0.8).box(0, FL, wz, ww - 2.4, h, 0.22, '#1f262b');
  o.de('madeira', true).passo(1.2);
  for (const s of [-1, 1]) { o.box(s * (ww / 2 - 0.6), FL, wz + 0.02, 1.2, h, 0.2, '#2b2018'); for (let k = 0; k < 6; k++) o.box(s * (ww / 2 - 1.1 + k * 0.2), FL, wz - 0.12, 0.11, h, 0.06, mix(C.madeira, C.clara, 0.3 + 0.2 * Math.sin(k * 3.1))); }
  o.de('aco', true).box(0, h + FL, wz + 0.02, ww + 0.1, 0.1, 0.62, '#16181a', 0, true);
  o.luz(0, h - 0.02, wz - 0.18, ww - 0.4, 0.05, 6, { channel: 'a', n: [0, -0.96, 0.28] });
  o.de('madeira', true).passo(1.2).box(0, 0.12, wz - 0.4, 5.6, 0.62, 0.5, mix(C.madeira, C.clara, 0.3)), o.de('pintura', true).box(0, 0.74, wz - 0.4, 5.7, 0.04, 0.54, '#dcd8ce', 0, true);
  o.de('aco', true).passo(9);
  for (let k = -2; k <= 2; k++) o.box(k * 1.12, 0.14, wz - 0.655, 0.012, 0.58, 0.01, '#16181a');
  // as costas, voltadas para o pátio: ripas de ponta a ponta e a marca iluminada
  o.de('madeira', true).passo(1.2);
  for (let k = 0; k <= 34; k++) o.box(-ww / 2 + 0.12 + k * (ww - 0.24) / 34, FL, wz + 0.17, 0.2, h, 0.07, mix(C.madeira, C.escuro, 0.25 + 0.2 * Math.sin(k * 2.7)));
  o.luz(0, h - 0.02, wz + 0.42, ww - 0.4, 0.05, 6, { channel: 'a', n: [0, -0.96, -0.28] });
  // livros, capacete de voo e um vaso
  for (let k = 0; k < 7; k++) o.de('pintura', true).box(-2.2 + k * 0.055, 0.78, wz - 0.4, 0.045, 0.24 + 0.04 * (k % 3), 0.2, ['#7d2f2a', '#e0dccf', C.destaque, '#2b3a45', '#b08d52'][k % 5]);
  o.de('pintura', true).cyl(2.2, 0.78, wz - 0.4, 0.09, 0.13, 0.26, '#e6e3da', 12).de('folha', true); tufo(o, 2.2, 1.02, wz - 0.4, 0.5, 0.4, 8);
}

function sofa(o, x, z, rot, w, C) {
  o.at(x, z, rot);
  const c = '#4c535a', hi = '#59616a';
  o.de('madeira', true).passo(9);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) o.box(sx * (w / 2 - 0.12), FL, sz * 0.32, 0.05, 0.13, 0.05, '#2b2018');
  o.de('tecido', true).passo(0.7).box(0, 0.17, 0, w, 0.2, 0.86, c, 0, true).box(0, 0.37, -0.36, w, 0.44, 0.2, c);
  for (const s of [-1, 1]) o.box(s * (w / 2 - 0.09), 0.37, 0.02, 0.18, 0.24, 0.84, c);
  const n = Math.round((w - 0.36) / 0.75), cw = (w - 0.4) / n;
  for (let k = 0; k < n; k++) { const cx = -w / 2 + 0.2 + (k + 0.5) * cw; almofada(o, cx, 0.37, 0.09, cw - 0.03, 0.15, 0.68, hi), almofada(o, cx, 0.5, -0.2, cw - 0.04, 0.36, 0.17, hi); }
  almofada(o, -w / 2 + 0.36, 0.52, -0.04, 0.36, 0.34, 0.12, C.destaque);
  o.at(0, 0);
}
/** Almofada: caixa com as quinas chanfradas. */
function almofada(o, x, y, z, w, h, d, color) {
  const b = Math.min(w, h, d) * 0.28, X = w / 2, Z = d / 2;
  const ring = (e, yy) => [[x - X + e, yy, z + Z - e], [x + X - e, yy, z + Z - e], [x + X - e, yy, z - Z + e], [x - X + e, yy, z - Z + e]], R = [ring(b, y), ring(0, y + b), ring(0, y + h - b), ring(b, y + h)];
  for (let j = 0; j < 3; j++) for (let k = 0; k < 4; k++) o.quad(R[j][k], R[j][(k + 1) % 4], R[j + 1][(k + 1) % 4], R[j + 1][k], color);
  o.quad(...R[3], color);
}
function cadeira(o, x, z, rot, C) {
  o.at(x, z, rot).de('aco', true).passo(9);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) o.bar([sx * 0.14, 0.44, sz * 0.14], [sx * 0.24, FL, sz * 0.24], 0.026, '#1c1f22');
  o.de('tecido', true); almofada(o, 0, 0.42, 0, 0.5, 0.09, 0.48, '#6e6256'); almofada(o, 0, 0.56, -0.23, 0.46, 0.34, 0.08, '#6e6256');
  o.at(0, 0);
}

function lounge(o, C) {
  o.de('tecido', true).passo(0.7).plano(10, 18.2, -10.2, -3.2, FL + 0.014, '#8b8272').passo(2);
  for (const s of [-1, 1]) o.plano(10.15, 18.05, -6.7 + s * 3.35 - 0.05, -6.7 + s * 3.35 + 0.05, FL + 0.02, '#5b554b');
  sofa(o, 14.1, -9.1, 0, 3.1, C), sofa(o, 14.1, -4.3, Math.PI, 3.1, C), sofa(o, 10.9, -6.7, Math.PI / 2, 1.1, C), sofa(o, 17.4, -6.7, -Math.PI / 2, 1.1, C);
  // mesa de centro: tampo de madeira sobre base de aço, revistas e bandeja
  o.de('aco', true).passo(0.8).box(14.1, FL, -6.7, 1.0, 0.28, 0.4, '#1c1f22').de('madeira', true).box(14.1, 0.33, -6.7, 1.7, 0.06, 0.85, C.clara, 0, true);
  o.de('pintura', true).passo(9).box(13.7, 0.39, -6.6, 0.24, 0.02, 0.32, '#e0dccf', 0.2).box(13.72, 0.41, -6.62, 0.23, 0.015, 0.31, C.destaque, -0.1).cyl(14.5, 0.39, -6.75, 0.13, 0.15, 0.06, '#dcd8ce', 14);
  // mesas de negociação perto da vitrine
  for (const [x, z] of TABLES) {
    o.de('aco', true).passo(9).cyl(x, FL, z, 0.34, 0.32, 0.03, '#1c1f22', 18).cyl(x, 0.07, z, 0.045, 0.045, 0.66, '#1c1f22', 10);
    o.de('madeira', true).cyl(x, 0.73, z, 0.6, 0.62, 0.035, C.clara, 26).de('pintura', true).box(x - 0.15, 0.768, z + 0.05, 0.3, 0.012, 0.22, '#e6e3da', 0.4).box(x + 0.22, 0.768, z - 0.1, 0.24, 0.015, 0.17, '#1c1f22', -0.5);
    for (let k = 0; k < 3; k++) { const a = k / 3 * 6.283 + x; cadeira(o, x + Math.sin(a) * 0.92, z + Math.cos(a) * 0.92, a + Math.PI, C); }
  }
  // café: aparador na parede de ripas, com máquina e xícaras
  o.de('madeira', true).passo(0.9).box(21.05, FL, 1.2, 0.62, 0.86, 3.0, '#2b2018').de('pintura', true).box(21.03, 0.905, 1.2, 0.68, 0.045, 3.1, '#dcd8ce', 0, true);
  o.de('inox', true).passo(9).box(21.1, 0.95, 0.5, 0.42, 0.4, 0.5, '#b9bec0').de('borracha', true).box(20.88, 0.98, 0.5, 0.04, 0.24, 0.4, '#121315');
  for (let k = 0; k < 5; k++) o.de('pintura', true).cyl(20.95 + 0.1 * (k % 2), 0.95, 1.3 + k * 0.13, 0.03, 0.04, 0.075, '#e9e6de', 10);
  o.de('aco', true).box(21.55, 1.75, 1.2, 0.3, 0.05, 2.8, '#1c1f22', 0, true).luz(21.3, 1.72, 1.2, 0.08, 2.6, 5, { channel: 'a' });
  // vasos
  for (const [x, z, k] of PLANTS) { o.de('concreto', true).passo(9).cyl(x, FL, z, 0.3 * k, 0.4 * k, 0.62 * k, '#77756f', 16).de('folha', true); tufo(o, x, 0.62 * k, z, 1.5 * k, x, 13), tufo(o, x, 0.62 * k, z, 1.0 * k, x + 1, 9); }
  // organizador de folhetos junto à entrada
  o.de('aco', true).passo(9).box(4.6, FL, -11.6, 0.5, 1.35, 0.06, '#1c1f22').box(4.6, FL, -11.6, 0.55, 0.03, 0.4, '#1c1f22');
  for (let k = 0; k < 3; k++) o.box(4.6, 0.55 + k * 0.28, -11.68, 0.42, 0.03, 0.12, '#1c1f22'), o.de('pintura', true).box(4.5, 0.58 + k * 0.28, -11.68, 0.15, 0.2, 0.03, ['#e0dccf', C.destaque, '#d9a514'][k]).box(4.7, 0.58 + k * 0.28, -11.68, 0.15, 0.2, 0.03, [C.destaque, '#e0dccf', '#2b3a45'][k]).de('aco', true);
}

/** Superfícies acesas (sem iluminação): [x, y, z, meia largura x, meia largura z, para cima?, destaque?]. */
export const shopLamps = () => [
  ...embutidas().map(([x, z, l]) => [x, 4.765, z, l / 2, 0.045]), ...linhas().map(([x, z]) => [x, 4.415, z, 0.9, 0.035]), ...[-1.6, 0, 1.6].map(x => [x, 2.065, DESK - 0.1, 0.13, 0.13, false, true]),
  ...RAFTS.flatMap(([cx, cz, w, d]) => [-1, 1].flatMap(s => [[cx, 4.93, cz + s * (d / 2 - 0.06), w / 2, 0.03, true], [cx + s * (w / 2 - 0.06), 4.93, cz, 0.03, d / 2, true]])),
  [0, WALL.h + 0.03, WALL.z - 0.2, WALL.w / 2 - 0.2, 0.03, false, true], [21.5, 1.745, 1.2, 0.05, 1.3, false, true],
];
export const shopNightLamps = () => [...[-1.2, 1.2].map(x => [x, 3.18, -D - 0.65, 0.1, 0.1]), ...[-19, -13.5, -8, 0, 8, 13.5, 19].flatMap(x => [[x, H + 0.29, -D - 1.9, 0.12, 0.12], [x, H + 0.29, D + 1.3, 0.12, 0.12]])];
/** Obstáculos: [x, z, meia largura, meia profundidade, altura, rumo]. */
export const SHOP_BLOCKS = Object.freeze([
  ...STATIONS.map(([x, z, r]) => [x, z, 2.2, 0.7, 3, r]), [-8.6, 9.6, 0.75, 0.75, 1.9, 0], [0, WALL.z - 0.1, WALL.w / 2, 0.4, WALL.h, 0],
  [14.1, -9.1, 1.55, 0.45, 0.8, 0], [14.1, -4.3, 1.55, 0.45, 0.8, 0], [10.9, -6.7, 0.45, 0.55, 0.8, 0], [17.4, -6.7, 0.45, 0.55, 0.8, 0], [14.1, -6.7, 0.85, 0.43, 0.4, 0],
  ...TABLES.map(([x, z]) => [x, z, 0.6, 0.6, 0.8, 0]), [21.1, 1.2, 0.35, 1.5, 1, 0], ...PLANTS.map(([x, z, k]) => [x, z, 0.4 * k, 0.4 * k, 1.5, 0]),
]);
