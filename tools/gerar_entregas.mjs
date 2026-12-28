// Gera src/delivery/delivery.places.json (e a cópia do servidor, server/src/main/resources/delivery-places.json):
// os restaurantes das oito cidades (terrenos escolhidos com tools/achar_restaurantes.mjs), os endereços dos clientes
// (frente das casas, comércios e prédios, espalhados pela cidade) e a distância pelas ruas de cada restaurante até cada
// endereço (rota do GPS). O servidor não carrega os mapas: ele confere e paga os pedidos com esta tabela.
// Uso: node tools/gerar_entregas.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { FREIGHT_SITES } from '../src/freight/FreightSites.js';
import { GARAGE_SITES } from '../src/environment/garage/GarageLayout.js';
import { POSTOS } from '../src/environment/maps/city/postos.js';
import { inLot, entrancePoint } from '../src/delivery/RestaurantSites.js';

const AURORA = JSON.parse(readFileSync('src/environment/maps/aurora.sites.json', 'utf8'));   // lugares de Monte Aurora (tools/gerar_aurora.py)
const PRAIA = JSON.parse(readFileSync('src/environment/maps/praia.sites.json', 'utf8'));     // e da Enseada do Sol (tools/gerar_praia.py)
const ITAVERA = JSON.parse(readFileSync('src/environment/maps/itavera.sites.json', 'utf8'));   // lugares de Itaverá (tools/gerar_itavera.py)
const J = p => JSON.parse(readFileSync(p, 'utf8'));
const CITY = {
  salto: { dir: 'salto_de_pirapora', name: 'Salto de Pirapora', limit: 2900, cell: 62, max: 300, style: 'urbano', seed: 71 },
  praia: { dir: 'enseada_do_sol', name: 'Enseada do Sol', limit: 1450, cell: 46, max: 170, style: 'praiano', seed: 72 },
  jua: { dir: 'jua', name: 'Jua', limit: 690, cell: 30, max: 130, style: 'colonial', seed: 73 },
  tupi: { dir: 'tupi', name: 'Tupi', limit: 690, cell: 30, max: 130, style: 'lago', seed: 74 },
  maraca: { dir: 'maraca', name: 'Maracá', limit: 690, cell: 30, max: 130, style: 'porto', seed: 75 },
  pitanga: { dir: 'pitanga', name: 'Pitanga', limit: 690, cell: 30, max: 130, style: 'jardim', seed: 76 },
  aurora: { dir: 'aurora', name: 'Monte Aurora', limit: 2750, cell: 84, max: 340, style: 'urbano', seed: 77 },
  itavera: { dir: 'itavera', name: 'Itaverá', limit: 2550, cell: 78, max: 340, style: 'urbano', seed: 78 },
};
const extrasOf = S => [[S.dealer, 45], [S.club, 50], [S.workshop, 40], [S.residence, 40], [S.parking, 75]].map(([s, r]) => [s.x, s.z, r]);
const FIXED = { salto: [[469.9, 78.2, 45], [232.6, -992.7, 50], [437.4, 173.7, 40], [-1561, 2571, 40], [-637.9, 278.4, 60]],
  aurora: extrasOf(AURORA), itavera: extrasOf(ITAVERA) };
const MAX_METERS = 8200;

// ------------------------------------------------------------------------------------------------ restaurantes
// site: frente do lote (x, z), rumo a, frente w e fundo d (m), lado do prédio (side), calçada (walk) e rua.
// colors: [principal, escura, destaque]; logo: desenho da placa (ver RestaurantSigns.js); min: nível exigido.
const R = (city, id, cat, name, tagline, colors, logo, site, extra = {}) => ({ id: `${city}-${id}`, city, cat, name, tagline, colors, logo, minLevel: extra.min || 1, signature: extra.sig || null, site });
const A = (id, cat, name, tagline, colors, logo, side, extra) => R('aurora', id, cat, name, tagline, colors, logo, { ...AURORA.restaurants[id], side }, extra);
const I = (id, cat, name, tagline, colors, logo, side, extra) => R('itavera', id, cat, name, tagline, colors, logo, { ...ITAVERA.restaurants[id], side }, extra);
const RESTAURANTS = [
  // Salto de Pirapora: centro comercial, avenidas e a rodovia (urbano: tijolo, concreto, vidro)
  R('salto', 'brasa-burger', 'hamburgueria', 'Brasa Burger', 'Smash na chapa desde 2009', ['#d62828', '#1c1a1a', '#f7b32b'], 'burger',
    { x: 99.09, z: -257.06, a: -1.604, w: 31.6, d: 18.9, side: 1, walk: 2.6, street: 'Rua Ged Nicolau Hage' }),
  R('salto', 'bella-pirapora', 'pizzaria', 'Pizzaria Bella Pirapora', 'Forno a lenha · massa de longa fermentação', ['#1f7a3a', '#5a1d12', '#e63946'], 'pizza',
    { x: 236.43, z: 208.21, a: 1.1781, w: 32.9, d: 16.8, side: -1, walk: 2.6, street: 'Rua Maximiniano Fidélis' }),
  R('salto', 'cantina-nona', 'tradicional', 'Cantina da Nona', 'Comida caseira todo dia', ['#8c3b2a', '#3b2418', '#e9c46a'], 'pot',
    { x: -201.41, z: 179.41, a: 2.7419, w: 24.2, d: 23.1, side: 1, walk: 2.6, street: 'Rua André Crucomschi' }, { sig: 'Polenta frita + bife à parmegiana' }),
  R('salto', 'lanches-do-ze', 'lanchonete', 'Lanches do Zé', 'Pastel, X e caldo de cana', ['#f4a300', '#7a2e0e', '#2a9d8f'], 'sandwich',
    { x: -294.07, z: -189.17, a: 1.0943, w: 24.1, d: 15.5, side: -1, walk: 2.6, street: 'Rua Waldomiro Souza' }),
  R('salto', 'pit-stop', 'fastfood', 'Pit Stop Drive', 'Lanche rápido na beira da rodovia', ['#e10600', '#111418', '#ffd400'], 'flag',
    { x: 36.14, z: -913.85, a: 2.2567, w: 41, d: 15.6, side: 1, walk: 3.4, street: 'Rodovia João Leme dos Santos' }),
  R('salto', 'sakura', 'japones', 'Sakura Sushi Bar', 'Peixe fresco do Ceagesp', ['#c1121f', '#1d1d1f', '#f1e9da'], 'sakura',
    { x: -147.73, z: -563.51, a: 1.3998, w: 34.2, d: 22.8, side: -1, walk: 3.2, street: 'Rua Dorival de Barros Leite' }, { min: 3 }),
  R('salto', 'cantina-azteca', 'mexicano', 'Cantina Azteca', 'Tacos, burritos e muita pimenta', ['#e76f51', '#264653', '#2a9d8f'], 'chili',
    { x: -292.21, z: 613.73, a: 0.5445, w: 28.8, d: 20.3, side: 1, walk: 3.2, street: 'Avenida Vicente Leme dos Santos' }),
  R('salto', 'boi-na-brasa', 'brasileira', 'Churrascaria Boi na Brasa', 'Rodízio e marmitex de picanha', ['#7b2d26', '#2b1d16', '#e0a458'], 'bull',
    { x: 879.7, z: -427.63, a: 2.2393, w: 28.8, d: 27.9, side: -1, walk: 2.6, street: 'Rua Laércio Teixeira do Espírito Santo' }, { min: 5, sig: 'Picanha na chapa para 2' }),

  // Enseada do Sol: orla e ruas da praia (madeira, cores claras, guarda-sóis de palha)
  R('praia', 'moqueca-enseada', 'brasileira', 'Moqueca da Enseada', 'Frutos do mar na beira da praia', ['#0077b6', '#03314b', '#ffb703'], 'fish',
    { ...PRAIA.restaurants['moqueca-enseada'], side: 1 }, { sig: 'Moqueca de peixe para 2' }),
  R('praia', 'sol-burger', 'fastfood', 'Sol Burger Express', 'Do mar direto para o combo', ['#ff8800', '#1b263b', '#ffe066'], 'sun',
    { ...PRAIA.restaurants['sol-burger'], side: -1 }),
  R('praia', 'temakeria-onda', 'japones', 'Temakeria Onda', 'Temaki de frente para o mar', ['#00a6a6', '#0b2027', '#ef476f'], 'wave',
    { ...PRAIA.restaurants['temakeria-onda'], side: 1 }, { min: 4 }),
  R('praia', 'brisa-do-mar', 'pizzaria', 'Pizzaria Brisa do Mar', 'Pizza de camarão é a da casa', ['#2a9d8f', '#4a2511', '#f4a261'], 'pizza',
    { ...PRAIA.restaurants['brisa-do-mar'], side: -1 }, { sig: 'Pizza grande de camarão' }),
  R('praia', 'coqueiral', 'lanchonete', 'Açaí & Lanches Coqueiral', 'Açaí na tigela e sanduíche natural', ['#6a2c70', '#2d1436', '#9bc53d'], 'coconut',
    { ...PRAIA.restaurants['coqueiral'], side: 1 }),
  R('praia', 'taco-surf', 'mexicano', 'Taco Surf', 'Tacos de peixe e limonada', ['#ef476f', '#073b4c', '#ffd166'], 'taco',
    { ...PRAIA.restaurants['taco-surf'], side: -1 }),

  // Jua: cidade colonial (casarões caiados, janelas coloridas, telhado de barro)
  R('jua', 'casarao-mineiro', 'tradicional', 'Casarão Mineiro', 'Fogão a lenha e doce de leite', ['#1d4e89', '#2b2118', '#f2c14e'], 'pot',
    { x: -101.66, z: 190.4, a: 1.4643, w: 24.6, d: 18.2, side: 1, walk: 3, street: 'Rua da Matriz' }, { sig: 'Tutu de feijão com torresmo' }),
  R('jua', 'fogao-a-lenha', 'brasileira', 'Fogão a Lenha da Colônia', 'Feijoada aos sábados', ['#9c2c1f', '#3a1f14', '#e9b44c'], 'flame',
    { x: -191.48, z: 1.49, a: 1.5533, w: 32.9, d: 22.6, side: -1, walk: 2.6, street: 'Rua das Pedras' }, { min: 3, sig: 'Feijoada completa para 2' }),
  R('jua', 'forno-rosario', 'pizzaria', 'Forno do Rosário', 'Pizza artesanal no forno de barro', ['#b5651d', '#3e2412', '#5b8e7d'], 'pizza',
    { x: 142.23, z: 96.21, a: 0.0314, w: 33, d: 19.9, side: 1, walk: 3.2, street: 'Rua do Rosário' }),
  R('jua', 'lanchonete-largo', 'lanchonete', 'Lanchonete do Largo', 'Pão de queijo quentinho', ['#e09f3e', '#540b0e', '#335c67'], 'cheese',
    { x: -25.44, z: -198.05, a: 0.0367, w: 32.2, d: 22.5, side: -1, walk: 2.6, street: 'Rua do Comércio' }),
  R('jua', 'burger-colonia', 'hamburgueria', 'Burger da Colônia', 'Hambúrguer de fazenda', ['#5c4033', '#1e1611', '#d4a373'], 'burger',
    { x: -442.55, z: -177.96, a: 1.3265, w: 24.9, d: 20.9, side: 1, walk: 2.6, street: 'Rua do Ouro' }),
  R('jua', 'los-compadres', 'mexicano', 'Los Compadres', 'Cozinha mexicana de família', ['#d62828', '#003049', '#fcbf49'], 'chili',
    { x: 532.73, z: -133.06, a: 1.2846, w: 26.9, d: 29, side: -1, walk: 2.4, street: 'Rua do Poente' }),

  // Tupi: cidade do lago (chalés de madeira sobre base de pedra, telhados íngremes)
  R('tupi', 'lago-zen', 'japones', 'Lago Zen Sushi', 'Culinária japonesa à beira do lago', ['#2d6a4f', '#1b1b1e', '#d00000'], 'koi',
    { x: 212.64, z: -222.41, a: 2.3562, w: 33.9, d: 22.4, side: 1, walk: 2.6, street: 'Rua dos Jacarandás' }, { min: 4 }),
  R('tupi', 'smash-do-lago', 'hamburgueria', 'Smash do Lago', 'Burger e chope gelado', ['#1d3557', '#141414', '#e63946'], 'burger',
    { x: -203.93, z: -194.17, a: 0.7854, w: 31, d: 19, side: -1, walk: 2.6, street: 'Avenida da Concha' }),
  R('tupi', 'pizzaria-chale', 'pizzaria', 'Pizzaria Chalé', 'Pizza de truta e queijo da serra', ['#8d0801', '#3d2b1f', '#f4d58d'], 'pizza',
    { x: -200.72, z: 210.47, a: -0.7854, w: 34.9, d: 22, side: 1, walk: 2.6, street: 'Rua dos Cedros' }),
  R('tupi', 'recanto-truta', 'tradicional', 'Recanto da Truta', 'Peixe do lago e comida de vó', ['#386641', '#283618', '#f2e8cf'], 'fish',
    { x: 306.34, z: 89.29, a: 0.2618, w: 34.8, d: 23.8, side: -1, walk: 2.6, street: 'Avenida da Prefeitura' }, { sig: 'Truta grelhada com batatas' }),
  R('tupi', 'rapidinho', 'fastfood', 'Rapidinho Fast Food', 'Pediu, chegou', ['#ffbe0b', '#1a1a2e', '#fb5607'], 'bolt',
    { x: 127.98, z: 441.65, a: -1.8326, w: 29.1, d: 29.2, side: 1, walk: 3.2, street: 'Avenida da Prefeitura' }),
  R('tupi', 'panela-de-barro', 'brasileira', 'Panela de Barro', 'Galinhada e baião de dois', ['#a0522d', '#3b2a20', '#6a994e'], 'pot',
    { x: 589.99, z: -137.92, a: -1.7907, w: 25.3, d: 17.6, side: -1, walk: 2.4, street: 'Rua do Bosque' }),

  // Maracá: cidade portuária (tijolo aparente, chapas de metal, cordas e boias)
  R('maraca', 'moqueca-porto', 'brasileira', 'Moqueca do Porto', 'Peixada capixaba no cais', ['#005f73', '#0a2a33', '#ee9b00'], 'fish',
    { x: 1.95, z: 163.11, a: 0.0785, w: 28.6, d: 23.7, side: 1, walk: 2.6, street: 'Rua da Maré' }, { min: 3, sig: 'Peixada com pirão para 2' }),
  R('maraca', 'cais-burger', 'fastfood', 'Cais Burger Drive', 'Combo do marinheiro', ['#0353a4', '#061a40', '#f9c74f'], 'anchor',
    { x: -6.6, z: -63.86, a: -3.0892, w: 37.5, d: 23.2, side: -1, walk: 3, street: 'Rua do Pescador' }),
  R('maraca', 'peixe-cru', 'japones', 'Peixe Cru Sushi', 'Do barco para o balcão', ['#e85d04', '#10002b', '#90e0ef'], 'fish',
    { x: 241, z: 68.38, a: -0.0105, w: 24.4, d: 22.5, side: 1, walk: 3, street: 'Rua do Farol' }),
  R('maraca', 'ancora-burger', 'hamburgueria', 'Âncora Burger', 'Burger defumado do porto', ['#9d0208', '#14213d', '#fca311'], 'anchor',
    { x: -219.3, z: 134.94, a: -3.0945, w: 30.3, d: 26, side: -1, walk: 2.6, street: 'Rua da Maré' }),
  R('maraca', 'pastelaria-cais', 'lanchonete', 'Pastelaria do Cais', 'Pastel de camarão e caldo de cana', ['#ffb703', '#023047', '#219ebc'], 'pastel',
    { x: 107.87, z: -279.53, a: -3.1084, w: 33.1, d: 20.5, side: 1, walk: 2.6, street: 'Rua do Anzol' }),
  R('maraca', 'taqueria-puerto', 'mexicano', 'Taquería del Puerto', 'Tacos de camarão', ['#06d6a0', '#3a0ca3', '#f72585'], 'taco',
    { x: -391.48, z: -295.34, a: -3.1364, w: 29, d: 29.9, side: -1, walk: 2.6, street: 'Rua do Anzol' }),

  // Pitanga: cidade das flores (cores pastel, floreiras, pérgolas com trepadeiras)
  R('pitanga', 'flor-de-lis', 'pizzaria', 'Pizzaria Flor de Lis', 'Pizza, flores e vinho', ['#c9184a', '#3c1518', '#ffccd5'], 'pizza',
    { x: 110.1, z: -9.3, a: 3.1416, w: 38.8, d: 21.9, side: 1, walk: 3.2, street: 'Avenida das Flores' }),
  R('pitanga', 'bistro-jardim', 'tradicional', 'Bistrô Jardim', 'Cozinha de mercado entre as flores', ['#6d597a', '#2b2d42', '#b5e48c'], 'leaf',
    { x: -93.81, z: 84.09, a: 2.3562, w: 32.3, d: 22.5, side: -1, walk: 2.6, street: 'Rua das Violetas' }, { min: 4, sig: 'Risoto de cogumelos para 2' }),
  R('pitanga', 'doce-pitanga', 'lanchonete', 'Doce Pitanga Lanches', 'Suco de pitanga e misto quente', ['#ef233c', '#2b2d42', '#ffb4a2'], 'cherry',
    { x: 9.3, z: 239.85, a: -1.5708, w: 33.8, d: 21.3, side: 1, walk: 3.2, street: 'Avenida do Jardim' }),
  R('pitanga', 'frida', 'mexicano', 'Frida Taquería', 'Flores, tacos e mole', ['#ff006e', '#3a0ca3', '#ffbe0b'], 'flower',
    { x: 178.75, z: -168.98, a: -0.7854, w: 32.8, d: 21.4, side: -1, walk: 2.6, street: 'Rua das Azaleias' }),
  R('pitanga', 'hanami', 'japones', 'Hanami Japonês', 'Sushi sob as cerejeiras', ['#ff8fab', '#22223b', '#fb6f92'], 'sakura',
    { x: -9.3, z: -214.35, a: 1.5708, w: 32.8, d: 17.2, side: 1, walk: 3.2, street: 'Avenida da Feira' }),
  R('pitanga', 'burger-flores', 'hamburgueria', 'Burger das Flores', 'Hambúrguer com pão de beterraba', ['#7209b7', '#1b1b1b', '#4cc9f0'], 'burger',
    { x: -232.46, z: -242.24, a: -2.3562, w: 30.7, d: 27.8, side: -1, walk: 2.6, street: 'Rua das Camélias' }),

  // Monte Aurora: um em cada canto da cidade (os lotes são reservados pelo gerador da cidade)
  A('mirante-do-lago', 'tradicional', 'Mirante do Lago', 'Cozinha da serra de frente para o parque', ['#2a6f97', '#13293d', '#f4d35e'], 'leaf', 1, { min: 4, sig: 'Truta na manteiga para 2' }),
  A('cantina-aurora', 'pizzaria', 'Cantina Aurora', 'Massa fresca e forno a lenha', ['#b23a48', '#3b1f1b', '#fcb97d'], 'pizza', -1),
  A('box-52', 'fastfood', 'Box 52 Burger Drive', 'O lanche do autódromo: parou, comeu, acelerou', ['#e10600', '#15171c', '#ffd400'], 'flag', 1),
  A('sushi-kaze', 'japones', 'Sushi Kaze', 'Corte fino, vento da serra', ['#264653', '#111417', '#e76f51'], 'wave', -1, { min: 3 }),
  A('fornalha', 'brasileira', 'Fornalha Grill', 'Costela no fogo de chão', ['#8a2a14', '#24140d', '#f6aa1c'], 'flame', 1, { sig: 'Costela fogo de chão para 2' }),
  A('el-camino', 'mexicano', 'El Camino', 'Tacos na saída para a rodovia', ['#f3722c', '#273043', '#43aa8b'], 'chili', -1),
  A('drive-aurora', 'fastfood', 'Aurora Drive', 'Combo rápido no fim do turno', ['#5a189a', '#10002b', '#ff9e00'], 'bolt', 1),
  A('padoca-do-bairro', 'lanchonete', 'Padoca do Bairro', 'Pão na chapa e média desde cedo', ['#d4a017', '#4a2c12', '#7fb069'], 'sandwich', -1),
  A('fogo-de-serra', 'brasileira', 'Fogo de Serra', 'Comida de tropeiro na panela de ferro', ['#7b2d26', '#1f1510', '#e0a458'], 'pot', 1, { min: 5, sig: 'Feijão tropeiro com picanha' }),
  A('burger-norte', 'hamburgueria', 'Burger Norte', 'Smash duplo com queijo da serra', ['#2b2d42', '#12131c', '#ef233c'], 'burger', -1),

  // Itaverá: espalhados pelos bairros (os lotes são reservados pelo gerador da cidade)
  I('cantina-da-serra', 'pizzaria', 'Cantina da Serra', 'Pizza de massa fina, receita da família', ['#9b2226', '#2b1310', '#e9d8a6'], 'pizza', 1),
  I('pedra-branca', 'tradicional', 'Pedra Branca', 'Almoço executivo no centro desde 1968', ['#5c6b73', '#1f2a30', '#e0fbfc'], 'leaf', -1, { min: 4, sig: 'Filé à moda da casa para 2' }),
  I('temaki-do-vale', 'japones', 'Temaki do Vale', 'Temaki e combinados na avenida do rio', ['#1d3557', '#0b1526', '#f1a7a0'], 'wave', 1, { min: 3 }),
  I('chapa-da-vila', 'lanchonete', 'Chapa da Vila', 'X-tudo, vitamina e conversa', ['#c1572b', '#33190d', '#ffd9a0'], 'sandwich', -1),
  I('doca-7', 'fastfood', 'Doca 7', 'Combo rápido para quem está na estrada', ['#005f73', '#001219', '#ee9b00'], 'bolt', 1),
  I('parada-dos-canteiros', 'fastfood', 'Parada dos Canteiros', 'Drive-thru aberto a noite toda', ['#386641', '#16281a', '#f2e8cf'], 'flag', -1),
  I('la-catrina', 'mexicano', 'La Catrina', 'Burritos, nachos e pimenta de verdade', ['#d00076', '#2a0a1f', '#ffd60a'], 'chili', 1),
  I('forno-do-alto', 'pizzaria', 'Forno do Alto', 'Borda recheada com vista da cidade', ['#bc4749', '#2c1414', '#a7c957'], 'pizza', -1),
  I('padaria-cantareira', 'lanchonete', 'Padaria Cantareira', 'Pão quente de hora em hora', ['#e0a030', '#4b2e14', '#fff1cf'], 'sandwich', 1),
  I('costelao-itavera', 'brasileira', 'Costelão Itaverá', 'Doze horas de fogo de chão', ['#7f2f1d', '#1f110c', '#f4a259'], 'flame', -1, { min: 5, sig: 'Costelão com mandioca para 2' }),
  I('burger-do-elevado', 'hamburgueria', 'Burger do Elevado', 'Smash e batata debaixo do viaduto', ['#22223b', '#0f0f1c', '#f2542d'], 'burger', 1),
  I('mirante-grill', 'brasileira', 'Mirante Grill', 'Grelhados no caminho do mirante', ['#40513b', '#1a2118', '#e5a13a'], 'pot', -1, { min: 2 }),
];
for (const r of RESTAURANTS) r.site.cat = r.cat;

// ------------------------------------------------------------------------------------------------ endereços
const rng = seed => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const r1 = v => Math.round(v * 10) / 10;
const KIND_OF = { 0: 0, 1: 0, 2: 0, 3: 1, 4: 1, 5: 2, 6: 2, 7: 3 };   // casa, comércio, prédio, escritório
const out = { version: 1, kinds: ['casa', 'comercio', 'predio', 'escritorio'], cities: {}, restaurants: [], spots: {}, reach: {} };

for (const [city, C] of Object.entries(CITY)) {
  const D = J(`assets/maps/${C.dir}/${C.dir}.json`);
  const roads = D.ruas.map((r, i) => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10), i }));
  const net = new RoadNetwork(roads, D.larguras);
  const walkOf = c => D.calcadas ? D.calcadas[c] : D.calcada;
  const rand = rng(C.seed * 7919);
  const mine = RESTAURANTS.filter(r => r.city === city);
  const postos = D.postos || (city === 'salto' ? POSTOS : []);
  const blocked = (x, z) => mine.some(r => inLot(r.site, x, z, 4))
    || Object.values(FREIGHT_SITES[city] || {}).some(s => Math.hypot(x - s.x + Math.sin(s.a) * 18, z - s.z - Math.cos(s.a) * 18) < 42)
    || (GARAGE_SITES[city] || []).some(s => Math.hypot(x - s.x, z - s.z) < 22)
    || (FIXED[city] || []).some(([fx, fz, r]) => Math.hypot(x - fx, z - fz) < r)
    || postos.some(p => Math.hypot(x - p.x, z - p.z) < 30);
  const streets = [], streetIdx = new Map();
  const sIdx = name => { if (!streetIdx.has(name)) streetIdx.set(name, streets.length), streets.push(name); return streetIdx.get(name); };

  // candidatos: frente de cada lote (cidades planejadas) ou de cada construção perto da rua (Enseada)
  const fronts = [];
  if (D.lotes) {
    const T = D.lotes;
    for (let k = 0; k < T.length; k += 11) {
      const kind = KIND_OF[T[k + 5]];
      if (kind === undefined) continue;
      const x = T[k] / 10, z = T[k + 1] / 10, a = T[k + 2] / 10 * Math.PI / 180, d = T[k + 4] / 10;
      fronts.push({ x: x + Math.sin(a) * d / 2, z: z - Math.cos(a) * d / 2, kind });
    }
  } else {
    const B = D.construcoes;
    for (let k = 0; k < B.length; k += 8) {
      const x = B[k] / 10, z = B[k + 1] / 10, w = B[k + 3] / 10, d = B[k + 4] / 10, type = B[k + 6];
      const p = net.nearest(x, z);
      if (!p) continue;
      const seg = p[2], dx = seg[2] - seg[0], dz = seg[3] - seg[1], L = Math.hypot(dx, dz) || 1, t = p[1];
      const qx = seg[0] + dx * t, qz = seg[1] + dz * t, nx = (x - qx) / (p[0] || 1), nz = (z - qz) / (p[0] || 1);
      if (p[0] - seg[4] > Math.max(w, d) / 2 + walkOf(seg[6]) + 6) continue;   // longe da rua
      fronts.push({ x: qx + nx * (seg[4] + walkOf(seg[6]) + 0.4), z: qz + nz * (seg[4] + walkOf(seg[6]) + 0.4), kind: type === 0 ? 0 : type === 1 ? 1 : 2 });
      void L;
    }
  }
  const cells = new Map(), spots = [];
  for (const f of fronts.sort(() => rand() - 0.5)) {
    if (Math.hypot(f.x, f.z) > C.limit - 40) continue;
    const p = net.nearest(f.x, f.z);
    if (!p) continue;
    const seg = p[2], hw = seg[4], cls = seg[6], walk = walkOf(cls);
    if (cls === 7 || (cls > 5 && cls !== 10)) continue;
    const off = p[0] - hw - walk;
    if (off < -0.6 || off > 2.8) continue;                      // a frente precisa dar para a calçada
    if (blocked(f.x, f.z)) continue;
    const key = Math.floor(f.x / C.cell) + ',' + Math.floor(f.z / C.cell);
    if (cells.has(key)) continue;
    const dx = seg[2] - seg[0], dz = seg[3] - seg[1], L = Math.hypot(dx, dz) || 1, t = p[1];
    const qx = seg[0] + dx * t, qz = seg[1] + dz * t, nx = (f.x - qx) / (p[0] || 1), nz = (f.z - qz) / (p[0] || 1);
    const sx = qx + nx * (hw + walk * 0.55), sz = qz + nz * (hw + walk * 0.55);   // na calçada, diante da porta
    if (net.isOnRoad(sx, sz)) continue;
    cells.set(key, true);
    const rx = qx + nx * hw * 0.5, rz = qz + nz * hw * 0.5;     // onde o carro para (faixa do lado da casa)
    const pos = net.edges[seg[7]].acc[seg[8]] + t * L;
    const odd = (dx * nz - dz * nx) > 0 ? 1 : 0;                // numeração: ímpares de um lado, pares do outro
    // numeração plausível: cada trecho começa numa centena (pelo índice do trecho) e anda 2 a cada 6 m
    const number = ((seg[7] * 37) % 17 + 1) * 50 + Math.round(pos / 6) * 2 + odd;
    spots.push([r1(sx), r1(sz), Math.round(Math.atan2(-nx, -nz) * 1000) / 1000, r1(rx), r1(rz), sIdx(D.nomes[seg[5]] || 'Rua sem nome'), number, f.kind]);
  }
  // no máximo C.max endereços, espalhados (os que sobraram do sorteio por célula)
  while (spots.length > C.max) spots.splice(Math.floor(rand() * spots.length), 1);
  out.cities[city] = { name: C.name, style: C.style, streets };
  out.spots[city] = spots;

  for (const r of mine) {
    const e = entrancePoint(r.site), o = net.project(e.x, e.z);
    const list = [];
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i], dd = net.project(s[3], s[4]);
      if (!o || !dd) continue;
      const route = net.route(o, dd);
      if (!route) continue;
      const m = Math.round(route.L + o.d + dd.d);
      if (m < 120 || m > MAX_METERS) continue;
      list.push(i, m);
    }
    const { x, z, a, w, d, side, walk, street } = r.site;
    out.restaurants.push({ ...r, site: { x, z, a, w, d, side, walk, street }, entrance: [r1(e.x), r1(e.z)] });
    out.reach[r.id] = list;
    const ms = list.filter((_, k) => k % 2).sort((a, b) => a - b);
    console.log(`${r.id.padEnd(28)} ${String(ms.length).padStart(4)} endereços · ${ms[0]}–${ms[ms.length - 1]} m · ≤1,3 km: ${ms.filter(m => m <= 1300).length}`);
  }
  console.log(city, spots.length, 'endereços,', streets.length, 'ruas');
}

const text = JSON.stringify(out);
writeFileSync('src/delivery/delivery.places.json', text);
writeFileSync('server/src/main/resources/delivery-places.json', text);
console.log('ok', (text.length / 1024).toFixed(0), 'KB');
