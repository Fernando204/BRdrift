/** Textos e conferências das telas de conta (entrada, aba Conta e a página dos links de e-mail). Sem DOM: dá para testar. */
export const PASSWORD_HINT = '8 caracteres ou mais, misturando letras com números ou símbolos. Uma frase com 15 ou mais também serve.';

/** Escapa um texto para HTML (nomes de aparelho e endereços vêm de fora). */
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** O que está errado no endereço, ou ''. Só pega enganos de digitação: quem decide é o servidor. */
export function emailProblem(email) {
  if (!email) return 'Digite seu e-mail.';
  return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email) ? '' : 'Confira o e-mail: ele deve ser como nome@exemplo.com.';
}

/** O que está errado na senha nova, ou ''. As mesmas regras básicas do servidor, para avisar antes de enviar. */
export function passwordProblem(password, confirmation) {
  if (password.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  if (password.length < 15 && (/^\p{L}+$/u.test(password) || !/\p{L}/u.test(password))) return 'Misture letras com números ou símbolos (ou use uma frase com 15 caracteres ou mais).';
  return password === confirmation ? '' : 'As duas senhas não são iguais.';
}

/** Tempo de espera: "45 s", "12 min", "2 h". */
export function waitText(seconds) {
  const s = Math.max(1, Math.ceil(seconds));
  return s < 100 ? `${s} s` : s < 5400 ? `${Math.ceil(s / 60)} min` : `${Math.ceil(s / 3600)} h`;
}

/** Mensagem de um erro da API, com a espera quando o servidor pediu calma. */
export function errorText(err) {
  if (err.status === 0) return 'Sem resposta do servidor. Confira a internet e tente de novo.';
  return err.retryAfter ? `${err.message} Tempo restante: ${waitText(err.retryAfter)}.` : err.message;
}

/** Aparelho de uma sessão: "Chrome no Windows 10 ou 11 · Computador". */
export function deviceText({ device, browser, os }) {
  const app = browser && os ? `${browser} no ${os}` : browser || os;
  return [app, device].filter(Boolean).join(' · ') || 'Aparelho não identificado';
}

const EVENTS = {
  SIGNUP: 'Conta criada',
  LOGIN: 'Entrada na conta',
  LOGIN_FAILED: 'Tentativa com senha errada',
  LOGOUT: 'Saída da conta',
  SESSION_EXPIRED: 'Sessão vencida',
  SESSION_REVOKED: 'Sessão encerrada',
  EMAIL_CHANGE_REQUESTED: 'Pedido de e-mail novo',
  EMAIL_CONFIRMED: 'E-mail confirmado',
  EMAIL_CHANGED: 'E-mail trocado',
  PASSWORD_RESET_REQUESTED: 'Pedido de senha nova',
  PASSWORD_RESET: 'Senha refeita pelo e-mail',
  PASSWORD_CHANGED: 'Senha trocada',
};
const ALERTS = new Set(['LOGIN_FAILED', 'PASSWORD_RESET', 'PASSWORD_CHANGED', 'EMAIL_CHANGED']);
export const eventText = type => EVENTS[type] || 'Atividade na conta';
/** Vale a pena o dono olhar com atenção? */
export const isAlert = type => ALERTS.has(type);

/** "hoje, 14:32", "ontem, 09:10" ou "12/03/2026, 09:10". */
export function whenText(iso, now = new Date()) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return 'data desconhecida';
  const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${days === 0 ? 'hoje' : days === 1 ? 'ontem' : d.toLocaleDateString('pt-BR')}, ${time}`;
}

const NOTICE_PAUSE = 30 * 86_400_000;
/** Aviso do menu para contas sem e-mail confirmado: 'none', 'pending' ou '' (não mostrar). "Agora não" vale 30 dias. */
export function emailNotice(status, dismissedAt = 0, now = Date.now()) {
  if (status !== 'none' && status !== 'pending') return '';
  return now - dismissedAt < NOTICE_PAUSE ? '' : status;
}
