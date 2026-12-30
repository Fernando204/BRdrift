import { TrackMap } from './TrackMap.js';
import { CityMap } from './CityMap.js';
import { HighwayMap } from './HighwayMap.js';
import { ArenaMap } from './arena/ArenaMap.js';
import { ARENAS } from './arena/arenas.config.js';

/**
 * Mapas disponíveis. Para adicionar um mapa: crie uma classe com a mesma interface de
 * TrackMap/CityMap (ver README) e registre-a aqui. Os dados só são carregados quando o mapa é escolhido ou quando o jogador se
 * aproxima dele. stream: o mapa é montado em etapas e pode ser preparado antes da hora e guardado depois (core/streaming/).
 */
export const MAPS = {
  circuito: {
    id: 'circuito',
    name: 'Circuito',
    create: () => TrackMap.create(),
  },
  salto: {
    id: 'salto',
    name: 'Salto de Pirapora',
    title: 'Salto de Pirapora · SP',
    data: 'assets/maps/salto_de_pirapora/salto_de_pirapora.json',
    attribution: 'Ruas © colaboradores do OpenStreetMap',
    // relevo real (tools/gerar_terreno.py, docs/terreno/). default: ligado sem parâmetro na URL
    // (?terreno=0 mostra o mapa plano). Ativado em 21/12/2026 (docs/terreno/08-etapa-7-otimizacao-e-ativacao.md)
    terrain: {
      meta: 'assets/maps/salto_de_pirapora/salto_de_pirapora.terrain.json',
      heights: 'assets/maps/salto_de_pirapora/salto_de_pirapora.terrain.bin',
      verticalScale: 1,
      default: true,
    },
    // anel de mata em volta da cidade (raios em m a partir do Calçadão); o carro roda dentro de `limit`
    forest: { inner: 3080, outer: 3330, limit: 3200 },
    // túneis: na saída leste (Rodovia João Guimarães) para a cidade da praia e na saída noroeste
    // (Rodovia João Leme dos Santos) para a Rodovia do Mar; a outra ponta dessa rodovia leva a Itaverá
    tunnel: [
      { road: 'Rodovia João Guimarães', radius: 3110, to: 'praia', name: 'Túnel da Serra', destination: 'Enseada do Sol' },
      { road: 'Rodovia João Leme dos Santos', near: [-2450, 1920], radius: 3110, to: 'rodovia', name: 'Túnel do Mar', destination: 'Rodovia do Mar' },
      { road: 'Estrada Vicinal João Vermelho', near: [-1979, -2398], radius: 3110, to: 'itavera', name: 'Túnel de Itaverá', destination: 'Itaverá' },
    ],
    // Astral Night Club, na Rua Sorocaba (saída para a SLR-403, sentido Sorocaba): ver environment/club/
    club: true,
    // Auto Mecânica Pirapora: oficina física (personalização do carro), ver environment/workshop/
    workshop: true,
    // residência do protagonista (prédio do apartamento 4, com garagem): ver environment/residence/
    residence: true,
    // concessionária DRIFT BR MOTORS (vitrine do dia, do servidor): ver environment/dealer/
    // (as garagens dos jogadores, 3 aqui e 3 na Enseada, ficam em environment/garage/GarageLayout.js)
    dealer: true,
    // edifício-garagem VERTICAL PARK: 7 níveis, rampas em tesoura e a espiral (circuito de drift): ver environment/parking/
    parking: true,
    stream: true,
    create: (...args) => CityMap.create(...args),
  },
  praia: {
    id: 'praia',
    name: 'Enseada do Sol',
    title: 'Enseada do Sol · praia',
    data: 'assets/maps/enseada_do_sol/enseada_do_sol.json',
    attribution: 'Cidade fictícia',
    stream: true,
    create: (...args) => CityMap.create(...args),
  },
  // 25 km de ponte sobre o mar, só pelo Túnel do Mar (Salto de Pirapora): não aparece na escolha de mapas
  rodovia: {
    id: 'rodovia',
    name: 'Rodovia do Mar',
    title: 'Rodovia do Mar',
    attribution: 'Ponte de 25 km sobre o mar · 2 faixas em cada sentido',
    stream: true,
    create: (...args) => HighwayMap.create(...args),
  },
  // as 4 cidades das saídas da Rodovia do Mar: só pelos túneis das ilhas da ponte (não aparecem na escolha de mapas)
  jua: {
    id: 'jua',
    name: 'Jua',
    title: 'Jua · cidade colonial',
    data: 'assets/maps/jua/jua.json',
    attribution: 'Cidade fictícia',
    forest: { inner: 680, outer: 930, limit: 800 },
    stream: true,
    create: (...args) => CityMap.create(...args),
  },
  tupi: {
    id: 'tupi',
    name: 'Tupi',
    title: 'Tupi · cidade do lago',
    data: 'assets/maps/tupi/tupi.json',
    attribution: 'Cidade fictícia',
    forest: { inner: 680, outer: 930, limit: 800 },
    stream: true,
    create: (...args) => CityMap.create(...args),
  },
  maraca: {
    id: 'maraca',
    name: 'Maracá',
    title: 'Maracá · cidade portuária',
    data: 'assets/maps/maraca/maraca.json',
    attribution: 'Cidade fictícia',
    forest: { inner: 680, outer: 930, limit: 800 },
    stream: true,
    create: (...args) => CityMap.create(...args),
  },
  pitanga: {
    id: 'pitanga',
    name: 'Pitanga',
    title: 'Pitanga · cidade das flores',
    data: 'assets/maps/pitanga/pitanga.json',
    attribution: 'Cidade fictícia',
    forest: { inner: 680, outer: 930, limit: 800 },
    stream: true,
    create: (...args) => CityMap.create(...args),
  },
  // a maior cidade do jogo (plana, raio de 3,6 km): depois do retorno da Rodovia do Mar, pelo Túnel da Aurora. Tem tudo o
  // que Salto tem (os lugares: maps/citySites.js), o Parque do Lago no centro e o autódromo (city/Autodrome.js).
  // Gerada por tools/gerar_aurora.py
  aurora: {
    id: 'aurora',
    name: 'Monte Aurora',
    title: 'Monte Aurora · cidade do autódromo',
    data: 'assets/maps/aurora/aurora.json',
    attribution: 'Cidade fictícia',
    forest: { inner: 3480, outer: 3730, limit: 3600 },
    club: true,
    workshop: true,
    residence: true,
    dealer: true,
    parking: true,
    stream: true,
    create: (...args) => CityMap.create(...args),
  },
  // cidade grande no vale do rio, com relevo próprio, avenidas de canteiro central, rotatórias e viadutos
  // (city/Viaducts.js). Aparece na escolha de mapas e liga-se a Salto pelo Túnel de Itaverá. Gerada por tools/gerar_itavera.py
  itavera: {
    id: 'itavera',
    name: 'Itaverá',
    title: 'Itaverá · cidade da pedra clara',
    data: 'assets/maps/itavera/itavera.json',
    attribution: 'Cidade fictícia',
    terrain: {
      meta: 'assets/maps/itavera/itavera.terrain.json',
      heights: 'assets/maps/itavera/itavera.terrain.bin',
      verticalScale: 1,
      default: true,
    },
    forest: { inner: 2790, outer: 3030, limit: 2900 },
    club: true,
    workshop: true,
    residence: true,
    dealer: true,
    parking: true,
    stream: true,
    create: (...args) => CityMap.create(...args),
  },
  // arenas de drift (arena/arenas.config.js): pelo Guru do Drift, pelo terminal da Ilha do Drift ou no treino solo
  ...Object.fromEntries(Object.values(ARENAS).map(a => [a.id, { id: a.id, name: a.name, title: a.name, create: (_assets, config, environment) => ArenaMap.create(config, environment) }])),
};
