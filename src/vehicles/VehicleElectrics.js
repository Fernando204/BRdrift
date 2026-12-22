/**
 * Estado elétrico do veículo: o único lugar que decide o que está aceso. Quem desenha ou transmite luzes (Vehicle, HUD,
 * carreta, estado enviado à sala) lê daqui; as escolhas do jogador (faróis, setas, neon instalado) ficam guardadas onde
 * sempre ficaram e não são apagadas quando o motor para: ao religar, tudo volta como estava.
 *
 * O que precisa do motor ligado: faróis, lanternas, luz de ré, setas e neon. Direto na bateria, como num carro de verdade:
 * luz de freio (pedal), pisca-alerta e luz interna.
 *
 * Alimentação: `engineOn` do controlador; sem essa informação (carros de vitrine, rivais) o carro conta como alimentado.
 * `externalPower` é a tomada da oficina e do estúdio do menu: mostra o neon e as luzes com o motor parado.
 */
export const HAZARD = 3;   // indicators: 1 esquerda, 2 direita, 3 alerta

/** O carro tem energia para o que depende do motor? */
export const isPowered = ctrl => ctrl.engineOn !== false || !!ctrl.externalPower;

/** Farol que está de fato aceso: 0 apagado, 1 baixo, 2 alto. */
export const activeLights = ctrl => (isPowered(ctrl) ? ctrl.lightsMode | 0 : 0);

/** As setas escolhidas piscam agora? (o alerta não depende do motor) */
export const indicatorsLive = ctrl => ctrl.indicators > 0 && (ctrl.indicators === HAZARD || isPowered(ctrl));

/** Tudo o que se vê aceso no carro, num objeto só (out é reaproveitado para não alocar por quadro). */
export function electricalState(ctrl, out = {}) {
  const powered = isPowered(ctrl);
  out.powered = powered;
  out.lights = activeLights(ctrl);
  out.neon = powered;
  out.brake = !!ctrl.state.brake;
  out.reverse = powered && !!ctrl.state.reverse;
  out.left = !!ctrl.indicatorLeftOn;
  out.right = !!ctrl.indicatorRightOn;
  out.cabin = !!ctrl.cabinLight;
  return out;
}
