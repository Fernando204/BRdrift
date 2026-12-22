import {
  Mesh, Group, BoxGeometry, PlaneGeometry, CylinderGeometry, MeshStandardMaterial, MeshBasicMaterial, Matrix4, Quaternion, Vector3, Euler,
  DoubleSide,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createCanvasTexture, noiseFill } from '../environment/textures.js';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { HUB, CITY_NAMES, FREIGHT_SITES, siteFrame } from './FreightSites.js';
import { CargoMeshes } from './CargoModels.js';
import { siteRect } from '../environment/maps/terrain/sites.js';

const LOT_Y = 0.04;
const GREEN = '#1f9d55', ORANGE = '#e8821f';

/**
 * Centro logístico de uma cidade (um "extra" do CityMap, como a peixaria): terreno de concreto junto à calçada, galpão
 * com a placa do centro, cercas, postes de luz, pilhas de mercadoria e uma ponte rolante sobre a vaga do caminhão.
 *
 *  - kind 'carga':    galpão fechado com 4 docas, pilhas de toras e de vigas, placa verde (CENTRO DE CARGA);
 *  - kind 'descarga': galpão de recebimento aberto (telhado sobre colunas), paletes e pilhas já recebidas, placa laranja.
 *
 * Os dois têm a faixa de estacionamento pintada (HUB.zone): é lá que o caminhão com a carreta precisa parar. A ponte rolante
 * (a parte que se mexe) é movida pelo FreightSystem durante o carregamento e o descarregamento.
 */
export class LogisticsHub {
  constructor(map, city, kind) {
    this.map = map;
    this.city = city;
    this.kind = kind;
    this.site = FREIGHT_SITES[city][kind];
    this.id = `${city}-${kind}`;
    this.f = siteFrame(this.site);
    this.x = this.site.x, this.z = this.site.z, this.a = this.site.a;
    this.crane = null;
    this.piles = [];
  }

  // ------------------------------------------------------------------ geometria do terreno
  toWorld(u, v) { return this.f.toWorld(u, v); }
  toLocal(x, z) { return this.f.toLocal(x, z); }
  /** Rumo do jogo de um carro parado paralelo à doca, virado para +u (ou -u com `dir = -1`). */
  heading(dir = 1) { return this.f.heading(dir, 0); }

  inLot(x, z, margin = 0) {
    if (Math.abs(x - this.x) > 50 || Math.abs(z - this.z) > 50) return false;
    const p = this.toLocal(x, z), L = HUB.lot;
    return p.u > L.u0 - margin && p.u < L.u1 + margin && p.v > L.v0 - margin && p.v < L.v1 + margin;
  }

  center() { return this.toWorld(0, (HUB.zone.v0 + HUB.zone.v1) / 2); }

  /** O conjunto (cavalo + carreta) está parado dentro da vaga, paralelo à doca? Retorna null (sim) ou o motivo. */
  zoneProblem(front, rear, heading, speed) {
    const Z = HUB.zone, a = this.toLocal(front.x, front.z), b = this.toLocal(rear.x, rear.z);
    for (const p of [a, b]) if (p.u < Z.u0 || p.u > Z.u1 || p.v < Z.v0 || p.v > Z.v1) return 'Estacione o caminhão inteiro, com a carreta, na vaga pintada';
    const d = Math.abs(Math.atan2(Math.sin(heading - this.heading(1)), Math.cos(heading - this.heading(1))));
    if (Math.min(d, Math.PI - d) > HUB.maxHeading) return 'Fique paralelo à doca';
    if (speed > HUB.maxSpeed) return 'Pare o caminhão';
    return null;
  }

  // ------------------------------------------------------------------ ganchos do CityMap
  blocks(x, z, r) {
    return this.inLot(x, z, r + 2);
  }

  surface(x, z, out) {
    if (!out.onRoad && this.inLot(x, z)) out.onRoad = true, out.height = Math.max(out.height, LOT_Y);
  }

  driveways() {
    return HUB.driveways.map(u => { const p = this.toWorld(u, -1.4); return [p.x, p.z, 9, 0, 100]; });
  }

  /** Relevo: o pátio fica plano na cota do meio-fio em frente (meio da frente; TerrainField.addSite). */
  terrainSites() {
    return [siteRect(this.kind === 'carga' ? 'centro de carga' : 'centro de descarga', (u, v) => this.toWorld(u, v), HUB.lot, this.toWorld(0, -1.4))];
  }

  build() {
    // relevo: as peças do pátio vão para a cota do sítio (no mapa plano, 0); as que o #build põe direto no mapa
    // entram num grupo nessa altura
    this.siteY = this.map.siteY?.(this.x, this.z) ?? 0;
    this.#build();
    const rect = (u, v, hu, hv) => this.map.addObstacle(this.f.rect(u, v, hu, hv));
    const circle = (u, v, r) => { const p = this.toWorld(u, v); this.map.addCircle([p.x, p.z, r]); };
    const B = HUB.building, L = HUB.lot;
    if (this.kind === 'carga') rect((B.u0 + B.u1) / 2, (B.v0 + B.v1) / 2, (B.u1 - B.u0) / 2, (B.v1 - B.v0) / 2);
    else for (const u of [-24.5, -16, -8, -0.5]) for (const v of [28.5, 34.5]) circle(u, v, 0.35);   // colunas do galpão aberto
    rect(0, L.v1 + 0.15, (L.u1 - L.u0) / 2, 0.2);                                                // cerca do fundo
    rect(L.u0 - 0.15, (L.v0 + L.v1) / 2 + 1.5, 0.2, (L.v1 - L.v0) / 2 - 1.5);                    // cercas das laterais
    rect(L.u1 + 0.15, (L.v0 + L.v1) / 2 + 1.5, 0.2, (L.v1 - L.v0) / 2 - 1.5);
    for (const u of [-HUB.crane.u1, HUB.crane.u1]) for (const v of [HUB.crane.v - 6, HUB.crane.v + 6]) circle(u, v, 0.45);   // pés do pórtico
    for (const pile of this.#pileSpots()) rect(pile.u, pile.v, 1.4, 5.2);
    for (const u of [-18, 18]) circle(u, 2.2, 0.2);                                               // postes de luz na frente
  }

  /** Peça do pátio posta direto no mapa: sobe para a cota do sítio (relevo). */
  #lift(o) {
    o.position.y += this.siteY || 0;
    return o;
  }

  /** Pilhas de mercadoria à vista (lado do galpão): fixas, só decoração. */
  #pileSpots() {
    return this.kind === 'carga'
      ? [{ u: 9.5, v: 30.9, variant: 'toras', count: 28 }, { u: 13.5, v: 30.9, variant: 'toras', count: 20 }, { u: 18, v: 30.9, variant: 'vigas', count: 28 }, { u: 22.5, v: 30.9, variant: 'barras', count: 24 }]
      : [{ u: 10, v: 30.9, variant: 'serrada', count: 12 }, { u: 14.5, v: 30.9, variant: 'vigas', count: 10 }, { u: 19, v: 30.9, variant: 'toras', count: 14 }];
  }

  setNight(night) {
    const m = this.materials;
    if (!m) return;
    m.sign.emissiveIntensity = night ? 0.85 : 0.05;
    m.lamp.emissiveIntensity = night ? 1.8 : 0.1;
  }

  unfreeze() {
    this.crane?.root.traverse(o => { o.matrixAutoUpdate = o.matrixWorldAutoUpdate = true; });
  }

  // ------------------------------------------------------------------ ícone no mapa
  drawMapTop(g, P, k) {
    const c = this.toWorld(0, 18), [x, y] = P(c.x, c.z), r = Math.max(6, 8 * k * 4), up = this.kind === 'carga';
    if (this.isTarget) {                                    // destino do frete: anel branco pulsando
      const pulse = 1.35 + 0.12 * Math.sin(performance.now() / 220);
      g.strokeStyle = 'rgba(255,255,255,.9)', g.lineWidth = Math.max(2, r * 0.18);
      g.beginPath(), g.arc(x, y, r * pulse, 0, Math.PI * 2), g.stroke();
    }
    g.fillStyle = up ? GREEN : ORANGE, g.strokeStyle = '#fff', g.lineWidth = Math.max(1.5, r * 0.16);
    g.beginPath(), g.roundRect(x - r, y - r, r * 2, r * 2, r * 0.3), g.fill(), g.stroke();
    // caminhão de lado com seta (para cima: carregar; para baixo: descarregar)
    g.fillStyle = '#fff';
    g.fillRect(x - r * 0.62, y - r * 0.1, r * 0.78, r * 0.42);
    g.fillRect(x + r * 0.2, y + r * 0.06, r * 0.4, r * 0.26);
    g.beginPath(), g.arc(x - r * 0.3, y + r * 0.38, r * 0.1, 0, 6.3), g.arc(x + r * 0.38, y + r * 0.38, r * 0.1, 0, 6.3), g.fill();
    g.beginPath();
    if (up) g.moveTo(x - r * 0.15, y - r * 0.62), g.lineTo(x - r * 0.45, y - r * 0.25), g.lineTo(x + r * 0.15, y - r * 0.25);
    else g.moveTo(x - r * 0.15, y - r * 0.25), g.lineTo(x - r * 0.45, y - r * 0.62), g.lineTo(x + r * 0.15, y - r * 0.62);
    g.closePath(), g.fill();
  }

  // ------------------------------------------------------------------ construção
  #build() {
    const up = this.kind === 'carga', accent = up ? GREEN : ORANGE;
    const std = (color, extra) => new MeshStandardMaterial(Object.assign({ color, roughness: 0.8 }, extra || {}));
    const slabTex = createCanvasTexture(256, 256, (g, w, h) => {
      noiseFill(g, w, h, '#a7a59f', 900, 0.1);
      g.strokeStyle = 'rgba(40,40,40,.35)', g.lineWidth = 2;
      g.strokeRect(1, 1, w - 2, h - 2);                      // juntas de dilatação
    }, 14, 9);
    const Z = HUB.zone, zw = Z.u1 - Z.u0, zd = Z.v1 - Z.v0;
    const paint = createCanvasTexture(1024, 256, (g, w, h) => {   // vaga pintada: contorno amarelo, setas e o nome
      g.clearRect(0, 0, w, h);
      g.strokeStyle = '#f2c230', g.lineWidth = 10, g.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = 'rgba(242,194,48,.9)', g.font = 'bold 74px system-ui,sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
      g.fillText(up ? 'CARGA' : 'DESCARGA', w / 2, h / 2);
      g.strokeStyle = 'rgba(242,194,48,.9)', g.lineWidth = 12, g.lineJoin = 'round';
      for (const x of [130, w - 130]) {
        g.beginPath(), g.moveTo(x - 40, h / 2 + 30), g.lineTo(x, h / 2 - 30), g.lineTo(x + 40, h / 2 + 30), g.stroke();
      }
    });
    const wallTex = createCanvasTexture(128, 128, (g, w, h) => {   // chapa trapezoidal
      g.fillStyle = up ? '#cfd3d6' : '#d8d2c5', g.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 8) g.fillStyle = 'rgba(0,0,0,.10)', g.fillRect(x, 0, 3, h);
    }, 8, 2);
    const sign = createCanvasTexture(1024, 160, (g, w, h) => {
      g.fillStyle = accent, g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff', g.textAlign = 'center', g.textBaseline = 'middle';
      g.font = 'bold 76px system-ui,sans-serif';
      g.fillText(up ? 'CENTRO DE CARGA' : 'CENTRO DE DESCARGA', w / 2, 62);
      g.font = '600 42px system-ui,sans-serif';
      g.fillText(CITY_NAMES[this.city].toUpperCase() + ' · MADEIRA E FERRO', w / 2, 122);
    });
    const fence = createCanvasTexture(64, 64, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.strokeStyle = 'rgba(180,185,190,.9)', g.lineWidth = 2;
      for (let i = -h; i < w + h; i += 16) { g.beginPath(), g.moveTo(i, 0), g.lineTo(i + h, h), g.stroke(); g.beginPath(), g.moveTo(i + h, 0), g.lineTo(i, h), g.stroke(); }
    }, 14, 1);
    const m = this.materials = {
      slab: std(0xffffff, { map: slabTex, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      paint: new MeshBasicMaterial({ map: paint, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      wall: std(0xffffff, { map: wallTex, roughness: 0.7, metalness: 0.2 }),
      roof: std(up ? 0x4a5058 : 0x8d3f1d, { roughness: 0.8, metalness: 0.2 }),
      accent: std(accent, { roughness: 0.6 }),
      sign: std(0xffffff, { map: sign, emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: 0.05 }),
      dark: std(0x23272d, { roughness: 0.6 }),
      door: std(0x39424d, { roughness: 0.5, metalness: 0.3 }),
      yellow: std(0xe0b224, { roughness: 0.6 }),
      concrete: std(0x8d8b85, { roughness: 0.95 }),
      fence: new MeshBasicMaterial({ map: fence, transparent: true, side: DoubleSide, forceSinglePass: true, alphaTest: 0.3 }),
      lamp: std(0xffffff, { emissive: 0xfff1cf, emissiveIntensity: 0.1, roughness: 0.4 }),
      pallet: std(0x9a7a4e, { roughness: 0.95 }),
      crate: std(up ? 0x3d6e9c : 0xb86a2a, { roughness: 0.7 }),
    };
    const parts = Object.fromEntries(Object.keys(m).map(k => [k, []]));
    const world = new Matrix4().compose(new Vector3(this.x, 0, this.z), new Quaternion().setFromEuler(new Euler(0, -this.a, 0)), new Vector3(1, 1, 1));
    const tmp = new Matrix4(), q = new Quaternion(), e = new Euler(), pos = new Vector3(), one = new Vector3(1, 1, 1);
    const add = (kind, geo, u, y, v, rx = 0, ry = 0, rz = 0) => {
      tmp.compose(pos.set(u, y, v), q.setFromEuler(e.set(rx, ry, rz)), one);
      parts[kind].push(geo.applyMatrix4(tmp).applyMatrix4(world));
    };
    const box = (w, h, d) => new BoxGeometry(w, h, d), plane = (w, h) => new PlaneGeometry(w, h), L = HUB.lot, B = HUB.building;
    add('slab', plane(L.u1 - L.u0, L.v1 - L.v0), 0, LOT_Y, (L.v0 + L.v1) / 2, -Math.PI / 2);
    add('paint', plane(zw, zd), (Z.u0 + Z.u1) / 2, LOT_Y + 0.01, (Z.v0 + Z.v1) / 2, -Math.PI / 2);
    // galpão
    const bw = B.u1 - B.u0, bd = B.v1 - B.v0, cu = (B.u0 + B.u1) / 2, cv = (B.v0 + B.v1) / 2;
    if (up) {
      add('wall', box(bw, B.h, bd), cu, B.h / 2 + LOT_Y, cv);
      add('roof', box(bw + 0.6, 0.35, bd + 0.8), cu, B.h + 0.2, cv);
      add('accent', box(bw, 0.5, 0.08), cu, 1.2, B.v0 - 0.05);
      for (let i = 0; i < 4; i++) {                        // 4 docas com portão de enrolar e moldura amarela
        const u = B.u0 + 4.5 + i * 7;
        add('door', box(4.2, 4.6, 0.1), u, 2.3, B.v0 - 0.06);
        add('yellow', box(4.6, 0.25, 0.14), u, 4.72, B.v0 - 0.08);
        for (const s of [-1, 1]) add('yellow', box(0.2, 4.7, 0.14), u + s * 2.3, 2.35, B.v0 - 0.08);
        add('dark', box(3.8, 0.9, 0.8), u, 0.55, B.v0 - 0.5);   // para-choque da doca
      }
    } else {                                                // galpão aberto: telhado, colunas e fundo
      add('roof', box(bw + 0.8, 0.35, bd + 1.2), cu, 6.6, cv - 0.4);
      add('wall', box(bw, 6.4, 0.2), cu, 3.2, B.v1);
      for (const u of [-24.5, -16, -8, -0.5]) for (const v of [28.5, 34.5]) add('accent', box(0.5, 6.4, 0.5), u, 3.2, v);
      for (let i = 0; i < 12; i++) add('pallet', box(1.2, 0.15, 1.0), B.u0 + 2 + (i % 6) * 4, 0.12, 31.5 + Math.floor(i / 6) * 2.6);
      for (let i = 0; i < 10; i++) add('crate', box(1.1, 1.0, 1.0), B.u0 + 2 + (i % 5) * 4.6, 0.75 + (i > 4 ? 1.05 : 0), 31.5 + (i % 3 === 0 ? 0.1 : 0) );
    }
    add('sign', plane(14, 2.2), cu, up ? B.h - 1.4 : 5.2, B.v0 - (up ? 0.15 : 0.6), 0, Math.PI);
    // cerca (fundo e laterais; a frente é a rua) com mourões
    const fenceH = 2.2;
    add('fence', plane(L.u1 - L.u0, fenceH), 0, fenceH / 2, L.v1 + 0.15);
    for (const s of [-1, 1]) add('fence', plane(L.v1 - L.v0 - 3, fenceH), s * (L.u1 + 0.15), fenceH / 2, (L.v0 + L.v1) / 2 + 1.5, 0, Math.PI / 2);
    for (let u = L.u0; u <= L.u1; u += 8) add('dark', box(0.12, fenceH + 0.1, 0.12), u, fenceH / 2, L.v1 + 0.15);
    for (const s of [-1, 1]) for (let v = 3; v <= L.v1; v += 8) add('dark', box(0.12, fenceH + 0.1, 0.12), s * (L.u1 + 0.15), fenceH / 2, v);
    // postes de luz
    for (const [u, v] of [[-18, 2.2], [18, 2.2], [-26.5, 20], [26.5, 20], [0, 33.5]]) {
      add('dark', new CylinderGeometry(0.1, 0.13, 8, 8), u, 4, v);
      add('lamp', box(0.9, 0.12, 0.45), u, 8.1, v);
    }
    // base e pés do pórtico da ponte rolante
    const C = HUB.crane;
    for (const u of [-C.u1, C.u1]) for (const dv of [-6, 6]) {
      add('concrete', box(1.2, 0.3, 1.2), u, 0.15 + LOT_Y, C.v + dv);
      add('yellow', box(0.5, C.h, 0.5), u, C.h / 2, C.v + dv);
    }
    for (const dv of [-6, 6]) add('yellow', box(C.u1 * 2 + 0.6, 0.55, 0.45), 0, C.h + 0.1, C.v + dv);   // trilhos (vigas de rolamento)
    for (const [kind, list] of Object.entries(parts)) {
      if (!list.length) continue;
      const mesh = new Mesh(mergeGeometries(list, false), m[kind]);
      list.forEach(g => g.dispose());
      mesh.castShadow = !['slab', 'paint', 'lamp', 'fence'].includes(kind);
      mesh.receiveShadow = kind !== 'paint' && kind !== 'fence';
      mesh.renderOrder = kind === 'paint' ? 2 : 0;
      this.map.group.add(this.#lift(mesh));
    }
    this.#buildPiles();
    this.#buildCrane();
  }

  #buildPiles() {
    const deck = { y: 0.12, z0: 0, z1: -10.22, half: 1.12 };
    this.pileGroup = new Group();
    this.#pileSpots().forEach((p, i) => {
      const cargo = new CargoMeshes(p.variant, deck, 40 + i + this.city.length);
      cargo.setCount(p.count);
      const wp = this.toWorld(p.u, p.v + 5.1);
      cargo.group.position.set(wp.x, LOT_Y, wp.z);
      cargo.group.rotation.y = -this.a;
      cargo.group.traverse(o => { o.layers.set(RENDER_LAYERS.WORLD); });
      this.map.group.add(this.#lift(cargo.group));
      this.piles.push(cargo);
    });
  }

  /**
   * Ponte rolante: a ponte (viga que corre pelos trilhos, em u), o carrinho com o gancho no meio dela. Em repouso fica
   * no fim do trilho, fora da vaga. `move(u, hookY)` leva o gancho até o ponto (u) e à altura (y) pedidos.
   */
  #buildCrane() {
    const C = HUB.crane, root = new Group(), mat = this.materials;
    root.position.set(this.x, 0, this.z);
    root.rotation.y = -this.a;
    const bridge = new Group();
    bridge.add(new Mesh(new BoxGeometry(0.7, 0.6, 12.6), mat.yellow));
    bridge.children[0].position.set(0, C.h + 0.75, C.v);
    const trolley = new Group(), hook = new Group();
    const tb = new Mesh(new BoxGeometry(1.1, 0.45, 1.3), mat.dark);
    trolley.add(tb);
    const cable = new Mesh(new CylinderGeometry(0.03, 0.03, 1, 6), mat.dark);
    const block = new Mesh(new BoxGeometry(0.5, 0.5, 0.5), mat.dark);
    const hookBar = new Mesh(new BoxGeometry(1.6, 0.08, 0.08), mat.yellow);
    hook.add(block, hookBar);
    trolley.position.set(0, C.h + 0.2, C.v);
    bridge.add(trolley, cable, hook);
    root.add(bridge);
    for (const o of [bridge, trolley, hook, cable, block, hookBar, tb]) o.castShadow = true;
    this.map.group.add(this.#lift(root));
    this.crane = { root, bridge, trolley, hook, cable, u: C.u1 - 2, v: C.v, hookY: C.h - 1.5, rest: C.u1 - 2 };
    this.#poseCrane();
  }

  #poseCrane() {
    const k = this.crane, C = HUB.crane;
    k.bridge.position.x = k.u;
    k.trolley.position.z = C.v + (k.v - C.v);
    k.hook.position.set(0, k.hookY, k.v);
    const top = C.h + 0.2, len = Math.max(0.2, top - k.hookY);
    k.cable.scale.y = len;
    k.cable.position.set(0, top - len / 2, k.v);
  }

  /** Gancho em (u, v) do terreno, à altura y. Chamado a cada quadro durante uma operação. */
  moveCrane(u, v, y) {
    const k = this.crane;
    if (!k) return;
    k.u = u, k.v = v, k.hookY = y;
    this.#poseCrane();
  }

  restCrane() {
    const k = this.crane;
    if (k) this.moveCrane(k.rest, HUB.crane.v, HUB.crane.h - 1.5);
  }

  dispose() {
    for (const p of this.piles) p.dispose();
  }
}
