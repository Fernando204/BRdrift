import { TrackMap } from './TrackMap.js';
import { CityMap } from './CityMap.js';

/**
 * Mapas disponíveis. Para adicionar um mapa: crie uma classe com a mesma interface de
 * TrackMap/CityMap (ver README) e registre-a aqui. Os dados só são carregados quando o mapa é escolhido.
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
    // anel de mata em volta da cidade (raios em m a partir do Calçadão); o carro roda dentro de `limit`
    forest: { inner: 3080, outer: 3330, limit: 3200 },
    // túnel na saída leste (Rodovia João Guimarães) para a cidade da praia
    tunnel: { road: 'Rodovia João Guimarães', radius: 3110, to: 'praia', name: 'Túnel da Serra', destination: 'Enseada do Sol' },
    // Astral Night Club, na Rua Sorocaba (saída para a SLR-403, sentido Sorocaba): ver environment/club/
    club: true,
    // Auto Mecânica Pirapora: oficina física (personalização do carro), ver environment/workshop/
    workshop: true,
    // residência do protagonista (prédio do apartamento 4, com garagem): ver environment/residence/
    residence: true,
    create: (assets, config) => CityMap.create(assets, config),
  },
  praia: {
    id: 'praia',
    name: 'Enseada do Sol',
    title: 'Enseada do Sol · praia',
    data: 'assets/maps/enseada_do_sol/enseada_do_sol.json',
    attribution: 'Cidade fictícia',
    create: (assets, config) => CityMap.create(assets, config),
  },
};
