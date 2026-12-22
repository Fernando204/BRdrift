/**
 * Benchmark reproduzível: percorre sempre o mesmo trajeto, a 15 m/s, com passo de tempo fixo
 * (1/60 s), câmera de perseguição e GPS ativo na cidade. Assim, duas versões do jogo renderizam
 * exatamente os mesmos quadros e os números podem ser comparados. O carro do jogador é o das preferências
 * (escolha outro com &carro=civic).
 *
 *   index.html?bench=salto            cidade, de dia
 *   index.html?bench=salto&noite=1    cidade, à noite (faróis ligados)
 *   index.html?bench=circuito         circuito
 *   &quadros=600                      quantidade de quadros medidos (padrão 600, mais 60 de aquecimento)
 *   index.html?bench=salto&corrida=salto-centro   inicia essa corrida (com os NPCs) e mede desde o 1º quadro,
 *                                     para pegar a travada da largada (veja hitches, frameP99Ms e frameMaxMs)
 *   index.html?bench=salto&trajeto=subida   subida de 464 m para o centro (27 m de desnível; ?terreno=0 mede
 *                                     o mapa plano): 1.800 quadros, o trecho inteiro
 *
 * O resultado aparece no console, em window.__benchResult e na tela.
 */
const SPEED = 15;
const WARMUP = 60;
const CITY_TARGET = [1400, 900];   // destino fixo do trajeto na cidade (m, a partir do centro)
const HILL = [[232.7, -288.8], [342.7, 159.1]];   // trajeto=subida: de baixo para o centro (Salto, 5,9% em média)

export class Benchmark {
  static fromUrl() {
    const p = new URLSearchParams(location.search);
    const mapId = p.get('bench');
    if (!mapId) return null;
    const raceId = p.get('corrida') || null, route = p.get('trajeto') || null;
    const frames = Math.max(60, +p.get('quadros') || (raceId ? 900 : route === 'subida' ? 1800 : 600));
    return new Benchmark({ mapId, night: p.get('noite') === '1', frames, raceId, route, carId: p.get('carro') });
  }

  constructor({ mapId, night, frames, raceId = null, route = null, carId = null }) {
    this.carId = carId;
    this.mapId = mapId;
    this.raceId = raceId;
    this.route = route;
    this.warmup = raceId ? 1 : WARMUP;   // corrida: a largada é justamente o que se quer medir
    this.night = night;
    this.frames = frames;
    this.frame = 0;
    this.running = false;
    this.path = null;     // [x0, z0, x1, z1, ...]
    this.cumulative = null;
    this.fixedDt = 1 / 60;
  }

  async start(game) {
    if (this.carId) await game.selectVehicle(this.carId);
    await game.selectMap(this.mapId);
    game.world.map.finishGround?.();          // relevo: o chão inteiro já montado (mede o jogo, não a montagem)
    game.setNight(this.night);
    game.showroom.release(game.scene);         // o carro sai do estúdio dos menus: sem isso ele não era desenhado (nem medido)
    game.start();
    game.enterVehicle();
    game.cameraController.mode = 0;            // perseguição
    const ctrl = game.controller;
    ctrl.engineOn = true;
    if (this.night) ctrl.lightsMode = 1;
    this.path = (this.raceId && racePath(game, this.raceId)) || buildPath(game.world.map, this.route === 'subida' ? HILL : null);
    if (game.world.map.gps && !this.raceId) {
      const n = this.path.length;
      game.world.map.gps.setDestination(this.path[n - 2], this.path[n - 1]);
    }
    let length = 0;
    this.cumulative = [0];
    for (let i = 2; i < this.path.length; i += 2) {
      length += Math.hypot(this.path[i] - this.path[i - 2], this.path[i + 1] - this.path[i - 1]);
      this.cumulative.push(length);
    }
    this.length = length;
    this.game = game;
    this.running = true;
    this.frame = 0;
    this.#place();
    if (this.raceId) game.race.start(this.raceId);   // corrida local: 5 s de contagem, NPCs criados na largada
  }

  /** Posiciona o carro no ponto do trajeto correspondente ao quadro atual. */
  #place() {
    const s = Math.min(this.length - 0.1, this.frame * this.fixedDt * SPEED);
    let i = 1;
    while (i < this.cumulative.length - 1 && this.cumulative[i] < s) i++;
    const P = this.path, t = (s - this.cumulative[i - 1]) / Math.max(1e-6, this.cumulative[i] - this.cumulative[i - 1]);
    const x0 = P[(i - 1) * 2], z0 = P[(i - 1) * 2 + 1], x1 = P[i * 2], z1 = P[i * 2 + 1];
    const st = this.game.controller.state, h = Math.atan2(x1 - x0, z1 - z0);
    st.x = x0 + (x1 - x0) * t;
    st.z = z0 + (z1 - z0) * t;
    st.h = h;
    st.vx = Math.sin(h) * SPEED;
    st.vz = Math.cos(h) * SPEED;
    st.r = st.ax = st.ay = st.pitch = st.roll = 0;
    st.vf = SPEED;
  }

  /** Chamado depois da física: mantém o trajeto determinístico. */
  afterPhysics() {
    this.#place();
  }

  /** Chamado ao fim de cada quadro. */
  endFrame() {
    if (!this.running) return;
    this.frame++;
    const monitor = this.game.monitor;
    if (this.frame === this.warmup) monitor.startRecording();
    if (this.frame === this.warmup + this.frames) {
      this.running = false;
      const relief = this.game.world.map?.terrain?.active ? ' · relevo' : '';
      const result = { cenario: this.mapId + (this.carId ? ' · ' + this.carId : '') + (this.raceId ? ' · corrida ' + this.raceId : '') + (this.route ? ' · ' + this.route : '') + relief + (this.night ? ' (noite)' : ''), ...monitor.stopRecording() };
      window.__benchResult = result;
      console.log('[benchmark]', JSON.stringify(result));
      console.table(result);
      this.game.diagnostics.showBenchmark(result);
    }
  }
}

/** Trajeto da corrida: a própria pista, para os NPCs largarem e correrem ao redor do carro medido. */
function racePath(game, raceId) {
  const track = game.race.track(raceId);
  if (!track) return null;
  const pts = [], p = {}, end = track.closed ? track.lap : track.total;
  for (let s = 0; s <= end + 0.01; s += 10) {
    track.sample(Math.min(s, end), p);
    pts.push(p.x, p.z);
  }
  return pts.length >= 4 ? pts : null;
}

/** Trajeto: na cidade, a rota do GPS entre o ponto de largada e um destino fixo (ou os pontos `ends`); no circuito, uma volta. */
function buildPath(map, ends = null) {
  if (map.network) {
    const [a, b] = ends || [map.start, CITY_TARGET];
    const net = map.network, o = net.project(a[0], a[1]), d = net.project(b[0], b[1]);
    const route = o && d && net.route(o, d);
    if (route && route.pts.length >= 4) return Array.from(route.pts);
  }
  const pts = [];
  for (const p of map.points) pts.push(p.x, p.z);
  pts.push(map.points[0].x, map.points[0].z);
  return pts;
}
