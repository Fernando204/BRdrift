import {
  AmbientLight, BoxGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry,
  AdditiveBlending, DoubleSide, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, PointLight, Scene, SpotLight, SRGBColorSpace,
} from 'three';
import { VEHICLES } from '../vehicles/vehicles.config.js';
import { seededRandom } from '../utils/MathUtils.js';

/**
 * Terreno da boate na Rua Sorocaba. O referencial local tem origem na borda do terreno voltada para a rua
 * (0,6 m depois da calçada da rua); +z local aponta para a rua, -z para o fundo do terreno.
 * Estacionamento: z de -12 a 0. Prédio: z de -36 a -12.
 */
export const CLUB_LAYOUT = Object.freeze({
  x: 233.6,
  z: -991.0,
  rotation: 0.509,
  buildingLocalZ: -24,
  doorLocalZ: -11.8,
  lot: Object.freeze({ u0: -17, u1: 17, v0: -12, v1: 0 }),
  footprint: Object.freeze({ u0: -17, u1: 17, v0: -37, v1: 0.6 }),
});
export const CLUB_LOT_Y = 0.03;   // piso do estacionamento (igual ao dos postos)

export function clubWorldPoint(localX, localZ) {
  const c = Math.cos(CLUB_LAYOUT.rotation), s = Math.sin(CLUB_LAYOUT.rotation);
  return {
    x: CLUB_LAYOUT.x + localX * c + localZ * s,
    z: CLUB_LAYOUT.z - localX * s + localZ * c,
  };
}

export function clubToLocal(x, z) {
  const c = Math.cos(CLUB_LAYOUT.rotation), s = Math.sin(CLUB_LAYOUT.rotation);
  const dx = x - CLUB_LAYOUT.x, dz = z - CLUB_LAYOUT.z;
  return { u: dx * c - dz * s, v: dx * s + dz * c };
}

/** Rumo (como o do carro/jogador) de quem olha para o fundo do terreno, ou seja, para o prédio. */
export const CLUB_HEADING_TO_BUILDING = Math.atan2(-Math.sin(CLUB_LAYOUT.rotation), -Math.cos(CLUB_LAYOUT.rotation));

function inRect(r, u, v, m) {
  return u > r.u0 - m && u < r.u1 + m && v > r.v0 - m && v < r.v1 + m;
}

/** Ponto (com margem) sobre o piso do estacionamento. */
export function clubLotAt(x, z, margin = 0) {
  const { u, v } = clubToLocal(x, z);
  return inRect(CLUB_LAYOUT.lot, u, v, margin);
}

/** Terreno inteiro (prédio + estacionamento) com margem: casas e árvores genéricas não podem ficar aqui. */
export function clubBlocks(x, z, margin = 0) {
  const { u, v } = clubToLocal(x, z);
  return inRect(CLUB_LAYOUT.footprint, u, v, margin);
}

const EXTERIOR_DOOR = { ...clubWorldPoint(0, CLUB_LAYOUT.doorLocalZ + 1.5) };
const INTERIOR_SPAWN = { x: 0, z: -11.2, h: 0 };   // de frente para o salão (+z)

/**
 * Boate do Guto: exterior, estacionamento, interior independente e transicao de entrada/saida.
 * O modelo usa geometria procedural para manter o carregamento e a memoria sob controle.
 */
export class ClubManager {
  constructor(scene, assets, environment) {
    this.externalScene = scene;
    this.assets = assets;
    this.environment = environment;
    this.active = false;
    this.visible = false;
    this.night = environment.night;
    this.savedExterior = null;
    this.exterior = new Group();
    this.exterior.name = 'Boate do Guto';
    this.exteriorLights = [];
    this.signMaterials = [];
    this.parked = new Group();
    this.exterior.add(this.parked);
    this.registeredMaps = new WeakSet();
    this.sessionSeed = (Date.now() ^ 0x4755544f) >>> 0;
    this.rand = seededRandom(this.sessionSeed);
    this.scene = this.#buildInterior();
    this.interiorLights = [];
    this.scene.traverse(object => { if (object.isPointLight) this.interiorLights.push(object); });
    this.#buildExterior();
    this.externalScene.add(this.exterior);
    this.exterior.visible = false;
    this.#planParkedVehicles();
    this.#loadParkedVehicles();
  }

  setMap(mapId, map) {
    this.visible = mapId === 'salto';
    this.exterior.visible = this.visible && !this.active;
    // carros estacionados são sólidos: registra como obstáculos do mapa (uma vez por instância do mapa)
    if (this.visible && map?.addObstacle && !this.registeredMaps.has(map)) {
      this.registeredMaps.add(map);
      const c = Math.cos(CLUB_LAYOUT.rotation), s = Math.sin(CLUB_LAYOUT.rotation);
      for (const car of this.parkedPlan) {
        const p = clubWorldPoint(car.x, car.z);
        map.addObstacle([p.x, p.z, c, -s, car.half[0], car.half[1]]);
      }
    }
  }

  setNight(night) {
    this.night = night;
    for (const glow of this.exteriorLights) glow.visible = night;   // brilhos no chão (sem luzes reais: não pesam na cidade)
    for (const material of this.signMaterials) {
      material.emissiveIntensity = night ? 4 : 0.05;
      material.color.set(night ? 0xff3b91 : 0x4a162d);
    }
  }

  update(dt, player) {
    if (!this.visible) return;
    if (this.active) {
      this.nearDoor = Math.abs(player.body.x) <= 3.2 && player.body.z < -11.8 && player.body.z > -13.1;
      this.#animateInterior();
      return;
    }
    const dx = player.body.x - EXTERIOR_DOOR.x;
    const dz = player.body.z - EXTERIOR_DOOR.z;
    this.nearDoor = Math.hypot(dx, dz) <= 3.2;
  }

  enter() {
    if (!this.visible || this.active) return false;
    this.savedExterior = {
      x: this.owner.player.body.x,
      z: this.owner.player.body.z,
      h: this.owner.player.body.h,
      y: this.owner.player.body.y,
    };
    this.active = true;
    this.exterior.visible = false;
    Object.assign(this.owner.player.body, INTERIOR_SPAWN, {
      vx: 0, vz: 0, vy: 0, y: 0, grounded: true, speed: 0,
    });
    this.owner.player.firstPerson.reset(INTERIOR_SPAWN.h);
    this.owner.player.character.detach();
    this.owner.player.character.standIn(this.owner.player.scene, INTERIOR_SPAWN.x, INTERIOR_SPAWN.z, INTERIOR_SPAWN.h, 0);
    this.owner.player.firstPerson.setEnabled(true);
    return true;
  }

  exit() {
    if (!this.active || !this.savedExterior) return false;
    this.active = false;
    this.exterior.visible = this.visible;
    Object.assign(this.owner.player.body, this.savedExterior, { vx: 0, vz: 0, vy: 0, grounded: true, speed: 0 });
    this.owner.player.firstPerson.reset(this.savedExterior.h);
    this.owner.player.character.detach();
    this.owner.player.character.standIn(this.owner.player.scene, this.savedExterior.x, this.savedExterior.z, this.savedExterior.h, this.savedExterior.y);
    this.owner.player.firstPerson.setEnabled(true);
    this.savedExterior = null;
    return true;
  }

  bind(game) {
    this.owner = game;
  }

  availableAction() {
    if (!this.visible) return null;
    return this.nearDoor ? [this.active ? 'club-sair' : 'club-entrar', this.active ? 'SAIR' : 'ENTRAR', this.owner?.input.label('acao')] : null;
  }

  get collisionMap() {
    if (!this.active) return null;
    return CLUB_INTERIOR_MAP;
  }

  #box(parent, size, position, material, cast = false) {
    const mesh = new Mesh(new BoxGeometry(size[0], size[1], size[2]), material);
    mesh.position.set(position[0], position[1], position[2]);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  #buildExterior() {
    this.exterior.position.set(CLUB_LAYOUT.x, 0, CLUB_LAYOUT.z);
    this.exterior.rotation.y = CLUB_LAYOUT.rotation;

    const building = new Mesh(
      new BoxGeometry(32, 8.5, 24),
      new MeshStandardMaterial({ color: 0x17151d, roughness: 0.34, metalness: 0.58 }),
    );
    building.position.set(0, 4.25, CLUB_LAYOUT.buildingLocalZ);
    building.receiveShadow = true;
    building.castShadow = true;
    this.exterior.add(building);

    const band = new Mesh(
      new BoxGeometry(32.4, 0.18, 24.4),
      new MeshStandardMaterial({ color: 0x9c1748, emissive: 0xff174f, emissiveIntensity: 0.1, roughness: 0.25 }),
    );
    band.position.set(0, 7.3, CLUB_LAYOUT.buildingLocalZ);
    this.exterior.add(band);
    this.signMaterials.push(band.material);

    // Paredes laterais, entrada dupla e toldo.
    this.#box(this.exterior, [10.5, 3.2, 0.25], [0, 3.2, -12.05],
      new MeshStandardMaterial({ color: 0x08090d, roughness: 0.2, metalness: 0.7 }));
    this.#box(this.exterior, [6.4, 0.35, 5.6], [0, 7.1, -9.8],
      new MeshStandardMaterial({ color: 0x25152b, roughness: 0.25, metalness: 0.5 }));
    this.#box(this.exterior, [4.2, 4.4, 0.18], [-1.15, 2.2, -11.82],
      new MeshStandardMaterial({ color: 0x07080c, metalness: 0.35, roughness: 0.12 }));
    this.#box(this.exterior, [4.2, 4.4, 0.18], [1.15, 2.2, -11.82],
      new MeshStandardMaterial({ color: 0x07080c, metalness: 0.35, roughness: 0.12 }));

    const sign = this.#textMesh('GUTO', 2048, 512, '#ff4fa3', '#160711', 82);
    sign.position.set(0, 6.15, -11.72);
    sign.scale.set(7.2, 1.8, 1);
    this.exterior.add(sign);
    if (sign.material) this.signMaterials.push(sign.material);

    const secondary = this.#textMesh('BOATE  \u2022  NIGHTCLUB', 1024, 128, '#d6ecff', '#08090d', 48);
    secondary.position.set(0, 4.8, -11.71);
    secondary.scale.set(5.2, 0.65, 1);
    this.exterior.add(secondary);

    // Janelas espelhadas.
    const glass = new MeshStandardMaterial({ color: 0x07131d, emissive: 0x07131d, emissiveIntensity: 0.12, roughness: 0.08, metalness: 0.95 });
    for (const x of [-12.5, -7.7, 7.7, 12.5]) {
      this.#box(this.exterior, [3.4, 3.7, 0.12], [x, 4.2, -11.87], glass);
    }

    // Piso do estacionamento rente ao chão (a física usa CLUB_LOT_Y) e vagas pintadas, sem z-fighting.
    const lot = CLUB_LAYOUT.lot;
    const flat = (w, d, x, y, z, material) => {
      const mesh = new Mesh(new PlaneGeometry(w, d), material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, y, z);
      mesh.receiveShadow = true;
      this.exterior.add(mesh);
      return mesh;
    };
    const offset = f => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    flat(lot.u1 - lot.u0, lot.v1 - lot.v0, 0, CLUB_LOT_Y, (lot.v0 + lot.v1) / 2,
      new MeshStandardMaterial({ color: 0x34343a, roughness: 0.92, ...offset(-1) }));
    const lineMat = new MeshStandardMaterial({ color: 0xe0dcae, emissive: 0x7d7856, emissiveIntensity: 0.08, roughness: 0.7, ...offset(-2) });
    for (let i = -3; i <= 3; i++) flat(0.12, 9, i * 4.5, CLUB_LOT_Y + 0.004, -6, lineMat);

    // Postes na frente do terreno e brilhos no chão (luzes falsas: nenhuma PointLight no mapa da cidade).
    const glowAt = (x, z, radius, color, opacity) => {
      const glow = new Mesh(new CircleGeometry(radius, 24), new MeshBasicMaterial({
        color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false, ...offset(-3),
      }));
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(x, CLUB_LOT_Y + 0.008, z);
      this.exteriorLights.push(glow);
      this.exterior.add(glow);
    };
    const poleMat = new MeshStandardMaterial({ color: 0x22222a, metalness: 0.8, roughness: 0.25 });
    const headMat = new MeshStandardMaterial({ color: 0xffc2dd, emissive: 0xff9bc6, emissiveIntensity: 2.5 });
    for (const x of [-13, -6.5, 6.5, 13]) {
      this.#box(this.exterior, [0.12, 2.8, 0.12], [x, 1.4, -0.8], poleMat);
      this.#box(this.exterior, [0.34, 0.14, 0.34], [x, 2.85, -0.8], headMat);
      glowAt(x, -1.5, 5, 0xff5aa8, 0.2);
    }
    for (const x of [-12, -4, 4, 12]) glowAt(x, -9.5, 3.4, 0x4a88ff, 0.16);
    this.setNight(this.night);
  }

  /** Sorteia (sem esperar os modelos) quais carros ficam em quais vagas, para já registrar a colisão. */
  #planParkedVehicles() {
    const ids = Object.keys(VEHICLES).filter(id => VEHICLES[id]?.model);
    // vagas entre as faixas pintadas (faixas em múltiplos de 4,5); as do meio ficam livres para chegar à porta
    const bays = [-11.25, -6.75, 6.75, 11.25].sort(() => this.rand() - 0.5).slice(0, 2 + Math.floor(this.rand() * 3));
    this.parkedPlan = bays.map((x, index) => {
      const id = ids[(Math.floor(this.rand() * ids.length) + index) % ids.length];
      const config = VEHICLES[id];
      return { id, x, z: -6, half: config.bodyHalfSize || [0.9, 2.1], paint: config.colors[Math.floor(this.rand() * config.colors.length)] };
    });
  }

  async #loadParkedVehicles() {
    const ids = [...new Set(this.parkedPlan.map(car => car.id))];
    await Promise.all(ids.map(async id => {
      try { await this.assets.loadGLTF(VEHICLES[id].model); } catch (err) { console.warn(`Veiculo da boate nao carregou: ${id}`, err); }
    }));
    this.#spawnParkedVehicles();
  }

  #spawnParkedVehicles() {
    this.parked.clear();
    for (const plan of this.parkedPlan) {
      const config = VEHICLES[plan.id];
      this.assets.cache.get(config.model)?.then(asset => {
        if (!asset?.scene) return;
        const car = asset.scene.clone(true);
        car.rotation.y = Math.PI;                       // de frente para o prédio
        car.position.set(plan.x, CLUB_LOT_Y, plan.z);
        car.traverse(object => {
          if (!object.isMesh) return;
          const mats = Array.isArray(object.material) ? object.material : [object.material];
          for (let i = 0; i < mats.length; i++) {
            if (mats[i]?.name === config.paintMaterial) {
              const painted = mats[i].clone();
              painted.color.set(plan.paint);
              mats[i] = painted;
            }
          }
          object.material = Array.isArray(object.material) ? mats : mats[0];
        });
        this.parked.add(car);
      }).catch(err => console.warn('Veiculo estacionado nao disponivel', err));
    }
  }

  #buildInterior() {
    const scene = new Scene();
    scene.background = new Color(0x08070c);
    scene.add(new HemisphereLight(0x4a70aa, 0x120611, 0.42));
    scene.add(new AmbientLight(0x2a1d3c, 0.28));

    const floorMat = new MeshStandardMaterial({ color: 0x17121d, roughness: 0.22, metalness: 0.28 });
    const floor = new Mesh(new BoxGeometry(38, 0.18, 28), floorMat);
    floor.position.y = -0.09;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallMat = new MeshStandardMaterial({ color: 0x171820, roughness: 0.48, metalness: 0.18 });
    this.#box(scene, [38, 7, 0.35], [0, 3.5, 14], wallMat);
    this.#box(scene, [38, 7, 0.35], [0, 3.5, -14], wallMat);
    this.#box(scene, [0.35, 7, 28], [-19, 3.5, 0], wallMat);
    this.#box(scene, [0.35, 7, 28], [19, 3.5, 0], wallMat);

    // Entrada e recepção.
    this.#box(scene, [6.4, 0.25, 5], [0, 0.12, -10.7],
      new MeshStandardMaterial({ color: 0x5a1a42, emissive: 0x42102c, emissiveIntensity: 0.8, roughness: 0.3 }));
    this.#box(scene, [5.2, 1.25, 1], [0, 0.62, -8.4],
      new MeshStandardMaterial({ color: 0x23202a, roughness: 0.26, metalness: 0.75 }));
    this.#box(scene, [5.6, 0.12, 1.35], [0, 1.28, -8.4],
      new MeshStandardMaterial({ color: 0xc62d71, emissive: 0xff176e, emissiveIntensity: 2, roughness: 0.22 }));

    // Pista central com piso LED.
    const danceMat = new MeshStandardMaterial({ color: 0x24203a, roughness: 0.18, metalness: 0.45 });
    this.#box(scene, [12, 0.08, 8], [0, 0.04, 2], danceMat);
    const ledColors = [0xff126f, 0x652cff, 0x169cff];
    for (let z = -1; z <= 5; z += 2) {
      for (let x = -5; x <= 5; x += 2) {
        const led = new Mesh(
          new CircleGeometry(0.25, 12),
          new MeshStandardMaterial({ color: ledColors[(x + z + 10) % ledColors.length], emissive: ledColors[(x + z + 10) % ledColors.length], emissiveIntensity: 2.2, roughness: 0.2 }),
        );
        led.rotation.x = -Math.PI / 2;
        led.position.set(x, 0.095, z);
        scene.add(led);
      }
    }

    // Palco, DJ, caixas e telões.
    this.#box(scene, [16, 1.1, 5], [0, 0.55, 10.8],
      new MeshStandardMaterial({ color: 0x16141e, roughness: 0.33, metalness: 0.5 }));
    this.#box(scene, [5.5, 1.15, 1.1], [0, 1.65, 9.8],
      new MeshStandardMaterial({ color: 0x29233a, roughness: 0.24, metalness: 0.7 }));
    for (const x of [-6.8, 6.8]) {
      this.#box(scene, [1.8, 3.2, 1.5], [x, 1.6, 11.3],
        new MeshStandardMaterial({ color: 0x111116, roughness: 0.4, metalness: 0.35 }), true);
      for (let y = 0.8; y <= 2.2; y += 0.7) {
        const cone = new CylinderGeometry(0.42, 0.42, 0.08, 16);
        const driver = new Mesh(cone, new MeshStandardMaterial({ color: 0x34343f, metalness: 0.75, roughness: 0.2 }));
        driver.position.set(x, y, 10.5);
        scene.add(driver);
      }
    }
    for (const x of [-3.5, 3.5]) {
      const led = this.#textMesh('', 512, 512, '#1c8cff', '#070710', 1);
      led.geometry.dispose();
      led.geometry = new BoxGeometry(5.8, 3.2, 0.08);
      led.material = new MeshStandardMaterial({ color: 0x111526, emissive: x < 0 ? 0x8422ff : 0x147cff, emissiveIntensity: 1.6, roughness: 0.18 });
      led.position.set(x, 3.5, 13.6);
      scene.add(led);
    }

    // Bar lateral.
    this.#box(scene, [9, 1.25, 1.5], [-13.5, 0.62, 1],
      new MeshStandardMaterial({ color: 0x2b1e27, roughness: 0.3, metalness: 0.5 }));
    this.#box(scene, [9.2, 0.12, 1.7], [-13.5, 1.32, 1],
      new MeshStandardMaterial({ color: 0x7b1cd1, emissive: 0x6720c9, emissiveIntensity: 1.4, roughness: 0.18 }));
    for (let z = -2; z <= 4; z += 2) {
      this.#box(scene, [0.8, 0.12, 0.8], [-13.5, 1.7, z],
        new MeshStandardMaterial({ color: 0x39aaff, emissive: 0x149cff, emissiveIntensity: 1.1, roughness: 0.25 }));
    }
    for (const x of [-16.2, -13.5, -10.8]) {
      this.#box(scene, [0.15, 3.8, 0.15], [x, 1.9, -4],
        new MeshStandardMaterial({ color: 0x3a3542, metalness: 0.8, roughness: 0.22 }));
    }

    // Área VIP.
    this.#box(scene, [10.5, 0.18, 6.5], [13, 0.09, 4],
      new MeshStandardMaterial({ color: 0x321334, emissive: 0x321334, emissiveIntensity: 0.25, roughness: 0.28 }));
    for (const z of [1.8, 5.8]) {
      this.#box(scene, [7.5, 1.1, 1.2], [13.2, 0.55, z],
        new MeshStandardMaterial({ color: 0x671f64, roughness: 0.62, metalness: 0.05 }));
    }
    for (const x of [10.2, 15.8]) {
      this.#box(scene, [1.1, 0.75, 1.1], [x, 0.38, 3.7],
        new MeshStandardMaterial({ color: 0x1c1a22, roughness: 0.24, metalness: 0.7 }));
    }

    // Banheiros separados.
    this.#box(scene, [0.14, 3.8, 7], [-17.8, 1.9, -8.5],
      new MeshStandardMaterial({ color: 0x24222a, roughness: 0.38, metalness: 0.42 }));
    this.#box(scene, [5.8, 3.8, 0.14], [-14.9, 1.9, -12],
      new MeshStandardMaterial({ color: 0x24222a, roughness: 0.38, metalness: 0.42 }));
    for (const x of [-16.6, -13.2]) {
      this.#box(scene, [2.6, 0.75, 0.7], [x, 0.38, -11.2],
        new MeshStandardMaterial({ color: 0xc5d0d7, roughness: 0.18, metalness: 0.3 }));
      const mirror = this.#textMesh(x < -15 ? 'BANHEIRO  M' : 'BANHEIRO  F', 512, 128, '#d8c4ff', '#101016', 42);
      mirror.position.set(x, 3.2, -11.78);
      mirror.scale.set(2.2, 0.55, 1);
      scene.add(mirror);
    }

    // Saída claramente sinalizada na entrada.
    const exitSign = this.#textMesh('SAIR', 512, 128, '#ff9bc6', '#160711', 58);
    exitSign.position.set(0, 3.15, -13.62);
    exitSign.scale.set(2.8, 0.7, 1);
    scene.add(exitSign);

    // Iluminação eficiente: poucos pontos/spot lights e LEDs emissivos.
    scene.add(new PointLight(0x7c45ff, 28, 19, 2).translateX(-7).translateY(5).translateZ(2));
    scene.add(new PointLight(0x246cff, 26, 18, 2).translateX(7).translateY(5).translateZ(2));
    scene.add(new PointLight(0xff1d78, 24, 15, 2).translateX(0).translateY(4).translateZ(-6));
    const spot = new SpotLight(0xb46cff, 42, 22, Math.PI / 5, 0.5, 1.5);
    spot.position.set(-5, 7, 12);
    spot.target.position.set(-2, 0, 3);
    scene.add(spot, spot.target);
    const spot2 = new SpotLight(0x4aa3ff, 42, 22, Math.PI / 5, 0.5, 1.5);
    spot2.position.set(5, 7, 12);
    spot2.target.position.set(2, 0, 3);
    scene.add(spot2, spot2.target);

    return scene;
  }

  #textMesh(text, width, height, foreground, background, fontSize) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = foreground;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${fontSize}px Arial`;
    if (text) ctx.fillText(text, width / 2, height / 2);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    const material = new MeshStandardMaterial({
      map: text ? texture : null,
      color: text ? 0xffffff : 0x111526,
      emissive: text ? new Color(foreground) : new Color(background),
      emissiveIntensity: text ? 2.2 : 1,
      emissiveMap: text ? texture : null,
      roughness: 0.25,
      side: DoubleSide,
    });
    const mesh = new Mesh(new PlaneGeometry(1, 1), material);
    return mesh;
  }

  #animateInterior() {
    // Os LEDs ja sao emissivos; so as luzes de ponto pulsam (lista guardada, sem percorrer a cena a cada quadro).
    const t = performance.now() * 0.001;
    for (const light of this.interiorLights) light.intensity = 24 + Math.sin(t + light.position.x) * 3;
  }
}

// Sólidos do interior [centro x, centro z, meia largura x, meia profundidade z]: balcão da recepção, bar, palco,
// caixas de som, sofás e mesas do VIP e paredes dos banheiros.
const INTERIOR_SOLIDS = [
  [0, -8.4, 2.6, 0.5],
  [-13.5, 1, 4.6, 0.85],
  [0, 10.8, 8, 2.5],
  [-6.8, 11.3, 0.9, 0.75], [6.8, 11.3, 0.9, 0.75],
  [13.2, 1.8, 3.75, 0.6], [13.2, 5.8, 3.75, 0.6],
  [10.2, 3.7, 0.55, 0.55], [15.8, 3.7, 0.55, 0.55],
  [-17.8, -8.5, 0.1, 3.5], [-14.9, -12, 2.9, 0.1],
];
const BODY_R = 0.4;

const CLUB_INTERIOR_MAP = {
  // sem `half`: o controle a pé limitaria o jogador a (half - 8) e ele nunca chegaria à saída
  surfaceHeight: () => 0,
  isOutside: () => false,
  forEachObstacleNear() {},
  collideBody(body) {
    for (const [cx, cz, hx, hz] of INTERIOR_SOLIDS) {
      const px = Math.max(cx - hx, Math.min(cx + hx, body.x)), pz = Math.max(cz - hz, Math.min(cz + hz, body.z));
      const dx = body.x - px, dz = body.z - pz, d = Math.hypot(dx, dz);
      if (d >= BODY_R) continue;
      if (d > 1e-4) {
        body.x = px + dx / d * BODY_R;
        body.z = pz + dz / d * BODY_R;
      } else {
        const ox = hx + BODY_R - Math.abs(body.x - cx), oz = hz + BODY_R - Math.abs(body.z - cz);
        if (ox < oz) body.x += (Math.sign(body.x - cx) || 1) * ox;
        else body.z += (Math.sign(body.z - cz) || 1) * oz;
      }
    }
    body.x = Math.max(-17.8, Math.min(17.8, body.x));
    body.z = Math.max(-12.8, Math.min(12.8, body.z));
  },
};
