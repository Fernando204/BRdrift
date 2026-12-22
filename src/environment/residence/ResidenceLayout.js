/**
 * Residência do protagonista (Salto de Pirapora, Rua Mário Antunes dos Santos): medidas do terreno, da
 * garagem e dos portões, referencial do lote e consultas geométricas. Sem Three.js: os testes usam direto.
 *
 * Prédio pequeno de três pavimentos: garagem aberta no térreo (pilotis) atrás de portões de barras
 * verticais, dois andares de apartamentos com janelas de veneziana branca, volume central cinza (a
 * escada) e varandas na lateral direita. O protagonista mora no apartamento 4 (último andar).
 *
 * Referencial igual ao da boate e da oficina: origem na frente do lote, junto à calçada; u corre ao
 * longo da rua (+u fica à direita de quem olha o prédio da rua); v aponta para a rua (+) e para o
 * fundo do lote (-). O grupo 3D usa rotation.y = rotation, então o (x, z) local do grupo é (u, v).
 *
 * O lugar (x, z, rotation, street) é o do mapa atual (placeResidence, chamado por maps/citySites.js); aqui, o de Salto
 * (a frente do lote fica a meia pista + calçada da classe da rua do eixo dela; ver test/Residence.test.js).
 */
export const RESIDENCE_LAYOUT = Object.seal({
  x: -1561.242,   // recuado 1,3 m em 2026-12 (calçadas mais largas: a frente fica no fim da calçada)
  z: 2571.305,
  rotation: 0.90785,
  street: 'Rua Mário Antunes dos Santos',
  sidewalk: 2.6,
  name: 'Residência do protagonista',
  apartment: 4,
  /** Terreno reservado: construções e árvores geradas pelo mapa não entram aqui. */
  footprint: Object.freeze({ u0: -5.6, u1: 5.6, v0: -25.5, v1: 0.3 }),
  /** Lote murado (piso pavimentado da frente; o fundo é fechado). */
  lot: Object.freeze({ u0: -5.5, u1: 5.5, v0: -25, v1: 0 }),
  /** Rampa de acesso dos carros: atravessa a parte de dentro da calçada até a soleira do portão. */
  ramp: Object.freeze({ u0: -5.05, u1: 0.35, v0: 0, v1: 1.1 }),
  /** Bloco do prédio (térreo fechado atrás da garagem; dois andares por cima de tudo). */
  building: Object.freeze({ u0: -5.5, u1: 3.9, v0: -16.5, v1: -1.0 }),
  /** Garagem coberta (pilotis), entre a fachada e a parede cinza do fundo, onde fica a porta de alumínio. */
  garage: Object.freeze({ u0: -5.3, u1: 3.9, v0: -8.6, v1: -1.0, ceiling: 2.75 }),
  /** Corredor lateral (piso de concreto, muro branco), sob as varandas. */
  passage: Object.freeze({ u0: 3.9, u1: 5.3, v0: -16.5, v1: -0.25 }),
  /** Porta de alumínio do hall da escada (fundo da garagem). */
  door: Object.freeze({ u0: 1.75, u1: 2.65, v: -8.6, height: 2.1 }),
  /** Alturas: piso do 1º andar, pé-direito entre andares, laje de cobertura, platibanda e o volume da escada. */
  levels: Object.freeze({ first: 3.0, step: 2.9, roof: 8.95, parapet: 9.65, tower: 10.45 }),
  /** Volume central cinza (escada), na fachada. */
  tower: Object.freeze({ u0: -2.1, u1: 0.5, front: -0.85 }),
});

export const RES_LOT_Y = 0.12;        // piso do lote e da garagem (um degrau acima da calçada)
const RAMP_LOW = 0.035;               // pé da rampa, na calçada

/** Portões da frente (linha do lote em v = -0,25): o de carro tem duas folhas; o social, uma. */
export const GATE_LINE = -0.25;
export const GATES = Object.freeze({
  car: Object.freeze({
    height: 2.15,
    leaves: Object.freeze([
      Object.freeze({ u: -5.05, len: 2.7, dir: 1 }),    // dobradiça à esquerda, folha fechada para +u
      Object.freeze({ u: 0.35, len: 2.7, dir: -1 }),    // dobradiça à direita, folha fechada para -u
    ]),
  }),
  walk: Object.freeze({
    height: 2.15,
    leaves: Object.freeze([Object.freeze({ u: 1.65, len: 1.0, dir: -1 })]),
  }),
});
export const GATE_OPEN_ANGLE = Math.PI / 2 * 0.97;   // as folhas abrem para dentro, quase encostando no muro
const GATE_THICK = 0.06;

/** Vagas da garagem (o carro de frente para a parede do fundo). A 2 é a do apartamento 4. */
export const GARAGE_BAYS = Object.freeze([
  Object.freeze({ id: 'AP 3', u: -3.55, v: -6.1 }),
  Object.freeze({ id: 'AP 4', u: -0.85, v: -6.1, mine: true }),
]);

/** Ponto de largada do modo ?debug=casa: na rua, diante do portão, de frente para o prédio. */
export const DEBUG_SPOT = Object.freeze({ u: -2.35, v: 5.5 });

let COS = Math.cos(RESIDENCE_LAYOUT.rotation), SIN = Math.sin(RESIDENCE_LAYOUT.rotation);

/** Ponto do lote (u, v) no mundo. */
export function residenceWorldPoint(u, v) {
  const L = RESIDENCE_LAYOUT;
  return { x: L.x + u * COS + v * SIN, z: L.z - u * SIN + v * COS };
}

/** Ponto do mundo no referencial do lote. */
export function residenceToLocal(x, z) {
  const dx = x - RESIDENCE_LAYOUT.x, dz = z - RESIDENCE_LAYOUT.z;
  return { u: dx * COS - dz * SIN, v: dx * SIN + dz * COS };
}

/** Rumo no mundo (como o do carro) de uma direção (du, dv) do lote. */
export function residenceHeading(du, dv) {
  return Math.atan2(du * COS + dv * SIN, -du * SIN + dv * COS);
}

/** Rumo de quem olha da rua para o prédio. */
export let HEADING_TO_BUILDING = residenceHeading(0, -1);

/** Muda o prédio de lugar: { x, z, rotation, street, sidewalk } (cada cidade tem o seu; ver maps/citySites.js). */
export function placeResidence(site) {
  Object.assign(RESIDENCE_LAYOUT, site);
  COS = Math.cos(site.rotation), SIN = Math.sin(site.rotation);
  HEADING_TO_BUILDING = residenceHeading(0, -1);
}

/** Retângulo do lote [u0, v0, u1, v1] no formato de obstáculo do CityMap. */
export function residenceRect(u0, v0, u1, v1) {
  const c = residenceWorldPoint((u0 + u1) / 2, (v0 + v1) / 2);
  return [c.x, c.z, COS, -SIN, Math.abs(u1 - u0) / 2, Math.abs(v1 - v0) / 2];
}

const near = (x, z, d = 40) => Math.abs(x - RESIDENCE_LAYOUT.x) < d && Math.abs(z - RESIDENCE_LAYOUT.z) < d;
const inRect = (r, u, v, m = 0) => u > r.u0 - m && u < r.u1 + m && v > r.v0 - m && v < r.v1 + m;

/**
 * O que o mapa gera e não pode ficar no lote. Com o retângulo da construção ([x, z, cos, sin, meia
 * largura, meia profundidade], o mesmo do CityMap) o teste é exato: só sai quem invade o lote, e as
 * casas vizinhas ficam. Sem ele (árvores), vale o círculo de raio r.
 */
export function residenceBlocks(x, z, r, rect = null) {
  if (!near(x, z, 60)) return false;
  const F = RESIDENCE_LAYOUT.footprint;
  if (!rect) {
    const { u, v } = residenceToLocal(x, z);
    return inRect(F, u, v, r);
  }
  return rectOverlapsFootprint(rect, F);
}

/** Retângulo girado do mapa × retângulo do lote (eixos separadores; os dois são convexos). */
function rectOverlapsFootprint(o, F) {
  const c = residenceToLocal(o[0], o[1]);
  // eixos do retângulo do mapa no referencial do lote
  const ax = { u: o[2] * COS - o[3] * SIN, v: o[2] * SIN + o[3] * COS };
  const az = { u: -ax.v, v: ax.u };
  const fc = { u: (F.u0 + F.u1) / 2, v: (F.v0 + F.v1) / 2 }, fu = (F.u1 - F.u0) / 2, fv = (F.v1 - F.v0) / 2;
  const d = { u: c.u - fc.u, v: c.v - fc.v };
  const axes = [{ u: 1, v: 0 }, { u: 0, v: 1 }, ax, az];
  for (const n of axes) {
    const rf = fu * Math.abs(n.u) + fv * Math.abs(n.v);
    const ro = o[4] * Math.abs(ax.u * n.u + ax.v * n.v) + o[5] * Math.abs(az.u * n.u + az.v * n.v);
    if (Math.abs(d.u * n.u + d.v * n.v) >= rf + ro) return false;
  }
  return true;
}

/** Altura do piso em (x, z) dentro do lote ou da rampa, ou null fora deles. */
export function residenceFloorAt(x, z) {
  if (!near(x, z)) return null;
  const { u, v } = residenceToLocal(x, z);
  return residenceLocalFloor(u, v);
}

export function residenceLocalFloor(u, v) {
  const L = RESIDENCE_LAYOUT, R = L.ramp;
  if (inRect(L.lot, u, v)) return RES_LOT_Y;
  if (inRect(R, u, v)) return RES_LOT_Y + (RAMP_LOW - RES_LOT_Y) * (v - R.v0) / (R.v1 - R.v0);
  return null;
}

/**
 * Paredes, muros, pilares e móveis fixos como retângulos [u0, v0, u1, v1] do lote. A garagem é aberta
 * na frente (portões, que se mexem, ficam à parte); o térreo atrás dela é fechado (hall e apto 1).
 */
export function residenceSolids() {
  const L = RESIDENCE_LAYOUT, B = L.building, G = L.garage, P = L.passage, gl = GATE_LINE;
  return [
    [-5.5, L.lot.v0, -5.3, gl + 0.1],              // muro esquerdo (e a empena do prédio)
    [5.3, L.lot.v0, 5.5, gl + 0.1],                // muro direito (corredor lateral)
    [-5.5, gl - 0.2, -5.05, gl + 0.1],             // pilar do portão (esquerda)
    [0.35, gl - 0.15, 0.65, gl + 0.15],            // pilar entre o portão de carro e o social
    [1.65, gl - 0.15, 1.95, gl + 0.15],            // pilar à direita do portão social
    [1.95, gl - 0.1, 5.3, gl + 0.1],               // mureta com gradil fixo (frente do corredor lateral)
    [G.u0, G.v0 - 0.25, B.u1, G.v0],               // parede cinza do fundo da garagem (com a porta de alumínio)
    [B.u1 - 0.25, B.v0, B.u1, G.v0],               // térreo fechado: lateral direita (hall e apto 1)
    [B.u0, B.v0, B.u1, B.v0 + 0.25],               // fundos do prédio
    [P.u0, P.v0 - 0.2, P.u1, P.v0],                // muro que fecha o fim do corredor lateral
    // pilares da garagem (linha da direita, entre a garagem e o corredor lateral) e o da frente à esquerda
    [3.65, -1.25, 3.9, -1.0], [3.65, -4.95, 3.9, -4.7], [3.65, -8.6, 3.9, -8.35],
    [-5.3, -1.25, -5.05, -1.0],
  ];
}

/** Cobertura da garagem: a câmera não sobe acima da laje aqui embaixo. */
export const GARAGE_COVER = Object.freeze({ u0: -5.5, u1: 3.9, v0: -8.6, v1: -1.0 });
export const CAMERA_CEILING = 2.5;

/**
 * Folha de portão aberta na fração f (0 fechada, 1 aberta): segmento da dobradiça à ponta, no lote.
 * Fechadas, ficam na linha do lote; abrem para dentro (para -v) girando na dobradiça.
 */
export function gateLeafSegment(leaf, f) {
  const a = f * GATE_OPEN_ANGLE;
  return { u0: leaf.u, v0: GATE_LINE, u1: leaf.u + leaf.dir * Math.cos(a) * leaf.len, v1: GATE_LINE - Math.sin(a) * leaf.len };
}

/** Ângulo (em torno de y, no grupo do lote) de uma folha aberta na fração f. */
export function gateLeafAngle(leaf, f) {
  return leaf.dir * f * GATE_OPEN_ANGLE;
}

// ---------------------------------------------------------------------- zonas de interação
/** Diante da porta de alumínio, dentro da garagem: ENTRAR (a pé). */
export const DOOR_ZONE = Object.freeze({ u0: 1.25, u1: 3.2, v0: -8.6, v1: -6.8 });
/** Onde o jogador aparece ao sair do prédio (de frente para a rua) e de onde o "ENTRAR" vale. */
export const DOOR_OUTSIDE = Object.freeze({ u: 2.2, v: -7.65 });

/** Distância de (u, v) a um segmento do lote. */
function segmentDistance(u, v, s) {
  const du = s.u1 - s.u0, dv = s.v1 - s.v0, len2 = du * du + dv * dv || 1;
  const t = Math.max(0, Math.min(1, ((u - s.u0) * du + (v - s.v0) * dv) / len2));
  return Math.hypot(s.u0 + t * du - u, s.v0 + t * dv - v);
}

/**
 * Qual portão o jogador pode abrir/fechar agora (ou null). De carro, o controle remoto: o carro perto
 * da frente do lote, devagar. A pé: perto da linha do portão, por dentro ou por fora.
 */
export function gateInReach(state, inVehicle, speed = 0) {
  if (!near(state.x, state.z)) return null;
  const { u, v } = residenceToLocal(state.x, state.z);
  if (inVehicle) return speed < 6 && u > -9 && u < 4 && v > -9 && v < 12 ? 'car' : null;
  if (v > 3 || v < -4 || u < -6 || u > 3) return null;
  const walk = segmentDistance(u, v, { u0: 0.65, v0: GATE_LINE, u1: 1.65, v1: GATE_LINE });
  const car = segmentDistance(u, v, { u0: -5.05, v0: GATE_LINE, u1: 0.35, v1: GATE_LINE });
  if (walk < 1.6 && walk <= car) return 'walk';
  return car < 1.9 ? 'car' : null;
}

/** A pé, diante da porta de alumínio (dentro da garagem): mostra ENTRAR. */
export function atBuildingDoor(x, z) {
  if (!near(x, z)) return false;
  const { u, v } = residenceToLocal(x, z);
  return inRect(DOOR_ZONE, u, v);
}

// ---------------------------------------------------------------------- colisão
const _push = { u: 0, v: 0 };

/** Empurra o círculo (u, v, r) para fora do retângulo; devolve a penetração (0 se não encosta). */
export function pushOutOfLocalRect(u, v, r, rect, out = _push) {
  const [u0, v0, u1, v1] = rect;
  const cu = Math.max(u0, Math.min(u1, u)), cv = Math.max(v0, Math.min(v1, v));
  let eu = u - cu, ev = v - cv;
  const d = Math.hypot(eu, ev);
  out.u = out.v = 0;
  if (d >= r) return 0;
  if (d > 1e-5) {
    out.u = eu / d * (r - d), out.v = ev / d * (r - d);
    return r - d;
  }
  // centro dentro do retângulo: sai pelo lado mais próximo
  const left = u - u0, right = u1 - u, back = v - v0, front = v1 - v, m = Math.min(left, right, back, front);
  if (m === left) out.u = -(left + r);
  else if (m === right) out.u = right + r;
  else if (m === back) out.v = -(back + r);
  else out.v = front + r;
  return m + r;
}

/** Empurra o círculo para fora de um segmento grosso (folha de portão). */
export function pushOutOfSegment(u, v, r, s, out = _push) {
  const du = s.u1 - s.u0, dv = s.v1 - s.v0, len2 = du * du + dv * dv || 1;
  const t = Math.max(0, Math.min(1, ((u - s.u0) * du + (v - s.v0) * dv) / len2));
  const pu = s.u0 + t * du, pv = s.v0 + t * dv, rr = r + GATE_THICK / 2;
  let eu = u - pu, ev = v - pv;
  const d = Math.hypot(eu, ev);
  out.u = out.v = 0;
  if (d >= rr) return 0;
  if (d < 1e-5) eu = -dv, ev = du;   // em cima da folha: sai pela normal
  const k = Math.hypot(eu, ev) || 1;
  out.u = eu / k * (rr - d), out.v = ev / k * (rr - d);
  return rr - d;
}

/** Direção (no lote) de um rumo do mundo. */
export function localDirection(h) {
  const dx = Math.sin(h), dz = Math.cos(h);
  return { u: dx * COS - dz * SIN, v: dx * SIN + dz * COS };
}

/** Vetor (du, dv) do lote no mundo. */
export function worldVector(du, dv) {
  return { x: du * COS + dv * SIN, z: -du * SIN + dv * COS };
}

/** Perto o bastante para valer a pena testar colisão e piso. */
export function nearResidence(x, z, d = 40) {
  return near(x, z, d);
}
