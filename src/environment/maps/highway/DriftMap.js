import {
  CENTER, XMAS_TREE, ring, polar, PAD, LINKS, PERIM, BOULEVARD, SERVICE_ROAD, AVENUE, MOUTH, GATE, SERVICE_GATE, SERVICE_R, LOT, PADDOCK, STANDS, STAND, standPoint, WORKSHOP_SITE, shorePoints,
} from './DriftLayout.js';

/**
 * A Ilha do Drift nos mapas (minimapa e mapa em tela cheia): a ilha, a pista com o pátio e as ligações, as
 * arquibancadas, as ruas e a oficina. `P(x, z)` converte o mundo para a tela; `scale` é px/m. Os contornos são
 * calculados uma vez.
 */
let shapes = null;
function outlines() {
  if (shapes) return shapes;
  const loop = f => Array.from({ length: 73 }, (_, k) => { const phi = k / 72 * Math.PI * 2, p = polar(phi, f(phi)); return [p.u, p.v]; });
  return shapes = {
    shore: shorePoints(18).map(p => [p.u + p.nu * p.band * 0.9, p.v + p.nv * p.band * 0.9]),
    lawn: [[-PERIM.u, PERIM.v0], [PERIM.u, PERIM.v0], ...Array.from({ length: 25 }, (_, k) => { const p = polar(Math.PI / 2 - k / 24 * Math.PI, PERIM.r); return [p.u, p.v]; })],
    outer: loop(ring.re), inner: loop(ring.ri), pad: Array.from({ length: 25 }, (_, k) => [PAD.u + Math.sin(k / 24 * Math.PI * 2) * PAD.r, PAD.v + Math.cos(k / 24 * Math.PI * 2) * PAD.r]),
    links: LINKS.map(l => l.pts.filter((_, i) => i % 3 === 0 || i === l.pts.length - 1).map(p => [p.u, p.v])),
    service: SERVICE_ROAD.filter((_, i) => i % 3 === 0 || i === SERVICE_ROAD.length - 1).map(p => [p.u, p.v]),
    stands: STANDS.map(m => [[-STAND.width / 2, 0], [STAND.width / 2, 0], [STAND.width / 2, m.depth], [-STAND.width / 2, m.depth]].map(([x, z]) => { const p = standPoint(m, x, z); return [p.u, p.v]; })),
  };
}

export function drawDriftMap(cx, g, P, scale) {
  const S = outlines(), w = { x: 0, z: 0 }, xy = ([u, v]) => { cx.frame.world(u, v, w); const q = P(w.x, w.z); return [q[0], q[1]]; };
  const path = (list, close = false) => { g.beginPath(); list.forEach((p, i) => { const [x, y] = xy(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); if (close) g.closePath(); };
  const fill = (list, color) => { path(list, true), g.fillStyle = color, g.fill(); };
  const line = (list, width, color) => { path(list), g.strokeStyle = color, g.lineWidth = Math.max(1.2, width * scale), g.stroke(); };
  const rect = R => [[R.u0, R.v0], [R.u1, R.v0], [R.u1, R.v1], [R.u0, R.v1]];
  g.save();
  g.lineJoin = 'round', g.lineCap = 'butt';
  if (scale < 0.05) {                                                    // a ponte inteira na tela: só a ilha e o anel
    fill(S.shore, '#d6c496'), fill(S.lawn, '#4f7d3f'), line(S.outer, 34, '#e3e5e8');
    g.restore();
    return cx.inter && (g.strokeStyle = '#e3e5e8', cx.inter.drawMap(g, P, 3));
  }
  fill(S.shore, '#d6c496'), fill(S.lawn, '#4f7d3f');
  const road = '#d7dadf';
  fill(rect(LOT), 'rgba(120,126,134,.95)'), fill(rect(PADDOCK), 'rgba(120,126,134,.95)');
  line(S.service, 7, road), line([[0, MOUTH - 2], [0, BOULEVARD.v]], 2 * AVENUE.half, road), line([[-BOULEVARD.u, BOULEVARD.v], [BOULEVARD.u, BOULEVARD.v]], 2 * BOULEVARD.half, road);
  line([[0, BOULEVARD.v], [0, CENTER.v - ring.re(Math.PI) + 4]], 2 * GATE.half, road);
  const a = polar(SERVICE_GATE.phi, ring.re(SERVICE_GATE.phi) - 2), b = polar(SERVICE_GATE.phi, SERVICE_R);
  line([[a.u, a.v], [b.u, b.v]], 2 * SERVICE_GATE.half, road);
  for (const s of S.stands) fill(s, '#2f7fd0');
  // pista: o anel (com o miolo de grama), o pátio e as ligações
  path(S.outer, true), g.fillStyle = '#3a3e46', g.fill(), fill(S.inner, '#4f7d3f');
  for (const l of S.links) line(l, 15, '#3a3e46');
  fill(S.pad, '#3a3e46');
  path(S.outer, true), g.strokeStyle = '#ff5a4a', g.lineWidth = Math.max(1, 1.6 * scale), g.stroke();
  g.strokeStyle = road, cx.inter.drawMap(g, P, Math.max(3, 9.4 * scale));
  // árvore de Natal: um pinheirinho com a estrela
  const [tx, ty] = xy([XMAS_TREE.u, XMAS_TREE.v]), t = Math.max(5, XMAS_TREE.r * scale);
  g.fillStyle = '#17a045', g.strokeStyle = '#0a2b14', g.lineWidth = 1;
  g.beginPath(), g.moveTo(tx, ty - t * 1.3), g.lineTo(tx + t * 0.85, ty + t * 0.8), g.lineTo(tx - t * 0.85, ty + t * 0.8), g.closePath(), g.fill(), g.stroke();
  g.fillStyle = '#ffd23f', g.beginPath(), g.arc(tx, ty - t * 1.3, t * 0.3, 0, 7), g.fill();
  // oficina: quadrado escuro com a chave (o mesmo ícone das outras oficinas, na cor desta)
  const [x, y] = xy([WORKSHOP_SITE.u - 20, WORKSHOP_SITE.v - 5]), r = Math.max(6, 9 * scale);
  g.fillStyle = '#1f5fbf', g.strokeStyle = '#ffd23f', g.lineWidth = Math.max(1.5, r * 0.18);
  g.beginPath(), g.roundRect(x - r, y - r, r * 2, r * 2, r * 0.35), g.fill(), g.stroke();
  g.translate(x, y), g.rotate(-Math.PI / 4), g.fillStyle = '#fff', g.fillRect(-r * 0.62, -r * 0.13, r * 1.24, r * 0.26);
  for (const s of [-1, 1]) g.beginPath(), g.arc(s * r * 0.62, 0, r * 0.3, 0, 7), g.fill();
  g.restore();
}

export function drawDriftLabel(cx, g, P) {
  const p = cx.frame.world(0, -20), q = P(p.x, p.z), x = q[0] + 12, y = q[1], text = `${cx.name} · ${cx.info}`;
  g.font = '700 13px system-ui, sans-serif', g.textAlign = 'left', g.textBaseline = 'middle';   // do outro lado da ponte, como o das cidades
  g.lineWidth = 3, g.strokeStyle = 'rgba(8,20,30,.85)', g.fillStyle = '#ffd84a';
  g.strokeText(text, x, y), g.fillText(text, x, y);
  g.textAlign = 'left';
}
