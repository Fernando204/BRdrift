import PRAIA from '../environment/maps/praia.sites.json' with { type: 'json' };
import AURORA from '../environment/maps/aurora.sites.json' with { type: 'json' };
import ITAVERA from '../environment/maps/itavera.sites.json' with { type: 'json' };

/**
 * Centros logísticos do transporte de cargas: dois por cidade (8 cidades = 16 terrenos).
 *
 *  - carga:    centro de carregamento (galpão com doca, pátio e pórtico) onde o contrato começa;
 *  - descarga: centro de descarregamento (galpão de recebimento aberto) onde as paradas são entregues.
 *
 * Os lugares NÃO são sorteados: foram escolhidos com tools/achar_centros.mjs entre os terrenos de 56 × 36 m junto
 * à calçada de ruas largas que não encostam em outra rua, em água, em praça ou marco da cidade, em posto, no
 * anel de mata nem nos outros pontos fixos do mapa (garagens, concessionária, boate, oficina...); test/Freight.test.js
 * confere de novo. As cargas ficam perto da estrada do túnel (por onde o caminhão chega às outras cidades).
 *
 * Referencial do terreno (o da peixaria): origem na frente do terreno, ao fim da calçada; u ao longo da rua
 * (cos a, sin a) e v para dentro do terreno (-sin a, cos a).
 */
export const CITIES = ['salto', 'praia', 'jua', 'tupi', 'maraca', 'pitanga', 'aurora', 'itavera'];

export const CITY_NAMES = {
  salto: 'Salto de Pirapora', praia: 'Enseada do Sol', jua: 'Jua', tupi: 'Tupi', maraca: 'Maracá', pitanga: 'Pitanga', aurora: 'Monte Aurora', itavera: 'Itaverá',
};

export const FREIGHT_SITES = Object.freeze({
  salto: { carga: { x: 2535.4, z: -125.5, a: 0.1475, street: 'Rodovia João Guimarães' }, descarga: { x: -2276.8, z: 1857.5, a: 0.2986, street: 'Rua Theresa Benedetti' } },
  praia: { carga: PRAIA.freight.carga, descarga: PRAIA.freight.descarga },       // escolhidos por tools/gerar_praia.py
  jua: { carga: { x: 395.2, z: 57.5, a: -3.074, street: 'Rua do Rosário' }, descarga: { x: 424, z: -138.4, a: -1.8546, street: 'Rua do Cruzeiro' } },
  tupi: { carga: { x: -456.9, z: -114.6, a: 0.2606, street: 'Estrada do Mar' }, descarga: { x: -518, z: 95.4, a: 1.3917, street: 'Rua dos Ipês' } },
  maraca: { carga: { x: -535, z: -90.5, a: 2.8578, street: 'Estrada do Mar' }, descarga: { x: -379.1, z: -62.1, a: -0.0075, street: 'Rua do Pescador' } },
  pitanga: { carga: { x: -369.4, z: 7.6, a: 0, street: 'Estrada do Mar' }, descarga: { x: -542.6, z: -67.3, a: 1.6952, street: 'Rua das Margaridas' } },
  aurora: { carga: AURORA.freight.carga, descarga: AURORA.freight.descarga },   // escolhidos por tools/gerar_aurora.py
  itavera: { carga: ITAVERA.freight.carga, descarga: ITAVERA.freight.descarga },   // escolhidos por tools/gerar_itavera.py
});

/** Terreno (u ao longo da rua, v para dentro) e peças do galpão: iguais nos dois tipos de centro. */
export const HUB = Object.freeze({
  lot: { u0: -28, u1: 28, v0: 0, v1: 36 },
  zone: { u0: -21, u1: 21, v0: 14, v1: 25 },          // onde o caminhão (cavalo + carreta) estaciona para carregar/descarregar
  driveways: [-19, 19],                               // entradas junto à calçada (u): rebaixo do meio-fio
  building: { u0: -26, u1: 4, v0: 28, v1: 35, h: 8.5 },
  crane: { u0: -25, u1: 25, v: 19.5, h: 7.6 },        // ponte rolante sobre a faixa do caminhão
  maxHeading: 0.5,                                    // rad: o caminhão precisa estar quase paralelo à doca
  maxSpeed: 1.2,                                      // m/s: parado
  rig: { front: 3.4, rear: -12.6 },                   // do centro do cavalo à ponta da frente / da traseira da carreta (m)
});

/** Referencial de um terreno. */
export function siteFrame(site) {
  const c = Math.cos(site.a), s = Math.sin(site.a);
  return {
    c, s,
    toWorld: (u, v) => ({ x: site.x + c * u - s * v, z: site.z + s * u + c * v }),
    toLocal: (x, z) => ({ u: (x - site.x) * c + (z - site.z) * s, v: -(x - site.x) * s + (z - site.z) * c }),
    /** Rumo (ângulo do jogo: frente = (sin h, cos h)) de quem anda na direção (du, dv) do terreno. */
    heading: (du, dv) => Math.atan2(c * du - s * dv, s * du + c * dv),
    /** [x, z, cos, sin, meia largura, meia profundidade] do retângulo (u, v, meias medidas) no mundo (obstáculo do CityMap). */
    rect: (u, v, hu, hv) => { const p = { x: site.x + c * u - s * v, z: site.z + s * u + c * v }; return [p.x, p.z, c, s, hu, hv]; },
  };
}

export function sitesOf(city) {
  return FREIGHT_SITES[city] || null;
}

/** Todos os terrenos: { city, kind, id, ...site }. */
export function allSites() {
  return CITIES.flatMap(city => ['carga', 'descarga'].map(kind => ({ city, kind, id: `${city}-${kind}`, ...FREIGHT_SITES[city][kind] })));
}
