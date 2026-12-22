import {
  AmbientLight, HemisphereLight, PointLight, SpotLight, MeshStandardMaterial, MeshBasicMaterial,
  AdditiveBlending, DoubleSide, Color,
} from 'three';

/**
 * Iluminação da boate, sem luzes dinâmicas no mapa da cidade:
 *
 * - Exterior: neon, letreiro e postes são materiais emissivos; a "luz" que eles jogam no chão e na
 *   fachada são decalques aditivos (brilhos e fachos). Tudo acompanha o dia/noite do jogo: de dia fica
 *   apagado (aparência de casa fechada); à noite, aceso. Nenhuma luz nova entra na cena da cidade
 *   (luzes a mais recompilariam todos os shaders do mapa e pesariam em cada pixel).
 * - Interior: poucas luzes dinâmicas sem sombra (pista, palco, bar, VIP e hall) + muitos emissivos.
 */
export class ExteriorLighting {
  constructor() {
    this.night = false;
    this.entries = [];      // [material, intensidade de dia, intensidade à noite]
    this.nightOnly = [];    // objetos que só aparecem à noite (brilhos, fachos, "ABERTO")
    this.dayOnly = [];      // objetos que só aparecem de dia ("FECHADO")
  }

  /** Material emissivo controlado pelo horário (neon, letreiros, luminárias). */
  emissive(color, { day = 0, night = 2.4, base = null, map = null, roughness = 0.35, metalness = 0.1, ...extra } = {}) {
    const material = new MeshStandardMaterial({
      color: base ?? color, emissive: color, emissiveIntensity: day, roughness, metalness, map, emissiveMap: map, ...extra,
    });
    this.entries.push([material, day, night]);
    return material;
  }

  /** Brilho aditivo (luz no chão, halo, facho): só à noite. */
  glow(color, texture, opacity = 0.5) {
    return new MeshBasicMaterial({
      color, map: texture, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false,
      side: DoubleSide, forceSinglePass: true, fog: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
  }

  addNightOnly(object) {
    this.nightOnly.push(object);
    object.visible = this.night;
    return object;
  }

  addDayOnly(object) {
    this.dayOnly.push(object);
    object.visible = !this.night;
    return object;
  }

  setNight(night) {
    this.night = night;
    for (const [material, day, nightValue] of this.entries) material.emissiveIntensity = night ? nightValue : day;
    for (const o of this.nightOnly) o.visible = night;
    for (const o of this.dayOnly) o.visible = !night;
  }
}

const _a = new Color(), _b = new Color();

/**
 * Luzes do interior: ambiente baixo, 2 luzes coloridas na pista (mudam de cor no ritmo), palco,
 * bar (âmbar), VIP (roxa indireta) e hall (rosa). Nenhuma projeta sombra.
 */
export class InteriorLighting {
  constructor(scene) {
    this.ambient = new AmbientLight(0x2e2444, 1.35);
    this.hemi = new HemisphereLight(0x6a5aa0, 0x1a0c14, 0.95);
    scene.add(this.ambient, this.hemi);
    const point = (color, intensity, distance, x, y, z, decay = 1.6) => {
      const light = new PointLight(color, intensity, distance, decay);
      light.position.set(x, y, z);
      scene.add(light);
      return light;
    };
    this.danceA = point(0xff2d95, 40, 16, -3.2, 4.4, 1.5);
    this.danceB = point(0x2d7bff, 40, 16, 3.2, 4.4, 1.5);
    this.bar = point(0xffb15c, 30, 11, 12.4, 3.3, 0.5);
    this.vip = point(0xa65bff, 34, 12, -11.4, 3.4, 4.2);
    this.lobby = point(0xff86b4, 9, 9, 0, 2.9, -8.8, 1.8);
    this.restrooms = point(0xe6edff, 14, 10, -10.5, 2.7, -7.8);
    this.stage = new SpotLight(0xd9b8ff, 120, 18, 0.62, 0.55, 1.4);
    this.stage.position.set(0, 5.7, 3.5);
    this.stage.target.position.set(0, 0.8, 9.2);
    scene.add(this.stage, this.stage.target);
    this.palette = [0xff2d95, 0x7a2dff, 0x2d7bff, 0x00d2ff, 0xff3b3b, 0xb02dff];
  }

  /**
   * Aberta (noite): o clima de festa (cores e pulso em update). Fechada (dia): luz branca de serviço,
   * fraca, e o palco apagado. Só cor e intensidade mudam (as luzes continuam as mesmas: nada recompila).
   */
  setOpen(open) {
    this.open = open;
    if (open) {
      this.ambient.color.setHex(0x2e2444), this.ambient.intensity = 1.35;
      this.hemi.color.setHex(0x6a5aa0), this.hemi.intensity = 0.95;
      this.bar.color.setHex(0xffb15c), this.bar.intensity = 30;
      this.vip.color.setHex(0xa65bff), this.vip.intensity = 34;
      this.lobby.color.setHex(0xff86b4), this.lobby.intensity = 9;
      this.update(0);
      return;
    }
    this.ambient.color.setHex(0x3c3c44), this.ambient.intensity = 1.1;
    this.hemi.color.setHex(0x8c8f9a), this.hemi.intensity = 0.7;
    for (const l of [this.danceA, this.danceB]) l.color.setHex(0xe8eeff), l.intensity = 16;
    this.bar.color.setHex(0xfff1dc), this.bar.intensity = 12;
    this.vip.color.setHex(0xe8e4f0), this.vip.intensity = 10;
    this.lobby.color.setHex(0xfff4ea), this.lobby.intensity = 6;
    this.stage.intensity = 0;
  }

  /** Cores girando na pista e um pulso leve (só cor/intensidade: nada recompila). */
  update(t) {
    const beat = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 2.1);   // ~126 BPM
    const p = this.palette, n = p.length, k = (t * 0.25) % n, i = Math.floor(k), f = k - i;
    this.danceA.color.lerpColors(_a.setHex(p[i]), _b.setHex(p[(i + 1) % n]), f);
    this.danceB.color.lerpColors(_a.setHex(p[(i + 3) % n]), _b.setHex(p[(i + 4) % n]), f);
    this.danceA.intensity = 30 + beat * 22;
    this.danceB.intensity = 30 + (1 - beat) * 22;
    this.stage.intensity = 100 + beat * 40;
  }
}
