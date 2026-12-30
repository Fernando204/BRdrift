import { $ } from '../utils/Helpers.js';
import { PASSWORD_HINT, emailProblem, errorText, passwordProblem } from './accountText.js';
import { ResendButton, say, whileBusy } from './formTools.js';

const TABS = ['login', 'register'];
const FIRST = { login: 'auth-user', register: 'reg-user', forgot: 'forgot-email', sent: 'sent-main' };

/**
 * Tela de entrada: entrar, criar conta, "esqueci minha senha" e o aviso de e-mail enviado.
 * A senha digitada no cadastro fica só na memória, para o "Já confirmei" entrar sem digitar de novo; some ao sair da tela.
 */
export class AuthScreen {
  constructor(game, iface) {
    this.game = game;
    this.iface = iface;
    this.view = 'login';
    this.pending = null;            // { kind: 'signup' | 'forgot', email, password }
    this.resend = new ResendButton($('sent-resend'));
    $('reg-hint').textContent = PASSWORD_HINT;
    this.#bind();
  }

  #bind() {
    $('auth-tabs').addEventListener('click', e => {
      const b = e.target.closest('button[data-mode]');
      if (b) this.go(b.dataset.mode);
    });
    this.#form('auth-form', 'auth-error', 'auth-submit', () => this.#login());
    this.#form('reg-form', 'reg-error', 'reg-submit', () => this.#register());
    this.#form('forgot-form', 'forgot-error', 'forgot-submit', () => this.#forgot());
    $('auth-forgot').addEventListener('click', () => {
      if ($('auth-user').value.includes('@')) $('forgot-email').value = $('auth-user').value.trim();
      this.go('forgot');
    });
    for (const id of ['forgot-back', 'sent-back']) $(id).addEventListener('click', () => this.go('login'));
    $('sent-main').addEventListener('click', () => this.#confirmed());
    $('sent-resend').addEventListener('click', () => this.#resend());
    $('auth-offline').addEventListener('click', () => this.game.enterOffline());
  }

  #form(id, errorId, buttonId, submit) {
    $(id).addEventListener('submit', async e => {
      e.preventDefault();
      say($(errorId), '');
      say($('auth-notice'), '');
      await whileBusy($(buttonId), async () => {
        try {
          const problem = await submit();
          if (problem) say($(errorId), problem);
        } catch (err) {
          say($(errorId), errorText(err));
        }
      });
    });
  }

  /** Abre a tela. status: linha fixa (servidor fora do ar); notice: por que o jogador voltou para cá. */
  open(status, offlineAvailable, notice) {
    $('auth-status').textContent = status;
    $('auth-offline').hidden = !offlineAvailable;
    $('auth-offline').textContent = this.game.offline?.saved ? 'Jogar sem internet na conta deste aparelho' : 'Jogar offline (sem salvar progresso)';
    this.go(TABS.includes(this.view) ? this.view : 'login');
    say($('auth-notice'), notice);
  }

  /** Esquece a senha guardada na memória e a que ficou nos campos. */
  clear() {
    this.pending = null;
    for (const id of ['auth-pass', 'reg-pass', 'reg-pass2']) $(id).value = '';
  }

  go(view) {
    this.view = view;
    for (const el of $('screen-auth').querySelectorAll('[data-view]')) el.hidden = el.dataset.view !== view;
    $('auth-tabs').hidden = !TABS.includes(view);
    for (const b of $('auth-tabs').children) {
      b.classList.toggle('on', b.dataset.mode === view);
      b.setAttribute('aria-selected', String(b.dataset.mode === view));
    }
    for (const id of ['auth-error', 'reg-error', 'forgot-error', 'sent-error', 'auth-notice']) say($(id), '');
    if (view !== 'sent') this.pending = null;
    // no celular o foco automático abriria o teclado por cima da tela inteira
    if (!document.body.classList.contains('touch')) setTimeout(() => this.iface.screen === 'auth' && $(FIRST[this.view]).focus(), 50);
  }

  /** Volta para "Entrar" a partir da recuperação ou do aviso de e-mail. Retorna false se já está nas abas. */
  back() {
    if (TABS.includes(this.view)) return false;
    this.go('login');
    return true;
  }

  /** Campo que o controle seleciona primeiro. */
  get firstField() { return '#' + FIRST[this.view]; }

  async #login() {
    const login = $('auth-user').value.trim(), password = $('auth-pass').value;
    if (!login || !password) return this.iface.mailOn ? 'Preencha o e-mail ou usuário e a senha.' : 'Preencha o nome de usuário e a senha.';
    try {
      await this.game.authenticate(login, password);
    } catch (err) {
      if (err.code !== 'email_not_verified') throw err;
      this.#sent({ kind: 'signup', email: login, password });
      say($('sent-error'), err.message);
    }
  }

  async #register() {
    const username = $('reg-user').value.trim(), email = $('reg-email').value.trim(), password = $('reg-pass').value, confirm = $('reg-pass2').value;
    if (!/^[A-Za-z0-9_.-]{3,20}$/.test(username)) return 'O nome deve ter de 3 a 20 caracteres: letras, números, ponto, hífen ou _.';
    const mail = this.iface.mailOn;
    const problem = (mail && emailProblem(email)) || passwordProblem(password, confirm);
    if (problem) return problem;
    const { status } = await this.game.api.register(username, mail ? email : undefined, password, confirm);
    if (status === 'ready') {                     // sem confirmação de e-mail: a conta já vale, entra direto
      $('auth-user').value = username;
      try {
        await this.game.authenticate(username, password);
      } catch (err) {                             // a conta existe: "Criar conta" de novo diria que o nome está em uso
        this.go('login');
        say($('auth-error'), `Conta criada, mas não deu para entrar agora. ${errorText(err)}`);
      }
      return;
    }
    this.#sent({ kind: 'signup', email, password });
    this.resend.wait();
  }

  async #forgot() {
    const email = $('forgot-email').value.trim(), problem = emailProblem(email);
    if (problem) return problem;
    await this.game.api.forgotPassword(email);
    this.#sent({ kind: 'forgot', email });
    this.resend.wait();
  }

  #sent(pending) {
    const signup = pending.kind === 'signup';
    this.go('sent');
    this.pending = pending;
    for (const id of ['auth-pass', 'reg-pass', 'reg-pass2']) $(id).value = '';
    $('sent-title').textContent = signup ? 'Confirme seu e-mail' : 'Confira seu e-mail';
    $('sent-email').textContent = pending.email;
    $('sent-text').textContent = signup
      ? 'Abra o link que enviamos para liberar a conta. Ele vale por 24 horas e pode estar na caixa de spam.'
      : 'Se houver uma conta com esse e-mail confirmado, o link para criar uma senha nova chega em instantes. Ele vale por 30 minutos.';
    $('sent-main').textContent = signup ? 'Já confirmei' : 'Voltar para entrar';
    $('sent-back').hidden = !signup;
  }

  async #confirmed() {
    if (this.pending?.kind !== 'signup') return this.go('login');
    const { email, password } = this.pending;
    say($('sent-error'), '');
    await whileBusy($('sent-main'), async () => {
      try {
        await this.game.authenticate(email, password);
      } catch (err) {
        say($('sent-error'), err.code === 'email_not_verified' ? 'O e-mail ainda não foi confirmado. Abra o link que enviamos.' : errorText(err));
      }
    });
  }

  async #resend() {
    const p = this.pending;
    if (!p) return;
    say($('sent-error'), '');
    try {
      await whileBusy($('sent-resend'), () => (p.kind === 'signup' ? this.game.api.resendConfirmation(p.email) : this.game.api.forgotPassword(p.email)));
      this.resend.wait();
      say($('sent-error'), 'E-mail enviado de novo. Só o link mais recente vale.', true);
    } catch (err) {
      if (err.retryAfter) this.resend.wait(err.retryAfter);
      say($('sent-error'), errorText(err));
    }
  }
}
