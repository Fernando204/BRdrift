import { $, storage } from '../utils/Helpers.js';
import { PASSWORD_HINT, deviceText, emailNotice, emailProblem, errorText, esc, eventText, isAlert, passwordProblem, whenText } from './accountText.js';
import { ResendButton, say, whileBusy } from './formTools.js';

const DISMISSED = 'brdrift.avisoEmail';     // quando o jogador disse "agora não" (por conta)
const PAGE = 10;

/** Aba Conta: dados, e-mail, senha, sessões abertas e histórico de acesso, e o aviso do menu para contas sem e-mail. */
export class AccountPanel {
  constructor(game, iface) {
    this.game = game;
    this.iface = iface;
    this.account = null;
    this.page = 0;
    this.resend = new ResendButton($('conta-reenviar'), 'Reenviar link');
    $('conta-senha-dica').textContent = PASSWORD_HINT;
    this.#bind();
  }

  #bind() {
    $('conta-email-abrir').addEventListener('click', () => this.#openForm('email'));
    $('conta-senha-abrir').addEventListener('click', () => this.#openForm('senha'));
    for (const b of $('tab-conta').querySelectorAll('[data-fechar-form]')) b.addEventListener('click', () => this.closeForm());
    $('conta-email-form').addEventListener('submit', e => { e.preventDefault(); this.#saveEmail(); });
    $('conta-senha-form').addEventListener('submit', e => { e.preventDefault(); this.#savePassword(); });
    $('conta-reenviar').addEventListener('click', () => this.#resendLink());
    $('conta-cancelar').addEventListener('click', () => this.#run($('conta-cancelar'), $('conta-email-aviso'), async () => {
      this.#setAccount(await this.game.api.cancelEmail());
      return 'Pedido cancelado. O link enviado não vale mais.';
    }));
    $('conta-sessoes').addEventListener('click', e => {
      const b = e.target.closest('button[data-sessao]');
      if (b) this.#run(b, $('conta-sessoes-aviso'), async () => {
        await this.game.api.revokeSession(b.dataset.sessao);
        await Promise.all([this.#loadSessions(), this.#loadHistory(0)]);
        return 'Sessão encerrada.';
      });
    });
    $('conta-outras').addEventListener('click', () => this.#run($('conta-outras'), $('conta-sessoes-aviso'), async () => {
      const { closed } = await this.game.api.revokeOtherSessions();
      await Promise.all([this.#loadSessions(), this.#loadHistory(0)]);
      return closed === 1 ? '1 sessão encerrada.' : `${closed} sessões encerradas.`;
    }));
    $('conta-novos').addEventListener('click', () => this.#turnPage(-1));
    $('conta-antigos').addEventListener('click', () => this.#turnPage(1));
    $('conta-recarregar').addEventListener('click', () => this.load());

    $('aviso-email-ir').addEventListener('click', () => {
      const none = this.game.session.profile?.emailStatus === 'none';
      this.iface.showTab('conta');
      if (none) this.#openForm('email');
    });
    $('aviso-email-nao').addEventListener('click', () => {
      storage.set(DISMISSED, { ...storage.get(DISMISSED, {}), [this.game.session.profile.username]: Date.now() });
      this.renderNotice(this.game.session.profile);
    });
    // voltou da caixa de entrada: o e-mail pode ter sido confirmado em outra aba
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || this.iface.screen !== 'hub' || !this.game.session.loggedIn) return;
      if (this.game.session.profile.emailStatus === 'pending') this.#loadAccount().catch(() => {});
    });
  }

  /** Aviso discreto no menu; nunca impede de jogar. */
  renderNotice(profile) {
    const mail = this.iface.mailOn;
    const kind = profile && mail ? emailNotice(profile.emailStatus, storage.get(DISMISSED, {})[profile.username]) : '';
    $('aviso-email').hidden = !kind;
    $('tabs').querySelector('[data-tab=conta]').classList.toggle('pendente', !!profile && !!mail && profile.emailStatus !== 'verified');
    if (!kind) return;
    $('aviso-email-texto').textContent = kind === 'none'
      ? 'Sua conta ainda não tem e-mail. Com ele, você recupera a senha se esquecer.'
      : 'Falta confirmar seu e-mail: abra o link que enviamos.';
    $('aviso-email-ir').textContent = kind === 'none' ? 'Adicionar e-mail' : 'Ver conta';
  }

  /** Abriu a aba: busca tudo de novo. */
  async load() {
    this.closeForm();
    $('tab-conta').scrollTop = 0;
    for (const id of ['conta-email-aviso', 'conta-senha-aviso', 'conta-sessoes-aviso', 'conta-historico-aviso']) say($(id), '');
    $('conta-erro').hidden = true;
    $('conta-carregando').hidden = !!this.account;
    $('conta-corpo').hidden = !this.account;
    try {
      await Promise.all([this.#loadAccount(), this.#loadSessions(), this.#loadHistory(0)]);
      $('conta-corpo').hidden = false;
    } catch (err) {
      $('conta-corpo').hidden = true;
      $('conta-erro').hidden = false;
      $('conta-erro-texto').textContent = errorText(err);
    }
    $('conta-carregando').hidden = true;
  }

  /** Outra conta vai entrar: nada desta pode aparecer. */
  clear() {
    this.account = null;
    this.closeForm();
    $('conta-corpo').hidden = true;
    for (const id of ['conta-sessoes', 'conta-historico']) $(id).innerHTML = '';
  }

  // ------------------------------------------------------------------ dados e e-mail
  async #loadAccount() {
    this.#setAccount(await this.game.api.account());
  }

  #setAccount(a) {
    const session = this.game.session;
    if (!session.loggedIn) return;
    this.account = a;
    if (session.profile.emailStatus !== a.emailStatus) session.set({ ...session.profile, emailStatus: a.emailStatus });
    $('conta-usuario').textContent = a.username;
    $('conta-desde').textContent = a.createdAt ? new Date(a.createdAt).toLocaleDateString('pt-BR') : 'data desconhecida';
    $('conta-entra').textContent = { username: 'nome de usuário', both: 'nome de usuário ou e-mail', email: 'e-mail' }[a.loginBy];
    $('conta-email').textContent = a.email || 'nenhum';
    $('conta-email-selo').hidden = !a.email;
    $('conta-pendente').hidden = !a.pendingEmail;
    $('conta-pendente-email').textContent = a.pendingEmail || '';
    $('conta-sem-email').hidden = !!a.email || !!a.pendingEmail;
    $('conta-email-abrir').textContent = a.email ? 'Trocar e-mail' : a.pendingEmail ? 'Usar outro e-mail' : 'Adicionar e-mail';
    $('conta-senha-data').textContent = a.passwordChangedAt ? `Última troca: ${whenText(a.passwordChangedAt)}.` : 'Você ainda não trocou a senha desta conta.';
  }

  async #saveEmail() {
    const email = $('conta-email-novo').value.trim(), password = $('conta-email-senha').value;
    const problem = emailProblem(email) || (password ? '' : 'Digite sua senha atual para confirmar que é você.');
    if (problem) return say($('conta-email-erro'), problem);
    await this.#run($('conta-email-enviar'), $('conta-email-erro'), async () => {
      this.#setAccount(await this.game.api.changeEmail(email, password));
      this.closeForm();
      this.resend.wait();
      say($('conta-email-aviso'), 'E-mail enviado. Abra o link para confirmar.', true);
      this.#loadHistory(0).catch(() => {});
    });
  }

  async #resendLink() {
    try {
      await whileBusy($('conta-reenviar'), () => this.game.api.resendEmail());
      this.resend.wait();
      say($('conta-email-aviso'), 'E-mail enviado de novo. Só o link mais recente vale.', true);
    } catch (err) {
      if (err.retryAfter) this.resend.wait(err.retryAfter);
      say($('conta-email-aviso'), errorText(err));
    }
  }

  // ------------------------------------------------------------------ senha
  async #savePassword() {
    const current = $('conta-senha-atual').value, password = $('conta-senha-nova').value, confirm = $('conta-senha-nova2').value;
    const problem = current ? passwordProblem(password, confirm) : 'Digite sua senha atual.';
    if (problem) return say($('conta-senha-erro'), problem);
    await this.#run($('conta-senha-enviar'), $('conta-senha-erro'), async () => {
      await this.game.api.changePassword(current, password, confirm);
      this.closeForm();
      say($('conta-senha-aviso'), 'Senha trocada. As outras sessões foram encerradas.', true);
      await Promise.all([this.#loadAccount(), this.#loadSessions(), this.#loadHistory(0)]).catch(() => {});
    });
  }

  // ------------------------------------------------------------------ formulários dobráveis
  #openForm(name) {
    this.closeForm();
    this.form = $(`conta-${name}-form`);
    this.form.hidden = false;
    this.opener = $(`conta-${name}-abrir`);
    this.opener.hidden = true;
    this.form.scrollIntoView({ block: 'nearest' });
    if (!document.body.classList.contains('touch')) this.form.querySelector('input:not([hidden])').focus();
  }

  /** Fecha o formulário aberto e apaga o que foi digitado (Esc e voltar). Retorna false se não havia nenhum. */
  closeForm() {
    if (!this.form) return false;
    this.form.reset();
    this.form.hidden = true;
    say(this.form.querySelector('.form-error'), '');
    this.opener.hidden = false;
    this.form = this.opener = null;
    return true;
  }

  // ------------------------------------------------------------------ sessões e histórico
  async #loadSessions() {
    const list = await this.game.api.sessions();
    $('conta-outras').hidden = !list.some(s => !s.current);
    $('conta-sessoes').innerHTML = list.map(s =>
      `<li class="${s.current ? 'esta' : ''}"><div><b>${esc(deviceText(s))}</b>` +
      `<small>${s.current ? 'Agora' : `Último uso: ${whenText(s.lastSeenAt || s.createdAt)}`} · IP ${esc(s.ip || 'desconhecido')}</small>` +
      `<small>Entrou ${whenText(s.createdAt)}${s.validUntil ? ` · vence em ${new Date(s.validUntil).toLocaleDateString('pt-BR')}` : ''}</small></div>` +
      (s.current ? '<span class="placa">Esta sessão</span>'
        : `<button class="btn-small" type="button" data-sessao="${esc(s.id)}" aria-label="Encerrar a sessão ${esc(deviceText(s))}">Encerrar</button>`) + '</li>').join('');
  }

  async #loadHistory(page) {
    const h = await this.game.api.accessHistory(Math.max(0, page), PAGE);
    this.page = h.page;
    $('conta-historico').innerHTML = h.items.length ? h.items.map(e =>
      `<li class="${isAlert(e.type) ? 'alerta' : ''}"><div><b>${esc(eventText(e.type))}</b><small>${esc(deviceText(e))} · IP ${esc(e.ip || 'desconhecido')}` +
      `${e.sessionId ? ` · sessão ${esc(e.sessionId.slice(0, 8))}${e.currentSession ? ' (esta)' : ''}` : ''}</small></div><time>${whenText(e.at)}</time></li>`).join('')
      : '<li><small>Nada registrado ainda.</small></li>';
    $('conta-paginas').hidden = h.pages < 2;
    $('conta-pagina').textContent = `${h.page + 1} de ${h.pages}`;
    $('conta-novos').disabled = h.page === 0;
    $('conta-antigos').disabled = h.page + 1 >= h.pages;
  }

  async #turnPage(delta) {
    say($('conta-historico-aviso'), '');
    try {
      await this.#loadHistory(this.page + delta);
    } catch (err) {
      say($('conta-historico-aviso'), errorText(err));
    }
  }

  /** Roda uma ação do botão e escreve o resultado (texto devolvido) ou o erro na linha ao lado. */
  async #run(button, line, action) {
    say(line, '');
    try {
      const done = await whileBusy(button, action);
      if (done) say(line, done, true);
    } catch (err) {
      say(line, errorText(err));
    }
  }
}
