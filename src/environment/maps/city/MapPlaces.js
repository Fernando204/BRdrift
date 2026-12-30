import { CLUB_LAYOUT, clubWorldPoint } from '../../club/ClubLayout.js';
import { WORKSHOP_LAYOUT, workshopWorldPoint } from '../../workshop/WorkshopLayout.js';
import { DEALER_LAYOUT, dealerWorldPoint } from '../../dealer/DealerLayout.js';
import { MOTO_SHOP_LAYOUT, motoShopWorldPoint } from '../../motoshop/MotoShopLayout.js';
import { RESIDENCE_LAYOUT, residenceWorldPoint } from '../../residence/ResidenceLayout.js';
import { PARKING_SITE, toWorld as parkingWorld } from '../../parking/ParkingLayout.js';
import { HUB, CITY_NAMES } from '../../../freight/FreightSites.js';
import { CATEGORY_NAMES, levelInfo } from '../../../delivery/DeliveryRules.js';

/**
 * Pontos de interesse do mapa do GPS: onde fica o ícone de cada lugar (o mesmo ponto em que ele é desenhado), o nome, uma
 * linha de descrição e o ponto da rua para onde o GPS leva (a frente do lugar). Passando o mouse por cima de um ícone o mapa
 * mostra o nome; clicando, o lugar vira o destino.
 *
 * Lugar: { x, z, name, sub, dest: { x, z }, size: (escala) => raio do ícone na tela (px), kind }.
 * A lista é montada uma vez por mapa (os lugares não mudam de posição).
 */
const scaled = (base, min) => s => Math.max(min, base * s * 4);

const TOWN_NAMES = { chafariz: 'Chafariz da praça', farol: 'Farol' };

export function collectPlaces(map) {
  const out = [], add = (p, extra = {}) => out.push({ size: scaled(9, 6), ...p, ...extra });
  const names = map.names || [];

  // restaurantes (entregas de comida)
  for (const e of map.restaurants?.list || []) {
    const c = map.restaurants.mapPointOf(e), r = e.rest;
    const lock = r.minLevel > 1 ? ` · exclusivo a partir de ${levelInfo(r.minLevel).name.toLowerCase()}` : '';
    add({ x: c.x, z: c.z, name: r.name, sub: `${CATEGORY_NAMES[r.cat] || 'Restaurante'} · ${r.site.street}${lock}`, dest: { x: r.entrance[0], z: r.entrance[1] }, kind: 'restaurante' },
      { size: () => 14 });
  }
  // postos de combustível
  for (const st of map.stations?.list || []) {
    const c = map.stations.toWorld(st, 0, 12);
    add({ x: c.x, z: c.z, name: `Posto ${titleCase(st.id)}`, sub: `Posto de combustível · ${st.rua}`, dest: { x: st.x, z: st.z }, kind: 'posto' }, { size: () => 9 });
  }
  if (map.club) {
    const c = clubWorldPoint(0, -24), d = clubWorldPoint(0, 2);
    add({ x: c.x, z: c.z, name: 'Astral Night Club', sub: `Boate · ${CLUB_LAYOUT.street}`, dest: d, kind: 'boate' });
  }
  if (map.workshop) {
    const c = workshopWorldPoint(0, -20), d = workshopWorldPoint(0, 2);
    add({ x: c.x, z: c.z, name: WORKSHOP_LAYOUT.name, sub: `Oficina · ${WORKSHOP_LAYOUT.street}`, dest: d, kind: 'oficina' });
  }
  if (map.dealer) {
    const c = dealerWorldPoint(0, -18), d = dealerWorldPoint(0, 2);
    add({ x: c.x, z: c.z, name: DEALER_LAYOUT.name, sub: `Concessionária · ${DEALER_LAYOUT.street}`, dest: d, kind: 'concessionaria' }, { size: scaled(10, 7) });
  }
  if (map.motoShop) {
    const c = motoShopWorldPoint(0, -14), d = motoShopWorldPoint(0, 2);
    add({ x: c.x, z: c.z, name: MOTO_SHOP_LAYOUT.name, sub: `Loja de motos · ${MOTO_SHOP_LAYOUT.street}`, dest: d, kind: 'motos' }, { size: scaled(10, 7) });
  }
  if (map.gym) {
    const c = map.gym.frame.toWorld(0, -20), d = map.gym.frame.toWorld(0, 2);
    add({ x: c.x, z: c.z, name: 'Academia Ferro & Giz', sub: `Academia · ${map.gym.street}`, dest: d, kind: 'academia' }, { size: scaled(10, 7) });
  }
  if (map.residence) {
    const c = residenceWorldPoint(-0.8, -8), d = residenceWorldPoint(0, 2);
    add({ x: c.x, z: c.z, name: 'Sua casa', sub: `Residência · ${RESIDENCE_LAYOUT.street}`, dest: d, kind: 'casa' }, { size: scaled(8, 5) });
  }
  if (map.parking) {
    const c = parkingWorld(0, 0), d = parkingWorld(0, -23);
    add({ x: c.x, z: c.z, name: PARKING_SITE.name, sub: `Edifício-garagem e circuitos · ${PARKING_SITE.street}`, dest: { x: d.x, z: d.z }, kind: 'estacionamento' }, { size: scaled(9, 7) });
  }
  if (map.airport) {
    const L = map.airport.layout, c = L.toWorld(0, -60), [x, z] = L.access[L.access.length - 1];
    add({ x: c.x, z: c.z, name: L.site.name, sub: 'Aeroporto · loja de aviões e hangares', dest: { x, z }, kind: 'aeroporto' }, { size: scaled(12, 9) });
  }
  for (const s of map.garages?.sites || []) {
    const c = s.frame.toWorld(0, -13), d = s.frame.toWorld(0, (s.site.sidewalk || 2.6) + 2);
    add({ x: c.x, z: c.z, name: `Garagem ${s.site.number}`, sub: `Garagem dos jogadores · ${s.site.street}`, dest: d, kind: 'garagem' }, { size: scaled(8, 6) });
  }
  if (map.hubs) {
    for (const hub of [map.hubs.carga, map.hubs.descarga]) {
      const c = hub.toWorld(0, 18), d = hub.toWorld(HUB.driveways[0], -2);
      add({ x: c.x, z: c.z, name: hub.kind === 'carga' ? 'Centro de Carga' : 'Centro de Descarga', sub: `Transporte de cargas · ${CITY_NAMES[hub.city]} · ${hub.site.street}`, dest: d, kind: 'frete' },
        { size: scaled(8, 6) });
    }
  }
  if (map.fishMarket) {
    const f = map.fishMarket, c = f.toWorld(0, 9), d = f.toWorld(0, -1);
    add({ x: c.x, z: c.z, name: 'Peixaria', sub: `Venda dos peixes da pesca · ${names[f.street] || 'Enseada do Sol'}`, dest: d, kind: 'peixaria' });
  }
  for (const s of map.raceStarts?.list || []) {
    if (s.indoor) continue;
    add({ x: s.x, z: s.z, name: s.def.name, sub: 'Largada da corrida de rua', dest: { x: s.x, z: s.z }, kind: 'corrida' }, { size: scaled(8, 6) });
  }
  if (map.autodrome) {
    const p = map.autodrome.place;
    add({ x: p.x, z: p.z, name: map.autodrome.name, sub: `Autódromo · pista de ${(map.autodrome.length / 1000).toFixed(1).replace('.', ',')} km`, dest: p.dest, kind: 'autodromo' }, { size: scaled(14, 9) });
  }
  for (const t of map.tunnels || []) {
    add({ x: t.x, z: t.z, name: t.name, sub: t.destination ? `Túnel para ${t.destination}` : 'Túnel', dest: { x: t.x, z: t.z }, kind: 'tunel' }, { size: s => Math.max(5, 36 * s * t.W / 11) });
  }
  for (const m of map.town?.icons || []) {
    const shown = m.t === 'igreja' || m.t === 'capela' || m.t === 'farol' || (m.t === 'chafariz' && (m.r || 0) > 8);
    if (!shown) continue;
    add({ x: m.x, z: m.z, name: m.nome || TOWN_NAMES[m.t] || 'Praça', sub: m.t === 'farol' ? 'Ponto turístico' : 'Praça central', dest: null, kind: 'marco' },
      { size: scaled(6, 2.5) });
  }
  return out;
}

function titleCase(id) {
  return String(id).replace(/(^|[-_ ])(\w)/g, (_, sep, ch) => (sep ? ' ' : '') + ch.toUpperCase());
}

/**
 * Lugar sob o ponteiro: o ícone mais perto do ponto da tela (px, py), se estiver dentro do círculo dele (com folga para o
 * dedo). project(x, z) -> [px, py] (a projeção do mapa); scale: px por metro.
 */
export function placeAtScreen(places, px, py, project, scale, slack = 4) {
  let best = null, bestD = Infinity;
  for (const p of places) {
    const [x, y] = project(p.x, p.z), d = Math.hypot(x - px, y - py), r = Math.max(10, p.size(scale)) + slack;
    if (d <= r && d < bestD) best = p, bestD = d;
  }
  return best;
}
