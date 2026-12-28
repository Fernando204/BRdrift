import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { deviceText, emailNotice, emailProblem, errorText, esc, eventText, passwordProblem, waitText, whenText } from '../src/ui/accountText.js';

globalThis.location ??= { protocol: 'http:' };
const { ApiClient } = await import('../src/net/ApiClient.js');

test('e-mail: aceita endereços normais e recusa os incompletos', () => {
  for (const ok of ['ana@exemplo.com', 'a.b+c@sub.exemplo.com.br']) assert.equal(emailProblem(ok), '');
  for (const bad of ['', 'ana', 'ana@exemplo', 'ana@@exemplo.com', 'a b@exemplo.com', 'ana@exemplo.']) assert.notEqual(emailProblem(bad), '', bad);
});

test('senha nova: as mesmas regras básicas do servidor', () => {
  assert.equal(passwordProblem('drift2026x', 'drift2026x'), '');
  assert.equal(passwordProblem('cavalo verde anda', 'cavalo verde anda'), '');
  assert.match(passwordProblem('abc123', 'abc123'), /8 caracteres/);
  assert.match(passwordProblem('somenteletra', 'somenteletra'), /Misture/);
  assert.match(passwordProblem('1234567890', '1234567890'), /Misture/);
  assert.match(passwordProblem('drift2026x', 'drift2026y'), /iguais/);
});

test('tempo de espera e erros sem detalhes internos', () => {
  assert.equal(waitText(0.2), '1 s');
  assert.equal(waitText(600), '10 min');
  assert.equal(waitText(7200), '2 h');
  assert.equal(errorText({ status: 429, message: 'Calma.', retryAfter: 45 }), 'Calma. Tempo restante: 45 s.');
  assert.match(errorText({ status: 0, message: 'x' }), /internet/);
});

test('dados do aparelho são escapados e nunca aparecem vazios', () => {
  assert.equal(esc('<img src=x onerror="a()">'), '&lt;img src=x onerror=&quot;a()&quot;&gt;');
  assert.equal(esc(null), '');
  assert.equal(deviceText({ browser: 'Chrome', os: 'Windows', device: 'Computador' }), 'Chrome no Windows · Computador');
  assert.equal(deviceText({}), 'Aparelho não identificado');
  assert.equal(eventText('NOVO_TIPO'), 'Atividade na conta');
});

test('datas do histórico', () => {
  const now = new Date(2026, 11, 27, 10, 0);
  assert.equal(whenText(new Date(2026, 11, 27, 8, 5).toISOString(), now), 'hoje, 08:05');
  assert.equal(whenText(new Date(2026, 11, 26, 23, 59).toISOString(), now), 'ontem, 23:59');
  assert.equal(whenText(new Date(2026, 10, 2, 9, 0).toISOString(), now), '02/11/2026, 09:00');
  assert.equal(whenText(null, now), 'data desconhecida');
});

test('aviso de e-mail: só para quem não confirmou, e "agora não" vale 30 dias', () => {
  const now = Date.now(), day = 86_400_000;
  assert.equal(emailNotice('verified', 0, now), '');
  assert.equal(emailNotice(undefined, 0, now), '');
  assert.equal(emailNotice('none', undefined, now), 'none');
  assert.equal(emailNotice('none', now - 29 * day, now), '');
  assert.equal(emailNotice('pending', now - 31 * day, now), 'pending');
});

test('API: manda o cabeçalho contra CSRF, avisa a sessão encerrada e informa a espera', async () => {
  const api = new ApiClient(), calls = [], ended = [];
  api.onSessionEnded = e => ended.push(e.code);
  const answer = (status, body) => { globalThis.fetch = async (url, opt) => (calls.push({ url, ...opt }), { status, ok: status < 400, json: async () => body }); };
  answer(200, {});
  await api.login('ana@exemplo.com', 'x');
  assert.equal(calls[0].headers['X-BRdrift'], '1');
  assert.equal(calls[0].credentials, 'same-origin');
  assert.deepEqual(JSON.parse(calls[0].body), { login: 'ana@exemplo.com', password: 'x' });
  answer(401, { error: 'bad_credentials', message: 'Não.' });
  await assert.rejects(api.login('a', 'b'));
  assert.deepEqual(ended, [], 'senha errada não é sessão encerrada');
  answer(401, { error: 'session_expired', message: 'Venceu.' });
  await assert.rejects(api.account());
  assert.deepEqual(ended, ['session_expired']);
  answer(429, { error: 'rate_limited', message: 'Calma.', retryAfter: 33 });
  await assert.rejects(api.login('a', 'b'), e => e.retryAfter === 33);
});

test('nenhum token no armazenamento do navegador e nenhum script dentro de conta.html', () => {
  for (const f of ['src/net/ApiClient.js', 'src/conta.js', 'src/ui/AuthScreen.js']) assert.doesNotMatch(readFileSync(f, 'utf8'), /localStorage|sessionStorage|storage\.set/, f);
  const page = readFileSync('conta.html', 'utf8');
  assert.doesNotMatch(page, /<script(?![^>]*\bsrc=)|\son\w+=/i);
});
