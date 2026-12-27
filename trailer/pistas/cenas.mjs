/**
 * As cenas dos trailers das pistas: em cada pista, dois carros (com kit, rodas e pintura) e uma tomada aérea.
 * look: o mesmo formato da aparência salva (Vehicle.applyLook). night: só nos mapas que têm dia e noite.
 */
const kit = (...k) => k;
export const CENAS = {
  circuito: { map: 'circuito', night: false, at: [0.10, 0.42, 0.66, 0.24, 0.80, 0.53], cars: [
    { id: 'gol_g5', paint: '#a5161d:perolizada', look: { kit: kit('splitter_street', 'saias_street', 'difusor_street', 'aerofolio_teto', 'alargadores_widebody'), wheels: 'cinco_raios', lowering: 0.6 } },
    { id: 'escort_xr3', paint: '#ecebe6:brilhante', look: { kit: kit('splitter_rs', 'saias_rs_turbo', 'aerofolio_cosworth', 'alargadores_rs_turbo'), wheels: 'turbofan', lowering: 0.6 } }] },
  ilha: { map: 'rodovia', night: true, at: [0.06, 0.40, 0.72, 0.22, 0.56, 0.88], cars: [
    { id: 'chevette', paint: '#f2b705:metalica', look: { kit: kit('aerofolio_drift', 'parachoque_dianteiro_drift', 'parachoque_traseiro_drift'), wheels: 'tala_funda', lowering: 0.8, neonEnabled: true, neonColor: '#ff9d00' } },
    { id: 'saveiro', paint: '#1f4fb5:perolizada', look: { kit: kit('splitter_street', 'saias_street', 'aerofolio_cacamba', 'alargadores_widebody'), wheels: 'orbital', lowering: 0.9, neonEnabled: true, neonColor: '#22d3ee' } }] },
  autodromo: { map: 'aurora', night: false, air: 0.12, at: [0.36, 0.47, 0.70, 0.30, 0.60, 0.86], cars: [
    { id: 'porsche', paint: '#e0a800:brilhante', look: { kit: kit('splitter_rwb', 'canards_rwb', 'saias_rsr', 'aerofolio_rwb', 'alargadores_rwb'), wheels: 'multirraios', lowering: 0.7 } },
    { id: 'civic_type_r', paint: '#ecebe4:perolizada', look: { kit: kit('splitter_mugen', 'canards', 'saias_mugen', 'aerofolio_gt', 'alargadores_widebody'), lowering: 0.6 } }] },
  inferno: { map: 'inferno', at: [0.08, 0.40, 0.66, 0.20, 0.52, 0.88], cars: [
    { id: 'mustang', paint: '#a3131d:metalica', look: { kit: kit('splitter_trans_am', 'saias_shelby', 'aerofolio_ducktail', 'alargadores_trans_am', 'capo_guelras'), wheels: 'classica', lowering: 0.6, neonEnabled: true, neonColor: '#ff3b00' } },
    { id: 'astra', paint: '#b5b8bb:metalica', look: { kit: kit('aerofolio', 'parachoque_dianteiro', 'parachoque_traseiro', 'saias'), wheels: 'estrela', lowering: 0.8, neonEnabled: true, neonColor: '#ff5a1f' } }] },
  orbita: { map: 'orbita', at: [0.10, 0.45, 0.75, 0.25, 0.60, 0.90], cars: [
    { id: 'civic', paint: '#1d3b6e:perolizada', look: { kit: kit('aerofolio', 'parachoque_dianteiro', 'parachoque_traseiro', 'saias'), wheels: 'palito', lowering: 0.8, neonEnabled: true, neonColor: '#7a5bff' } },
    { id: 'mustang_rtr', skin: 'nebulosa', look: { kit: kit('para_choque_dianteiro_gt350'), lowering: 0.5, neonEnabled: true, neonColor: '#5b8cff' } }] },
  neon: { map: 'neon', at: [0.08, 0.40, 0.70, 0.22, 0.55, 0.90], cars: [
    { id: 'golf_gti', paint: '#ecebe7:perolizada', look: { kit: kit('splitter_maxton', 'saias_maxton', 'difusor_maxton', 'aerofolio_maxton', 'alargadores_widebody'), wheels: 'ypsilon', lowering: 0.9, neonEnabled: true, neonColor: '#ff2fb3' } },
    { id: 'civic_type_r', paint: '#1f63b8:metalica', look: { kit: kit('splitter_racing', 'saias_racing', 'aerofolio_mugen', 'capo_guelras'), lowering: 0.8, neonEnabled: true, neonColor: '#27e0ff' } }] },
  show: { map: 'show', at: [0.05, 0.40, 0.72, 0.20, 0.55, 0.88], cars: [
    { id: 'chevette', skin: 'aurora', look: { kit: kit('aerofolio_drift', 'parachoque_dianteiro_drift', 'parachoque_traseiro_drift'), wheels: 'raios_duplos', lowering: 0.8, neonEnabled: true, neonColor: '#ff2d4d' } },
    { id: 'actros', paint: '#207bd9', look: { neonEnabled: true, neonColor: '#8a4dff' } }] },
  sakura: { map: 'sakura', at: [0.07, 0.38, 0.62, 0.20, 0.50, 0.86], cars: [
    { id: 'mustang_rtr', paint: '#b3121b:brilhante', look: { kit: kit('para_choque_dianteiro_roush'), lowering: 0.6 } },
    { id: 'porsche', paint: '#ece9df:perolizada', look: { kit: kit('splitter_rsr', 'saias_hakama', 'aerofolio_38_rsr', 'alargadores_rsr'), wheels: 'multirraios', lowering: 0.7 } }] },
};
/** Tomadas de cada carro, na ordem: câmera na frente, do lado, parada na beira da pista; o segundo carro troca duas delas. */
export const CAMERAS = [['frente', 'fixa', 'lado'], ['alto', 'fixa', 'frente']];
