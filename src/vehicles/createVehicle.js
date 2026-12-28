import { Vehicle } from './Vehicle.js';
import { Motorcycle } from './Motorcycle.js';

/** Monta o carro ou a moto da configuração, a partir do modelo carregado. */
export const createVehicle = (gltf, config, options) => (config.kind === 'moto' ? new Motorcycle(gltf, config, options) : new Vehicle(gltf, config, options));
