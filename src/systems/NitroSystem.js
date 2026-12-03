/** kg abaixo disso contam como cilindro vazio (igual ao servidor). */
export const NITRO_EMPTY = 1e-3;

/**
 * Nitro do carro em uso: kit instalado, carga do cilindro (kg) e o botão.
 *
 * O nitro liga na hora (sem esperar o servidor) e o consumo é previsto aqui (vazão × tempo), mas quem manda
 * na carga é quem guarda o cilindro:
 * - nas salas online, o servidor conta pelo bit NITRO do estado enviado à sala e responde ("nitro") quando
 *   desliga, acaba ou recusa: a carga daqui é trocada pela dele;
 * - logado fora das salas (treino, táxi), POST /api/nitro ao ligar e ao desligar (o servidor mede o tempo);
 * - offline, a carga fica no navegador (gravada ao soltar o botão, não a cada quadro).
 *
 * Só funciona dirigindo, com o motor ligado, marcha à frente engatada e acelerando (como o interruptor de
 * acelerador no fundo dos kits de verdade): segurar o botão parado ou de ré não gasta nada.
 */
export class NitroSystem {
  constructor(game) {
    this.game = game;
    this.carId = null;
    this.kit = false;
    this.charge = 0;              // kg no cilindro (previsto)
    this.tank = 0;                // kg do cilindro cheio
    this.flow = 0;                // kg/s com o nitro ligado
    this.active = false;          // ligado agora
    this.held = false;            // botão apertado no quadro anterior
    this.burstUsed = 0;           // kg gastos desde que ligou (para conciliar com a resposta do servidor)
    this.channel = null;          // 'room' | 'rest' | 'local': por onde vai o consumo da apertada atual
    this.queue = Promise.resolve();
    this.onMessage = null;        // (texto, segundos)
    this.onChange = null;         // () => void: carga ou kit mudaram (painel da oficina)
  }

  get fraction() { return this.tank ? Math.max(0, Math.min(1, this.charge / this.tank)) : 0; }
  get empty() { return this.charge <= NITRO_EMPTY; }
  /** Estado para o painel: sem kit, disponível, ativo ou esgotado. */
  get status() { return !this.kit ? 'none' : this.active ? 'active' : this.empty ? 'empty' : 'ready'; }

  /** Carro em uso (também na troca de carro e depois da oficina): desliga e carrega kit e carga dele. */
  useCar(carId, config) {
    if (this.active) this.stop();
    this.carId = carId;
    const n = config?.tuning?.nitro;
    this.tank = n?.tankKg ?? 0;
    this.flow = n?.flowKgS ?? 0;
    this.reload();
  }

  /** Lê kit e carga de novo (perfil online ou navegador). */
  reload() {
    const g = this.game, id = this.carId;
    if (!id) return;
    const t = g.session.loggedIn ? g.session.look(id) : g.settings.tuning[id];
    this.kit = !!t?.nitroKit;
    this.charge = this.kit && typeof t?.nitro === 'number' ? Math.max(0, Math.min(this.tank, t.nitro)) : 0;
    this.onChange?.();
  }

  /**
   * Um quadro do jogo.
   * @param want   o botão do nitro está apertado (e o jogador está dirigindo)
   * @param accel  o acelerador está apertado (o pedal, não o que a física fez com ele: o nitro não pisca
   *               quando o carro bate e recua ou na troca de marcha)
   */
  update(dt, ctrl, want, accel = ctrl.throttle > 0.05) {
    const pressed = want && !this.held;
    this.held = want;
    if (pressed && !this.kit) this.#say('Sem kit de nitro: instale na oficina (Auto Mecânica Pirapora)', 2.5);
    else if (pressed && this.empty) this.#say('Nitro esgotado: compre outro cilindro na oficina', 2.5);
    const can = want && accel && this.kit && !this.empty && ctrl.engineOn && ctrl.gear >= 1;
    if (can && !this.active) this.#start();
    else if (!can && this.active) this.stop();
    if (this.active) {
      const used = Math.min(this.charge, this.flow * dt);
      this.charge -= used;
      this.burstUsed += used;
      if (this.empty) {
        this.charge = 0;
        this.stop();
        this.#say('Nitro esgotado: compre outro cilindro na oficina', 3);
      }
    }
    ctrl.nitroOn = this.active;
  }

  /** Por onde o consumo é contado agora. */
  #currentChannel() {
    const g = this.game;
    if (!g.session.loggedIn) return 'local';
    return g.mp.inRoom ? 'room' : 'rest';
  }

  #start() {
    this.active = true;
    this.burstUsed = 0;
    this.channel = this.#currentChannel();
    if (this.channel === 'rest') this.#rest(true);
    this.onChange?.();
  }

  /** Desliga (soltou, acabou, saiu do carro, trocou de carro ou de sala). keepalive: a página está fechando. */
  stop(keepalive = false) {
    if (!this.active) return;
    this.active = false;
    if (this.game.controller) this.game.controller.nitroOn = false;
    if (this.channel === 'rest') this.#rest(false, keepalive);
    else if (this.channel === 'local') this.#saveLocal();
    // 'room': o servidor desliga ao receber o estado sem o bit e responde com a carga
    this.channel = null;
    this.onChange?.();
  }

  /** Bit NITRO do estado enviado à sala. */
  get roomFlag() {
    return this.active && this.channel === 'room';
  }

  /** Resposta do servidor na sala: desligou (carga final), acabou ou recusou. */
  serverReport(m) {
    if (m.carId !== this.carId) return;
    if (this.active && this.channel === 'room') {
      if (m.empty) {                    // recusado ou acabou lá: desliga aqui também
        this.charge = Math.max(0, m.charge);
        this.active = false;
        this.channel = null;
        if (this.game.controller) this.game.controller.nitroOn = false;
        if (!this.empty) return this.onChange?.();
        this.#say('Nitro esgotado: compre outro cilindro na oficina', 3);
      } else {                          // resposta da apertada anterior: desconta o que já foi gasto nesta
        this.charge = Math.max(0, m.charge - this.burstUsed);
      }
    } else {
      this.charge = Math.max(0, m.charge);
    }
    this.#remember(this.charge);
    this.onChange?.();
  }

  /** Liga ou desliga pelo REST, um pedido de cada vez; a resposta corrige a carga. */
  #rest(on, keepalive = false) {
    const g = this.game, carId = this.carId;
    this.queue = this.queue
      .then(() => g.api.nitro(carId, on, keepalive))
      .then(r => {
        if (this.carId !== carId) return;
        if (on) return;                         // ao ligar, a carga só muda de verdade ao desligar
        this.charge = this.active ? Math.max(0, r.charge - this.burstUsed) : r.charge;
        this.#remember(r.charge);
        this.onChange?.();
      })
      .catch(err => {
        if (this.carId !== carId || !on) return;
        if (err?.code === 'nitro_empty' || err?.code === 'nitro_kit_required') {
          if (this.active) this.active = false, this.channel = null;
          if (err.code === 'nitro_empty') this.charge = 0;
          else this.kit = false;
          this.#say(err.message, 2.5);
          this.onChange?.();
        }
      });
  }

  /** Guarda no perfil carregado (online) o que o servidor disse, para a oficina e a próxima troca de carro. */
  #remember(charge) {
    const look = this.game.session.loggedIn && this.game.session.profile?.cars.find(c => c.carId === this.carId);
    if (look) look.nitro = Math.round(charge * 1000) / 1000;
  }

  #saveLocal() {
    const s = this.game.settings, id = this.carId;
    const t = s.tuning[id] || (s.tuning[id] = { turbo: 0, nitroKit: this.kit, nitro: 0 });
    t.nitro = Math.round(this.charge * 1000) / 1000;
    this.game.saveSettings();
  }

  #say(text, seconds) {
    this.onMessage?.(text, seconds);
  }
}
