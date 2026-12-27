import { placeCityExtras } from './citySites.js';
import { Autodrome } from './city/Autodrome.js';
import { drawPlayers } from '../../ui/PlayerMarkers.js';
import {
  Group, Mesh, BufferGeometry, Float32BufferAttribute, BufferAttribute, MeshStandardMaterial, DoubleSide,
  BoxGeometry, ConeGeometry, CylinderGeometry, IcosahedronGeometry, InstancedMesh, Matrix4, Quaternion, Vector3, Color,
} from 'three';
import { createCanvasTexture, noiseFill } from '../textures.js';
import { RoadNetwork } from './city/RoadNetwork.js';
import { GpsRoute } from './city/GpsRoute.js';
import { disposeObject3D, freezeStatic } from '../../utils/Helpers.js';
import { seededRandom } from '../../utils/MathUtils.js';
import { ChunkGrid } from './city/ChunkGrid.js';
import { ShadowCasters } from './city/ShadowCasters.js';
import { GasStations, LOT_Y, LOT as STATION_LOT } from './city/GasStations.js';
import { POSTOS } from './city/postos.js';
import { FishMarket } from './city/FishMarket.js';
import { LogisticsHub } from '../../freight/LogisticsHub.js';
import { FREIGHT_SITES } from '../../freight/FreightSites.js';
import { ForestRing } from './city/Forest.js';
import { Tunnel } from './city/Tunnel.js';
import { Coast } from './city/Coast.js';
import { Town } from './city/Town.js';
import { ClubExterior } from '../club/ClubExterior.js';
import { WorkshopExterior } from '../workshop/WorkshopExterior.js';
import { ResidenceExterior } from '../residence/ResidenceExterior.js';
import { GarageExterior } from '../garage/GarageExterior.js';
import { garageSites } from '../garage/GarageLayout.js';
import { DealerExterior } from '../dealer/DealerExterior.js';
import { RaceStarts } from '../race/RaceStarts.js';
import { ParkingStructure } from '../parking/ParkingStructure.js';
import { RACES } from '../../systems/race/races.data.js';
import { RestaurantDistrict } from '../../delivery/RestaurantDistrict.js';
import { restaurantsIn } from '../../delivery/DeliveryRules.js';
import { collectPlaces, placeAtScreen } from './city/MapPlaces.js';
import { Curbs, ROAD_Y } from './city/Curbs.js';
import { StreetSurfaces, Plates, plateRect, paintRect, skirtQuad, buildBlocks } from './city/StreetSurfaces.js';
import { BuildingKit } from './city/BuildingKit.js';
import { StreetFurniture } from './city/StreetFurniture.js';
import { MeshBuckets } from './city/MeshBuckets.js';
import { createGroundMaterials, createMarkingMaterials, createGroundArrayMaterial, pullTowardCamera } from './city/cityMaterials.js';
import { TerrainField, terrainRequested } from './terrain/TerrainField.js';
import { TerrainMesh } from './terrain/TerrainMesh.js';
import { siteRect } from './terrain/sites.js';
import { LampField } from '../LampField.js';

const WALLS = [
  ['#efe4cf', '#f3d9b8', '#e6ecef', '#f2e6a8', '#d9e8cf', '#f0d0c8', '#e2d4ef', '#fafafa'],   // casas
  ['#c9c2b6', '#d8b28a', '#b9c9d6', '#e8e0d0', '#a9b8a0', '#e0c090', '#d0a8a0', '#bfbfbf'],   // comércio
  ['#d8d8d4', '#c4ccd4', '#e6dccb', '#b8c0c8', '#d4c4b0', '#a8b4bc', '#e4e4e0', '#c8bca8'],   // prédios
];
const ROOF_TILES = ['#9c3d2b', '#a84a32', '#8a3426', '#7a4a3a', '#6b6b6b', '#9a5a3a', '#b05a3a', '#5e4a42'];
const CHUNK = 400;           // lado de cada região (m): culling por distância/frustum e LOD por região
const GROUND_NOW = 600;   // m: regiões cujo chão (relevo) é montado no carregamento, em volta da largada
const SHADOW_RADIUS = 100;   // m: cobre a área de sombra (±35 m) mais a sombra dos prédios mais altos
const OBSTACLE_CELL = 32;
const MINIMAP_SIZE = 2048;
const key = (i, j) => i * 100003 + j;
const EMPTY_LIST = [];
const BOAT_MODEL = 'assets/models/boats/speedboat.glb';

const BLOCK_MS = 40;         // ms: tempo máximo de montagem sem devolver o controle ao navegador (mais a etapa em andamento)
let lastBreath = 0;
/** Entre duas etapas da montagem: deixa o navegador desenhar e atender a rede, se já faz tempo que não faz isso. */
async function breathe() {
  if (performance.now() - lastBreath < BLOCK_MS) return;
  const { port1, port2 } = new MessageChannel();   // e não setTimeout, que o navegador atrasa quando a aba está em segundo plano
  await new Promise(resolve => { port1.onmessage = resolve; port2.postMessage(0); });
  port1.close();
  lastBreath = performance.now();
}

/**
 * Cidades: Salto de Pirapora (ruas reais do OpenStreetMap; construções/árvores geradas por
 * tools/gerar_cidade.py) e Enseada do Sol (inventada, gerada por tools/gerar_praia.py).
 * Os dados (JSON) só são carregados quando o mapa é escolhido.
 *
 * A montagem leva 1 a 3 segundos e é feita em etapas (#build), que devolvem o controle ao navegador entre uma e outra: a
 * tela de carregamento continua viva e a conexão com a sala é atendida.
 *
 * Extras de cada mapa ("features"): floresta em volta, túnel para o outro mapa e o litoral (mar,
 * areia, pier...). Cada um pode reservar área (construções e árvores geradas não entram), plantar
 * árvores, criar malhas e obstáculos, mudar o piso, limitar a área jogável e desenhar nos mapas.
 */
export class CityMap {
  static async create(assets, config) {
    const data = await assets.loadJSON(config.data);
    // mapa com mar: a lancha vem junto (se falhar, entra o barquinho feito de caixas)
    const boat = data.litoral ? await assets.loadGLTF(BOAT_MODEL).catch(err => (console.warn(err), null)) : null;
    // relevo real (só os mapas que têm `terrain` na configuração; ?terreno=0 desliga). Se não carregar, o mapa fica plano
    const t0 = performance.now();
    const terrain = config.terrain && terrainRequested(undefined, config.terrain.default)
      ? await TerrainField.load(assets, config.terrain).catch(err => (console.warn('relevo não carregado:', err), TerrainField.FLAT))
      : TerrainField.FLAT;
    const loadMs = Math.round(performance.now() - t0);
    const map = new CityMap(data, config, boat, terrain);
    await map.#build(data, config);
    if (boat) map.assetUrls.push(BOAT_MODEL);
    if (terrain.active) {
      map.assetUrls.push(config.terrain.meta, config.terrain.heights);
      map.buildTimes.terreno = loadMs;
    }
    return map;
  }

  constructor(D, config, boatModel = null, terrain = TerrainField.FLAT) {
    this.buildTimes = {};                   // tempo (ms) de cada etapa da montagem (?debug: window.__game.world.map.buildTimes)
    const t0 = performance.now();
    this.assetUrls = [];                    // modelos carregados com o mapa (liberados junto com ele)
    // relevo (TerrainField.FLAT nos mapas planos): altura, gradiente e normal do terreno em qualquer (x, z).
    // As cotas dos lotes só valem se foram geradas para estes mesmos lotes.
    this.terrain = terrain;
    if (terrain.active && D.lotes && !terrain.checkLots(D.lotes))
      console.warn('relevo: as cotas dos lotes não conferem com o mapa (rode python tools/gerar_terreno.py)');
    this.lamps = new LampField();           // lâmpadas que iluminam os carros (CityLight.js)
    this.id = config.id;
    this.dataUrl = config.data;
    this.title = config.title || config.name;
    this.placeName = config.name;           // fora das ruas, o HUD mostra o nome da cidade
    this.credit = config.attribution || '';
    this.fogFar = 620;
    this.groundScale = 4.2;
    this.bodyClass = 'cidade';
    this.half = D.meia;
    this.palette = D.paleta || null;        // cores das fachadas desta cidade (opcional)
    this.sidewalkWidth = D.calcada;
    this.names = D.nomes;
    this.start = D.inicio;
    this.group = new Group();
    this.rand = seededRandom(20240611);
    this.chunks = new ChunkGrid(CHUNK, this.group);

    // i: índice da via nos dados (o recorte na floresta pode partir uma via em pedaços)
    let roads = D.ruas.map((r, i) => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10), i }));
    this.v2 = D.versao >= 2;              // cidade planejada por tools/urbanismo.py (meios-fios, lotes, mobiliário)
    this.boundary = config.forest?.limit ?? null;   // raio da área jogável (cercada pela floresta)
    this.roadEnds = [];
    if (this.boundary) roads = clipRoads(roads, this.boundary, this.roadEnds);
    this.network = new RoadNetwork(roads, D.larguras);
    placeCityExtras(config.id);             // boate, casa, loja, oficina e edifício-garagem no lugar deles nesta cidade
    this.features = [];
    if (D.autodromo) this.features.push(this.autodrome = new Autodrome(this, D.autodromo));       // autódromo (Monte Aurora)
    if (config.forest) this.features.push(this.forest = new ForestRing(this, config.forest));
    // túneis para outros mapas (Salto tem dois: para a praia e para a Rodovia do Mar)
    this.tunnels = [].concat(D.tunel || config.tunnel || []).map(def => new Tunnel(this, def));
    this.tunnel = this.tunnels[0] || null;
    this.features.push(...this.tunnels);
    if (D.marcos || D.aguas) this.features.push(this.town = new Town(this, D));   // cidades da Rodovia do Mar: praças, chafarizes, lagos...
    if (D.litoral) this.features.push(this.coast = new Coast(this, D.litoral, boatModel));
    if (D.litoral) this.features.push(this.fishMarket = new FishMarket(this, D.postos || []));   // peixaria (lugar sorteado)
    if (FREIGHT_SITES[config.id]) {                                                               // centros de carga e de descarga (transporte de cargas)
      this.hubs = { carga: new LogisticsHub(this, config.id, 'carga'), descarga: new LogisticsHub(this, config.id, 'descarga') };
      this.features.push(this.hubs.carga, this.hubs.descarga);
    }
    if (config.club) this.features.push(this.club = new ClubExterior(this));                     // Astral Night Club (Rua Sorocaba)
    if (config.workshop) this.features.push(this.workshop = new WorkshopExterior(this));         // oficina (Rua Belarmino Cerqueira César)
    if (config.residence) this.features.push(this.residence = new ResidenceExterior(this));      // prédio do protagonista (Rua Mário Antunes dos Santos)
    if (garageSites(config.id).length) this.features.push(this.garages = new GarageExterior(this));   // garagens dos jogadores (3 por cidade)
    if (config.dealer) this.features.push(this.dealer = new DealerExterior(this));               // concessionária (Rua Belarmino Cerqueira César)
    if (config.parking) this.features.push(this.parking = new ParkingStructure(this));          // edifício-garagem VERTICAL PARK (Av. Vicente Leme dos Santos)
    if (RACES.some(r => r.map === config.id)) this.features.push(this.raceStarts = new RaceStarts(this));   // largadas das corridas de rua
    if (restaurantsIn(config.id).length) this.features.push(this.restaurants = new RestaurantDistrict(this, config.id));   // restaurantes (entregas de comida)
    // quem responde a cada gancho chamado a cada quadro ou passo da física (na mesma ordem): a física pergunta várias vezes por passo
    const having = hook => this.features.filter(f => f[hook]);
    this.hooks = { update: having('update'), surface: having('surface'), ceiling: having('ceiling'), collide: having('collide'), limit: having('limit'), isOutside: having('isOutside') };
    this.buildTimes.rede = Math.round(performance.now() - t0);
  }

  /** Monta a cidade, uma etapa de cada vez. */
  async #build(D, config) {
    const times = this.buildTimes, terrain = this.terrain, roads = this.network.roads;
    let last = performance.now();
    const lap = async k => {                // tempo só da etapa, sem a pausa
      times[k] = Math.round(performance.now() - last);
      await breathe();
      last = performance.now();
    };
    let postos = D.postos || (config.id === 'salto' ? POSTOS : []);
    // relevo: os terrenos dos extras, dos postos e dos túneis ficam planos na cota da entrada; depois disso, a malha
    // do terreno no lugar do chão plano (recortada nesses terrenos; o Environment esconde o gramado plano)
    if (terrain.active) {
      postos = this.#placeSites(postos);
      this.terrainMesh = new TerrainMesh(terrain, this.chunks);
      await lap('relevo');
    }
    if (this.v2) await this.#buildStreets(roads, D, postos);
    else this.#buildRoads(roads, D);
    await lap('ruas');
    // antes das construções: o terreno dos postos fica livre
    this.stations = new GasStations(this.group, postos, this.lamps);
    this.buildingGrid = new Map();
    this.treeGrid = new Map();
    this.windowUniform = { value: 0 };     // janelas e letreiros acesos à noite
    if (this.v2) {
      await this.#buildLots(D);
      await lap('lotes');
      this.#buildFurniture(D);
      await lap('mobiliario');
    }
    this.#buildBuildingsAndTrees(D);
    await lap('construcoes');
    for (const f of this.features) f.build?.(), await breathe();
    await lap('extras');
    this.#buildMinimap(roads, D.larguras);
    this.gps = new GpsRoute(this.network, this.names, this.group, this.terrain);
    this.streetLabel = '';
    this.streetTimer = 0;
    freezeStatic(this.group);   // ruas, prédios e árvores não se movem (a rota e o marcador do GPS são atualizados à parte)
    this.gps.unfreeze();
    for (const f of this.features) f.unfreeze?.();   // barco, farol...
    times.fim = Math.round(performance.now() - last);
  }

  /**
   * Relevo: junta os sítios (terrainSites() dos extras e dos túneis, e os postos), dá a cada um a cota do relevo na
   * entrada (a calçada ou o meio-fio em frente) e registra no TerrainField: lá dentro o chão fica plano nessa cota e
   * os pisos, rampas e andares do extra funcionam como no mapa plano. Devolve os postos com a cota (y).
   */
  #placeSites(postos) {
    const T = this.terrain, list = [];
    for (const f of this.features) for (const st of f.terrainSites?.() || []) list.push(st);
    const stations = postos.map(p => {
      const c = Math.cos(p.a), s = Math.sin(p.a), w = (u, v) => ({ x: p.x + c * u - s * v, z: p.z + s * u + c * v });
      const st = siteRect('posto ' + p.id, w, STATION_LOT, w(0, -1.2));
      list.push(st);
      return st;
    });
    for (const st of list) st.y = T.rawHeightAt(st.entrance.x, st.entrance.z);
    for (const st of list) T.addSite(st);
    this.sites = list;
    return postos.map((p, i) => ({ ...p, y: stations[i].y }));
  }

  /** Cota do sítio em (x, z) (os extras e os postos ficam planos; ver #placeSites); fora deles, o terreno; sem relevo, 0. */
  siteY(x, z) {
    const T = this.terrain;
    return T.active ? T.siteAt(x, z, 1.5)?.y ?? T.heightAt(x, z) : 0;
  }

  // ------------------------------------------------------------------ ruas e calçadas
  #buildRoads(roads, D) {
    const asphalt = createCanvasTexture(256, 256, (g, w, h) => noiseFill(g, w, h, '#4a4c51', 7e3, 0.1));
    const dirt = createCanvasTexture(256, 256, (g, w, h) => noiseFill(g, w, h, '#8a6a45', 6e3, 0.12));
    const sidewalk = createCanvasTexture(256, 256, (g, w, h) => {
      noiseFill(g, w, h, '#b8b4ab', 4e3, 0.08);
      g.strokeStyle = 'rgba(0,0,0,.16)', g.lineWidth = 2;
      for (let k = 0; k <= 4; k++) g.beginPath(), g.moveTo(k * 64, 0), g.lineTo(k * 64, h), g.moveTo(0, k * 64), g.lineTo(w, k * 64), g.stroke();
    });
    const dashes = createCanvasTexture(8, 64, (g, w, h) => { g.clearRect(0, 0, w, h), g.fillStyle = '#f0c22e', g.fillRect(0, 0, w, h * 0.55); });

    const buffers = {};
    const buf = k => buffers[k] || (buffers[k] = { p: [], i: [] });
    const lines = { p: [], uv: [], i: [] };
    for (const r of roads) {
      const hw = D.larguras[r.c];
      if (r.c === 7) { ribbon(buf('dirt'), r.P, hw, 0.035); continue; }
      ribbon(buf('sidewalk'), r.P, hw + D.calcada, SIDEWALK_Y);
      ribbon(buf('asphalt'), r.P, hw, ROAD_SURFACE_Y);
      if (r.c <= 2) centerLine(lines, r.P);
    }
    for (const t of D.pracas) {
      const B = buf('sidewalk'), q = B.p.length / 3;
      for (let k = 0; k < t.length; k += 2) B.p.push(t[k] / 10, 0.045, t[k + 1] / 10), B.i.push(q + k / 2);
    }
    const floorMaterial = (map, offset, extra) => new MeshStandardMaterial(Object.assign({
      map, roughness: 0.92, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset,
    }, extra || {}));
    if (buffers.sidewalk) this.#addFlatMeshes(buffers.sidewalk, floorMaterial(sidewalk, -1), 4);
    if (buffers.asphalt) this.#addFlatMeshes(buffers.asphalt, floorMaterial(asphalt, -2), 6);
    if (buffers.dirt) this.#addFlatMeshes(buffers.dirt, floorMaterial(dirt, -2), 6);
    if (lines.p.length) this.#addFlatMeshes(lines, floorMaterial(dashes, -3, { transparent: true, alphaTest: 0.5, roughness: 0.6 }), 1, true);
  }

  /**
   * Ruas da cidade planejada: asfalto por tipo de pavimento, "aventais" nas esquinas arredondadas,
   * meios-fios com sarjeta, calçadas elevadas com rampas e rebaixos, pinturas e praças.
   */
  async #buildStreets(roads, D, postos) {
    for (const r of roads) {
      const src = D.ruas[r.i], n = r.P.length, m = src.length;
      r.pav = D.vias?.[r.i * 2] ?? 1;
      r.urban = !!D.vias?.[r.i * 2 + 1];
      // recuo das pinturas nas pontas (só nas pontas originais: um pedaço cortado na floresta não tem cruzamento ali)
      r.trim0 = Math.hypot(r.P[0] - src[2] / 10, r.P[1] - src[3] / 10) < 0.05 ? (D.cortes?.[r.i * 2] ?? 0) / 10 : 0;
      r.trim1 = Math.hypot(r.P[n - 2] - src[m - 2] / 10, r.P[n - 1] - src[m - 1] / 10) < 0.05 ? (D.cortes?.[r.i * 2 + 1] ?? 0) / 10 : 0;
    }
    // rebaixos inteiros (calçada rente ao asfalto) nas entradas dos postos e dos extras (boate, oficina...)
    const extra = [];
    for (const p of postos) extra.push([p.x + Math.sin(p.a) * 2.7, p.z - Math.cos(p.a) * 2.7, 13.5, 0, 100]);
    for (const f of this.features) for (const d of f.driveways?.() || []) extra.push(d);
    const T = this.buildTimes, t0 = performance.now();
    this.curbs = new Curbs(D, extra);
    T.meiosfios = Math.round(performance.now() - t0);
    await breathe();
    this.driveways = extra;            // nada de poste, árvore ou lixeira na frente dessas entradas
    this.plates = new Plates();
    const materials = Object.assign(createGroundMaterials(), createMarkingMaterials());
    // relevo: pinturas e textos do chão por cima do asfalto mesmo onde o drapeamento os deixou rentes
    if (this.terrain.active) for (const m of [materials.paint, materials.text]) pullTowardCamera(m, 0.06);
    materials.words = materials.text;
    // com relevo, os baldes põem asfalto, calçadas, pinturas e pisos sobre o terreno ao montar as malhas
    const buckets = new MeshBuckets(this.chunks, this.terrain), streets = new StreetSurfaces(this, D, roads, this.curbs);
    let t1 = performance.now();
    streets.buildRoads(buckets);
    T.pistas = Math.round(performance.now() - t1);
    await breathe();
    const net = this.network;
    // UV de uma via (lateral, ao longo, em metros) num ponto: a mesma da faixa (StreetSurfaces.ribbon)
    const roadUV = seg => (x, z) => {
      const [x0, z0, x1, z1, , , , e, k] = seg, dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1;
      const ox = x - x0, oz = z - z0;
      return [(ox * -dz + oz * dx) / L, net.edges[e].acc[k] + (ox * dx + oz * dz) / L];
    };
    t1 = performance.now();
    this.curbs.build(buckets, (x, z, nx, nz) => {
      // largura do avental: anda do meio-fio para a rua até entrar na faixa de alguma via
      for (const st of [0.5, 1, 1.6, 2.3, 3.2, 4.2, 5.5, 7, 9, 11.5, 14]) {
        const p = net.nearest(x - nx * st, z - nz * st);
        if (p && p[0] - p[2][4] < -0.25) return [st + 0.35, 'pav' + (net.roads[p[2][7]].pav ?? 1), roadUV(p[2])];
      }
      return [0.8, 'pav1', null];
    });
    T.calcadas = Math.round(performance.now() - t1);
    await breathe();
    t1 = performance.now();
    streets.buildMarkings(buckets);
    streets.buildPlazas(buckets, this.plates);
    T.pinturas = Math.round(performance.now() - t1);
    // os pisos dos lotes (#buildLots) entram nos mesmos baldes: uma malha por material e região
    this.groundBuckets = buckets;
    this.groundMaterials = materials;
  }

  /** Construções dos lotes (biblioteca modular), pisos dos estacionamentos e terrenos, vagas pintadas. */
  async #buildLots(D) {
    // tempos das partes (?debug: buildTimes.lotes_*): construções, pisos e bordas, malhas do chão (com o drapeamento)
    let tl = performance.now();
    const part = async k => {
      this.buildTimes['lotes_' + k] = Math.round(performance.now() - tl);
      await breathe();
      tl = performance.now();
    };
    const kit = new BuildingKit(this);
    const skip = (x, z, r, rect) => this.stations.overlapsLot(x, z, rect[4] * 2, rect[5] * 2, Math.atan2(rect[3], rect[2]))
      || this.features.some(f => f.blocks?.(x, z, r, rect));
    const q = {}, T = this.terrain;
    // relevo: o chão absoluto fora dos lotes (calçada, rua, praça ou terreno), para o degrau nas bordas dos lotes
    const groundAt = (x, z) => {
      this.curbs.query(x, z, q);
      const it = q.zone ? null : this.plates.at(x, z);
      return T.heightAt(x, z) + (q.zone === 2 ? q.height : q.zone === 1 ? ROAD_Y : it ? (it.abs ? it.h - T.heightAt(x, z) : it.h) : 0);
    };
    kit.buildLots(D, skip, (x, z) => {
      this.curbs.query(x, z, q);
      return q.zone >= 2 ? q.top : ROAD_Y + 0.15;
    }, T.active ? groundAt : null);
    await part('kit');
    if (kit.groundMs) this.buildTimes.lotes_bordas = Math.round(kit.groundMs);   // (dentro de lotes_kit)
    for (const o of kit.obstacles) this.addObstacle(o);
    const buckets = this.groundBuckets;
    // miolo das quadras no nível da calçada (antes dos terrenos e estacionamentos, que ficam por cima)
    this.groundMaterials.quadra ||= this.groundMaterials.grama;
    // com relevo não há miolo de quadra elevado: o chão entre os lotes é a própria malha do terreno (os platôs)
    this.blockCount = this.terrain.active ? 0 : buildBlocks(this.curbs, buckets, this.plates,
      (x, z) => !!this.stations.lotAt(x, z, 4) || this.features.some(f => f.blocks?.(x, z, 4)));
    // relevo: o piso de cada lote na cota do platô (alturas absolutas, sem drapear) e as saias de grama nas bordas;
    // os terrenos e estacionamentos vêm por cima, também em cota absoluta
    const abs = this.terrain.active;
    if (abs) {
      for (const [x, z, a, hu, hv, y] of kit.lotFloors) {
        this.plates.addRect(x, z, a, hu, hv, y, false, true);
        plateRect(buckets, x, z, a, hu, hv, y, 'quadra', true);
      }
      // sítios dos extras, postos e túneis: piso na cota de cada um (debaixo dos pisos deles) e as bordas
      for (const [x, z, a, hu, hv, y] of kit.siteGround(this.sites)) plateRect(buckets, x, z, a, hu, hv, y + 0.002, 'quadra', true);
      for (const [x0, z0, x1, z1, yt, yb, nx, nz] of kit.lotSkirts) skirtQuad(buckets, x0, z0, x1, z1, yt, yb, nx, nz, 'quadra');
      this.lotFloorCount = kit.lotFloors.length, this.retainingCount = kit.retaining;
    }
    for (const [x, z, a, hu, hv, kind, paved, h] of kit.lotPlates) {
      const y = kind === 'estacionamento' ? h : (h ?? 0.016) - 0.004;
      this.plates.addRect(x, z, a, hu, hv, y, paved, abs);
      plateRect(buckets, x, z, a, hu, hv, y, kind === 'estacionamento' ? 'pav1' : 'pav3', abs);
    }
    for (const [x, z, ux, uz, hu, hv, y] of kit.paintRects) paintRect(buckets, x, z, ux, uz, hu, hv, y + 0.004, abs);
    // materiais de mesma prioridade (polygonOffset) numa malha só por região: grama/acostamento,
    // calçadas/terra e paralelepípedo/piso de praça
    const M = this.groundMaterials, groups = {
      verde: createGroundArrayMaterial(M, ['grama', 'quadra', 'shoulder']),
      calcada: createGroundArrayMaterial(M, ['piso0', 'piso1', 'piso2', 'pav3', 'pracaTerra']),
      pedra: createGroundArrayMaterial(M, ['pav2', 'pracaPiso']),
    };
    await part('pisos');
    // relevo: drapear o chão da cidade inteira levaria segundos no carregamento; agora só as regiões perto da largada,
    // e as outras durante o jogo (updateView), das mais perto para as mais longe
    const [sx, sz] = this.start || [0, 0];
    const near = c => Math.hypot(Math.max(c.minX - sx, 0, sx - c.maxX), Math.max(c.minZ - sz, 0, sz - c.maxZ)) <= GROUND_NOW;
    buckets.build(M, { paint: { detail: true }, words: { detail: true } }, groups, this.terrain.active ? near : null);
    if (buckets.pending.length) this.groundPending = buckets;
    await part('malhas');
    this.groundBuckets = null;
    this.kitShadows = kit.createMeshes();
    this.kitCount = kit.count;
  }

  /** Árvores das calçadas e praças e o mobiliário urbano (postes, semáforos, placas, pontos de ônibus...). */
  #buildFurniture(D) {
    const tmp = { onRoad: false, height: 0, kind: 0 };
    const ground = (x, z) => (this.#ground(x, z, tmp), tmp.height + this.terrain.heightAt(x, z));
    const inDrive = (x, z, r) => this.driveways.some(d => Math.hypot(x - d[0], z - d[1]) < d[2] + 1.2 + r);
    const skip = (x, z, r) => !!this.stations.lotAt(x, z, r) || inDrive(x, z, r) || this.features.some(f => f.blocks?.(x, z, r));
    const f = this.furniture = new StreetFurniture(this, ground, skip);
    f.plantTrees(D.arvores_urbanas || []);
    f.place(D.mobiliario || []);
    Object.assign(this.kitShadows, f.createMeshes());
    this.furnitureCount = f.count;
  }

  /**
   * Malhas planas (normais para cima, UV no espaço do mundo, sem emendas entre ruas), repartidas por
   * chunk: cada triângulo vai para a região do seu centro. Detalhes finos (faixas) somem no LOD distante.
   */
  #addFlatMeshes(B, material, uvScale, detail = false) {
    const P = B.p, I = B.i, n = P.length / 3;
    const byChunk = new Map();
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const chunk = this.chunks.at((P[a] + P[b] + P[c]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3);
      // face da frente sempre para cima: com a face "de costas", o material dupla-face inverte a normal
      // (aponta para baixo) e as luzes diretas (sol e faróis) não iluminam o asfalto
      const up = (P[b + 2] - P[a + 2]) * (P[c] - P[a]) - (P[b] - P[a]) * (P[c + 2] - P[a + 2]) > 0;
      const tri = up ? [I[t], I[t + 1], I[t + 2]] : [I[t], I[t + 2], I[t + 1]];
      const list = byChunk.get(chunk);
      list ? list.push(...tri) : byChunk.set(chunk, tri);
    }
    const remap = new Int32Array(n), stamp = new Int32Array(n).fill(-1);
    let pass = 0;
    for (const [chunk, tris] of byChunk) {
      pass++;
      const pos = [], uv = [], idx = new Uint32Array(tris.length);
      for (let t = 0; t < tris.length; t++) {
        const v = tris[t];
        if (stamp[v] !== pass) {
          stamp[v] = pass;
          remap[v] = pos.length / 3;
          pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
          if (B.uv) uv.push(B.uv[v * 2], B.uv[v * 2 + 1]);
          else uv.push(P[v * 3] / uvScale, P[v * 3 + 2] / uvScale);
        }
        idx[t] = remap[v];
      }
      const count = pos.length / 3, normals = new Float32Array(count * 3);
      for (let k = 0; k < count; k++) normals[k * 3 + 1] = 1;
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new BufferAttribute(normals, 3));
      g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
      g.setIndex(new BufferAttribute(count > 65535 ? idx : Uint16Array.from(idx), 1));
      g.computeBoundingSphere();
      const mesh = new Mesh(g, material);
      mesh.receiveShadow = true;
      chunk.group.add(mesh);
      if (detail) chunk.detail.push(mesh);
    }
  }

  // ------------------------------------------------------------------ construções e árvores
  #buildBuildingsAndTrees(D) {
    const bodyGeo = new BoxGeometry(1, 1, 1); bodyGeo.translate(0, 0.5, 0);
    const roofGeo = new ConeGeometry(Math.SQRT1_2, 1, 4); roofGeo.rotateY(Math.PI / 4); roofGeo.translate(0, 0.5, 0);
    const slabGeo = new BoxGeometry(1, 1, 1); slabGeo.translate(0, 0.5, 0);
    // tronco sem tampas: o topo fica dentro da copa e a base no chão (as tampas nunca aparecem)
    const trunkGeo = new CylinderGeometry(0.25, 0.35, 3, 6, 1, true), crownGeo = new ConeGeometry(2.2, 7, 8);
    const leafyGeo = new IcosahedronGeometry(2.7, 1); leafyGeo.scale(1, 1.15, 1);   // copa redonda (mata nativa)
    const kinds = {
      body: [bodyGeo, createWindowMaterial(this.windowUniform)],
      roof: [roofGeo, new MeshStandardMaterial({ roughness: 0.8, flatShading: true })],
      slab: [slabGeo, new MeshStandardMaterial({ color: 0x8c8c88, roughness: 0.95 })],
      trunk: [trunkGeo, new MeshStandardMaterial({ color: 5913378, roughness: 1 })],
      crown: [crownGeo, new MeshStandardMaterial({ color: 16777215, roughness: 0.9 })],
      leafy: [leafyGeo, new MeshStandardMaterial({ color: 16777215, roughness: 0.95, flatShading: true })],
    };

    const perChunk = new Map();     // chunk -> { tipo: [[matriz, cor], ...], trees: [[tronco, copa, cor], ...] }
    const listFor = (x, z) => {
      const chunk = this.chunks.at(x, z);
      if (!perChunk.has(chunk)) perChunk.set(chunk, { body: [], roof: [], slab: [], trunk: [], crown: [], leafy: [], trees: [] });
      return perChunk.get(chunk);
    };
    const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), pos = new Vector3(), scale = new Vector3(), color = new Color();
    const noRotation = new Quaternion();

    // construções: [x, z, ângulo*10 (graus), largura, profundidade, altura (dm), tipo, cor]
    const addRect = o => this.addObstacle(o);
    // rect (só para construções): o retângulo girado, para quem quiser o teste exato (a residência)
    const blocked = (x, z, r, rect) => this.features.some(f => f.blocks?.(x, z, r, rect));
    const B = D.construcoes;
    for (let k = 0; k < B.length; k += 8) {
      const x = B[k] / 10, z = B[k + 1] / 10, a = B[k + 2] / 10 * Math.PI / 180, w = B[k + 3] / 10, d = B[k + 4] / 10, h = B[k + 5] / 10, type = B[k + 6], c = B[k + 7];
      if (this.stations.overlapsLot(x, z, w, d, a) || blocked(x, z, Math.hypot(w, d) / 2, [x, z, Math.cos(a), Math.sin(a), w / 2, d / 2])) {   // o lugar é de um posto ou de um extra (o sorteio continua igual para as outras)
        if (type === 0) this.rand();
        continue;
      }
      const bl = listFor(x, z);
      q.setFromAxisAngle(up, -a);
      bl.body.push([m.compose(pos.set(x, 0, z), q, scale.set(w, h, d)).clone(), WALLS[type][c]]);
      if (type === 0) bl.roof.push([m.compose(pos.set(x, h, z), q, scale.set(w * 1.1, 1.5 + this.rand() * 0.8, d * 1.1)).clone(), ROOF_TILES[c]]);
      else bl.slab.push([m.compose(pos.set(x, h, z), q, scale.set(w + 0.3, 0.35, d + 0.3)).clone(), null]);
      addRect([x, z, Math.cos(a), Math.sin(a), w / 2, d / 2]);
    }
    for (const o of this.stations.rects) addRect(o);   // ilhas de bombas e lojas dos postos

    // árvores: [x, z, escala*100] dos dados e as dos extras (floresta: [x, z, escala, copa redonda])
    // relevo: o pé do tronco no terreno; numa encosta de mais de 25%, 0,3 m enterrado (o lado de baixo não fica no ar)
    const T = this.terrain;
    const plant = (x, z, s, round) => {
      scale.set(s, s, s);
      const g = T.active ? T.heightAt(x, z) - (T.slopeAt(x, z) > 0.25 ? 0.3 : 0) : 0;
      const trunk = m.compose(pos.set(x, g + 1.5 * s, z), noRotation, scale).clone();
      const crown = m.compose(pos.set(x, g + (round ? 5.2 : 5.5) * s, z), noRotation, scale).clone();
      const tint = round ? color.setHSL(0.24 + this.rand() * 0.1, 0.42, 0.14 + this.rand() * 0.1) : color.setHSL(0.27 + this.rand() * 0.08, 0.45, 0.18 + this.rand() * 0.12);
      listFor(x, z).trees.push([trunk, crown, tint.getHex(), round]);
      this.addCircle([x, z, 0.4 * s]);
    };
    const A = D.arvores;
    for (let k = 0; k < A.length; k += 3) {
      const x = A[k] / 10, z = A[k + 1] / 10, s = A[k + 2] / 100;
      if (this.stations.lotAt(x, z, 2.5) || blocked(x, z, 2)) { this.rand(), this.rand(); continue; }
      plant(x, z, s, false);
    }
    for (const f of this.features) for (const [x, z, s, round] of f.trees?.() || []) plant(x, z, s, round);
    for (const t of this.stations.circles) this.addCircle(t);   // totens dos postos

    // Uma malha instanciada por tipo e por chunk; geometrias e materiais são compartilhados.
    // Árvores em ordem embaralhada (fixa): "menos densidade" no LOD distante mostra um subconjunto espalhado.
    const shadowData = Object.fromEntries(Object.keys(kinds).map(n => [n, { matrices: [], x: [], z: [] }]));
    for (const [chunk, bl] of perChunk) {
      const trees = bl.trees;
      for (let i = trees.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [trees[i], trees[j]] = [trees[j], trees[i]]; }
      for (const [trunk, crown, c, round] of trees) bl.trunk.push([trunk, null]), bl[round ? 'leafy' : 'crown'].push([crown, c]);
      for (const [name, [geo, mat]] of Object.entries(kinds)) {
        const list = bl[name];
        if (!list.length) continue;
        const mesh = new InstancedMesh(geo, mat, list.length);
        const sd = shadowData[name];
        list.forEach(([mm, c], i) => {
          mesh.setMatrixAt(i, mm);
          if (c != null) mesh.setColorAt(i, color.set(c));
          for (let e = 0; e < 16; e++) sd.matrices.push(mm.elements[e]);
          sd.x.push(mm.elements[12]);
          sd.z.push(mm.elements[14]);
        });
        mesh.castShadow = false;                 // a sombra vem das ShadowCasters (só o que está perto)
        mesh.receiveShadow = name !== 'trunk';
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        chunk.group.add(mesh);
        if (name === 'trunk') chunk.detail.push(mesh);
        if (name === 'crown' || name === 'leafy') chunk.thinned.push([mesh, list.length]);
      }
    }
    const casterKinds = {};
    for (const [name, [geometry, material]] of Object.entries(kinds)) {
      const sd = shadowData[name];
      casterKinds[name] = { geometry, material, matrices: new Float32Array(sd.matrices), x: new Float32Array(sd.x), z: new Float32Array(sd.z) };
    }
    this.shadowCasters = new ShadowCasters(Object.assign(casterKinds, this.kitShadows || {}), this.group, SHADOW_RADIUS);
  }

  /** Obstáculo retangular girado [x, z, cos, sin, meia largura, meia profundidade] (construções, postos, extras). */
  addObstacle(o) {
    const [x, z] = o, r = Math.hypot(o[4], o[5]) + 2;
    for (let i = Math.floor((x - r) / OBSTACLE_CELL); i <= Math.floor((x + r) / OBSTACLE_CELL); i++)
      for (let j = Math.floor((z - r) / OBSTACLE_CELL); j <= Math.floor((z + r) / OBSTACLE_CELL); j++) {
        const hk = key(i, j);
        this.buildingGrid.has(hk) ? this.buildingGrid.get(hk).push(o) : this.buildingGrid.set(hk, [o]);
      }
  }

  /** Obstáculo circular [x, z, raio] (árvores, postes, totens). */
  addCircle(t) {
    const hk = key(Math.floor(t[0] / OBSTACLE_CELL), Math.floor(t[1] / OBSTACLE_CELL));
    this.treeGrid.has(hk) ? this.treeGrid.get(hk).push(t) : this.treeGrid.set(hk, [t]);
  }

  /**
   * Chamado a cada quadro: visibilidade/LOD das regiões (pela posição da câmera) e objetos que
   * projetam sombra (pela posição do jogador, que é o centro da área de sombra do sol).
   */
  updateView(camera, focus) {
    // relevo: o chão das regiões que ficaram para depois (as perto de quem joga na hora; as outras, ~4 ms por quadro)
    if (this.groundPending && !this.groundPending.buildPending(focus.x, focus.z)) this.groundPending = null;
    this.chunks.update(camera.position.x, camera.position.z);
    this.terrainMesh?.update(camera.position.x, camera.position.z);
    this.shadowCasters.update(focus.x, focus.z);
    const now = performance.now(), t = now / 1000;
    this.furniture?.update(now);
    for (const f of this.hooks.update) f.update(t, camera);
  }

  /** Monta já todo o chão que ficou para depois (benchmark: medir sem a montagem aos poucos). */
  finishGround() {
    while (this.groundPending?.buildPending(0, 0, Infinity));
    this.groundPending = null;
  }

  /** Túnel em que o carro entrou (para viajar ao outro mapa), ou null. */
  tunnelAt(state) {
    return this.tunnels.find(t => t.contains(state)) || null;
  }

  /**
   * Onde o carro aparece ao chegar pelo túnel (saindo dele): pelo túnel que leva de volta ao mapa de
   * onde ele veio (`from`); null se o mapa não tem túnel.
   */
  tunnelArrival(from) {
    const tunnel = this.tunnels.find(t => t.to === from) || this.tunnel;
    return tunnel ? tunnel.arrival() : null;
  }

  /** Distâncias de visão e de LOD, densidade distante e sombras (opções gráficas). */
  setDetail({ viewDistance, lodDistance, farDensity, shadows }) {
    this.chunks.configure({ viewDistance, lodDistance, farDensity });
    if (shadows !== undefined) this.shadowCasters.setEnabled(shadows);
  }

  // ------------------------------------------------------------------ minimapa (pré-desenhado uma vez)
  #buildMinimap(roads, halfWidths) {
    const M = this.half, MS = MINIMAP_SIZE;
    this.miniScale = MS / (2 * M + 200);
    const k = this.miniScale, X = v => (v + M + 100) * k;
    this.miniCanvas = document.createElement('canvas');
    this.miniCanvas.width = this.miniCanvas.height = MS;
    const g = this.miniCanvas.getContext('2d');
    g.fillStyle = 'rgba(20,32,20,.55)', g.fillRect(0, 0, MS, MS), g.lineCap = g.lineJoin = 'round';
    for (const f of this.features) f.drawMap?.(g, (x, z) => [X(x), X(z)], k);
    for (const r of roads.slice().sort((a, b) => b.c - a.c)) {
      g.strokeStyle = r.c === 7 ? 'rgba(190,150,100,.8)' : r.c === 8 ? '#ff6a4d' : r.c <= 1 ? '#ffd84a' : r.c === 2 ? '#ffffff' : 'rgba(255,255,255,.75)';
      g.lineWidth = Math.max(1.2, halfWidths[r.c] * 2 * k * 1.6);
      g.beginPath();
      for (let i = 0; i < r.P.length; i += 2) i ? g.lineTo(X(r.P[i]), X(r.P[i + 1])) : g.moveTo(X(r.P[i]), X(r.P[i + 1]));
      g.stroke();
    }
    for (const f of this.features) f.drawMapTop?.(g, (x, z) => [X(x), X(z)], k);
  }

  // ------------------------------------------------------------------ consultas usadas pela física e pelo jogador
  isOnRoad(x, z) {
    return this.network.isOnRoad(x, z);
  }

  /**
   * Piso sob o carro. Construções com andares (estacionamento vertical) escolhem o piso pela altura em que o
   * carro está (state.groundY): o mais alto até um pouco acima dela.
   */
  surfaceUnder(state, out) {
    out.distance = 0;
    // o piso é montado na altura LOCAL (como no mapa plano) e o relevo entra por último; os extras escolhem o
    // andar pela altura de quem pergunta também no referencial local (refY - terreno)
    const base = this.terrain.heightAt(state.x, state.z);
    this.#ground(state.x, state.z, out);
    const ref = state.groundY === undefined ? undefined : state.groundY - base;
    for (const f of this.hooks.surface) f.surface(state.x, state.z, out, ref);
    out.height += base;
    out.base = base;
    return out;
  }

  /** Altura do piso em (x, z): asfalto, calçadas (com rampas e rebaixos), praças, postos e extras. */
  /** Normal do meio-fio mais perto (até ~1,2 m da quina), para a suspensão e a física das rodas. */
  curbNormal(x, z, out) {
    if (!this.curbs) return false;
    const q = this.curbs.query(x, z, this.#curbHit);
    if (!q.zone || Math.abs(q.off) > 1.2) return false;
    out.nx = q.nx, out.nz = q.nz;
    return true;
  }

  /** Altura do piso em (x, z); refY: altura de quem pergunta (prédios com andares escolhem o piso por ela). */
  surfaceHeight(x, z, refY) {
    const out = this.#surface, base = this.terrain.heightAt(x, z);
    this.#ground(x, z, out);
    const ref = refY === undefined ? undefined : refY - base;
    for (const f of this.hooks.surface) f.surface(x, z, out, ref);
    return out.height + base;
  }

  /** Piso em (x, z) pavimentado? (marcas de pneu escuras ou de terra) */
  pavedAt(x, z, refY) {
    const out = this.#surface;
    this.#ground(x, z, out);
    const ref = refY === undefined ? undefined : refY - this.terrain.heightAt(x, z);
    for (const f of this.hooks.surface) f.surface(x, z, out, ref);
    return !!out.onRoad;
  }

  /** Altura do teto acima de quem está em (x, z, refY) (laje do andar de cima); Infinity: céu aberto. */
  ceilingAt(x, z, refY) {
    const base = this.terrain.heightAt(x, z), ref = refY === undefined ? undefined : refY - base;
    let c = Infinity;
    for (const f of this.hooks.ceiling) c = Math.min(c, f.ceiling(x, z, ref));
    return c + base;
  }

  /**
   * Piso sem os extras, na altura LOCAL (sem o relevo: quem chama soma terrain.heightAt). out.kind: 0 asfalto,
   * 1 calçada, 2 gramado/terreno, 3 praça/estacionamento. Calçadas e praças são pavimentadas (onRoad: aderência de asfalto).
   */
  #ground(x, z, out) {
    if (this.curbs) {
      const q = this.curbs.query(x, z, this.#curbHit);
      if (q.zone === 2) { out.onRoad = true, out.height = q.height, out.kind = 1; return; }
      if (q.zone === 1) { out.onRoad = true, out.height = ROAD_Y, out.kind = 0; return; }
      const it = this.plates.at(x, z);
      // piso de lote com relevo: cota absoluta (devolve a altura local, como todo o resto daqui)
      if (it) { out.onRoad = it.paved || false, out.height = it.abs ? it.h - this.terrain.heightAt(x, z) : it.h, out.kind = 3; return; }
    }
    const p = this.network.nearest(x, z), edge = p ? p[0] - p[2][4] : Infinity;
    out.onRoad = edge < 0.4;                      // mesmo critério de RoadNetwork.isOnRoad
    out.height = this.curbs ? (out.onRoad ? ROAD_Y : 0) : groundHeight(edge, this.sidewalkWidth);
    out.kind = out.onRoad ? 0 : 2;
    if (!out.onRoad && this.stations.lotAt(x, z)) out.onRoad = true, out.height = Math.max(out.height, LOT_Y), out.kind = 3;   // piso do posto
  }

  #surface = { onRoad: false, height: 0, distance: 0, kind: 0 };
  #curbHit = { zone: 0, height: 0, off: 0, sw: 0, top: 0 };

  /** Árvores nas 9 células em volta do ponto (sem criar arrays a cada chamada). */
  forEachObstacleNear(x, z, fn) {
    const i = Math.floor(x / OBSTACLE_CELL), j = Math.floor(z / OBSTACLE_CELL);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const list = this.treeGrid.get(key(i + a, j + b));
        if (list) for (const t of list) fn(t);
      }
  }

  /** Círculo (carro ou pessoa) contra as construções (retângulos girados). */
  collideBody(body) {
    const R = 1.05;
    const list = this.buildingGrid.get(key(Math.floor(body.x / OBSTACLE_CELL), Math.floor(body.z / OBSTACLE_CELL))) || EMPTY_LIST;
    for (const o of list) {   // sem construções por perto a lista é vazia, mas o limite do mapa vale igual
      const dx = body.x - o[0], dz = body.z - o[1], lx = dx * o[2] + dz * o[3], lz = -dx * o[3] + dz * o[2];
      if (Math.abs(lx) > o[4] + R || Math.abs(lz) > o[5] + R) continue;
      const cx = Math.max(-o[4], Math.min(o[4], lx)), cz = Math.max(-o[5], Math.min(o[5], lz));
      let ex = lx - cx, ez = lz - cz, pen;
      const dd = Math.hypot(ex, ez);
      if (dd > 1e-4) {
        if (dd >= R) continue;
        ex /= dd, ez /= dd, pen = R - dd;
      } else {
        const px = o[4] - Math.abs(lx), pz = o[5] - Math.abs(lz);
        if (px < pz) ex = Math.sign(lx) || 1, ez = 0, pen = px + R;
        else ex = 0, ez = Math.sign(lz) || 1, pen = pz + R;
      }
      const nx = ex * o[2] - ez * o[3], nz = ex * o[3] + ez * o[2];
      body.x += nx * pen;
      body.z += nz * pen;
      const vn = body.vx * nx + body.vz * nz;
      if (vn < 0) body.vx = (body.vx - 1.3 * vn * nx) * 0.8, body.vz = (body.vz - 1.3 * vn * nz) * 0.8, body.r *= 0.6;
    }
    for (const f of this.hooks.collide) f.collide(body);   // obstáculos que mudam (carros estacionados da boate)
    this.limit(body);
  }

  collideVehicle(state) {
    this.collideBody(state);
  }

  limit(body) {
    const L = this.half - 8;
    if (Math.abs(body.x) > L) body.x = Math.sign(body.x) * L, body.vx *= -0.3;
    if (Math.abs(body.z) > L) body.z = Math.sign(body.z) * L, body.vz *= -0.3;
    if (this.boundary) {   // círculo da floresta (rede de segurança: antes disso o jogador já volta, ver isOutside)
      const r = Math.hypot(body.x, body.z), R = this.boundary + 30;
      if (r > R) {
        const nx = body.x / r, nz = body.z / r, vn = body.vx * nx + body.vz * nz;
        body.x = nx * R, body.z = nz * R;
        if (vn > 0) body.vx -= 1.3 * vn * nx, body.vz -= 1.3 * vn * nz;
      }
    }
    for (const f of this.hooks.limit) f.limit(body);
  }

  /**
   * Fora da área jogável? Em vez de parede invisível, o jogo leva quem sai de volta para trás
   * (Boundary): além da floresta, das bordas do mapa ou do que cada extra define (mar, serra...).
   */
  isOutside(x, z, onFoot = false) {
    const L = this.half - 12;
    if (Math.abs(x) > L || Math.abs(z) > L) return true;
    if (this.boundary && x * x + z * z > (this.boundary + 4) ** 2) return true;
    for (const f of this.hooks.isOutside) if (f.isOutside(x, z, onFoot)) return true;
    return false;
  }

  /** Largada no centro da cidade, ou rua mais próxima (tecla "voltar à rua"), no sentido em que o carro estava. */
  spawn(state, nearCurrent) {
    if (!nearCurrent) {
      state.x = this.start[0], state.z = this.start[1], state.h = this.start[2];
      return;
    }
    const p = this.network.nearestDrivable(state.x, state.z);
    state.x = p.x;
    state.z = p.z;
    state.h = Math.cos(p.heading - state.h) >= 0 ? p.heading : p.heading + Math.PI;
  }

  updateProgress() {}
  shiftTimers() {}
  resetLaps() {}

  /** Nome da rua mais próxima (recalculado a cada 15 quadros). */
  streetName(x, z) {
    if ((this.streetTimer -= 1) > 0) return this.streetLabel;
    this.streetTimer = 15;
    const p = this.network.nearest(x, z);
    this.streetLabel = (p && p[0] < p[2][4] + 12 && this.names[p[2][5]]) || this.placeName;
    return this.streetLabel;
  }

  timerText(_now, focus) {
    return this.streetName(focus.x, focus.z);
  }

  /** Minimapa circular girando com o jogador (~520 m de diâmetro), com rota e destino do GPS. */
  drawMinimap(g, canvas, focus, remote) {
    const W = canvas.width, k = this.miniScale, f = W / 520 / k, s = W / 520, M = this.half;
    g.clearRect(0, 0, W, W);
    g.save();
    g.beginPath(), g.arc(W / 2, W / 2, W / 2 - 2, 0, 7), g.clip();
    g.translate(W / 2, W / 2);
    const rot = -Math.PI / 2 - Math.atan2(Math.cos(focus.h), Math.sin(focus.h));
    g.rotate(rot);
    g.drawImage(this.miniCanvas, -(focus.x + M + 100) * k * f, -(focus.z + M + 100) * k * f, MINIMAP_SIZE * f, MINIMAP_SIZE * f);
    // projeção reaproveitada entre quadros (sem closure/array novos a cada desenho)
    const mp = this.miniProjector || (this.miniProjector = { out: [0, 0], x: 0, z: 0, s: 1, fn: null });
    mp.x = focus.x, mp.z = focus.z, mp.s = s;
    mp.fn ||= (x, z) => (mp.out[0] = (x - mp.x) * mp.s, mp.out[1] = (z - mp.z) * mp.s, mp.out);
    this.gps.drawOn(g, mp.fn, 4);
    this.stations.drawIcons(g, mp.fn, 11);
    this.restaurants?.drawIcons(g, mp.fn, 17, { rot });   // restaurantes (entregas de comida)
    const dest = this.gps.destination;
    if (dest) {     // destino preso na borda quando está longe
      let dx = (dest.x - focus.x) * s, dz = (dest.z - focus.z) * s;
      const l = Math.hypot(dx, dz), R = W / 2 - 9;
      if (l > R) dx *= R / l, dz *= R / l;
      g.fillStyle = '#b44dff', g.strokeStyle = '#fff', g.lineWidth = 2;
      g.beginPath(), g.arc(dx, dz, 6, 0, 7), g.fill(), g.stroke();
    }
    this.overlay?.(g, mp.fn, s, false);   // corrida de rua (percurso, próximo checkpoint, NPCs)
    // outros jogadores (no mesmo referencial girado); os de longe ficam presos na borda
    drawPlayers(g, remote, mp.fn, { size: 7, radius: W / 2 - 8 });
    g.restore();
    g.fillStyle = '#ff4d3a';
    g.beginPath(), g.moveTo(W / 2, W / 2 - 8), g.lineTo(W / 2 + 5.5, W / 2 + 6), g.lineTo(W / 2 - 5.5, W / 2 + 6), g.closePath(), g.fill();
  }

  /** Pontos de interesse do mapa do GPS (restaurantes, postos, garagens...): montados uma vez. */
  get places() {
    return this.placeList || (this.placeList = collectPlaces(this));
  }

  /** Lugar cujo ícone está sob o ponto (px, py) da tela do mapa do GPS, ou null. */
  placeAt(px, py, project, scale) {
    return placeAtScreen(this.places, px, py, project, scale);
  }

  /**
   * Marca um lugar como destino do GPS: a rua diante dele (a frente do lugar ou, sem ela, a rua mais perto do ícone),
   * com o nome do lugar no lugar do nome da rua.
   */
  setPlaceDestination(place) {
    const at = place.dest || place;
    if (this.gps.setDestination(at.x, at.z, place.name)) return true;
    const p = this.network.nearestDrivable(at.x, at.z);
    return !!p && this.gps.setDestination(p.x, p.z, place.name);
  }

  /** Mapa em tela cheia (vetorial), usado pelo GPS. */
  drawFullMap(g, project, scale, focus, remote) {
    const out = [0, 0], P = (x, z) => project(x, z, out);
    g.lineCap = g.lineJoin = 'round';
    for (const f of this.features) f.drawMap?.(g, (x, z) => { const p = project(x, z, out); return [p[0], p[1]]; }, scale);
    for (const r of this.network.roads.slice().sort((a, b) => b.c - a.c)) {
      g.strokeStyle = r.c === 7 ? '#8a7458' : r.c === 8 ? '#ff6a4d' : r.c <= 1 ? '#f2c94c' : r.c === 2 ? '#ffffff' : '#c9cdd2';
      g.lineWidth = Math.max(r.c <= 2 ? 2 : 1, this.network.halfWidths[r.c] * 2 * scale);
      g.beginPath();
      for (let k = 0; k < r.P.length; k += 2) {
        const [x, y] = P(r.P[k], r.P[k + 1]);
        k ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
    for (const f of this.features) f.drawMapTop?.(g, (x, z) => { const p = project(x, z, out); return [p[0], p[1]]; }, scale);
    this.gps.drawOn(g, P, Math.max(4, 3 * scale));
    this.stations.drawIcons(g, P, 16);
    this.restaurants?.drawIcons(g, P, 28, { labels: scale > 0.2 });
    const dest = this.gps.destination;
    if (dest) {
      const [x, y] = P(dest.x, dest.z);
      g.fillStyle = '#b44dff', g.strokeStyle = '#fff', g.lineWidth = 2;
      g.beginPath(), g.arc(x, y - 16, 9, Math.PI * 0.85, Math.PI * 0.15), g.lineTo(x, y), g.closePath(), g.fill(), g.stroke();
      g.fillStyle = '#fff', g.beginPath(), g.arc(x, y - 16, 3.5, 0, 7), g.fill();
    }
    this.overlay?.(g, P, scale, true);
    drawPlayers(g, remote, P, { size: 10, labels: true });
    const [cx, cy] = P(focus.x, focus.z), fx = Math.sin(focus.h), fz = Math.cos(focus.h);
    g.fillStyle = '#ff4d3a', g.strokeStyle = '#fff', g.lineWidth = 2;
    g.beginPath();
    g.moveTo(cx + fx * 11, cy + fz * 11), g.lineTo(cx - fx * 7 + fz * 7, cy - fz * 7 - fx * 7), g.lineTo(cx - fx * 3, cy - fz * 3), g.lineTo(cx - fx * 7 - fz * 7, cy - fz * 7 + fx * 7);
    g.closePath(), g.fill(), g.stroke();
  }

  setNight(night) {
    this.windowUniform.value = night ? 1 : 0;
    this.furniture?.setNight(night);
    this.stations.setNight(night);
    for (const f of this.features) f.setNight?.(night);
  }

  dispose() {
    for (const f of this.features) f.dispose?.();
    this.gps.dispose();
    disposeObject3D(this.group);
    this.miniCanvas.width = this.miniCanvas.height = 0;   // libera o bitmap do minimapa
    this.network = this.buildingGrid = this.treeGrid = this.miniCanvas = null;
  }
}

// ---------------------------------------------------------------------- recorte das ruas
/**
 * Corta as vias no círculo de raio R (fora dele é floresta). Cada ponto onde uma via sai do círculo
 * vai para `ends` ({ x, z, dx, dz, c, n }), para pôr uma cancela ali.
 */
function clipRoads(roads, R, ends) {
  const out = [], R2 = R * R, inside = (x, z) => x * x + z * z <= R2;
  const cross = (px, pz, qx, qz) => {   // t em que |p + t(q - p)| = R
    const dx = qx - px, dz = qz - pz, a = dx * dx + dz * dz, b = 2 * (px * dx + pz * dz), c = px * px + pz * pz - R2;
    const s = Math.sqrt(Math.max(0, b * b - 4 * a * c)), t1 = (-b - s) / (2 * a), t2 = (-b + s) / (2 * a);
    return t1 >= 0 && t1 <= 1 ? t1 : t2;
  };
  for (const r of roads) {
    const P = r.P;
    let run = inside(P[0], P[1]) ? [P[0], P[1]] : [];
    for (let k = 2; k < P.length; k += 2) {
      const px = P[k - 2], pz = P[k - 1], x = P[k], z = P[k + 1], a = inside(px, pz), b = inside(x, z);
      if (a && b) { run.push(x, z); continue; }
      if (a === b) continue;
      const t = cross(px, pz, x, z), cx = px + (x - px) * t, cz = pz + (z - pz) * t;
      if (a) {
        run.push(cx, cz);
        ends.push({ x: cx, z: cz, dx: x - px, dz: z - pz, c: r.c, n: r.n });
        if (run.length >= 4) out.push({ ...r, P: run });
        run = [];
      } else {
        run = [cx, cz, x, z];
      }
    }
    if (run.length >= 4) out.push({ ...r, P: run });
  }
  return out;
}

// ---------------------------------------------------------------------- geometria das vias
/** Faixa ao longo da polilinha, com junções em "miter" e discos nas pontas e curvas. */
/** Alturas das fitas de asfalto e calçada (acima do gramado para não piscar). */
const ROAD_SURFACE_Y = 0.04, SIDEWALK_Y = 0.018;

/** Altura do piso pela distância até a borda da rua (negativa = sobre o asfalto). */
function groundHeight(edge, sidewalk) {
  return edge < 0.4 ? ROAD_SURFACE_Y : edge < sidewalk ? SIDEWALK_Y : 0;
}

function ribbon(B, P, hw, y) {
  const n = P.length / 2;
  let prev = -1;
  for (let k = 0; k < n; k++) {
    const x = P[k * 2], z = P[k * 2 + 1];
    const a = k > 0 ? k - 1 : 0, b = k < n - 1 ? k + 1 : n - 1;
    let d0x = x - P[a * 2], d0z = z - P[a * 2 + 1], d1x = P[b * 2] - x, d1z = P[b * 2 + 1] - z;
    const l0 = Math.hypot(d0x, d0z) || 1, l1 = Math.hypot(d1x, d1z) || 1;
    d0x /= l0, d0z /= l0, d1x /= l1, d1z /= l1;
    if (k === 0) d0x = d1x, d0z = d1z;
    if (k === n - 1) d1x = d0x, d1z = d0z;
    let tx = d0x + d1x, tz = d0z + d1z;
    const tl = Math.hypot(tx, tz);
    tl < 1e-6 ? (tx = d1x, tz = d1z) : (tx /= tl, tz /= tl);
    const miter = Math.min(2.5, 1 / Math.max(0.4, tx * d1x + tz * d1z));
    const cur = B.p.length / 3;
    B.p.push(x - tz * hw * miter, y, z + tx * hw * miter, x + tz * hw * miter, y, z - tx * hw * miter);
    if (prev >= 0) B.i.push(prev, prev + 1, cur, prev + 1, cur + 1, cur);
    prev = cur;
    const bend = k > 0 && k < n - 1 && d0x * d1x + d0z * d1z < 0.985;
    if (k === 0 || k === n - 1 || bend) {
      const c = B.p.length / 3, S = 12;
      B.p.push(x, y, z);
      for (let s = 0; s <= S; s++) { const t = s / S * Math.PI * 2; B.p.push(x + Math.cos(t) * hw, y, z + Math.sin(t) * hw); }
      for (let s = 0; s < S; s++) B.i.push(c, c + 1 + s, c + 2 + s);
    }
  }
}

/** Faixa amarela tracejada no eixo (UV ao longo da rua). */
function centerLine(B, P) {
  let dist = 0;
  for (let k = 0; k < P.length / 2 - 1; k++) {
    const x0 = P[k * 2], z0 = P[k * 2 + 1], x1 = P[k * 2 + 2], z1 = P[k * 2 + 3], L = Math.hypot(x1 - x0, z1 - z0);
    if (L < 0.01) continue;
    const nx = -(z1 - z0) / L * 0.07, nz = (x1 - x0) / L * 0.07, q = B.p.length / 3;
    B.p.push(x0 + nx, 0.052, z0 + nz, x0 - nx, 0.052, z0 - nz, x1 + nx, 0.052, z1 + nz, x1 - nx, 0.052, z1 - nz);
    B.uv.push(0, dist / 6, 1, dist / 6, 0, (dist + L) / 6, 1, (dist + L) / 6);
    B.i.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    dist += L;
  }
}

/** Material das paredes com janelas procedurais (acendem à noite), calculadas no shader. */
function createWindowMaterial(nightUniform) {
  const mat = new MeshStandardMaterial({ roughness: 0.88 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uNoite = nightUniform;
    sh.vertexShader = 'varying vec3 vWP; varying vec3 vWN;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 wp4 = vec4(transformed, 1.0);
      mat3 nm3 = mat3(modelMatrix);
      #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4; nm3 = nm3 * mat3(instanceMatrix);
      #endif
      vWP = (modelMatrix * wp4).xyz; vWN = normalize(nm3 * objectNormal);`);
    sh.fragmentShader = 'uniform float uNoite; varying vec3 vWP; varying vec3 vWN; float gJan = 0.0; float gLuz = 0.0;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      if (abs(vWN.y) < 0.5) {
        vec3 tg = normalize(cross(vec3(0.0, 1.0, 0.0), vWN));
        float hu = dot(vWP, tg) / 3.1, hv = (vWP.y - 0.15) / 3.0;
        float fu = fract(hu), fv = fract(hv);
        gJan = step(0.24, fu) * step(fu, 0.76) * step(0.34, fv) * step(fv, 0.8) * step(0.0, hv);
        float cel = fract(sin(dot(floor(vec2(hu, hv)) + floor(vWP.xz * 0.05), vec2(12.9898, 78.233))) * 43758.5453);
        gLuz = gJan * step(0.45, cel);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.09, 0.12), gJan * 0.92);
        diffuseColor.rgb *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.7, vWP.y));
      }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += gLuz * uNoite * vec3(1.0, 0.78, 0.45) * 1.6;`);
  };
  return mat;
}
