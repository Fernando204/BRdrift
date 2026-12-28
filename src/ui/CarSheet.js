import { isMotorcycle, vehicleConfig } from '../vehicles/registry.js';
import { engineFor } from '../vehicles/engine/EngineModel.js';
import { carBadge } from './ClassBadge.js';

const int = v => Math.round(v).toLocaleString('pt-BR');
/** Fim da escala das barras: o carro mais forte da concessionária com folga para a preparação. */
const TOP = { cv: 620, torque: 760, kgPerCv: 22 };
/** Escala das motos (a massa da física conta o piloto; na ficha vai só a da moto). */
const TOP_MOTO = { cv: 210, torque: 120, kgPerCv: 26 }, RIDER = 75;

/** Números de um carro (com o que está instalado nele) para as fichas do menu, da escolha inicial e da garagem. */
export function carFigures(id, setup = {}) {
  const cfg = vehicleConfig(id), top = isMotorcycle(id) ? TOP_MOTO : TOP, peak = engineFor(cfg, setup)?.peak;
  const cv = peak?.powerCv ?? 0, torque = peak?.torque ?? cfg.physics.maxTorque, mass = cfg.physics.mass - (isMotorcycle(id) ? RIDER : 0);
  return { cv, torque, mass, kgPerCv: cv ? mass / cv : top.kgPerCv, top, rear: cfg.tuning?.drivetrain !== 'FWD' };
}

const bar = (label, text, part) => `<div class="medida"><span>${label}</span><b>${text}</b><i class="faixa"><em style="width:${Math.round(Math.max(0.03, Math.min(1, part)) * 100)}%"></em></i></div>`;

/** Barras de potência, torque e peso por cavalo (menos é melhor: a barra cresce com o carro mais leve). */
export function carMeters(id, setup) {
  const f = carFigures(id, setup), TOP = f.top;
  return `<div class="medidas">${bar('Potência', int(f.cv) + ' cv', f.cv / TOP.cv)}${bar('Torque', int(f.torque) + ' N·m', f.torque / TOP.torque)}`
    + `${bar('Peso por cavalo', f.kgPerCv.toFixed(1).replace('.', ',') + ' kg/cv', 1 - (f.kgPerCv - 2) / (TOP.kgPerCv - 2))}</div>`;
}

export const driveLabel = (id, setup) => isMotorcycle(id) ? vehicleConfig(id).engine.name : carFigures(id, setup).rear ? 'Tração traseira' : 'Tração dianteira';

/** Placas de classe, tração e peso. */
export const carTags = (id, setup) => `<div class="car-tags">${isMotorcycle(id) ? `<span>${vehicleConfig(id).category}</span>` : carBadge(id, setup)}<span>${driveLabel(id, setup)}</span><span>${int(carFigures(id, setup).mass)} kg</span></div>`;

/** Foto do carro no estúdio (assets/ui/cars, geradas por tools/gerar_fotos_carros.mjs), pintada na cor pedida. */
// endereço completo: dentro de uma variável CSS o caminho relativo valeria a partir da pasta dos estilos
const photoUrl = file => `url(${new URL(`assets/ui/cars/${file}.webp`, document.baseURI).href})`;
export const carPhoto = (id, color) => `<span class="car-foto" style="--foto:${photoUrl(id)};--pintura:${photoUrl(id + '-tinta')};--cor:${color}" role="img" aria-label="${vehicleConfig(id)?.name || ''}"></span>`;
