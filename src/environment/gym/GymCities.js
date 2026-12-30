/** Cidades com academia (id do mapa). O servidor lê a mesma lista em gym.json (tools/gerar_academia.mjs). */
export const GYM_CITIES = ['salto', 'praia', 'jua', 'tupi', 'maraca', 'pitanga', 'aurora', 'itavera'];
/** Mapa de quem está dentro da academia de uma cidade. */
export const GYM_MAP = 'academia_';
export const gymMap = city => GYM_MAP + city;
export const gymCityOf = map => (map?.startsWith(GYM_MAP) ? map.slice(GYM_MAP.length) : null);
