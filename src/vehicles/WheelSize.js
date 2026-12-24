/**
 * Medida das rodas, por eixo: modelo, aro (polegadas) e o pneu que vai nele.
 *
 * Cada carro tem em config.wheelSize o aro de fábrica e uma lista de medidas comerciais, { aro: 'largura/perfil' }. O aro
 * maior usa um pneu de perfil mais baixo, como numa troca de verdade, então o raio do conjunto muda poucos milímetros. O raio
 * sai da conta da medida (aro ÷ 2 + largura × perfil), relativo à de fábrica, e é o mesmo no desenho e na física (Chassis.js):
 * giro das rodas, relação entre rpm e velocidade, força no chão, meio-fio e altura do carro.
 *
 * Aqui é só a conta, sem Three.js; quem redesenha a roda é WheelSwap.js.
 */
const INCH = 0.0254;
const FLANGE = 1.03;            // a aba do aro passa um pouco do diâmetro nominal (onde o pneu assenta)
export const ORIGINAL = 'original';

/** Aros que o carro aceita, em ordem crescente ([] = não troca de aro). */
export const rimSizes = config => Object.keys(config?.wheelSize?.tires || {}).map(Number).sort((a, b) => a - b);

/** Aro válido para o carro, ou null (o conjunto de fábrica). */
export const validRim = (config, rim) => (config?.wheelSize?.tires[rim] ? +rim : null);

/** Cor das rodas de cada eixo (null: a do modelo). Guardada como as rodas: sem escolha própria, a traseira segue a dianteira. */
export function wheelColors(look) {
  const front = look?.wheelColor || null;
  return { front, rear: look?.wheelColorRear === ORIGINAL ? null : look?.wheelColorRear || front };
}

/** Modelo de pneu de cada eixo (só o desenho; null: o que vem com a roda), com a mesma regra. O caminhão não troca de pneu. */
export function tireLooks(config, look) {
  const pick = id => (config?.wheelSize && id && id !== ORIGINAL ? id : null), front = pick(look?.tireLook);
  return { front, rear: look?.tireLookRear ? pick(look.tireLookRear) : front };
}

/** Aparência ou configuração do carro -> { front: { id, rim, color, tire }, rear: { … } } (id null: roda original; rim null: de fábrica). */
export function wheelSetup(config, look) {
  const front = look?.wheels && look.wheels !== ORIGINAL ? look.wheels : null;
  const rear = look?.wheelsRear === ORIGINAL ? null : look?.wheelsRear || front;     // sem escolha própria, a traseira segue a dianteira
  const color = wheelColors(look), tire = tireLooks(config, look);
  return { front: { id: front, rim: validRim(config, look?.rimFront), color: color.front, tire: tire.front }, rear: { id: rear, rim: validRim(config, look?.rimRear), color: color.rear, tire: tire.rear } };
}

function nominal(config, rim) {
  const [width, aspect] = config.wheelSize.tires[rim].split('/').map(Number);
  return { width: width / 1000, sidewall: width * aspect / 1e5, radius: rim * INCH / 2 + width * aspect / 1e5 };
}

/**
 * Medida de um aro em relação à de fábrica: ratio (raio), wider (m de largura a mais), sidewall (altura do flanco, relativa)
 * e label ('195/50 R15'). Com rim null, a de fábrica.
 */
export function tireSize(config, rim) {
  const W = config?.wheelSize, size = validRim(config, rim);
  if (!W) return { rim: null, ratio: 1, wider: 0, widthRatio: 1, sidewall: 1, flange: 0, label: '' };
  const base = nominal(config, W.stock), at = size || W.stock, n = nominal(config, at);
  return {
    rim: at, ratio: n.radius / base.radius, wider: n.width - base.width, widthRatio: n.width / base.width, sidewall: n.sidewall / base.sidewall,
    flange: at * INCH / 2 * FLANGE, label: `${W.tires[at]} R${at}`,
  };
}

/** Raio (m) dos pneus de cada eixo com o que está instalado, a partir do raio de fábrica da física. */
export function axleRadii(config, look) {
  const R = config.physics.wheelRadius;
  if (!config.wheelSize || !(look?.rimFront || look?.rimRear)) return { front: R, rear: R };
  return { front: R * tireSize(config, look.rimFront).ratio, rear: R * tireSize(config, look.rimRear).ratio };
}

/**
 * Quanto o rebaixamento pode chegar (m) com pneus que cresceram `grown` m no raio: o vão até o para-lama diminui na mesma
 * medida, e o pneu não pode passar dele.
 */
export const dropLimit = (config, grown) => Math.max(0, (config.suspension?.maxDrop ?? 0) - Math.max(0, grown));
