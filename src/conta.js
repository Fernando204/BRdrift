import { ApiClient } from './net/ApiClient.js';
import { PASSWORD_HINT, emailProblem, errorText, passwordProblem } from './ui/accountText.js';
import { say, whileBusy } from './ui/formTools.js';
import { $ } from './utils/Helpers.js';

/**
 * Página dos links de e-mail: conta.html#confirmar=CÓDIGO ou #senha=CÓDIGO. O código vem depois do # para nunca chegar
 * aos registros do servidor, e sai da barra de endereço assim que é lido. Abrir a página não confirma nada: antivírus e
 * caixas de e-mail abrem os links sozinhos, então quem confirma é o clique no botão.
 */
const api = new ApiClient();
let link = null;                 // { action: 'confirmar' | 'senha', token }

const sections = [...document.querySelectorAll('[data-passo]')];
function show(step) {
  for (const s of sections) s.hidden = s.dataset.passo !== step;
  for (const el of document.querySelectorAll('[data-erro]')) say(el, '');
}

function done(title, text) {
  link = null;
  $('pronto-titulo').textContent = title;
  $('pronto-texto').textContent = text;
  show('pronto');
}

const PROBLEMS = {
  expired_token: ['Link vencido', 'Por segurança, os links dos e-mails valem por pouco tempo.'],
  used_token: ['Link já usado', 'Cada link funciona uma vez só, e um pedido novo cancela o anterior.'],
  email_taken: ['E-mail em uso', 'Este e-mail já foi confirmado em outra conta. Entre com ela ou use outro endereço.'],
};

function problem(err) {
  const lost = err.status === 0 || err.status === 429 || err.status >= 500;      // o link continua bom: dá para tentar de novo
  const [title, text] = PROBLEMS[err.code] || (lost ? ['Não deu certo ainda', errorText(err)] : ['Link inválido', 'Confira se o endereço foi copiado inteiro do e-mail.']);
  show('problema');
  $('problema-titulo').textContent = title;
  $('problema-texto').textContent = text;
  $('tentar').hidden = !lost;
  $('novo-form').hidden = lost || err.code === 'email_taken' || !link;
  $('novo-dica').textContent = link?.action === 'senha' ? 'Enviamos se houver uma conta com esse e-mail confirmado.'
    : 'Vale para contas recém-criadas. Se você estava adicionando o e-mail a uma conta que já usa, peça outro link no jogo, em Conta.';
}

async function open() {
  const m = /^#(confirmar|senha)=([\w-]+)$/.exec(location.hash);
  if (m) {
    link = { action: m[1], token: m[2] };
    history.replaceState(null, '', location.pathname);
  }
  if (!link) {
    show('problema');
    $('problema-titulo').textContent = 'Abra pelo e-mail';
    $('problema-texto').textContent = 'Esta página só funciona pelo link que enviamos para você.';
    $('tentar').hidden = $('novo-form').hidden = true;
    return;
  }
  show('espera');
  try {
    const info = await api.inspectLink(link.token);
    link.action = info.kind === 'reset' ? 'senha' : 'confirmar';
    for (const el of document.querySelectorAll('[data-usuario]')) el.textContent = info.username;
    for (const el of document.querySelectorAll('[data-email]')) el.textContent = info.email;
    $('senha-usuario').value = info.username;
    show(link.action);
  } catch (err) {
    // o mesmo link de confirmação aberto outra vez: se já valeu para esta conta, é sucesso
    if (err.code === 'used_token' && link.action === 'confirmar') return confirm().catch(problem);
    problem(err);
  }
}

async function confirm() {
  const c = await api.confirmEmail(link.token);
  done('E-mail confirmado', c.alreadyDone ? `O e-mail ${c.email} já estava confirmado na conta ${c.username}.` : `Pronto, ${c.username}: agora você pode entrar com ${c.email}.`);
}

$('senha-dica').textContent = PASSWORD_HINT;
$('confirmar').addEventListener('click', () => whileBusy($('confirmar'), () => confirm().catch(problem)));
$('tentar').addEventListener('click', () => open());

$('senha-form').addEventListener('submit', e => {
  e.preventDefault();
  const line = $('senha-form').querySelector('[data-erro]'), password = $('senha-nova').value, again = $('senha-nova2').value;
  const wrong = passwordProblem(password, again);
  say(line, wrong);
  if (wrong) return;
  whileBusy($('senha-salvar'), async () => {
    try {
      await api.resetPassword(link.token, password, again);
      $('senha-form').reset();
      done('Senha trocada', 'Entre no jogo com a senha nova. Os outros aparelhos saíram da conta.');
    } catch (err) {
      if (err.code?.endsWith('_token')) problem(err);
      else say(line, errorText(err));
    }
  });
});

$('novo-form').addEventListener('submit', e => {
  e.preventDefault();
  const line = $('novo-form').querySelector('[data-erro]'), email = $('novo-email').value.trim(), wrong = emailProblem(email);
  say(line, wrong);
  if (wrong) return;
  whileBusy($('novo-enviar'), async () => {
    try {
      await (link.action === 'senha' ? api.forgotPassword(email) : api.resendConfirmation(email));
      say(line, 'Pedido feito. Confira a caixa de entrada e o spam.', true);
    } catch (err) {
      say(line, errorText(err));
    }
  });
});

addEventListener('hashchange', open);        // outro link do e-mail aberto nesta mesma aba
open();
