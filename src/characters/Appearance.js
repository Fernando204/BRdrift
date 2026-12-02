/**
 * Aparência de um personagem: corpo, tom de pele, cabelo, roupas e altura.
 *
 * - NPCs: aleatória (random), cada um diferente.
 * - Jogadores: derivada do nome (fromSeed). Todo cliente calcula a mesma aparência a partir do nome,
 *   então nada disso precisa trafegar na rede e o jogador se vê igual a como os outros o veem.
 */
export const BODIES = ['male', 'female'];
export const HAIRS = {
  male: ['Hair_Buzzed', 'Hair_SimpleParted', 'Hair_SimpleParted'],
  female: ['Hair_Long', 'Hair_Buns', 'Hair_BuzzedFemale'],
};

// tons multiplicados pela textura de pele (que já é um tom médio claro)
const SKIN_TONES = [0xffffff, 0xf3dccb, 0xe6c2a2, 0xc89470, 0x9c6a48, 0x6e4630];
// o cabelo tem textura quase branca: a cor final é esta
const HAIR_COLORS = [0x2a1d14, 0x1a1512, 0x4a3020, 0x6b4a2e, 0x8c6a3f, 0xc9a66b, 0x7a3b1f, 0x8a8a86];
const SHIRT_COLORS = [0xeeeeea, 0x1e2733, 0xb3261e, 0x2f5f9e, 0x3c7d4f, 0xd8a31a, 0x6b4c8a, 0x8c8f94, 0xd96b2b, 0x1d6f73, 0xc7b79a, 0x2b2b2b];
const PANTS_COLORS = [0x26344d, 0x1f2a3d, 0x3a3a3c, 0x1a1a1a, 0x5b4a36, 0x6d6f5a, 0x8a7d66, 0x40506a];
const SHOE_COLORS = [0xf2f2f0, 0x1b1b1b, 0x3b2a1e, 0x8d8f93, 0xb83a2e, 0x24324f];

/** Gerador pseudoaleatório determinístico (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

function build(rand, overrides = {}) {
  const pick = list => list[Math.floor(rand() * list.length) % list.length];
  const body = overrides.body ?? (rand() < 0.55 ? 'male' : 'female');
  const look = {
    body,
    skin: pick(SKIN_TONES),
    hair: pick(HAIRS[body]),
    hairColor: pick(HAIR_COLORS),
    beard: body === 'male' && rand() < 0.35,
    shirt: pick(SHIRT_COLORS),
    pants: pick(PANTS_COLORS),
    shoes: pick(SHOE_COLORS),
    longSleeves: rand() < 0.3,
    shorts: rand() < 0.18,
    // altura final ≈ 1,81 m × escala (homens) e 1,75 m × escala (mulheres)
    scale: body === 'male' ? 0.94 + rand() * 0.06 : 0.93 + rand() * 0.05,
    walkStyle: rand() < 0.25 ? 'formal' : 'normal',
  };
  if (look.shorts) look.longSleeves = false;
  return Object.assign(look, overrides);
}

export const Appearance = {
  /** Aparência aleatória (NPCs). overrides fixa campos (ex.: uniforme do frentista). */
  random(overrides, random = Math.random) {
    return build(random, overrides);
  },
  /** Mesma entrada → mesma aparência, em qualquer cliente. */
  fromSeed(seed, overrides) {
    return build(rng(hashString(seed)), overrides);
  },
  /**
   * Jogadores (você e os outros jogadores online): o modelo próprio do jogador ("The DJ"). Os campos da
   * aparência pelo nome ficam como reserva, caso o modelo não carregue.
   */
  player(name) {
    return { ...build(rng(hashString(name)), { body: 'male' }), body: 'dj', scale: 1, walkStyle: 'normal' };
  },
  /** Chave curta usada para reaproveitar materiais idênticos. */
  key(look) {
    return [look.body, look.skin, look.shirt, look.pants, look.shoes, look.longSleeves ? 1 : 0, look.shorts ? 1 : 0].join('|');
  },
};
