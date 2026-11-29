/**
 * Regras da pesca sem gráficos (testáveis no node): sorteio do peixe (igual ao do servidor,
 * FishCatalog.roll), preço na peixaria e a briga com o peixe fisgado.
 *
 * Espécies vêm do catálogo do servidor: { id, name, minKg, maxKg, pricePerKg, rarity, minDistance, fight }.
 */

/** Peixe sorteado a `distance` metros da areia: espécie pela raridade, peso puxando para os menores. */
export function rollFish(species, distance, random = Math.random) {
  let here = species.filter(s => s.minDistance <= distance);
  if (!here.length) here = species;
  let pick = random() * here.reduce((sum, s) => sum + s.rarity, 0), chosen = here[here.length - 1];
  for (const s of here) {
    pick -= s.rarity;
    if (pick < 0) { chosen = s; break; }
  }
  const kg = chosen.minKg + (chosen.maxKg - chosen.minKg) * Math.pow(random(), 2.2);
  return { species: chosen.id, weightKg: Math.round(kg * 100) / 100 };
}

/** Moedas que a peixaria paga (peso × preço do kg, pelo menos 1). */
export function fishPrice(spec, kg) {
  return Math.max(1, Math.round(kg * (spec?.pricePerKg ?? 0)));
}

/** "3,45 kg" */
export function kgText(kg) {
  return kg.toFixed(kg < 1 ? 2 : 1).replace('.', ',') + ' kg';
}

/**
 * Briga: segurar o botão recolhe a linha (o peixe chega mais perto) mas estica a linha; soltar alivia.
 * De vez em quando o peixe dá uma corrida: segurando nessa hora a linha estica muito rápido (arrebenta);
 * solto, ele leva linha embora. Peixes maiores e mais bravos (fight) correm mais e mais forte.
 */
export function createFight(spec, kg, random = Math.random) {
  const r = spec.maxKg > spec.minKg ? (kg - spec.minKg) / (spec.maxKg - spec.minKg) : 0.5;
  return {
    strength: spec.fight * (0.75 + 0.5 * Math.min(Math.max(r, 0), 1)),
    progress: 25,        // 0: escapou · 100: no barco
    tension: 0.15,       // 1: arrebenta
    run: 0,              // s de corrida que faltam
    nextRun: 1 + random() * 1.5,
    time: 0,
    random,
  };
}

/** Avança a briga; devolve 'landed', 'broke', 'escaped' ou null (continua). */
export function stepFight(f, dt, hold) {
  const s = f.strength;
  f.time += dt;
  if (f.run > 0) f.run -= dt;
  else if ((f.nextRun -= dt) <= 0) {
    f.run = 0.5 + f.random() * 0.7 * s;
    f.nextRun = 1.4 + f.random() * 2.2 / Math.max(s, 0.5);
  }
  const running = f.run > 0;
  if (hold) {
    f.tension += (0.16 + (running ? 0.95 : 0.07) * s) * dt;
    f.progress += (running ? 3 : 18 / (0.6 + 0.5 * s)) * dt;
  } else {
    f.tension -= 0.6 * dt;
    f.progress -= (running ? 4 * s : 1.5) * dt;
  }
  f.tension = Math.min(Math.max(f.tension, 0), 1);
  if (f.tension >= 1) return 'broke';
  if (f.progress <= 0) return 'escaped';
  if (f.progress >= 100) return 'landed';
  return null;
}
