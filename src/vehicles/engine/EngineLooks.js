import { C } from './EngineParts.js';

/**
 * Aparência de cada motor no cofre: só o que o distingue. O resto (bloco, coletores, polias, alternador, câmbio, turbo) sai do
 * layout e do nível de turbo, em EngineModels.js.
 *
 *  block, head   cor do bloco e do cabeçote
 *  cover         tampa de válvulas: 'ribbed' (alumínio com nervuras), 'steel' (chapa), 'twin' (dois comandos), 'plastic' (capa inteira)
 *  coverColor, accent
 *  intake        'carb' (carburador com filtro redondo), 'runners' (coletor de alumínio), 'plastic' (coletor de plástico), 'stacks' (borboletas)
 *  spark         'distributor' (cabos de vela), 'coils' (bobinas sobre as velas), 'none' (diesel)
 *  fan           'belt' (hélice no motor); sem isso, o ventilador é elétrico, no radiador
 */
const LOOKS = {
  // ---- originais dos carros
  gm_16s_chevette: { block: 0x2b2d30, head: C.iron, cover: 'steel', coverColor: 0x2f5f9e, intake: 'carb', filter: 0x1b1c1e, filterR: 0.135, spark: 'distributor', fan: 'belt' },
  vw_ea211_16_saveiro: { block: C.alu, head: C.alu, cover: 'plastic', coverColor: 0x1b1c1d, accent: C.alu, intake: 'plastic', spark: 'coils' },
  ford_289_v8: { block: 0x101113, head: 0x101113, cover: 'steel', coverColor: C.gold, intake: 'carb', filter: C.gold, filterR: 0.19, spark: 'distributor', fan: 'belt' },
  honda_d16y8: { block: C.alu, head: C.alu, cover: 'ribbed', coverColor: 0x26282a, accent: C.steel, intake: 'runners', spark: 'distributor', wires: C.blue },
  porsche_930_30t: { block: C.cast, head: C.cast, cover: 'ribbed', coverColor: 0x1c1d1f, intake: 'runners', spark: 'distributor' },
  ford_coyote_50: { block: C.alu, head: C.alu, cover: 'plastic', coverColor: 0x18191b, accent: C.blue, intake: 'plastic', spark: 'coils' },
  vw_ea888_20_tsi: { block: C.iron, head: C.alu, cover: 'plastic', coverColor: 0x151617, accent: C.red, intake: 'plastic', spark: 'coils' },
  vw_ea111_16_gol: { block: C.iron, head: C.alu, cover: 'steel', coverColor: 0x202224, intake: 'plastic', plenumTop: true, spark: 'distributor' },
  gm_20_familia2: { block: 0x2a2c2e, head: C.alu, cover: 'ribbed', coverColor: C.alu, intake: 'runners', spark: 'distributor' },
  ford_cht_16: { block: 0x23262a, head: C.iron, cover: 'steel', coverColor: 0x26292c, intake: 'carb', filter: 0x1c1d1f, filterR: 0.15, spark: 'distributor' },
  honda_k20c1: { block: C.alu, head: C.alu, cover: 'plastic', coverColor: 0xa81418, accent: C.steel, intake: 'plastic', spark: 'coils' },
  om471: { block: 0x5f666b, head: 0x5f666b, cover: 'plastic', coverColor: 0x202326, accent: C.steel, intake: 'runners', spark: 'none', fan: 'belt', diesel: true },
};

/** Motores de troca: pela marca e pelo tipo. */
function swapLook(spec) {
  const old = /carb|250-S|AP-1800/i.test(spec.name || '') || /carburador/i.test(spec.note || '');
  const colors = { Volkswagen: 0x1b1c1e, Audi: 0x1a1b1d, Toyota: 0x8c9093, Nissan: 0x8b1a1a, BMW: 0x1d1f22, Chevrolet: 0x24262a, Porsche: 0x1c1d1f, 'Mercedes-Benz': 0x2a2c30, Bugatti: 0x9ba0a4 };
  const twin = spec.cylinders === 4 ? /16V|SR20|4A-GE/i.test(spec.name) : /JZ|RB|TFSI|S65|M156/i.test(spec.name);
  return {
    block: old ? C.iron : C.cast, head: C.alu, coverColor: colors[spec.brand] ?? 0x222426, accent: C.steel,
    cover: old ? 'steel' : twin ? 'twin' : 'plastic', intake: old ? 'carb' : spec.cylinders >= 8 ? 'plastic' : 'runners',
    filter: C.chrome, filterR: 0.16, spark: old ? 'distributor' : 'coils', fan: old ? 'belt' : null,
  };
}

export const lookFor = spec => LOOKS[spec.id] || swapLook(spec);
