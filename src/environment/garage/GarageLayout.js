/**
 * Garagens dos jogadores (3 em Salto de Pirapora e 3 na Enseada do Sol): lugar de cada uma, medidas do
 * prédio e consultas geométricas (sem Three.js: os testes usam direto).
 *
 * Cada garagem é um galpão baixo com 4 boxes lado a lado, cada um com o seu portão de enrolar, e um pátio
 * na frente, junto à calçada. Os ids são os do servidor (catalog.json, "garages"): o servidor guarda quais
 * garagens o jogador tem e em qual delas está cada carro; aqui só fica onde elas estão na cidade.
 *
 * Referencial de cada terreno (igual ao da oficina): origem na frente do lote, junto à calçada; u corre ao
 * longo da rua; v aponta para a rua (+) e para o fundo do lote (-). O grupo 3D usa rotation.y = rotation.
 * Os lugares foram escolhidos por não encostarem em rua, calçada, posto, praia ou outro extra e não
 * tirarem (quase) nada gerado pelo mapa (ver test/Garage.test.js). sidewalk: largura da calçada daquela
 * rua (o rebaixo do meio-fio fica a essa distância da frente do lote).
 */
export const GARAGE_SITES = Object.freeze({
  salto: Object.freeze([
    Object.freeze({ id: 'salto-1', number: 1, x: -36.309, z: 421.066, rotation: 3.07579, street: 'Rua Benedito de Barros', sidewalk: 2.6 }),
    Object.freeze({ id: 'salto-2', number: 2, x: 644.53, z: -71.757, rotation: 2.51821, street: 'Rodovia João Guimarães', sidewalk: 3.2 }),
    Object.freeze({ id: 'salto-3', number: 3, x: -559.434, z: -366.044, rotation: -0.0626, street: 'Rua Olegário Guilherme da Rocha', sidewalk: 2.6 }),
  ]),
  praia: Object.freeze([
    Object.freeze({ id: 'praia-1', number: 1, x: 407.412, z: 453.51, rotation: -0.0732, street: 'Avenida Beira-Mar', sidewalk: 2.2 }),
    Object.freeze({ id: 'praia-2', number: 2, x: -465.55, z: 123, rotation: 1.5708, street: 'Rua da Areia Branca', sidewalk: 2.2 }),
    Object.freeze({ id: 'praia-3', number: 3, x: 810.55, z: 14, rotation: -1.5708, street: 'Rua das Algas', sidewalk: 2.2 }),
  ]),
});

/** Carros que cabem em cada garagem (o mesmo número do servidor: garages.capacity). */
export const GARAGE_CAPACITY = 4;

/** Medidas (m) no referencial do terreno. */
export const GARAGE = Object.freeze({
  /** Terreno reservado: construções e árvores geradas pelo mapa não entram aqui. */
  footprint: Object.freeze({ u0: -8.3, u1: 8.3, v0: -20.5, v1: 0.4 }),
  /** Piso pavimentado: pátio na frente e o galpão. */
  lot: Object.freeze({ u0: -8, u1: 8, v0: -20, v1: 0.4 }),
  /** Galpão com os 4 boxes (paredes de 0,25 m); a fachada (com os portões) fica em v1. */
  building: Object.freeze({ u0: -7.6, u1: 7.6, v0: -19.6, v1: -10.2, height: 4.4, wall: 0.25 }),
  /** Portões de enrolar: largura e altura do vão de cada box. */
  door: Object.freeze({ width: 3.0, height: 2.55 }),
});

export const GARAGE_FLOOR_Y = 0.04;

/** Boxes (u do centro), da esquerda para a direita de quem olha da rua; o carro fica de frente para a rua. */
export const GARAGE_BAYS = Object.freeze([-5.4, -1.8, 1.8, 5.4].map((u, index) => Object.freeze({ index, u, v: -15.1 })));

/** Onde o carro pego num box aparece: no pátio, diante do portão dele, de frente para a rua. */
export const BAY_EXIT_V = -6.4;

/** Pátio diante dos portões: aqui (a pé ou de carro, devagar) aparece o botão da garagem. */
export const GARAGE_ZONE = Object.freeze({ u0: -8, u1: 8, v0: -10.1, v1: -1.2 });

export function garageSites(mapId) {
  return GARAGE_SITES[mapId] || [];
}

export function garageSite(id) {
  for (const list of Object.values(GARAGE_SITES)) for (const s of list) if (s.id === id) return s;
  return null;
}

/** Referencial de um terreno: conversões mundo ↔ terreno e rumos. */
export function siteFrame(site) {
  const c = Math.cos(site.rotation), s = Math.sin(site.rotation);
  return {
    /** Ponto do terreno (u, v) no mundo. */
    toWorld: (u, v) => ({ x: site.x + u * c + v * s, z: site.z - u * s + v * c }),
    /** Ponto do mundo no referencial do terreno. */
    toLocal: (x, z) => {
      const dx = x - site.x, dz = z - site.z;
      return { u: dx * c - dz * s, v: dx * s + dz * c };
    },
    /** Rumo no mundo (como o do carro) de uma direção (du, dv) do terreno. */
    heading: (du, dv) => Math.atan2(du * c + dv * s, -du * s + dv * c),
    /** Obstáculo retangular no formato do CityMap ([x, z, cos, sin, meia largura, meia profundidade]). */
    rect: (u0, v0, u1, v1) => {
      const m = { x: site.x + (u0 + u1) / 2 * c + (v0 + v1) / 2 * s, z: site.z - (u0 + u1) / 2 * s + (v0 + v1) / 2 * c };
      return [m.x, m.z, c, -s, Math.abs(u1 - u0) / 2, Math.abs(v1 - v0) / 2];
    },
  };
}

const inRect = (r, u, v, m = 0) => u > r.u0 - m && u < r.u1 + m && v > r.v0 - m && v < r.v1 + m;
const near = (site, x, z, d = 60) => Math.abs(x - site.x) < d && Math.abs(z - site.z) < d;

/** Terreno inteiro com margem: casas e árvores geradas não podem ficar aqui. */
export function garageBlocks(site, x, z, margin = 0) {
  if (!near(site, x, z)) return false;
  const { u, v } = siteFrame(site).toLocal(x, z);
  return inRect(GARAGE.footprint, u, v, margin);
}

/** Altura do piso em (x, z), ou null fora do terreno pavimentado. */
export function garageFloorAt(site, x, z) {
  if (!near(site, x, z)) return null;
  const { u, v } = siteFrame(site).toLocal(x, z);
  return inRect(GARAGE.lot, u, v) ? GARAGE_FLOOR_Y : null;
}

/** (x, z) está no pátio diante dos portões? */
export function inGarageZone(site, x, z) {
  if (!near(site, x, z)) return false;
  const { u, v } = siteFrame(site).toLocal(x, z);
  return inRect(GARAGE_ZONE, u, v);
}

/** O box mais perto de (x, z) (para a câmera e a porta que abre primeiro). */
export function nearestBay(site, x, z) {
  const { u } = siteFrame(site).toLocal(x, z);
  return GARAGE_BAYS.reduce((a, b) => (Math.abs(b.u - u) < Math.abs(a.u - u) ? b : a));
}

/**
 * Paredes como retângulos (u0, v0, u1, v1) do terreno. A fachada (linha dos portões) é sólida: ninguém
 * entra nos boxes; os carros guardados aparecem lá dentro com o portão aberto.
 */
export function garageSolids() {
  const B = GARAGE.building, W = B.wall;
  return [
    [B.u0, B.v0, B.u1, B.v0 + W],              // fundos
    [B.u0, B.v0, B.u0 + W, B.v1],              // lateral esquerda
    [B.u1 - W, B.v0, B.u1, B.v1],              // lateral direita
    [B.u0, B.v1 - W, B.u1, B.v1],              // fachada (portões)
  ];
}
