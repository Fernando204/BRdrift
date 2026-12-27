import { Group } from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { ExteriorLighting } from '../environment/club/ClubLighting.js';
import { ROAD_Y } from '../environment/maps/city/Curbs.js';
import { siteRect } from '../environment/maps/terrain/sites.js';
import { PLACES, restaurantsIn } from './DeliveryRules.js';
import {
  siteLayout, frameOf, inLot, nearSite, siteSolids, siteCircles, lotWalls, lotOverlaps, drivewayOf, FLOOR_Y,
} from './RestaurantSites.js';
import { INTERIOR_MATERIALS, createRestaurantMaterials } from './RestaurantKit.js';
import { roomLit } from '../environment/RoomLight.js';
import { buildExterior, buildInterior } from './RestaurantBuilder.js';
import { restaurantAtlas, drawMapIcon } from './RestaurantSigns.js';

const INTERIOR_IN = 85, INTERIOR_OUT = 135;   // m: o salão é montado/liberado por distância (com folga)
const MAX_INTERIORS = 2;
const CHECK_EVERY = 0.4;                       // s entre as checagens de distância
const RAMP = 1.6;                              // m: rampa da entrada quando o pátio fica acima da rua

/**
 * Restaurantes de uma cidade (um "extra" do CityMap, como a oficina e os centros de frete): reserva os terrenos (as
 * construções, árvores e o mobiliário gerados não entram), põe o piso do pátio, o rebaixo do meio-fio na entrada, as
 * paredes e os móveis como obstáculos, os ícones no minimapa e no mapa do GPS e acende tudo à noite.
 *
 * Desempenho: o exterior de cada restaurante é montado uma vez (poucas malhas, uma por material) dentro da região (chunk)
 * dele, que some com a distância de visão. O salão por dentro (mesas, balcão, cozinha) só existe perto: no máximo dois
 * montados ao mesmo tempo, conferidos algumas vezes por segundo, nunca a cada quadro.
 */
export class RestaurantDistrict {
  constructor(map, city) {
    this.map = map;
    this.city = city;
    this.style = PLACES.cities[city]?.style || 'urbano';
    this.lighting = new ExteriorLighting();
    this.list = restaurantsIn(city).map(rest => ({
      rest, site: { ...rest.site, cat: rest.cat }, root: null, fake: null, interior: null, seats: [], npcSpots: [], floorY: FLOOR_Y,
    }));
    this.byId = new Map(this.list.map(e => [e.rest.id, e]));
    this.clock = 0;
    this.level = 1;               // nível do entregador (ícones dos exclusivos ficam cinza abaixo do nível)
    this.highlight = null;        // id do restaurante do pedido em andamento (anel no mapa)
    this.customer = null;         // { x, z, name }: casa do cliente da entrega em andamento
    this.onInterior = null;       // (entry, built) => void: o sistema de entregas põe/tira o atendente
  }

  entry(id) { return this.byId.get(id) || null; }

  // ------------------------------------------------------------------ ganchos do CityMap
  /**
   * Terreno reservado. Lotes do plano urbano (com rect) saem só se o centro estiver no terreno (os lotes escolhidos
   * cabem exatamente nele); as construções avulsas (Enseada) saem se encostarem; árvores e mobiliário com margem.
   */
  blocks(x, z, r = 0, rect = null) {
    for (const e of this.list) {
      if (!nearSite(e.site, x, z, r + 4)) continue;
      if (rect) {
        if (this.map.v2 ? inLot(e.site, x, z, 0.3) : lotOverlaps(e.site, rect)) return true;
      } else if (inLot(e.site, x, z, r + 0.5)) return true;
    }
    return false;
  }

  surface(x, z, out) {
    for (const e of this.list) {
      const s = e.site, R = e.reach ??= Math.hypot(s.w / 2, s.d) + 2;      // o alcance de nearSite, calculado uma vez
      if (!(Math.abs(x - s.x) < R && Math.abs(z - s.z) < R) || !inLot(s, x, z)) continue;
      let y = e.floorY;
      if (y > ROAD_Y + 0.05) {        // pátio acima da rua: rampa na entrada do estacionamento
        const p = frameOf(e.site).toLocal(x, z), d = siteLayout(e.site).drive;
        if (p.v < RAMP && Math.abs(p.u - d.u) < d.half + 0.5) y = ROAD_Y + (y - ROAD_Y) * Math.max(0, p.v) / RAMP;
      }
      out.onRoad = true;
      out.height = Math.max(out.height, y);
      out.kind = 3;
      return;
    }
  }

  driveways() {
    return this.map.v2 ? this.list.map(e => drivewayOf(e.site)) : [];
  }

  /** Relevo: cada terreno fica plano na cota do meio-fio da entrada dos carros (TerrainField.addSite). */
  terrainSites() {
    return this.list.map(e => siteRect('restaurante ' + e.rest.id, (u, v) => frameOf(e.site).toWorld(u, v),
      { u0: -e.site.w / 2, u1: e.site.w / 2, v0: 0, v1: e.site.d }, drivewayOf(e.site)));
  }

  build() {
    const M = this.materials = createRestaurantMaterials(this.lighting);
    for (const e of this.list) this.#buildOne(e, M);
    this.lighting.setNight(false);
  }

  #buildOne(e, M) {
    const { rest, site } = e, f = frameOf(site);
    // relevo: o restaurante fica na cota do sítio; tudo o que vem a seguir é relativo a ela (no mapa plano, 0)
    e.siteY = this.map.siteY?.(site.x, site.z) ?? 0;
    e.floorY = this.#floorHeight(e);
    e.atlas = restaurantAtlas(rest);
    const signMaterial = () => this.lighting.emissive(0xffffff, { day: 0.35, night: 1.3, base: 0xffffff, map: e.atlas, roughness: 0.55, metalness: 0 });
    e.sign = signMaterial();
    e.signInside = roomLit(signMaterial());   // cardápio e quadros de dentro: recebem a luz de teto do salão
    // adesivo DELIVERY no asfalto da vaga: o mesmo atlas, com prioridade de desenho sobre o asfalto
    e.decal = this.lighting.emissive(0xffffff, { day: 0.35, night: 1.3, base: 0xffffff, map: e.atlas, roughness: 0.6, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
    // altura da calçada diante do lote (o meio dela, fora da entrada dos carros)
    let walkY = null;
    if (this.map.surfaceHeight) for (const u of [-site.w / 2 + 1.5, site.w / 2 - 1.5]) {
      const p = f.toWorld(u, -0.35), h = this.map.surfaceHeight(p.x, p.z) - e.siteY;
      walkY = walkY === null ? h : Math.min(walkY, h);
    }
    const ex = buildExterior(rest, site, M, e.sign, this.style, e.floorY, e.decal, walkY);
    e.look = ex.look;
    e.npcSpots = ex.npc;
    const root = e.root = new Group();
    root.name = 'Restaurante ' + rest.name;
    root.position.set(site.x, e.siteY, site.z);
    root.rotation.y = -site.a;
    const noShadow = new Set([M.glass, M.pavers, M.asphalt, M.paintLine, M.lamp, M.plant, M.fabric, M.floorWood, M.floorTiled, e.sign, e.decal]);
    // o piso do salão vai na passada iluminada (recebe a luz de teto junto com os móveis e as pessoas)
    const litFloor = new Set([M.floorWood, M.floorTiled]);
    ex.exterior.build(root, mat => ({ castShadow: !noShadow.has(mat), receiveShadow: mat !== M.glass && mat !== M.lamp, layer: litFloor.has(mat) ? RENDER_LAYERS.VEHICLE : undefined }));
    e.fake = new Group();
    ex.fake.build(e.fake, () => ({ receiveShadow: false }));
    root.add(e.fake);
    const glow = new Group();
    ex.glows.build(glow, () => ({ receiveShadow: false, renderOrder: 2 }));
    this.lighting.addNightOnly(glow);
    root.add(glow);
    this.map.chunks.at(site.x, site.z).group.add(root);
    // colisão: paredes, balcão e muros (retângulos), balizadores, postes, totem, floreiras e mesas (círculos)
    for (const r of [...siteSolids(site), ...lotWalls(site)]) this.map.addObstacle(f.rect(...r));
    for (const [u, v, r] of siteCircles(site)) { const p = f.toWorld(u, v); this.map.addCircle([p.x, p.z, r]); }
  }

  /**
   * Altura do piso do pátio: rente à rua, a menos que o miolo da quadra (piso das quadras na altura da calçada) cubra o
   * terreno; aí o pátio sobe para ficar por cima dele (e a entrada ganha uma rampa).
   */
  #floorHeight(e) {
    const plates = this.map.plates, f = frameOf(e.site);
    let y = FLOOR_Y;
    if (!plates) return y;
    for (let u = -e.site.w / 2 + 1; u < e.site.w / 2; u += 3) for (let v = 1; v < e.site.d; v += 3) {
      const p = f.toWorld(u, v), it = plates.at(p.x, p.z);
      if (it && !it.abs) y = Math.max(y, it.h + 0.012);   // (os pisos dos lotes no relevo têm altura absoluta)
    }
    return y;
  }

  // ------------------------------------------------------------------ salões por proximidade
  update(t, camera) {
    if (t - this.clock < CHECK_EVERY) return;
    this.clock = t;
    const cx = camera.position.x, cz = camera.position.z;
    const near = [];
    for (const e of this.list) {
      const d = Math.hypot(e.site.x - cx, e.site.z - cz);
      e.distance = d;
      if (e.interior && d > INTERIOR_OUT) this.#dropInterior(e);
      else if (!e.interior && d < INTERIOR_IN) near.push(e);
    }
    near.sort((a, b) => a.distance - b.distance);
    for (const e of near) {
      if (this.list.filter(x => x.interior).length >= MAX_INTERIORS) {
        const far = this.list.filter(x => x.interior).sort((a, b) => b.distance - a.distance)[0];
        if (far.distance <= e.distance) break;
        this.#dropInterior(far);
      }
      this.#buildInterior(e);
    }
  }

  #buildInterior(e) {
    const { batch, seats } = buildInterior(e.rest, e.site, this.materials, e.signInside, this.style, e.floorY);
    const g = e.interior = new Group();
    g.name = 'Salão ' + e.rest.name;
    // na passada do carro: recebe a luz de teto do salão (RestaurantLife), como os personagens lá dentro
    batch.build(g, mat => ({ castShadow: false, receiveShadow: mat !== this.materials.lamp, layer: RENDER_LAYERS.VEHICLE }));
    e.root.add(g);
    // a cidade é estática (matrizes congeladas): calcula as do salão uma vez, já com a posição do terreno
    g.updateMatrixWorld(true);
    g.traverse(o => { o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; });
    e.seats = seats;
    e.fake.visible = false;
    this.onInterior?.(e, true);
  }

  #dropInterior(e) {
    this.onInterior?.(e, false);
    e.interior.removeFromParent();
    e.interior.traverse(o => o.geometry?.dispose());
    e.interior = null;
    e.seats = [];
    e.fake.visible = true;
  }

  /** Materiais que só aparecem quando o primeiro salão é montado: o jogo os prepara no carregamento (Game.prewarmShaders). */
  get interiorMaterials() {
    return [...INTERIOR_MATERIALS.map(k => this.materials[k]), this.list[0]?.signInside].filter(Boolean);
  }

  /** Quantos salões estão montados (teste de desempenho). */
  get interiors() { return this.list.filter(e => e.interior).length; }

  setNight(night) {
    this.lighting.setNight(night);
  }

  // ------------------------------------------------------------------ mapas
  /**
   * Ícones dos restaurantes no minimapa e no mapa do GPS: círculo na cor da marca com o logotipo (cinza: exclusivo de um
   * nível acima do seu), sempre do mesmo tamanho na tela, e o nome embaixo (labels). Cada ícone é desenhado uma vez num
   * canvas pequeno e só copiado a cada quadro. rot: giro do minimapa (o ícone fica sempre de pé).
   */
  drawIcons(g, P, size, { labels = false, rot = 0 } = {}) {
    if (this.customer) this.#drawCustomer(g, P, size, labels, rot);
    for (const e of this.list) {
      const c = this.mapPointOf(e);
      const p = P(c.x, c.z), x = p[0], y = p[1];
      if (this.highlight === e.rest.id) {
        const pulse = 0.75 + 0.1 * Math.sin(performance.now() / 220);
        g.strokeStyle = '#ff8a1f', g.lineWidth = Math.max(2, size * 0.14);
        g.beginPath(), g.arc(x, y, size * pulse, 0, Math.PI * 2), g.stroke();
      }
      const locked = e.rest.minLevel > this.level, icon = this.#icon(e, locked);
      g.save();
      g.translate(x, y);
      if (rot) g.rotate(-rot);
      g.drawImage(icon, -size / 2, -size / 2, size, size);
      if (labels) {
        g.font = '700 12px "Segoe UI", system-ui, sans-serif';
        g.textAlign = 'center', g.textBaseline = 'top';
        g.lineWidth = 3, g.strokeStyle = 'rgba(0,0,0,.7)', g.fillStyle = '#ffffff';
        g.strokeText(e.rest.name, 0, size / 2 + 2), g.fillText(e.rest.name, 0, size / 2 + 2);
        if (locked) {
          const t = `exclusivo · nível ${e.rest.minLevel}`;
          g.font = '600 10px "Segoe UI", system-ui, sans-serif', g.fillStyle = '#ffcf6a';
          g.strokeText(t, 0, size / 2 + 16), g.fillText(t, 0, size / 2 + 16);
        }
      }
      g.restore();
    }
  }

  /** Casa do cliente da entrega em andamento: alfinete verde com uma casinha (e o nome no mapa do GPS). */
  #drawCustomer(g, P, size, labels, rot) {
    const c = this.customer, p = P(c.x, c.z), x = p[0], y = p[1], r = size * 0.55;
    g.save();
    g.translate(x, y);
    if (rot) g.rotate(-rot);
    const pulse = 1.1 + 0.15 * Math.sin(performance.now() / 200);
    g.strokeStyle = 'rgba(56,217,107,.85)', g.lineWidth = 2.5;
    g.beginPath(), g.arc(0, 0, r * 1.5 * pulse, 0, Math.PI * 2), g.stroke();
    g.fillStyle = '#1f9d55', g.strokeStyle = '#ffffff', g.lineWidth = Math.max(1.5, r * 0.18);
    g.beginPath(), g.arc(0, 0, r, 0, Math.PI * 2), g.fill(), g.stroke();
    g.fillStyle = '#ffffff';
    g.beginPath(), g.moveTo(-r * 0.55, -r * 0.05), g.lineTo(0, -r * 0.55), g.lineTo(r * 0.55, -r * 0.05), g.closePath(), g.fill();
    g.fillRect(-r * 0.38, -r * 0.08, r * 0.76, r * 0.55);
    if (labels) {
      g.font = '700 12px "Segoe UI", system-ui, sans-serif', g.textAlign = 'center', g.textBaseline = 'top';
      g.lineWidth = 3, g.strokeStyle = 'rgba(0,0,0,.7)', g.fillStyle = '#7dffb0';
      g.strokeText('Cliente: ' + c.name, 0, r + 4), g.fillText('Cliente: ' + c.name, 0, r + 4);
    }
    g.restore();
  }

  /** Onde fica o ícone do restaurante (no meio do prédio). */
  mapPointOf(e) {
    if (!e.mapPoint) { const B = siteLayout(e.site).building; e.mapPoint = frameOf(e.site).toWorld((B.u0 + B.u1) / 2, e.site.d / 2); }
    return e.mapPoint;
  }

  #icon(e, locked) {
    const key = locked ? 'iconLocked' : 'icon';
    if (e[key]) return e[key];
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    drawMapIcon(c.getContext('2d'), e.rest, 32, 32, 27, locked);
    return e[key] = c;
  }

  dispose() {
    for (const e of this.list) {
      if (e.interior) this.#dropInterior(e);
      e.atlas?.dispose();
      e.sign?.dispose();
      e.signInside?.dispose();
      e.decal?.dispose();
    }
    for (const m of Object.values(this.materials || {})) { m.map?.dispose(); m.dispose?.(); }
  }
}
