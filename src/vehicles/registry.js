import { VEHICLES } from './vehicles.config.js';
import { MOTORCYCLES } from './motorcycles.config.js';

/** Carros e motos juntos, para quem mostra ou guarda os dois (garagem, sala online, fichas). */

/** Configuração de um carro ou de uma moto pelo id, ou undefined. */
export const vehicleConfig = id => (Object.hasOwn(VEHICLES, id) ? VEHICLES[id] : Object.hasOwn(MOTORCYCLES, id) ? MOTORCYCLES[id] : undefined);

/** Na ordem do catálogo da loja de motos. */
export const MOTORCYCLE_IDS = Object.keys(MOTORCYCLES);

export const isMotorcycle = id => Object.hasOwn(MOTORCYCLES, id);

/** 'moto' ou 'carro': cada tipo tem as próprias vagas nas garagens. */
export const vehicleKind = id => (isMotorcycle(id) ? 'moto' : 'carro');
