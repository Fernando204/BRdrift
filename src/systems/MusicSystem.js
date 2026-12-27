import { isArena } from '../environment/maps/arena/arenas.config.js';

/**
 * Rádio do jogo: a estação é a versão das músicas (geradas por tools/musicas) e a música é a da pista, uma escolhida ou
 * aleatória. "Da pista" toca só enquanto o jogador está numa pista; as outras tocam também dentro do carro, em qualquer
 * lugar. Só a música da vez é baixada, e só na hora de tocar.
 *
 * É um <audio> comum, fora do AudioContext dos efeitos: toca enquanto baixa, sem deixar a música inteira descomprimida na
 * memória, e funciona também com o jogo aberto direto do arquivo.
 */
export const TRACK_MUSIC = Object.freeze({
  circuito: 'Volta Rápida',
  ilha: 'Maré de Lado',
  autodromo: 'Reta dos Boxes',
  inferno: 'Caldeira',
  orbita: 'Gravidade Zero',
  neon: 'Setor 9',
  show: 'Casa Cheia',
  sakura: 'Pétalas na Pista',
});

/** Estações com arquivos próprios. `gain`: as versões pesadas são gravadas bem mais altas que as originais. */
export const STATIONS = Object.freeze({
  original: { label: 'Originais', folder: '', gain: 1 },
  phonk: { label: 'Phonk', folder: 'phonk/', gain: 0.85 },
  pesado: { label: 'Phonk pesado', folder: 'phonk_pesado/', gain: 0.65 },
  batidao: { label: 'Batidão', folder: 'phonk_batidao/', gain: 0.75 },
});
/** O que o seletor de estação oferece, na ordem da tecla: as estações, todas misturadas e desligado. */
export const RADIO_STATIONS = Object.freeze({ ...Object.fromEntries(Object.entries(STATIONS).map(([id, s]) => [id, s.label])), mix: 'Tudo misturado', off: 'Desligado' });
/** O que o seletor de música oferece. */
export const RADIO_SONGS = Object.freeze({ pista: 'A da pista', random: 'Aleatória', ...TRACK_MUSIC });

const FADE_IN = 1.2, FADE_OUT = 1.8;   // s
const LEAVE = 45;                      // m: folga para sair (na divisa a música não fica ligando e desligando)
const RETRY = 8;                       // s até tentar de novo um arquivo que não carregou

/** Id da música do lugar em (x, z) no mapa, ou null. `current`: a que já toca (só sai com folga). */
export function musicAt(map, x, z, current = null) {
  if (!map) return null;
  if (map.id === 'circuito' || isArena(map.id)) return map.id;
  if (map.driftway) return map.driftway.inside(x, z, current === 'ilha' ? LEAVE : 0) ? 'ilha' : null;
  if (map.autodrome) {
    const A = map.autodrome, p = A.local(x, z), slack = current === 'autodromo' ? 30 + LEAVE : 30;
    const b = A.musicBox ||= lineBox(A.line);
    return p.u > b.u0 - slack && p.u < b.u1 + slack && p.v > b.v0 - slack && p.v < b.v1 + slack ? 'autodromo' : null;
  }
  return null;
}

function lineBox(line) {
  const b = { u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity };
  for (const p of line) b.u0 = Math.min(b.u0, p.u), b.u1 = Math.max(b.u1, p.u), b.v0 = Math.min(b.v0, p.v), b.v1 = Math.max(b.v1, p.v);
  return b;
}

const keyOf = t => t.station + '/' + t.id;

export class MusicSystem {
  /**
   * @param onStart (texto) => void: uma música começou · createAudio e random: trocados nos testes
   */
  constructor({ volume = 0.5, station = 'original', song = 'pista', onStart = null, createAudio = src => new Audio(src), random = Math.random } = {}) {
    Object.assign(this, { volume, station, song, onStart, createAudio, random });
    this.place = null;           // pista onde o jogador está
    this.current = null;         // { station, id }: a música da vez
    this.audible = false;        // o jogador está onde a música da vez toca
    this.bag = [];               // aleatória: as que ainda não tocaram nesta rodada
    this.players = new Map();    // 'estação/id' -> { audio, gain, level, retry }: a atual e as que ainda estão sumindo
  }

  get silent() { return this.volume <= 0 || this.station === 'off'; }

  /** "Maré de Lado · Batidão", ou '' sem música. */
  get title() {
    const t = this.current;
    return t ? `${TRACK_MUSIC[t.id]} · ${STATIONS[t.station].label}` : '';
  }

  setVolume(v) {
    this.volume = v;
    for (const p of this.players.values()) this.#apply(p);
  }

  setStation(station) {
    if (station === this.station || !(station in RADIO_STATIONS)) return;
    this.station = station;
    this.bag = [];
    this.#retune();
  }

  setSong(song) {
    if (song === this.song || !(song in RADIO_SONGS)) return;
    this.song = song;
    this.#retune();
  }

  /** Próxima música: na aleatória, outra sorteada; numa escolhida, a seguinte da lista; na da pista, passa para a aleatória. */
  next() {
    const ids = Object.keys(TRACK_MUSIC), at = ids.indexOf(this.song);
    this.song = at < 0 ? 'random' : ids[(at + 1) % ids.length];
    this.#retune(true);
  }

  /** Por quadro. `place`: id da pista (null: nenhuma); `inCar`: dentro de um carro; `playing`: false na pausa e com o jogo escondido. */
  update(dt, place, inCar, playing) {
    if (playing) {
      this.place = place;
      if (this.silent) this.current = null;
      else if (this.song === 'pista') {
        if (!place) this.current = null;
        else if (this.current?.id !== place) this.#tune(place);
        this.audible = !!place;
      } else {
        this.audible = !!place || !!inCar;
        const over = this.current && this.players.get(keyOf(this.current))?.audio.ended;
        if (over) this.#drop(keyOf(this.current));
        if (this.audible && (over || !this.current)) this.#tune();
      }
    }
    const now = this.current && keyOf(this.current);
    if (now && this.audible && playing && !this.players.has(now)) this.players.set(now, this.#create(this.current));
    for (const [key, p] of this.players) {
      if (!playing) {
        if (!p.audio.paused) p.audio.pause();
        continue;
      }
      const on = key === now && this.audible;
      p.level = on ? Math.min(1, p.level + dt / FADE_IN) : Math.max(0, p.level - dt / FADE_OUT);
      if (p.level <= 0 && !on) {
        if (key !== now) this.#drop(key);
        else if (!p.audio.paused) p.audio.pause();   // saiu do carro: continua de onde parou quando voltar
        continue;
      }
      this.#apply(p);
      if (p.audio.paused && !p.starting && (p.retry -= dt) <= 0) this.#play(p);
    }
  }

  /** Fim da partida: silêncio na hora. */
  stop() {
    this.place = this.current = null;
    this.audible = false;
    for (const key of this.players.keys()) this.#drop(key);
  }

  /** O jogo foi para o fundo (aba escondida, app minimizado): o quadro para de rodar, então a pausa é aqui. */
  suspend() {
    for (const p of this.players.values()) p.audio.pause();
  }

  /** Mudou a escolha: a que tocava para na hora (duas batidas juntas embolam) e a nova já fica decidida. */
  #retune(force = false) {
    const had = !!this.current || force;
    this.current = null;
    if (had && !this.silent && (this.song !== 'pista' || this.place)) this.#tune(this.song === 'pista' ? this.place : undefined);
    const now = this.current && keyOf(this.current);
    for (const key of this.players.keys()) if (key !== now) this.#drop(key);
    this.#loop(this.players.get(now)?.audio);
  }

  /** Decide a música da vez: a do id dado, a escolhida ou uma sorteada. */
  #tune(id = this.song) {
    const all = Object.keys(STATIONS), stations = this.station === 'mix' ? all : [this.station];
    if (id === 'random') this.current = this.#draw(stations);
    else this.current = { station: stations[Math.floor(this.random() * stations.length)], id };
    this.onStart?.(this.title);
  }

  /** Sorteia sem repetir até tocar todas, e nunca a mesma música duas vezes seguidas (nem em outra versão). */
  #draw(stations) {
    if (!this.bag.length) this.bag = stations.flatMap(station => Object.keys(TRACK_MUSIC).map(id => ({ station, id })));
    const fresh = this.bag.filter(t => t.id !== this.last), from = fresh.length ? fresh : this.bag;
    const pick = from[Math.floor(this.random() * from.length)];
    this.bag.splice(this.bag.indexOf(pick), 1);
    this.last = pick.id;
    return pick;
  }

  #create({ station, id }) {
    const { folder, gain } = STATIONS[station], audio = this.createAudio(`assets/music/${folder}${id}.mp3`);
    audio.preload = 'auto';
    this.#loop(audio);
    return { audio, gain, level: 0, retry: 0, starting: false };
  }

  /** Na aleatória a música acaba e vem outra; nas demais ela recomeça. */
  #loop(audio) {
    if (audio) audio.loop = this.song !== 'random';
  }

  #apply(p) {
    p.audio.volume = Math.min(1, p.level * p.level * this.volume * p.gain);
  }

  #play(p) {
    p.starting = true;
    p.retry = RETRY;             // só vale se falhar (sem rede, som ainda bloqueado pelo navegador)
    Promise.resolve(p.audio.play()).then(() => { p.retry = 0; }, err => {
      if (err?.name === 'AbortError') p.retry = 0;   // pausado antes de começar: não é falha, volta na hora
      else if (p.audio.error) p.audio.load?.();
    }).finally(() => { p.starting = false; });
  }

  #drop(key) {
    const p = this.players.get(key);
    if (!p) return;
    p.audio.pause();
    p.audio.removeAttribute?.('src');   // solta o arquivo baixado
    p.audio.load?.();
    this.players.delete(key);
  }
}
