import { carNote, classOf } from '../systems/race/CarClass.js';

/** Selo da classe do carro nas corridas: letra colorida e, se pedida, a nota. */
export const classBadge = (id, note) => `<span class="classe classe-${id}">${id}${note === undefined ? '' : `<i>${note}</i>`}</span>`;

/** Selo de um carro com o que está instalado nele. */
export function carBadge(carId, setup) {
  const note = carNote(carId, setup);
  return classBadge(classOf(note), note);
}
