import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { Settings } from '../src/core/Settings.js';
import { MusicSystem, RADIO_STATIONS, STATIONS, TRACK_MUSIC, musicAt } from '../src/systems/MusicSystem.js';
import { ARENA_IDS } from '../src/environment/maps/arena/arenas.config.js';
import { trackLine } from '../src/environment/maps/city/Autodrome.js';

const tick = () => new Promise(r => setTimeout(r));
function rig(options = {}) {
  const made = [], started = [];
  const music = new MusicSystem({ ...options, onStart: n => started.push(n), createAudio: src => {
    const a = { src, paused: true, volume: 1, plays: 0, play() { a.plays++, a.paused = false; return Promise.resolve(); }, pause() { a.paused = true; } };
    made.push(a);
    return a;
  } });
  const run = (place, seconds, playing = true, inCar = false) => { for (let t = 0; t < seconds; t += 0.05) music.update(0.05, place, inCar, playing); };
  return { music, made, started, run };
}

test('toda arena tem música, e todo arquivo existe', () => {
  for (const id of ARENA_IDS) assert.ok(TRACK_MUSIC[id], id);
  for (const { folder } of Object.values(STATIONS)) for (const id in TRACK_MUSIC) {
    const file = new URL(`../assets/music/${folder}${id}.mp3`, import.meta.url);
    assert.ok(existsSync(file), id);
    assert.ok(statSync(file).size < 2.5e6, `${id}: pesado demais para baixar`);
  }
});

test('lugar: circuito e arenas inteiros, cidade comum sem música', () => {
  assert.equal(musicAt({ id: 'circuito' }, 0, 0), 'circuito');
  assert.equal(musicAt({ id: 'neon' }, 500, 0), 'neon');
  assert.equal(musicAt({ id: 'salto' }, 0, 0), null);
  assert.equal(musicAt(null, 0, 0), null);
});

test('Ilha do Drift: entra na cerca, sai com folga', () => {
  const map = { id: 'rodovia', driftway: { inside: (x, _z, slack = 0) => Math.abs(x) < 200 + slack } };
  assert.equal(musicAt(map, 210, 0), null);
  assert.equal(musicAt(map, 210, 0, 'ilha'), 'ilha');
  assert.equal(musicAt(map, 260, 0, 'ilha'), null);
});

test('autódromo: a pista inteira tem música, o centro da cidade não', () => {
  const def = JSON.parse(readFileSync(new URL('../assets/maps/aurora/aurora.json', import.meta.url))).autodromo;
  const c = Math.cos(def.a), s = Math.sin(def.a);
  const map = { id: 'aurora', autodrome: { line: trackLine(def), local: (x, z) => ({ u: (x - def.cx) * c + (z - def.cz) * s, v: -(x - def.cx) * s + (z - def.cz) * c }) } };
  for (let k = 0; k < def.pista.length; k += 2) assert.equal(musicAt(map, def.pista[k] / 10, def.pista[k + 1] / 10), 'autodromo');
  assert.equal(musicAt(map, 0, 0), null);
});

test('entra aos poucos, troca cruzando e solta a anterior', async () => {
  const { music, made, started, run } = rig();
  run('circuito', 0.5); await tick();
  assert.ok(made[0].volume > 0 && made[0].volume < 0.5);
  run('circuito', 2);
  assert.equal(made[0].volume, 0.5);
  assert.equal(made[0].plays, 1);
  run('neon', 0.5); await tick();
  assert.equal(music.players.size, 2);
  run('neon', 3);
  assert.deepEqual([...music.players.keys()], ['original/neon']);
  assert.ok(made[0].paused && !made[1].paused);
  assert.deepEqual(started, ['Volta Rápida · Originais', 'Setor 9 · Originais']);
});

test('pausa e volta de onde parou; fim da partida silencia', async () => {
  const { music, made, started, run } = rig();
  run('show', 2); await tick();
  run('show', 0.2, false);
  assert.ok(made[0].paused);
  run('show', 0.2); await tick();
  assert.ok(!made[0].paused && made.length === 1 && started.length === 1);
  music.stop();
  assert.ok(made[0].paused && !music.players.size);
});

test('trocar a estação no meio da pista: a antiga para na hora e a mesma música entra na outra versão', async () => {
  const { music, made, started, run } = rig();
  run('ilha', 2, true, true); await tick();
  music.setStation('batidao');
  assert.ok(made[0].paused && !music.players.size);
  music.setStation('inexistente');
  run('ilha', 2); await tick();
  assert.equal(made[1].src, 'assets/music/phonk_batidao/ilha.mp3');
  assert.ok(!made[1].paused && made[1].loop && made.length === 2);
  assert.deepEqual(started, ['Maré de Lado · Originais', 'Maré de Lado · Batidão']);
});

test('música escolhida: toca no carro em qualquer lugar, cala a pé e volta de onde parou', async () => {
  const { music, made, run } = rig({ song: 'show' });
  run(null, 1);
  assert.equal(made.length, 0);                       // a pé na cidade
  run(null, 2, true, true); await tick();
  assert.ok(!made[0].paused && made[0].loop);
  run(null, 3);
  assert.ok(made[0].paused && music.players.size === 1);
  run(null, 0.5, true, true); await tick();
  assert.ok(!made[0].paused && made.length === 1);
  run('neon', 2, true, true);                         // entrar numa pista não troca a escolhida
  assert.equal(music.title, 'Casa Cheia · Originais');
  music.next();
  assert.equal(music.song, 'sakura');
  music.next();
  assert.equal(music.song, 'circuito');               // dá a volta na lista
});

test('aleatória e misturada: emenda uma na outra, toca as 32 sem repetir e nunca a mesma música em seguida', async () => {
  const { music, made, started, run } = rig({ station: 'mix', song: 'random' });
  for (let i = 0; i < 32; i++) {
    run(null, 0.2, true, true); await tick();
    assert.ok(!made[i].paused && !made[i].loop && made.length === i + 1);
    made[i].ended = made[i].paused = true;
  }
  assert.equal(new Set(started).size, 32);
  run(null, 0.2, true, true);
  assert.equal(music.players.size, 1);                // a que acabou foi solta
  const names = started.map(s => s.split(' · ')[0]);
  assert.ok(names.filter((n, i) => n === names[i - 1]).length <= 1);   // só o fim do saco pode obrigar a repetir
});

test('desligado: nada toca, e ligar de novo volta a tocar', async () => {
  const { music, made, run } = rig({ station: 'off', song: 'random' });
  run('neon', 1, true, true);
  assert.equal(made.length, 0);
  assert.deepEqual(Object.keys(RADIO_STATIONS).slice(-2), ['mix', 'off']);
  music.setStation('phonk');
  run('neon', 1, true, true); await tick();
  assert.match(made[0].src, /music\/phonk\//);
  music.setStation('off');
  run('neon', 1, true, true);
  assert.ok(made[0].paused && !music.players.size && !music.title);
});

test('volume zero não baixa nem anuncia nada; subir o volume começa a tocar', async () => {
  const { music, made, started, run } = rig({ volume: 0 });
  run('sakura', 1);
  assert.equal(made.length + started.length, 0);
  music.setVolume(0.4);
  run('sakura', 2); await tick();
  assert.ok(!made[0].paused && Math.abs(made[0].volume - 0.4) < 1e-9);
});

test('som bloqueado pelo navegador: tenta de novo sem insistir a cada quadro', async () => {
  let plays = 0;
  const music = new MusicSystem({ createAudio: () => ({ paused: true, volume: 1, pause() {}, play() { plays++; return Promise.reject(new Error('NotAllowedError')); } }) });
  for (let i = 0; i < 100; i++) music.update(0.05, 'inferno', false, true), await tick();
  assert.equal(plays, 1);
  for (let i = 0; i < 100; i++) music.update(0.05, 'inferno', false, true), await tick();
  assert.equal(plays, 2);
});

test('de fábrica o rádio vem misturado e aleatório', () => {
  const s = new Settings(6);
  assert.deepEqual([s.radioStation, s.radioSong], ['mix', 'random']);
});
