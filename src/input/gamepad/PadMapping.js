/**
 * Comandos do controle no padrão Xbox, num lugar só: o que cada botão faz em cada situação, o nome do botão para as
 * dicas na tela, a lista da aba Controles e o conteúdo da roda de ações. Só dados e funções puras (sem DOM), para os
 * testes conferirem que toda ação do jogo tem um caminho pelo controle.
 */

/** Índices do mapeamento "standard" da Gamepad API. */
export const PAD_BUTTONS = {
  a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7,
  back: 8, start: 9, leftStick: 10, rightStick: 11,
  up: 12, down: 13, left: 14, right: 15,
};

/** Como o botão aparece nas dicas. */
export const PAD_GLYPHS = {
  a: 'Ⓐ', b: 'Ⓑ', x: 'Ⓧ', y: 'Ⓨ', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT',
  back: 'View', start: 'Menu', leftStick: 'LS (apertar)', rightStick: 'RS (apertar)', ls: 'LS', rs: 'RS',
  up: '✚↑', down: '✚↓', left: '✚←', right: '✚→',
};
/** Rótulo de quem só está na roda de ações. */
export const WHEEL_LABEL = '✚↓ roda';

/**
 * Situações do jogo. Cada linha: [botão, comando, descrição]. Comandos de segurar (hb, nitro, run…) são lidos pelo
 * InputSystem; os de apertar são executados pelo GamepadController.
 */
const COMMON = [
  ['up', 'map', 'Mapa / GPS'],
  ['down', 'wheel', 'Roda de ações (segure e escolha com RS, ou toque e use Ⓐ)'],
  ['start', 'pause', 'Pausar'],
];
const CONTEXTS = {
  car: [
    ['rt', 'accel', 'Acelerar (com o motor desligado, dá partida)'],
    ['lt', 'brake', 'Frear / ré'],
    ['ls', 'steer', 'Esterçar'],
    ['rs', 'look', 'Olhar em volta'],
    ['a', 'hb', 'Freio de mão (segurar)'],
    ['rb', 'hb', 'Freio de mão (segurar)'],
    ['lb', 'nitro', 'Nitro (segurar)'],
    ['y', 'vehicle', 'Sair do veículo'],
    ['x', 'sigL', 'Seta esquerda', 'auto'],
    ['b', 'sigR', 'Seta direita', 'auto'],
    ['x', 'dn', 'Reduzir marcha', 'manual'],
    ['b', 'up', 'Aumentar marcha', 'manual'],
    ['right', 'context', 'Ação do momento (sem ação na tela: faróis)'],
    ['left', 'partida', 'Dar partida / desligar o motor'],
    ['leftStick', 'hazard', 'Pisca-alerta'],
    ['rightStick', 'lookBack', 'Olhar para trás (segurar)'],
    ['back', 'cam', 'Trocar câmera (segurar + RS ↑↓: zoom)'],
    ...COMMON,
  ],
  foot: [
    ['ls', 'move', 'Andar'],
    ['rs', 'look', 'Olhar'],
    ['a', 'run', 'Correr (segurar)'],
    ['leftStick', 'run', 'Correr (segurar)'],
    ['x', 'jump', 'Pular'],
    ['y', 'vehicle', 'Entrar no veículo (abre a porta e entra)'],
    ['b', 'context', 'Interagir: portas, balcões, portões, lojas'],
    ['right', 'context', 'Interagir (igual ao Ⓑ)'],
    ['rt', 'click', 'Usar o que está na mira: porta do carro ou peça (edição)'],
    ['left', 'edit', 'Ligar / desligar a edição do carro (offline)'],
    ['back', 'cam', 'Trocar câmera (segurar + RS ↑↓: zoom)'],
    ...COMMON,
  ],
  boat: [
    ['rt', 'accel', 'Acelerar o motor'],
    ['lt', 'brake', 'Frear / ré'],
    ['ls', 'steer', 'Leme'],
    ['rs', 'look', 'Olhar em volta'],
    ['a', 'pesca', 'Pescar, fisgar e puxar a linha (segurar)'],
    ['y', 'vehicle', 'Sair do barco (encostado)'],
    ['right', 'context', 'Ação do momento'],
    ['back', 'cam', 'Segurar + RS ↑↓: zoom'],
    ...COMMON,
  ],
  plane: [
    ['rt', 'vooPotMais', 'Mais potência'],
    ['lt', 'vooPotMenos', 'Menos potência (no chão, em zero: freia)'],
    ['ls', 'voar', 'Nariz (↓ sobe) e rolagem; no chão, bequilha'],
    ['rs', 'look', 'Olhar em volta'],
    ['lb', 'vooLemeE', 'Leme à esquerda'],
    ['rb', 'vooLemeD', 'Leme à direita'],
    ['a', 'vooFreio', 'Frear as rodas (segurar)'],
    ['leftStick', 'vooTrem', 'Recolher / baixar o trem de pouso'],
    ['left', 'vooDestino', 'Próximo destino'],
    ['y', 'vehicle', 'Desembarcar (parado)'],
    ['right', 'context', 'Ação do momento (guardar no hangar)'],
    ['rightStick', 'lookBack', 'Olhar para trás (segurar)'],
    ['back', 'cam', 'Trocar câmera (segurar + RS ↑↓: zoom)'],
    ...COMMON,
  ],
  boatPassenger: [
    ['rs', 'look', 'Olhar em volta'],
    ['a', 'pesca', 'Pescar, fisgar e puxar a linha (segurar)'],
    ['y', 'vehicle', 'Sair do barco (encostado)'],
    ['back', 'cam', 'Segurar + RS ↑↓: zoom'],
    ...COMMON,
  ],
  fishing: [
    ['a', 'pesca', 'Fisgar, recolher e puxar a linha (segurar)'],
    ['ls', 'move', 'Andar (recolhe a linha)'],
    ['rs', 'look', 'Olhar'],
    ['back', 'cam', 'Trocar câmera (segurar + RS ↑↓: zoom)'],
    ...COMMON,
  ],
  passenger: [
    ['rs', 'look', 'Olhar em volta'],
    ['y', 'vehicle', 'Sair do veículo'],
    ['back', 'cam', 'Trocar câmera'],
    ...COMMON,
  ],
  seat: [
    ['left', 'partida', 'Dar partida e sair com o carro'],
    ['rt', 'partida', 'Dar partida e sair com o carro'],
    ['y', 'vehicle', 'Sair do carro'],
    ['rs', 'look', 'Olhar em volta'],
    ['start', 'pause', 'Pausar'],
  ],
  workshop: [],
  menu: [
    ['ls', 'nav', 'Mover o foco (ou direcional)'],
    ['a', 'confirm', 'Selecionar'],
    ['b', 'back', 'Voltar / fechar'],
    ['left', 'adjust', '← → ajustam barras e listas'],
    ['lb', 'tabPrev', 'Aba anterior'],
    ['rb', 'tabNext', 'Próxima aba'],
    ['y', 'bigTab', 'Na oficina: Estética / Desempenho'],
    ['x', 'compare', 'Na oficina: comparar a peça em foco'],
    ['rs', 'scroll', 'Rolar a tela (na oficina: girar a câmera)'],
    ['lt', 'pageUp', 'Subir uma página (na oficina: afastar)'],
    ['rt', 'pageDown', 'Descer uma página (na oficina: aproximar)'],
    ['start', 'resume', 'Continuar o jogo / fechar'],
  ],
  keyboard: [
    ['a', 'confirm', 'Digitar a tecla em foco'],
    ['x', 'backspace', 'Apagar'],
    ['y', 'space', 'Espaço'],
    ['lb', 'shift', 'Maiúsculas'],
    ['rb', 'symbols', 'Símbolos e acentos'],
    ['start', 'done', 'Concluir'],
    ['b', 'back', 'Fechar o teclado'],
  ],
  map: [
    ['ls', 'pan', 'Mover o mapa (RS também)'],
    ['rt', 'zoomIn', 'Aproximar'],
    ['lt', 'zoomOut', 'Afastar'],
    ['a', 'mark', 'Marcar o destino na mira'],
    ['x', 'clear', 'Limpar o destino'],
    ['y', 'center', 'Voltar para onde você está'],
    ['rb', 'placeNext', 'Próximo lugar (do mais perto ao mais longe)'],
    ['lb', 'placePrev', 'Lugar anterior'],
    ['b', 'back', 'Fechar o mapa'],
  ],
  wheel: [
    ['rs', 'aim', 'Escolher'],
    ['a', 'confirm', 'Usar a ação escolhida (ou solte ✚↓)'],
    ['lb', 'tabPrev', 'Página anterior'],
    ['rb', 'tabNext', 'Próxima página'],
    ['b', 'back', 'Fechar'],
  ],
};

export const PAD_CONTEXTS = Object.keys(CONTEXTS);

/** Linhas [botão, comando, descrição] válidas na situação (marchas só no câmbio manual). */
export function bindingsOf(context, { manual = false } = {}) {
  const gear = manual ? 'manual' : 'auto';
  return (CONTEXTS[context] || []).filter(([, , , only]) => !only || only === gear);
}

/** Comando do botão na situação, ou null. */
export function commandFor(button, context, options) {
  return bindingsOf(context, options).find(([b]) => b === button)?.[1] ?? null;
}

/** Botão do comando na situação, ou null. */
export function buttonFor(command, context, options) {
  return bindingsOf(context, options).find(([, c]) => c === command)?.[0] ?? null;
}

/** Ação do teclado (ACTIONS) → comando do controle, quando o nome não é o mesmo. */
const ALIASES = { acao: 'context', left: 'steer', right: 'steer' };
const STICK = { vooSobe: ' ↓', vooDesce: ' ↑', vooEsq: ' ←', vooDir: ' →' };
const ARROWS = { left: ' ←', right: ' →', accel: ' ↑', brake: ' ↓' };

/** Nome do botão que faz a ação agora: "Ⓐ", "✚←"… ou a roda, para o que não tem botão direto. */
export function padLabel(action, context, options) {
  if (action in STICK) return PAD_GLYPHS.ls + STICK[action];
  if (action.startsWith('voo')) return PAD_GLYPHS[buttonFor(action, 'plane')];
  if (context === 'foot' || context === 'fishing' || context === 'menu') {
    if (action in ARROWS) return PAD_GLYPHS.ls + ARROWS[action];   // andar
    if (action === 'hb') return PAD_GLYPHS.x;                       // a mesma tecla do freio de mão pula
  }
  // fora do jogo (menus, painéis) as dicas valem para quem vai dirigir
  const where = context === 'menu' || context === 'workshop' || context === 'map' ? 'car' : context;
  const button = buttonFor(ALIASES[action] || action, where, options);
  if (!button) return action === 'partida' ? PAD_GLYPHS.left : action === 'pesca' ? PAD_GLYPHS.a : WHEEL_LABEL;
  return PAD_GLYPHS[button] + (button === 'ls' ? ARROWS[action] || '' : '');
}

// ------------------------------------------------------------------ botões de ação do momento

/** Entrar e sair de carros, do barco e do avião: sempre no Ⓨ. */
export const VEHICLE_ACTIONS = new Set(['entrar', 'sair', 'abrir', 'entrar-passageiro', 'sair-passageiro', 'barco', 'descer', 'garagem-sentar', 'garagem-levantar', 'aviao-embarcar', 'aviao-sair']);
/** Ações que tiram algo do jogador (ou o levam para outro lugar, ou só fecham a porta): ficam na roda, nunca num toque só. */
const WHEEL_ONLY = new Set(['corrida-sair', 'parar', 'fechar', 'convite-sim', 'convite-nao', 'aviao-resgate']);

/** A ação pede a roda (nunca é disparada pelo botão de interagir)? */
export function isWheelOnly([id, text = '']) {
  return WHEEL_ONLY.has(id) || (id === 'carreta' && /^DESENGATAR/i.test(text));
}

/**
 * Distribui as ações do momento (as do HUD: [id, texto, tecla]) pelos botões: a primeira de veículo no Ⓨ, a partida no
 * ✚←, a pesca no Ⓐ, a primeira das outras no botão de interagir; o resto fica na roda.
 * @returns { vehicle, context, list } ids dos botões e a lista com o rótulo do controle no lugar da tecla
 */
export function assignActions(actions, context, options) {
  const out = { vehicle: null, context: null, list: [] };
  const interact = buttonFor('context', context, options);
  for (const action of actions) {
    const [id, text] = action;
    let label = '', shown = text;
    if (!id) label = '';
    else if (id === 'partida') label = PAD_GLYPHS.left;
    else if (id === 'pescar') label = PAD_GLYPHS.a;
    else if (VEHICLE_ACTIONS.has(id)) {
      if (out.vehicle) label = WHEEL_LABEL;
      else {
        out.vehicle = id, label = PAD_GLYPHS.y;
        if (id === 'abrir') shown = 'Entrar no carro';   // o Ⓨ abre a porta e já entra
      }
    } else if (isWheelOnly(action) || out.context || !interact) label = WHEEL_LABEL;
    else out.context = id, label = PAD_GLYPHS[interact];
    out.list.push([id, shown, label]);
  }
  return out;
}

// ------------------------------------------------------------------ roda de ações

export const WHEEL_SLOTS = 8;
const LIGHTS = ['apagados', 'baixos', 'altos'];

/**
 * Páginas da roda (até 8 ações cada): "Agora" (botões do momento e dos painéis do HUD), "Carro", "Jogo" e "Rádio".
 * Cada item: { run: 'act:id' | 'key:ação' | 'hud:id', icon, text, keep } (keep: a roda continua aberta, para confirmar).
 * @param s estado do jogo (ver GamepadController.wheelState)
 */
export function wheelPages(s = {}) {
  const now = [
    ...(s.actions || []).filter(a => a[0]).map(a => ({ run: 'act:' + a[0], icon: '✦', text: a[1] })),
    ...(s.hud || []).map(h => ({ run: 'hud:' + h.id, icon: h.icon || '✦', text: h.text, keep: !!h.keep })),
  ];
  const key = (id, icon, text) => ({ run: 'key:' + id, icon, text });
  const plane = s.plane ? [
    key('vooDestino', '🧭', 'Próximo destino'),
    ...(s.plane.gear ? [key('vooTrem', '🛞', 'Trem de pouso')] : []),
    key('cam', '🎥', 'Trocar câmera'),
  ] : [];
  const car = s.noCar ? [] : [
    key('lights', '💡', 'Faróis: ' + (LIGHTS[s.lights | 0] || LIGHTS[0])),
    key('sigR', '▶', 'Seta direita'),
    key('hazard', '⚠', 'Pisca-alerta'),
    key('man', '⚙', 'Câmbio: ' + (s.manual ? 'manual' : 'automático')),
    key('reset', '↺', s.city ? 'Voltar à rua' : 'Voltar à pista'),
    key('modo', s.drift ? '💨' : '🚗', 'Direção: ' + (s.drift ? 'drift' : 'normal')),
    ...(s.driving ? [key('partida', '🔑', s.engineOn ? 'Desligar o motor' : 'Dar partida')] : [key('paint', '🎨', 'Trocar pintura')]),
    key('sigL', '◀', 'Seta esquerda'),
    ...(s.cockpit ? [key('cabine', '🔆', 'Luz interna: ' + (s.cabinLight ? 'ligada' : 'desligada'))] : []),
    ...(s.truck ? [key('carreta', '🔗', 'Engatar / desengatar carreta')] : []),
    ...(s.thrusters ? [key('jato', '🚀', 'Ultra propulsores')] : []),
  ];
  const game = [
    key('map', '🗺', 'Mapa / GPS'),
    key('cam', '🎥', 'Trocar câmera'),
    key('night', '🌙', 'Dia / noite'),
    ...(s.driving || s.noCar ? [key('paint', '🎨', 'Trocar pintura')] : []),
    ...(s.canEdit ? [key('edit', '✎', 'Edição: ' + (s.editing ? 'ligada' : 'desligada'))] : []),
    ...(s.noCar ? [] : [key('abertura', '🚪', 'Abrir / fechar porta ou capô')]),
    key('hud', '👁', s.hudHidden ? 'Mostrar a interface' : 'Ocultar a interface'),
    key('diag', '📊', 'Painel de desempenho'),
    ...(s.services || []).map(h => ({ run: 'hud:' + h.id, icon: h.icon, text: h.text })),
  ];
  const radio = [key('radioMusica', '⏭', 'Próxima música'), key('radioEstacao', '📻', 'Estação: ' + (s.radio || 'trocar'))];
  const pages = [];
  for (const [title, items] of [['Agora', now], ['Avião', plane], ['Carro', car], ['Jogo', game], ['Rádio', radio]]) {
    for (let i = 0; i < items.length; i += WHEEL_SLOTS) {
      pages.push({ title: title + (items.length > WHEEL_SLOTS ? ' ' + (i / WHEEL_SLOTS + 1) : ''), items: items.slice(i, i + WHEEL_SLOTS) });
    }
  }
  return pages;
}

/** Fatia apontada pelo analógico (0 = em cima, no sentido horário), ou -1 perto do centro. */
export function wheelSlot(x, y, count, threshold = 0.45) {
  if (!count || Math.hypot(x, y) < threshold) return -1;
  const turn = Math.atan2(x, -y) / (Math.PI * 2);
  return ((Math.round(turn * count) % count) + count) % count;
}

// ------------------------------------------------------------------ lista da aba Controles

const SHEET = [
  ['car', 'Dirigindo'], ['foot', 'A pé'], ['plane', 'Pilotando avião'], ['boat', 'Barco e pesca'], ['fishing', 'Pescando na margem'], ['map', 'Mapa / GPS'],
  ['wheel', 'Roda de ações'], ['menu', 'Menus, lojas e painéis'], ['keyboard', 'Teclado na tela'],
];

/** Lista de comandos: [{ title, rows: [[botões, descrição]] }], juntando os botões que fazem o mesmo. */
export function commandSheet() {
  return SHEET.map(([context, title]) => {
    const rows = [];
    for (const [button, command, text, only] of CONTEXTS[context]) {
      const label = text + (only ? (only === 'manual' ? ' (câmbio manual)' : ' (câmbio automático)') : '');
      const same = rows.find(r => r.command === command && r.text === label);
      if (same) same.buttons.push(PAD_GLYPHS[button]);
      else rows.push({ command, text: label, buttons: [PAD_GLYPHS[button]] });
    }
    return { context, title, rows: rows.map(r => [r.buttons, r.text]) };
  });
}

/** Linha de ajuda no rodapé, por situação. */
export function helpLine(context, { manual = false, nitro = false } = {}) {
  const g = PAD_GLYPHS;
  switch (context) {
    case 'car':
      return `RT acelerar · LT frear/ré · ${g.a}/RB freio de mão · ${nitro ? 'LB nitro · ' : ''}${manual ? `${g.x}/${g.b} marchas · ` : ''}${g.y} sair · ${g.left} motor · ${g.up} mapa · ${g.down} mais ações · View câmera · Menu pausar`;
    case 'foot':
      return `LS andar · RS olhar · ${g.a} correr · ${g.x} pular · ${g.y} entrar no carro · ${g.b} interagir · RT usar a mira · ${g.up} mapa · ${g.down} mais ações · Menu pausar`;
    case 'plane':
      return `RT/LT potência · LS nariz e rolagem · LB/RB leme · ${g.a} freio · LS (apertar) trem · ${g.left} destino · ${g.y} sair (parado) · ${g.up} mapa · View câmera · Menu pausar`;
    case 'boat':
      return `RT/LT motor · LS leme · ${g.a} pescar · ${g.y} sair (encostado) · ${g.up} mapa · ${g.down} mais ações · Menu pausar`;
    case 'boatPassenger':
      return `Passageiro · ${g.a} pescar · ${g.y} sair (encostado) · ${g.up} mapa · Menu pausar`;
    case 'fishing':
      return `${g.a} fisgar e puxar a linha (segurar) · LS andar recolhe · RS olhar · ${g.up} mapa · Menu pausar`;
    case 'passenger':
      return `Passageiro · RS olhar · ${g.y} sair do veículo · ${g.up} mapa · View câmera · Menu pausar`;
    case 'seat':
      return `${g.left} ou RT dar partida · ${g.y} sair do carro · RS olhar · Menu pausar`;
    default:
      return '';
  }
}
