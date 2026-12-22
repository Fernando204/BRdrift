import {
  Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, CylinderGeometry, TorusGeometry, BoxGeometry, ConeGeometry,
  CircleGeometry, AdditiveBlending, DoubleSide,
} from 'three';
import { THRUSTER_LEVELS } from './Thrusters.js';

const PI = Math.PI;

/**
 * Parte visual dos ultra propulsores (vehicles/Thrusters.js): uma turbina a jato de cada lado, encostada na base do
 * veículo (no caminhão: apoiada nas caixas laterais e nos para-lamas, colada nas longarinas, logo atrás da cabine) e
 * presa ao chassi por um berço e uma travessa. O eixo da turbina é o z do carro (entrada de ar na frente, bocal atrás).
 * A cada nível a turbina fica maior (e continua encostada: a posição é refeita no setLevel) e ganha a faixa da cor do nível. O bocal acende com os
 * propulsores ligados e a chama (dois cones somados à imagem: núcleo azulado e envelope laranja/da cor do nível)
 * cresce com o empuxo; as partículas que ficam para trás vêm do NitroFlames (nozzles: saídas dos bocais).
 *
 * Fica na carroceria (Vehicle.model): acompanha rolagem e arfagem. Geometrias e materiais são deste carro
 * (liberados no dispose do Vehicle, que recebe as geometrias em ownedGeometries).
 */
export class ThrusterPods {
  /**
   * @param spec   config.thrusters { sides, base, front, inner, length, radius, mountX } (ver vehicles.config.js)
   * @param owned  Set de geometrias do veículo (liberadas junto com ele)
   */
  constructor(spec, owned) {
    this.spec = spec;
    this.group = new Group();
    this.group.name = 'UltraPropulsores';
    this.level = 0;
    this.nozzles = [];          // saídas dos bocais (referencial do modelo), para as partículas
    const geo = g => (owned.add(g), g);
    const L = spec.length, r = spec.radius;
    this.metal = new MeshStandardMaterial({ color: 0x9aa1a8, metalness: 0.85, roughness: 0.32 });
    this.dark = new MeshStandardMaterial({ color: 0x1d2024, metalness: 0.6, roughness: 0.5 });
    this.burnt = new MeshStandardMaterial({ color: 0x5b4a3c, metalness: 0.9, roughness: 0.38 });
    this.band = new MeshStandardMaterial({ color: 0xffc928, emissive: 0xffc928, emissiveIntensity: 0.35, metalness: 0.3, roughness: 0.4 });
    this.glow = new MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.2, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
    this.outer = new MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide, forceSinglePass: true });
    this.inner = new MeshBasicMaterial({ color: 0xbfd8ff, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide, forceSinglePass: true });

    // geometrias de uma turbina (eixo em z, centro na origem); o lado só muda o suporte
    const nozzleLen = L * 0.2, back = -L / 2;
    const body = geo(new CylinderGeometry(r, r * 0.86, L, 24, 1, false).rotateX(PI / 2));
    const lip = geo(new TorusGeometry(r * 1.02, r * 0.13, 10, 28).translate(0, 0, L / 2));
    const fan = geo(new CircleGeometry(r * 0.98, 24).translate(0, 0, L / 2 - 0.06));
    const spinner = geo(new ConeGeometry(r * 0.32, r * 0.7, 16).rotateX(PI / 2).translate(0, 0, L / 2 - 0.02));
    const nozzle = geo(new CylinderGeometry(r * 0.86, r * 0.7, nozzleLen, 24, 1, true).rotateX(PI / 2).translate(0, 0, back - nozzleLen / 2));
    const ring = geo(new CylinderGeometry(r * 1.03, r * 1.03, 0.11, 24, 1, true).rotateX(PI / 2).translate(0, 0, L * 0.18));
    const disc = geo(new CircleGeometry(r * 0.68, 24).rotateY(PI).translate(0, 0, back - nozzleLen + 0.02));
    // chama: cone com a base no bocal e a ponta para trás (comprimento = escala em z)
    const flame = (radius) => geo(new ConeGeometry(radius, 1, 18, 1, true).translate(0, 0.5, 0).rotateX(-PI / 2));
    const outerFlame = flame(r * 0.66), innerFlame = flame(r * 0.36);
    // berço embaixo da turbina (apoiado na base) e travessa até a longarina (caixa unitária: tamanho no setLevel)
    const cradle = geo(new BoxGeometry(r * 1.25, r * 0.4, L * 0.55).translate(0, -r * 0.8, -L * 0.04));
    const unitBox = geo(new BoxGeometry(1, 1, 1));
    this.flames = [];
    for (const side of spec.sides) {
      const pod = new Group();
      for (const [g, m] of [[body, this.metal], [lip, this.metal], [fan, this.dark], [spinner, this.dark], [nozzle, this.burnt], [ring, this.band], [disc, this.glow], [cradle, this.dark]]) {
        pod.add(new Mesh(g, m));
      }
      const bracket = new Mesh(unitBox, this.dark);
      this.group.add(bracket);
      const exit = back - nozzleLen;
      const outerMesh = new Mesh(outerFlame, this.outer), innerMesh = new Mesh(innerFlame, this.inner);
      for (const f of [outerMesh, innerMesh]) {
        f.position.z = exit;
        f.renderOrder = 6;
        f.frustumCulled = false;
        pod.add(f);
      }
      this.flames.push({ pod, bracket, side, outer: outerMesh, inner: innerMesh, exit });
      this.nozzles.push([0, 0, 0]);
      this.group.add(pod);
    }
    this.group.userData.dynamic = true;   // a chama muda a cada quadro: fica fora do carro fundido (CarLod.js)
    this.group.traverse(o => { o.castShadow = false; o.receiveShadow = false; });
    this.group.visible = false;
  }

  /**
   * Nível instalado (0 esconde as turbinas): tamanho, cor da faixa e posição. Maior a cada nível, a turbina continua
   * encostada: o fundo na base (spec.base), o lado de dentro na longarina (spec.inner) e a entrada de ar logo atrás
   * da cabine (spec.front).
   */
  setLevel(level) {
    const lv = THRUSTER_LEVELS[level];
    this.level = lv ? level : 0;
    this.group.visible = !!lv;
    if (!lv) return;
    const S = this.spec, s = 0.88 + 0.12 * level, r = S.radius * s, L = S.length * s;
    const y = S.base + r, z = S.front - L / 2 - 0.35 * r;     // 0,35 r: o bico do cone da entrada de ar
    this.flames.forEach((f, i) => {
      f.pod.scale.setScalar(s);
      f.pod.position.set(f.side * (S.inner + r), y, z);
      const reach = Math.max(0.04, S.inner - S.mountX);
      f.bracket.scale.set(reach + 0.05, 0.1, L * 0.4);
      f.bracket.position.set(f.side * (S.mountX + reach / 2), S.base + 0.05, z);
      const n = this.nozzles[i];
      n[0] = f.side * (S.inner + r), n[1] = y, n[2] = z + (f.exit - 0.1) * s;
    });
    this.band.color.set(lv.color);
    this.band.emissive.set(lv.color);
    this.outer.color.set(lv.color).lerp(this.outer.color.clone().set(0xff6a1a), 0.55);
  }

  /**
   * Estado da chama neste quadro.
   * @param armed  ligados (o bocal acende mesmo sem acelerar: chama-piloto)
   * @param f      0..1 da turbina (acelerador)
   * @param time   s, para a chama tremular
   */
  update(armed, f, time) {
    if (!this.level) return;
    const flicker = 1 + 0.12 * Math.sin(time * 61) + 0.08 * Math.sin(time * 23.7);
    const pilot = armed ? 0.08 : 0;
    const k = Math.max(pilot, f);
    this.glow.opacity = armed ? 0.5 + 0.5 * f : 0.12;
    this.outer.opacity = k > 0.01 ? Math.min(0.85, 0.25 + 0.6 * k) : 0;
    this.inner.opacity = k > 0.01 ? Math.min(1, 0.35 + 0.65 * k) : 0;
    const len = (0.25 + (1.4 + 0.5 * this.level) * k) * flicker;
    for (const { outer, inner } of this.flames) {
      outer.visible = inner.visible = k > 0.01;
      outer.scale.set(1 + 0.15 * k, 1 + 0.15 * k, len);
      inner.scale.set(1, 1, len * 0.62);
    }
  }
}
