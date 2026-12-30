import { $ } from '../utils/Helpers.js';

/**
 * Aviso de conexão perdida, por cima do jogo (e da pausa): gira enquanto tenta, conta o tempo até a próxima tentativa
 * e deixa tentar na hora ou sair. O jogo continua por baixo.
 */
export class ConnectionBanner {
  constructor({ retry, leave, leaveText = () => 'Sair para o menu' }) {
    this.el = $('conexao');
    this.leaveAction = leave;
    this.leaveText = leaveText;
    this.state = null;
    this.timer = null;
    this.hideTimer = null;
    $('conexao-tentar').addEventListener('click', e => { e.currentTarget.blur(); retry(); });
    $('conexao-sair').addEventListener('click', () => this.leaveAction(this.state));
  }

  /** @param state do Reconnector (null: nada a mostrar) @param online está numa sala (senão, só o salvamento parou) */
  show(state, online) {
    clearInterval(this.timer);
    this.state = state;
    if (!state) return void (this.el.hidden = !this.el.classList.contains('ok'));
    clearTimeout(this.hideTimer);
    this.el.classList.remove('ok');
    this.el.classList.toggle('falhou', state.status === 'failed');
    this.el.hidden = false;
    this.online = online;
    $('conexao-titulo').textContent = state.status === 'failed' ? 'Não foi possível reconectar' : 'Conexão perdida';
    $('conexao-tentar').hidden = state.status === 'failed';
    $('conexao-tentar').disabled = state.status === 'trying';
    $('conexao-sair').hidden = false;
    $('conexao-sair').textContent = state.action || this.leaveText();
    this.#text();
    if (state.status === 'waiting') this.timer = setInterval(() => this.#text(), 250);
  }

  #text() {
    const s = this.state;
    if (s.status === 'failed') return void ($('conexao-texto').textContent = s.message, $('conexao-detalhe').textContent = '');
    $('conexao-texto').textContent = s.message || 'Tentando se conectar novamente…';
    const left = Math.ceil((s.nextAt - Date.now()) / 1000);
    const when = s.status === 'trying' ? `Tentativa ${s.attempt} em andamento` : s.attempt === 1 || left <= 0 ? 'Conectando…' : `Tentativa ${s.attempt} em ${left} s`;
    $('conexao-detalhe').textContent = when;
  }

  /** Voltou: confirma por dois segundos e some. */
  success() {
    clearInterval(this.timer);
    this.el.classList.remove('falhou');
    this.el.classList.add('ok');
    this.el.hidden = false;
    $('conexao-titulo').textContent = 'Conectado de novo';
    $('conexao-texto').textContent = this.online ? 'Você voltou para a sala.' : 'Seu progresso voltou a ser salvo.';
    $('conexao-detalhe').textContent = '';
    $('conexao-tentar').hidden = $('conexao-sair').hidden = true;
    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => { this.el.classList.remove('ok'); if (!this.state) this.el.hidden = true; }, 2200);
  }
}
