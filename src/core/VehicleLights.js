import { RENDER_LAYERS } from '../utils/Constants.js';

/**
 * Luzes que só iluminam a passada dos carros. O número de luzes tem de ser igual nas três passadas: se mudar, o Three.js
 * reavalia o shader de todos os materiais, duas vezes por quadro. Por isso elas ficam em todas as camadas e só a força
 * muda: zero na sombra e no cenário, a de verdade nos carros.
 */
export const vehicleLights = new Map();   // luz -> intensidade (guardada pelo Renderer durante o quadro)

export function addVehicleLight(light) {
  light.layers.enable(RENDER_LAYERS.WORLD);
  light.layers.enable(RENDER_LAYERS.VEHICLE);
  vehicleLights.set(light, 0);
}

export function removeVehicleLight(light) {
  vehicleLights.delete(light);
}
