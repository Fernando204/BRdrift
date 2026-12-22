import AURORA from './aurora.sites.json' with { type: 'json' };
import { CLUB_LAYOUT, placeClub } from '../club/ClubLayout.js';
import { RESIDENCE_LAYOUT, placeResidence } from '../residence/ResidenceLayout.js';
import { DEALER_LAYOUT, placeDealer } from '../dealer/DealerLayout.js';
import { WORKSHOP_LAYOUT, placeWorkshop } from '../workshop/WorkshopLayout.js';
import { PARKING_SITE, placeParking } from '../parking/ParkingLayout.js';

/**
 * Onde ficam a boate, a casa, a concessionária, a oficina e o edifício-garagem em cada cidade que os tem (Salto de
 * Pirapora e Monte Aurora). O prédio é o mesmo nas duas; muda só o lugar. O CityMap chama `placeCityExtras(id)` antes
 * de criar os extras do mapa: a partir daí os módulos *Layout respondem pelo lugar desta cidade.
 *
 * Os lugares de Monte Aurora são escolhidos pelo gerador (tools/gerar_aurora.py), que reserva o terreno de cada um.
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
