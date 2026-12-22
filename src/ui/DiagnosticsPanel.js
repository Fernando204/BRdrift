import { $ } from '../utils/Helpers.js';

const fmt = (v, digits = 1) => (v == null ? '–' : v.toFixed(digits));
const thousands = v => (v >= 1e6 ? (v / 1e6).toFixed(2) + ' M' : v >= 1e3 ? (v / 1e3).toFixed(1) + ' k' : String(v));

/** Painel discreto de desempenho (F3 ou Menu → Opções). Atualiza o texto só 2× por segundo. */
export class DiagnosticsPanel {
  constructor(monitor) {
    this.monitor = monitor;
    this.el = $('diag');
    this.visible = false;
    monitor.onStats = stats => this.visible && this.#render(stats);
  }

  setVisible(visible) {
    this.visible = visible;
    this.el.hidden = !visible;
    this.monitor.setActive(visible);          // fechado: nada é medido no jogo
    if (visible && this.monitor.stats) this.#render(this.monitor.stats);
  }

  toggle() {
    this.setVisible(!this.visible);
    return this.visible;
  }

  /** Mostra o resultado do benchmark e mantém na tela. */
  showBenchmark(r) {
    this.monitor.onStats = null;
    this.setVisible(true);
    this.el.textContent = `BENCHMARK ${r.cenario} · ${r.frames} quadros\n` +
      `${fmt(r.fps, 0)} FPS · quadro ${fmt(r.frameMs, 2)} ms (p95 ${fmt(r.frameP95Ms, 1)}) · CPU ${fmt(r.cpuMs, 2)} ms (p95 ${fmt(r.cpuP95Ms, 2)})\n` +
      `física ${fmt(r.physicsMs, 3)} · mundo ${fmt(r.worldMs, 3)} · render ${fmt(r.renderMs, 3)} · GPU ${r.gpuMs == null ? 'n/d' : fmt(r.gpuMs, 2)}\n` +
      `${r.calls} draw calls · ${thousands(r.triangles)} triângulos · ${r.programChecks} shaders reavaliados/quadro · ${r.geometries} geometrias · ${r.textures} texturas`;
  }

  #render(s) {
    const [shadow, world, vehicle] = s.passes, c = s.census, m = s.memory;
    const pass = (label, p) => `${label} ${p.calls} · ${thousands(p.triangles)}` + (p.gpuMs == null ? '' : ` · ${fmt(p.gpuMs)} ms`);
    this.el.textContent =
      `${fmt(s.fps, 0)} FPS · média ${fmt(s.fpsAverage, 0)} · 1% pior ${fmt(s.fpsLow, 0)}\n` +
      `quadro ${fmt(s.frameMs)} ms (pior ${fmt(s.maxFrameMs, 0)})\n` +
      `CPU ${fmt(s.cpuMs, 2)} ms  física ${fmt(s.physicsMs, 2)} · mundo ${fmt(s.worldMs, 2)} · render ${fmt(s.renderMs, 2)}\n` +
      `GPU ${s.gpuMs == null ? 'n/d' : fmt(s.gpuMs, 2) + ' ms'} · gargalo: ${s.bottleneck}\n` +
      `${s.calls} draw calls · ${thousands(s.triangles)} triângulos\n` +
      `  ${pass('sombra', shadow)}\n  ${pass('cenário', world)}\n  ${pass('carros', vehicle)}\n` +
      (c ? `${c.vehicles} veículos · ${c.players} jogadores · ${c.people} pessoas · ${c.lights} luzes · ${thousands(c.objects)} objetos\n` : '') +
      `${s.geometries} geometrias · ${s.textures} texturas · ${s.programs} shaders (${s.programChecks} reavaliados/quadro)\n` +
      (m ? `vídeo ~${fmt(m.geometryMB + m.textureMB, 0)} MB (malhas ${fmt(m.geometryMB, 0)} · texturas ${fmt(m.textureMB, 0)})` : '') +
      (s.heapMB == null ? '' : ` · JS ${fmt(s.heapMB, 0)} MB`);
  }
}
