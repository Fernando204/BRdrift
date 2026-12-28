import PRAIA from '../maps/praia.sites.json' with { type: 'json' };
import AURORA from '../maps/aurora.sites.json' with { type: 'json' };
import ITAVERA from '../maps/itavera.sites.json' with { type: 'json' };

/**
 * Garagens dos jogadores (3 em Salto de Pirapora, 3 na Enseada do Sol, 3 em Monte Aurora e 3 em Itaverá): lugar de cada galpão, medidas
 * por fora e do interior, zonas dos botões e consultas geométricas (sem Three.js: os testes usam direto).
 *
 * Por fora cada garagem é um galpão com um portão de enrolar largo (carros) e uma porta de pedestre, com um
 * pátio na frente, junto à calçada. Chegando perto (a pé ou de carro) o jogador entra num cenário próprio, o
 * interior (GarageInterior), onde ficam os carros daquela garagem, estacionados lado a lado. Os ids são os
 * do servidor (catalog.json, "garages"): o servidor guarda quais garagens o jogador tem, em qual delas está
 * cada carro e em qual vaga; aqui só fica onde elas estão na cidade e como é o galpão.
 *
 * Referencial de cada terreno (igual ao da oficina): origem na frente do lote, junto à calçada; u corre ao
 * longo da rua; v aponta para a rua (+) e para o fundo do lote (-). O grupo 3D usa rotation.y = rotation.
 * Os lugares foram escolhidos por não encostarem em rua, calçada, posto, praia ou outro extra e não
 * tirarem (quase) nada gerado pelo mapa (ver test/Garage.test.js). sidewalk: largura da calçada daquela
 * rua (o rebaixo do meio-fio fica a essa distância da frente do lote).
 *
 * O interior tem referencial próprio (a cena fica na origem): x ao longo da parede dos portões, z para os
 * portões (+); rumo 0 = de frente para os portões.
 */
export const GARAGE_SITES = Object.freeze({
  salto: Object.freeze([
    Object.freeze({ id: 'salto-1', number: 1, x: -36.309, z: 421.066, rotation: 3.07579, street: 'Rua Benedito de Barros', sidewalk: 2.6 }),
    Object.freeze({ id: 'salto-2', number: 2, x: 644.53, z: -71.757, rotation: 2.51821, street: 'Rodovia João Guimarães', sidewalk: 3.2 }),
    Object.freeze({ id: 'salto-3', number: 3, x: -559.434, z: -366.044, rotation: -0.0626, street: 'Rua Olegário Guilherme da Rocha', sidewalk: 2.6 }),
  ]),
  praia: Object.freeze(PRAIA.garages.map(g => Object.freeze(g))),     // escolhidos por tools/gerar_praia.py
  aurora: Object.freeze(AURORA.garages.map(g => Object.freeze(g))),   // escolhidos por tools/gerar_aurora.py
  itavera: Object.freeze(ITAVERA.garages.map(g => Object.freeze(g))),   // escolhidos por tools/gerar_itavera.py
});

/** Carros que cabem em cada garagem (o mesmo número do servidor: garages.capacity). */
export const GARAGE_CAPACITY = 4;

/** Galpão por fora (m, referencial do terreno). */
export const GARAGE = Object.freeze({
  /** Terreno reservado: construções e árvores geradas pelo mapa não entram aqui. */
  footprint: Object.freeze({ u0: -8.3, u1: 8.3, v0: -20.5, v1: 0.4 }),
  /** Piso pavimentado: pátio na frente e em volta do galpão. */
  lot: Object.freeze({ u0: -8, u1: 8, v0: -20, v1: 0.4 }),
  /** Galpão (paredes de 0,25 m); a fachada, com o portão e a porta, fica em v1. É sólido para a colisão. */
  building: Object.freeze({ u0: -7.6, u1: 7.6, v0: -19.6, v1: -8.2, height: 5.2, wall: 0.25 }),
  /** Portão de enrolar dos carros, no meio da fachada. */
  carDoor: Object.freeze({ u0: -2.9, u1: 2.9, height: 3.6 }),
  /** Porta de pedestre, à direita do portão. */
  walkDoor: Object.freeze({ u0: 4.55, u1: 5.55, height: 2.2 }),
});

export const GARAGE_FLOOR_Y = 0.04;

/** Pátio diante do portão: o carro (centro) aqui, devagar, mostra o botão de entrar de carro. */
export const CAR_ZONE = Object.freeze({ u0: -4.6, u1: 4.6, v0: -8.1, v1: -0.8 });
/** Junto à fachada: a pé aqui aparece o botão de entrar. */
export const FOOT_ZONE = Object.freeze({ u0: -7.6, u1: 7.6, v0: -8.1, v1: -4.4 });
/** Onde o carro sai (diante do portão, de frente para a rua) e onde o jogador sai a pé (diante da porta). */
export const CAR_EXIT = Object.freeze({ u: 0, v: -4.9 });
export const WALK_EXIT = Object.freeze({ u: 5.05, v: -6.7 });
/** Onde fica o carro guardado no mundo (dentro do galpão, sólido: ninguém chega nele). */
export const STORE_SPOT = Object.freeze({ u: 0, v: -14 });

// ---------------------------------------------------------------- interior (cena própria, na origem)
/** Salão do interior (paredes de 0,25 m); os portões ficam na parede da frente (z1). */
export const INTERIOR = Object.freeze({ x0: -9.6, x1: 9.6, z0: -7.4, z1: 7.4, height: 5.4, wall: 0.25 });
/** Portão dos carros (fechado por dentro) e porta de pedestre, na parede da frente. */
export const INTERIOR_CAR_DOOR = Object.freeze({ x0: -3.2, x1: 3.2, height: 3.8 });
export const INTERIOR_WALK_DOOR = Object.freeze({ x0: 6.45, x1: 7.55, height: 2.2 });
/** Vagas, lado a lado: o carro (centro) fica aqui, de frente para o portão. */
export const INTERIOR_BAYS = Object.freeze([-6.6, -2.2, 2.2, 6.6].map((x, index) => Object.freeze({ index, x, z: -2.8 })));
export const BAY_WIDTH = 4.4;
/**
 * Vagas de moto, no canto livre da frente, à esquerda do portão: lado a lado, com a traseira para a parede da frente e a
 * roda dianteira para o corredor (é por ali que se chega nelas). Exclusivas das motos, como as de carro são dos carros.
 */
export const INTERIOR_MOTO_BAYS = Object.freeze([-7.45, -6.25, -5.05, -3.85].map((x, index) => Object.freeze({ index, x, z: 5.7, h: Math.PI })));
export const MOTO_BAY_WIDTH = 1.2;
/** Quem entra a pé aparece aqui (logo depois da porta), olhando para os carros. */
export const INTERIOR_SPAWN = Object.freeze({ x: 7.0, z: 5.7, h: Math.PI });
/** Diante da porta, por dentro: aqui aparece SAIR A PÉ. */
export const EXIT_ZONE = Object.freeze({ x0: 5.9, x1: 8.4, z0: 4.6, z1: 7.2 });
/** Quadro do transporte de carros, na parede da frente (entre o portão e a porta), e onde aparece o botão dele. */
export const TRANSPORT_BOARD = Object.freeze({ x: 4.85, y: 1.85, width: 2.3, height: 1.15 });
export const TRANSPORT_ZONE = Object.freeze({ x0: 3.6, x1: 5.85, z0: 4.6, z1: 7.2 });
/** Estantes, armário, pneus e tambores encostados nas paredes (sólidos): [x0, z0, x1, z1]. */
export const INTERIOR_FURNITURE = Object.freeze([
  Object.freeze([-9.35, -6.2, -8.55, 3.6]),     // estantes da parede esquerda
  Object.freeze([8.55, -6.6, 9.35, -4.2]),      // armário de ferramentas (parede direita)
  Object.freeze([-9.35, 3.75, -8.35, 6.4]),     // pilhas de pneus
  Object.freeze([8.45, 0.6, 9.35, 2.1]),        // tambores de óleo
]);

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

/** (x, z) é o centro de um carro no pátio, diante do portão? */
export function inCarZone(site, x, z) {
  if (!near(site, x, z)) return false;
  const { u, v } = siteFrame(site).toLocal(x, z);
  return inRect(CAR_ZONE, u, v);
}

/** (x, z) é alguém a pé junto à fachada? */
export function inFootZone(site, x, z) {
  if (!near(site, x, z)) return false;
  const { u, v } = siteFrame(site).toLocal(x, z);
  return inRect(FOOT_ZONE, u, v);
}

/** (x, z) está dentro do galpão (onde fica o carro guardado)? */
export function insideGarageBuilding(site, x, z) {
  if (!near(site, x, z)) return false;
  const { u, v } = siteFrame(site).toLocal(x, z);
  return inRect(GARAGE.building, u, v);
}

/** O galpão inteiro é sólido (ninguém entra nele a não ser pelo botão): retângulos (u0, v0, u1, v1). */
export function garageSolids() {
  const B = GARAGE.building;
  return [[B.u0, B.v0, B.u1, B.v1]];
}

// ---------------------------------------------------------------- consultas do interior
/** Paredes do interior como retângulos [x0, z0, x1, z1] (a frente sem vão: os portões ficam fechados). */
export function interiorWalls() {
  const I = INTERIOR, W = I.wall;
  return [
    [I.x0, I.z0, I.x1, I.z0 + W],
    [I.x0, I.z1 - W, I.x1, I.z1],
    [I.x0, I.z0, I.x0 + W, I.z1],
    [I.x1 - W, I.z0, I.x1, I.z1],
  ];
}

/** Na frente da porta, por dentro (botão SAIR A PÉ)? */
export function atInteriorExit(x, z) {
  const E = EXIT_ZONE;
  return x > E.x0 && x < E.x1 && z > E.z0 && z < E.z1;
}

/** Onde o piloto fica em pé junto da moto da vaga: na frente dela, no corredor. */
export function motoBaySide(bay) {
  return { x: bay.x, z: bay.z - 1.75 };
}

/** Diante do quadro do transporte (botão TRANSPORTAR CARROS)? */
export function atTransportBoard(x, z) {
  const T = TRANSPORT_ZONE;
  return x > T.x0 && x < T.x1 && z > T.z0 && z < T.z1;
}

/**
 * Ponto do carro parado na vaga no interior, a partir de um ponto local do carro (o mesmo referencial de
 * door.standPoint em vehicles.config.js: lx para o lado do motorista, lz para a frente). Rumo 0: x = lx.
 */
export function bayPoint(bay, lx, lz) {
  return { x: bay.x + lx, z: bay.z + lz };
}
