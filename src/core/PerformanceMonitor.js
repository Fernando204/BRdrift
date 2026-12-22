import { Material } from 'three';

/**
 * Medição de desempenho: tempo de quadro, CPU por etapa (física, mundo, render), GPU por passada (quando o
 * navegador expõe EXT_disjoint_timer_query_webgl2), chamadas de desenho, triângulos, memória, o que está ativo
 * no mundo e quantos shaders o Three.js reavaliou no quadro (o certo, com a cena parada, é zero).
 *
 * Só trabalha com o painel aberto (F3) ou durante um benchmark (`active`); no jogo normal cada ponto de medição
 * sai na primeira linha. Os números são resumidos em janelas de 0,5 s; a média e o 1% pior usam os últimos quadros.
 */
const SECTIONS = ['physics', 'world', 'render'];
export const PASSES = ['shadow', 'world', 'vehicle'];
const QUERY_POOL = 12;
const HISTORY = 900;            // quadros guardados para o FPS médio e o 1% pior (~10 s)
const MEMORY_EVERY = 10000;     // ms entre duas estimativas da memória de vídeo (percorre a cena)

let programChecks = 0;          // materiais que o Three.js reavaliou (só contado com o monitor ativo)
const originalKey = Material.prototype.customProgramCacheKey;
function countedKey() {
  programChecks++;
  return originalKey.call(this);
}

export class PerformanceMonitor {
  constructor(renderer) {
    this.renderer = renderer;
    this.gl = renderer.getContext();
    this.timerExt = this.gl.getExtension?.('EXT_disjoint_timer_query_webgl2') || null;
    this.queries = [];
    this.pendingQueries = [];       // [{ q, pass }]
    this.activeQuery = null;
    this.active = false;
    this.passes = null;             // contagens por passada (Renderer.passes)
    this.census = null;             // () => { vehicles, people, players, lights, objects } (o Game preenche)
    this.memoryScan = null;         // () => { geometryMB, textureMB }
    this.memory = null;
    this.history = new Float32Array(HISTORY);
    this.historyCount = 0;
    this.sectionStart = Object.fromEntries(SECTIONS.map(s => [s, 0]));
    this.window = this.#emptyWindow();
    this.lastFrameAt = 0;
    this.frameStartAt = 0;
    this.stats = null;              // último resumo (lido pelo painel)
    this.onStats = null;            // (stats) => void, chamado a cada janela
    this.windowSeconds = 0.5;
    this.windowStart = performance.now();
    this.recording = null;          // benchmark: soma de todos os quadros
    const dbg = this.gl.getExtension?.('WEBGL_debug_renderer_info');
    this.gpuName = dbg ? this.gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'desconhecida';
  }

  #emptyWindow() {
    return {
      frames: 0, frameMs: 0, maxFrameMs: 0, cpuMs: 0, physics: 0, world: 0, render: 0, calls: 0, triangles: 0, programChecks: 0,
      gpu: [0, 0, 0], gpuSamples: [0, 0, 0], passCalls: [0, 0, 0], passTriangles: [0, 0, 0],
    };
  }

  /** Liga a medição (painel aberto ou benchmark). Desligada, não há consulta de GPU nem contagem nenhuma. */
  setActive(on) {
    on = !!on || !!this.recording;
    if (this.active === on) return;
    this.active = on;
    Material.prototype.customProgramCacheKey = on ? countedKey : originalKey;
    this.window = this.#emptyWindow();
    this.windowStart = performance.now();
    this.lastFrameAt = this.historyCount = 0;
    this.memoryAt = -Infinity;
  }

  frameStart(now) {
    if (!this.active) return;
    this.frameStartAt = performance.now();
    programChecks = 0;
    if (this.lastFrameAt) {
      const ms = now - this.lastFrameAt;
      this.history[this.historyCount++ % HISTORY] = ms;
      this.window.frameMs += ms;
      if (ms > this.window.maxFrameMs) this.window.maxFrameMs = ms;
      if (this.recording) this.recording.frameTimes.push(ms);
    }
    this.lastFrameAt = now;
    this.#collectGpu();
  }

  begin(section) {
    if (!this.active) return;
    this.sectionStart[section] = performance.now();
  }

  end(section) {
    if (!this.active) return;
    const ms = performance.now() - this.sectionStart[section];
    this.window[section] += ms;
    if (this.recording) this.recording[section] += ms;
  }

  /** Envolve cada passada do Renderer (0 sombra, 1 cenário, 2 carros) com a consulta de tempo de GPU. */
  beginGpu(pass) {
    if (!this.active || !this.timerExt || this.pendingQueries.length >= QUERY_POOL) return;
    const q = this.queries.pop() || this.gl.createQuery();
    this.gl.beginQuery(this.timerExt.TIME_ELAPSED_EXT, q);
    this.activeQuery = { q, pass };
  }

  endGpu() {
    if (!this.activeQuery) return;
    this.gl.endQuery(this.timerExt.TIME_ELAPSED_EXT);
    this.pendingQueries.push(this.activeQuery);
    this.activeQuery = null;
  }

  #collectGpu() {
    const gl = this.gl;
    if (!this.timerExt || !this.pendingQueries.length) return;
    const disjoint = gl.getParameter(this.timerExt.GPU_DISJOINT_EXT);
    while (this.pendingQueries.length) {
      const { q, pass } = this.pendingQueries[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      this.pendingQueries.shift();
      if (!disjoint) {
        const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        this.window.gpu[pass] += ms;
        this.window.gpuSamples[pass]++;
        if (this.recording) this.recording.gpu[pass] += ms, this.recording.gpuSamples[pass]++;
      }
      this.queries.push(q);
    }
  }

  frameEnd() {
    if (!this.active) return;
    const w = this.window, info = this.renderer.info.render;
    const cpu = performance.now() - this.frameStartAt;
    w.cpuMs += cpu;
    w.calls += info.calls;
    w.triangles += info.triangles;
    w.programChecks += programChecks;
    w.frames++;
    if (this.passes) for (let i = 0; i < PASSES.length; i++) {
      w.passCalls[i] += this.passes[i].calls;
      w.passTriangles[i] += this.passes[i].triangles;
    }
    if (this.recording) {
      const r = this.recording;
      r.frames++, r.cpuMs += cpu, r.calls += info.calls, r.triangles += info.triangles, r.programChecks += programChecks;
      r.cpuTimes.push(cpu);
    }
    const now = performance.now();
    if (now - this.windowStart >= this.windowSeconds * 1e3) {
      if (this.memoryScan && now - this.memoryAt > MEMORY_EVERY) this.memoryAt = now, this.memory = this.memoryScan();
      this.stats = this.#summarize(w, (now - this.windowStart) / 1e3);
      this.window = this.#emptyWindow();
      this.windowStart = now;
      this.onStats?.(this.stats);
    }
  }

  #summarize(w, seconds) {
    const n = Math.max(1, w.frames), mem = this.renderer.info.memory, heap = performance.memory;
    const recent = this.history.slice(0, Math.min(HISTORY, this.historyCount)).sort();   // do quadro mais curto ao mais longo
    const worst = Math.max(1, Math.round(recent.length / 100));
    const mean = (from, to) => { let t = 0; for (let i = from; i < to; i++) t += recent[i]; return to > from ? t / (to - from) : 0; };
    const average = mean(0, recent.length), low = mean(recent.length - worst, recent.length);
    const s = {
      fps: w.frames / seconds,
      fpsAverage: average ? 1000 / average : 0,
      fpsLow: low ? 1000 / low : 0,          // média do 1% de quadros mais lentos
      frameMs: w.frameMs / n,
      maxFrameMs: w.maxFrameMs,
      cpuMs: w.cpuMs / n,
      physicsMs: w.physics / n,
      worldMs: w.world / n,
      renderMs: w.render / n,
      gpuMs: gpuTotal(w),
      passes: PASSES.map((name, i) => ({
        name, calls: Math.round(w.passCalls[i] / n), triangles: Math.round(w.passTriangles[i] / n),
        gpuMs: w.gpuSamples[i] ? w.gpu[i] / w.gpuSamples[i] : null,
      })),
      programChecks: Math.round(w.programChecks / n),
      census: this.census?.() || null,
      memory: this.memory,
      calls: Math.round(w.calls / n),
      triangles: Math.round(w.triangles / n),
      geometries: mem.geometries,
      textures: mem.textures,
      programs: this.renderer.info.programs?.length ?? 0,
      heapMB: heap ? heap.usedJSHeapSize / 1048576 : null,
    };
    s.bottleneck = bottleneck(s);
    return s;
  }

  // ------------------------------------------------------------------ benchmark
  startRecording() {
    this.recording = { frames: 0, cpuMs: 0, physics: 0, world: 0, render: 0, gpu: [0, 0, 0], gpuSamples: [0, 0, 0], calls: 0, triangles: 0, programChecks: 0, frameTimes: [], cpuTimes: [] };
    this.setActive(true);
  }

  stopRecording() {
    const r = this.recording;
    this.recording = null;
    if (!r) return null;
    const n = Math.max(1, r.frames), sorted = r.cpuTimes.slice().sort((a, b) => a - b), frames = r.frameTimes.slice().sort((a, b) => a - b);
    const pct = (arr, p) => arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * p))] : 0;
    const mem = this.renderer.info.memory, heap = performance.memory;
    return {
      frames: r.frames,
      cpuMs: r.cpuMs / n,
      cpuP95Ms: pct(sorted, 0.95),
      physicsMs: r.physics / n,
      worldMs: r.world / n,
      renderMs: r.render / n,
      gpuMs: gpuTotal(r),
      frameMs: frames.length ? frames.reduce((a, b) => a + b, 0) / frames.length : 0,
      frameP95Ms: pct(frames, 0.95),
      frameP99Ms: pct(frames, 0.99),
      frameMaxMs: frames.length ? frames[frames.length - 1] : 0,
      fps: frames.length ? 1000 * frames.length / frames.reduce((a, b) => a + b, 0) : 0,
      hitches: frames.filter(ms => ms > 33.4).length,   // quadros acima de 33 ms (abaixo de 30 fps)
      calls: Math.round(r.calls / n),
      triangles: Math.round(r.triangles / n),
      programChecks: Math.round(r.programChecks / n),
      geometries: mem.geometries,
      textures: mem.textures,
      heapMB: heap ? heap.usedJSHeapSize / 1048576 : null,
      gpu: this.gpuName,
    };
  }
}

/** Soma das passadas (média de cada uma), ou null quando o navegador não mede a GPU. */
function gpuTotal(w) {
  let total = null;
  for (let i = 0; i < PASSES.length; i++) if (w.gpuSamples[i]) total = (total || 0) + w.gpu[i] / w.gpuSamples[i];
  return total;
}

/** Indica o provável gargalo: a GPU quando ela leva mais que a CPU para concluir o quadro. */
function bottleneck(s) {
  const budget = 16.7;
  if (s.gpuMs != null && s.gpuMs > s.cpuMs && s.gpuMs > budget * 0.8) return 'GPU';
  if (s.cpuMs > budget * 0.8) return 'CPU';
  if (s.frameMs > budget * 1.2) return s.gpuMs == null ? 'GPU?' : 'sincronização';
  return 'ok';
}
