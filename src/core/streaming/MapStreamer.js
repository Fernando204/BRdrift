import { Cancelled, Pacer } from './Pacer.js';

/** A que distância (m) da boca de um túnel, e quanto antes de chegar nela (s), o mapa do outro lado começa a ser preparado. */
const REACH = 2500, HORIZON = 45, CLOSE = 260;
/** Longe assim (m) de todo túnel, sem voltar, o que estava sendo preparado é abandonado. */
const GIVE_UP = 1100, GIVE_UP_AFTER = 4;
/** m de um quadro para o outro que só um salto de posição faz (a chegada já prepara mais do que isso em volta). */
const LEAP = 150;
const WATCH_EVERY = 0.25;              // s entre duas previsões
const TARGET_MS = 1000 / 60;           // o quadro que a preparação não pode estourar

/**
 * Prepara mapas antes da hora e guarda os visitados há pouco.
 *
 * - watch(): vê para que túnel o carro vai (distância, velocidade e direção) e começa a montar o mapa do outro lado em segundo
 *   plano, em fatias de poucos ms por quadro (Pacer.js): dados, malhas e colisões; depois a GPU (GpuWarmer.js).
 * - take(): entrega o mapa. Pronto: na hora. Pela metade: termina na frente, de onde estava. Nem começado: monta agora.
 * - leapt(), settle(): o jogador foi levado para longe com o mapa ainda indo para a GPU: o que se vê do novo lugar passa à frente.
 * - park(): o mapa de onde o jogador saiu fica guardado, fora da cena. Os usados há mais tempo saem quando passam do número ou da
 *   memória permitidos.
 *
 * Só uma montagem por vez. O que ela muda de global (`place`) volta ao lugar entre uma fatia e outra.
 */
export class MapStreamer {
  /**
   * @param host {
   *   create(id, pacer, from): monta o mapa; free(map): descarta; ready(map): hora do dia e detalhe das opções de agora;
   *   canStream(id): mapas que podem ser preparados e guardados; place(id): global do mapa ativo; warmer: GpuWarmer;
   *   sleep(map), wake(map): entra e sai do estacionamento; keepShaders()
   * }
   */
  constructor(host, { memoryGb = navigator.deviceMemory || 4 } = {}) {
    this.host = host;
    this.limits = memoryGb >= 8 ? { maps: 2, bytes: 850e6 } : memoryGb >= 4 ? { maps: 1, bytes: 400e6 } : { maps: 0, bytes: 0 };
    this.parked = new Map();           // id -> { map, bytes }, do usado há mais tempo para o mais recente
    this.job = null;                   // montagem em andamento: { id, pacer, promise, map, essential, rest }
    this.partial = new WeakSet();      // mapas que ainda não foram inteiros à GPU (só o que se via na chegada)
    this.ready = new WeakMap();        // mapa -> { x, z } em volta de onde ele já pode aparecer sem travar (ausente: em qualquer lugar)
    this.active = null;                // mapa na tela
    this.seen = null;                  // onde o jogador estava no quadro anterior: { map, x, z }
    this.trash = [];                   // mapas à espera do descarte (um por vez, num quadro folgado)
    this.timer = 0;
    this.away = 0;
    this.log = [];                     // o que cada mapa custou (report)
  }

  // ------------------------------------------------------------------ previsão
  /** Mapa a que o carro está chegando, ou null. state: { x, z, vx, vz }. */
  predict(map, state) {
    let best = null;
    for (const t of map?.tunnels || []) {
      if (!this.host.canStream(t.to)) continue;
      const dx = t.x - state.x, dz = t.z - state.z, d = Math.hypot(dx, dz) || 1;
      if (d > REACH) continue;
      const closing = (state.vx * dx + state.vz * dz) / d, eta = closing > 0.5 ? d / closing : Infinity;
      if (!(d < CLOSE && closing > -3) && eta > HORIZON) continue;
      const score = Math.min(eta, d / 6);
      if (!best || score < best.score) best = { id: t.to, score, d, eta };
    }
    return best;
  }

  watch(dt, map, state) {
    if ((this.timer -= dt) > 0) return;
    this.timer = WATCH_EVERY;
    if (this.job?.held && !this.job.taken) return;                                // a viagem já foi pedida (begin)
    const next = this.predict(map, state), job = this.job;
    this.eta = next?.eta ?? Infinity;
    if (next) {
      this.away = 0;
      if (job?.id === next.id || this.#kept(next.id)) return;
      if (job?.taken && next.eta > 15) return;                                    // a cidade de agora ainda está indo para a GPU: dá tempo
      if (job && !job.taken && this.#distance(map, job.id) < next.d) return;       // entre dois túneis: vale o mais perto
      this.prepare(next.id, next);
    } else if (job && !job.taken && this.#distance(map, job.id) > GIVE_UP && (this.away += WATCH_EVERY) > GIVE_UP_AFTER) this.#drop();
  }

  /** Guardado e inteiro. */
  #kept(id) {
    const e = this.parked.get(id);
    return !!e && !this.partial.has(e.map);
  }

  #distance(map, id) {
    const s = this.host.position(), t = map?.tunnels?.find(q => q.to === id);
    return t ? Math.hypot(t.x - s.x, t.z - s.z) : Infinity;
  }

  /** Começa a preparar um mapa em segundo plano. wide: o jogador não vai chegar pelo túnel (voo): prepara para qualquer lugar. */
  prepare(id, wanted = null, wide = false) {
    if (this.job?.id === id || this.active?.id === id || this.#kept(id) || !this.host.canStream(id)) return;
    this.#drop();
    const kept = this.parked.get(id)?.map;                // o jogador saiu dele antes de ele ir inteiro à GPU: só falta isso
    this.parked.delete(id);
    this.#start(id, this.active?.id ?? null, true, wanted, kept, wide);
  }

  /** A viagem para `id` acabou de ser pedida: começa a montar já, enquanto a tela escurece. take() entrega. wide: ver prepare(). */
  begin(id, wide = false) {
    this.wide = wide;
    if (this.job?.id === id) {
      if (!this.job.essential) this.job.wide ||= wide, this.job.pacer.background && this.job.pacer.boost();
      return;
    }
    if (this.active?.id === id || this.parked.has(id) || !this.host.canStream(id)) return;
    this.#drop();
    this.#start(id, this.active?.id ?? null, false, null, null, wide).held = true;
  }

  // ------------------------------------------------------------------ saltos de posição
  /** Uma vez por quadro, com o jogador no mapa ativo: ele foi levado para onde o mapa ainda não pode aparecer sem travar? */
  leapt({ x, z }) {
    const map = this.active, ready = map && this.partial.has(map) && this.ready.get(map);
    const was = this.seen?.map === map ? this.seen : ready;       // acabou de entrar: conta de onde a chegada foi preparada
    this.seen = { map, x, z };
    return !!ready && Math.hypot(x - was.x, z - was.z) > LEAP;
  }

  /** Leva já à GPU o que se vê de `at` { x, z, h }; o resto do mapa continua depois, em segundo plano. */
  settle(at) {
    const map = this.active;
    this.#drop();
    const job = this.#start(map.id, null, false, null, map, false, at);
    job.taken = true;
    return job.ready;
  }

  // ------------------------------------------------------------------ montagem
  #start(id, from, background, wanted = null, kept = null, wide = false, spot = null) {
    const host = this.host, pacer = new Pacer({ background, guard: { enter: () => host.place(id), leave: () => host.place(this.active?.id) } });
    const job = this.job = { id, from, pacer, wanted, wide, map: kept, done: false, taken: false, began: performance.now(), background };
    job.ready = new Promise((resolve, reject) => (job.resolve = resolve, job.reject = reject));
    job.ready.catch(() => {});
    job.finished = pacer.job(async () => {
      const map = job.map = kept || await host.create(id, pacer, from);
      job.built = performance.now();
      host.ready(map);
      const at = spot || this.#arrival(map, from);
      if (map.settle) await pacer.drive(map.settle(host.eyes(at), at), 'chegada');
      host.warmer.pacer = pacer;
      const rest = await pacer.drive(host.warmer.essential(map.group, { ...at, h: job.wide ? undefined : at.h, y: map.terrain?.heightAt(at.x, at.z) ?? 0 }), 'gpu');
      job.essential = performance.now();
      this.partial.add(map);
      job.wide ? this.ready.delete(map) : this.ready.set(map, { x: at.x, z: at.z });
      host.keepShaders();
      job.resolve(map);
      this.#record(job);
      pacer.background = true;                 // o resto espera a vez dele, com o mapa já na tela ou ainda não
      await pacer.drive(rest, 'gpu: resto');
      this.partial.delete(map);
      host.keepShaders();
    }).catch(err => {
      if (!(err instanceof Cancelled)) console.warn('streaming:', id, err);
      job.failed = err;
      job.reject(err);
    }).finally(() => {
      job.done = true;
      if (this.job === job) this.job = null;
      if (job.taken || !job.map) return;
      if (job.failed) this.trash.push(job.map);
      else this.#store(job.map);               // pronto antes de o jogador chegar: espera guardado
    });
    return job;
  }

  #arrival(map, from) {
    return map.tunnelArrival?.(from) || { x: map.start?.[0] ?? 0, z: map.start?.[1] ?? 0 };
  }

  #record(job) {
    const p = job.pacer, r = Math.round;
    this.log.push({ mapa: job.id, segundo_plano: job.background, trabalho_ms: r(p.worked), montar_s: +((job.built - job.began) / 1000).toFixed(2), pronto_s: +((job.essential - job.began) / 1000).toFixed(2), maior_etapa_ms: r(p.longest), onde: p.longestAt, etapas_longas: p.slow });
    if (this.log.length > 30) this.log.shift();
  }

  /** Abandona o que está sendo preparado. */
  #drop() {
    const job = this.job;
    if (!job) return;
    this.job = null;
    job.pacer.cancel();
  }

  /**
   * O mapa `id`, para entrar em cena agora: { map, warm }. warm: a GPU já tem tudo o que aparece na chegada.
   * @param from mapa de onde o jogador vem
   */
  async take(id, from) {
    const { wide = false } = this;
    this.wide = false;
    const kept = this.parked.get(id);
    if (kept && this.partial.has(kept.map)) {            // termina de levar à GPU o que se vê desta chegada
      this.#drop();
      this.parked.delete(id);
      this.host.wake(kept.map);
      this.#start(id, from, false, null, kept.map, wide);
    } else if (kept) {
      this.parked.delete(id);
      this.host.wake(kept.map);
      this.host.ready(kept.map);
      this.host.place(id);
      const at = this.#arrival(kept.map, from);          // guardado olhando para outro túnel: monta o que falta em volta deste
      if (kept.map.settle) await new Pacer().job(p => p.run(kept.map.settle(this.host.eyes(at), at)));
      this.log.push({ mapa: id, guardado: true });
      return { map: kept.map, warm: true };
    }
    let job = this.job;
    if (job && job.id !== id) this.#drop(), job = null;
    if (!job) job = this.#start(id, from, false, null, null, wide);
    else if (!job.essential) job.pacer.boost();
    job.taken = true;
    try { await job.ready; } catch (err) {
      if (job.map) this.trash.push(job.map);
      throw err;
    }
    if (wide && !job.wide && !job.done) job.pacer.boost(), await job.finished;       // preparado para o túnel, mas ele chega de outro jeito: leva o resto já
    this.host.ready(job.map);                  // a hora do dia pode ter mudado desde então
    return { map: job.map, warm: true };
  }

  /** take() que não faz esperar: o mapa já está pronto? */
  isReady(id) {
    return this.parked.has(id) || (this.job?.id === id && !!this.job.essential);
  }

  // ------------------------------------------------------------------ guardados
  /** O mapa que acabou de sair da tela: fica guardado, se couber. */
  park(map) {
    if (this.job?.map === map) this.job.pacer.cancel(), this.job = null;       // ainda levava o resto dele à GPU
    if (!this.host.canStream(map.id)) return void this.trash.push(map);
    this.#store(map);
  }

  #store(map) {
    this.host.sleep(map);
    this.parked.delete(map.id);
    this.parked.set(map.id, { map, bytes: weigh(map.group) });
    let bytes = 0;
    for (const e of this.parked.values()) bytes += e.bytes;
    for (const [id, e] of this.parked) {
      if (this.parked.size <= this.limits.maps && bytes <= this.limits.bytes) break;
      if (id === map.id && this.parked.size === 1 && this.limits.maps > 0) break;       // o último sempre fica: é a volta pelo mesmo túnel
      this.parked.delete(id), bytes -= e.bytes, this.trash.push(e.map);
    }
  }

  /** Solta tudo o que não está na tela (fim da partida, memória curta). */
  clear() {
    this.#drop();
    for (const e of this.parked.values()) this.trash.push(e.map);
    this.parked.clear();
  }

  // ------------------------------------------------------------------ por quadro
  /** Antes de o jogo desenhar. spent: ms que este quadro já gastou; frame: ms do quadro anterior inteiro. */
  tick(spent, frame) {
    if (this.trash.length && !this.job) return this.host.free(this.trash.shift());
    const job = this.job;
    if (!job?.pacer.background) return;
    // o que sobra do quadro, entre 2 e 9 ms; perto da boca do túnel, terminar vale mais do que um quadro a mais por segundo
    const slack = TARGET_MS - Math.max(spent * 2, Math.min(frame, 40) * 0.6), soon = this.eta < 8;
    job.pacer.tick(job.taken ? 2 : Math.max(soon ? 5 : 2.5, Math.min(9, slack)));
  }

  /** Números para o painel de desempenho e os testes. */
  report() {
    return {
      preparando: this.job && !this.job.done ? { mapa: this.job.id, etapa: this.job.pacer.label, pronto: !!this.job.essential } : null,
      guardados: [...this.parked].map(([id, e]) => ({ mapa: id, mb: Math.round(e.bytes / 1e6) })),
      descartar: this.trash.length, mapas: this.log,
    };
  }
}

/** Memória (bytes) das geometrias e texturas de um cenário; a das geometrias conta em dobro (navegador e GPU). */
export function weigh(root) {
  const seen = new Set();
  let bytes = 0;
  const array = a => { a = a?.data ?? a; if (a?.array && !seen.has(a.array)) seen.add(a.array), bytes += a.array.byteLength * 2; };
  root.traverse(o => {
    if (!o.geometry) return;
    for (const k in o.geometry.attributes) array(o.geometry.attributes[k]);
    array(o.geometry.index), array(o.instanceMatrix), array(o.instanceColor);
    for (const m of [].concat(o.material)) for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'alphaMap', 'lightMap']) {
      const image = m?.[k]?.image;
      if (image?.width && !seen.has(image)) seen.add(image), bytes += image.width * image.height * 4 * 1.33;
    }
  });
  return bytes;
}
