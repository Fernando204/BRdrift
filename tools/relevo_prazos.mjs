/**
 * Relevo de Salto (etapa 6): os prazos de entrega, a estimativa do táxi e as rotas de frete ainda fecham com o
 * relevo? Simula a física do jogo (PhysicsSystem) com um motorista "carro base": o Chevette a até 50 km/h, reduzindo
 * nas curvas (3,5 m/s² de lateral) e freando a 4 m/s² antes delas e do fim, pelas rotas da rede de ruas. Cada rota
 * roda duas vezes, no plano e no relevo real, e o resultado é comparado com os prazos das regras.
 *
 *   node tools/relevo_prazos.mjs [--rotas 25] [--kmh 50]   (rotas por restaurante; cruzeiro do motorista)
 *
 * Fretes: o caminhão (Actros) com a carreta carregada (coupledPhysics), dos centros de carga e descarga até as bocas
 * dos túneis e entre eles: precisa chegar (sem parar numa subida) e a média é comparada com a do prazo (35 km/h).
 */
import { readFileSync } from 'node:fs';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { TerrainField, inflate } from '../src/environment/maps/terrain/TerrainField.js';
import { PhysicsSystem } from '../src/systems/PhysicsSystem.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { coupledPhysics } from '../src/vehicles/Chassis.js';
import { GAME } from '../src/utils/Constants.js';
import { restaurantsIn, reachOf, spotOf, deadlineOf } from '../src/delivery/DeliveryRules.js';
import { drivewayOf } from '../src/delivery/RestaurantSites.js';
import { FREIGHT_SITES, siteFrame } from '../src/freight/FreightSites.js';

const ROOT = new URL('../', import.meta.url);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const PER_REST = arg('--rotas', 25), VMAX = arg('--kmh', 50) / 3.6;   // --kmh: velocidade de cruzeiro do motorista na cidade
const DT = GAME.physicsStep;

const D = JSON.parse(readFileSync(new URL('assets/maps/salto_de_pirapora/salto_de_pirapora.json', ROOT), 'utf8'));
const meta = JSON.parse(readFileSync(new URL('assets/maps/salto_de_pirapora/salto_de_pirapora.terrain.json', ROOT), 'utf8'));
const RELEVO = TerrainField.fromPacked(meta, await inflate(readFileSync(new URL('assets/maps/salto_de_pirapora/salto_de_pirapora.terrain.bin', ROOT))));
const net = new RoadNetwork(D.ruas.map((r, i) => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10), i })), D.larguras);

/** Rota pelas ruas de (x0, z0) a (x1, z1): pontos a cada 2 m, com o arco acumulado e a velocidade-alvo do motorista. */
function plan(x0, z0, x1, z1, vmax, aLat = 3.5, brake = 4) {
  const o = net.project(x0, z0), d = net.project(x1, z1), r = o && d && net.route(o, d);
  if (!r || r.pts.length < 4) return null;
  const P = [];
  for (let k = 0; k + 2 < r.pts.length; k += 2) {
    const ax = r.pts[k], az = r.pts[k + 1], bx = r.pts[k + 2], bz = r.pts[k + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let i = 0; i < n; i++) P.push([ax + (bx - ax) * i / n, az + (bz - az) * i / n]);
  }
  P.push([r.pts.at(-2), r.pts.at(-1)]);
  // idas e voltas (a rota entra num ramal e volta pelo mesmo caminho, ligando a origem ou o destino à rede): o
  // motorista não faz isso; corta o laço entre dois pontos a menos de 3 m um do outro
  for (let i = 0; i < P.length; i++) {
    for (let j = Math.min(P.length - 1, i + 60); j > i + 4; j--) {
      if ((P[j][0] - P[i][0]) ** 2 + (P[j][1] - P[i][1]) ** 2 < 9) { P.splice(i + 1, j - i - 1); break; }
    }
  }
  const n = P.length, s = new Float64Array(n), v = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
  for (let i = 0; i < n; i++) {
    const a = P[Math.max(0, i - 3)], b = P[i], c = P[Math.min(n - 1, i + 3)];
    const h1 = Math.atan2(b[0] - a[0], b[1] - a[1]), h2 = Math.atan2(c[0] - b[0], c[1] - b[1]);
    const dh = Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1))), L = (s[Math.min(n - 1, i + 3)] - s[Math.max(0, i - 3)]) / 2 || 1;
    v[i] = Math.min(vmax, Math.sqrt(aLat / Math.max(1e-4, dh / L)));
  }
  v[n - 1] = 0;
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * brake * (s[i + 1] - s[i])));
  return { P, s, v, L: s[n - 1] };
}

/** Mapa mínimo para a física: o asfalto sobre o terreno (ou no plano), sem obstáculos. */
const mapOf = terrain => ({
  terrain,
  surfaceUnder(st, out) { const b = terrain.heightAt(st.x, st.z); out.onRoad = true, out.distance = 0, out.base = b, out.height = b + 0.04, out.kind = 0; return out; },
  surfaceHeight(x, z) { return terrain.heightAt(x, z) + 0.04; },
  forEachObstacleNear() {}, collideVehicle() {}, updateProgress() {},
});

/** Dirige a rota; devolve o tempo (s) ou null se parou (subida que não vence, saiu da rota). */
function drive(route, terrain, make, maxT = 900) {
  const ctrl = make(), K = ctrl.state, map = mapOf(terrain), { P, s, v } = route;
  const h0 = Math.atan2(P[3][0] - P[0][0], P[3][1] - P[0][1]);
  Object.assign(K, { x: P[0][0], z: P[0][1], h: h0, vx: 0, vz: 0, r: 0, groundY: undefined });
  ctrl.engineOn = true;
  let i = 0, t = 0, still = 0;
  const input = { accel: 0, brake: 0, handbrake: 0, steer: 0 };
  while (t < maxT) {
    // ponto da rota mais perto (procura para a frente) e alvo da direção alguns metros adiante
    let best = Infinity, bi = i;                                         // o mais perto entre i e 40 m adiante
    for (let k = i; k < P.length && s[k] - s[i] < 40; k++) {
      const d2 = (P[k][0] - K.x) ** 2 + (P[k][1] - K.z) ** 2;
      if (d2 < best) best = d2, bi = k;
    }
    i = bi;
    if (s.at(-1) - s[i] < 3 || (P.at(-1)[0] - K.x) ** 2 + (P.at(-1)[1] - K.z) ** 2 < 64) return t;   // chegou (a até 8 m do fim)
    const speed = Math.hypot(K.vx, K.vz), look = Math.max(8, speed * 0.8);
    let j = i;
    while (j + 1 < P.length && s[j] - s[i] < look) j++;
    const want = Math.atan2(P[j][0] - K.x, P[j][1] - K.z), err = Math.atan2(Math.sin(want - K.h), Math.cos(want - K.h));
    input.steer = Math.max(-1, Math.min(1, -err * 2.2));
    const target = v[Math.min(P.length - 1, i + 2)];
    input.accel = speed < target - 0.3 ? 1 : 0;
    input.brake = speed > target + 1 ? Math.min(1, (speed - target) / 4) : 0;
    PhysicsSystem.step(ctrl, input, map, DT);
    t += DT;
    if ((P[i][0] - K.x) ** 2 + (P[i][1] - K.z) ** 2 > 400) return null;      // saiu da rota
    still = speed < 0.3 && target > 2 ? still + DT : 0;
    if (still > 8) return null;                                              // parado numa subida
  }
  return null;
}

const chevette = () => new VehicleController(VEHICLES.chevette);
const pct = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(p * (b.length - 1)))]; };
const fmt = (a, k = 2) => `p5 ${pct(a, 0.05).toFixed(k)} · mediana ${pct(a, 0.5).toFixed(k)} · mín ${Math.min(...a).toFixed(k)}`;

// ---------------------------------------------------------------------- entregas
const ratios = [], slack = { normal: [[], []], expresso: [[], []], vip: [[], []] }, climb = [];
let falhas = 0, total = 0;
for (const rest of restaurantsIn('salto')) {
  const [ex, ez] = drivewayOf({ ...rest.site, cat: rest.cat });
  const reach = reachOf(rest.id).sort((a, b) => a[1] - b[1]);
  const step = Math.max(1, Math.floor(reach.length / PER_REST));
  for (let k = 0; k < reach.length; k += step) {
    const [spot, meters] = reach[k], sp = spotOf('salto', spot), route = plan(ex, ez, sp.rx, sp.rz, VMAX);
    if (!route || route.L < 150) continue;
    total++;
    const tf = drive(route, TerrainField.FLAT, chevette), tr = drive(route, RELEVO, chevette);
    if (tf === null || tr === null) { falhas++; continue; }
    ratios.push(tr / tf);
    let up = 0;
    for (let q = 1; q < route.P.length; q++) up += Math.max(0, RELEVO.heightAt(...route.P[q]) - RELEVO.heightAt(...route.P[q - 1]));
    climb.push(up);
    for (const [kind, special] of [['normal', null], ['expresso', 'expresso'], ['vip', 'vip']]) {
      const dl = deadlineOf({ meters, special });
      slack[kind][0].push(dl / tf), slack[kind][1].push(dl / tr);
    }
  }
}
console.log(`Entregas: ${total} rotas (${falhas} não completadas)`);
console.log(`  tempo no relevo / no plano: ${fmt(ratios)} (máx ${Math.max(...ratios).toFixed(2)}); subida acumulada mediana ${pct(climb, 0.5).toFixed(0)} m`);
for (const [kind, [f, r]] of Object.entries(slack)) {
  const ok = a => (a.filter(x => x >= 1.15).length / a.length * 100).toFixed(1);
  console.log(`  ${kind.padEnd(8)} folga (prazo / tempo): plano ${fmt(f)} (${ok(f)}% ≥ 1,15) | relevo ${fmt(r)} (${ok(r)}% ≥ 1,15)`);
}

// ---------------------------------------------------------------------- táxi (estimativa: reta x 1,3 a 11 m/s)
const taxi = [[], []];
for (let k = 0; k < 60; k++) {
  const a = D.ruas[(k * 37) % D.ruas.length], b = D.ruas[(k * 91 + 13) % D.ruas.length];
  const x0 = a[2] / 10, z0 = a[3] / 10, x1 = b[2] / 10, z1 = b[3] / 10, dist = Math.hypot(x1 - x0, z1 - z0);
  if (dist < 400 || dist > 2500 || Math.hypot(x0, z0) > 2800 || Math.hypot(x1, z1) > 2800) continue;
  const route = plan(x0, z0, x1, z1, VMAX);
  if (!route) continue;
  const planned = dist * 1.3 / 11, tf = drive(route, TerrainField.FLAT, chevette), tr = drive(route, RELEVO, chevette);
  if (tf && tr) taxi[0].push(planned / tf), taxi[1].push(planned / tr);
}
console.log(`Táxi: ${taxi[0].length} corridas; eficiência (previsto / real): plano ${fmt(taxi[0])} | relevo ${fmt(taxi[1])}`);

// ---------------------------------------------------------------------- fretes
const truck = () => {
  const c = new VehicleController(VEHICLES.actros);
  c.physics = coupledPhysics(VEHICLES.actros, c.chassis);
  return c;
};
const S = FREIGHT_SITES.salto, gate = s => siteFrame(s).toWorld(0, -1.4);
const tunnels = { serra: [3191, -50], mar: null };
for (const r of D.ruas) if (D.nomes?.[r[1]] && /Túnel/i.test(D.nomes[r[1]])) tunnels.mar ??= [r[2] / 10, r[3] / 10];
const ends = { carga: gate(S.carga), descarga: gate(S.descarga) };
for (const [a, b] of [['carga', 'descarga'], ['descarga', 'carga']]) {
  const route = plan(ends[a].x, ends[a].z, ends[b].x, ends[b].z, 60 / 3.6, 2.2, 2.5);
  if (!route) { console.log(`Frete ${a} -> ${b}: sem rota`); continue; }
  let maxUp = 0;
  for (let q = 10; q < route.P.length; q++) maxUp = Math.max(maxUp, (RELEVO.heightAt(...route.P[q]) - RELEVO.heightAt(...route.P[q - 10])) / (route.s[q] - route.s[q - 10]));
  const tf = drive(route, TerrainField.FLAT, truck, 1800), tr = drive(route, RELEVO, truck, 1800);
  const kmh = t => t ? (route.L / t * 3.6).toFixed(1) + ' km/h' : 'NÃO CHEGOU';
  console.log(`Frete ${a} -> ${b}: ${(route.L / 1000).toFixed(2)} km, rampa máx ${(maxUp * 100).toFixed(1)}%; caminhão carregado: plano ${kmh(tf)} | relevo ${kmh(tr)} (prazo: 35 km/h)`);
}
