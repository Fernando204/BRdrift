import { Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, DoubleSide } from 'three';
import { ColorBuf, PanelBuf } from '../maps/highway/DriftKit.js';
import { lerLuz, obraMaterial } from './Obra.js';
import { HANGAR, SHOP } from './AirportLayout.js';
import { buildBoards } from './AirportBoards.js';
import { buildHangar, buildLeaf, hangarColors, hangarLamps, hangarNightLamps, HANGAR_SALA, LEAF, leafX, OFFICE, D as HD, W as HW } from './HangarModel.js';
import { buildShop, PANEL, shopColors, shopLamps, shopNightLamps, SHOP_SALA, STATIONS, WALL } from './ShopModel.js';
import { DoorSound } from './DoorSound.js';

/**
 * Os prédios trabalhados do aeroporto: os hangares e a loja. Cada um tem a casca, sempre à vista, e o interior, montado só
 * quando alguém chega perto e jogado fora quando vai embora; o do hangar só é desenhado com a porta aberta.
 *
 * A luz de dentro não usa nenhuma lâmpada do jogo: vem gravada nos vértices (Obra.js) e aqui recebe a cor da hora.
 */
const LOAD = 230, DROP = 330, MINOR = 260, SHOW = 170;            // m: interior montado, descartado; miúdos da fachada; interior desenhado
const DOOR_TIME = 7.5;                                           // s para a porta correr toda
const light = { hangar: null, loja: null };
const _m = new Matrix4(), _c = new Color();
const DAY = new Color(0.94, 1.0, 1.06), DAWN = new Color(1.0, 0.62, 0.36), NIGHT = new Color(0.032, 0.042, 0.066);

/** Lê a luz pré-calculada (uma vez por sessão). Sem ela os prédios aparecem com uma luz lisa. */
export function loadAirportLight(assets) {
  return Promise.all(Object.keys(light).map(async k => {
    light[k] ||= await assets.loadArrayBuffer(`assets/maps/aeroporto/${k}.luz.bin`).then(lerLuz).catch(err => (console.warn('luz do aeroporto:', err), null));
  }));
}

export class AirportBuildings {
  constructor(airport) {
    this.airport = airport;
    const L = this.layout = airport.layout, S = L.site;
    this.group = new Group();
    this.boards = buildBoards(L);
    const map = this.boards.texture, flat = { map, transparent: true };
    this.M = {
      hangar: obraMaterial(HANGAR_SALA), loja: obraMaterial(SHOP_SALA),
      vidro: glass(),
      letreiro: new MeshStandardMaterial({ map, transparent: true, roughness: 0.5, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.05, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      cartaz: new MeshBasicMaterial({ ...flat, color: 0x9c9a94, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),       // recebe a luz da sala, que não muda
      painel: new MeshBasicMaterial({ map, color: 0xd8d5ce }),                       // caixas de luz
      fundo: new MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
      luz: new MeshBasicMaterial({ vertexColors: true }), noite: new MeshBasicMaterial({ color: 0x3a3d3f }),
    };
  }

  /** Em etapas (o Airport chama logo depois de criar). */
  *buildSteps() {
    const L = this.layout, S = L.site;
    this.hangars = [];
    for (const h of L.hangars) yield, this.hangars.push(this.#hangar(h, hangarColors(S)));
    yield;
    this.shop = this.#shop(shopColors(S));
    yield;
    this.places = [...this.hangars, this.shop];
    this.lightLevel = 1, this.tint = 0;
    this.setDaylight(1, 0);
  }

  // ------------------------------------------------------------------ montagem
  #place(u, v, kind, build, bright) {
    const root = new Group();
    root.position.set(u, 0, v);
    this.group.add(root);
    return { root, u, v, kind, build, bright, inner: null, minor: null, shell: null };
  }

  #mesh(buf, luz, material) {
    const m = new Mesh(buf.geometry(luz), material);
    m.receiveShadow = true;
    return m;
  }

  #hangar(h, C) {
    const p = this.#place(h.u, h.v, 'hangar', () => buildHangar(C)), [shell, minor] = p.build(), F = light.hangar, R = this.boards.rects;
    p.shell = this.#mesh(shell, F?.[0], this.M.hangar), p.minor = this.#mesh(minor, F?.[1], this.M.hangar);
    p.root.add(p.shell, p.minor);
    p.h = h;
    // porta: as dez folhas num desenho só
    const leaf = buildLeaf(C);
    p.leaves = new InstancedMesh(leaf.geometry(Uint8Array.from({ length: leaf.count * 4 }, (_, k) => [152, 0, 34, 88][k & 3])), this.M.hangar, LEAF.n * 2);
    p.leaves.receiveShadow = true, p.leaves.frustumCulled = false;
    p.open = 0, p.target = 0;
    this.#slide(p);
    p.root.add(p.leaves);
    // letreiros: fachada, fundo e aviso junto ao bolsão
    p.signs = new PanelBuf().panel(-HW + 9.6, 9.2, HD + 0.31, 13.2, 2.6, 0, R['fachada' + h.number]).panel(-15, 5.42, -HD - 0.04, 5.4, 1.07, Math.PI, R['fachada' + h.number]).mesh(this.M.letreiro);
    p.plates = new PanelBuf().panel(HANGAR.door / 2 + LEAF.w / 2 + 0.2, 2.1, HD + 1.74, 1.3, 0.87, 0, R.restrita).panel(-HANGAR.door / 2 - LEAF.w / 2 - 0.2, 2.1, HD + 1.74, 1.3, 0.87, 0, R.fumar)
      .panel(5.2, 2.72, -HD - 0.14, 1.5, 0.33, Math.PI, R.servico).panel(7.0, 1.75, -HD - 0.25, 0.9, 0.6, Math.PI, R.restrita).mesh(this.M.letreiro);
    p.lamps = lampMesh(hangarNightLamps(), this.M.noite);
    p.root.add(p.signs, p.plates, p.lamps);
    p.sound = new DoorSound();
    return p;
  }

  #hangarInner(p) {
    const R = this.boards.rects, n = p.h.number, z = -HD + 0.52, card = new PanelBuf();
    card.panel(-4.2, 4.35, -HD + 0.44, 3.1, 2.4, 0, R['parede' + n]);
    for (const x of [-22.4, -19.4, -12.6]) card.panel(x, 1.825, z, 2.56, 1.0, 0, R.ferramentas);
    card.panel(5.2, 2.72, z, 1.05, 0.35, 0, R.saida).panel(7.4, 1.75, z - 0.05, 0.95, 0.64, 0, R.epi).panel(1.4, 1.7, z - 0.05, 1.5, 0.84, 0, R.avisos).panel(-0.6, 1.7, z - 0.05, 0.95, 0.64, 0, R.helice).panel(-2.0, 1.7, z - 0.05, 0.95, 0.64, 0, R.fumar).panel(6.35, 1.42, z - 0.05, 0.5, 0.17, 0, R.extintor);
    card.panel(OFFICE.x0 + 4.9, 2.66, OFFICE.z1 + 0.07, 1.8, 0.39, 0, R.manutencao);
    for (const s of [-1, 1]) card.panel(s * (HW - 0.44), 1.75, 5.5, 0.9, 0.3, -s * Math.PI / 2, R.extintor);
    HANGAR.bays.forEach((x, i) => card.floor(x + 1.5, 0.062, 11.3, 1.3, 1.7, Math.PI, R['vaga' + (i + 1)]));
    const g = new ColorBuf().quad([OFFICE.x0 + 1.4, 1.03, OFFICE.z1], [OFFICE.x1, 1.03, OFFICE.z1], [OFFICE.x1, 2.44, OFFICE.z1], [OFFICE.x0 + 1.4, 2.44, OFFICE.z1], '#ffffff').mesh(this.M.vidro, { cast: false, receive: false });
    g.renderOrder = 4;
    return [card.mesh(this.M.cartaz), g, lampMesh(hangarLamps(), this.M.luz, '#fff6e6')];
  }

  #shop(C) {
    const L = this.layout, p = this.#place(L.shop.u, L.shop.v, 'loja', () => buildShop(C)), F = light.loja, R = this.boards.rects, w = SHOP.w / 2, d = SHOP.d / 2;
    p.shell = this.#mesh(p.build()[0], F?.[0], this.M.loja);
    p.signs = new PanelBuf().panel(0, 6.76, d + 2.62, 9, 1.17, 0, R.fachadaLoja).panel(0, 6.76, -d - 3.62, 9, 1.17, Math.PI, R.fachadaLoja).mesh(this.M.letreiro);
    const v = new ColorBuf(), pane = (x0, x1, y0, y1, z) => v.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], '#ffffff'), e = SHOP.door + 0.3;
    pane(-w + 0.2, w - 0.2, 0.1, 5.85, d - 0.12), pane(-w + 0.2, -e, 0.1, 5.85, -d + 0.12), pane(e, w - 0.2, 0.1, 5.85, -d + 0.12), pane(-e, e, 3.4, 5.85, -d + 0.12);
    for (const s of [-1, 1]) pane(s > 0 ? e + 0.35 : -e - 2.25, s > 0 ? e + 2.25 : -e - 0.35, 0.1, 2.95, -d + 0.32);
    p.glass = v.mesh(this.M.vidro, { cast: false, receive: false }), p.glass.renderOrder = 4;
    p.lamps = lampMesh(shopNightLamps(), this.M.noite);
    p.root.add(p.shell, p.signs, p.glass, p.lamps);
    return p;
  }

  #shopInner() {
    const R = this.boards.rects, lit = new PanelBuf(), card = new PanelBuf();
    STATIONS.forEach(([x, z, r], i) => {
      const at = (a, b) => [x + a * Math.cos(r) + b * Math.sin(r), z - a * Math.sin(r) + b * Math.cos(r)], [px, pz] = at(0, -0.115), [tx, tz] = at(1.35, 0.485);
      lit.panel(px, PANEL.y, pz, PANEL.w, PANEL.h, r, R['painel_' + ['sabia', 'carcara', 'albatroz'][i]]);
      lit.panel(tx, 1.106, tz, 0.6, 0.39, r, R.tablet, 1.087);
    });
    card.panel(0, 3.1, WALL.z - 0.125, 5.8, 1.61, Math.PI, R.marca);
    lit.panel(SHOP.w / 2 - 0.3, 2.75, -6.7, 6.2, 2.38, -Math.PI / 2, R.rotas);
    card.panel(0, 2.75, WALL.z + 0.245, 7.2, 2.0, 0, R.marca);
    card.panel(8.2, 1.7, SHOP.d / 2 - 0.23, 0.95, 0.64, Math.PI, R.restrita).panel(3.4, 3.25, -SHOP.d / 2 + 0.42, 0.95, 0.32, 0, R.saida);
    return [lit.mesh(this.M.painel), card.mesh(this.M.cartaz), lampMesh(shopLamps(), this.M.luz, '#fff1da', '#ffdca8')];
  }

  #enter(p) {
    const g = p.inner = new Group(), bufs = p.build(), k = bufs.length - 1;
    const room = this.#mesh(bufs[k], light[p.kind]?.[k], this.M[p.kind]);
    // primeiro só a profundidade: o que está escondido atrás de vigas, forro e móveis não chega a ser pintado
    for (const m of [p.shell, room]) { const z = new Mesh(m.geometry, this.M.fundo); z.renderOrder = -1, z.shared = m === p.shell, g.add(z); }
    g.add(room, ...(p.kind === 'hangar' ? this.#hangarInner(p) : this.#shopInner()));
    p.root.add(g);
    g.updateMatrixWorld(true);
  }

  #leave(p) {
    p.root.remove(p.inner);
    p.inner.traverse(o => { if (!o.shared) o.geometry?.dispose(); });
    p.inner = null;
  }

  // ------------------------------------------------------------------ porta
  #slide(p) {
    const e = p.open, gap = e * e * (3 - 2 * e) * HANGAR.door / 2;
    p.gap = gap;
    for (const s of [-1, 1]) for (let k = 0; k < LEAF.n; k++) p.leaves.setMatrixAt((s > 0 ? LEAF.n : 0) + k, _m.makeTranslation(s * leafX(k, gap), 0.05, LEAF.z + (LEAF.n - 1 - k) * LEAF.gap));
    p.leaves.instanceMatrix.needsUpdate = true;
  }

  door(id) { return this.hangars.find(p => p.h.id === id); }

  // ------------------------------------------------------------------ por quadro
  /** @param c câmera em (u, y, v) do aeroporto */
  update(dt, c, audio) {
    let built = false;
    for (const p of this.places) {
      const w = p.kind === 'hangar' ? HW : SHOP.w / 2, d = Math.hypot(Math.max(0, Math.abs(c.u - p.u) - w), Math.max(0, Math.abs(c.v - p.v) - HD), c.y);
      if (!p.inner && d < LOAD && !built) this.#enter(p), built = true;               // um por quadro
      else if (p.inner && d > DROP) this.#leave(p);
      if (p.kind === 'hangar') {
        if (p.open !== p.target) p.open += Math.sign(p.target - p.open) * Math.min(Math.abs(p.target - p.open), dt / DOOR_TIME), this.#slide(p);
        p.sound.update(audio, p.open !== p.target, p.open, d, p.target);
        if (p.inner) p.inner.visible = d < SHOW + 60 && (p.open > 0 || d < 1);
        p.minor.visible = p.plates.visible = p.lamps.visible = d < MINOR;
      } else {
        if (p.inner) p.inner.visible = d < SHOW;
        p.lamps.visible = d < MINOR;
      }
      const cast = d < 200;
      if (p.casting !== cast) { p.casting = cast, p.shell.castShadow = cast; if (p.leaves) p.leaves.castShadow = cast; }
    }
    // o céu que entra pela porta acompanha a que está mais aberta (só um hangar fica aberto por vez, o do dono)
    this.M.hangar.userData.u.uCaixa.value.w = Math.max(...this.hangars.map(p => p.gap / (HANGAR.door / 2)));
  }

  /** Hora do dia: light 0 (noite) a 1, tint o laranja do nascer e do pôr do sol. */
  setDaylight(day, tint) {
    if (day === this.lightLevel && tint === this.tint && this.ready) return;
    this.lightLevel = day, this.tint = tint, this.ready = true;
    const night = 1 - Math.min(1, day / 0.45);
    for (const [k, sky, general, accent, out] of [['hangar', 1.05, 1.55, 1.4, 1.5], ['loja', 1.5, 3.1, 1.2, 1.5]]) {
      const u = this.M[k].userData.u;
      u.uCeu.value.copy(NIGHT).lerp(DAY, day).lerp(_c.copy(DAWN).multiplyScalar(0.35 + 0.5 * day), tint * 0.55).multiplyScalar(sky);
      // de dia a vista está acostumada ao claro de fora; à noite as mesmas lâmpadas parecem um pouco menos fortes na tela
      const eye = 1 - 0.18 * night;
      k === 'hangar' ? u.uGeral.value.setRGB(1.0, 0.965, 0.9) : u.uGeral.value.setRGB(1.0, 0.9, 0.76);
      u.uGeral.value.multiplyScalar(general * eye);
      k === 'hangar' ? u.uDestaque.value.setRGB(1, 0.95, 0.86) : u.uDestaque.value.setRGB(1.0, 0.83, 0.62);
      u.uDestaque.value.multiplyScalar(accent * eye);
      u.uFora.value.setRGB(1.0, 0.86, 0.66).multiplyScalar(out * night);
      u.uPatio.value.setRGB(0.4, 0.4, 0.4).multiplyScalar(night);                    // os refletores do pátio (AirportKit.js usa o mesmo)
      u.uTrans.value.copy(u.uCeu.value).multiplyScalar(0.3).add(_c.setRGB(0.62, 0.56, 0.46).multiplyScalar(night * 0.7));
    }
    this.M.letreiro.emissiveIntensity = 0.04 + 0.86 * night;
    this.M.noite.color.setRGB(0.05, 0.05, 0.05).lerp(_c.setRGB(1, 0.9, 0.72), night);
  }

  dispose() {
    for (const p of this.hangars) p.sound.dispose(), p.leaves.dispose();
    this.boards.texture.dispose();
    for (const m of Object.values(this.M)) m.dispose();
  }
}

/** Vidro: quase invisível de frente, espelhado de raspão. */
function glass() {
  const m = new MeshStandardMaterial({ color: 0x8fa5a8, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 1, depthWrite: false, side: DoubleSide, envMapIntensity: 1 });
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `float raso = 1.0 - abs(dot(normal, normalize(vViewPosition)));
diffuseColor.a = 0.09 + 0.6 * raso * raso * raso * raso;
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'vidro-aeroporto';
  return m;
}

/** Retângulos acesos virados para baixo (ou para cima). */
function lampMesh(list, material, color = '#ffffff', warm = color) {
  const b = new ColorBuf();
  for (const [x, y, z, hx, hz, up, accent] of list) { const c = accent ? warm : color; if (hx === hz && !up) { for (let k = 0; k < 14; k++) { const a = k / 7 * Math.PI, e = (k + 1) / 7 * Math.PI; b.tri([x, y, z], [x + Math.sin(e) * hx, y, z + Math.cos(e) * hx], [x + Math.sin(a) * hx, y, z + Math.cos(a) * hx], c); } } else up ? b.quad([x - hx, y, z + hz], [x + hx, y, z + hz], [x + hx, y, z - hz], [x - hx, y, z - hz], c) : b.quad([x - hx, y, z - hz], [x + hx, y, z - hz], [x + hx, y, z + hz], [x - hx, y, z + hz], c); }
  return b.mesh(material, { cast: false, receive: false });
}
