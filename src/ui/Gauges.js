const WIDTH = 340, HEIGHT = 170, STRIP_HEIGHT = 56;
// painel compacto das telas de toque: dois arcos pequenos (rpm e km/h) com a marcha no meio
const COMPACT_WIDTH = 212, COMPACT_HEIGHT = 62, COMPACT_STRIP = 15;
const ARC_START = Math.PI * 0.78, ARC_SWEEP = Math.PI * 1.44;
// conta-giros da física antiga: escala de 8000 rpm, faixa vermelha a partir de 7000 e luz de troca em 6400
const RPM_SCALE_LEGACY = { max: 8, red: 7, shift: 6400 };
const NITRO_STATUS = {
  ready: ['DISPON\u00cdVEL', '#5ab0ff'],
  active: ['ATIVO', '#7df9ff'],
  empty: ['ESGOTADO', '#ff5a4a'],
};

/**
 * Conta-giros, velocímetro, marcha, câmbio e luzes de TC/ESC num canvas 2D. Embaixo, numa faixa à parte
 * (só com turbo ou kit de nitro): o manômetro do turbo (vácuo e pressão em bar) e a carga do nitro.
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

  /** Manômetro do turbo (meia-lua de -1 bar ao máximo do kit) e o valor em bar ao lado. */
  #boost(ctrl) {
    const g = this.sg, T = ctrl.tuning, cx = 44, cy = 48, radius = 34;
    const top = Math.max(1, Math.ceil((T.maxBar + 0.1) * 2) / 2), min = -1, span = top - min;
    const ang = v => Math.PI + Math.PI * (Math.max(min, Math.min(top * 1.04, v)) - min) / span;
    g.lineWidth = 5, g.strokeStyle = 'rgba(255,255,255,.2)';
    g.beginPath(), g.arc(cx, cy, radius - 4, Math.PI, 2 * Math.PI), g.stroke();
    g.strokeStyle = '#3ddc84', g.beginPath(), g.arc(cx, cy, radius - 4, ang(0), ang(T.maxBar)), g.stroke();
    g.strokeStyle = '#ff3b30', g.beginPath(), g.arc(cx, cy, radius - 4, ang(T.maxBar), 2 * Math.PI), g.stroke();
    g.fillStyle = g.strokeStyle = '#fff', g.lineWidth = 1.2, g.font = '600 8px system-ui,sans-serif';
    g.textAlign = 'center', g.textBaseline = 'middle';
    for (let v = min; v <= top + 1e-6; v += 0.5) {
      const a = ang(v), c = Math.cos(a), s = Math.sin(a), major = Math.abs(v - Math.round(v)) < 1e-6;
      g.beginPath(), g.moveTo(cx + c * (radius - 9), cy + s * (radius - 9)), g.lineTo(cx + c * (radius - (major ? 15 : 12)), cy + s * (radius - (major ? 15 : 12))), g.stroke();
      if (major) g.fillText(String(v), cx + c * (radius - 21), cy + s * (radius - 21) + 2);
    }
    const a = ang(ctrl.manifold);
    g.strokeStyle = '#ff4d3a', g.lineWidth = 2.5;
    g.beginPath(), g.moveTo(cx, cy), g.lineTo(cx + Math.cos(a) * (radius - 8), cy + Math.sin(a) * (radius - 8)), g.stroke();
    g.fillStyle = '#ff4d3a', g.beginPath(), g.arc(cx, cy, 3.5, 0, 7), g.fill();
    const bar = Math.round(ctrl.manifold * 100) / 100;
    if (bar !== this.barValue) this.barValue = bar, this.barText = (bar > 0 ? '+' : '') + bar.toFixed(2).replace('.', ',') + ' bar';
    g.textAlign = 'left', g.fillStyle = 'rgba(255,255,255,.75)', g.font = '700 9px system-ui,sans-serif';
    g.fillText(T.level ? 'TURBO ' + ['', 'B\u00c1SICO', 'INTERM.', 'AVAN\u00c7ADO'][T.level] : 'TURBO', 84, 20);
    g.fillStyle = ctrl.manifold > T.maxBar * 0.85 && ctrl.manifold > 0.2 ? '#3ddc84' : '#fff', g.font = '700 15px system-ui,sans-serif';
    g.fillText(this.barText, 84, 38);
  }

  /** Carga do nitro: barra, kg e o estado (disponível, ativo ou esgotado). */
  #nitro(nitro) {
    const g = this.sg, x0 = 186, x1 = 330, y = 34, f = nitro.fraction, status = nitro.status;
    const [text, color] = NITRO_STATUS[status] || NITRO_STATUS.empty;
    const pulse = status === 'active' ? 0.65 + 0.35 * Math.sin(performance.now() / 60) : 1;
    g.textAlign = 'left', g.textBaseline = 'middle', g.font = '800 11px system-ui,sans-serif', g.fillStyle = '#fff';
    g.fillText('N\u2082O', x0, 16);
    g.textAlign = 'right', g.font = '700 10px system-ui,sans-serif', g.fillStyle = color, g.globalAlpha = pulse;
    g.fillText(text, x1, 16);
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(255,255,255,.16)', g.beginPath(), g.roundRect(x0, y - 5, x1 - x0, 10, 3), g.fill();
    if (f > 0) {
      const grad = g.createLinearGradient(x0, 0, x1, 0);
      grad.addColorStop(0, '#2d6bff'), grad.addColorStop(1, status === 'active' ? '#7df9ff' : '#5ab0ff');
      g.fillStyle = grad, g.beginPath(), g.roundRect(x0, y - 5, Math.max(4, (x1 - x0) * f), 10, 3), g.fill();
    }
    const kg = Math.round(nitro.charge * 10) / 10;
    if (kg !== this.kgValue || nitro.tank !== this.kgTank) {
      this.kgValue = kg, this.kgTank = nitro.tank;
      this.kgText = kg.toFixed(1).replace('.', ',') + ' de ' + String(nitro.tank).replace('.', ',') + ' kg';
    }
    g.textAlign = 'left', g.font = '600 9px system-ui,sans-serif', g.fillStyle = 'rgba(255,255,255,.75)';
    g.fillText(this.kgText, x0, 50);
  }

  /** Faixa do turbo e do nitro; some quando o carro não tem nenhum dos dois. */
  #drawStrip(ctrl, nitro) {
    if (!this.strip) return;
    const boost = !!ctrl.tuning?.gauge, hasNitro = !!nitro?.kit, show = boost || hasNitro;
    if (show !== this.stripShown) this.stripShown = show, this.strip.hidden = !show;
    if (!show) return;
    const g = this.sg, ratio = this.ratio * this.scale;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, this.width, this.stripHeight);
    if (this.compact) return this.#compactStrip(ctrl, boost, hasNitro ? nitro : null);
    if (boost) this.#boost(ctrl);
    if (hasNitro) this.#nitro(nitro);
  }

  /** Versão compacta da faixa: pressão do turbo e carga do nitro em duas barras finas. */
  #compactStrip(ctrl, boost, nitro) {
    const g = this.sg, y = 8, half = this.width / 2;
    g.textBaseline = 'middle', g.lineCap = 'round', g.lineWidth = 4;
    const bar = (x0, x1, f, color) => {
      g.strokeStyle = 'rgba(255,255,255,.16)', g.beginPath(), g.moveTo(x0, y), g.lineTo(x1, y), g.stroke();
      if (f > 0.01) g.strokeStyle = color, g.beginPath(), g.moveTo(x0, y), g.lineTo(x0 + (x1 - x0) * Math.min(1, f), y), g.stroke();
    };
    if (boost) {
      const T = ctrl.tuning, x1 = nitro ? half - 40 : this.width - 44;
      g.textAlign = 'left', g.font = '700 8px system-ui,sans-serif', g.fillStyle = 'rgba(255,255,255,.7)';
      g.fillText('TURBO', 4, y);
      bar(36, x1, (ctrl.manifold + 1) / (Math.max(0.1, T.maxBar) + 1), ctrl.manifold > 0 ? '#3ddc84' : 'rgba(255,255,255,.45)');
      const bar100 = Math.round(ctrl.manifold * 100) / 100;
      if (bar100 !== this.barValue) this.barValue = bar100, this.barText = (bar100 > 0 ? '+' : '') + bar100.toFixed(2).replace('.', ',') + ' bar';
      g.font = '700 9px system-ui,sans-serif', g.fillStyle = '#fff', g.fillText(this.barText, x1 + 5, y);
    }
    if (nitro) {
      const [, color] = NITRO_STATUS[nitro.status] || NITRO_STATUS.empty, x0 = boost ? half + 28 : 34;
      g.textAlign = 'left', g.font = '800 9px system-ui,sans-serif', g.fillStyle = color;
      g.fillText('N₂O', x0 - 26, y);
      bar(x0, this.width - 6, nitro.fraction, color);
    }
  }

  /** Arco do painel compacto: trilho, faixa vermelha, preenchimento até o valor e o número no meio. */
  #arc(cx, cy, r, fraction, redFrom, color, text, unit) {
    const g = this.g, end = ARC_START + ARC_SWEEP;
    g.lineCap = 'round', g.lineWidth = 4.5;
    g.strokeStyle = 'rgba(255,255,255,.17)';
    g.beginPath(), g.arc(cx, cy, r, ARC_START, end), g.stroke();
    if (redFrom < 1) {
      g.lineCap = 'butt', g.strokeStyle = 'rgba(255,59,48,.6)';
      g.beginPath(), g.arc(cx, cy, r, ARC_START + ARC_SWEEP * redFrom, end), g.stroke();
      g.lineCap = 'round';
    }
    const f = Math.max(0, Math.min(1.02, fraction));
    if (f > 0.004) {
      g.strokeStyle = color, g.lineWidth = 5;
      g.beginPath(), g.arc(cx, cy, r, ARC_START, ARC_START + ARC_SWEEP * f), g.stroke();
    }
    g.textAlign = 'center', g.textBaseline = 'middle', g.fillStyle = '#fff';
    g.font = '700 16px system-ui,sans-serif', g.fillText(text, cx, cy + 1);
    g.font = '600 7.5px system-ui,sans-serif', g.fillStyle = 'rgba(255,255,255,.72)';
    g.fillText(unit, cx, cy + r * 0.86);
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

  /**
   * Fundo de escala do velocímetro (km/h) e de quantos em quantos traços vai o número: 240 km/h; com os ultra
   * propulsores do caminhão, acima da velocidade máxima deles (até 440 km/h no nível 4), numerado de 80 em 80.
   */
  #speedScale(ctrl) {
    const T = ctrl.tuning?.thrusters, max = T ? Math.max(240, Math.ceil((T.topSpeedKmh + 20) / 40) * 40) : 240;
    return max > 240 ? { max, major: 4 } : { max, major: 2 };
  }

  /** Painel compacto: conta-giros à esquerda, velocímetro à direita, marcha e modos no centro. */
  #drawCompact(ctrl, car) {
    const g = this.g, kmh = ctrl.speedMs * 3.6, rpm = ctrl.rpm, s = ctrl.state, cx = this.width / 2, scale = this.#rpmScale(ctrl);
    const shift = rpm > scale.shift, flash = shift && Math.floor(performance.now() / 90) % 2;
    const rpmText = (rpm / 1e3).toFixed(1), kmhText = Math.round(kmh);
    this.#arc(31, 30, 26, rpm / 1000 / scale.max, scale.red / scale.max, shift ? '#ff6a3d' : '#ffffff', rpmText, 'x1000 rpm');
    this.#arc(this.width - 31, 30, 26, kmh / this.#speedScale(ctrl).max, 1, '#5ab0ff', kmhText, 'km/h');
    g.textAlign = 'center', g.textBaseline = 'middle';
    g.fillStyle = flash ? '#ff3b30' : '#fff', g.font = '800 27px system-ui,sans-serif';
    g.fillText(ctrl.parked ? 'P' : ctrl.gear < 0 ? 'R' : ctrl.gear === 0 ? 'N' : ctrl.gear, cx, 22);
    g.font = '700 7.5px system-ui,sans-serif';
    g.fillStyle = ctrl.manual ? '#ffb020' : '#9fe870';
    g.fillText(ctrl.manual ? 'MANUAL' : 'AUTO', cx - (s.esc || s.tc ? 12 : 0), 41);
    if (s.esc || s.tc) g.fillStyle = '#ffb020', g.fillText(s.esc ? 'ESC' : 'TC', cx + 21, 41);
    g.fillStyle = ctrl.driftMode ? '#ff6b4a' : '#8fd3ff';
    g.fillText(ctrl.driftMode ? 'DRIFT' : 'NORMAL', cx, 51);
    if (car?.enabled) {   // combustível: barrinha embaixo da marcha (laranja e piscando na reserva)
      const f = Math.max(0, Math.min(1, car.fraction)), low = car.inReserve, x0 = cx - 20, w = 40;
      const blink = low && Math.floor(performance.now() / 500) % 2 === 0;
      g.fillStyle = 'rgba(255,255,255,.18)', g.fillRect(x0, 58, w, 3);
      g.fillStyle = low ? (blink ? '#ffcf7a' : '#ff9f1a') : '#fff', g.fillRect(x0, 58, w * f, 3);
    }
  }

  /**
   * Os dois mostradores sem os ponteiros (arco, faixa vermelha, traços e números), desenhados uma vez numa tela à parte:
   * só mudam com o motor ou o carro. Por quadro sobram os ponteiros e os textos.
   */
  #drawFace(scale, speed) {
    const { width, height } = this.canvas, key = width + '|' + height + '|' + scale.max + '|' + scale.red + '|' + speed.max;
    if (key !== this.faceKey) {
      this.faceKey = key;
      const face = this.face ||= document.createElement('canvas'), f = face.getContext('2d');
      face.width = width, face.height = height;        // também limpa
      f.setTransform(this.ratio * this.scale, 0, 0, this.ratio * this.scale, 0, 0);
      this.#dialFace(f, 80, 86, 74, scale.max, 1, 1, scale.red);
      this.#dialFace(f, 260, 86, 74, speed.max, 20, speed.major, 0);
    }
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.face, 0, 0);
    g.setTransform(this.ratio * this.scale, 0, 0, this.ratio * this.scale, 0, 0);
  }

  #dialFace(g, cx, cy, radius, max, step, majorEvery, redFrom) {
    const ang = t => Math.PI * 0.75 + Math.PI * 1.5 * t;
    g.save();
    g.translate(cx, cy);
    g.lineWidth = 6, g.strokeStyle = 'rgba(255,255,255,.2)';
    g.beginPath(), g.arc(0, 0, radius - 5, ang(0), ang(1)), g.stroke();
    if (redFrom) g.strokeStyle = '#ff3b30', g.beginPath(), g.arc(0, 0, radius - 5, ang(redFrom / max), ang(1)), g.stroke();
    g.strokeStyle = g.fillStyle = '#fff', g.font = '600 10px system-ui,sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
    for (let d = 0; d <= max / step; d++) {
      const a = ang(d * step / max), c = Math.cos(a), s = Math.sin(a), major = d % majorEvery === 0;
      g.lineWidth = major ? 2 : 1;
      g.beginPath(), g.moveTo(c * (radius - 12), s * (radius - 12)), g.lineTo(c * (radius - (major ? 20 : 17)), s * (radius - (major ? 20 : 17))), g.stroke();
      if (major) g.fillText(d * step, c * (radius - 31), s * (radius - 31));
    }
    g.restore();
  }

  /** Ponteiro e valor de um mostrador, por cima da face (drawFace). */
  #dial(cx, cy, radius, value, max, text, unit) {
    const g = this.g, ang = t => Math.PI * 0.75 + Math.PI * 1.5 * t;
    g.save();
    g.translate(cx, cy);
    g.textAlign = 'center', g.textBaseline = 'middle';
    const a = ang(Math.min(value / max, 1.04));
    g.strokeStyle = '#ff4d3a', g.lineWidth = 3;
    g.beginPath(), g.moveTo(-Math.cos(a) * 8, -Math.sin(a) * 8), g.lineTo(Math.cos(a) * (radius - 14), Math.sin(a) * (radius - 14)), g.stroke();
    g.fillStyle = '#ff4d3a', g.beginPath(), g.arc(0, 0, 5, 0, 7), g.fill();
    g.fillStyle = '#fff', g.font = '700 16px system-ui,sans-serif', g.fillText(text, 0, radius * 0.5);
    g.font = '500 10px system-ui,sans-serif', g.fillText(unit, 0, radius * 0.5 + 14);
    g.restore();
  }

  /** Hodômetro (km do carro) e parcial (km desta partida), embaixo do conta-giros. */
  #odometer(car) {
    const g = this.g, odo = Math.floor(car.odometer), trip = Math.floor(car.trip * 10) / 10;
    if (odo !== this.odoValue) this.odoValue = odo, this.odoText = String(Math.min(odo, 999999)).padStart(6, '0');
    if (trip !== this.tripValue) this.tripValue = trip, this.tripText = 'parcial ' + trip.toFixed(1).replace('.', ',') + ' km';
    g.fillStyle = 'rgba(0,0,0,.5)', g.strokeStyle = 'rgba(255,255,255,.28)', g.lineWidth = 1;
    g.beginPath(), g.roundRect(39.5, 143.5, 66, 15, 3), g.fill(), g.stroke();
    g.textAlign = 'center', g.textBaseline = 'middle';
    g.fillStyle = '#fff', g.font = '700 11px ui-monospace,Consolas,monospace', g.fillText(this.odoText, 72.5, 151.5);
    g.fillStyle = 'rgba(255,255,255,.75)', g.font = '600 9px system-ui,sans-serif', g.fillText('km', 115, 151.5);
    g.fillText(this.tripText, 80, 165);
  }

  /** Marcador de combustível embaixo do velocímetro (E ... F), luz da reserva e os litros em números. */
  #fuel(fuel) {
    const g = this.g, x0 = 228, x1 = 292, y = 151, f = Math.max(0, Math.min(1, fuel.fraction)), low = fuel.inReserve;
    const blink = low && Math.floor(performance.now() / 500) % 2 === 0;
    g.fillStyle = 'rgba(255,255,255,.18)', g.fillRect(x0, y - 3, x1 - x0, 6);
    g.fillStyle = low ? '#ff9f1a' : '#fff', g.fillRect(x0, y - 3, (x1 - x0) * f, 6);
    g.fillStyle = '#fff';
    for (let i = 1; i < 4; i++) g.fillRect(x0 + (x1 - x0) * i / 4 - 0.5, y - 5, 1, 2);
    g.font = '700 9px system-ui,sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
    g.fillStyle = low ? '#ff9f1a' : 'rgba(255,255,255,.8)', g.fillText('E', x0 - 7, y), g.fillStyle = 'rgba(255,255,255,.8)', g.fillText('F', x1 + 7, y);
    // bomba (acende em laranja na reserva)
    g.fillStyle = blink || (low && fuel.liters < 0.02) ? '#ff9f1a' : low ? 'rgba(255,159,26,.45)' : 'rgba(255,255,255,.55)';
    const ix = 206, iy = y - 6;
    g.fillRect(ix, iy, 7, 12), g.fillStyle = '#0c1018', g.fillRect(ix + 1.5, iy + 2, 4, 3.5);
    g.strokeStyle = g.fillStyle = blink || low ? '#ff9f1a' : 'rgba(255,255,255,.55)', g.lineWidth = 1.2;
    g.beginPath(), g.moveTo(ix + 7, iy + 3), g.lineTo(ix + 10, iy + 5), g.lineTo(ix + 10, iy + 10), g.stroke();
    const tenth = Math.floor(fuel.liters * 10);
    if (tenth !== this.litersValue || fuel.tank !== this.tankValue) {
      this.litersValue = tenth, this.tankValue = fuel.tank;
      this.litersText = (tenth / 10).toFixed(1).replace('.', ',') + ' de ' + fuel.tank + ' L';
    }
    g.textAlign = 'center', g.textBaseline = 'middle', g.font = '700 10px system-ui,sans-serif';
    g.fillStyle = low ? '#ff9f1a' : '#fff', g.fillText(this.litersText, 260, 165);
  }

  /** car: tanque e hodômetro do carro (FuelSystem), ou null nos menus; nitro: NitroSystem (ou null). */
  draw(ctrl, car = null, nitro = null) {
    const g = this.g, kmh = ctrl.speedMs * 3.6, rpm = ctrl.rpm, s = ctrl.state;
    g.setTransform(this.ratio * this.scale, 0, 0, this.ratio * this.scale, 0, 0);
    g.clearRect(0, 0, this.width, this.height);
    if (this.compact) {
      this.#drawCompact(ctrl, car);
      this.#drawStrip(ctrl, nitro);
      return;
    }
    const scale = this.#rpmScale(ctrl), speed = this.#speedScale(ctrl);
    this.#drawFace(scale, speed);
    this.#dial(80, 86, 74, rpm / 1e3, scale.max, (rpm / 1e3).toFixed(1), 'x1000 rpm');
    this.#dial(260, 86, 74, kmh, speed.max, Math.round(kmh), 'km/h');
    g.textAlign = 'center', g.textBaseline = 'middle', g.fillStyle = '#fff', g.font = '700 40px system-ui,sans-serif';
    g.fillText(ctrl.parked ? 'P' : ctrl.gear < 0 ? 'R' : ctrl.gear === 0 ? 'N' : ctrl.gear, 170, 78);
    g.font = '600 11px system-ui,sans-serif', g.fillStyle = ctrl.manual ? '#ffb020' : '#9fe870';
    g.fillText(ctrl.manual ? 'MANUAL' : 'AUTO', 170, 106);
    if (s.esc || s.tc) g.fillStyle = '#ffb020', g.font = '700 11px system-ui,sans-serif', g.fillText(s.esc ? 'ESC' : 'TC', 170, 124);
    g.fillStyle = ctrl.driftMode ? '#ff6b4a' : '#8fd3ff', g.font = '600 10px system-ui,sans-serif';
    g.fillText(ctrl.driftMode ? 'DRIFT' : 'NORMAL', 170, 142);
    if (rpm > scale.shift && Math.floor(performance.now() / 90) % 2) g.fillStyle = '#ff3b30', g.beginPath(), g.arc(170, 30, 8, 0, 7), g.fill();
    if (car?.carId) this.#odometer(car);
    if (car?.enabled) this.#fuel(car);
    this.#drawStrip(ctrl, nitro);
  }
}
