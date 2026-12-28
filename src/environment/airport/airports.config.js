/**
 * Aeroportos: um por cidade, com o lugar, a identidade e o acesso de cada um. As medidas comuns ficam em AirportLayout.js.
 *
 * `x, z, deg`: centro e rumo do terreno de 1040 × 270 m (a pista corre ao longo de u; a cidade fica do lado de -v).
 * `flip`: espelha a ordem dos prédios. `access`: { from: ponta ou vértice de uma rua da cidade, split: índice da rua a partir
 * nesse vértice (quando ele fica no meio dela), u: onde o acesso encontra a via do terminal }.
 * `raised`: aterro no mar, com a cota da plataforma. `airspace`: raio (m, a partir do centro do mapa) do espaço aéreo.
 * `chart`: lugar da cidade na carta de voo, só para dizer qual fica em cada rumo (x leste, z sul).
 * Os ids dos hangares são os do servidor (aviation.json). Os lugares foram escolhidos por varredura do mapa: sem lotes, ruas ou
 * água no terreno e com as duas cabeceiras livres (test/Airport.test.js confere).
 */
export const AIRPORTS = {
  salto: {
    name: 'Aeroporto Pirapora', code: 'SDPX', chart: [0, 0], x: 1530, z: -630, deg: 270, flip: false, style: 'colonial', tower: 'quadrada', airspace: 4000,
    wall: '#e9dcc0', trim: '#8a4b2a', roof: '#a5502f', accent: '#1f5f8b', hangar: '#7d8a92', hangars: ['salto-h1', 'salto-h2'],
    access: { from: [1306.5, -652.9], u: 20 },
  },
  praia: {
    name: 'Aeroporto Enseada do Sol', code: 'SDES', chart: [0.4, 3], x: -620, z: 940, deg: 0, flip: true, style: 'vidro', tower: 'taca', airspace: 3000, raised: 2.2,
    wall: '#f3f5f4', trim: '#0a9396', roof: '#dfe9ea', accent: '#ee6c4d', hangar: '#dce7e8', hangars: ['praia-h1'],
    access: { from: [-630, 480.2], split: 5, u: -10, bridge: true },
  },
  jua: {
    name: 'Aeródromo de Jua', code: 'SDJU', chart: [-2.2, -1.3], x: 0, z: -690, deg: 180, flip: true, style: 'colonial', tower: 'quadrada', airspace: 2600,
    wall: '#f6f2e7', trim: '#2456a4', roof: '#b0573a', accent: '#d8a31a', hangar: '#5f7f9b', hangars: ['jua-h1'],
    access: { from: [-118, -426.7], u: 118 },
  },
  tupi: {
    name: 'Aeroporto Lago de Tupi', code: 'SDTU', chart: [-2.6, 1.1], x: 790, z: -60, deg: 270, flip: false, style: 'moderno', tower: 'taca', airspace: 2600,
    wall: '#e8ebe6', trim: '#2f6b4f', roof: '#d6d9d2', accent: '#2f6b4f', hangar: '#8fa69a', hangars: ['tupi-h1'],
    access: { from: [579.6, 155.3], u: -190 },
  },
  maraca: {
    name: 'Aeroporto Porto Maracá', code: 'SDMC', chart: [-1.6, 2.8], x: 670, z: -240, deg: 270, flip: true, style: 'moderno', tower: 'redonda', airspace: 2600,
    wall: '#f1ede4', trim: '#c4472b', roof: '#e2ddd0', accent: '#c4472b', hangar: '#b4a48f', hangars: ['maraca-h1'],
    access: { from: [414.2, -58.3], u: -180 },
  },
  pitanga: {
    name: 'Aeroporto Vale das Pitangas', code: 'SDPT', chart: [1.4, -2.1], x: 440, z: 740, deg: 330, flip: false, style: 'vidro', tower: 'redonda', airspace: 2600,
    wall: '#f4efe9', trim: '#8c2f39', roof: '#e8e2da', accent: '#8c2f39', hangar: '#a99', hangars: ['pitanga-h1'],
    access: { from: [438.4, 438.4], u: 120 },
  },
  aurora: {
    name: 'Aeroporto Internacional de Monte Aurora', code: 'SBMA', chart: [3.2, 3], x: 2058.5, z: 1738.5, deg: 315, flip: true, style: 'vidro', tower: 'taca', airspace: 4300,
    wall: '#eceff2', trim: '#23324a', roof: '#cfd6dd', accent: '#e0a526', hangar: '#6d7986', hangars: ['aurora-h1', 'aurora-h2'],
    access: { from: [1910.5, 1594.2], split: 2478, u: -3 },
  },
  itavera: {
    name: 'Aeroporto Pedra Clara', code: 'SBIV', chart: [3.2, -0.4], x: -50, z: -2450, deg: 180, flip: false, style: 'moderno', tower: 'redonda', airspace: 4000,
    wall: '#e4ddcf', trim: '#6b5b45', roof: '#cbbfa8', accent: '#3f6f8f', hangar: '#8a8173', hangars: ['itavera-h1', 'itavera-h2'],
    access: { from: [-53.7, -2218.1], split: 57, u: 4 },
  },
};

export const airportIn = mapId => AIRPORTS[mapId] || null;
/** Em que cidade fica um hangar ('salto-h1' → 'salto'). */
export const hangarCity = id => String(id).split('-h')[0];
export const hangarNumber = id => +String(id).split('-h')[1] || 1;
