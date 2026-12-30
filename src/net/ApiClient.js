import { appBridge } from '../platform/AppBridge.js';

/**
 * Cliente da API REST do servidor (Spring Boot). A sessão vai num cookie HttpOnly, que o
 * navegador envia sozinho; o JavaScript nunca vê o token.
 */
export class ApiError extends Error {
  /** retryAfter: segundos a esperar quando o servidor recusou por excesso de tentativas (429). */
  constructor(status, code, message, retryAfter = 0) {
    super(message);
    this.retryAfter = retryAfter;
    this.status = status;
    this.code = code;
  }
}

/** Os pedidos de um carro (oficina, combustível, nitro) levam o id dele na conta (carId; ver Game.carKey). */
export class ApiClient {
  /** () => void: um pedido não chegou ao servidor (sem internet ou servidor fora do ar). */
  onNetworkError = null;
  /** (método, caminho) => void: um pedido foi atendido pelo servidor. */
  onRequest = null;
  /** Conta jogada sem internet (OfflineServer): responde no lugar do servidor. */
  local = null;
  /** (erro) => void: a sessão deixou de valer (venceu ou foi encerrada em outro aparelho). */
  onSessionEnded = null;

  /**
   * O jogo só fala com o servidor quando é servido por ele (http/https, não file://). A cópia local
   * do app Android também é https, mas não tem servidor por trás.
   */
  get available() {
    return !!this.local || (location.protocol === 'http:' || location.protocol === 'https:') && !appBridge.offlineBundle;
  }

  async request(method, path, body, keepalive = false, timeout = 0) {
    if (this.local) return this.local.request(method, path, body);
    const data = await this.#fetch(method, path, body, { keepalive, timeout });
    this.onRequest?.(method, path);
    return data;
  }

  /** Pedido em segundo plano, sempre ao servidor: se falhar, ninguém é avisado de conexão perdida nem sai da conta. */
  background(path, body, timeout = 60000) { return this.#fetch('POST', path, body, { timeout, quiet: true }); }

  async #fetch(method, path, body, { keepalive = false, timeout = 0, quiet = false }) {
    let res;
    try {
      res = await fetch('api' + path, {
        method,
        signal: timeout ? AbortSignal.timeout(timeout) : undefined,
        keepalive,                        // continua mesmo se a página estiver fechando (nível do tanque)
        credentials: 'same-origin',
        // o servidor só aceita alterações vindas do próprio jogo (proteção contra CSRF)
        headers: { 'X-BRdrift': '1', ...(body !== undefined && { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      if (!keepalive && !quiet) this.onNetworkError?.();
      throw new ApiError(0, 'offline', 'Servidor indisponível.');
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new ApiError(res.status, data?.error || 'error', data?.message || `Erro ${res.status}`, data?.retryAfter);
      if (res.status === 401 && !quiet && !path.startsWith('/auth/')) this.onSessionEnded?.(err);
      throw err;
    }
    return data;
  }

  me(timeout = 0) { return this.request('GET', '/me', undefined, false, timeout); }
  /** { email }: o servidor envia e-mails? Sem isso, conta nova pede só usuário e senha e não há recuperação de senha. */
  authOptions() { return this.request('GET', '/auth/options'); }
  /** Cria a conta, sem abrir sessão. status 'sent': falta confirmar o e-mail; 'ready': já pode entrar com o usuário. */
  register(username, email, password, passwordConfirm) { return this.request('POST', '/auth/register', { username, email, password, passwordConfirm }); }
  /** login: e-mail ou nome de usuário. */
  login(login, password) { return this.request('POST', '/auth/login', { login, password }); }
  resendConfirmation(email) { return this.request('POST', '/auth/confirm/resend', { email }); }
  forgotPassword(email) { return this.request('POST', '/auth/password/forgot', { email }); }
  // links dos e-mails (conta.html): conferir sem gastar, confirmar o e-mail e trocar a senha
  inspectLink(token) { return this.request('POST', '/auth/link', { token }); }
  confirmEmail(token) { return this.request('POST', '/auth/confirm', { token }); }
  resetPassword(token, password, passwordConfirm) { return this.request('POST', '/auth/password/reset', { token, password, passwordConfirm }); }
  // aba Conta
  account() { return this.request('GET', '/account'); }
  changeEmail(email, password) { return this.request('POST', '/account/email', { email, password }); }
  resendEmail() { return this.request('POST', '/account/email/resend'); }
  cancelEmail() { return this.request('DELETE', '/account/email/pending'); }
  changePassword(currentPassword, password, passwordConfirm) { return this.request('POST', '/account/password', { currentPassword, password, passwordConfirm }); }
  sessions() { return this.request('GET', '/account/sessions'); }
  revokeSession(id) { return this.request('POST', `/account/sessions/${encodeURIComponent(id)}/revoke`); }
  revokeOtherSessions() { return this.request('POST', '/account/sessions/revoke-others'); }
  accessHistory(page, size) { return this.request('GET', `/account/history?page=${page}&size=${size}`); }
  logout() { return this.request('POST', '/auth/logout'); }
  catalog() { return this.request('GET', '/catalog'); }
  chooseStarter(carId) { return this.request('POST', '/garage/starter', { carId }); }
  /** Pega um carro guardado na garagem onde o jogador está (carId: o id do carro na conta). */
  selectCar(carId, garage) { return this.request('POST', '/garage/select', { carId, garage }); }
  /** Guarda o carro em uso nesta garagem. */
  storeCar(garage) { return this.request('POST', '/garage/store', { garage }); }
  /** Transporte: leva os carros (ids) para outra garagem do jogador. */
  transportCars(cars, garage) { return this.request('POST', '/garage/transport', { cars, garage }); }
  buyGarage(garage) { return this.request('POST', '/garages/buy', { garage }); }
  /** Vitrine da concessionária hoje (igual para todos) e o que você já comprou nela. */
  /** Aviação: catálogo (preços, cores), aviões e hangares do jogador. Quem cobra e confere vagas é o servidor. */
  aviationCatalog() { return this.request('GET', '/aviation/catalog'); }
  aviation() { return this.request('GET', '/aviation'); }
  buyHangar(hangar) { return this.request('POST', '/aviation/hangars/buy', { hangar }); }
  buyAircraft(model, color, hangar) { return this.request('POST', '/aviation/aircraft/buy', { model, color, hangar }); }
  takeOutAircraft(aircraft, hangar) { return this.request('POST', '/aviation/takeout', { aircraft, hangar }); }
  storeAircraft(hangar) { return this.request('POST', '/aviation/store', { hangar }); }
  /** Avião perdido (queda, saiu da partida voando): volta para um hangar com vaga, sem custo. */
  recoverAircraft(keepalive = false) { return this.request('POST', '/aviation/recover', {}, keepalive); }
  /** owned: quantas motos deste modelo a conta tinha ao confirmar (um pedido repetido não compra de novo). */
  buyMotorcycle(model, color, garage, owned) { return this.request('POST', '/motorcycles/buy', { model, color, garage, owned }); }
  dealer() { return this.request('GET', '/dealer'); }
  dealerBuy(cycle, slot, garage) { return this.request('POST', '/dealer/buy', { cycle, slot, garage }); }
  paint(carId, colors, fullColor) { return this.request('POST', '/garage/paint', { carId, colors, fullColor }); }
  suspension(carId, lowering) { return this.request('POST', '/garage/suspension', { carId, lowering }); }
  neon(carId, enabled, color) { return this.request('POST', '/garage/neon', { carId, enabled, color }); }
  /** Pisca-pisca de Natal: "cores:efeito" (vehicles/FairyLights.js) ou null para tirar. */
  fairyLights(carId, style) { return this.request('POST', '/garage/fairy-lights', { carId, style }); }
  /** Trilha do Guru do Drift: largar um nível, entregar o resultado e usar uma skin ganha (null: volta à pintura do carro). */
  trailStart(level) { return this.request('POST', '/trail/start', { level }); }
  trailFinish(report) { return this.request('POST', '/trail/finish', report); }
  skin(carId, skin) { return this.request('POST', '/garage/skin', { carId, skin }); }
  bodyKit(carId, installed) { return this.request('POST', '/garage/bodykit', { carId, installed }); }
  /** Rodas: { wheels, wheelsRear, rimFront, rimRear, wheelColor, wheelColorRear, tireLook, tireLookRear } (modelo, aro, cor e pneu de cada eixo; ver WheelSize.js). */
  wheels(carId, setup) { return this.request('POST', '/garage/wheels', { carId, ...setup }); }
  turbo(carId, level) { return this.request('POST', '/garage/turbo', { carId, level }); }
  /** Troca de motor: engine é o motor que fica no carro (null = o original). */
  engine(carId, engine) { return this.request('POST', '/garage/engine', { carId, engine }); }
  /** Peça de motor ou de chassi: option é a opção que fica no carro (0 = original). */
  part(carId, part, option) { return this.request('POST', '/garage/part', { carId, part, option }); }
  /** Pressão do turbo na ECU programável (bar; null volta para a da wastegate). */
  boost(carId, bar) { return this.request('POST', '/garage/boost', { carId, bar }); }
  nitroKit(carId) { return this.request('POST', '/garage/nitro-kit', { carId }); }
  /** Ultra propulsores (caminhão): level é o nível que fica instalado (0 = nenhum). */
  thrusters(carId, level) { return this.request('POST', '/garage/thrusters', { carId, level }); }
  nitroTank(carId) { return this.request('POST', '/garage/nitro-tank', { carId }); }
  /** Apertou (on) ou soltou o nitro fora das salas: o servidor conta o consumo e devolve o que resta. */
  nitro(carId, on, keepalive = false) { return this.request('POST', '/nitro', { carId, on }, keepalive); }
  fuelReport(carId, liters, odometerKm, keepalive = false) { return this.request('POST', '/fuel/report', { carId, liters, odometerKm }, keepalive); }
  fuelRefill(carId, currentLiters, liters) { return this.request('POST', '/fuel/refill', { carId, currentLiters, liters }); }
  savePosition(position, keepalive = false) { return this.request('POST', '/position', position, keepalive); }
  saveTrailer(t) { return this.request('POST', '/trailer', t); }
  fishCast(distance, fresh = false) { return this.request('POST', '/fish/cast', { distance, fresh }); }
  fishHook() { return this.request('POST', '/fish/hook'); }
  fishLand() { return this.request('POST', '/fish/land'); }
  fishRelease(ids) { return this.request('POST', '/fish/release', { ids }); }
  fishSell(ids) { return this.request('POST', '/fish/sell', { ids }); }
  taxiRates() { return this.request('GET', '/taxi/rates'); }
  taxiCareer() { return this.request('GET', '/taxi/career'); }
  /** Transporte de cargas: contrato em andamento (ou null), aceitar, entregar uma parada, abandonar. */
  freightActive() { return this.request('GET', '/freight/active'); }
  freightAccept(contract) { return this.request('POST', '/freight/accept', contract); }
  freightDeliver(id, stop) { return this.request('POST', '/freight/deliver', { id, stop }); }
  freightAbandon(id) { return this.request('POST', '/freight/abandon', { id }); }
  // entregas de comida (pedido, retirada, entrega e cancelamento conferidos e pagos pelo servidor)
  deliveryState() { return this.request('GET', '/delivery/career'); }
  deliveryAccept(order) { return this.request('POST', '/delivery/accept', order); }
  deliveryPickup(id) { return this.request('POST', '/delivery/pickup', { id }); }
  deliveryDeliver(id, impacts) { return this.request('POST', '/delivery/deliver', { id, impacts }); }
  deliveryCancel(id) { return this.request('POST', '/delivery/cancel', { id }); }
  bankDrift(points, durationMs) { return this.request('POST', '/score/drift', { points, durationMs }); }
  leaderboard() { return this.request('GET', '/leaderboard'); }
  raceRecords() { return this.request('GET', '/races/records'); }
  gymRanking(city) { return this.request('GET', '/gym/ranking?city=' + encodeURIComponent(city || '')); }
  gymMe() { return this.request('GET', '/gym/me'); }
  rooms() { return this.request('GET', '/rooms'); }
  createRoom(name, password, map) { return this.request('POST', '/rooms', { name, password, map }); }
  // amigos (o outro jogador é sempre indicado pelo ID público dele)
  friends() { return this.request('GET', '/friends'); }
  playerProfile(id) { return this.request('GET', '/players/' + encodeURIComponent(id)); }
  friendRequest(id) { return this.request('POST', '/friends/requests', { id }); }
  /** what: 'accept' | 'decline' | 'cancel' */
  friendAnswer(id, what) { return this.request('POST', `/friends/requests/${encodeURIComponent(id)}/${what}`); }
  friendRemove(id) { return this.request('DELETE', '/friends/' + encodeURIComponent(id)); }
  friendBlock(id, on) { return this.request(on ? 'POST' : 'DELETE', '/friends/blocks/' + encodeURIComponent(id)); }
  /** Sala só para convidados, no mapa pedido (sem senha: entra quem for convidado). */
  createSession(map) { return this.request('POST', '/rooms/session', { map }); }
}
