import { CANOPY, pumpBays } from './RestLayout.js';
import { drawPrice } from './RestPrice.js';

/**
 * O posto Maré Alta visto pelo sistema de abastecimento (Refueling.js), com a mesma interface de city/GasStations.js:
 * lista de postos, vagas de bomba, "lote" (cobertura), conversão entre o referencial do posto e o mundo e frentistas.
 * Referencial do posto: u ao longo da ponte (sentido do retorno), v para dentro do terreno (para longe da ponte);
 * origem no centro da cobertura. Os carros ficam parados virados para +u.
 */
export class HighwayStations {
  constructor(complex) {
    this.cx = complex;
    const M = complex.M, C = CANOPY, p = M.xz(C.a, C.b);
    this.list = [{ id: 'mare-alta', rua: 'Rodovia do Mar, km 10', x: p.x, z: p.z, a: C.a, b: C.b, capColor: 0xf28a1c, uniform: { shirt: 0x0b2f6b, pants: 0x1c2230, shoes: 0x16181c, longSleeves: false, shorts: false, beard: false } }];
    this.bayList = pumpBays();
    this.rects = this.circles = [];   // obstáculos: ficam no complexo
    this.totemTextures = [];
  }

  toWorld(st, u, v, out = { x: 0, z: 0 }) {
    return this.cx.M.xz(st.a + u, st.b + v, out);
  }

  #l = { a: 0, b: 0 };
  toLocal(st, x, z, out = { u: 0, v: 0 }) {
    const q = this.cx.M.local(x, z, this.#l);
    out.u = q.a - st.a, out.v = q.b - st.b;
    return out;
  }

  /** Rumo (como o do carro) de uma direção (du, dv) do posto. */
  heading(st, du, dv) {
    const p = this.toWorld(st, 0, 0), q = this.toWorld(st, du * 4, dv * 4);
    return Math.atan2(q.x - p.x, q.z - p.z);
  }

  /** Posto cuja cobertura (com margem) contém o ponto. */
  lotAt(x, z, margin = 0) {
    const st = this.list[0];
    if (Math.abs(x - st.x) > 80 || Math.abs(z - st.z) > 80) return null;
    const p = this.toLocal(st, x, z);
    return Math.abs(p.u) < CANOPY.len / 2 + 2 + margin && Math.abs(p.v) < CANOPY.wid / 2 + 2 + margin ? st : null;
  }

  nearest() {
    return this.list[0];
  }

  /** Vagas de abastecimento (3 ilhas x 2 lados x 2 bombas). */
  bays() {
    return this.bayList;
  }

  /** Onde cada frentista fica quando está livre: na ilha, ao lado da bomba da sua vaga, de frente para o carro. */
  homes(st) {
    return this.bayList.map(b => ({ u: b.home.u, v: b.home.v, h: this.heading(st, 0, b.side) }));
  }

  drawIcons() {}

  setNight() {}

  setPrice(price) {
    for (const t of this.totemTextures) drawPrice(t, price);
  }
}
