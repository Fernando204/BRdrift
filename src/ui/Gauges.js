const WIDTH = 384, HEIGHT = 172, STRIP_HEIGHT = 42;
// painel compacto das telas de toque: giro numa barra em cima, velocidade à esquerda e marcha à direita
const COMPACT_WIDTH = 212, COMPACT_HEIGHT = 62, COMPACT_STRIP = 15;
// conta-giros da física antiga: escala de 8000 rpm, faixa vermelha a partir de 7000 e luz de troca em 6400
const RPM_SCALE_LEGACY = { max: 8, red: 7, shift: 6400 };
const GIZ = '#f4f2ec', GIZ_2 = '#b3b9b8', TRILHO = 'rgba(244,242,236,.2)', PLACA = '#ffc400', ZEBRA = '#ff4230', INFO = '#62bdff', OK = '#3fdc86', TINTA = '#14130f';
const NITRO_STATUS = {
  ready: ['DISPONÍVEL', INFO],
  active: ['ATIVO', '#c9ecff'],
  empty: ['ESGOTADO', ZEBRA],
};
/** Fontes: algarismos e títulos na fonte do jogo; textos pequenos na de leitura. */
const placa = (px, weight = 800) => `${weight} ${px}px "BR Drift","Bahnschrift",sans-serif`;
const texto = (px, weight = 400) => `${weight} ${px}px "Bahnschrift","Roboto Condensed","Segoe UI",sans-serif`;
// mostrador do giro: arco em traços, de 3/4 de volta
const DIAL = { x: 296, y: 88, r: 72, from: Math.PI * 0.75, sweep: Math.PI * 1.5 };

/**
 * Painel do carro num canvas 2D: velocidade em algarismos grandes, conta-giros em arco com a marcha no meio, câmbio, modo e
 * luzes de TC/ESC, tanque e hodômetro. Embaixo, numa faixa à parte (só com turbo ou kit de nitro), a pressão do turbo e a
 * carga do nitro.
 */
export class Gauges {
  constructor(canvas, strip = null) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.ratio = Math.min(devicePixelRatio, 2);
    this.compact = false;
    this.scale = 1;
    this.width = WIDTH;
    this.height = HEIGHT;
    this.stripHeight = STRIP_HEIGHT;
    canvas.width = WIDTH * this.ratio;
    canvas.height = HEIGHT * this.ratio;
    this.strip = strip;
    this.sg = strip?.getContext('2d') || null;
    this.stripShown = false;
    if (strip) strip.width = WIDTH * this.ratio, strip.height = STRIP_HEIGHT * this.ratio, strip.hidden = true;
    document.fonts?.load(placa(20)).then(() => (this.faceKey = ''), () => {});   // o fundo é desenhado uma vez só: refaz com a fonte carregada
  }

  /**
   * Painel compacto (telas de toque): bem menor e baixo, para ficar embaixo no centro sem cobrir a pista.
   * scale aumenta o tamanho na tela (tablets) sem perder nitidez.
   */
  setCompact(compact, scale = 1) {
    if (compact === this.compact && scale === this.scale) return;
    this.compact = compact;
    this.scale = compact ? scale : 1;
    this.width = compact ? COMPACT_WIDTH : WIDTH;
    this.height = compact ? COMPACT_HEIGHT : HEIGHT;
    this.stripHeight = compact ? COMPACT_STRIP : STRIP_HEIGHT;
    const ratio = this.ratio * this.scale;
    const size = (el, w, h) => {
      el.width = Math.round(w * ratio), el.height = Math.round(h * ratio);
      el.style.width = compact ? w * this.scale + 'px' : '';
      el.style.height = compact ? h * this.scale + 'px' : '';
    };
    size(this.canvas, this.width, this.height);
    if (this.strip) size(this.strip, this.width, this.stripHeight);
  }

  #text(g, text, x, y, font, color, align = 'left') {
    g.font = font, g.fillStyle = color, g.textAlign = align, g.textBaseline = 'alphabetic';
    g.fillText(text, x, y);
  }

  /** Medidor reto em traços: o trilho e o que está cheio até f (0 a 1). */
  #meter(g, x0, x1, y, h, f, color) {
    g.lineWidth = h, g.lineCap = 'butt', g.setLineDash([6, 2.5]);
    g.strokeStyle = TRILHO, g.beginPath(), g.moveTo(x0, y), g.lineTo(x1, y), g.stroke();
    if (f > 0.004) g.strokeStyle = color, g.beginPath(), g.moveTo(x0, y), g.lineTo(x0 + (x1 - x0) * Math.min(1, f), y), g.stroke();
    g.setLineDash([]);
  }

  #barText(ctrl) {
    const bar = Math.round(ctrl.manifold * 100) / 100;
    if (bar !== this.barValue) this.barValue = bar, this.barText = (bar > 0 ? '+' : '') + bar.toFixed(2).replace('.', ',') + ' bar';
    return this.barText;
  }

  /** Pressão do turbo, do vácuo (-1 bar) ao máximo do kit. */
  #boost(ctrl, x0, x1) {
    const g = this.sg, T = ctrl.tuning, max = Math.max(0.1, T.maxBar), zero = x0 + (x1 - x0) / (max + 1);
    this.#text(g, 'TURBO', x0, 16, placa(14, 600), GIZ_2);
    this.#text(g, this.#barText(ctrl), x1, 16, placa(16), ctrl.manifold > max * 0.85 && ctrl.manifold > 0.2 ? PLACA : GIZ, 'right');
    this.#meter(g, x0, x1, 28, 9, (ctrl.manifold + 1) / (max + 1), ctrl.manifold > 0 ? PLACA : GIZ_2);
    g.fillStyle = GIZ, g.fillRect(zero - 1, 21, 2, 14);    // pressão zero
  }

  /** Carga do nitro: quilos, estado e a barra. */
  #nitro(nitro, x0, x1) {
    const g = this.sg, [text, color] = NITRO_STATUS[nitro.status] || NITRO_STATUS.empty;
    const kg = Math.round(nitro.charge * 10) / 10;
    if (kg !== this.kgValue || nitro.tank !== this.kgTank) this.kgValue = kg, this.kgTank = nitro.tank, this.kgText = kg.toFixed(1).replace('.', ',') + ' kg';
    this.#text(g, 'NITRO', x0, 16, placa(14, 600), GIZ_2);
    this.#text(g, nitro.status === 'ready' ? this.kgText : text, x1, 16, placa(16), color, 'right');
    this.#meter(g, x0, x1, 28, 9, nitro.fraction, color);
  }

  /** Faixa do turbo e do nitro; some quando o carro não tem nenhum dos dois. */
  #drawStrip(ctrl, nitro) {
    if (!this.strip) return;
    const boost = !!ctrl.tuning?.gauge, hasNitro = !!nitro?.kit, show = boost || hasNitro;
    if (show !== this.stripShown) this.stripShown = show, this.strip.hidden = !show;
    if (!show) return;
    const g = this.sg, ratio = this.ratio * this.scale, half = this.width / 2;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, this.width, this.stripHeight);
    if (this.compact) return this.#compactStrip(ctrl, boost, hasNitro ? nitro : null);
    if (boost) this.#boost(ctrl, 16, hasNitro ? half - 10 : this.width - 16);
    if (hasNitro) this.#nitro(nitro, boost ? half + 10 : 16, this.width - 16);
  }

  /** Versão compacta da faixa: pressão do turbo e carga do nitro em duas barras finas. */
  #compactStrip(ctrl, boost, nitro) {
    const g = this.sg, half = this.width / 2;
    if (boost) {
      const max = Math.max(0.1, ctrl.tuning.maxBar), x1 = nitro ? half - 42 : this.width - 48;
      this.#text(g, 'TURBO', 6, 11, placa(9, 600), GIZ_2);
      this.#meter(g, 38, x1, 8, 5, (ctrl.manifold + 1) / (max + 1), ctrl.manifold > 0 ? PLACA : GIZ_2);
      this.#text(g, this.#barText(ctrl), x1 + 5, 11, placa(10), GIZ);
    }
    if (nitro) {
      const [, color] = NITRO_STATUS[nitro.status] || NITRO_STATUS.empty, x0 = boost ? half + 34 : 40;
      this.#text(g, 'NITRO', x0 - 32, 11, placa(9, 600), color);
      this.#meter(g, x0, this.width - 6, 8, 5, nitro.fraction, color);
    }
  }

  /**
   * Escala do conta-giros do motor atual: fundo de escala e faixa vermelha (milhares de rpm) e o giro da luz de
   * troca. No motor modelado vêm do corte de giro dele (que muda com a ECU e as peças internas); na física
   * antiga, a escala fixa de 8000 rpm.
   */
  #rpmScale(ctrl) {
    const E = ctrl.engine;
    if (!E) return RPM_SCALE_LEGACY;
    if (this.rpmScaleOf !== E) {
      this.rpmScaleOf = E;
      this.rpmScaleValue = { max: Math.max(7, Math.ceil((E.limiter + 700) / 1000)), red: Math.floor(E.limiter / 500) / 2, shift: E.limiter - 300 };
    }
    return this.rpmScaleValue;
  }

  #gear(ctrl) {
    return ctrl.parked ? 'P' : ctrl.gear < 0 ? 'R' : ctrl.gear === 0 ? 'N' : String(ctrl.gear);
  }

  /** Etiqueta acesa (câmbio manual, modo drift, TC, ESC); devolve onde começa a próxima. */
  #chip(g, text, x, y, px, back, color) {
    g.font = placa(px);
    const w = g.measureText(text).width + px * 0.9;
    g.fillStyle = back, g.fillRect(x, y - px * 0.92, w, px * 1.28);
    this.#text(g, text, x + px * 0.45, y, placa(px), color);
    return x + w + 4;
  }

  /** Câmbio, modo de condução e controles agindo: só o que foge do normal acende em cor. */
  #chips(ctrl, x, y, px) {
    const g = this.g, s = ctrl.state;
    x = ctrl.manual ? this.#chip(g, 'MANUAL', x, y, px, GIZ, TINTA) : this.#chip(g, 'AUTO', x, y, px, TRILHO, GIZ);
    if (ctrl.driftMode) x = this.#chip(g, 'DRIFT', x, y, px, PLACA, TINTA);
    if (s.esc || s.tc) this.#chip(g, s.esc ? 'ESC' : 'TC', x, y, px, ZEBRA, '#fff');
  }

  /** Painel compacto das telas de toque. */
  #drawCompact(ctrl, car) {
    const g = this.g, rpm = ctrl.rpm, scale = this.#rpmScale(ctrl), x1 = this.width - 6;
    const shift = rpm > scale.shift, flash = shift && Math.floor(performance.now() / 90) % 2;
    this.#meter(g, 6, x1, 7, 7, rpm / 1000 / scale.max, shift ? ZEBRA : GIZ);
    const red = 6 + (x1 - 6) * scale.red / scale.max;
    g.fillStyle = ZEBRA, g.fillRect(red, 12, x1 - red, 2);
    this.#text(g, String(Math.round(ctrl.speedMs * 3.6)), 74, 49, placa(40), GIZ, 'right');
    this.#text(g, 'km/h', 79, 49, texto(11), GIZ_2);
    this.#chips(ctrl, 79, 32, 10);
    g.fillStyle = flash ? ZEBRA : PLACA, g.fillRect(x1 - 34, 20, 34, 32);
    this.#text(g, this.#gear(ctrl), x1 - 17, 46, placa(30), flash ? '#fff' : TINTA, 'center');
    if (car?.enabled) this.#meter(g, 6, x1, 58, 3, Math.max(0, car.fraction), car.inReserve ? this.#reserve() : GIZ_2);
  }

  #reserve() {
    return Math.floor(performance.now() / 500) % 2 ? ZEBRA : '#ffb0a6';
  }

  /**
   * O que não muda a cada quadro (trilho do giro, faixa vermelha, números e rótulos), desenhado uma vez numa tela à parte:
   * só refaz com outro motor ou carro.
   */
  #drawFace(scale, fuel) {
    const { width, height } = this.canvas, key = width + '|' + height + '|' + scale.max + '|' + scale.red + '|' + fuel;
    if (key !== this.faceKey) {
      this.faceKey = key;
      const face = this.face ||= document.createElement('canvas'), f = face.getContext('2d'), { x, y, r, from, sweep } = DIAL;
      face.width = width, face.height = height;        // também limpa
      f.setTransform(this.ratio * this.scale, 0, 0, this.ratio * this.scale, 0, 0);
      const arc = (a, b, color, lineWidth, radius) => {
        f.strokeStyle = color, f.lineWidth = lineWidth;
        f.beginPath(), f.arc(x, y, radius, from + sweep * a, from + sweep * b), f.stroke();
      };
      f.setLineDash([5.5, 2.5]);
      arc(0, 1, TRILHO, 11, r);
      f.setLineDash([]);
      arc(scale.red / scale.max, 1, ZEBRA, 4, r - 11);
      const step = scale.max > 10 ? 2 : 1;
      for (let v = 0; v <= scale.max; v += step) {
        const a = from + sweep * v / scale.max;
        this.#text(f, String(v), x + Math.cos(a) * (r - 22), y + Math.sin(a) * (r - 22) + 4.5, placa(13, 600), v >= scale.red ? '#ff8a7c' : GIZ_2, 'center');
      }
      this.#text(f, 'x1000 rpm', x, y + 62, texto(10.5), GIZ_2, 'center');
      this.#text(f, 'km/h', 190, 104, texto(14), GIZ_2, 'right');
      if (fuel) this.#pump(f, 16, 121);
    }
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.face, 0, 0);
    g.setTransform(this.ratio * this.scale, 0, 0, this.ratio * this.scale, 0, 0);
  }

  /** Bomba de combustível. */
  #pump(g, x, y) {
    g.fillStyle = GIZ_2, g.fillRect(x, y, 8, 13);
    g.clearRect(x + 2, y + 2, 4, 3.5);
    g.strokeStyle = GIZ_2, g.lineWidth = 1.4;
    g.beginPath(), g.moveTo(x + 8, y + 3), g.lineTo(x + 11, y + 5), g.lineTo(x + 11, y + 11), g.stroke();
  }

  /** Arco aceso até o giro atual, com o ponteiro na ponta e a marcha no meio. */
  #tach(ctrl, scale) {
    const g = this.g, { x, y, r, from, sweep } = DIAL, rpm = ctrl.rpm, f = Math.max(0, Math.min(1.02, rpm / 1000 / scale.max));
    const shift = rpm > scale.shift, flash = shift && Math.floor(performance.now() / 90) % 2, a = from + sweep * f;
    g.lineWidth = 11, g.lineCap = 'butt', g.setLineDash([5.5, 2.5]);
    g.strokeStyle = shift ? ZEBRA : GIZ, g.beginPath(), g.arc(x, y, r, from, a), g.stroke();
    g.setLineDash([]);
    g.strokeStyle = shift ? ZEBRA : PLACA, g.lineWidth = 3.5;
    g.beginPath(), g.moveTo(x + Math.cos(a) * (r - 17), y + Math.sin(a) * (r - 17)), g.lineTo(x + Math.cos(a) * (r + 9), y + Math.sin(a) * (r + 9)), g.stroke();
    if (flash) g.fillStyle = ZEBRA, g.beginPath(), g.arc(x, y - 2, 31, 0, 7), g.fill();
    this.#text(g, this.#gear(ctrl), x - 1, y + 20, placa(62), flash ? '#fff' : PLACA, 'center');
  }

  /** Tanque em traços e os litros; na reserva pisca em vermelho. */
  #fuel(fuel) {
    const g = this.g, low = fuel.inReserve, tenth = Math.floor(fuel.liters * 10);
    if (tenth !== this.litersValue || fuel.tank !== this.tankValue) {
      this.litersValue = tenth, this.tankValue = fuel.tank;
      this.litersText = (tenth / 10).toFixed(1).replace('.', ',') + ' / ' + fuel.tank + ' L';
    }
    this.#meter(g, 34, 118, 128, 9, Math.max(0, fuel.fraction), low ? this.#reserve() : GIZ);
    this.#text(g, this.litersText, 190, 132.5, placa(13, 600), low ? '#ff8a7c' : GIZ, 'right');
  }

  /** Hodômetro (km do carro) e parcial (km desta partida). */
  #odometer(car) {
    const g = this.g, odo = Math.floor(car.odometer), trip = Math.floor(car.trip * 10) / 10;
    if (odo !== this.odoValue) this.odoValue = odo, this.odoText = String(Math.min(odo, 999999)).padStart(6, '0') + ' km';
    if (trip !== this.tripValue) this.tripValue = trip, this.tripText = 'parcial ' + trip.toFixed(1).replace('.', ',') + ' km';
    this.#text(g, this.odoText, 16, 157, texto(12), GIZ_2);
    this.#text(g, this.tripText, 190, 157, texto(12), GIZ_2, 'right');
  }

  /** car: tanque e hodômetro do carro (FuelSystem), ou null nos menus; nitro: NitroSystem (ou null). */
  draw(ctrl, car = null, nitro = null) {
    const g = this.g;
    g.setTransform(this.ratio * this.scale, 0, 0, this.ratio * this.scale, 0, 0);
    g.clearRect(0, 0, this.width, this.height);
    if (this.compact) {
      this.#drawCompact(ctrl, car);
      this.#drawStrip(ctrl, nitro);
      return;
    }
    const scale = this.#rpmScale(ctrl);
    this.#drawFace(scale, !!car?.enabled);
    this.#text(g, String(Math.round(ctrl.speedMs * 3.6)), 190, 82, placa(86), GIZ, 'right');
    this.#chips(ctrl, 16, 104, 13);
    this.#tach(ctrl, scale);
    if (car?.enabled) this.#fuel(car);
    if (car?.carId) this.#odometer(car);
    this.#drawStrip(ctrl, nitro);
  }
}
