import {
  PLATFORM, FACE, F_WIDTH, STRIP_CENTER, AVENUE_B, RING, ROAD_W, VIA_W, DECEL, ACCEL,
  CAR_LOT, TRUCK_LOT, RESTAURANT, SHOP, CANOPY,
} from './RestLayout.js';

/**
 * Desenho do Posto Maré Alta nos mapas (minimapa e mapa em tela cheia): aterro, via marginal, avenida, anéis, vias de
 * serviço, viadutos A e B, estacionamentos e os três prédios (cobertura das bombas, loja e restaurante).
 * `P(x, z)` converte o mundo para a tela (pode devolver sempre o mesmo array: aqui só se lê na hora); `scale` é px/m.
 */
export function drawStationMap(rest, g, P, scale, { labels = false } = {}) {
  const M = rest.M, tmp = { x: 0, z: 0 };
  const xy = (a, b) => { const w = M.xz(a, b, tmp), q = P(w.x, w.z); return [q[0], q[1]]; };
  const w = m => Math.max(1.2, m * scale);
  const path = list => { g.beginPath(); list.forEach(([a, b], i) => { const [x, y] = xy(a, b); i ? g.lineTo(x, y) : g.moveTo(x, y); }); };
  const road = (list, width, color) => { path(list), g.strokeStyle = color, g.lineWidth = w(width), g.stroke(); };
  const box = (cx, cb, len, wid, fill, stroke) => {
    path([[cx - len / 2, cb - wid / 2], [cx + len / 2, cb - wid / 2], [cx + len / 2, cb + wid / 2], [cx - len / 2, cb + wid / 2]]);
    g.closePath(), g.fillStyle = fill, g.fill();
    if (stroke) g.strokeStyle = stroke, g.lineWidth = Math.max(1, 0.8 * scale * 2), g.stroke();
  };
  g.save();
  g.lineCap = 'butt', g.lineJoin = 'round';

  // aterro
  path([[PLATFORM.a0, FACE], [PLATFORM.a1, FACE], [PLATFORM.a1, PLATFORM.b1], [PLATFORM.a0, PLATFORM.b1]]);
  g.closePath(), g.fillStyle = 'rgba(88,104,86,.92)', g.fill();
  g.strokeStyle = '#0c2436', g.lineWidth = Math.max(1, 2 * scale), g.stroke();
  // estacionamentos
  box((CAR_LOT.a0 + CAR_LOT.a1) / 2, (CAR_LOT.b0 + CAR_LOT.b1) / 2, CAR_LOT.a1 - CAR_LOT.a0, CAR_LOT.b1 - CAR_LOT.b0, 'rgba(70,76,84,.95)');
  box((TRUCK_LOT.a0 + TRUCK_LOT.a1) / 2, (TRUCK_LOT.b0 + TRUCK_LOT.b1) / 2, TRUCK_LOT.a1 - TRUCK_LOT.a0, TRUCK_LOT.b1 - TRUCK_LOT.b0, 'rgba(70,76,84,.95)');

  const A = RING.a, AV = AVENUE_B, FB = STRIP_CENTER;
  // via marginal e as faixas de desaceleração e aceleração, avenida, vias de serviço
  road([[DECEL.start, FACE + 2.2], [DECEL.nose, FB], [ACCEL.nose, FB], [ACCEL.end, FACE + 2.2]], F_WIDTH, '#d7dadf');
  road([[-A, FB], [-A, AV]], ROAD_W, '#d7dadf');
  road([[A, FB], [A, AV]], ROAD_W, '#d7dadf');
  road([[-A, AV], [A, AV]], ROAD_W, '#d7dadf');
  for (const a of [rest.s1, rest.s2]) road([[a, AV], [a, (TRUCK_LOT.b0 + TRUCK_LOT.b1) / 2]], ROAD_W, '#d7dadf');
  road([[rest.s4, AV], [rest.s4, CANOPY.b]], ROAD_W, '#d7dadf');
  road([[rest.carAccess, AV], [rest.carAccess, CAR_LOT.b0 + 2]], ROAD_W, '#d7dadf');
  road([[TRUCK_LOT.a0, (TRUCK_LOT.b0 + TRUCK_LOT.b1) / 2], [TRUCK_LOT.a1, (TRUCK_LOT.b0 + TRUCK_LOT.b1) / 2]], 14, '#d7dadf');
  // anéis (pista circular e ilha verde)
  for (const s of [-1, 1]) {
    const [x, y] = xy(s * A, AV), [x2, y2] = xy(s * A + (RING.r - 4), AV), r = Math.hypot(x2 - x, y2 - y);
    g.beginPath(), g.arc(x, y, r, 0, 7), g.strokeStyle = '#d7dadf', g.lineWidth = w(8), g.stroke();
    g.beginPath(), g.arc(x, y, Math.max(1, RING.island * scale), 0, 7), g.fillStyle = '#4f7d3f', g.fill();
  }
  // viadutos A (ida → anel oeste) e B (anel leste → ida), um tom mais claro que as vias de baixo
  road(rest.viaA.pts.map(p => [p.a, p.b]), VIA_W, '#f1f3f5');
  road(rest.viaB.pts.map(p => [p.a, p.b]), VIA_W, '#f1f3f5');
  // prédios: cobertura das bombas (laranja), loja (azul) e restaurante (vermelho)
  box(CANOPY.a, CANOPY.b, CANOPY.len, CANOPY.wid, '#f08a24', '#7a3f0c');
  box(SHOP.a, SHOP.b, SHOP.len, SHOP.wid, '#2f7fd0', '#123a66');
  box(RESTAURANT.a, RESTAURANT.b, RESTAURANT.len, RESTAURANT.wid, '#c8453b', '#6a1c16');

  if (labels) {
    g.font = '700 13px system-ui, sans-serif', g.textAlign = 'left', g.textBaseline = 'middle';
    g.lineWidth = 3, g.strokeStyle = 'rgba(8,20,30,.9)', g.fillStyle = '#ffd84a';
    const [x0, y] = xy(0, PLATFORM.b1), x = x0 + 10;
    g.strokeText('Posto Maré Alta · restaurante', x, y), g.fillText('Posto Maré Alta · restaurante', x, y);
    if (scale > 0.5) {
      g.font = '600 11px system-ui, sans-serif', g.fillStyle = '#fff';
      for (const [t, a, b] of [['Bombas', CANOPY.a, CANOPY.b], ['Loja', SHOP.a, SHOP.b], ['Restaurante', RESTAURANT.a, RESTAURANT.b], ['Caminhões', (TRUCK_LOT.a0 + TRUCK_LOT.a1) / 2, (TRUCK_LOT.b0 + TRUCK_LOT.b1) / 2 + 20]]) {
        const [tx, ty] = xy(a, b);
        g.strokeText(t, tx, ty), g.fillText(t, tx, ty);
      }
    }
  }
  g.restore();
}
