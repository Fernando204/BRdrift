import { BoxGeometry, PlaneGeometry, SphereGeometry, TorusGeometry, BufferGeometry, Float32BufferAttribute } from 'three';
import { PartBatch, hipRoof, catenary } from './RestaurantKit.js';
import { ATLAS, atlasUV } from './RestaurantSigns.js';
import { siteLayout, diningTables, WALL, BAY_W, BAY_D } from './RestaurantSites.js';

/**
 * Monta um restaurante (o exterior sempre; o salão por dentro só quando o jogador chega perto, ver RestaurantDistrict).
 *
 * A aparência sai de três camadas:
 *  1. a categoria (LOOK): material e cor da fachada, tipo de janela, telhado, toldo, varanda e os detalhes daquele tipo
 *     de comida (forno a lenha da pizzaria, lanternas e noren do japonês, drive-thru e totem do fast-food...);
 *  2. o estilo da cidade (STYLE): casarão caiado com barrado em Jua, chalé de madeira sobre pedra em Tupi, tijolo e chapa
 *     no porto de Maracá, floreiras e pérgolas em Pitanga, deque, palmeiras e guarda-sóis de palha na Enseada;
 *  3. a marca (cores e logotipo): placa, totem, toldo, faixas, cadeiras, balcão, cardápio.
 *
 * Tudo no referencial do terreno (x = u, z = v, y para cima a partir do piso Y).
 */
const LOOK = {
  hamburgueria: { facade: ['brick', '#a9553f'], side: ['paint', '#45474d'], trim: '#1b1b1d', roof: 'flat', win: 'industrial', awning: 'canopy', terrace: 'stools', chimney: 'pipe', floor: ['inWood', '#8a5a3b'] },
  pizzaria: { facade: ['paint', '#f2e2c2'], side: ['paint', '#ead7b0'], trim: 'main', roof: 'hip', win: 'arched', awning: 'stripes', terrace: 'umbrellas', chimney: 'oven', lights: true, floor: ['inTiled', '#c98d63'] },
  tradicional: { facade: ['paint', '#f6f1e6'], side: ['paint', '#efe7d8'], trim: 'main', roof: 'gable', win: 'shutters', awning: 'none', terrace: 'benches', lanterns: '#ffd08a', floor: ['inWood', '#9b6a43'] },
  lanchonete: { facade: ['tiled', 'accent'], side: ['paint', '#f2efe8'], trim: 'main', roof: 'flat', win: 'counter', awning: 'solid', terrace: 'stools', floor: ['inTiled', '#e8e2d6'] },
  mexicano: { facade: ['paint', '#d9865a'], side: ['paint', '#e0a070'], trim: 'accent', roof: 'stepped', win: 'arched', awning: 'none', terrace: 'umbrellas', picado: true, cactus: true, floor: ['inTiled', '#b5653f'] },
  japones: { facade: ['wood', '#5a3c28'], side: ['paint', '#efe9dc'], trim: '#24201c', roof: 'japanese', win: 'lattice', awning: 'none', terrace: 'bamboo', lanterns: '#ff3b2f', noren: true, floor: ['inWood', '#c8a77a'] },
  fastfood: { facade: ['paint', '#f7f7f4'], side: ['paint', '#f1f1ee'], trim: 'main', roof: 'fascia', win: 'storefront', awning: 'none', terrace: 'tables', pylon: true, floor: ['inTiled', '#d9d9d6'] },
  brasileira: { facade: ['stone', '#d2c2a8'], side: ['paint', '#efe3cc'], trim: '#5a3b24', roof: 'veranda', win: 'shutters', awning: 'none', terrace: 'veranda', lights: true, chimney: 'grill', floor: ['inTiled', '#a4553a'] },
};

const STYLE = {
  urbano: {},
  praiano: { deck: true, thatch: true, palms: true, bright: true },
  colonial: { whitewash: true, tileRoofs: true, barrado: true },
  lago: { plinth: true, timber: true, steep: true },
  porto: { brickWalls: true, metalRoofs: true, nautical: true },
  jardim: { pastel: true, flowers: true, pergola: true },
};

const box = (w, h, d) => new BoxGeometry(w, h, d);

/** Aparência final do restaurante (categoria + cidade + marca). */
export function lookOf(rest, style) {
  const L = { ...LOOK[rest.cat] }, S = STYLE[style] || {}, [main, dark, accent] = rest.colors;
  const color = c => (c === 'main' ? main : c === 'dark' ? dark : c === 'accent' ? accent : c);
  L.facade = [L.facade[0], color(L.facade[1])];
  L.side = [L.side[0], color(L.side[1])];
  L.trim = color(L.trim);
  L.main = main, L.dark = dark, L.accent = accent;
  const ff = rest.cat === 'fastfood';
  if (S.whitewash && L.facade[0] === 'paint') L.facade = ['paint', '#f8f5ee'], L.side = ['paint', '#f3efe6'];
  if (S.tileRoofs && ['flat', 'stepped'].includes(L.roof) && !ff) L.roof = 'hip';
  if (S.timber && L.facade[0] === 'paint') L.facade = ['wood', '#8a5a36'];
  if (S.timber && L.side[0] === 'paint') L.side = ['wood', '#7b4f2f'];
  if (S.steep && ['flat', 'hip', 'gable'].includes(L.roof) && !ff) L.roof = 'steep';
  if (S.brickWalls && !ff && L.facade[0] === 'paint') L.facade = ['brick', '#a3573f'];
  if (S.brickWalls && !ff && L.side[0] === 'paint') L.side = ['brick', '#9a5a46'];
  if (S.pastel && L.facade[0] === 'paint') L.facade = ['paint', mix(accent, '#ffffff', 0.62)];
  if (S.pastel && L.side[0] === 'paint') L.side = ['paint', mix(accent, '#ffffff', 0.72)];
  if (S.bright && L.side[0] === 'paint') L.side = ['paint', '#fbf7ef'];
  L.style = S;
  return L;
}

/** Mistura duas cores '#rrggbb' (t = peso da segunda). */
export function mix(a, b, t) {
  const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16);
  const ch = s => Math.round(((A >> s) & 255) * (1 - t) + ((B >> s) & 255) * t);
  return '#' + ((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0');
}

// ------------------------------------------------------------------------------------------------ exterior
/**
 * Exterior: terreno (piso, estacionamento com vagas e a de retirada, muro), prédio (paredes com vãos, vidros, porta dupla
 * aberta, telhado, placa iluminada), varanda, totem, postes e a decoração. Devolve os lotes de peças (exterior, "salão aceso"
 * visto de longe e manchas de luz noturnas) e os lugares dos NPCs. M: materiais da cidade; sign: material do atlas; Y: piso.
 */
export function buildExterior(rest, site, M, sign, style, Y, decal = sign, walkY = null) {
  const L = siteLayout(site), B = L.building, D = L.door, look = lookOf(rest, style), S = look.style;
  const b = new PartBatch(), fake = new PartBatch(), glows = new PartBatch();
  const H = B.h, side = L.side, front = B.v0;
  const facadeMat = M[look.facade[0]], facadeCol = look.facade[1], sideMat = M[look.side[0]], sideCol = look.side[1];
  const npc = [];

  // ---------------------------------------------------------------- terreno
  const P = L.parking;
  // chão do terreno em peças lado a lado, sem nenhuma sobreposição: duas superfícies coplanares (ou quase) piscam com a
  // distância (a precisão da profundidade não separa 1 cm a 30 m), então cada pedaço do lote tem um piso só
  const pav = S.bright ? '#efe8dc' : '#dcd8d0';
  for (const [u0, v0, u1, v1] of lotPieces(L, site)) b.floor(M.pavers, pav, u0, v0, u1, v1, Y + 0.01, 1.2);
  b.floor(M.asphalt, '#ffffff', P.u0, P.v0, P.u1, P.v1, Y + 0.012, 4);
  buildingFloor(b, M, look, L, Y);
  // calçada mais alta que o pátio: degrau de acabamento na frente do lote (sem fresta entre a calçada e o piso),
  // menos na entrada dos carros, onde o rebaixo deixa a calçada rente
  if (walkY !== null && walkY - Y > 0.03) {
    const d0 = L.drive.u - L.drive.half - 0.4, d1 = L.drive.u + L.drive.half + 0.4;
    for (const [u0, u1] of [[L.lot.u0, d0], [d1, L.lot.u1]]) if (u1 - u0 > 0.05) b.box(M.paint, '#bdb8ae', u0, Y, -0.1, u1, walkY - 0.006, 0.02);
  }
  const bayV0 = L.bays[0].v - BAY_D / 2, bayV1 = L.bays[0].v + BAY_D / 2;
  for (const bay of L.bays) {
    for (const du of [-BAY_W / 2, BAY_W / 2]) b.box(M.paintLine, '#f4f4f0', bay.u + du - 0.06, Y + 0.012, bayV0, bay.u + du + 0.06, Y + 0.02, bayV1);
    b.box(M.paint, '#b9b5ad', bay.u - 0.8, Y + 0.012, bayV1 - 0.7, bay.u + 0.8, Y + 0.15, bayV1 - 0.55);   // batente de concreto
  }
  // vaga de retirada: contorno laranja, DELIVERY no chão e a plaquinha no fundo
  const pk = L.pickupBay;
  for (const [a0, a1, c0, c1] of [[-1.2, 1.2, bayV0 + 0.05, bayV0 + 0.2], [-1.2, 1.2, bayV1 - 0.2, bayV1 - 0.05], [-1.2, -1.05, bayV0 + 0.05, bayV1 - 0.05], [1.05, 1.2, bayV0 + 0.05, bayV1 - 0.05]]) {
    b.box(M.paintLine, '#ff8a1f', pk.u + a0, Y + 0.013, c0, pk.u + a1, Y + 0.021, c1);
  }
  b.put(decal, '#ffffff', atlasPlane(2.0, 1.0, ATLAS.DELIVERY), pk.u, Y + 0.03, pk.v - 0.7, -Math.PI / 2, 0, Math.PI);
  b.boxAt(M.metal, '#3a3d42', pk.u + 0.9, Y, site.d - 0.4, 0.08, 1.55, 0.08);
  b.plane(M.metal, '#3a3d42', 0.94, 0.49, pk.u + 0.9, Y + 1.75, site.d - 0.37, 0);
  b.plane(sign, '#ffffff', 0.9, 0.45, pk.u + 0.9, Y + 1.75, site.d - 0.4, Math.PI, atlasUV(ATLAS.DELIVERY));
  // muro baixo no fundo e na divisa do estacionamento, com cerca viva na frente dele
  const wallCol = mix(sideCol, '#9a958c', 0.35);
  b.box(sideMat, wallCol, L.lot.u0, Y, site.d - 0.25, L.lot.u1, Y + 1.1, site.d, 1.5);
  const fenceU = side > 0 ? L.lot.u0 : L.lot.u1 - 0.25;
  b.box(sideMat, wallCol, fenceU, Y, 1.5, fenceU + 0.25, Y + 1.1, site.d - 0.25, 1.5);
  for (let v = 0.9, k = 0; v < bayV0 - 0.8; v += 1.1, k++) b.bush(M.plant, k % 2 ? '#3f7d3a' : '#4b8a40', fenceU + (side > 0 ? 0.6 : -0.35), Y, v, 0.5);
  // postes de luz do estacionamento (lâmpada acesa à noite + mancha de luz no chão)
  const poles = (P.u1 - P.u0) > 8 ? [P.u0 + 0.5, P.u1 - 0.5] : [side > 0 ? P.u0 + 0.5 : P.u1 - 0.5];
  for (const u of poles) {
    const pv = site.d - 0.6, dir = u < (P.u0 + P.u1) / 2 ? 1 : -1;
    b.cyl(M.metal, '#4a4e55', u, Y, pv, 0.07, 0.1, 5.4, 8);
    b.boxAt(M.metal, '#4a4e55', u + dir * 0.45, Y + 5.3, pv - 0.1, 1.1, 0.12, 0.35);
    b.boxAt(M.lamp, '#fff1d6', u + dir * 0.75, Y + 5.22, pv - 0.1, 0.5, 0.06, 0.28);
    glows.floor(M.glow, '#ffe2b0', u + dir * 0.75 - 4.5, pv - 6.5, u + dir * 0.75 + 4.5, pv + 0.4, Y + 0.05);
  }

  // ---------------------------------------------------------------- varanda (diante do prédio)
  const T = { u0: B.u0, u1: B.u1, v0: 0.35, v1: front - 0.6 };
  if (S.deck || look.terrace === 'veranda') b.box(M.wood, '#b98a5c', B.u0, Y, 0, B.u1, Y + 0.08, front, 1.2);
  else b.floor(M.pavers, '#cfc6b8', B.u0, 0, B.u1, front, Y + 0.012, 0.6);
  for (const u of [B.u0 + 0.5, B.u1 - 0.5]) {
    b.boxAt(S.nautical ? M.wood : M.paint, S.nautical ? '#6b4a2f' : '#5d5a55', u, Y, front - 0.55, 0.8, 0.55, 0.8);
    b.bush(M.plant, S.flowers ? '#d94f7a' : '#3f7d3a', u, Y + 0.5, front - 0.55, 0.42);
  }
  terrace(b, M, look, rest, T, Y, npc, D);

  // ---------------------------------------------------------------- prédio
  const holes = facadeHoles(L, look);
  b.wall(facadeMat, facadeCol, 'u', B.u0, B.u1, front, Y, Y + H, WALL, holes.front.map(h => [h.a0, h.a1, Y + h.b0, Y + h.b1]), 1.2);
  const parkWall = side > 0 ? B.u0 : B.u1 - WALL, otherWall = side > 0 ? B.u1 - WALL : B.u0;
  b.wall(sideMat, sideCol, 'v', front + WALL, B.v1, parkWall, Y, Y + H, WALL, holes.side.map(h => [h.a0, h.a1, Y + h.b0, Y + h.b1]), 1.2);
  b.wall(sideMat, sideCol, 'v', front + WALL, B.v1, otherWall, Y, Y + H, WALL, [], 1.2);
  b.wall(sideMat, sideCol, 'u', B.u0 + WALL, B.u1 - WALL, B.v1 - WALL, Y, Y + H, WALL, [], 1.2);
  if (S.plinth) {                                  // base de pedra (chalé de Tupi)
    for (const [u0, v0, u1, v1] of [[B.u0 - 0.06, front - 0.06, D.u - D.w / 2, front + 0.02], [D.u + D.w / 2, front - 0.06, B.u1 + 0.06, front + 0.02],
      [B.u0 - 0.06, front, B.u0 + 0.02, B.v1 + 0.06], [B.u1 - 0.02, front, B.u1 + 0.06, B.v1 + 0.06], [B.u0, B.v1 - 0.02, B.u1, B.v1 + 0.06]]) b.box(M.stone, '#b8b0a4', u0, Y, v0, u1, Y + 0.9, v1, 1);
  }
  if (S.barrado) {                                 // barrado colorido (casarão colonial)
    for (const [u0, u1] of [[B.u0 - 0.03, D.u - D.w / 2], [D.u + D.w / 2, B.u1 + 0.03]]) b.box(M.paint, look.main, u0, Y, front - 0.03, u1, Y + 0.6, front + 0.01);
  }
  openings(b, fake, M, look, holes, L, Y, sign);
  b.box(M.paint, look.trim, B.u0 - 0.08, Y + H - 0.25, front - 0.12, B.u1 + 0.08, Y + H, front + 0.02);   // cimalha
  roof(b, M, look, L, Y, H, S);
  awning(b, M, look, L, Y);
  facadeSign(b, M, sign, look, L, Y, H, rest, glows);
  totem(b, M, sign, look, L, Y, glows);
  details(b, M, look, L, site, Y, S, glows);
  return { exterior: b, fake, glows, npc, look };
}

/**
 * Pedaços do piso do pátio (lajotas): o terreno menos o estacionamento, o prédio e a varanda, que têm piso próprio.
 * Retângulos [u0, v0, u1, v1] lado a lado (sem sobreposição).
 */
export function lotPieces(L, site) {
  const B = L.building, P = L.parking, lot = L.lot, out = [];
  const add = (u0, v0, u1, v1) => { if (u1 - u0 > 0.01 && v1 - v0 > 0.01) out.push([u0, v0, u1, v1]); };
  // faixas verticais (de v = 0 ao fundo): tudo que não é estacionamento nem a coluna do prédio
  const cols = [[lot.u0, lot.u1]];
  const cut = (a, b) => { for (let i = cols.length - 1; i >= 0; i--) { const [c0, c1] = cols[i]; if (b <= c0 || a >= c1) continue; cols.splice(i, 1, ...[[c0, a], [b, c1]].filter(([x0, x1]) => x1 - x0 > 0.01)); } };
  cut(P.u0, P.u1);
  cut(B.u0, B.u1);
  for (const [u0, u1] of cols) add(u0, 0, u1, site.d);
  add(P.u0, P.v1, P.u1, site.d);              // atrás das vagas
  add(B.u0, B.v1, B.u1, site.d);              // quintal atrás do prédio
  return out;
}

/** Piso do salão e da cozinha (no exterior: aparece pela vitrine mesmo com o salão desmontado) e a soleira da porta. */
function buildingFloor(b, M, look, L, Y) {
  const B = L.building, D = L.door, C = L.counter;
  const i0 = B.u0, i1 = B.u1, kv = L.kitchenV + 1.65;
  const [mat, col] = look.floor;
  b.floor(mat === 'inWood' ? M.floorWood : M.floorTiled, col, i0, B.v0, i1, kv, Y + 0.015, mat === 'inTiled' ? 0.6 : 1.2);
  b.floor(M.floorTiled, '#d7d4cf', i0, kv, i1, B.v1, Y + 0.015, 0.4);
  void D, void C;
}

/** Plano com UV de um retângulo do atlas (deitado depois por quem usa). */
function atlasPlane(w, h, rect) {
  const g = new PlaneGeometry(w, h), uv = g.attributes.uv, [u0, v0, u1, v1] = atlasUV(rect);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  return g;
}

/** Vãos da fachada e da lateral do estacionamento: porta, janelas e a janela do drive-thru. a: ao longo, b: altura. */
function facadeHoles(L, look) {
  const B = L.building, D = L.door, front = [], side = [];
  front.push({ a0: D.u - D.w / 2, a1: D.u + D.w / 2, b0: 0, b1: 2.55, door: true });
  const spans = [[B.u0 + 0.7, D.u - D.w / 2 - 0.55], [D.u + D.w / 2 + 0.55, B.u1 - 0.7]].filter(s => s[1] - s[0] > 1.1);
  const tall = ['industrial', 'storefront', 'counter'].includes(look.win);
  const b0 = look.win === 'counter' ? 1.05 : tall ? 0.6 : 1.0, b1 = tall ? 2.75 : look.win === 'arched' ? 2.45 : 2.4;
  for (const [s0, s1] of spans) {
    if (tall) { front.push({ a0: s0, a1: s1, b0, b1, kind: look.win }); continue; }
    const ww = 1.35, gap = 0.8, n = Math.max(1, Math.floor((s1 - s0 + gap) / (ww + gap))), used = n * ww + (n - 1) * gap, start = s0 + (s1 - s0 - used) / 2;
    for (let i = 0; i < n; i++) front.push({ a0: start + i * (ww + gap), a1: start + i * (ww + gap) + ww, b0, b1, kind: look.win });
  }
  const end = L.counter.v0 - 0.6, sideKind = look.win === 'counter' ? 'storefront' : look.win;
  for (let v = B.v0 + 1.4; v + 1.5 <= end; v += 2.4) side.push({ a0: v, a1: v + 1.5, b0: tall ? 0.8 : 1.0, b1: tall ? 2.7 : 2.4, kind: sideKind === 'shutters' ? 'plain' : sideKind });
  if (L.driveWindow) {
    const dv = Math.max(L.driveWindow.v, (side.at(-1)?.a1 ?? B.v0) + 0.8);
    if (dv + 1.3 < B.v1 - 0.6) side.push({ a0: dv, a1: dv + 1.3, b0: 1.0, b1: 2.15, kind: 'drive' });
  }
  return { front, side };
}

function openings(b, fake, M, look, holes, L, Y, sign) {
  const B = L.building, front = B.v0, trim = look.trim;
  for (const h of holes.front) {
    if (!h.door) { pane(b, fake, M, look, 'u', h, front, -1, Y); continue; }
    // porta dupla de vidro aberta para dentro (80°), com batentes e o adesivo ABERTO
    const lw = (h.a1 - h.a0) / 2 - 0.06, th = 1.4;
    for (const [hinge, sgn] of [[h.a0 + 0.04, 1], [h.a1 - 0.04, -1]]) {
      const du = sgn * Math.cos(th) * lw / 2, dv = Math.sin(th) * lw / 2, ry = sgn > 0 ? -th : Math.PI + th;
      b.boxAt(M.metal, trim, hinge + du, Y + 0.03, front + WALL / 2 + dv, lw, 2.42, 0.05, ry);
      b.boxAt(M.glass, '#cfe6f0', hinge + du, Y + 0.15, front + WALL / 2 + dv, lw - 0.14, 2.18, 0.07, ry);
    }
    b.box(M.metal, trim, h.a0 - 0.1, Y, front - 0.04, h.a0, Y + 2.65, front + WALL + 0.02);
    b.box(M.metal, trim, h.a1, Y, front - 0.04, h.a1 + 0.1, Y + 2.65, front + WALL + 0.02);
    b.box(M.metal, trim, h.a0 - 0.1, Y + 2.55, front - 0.04, h.a1 + 0.1, Y + 2.68, front + WALL + 0.02);
    b.plane(sign, '#ffffff', 0.64, 0.32, h.a1 + 0.55, Y + 1.55, front - 0.025, Math.PI, atlasUV(ATLAS.OPEN));
  }
  const face = L.side > 0 ? B.u0 : B.u1, out = L.side > 0 ? -1 : 1;
  for (const h of holes.side) pane(b, fake, M, look, 'v', h, face, out, Y);
}

/**
 * Vidro de uma janela com o caixilho do estilo (industrial, vitrine, arco, venezianas, treliça japonesa, balcão, drive-thru).
 * axis 'u': parede da fachada (vãos ao longo de u); 'v': parede lateral. face: plano externo da parede; out: lado de fora.
 */
function pane(b, fake, M, look, axis, h, face, out, Y) {
  const y0 = Y + h.b0, y1 = Y + h.b1, mid = (h.a0 + h.a1) / 2, len = h.a1 - h.a0, trim = look.trim;
  const n = k => face + out * k;                                   // coordenada normal (k > 0: para fora)
  const ry = axis === 'u' ? (out < 0 ? Math.PI : 0) : (out < 0 ? -Math.PI / 2 : Math.PI / 2);
  const plane = (batch, mat, color, a, y, w, hh, k) => axis === 'u' ? batch.plane(mat, color, w, hh, a, y, n(k), ry) : batch.plane(mat, color, w, hh, n(k), y, a, ry);
  const bar = (a0, b0, a1, b1, depth = 0.07) => {
    const c0 = Math.min(n(0), n(depth)), c1 = Math.max(n(0), n(depth));
    return axis === 'u' ? b.box(M.metal, trim, a0, b0, c0, a1, b1, c1) : b.box(M.metal, trim, c0, b0, a0, c1, b1, a1);
  };
  const block = (mat, color, a0, b0, a1, b1, k0, k1) => {
    const c0 = Math.min(n(k0), n(k1)), c1 = Math.max(n(k0), n(k1));
    return axis === 'u' ? b.box(mat, color, a0, b0, c0, a1, b1, c1) : b.box(mat, color, c0, b0, a0, c1, b1, a1);
  };
  plane(b, M.glass, h.kind === 'drive' ? '#d8f0ff' : '#bcd9e6', mid, (y0 + y1) / 2, len, y1 - y0, -WALL / 2);
  plane(fake, M.window, '#ffcf8a', mid, (y0 + y1) / 2, len, y1 - y0, -1.3);     // salão aceso visto de longe
  bar(h.a0 - 0.06, y0 - 0.08, h.a1 + 0.06, y0);
  bar(h.a0 - 0.06, y1, h.a1 + 0.06, y1 + 0.08);
  bar(h.a0 - 0.06, y0, h.a0, y1);
  bar(h.a1, y0, h.a1 + 0.06, y1);
  switch (h.kind) {
    case 'industrial': case 'storefront': {
      const k = Math.max(1, Math.round(len / (h.kind === 'industrial' ? 1.1 : 2.2)));
      for (let i = 1; i < k; i++) { const a = h.a0 + len * i / k; bar(a - 0.03, y0, a + 0.03, y1); }
      if (h.kind === 'industrial') for (const t of [0.33, 0.66]) { const y = y0 + (y1 - y0) * t; bar(h.a0, y - 0.025, h.a1, y + 0.025, 0.05); }
      break;
    }
    case 'lattice':
      for (let i = 1; i < 5; i++) { const a = h.a0 + len * i / 5; bar(a - 0.02, y0, a + 0.02, y1, 0.05); }
      for (let i = 1; i < 6; i++) { const y = y0 + (y1 - y0) * i / 6; bar(h.a0, y - 0.02, h.a1, y + 0.02, 0.05); }
      break;
    case 'arched':
      bar(mid - 0.03, y0, mid + 0.03, y1, 0.05);
      for (let k = 0; k <= 8; k++) {             // aduelas do arco por cima do vão
        const t = Math.PI * k / 8, a = mid + Math.cos(t) * len / 2, y = y1 + Math.sin(t) * len * 0.3;
        block(M.paint, trim, a - 0.11, y - 0.06, a + 0.11, y + 0.1, 0, 0.08);
      }
      break;
    case 'shutters':
      if (axis !== 'u') break;
      for (const s of [-1, 1]) {                 // venezianas abertas, na cor da marca
        const a = s < 0 ? h.a0 - 0.08 - len / 4 : h.a1 + 0.08 + len / 4;
        block(M.wood, look.main, a - len / 4, y0, a + len / 4, y1, 0.02, 0.07);
        for (let y = y0 + 0.12; y < y1 - 0.05; y += 0.14) block(M.wood, mix(look.main, '#000000', 0.25), a - len / 4 + 0.04, y, a + len / 4 - 0.04, y + 0.025, 0.07, 0.09);
      }
      block(M.paint, '#f4f1ea', h.a0 - 0.12, y0 - 0.14, h.a1 + 0.12, y0 - 0.06, -0.05, 0.12);   // peitoril
      break;
    case 'counter':
      // balcão para a rua (lanchonete): bancada para fora e a porta de enrolar recolhida em cima
      block(M.paint, '#e6e1d8', h.a0, y0 - 0.06, h.a1, y0, -0.1, 0.45);
      block(M.corrugated, '#c8ccd2', h.a0 - 0.05, y1 + 0.05, h.a1 + 0.05, y1 + 0.42, -0.02, 0.18);
      break;
    case 'drive':
      block(M.paint, look.main, h.a0 - 0.2, y0 - 0.5, h.a1 + 0.2, y0, 0, 0.35);                 // bancada da janela
      block(M.paint, look.main, h.a0 - 0.3, y1 + 0.1, h.a1 + 0.3, y1 + 0.25, 0, 0.9);             // marquise
      break;
    default:
  }
}

function roof(b, M, look, L, Y, H, S) {
  const B = L.building, top = Y + H;
  const tileCol = S.metalRoofs ? '#8a9199' : look.roof === 'japanese' ? '#3b3f46' : '#b24e33', tileMat = S.metalRoofs ? M.corrugated : M.tile;
  const facadeMat = M[look.facade[0]], sideMat = M[look.side[0]];
  if (['flat', 'stepped', 'fascia'].includes(look.roof)) {
    b.box(M.paint, '#8d8a85', B.u0, top - 0.25, B.v0, B.u1, top, B.v1);
    const fascia = look.roof === 'fascia', para = fascia ? 1.5 : 0.7;
    b.box(fascia ? M.paint : facadeMat, fascia ? look.main : look.facade[1], B.u0 - 0.05, top, B.v0 - 0.05, B.u1 + 0.05, top + para, B.v0 + 0.2, 1.2);
    b.box(sideMat, look.side[1], B.u0, top, B.v1 - 0.2, B.u1, top + 0.6, B.v1, 1.2);
    b.box(sideMat, look.side[1], B.u0, top, B.v0, B.u0 + 0.2, top + 0.6, B.v1, 1.2);
    b.box(sideMat, look.side[1], B.u1 - 0.2, top, B.v0, B.u1, top + 0.6, B.v1, 1.2);
    if (fascia) {      // faixa da marca e uma aleta vertical na quina do estacionamento
      b.box(M.paint, look.accent, B.u0 - 0.06, top + 0.05, B.v0 - 0.08, B.u1 + 0.06, top + 0.25, B.v0 - 0.04);
      const cu = L.side > 0 ? B.u0 : B.u1;
      b.boxAt(M.paint, look.main, cu, Y, B.v0 + 0.6, 0.5, H + 2.4, 1.2);
      b.boxAt(M.paint, look.accent, cu, Y + H + 1.6, B.v0 + 0.6, 0.56, 0.3, 1.26);
    }
    if (look.roof === 'stepped') {   // platibanda escalonada (adobe), vigas de madeira e faixas pintadas
      const cu = (B.u0 + B.u1) / 2, w = B.u1 - B.u0;
      b.box(facadeMat, look.facade[1], cu - w * 0.3, top + para, B.v0 - 0.05, cu + w * 0.3, top + para + 0.5, B.v0 + 0.2);
      b.box(facadeMat, look.facade[1], cu - w * 0.14, top + para + 0.5, B.v0 - 0.05, cu + w * 0.14, top + para + 0.95, B.v0 + 0.2);
      for (let u = B.u0 + 0.8; u < B.u1 - 0.5; u += 1.6) b.boxAt(M.wood, '#6b4628', u, top - 0.55, B.v0 - 0.25, 0.18, 0.18, 0.6);
      b.box(M.paint, look.accent, B.u0 - 0.04, top - 0.95, B.v0 - 0.06, B.u1 + 0.04, top - 0.8, B.v0 - 0.02);
      b.box(M.paint, look.main, B.u0 - 0.04, top - 1.1, B.v0 - 0.06, B.u1 + 0.04, top - 0.97, B.v0 - 0.02);
    }
    b.boxAt(M.metal, '#c9ccd0', B.u0 + 2, top, B.v1 - 2.5, 1.2, 0.8, 0.7);      // condensadoras no telhado
    b.boxAt(M.metal, '#c9ccd0', B.u0 + 3.6, top, B.v1 - 2.5, 1.2, 0.8, 0.7);
    return;
  }
  const steep = look.roof === 'steep', jp = look.roof === 'japanese', gable = look.roof === 'gable' || steep;
  const wU = B.u1 - B.u0, wV = B.v1 - B.v0, span = Math.min(wU, wV) / 2, rise = span * (steep ? 0.95 : jp ? 0.42 : 0.5);
  const over = jp ? 1.15 : 0.55;
  b.raw(tileMat, tileCol, hipRoof(B.u0, B.v0, B.u1, B.v1, top, rise, over, gable));
  b.box(M.paint, look.trim, B.u0 - over, top - 0.14, B.v0 - over, B.u1 + over, top + 0.02, B.v0 - over + 0.12);   // testeira
  b.box(M.paint, mix(look.side[1], '#ffffff', 0.3), B.u0 - over, top - 0.04, B.v0 - over, B.u1 + over, top - 0.02, B.v1 + over);   // forro do beiral
  if (jp) {   // cumeeira escura e saliente
    const half = Math.max(0, Math.max(wU, wV) / 2 - span);
    if (wU >= wV) b.box(M.paint, '#2a2d33', (B.u0 + B.u1) / 2 - half - 0.25, top + rise - 0.08, (B.v0 + B.v1) / 2 - 0.14, (B.u0 + B.u1) / 2 + half + 0.25, top + rise + 0.16, (B.v0 + B.v1) / 2 + 0.14);
    else b.box(M.paint, '#2a2d33', (B.u0 + B.u1) / 2 - 0.14, top + rise - 0.08, (B.v0 + B.v1) / 2 - half - 0.25, (B.u0 + B.u1) / 2 + 0.14, top + rise + 0.16, (B.v0 + B.v1) / 2 + half + 0.25);
  }
  if (gable) {   // oitões fechados (degraus finos, da parede até a cumeeira)
    const steps = 8;
    for (let k = 0; k < steps; k++) {
      const t0 = k / steps, t1 = (k + 1) / steps, y = top + rise * t0, hh = rise * (t1 - t0) + 0.02, f = 1 - t0;
      if (wU >= wV) {
        const half = wV / 2 * f, cv = (B.v0 + B.v1) / 2;
        for (const [u0, u1] of [[B.u0, B.u0 + WALL], [B.u1 - WALL, B.u1]]) b.box(sideMat, look.side[1], u0, y, cv - half, u1, y + hh, cv + half, 1.2);
      } else {
        const half = wU / 2 * f, cu = (B.u0 + B.u1) / 2;
        for (const [v0, v1, mat, col] of [[B.v0, B.v0 + WALL, facadeMat, look.facade[1]], [B.v1 - WALL, B.v1, sideMat, look.side[1]]]) b.box(mat, col, cu - half, y, v0, cu + half, y + hh, v1, 1.2);
      }
    }
  }
  if (look.roof === 'veranda') {   // alpendre: água de telha sobre a varanda, apoiada em pilares de madeira
    const v0 = 0.55, y0 = top - 0.9, depth = B.v0 - v0, slope = Math.hypot(depth, top - 0.2 - y0);
    b.put(tileMat, tileCol, box(wU + 1.2, 0.08, slope + 0.3), (B.u0 + B.u1) / 2, (y0 + top - 0.2) / 2 + 0.04, v0 + depth / 2, -Math.atan2(top - 0.2 - y0, depth), 0, 0);
    const n = Math.max(2, Math.round(wU / 3.2));
    for (let i = 0; i <= n; i++) b.boxAt(M.wood, '#6d4a2e', B.u0 - 0.1 + (wU + 0.2) * i / n, Y, v0 + 0.25, 0.22, y0 - Y, 0.22);
    b.box(M.wood, '#6d4a2e', B.u0 - 0.3, y0 - 0.25, v0 + 0.14, B.u1 + 0.3, y0, v0 + 0.36);
  }
}

function awning(b, M, look, L, Y) {
  const B = L.building, front = B.v0;
  if (look.awning === 'none') return;
  const a0 = B.u0 + 0.3, a1 = B.u1 - 0.3, y = Y + 2.95;
  if (look.awning === 'canopy') {      // marquise de aço preto com tirantes
    const depth = 1.6;
    b.box(M.metal, '#1d1e21', a0, y, front - depth, a1, y + 0.12, front);
    const dv = depth - 0.15, dy = 1.25, len = Math.hypot(dv, dy);
    for (let u = a0 + 0.5; u < a1; u += 3) b.put(M.metal, '#1d1e21', box(0.04, 0.04, len), u, y + 0.12 + dy / 2, front - dv / 2, -Math.atan2(dy, dv), 0, 0);
    return;
  }
  // toldo de lona inclinado (listrado ou liso) com babado, por cima das janelas e da porta
  const depth = 1.3, slope = 0.55, len = Math.hypot(depth, slope), ang = Math.atan2(slope, depth);
  const stripes = look.awning === 'stripes', n = Math.max(2, Math.round((a1 - a0) / 0.5));
  for (let i = 0; i < n; i++) {
    const u0 = a0 + (a1 - a0) * i / n, u1 = a0 + (a1 - a0) * (i + 1) / n, color = stripes ? (i % 2 ? '#fbf8f0' : look.main) : look.main;
    b.put(M.fabric, color, box(u1 - u0 + 0.005, 0.03, len), (u0 + u1) / 2, y + slope / 2, front - depth / 2, -ang, 0, 0);
    b.box(M.fabric, color, u0, y - 0.3, front - depth - 0.01, u1 + 0.005, y + 0.02, front - depth + 0.01);
  }
}

function facadeSign(b, M, sign, look, L, Y, H, rest, glows) {
  const B = L.building, front = B.v0, cu = (B.u0 + B.u1) / 2;
  let y0 = Y + 3.12, h = Math.min(1.25, Math.max(0.8, H - 3.12 - 0.32));
  if (look.roof === 'fascia') y0 = Y + H + 0.12, h = 1.25;
  if (look.awning === 'canopy') y0 = Y + 3.3, h = Math.min(1.25, H - 3.55);
  if (look.roof === 'stepped') y0 = Y + H - 0.05, h = 1.1;
  const w = h * 4, dv = look.roof === 'fascia' ? -0.12 : -0.2;
  b.box(M.metal, look.dark, cu - w / 2 - 0.08, y0 - 0.08, front + dv - 0.12, cu + w / 2 + 0.08, y0 + h + 0.08, front + dv + 0.12);
  b.plane(sign, '#ffffff', w, h, cu, y0 + h / 2, front + dv - 0.145, Math.PI, atlasUV(ATLAS.SIGN));
  // luminárias pescoço de ganso sobre a placa
  if (['hamburgueria', 'pizzaria', 'tradicional', 'brasileira'].includes(rest.cat) && look.roof !== 'fascia' && look.roof !== 'stepped') {
    for (const du of [-w * 0.35, 0, w * 0.35]) {
      b.put(M.metal, '#1c1c1e', box(0.04, 0.04, 0.62), cu + du, y0 + h + 0.3, front + dv - 0.38, -0.5, 0, 0);
      b.cone(M.metal, '#1c1c1e', cu + du, y0 + h + 0.12, front + dv - 0.66, 0.16, 0.18, 10);
      b.sphere(M.lamp, '#fff0cc', cu + du, y0 + h + 0.12, front + dv - 0.66, 0.07, 8);
    }
  }
  glows.floor(M.glow, mix(look.main, '#ffffff', 0.5), cu - w * 0.7, front - 3.2, cu + w * 0.7, front - 0.1, Y + 0.06);
}

function totem(b, M, sign, look, L, Y, glows) {
  const P = L.parking, side = L.side;
  if (look.pylon) {            // fast-food: totem alto na esquina da entrada, visível de longe
    const u = side > 0 ? P.u0 + 0.6 : P.u1 - 0.6, v = 0.7, h = 7.6;
    b.cyl(M.metal, '#5a5e66', u, Y, v, 0.18, 0.22, h - 1.2, 10);
    b.boxAt(M.paint, look.main, u, Y + h - 2.6, v, 0.6, 2.7, 2.7);
    for (const s of [-1, 1]) b.plane(sign, '#ffffff', 2.4, 2.4, u + s * 0.31, Y + h - 1.25, v, s * Math.PI / 2, atlasUV(ATLAS.LOGO));
    b.boxAt(M.paint, look.accent, u, Y + h - 2.9, v, 0.62, 0.3, 2.72);
    glows.floor(M.glow, mix(look.main, '#ffffff', 0.4), u - 2, v - 1, u + 2, v + 3, Y + 0.06);
    return;
  }
  // totem baixo (monumento) junto à calçada, do lado do prédio
  const u = side > 0 ? L.lot.u1 - 1.3 : L.lot.u0 + 1.3, v = 0.75, stone = look.style.plinth || look.facade[0] === 'stone';
  b.boxAt(stone ? M.stone : M.paint, stone ? '#b8b0a4' : '#59544e', u, Y, v, 0.5, 0.7, 1.9, 0, 1);
  b.boxAt(M.metal, look.dark, u, Y + 0.7, v, 0.32, 1.6, 1.7);
  for (const s of [-1, 1]) b.plane(sign, '#ffffff', 1.5, 1.5, u + s * 0.17, Y + 1.5, v, s * Math.PI / 2, atlasUV(ATLAS.LOGO));
}

/** Mesas da varanda (com guarda-sóis de lona ou de palha) e os lugares dos NPCs sentados. */
function terrace(b, M, look, rest, T, Y, npc, D) {
  const S = look.style, main = look.main, accent = look.accent, deep = T.v1 - T.v0;
  const tables = [];
  if (deep >= 2.4) {
    const span = T.u1 - T.u0, n = Math.max(1, Math.min(4, Math.floor((span - 1) / 2.8)));
    for (let i = 0; i < n; i++) {
      const u = T.u0 + span * (i + 0.5) / n;
      if (Math.abs(u - D.u) < 2.1) continue;   // caminho até a porta
      tables.push([u, T.v0 + deep / 2]);
    }
  }
  const tall = look.terrace === 'stools';
  for (const [u, v] of tables) {
    const th = tall ? 1.05 : 0.76;
    const chairCol = ['mexicano', 'lanchonete', 'fastfood'].includes(rest.cat) ? (u > 0 ? accent : main) : look.terrace === 'bamboo' ? '#3b2a1e' : '#4a3a2c';
    b.cyl(M.metal, '#2b2c30', u, Y, v, 0.05, 0.05, th - 0.04, 8);
    b.cyl(tall ? M.metal : M.wood, tall ? '#2b2c30' : '#a5774c', u, Y + th - 0.04, v, 0.45, 0.45, 0.05, 16);
    for (const s of [-1, 1]) {
      const cu = u + s * 0.75, sh = tall ? 0.78 : 0.46;
      b.cyl(M.metal, '#2b2c30', cu, Y, v, 0.03, 0.03, sh, 6);
      b.cyl(M.fabric, chairCol, cu, Y + sh, v, 0.22, 0.22, 0.06, 12);
      if (!tall) b.boxAt(M.fabric, chairCol, cu + s * 0.2, Y + sh, v, 0.05, 0.45, 0.42);
      npc.push({ kind: 'sit', u: cu, v, y: Y + sh + 0.06, face: [-s, 0] });
    }
    if (look.terrace === 'umbrellas' || S.thatch) {
      b.cyl(M.metal, '#e8e3d8', u, Y + th, v, 0.03, 0.03, 1.5, 6);
      if (S.thatch) b.cone(M.thatch, '#d8b67a', u, Y + th + 1.35, v, 1.5, 0.75, 12);
      else for (let k = 0; k < 8; k++) b.put(M.fabric, k % 2 ? '#fbf8f0' : main, coneSlice(1.35, 0.5, k, 8), u, Y + th + 1.6, v);
    }
  }
  if (!tables.length) {   // varanda estreita: banco junto à parede (de costas para ela)
    const u = D.u + (D.u > (T.u0 + T.u1) / 2 ? -2.7 : 2.7);
    b.boxAt(M.wood, '#8c623f', u, Y + 0.42, T.v1 + 0.15, 1.6, 0.06, 0.42);
    for (const du of [-0.7, 0.7]) b.boxAt(M.metal, '#2b2c30', u + du, Y, T.v1 + 0.15, 0.06, 0.42, 0.36);
    npc.push({ kind: 'sit', u, v: T.v1 + 0.12, y: Y + 0.48, face: [0, -1] });
  }
  npc.push({ kind: 'stand', u: D.u + (D.u > (T.u0 + T.u1) / 2 ? -2.0 : 2.0), v: Math.max(T.v0 + 0.3, T.v1 - 0.6), y: Y, face: [0.35, -1] });
}

/** Gomo de guarda-sol (para alternar as cores da lona). */
function coneSlice(r, h, k, n) {
  const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2, g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([0, h / 2, 0, Math.cos(a1) * r, -h / 2, Math.sin(a1) * r, Math.cos(a0) * r, -h / 2, Math.sin(a0) * r], 3));
  g.setAttribute('uv', new Float32BufferAttribute([0.5, 1, 0, 0, 1, 0], 2));
  g.computeVertexNormals();
  return g;
}

function details(b, M, look, L, site, Y, S, glows) {
  const B = L.building, front = B.v0, D = L.door;
  for (const bo of L.bollards) {        // balizadores na frente da porta: pessoas passam, carros não
    b.cyl(M.metal, '#2f3136', bo.u, Y, bo.v, 0.11, 0.12, 0.95, 10);
    b.cyl(M.lamp, '#fff4dd', bo.u, Y + 0.82, bo.v, 0.115, 0.115, 0.06, 10);
  }
  for (const s of [-1, 1]) {            // arandelas ao lado da porta
    const u = D.u + s * (D.w / 2 + 0.45);
    b.boxAt(M.metal, '#1f1f22', u, Y + 2.2, front - 0.12, 0.16, 0.32, 0.18);
    b.boxAt(M.lamp, '#ffe0a8', u, Y + 2.24, front - 0.22, 0.12, 0.24, 0.02);
  }
  glows.floor(M.glow, '#ffd8a0', D.u - 2.6, front - 2.4, D.u + 2.6, front - 0.05, Y + 0.055);
  if (look.chimney === 'oven') {        // chaminé do forno a lenha
    const u = B.u1 - 2.2, v = B.v1 - 2.4;
    b.box(M.brick, '#b0583e', u - 0.45, Y + B.h - 0.5, v - 0.45, u + 0.45, Y + B.h + 3.4, v + 0.45, 0.6);
    b.box(M.metal, '#2b2c30', u - 0.55, Y + B.h + 3.4, v - 0.55, u + 0.55, Y + B.h + 3.52, v + 0.55);
  } else if (look.chimney) {            // exaustor da chapa / da churrasqueira
    const u = B.u0 + 1.6, v = B.v1 - 1.6, h = look.chimney === 'grill' ? 4.2 : 2.6;
    b.cyl(M.metal, '#9aa0a8', u, Y + B.h - 0.2, v, 0.22, 0.22, h, 10);
    b.cone(M.metal, '#9aa0a8', u, Y + B.h + h - 0.25, v, 0.42, 0.3, 10);
  }
  if (look.lanterns) for (const s of [-1, 1]) {
    const u = D.u + s * (D.w / 2 + 1.1);
    if (look.lanterns === '#ff3b2f') {  // lanternas vermelhas de papel (japonês)
      b.put(M.metal, '#222222', box(0.03, 0.5, 0.03), u, Y + 2.95, front - 0.55);
      b.put(M.lamp, '#ff4a32', new SphereGeometry(0.24, 10, 8), u, Y + 2.45, front - 0.55, 0, 0, 0, 1, 1.05, 1);
      b.cyl(M.metal, '#1a1a1a', u, Y + 2.68, front - 0.55, 0.16, 0.16, 0.05, 10);
    } else {                            // lampiões (tradicional)
      b.boxAt(M.metal, '#1f1f22', u, Y + 2.0, front - 0.3, 0.26, 0.42, 0.26);
      b.boxAt(M.lamp, look.lanterns, u, Y + 2.06, front - 0.3, 0.2, 0.3, 0.2);
    }
  }
  if (look.noren) {                     // noren na porta e jardim de cascalho com bambus
    for (let i = 0; i < 3; i++) {
      const u = D.u - D.w / 2 + D.w * (i + 0.5) / 3;
      b.plane(M.fabric, i === 1 ? look.main : mix(look.main, '#1a1a1a', 0.3), D.w / 3 - 0.04, 0.85, u, Y + 2.12, front - 0.06, Math.PI);
    }
    for (const [a0, a1] of [[B.u0 + 0.2, D.u - D.w / 2 - 0.3], [D.u + D.w / 2 + 0.3, B.u1 - 0.2]]) {
      if (a1 - a0 < 0.8) continue;
      b.box(M.stone, '#cfcac2', a0, Y + 0.01, front - 0.75, a1, Y + 0.05, front - 0.02, 0.5);
      for (let u = a0 + 0.3, k = 0; u < a1; u += 0.55, k++) b.cyl(M.plant, '#6f9a3a', u, Y, front - 0.4, 0.03, 0.035, 2.6 + (k % 3) * 0.3, 5);
    }
  }
  if (look.picado) {                    // bandeirinhas de papel picado sobre a varanda
    const colors = ['#ff006e', '#ffbe0b', '#3a86ff', '#06d6a0', '#fb5607', '#8338ec'];
    for (const v of [0.9, Math.max(1.6, front - 0.9)]) {
      const pts = catenary([B.u0 + 0.2, Y + 3.0, v], [B.u1 - 0.2, Y + 3.0, v], 0.35, 16);
      pts.forEach(([u, y, vv], i) => b.plane(M.fabric, colors[i % colors.length], 0.34, 0.3, u, y - 0.16, vv, 0));
    }
    for (const u of [B.u0 + 0.2, B.u1 - 0.2]) b.cyl(M.wood, '#6b4628', u, Y, 0.9, 0.05, 0.05, 3.1, 6);
  }
  if (look.cactus) for (const u of [B.u0 + 1.4, B.u1 - 1.4]) {
    b.cyl(M.paint, '#c0643a', u, Y, front - 1.1, 0.28, 0.22, 0.4, 10);
    b.cyl(M.plant, '#3e8a4c', u, Y + 0.4, front - 1.1, 0.12, 0.14, 1.1, 8);
    b.cyl(M.plant, '#3e8a4c', u + 0.18, Y + 0.85, front - 1.1, 0.07, 0.07, 0.45, 6);
  }
  if (look.lights) {                    // varal de lâmpadas sobre a varanda (acende à noite)
    for (const v of [0.8, Math.max(1.6, front - 1.2)]) {
      const pts = catenary([B.u0 + 0.1, Y + 3.05, v], [B.u1 - 0.1, Y + 3.05, v], 0.3, 14);
      for (const [u, y, vv] of pts) b.sphere(M.lamp, '#ffe6a6', u, y - 0.08, vv, 0.06, 6);
    }
    for (const u of [B.u0 + 0.1, B.u1 - 0.1]) b.cyl(M.metal, '#2b2c30', u, Y, 0.8, 0.04, 0.04, 3.1, 6);
    glows.floor(M.glow, '#ffdca0', B.u0, 0.2, B.u1, front - 0.3, Y + 0.07);
  }
  if (S.palms) for (const [u, v] of [[L.lot.u0 + 0.9, 0.8], [L.lot.u1 - 0.9, 0.8]]) palm(b, M, u, Y, v);
  if (S.pergola && front > 3.2) {       // pérgola com trepadeira florida
    for (const u of [B.u0 + 0.3, B.u1 - 0.3]) for (const v of [0.6, front - 0.4]) b.boxAt(M.wood, '#f2ece0', u, Y, v, 0.16, 2.9, 0.16);
    for (let u = B.u0 + 0.3; u <= B.u1 - 0.2; u += 0.7) b.box(M.wood, '#f2ece0', u - 0.05, Y + 2.9, 0.45, u + 0.05, Y + 3.05, front - 0.25);
    for (let u = B.u0 + 0.6, k = 0; u < B.u1; u += 1.4, k++) b.bush(M.plant, k % 2 ? '#d94f7a' : '#5d9b47', u, Y + 2.85, (0.6 + front) / 2, 0.55);
  }
  if (S.flowers) {                      // floreiras debaixo das janelas
    for (let u = B.u0 + 1; u < B.u1 - 0.8; u += 2.1) {
      if (Math.abs(u - D.u) < 1.8) continue;
      b.box(M.wood, '#7a5235', u - 0.5, Y + 0.85, front - 0.32, u + 0.5, Y + 1.0, front - 0.02);
      ['#ff5d8f', '#ffd166', '#c77dff'].forEach((c, i) => b.sphere(M.plant, c, u - 0.3 + i * 0.3, Y + 1.08, front - 0.17, 0.13, 5));
    }
  }
  if (S.nautical) {                     // boia e cabeços de amarração (porto)
    b.put(M.paint, '#f2542d', new TorusGeometry(0.36, 0.09, 8, 16), D.u + (D.u > (B.u0 + B.u1) / 2 ? -2.6 : 2.6), Y + 1.9, front - 0.06);
    for (let u = B.u0 + 0.4; u < B.u1; u += 1.2) b.cyl(M.wood, '#5b4128', u, Y, 0.45, 0.09, 0.1, 0.7, 8);
  }
  const back = site.d - 0.6 - B.v1;     // área de serviço nos fundos: caçambas e botijões
  if (back > 1.6) {
    b.boxAt(M.metal, '#3f6b45', B.u0 + 1.5, Y, B.v1 + back / 2, 1.8, 1.1, 1.0);
    b.boxAt(M.metal, '#1f4a7a', B.u0 + 3.6, Y, B.v1 + back / 2, 1.2, 1.0, 0.9);
    for (let k = 0; k < 3; k++) b.cyl(M.paint, '#9aa0a8', B.u1 - 1.2 - k * 0.5, Y, B.v1 + 0.6, 0.18, 0.18, 0.75, 10);
  }
  const su = L.side > 0 ? B.u0 - 0.02 : B.u1 + 0.02, dir = L.side > 0 ? -1 : 1;   // porta da cozinha e condensadora
  b.plane(M.metal, '#5c6168', 1.0, 2.15, su, Y + 1.08, B.v1 - 1.6, dir * Math.PI / 2);
  b.boxAt(M.metal, '#d5d8dc', su + dir * 0.4, Y, B.v1 - 3.4, 0.6, 0.75, 0.9);
}

function palm(b, M, u, Y, v) {
  for (let k = 0; k < 6; k++) b.cyl(M.wood, '#8a6a46', u + k * 0.06, Y + k * 1.05, v, 0.15, 0.18, 1.08, 7);
  for (let k = 0; k < 7; k++) {
    const a = k / 7 * Math.PI * 2;
    b.tilt(M.plant, '#3f8f3f', box(0.35, 0.04, 2.4), u + 0.36 + Math.sin(a) * 1.05, Y + 6.2, v + Math.cos(a) * 1.05, 0.35, a);
  }
}

// ------------------------------------------------------------------------------------------------ interior
/**
 * Salão por dentro (montado só perto): piso da categoria, forro com pendentes, revestimento das paredes, balcão com caixa
 * e vitrine, cardápio iluminado, passa-pratos, cozinha (chapa, coifa, geladeira, forno a lenha na pizzaria, churrasqueira),
 * mesas e cadeiras do estilo da casa e a prateleira das bolsas térmicas do delivery. Devolve as peças e os assentos.
 */
export function buildInterior(rest, site, M, sign, style, Y) {
  const L = siteLayout(site), B = L.building, C = L.counter, look = lookOf(rest, style);
  const b = new PartBatch(), seats = [];
  const i0 = B.u0 + WALL + 0.01, i1 = B.u1 - WALL - 0.01, j0 = B.v0 + WALL + 0.01, j1 = B.v1 - WALL - 0.01, ceil = Y + 3.35;
  b.put(M.inPaint, '#f4f1ea', new PlaneGeometry(i1 - i0, j1 - j0), (i0 + i1) / 2, ceil, (j0 + j1) / 2, Math.PI / 2, 0, 0);   // forro
  const wallCol = rest.cat === 'japones' ? '#efe6d4' : rest.cat === 'hamburgueria' ? '#3a3b40' : mix(look.accent, '#ffffff', 0.78);
  b.plane(M.inPaint, wallCol, i1 - i0, 3.3, (i0 + i1) / 2, Y + 1.66, j1 - 0.005, Math.PI);
  b.plane(M.inPaint, wallCol, j1 - j0, 3.3, i0 + 0.005, Y + 1.66, (j0 + j1) / 2, Math.PI / 2);
  b.plane(M.inPaint, wallCol, j1 - j0, 3.3, i1 - 0.005, Y + 1.66, (j0 + j1) / 2, -Math.PI / 2);
  b.box(M.inWood, look.main, i0, Y, j0, i0 + 0.03, Y + 1.0, C.v0, 1);          // lambri na cor da marca
  b.box(M.inWood, look.main, i1 - 0.03, Y, j0, i1, Y + 1.0, C.v0, 1);
  // balcão: corpo na cor da marca, tampo, caixa registradora com a tela acesa e vitrine
  b.box(M.inWood, look.main, C.u0, Y, C.v0, C.u1, Y + 1.0, C.v1, 1);
  b.box(M.inPaint, '#e9e6df', C.u0 - 0.05, Y + 1.0, C.v0 - 0.08, C.u1 + 0.05, Y + 1.06, C.v1 + 0.05);
  b.boxAt(M.inMetal, '#2b2d31', C.u0 + 0.7, Y + 1.06, C.v0 + 0.35, 0.42, 0.14, 0.34);
  b.boxAt(M.lamp, '#7fd4ff', C.u0 + 0.7, Y + 1.2, C.v0 + 0.36, 0.34, 0.24, 0.02);
  if (['lanchonete', 'pizzaria', 'japones', 'tradicional'].includes(rest.cat)) {
    const u0 = C.u1 - 2.4, u1 = C.u1 - 0.3, food = { lanchonete: '#d99a3e', pizzaria: '#e8b04a', japones: '#ff8a65', tradicional: '#c26a3a' }[rest.cat];
    b.box(M.inGlass, '#d7eef8', u0, Y + 1.06, C.v0 + 0.05, u1, Y + 1.5, C.v1 - 0.05);
    for (let u = u0 + 0.25; u < u1 - 0.1; u += 0.32) b.cyl(M.inPaint, food, u, Y + 1.08, (C.v0 + C.v1) / 2, 0.12, 0.12, 0.05, 10);
  }
  // parede da cozinha com o passa-pratos, o cardápio iluminado e a placa pequena
  const kv = L.kitchenV + 1.4;
  b.box(M.inPaint, wallCol, C.u0, Y, kv, C.u1, Y + 3.35, kv + 0.25);
  b.box(M.inMetal, '#c7ccd2', C.u0 + 0.6, Y + 1.0, kv - 0.02, C.u0 + 2.4, Y + 1.04, kv + 0.27);
  const mw = Math.min(2.4, C.u1 - C.u0 - 3.4), mu = C.u1 - 0.3 - mw / 2;
  b.plane(sign, '#ffffff', mw, mw, mu, Y + 1.3 + mw / 2, kv - 0.025, Math.PI, atlasUV(ATLAS.MENU));
  b.plane(sign, '#ffffff', 1.6, 0.4, C.u0 + 1.5, Y + 2.6, kv - 0.025, Math.PI, atlasUV(ATLAS.SIGN));
  // prateleira das bolsas térmicas do delivery, na ponta do balcão
  const su = C.u1 + 0.75;
  b.boxAt(M.inMetal, '#4a4d52', su, Y, C.v0 + 0.3, 0.9, 1.6, 0.45);
  for (let k = 0; k < 3; k++) b.boxAt(M.inFabric, '#ff8a1f', su, Y + 0.25 + k * 0.5, C.v0 + 0.3, 0.6, 0.34, 0.38);
  // cozinha
  const kj0 = kv + 0.25, kj1 = j1, ku = (i0 + i1) / 2;
  b.box(M.inMetal, '#c7ccd2', i0 + 0.3, Y, kj1 - 0.8, i1 - 0.3, Y + 0.92, kj1 - 0.1);
  b.box(M.inMetal, '#b9bec4', ku - 1.6, Y + 2.1, kj1 - 1.0, ku + 1.6, Y + 2.6, kj1 - 0.05);
  b.boxAt(M.inMetal, '#2b2d31', ku, Y + 0.92, kj1 - 0.45, 1.4, 0.06, 0.6);
  b.boxAt(M.inMetal, '#e9ecef', i1 - 0.65, Y, kj0 + 0.6, 0.9, 2.0, 0.75);
  if (rest.cat === 'pizzaria') {        // forno a lenha (domo de tijolo com a boca acesa)
    b.put(M.inBrick, '#b0583e', new SphereGeometry(1.0, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), i0 + 1.4, Y + 0.95, kj1 - 1.25);
    b.box(M.inBrick, '#9c4e38', i0 + 0.4, Y, kj1 - 2.25, i0 + 2.4, Y + 0.95, kj1 - 0.25, 0.6);
    b.boxAt(M.lamp, '#ff7a2a', i0 + 1.4, Y + 1.0, kj1 - 2.27, 0.5, 0.3, 0.03);
  } else if (rest.cat === 'brasileira' || rest.cat === 'hamburgueria') {
    b.boxAt(M.inMetal, '#3a3b3f', i0 + 1.3, Y, kj1 - 1.0, 1.8, 0.9, 1.0);
    b.boxAt(M.lamp, '#ff6a1a', i0 + 1.3, Y + 0.9, kj1 - 1.0, 1.5, 0.03, 0.7);
  }
  // mesas do salão (entre a fachada e o balcão), longe do caminho da porta
  const dj0 = j0 + 0.9, dj1 = C.v0 - 1.5;
  const style2 = { hamburgueria: 'booth', fastfood: 'booth', lanchonete: 'stool', japones: 'low', mexicano: 'color', pizzaria: 'wood', tradicional: 'wood', brasileira: 'wood' }[rest.cat];
  const tables = diningTables(site);
  for (const [u, v] of tables) {
    table(b, M, look, style2, u, v, Y, seats);
    b.put(M.inMetal, '#222222', box(0.015, 0.7, 0.015), u, ceil - 0.35, v);     // pendente sobre a mesa
    b.cone(M.inMetal, rest.cat === 'japones' ? '#e8dcc0' : look.dark, u, ceil - 0.95, v, 0.26, 0.26, 10);
    b.sphere(M.lamp, '#fff0cf', u, ceil - 0.97, v, 0.09, 8);
  }
  for (let u = i0 + 1; u < i1; u += 2.4) b.boxAt(M.lamp, '#f4fbff', u, ceil - 0.06, (kj0 + kj1) / 2, 1.2, 0.05, 0.18);
  b.plane(sign, '#ffffff', 1.1, 1.1, i0 + 0.02, Y + 1.9, (dj0 + dj1) / 2, Math.PI / 2, atlasUV(ATLAS.LOGO));   // quadro
  b.boxAt(M.inPaint, '#7a5235', i1 - 0.4, Y, j0 + 0.45, 0.5, 0.5, 0.5);
  b.bush(M.inPlant, '#3f7d3a', i1 - 0.4, Y + 0.45, j0 + 0.45, 0.42);
  return { batch: b, seats, tables };
}

function table(b, M, look, style, u, v, Y, seats) {
  const main = look.main, dark = look.dark, accent = look.accent;
  if (style === 'booth') {              // mesa com dois sofás estofados
    b.boxAt(M.inPaint, '#e9e6df', u, Y + 0.74, v, 1.2, 0.05, 0.75);
    b.cyl(M.inMetal, '#c7ccd2', u, Y, v, 0.05, 0.05, 0.74, 8);
    for (const s of [-1, 1]) {
      b.boxAt(M.inFabric, main, u, Y, v + s * 0.85, 1.3, 0.45, 0.55);
      b.boxAt(M.inFabric, main, u, Y + 0.45, v + s * 1.08, 1.3, 0.65, 0.12);
      seats.push({ u, v: v + s * 0.82, y: Y + 0.48, face: [0, -s] });
    }
    return;
  }
  const low = style === 'low', th = low ? 0.42 : style === 'stool' ? 1.0 : 0.76;
  b.boxAt(low || style === 'wood' ? M.inWood : M.inPaint, low ? '#6b4a2f' : style === 'wood' ? '#9c6b42' : '#f0ece4', u, Y + th - 0.05, v, 1.1, 0.05, 0.8);
  for (const du of [-0.45, 0.45]) for (const dv of [-0.3, 0.3]) b.boxAt(M.inWood, '#5a3e28', u + du, Y, v + dv, 0.06, th - 0.05, 0.06);
  for (const s of [-1, 1]) {
    const cv = v + s * 0.72, chair = style === 'color' ? (s < 0 ? accent : main) : low ? '#c43d3d' : dark;
    if (low) b.boxAt(M.inFabric, chair, u, Y, cv, 0.55, 0.08, 0.5);       // almofada (zabuton)
    else {
      const sh = style === 'stool' ? 0.75 : 0.45;
      b.boxAt(M.inWood, chair, u, Y + sh, cv, 0.45, 0.05, 0.42);
      for (const du of [-0.18, 0.18]) for (const dv of [-0.17, 0.17]) b.boxAt(M.inWood, '#3a2a1e', u + du, Y, cv + dv, 0.04, sh, 0.04);
      if (style !== 'stool') b.boxAt(M.inWood, chair, u, Y + sh, cv + s * 0.2, 0.45, 0.5, 0.04);
    }
    seats.push({ u, v: cv, y: Y + (low ? 0.12 : style === 'stool' ? 0.8 : 0.5), face: [0, -s] });
  }
}
