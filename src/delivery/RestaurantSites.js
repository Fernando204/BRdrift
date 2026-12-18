/**
 * Terreno de um restaurante: referencial, planta (prédio, varanda, estacionamento, vaga de retirada, porta) e consultas
 * geométricas. Sem Three.js: o gerador dos lugares (tools/gerar_entregas.mjs), os testes e o jogo usam o mesmo código.
 *
 * Referencial do terreno (o dos centros de frete e da peixaria): origem no meio da frente do lote, no fim da calçada;
 * u corre ao longo da rua (cos a, sin a) e v entra no lote (-sin a, cos a). O lote vai de u = -w/2 a w/2 e de v = 0
 * (junto à calçada) a v = d (fundo). O grupo 3D usa rotation.y = -a: o (x, z) local do grupo é exatamente (u, v).
 *
 * Planta: o prédio fica de um lado (site.side = +1: lado +u) e o estacionamento do outro, com as vagas de frente para o
 * fundo do lote e a entrada de carros (rebaixo do meio-fio) no meio dele. A vaga mais perto do prédio é a de RETIRADA.
 * Na frente do prédio, a varanda (mesas, floreiras) e a porta de vidro dupla com dois balizadores: pessoas passam,
 * carros não (a colisão do carro e da pessoa contra paredes usa o mesmo raio de 1,05 m; contra os postes, 1 m e 0,32 m).
 */
export const WALL = 0.25;          // espessura das paredes
export const DOOR_W = 2.6;         // vão da porta (duas folhas de vidro abertas)
export const BAY_W = 2.6, BAY_D = 5.0;
export const FLOOR_Y = 0.045;      // piso do terreno (pátio e salão) sobre o nível da rua
export const BUILDING_H = { hamburgueria: 5.4, pizzaria: 5.0, tradicional: 4.6, lanchonete: 4.4, mexicano: 4.8, japones: 4.6, fastfood: 5.6, brasileira: 4.4 };

const LAYOUTS = new WeakMap(), FRAMES = new WeakMap();

/** Planta do terreno (tudo no referencial u, v). Calculada uma vez por terreno. */
export function siteLayout(site) {
  const memo = LAYOUTS.get(site);
  if (memo) return memo;
  const { w, d } = site, side = site.side || 1, cat = site.cat;
  const bw = clamp(Math.round(w * 0.52 * 2) / 2, 12, cat === 'fastfood' ? 17.5 : 16.5);
  const front = clamp(d - 15.5 - 0.6, 2.6, 6);                       // varanda (v de 0 até a fachada)
  const bd = Math.min(15.5, d - front - 0.6);
  const edge = w / 2 - 0.8;
  const bu0 = side > 0 ? edge - bw : -edge, bu1 = bu0 + bw;
  const building = { u0: bu0, u1: bu1, v0: front, v1: front + bd, h: BUILDING_H[cat] || 5 };
  // estacionamento: do outro lado do prédio, até a divisa
  const pu0 = side > 0 ? -w / 2 + 0.6 : bu1 + 1.0, pu1 = side > 0 ? bu0 - 1.0 : w / 2 - 0.6;
  const n = Math.max(1, Math.floor((pu1 - pu0 - 0.3) / BAY_W));
  const bays = [];
  const bayV = d - 0.4 - BAY_D / 2;
  for (let i = 0; i < n; i++) {
    // da vaga junto ao prédio para fora: a primeira é a de retirada
    const u = side > 0 ? pu1 - 0.15 - BAY_W * (i + 0.5) : pu0 + 0.15 + BAY_W * (i + 0.5);
    bays.push({ u, v: bayV, pickup: i === 0 });
  }
  const parking = { u0: pu0, u1: pu1, v0: 0, v1: d - 0.2 };
  const drive = { u: (pu0 + pu1) / 2, half: Math.min((pu1 - pu0) / 2 - 0.4, 3.6) };
  // porta: no meio da fachada, puxada um pouco para o lado do estacionamento
  const doorU = (bu0 + bu1) / 2 - side * bw * 0.16;
  const door = { u: doorU, v: front, w: DOOR_W };
  const bollards = [-0.62, 0.62].map(du => ({ u: doorU + du, v: front - 0.5, r: 0.12 }));
  // balcão: atravessa o salão a 60% da profundidade (cozinha atrás dele)
  const counterV = front + bd * 0.58;
  const counter = { u0: bu0 + bw * 0.22, u1: bu1 - bw * 0.22, v0: counterV, v1: counterV + 0.75 };
  const kitchenV = counterV + 0.75;
  const L = {
    lot: { u0: -w / 2, u1: w / 2, v0: 0, v1: d }, building, parking, bays, drive, door, bollards, counter, kitchenV, side,
    terrace: { u0: bu0, u1: bu1, v0: 0.4, v1: front - 0.8 },
    pickupBay: bays[0],
    /** Onde o atendente fica (atrás do balcão, de frente para o salão). */
    clerk: { u: (counter.u0 + counter.u1) / 2, v: counter.v1 + 0.75 },
    /** Janela do drive-thru (fast-food): na parede do lado do estacionamento. */
    driveWindow: cat === 'fastfood' ? { u: side > 0 ? bu0 : bu1, v: front + bd * 0.45 } : null,
  };
  LAYOUTS.set(site, L);
  return L;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Referencial do terreno (mesmas contas de FreightSites.siteFrame). */
export function frameOf(site) {
  const memo = FRAMES.get(site);
  if (memo) return memo;
  const c = Math.cos(site.a), s = Math.sin(site.a);
  const F = {
    c, s,
    toWorld: (u, v) => ({ x: site.x + c * u - s * v, z: site.z + s * u + c * v }),
    toLocal: (x, z) => ({ u: (x - site.x) * c + (z - site.z) * s, v: -(x - site.x) * s + (z - site.z) * c }),
    /** Rumo do jogo (frente = (sin h, cos h)) de quem anda na direção (du, dv) do terreno. */
    heading: (du, dv) => Math.atan2(c * du - s * dv, s * du + c * dv),
    /** Retângulo do terreno [u0, v0, u1, v1] como obstáculo do CityMap [x, z, cos, sin, meia largura, meia profundidade]. */
    rect: (u0, v0, u1, v1) => {
      const p = { x: site.x + c * (u0 + u1) / 2 - s * (v0 + v1) / 2, z: site.z + s * (u0 + u1) / 2 + c * (v0 + v1) / 2 };
      return [p.x, p.z, c, s, Math.abs(u1 - u0) / 2, Math.abs(v1 - v0) / 2];
    },
  };
  FRAMES.set(site, F);
  return F;
}

const inRect = (r, u, v, m = 0) => u > r.u0 - m && u < r.u1 + m && v > r.v0 - m && v < r.v1 + m;

/** Perto do terreno (teste barato antes das contas). */
export function nearSite(site, x, z, r = 0) {
  const R = Math.hypot(site.w / 2, site.d) + r + 2;
  return Math.abs(x - site.x) < R && Math.abs(z - site.z) < R;
}

/** O ponto está no terreno (com margem)? */
export function inLot(site, x, z, margin = 0) {
  if (!nearSite(site, x, z, margin)) return false;
  const p = frameOf(site).toLocal(x, z);
  return inRect(siteLayout(site).lot, p.u, p.v, margin);
}

/** Dentro do salão (paredes para dentro)? */
export function inBuilding(site, x, z, margin = 0) {
  if (!nearSite(site, x, z)) return false;
  const p = frameOf(site).toLocal(x, z), B = siteLayout(site).building;
  return inRect(B, p.u, p.v, margin);
}

/**
 * A pé: na calçada da porta (até 3,2 m dela, do lado de fora) ou dentro do salão diante do balcão. É onde aparece o
 * botão do restaurante.
 */
export function atDoor(site, x, z) {
  if (!nearSite(site, x, z)) return false;
  const L = siteLayout(site), p = frameOf(site).toLocal(x, z), D = L.door, C = L.counter;
  if (Math.abs(p.u - D.u) < 2.4 && p.v > D.v - 3.4 && p.v < D.v + 0.4) return true;
  return p.u > C.u0 - 0.6 && p.u < C.u1 + 0.6 && p.v > C.v0 - 2.6 && p.v < C.v0;
}

/** De carro: dentro do pátio (estacionamento ou junto à varanda), devagar. */
export function carAtRestaurant(site, x, z, speed = 0) {
  if (speed > 3.2 || !nearSite(site, x, z)) return false;
  const L = siteLayout(site), p = frameOf(site).toLocal(x, z);
  return inRect(L.parking, p.u, p.v, 0.3) || (inRect(L.lot, p.u, p.v, 0.2) && p.v < L.building.v0 - 0.5);
}

/** Ponto da rua diante da entrada do estacionamento (o GPS leva até aqui). */
export function entrancePoint(site) {
  const L = siteLayout(site);
  return frameOf(site).toWorld(L.drive.u, -(site.walk || 2.6) - 2);
}

/** Centro da vaga de retirada no mundo e o rumo de quem estaciona nela (de frente para o fundo do lote). */
export function pickupSpot(site) {
  const L = siteLayout(site), f = frameOf(site), b = L.pickupBay;
  return { ...f.toWorld(b.u, b.v), h: f.heading(0, 1) };
}

/** Rebaixo do meio-fio na entrada do estacionamento: [x, z, meia largura, k, rampa] (formato dos Curbs). */
export function drivewayOf(site) {
  const L = siteLayout(site), p = frameOf(site).toWorld(L.drive.u, -(site.walk || 2.6) * 0.5);
  return [p.x, p.z, L.drive.half, 0, 100];
}

/**
 * Paredes e balcão como retângulos [u0, v0, u1, v1] (obstáculos): a fachada tem o vão da porta. Parede do drive-thru
 * inteira (a janela é só visual). Mesas e cadeiras são círculos (ver solidsCircles): a pessoa passa entre elas.
 */
export function siteSolids(site) {
  const L = siteLayout(site), B = L.building, D = L.door, C = L.counter, W = WALL;
  return [
    [B.u0, B.v1 - W, B.u1, B.v1],                         // fundos
    [B.u0, B.v0, B.u0 + W, B.v1],                         // laterais
    [B.u1 - W, B.v0, B.u1, B.v1],
    [B.u0, B.v0, D.u - D.w / 2, B.v0 + W],                // fachada (dos dois lados da porta)
    [D.u + D.w / 2, B.v0, B.u1, B.v0 + W],
    [C.u0, C.v0, C.u1, C.v1],                             // balcão
    // divisória da cozinha (com o passa-pratos) só atrás do balcão: as pontas ficam livres para o atendente
    [C.u0, L.kitchenV + 1.4, C.u1, L.kitchenV + 1.65],
  ];
}

/**
 * Mesas do salão (u, v): entre a fachada e o balcão, longe do caminho da porta (no máximo 8). O interior desenha as
 * mesas aqui e a colisão usa os mesmos pontos (círculos: a pessoa passa entre elas).
 */
export function diningTables(site) {
  const L = siteLayout(site), B = L.building, C = L.counter, D = L.door;
  const i0 = B.u0 + WALL + 0.01, i1 = B.u1 - WALL - 0.01, j0 = B.v0 + WALL + 0.01, dj0 = j0 + 0.9, dj1 = C.v0 - 1.5, out = [];
  // a primeira fileira fica a 2,4 m da fachada: sobra um corredor de entrada entre a porta e as mesas
  for (let v = dj0 + 1.5; v <= dj1 - 0.5; v += 2.4) for (let u = i0 + 1.2; u <= i1 - 1.0; u += 2.6) {
    if (Math.abs(u - D.u) < 1.7 && v < j0 + 3.4) continue;
    out.push([u, v]);
  }
  return out.slice(0, 8);
}

/** Balizadores, postes, totem, floreiras e mesas do salão: círculos [u, v, r]. */
export function siteCircles(site) {
  const L = siteLayout(site), B = L.building, P = L.parking, side = L.side;
  const out = L.bollards.map(b => [b.u, b.v, b.r]);
  for (const [u, v] of diningTables(site)) out.push([u, v, 0.55]);
  for (const u of [B.u0 + 0.5, B.u1 - 0.5]) out.push([u, B.v0 - 0.55, 0.45]);              // floreiras da fachada
  const poles = (P.u1 - P.u0) > 8 ? [P.u0 + 0.5, P.u1 - 0.5] : [side > 0 ? P.u0 + 0.5 : P.u1 - 0.5];
  for (const u of poles) out.push([u, site.d - 0.6, 0.15]);                                   // postes do estacionamento
  if (site.cat === 'fastfood') out.push([side > 0 ? P.u0 + 0.6 : P.u1 - 0.6, 0.7, 0.25]);     // totem alto
  else out.push([side > 0 ? L.lot.u1 - 1.3 : L.lot.u0 + 1.3, 0.75, 0.6]);                     // totem baixo
  return out;
}

/** Muros do terreno (fundo e divisa do estacionamento) como retângulos [u0, v0, u1, v1]. */
export function lotWalls(site) {
  const L = siteLayout(site), fenceU = L.side > 0 ? L.lot.u0 : L.lot.u1 - 0.25;
  return [[L.lot.u0, site.d - 0.25, L.lot.u1, site.d], [fenceU, 1.5, fenceU + 0.25, site.d - 0.25]];
}

/** Sobreposição (SAT) do terreno com um retângulo girado [x, z, cos, sin, meia largura, meia profundidade]. */
export function lotOverlaps(site, rect, shrink = 0.2) {
  const f = frameOf(site), c = f.toWorld(0, site.d / 2);
  const A = [c.x, c.z, f.c, f.s, site.w / 2, site.d / 2];
  const axes = [[A[2], A[3]], [-A[3], A[2]], [rect[2], rect[3]], [-rect[3], rect[2]]];
  for (const [ax, az] of axes) {
    const proj = R => { const m = R[0] * ax + R[1] * az, e = Math.abs((R[2] * ax + R[3] * az) * R[4]) + Math.abs((-R[3] * ax + R[2] * az) * R[5]); return [m - e, m + e]; };
    const [a0, a1] = proj(A), [b0, b1] = proj(rect);
    if (a1 - shrink <= b0 || b1 - shrink <= a0) return false;
  }
  return true;
}

/** O lote (com margem) é deste restaurante: construções, árvores e mobiliário gerados pelo mapa não entram. */
export function siteBlocks(site, x, z, r = 0) {
  return inLot(site, x, z, r);
}
