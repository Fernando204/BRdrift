import test from 'node:test';
import assert from 'node:assert/strict';
import { Reconnector, RETRY_DELAYS } from '../src/net/Reconnector.js';
import { MultiplayerClient, HEARTBEAT } from '../src/net/MultiplayerClient.js';

const settle = () => new Promise(r => setImmediate(r));

function rig() {
  const log = [], r = { timers: [], done: 0, log };
  r.rec = new Reconnector({
    onState: s => log.push(s && s.status), onDone: () => r.done++, now: () => 0,
    setTimer: (f, ms) => { const t = { f, ms }; r.timers.push(t); return t; },
    clearTimer: t => { r.timers = r.timers.filter(x => x !== t); },
  });
  r.fire = async () => { const t = r.timers.shift(); t.f(); await settle(); return t.ms; };
  return r;
}

test('reconexão: insiste com esperas cada vez maiores até voltar', async () => {
  const r = rig();
  let left = 9;
  r.rec.start(async () => { if (left-- > 0) throw new Error('sem rede'); });
  const waits = [];
  while (r.rec.active) waits.push(await r.fire());
  assert.deepEqual(waits.slice(0, RETRY_DELAYS.length), RETRY_DELAYS);
  assert.equal(waits.at(-1), RETRY_DELAYS.at(-1), 'a espera para de crescer');
  assert.equal(r.done, 1);
  assert.equal(r.log.at(-1), null, 'o aviso some');
});

test('reconexão: "tentar agora" não abre duas tentativas, e sair ignora a que estava em andamento', async () => {
  const r = rig();
  let calls = 0, release;
  r.rec.start(() => { calls++; return new Promise(res => { release = res; }); });
  r.rec.retryNow();
  r.rec.retryNow();
  assert.equal(calls, 1);
  assert.equal(r.timers.length, 0, 'a espera foi cancelada');
  r.rec.stop();
  release();
  await settle();
  assert.equal(r.done, 0);
  assert.equal(r.rec.active, false);
});

test('reconexão: erro definitivo (sala encerrada, sessão expirada) para de tentar e explica', async () => {
  const r = rig();
  r.rec.start(async () => { throw Object.assign(new Error('A sala foi encerrada'), { fatal: true }); });
  await r.fire();
  assert.equal(r.rec.state.status, 'failed');
  assert.equal(r.rec.state.message, 'A sala foi encerrada');
  assert.equal(r.timers.length, 0);
});

class FakeSocket {
  static OPEN = 1;
  constructor() { this.readyState = 0; this.sent = []; FakeSocket.last = this; }
  send(text) { this.sent.push(JSON.parse(text)); }
  close() { this.readyState = 3; }
  open() { this.readyState = 1; this.onopen(); }
  message(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
}

async function inRoom(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const real = performance.now;
  let clock = 0;
  performance.now = () => clock;
  const before = [globalThis.WebSocket, globalThis.location];
  globalThis.WebSocket = FakeSocket;
  globalThis.location = { protocol: 'http:', host: 'x', pathname: '/' };
  t.after(() => { performance.now = real; [globalThis.WebSocket, globalThis.location] = before; });
  const mp = new MultiplayerClient(), lost = [];
  mp.onDisconnect = (message, kicked) => lost.push(kicked);
  const join = mp.join('global');
  const ws = FakeSocket.last;
  ws.open();
  await Promise.resolve(); await Promise.resolve();
  ws.message({ t: 'welcome', you: 'a', room: { id: 'global', map: 'salto' }, players: [] });
  await join;
  const pass = (ms, reply) => { for (let i = 0; i < ms; i += HEARTBEAT.tick) { clock += HEARTBEAT.tick; t.mock.timers.tick(HEARTBEAT.tick); if (reply && ws.sent.at(-1)?.t === 'ping') ws.message({ t: 'pong' }); } };
  return { mp, ws, lost, pass, jump: ms => { clock += ms; t.mock.timers.tick(HEARTBEAT.tick); } };
}

test('multiplayer: rede muda (nada fecha a conexão) é percebida em poucos segundos', async t => {
  const { mp, lost, pass } = await inRoom(t);
  pass(60000, true);
  assert.equal(lost.length, 0, 'com resposta, a conexão fica');
  assert.ok(mp.inRoom);
  pass(HEARTBEAT.every + HEARTBEAT.timeout + 2000, false);
  assert.deepEqual(lost, [false]);
  assert.equal(mp.inRoom, false);
});

test('multiplayer: o jogo travado carregando não conta como queda; check() encurta o prazo', async t => {
  const { mp, lost, pass, jump } = await inRoom(t);
  pass(HEARTBEAT.every, false);      // perguntou
  jump(40000);                        // 40 s sem rodar (mapa carregando): a resposta está na fila
  assert.equal(lost.length, 0);
  FakeSocket.last.message({ t: 'pong' });
  mp.check();
  pass(4000, false);
  assert.equal(lost.length, 1);
});

test('multiplayer: conta aberta em outra janela não é queda; sair de propósito não avisa', async t => {
  const a = await inRoom(t);
  a.ws.message({ t: 'kicked', message: 'Sua conta entrou em outra janela.' });
  a.ws.onclose();
  assert.deepEqual(a.lost, [true]);
  const b = new MultiplayerClient();
  let told = 0;
  b.onDisconnect = () => told++;
  const j = b.join('global');
  FakeSocket.last.open();
  await Promise.resolve(); await Promise.resolve();
  FakeSocket.last.message({ t: 'welcome', you: 'a', room: { id: 'global' }, players: [] });
  await j;
  b.disconnect();
  assert.equal(told, 0);
});
