// peças originais do Mustang RTR que saem no lugar das do body-kit
const MUSTANG_FRENTE = ['Para_Choque_Dianteiro', 'Fixo_FordM_CarPaint_Trim_PlasticSmoothBlack_Max1_1', 'Fixo_RTR_BM_GrilleB_Max_002_1', 'Fixo_RTR_BM_GrilleB_Max_002_2',
        'Fixo_RTR_BM_CarPaint_Trim_CarbonA_Max1_2', 'Fixo_Luzes_Carcaca_9', 'Fixo_FordM_Badge_Max_006_4', 'Neblina_Dianteira', 'Neblina_Dianteira_Fundo'];
const MUSTANG_LABIO = ['Labio_Dianteiro', 'Labio_Dianteiro_Fundo', 'Labio_Dianteiro_Suporte'];
const MUSTANG_DIFUSOR = ['Fixo_RTR_BM_CarPaint_Trim_CarbonA_Max1_1', 'Fixo_FordM_Opaque_PlasticRoughBlack_Max1_10'];
const MUSTANG_CAPO = ['Capo', 'Fixo_FordM_GrilleA_Max_002_1', 'Fixo_FordM_Opaque_PlasticRoughBlack_Max1_8'];
/** Molduras de fábrica das caixas de roda da Saveiro, que saem quando entram alargadores. */
const SAVEIRO_MOLDURAS = ['Alargador_Dianteiro_Esquerdo', 'Alargador_Dianteiro_Direito', 'Alargador_Traseiro_Esquerdo', 'Alargador_Traseiro_Direito'];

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

    /** Vidro mais claro que o padrão, sem película, como o original. */
    glass: { opacity: 0.2, color: 0x1f2c28, metalness: 0.1 },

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
      aerofolio_classico: { objects: ['Kit_Aerofolio_Classico'], paintFrom: 'Tampa_Porta_Malas' },
      parachoque_dianteiro: { objects: ['Kit_Para_Choque_Dianteiro'], replaces: ['Para_Choque_Dianteiro', 'Saia_Dianteira', 'Saia_Dianteira_Entradas_Ar'], paintFrom: 'Carroceria' },
      parachoque_traseiro: { objects: ['Kit_Para_Choque_Traseiro'], replaces: ['Para_Choque_Traseiro'], paintFrom: 'Carroceria' },
      // span: base e topo da saia (m); com o carro muito baixo ela encurta por baixo para não entrar no asfalto
      saias: { objects: ['Kit_Saia_Lateral_Esquerda', 'Kit_Saia_Lateral_Direita'], paintFrom: 'Carroceria', span: [0.11, 0.218] },
      // kit "Drift" (blender/scripts/chevette/kit_drift.py): seis peças independentes, instaladas em qualquer combinação
      aerofolio_drift: { objects: ['Kit_Drift_Aerofolio'], paintFrom: 'Tampa_Porta_Malas' },
      parachoque_dianteiro_drift: { objects: ['Kit_Drift_Para_Choque_Dianteiro'], replaces: ['Para_Choque_Dianteiro', 'Saia_Dianteira', 'Saia_Dianteira_Entradas_Ar'], paintFrom: 'Carroceria' },
      parachoque_traseiro_drift: { objects: ['Kit_Drift_Para_Choque_Traseiro'], replaces: ['Para_Choque_Traseiro'], paintFrom: 'Carroceria' },
      saia_esquerda_drift: { objects: ['Kit_Drift_Saia_Lateral_Esquerda'], paintFrom: 'Carroceria' },
      saia_direita_drift: { objects: ['Kit_Drift_Saia_Lateral_Direita'], paintFrom: 'Carroceria' },
      persiana_traseira: { objects: ['Kit_Drift_Persiana_Traseira'] },   // toda preta: não é pintada
      // Ducktails (blender/scripts/chevette/ducktails.py): a aba dos dois maiores cobre a faixa dos letreiros da tampa, que saem como no carro real
      ducktail_classico: { objects: ['Kit_Ducktail_Classico'], paintFrom: 'Tampa_Porta_Malas' },
      ducktail_esportivo: { objects: ['Kit_Ducktail_Esportivo'], paintFrom: 'Tampa_Porta_Malas' },
      ducktail_largo: { objects: ['Kit_Ducktail_Largo'], replaces: ['Emblema_Traseiro'], paintFrom: 'Tampa_Porta_Malas' },
      ducktail_agressivo: { objects: ['Kit_Ducktail_Agressivo'], replaces: ['Emblema_Traseiro'], paintFrom: 'Tampa_Porta_Malas' },
    },

    /** Objetos do modelo que se movem separadamente do resto (não entram na fusão de malhas). */
    // medidas de roda da oficina (WheelSize.js): aro de fábrica, raio da aba do aro no modelo (m) e o pneu de cada aro
    wheelSize: { stock: 13, flange: 0.181, tires: { 13: '175/70', 14: '185/60', 15: '195/50', 16: '205/45', 17: '205/40' } },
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
      /** Ponto ao lado da porta (x lateral, z) onde o jogador aparece ao sair e pode interagir. */
      standPoint: [1.3, 0.15],
      parts: [
        'Porta_Esquerda', 'Vidro_Porta_Esquerdo', 'Vidro_Quebra_Vento_Esquerdo', 'Borracha_Janela_Porta_Esquerdo',
        'Divisor_Quebra_Vento_Esquerdo', 'Macaneta_Esquerda', 'Macaneta_Esquerda_Base', 'Friso_Porta_Esquerdo',
        'Forro_Porta_Esquerdo', 'Forro_Porta_Esquerdo_Tecido', 'Apoio_Braco_Esquerdo', 'Retrovisor_Esquerdo_Base',
        'Retrovisor_Esquerdo_Carcaca', 'Retrovisor_Esquerdo_Espelho', 'Emblema_Lateral_Esquerdo',
      ],
    },
    hood: { name: 'capô', hinge: [0, 0.885, 0.945], openAngle: -0.95, standPoint: [0, 2.7],
      bay: { z: [0.98, 1.93], corner: 0.02, w: 0.62, a: 0.5, floor: 0.24, shelf: 0.66, top: [0.86, 0.72], engine: { x: 0.0 }, battery: [-0.46, 1.68], washer: [0.44, 1.72], booster: 0.34, coolant: [-0.5, 1.3], rod: { x: 0.5, z: 1.86, at: [0.5, 1.45] } },
      parts: ['Capo'] },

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
    /** Neon inferior (m, referencial do carro): metade da largura dos tubos laterais, z do tubo dianteiro e do traseiro,
     *  altura, alcance do brilho no asfalto e arredondamento dos cantos. Medidas deste modelo (ver neonLayout em Neon.js). */
    neon: { halfWidth: 0.54, front: 1.77, rear: -1.45, y: 0.060, radius: 0.90, corner: 0.14 },
    /** Pontos de contato dos pneus para marcas/fumaça: [lateral, longitudinal, 0 dianteiro | 1 traseiro]. */
    tireContacts: [[0.655, 1.385, 0], [-0.655, 1.385, 0], [0.685, -1.005, 1], [-0.685, -1.005, 1]],

    /**
     * Cofre do motor (troca de motor, vehicles/Chassis.js): z e y do centro de massa do motor em relação ao centro
     * de gravidade do carro (m; z > 0 para a frente) e o maior porte de motor que cabe sem cortar nem reforçar
     * (ver SIZE_NAMES em engine/Engines.js). transverse: motor atravessado (tração dianteira).
     */
    engineBay: { z: 0.9, y: 0.5, size: 3, transverse: false },
    /**
     * Freios de fábrica (vehicles/Chassis.js): força máxima somada nos quatro pneus (N, pedal no fundo, pastilha
     * fria), fração dela no eixo dianteiro e a descrição. As peças da oficina (discos, pastilhas, pinças,
     * sistema e freio de mão) partem daqui.
     */
    brakes: { force: 9500, bias: 0.68, handbrake: 1.15, text: 'disco sólido na frente, tambor atrás' },

    physics: {
      mass: 1000,            // kg
      yawInertia: 1300,      // kg·m²
      wheelbase: 2.39,       // m
      steerLock: 40,         // graus: ângulo máximo da roda da frente de fábrica (o kit de ângulo soma)
      cgToFront: 1.15,       // m
      cgToRear: 1.24,        // m
      cgHeight: 0.52,        // m
      trackWidth: 1.42,      // m
      wheelRadius: 0.289,    // m
      /** Relações com o diferencial: [ré, neutro, 1ª ... 5ª]. */
      gearRatios: [-9.5, 0, 12.5, 7.6, 5.2, 3.9, 3.1],
      /**
       * Diferencial do eixo motriz (Differential.js): preload é o torque (N·m) que sempre passa de uma roda para a outra;
       * power e coast, a fração do torque de entrada que o blocante transfere acelerando e com o pé fora. Sem o campo, aberto.
       * tireWidth: [dianteiro, traseiro] em mm quando os eixos usam pneus diferentes. rollFront: parte da transferência de
       * carga em curva que fica na frente (barra estabilizadora mais dura na frente = mais que 0,56).
       */
      diff: { preload: 25, power: 0.06, coast: 0.05 },    // aberto
      maxTorque: 170,        // N·m
      idleRpm: 900,
      redlineRpm: 7200,
    },

    sound: { baseFrequency: 38, frequencyRange: 120 },

    /**
     * Rebaixamento máximo (m). Com as rodas retas, a borda do para-lama traseiro encosta no ombro do pneu com
     * ~9,9 cm; a cambagem (graus no máximo) recolhe o topo do pneu para baixo da lata. O limite são os
     * para-choques do body-kit, que ficam a ~1 cm do chão.
     */
    suspension: { maxDrop: 0.13, camber: 3.5 },

    /**
     * Combustível (gasolina), como o carro real: tanque de 58 L e 10,4 km/l na cidade / 13,7 km/l na
     * estrada (ficha técnica do Chevette SL 1.6); idleLph: consumo típico em marcha lenta (L/h).
     * O consumo do jogo é calibrado para chegar perto desses números (ver FuelModel.js).
     */
    fuel: { tankLiters: 58, cityKmL: 10.4, highwayKmL: 13.7, idleLph: 1.0 },

    /**
     * Tunagem de desempenho (ver src/vehicles/Tuning.js): potência de ficha (cv), tração, turbo, nitro e
     * ponteiras do escapamento (chama do nitro, no referencial do modelo).
     * turbo.stockBar: pressão do turbo de fábrica (0 = aspirado); turbo.bar: pressão extra de cada nível do kit
     * (básico, intermediário, avançado); maxTorqueMul: limite do motor/câmbio para turbo + nitro juntos.
     * nitro: cilindro (kg), vazão com o botão apertado (kg/s) e ganho de torque. Os números do nitro são os
     * mesmos de server/src/main/resources/catalog.json (o servidor controla o consumo).
     */
    // motor 1.6 antigo: pressão do turbo limitada
    tuning: {
      powerCv: 73,
      drivetrain: 'RWD',
      turbo: { stockBar: 0, bar: [0.35, 0.6, 0.85], gainPerBar: 0.55, spoolRpm: 2600 },
      maxTorqueMul: 1.8,
      nitro: { tankKg: 2.3, flowKgS: 0.092, gain: 0.5 },
      exhaust: [[-0.42, 0.26, -2.06]],
    },

    /**
     * Motor de verdade (src/vehicles/engine/EngineModel.js): só nos carros com este bloco a física usa o
     * modelo de motor (curva de torque calculada, câmbio, inércia, ar e rolagem). Os outros carros seguem
     * com a física antiga.
     *  - geometria: cilindros, diâmetro e curso (mm), taxa de compressão; alimentação: carb | mpfi | cis;
     *  - idle / limiter: marcha lenta e corte de giro da ECU original (rpm);
     *  - cam: perfil do comando (giro em que enche melhor, VE no pico, largura abaixo/acima, rpm); vtec: o
     *    segundo perfil e o giro em que a ECU troca;
     *  - flow: perda de pressão de cada trecho (admissão, cabeçote, escape) na potência máxima original;
     *  - eff: qualidade da combustão; friction: fator do atrito; knockLimit: índice de detonação tolerado;
     *  - limits: torque que pistões, bielas e virabrequim aguentam (N·m) e giros máximos (molas, bielas, virabrequim);
     *  - inertia: virabrequim + volante + embreagem (kg·m²); wheelInertia: cada roda com pneu (kg·m²);
     *  - driveline: rendimento do câmbio e diferencial; aero: área frontal × Cx (m²) e resistência à rolagem;
     *  - nitroShotCv: potência do kit de nitro (cv constante acima de nitroFromRpm);
     *  - ref: ficha do carro real (cv, N·m, giros, 0–100 e velocidade máxima), usada na calibração e nos testes;
     *  - id, weight (kg do conjunto) e size (porte): o motor na troca de motor (engine/Engines.js): este motor pode
     *    ir para outros carros e outros motores podem vir para este.
     */
    engine: {
      id: 'gm_16s_chevette', weight: 125, size: 2,
      name: '1.6/S OHC 8V a gasolina (carburador)',
      layout: 'I4', cylinders: 4, bore: 82, stroke: 75.7, compression: 8.5,
      fuelSystem: 'carb', idle: 900, limiter: 6300,
      cam: { rpm: 3600, ve: 0.97, low: 3530, high: 7250 },
      flow: { intake: 0.1, head: 0.1, exhaust: 0.07 },
      eff: 0.8, friction: 1, knockLimit: 10.3,
      limits: { pistons: 200, rods: 190, crank: 240, valvetrainRpm: 6500, rodsRpm: 6800, crankRpm: 7200 },
      inertia: 0.12, wheelInertia: 0.8, driveline: 0.88,
      aero: { cda: 0.82, crr: 0.013 },
      nitroShotCv: 40,
      ref: { powerCv: 73, powerRpm: 5800, torque: 125.5, torqueRpm: 3200, zeroTo100: 16, topSpeed: 150,
        source: 'Ficha GM Chevette SL 1.6/S gasolina: 73 cv a 5.800 rpm, 12,8 kgfm a 3.200 rpm, taxa 8,5:1, ~150 km/h, 0–100 ~16 s' },
    },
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

    /** Body-kit (blender/scripts/importados/kits_carros.py): peças somadas à lataria, livres para misturar. */
    bodyKit: {
      splitter_street: { objects: ['Kit_Splitter_Street'] },
      splitter_track: { objects: ['Kit_Splitter_Track'], paintFrom: 'Para_Choque_Dianteiro' },
      saias_street: { objects: ['Kit_Saias_Street'], paintFrom: 'Carroceria' },
      saias_track: { objects: ['Kit_Saias_Track'] },
      difusor_street: { objects: ['Kit_Difusor_Street'] },
      aerofolio_teto: { objects: ['Kit_Aerofolio_Teto'], paintFrom: 'Cabine' },
      aerofolio_cacamba: { objects: ['Kit_Aerofolio_Cacamba'], paintFrom: 'Tampa_Cacamba' },
      alargadores_cross: { objects: ['Kit_Alargadores_Cross'], replaces: SAVEIRO_MOLDURAS, wheelOut: 0.024 },
      alargadores_widebody: { objects: ['Kit_Alargadores_Widebody'], replaces: SAVEIRO_MOLDURAS, paintFrom: 'Carroceria', wheelOut: 0.038 },
      capo_tomada: { objects: ['Kit_Capo_Tomada'], paintFrom: 'Capo' },
      santo_antonio: { objects: ['Kit_Santo_Antonio'] },
      capota_maritima: { objects: ['Kit_Capota_Maritima'] },
    },

    wheelSize: { stock: 14, flange: 0.226, tires: { 14: '175/70', 15: '195/55', 16: '195/50', 17: '205/45', 18: '215/35' } },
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
      standPoint: [1.35, 0.2],
      parts: [
        'Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Macaneta_Esquerdo', 'Friso_Janela_Esquerdo',
        'Retrovisor_Esquerdo_Base', 'Retrovisor_Esquerdo_Carcaca', 'Retrovisor_Esquerdo_Espelho',
        'Forro_Porta_Esquerda_Apoio', 'Forro_Porta_Esquerda_Macaneta',
      ],
    },
    hood: { name: 'capô', hinge: [0, 1.0, 0.86], openAngle: -0.95, standPoint: [0, 2.85],
      bay: { z: [0.93, 2.02], w: 0.78, a: 0.56, floor: 0.24, shelf: 0.72, top: [0.97, 0.88], engine: { z: 1.5, dir: -1 }, battery: [0.58, 1.72], airbox: [0.55, 1.36], washer: [-0.62, 1.78], coolant: [-0.62, 1.15], fuses: [0.66, 1.1], booster: 0.4, rod: { x: 0.6, z: 1.95, at: [0.55, 1.55] } },
      parts: ['Capo', 'Kit_Capo_Tomada'] },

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
    /** Neon inferior (m, referencial do carro): metade da largura dos tubos laterais, z do tubo dianteiro e do traseiro,
     *  altura, alcance do brilho no asfalto e arredondamento dos cantos. Medidas deste modelo (ver neonLayout em Neon.js). */
    neon: { halfWidth: 0.59, front: 1.90, rear: -1.75, y: 0.065, radius: 0.85, corner: 0.12 },
    tireContacts: [[0.715, 1.4465, 0], [-0.715, 1.4465, 0], [0.71, -1.3035, 1], [-0.71, -1.3035, 1]],

    engineBay: { z: 1.22, y: 0.55, size: 2, transverse: true },
    brakes: { force: 10500, bias: 0.7, text: 'disco ventilado na frente, tambor atrás' },

    physics: {
      mass: 1130,            // kg (cabine simples, vazia)
      yawInertia: 1700,      // kg·m²
      wheelbase: 2.75,       // m
      steerLock: 37,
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

    tuning: {
      powerCv: 104,
      drivetrain: 'FWD',
      turbo: { stockBar: 0, bar: [0.4, 0.7, 1.0], gainPerBar: 0.55, spoolRpm: 2600 },
      maxTorqueMul: 1.8,
      nitro: { tankKg: 2.3, flowKgS: 0.092, gain: 0.45 },
      exhaust: [[-0.55, 0.36, -2.24]],
    },

    // EA211 1.6 MSI 16V (gasolina): bloco de alumínio, comando variável na admissão
    engine: {
      id: 'vw_ea211_16_saveiro', weight: 100, size: 2,
      name: 'VW EA211 1.6 MSI 16V (gasolina)',
      layout: 'I4', cylinders: 4, bore: 76.5, stroke: 86.9, compression: 11.5,
      fuelSystem: 'mpfi', idle: 800, limiter: 6500,
      cam: { rpm: 4560, ve: 1.048, low: 5390, high: 4550 },
      flow: { intake: 0.05, head: 0.045, exhaust: 0.06 },
      eff: 0.820, friction: 0.95, knockLimit: 11.9,
      limits: { pistons: 220, rods: 210, crank: 270, valvetrainRpm: 6900, rodsRpm: 7200, crankRpm: 7500 },
      inertia: 0.1, wheelInertia: 0.85, driveline: 0.9,
      aero: { cda: 0.8, crr: 0.013 },
      nitroShotCv: 45,
      ref: { powerCv: 104, powerRpm: 5750, torque: 153, torqueRpm: 4000, zeroTo100: 11, topSpeed: 175,
        source: 'VW Saveiro 1.6 MSI (gasolina): 104 cv a 5.750 rpm e 15,6 kgfm a 4.000 rpm' },
    },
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

    /** Body-kit (blender/scripts/importados/kits_carros.py): peças somadas à lataria, livres para misturar. */
    bodyKit: {
      splitter_gt350r: { objects: ['Kit_Splitter_GT350R'], paintFrom: 'Carroceria' },
      splitter_trans_am: { objects: ['Kit_Splitter_Trans_Am'] },
      saias_shelby: { objects: ['Kit_Saias_Shelby'], paintFrom: 'Carroceria' },
      saias_pro_touring: { objects: ['Kit_Saias_Pro_Touring'] },
      difusor_pro_touring: { objects: ['Kit_Difusor_Pro_Touring'] },
      aerofolio_ducktail: { objects: ['Kit_Aerofolio_Ducktail'], paintFrom: 'Tampa_Porta_Malas' },
      aerofolio_trans_am: { objects: ['Kit_Aerofolio_Trans_Am'], paintFrom: 'Tampa_Porta_Malas' },
      alargadores_gt350r: { objects: ['Kit_Alargadores_GT350R'], paintFrom: 'Paralama_Esquerdo', wheelOut: 0.018 },
      alargadores_trans_am: { objects: ['Kit_Alargadores_Trans_Am'], paintFrom: 'Paralama_Esquerdo', wheelOut: 0.046 },
      capo_guelras: { objects: ['Kit_Capo_Guelras'] },
    },

    wheelSize: { stock: 14, flange: 0.186, tires: { 14: '195/70', 15: '205/60', 16: '215/55', 17: '225/45', 18: '235/40' } },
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
      standPoint: [1.35, -0.05],
      // vidro (sem coluna: hardtop), maçaneta, quebra-vento, frisos e retrovisor giram com a porta
      parts: ['Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Porta_Esquerda_Cromados', 'Porta_Esquerda_Borracha', 'Retrovisor'],
      // na direita, o vidro e os frisos vêm nas malhas do carro inteiro
      carveRight: { Vidros: [{ box: [0.45, 0.88, -0.84, 0.9, 1.21, 0.43], tri: true }], Cromados_Laterais: [{ box: [0.5, 0.78, -0.84, 0.9, 1.21, 0.43], tri: true }], Borrachas_Janela: [{ box: [0.6, 0.85, -0.85, 0.9, 1.2, -0.7] }] },
    },
    hood: { name: 'capô', hinge: [0, 0.945, 0.475], openAngle: -0.8, standPoint: [0, 2.85],
      bay: { z: [0.54, 1.96], corner: 0.02, w: 0.66, a: 0.54, floor: 0.26, shelf: 0.68, top: [0.92, 0.84], engine: { z: 1.2 }, battery: [-0.5, 1.74], washer: [0.52, 1.7], booster: 0.36 },
      parts: ['Capo', 'Kit_Capo_Guelras'] },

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
    /** Neon inferior (m, referencial do carro): metade da largura dos tubos laterais, z do tubo dianteiro e do traseiro,
     *  altura, alcance do brilho no asfalto e arredondamento dos cantos. Medidas deste modelo (ver neonLayout em Neon.js). */
    neon: { halfWidth: 0.61, front: 1.88, rear: -1.81, y: 0.050, radius: 0.85, corner: 0.16 },
    tireContacts: [[0.728, 1.432, 0], [-0.728, 1.432, 0], [0.73, -1.365, 1], [-0.73, -1.365, 1]],

    engineBay: { z: 0.96, y: 0.52, size: 4, transverse: false },
    brakes: { force: 10000, bias: 0.62, text: 'tambor nas quatro rodas' },

    physics: {
      mass: 1300,            // kg (cupê V8)
      yawInertia: 2150,      // kg·m²
      wheelbase: 2.797,      // m
      steerLock: 36,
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

    // V8 289 de bloco antigo: pouca pressão, mas enche cedo
    tuning: {
      powerCv: 225,
      drivetrain: 'RWD',
      turbo: { stockBar: 0, bar: [0.3, 0.5, 0.75], gainPerBar: 0.55, spoolRpm: 2200 },
      maxTorqueMul: 1.75,
      nitro: { tankKg: 4.5, flowKgS: 0.18, gain: 0.4 },
      exhaust: [[0.54, 0.357, -2.2], [-0.54, 0.357, -2.2]],
    },

    // V8 289 4V "A-code": números líquidos (SAE net ≈ 82% dos 225 hp brutos da época)
    engine: {
      id: 'ford_289_v8', weight: 210, size: 4,
      name: 'V8 289 (4,7 L) carburador de corpo quádruplo',
      layout: 'V8', cylinders: 8, bore: 101.6, stroke: 72.9, compression: 10,
      fuelSystem: 'carb', idle: 700, limiter: 5800,
      cam: { rpm: 3770, ve: 0.914, low: 4320, high: 3660 },
      flow: { intake: 0.08, head: 0.079, exhaust: 0.1 },
      eff: 0.78, friction: 1, knockLimit: 10,
      limits: { pistons: 520, rods: 480, crank: 560, valvetrainRpm: 6000, rodsRpm: 6300, crankRpm: 6800 },
      inertia: 0.28, wheelInertia: 1.0, driveline: 0.88,
      aero: { cda: 1.0, crr: 0.015 },
      nitroShotCv: 100,
      ref: { powerCv: 190, powerRpm: 4600, torque: 340, torqueRpm: 3000, zeroTo100: 8.5, topSpeed: 185,
        source: 'Ford 289 4V (A-code) 1965: 225 hp brutos a 4.800 rpm e 305 lb·ft a 3.200 rpm, taxa 10:1; convertidos para líquidos' },
    },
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

    /**
     * Body-kit (aerofólio GT, para-choques e saias do Civic): as peças Kit_* do modelo foram feitas sob medida para este carro
     * (blender/scripts/importados/body_kit.py), em cima dos contornos dele. Ver o do Chevette.
     */
    bodyKit: {
      aerofolio: { objects: ['Kit_Aerofolio'], paintFrom: 'Tampa_Porta_Malas' },
      aerofolio_classico: { objects: ['Kit_Aerofolio_Classico'], paintFrom: 'Tampa_Porta_Malas' },
      parachoque_dianteiro: { objects: ['Kit_Para_Choque_Dianteiro'], replaces: ['Para_Choque_Dianteiro', 'Travessa_Dianteira'], paintFrom: 'Carroceria' },
      parachoque_traseiro: { objects: ['Kit_Para_Choque_Traseiro'], replaces: ['Para_Choque_Traseiro'], paintFrom: 'Carroceria' },
      saias: { objects: ['Kit_Saia_Lateral_Esquerda', 'Kit_Saia_Lateral_Direita'], paintFrom: 'Carroceria' },
      // daqui para baixo, e os dois para-choques acima: blender/scripts/importados/kits_carros.py
      splitter_spoon: { objects: ['Kit_Splitter_Spoon'], paintFrom: 'Para_Choque_Dianteiro' },
      splitter_track: { objects: ['Kit_Splitter_Track'], paintFrom: 'Para_Choque_Dianteiro' },
      canards: { objects: ['Kit_Canards'] },
      saias_type_r: { objects: ['Kit_Saias_Type_R'], paintFrom: 'Carroceria' },
      saias_track: { objects: ['Kit_Saias_Track'] },
      difusor_track: { objects: ['Kit_Difusor_Track'] },
      aerofolio_spoon: { objects: ['Kit_Aerofolio_Spoon'], paintFrom: 'Tampa_Porta_Malas' },
      aerofolio_mugen: { objects: ['Kit_Aerofolio_Mugen'], paintFrom: 'Tampa_Porta_Malas' },
      aerofolio_gt_3d: { objects: ['Kit_Aerofolio_GT_3D'] },
      alargadores_discretos: { objects: ['Kit_Alargadores_Discretos'], wheelOut: 0.014 },
      alargadores_hyper_wide: { objects: ['Kit_Alargadores_Hyper_Wide'], paintFrom: 'Paralama_Esquerdo', wheelOut: 0.042 },
      capo_guelras: { objects: ['Kit_Capo_Guelras'] },
      capo_tomada: { objects: ['Kit_Capo_Tomada'], paintFrom: 'Capo' },
      defletor_vidro: { objects: ['Kit_Defletor_Vidro'] },
    },

    wheelSize: { stock: 14, flange: 0.211, tires: { 13: '175/70', 14: '185/65', 15: '195/55', 16: '205/45', 17: '215/40' } },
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
      standPoint: [1.35, 0.2],
      // cupê: porta longa, sem coluna de quebra-vento; o retrovisor é preso nela
      parts: ['Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Porta_Esquerda_Borracha', 'Forro_Porta_Esquerda',
        'Retrovisor_Esquerdo_Carcaca', 'Retrovisor_Esquerdo_Espelho'],
    },
    hood: { name: 'capô', hinge: [0, 0.945, 0.975], openAngle: -0.95, standPoint: [0, 2.8],
      bay: { z: [1.0, 1.92], w: 0.69, a: 0.54, floor: 0.22, shelf: 0.66, top: [0.92, 0.79], engine: { z: 1.44, dir: 1 }, battery: [-0.52, 1.2], airbox: [-0.5, 1.6], washer: [0.56, 1.72], coolant: [0.52, 1.5], fuses: [-0.6, 1.42], booster: 0.36, rod: { x: 0.52, z: 1.86, at: [0.5, 1.5] } },
      parts: ['Capo', 'Kit_Capo_Guelras', 'Kit_Capo_Tomada'] },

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
    /** Neon inferior (m, referencial do carro): metade da largura dos tubos laterais, z do tubo dianteiro e do traseiro,
     *  altura, alcance do brilho no asfalto e arredondamento dos cantos. Medidas deste modelo (ver neonLayout em Neon.js). */
    neon: { halfWidth: 0.67, front: 1.85, rear: -1.73, y: 0.055, radius: 0.85, corner: 0.16 },
    tireContacts: [[0.787, 1.396, 0], [-0.787, 1.396, 0], [0.787, -1.282, 1], [-0.787, -1.282, 1]],

    engineBay: { z: 1.145, y: 0.5, size: 2, transverse: true },
    brakes: { force: 11000, bias: 0.7, text: 'disco ventilado na frente, tambor atrás' },

    physics: {
      mass: 1120,            // kg (cupê EX 1.6 VTEC)
      yawInertia: 1650,      // kg·m²
      wheelbase: 2.678,      // m (medido no modelo)
      steerLock: 36,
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

    // VTEC de taxa alta: pressão moderada
    tuning: {
      powerCv: 127,
      drivetrain: 'FWD',
      turbo: { stockBar: 0, bar: [0.35, 0.6, 0.9], gainPerBar: 0.55, spoolRpm: 2800 },
      maxTorqueMul: 1.8,
      nitro: { tankKg: 2.3, flowKgS: 0.092, gain: 0.45 },
      exhaust: [[-0.5, 0.3, -2.2]],
    },

    // D16Y8 SOHC VTEC: perfil manso até ~5.500 rpm e o de potência acima (o "VTEC entrou")
    engine: {
      id: 'honda_d16y8', weight: 110, size: 2,
      name: 'D16Y8 1.6 SOHC VTEC 16V',
      layout: 'I4', cylinders: 4, bore: 75, stroke: 90, compression: 9.6,
      fuelSystem: 'mpfi', idle: 750, limiter: 7200,
      cam: { rpm: 4740, ve: 1.005, low: 5300, high: 6030 },
      vtec: { rpm: 5500, cam: { rpm: 5870, ve: 1.099, low: 3500, high: 4125 } },
      flow: { intake: 0.05, head: 0.05, exhaust: 0.06 },
      eff: 0.85, friction: 0.9, knockLimit: 11.3,
      limits: { pistons: 260, rods: 240, crank: 330, valvetrainRpm: 7600, rodsRpm: 8000, crankRpm: 8500 },
      inertia: 0.1, wheelInertia: 0.85, driveline: 0.92,
      aero: { cda: 0.68, crr: 0.012 },
      nitroShotCv: 50,
      ref: { powerCv: 129, powerRpm: 6600, torque: 145, torqueRpm: 5500, zeroTo100: 9, topSpeed: 190,
        source: 'Honda Civic EX cupê 1996 (D16Y8): 127 hp a 6.600 rpm, 107 lb·ft a 5.500 rpm, taxa 9,6:1' },
    },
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

    /** Body-kit (blender/scripts/importados/kits_carros.py): peças somadas à lataria, livres para misturar. */
    bodyKit: {
      splitter_rsr: { objects: ['Kit_Splitter_RSR'], paintFrom: 'Para_Choque_Dianteiro' },
      splitter_rwb: { objects: ['Kit_Splitter_RWB'], paintFrom: 'Para_Choque_Dianteiro' },
      canards_rwb: { objects: ['Kit_Canards_RWB'] },
      saias_rsr: { objects: ['Kit_Saias_RSR'], paintFrom: 'Carroceria' },
      saias_hakama: { objects: ['Kit_Saias_Hakama'] },
      difusor_rwb: { objects: ['Kit_Difusor_RWB'] },
      aerofolio_38_rsr: { objects: ['Kit_Aerofolio_38_RSR'], paintFrom: 'Carroceria' },
      aerofolio_rwb: { objects: ['Kit_Aerofolio_RWB'], paintFrom: 'Carroceria' },
      alargadores_rsr: { objects: ['Kit_Alargadores_RSR'], paintFrom: 'Carroceria', wheelOut: 0.03 },
      alargadores_rwb: { objects: ['Kit_Alargadores_RWB'], paintFrom: 'Carroceria', wheelOut: 0.052 },
    },

    wheelSize: { stock: 15, flange: 0.236, tires: { 15: '185/70', 16: '205/55', 17: '225/45', 18: '235/40' } },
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
      standPoint: [1.3, 0.15],
      parts: ['Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Porta_Esquerda_Borracha', 'Porta_Esquerda_Macaneta',
        'Forro_Porta_Esquerda', 'Retrovisor_Esquerdo_Carcaca', 'Retrovisor_Esquerdo_Espelho'],
    },
    /** Motor atrás: o que abre é a tampa traseira, com o aerofólio, presa pela borda da frente. */
    hood: {
      name: 'tampa do motor', hinge: [0, 0.955, -1.405], openAngle: 0.95, standPoint: [0, -2.7],
      bay: { rear: true, z: [-2.0, -1.36], w: 0.52, a: 0.5, floor: 0.24, shelf: 0.62, top: [0.62, 0.9] },
      parts: ['Kit_Aerofolio_38_RSR', 'Kit_Aerofolio_RWB'],
      carve: {
        Carroceria: [{ box: [-0.5, 0.48, -2.0, 0.5, 0.98, -1.38] }],
        Fixo_Plastico_Preto_6: [{ box: [-0.7, 0.8, -2.2, 0.7, 1.0, -1.39] }],
        Fixo_Preto_Fosco_1: [{ box: [-0.5, 0.55, -2.0, 0.5, 0.98, -1.38] }],
      },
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
    /** Neon inferior (m, referencial do carro): metade da largura dos tubos laterais, z do tubo dianteiro e do traseiro,
     *  altura, alcance do brilho no asfalto e arredondamento dos cantos. Medidas deste modelo (ver neonLayout em Neon.js). */
    neon: { halfWidth: 0.59, front: 1.67, rear: -1.50, y: 0.050, radius: 0.75, corner: 0.18 },
    tireContacts: [[0.714, 1.222, 0], [-0.714, 1.222, 0], [0.73, -1.052, 1], [-0.73, -1.052, 1]],

    // motor atrás do eixo traseiro: um motor mais pesado deixa a traseira ainda mais "pêndulo"
    engineBay: { z: -1.21, y: 0.45, size: 3, transverse: false },
    brakes: { force: 13000, bias: 0.58, text: 'discos ventilados nas quatro rodas' },

    physics: {
      mass: 1140,            // kg (930 Turbo 3.0)
      yawInertia: 1550,      // kg·m²
      wheelbase: 2.274,      // m
      steerLock: 35,
      cgToFront: 1.364,      // m (motor traseiro: só 40% do peso na frente)
      cgToRear: 0.91,        // m
      cgHeight: 0.48,        // m
      trackWidth: 1.444,     // m (média: 1,428 na frente, 1,459 atrás)
      wheelRadius: 0.317,    // m
      /** Câmbio de 4 marchas do 930 com diferencial 4,222: ré 2,44; 1ª 2,25; 2ª 1,30; 3ª 0,89; 4ª 0,66. */
      gearRatios: [-10.3, 0, 9.5, 5.5, 3.77, 2.77],
      diff: { preload: 60, power: 0.4, coast: 0.4 },       // autoblocante de 40% (opcional de fábrica do 930)
      tireWidth: [185, 215],
      rollFront: 0.6,
      maxTorque: 343,        // N·m (3.0 turbo, 260 cv)
      idleRpm: 950,
      redlineRpm: 6800,
    },

    sound: { baseFrequency: 30, frequencyRange: 105 },

    /** Rebaixamento máximo (m): o pneu fica a ~2,7 cm da borda do para-lama alargado. */
    suspension: { maxDrop: 0.02 },

    /** Combustível (gasolina): tanque de 80 L; ~6 km/l na cidade e ~9 km/l na estrada. */
    fuel: { tankLiters: 80, cityKmL: 6.0, highwayKmL: 9.0, idleLph: 1.4 },

    // já sai de fábrica com turbo (0,8 bar, famoso pelo atraso): o kit é um turbo maior
    tuning: {
      powerCv: 260,
      drivetrain: 'RWD',
      turbo: { stockBar: 0.8, bar: [0.2, 0.4, 0.6], gainPerBar: 0.5, spoolRpm: 3000 },
      maxTorqueMul: 1.6,
      nitro: { tankKg: 3.2, flowKgS: 0.128, gain: 0.35 },
      exhaust: [[0.42, 0.24, -2.08], [-0.42, 0.24, -2.08]],
    },

    // 930/50 3.0 boxer arrefecido a ar, turbo KKK K27 de 0,8 bar sem intercooler, injeção mecânica K-Jetronic
    engine: {
      id: 'porsche_930_30t', weight: 210, size: 3,
      name: '3.0 boxer 6 turbo (930/50)',
      layout: 'F6', cylinders: 6, bore: 95, stroke: 70.4, compression: 6.5,
      fuelSystem: 'cis', idle: 950, limiter: 6800,
      cam: { rpm: 2700, ve: 1.166, low: 6740, high: 7360 },
      turbo: { bar: 0.8, ic: 0, kitScale: 1.3, kit: { level: 0, size: 'KKK K27 de fábrica', wastegate: 'externa', choke: 1.6, full: 1.127, onset: 0.386, eta: 0.68, turbine: 1.3, maxBar: 1.2, lag: 0.55, ic: 0 } },
      flow: { intake: 0.042, head: 0.0302, exhaust: 0.06 },
      eff: 0.85, friction: 0.95, knockLimit: 11.3,
      limits: { pistons: 470, rods: 520, crank: 650, valvetrainRpm: 7200, rodsRpm: 7600, crankRpm: 8000 },
      inertia: 0.15, wheelInertia: 1.0, driveline: 0.91,
      aero: { cda: 0.78, crr: 0.013 },
      nitroShotCv: 80,
      ref: { powerCv: 260, powerRpm: 5500, torque: 343, torqueRpm: 4000, zeroTo100: 5.5, topSpeed: 250,
        source: 'Porsche 911 Turbo 3.0 (930) 1975: 260 PS a 5.500 rpm, 343 N·m a 4.000 rpm, taxa 6,5:1, 0,8 bar, 250 km/h' },
    },
  },

  mustang_rtr: {
    name: 'Mustang GT RTR 2015',
    // modelo "2015 Ford Mustang RTR" (Ddiaz Design, CC-BY-NC-SA-4.0: uso não comercial),
    // preparado por blender/scripts/importados/mustang_rtr.py
    model: 'assets/models/vehicles/mustang_rtr/mustang_rtr.glb',

    paintMaterial: 'Pintura_Mustang_RTR',
    // preto (como no modelo), Oxford White, Race Red, Triple Yellow, Deep Impact Blue, Magnetic
    colors: ['#141517', '#e8e8e4', '#b3121b', '#e8c419', '#1d3a6d', '#5a5d61'],
    customizableParts: [
      { objectName: 'Capo', name: 'Capô', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
      { objectName: 'Teto', name: 'Teto', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
      { objectName: 'Carroceria', name: 'Carroceria', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
      { objectName: 'Porta_Esquerda', name: 'Porta do motorista', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
      { objectName: 'Porta_Direita', name: 'Porta do passageiro', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
      { objectName: 'Paralama_Esquerdo', name: 'Para-lama dianteiro esquerdo', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
      { objectName: 'Paralama_Direito', name: 'Para-lama dianteiro direito', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
      { objectName: 'Tampa_Porta_Malas', name: 'Tampa do porta-malas', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
      { objectName: 'Para_Choque_Dianteiro', name: 'Para-choque dianteiro', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
      { objectName: 'Para_Choque_Traseiro', name: 'Para-choque traseiro', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
      { objectName: 'Saias_Laterais', name: 'Saias laterais', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
      { objectName: 'Retrovisor_Esquerdo_Carcaca', name: 'Retrovisor esquerdo', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
      { objectName: 'Retrovisor_Direito_Carcaca', name: 'Retrovisor direito', materialName: 'Pintura_Mustang_RTR', originalColor: '#141517', categories: ['paint'] },
    ],

    /**
     * Body-kit (blender/scripts/importados/mustang_kits.py): peças no estilo das preparadoras do S550, instaladas em qualquer
     * combinação. Os para-choques, o splitter, as saias e o difusor encaixam entre si e com os originais. Os alargadores
     * grandes afastam as rodas (wheelOut, m por lado: só na aparência, a física não muda) para acompanharem os para-lamas.
     */
    bodyKit: {
      para_choque_dianteiro_roush: { objects: ['Kit_Para_Choque_Dianteiro_Roush'], replaces: MUSTANG_FRENTE, paintFrom: 'Para_Choque_Dianteiro' },
      para_choque_dianteiro_saleen: { objects: ['Kit_Para_Choque_Dianteiro_Saleen'], replaces: MUSTANG_FRENTE, paintFrom: 'Para_Choque_Dianteiro' },
      para_choque_dianteiro_gt350: { objects: ['Kit_Para_Choque_Dianteiro_GT350'], replaces: MUSTANG_FRENTE, paintFrom: 'Para_Choque_Dianteiro' },
      splitter_rtr: { objects: ['Kit_Splitter_RTR'], replaces: MUSTANG_LABIO },
      splitter_anderson: { objects: ['Kit_Splitter_Anderson'], replaces: MUSTANG_LABIO },
      splitter_liberty_walk: { objects: ['Kit_Splitter_Liberty_Walk'], replaces: MUSTANG_LABIO, paintFrom: 'Para_Choque_Dianteiro' },
      saias_roush: { objects: ['Kit_Saias_Roush'], replaces: ['Fixo_RTR_BM_CarPaint_Trim_CarbonA_Max1_3'] },
      saias_anderson: { objects: ['Kit_Saias_Anderson'], replaces: ['Fixo_RTR_BM_CarPaint_Trim_CarbonA_Max1_3'] },
      saias_liberty_walk: { objects: ['Kit_Saias_Liberty_Walk'], replaces: ['Fixo_RTR_BM_CarPaint_Trim_CarbonA_Max1_3'], paintFrom: 'Saias_Laterais' },
      saias_clinched: { objects: ['Kit_Saias_Clinched'], replaces: ['Fixo_RTR_BM_CarPaint_Trim_CarbonA_Max1_3'], paintFrom: 'Saias_Laterais' },
      para_choque_traseiro_saleen: { objects: ['Kit_Para_Choque_Traseiro_Saleen'], replaces: ['Para_Choque_Traseiro', ...MUSTANG_DIFUSOR], paintFrom: 'Para_Choque_Traseiro' },
      para_choque_traseiro_gt350r: { objects: ['Kit_Para_Choque_Traseiro_GT350R'], replaces: ['Para_Choque_Traseiro', ...MUSTANG_DIFUSOR], paintFrom: 'Para_Choque_Traseiro' },
      difusor_anderson: { objects: ['Kit_Difusor_Anderson'], replaces: MUSTANG_DIFUSOR },
      difusor_gt350r: { objects: ['Kit_Difusor_GT350R'], replaces: MUSTANG_DIFUSOR },
      difusor_liberty_walk: { objects: ['Kit_Difusor_Liberty_Walk'], replaces: MUSTANG_DIFUSOR },
      aerofolio_roush: { objects: ['Kit_Aerofolio_Roush'], replaces: ['Fixo_RTR_BM_CarPaint_Trim_CarbonA_Max1_4'], paintFrom: 'Tampa_Porta_Malas' },
      aerofolio_ducktail: { objects: ['Kit_Aerofolio_Ducktail'], replaces: ['Fixo_RTR_BM_CarPaint_Trim_CarbonA_Max1_4'], paintFrom: 'Tampa_Porta_Malas' },
      aerofolio_gt350r: { objects: ['Kit_Aerofolio_GT350R'], replaces: ['Fixo_RTR_BM_CarPaint_Trim_CarbonA_Max1_4'] },
      aerofolio_gt_wing: { objects: ['Kit_Aerofolio_GT_Wing'], replaces: ['Fixo_RTR_BM_CarPaint_Trim_CarbonA_Max1_4'] },
      alargadores_rtr: { objects: ['Kit_Alargadores_RTR'], wheelOut: 0.012 },
      alargadores_liberty_walk: { objects: ['Kit_Alargadores_Liberty_Walk'], paintFrom: 'Paralama_Esquerdo', wheelOut: 0.055 },
      alargadores_clinched: { objects: ['Kit_Alargadores_Clinched'], paintFrom: 'Paralama_Esquerdo', wheelOut: 0.058 },
      capo_roush: { objects: ['Kit_Capo_Roush'], replaces: MUSTANG_CAPO, paintFrom: 'Capo' },
      capo_gt350: { objects: ['Kit_Capo_GT350'], replaces: MUSTANG_CAPO, paintFrom: 'Capo' },
      capo_saleen: { objects: ['Kit_Capo_Saleen'], replaces: MUSTANG_CAPO, paintFrom: 'Capo' },
      splitter_apr: { objects: ['Kit_Splitter_APR'], replaces: MUSTANG_LABIO },
      canards: { objects: ['Kit_Canards'] },
      aerofolio_apr: { objects: ['Kit_Aerofolio_APR'], replaces: ['Fixo_RTR_BM_CarPaint_Trim_CarbonA_Max1_4'] },
      capo_super_snake: { objects: ['Kit_Capo_Super_Snake'], replaces: MUSTANG_CAPO, paintFrom: 'Capo' },
      capo_ram_air: { objects: ['Kit_Capo_Ram_Air'], replaces: MUSTANG_CAPO, paintFrom: 'Capo' },
      persiana_traseira: { objects: ['Kit_Persiana_Traseira'] },
      tomadas_vidro: { objects: ['Kit_Tomadas_Vidro'], paintFrom: 'Carroceria' },
    },

    wheelSize: { stock: 19, flange: 0.283, tires: { 17: '255/50', 18: '265/45', 19: '275/40', 20: '275/35' } },
    wheels: {
      fl: 'Roda_Dianteira_Esquerda',
      fr: 'Roda_Dianteira_Direita',
      rl: 'Roda_Traseira_Esquerda',
      rr: 'Roda_Traseira_Direita',
    },
    /** Pinças de freio: esterçam com a roda, mas não giram. */
    calipers: {
      fl: 'Pinca_Dianteira_Esquerda',
      fr: 'Pinca_Dianteira_Direita',
      rl: 'Pinca_Traseira_Esquerda',
      rr: 'Pinca_Traseira_Direita',
    },
    steeringWheel: 'Volante',
    door: {
      hinge: [0.881, 0, 0.727],
      openAngle: -1.1,
      standPoint: [1.4, 0.05],
      // cupê sem coluna: porta longa com vidro, forro e retrovisor
      parts: ['Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Porta_Esquerda_Borracha', 'Forro_Porta_Esquerda',
        'Retrovisor_Esquerdo_Base', 'Retrovisor_Esquerdo_Carcaca', 'Retrovisor_Esquerdo_Espelho'],
    },
    hood: { name: 'capô', hinge: [0, 1.0, 0.79], openAngle: -0.85, standPoint: [0, 2.95],
      /** O modelo já traz o Coyote e o cofre; com outro motor instalado, eles dão lugar ao montado (EngineBay.js). */
      modelEngine: { Fixo_FordM_Engine_Max1_1: [{ box: [-1, 0.4, 0.6, 1, 1.1, 2.4] }] },
      bay: { z: [0.86, 2.12], w: 0.78, a: 0.58, floor: 0.24, shelf: 0.72, top: [0.97, 0.84], engine: { z: 1.45 }, battery: [-0.6, 1.2], airbox: [-0.55, 1.75], washer: [0.62, 1.8], coolant: [0.6, 1.5], booster: 0.42 },
      parts: ['Capo', 'Fixo_FordM_Opaque_PlasticRoughBlack_Max1_8', 'Fixo_FordM_GrilleA_Max_002_1',
        'Kit_Capo_Roush', 'Kit_Capo_GT350', 'Kit_Capo_Saleen', 'Kit_Capo_Super_Snake', 'Kit_Capo_Ram_Air'] },

    lights: {
      head: 'Lente_Farol',
      tail: 'Lente_Vermelha',
      reverse: 'Lente_Re_Branca',
      indicator: 'Lente_Ambar',
      headlightOffset: [0.715, 0.689, 1.976],
    },

    cockpitCamera: [0.37, 1.14, -0.11],
    driverSeat: { position: [0.37, -0.349, 0.008], tilt: -0.2, scale: 0.92 },
    bodyHalfSize: [0.95, 2.4],
    /** Neon inferior (m, referencial do carro): metade da largura dos tubos laterais, z do tubo dianteiro e do traseiro,
     *  altura, alcance do brilho no asfalto e arredondamento dos cantos. Medidas deste modelo (ver neonLayout em Neon.js). */
    neon: { halfWidth: 0.68, front: 1.90, rear: -1.72, y: 0.050, radius: 0.85, corner: 0.16 },
    tireContacts: [[0.799, 1.452, 0], [-0.799, 1.452, 0], [0.811, -1.266, 1], [-0.811, -1.266, 1]],

    engineBay: { z: 0.93, y: 0.5, size: 4, transverse: false },
    brakes: { force: 19000, bias: 0.62, text: 'Brembo de 6 pistões na frente, discos ventilados' },

    physics: {
      mass: 1680,            // kg (GT 5.0 manual)
      yawInertia: 2950,      // kg·m²
      wheelbase: 2.718,      // m (medido no modelo; o real tem 2,720)
      steerLock: 42,
      cgToFront: 1.277,      // m (53% do peso na frente)
      cgToRear: 1.441,       // m
      cgHeight: 0.52,        // m
      trackWidth: 1.61,      // m
      wheelRadius: 0.35,     // m (rodas aro 19 do RTR, 275/40 R19)
      /** Câmbio manual de 6 marchas (MT82) com diferencial 3,73: ré 3,53; 1ª 3,66; 2ª 2,43; 3ª 1,69; 4ª 1,32; 5ª 1,00; 6ª 0,65. */
      gearRatios: [-13.2, 0, 13.65, 9.06, 6.3, 4.92, 3.73, 2.42],
      diff: { preload: 90, power: 0.4, coast: 0.2 },       // blocante de discos (Traction-Lok)
      maxTorque: 542,        // N·m (V8 5.0 Coyote, 435 hp)
      idleRpm: 650,
      redlineRpm: 7000,
    },

    sound: { baseFrequency: 30, frequencyRange: 110 },

    /** Rebaixamento máximo (m): o RTR já é baixo, sobra ~1,3 cm entre o pneu traseiro e o para-lama. */
    suspension: { maxDrop: 0.012 },

    /** Combustível (gasolina): tanque de 61 L; 15 mpg (6,4 km/l) na cidade e 25 mpg (10,6 km/l) na estrada (EPA, GT manual). */
    fuel: { tankLiters: 61, cityKmL: 6.4, highwayKmL: 10.6, idleLph: 1.6 },

    // câmbio e semieixos limitam o torque extra
    tuning: {
      powerCv: 441,
      drivetrain: 'RWD',
      turbo: { stockBar: 0, bar: [0.3, 0.55, 0.8], gainPerBar: 0.5, spoolRpm: 2400 },
      maxTorqueMul: 1.6,
      nitro: { tankKg: 4.5, flowKgS: 0.18, gain: 0.3 },
      exhaust: [[0.6, 0.315, -2.22], [-0.6, 0.315, -2.22]],
    },

    // V8 5.0 Coyote (2ª geração, 2015): 4 válvulas por cilindro, comando variável Ti-VCT
    engine: {
      id: 'ford_coyote_50', weight: 200, size: 4,
      name: 'V8 5.0 Coyote 32V Ti-VCT',
      layout: 'V8', cylinders: 8, bore: 92.2, stroke: 92.7, compression: 11,
      fuelSystem: 'mpfi', idle: 650, limiter: 7000, speedLimit: 250,
      cam: { rpm: 5270, ve: 1.159, low: 7350, high: 5070 },
      flow: { intake: 0.04, head: 0.03, exhaust: 0.05 },
      eff: 0.85, friction: 0.85, knockLimit: 12,
      limits: { pistons: 780, rods: 760, crank: 950, valvetrainRpm: 7500, rodsRpm: 7800, crankRpm: 8200 },
      inertia: 0.22, wheelInertia: 1.3, driveline: 0.9,
      aero: { cda: 0.84, crr: 0.012 },
      nitroShotCv: 150,
      ref: { powerCv: 441, powerRpm: 6500, torque: 542, torqueRpm: 4250, zeroTo100: 4.6, topSpeed: 250,
        source: 'Ford Mustang GT 2015 (5.0 Coyote): 435 hp a 6.500 rpm, 400 lb·ft a 4.250 rpm, taxa 11:1; velocidade limitada eletronicamente' },
    },
  },

  golf_gti: {
    name: 'Golf GTI 2014',
    // modelo "VW Golf GTI Mk7" (vecarz, CC-BY-NC-4.0: uso não comercial),
    // preparado por blender/scripts/importados/golf_gti.py
    model: 'assets/models/vehicles/golf_gti/golf_gti.glb',

    paintMaterial: 'Pintura_Golf_GTI',
    // Pure White (como no modelo), Tornado Red, Deep Black, Carbon Steel, Night Blue, Reflex Silver
    colors: ['#ecebe7', '#c1121c', '#141416', '#4f5257', '#1c2c4c', '#b8bbbe'],
    customizableParts: [
      { objectName: 'Capo', name: 'Capô', materialName: 'Pintura_Golf_GTI', originalColor: '#ecebe7', categories: ['paint'] },
      { objectName: 'Carroceria', name: 'Carroceria', materialName: 'Pintura_Golf_GTI', originalColor: '#ecebe7', categories: ['paint'] },
      { objectName: 'Porta_Esquerda', name: 'Porta do motorista', materialName: 'Pintura_Golf_GTI', originalColor: '#ecebe7', categories: ['paint'] },
      { objectName: 'Porta_Direita', name: 'Porta do passageiro', materialName: 'Pintura_Golf_GTI', originalColor: '#ecebe7', categories: ['paint'] },
      { objectName: 'Porta_Traseira_Esquerda', name: 'Porta traseira esquerda', materialName: 'Pintura_Golf_GTI', originalColor: '#ecebe7', categories: ['paint'] },
      { objectName: 'Porta_Traseira_Direita', name: 'Porta traseira direita', materialName: 'Pintura_Golf_GTI', originalColor: '#ecebe7', categories: ['paint'] },
      { objectName: 'Tampa_Porta_Malas', name: 'Tampa traseira', materialName: 'Pintura_Golf_GTI', originalColor: '#ecebe7', categories: ['paint'] },
      { objectName: 'Para_Choque_Dianteiro', name: 'Para-choque dianteiro', materialName: 'Pintura_Golf_GTI', originalColor: '#ecebe7', categories: ['paint'] },
      { objectName: 'Para_Choque_Traseiro', name: 'Para-choque traseiro', materialName: 'Pintura_Golf_GTI', originalColor: '#ecebe7', categories: ['paint'] },
      { objectName: 'Retrovisor_Esquerdo_Carcaca', name: 'Retrovisor esquerdo', materialName: 'Pintura_Golf_GTI', originalColor: '#ecebe7', categories: ['paint'] },
      { objectName: 'Retrovisor_Direito_Carcaca', name: 'Retrovisor direito', materialName: 'Pintura_Golf_GTI', originalColor: '#ecebe7', categories: ['paint'] },
    ],

    /** Body-kit (blender/scripts/importados/kits_carros.py): peças somadas à lataria, livres para misturar. */
    bodyKit: {
      splitter_maxton: { objects: ['Kit_Splitter_Maxton'] },
      splitter_racing: { objects: ['Kit_Splitter_Racing'], paintFrom: 'Para_Choque_Dianteiro' },
      canards: { objects: ['Kit_Canards'] },
      saias_maxton: { objects: ['Kit_Saias_Maxton'] },
      saias_clubsport: { objects: ['Kit_Saias_Clubsport'], paintFrom: 'Carroceria' },
      difusor_maxton: { objects: ['Kit_Difusor_Maxton'] },
      difusor_racing: { objects: ['Kit_Difusor_Racing'] },
      aerofolio_maxton: { objects: ['Kit_Aerofolio_Maxton'] },
      aerofolio_clubsport: { objects: ['Kit_Aerofolio_Clubsport'], paintFrom: 'Tampa_Porta_Malas' },
      aerofolio_tcr: { objects: ['Kit_Aerofolio_TCR'] },
      alargadores_discretos: { objects: ['Kit_Alargadores_Discretos'], wheelOut: 0.012 },
      alargadores_widebody: { objects: ['Kit_Alargadores_Widebody'], paintFrom: 'Carroceria', wheelOut: 0.035 },
      capo_guelras: { objects: ['Kit_Capo_Guelras'] },
    },

    wheelSize: { stock: 18, flange: 0.26, tires: { 16: '205/55', 17: '225/45', 18: '225/40', 19: '235/35' } },
    wheels: {
      fl: 'Roda_Dianteira_Esquerda',
      fr: 'Roda_Dianteira_Direita',
      rl: 'Roda_Traseira_Esquerda',
      rr: 'Roda_Traseira_Direita',
    },
    calipers: {
      fl: 'Pinca_Dianteira_Esquerda',
      fr: 'Pinca_Dianteira_Direita',
      rl: 'Pinca_Traseira_Esquerda',
      rr: 'Pinca_Traseira_Direita',
    },
    steeringWheel: 'Volante',
    door: {
      hinge: [0.802, 0, 0.816],
      openAngle: -1.1,
      standPoint: [1.35, 0.2],
      parts: ['Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Porta_Esquerda_Borracha', 'Forro_Porta_Esquerda',
        'Retrovisor_Esquerdo_Base', 'Retrovisor_Esquerdo_Carcaca', 'Retrovisor_Esquerdo_Espelho'],
    },
    /** Portas de trás: o vidro, o forro e os frisos delas vêm em malhas do carro inteiro e são separados (carve). */
    rearDoor: {
      hinge: [0.86, 0, -0.25],
      openAngle: -1.05,
      standPoint: [1.35, -0.85],
      parts: ['Porta_Traseira_Esquerda'],
      carve: { Fixo_Vidro: [{ box: [0.5, 0.25, -1.36, 1.1, 1.5, -0.2] }], Fixo_carbon: [{ box: [0.5, 0.25, -1.36, 1.1, 1.5, -0.2] }], Fixo_chrome_ext: [{ box: [0.5, 0.25, -1.36, 1.1, 1.5, -0.2] }], Fixo_dash_main: [{ box: [0.5, 0.25, -1.36, 1.1, 1.5, -0.2] }], Fixo_dash_main02: [{ box: [0.5, 0.25, -1.36, 1.1, 1.5, -0.2] }], Fixo_ext_black_plastic: [{ box: [0.5, 0.25, -1.36, 1.1, 1.5, -0.2] }], Fixo_ext_black_plastic_satin: [{ box: [0.5, 0.25, -1.36, 1.1, 1.5, -0.2] }], Fixo_Int_chrome: [{ box: [0.5, 0.25, -1.36, 1.1, 1.5, -0.2] }], Fixo_int_plastic_03: [{ box: [0.5, 0.25, -1.36, 1.1, 1.5, -0.2] }], Fixo_Material_277: [{ box: [0.5, 0.25, -1.36, 1.1, 1.5, -0.2] }], Fixo_speaker_mesh: [{ box: [0.5, 0.25, -1.36, 1.1, 1.5, -0.2] }] },
    },
    hood: { name: 'capô', hinge: [0, 0.985, 0.93], openAngle: -0.95, standPoint: [0, 2.7],
      bay: { z: [1.12, 1.92], cowl: [0.95, 0.975, 1.15, 0.94, 0.7], w: 0.72, a: 0.52, floor: 0.24, shelf: 0.68, top: [0.94, 0.74], engine: { z: 1.52, dir: -1 }, battery: [0.56, 1.44], airbox: [0.52, 1.7], washer: [-0.6, 1.74], coolant: [-0.6, 1.5], fuses: [0.62, 1.2], booster: 0.38, rod: { x: 0.5, z: 1.86, at: [0.52, 1.6] } },
     
      fixed: { Capo: [{ box: [-0.8, 0.5, 0.9, 0.8, 0.985, 1.8] }] },     // a peça do capô inclui as chapas de dentro do cofre
      fill: { Fixo_Fill_geo: [{ box: [-0.8, 0.45, 0.85, 0.8, 1.1, 1.96], tri: true }] },     // enchimento escuro do modelo onde fica o motor
      parts: ['Capo', 'Kit_Capo_Guelras'] },

    lights: {
      head: 'Lente_Farol',
      tail: 'Lente_Vermelha',
      reverse: 'Lente_Re_Branca',
      indicator: 'Lente_Ambar',
      headlightOffset: [0.609, 0.69, 1.815],
    },

    cockpitCamera: [0.35, 1.2, -0.04],
    driverSeat: { position: [0.35, -0.289, 0.078], tilt: -0.2, scale: 0.92 },
    bodyHalfSize: [0.9, 2.13],
    /** Neon inferior (m, referencial do carro): metade da largura dos tubos laterais, z do tubo dianteiro e do traseiro,
     *  altura, alcance do brilho no asfalto e arredondamento dos cantos. Medidas deste modelo (ver neonLayout em Neon.js). */
    neon: { halfWidth: 0.65, front: 1.72, rear: -1.78, y: 0.055, radius: 0.85, corner: 0.14 },
    tireContacts: [[0.769, 1.272, 0], [-0.769, 1.272, 0], [0.759, -1.353, 1], [-0.759, -1.353, 1]],

    // cofre do Golf aceita o VR6 / 5 cilindros das versões R
    engineBay: { z: 1.12, y: 0.52, size: 3, transverse: true },
    brakes: { force: 15000, bias: 0.7, handbrake: 1, text: 'discos ventilados na frente, sólidos atrás' },

    physics: {
      mass: 1350,            // kg (GTI 2.0 TSI)
      yawInertia: 1900,      // kg·m²
      wheelbase: 2.625,      // m (medido no modelo; o real tem 2,631)
      steerLock: 37,
      cgToFront: 1.024,      // m (61% do peso na frente: motor e tração dianteiros)
      cgToRear: 1.601,       // m
      cgHeight: 0.52,        // m
      trackWidth: 1.528,     // m
      wheelRadius: 0.322,    // m (225/40 R18)
      /** Câmbio DSG de 6 marchas: relações totais aproximadas (com os dois diferenciais do DQ250). */
      gearRatios: [-14.0, 0, 15.5, 9.2, 5.8, 4.0, 3.0, 2.5],
      rollFront: 0.48,
      maxTorque: 350,        // N·m (2.0 TSI EA888, 220 cv)
      idleRpm: 750,
      redlineRpm: 6500,
    },

    sound: { baseFrequency: 40, frequencyRange: 130 },

    /** Rebaixamento máximo (m): sobram ~4,1 cm entre o pneu e a borda do para-lama. */
    suspension: { maxDrop: 0.04 },

    /** Combustível (gasolina): tanque de 50 L; ~10 km/l na cidade e ~13,4 km/l na estrada. */
    fuel: { tankLiters: 50, cityKmL: 10.0, highwayKmL: 13.4, idleLph: 0.9 },

    // 2.0 TSI já é turbo de fábrica (1,2 bar): o kit é turbina maior + remapeamento
    tuning: {
      powerCv: 220,
      drivetrain: 'FWD',
      turbo: { stockBar: 1.2, bar: [0.3, 0.55, 0.8], gainPerBar: 0.45, spoolRpm: 1800 },
      maxTorqueMul: 1.7,
      nitro: { tankKg: 3.2, flowKgS: 0.128, gain: 0.35 },
      exhaust: [[0.48, 0.29, -2.04], [-0.48, 0.29, -2.04]],
    },

    // EA888 Gen3 2.0 TSI: injeção direta, turbo pequeno de fábrica e torque limitado pela ECU (platô de 350 N·m)
    engine: {
      id: 'vw_ea888_20_tsi', weight: 145, size: 2,
      name: 'VW EA888 2.0 TSI 16V turbo',
      layout: 'I4', cylinders: 4, bore: 82.5, stroke: 92.8, compression: 9.6,
      fuelSystem: 'di', idle: 750, limiter: 6500,
      cam: { rpm: 2520, ve: 0.996, low: 5080, high: 6710 },
      turbo: { bar: 1.2, ic: 0.7, kitScale: 1.2, kit: { level: 0, size: 'IHI IS20 de fábrica', wastegate: 'eletrônica', choke: 2.5, full: 0.34, onset: 0.42, eta: 0.73, turbine: 1.25, maxBar: 1.6, lag: 0.32, ic: 0.7 } },
      flow: { intake: 0.04, head: 0.035, exhaust: 0.055 },
      eff: 0.835, friction: 0.9, knockLimit: 18.3, ecuTorque: 350,
      limits: { pistons: 520, rods: 480, crank: 620, valvetrainRpm: 7000, rodsRpm: 7300, crankRpm: 7600 },
      inertia: 0.11, wheelInertia: 1.0, driveline: 0.92, shiftTime: 0.1,
      aero: { cda: 0.68, crr: 0.012 },
      nitroShotCv: 70,
      ref: { powerCv: 220, powerRpm: 5300, torque: 350, torqueRpm: 1600, zeroTo100: 6.5, topSpeed: 246,
        source: 'VW Golf GTI Mk7 (EA888 Gen3): 220 PS a 4.500–6.200 rpm e 350 N·m a 1.500–4.400 rpm' },
    },
  },

  gol_g5: {
    name: 'Gol G5 1.6',
    // modelo "VW+GOL+G5" (vinishows-1753d1, CC-BY-4.0), preparado por blender/scripts/importados/gol_g5.py
    model: 'assets/models/vehicles/gol_g5/gol_g5.glb',

    paintMaterial: 'Pintura_Gol',
    // Vermelho Flash (como no modelo), Branco Cristal, Preto Ninja, Prata Sargas, Azul, Cinza
    colors: ['#a5161d', '#e9e9e6', '#151517', '#b0b3b6', '#2a4f8f', '#5e6266'],
    customizableParts: [
      { objectName: 'Capo', name: 'Capô', materialName: 'Pintura_Gol', originalColor: '#a5161d', categories: ['paint'] },
      { objectName: 'Teto', name: 'Teto', materialName: 'Pintura_Gol', originalColor: '#a5161d', categories: ['paint'] },
      { objectName: 'Carroceria', name: 'Carroceria', materialName: 'Pintura_Gol', originalColor: '#a5161d', categories: ['paint'] },
      { objectName: 'Porta_Esquerda', name: 'Porta do motorista', materialName: 'Pintura_Gol', originalColor: '#a5161d', categories: ['paint'] },
      { objectName: 'Porta_Direita', name: 'Porta do passageiro', materialName: 'Pintura_Gol', originalColor: '#a5161d', categories: ['paint'] },
      { objectName: 'Porta_Traseira_Esquerda', name: 'Porta traseira esquerda', materialName: 'Pintura_Gol', originalColor: '#a5161d', categories: ['paint'] },
      { objectName: 'Porta_Traseira_Direita', name: 'Porta traseira direita', materialName: 'Pintura_Gol', originalColor: '#a5161d', categories: ['paint'] },
      { objectName: 'Tampa_Porta_Malas', name: 'Tampa traseira', materialName: 'Pintura_Gol', originalColor: '#a5161d', categories: ['paint'] },
      { objectName: 'Para_Choque_Dianteiro', name: 'Para-choque dianteiro', materialName: 'Pintura_Gol', originalColor: '#a5161d', categories: ['paint'] },
      { objectName: 'Para_Choque_Traseiro', name: 'Para-choque traseiro', materialName: 'Pintura_Gol', originalColor: '#a5161d', categories: ['paint'] },
    ],

    /** Body-kit (blender/scripts/importados/kits_carros.py): peças somadas à lataria, livres para misturar. */
    bodyKit: {
      splitter_street: { objects: ['Kit_Splitter_Street'] },
      splitter_track: { objects: ['Kit_Splitter_Track'], paintFrom: 'Para_Choque_Dianteiro' },
      saias_street: { objects: ['Kit_Saias_Street'], paintFrom: 'Carroceria' },
      saias_track: { objects: ['Kit_Saias_Track'] },
      difusor_street: { objects: ['Kit_Difusor_Street'] },
      aerofolio_teto: { objects: ['Kit_Aerofolio_Teto'], paintFrom: 'Teto' },
      aerofolio_track: { objects: ['Kit_Aerofolio_Track'] },
      alargadores_rallye: { objects: ['Kit_Alargadores_Rallye'], wheelOut: 0.014 },
      alargadores_widebody: { objects: ['Kit_Alargadores_Widebody'], paintFrom: 'Carroceria', wheelOut: 0.036 },
      capo_tomada: { objects: ['Kit_Capo_Tomada'], paintFrom: 'Capo' },
    },

    wheelSize: { stock: 14, flange: 0.221, tires: { 14: '175/70', 15: '195/55', 16: '195/50', 17: '205/40', 18: '215/35' } },
    wheels: {
      fl: 'Roda_Dianteira_Esquerda',
      fr: 'Roda_Dianteira_Direita',
      rl: 'Roda_Traseira_Esquerda',
      rr: 'Roda_Traseira_Direita',
    },
    steeringWheel: 'Volante',
    door: {
      hinge: [0.768, 0, 0.699],
      openAngle: -1.1,
      standPoint: [1.3, 0.15],
      // o modelo não traz o vidro da porta do carona: é a cópia do outro lado
      mirror: ['Vidro_Porta_Esquerda'],
      parts: ['Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Porta_Esquerda_Borracha', 'Forro_Porta_Esquerda',
        'Retrovisor_Esquerdo_Carcaca'],
    },
    /** Portas de trás: o vidro, o forro e os frisos delas vêm em malhas do carro inteiro e são separados (carve). */
    rearDoor: {
      hinge: [0.8, 0, -0.31],
      openAngle: -1.05,
      standPoint: [1.35, -0.85],
      parts: ['Porta_Traseira_Esquerda'],
      carve: { Fixo_Vidro: [{ box: [0.5, 0.2, -1.38, 1.1, 1.5, -0.27] }], Fixo_Interior_Cinza: [{ box: [0.5, 0.2, -1.38, 1.1, 1.5, -0.27] }], Fixo_Plastico_Preto: [{ box: [0.5, 0.2, -1.38, 1.1, 1.5, -0.27] }] },
    },
    hood: { name: 'capô', hinge: [0, 1.0, 0.93], openAngle: -0.95, standPoint: [0, 2.5],
      bay: { z: [1.04, 1.78], corner: 0.2, w: 0.7, a: 0.5, floor: 0.24, shelf: 0.7, top: [0.97, 0.78], engine: { z: 1.44, dir: -1 }, battery: [0.54, 1.46], airbox: [0.52, 1.2], washer: [-0.56, 1.5], coolant: [-0.6, 1.2], booster: 0.36, rod: { x: 0.46, z: 1.71, at: [0.5, 1.5] } },
      parts: ['Capo', 'Kit_Capo_Tomada'] },

    lights: {
      head: 'Lente_Farol',
      tail: 'Lente_Vermelha',
      reverse: 'Lente_Re_Branca',
      indicator: 'Lente_Ambar',
      headlightOffset: [0.607, 0.722, 1.627],
    },

    cockpitCamera: [0.341, 1.19, 0.13],
    driverSeat: { position: [0.341, -0.299, 0.248], tilt: -0.2, scale: 0.92 },
    bodyHalfSize: [0.84, 1.95],
    /** Neon inferior (m, referencial do carro): metade da largura dos tubos laterais, z do tubo dianteiro e do traseiro,
     *  altura, alcance do brilho no asfalto e arredondamento dos cantos. Medidas deste modelo (ver neonLayout em Neon.js). */
    neon: { halfWidth: 0.60, front: 1.58, rear: -1.60, y: 0.055, radius: 0.85, corner: 0.14 },
    tireContacts: [[0.718, 1.127, 0], [-0.718, 1.127, 0], [0.718, -1.338, 1], [-0.718, -1.338, 1]],

    engineBay: { z: 1.04, y: 0.52, size: 2, transverse: true },
    brakes: { force: 9500, bias: 0.7, handbrake: 1.15, text: 'disco sólido na frente, tambor atrás' },

    physics: {
      mass: 975,             // kg (1.6 VHT, 5 portas)
      yawInertia: 1170,      // kg·m²
      wheelbase: 2.465,      // m
      steerLock: 38,
      cgToFront: 0.937,      // m (62% do peso na frente)
      cgToRear: 1.528,       // m
      cgHeight: 0.54,        // m
      trackWidth: 1.435,     // m
      wheelRadius: 0.317,    // m (medido no modelo)
      /** Câmbio de 5 marchas com diferencial ~4,24: ré 3,17; 1ª 3,45; 2ª 1,94; 3ª 1,29; 4ª 0,97; 5ª 0,80. */
      gearRatios: [-13.4, 0, 14.6, 8.2, 5.45, 4.1, 3.4],
      maxTorque: 153,        // N·m (1.6 VHT Total Flex, 104 cv com etanol)
      idleRpm: 850,
      redlineRpm: 6300,
    },

    sound: { baseFrequency: 42, frequencyRange: 120 },

    /** Rebaixamento máximo (m): sobra ~1,5 cm entre o pneu traseiro e a borda do para-lama. */
    suspension: { maxDrop: 0.014 },

    /** Combustível (gasolina): tanque de 55 L; ~10,9 km/l na cidade e ~13,9 km/l na estrada. */
    fuel: { tankLiters: 55, cityKmL: 10.9, highwayKmL: 13.9, idleLph: 0.8 },

    tuning: {
      powerCv: 104,
      drivetrain: 'FWD',
      turbo: { stockBar: 0, bar: [0.4, 0.7, 1.0], gainPerBar: 0.55, spoolRpm: 2600 },
      maxTorqueMul: 1.8,
      nitro: { tankKg: 2.3, flowKgS: 0.092, gain: 0.45 },
      exhaust: [[-0.45, 0.3, -1.95]],
    },

    // EA111 1.6 VHT 8V Total Flex, a gasolina: taxa alta (feita para o etanol), muito torque embaixo
    engine: {
      id: 'vw_ea111_16_gol', weight: 115, size: 2,
      name: 'VW EA111 1.6 VHT 8V (gasolina)',
      layout: 'I4', cylinders: 4, bore: 76.5, stroke: 86.9, compression: 12.1,
      fuelSystem: 'mpfi', idle: 850, limiter: 6300,
      cam: { rpm: 5090, ve: 1.081, low: 10830, high: 2000 },
      flow: { intake: 0.07, head: 0.06, exhaust: 0.07 },
      eff: 0.784, friction: 1, knockLimit: 12.5,
      limits: { pistons: 210, rods: 200, crank: 250, valvetrainRpm: 6600, rodsRpm: 7000, crankRpm: 7300 },
      inertia: 0.1, wheelInertia: 0.8, driveline: 0.9,
      aero: { cda: 0.68, crr: 0.012 },
      nitroShotCv: 45,
      ref: { powerCv: 101, powerRpm: 5250, torque: 151, torqueRpm: 2500, zeroTo100: 10.5, topSpeed: 182,
        source: 'VW Gol G5 1.6 VHT Total Flex (gasolina): 101 cv a 5.250 rpm e 15,4 kgfm a 2.500 rpm' },
    },
  },

  astra: {
    name: 'Astra Sedã 2.0',
    // modelo "02 Chevrolet Astra" (foxcgi, CC-BY-4.0), preparado por blender/scripts/importados/astra.py
    model: 'assets/models/vehicles/astra/astra.glb',

    paintMaterial: 'Pintura_Astra',
    // cinza (como no modelo), prata, preto, vermelho, branco, azul
    colors: ['#5c5f63', '#b5b8bb', '#121315', '#9e1b22', '#e9e9e7', '#1f3a6b'],
    customizableParts: [
      { objectName: 'Capo', name: 'Capô', materialName: 'Pintura_Astra', originalColor: '#5c5f63', categories: ['paint'] },
      { objectName: 'Teto', name: 'Teto', materialName: 'Pintura_Astra', originalColor: '#5c5f63', categories: ['paint'] },
      { objectName: 'Carroceria', name: 'Carroceria', materialName: 'Pintura_Astra', originalColor: '#5c5f63', categories: ['paint'] },
      { objectName: 'Porta_Esquerda', name: 'Porta do motorista', materialName: 'Pintura_Astra', originalColor: '#5c5f63', categories: ['paint'] },
      { objectName: 'Porta_Direita', name: 'Porta do passageiro', materialName: 'Pintura_Astra', originalColor: '#5c5f63', categories: ['paint'] },
      { objectName: 'Porta_Traseira_Esquerda', name: 'Porta traseira esquerda', materialName: 'Pintura_Astra', originalColor: '#5c5f63', categories: ['paint'] },
      { objectName: 'Porta_Traseira_Direita', name: 'Porta traseira direita', materialName: 'Pintura_Astra', originalColor: '#5c5f63', categories: ['paint'] },
      { objectName: 'Paralama_Esquerdo', name: 'Para-lama dianteiro esquerdo', materialName: 'Pintura_Astra', originalColor: '#5c5f63', categories: ['paint'] },
      { objectName: 'Paralama_Direito', name: 'Para-lama dianteiro direito', materialName: 'Pintura_Astra', originalColor: '#5c5f63', categories: ['paint'] },
      { objectName: 'Tampa_Porta_Malas', name: 'Tampa do porta-malas', materialName: 'Pintura_Astra', originalColor: '#5c5f63', categories: ['paint'] },
      { objectName: 'Para_Choque_Dianteiro', name: 'Para-choque dianteiro', materialName: 'Pintura_Astra', originalColor: '#5c5f63', categories: ['paint'] },
      { objectName: 'Para_Choque_Traseiro', name: 'Para-choque traseiro', materialName: 'Pintura_Astra', originalColor: '#5c5f63', categories: ['paint'] },
    ],

    /**
     * Body-kit (aerofólio, para-choques e saias do Astra; o para-choque dianteiro traz também o nariz do original): as peças Kit_* do modelo foram feitas sob medida para este carro
     * (blender/scripts/importados/body_kit.py), em cima dos contornos dele. Ver o do Chevette.
     */
    bodyKit: {
      aerofolio: { objects: ['Kit_Aerofolio'], paintFrom: 'Tampa_Porta_Malas' },
      aerofolio_classico: { objects: ['Kit_Aerofolio_Classico'], paintFrom: 'Tampa_Porta_Malas' },
      aerofolio_personalizado: {
        objects: [],
        model: 'assets/models/aerofolio.glb',
        // pontas (os apoios) sobre a tampa do porta-malas, dentro da largura dela (±0,62 m), um pouco atrás do
        // vidro; a lâmina passa 2–3 cm da borda traseira da tampa, como o aerofólio do kit
        modelTransform: { width: 1.24, position: [0, 1.02, -1.931], rotationY: Math.PI / 2 },
        paintFrom: 'Tampa_Porta_Malas',
      },
      parachoque_dianteiro: { objects: ['Kit_Para_Choque_Dianteiro'], replaces: ['Para_Choque_Dianteiro'], paintFrom: 'Carroceria' },
      parachoque_traseiro: { objects: ['Kit_Para_Choque_Traseiro'], replaces: ['Para_Choque_Traseiro'], paintFrom: 'Carroceria' },
      saias: { objects: ['Kit_Saia_Lateral_Esquerda', 'Kit_Saia_Lateral_Direita'], paintFrom: 'Carroceria' },
    },

    wheelSize: { stock: 15, flange: 0.231, tires: { 14: '185/70', 15: '195/60', 16: '205/50', 17: '215/45', 18: '225/35' } },
    wheels: {
      fl: 'Roda_Dianteira_Esquerda',
      fr: 'Roda_Dianteira_Direita',
      rl: 'Roda_Traseira_Esquerda',
      rr: 'Roda_Traseira_Direita',
    },
    calipers: {
      fl: 'Pinca_Dianteira_Esquerda',
      fr: 'Pinca_Dianteira_Direita',
      rl: 'Pinca_Traseira_Esquerda',
      rr: 'Pinca_Traseira_Direita',
    },
    steeringWheel: 'Volante',
    door: {
      hinge: [0.802, 0, 0.791],
      openAngle: -1.1,
      standPoint: [1.3, 0.2],
      parts: ['Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Porta_Esquerda_Borracha', 'Forro_Porta_Esquerda',
        'Retrovisor_Esquerdo_Base', 'Retrovisor_Esquerdo_Carcaca', 'Retrovisor_Esquerdo_Espelho'],
    },
    /** Portas de trás: o vidro, o forro e os frisos delas vêm em malhas do carro inteiro e são separados (carve). */
    rearDoor: {
      hinge: [0.8, 0, -0.29],
      openAngle: -1.05,
      standPoint: [1.35, -0.85],
      parts: ['Porta_Traseira_Esquerda'],
      carve: { Fixo_Vidro: [{ box: [0.48, 0.2, -1.35, 1.1, 1.5, -0.24] }], Fixo_Interior_Preto: [{ box: [0.48, 0.2, -1.35, 1.1, 1.5, -0.24] }], Fixo_Plastico_Preto: [{ box: [0.48, 0.2, -1.35, 1.1, 1.5, -0.24] }], Fixo_Preto_Brilhante: [{ box: [0.48, 0.2, -1.35, 1.1, 1.5, -0.24] }] },
    },
    hood: { name: 'capô', hinge: [0, 0.93, 0.94], openAngle: -0.95, standPoint: [0, 2.65],
      bay: { z: [1.04, 1.7], w: 0.66, a: 0.52, floor: 0.24, shelf: 0.68, top: [0.88, 0.765], engine: { z: 1.36, dir: -1 }, battery: [0.55, 1.5], airbox: [-0.52, 1.52], washer: [-0.56, 1.2], coolant: [0.55, 1.22], booster: 0.36, rod: { x: 0.5, z: 1.68, at: [0.48, 1.45] } },
      parts: ['Capo'] },

    lights: {
      head: 'Lente_Farol',
      tail: 'Lente_Vermelha',
      reverse: 'Lente_Re_Branca',     // as duas faixas claras das lanternas
      indicator: 'Lente_Ambar',
      headlightOffset: [0.593, 0.639, 1.788],
    },

    cockpitCamera: [0.372, 1.16, 0.09],
    driverSeat: { position: [0.372, -0.329, 0.208], tilt: -0.2, scale: 0.92 },
    bodyHalfSize: [0.85, 2.08],
    /** Neon inferior (m, referencial do carro): metade da largura dos tubos laterais, z do tubo dianteiro e do traseiro,
     *  altura, alcance do brilho no asfalto e arredondamento dos cantos. Medidas deste modelo (ver neonLayout em Neon.js). */
    neon: { halfWidth: 0.60, front: 1.68, rear: -1.73, y: 0.058, radius: 0.85, corner: 0.14 },
    tireContacts: [[0.75, 1.227, 0], [-0.75, 1.227, 0], [0.726, -1.378, 1], [-0.726, -1.378, 1]],

    engineBay: { z: 1.12, y: 0.5, size: 2, transverse: true },
    brakes: { force: 11000, bias: 0.69, handbrake: 1, text: 'discos ventilados na frente, sólidos atrás' },

    physics: {
      mass: 1220,            // kg (sedã 2.0 8V)
      yawInertia: 1650,      // kg·m²
      wheelbase: 2.605,      // m
      steerLock: 36,
      cgToFront: 1.016,      // m (61% do peso na frente)
      cgToRear: 1.589,       // m
      cgHeight: 0.53,        // m
      trackWidth: 1.476,     // m
      wheelRadius: 0.307,    // m (195/60 R15)
      /** Câmbio F17 de 5 marchas com diferencial ~3,94: ré 3,31; 1ª 3,58; 2ª 2,02; 3ª 1,35; 4ª 0,98; 5ª 0,81. */
      gearRatios: [-13.0, 0, 14.1, 8.0, 5.3, 3.9, 3.2],
      maxTorque: 196,        // N·m (2.0 8V Flexpower com etanol)
      idleRpm: 800,
      redlineRpm: 6200,
    },

    sound: { baseFrequency: 40, frequencyRange: 118 },

    /**
     * Rebaixamento máximo (m). O vão entre o pneu e a borda do para-lama é de só ~2,5 cm: dali para baixo o
     * topo do pneu atravessaria a borda (que dobra para dentro sobre a face externa dele). A cambagem negativa
     * progressiva (graus no máximo, girando no contato com o chão) recolhe o topo para baixo da chapa; medido
     * no modelo: com 3° nada do pneu fica para fora da lataria em nenhuma altura até os 10 cm.
     */
    suspension: { maxDrop: 0.10, camber: 3.5 },

    /** Combustível (gasolina): tanque de 52 L; ~9,5 km/l na cidade e ~12,8 km/l na estrada. */
    fuel: { tankLiters: 52, cityKmL: 9.5, highwayKmL: 12.8, idleLph: 0.9 },

    tuning: {
      powerCv: 128,
      drivetrain: 'FWD',
      turbo: { stockBar: 0, bar: [0.4, 0.7, 1.0], gainPerBar: 0.55, spoolRpm: 2500 },
      maxTorqueMul: 1.8,
      nitro: { tankKg: 2.3, flowKgS: 0.092, gain: 0.45 },
      exhaust: [[0.395, 0.23, -2.08]],
    },

    // 2.0 8V Família II (Flexpower) a gasolina: comando manso, muito torque em giro baixo
    engine: {
      id: 'gm_20_familia2', weight: 140, size: 2,
      name: '2.0 SOHC 8V Família II (gasolina)',
      layout: 'I4', cylinders: 4, bore: 86, stroke: 86, compression: 10,
      fuelSystem: 'mpfi', idle: 800, limiter: 6300,
      cam: { rpm: 4240, ve: 1.037, low: 8950, high: 4130 },
      flow: { intake: 0.05, head: 0.036, exhaust: 0.06 },
      eff: 0.82, friction: 0.95, knockLimit: 11,
      limits: { pistons: 320, rods: 300, crank: 380, valvetrainRpm: 6600, rodsRpm: 7000, crankRpm: 7200 },
      inertia: 0.14, wheelInertia: 0.95, driveline: 0.92,
      aero: { cda: 0.7, crr: 0.012 },
      nitroShotCv: 60,
      ref: { powerCv: 121, powerRpm: 5200, torque: 179.5, torqueRpm: 2600, zeroTo100: 9.8, topSpeed: 198,
        source: 'Chevrolet Astra Sedã 2.0 8V Flexpower (gasolina): 121 cv a 5.200 rpm, 18,3 kgfm a 2.600 rpm, 9,8 s, 198 km/h' },
    },
  },
  escort_xr3: {
    name: 'Escort XR3 1986',
    // modelo "1986 Ford Escort XR3" (Ezo, CC-BY-4.0), preparado por blender/scripts/importados/escort_xr3.py;
    // o interior (painel, bancos, volante, forros) é nosso: escort_interior.py
    model: 'assets/models/vehicles/escort_xr3/escort_xr3.glb',

    // a textura da pintura é branca com as faixas laterais pretas: elas continuam pretas em qualquer cor
    paintMaterial: 'Pintura_Escort',
    // vermelho (como no modelo), branco, preto, prata, azul, cinza
    colors: ['#b3161a', '#ecebe6', '#151617', '#b4b7ba', '#1f3f7a', '#55595d'],
    customizableParts: [
      { objectName: 'Capo', name: 'Capô', materialName: 'Pintura_Escort', originalColor: '#b3161a', categories: ['paint'] },
      { objectName: 'Teto', name: 'Teto', materialName: 'Pintura_Escort', originalColor: '#b3161a', categories: ['paint'] },
      { objectName: 'Carroceria', name: 'Carroceria', materialName: 'Pintura_Escort', originalColor: '#b3161a', categories: ['paint'] },
      { objectName: 'Porta_Esquerda', name: 'Porta do motorista', materialName: 'Pintura_Escort', originalColor: '#b3161a', categories: ['paint'] },
      { objectName: 'Porta_Direita', name: 'Porta do passageiro', materialName: 'Pintura_Escort', originalColor: '#b3161a', categories: ['paint'] },
      { objectName: 'Paralama_Esquerdo', name: 'Para-lama dianteiro esquerdo', materialName: 'Pintura_Escort', originalColor: '#b3161a', categories: ['paint'] },
      { objectName: 'Paralama_Direito', name: 'Para-lama dianteiro direito', materialName: 'Pintura_Escort', originalColor: '#b3161a', categories: ['paint'] },
      { objectName: 'Tampa_Porta_Malas', name: 'Tampa do porta-malas', materialName: 'Pintura_Escort', originalColor: '#b3161a', categories: ['paint'] },
      { objectName: 'Para_Choque_Dianteiro', name: 'Faixa do para-choque dianteiro', materialName: 'Pintura_Escort', originalColor: '#b3161a', categories: ['paint'] },
      { objectName: 'Para_Choque_Traseiro', name: 'Faixa do para-choque traseiro', materialName: 'Pintura_Escort', originalColor: '#b3161a', categories: ['paint'] },
    ],

    /** Body-kit (blender/scripts/importados/kits_carros.py): peças somadas à lataria, livres para misturar. */
    bodyKit: {
      splitter_rs: { objects: ['Kit_Splitter_RS'], paintFrom: 'Para_Choque_Dianteiro' },
      splitter_rali: { objects: ['Kit_Splitter_Rali'], paintFrom: 'Para_Choque_Dianteiro' },
      saias_rs_turbo: { objects: ['Kit_Saias_RS_Turbo'], paintFrom: 'Carroceria' },
      saias_rali: { objects: ['Kit_Saias_Rali'] },
      difusor_track: { objects: ['Kit_Difusor_Track'] },
      aerofolio_rs: { objects: ['Kit_Aerofolio_RS'], replaces: ['Aerofolio_Original'], paintFrom: 'Tampa_Porta_Malas' },
      aerofolio_cosworth: { objects: ['Kit_Aerofolio_Cosworth'], replaces: ['Aerofolio_Original'], paintFrom: 'Tampa_Porta_Malas' },
      alargadores_rs_turbo: { objects: ['Kit_Alargadores_RS_Turbo'], paintFrom: 'Paralama_Esquerdo', wheelOut: 0.026 },
      alargadores_rali: { objects: ['Kit_Alargadores_Rali'], paintFrom: 'Paralama_Esquerdo', wheelOut: 0.046 },
      capo_rs_turbo: { objects: ['Kit_Capo_RS_Turbo'] },
    },

    wheelSize: { stock: 14, flange: 0.199, tires: { 13: '175/70', 14: '185/60', 15: '195/50', 16: '195/45', 17: '205/40' } },
    wheels: {
      fl: 'Roda_Dianteira_Esquerda',
      fr: 'Roda_Dianteira_Direita',
      rl: 'Roda_Traseira_Esquerda',
      rr: 'Roda_Traseira_Direita',
    },
    steeringWheel: 'Volante',
    door: {
      hinge: [0.764, 0, 0.69],
      openAngle: -1.1,
      standPoint: [1.3, 0.1],
      parts: ['Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Porta_Esquerda_Borracha', 'Forro_Porta_Esquerda', 'Retrovisor_Esquerdo'],
    },
    hood: { name: 'capô', hinge: [0, 0.9, 0.88], openAngle: -0.95, standPoint: [0, 2.6],
      bay: { z: [0.9, 1.74], w: 0.64, a: 0.53, floor: 0.24, shelf: 0.67, top: [0.87, 0.745], engine: { z: 1.32, dir: 1 }, battery: [-0.5, 1.02], airbox: [0.5, 1.6], washer: [0.55, 1.12], coolant: [-0.53, 1.6], booster: 0.34, rod: { x: 0.48, z: 1.7, at: [0.46, 1.42] } },
      parts: ['Capo', 'Capo_Frestas', 'Kit_Capo_RS_Turbo'] },

    lights: {
      head: 'Lente_Farol',
      tail: 'Lente_Vermelha',
      reverse: 'Lente_Re_Branca',
      indicator: 'Lente_Ambar',
      headlightOffset: [0.516, 0.60, 1.883],
    },

    cockpitCamera: [0.335, 1.10, -0.13],
    driverSeat: { position: [0.335, -0.389, -0.012], tilt: -0.2, scale: 0.92 },
    bodyHalfSize: [0.82, 2.06],
    /** Neon inferior (ver neonLayout em Neon.js). */
    neon: { halfWidth: 0.58, front: 1.66, rear: -1.62, y: 0.060, radius: 0.88, corner: 0.14 },
    tireContacts: [[0.738, 1.226, 0], [-0.738, 1.226, 0], [0.738, -1.157, 1], [-0.738, -1.157, 1]],

    engineBay: { z: 1.1, y: 0.5, size: 2, transverse: true },
    brakes: { force: 9800, bias: 0.7, handbrake: 1.15, text: 'discos ventilados na frente, tambor atrás' },

    physics: {
      mass: 960,             // kg (as fichas vão de 934 a 990 kg)
      yawInertia: 1230,      // kg·m²
      wheelbase: 2.383,      // m (medido no modelo; o real tem 2,402)
      steerLock: 37,
      cgToFront: 0.929,      // m (61% do peso na frente: motor e tração dianteiros)
      cgToRear: 1.454,       // m
      cgHeight: 0.52,        // m
      trackWidth: 1.476,     // m
      wheelRadius: 0.293,    // m (185/60 R14)
      /** Câmbio manual de 5 marchas; relações totais aproximadas (diferencial 3,84): 1ª 3,15; 2ª 1,91; 3ª 1,28; 4ª 0,95; 5ª 0,76. */
      gearRatios: [-12.1, 0, 12.1, 7.33, 4.92, 3.65, 2.92],
      maxTorque: 126,        // N·m (CHT 1.6 a álcool)
      idleRpm: 900,
      redlineRpm: 6000,
    },

    sound: { baseFrequency: 39, frequencyRange: 122 },

    /** Rebaixamento máximo (m); a cambagem recolhe o topo do pneu para dentro do para-lama. */
    suspension: { maxDrop: 0.08, camber: 3.5 },

    /** Combustível: tanque de 48 L; ~8,5 km/l na cidade e ~12 km/l na estrada. */
    fuel: { tankLiters: 48, cityKmL: 8.5, highwayKmL: 12.0, idleLph: 1.0 },

    tuning: {
      powerCv: 83,
      drivetrain: 'FWD',
      turbo: { stockBar: 0, bar: [0.35, 0.6, 0.85], gainPerBar: 0.55, spoolRpm: 2600 },
      maxTorqueMul: 1.8,
      nitro: { tankKg: 2.3, flowKgS: 0.092, gain: 0.5 },
      exhaust: [[0.41, 0.21, -2.02]],
    },

    // CHT 1.6 a álcool: comando no bloco, carburador de corpo duplo e taxa alta
    engine: {
      id: 'ford_cht_16', weight: 120, size: 2,
      name: 'CHT 1.6 OHV 8V a álcool (carburador)',
      layout: 'I4', cylinders: 4, bore: 77, stroke: 83.5, compression: 12,
      fuelSystem: 'carb', idle: 900, limiter: 6200,
      cam: { rpm: 4780, ve: 0.983, low: 5670, high: 3890 },
      flow: { intake: 0.08, head: 0.09, exhaust: 0.07 },
      eff: 0.774, friction: 1, knockLimit: 14,
      limits: { pistons: 200, rods: 190, crank: 235, valvetrainRpm: 6400, rodsRpm: 6700, crankRpm: 7000 },
      inertia: 0.12, wheelInertia: 0.8, driveline: 0.85, shiftTime: 0.45,
      aero: { cda: 0.8, crr: 0.013 },
      nitroShotCv: 40,
      ref: { powerCv: 82.9, powerRpm: 5600, torque: 125.5, torqueRpm: 4000, zeroTo100: 13.4, topSpeed: 163.6,
        source: 'Ficha do Ford Escort XR3 1.6 1986 (álcool): 82,9 cv a 5.600 rpm, 12,8 kgfm a 4.000 rpm, taxa 12:1, 13,4 s, 163,6 km/h' },
    },
  },
  civic_type_r: {
    name: 'Civic Type R 2023',
    // modelo "2023 Honda Civic Type R" (Ddiaz Design, CC-BY-NC-SA-4.0: uso não comercial),
    // preparado por blender/scripts/importados/civic_type_r.py
    model: 'assets/models/vehicles/civic_type_r/civic_type_r.glb',

    paintMaterial: 'Pintura_Type_R',
    // Championship White, Rallye Red, Crystal Black, Boost Blue, Sonic Gray
    colors: ['#ecebe4', '#b5121b', '#131416', '#1f63b8', '#7d8489'],
    customizableParts: [
      { objectName: 'Capo', name: 'Capô', materialName: 'Pintura_Type_R', originalColor: '#ecebe4', categories: ['paint'] },
      { objectName: 'Teto', name: 'Teto', materialName: 'Pintura_Type_R', originalColor: '#ecebe4', categories: ['paint'] },
      { objectName: 'Carroceria', name: 'Carroceria', materialName: 'Pintura_Type_R', originalColor: '#ecebe4', categories: ['paint'] },
      { objectName: 'Porta_Esquerda', name: 'Porta do motorista', materialName: 'Pintura_Type_R', originalColor: '#ecebe4', categories: ['paint'] },
      { objectName: 'Porta_Direita', name: 'Porta do passageiro', materialName: 'Pintura_Type_R', originalColor: '#ecebe4', categories: ['paint'] },
      { objectName: 'Porta_Traseira_Esquerda', name: 'Porta traseira esquerda', materialName: 'Pintura_Type_R', originalColor: '#ecebe4', categories: ['paint'] },
      { objectName: 'Porta_Traseira_Direita', name: 'Porta traseira direita', materialName: 'Pintura_Type_R', originalColor: '#ecebe4', categories: ['paint'] },
      { objectName: 'Paralama_Esquerdo', name: 'Para-lama dianteiro esquerdo', materialName: 'Pintura_Type_R', originalColor: '#ecebe4', categories: ['paint'] },
      { objectName: 'Paralama_Direito', name: 'Para-lama dianteiro direito', materialName: 'Pintura_Type_R', originalColor: '#ecebe4', categories: ['paint'] },
      { objectName: 'Tampa_Porta_Malas', name: 'Tampa do porta-malas', materialName: 'Pintura_Type_R', originalColor: '#ecebe4', categories: ['paint'] },
      { objectName: 'Para_Choque_Dianteiro', name: 'Para-choque dianteiro', materialName: 'Pintura_Type_R', originalColor: '#ecebe4', categories: ['paint'] },
      { objectName: 'Para_Choque_Traseiro', name: 'Para-choque traseiro', materialName: 'Pintura_Type_R', originalColor: '#ecebe4', categories: ['paint'] },
    ],

    /** Body-kit (blender/scripts/importados/kits_carros.py): peças somadas à lataria, livres para misturar. */
    bodyKit: {
      splitter_mugen: { objects: ['Kit_Splitter_Mugen'] },
      splitter_racing: { objects: ['Kit_Splitter_Racing'] },
      canards: { objects: ['Kit_Canards'] },
      saias_mugen: { objects: ['Kit_Saias_Mugen'] },
      saias_racing: { objects: ['Kit_Saias_Racing'] },
      difusor_mugen: { objects: ['Kit_Difusor_Mugen'] },
      aerofolio_ducktail: { objects: ['Kit_Aerofolio_Ducktail'], replaces: ['Aerofolio_Original', 'Aerofolio_Original_Emblemas'], paintFrom: 'Tampa_Porta_Malas' },
      aerofolio_mugen: { objects: ['Kit_Aerofolio_Mugen'], replaces: ['Aerofolio_Original', 'Aerofolio_Original_Emblemas'] },
      aerofolio_gt: { objects: ['Kit_Aerofolio_GT'], replaces: ['Aerofolio_Original', 'Aerofolio_Original_Emblemas'] },
      alargadores_widebody: { objects: ['Kit_Alargadores_Widebody'], paintFrom: 'Paralama_Esquerdo', wheelOut: 0.032 },
      capo_guelras: { objects: ['Kit_Capo_Guelras'] },
    },

    wheelSize: { stock: 19, flange: 0.249, tires: { 17: '235/50', 18: '255/40', 19: '265/30', 20: '265/25' } },
    wheels: {
      fl: 'Roda_Dianteira_Esquerda',
      fr: 'Roda_Dianteira_Direita',
      rl: 'Roda_Traseira_Esquerda',
      rr: 'Roda_Traseira_Direita',
    },
    /** Pinças de freio: esterçam com a roda, mas não giram. */
    calipers: {
      fl: 'Pinca_Dianteira_Esquerda',
      fr: 'Pinca_Dianteira_Direita',
      rl: 'Pinca_Traseira_Esquerda',
      rr: 'Pinca_Traseira_Direita',
    },
    steeringWheel: 'Volante',
    door: {
      hinge: [0.80, 0, 0.87],
      openAngle: -1.1,
      standPoint: [1.4, 0.25],
      parts: ['Porta_Esquerda', 'Vidro_Porta_Esquerda', 'Forro_Porta_Esquerda', 'Retrovisor_Esquerdo'],
    },
    rearDoor: {
      hinge: [0.84, 0, -0.27],
      openAngle: -1.05,
      standPoint: [1.4, -0.85],
      parts: ['Porta_Traseira_Esquerda', 'Vidro_Porta_Traseira_Esquerda', 'Forro_Porta_Traseira_Esquerda'],
    },
    hood: { name: 'capô', hinge: [0, 0.94, 1.0], openAngle: -0.85, standPoint: [0, 2.9],
      /** O modelo já traz o K20C1 e o cofre; com outro motor instalado, eles dão lugar ao montado (EngineBay.js). */
      modelEngine: { Fixo_EngineA: [{ box: [-1, 0.3, 0.9, 1, 1.1, 2.2] }] },
      bay: { z: [1.02, 1.98], w: 0.74, a: 0.56, floor: 0.24, shelf: 0.70, top: [0.90, 0.80], engine: { z: 1.5, dir: 1 }, battery: [-0.56, 1.3], airbox: [-0.52, 1.72], washer: [0.6, 1.75], coolant: [0.6, 1.5], booster: 0.4 },
      parts: ['Capo', 'Kit_Capo_Guelras'] },

    lights: {
      head: 'Lente_Farol',
      tail: 'Lente_Vermelha',
      reverse: 'Lente_Re_Branca',
      indicator: 'Lente_Ambar',
      headlightOffset: [0.625, 0.667, 1.892],
    },

    cockpitCamera: [0.36, 1.13, -0.08],
    driverSeat: { position: [0.36, -0.359, 0.038], tilt: -0.2, scale: 0.92 },
    bodyHalfSize: [0.95, 2.29],
    /** Neon inferior (ver neonLayout em Neon.js). */
    neon: { halfWidth: 0.68, front: 1.84, rear: -1.86, y: 0.050, radius: 0.85, corner: 0.16 },
    tireContacts: [[0.812, 1.352, 0], [-0.812, 1.352, 0], [0.808, -1.387, 1], [-0.808, -1.387, 1]],

    engineBay: { z: 1.2, y: 0.5, size: 3, transverse: true },
    brakes: { force: 17500, bias: 0.68, handbrake: 1, text: 'Brembo de 4 pistões e discos bipartidos na frente, sólidos atrás' },

    physics: {
      mass: 1429,            // kg
      yawInertia: 2250,      // kg·m²
      wheelbase: 2.739,      // m (o real tem 2,735)
      steerLock: 34,
      cgToFront: 1.041,      // m (62% do peso na frente: motor e tração dianteiros)
      cgToRear: 1.698,       // m
      cgHeight: 0.49,        // m
      trackWidth: 1.62,      // m
      wheelRadius: 0.323,    // m (265/30 R19)
      /** Câmbio manual de 6 marchas; relações totais aproximadas (diferencial 3,84): 1ª 3,63; 2ª 2,12; 3ª 1,53; 4ª 1,13; 5ª 0,91; 6ª 0,74. */
      gearRatios: [-14.4, 0, 13.93, 8.13, 5.87, 4.32, 3.5, 2.82],
      diff: { preload: 20, power: 0.35, coast: 0.1 },      // blocante helicoidal
      rollFront: 0.46,
      maxTorque: 420,        // N·m (2.0 VTEC Turbo K20C1)
      idleRpm: 800,
      redlineRpm: 7000,
    },

    sound: { baseFrequency: 42, frequencyRange: 140 },

    /** Rebaixamento máximo (m): já sai baixo de fábrica, com o pneu rente ao para-lama. */
    suspension: { maxDrop: 0.03, camber: 2.5 },

    /** Combustível (gasolina): tanque de 47 L; 22 mpg (9,4 km/l) na cidade e 28 mpg (11,9 km/l) na estrada. */
    fuel: { tankLiters: 47, cityKmL: 9.4, highwayKmL: 11.9, idleLph: 0.9 },

    // 2.0 já é turbo de fábrica, com pressão alta (1,6 bar): o kit é turbina maior + remapeamento e soma pouca pressão
    tuning: {
      powerCv: 329,
      drivetrain: 'FWD',
      turbo: { stockBar: 1.6, bar: [0.1, 0.22, 0.35], gainPerBar: 0.45, spoolRpm: 2200 },
      maxTorqueMul: 1.6,
      nitro: { tankKg: 3.2, flowKgS: 0.128, gain: 0.32 },
      exhaust: [[0, 0.30, -2.2], [0.12, 0.30, -2.2], [-0.12, 0.30, -2.2]],
    },

    // K20C1: injeção direta, VTEC no escape, turbo de uma voluta e torque limitado pela ECU (platô de 420 N·m)
    engine: {
      id: 'honda_k20c1', weight: 150, size: 2,
      name: 'Honda K20C1 2.0 16V VTEC Turbo',
      layout: 'I4', cylinders: 4, bore: 86, stroke: 85.9, compression: 9.8,
      fuelSystem: 'di', idle: 800, limiter: 7000,
      cam: { rpm: 3880, ve: 0.994, low: 12910, high: 6970 },
      turbo: { bar: 1.6, ic: 0.75, kitScale: 1.2, kit: { level: 0, size: 'MHI TD04 de fábrica', wastegate: 'eletrônica', choke: 3.4, full: 0.36, onset: 0.42, eta: 0.75, turbine: 1.2, maxBar: 1.95, lag: 0.34, ic: 0.75 } },
      flow: { intake: 0.035, head: 0.03, exhaust: 0.045 },
      eff: 0.793, friction: 0.9, knockLimit: 21, ecuTorque: 420,
      limits: { pistons: 640, rods: 600, crank: 760, valvetrainRpm: 7500, rodsRpm: 7800, crankRpm: 8200 },
      inertia: 0.1, wheelInertia: 1.15, driveline: 0.92,
      aero: { cda: 0.74, crr: 0.012 },
      nitroShotCv: 90,
      ref: { powerCv: 329, powerRpm: 6500, torque: 420, torqueRpm: 2600, zeroTo100: 5.4, topSpeed: 275,
        source: 'Honda Civic Type R FL5: 329 cv (330 PS) a 6.500 rpm, 420 N·m a 2.600–4.000 rpm, 0–100 em 5,4 s, 275 km/h' },
    },
  },
  /**
   * Caminhão: cavalo mecânico Mercedes-Benz Actros 6x4 e semirreboque prancha (Mercedes Actros com Semi Reboque Prancha
   * Carrega, LuizZed36, CC-BY-4.0), preparados por tools/build_caminhao.mjs. O cavalo é o veículo que se dirige; a
   * carreta (config.trailer) é uma entidade separada que se engata e desengata (systems/TrailerSystem.js) e muda a
   * física do cavalo quando engatada (trailer.coupledPhysics). Está sempre à venda na concessionária (catalog.json,
   * dealer.permanent). Origem do modelo = centro de gravidade do cavalo. O que o modelo não tem (volante, porta,
   * pintura por peça, faróis separados) fica de fora: o jogo aceita carros sem isso. A roda do 1º eixo de tração só gira.
   */
  actros: {
    name: 'Mercedes-Benz Actros',
    model: 'assets/models/vehicles/actros/actros.glb',

    // a cor da cabine vem da textura: a pintura troca só os pixels azuis (vehicles/PaintMask.js), numa peça só (Carroceria).
    // A lista de cores precisa ter o mesmo tamanho das dos outros carros; a primeira é a azul de fábrica.
    paintMask: { part: 'Carroceria', name: 'Cabine', hue: [196, 226], minSat: 0.45, minVal: 0.3 },
    colors: ['#207bd9', '#c4161c', '#e9e9e6', '#151618', '#2a5a3c', '#e0a800'],
    customizableParts: [],
    /** Grande demais para as vagas de estacionamento e a boate (a garagem usa garageScale). */
    oversized: true,

    wheels: {
      fl: 'Roda_Dianteira_Esquerda',
      fr: 'Roda_Dianteira_Direita',
      rl: 'Roda_Traseira_Esquerda',
      rr: 'Roda_Traseira_Direita',
    },
    extraWheels: ['Roda_Extra_1', 'Roda_Extra_2'],
    steeringWheel: 'Volante',
    door: {
      hinge: [1.17, 1.0, 3.58],
      openAngle: -1.15,
      standPoint: [2.1, 2.56],
      parts: [],
      /** A porta só existe na textura: a chapa é cortada no contorno dela (z, y), com o vidro e o retrovisor. */
      cut: {
        from: 'Carroceria', material: 'da2458ad_dds', box: [0.95, 0.7, 1.5, 1.4, 3.2, 3.8],
        outline: [[2.46, 1.36], [3.6, 1.36], [3.6, 1.95], [3.3, 2.82], [2.46, 2.82]],
      },
      carve: { Carroceria: [{ box: [1.0, 1.3, 2.4, 1.4, 2.9, 3.6] }] },
    },
    /** O motor fica embaixo da cabine: ela bascula inteira para a frente, com as portas, os bancos e o volante. */
    hood: {
      name: 'cabine', verbs: ['Bascular', 'Baixar'], hinge: [0, 1.0, 3.55], openAngle: 0.95, time: 5, standPoint: [0, 4.6], reach: 2.2,
      bay: { open: true, z: [1.0, 3.3], w: 0.6, a: 0.5, floor: 0.45, shelf: 0.9, top: [1.36, 1.36], engine: { z: 2.1 } },
      parts: [],
      blocksEntry: true, carries: ['fl', 'fr', 'volante'],
      carve: { Carroceria: [{ box: [-1.4, 0.72, 1.55, 1.4, 3.3, 3.95], material: 'da2458ad_dds' }, { box: [-1.4, 1.3, 1.55, 1.4, 3.3, 3.95], material: 'Vidro_Cabine' }] },
    },

    lights: {
      head: 'Lente_Farol',
      tail: 'Lente_Vermelha',
      reverse: 'Lente_Re_Branca',
      indicator: 'Lente_Ambar',
      headlightOffset: [0.8, 1.0, 3.76],
    },
    /** O modelo não traz lanternas: faróis, setas (x > 0 = esquerda), lanternas e ré (ver Lamps.js). Posições a conferir à vista. */
    lamps: [
      { k: 'head', p: [0.88, 1.0, 3.79], s: [0.3, 0.12, 0.04] },
      { k: 'ind', p: [1.16, 0.95, 3.76], s: [0.16, 0.16, 0.05] },
      { k: 'tail', p: [0.9, 0.95, -3.48], s: [0.18, 0.2, 0.05] },
      { k: 'ind', p: [1.1, 0.95, -3.48], s: [0.14, 0.2, 0.05] },
      { k: 'rev', p: [0.7, 0.95, -3.48], s: [0.12, 0.12, 0.05] },
    ],

    // olho do motorista, junto ao para-brisa (cabine avançada): vê os montantes e a borda do painel, sem ficar dentro da lataria
    cockpitCamera: [0.5, 2.5, 3.0],
    /** Volante (o modelo não traz um): posição no referencial do cavalo, raio e inclinação do eixo (rad em torno de x; o eixo aponta para o motorista). */
    steeringWheelSpec: { pos: [0.5, 2.12, 3.5], radius: 0.21, tilt: -0.94 },
    driverSeat: { position: [0.52, 1.03, 2.5], tilt: -0.05, scale: 1 },
    bodyHalfSize: [1.3, 3.4],
    neon: { halfWidth: 0.95, front: 3.7, rear: -2.8, y: 0.12, radius: 0.85, corner: 0.2 },
    tireContacts: [[0.98, 2.43, 0], [-0.98, 2.43, 0], [0.8, -1.99, 1], [-0.8, -1.99, 1]],

    // motor sob a cabine, logo atrás do eixo dianteiro: cabe qualquer motor
    engineBay: { z: 1.83, y: 1.0, size: 6, transverse: false },
    brakes: { force: 55e3, bias: 0.45, handbrake: 0.5, text: 'freio a ar, tambor nas seis rodas (freio de estacionamento por mola)' },
    /**
     * Chassi para o modelo de motor (só usado com um motor trocado: o diesel original segue com a física antiga):
     * arrasto (½·ρ·Cx·A = 0,6·cda = aeroDrag), rolagem (crr·m·g = rollingResistance), rodas, transmissão; e o motor
     * original (peso e porte) para a troca.
     */
    chassis: {
      aero: { cda: 11.67, crr: 0.00995 }, wheelInertia: 12, driveline: 0.9, shiftTime: 0.4,
      engine: { name: 'Mercedes-Benz OM 471 12,8 L 6 cil. turbodiesel', weight: 1100, size: 6, liters: 12.8, eta: 0.44 },
    },

    /** Câmera de fora mais afastada e alta (mais ainda com a carreta) e tamanho no box da garagem (miniatura). */
    camera: { chaseDistance: 11, chaseDistanceCoupled: 19, lookY: 2.6 },
    garageScale: 0.5,

    /** Cavalo sozinho (carreta desengatada). */
    physics: {
      mass: 8200,            // kg
      yawInertia: 22000,     // kg·m²
      wheelbase: 3.81,       // m: eixo da frente até o meio do tandem de tração
      steerLock: 42,
      cgToFront: 2.43,       // m
      cgToRear: 1.38,        // m (36% do peso na frente)
      cgHeight: 1.2,         // m
      trackWidth: 1.96,      // m
      wheelRadius: 0.525,    // m (295/80 R22,5)
      gearRatios: [-14, 0, 24, 19, 15, 12, 9.5, 7.6],   // relação total (câmbio × diferencial)
      maxTorque: 700,        // N·m na curva do jogo
      idleRpm: 850,
      redlineRpm: 6500,
      brakeForce: 55e3,      // N: freio a ar
      rollingResistance: 800, // N (0,01 · m · g)
      aeroDrag: 7,           // N por (m/s)² (½ · ρ · Cx · A, com o vão atrás da cabine)
      // círculos de colisão com as construções, ao longo do carro (z em relação ao centro): o carro normal usa só um
      collisionPoints: [3.0, 0.4, -2.2],
    },

    /**
     * Semirreboque prancha: modelo com a origem no pino-rei. hitch: quinta roda no referencial do cavalo; axleDistance:
     * do pino-rei ao meio dos 3 eixos (m); coupledPhysics: o que muda na física do cavalo quando está engatada (massa
     * do conjunto, freio nas 3 rodas da carreta, arrasto). collisionPoints: círculos de colisão ao longo da carreta
     * (z a partir do pino-rei); parkedBox: o que o cavalo não atravessa quando ela está parada (deixa livre a frente,
     * sobre a quinta roda, para dar ré e engatar). legHeight/legZ: pernas de apoio da carreta desengatada.
     */
    trailer: {
      model: 'assets/models/vehicles/actros/carreta.glb',
      wheels: ['Roda_1', 'Roda_2', 'Roda_3', 'Roda_4', 'Roda_5', 'Roda_6'],
      wheelRadius: 0.375,
      hitch: [0, 1.25, -1.6],
      axleDistance: 10.55,
      collisionPoints: [-3, -6, -9, -12],
      parkedBox: { z: -8.2, half: [1.3, 4.7] },
      deck: { y: 0.85, z0: -2.4, z1: -12.4, half: 1.12 },   // piso da carga (referencial da carreta): ver freight/CargoLayout.js
    /** Lanternas de trás (as setas e as luzes seguem o cavalo; ver Lamps.js). */
    lamps: [
      { k: 'tail', p: [0.98, 1.55, -12.86], s: [0.22, 0.24, 0.05] },
      { k: 'ind', p: [0.98, 1.25, -12.86], s: [0.22, 0.2, 0.05] },
    ],
    legHeight: 1.35,
      legZ: -1.3,
      coupledPhysics: {
        mass: 18700, yawInertia: 150000, cgToFront: 2.81, cgToRear: 1.0, cgHeight: 1.5,
        brakeForce: 100e3, rollingResistance: 1900, aeroDrag: 7.5,
      },
    },

    sound: { baseFrequency: 22, frequencyRange: 70 },

    suspension: { maxDrop: 0 },

    /** Combustível (diesel): tanque de 400 L; ~1,8 km/l na cidade e ~3,1 km/l na estrada (com a carreta carregada). */
    fuel: { tankLiters: 400, cityKmL: 1.8, highwayKmL: 3.1, idleLph: 2.5 },

    /**
     * Ultra propulsores (vehicles/Thrusters.js e ThrusterPods.js): turbinas a jato compradas na oficina, uma de cada lado,
     * encostadas na base do caminhão: apoiadas nas caixas laterais e nos para-lamas de trás, coladas nas longarinas,
     * logo atrás da cabine (o pescoço da carreta começa uns 0,7 m atrás do centro, entre as duas). sides: lados (x > 0 =
     * esquerda); base: altura em que se apoiam; front: z da entrada de ar (traseira da cabine); inner: |x| do lado de
     * dentro (encostado no chassi); length/radius: tamanho no nível 1 (crescem com o nível e continuam encostadas);
     * mountX: até onde vai a travessa que as prende, em direção ao centro.
     */
    thrusters: { sides: [1, -1], base: 1.2, front: 1.45, inner: 0.86, length: 1.5, radius: 0.21, mountX: 0.45 },

    tuning: {
      powerCv: 408,
      drivetrain: 'RWD',
      turbo: { stockBar: 0, bar: [0.4, 0.7, 1.0], gainPerBar: 0.55, spoolRpm: 2600 },
      maxTorqueMul: 1.8,
      nitro: { tankKg: 4.5, flowKgS: 0.18, gain: 0.45 },
      exhaust: [[0.0, 0.7, -2.8]],   // as chamas do nitro saem pela traseira (o jogo espera o escape atrás)
    },
  },
};
