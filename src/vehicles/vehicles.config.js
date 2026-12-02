/**
 * Registro central de veículos. Para adicionar um carro, inclua uma entrada aqui com o caminho
 * do modelo e os nomes dos objetos (definidos no Blender). Nada mais precisa ser alterado no código.
 *
 * Coordenadas no referencial do modelo (glTF): x = esquerda do carro, y = cima, z = frente.
 */
export const VEHICLES = {
  chevette: {
    name: 'Chevette SL',
    model: 'assets/models/vehicles/chevette/chevette.glb',

    /** Material cuja cor é trocada pela opção "Cor do carro". */
    paintMaterial: 'Pintura_Branca',
    colors: ['#e7e7e3', '#c4161c', '#1f4fb5', '#f2b705', '#1b1b1d', '#2e8b57'],
    customizableParts: [
      { objectName: 'Capo', name: 'Capô', materialName: 'Pintura_Branca', originalColor: '#e7e7e3', categories: ['paint'] },
      { objectName: 'Cabine', name: 'Teto e cabine', materialName: 'Pintura_Branca', originalColor: '#e7e7e3', categories: ['paint'] },
      { objectName: 'Carroceria', name: 'Carroceria', materialName: 'Pintura_Branca', originalColor: '#e7e7e3', categories: ['paint'] },
      { objectName: 'Porta_Esquerda', name: 'Porta do motorista', materialName: 'Pintura_Branca', originalColor: '#e7e7e3', categories: ['paint'] },
      { objectName: 'Porta_Direita', name: 'Porta do passageiro', materialName: 'Pintura_Branca', originalColor: '#e7e7e3', categories: ['paint'] },
      { objectName: 'Paralama_Ponta_Esquerda', name: 'Para-lama dianteiro esquerdo', materialName: 'Pintura_Branca', originalColor: '#e7e7e3', categories: ['paint'] },
      { objectName: 'Paralama_Ponta_Direita', name: 'Para-lama dianteiro direito', materialName: 'Pintura_Branca', originalColor: '#e7e7e3', categories: ['paint'] },
      { objectName: 'Tampa_Porta_Malas', name: 'Tampa do porta-malas', materialName: 'Pintura_Branca', originalColor: '#e7e7e3', categories: ['paint'] },
      { objectName: 'Saia_Dianteira', name: 'Saia dianteira', materialName: 'Pintura_Branca', originalColor: '#e7e7e3', categories: ['paint'] },
      { objectName: 'Para_Choque_Dianteiro', name: 'Para-choque dianteiro', materialName: 'Borracha_Preta', originalColor: '#242424', categories: ['trim'] },
      { objectName: 'Para_Choque_Traseiro', name: 'Para-choque traseiro', materialName: 'Borracha_Preta', originalColor: '#242424', categories: ['trim'] },
    ],

    /**
     * Body-kit (preço e nome no catálogo do servidor): objetos do modelo que aparecem quando a peça está
     * instalada, peças originais que somem no lugar dela e de qual peça pintável ela copia a cor enquanto
     * não for pintada (a cor própria fica salva com o id da peça).
     */
    bodyKit: {
      aerofolio: { objects: ['Kit_Aerofolio'], paintFrom: 'Tampa_Porta_Malas' },
      parachoque_dianteiro: { objects: ['Kit_Para_Choque_Dianteiro'], replaces: ['Para_Choque_Dianteiro', 'Saia_Dianteira'], paintFrom: 'Carroceria' },
      parachoque_traseiro: { objects: ['Kit_Para_Choque_Traseiro'], replaces: ['Para_Choque_Traseiro'], paintFrom: 'Carroceria' },
      saias: { objects: ['Kit_Saia_Lateral_Esquerda', 'Kit_Saia_Lateral_Direita'], paintFrom: 'Carroceria' },
    },

    /** Objetos do modelo que se movem separadamente do resto (não entram na fusão de malhas). */
    wheels: {
      fl: 'Roda_Dianteira_Esquerda',
      fr: 'Roda_Dianteira_Direita',
      rl: 'Roda_Traseira_Esquerda',
      rr: 'Roda_Traseira_Direita',
    },
    steeringWheel: 'Volante',
    door: {
      hinge: [0.765, 0, 0.862],
      openAngle: -1.12,
      interactionAction: 'toggleDoor',
      /** Ponto ao lado da porta (x lateral, z) onde o jogador aparece ao sair e pode interagir. */
      standPoint: [1.3, 0.15],
      parts: [
        'Porta_Esquerda', 'Vidro_Porta_Esquerdo', 'Vidro_Quebra_Vento_Esquerdo', 'Borracha_Janela_Porta_Esquerdo',
        'Divisor_Quebra_Vento_Esquerdo', 'Macaneta_Esquerda', 'Macaneta_Esquerda_Base', 'Friso_Porta_Esquerdo',
        'Forro_Porta_Esquerdo', 'Forro_Porta_Esquerdo_Tecido', 'Apoio_Braco_Esquerdo', 'Retrovisor_Esquerdo_Base',
        'Retrovisor_Esquerdo_Carcaca', 'Retrovisor_Esquerdo_Espelho', 'Emblema_Lateral_Esquerdo',
      ],
    },

    /** Materiais das luzes (nomes do Blender). */
    lights: {
      head: 'Lente_Farol',
      tail: 'Lente_Vermelha',
      reverse: 'Lente_Re_Branca',
      indicator: 'Lente_Ambar',
      headlightOffset: [0.5, 0.62, 1.9],
    },

    cockpitCamera: [0.37, 1.13, -0.24],
    driverSeat: { position: [0.37, -0.36, -0.12], tilt: -0.2, scale: 0.92 },
    /** Meias dimensões da carroceria para colisão com o jogador a pé. */
    bodyHalfSize: [0.82, 2.12],
    /** Pontos de contato dos pneus para marcas/fumaça: [lateral, longitudinal, 0 dianteiro | 1 traseiro]. */
    tireContacts: [[0.655, 1.385, 0], [-0.655, 1.385, 0], [0.685, -1.005, 1], [-0.685, -1.005, 1]],

    physics: {
      mass: 1000,            // kg
      yawInertia: 1300,      // kg·m²
      wheelbase: 2.39,       // m
      cgToFront: 1.15,       // m
      cgToRear: 1.24,        // m
      cgHeight: 0.52,        // m
      trackWidth: 1.42,      // m
      wheelRadius: 0.289,    // m
      /** Relações com o diferencial: [ré, neutro, 1ª ... 5ª]. */
      gearRatios: [-9.5, 0, 12.5, 7.6, 5.2, 3.9, 3.1],
      maxTorque: 170,        // N·m
      idleRpm: 900,
      redlineRpm: 7200,
    },

    sound: { baseFrequency: 38, frequencyRange: 120 },

    /** Rebaixamento máximo (m): a lataria do para-lama traseiro encosta no ombro do pneu com ~9,9 cm. */
    suspension: { maxDrop: 0.09 },

    /**
     * Combustível (gasolina), como o carro real: tanque de 58 L e 10,4 km/l na cidade / 13,7 km/l na
     * estrada (ficha técnica do Chevette SL 1.6); idleLph: consumo típico em marcha lenta (L/h).
     * O consumo do jogo é calibrado para chegar perto desses números (ver FuelModel.js).
     */
    fuel: { tankLiters: 58, cityKmL: 10.4, highwayKmL: 13.7, idleLph: 1.0 },
  },

  saveiro: {
    name: 'Saveiro Robust',
    model: 'assets/models/vehicles/saveiro/saveiro.glb',

    paintMaterial: 'Pintura_Branca',
    // branco cristal, vermelho tornado, prata sirius, preto ninja, cinza platinum, azul
    colors: ['#e9e9e6', '#b01522', '#a7abae', '#151618', '#6b6e72', '#1f4fb5'],
    customizableParts: [
      { objectName: 'Capo', name: 'Capô', materialName: 'Pintura_Branca', originalColor: '#e9e9e6', categories: ['paint'] },
      { objectName: 'Cabine', name: 'Teto e cabine', materialName: 'Pintura_Branca', originalColor: '#e9e9e6', categories: ['paint'] },
      { objectName: 'Carroceria', name: 'Carroceria e caçamba', materialName: 'Pintura_Branca', originalColor: '#e9e9e6', categories: ['paint'] },
      { objectName: 'Porta_Esquerda', name: 'Porta do motorista', materialName: 'Pintura_Branca', originalColor: '#e9e9e6', categories: ['paint'] },
      { objectName: 'Porta_Direita', name: 'Porta do passageiro', materialName: 'Pintura_Branca', originalColor: '#e9e9e6', categories: ['paint'] },
      { objectName: 'Tampa_Cacamba', name: 'Tampa da caçamba', materialName: 'Pintura_Branca', originalColor: '#e9e9e6', categories: ['paint'] },
      { objectName: 'Para_Choque_Dianteiro', name: 'Para-choque dianteiro', materialName: 'Pintura_Branca', originalColor: '#e9e9e6', categories: ['paint'] },
      { objectName: 'Para_Choque_Traseiro', name: 'Para-choque traseiro', materialName: 'Pintura_Branca', originalColor: '#e9e9e6', categories: ['paint'] },
      { objectName: 'Retrovisor_Esquerdo_Carcaca', name: 'Retrovisor esquerdo', materialName: 'Pintura_Branca', originalColor: '#e9e9e6', categories: ['paint'] },
      { objectName: 'Retrovisor_Direito_Carcaca', name: 'Retrovisor direito', materialName: 'Pintura_Branca', originalColor: '#e9e9e6', categories: ['paint'] },
    ],

    wheels: {
      fl: 'Roda_Dianteira_Esquerda',
      fr: 'Roda_Dianteira_Direita',
      rl: 'Roda_Traseira_Esquerda',
      rr: 'Roda_Traseira_Direita',
    },
    steeringWheel: 'Volante',
    door: {
      hinge: [0.85, 0, 0.766],
      openAngle: -1.12,
      interactionAction: 'toggleDoor',
      standPoint: [1.35, 0.2],
      parts: [
        'Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Macaneta_Esquerdo', 'Friso_Janela_Esquerdo',
        'Retrovisor_Esquerdo_Base', 'Retrovisor_Esquerdo_Carcaca', 'Retrovisor_Esquerdo_Espelho',
        'Forro_Porta_Esquerda_Apoio', 'Forro_Porta_Esquerda_Macaneta',
      ],
    },

    lights: {
      head: 'Lente_Farol',
      tail: 'Lente_Vermelha',
      reverse: 'Lente_Re_Branca',
      indicator: 'Lente_Ambar',
      headlightOffset: [0.55, 0.79, 2.12],
    },

    cockpitCamera: [0.37, 1.24, -0.29],
    // cabine simples: pouco espaço atrás do banco; inclinação menor e quadril à frente
    // para a cabeça e as costas não atravessarem a parede traseira (d = 2,80 m)
    driverSeat: { position: [0.37, -0.28, -0.152], tilt: -0.12, scale: 0.92 },
    bodyHalfSize: [0.86, 2.25],
    tireContacts: [[0.715, 1.4465, 0], [-0.715, 1.4465, 0], [0.71, -1.3035, 1], [-0.71, -1.3035, 1]],

    physics: {
      mass: 1130,            // kg (cabine simples, vazia)
      yawInertia: 1700,      // kg·m²
      wheelbase: 2.75,       // m
      cgToFront: 1.12,       // m (mais peso na dianteira, caçamba vazia)
      cgToRear: 1.63,        // m
      cgHeight: 0.62,        // m
      trackWidth: 1.48,      // m
      wheelRadius: 0.30,     // m (175/70 R14)
      gearRatios: [-10.6, 0, 13.4, 8.1, 5.5, 4.1, 3.25],
      maxTorque: 180,        // N·m
      idleRpm: 850,
      redlineRpm: 6500,
    },

    sound: { baseFrequency: 34, frequencyRange: 112 },

    /** Rebaixamento máximo (m): limitado pelas caixas de roda da caçamba (folga de ~19 cm). */
    suspension: { maxDrop: 0.17 },

    /** Combustível (gasolina): tanque de 55 L; 10,9 km/l na cidade e 12,1 km/l na estrada (Inmetro, Saveiro Robust 1.6). */
    fuel: { tankLiters: 55, cityKmL: 10.9, highwayKmL: 12.1, idleLph: 0.8 },
  },

  mustang: {
    name: 'Mustang 1965',
    model: 'assets/models/vehicles/mustang/mustang.glb',

    // modelo refeito do zero (carroceria limpa em painéis, cromados, interior); pintura em cor sólida
    paintMaterial: 'Pintura_Mustang',
    // vinho (Vintage Burgundy, como na foto), vermelho, azul, preto, branco, verde
    colors: ['#6e1923', '#a3131d', '#1c3f8c', '#121314', '#e6e4dc', '#1f5a3a'],
    customizableParts: [
      { objectName: 'Capo', name: 'Capô', materialName: 'Pintura_Mustang', originalColor: '#6e1923', categories: ['paint'] },
      { objectName: 'Cabine', name: 'Teto e colunas', materialName: 'Pintura_Mustang', originalColor: '#6e1923', categories: ['paint'] },
      { objectName: 'Carroceria', name: 'Carroceria', materialName: 'Pintura_Mustang', originalColor: '#6e1923', categories: ['paint'] },
      { objectName: 'Porta_Esquerda', name: 'Porta do motorista', materialName: 'Pintura_Mustang', originalColor: '#6e1923', categories: ['paint'] },
      { objectName: 'Porta_Direita', name: 'Porta do passageiro', materialName: 'Pintura_Mustang', originalColor: '#6e1923', categories: ['paint'] },
      { objectName: 'Paralama_Esquerdo', name: 'Para-lama dianteiro esquerdo', materialName: 'Pintura_Mustang', originalColor: '#6e1923', categories: ['paint'] },
      { objectName: 'Paralama_Direito', name: 'Para-lama dianteiro direito', materialName: 'Pintura_Mustang', originalColor: '#6e1923', categories: ['paint'] },
      { objectName: 'Tampa_Porta_Malas', name: 'Tampa do porta-malas', materialName: 'Pintura_Mustang', originalColor: '#6e1923', categories: ['paint'] },
    ],

    wheels: {
      fl: 'Roda_Dianteira_Esquerda',
      fr: 'Roda_Dianteira_Direita',
      rl: 'Roda_Traseira_Esquerda',
      rr: 'Roda_Traseira_Direita',
    },
    steeringWheel: 'Volante',
    door: {
      hinge: [0.83, 0, 0.443],
      openAngle: -1.1,
      interactionAction: 'toggleDoor',
      standPoint: [1.35, -0.05],
      // vidro (sem coluna: hardtop), maçaneta, quebra-vento, frisos e retrovisor giram com a porta
      parts: ['Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Porta_Esquerda_Cromados', 'Porta_Esquerda_Borracha', 'Retrovisor'],
    },

    lights: {
      head: 'Lente_Farol',
      tail: 'Lente_Vermelha',
      reverse: 'Lente_Re_Branca',
      indicator: 'Lente_Ambar',
      headlightOffset: [0.715, 0.68, 2.065],
    },

    cockpitCamera: [0.38, 1.047, -0.33],
    driverSeat: { position: [0.38, -0.463, -0.19], tilt: -0.15, scale: 0.92 },
    bodyHalfSize: [0.88, 2.31],
    tireContacts: [[0.728, 1.432, 0], [-0.728, 1.432, 0], [0.73, -1.365, 1], [-0.73, -1.365, 1]],

    physics: {
      mass: 1300,            // kg (cupê V8)
      yawInertia: 2150,      // kg·m²
      wheelbase: 2.797,      // m
      cgToFront: 1.26,       // m (55% do peso na frente: motor V8)
      cgToRear: 1.537,       // m
      cgHeight: 0.55,        // m
      trackWidth: 1.46,      // m
      wheelRadius: 0.3355,   // m (195/70 R14)
      /** Relações com o diferencial (câmbio de 4 marchas + overdrive, diferencial 3,0). */
      gearRatios: [-8.4, 0, 8.3, 5.8, 4.1, 3.0, 2.55],
      maxTorque: 330,        // N·m (V8 289)
      idleRpm: 700,
      redlineRpm: 5800,
    },

    sound: { baseFrequency: 28, frequencyRange: 96 },

    /** Rebaixamento máximo (m): baixo como o carro real, sobra só ~3 cm entre o pneu e a borda do para-lama. */
    suspension: { maxDrop: 0.028 },

    /** Combustível (gasolina): tanque de 16 galões (61 L); V8 289 faz ~12 mpg (5,1 km/l) na cidade e ~17 mpg (7,2 km/l) na estrada. */
    fuel: { tankLiters: 61, cityKmL: 5.1, highwayKmL: 7.2, idleLph: 2.0 },
  },

  civic: {
    name: 'Civic Cupê 1996',
    // modelo "Honda Civic (Mk6) coupe 1996" (Nieve5677, CC-BY-4.0), preparado por blender/scripts/importados/civic_cupe.py
    model: 'assets/models/vehicles/civic/civic.glb',

    paintMaterial: 'Pintura_Civic',
    // Frost White, Milano Red, Granada Black, Vogue Silver, Supersonic Blue, Cypress Green
    colors: ['#e9e9e5', '#a5141b', '#16171a', '#a9adb1', '#1d3b6e', '#2a5a3c'],
    customizableParts: [
      { objectName: 'Capo', name: 'Capô', materialName: 'Pintura_Civic', originalColor: '#e9e9e5', categories: ['paint'] },
      { objectName: 'Teto', name: 'Teto', materialName: 'Pintura_Civic', originalColor: '#e9e9e5', categories: ['paint'] },
      { objectName: 'Carroceria', name: 'Carroceria', materialName: 'Pintura_Civic', originalColor: '#e9e9e5', categories: ['paint'] },
      { objectName: 'Porta_Esquerda', name: 'Porta do motorista', materialName: 'Pintura_Civic', originalColor: '#e9e9e5', categories: ['paint'] },
      { objectName: 'Porta_Direita', name: 'Porta do passageiro', materialName: 'Pintura_Civic', originalColor: '#e9e9e5', categories: ['paint'] },
      { objectName: 'Paralama_Esquerdo', name: 'Para-lama dianteiro esquerdo', materialName: 'Pintura_Civic', originalColor: '#e9e9e5', categories: ['paint'] },
      { objectName: 'Paralama_Direito', name: 'Para-lama dianteiro direito', materialName: 'Pintura_Civic', originalColor: '#e9e9e5', categories: ['paint'] },
      { objectName: 'Tampa_Porta_Malas', name: 'Tampa do porta-malas', materialName: 'Pintura_Civic', originalColor: '#e9e9e5', categories: ['paint'] },
      { objectName: 'Para_Choque_Dianteiro', name: 'Para-choque dianteiro', materialName: 'Pintura_Civic', originalColor: '#e9e9e5', categories: ['paint'] },
      { objectName: 'Para_Choque_Traseiro', name: 'Para-choque traseiro', materialName: 'Pintura_Civic', originalColor: '#e9e9e5', categories: ['paint'] },
      { objectName: 'Retrovisor_Esquerdo_Carcaca', name: 'Retrovisor esquerdo', materialName: 'Pintura_Civic', originalColor: '#e9e9e5', categories: ['paint'] },
      { objectName: 'Retrovisor_Direito_Carcaca', name: 'Retrovisor direito', materialName: 'Pintura_Civic', originalColor: '#e9e9e5', categories: ['paint'] },
    ],

    wheels: {
      fl: 'Roda_Dianteira_Esquerda',
      fr: 'Roda_Dianteira_Direita',
      rl: 'Roda_Traseira_Esquerda',
      rr: 'Roda_Traseira_Direita',
    },
    steeringWheel: 'Volante',
    door: {
      hinge: [0.861, 0, 0.842],
      openAngle: -1.12,
      interactionAction: 'toggleDoor',
      standPoint: [1.35, 0.2],
      // cupê: porta longa, sem coluna de quebra-vento; o retrovisor é preso nela
      parts: ['Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Porta_Esquerda_Borracha', 'Forro_Porta_Esquerda',
        'Retrovisor_Esquerdo_Carcaca', 'Retrovisor_Esquerdo_Espelho'],
    },

    lights: {
      head: 'Lente_Farol',
      tail: 'Lente_Vermelha',
      reverse: 'Lente_Re_Branca',
      indicator: 'Lente_Ambar',
      headlightOffset: [0.632, 0.668, 1.968],
    },

    cockpitCamera: [0.396, 1.14, -0.25],
    driverSeat: { position: [0.396, -0.35, -0.132], tilt: -0.2, scale: 0.92 },
    bodyHalfSize: [0.9, 2.25],
    tireContacts: [[0.787, 1.396, 0], [-0.787, 1.396, 0], [0.787, -1.282, 1], [-0.787, -1.282, 1]],

    physics: {
      mass: 1120,            // kg (cupê EX 1.6 VTEC)
      yawInertia: 1650,      // kg·m²
      wheelbase: 2.678,      // m (medido no modelo)
      cgToFront: 1.045,      // m (61% do peso na frente: tração e motor dianteiros)
      cgToRear: 1.633,       // m
      cgHeight: 0.5,         // m
      trackWidth: 1.575,     // m
      wheelRadius: 0.305,    // m (185/65 R14)
      /** Relações com o diferencial (4,25): ré 3,15; 1ª 3,25; 2ª 1,76; 3ª 1,17; 4ª 0,91; 5ª 0,70. */
      gearRatios: [-13.4, 0, 13.8, 7.5, 5.0, 3.86, 2.98],
      maxTorque: 144,        // N·m (D16Y8, 127 cv)
      idleRpm: 750,
      redlineRpm: 7200,
    },

    sound: { baseFrequency: 40, frequencyRange: 130 },

    /** Rebaixamento máximo (m): sobram ~5,4 cm entre o pneu dianteiro e a borda do para-lama. */
    suspension: { maxDrop: 0.05 },

    /** Combustível (gasolina): tanque de 45 L; ~12,3 km/l na cidade e ~14,9 km/l na estrada (EPA 1996, cupê manual). */
    fuel: { tankLiters: 45, cityKmL: 12.3, highwayKmL: 14.9, idleLph: 0.7 },
  },

  porsche: {
    name: 'Porsche 911 Turbo 1975',
    // modelo "Porsche 911 (930) Turbo 1975" (Lexyc16, CC-BY-4.0), preparado por blender/scripts/importados/porsche_930.py
    model: 'assets/models/vehicles/porsche/porsche.glb',

    paintMaterial: 'Pintura_Porsche',
    // preto, Guards Red, Grand Prix White, prata, Minerva Blue, amarelo
    colors: ['#141416', '#c8102e', '#ece9df', '#b6b8ba', '#1c2f5a', '#e0a800'],
    customizableParts: [
      { objectName: 'Capo', name: 'Capô', materialName: 'Pintura_Porsche', originalColor: '#141416', categories: ['paint'] },
      { objectName: 'Teto', name: 'Teto', materialName: 'Pintura_Porsche', originalColor: '#141416', categories: ['paint'] },
      { objectName: 'Carroceria', name: 'Carroceria', materialName: 'Pintura_Porsche', originalColor: '#141416', categories: ['paint'] },
      { objectName: 'Porta_Esquerda', name: 'Porta do motorista', materialName: 'Pintura_Porsche', originalColor: '#141416', categories: ['paint'] },
      { objectName: 'Porta_Direita', name: 'Porta do passageiro', materialName: 'Pintura_Porsche', originalColor: '#141416', categories: ['paint'] },
      { objectName: 'Para_Choque_Dianteiro', name: 'Para-choque dianteiro', materialName: 'Pintura_Porsche', originalColor: '#141416', categories: ['paint'] },
      { objectName: 'Para_Choque_Traseiro', name: 'Para-choque traseiro', materialName: 'Pintura_Porsche', originalColor: '#141416', categories: ['paint'] },
      { objectName: 'Retrovisor_Esquerdo_Carcaca', name: 'Retrovisor esquerdo', materialName: 'Pintura_Porsche', originalColor: '#141416', categories: ['paint'] },
      { objectName: 'Retrovisor_Direito_Carcaca', name: 'Retrovisor direito', materialName: 'Pintura_Porsche', originalColor: '#141416', categories: ['paint'] },
    ],

    wheels: {
      fl: 'Roda_Dianteira_Esquerda',
      fr: 'Roda_Dianteira_Direita',
      rl: 'Roda_Traseira_Esquerda',
      rr: 'Roda_Traseira_Direita',
    },
    steeringWheel: 'Volante',
    door: {
      hinge: [0.756, 0, 0.683],
      openAngle: -1.1,
      interactionAction: 'toggleDoor',
      standPoint: [1.3, 0.15],
      parts: ['Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Porta_Esquerda_Borracha', 'Porta_Esquerda_Macaneta',
        'Forro_Porta_Esquerda', 'Retrovisor_Esquerdo_Carcaca', 'Retrovisor_Esquerdo_Espelho'],
    },

    lights: {
      head: 'Lente_Farol',
      tail: ['Lente_Vermelha', 'Faixa_Traseira'],   // as lanternas são estreitas: a faixa acende junto
      reverse: 'Lente_Re_Branca',
      indicator: 'Lente_Ambar',
      headlightOffset: [0.619, 0.675, 1.792],
    },

    cockpitCamera: [0.36, 1.11, -0.25],
    driverSeat: { position: [0.36, -0.38, -0.132], tilt: -0.2, scale: 0.92 },
    bodyHalfSize: [0.88, 2.14],
    tireContacts: [[0.714, 1.222, 0], [-0.714, 1.222, 0], [0.73, -1.052, 1], [-0.73, -1.052, 1]],

    physics: {
      mass: 1140,            // kg (930 Turbo 3.0)
      yawInertia: 1550,      // kg·m²
      wheelbase: 2.274,      // m
      cgToFront: 1.364,      // m (motor traseiro: só 40% do peso na frente)
      cgToRear: 0.91,        // m
      cgHeight: 0.48,        // m
      trackWidth: 1.444,     // m (média: 1,428 na frente, 1,459 atrás)
      wheelRadius: 0.317,    // m
      /** Câmbio de 4 marchas do 930 com diferencial 4,222: ré 2,44; 1ª 2,25; 2ª 1,30; 3ª 0,89; 4ª 0,66. */
      gearRatios: [-10.3, 0, 9.5, 5.5, 3.77, 2.77],
      maxTorque: 343,        // N·m (3.0 turbo, 260 cv)
      idleRpm: 950,
      redlineRpm: 6800,
    },

    sound: { baseFrequency: 30, frequencyRange: 105 },

    /** Rebaixamento máximo (m): o pneu fica a ~2,7 cm da borda do para-lama alargado. */
    suspension: { maxDrop: 0.02 },

    /** Combustível (gasolina): tanque de 80 L; ~6 km/l na cidade e ~9 km/l na estrada. */
    fuel: { tankLiters: 80, cityKmL: 6.0, highwayKmL: 9.0, idleLph: 1.4 },
  },
};
