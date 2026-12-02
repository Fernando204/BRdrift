import { atExteriorDoor, atInteriorExit } from './ClubLayout.js';

/**
 * Onde o jogador pode interagir com a porta da boate:
 * - do lado de fora, a pé, na calçada diante da porta (a zona fica só na frente da fachada: o prédio é
 *   sólido, então o botão nunca aparece "através da parede" nem de dentro do carro);
 * - do lado de dentro, no hall, junto à porta de saída.
 */
export class ClubInteraction {
  constructor() {
    this.zone = null;   // 'enter' | 'exit' | null
  }

  /**
   * @param available a pé, jogando e sem transição em andamento
   * @param inside    dentro da boate
   */
  update(available, inside, body) {
    if (!available) this.zone = null;
    else if (inside) this.zone = atInteriorExit(body.x, body.z) ? 'exit' : null;
    else this.zone = atExteriorDoor(body.x, body.z, body.y ?? 0) ? 'enter' : null;
    return this.zone;
  }

  /** Botão da interface: [id da ação, texto, tecla]. */
  action(keyLabel) {
    if (this.zone === 'enter') return ['club-entrar', 'ENTRAR', keyLabel];
    if (this.zone === 'exit') return ['club-sair', 'SAIR', keyLabel];
    return null;
  }

  reset() {
    this.zone = null;
  }
}
