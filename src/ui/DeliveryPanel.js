import { $ } from '../utils/Helpers.js';
import { formatDistance } from '../utils/MathUtils.js';
import {
  RULES, LEVELS, CATEGORY_NAMES, KIND_NAMES, levelInfo, nextLevel, unlocksOf, restaurantById, spotOf, customerName, deadlineOf,
  estimatePay, distanceBand, cycleAt, clock, reais, specialsFor,
} from '../delivery/DeliveryRules.js';
import { drawMapIcon } from '../delivery/RestaurantSigns.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Math.round(v).toLocaleString('pt-BR');
/** Desenho de cada tipo de comida (traço, 24 × 24). */
const FOOD = {
  hamburguer: 'M4 11a8 6 0 0 1 16 0zM3 14h18M5 17h14a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z',
  pizza: 'M3 6c6-3 12-3 18 0L12 21zM9 9.5h.01M14 9h.01M12 14h.01',
  marmita: 'M3 9h18v10H3zM3 9l2-4h14l2 4M12 9v10M12 14h9',
  mexicano: 'M3 18a9 9 0 0 1 18 0zM6 11c0-3 3-2 4-4 2 1 3-1 5 0 0 2 3 1 3 4',
  japones: 'M3 11h18a9 9 0 0 1-6 8H9a9 9 0 0 1-6-8zM9 3l3 8M14 3l1 8',
  lanches: 'M3 8l9-4 9 4-9 3zM3 12l9 4 9-4M3 16l9 4 9-4',
  bebidas: 'M6 8h12l-2 13H8zM12 8l2-6h3M7 13h10',
};
const foodIcon = kind => `<svg class="ent-comida" viewBox="0 0 24 24" aria-hidden="true"><path d="${FOOD[kind] || FOOD.marmita}"/></svg>`;
const SIZE = ['individual', 'para 2', 'família', 'grande', 'festa'];
/** Cinco estrelas preenchidas até a nota (meia estrela também), pintadas com um degradê recortado no texto. */
const stars = v => `<span class="ent-stars" style="--p:${Math.max(0, Math.min(5, v)) / 5 * 100}%" aria-label="${String(v).replace('.', ',')} de 5">★★★★★</span>`;
const LEVEL_COLORS = ['#9aa3ad', '#4cc38a', '#3b9cff', '#b07bff', '#ffc928'];

/**
 * Interface das entregas: o painel do restaurante (nome, categoria, começar/encerrar o trabalho, pedidos disponíveis e como
 * funciona o serviço, com as estatísticas do entregador), a oferta que chega durante o trabalho (aceitar/recusar), o painel
 * compacto que acompanha o pedido sem atrapalhar a direção e a tela do resultado (pagamento, bônus e avaliação).
 * Os elementos são criados aqui (não estão no index.html); o estilo fica em src/styles/delivery.css.
 */
export class DeliveryPanel {
  constructor(game, system) {
    this.game = game;
    this.system = system;
    this.entry = null;             // restaurante do painel aberto
    this.tab = 'pedidos';
    this.resultOpen = false;
    this.armed = 0;                // confirmação do cancelamento (segundo toque até esta hora)
    this.hudKey = '';
    this.hudClock = 0;
    this.listCycle = -1;
    this.#css();
    this.#dom();
  }

  /** Painel que trava o jogo (o do restaurante ou o resultado) aberto? */
  get open() { return !!this.entry || this.resultOpen; }

  #css() {
    if (document.querySelector('link[data-entregas]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet', link.href = 'src/styles/delivery.css', link.dataset.entregas = '1';
    document.head.append(link);
  }

  #dom() {
    const hud = $('hud') || document.body;
    hud.insertAdjacentHTML('beforeend', `
<div id="ent-painel" class="ui painel-cidade" hidden>
  <div class="caixa-card ent-card" role="dialog" aria-labelledby="ent-nome">
    <div class="ent-head"><canvas id="ent-logo" width="112" height="112" aria-hidden="true"></canvas>
      <div class="ent-titulo"><small id="ent-cat"></small><b id="ent-nome"></b><span id="ent-sub"></span></div>
      <button id="ent-fechar" class="fechar" type="button" aria-label="Fechar">✕</button></div>
    <div id="ent-carreira" class="ent-carreira"></div>
    <div id="ent-trabalho" class="ent-trabalho"></div>
    <div class="ent-abas" role="tablist"><button type="button" data-aba="pedidos" class="on">Pedidos disponíveis</button><button type="button" data-aba="sobre">Sobre o serviço</button></div>
    <div id="ent-pedidos" class="ent-lista"></div>
    <div id="ent-sobre" class="ent-sobre" hidden></div>
    <p id="ent-erro" class="form-error" role="alert"></p>
  </div>
</div>
<div id="ent-resultado" class="ui painel-cidade" hidden><div class="caixa-card ent-res" role="dialog" aria-labelledby="ent-res-titulo"></div></div>`);
    ($('hudtr') || hud).insertAdjacentHTML('beforeend', '<div id="ent-oferta" class="p ent-oferta" hidden aria-live="polite"></div><div id="ent-hud" class="p ent-hud" hidden aria-live="polite"></div>');
    $('ent-fechar').addEventListener('click', () => this.closeRestaurant());
    $('ent-painel').addEventListener('click', e => { if (e.target.id === 'ent-painel') this.closeRestaurant(); });
    $('ent-painel').querySelector('.ent-abas').addEventListener('click', e => {
      const b = e.target.closest('[data-aba]');
      if (b) this.tab = b.dataset.aba, this.renderRestaurant();
    });
    $('ent-trabalho').addEventListener('click', e => {
      const b = e.target.closest('button[data-work]');
      if (!b) return;
      const s = this.system;
      if (b.dataset.work === 'start') {
        const err = s.startWork(this.entry.rest.id);
        $('ent-erro').textContent = err || '';
      } else s.stopWork();
      this.renderRestaurant();
    });
    $('ent-pedidos').addEventListener('click', async e => {
      const b = e.target.closest('button[data-aceitar]');
      if (!b || b.disabled) return;
      const order = this.orders?.find(o => o.id === b.dataset.aceitar);
      if (!order) return;
      b.disabled = true;
      const err = await this.system.accept(order);
      if (err) { $('ent-erro').textContent = err; b.disabled = false; return; }
      this.closeRestaurant();
    });
    $('ent-oferta').addEventListener('click', e => {
      const b = e.target.closest('button[data-oferta]');
      if (!b) return;
      if (b.dataset.oferta === 'aceitar') this.system.acceptOffer();
      else this.system.refuseOffer();
    });
    $('ent-hud').addEventListener('click', e => {
      const b = e.target.closest('button[data-cancelar]');
      if (!b) return;
      if (performance.now() > this.armed) {
        this.armed = performance.now() + 4000;
        this.hudKey = '';
        return void this.game.hud.message('Toque em Cancelar de novo para confirmar (a avaliação cai)', 3);
      }
      this.armed = 0;
      this.system.cancel();
    });
    $('ent-resultado').addEventListener('click', e => {
      const b = e.target.closest('button[data-res]');
      if (!b) return;
      if (b.dataset.res === 'parar') this.system.stopWork();
      this.closeResult();
    });
  }

  closeAll() {
    this.closeRestaurant();
    this.closeOffer();
    this.closeResult();
    $('ent-hud').hidden = true;
    this.hudKey = '';
  }

  // ------------------------------------------------------------------ painel do restaurante
  showRestaurant(entry) {
    const g = this.game;
    this.entry = entry;
    this.tab = 'pedidos';
    g.input.releaseAll();
    if (g.player.firstPerson?.pointerLocked) g.player.firstPerson.exitPointerLock();
    const r = entry.rest, c = $('ent-logo');
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    drawMapIcon(ctx, r, 56, 56, 50, r.minLevel > this.system.career.level);
    $('ent-painel').style.setProperty('--marca', r.colors[0]);
    $('ent-cat').textContent = (CATEGORY_NAMES[r.cat] || '').toUpperCase();
    $('ent-nome').textContent = r.name;
    $('ent-sub').textContent = `${r.tagline} · ${r.site.street}`;
    $('ent-erro').textContent = '';
    $('ent-painel').hidden = false;
    this.listCycle = -1;
    this.renderRestaurant();
  }

  closeRestaurant() {
    if (!this.entry) return;
    this.entry = null;
    $('ent-painel').hidden = true;
    this.game.input.releaseAll();
    this.game.loop?.resetClock?.();
  }

  renderRestaurant() {
    const e = this.entry, s = this.system;
    if (!e) return;
    const r = e.rest, c = s.stats(), L = levelInfo(c.level), next = nextLevel(c);
    for (const b of $('ent-painel').querySelectorAll('[data-aba]')) b.classList.toggle('on', b.dataset.aba === this.tab);
    // carreira (nível, avaliação, XP)
    const span = next ? next.minXp - L.minXp : 1, pct = next ? Math.max(0, Math.min(100, (c.xp - L.minXp) / span * 100)) : 100;
    $('ent-carreira').style.setProperty('--lv', LEVEL_COLORS[c.level - 1]);
    $('ent-carreira').innerHTML = `
      <div class="ent-nivel"><b>${'★'.repeat(c.level)} ${esc(L.name.toUpperCase())}</b><span class="ent-estrelas" title="Avaliação média">${stars(c.rating)} ${c.rating.toFixed(2).replace('.', ',')}</span></div>
      <div class="ent-xp"><i style="width:${pct}%"></i></div>
      <small>${next ? `${n(c.xp)} / ${n(next.minXp)} XP para ${esc(next.name.toLowerCase())}${next.minRating ? ` (avaliação mínima ${next.minRating.toFixed(1).replace('.', ',')})` : ''}${next.blockedByRating ? ' · melhore a avaliação para subir' : ''}` : `${n(c.xp)} XP · nível máximo`}</small>`;
    // trabalho
    const locked = r.minLevel > c.level;
    const working = s.working;
    $('ent-trabalho').innerHTML = locked
      ? `<p class="ent-trava">Restaurante exclusivo para <b>${esc(levelInfo(r.minLevel).name.toLowerCase())}</b> ou acima. Faça entregas nos outros restaurantes para subir de nível.</p>`
      : working
        ? `<p>Você está <b>trabalhando como entregador</b>. Os pedidos chegam na tela enquanto você dirige; aqui você pode pegar um destes.</p><button type="button" class="btn ent-parar" data-work="stop">Encerrar o trabalho</button>`
        : `<p>Trabalhe como entregador: retire a comida aqui e leve até o cliente. O pagamento depende da distância, do tamanho do pedido e do prazo.</p><button type="button" class="btn pri" data-work="start">Começar a trabalhar como entregador</button>`;
    $('ent-pedidos').hidden = this.tab !== 'pedidos';
    $('ent-sobre').hidden = this.tab !== 'sobre';
    if (this.tab === 'pedidos') this.#renderOrders(locked);
    else this.#renderAbout(c);
  }

  #renderOrders(locked) {
    const s = this.system, r = this.entry.rest;
    if (locked) { $('ent-pedidos').innerHTML = ''; return; }
    this.listCycle = cycleAt(s.now());
    this.orders = s.ordersOf(r.id);
    const busy = !!s.order;
    const head = busy ? `<p class="ent-aviso">Você já tem um pedido em andamento (${esc(restaurantById(s.order.restaurant)?.name)}). Entregue ou cancele antes de pegar outro.</p>` : '';
    const list = this.orders.map(o => this.#orderCard(o, busy)).join('') || '<p class="muted">Nenhum pedido agora. Novos pedidos chegam a cada 3 minutos.</p>';
    const left = Math.max(0, (cycleAt(s.now()) + 1) * RULES.cycleSeconds * 1000 - s.now());
    $('ent-pedidos').innerHTML = head + list + `<p class="ent-rodape">Novos pedidos em <b id="ent-relogio">${clock(left / 1000)}</b> · valores em moedas (5 moedas = R$ 1)</p>`;
  }

  #orderCard(o, busy) {
    const s = this.system, spot = spotOf(o.destCity, o.spot), rest = restaurantById(o.restaurant);
    const special = o.special ? `<span class="ent-especial">${esc(RULES.specials[o.special].name)}</span>` : '';
    const pay = estimatePay(o, s.career.level), total = o.prep + deadlineOf(o);
    return `<div class="ent-pedido${o.special ? ' especial' : ''}" style="--marca:${rest.colors[0]}">
      ${foodIcon(o.kind)}
      <div class="ent-info">
        <b>${esc(o.items)}</b> ${special}
        <span>${esc(KIND_NAMES[o.kind])} · pedido ${SIZE[o.size - 1]} · cliente ${esc(customerName(o))}</span>
        <span>${esc(spot.address)}</span>
        <span>${formatDistance(o.meters)} · ${distanceBand(o.meters)} · ~${clock(total)} (preparo ${o.prep} s + entrega ${clock(deadlineOf(o))})</span>
      </div>
      <div class="ent-valor"><b class="coins">${n(pay)}</b><small>${reais(pay)}</small>
        <button type="button" class="btn pri" data-aceitar="${esc(o.id)}"${busy ? ' disabled' : ''}>Aceitar</button></div>
    </div>`;
  }

  #renderAbout(c) {
    const P = RULES.pay, levels = LEVELS.map(L => `<tr class="${L.level === c.level ? 'atual' : ''}"><td>${'★'.repeat(L.level)}</td><td><b>${esc(L.name)}</b><small>${n(L.minXp)} XP${L.minRating ? ` · avaliação ${L.minRating.toFixed(1).replace('.', ',')}` : ''}</small></td><td>${unlocksOf(L.level).map(esc).join(' · ')}</td></tr>`).join('');
    const sp = specialsFor(c).map(k => RULES.specials[k].name.toLowerCase());
    $('ent-sobre').innerHTML = `
      <div class="ent-stats">
        <div><b>${n(c.deliveries)}</b><span>entregas</span></div>
        <div><b class="coins">${n(c.coins)}</b><span>recebido</span></div>
        <div><b>${formatDistance(c.meters)}</b><span>percorridos</span></div>
        <div><b>${c.onTimePct}%</b><span>no prazo (${n(c.onTime)})</span></div>
        <div><b>${c.rating.toFixed(2).replace('.', ',')}</b><span>avaliação média</span></div>
        <div><b>${c.bestStreak}</b><span>melhor sequência</span></div>
      </div>
      <h4>Como funciona</h4>
      <ul>
        <li>Pegue um pedido, retire a comida no balcão (ou de carro, no pátio) quando ficar pronta e leve até o endereço. O GPS mostra o caminho.</li>
        <li>Pagamento: ${P.flat} moedas + ${P.perKm} por km, maior para pedidos grandes e especiais, multiplicado pelo seu nível.</li>
        <li>No prazo: até +${Math.round(P.earlyBonus * 100)}% chegando bem antes. Atrasado: o valor cai, até a metade.</li>
        <li>Avaliação (1 a 5 estrelas): atraso, batidas fortes no caminho e cancelamentos baixam a nota. Média alta dá +${Math.round(P.ratingBonus * 100)}% de bônus, mais pedidos e libera os especiais${sp.length ? ` (você já recebe: ${esc(sp.join(', '))})` : ''}.</li>
        <li>Sequência de entregas no prazo: +${Math.round(P.streakBonus * 100)}% por entrega seguida (até ${P.streakMax}).</li>
        <li>Cancelar ou deixar o pedido vencer encerra o pedido sem pagamento e baixa a avaliação.</li>
      </ul>
      <h4>Níveis</h4>
      <table class="ent-niveis">${levels}</table>
      ${this.system.online ? '' : '<p class="ent-aviso">Modo offline: a carreira fica salva neste navegador e as entregas não valem moedas.</p>'}`;
  }

  // ------------------------------------------------------------------ oferta
  showOffer(offer) {
    const o = offer.order, rest = restaurantById(o.restaurant), spot = spotOf(o.destCity, o.spot), pay = estimatePay(o, this.system.career.level);
    const key = this.game.input?.label?.('acao') || 'E';
    const el = $('ent-oferta');
    el.style.setProperty('--marca', rest.colors[0]);
    el.innerHTML = `<div class="ent-tag">NOVO PEDIDO${o.special ? ' · ' + esc(RULES.specials[o.special].name.toUpperCase()) : ''}</div>
      <div class="ent-of-rest">${foodIcon(o.kind)}<div><b>${esc(rest.name)}</b><small>${esc(o.items)}</small></div></div>
      <div class="ent-linhas"><span>Entrega</span><b>${esc(spot.address)}</b><span>Distância</span><b>${formatDistance(o.meters)} · ${distanceBand(o.meters).toLowerCase()}</b>
      <span>Tempo</span><b>~${clock(o.prep + deadlineOf(o))}</b><span>Valor</span><b class="coins">${n(pay)} (${reais(pay)})</b></div>
      <div class="ent-botoes"><button type="button" class="btn pri" data-oferta="aceitar">Aceitar <kbd>${esc(key)}</kbd></button><button type="button" class="btn" data-oferta="recusar">Recusar</button></div>
      <div class="ent-tempo"><i id="ent-oferta-barra"></i></div>`;
    el.hidden = false;
    $('ent-hud').hidden = true;
  }

  closeOffer() {
    $('ent-oferta').hidden = true;
  }

  // ------------------------------------------------------------------ painel do pedido (durante a entrega)
  #renderHud() {
    const s = this.system, o = s.order, el = $('ent-hud');
    if (!o || this.resultOpen) { if (!el.hidden) el.hidden = true; this.hudKey = ''; return; }
    const rest = restaurantById(o.restaurant), spot = spotOf(o.destCity, o.spot), g = this.game, gps = g.world.map?.gps;
    const p = g.player.inVehicle ? g.controller?.state : g.player.body;
    const target = o.phase === 'pickup' ? { x: rest.entrance[0], z: rest.entrance[1] } : { x: spot.x, z: spot.z };
    const route = gps?.route && gps.placeName && gps.placeName === s.guideName ? gps.route.L : null;
    const dist = route ?? (p ? Math.hypot(p.x - target.x, p.z - target.z) * 1.25 : 0);
    let title, sub, timeLabel, timeText, late = false;
    if (o.phase === 'pickup') {
      const prep = s.prepLeft();
      title = `Retirar no ${rest.name}`;
      sub = prep > 0 ? `Preparando… pronto em ${Math.ceil(prep)} s` : 'Pedido pronto: retire no balcão ou na vaga de retirada';
      timeLabel = 'Preparo', timeText = prep > 0 ? clock(prep) : 'pronto';
    } else {
      const left = s.timeLeft();
      late = left < 0;
      title = `Entregar para ${customerName(o)}`;
      sub = s.atCustomer() ? 'Você chegou! Entregue o pedido' : `${formatDistance(dist)} até o cliente`;
      timeLabel = late ? 'Atrasado' : 'Prazo', timeText = (late ? '+' : '') + clock(Math.abs(left));
    }
    if (o.destCity !== g.world.mapId && o.phase === 'deliver') sub = 'O cliente é de outra cidade: siga o GPS até o túnel';
    const pay = estimatePay(o, s.career.level), confirm = performance.now() < this.armed;
    const key = [o.id, o.phase, title, sub, timeText, Math.round(dist / 10), confirm, o.impacts].join('|');
    if (key === this.hudKey) return;
    this.hudKey = key;
    el.style.setProperty('--marca', rest.colors[0]);
    el.classList.toggle('atrasado', late);
    el.innerHTML = `<div class="ent-tag">${o.phase === 'pickup' ? 'RETIRADA' : 'ENTREGA'}${o.special ? ' · ' + esc(RULES.specials[o.special].name.toUpperCase()) : ''}</div>
      <b class="ent-hud-titulo">${esc(title)}</b><span class="ent-hud-sub">${esc(sub)}</span>
      <div class="ent-linhas"><span>${o.phase === 'pickup' ? 'Restaurante' : 'Endereço'}</span><b>${esc(o.phase === 'pickup' ? rest.site.street : spot.address)}</b>
      <span>Distância</span><b>${formatDistance(dist)}</b><span>${timeLabel}</span><b class="ent-tempo-txt">${timeText}</b>
      <span>Valor</span><b class="coins">~${n(pay)}</b>${o.impacts ? `<span>Batidas</span><b>${o.impacts}</b>` : ''}</div>
      <button type="button" class="btn ent-cancelar" data-cancelar="1">${confirm ? 'Confirmar cancelamento' : 'Cancelar pedido'}</button>`;
    el.hidden = false;
  }

  // ------------------------------------------------------------------ resultado
  showResult({ order, outcome, result, levelUp, before, career, online }) {
    const g = this.game, rest = restaurantById(order.restaurant), el = $('ent-resultado').firstElementChild;
    g.input.releaseAll();
    this.resultOpen = true;
    const L = levelInfo(career.level), next = nextLevel(career);
    const span = next ? next.minXp - L.minXp : 1, pct = next ? Math.max(0, Math.min(100, (career.xp - L.minXp) / span * 100)) : 100;
    el.style.setProperty('--lv', LEVEL_COLORS[career.level - 1]);
    if (outcome !== 'done' || !result) {
      el.innerHTML = `<h3 id="ent-res-titulo">Pedido vencido</h3>
        <p class="muted">O cliente desistiu de esperar. Sem pagamento, e a avaliação caiu para ${career.rating.toFixed(2).replace('.', ',')}.</p>
        <div class="ent-botoes"><button type="button" class="btn pri" data-res="ok">Continuar</button></div>`;
    } else {
      const P = result.parts, row = (label, v, cls = '') => v ? `<div class="${cls}"><span>${label}</span><b>${v > 0 ? '+' : ''}${n(v)}</b></div>` : '';
      el.innerHTML = `
        <div class="ent-tag" style="color:${rest.colors[0]}">${esc(rest.name.toUpperCase())}</div>
        <h3 id="ent-res-titulo">${result.onTime ? 'Entrega concluída no prazo!' : 'Entrega concluída com atraso'}</h3>
        <div class="ent-res-estrelas" title="Avaliação do cliente">${stars(result.stars)}</div>
        <p class="muted">${esc(customerName(order))} avaliou com ${String(result.stars).replace('.', ',')} estrela${result.stars === 1 ? '' : 's'} · ${esc(order.items)}</p>
        <div class="ent-res-total"><b class="coins">+${n(result.pay)}</b><small>${reais(result.pay)}${online ? '' : ' · modo offline: sem moedas'}</small></div>
        <div class="ent-res-partes">
          ${row(`Entrega (${formatDistance(order.meters)}, ${esc(levelInfo(before.level).name.toLowerCase())})`, P.base)}
          ${row(order.special ? esc(RULES.specials[order.special].name) : '', P.special)}
          ${row(result.onTime ? 'Prazo: adiantado' : 'Prazo: atraso', P.time, P.time < 0 ? 'neg' : '')}
          ${row(`Bônus${result.bonusRating ? ' de avaliação' : ''}${result.bonusStreak ? ` · sequência ${before.streak}×` : ''}`, P.bonus)}
        </div>
        <div class="ent-res-grade">
          <div><b>${clock(result.ratio * result.deadline)}</b><span>tempo (prazo ${clock(result.deadline)})</span></div>
          <div><b>+${n(result.xp)} XP</b><span>experiência</span></div>
          <div><b>${career.rating.toFixed(2).replace('.', ',')}</b><span>sua avaliação</span></div>
          <div><b>${n(career.deliveries)}</b><span>entregas</span></div>
        </div>
        ${levelUp ? `<div class="ent-res-nivel">NOVO NÍVEL: ${'★'.repeat(career.level)} ${esc(L.name.toUpperCase())}<small>${unlocksOf(career.level).map(esc).join(' · ')}</small></div>` : ''}
        <div class="ent-res-prog"><div class="ent-xp"><i style="width:${pct}%"></i></div><small>${next ? `${n(career.xp)} / ${n(next.minXp)} XP para ${esc(next.name.toLowerCase())}` : 'Nível máximo'}</small></div>
        <div class="ent-botoes"><button type="button" class="btn pri" data-res="ok">${this.system.working ? 'Próximo pedido' : 'Continuar'}</button>${this.system.working ? '<button type="button" class="btn" data-res="parar">Encerrar o trabalho</button>' : ''}</div>`;
    }
    $('ent-resultado').hidden = false;
    $('ent-hud').hidden = true;
  }

  closeResult() {
    if (!this.resultOpen) return;
    this.resultOpen = false;
    $('ent-resultado').hidden = true;
    this.game.input.releaseAll();
    this.game.loop?.resetClock?.();
  }

  /** A cada quadro: relógio da lista, barra da oferta e o painel do pedido (redesenhado só quando muda). */
  tick(dt) {
    const s = this.system;
    if (this.entry && this.tab === 'pedidos') {
      const left = Math.max(0, (cycleAt(s.now()) + 1) * RULES.cycleSeconds * 1000 - s.now());
      const t = $('ent-relogio');
      if (t) t.textContent = clock(left / 1000);
      if (cycleAt(s.now()) !== this.listCycle) this.renderRestaurant();
    }
    if (s.offer && !$('ent-oferta').hidden) {
      const bar = $('ent-oferta-barra');
      if (bar) bar.style.width = Math.max(0, (s.offer.until - s.now()) / 250) + '%';
    }
    if ((this.hudClock -= dt) <= 0) {
      this.hudClock = 0.2;
      if (!s.offer) this.#renderHud();
    }
  }
}
