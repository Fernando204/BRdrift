/** Cor de cada tipo de lâmpada (índice em LAMP_COLORS de CityLight.js). TUNNEL fica acesa de dia também. */
export const LAMP = { STREET: 0, LED: 1, TUNNEL: 2 };

const CELL = 12;                // m
/** Quantas lâmpadas cada célula guarda (as mais fortes nela). */
export const LAMPS_PER_CELL = 4;

/**
 * Lâmpadas de um mapa (postes, coberturas, túneis), para iluminar os carros. O chão já é iluminado pelas poças desenhadas em
 * cada mapa; aqui fica só onde está cada lâmpada e até onde ela alcança. As células são calculadas quando alguém passa por perto.
 */
export class LampField {
  constructor() {
    this.items = [];             // [x, y, z, alcance, tipo]
    this.buckets = new Map();    // célula -> lâmpadas que a alcançam
    this.cells = new Map();      // célula -> Float32Array pronta para a textura
  }

  /** y: altura da lâmpada no mundo; reach: distância (m) em que a luz acaba. A força cresce com o quadrado dele. */
  add(x, y, z, reach, kind = LAMP.STREET) {
    const item = [x, y, z, reach, kind];
    this.items.push(item);
    const i1 = Math.floor((x + reach) / CELL), j1 = Math.floor((z + reach) / CELL);
    for (let i = Math.floor((x - reach) / CELL); i <= i1; i++) {
      for (let j = Math.floor((z - reach) / CELL); j <= j1; j++) {
        const key = i + ',' + j, list = this.buckets.get(key);
        list ? list.push(item) : this.buckets.set(key, [item]);
        this.cells.delete(key);
      }
    }
  }

  /** Lâmpadas mais fortes da célula: [x, y, z, tipo × 256 + alcance] × LAMPS_PER_CELL (alcance 0: vaga). */
  cell(i, j) {
    const key = i + ',' + j;
    let out = this.cells.get(key);
    if (out) return out;
    out = new Float32Array(LAMPS_PER_CELL * 4);
    const x0 = i * CELL, z0 = j * CELL;
    const ranked = (this.buckets.get(key) || []).map(item => {
      const dx = item[0] - Math.min(Math.max(item[0], x0), x0 + CELL), dz = item[2] - Math.min(Math.max(item[2], z0), z0 + CELL);
      const fade = Math.max(0, 1 - (dx * dx + dz * dz) / (item[3] * item[3]));
      return [fade * fade * item[3] * item[3] / (dx * dx + dz * dz + 40), item];
    }).filter(r => r[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, LAMPS_PER_CELL);
    ranked.forEach(([, [x, y, z, reach, kind]], k) => out.set([x, y, z, kind * 256 + reach], k * 4));
    this.cells.set(key, out);
    return out;
  }

  /** 0 (estrada escura) a 1 (rua iluminada): quanta cidade há em volta de um ponto. */
  density(x, z) {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
    let lit = 0;
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (this.buckets.has((i + a) + ',' + (j + b))) lit++;
    return lit / 49;
  }
}

export const LAMP_CELL = CELL;
