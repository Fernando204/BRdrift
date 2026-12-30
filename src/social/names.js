import { ARENAS } from '../environment/maps/arena/arenas.config.js';
import { circuitOf } from './Circuits.js';

/** Nomes dos lugares como os amigos os veem. */
export const PLACE_NAMES = {
  circuito: 'Circuito', salto: 'Salto de Pirapora', praia: 'Enseada do Sol', rodovia: 'Rodovia do Mar', jua: 'Jua', tupi: 'Tupi', maraca: 'Maracá',
  pitanga: 'Pitanga', aurora: 'Monte Aurora', itavera: 'Itaverá', club: 'Astral Night Club', ilha: 'Ilha do Drift', academia: 'Academia Ferro & Giz', ...Object.fromEntries(Object.values(ARENAS).map(a => [a.id, a.name])),
};
export const trackName = id => circuitOf(id)?.name || 'Pista';
export const KIND_NAMES = { race: 'Corrida', drift: 'Drift' };

/** "Correndo em Monte Aurora", "Na sala global, em Salto de Pirapora"... a partir da presença que o servidor mandou. */
export function whereabouts(state) {
  if (!state?.online) return 'Offline';
  const place = PLACE_NAMES[state.place] || PLACE_NAMES[state.map];
  switch (state.activity) {
    case 'lobby-race': return 'Preparando uma corrida' + (place ? ` · ${place}` : '');
    case 'lobby-drift': return 'Preparando uma disputa de drift' + (place ? ` · ${place}` : '');
    case 'race': return 'Correndo' + (place ? ` em ${place}` : '');
    case 'drift': return 'Em disputa de drift' + (place ? ` em ${place}` : '');
    case 'sala': return (place || 'Numa sala') + (state.room ? ` · ${state.room}` : '');
    case 'treino': return `Treinando em ${place}`;
    default: return 'No menu';
  }
}

/** "agora há pouco", "há 3 h", "há 12 dias" */
export function ago(when, now = Date.now()) {
  const min = Math.floor((now - new Date(when).getTime()) / 60000);
  if (!Number.isFinite(min)) return '';
  if (min < 2) return 'agora há pouco';
  if (min < 60) return `há ${min} min`;
  if (min < 48 * 60) return `há ${Math.floor(min / 60)} h`;
  if (min < 60 * 24 * 60) return `há ${Math.floor(min / 1440)} dias`;
  return 'em ' + new Date(when).toLocaleDateString('pt-BR');
}

/** Deixa o ID digitado ou colado (com espaços, minúsculas, dentro de um texto de convite) no formato do servidor. */
export function cleanId(text) {
  const found = String(text).toUpperCase().match(/BR[\s-]*([0-9A-Z]{4})[\s-]*([0-9A-Z]{4})/);
  return found ? `BR-${found[1]}-${found[2]}` : String(text).trim().toUpperCase();
}
