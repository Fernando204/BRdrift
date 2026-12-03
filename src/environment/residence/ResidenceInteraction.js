import { gateInReach, atBuildingDoor } from './ResidenceLayout.js';
import { STAIRS_EXIT_ZONE, APT4_DOOR_ZONE, APARTMENT_EXIT_ZONE } from './ResidenceInteriorLayout.js';

const inZone = (z, b) => b.x >= z.x0 && b.x <= z.x1 && b.z >= z.z0 && b.z <= z.z1
  && (z.y0 === undefined || (b.y ?? 0) >= z.y0) && (z.y1 === undefined || (b.y ?? 0) <= z.y1);

/**
 * Onde o jogador pode interagir com a residência, e o botão que aparece:
 * - na rua, de carro e devagar perto da frente do lote: ABRIR/FECHAR PORTÃO (controle remoto, só o botão);
 * - a pé junto aos portões: ABRIR/FECHAR PORTÃO (o de carro ou o social, o mais perto);
 * - a pé diante da porta de alumínio, no fundo da garagem: ENTRAR (vai para a escadaria);
 * - na escadaria: SAIR junto à porta de alumínio; ENTRAR diante da porta do apartamento 4;
 * - no apartamento: SAIR junto à porta de entrada (volta ao patamar).
 */
export class ResidenceInteraction {
  constructor() {
    this.zone = null;   // 'gate-car' | 'gate-walk' | 'enter' | 'exit' | 'apt-enter' | 'apt-exit' | null
    this.inVehicle = false;
  }

  /**
   * ctx: { available, place ('street' | 'stairs' | 'apartment'), onFoot, inVehicle, body, car, speed }
   */
  update(ctx) {
    this.inVehicle = !!ctx.inVehicle;
    if (!ctx.available) this.zone = null;
    else if (ctx.place === 'stairs') this.zone = inZone(STAIRS_EXIT_ZONE, ctx.body) ? 'exit' : inZone(APT4_DOOR_ZONE, ctx.body) ? 'apt-enter' : null;
    else if (ctx.place === 'apartment') this.zone = inZone(APARTMENT_EXIT_ZONE, ctx.body) ? 'apt-exit' : null;
    else if (ctx.inVehicle) this.zone = ctx.car && gateInReach(ctx.car, true, ctx.speed) === 'car' ? 'gate-car' : null;
    else if (ctx.onFoot) {
      const gate = atBuildingDoor(ctx.body.x, ctx.body.z) ? null : gateInReach(ctx.body, false);
      this.zone = atBuildingDoor(ctx.body.x, ctx.body.z) ? 'enter' : gate ? 'gate-' + gate : null;
    } else this.zone = null;
    return this.zone;
  }

  /** Botão da interface: [id da ação, texto, tecla]. De carro, o portão é só um botão (a tecla é de sair do carro). */
  action(keyLabel, site) {
    switch (this.zone) {
      case 'gate-car': return ['residencia-portao', site?.gateOpen('car') ? 'FECHAR PORTÃO' : 'ABRIR PORTÃO', this.inVehicle ? '' : keyLabel];
      case 'gate-walk': return ['residencia-portao-social', site?.gateOpen('walk') ? 'FECHAR PORTÃO' : 'ABRIR PORTÃO', keyLabel];
      case 'enter': return ['residencia-entrar', 'ENTRAR', keyLabel];
      case 'exit': return ['residencia-sair', 'SAIR', keyLabel];
      case 'apt-enter': return ['residencia-apto-entrar', 'ENTRAR', keyLabel];
      case 'apt-exit': return ['residencia-apto-sair', 'SAIR', keyLabel];
      default: return null;
    }
  }

  /** O botão é de portão (vai para o fim da lista: entrar no carro, se der, continua sendo a tecla de ação). */
  get isGate() {
    return this.zone === 'gate-car' || this.zone === 'gate-walk';
  }

  reset() {
    this.zone = null;
  }
}
