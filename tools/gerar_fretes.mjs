// Gera as tabelas do transporte de cargas (distâncias entre os centros logísticos, regras de pagamento) e grava as
// duas cópias idênticas: src/freight/freight.rules.json (jogo) e server/src/main/resources/freight.json (servidor).
// Uso: node tools/gerar_fretes.mjs   (test/Freight.test.js confere que as cópias continuam iguais)
import { writeFileSync } from 'node:fs';
import { CITIES, FREIGHT_SITES } from '../src/freight/FreightSites.js';

const DETOUR = 1.25;                  // rota de verdade = linha reta x 1,25
const TUNNEL = {                      // boca do túnel de cada cidade (x, z); Salto tem três: leste (praia), norte (Itaverá) e noroeste (rodovia)
  salto: { praia: [3110, -35], itavera: [-1980, -2400], rodovia: [-2460, 1900] },
  praia: { salto: [0, -1240] },
  jua: { rodovia: [707, 20] }, tupi: { rodovia: [-684, -183] }, maraca: { rodovia: [-707, -60] }, pitanga: { rodovia: [-708, 0] },
  aurora: { rodovia: [-3508, 0] },
  itavera: { salto: [2815, 215] },
};
const HIGHWAY_S = { jua: 3.5, tupi: 8.0, maraca: 16.5, pitanga: 21.5, aurora: 25 };   // km da Rodovia do Mar até a saída (ExitRamps.js); Aurora: o túnel do fim
const RAMP = 0.5;                     // km da alça de cada saída
const VIA_SALTO = ['praia', 'itavera'];             // só têm o túnel para Salto: quem vai adiante atravessa a cidade
const mouth = c => (VIA_SALTO.includes(c) ? c : 'rodovia');                 // boca de Salto que leva à cidade c
const cross = (a, b) => { const p = TUNNEL.salto[mouth(a)], q = TUNNEL.salto[mouth(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1]) / 1000 * DETOUR; };

const leg = (city, kind, tunnel) => {
  const h = FREIGHT_SITES[city][kind], t = TUNNEL[city][tunnel];
  return Math.hypot(h.x - t[0], h.z - t[1]) / 1000 * DETOUR;
};
const exit = (city, kind, to) => leg(city, kind, city === 'salto' ? mouth(to) : VIA_SALTO.includes(city) ? 'salto' : 'rodovia');

function km(a, ka, b, kb) {
  if (a === b) return 0;
  const hw = c => HIGHWAY_S[c];
  let mid = 0;
  if (hw(a) === undefined && hw(b) === undefined) mid = a === 'salto' || b === 'salto' ? 0 : cross(a, b);
  else {
    if (hw(a) !== undefined && hw(b) !== undefined) mid = Math.abs(hw(a) - hw(b)) + 2 * RAMP;
    else {
      const s = hw(a) !== undefined ? a : b, o = s === a ? b : a;
      mid = hw(s) + RAMP + (VIA_SALTO.includes(o) ? cross(o, s) : 0);
    }
  }
  return exit(a, ka, b) + mid + exit(b, kb, a);
}
const r1 = v => Math.round(v * 10) / 10;
const exitTable = k => Object.fromEntries(CITIES.map(a => [a, Object.fromEntries(CITIES.filter(b => b !== a).map(b => [b, r1(exit(a, k, b))]))]));
const table = (ka, kb) => Object.fromEntries(CITIES.map(a => [a, Object.fromEntries(CITIES.filter(b => b !== a).map(b => [b, Math.round(km(a, ka, b, kb) * 10) / 10]))]));

const rules = {
  version: 1,
  cities: CITIES,
  // pagamento (moedas): perKm x mult da carga x km do trecho x (loadFloor + (1 - loadFloor) x carga que ainda está no caminhão / maxTons)
  // + stopFee por parada; contratos com várias paradas pagam +extraStop por parada extra; prazo cumprido: +urgentBonus, atrasado: x lateFactor
  pay: { perKm: 38, loadFloor: 0.45, stopFee: 30, extraStop: 0.06, urgentBonus: 0.15, lateFactor: 0.7 },
  cargo: {
    madeira: { name: 'Madeira', mult: 1.0, variants: ['toras', 'serrada'] },
    ferro: { name: 'Ferro', mult: 1.25, variants: ['vigas', 'barras'] },
  },
  // maxSpeedMs: velocidade máxima do caminhão (m/s) para o servidor recusar entrega impossível; 112 m/s = 400 km/h, a dos
  // ultra propulsores no nível 4 (src/vehicles/Thrusters.js)
  limits: { maxStops: 4, minTons: 6, maxTons: 28, minStopTons: 2, maxSpeedMs: 112 },
  abandon: { frac: 0.1, min: 40, max: 300 },
  deadline: { kmh: 35, perStopMin: 4, chance: 0.4 },
  km: { carga: table('carga', 'descarga'), descarga: table('descarga', 'descarga') },
  // km do centro até a boca do túnel que leva ao destino (o GPS mede esse pedaço; o resto vem de km - exitKm), da boca do túnel
  // de entrada até o centro de descarga (entryKm) e a travessia de Salto (da boca da cidade até a noroeste), para o contador da rodovia
  exitKm: { carga: exitTable('carga'), descarga: exitTable('descarga') },
  entryKm: Object.fromEntries(CITIES.map(c => [c, r1(exit(c, 'descarga', c === 'salto' ? 'jua' : 'salto'))])),
  crossKm: Object.fromEntries(VIA_SALTO.map(c => [c, r1(cross(c, 'jua'))])),
  highwayKm: HIGHWAY_S,
  rampKm: RAMP,
};
const json = JSON.stringify(rules, null, 2) + '\n';
writeFileSync(new URL('../src/freight/freight.rules.json', import.meta.url), json);
writeFileSync(new URL('../server/src/main/resources/freight.json', import.meta.url), json);
console.log(JSON.stringify(rules.km.carga, null, 0));
