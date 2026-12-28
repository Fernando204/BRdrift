import AURORA from './aurora.sites.json' with { type: 'json' };
import ITAVERA from './itavera.sites.json' with { type: 'json' };
import { CLUB_LAYOUT, placeClub } from '../club/ClubLayout.js';
import { RESIDENCE_LAYOUT, placeResidence } from '../residence/ResidenceLayout.js';
import { DEALER_LAYOUT, placeDealer } from '../dealer/DealerLayout.js';
import { WORKSHOP_LAYOUT, placeWorkshop } from '../workshop/WorkshopLayout.js';
import { PARKING_SITE, placeParking } from '../parking/ParkingLayout.js';

/**
 * Onde ficam a boate, a casa, a concessionária, a oficina e o edifício-garagem em cada cidade que os tem (Salto de
 * Pirapora, Monte Aurora e Itaverá). O prédio é o mesmo em todas; muda só o lugar. O CityMap chama `placeCityExtras(id)` antes
 * de criar os extras do mapa: a partir daí os módulos *Layout respondem pelo lugar desta cidade.
 *
 * Os lugares de Monte Aurora e de Itaverá são escolhidos pelos geradores (tools/gerar_aurora.py e gerar_itavera.py), que
 * reservam o terreno de cada um.
 */
const pick = ({ x, z, rotation, street, sidewalk }) => ({ x, z, rotation, street, sidewalk });

export const CITY_SITES = Object.freeze({
  salto: Object.freeze({
    club: pick(CLUB_LAYOUT), residence: pick(RESIDENCE_LAYOUT), dealer: pick(DEALER_LAYOUT),
    workshop: { ...pick(WORKSHOP_LAYOUT), name: WORKSHOP_LAYOUT.name }, parking: pick(PARKING_SITE),
  }),
  aurora: Object.freeze({
    club: pick(AURORA.club), residence: pick(AURORA.residence), dealer: pick(AURORA.dealer),
    workshop: { ...pick(AURORA.workshop), name: 'Auto Mecânica Aurora' }, parking: pick(AURORA.parking),
  }),
  itavera: Object.freeze({
    club: pick(ITAVERA.club), residence: pick(ITAVERA.residence), dealer: pick(ITAVERA.dealer),
    workshop: { ...pick(ITAVERA.workshop), name: 'Auto Mecânica Pedra Clara' }, parking: pick(ITAVERA.parking),
  }),
});

/** Põe os extras no lugar deles na cidade `mapId`. As cidades sem extras não mudam nada. */
export function placeCityExtras(mapId) {
  const S = CITY_SITES[mapId];
  if (!S) return;
  placeClub(S.club);
  placeResidence(S.residence);
  placeDealer({ ...S.dealer, map: mapId });
  placeWorkshop(S.workshop);
  placeParking({ ...S.parking, map: mapId });
}
