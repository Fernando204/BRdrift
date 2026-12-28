/**
 * Registro das motocicletas. Ficam fora de VEHICLES (os carros) de propósito: oficina, trânsito, corridas, vitrines da
 * concessionária e tudo o que percorre a lista de carros continua sem saber delas. Quem aceita os dois usa
 * vehicleConfig(id) e isMotorcycle(id) (registry.js); a parte visual é de Motorcycle.js.
 *
 * Os modelos saem de blender/scripts/importados/motos.py. Coordenadas no referencial do modelo (glTF): x = esquerda, y = cima,
 * z = frente; a origem é o centro de gravidade, no chão.
 *
 *  steer      cabeça da direção [y, z]: onde o garfo gira (o eixo vem na orientação do objeto Guidao)
 *  wheels     nomes, centro [y, z] e raio de cada roda
 *  rider      pose de quem pilota: hip (quadril), grip (punho esquerdo), peg (tornozelo esquerdo na pedaleira ou no
 *             assoalho), lean (até quanto o tronco inclina para alcançar o guidão, rad), ground (tornozelo do pé apoiado, parado);
 *             pillion: quadril e pedaleira de quem vai na garupa, com as mãos na cintura do piloto
 *  leanMax    inclinação máxima nas curvas (rad); parkLean: apoiada no descanso, para a esquerda
 *  colors     cores de fábrica, a primeira é a padrão (as mesmas do catálogo do servidor); na oficina, qualquer cor
 *  paintMask  quando a cor está na textura: quais pixels são a lataria (PaintMask.js)
 *  physics    leans: uma linha só de rodas (PhysicsSystem não passa carga de um lado para o outro); mass já conta o piloto
 */
const PARTS = color => [{ objectName: 'Pintura', name: 'Pintura', materialName: 'Moto_Pintura', originalColor: color, categories: ['paint'] }];
const WHEELS = (front, rear) => ({ front: { name: 'Roda_Dianteira', at: front.slice(0, 2), radius: front[2] }, rear: { name: 'Roda_Traseira', at: rear.slice(0, 2), radius: rear[2] } });
const LIGHTS = (y, z) => ({ head: 'Lente_Farol', tail: 'Lente_Vermelha', reverse: null, indicator: 'Lente_Ambar', headlightOffset: [0.08, y, z] });
/** Subir pela esquerda, ao lado do banco. */
const MOUNT = z => ({ standPoint: [0.72, z] });

const moto = m => ({
  kind: 'moto',
  bodyKit: {},
  suspension: { maxDrop: 0 },
  camera: { chaseDistance: 5, lookY: 1 },       // mais perto: a moto é bem menor que um carro
  ...m,
  paintMaterial: 'Moto_Pintura',
  customizableParts: PARTS(m.colors[0]),
  tireContacts: [[0, m.wheels.front.at[1], 0], [0, m.wheels.rear.at[1], 1]],
  driverPose: { hip: [0, ...m.rider.hip] },
  door: MOUNT(m.rider.hip[1]),
  physics: { leans: true, trackWidth: 0.12, obstacleRadius: 0.5, steerLock: 34, idleRpm: m.engine.idle, redlineRpm: m.engine.limiter, maxTorque: m.engine.ref.torque, wheelRadius: m.wheels.rear.radius,
    wheelbase: m.wheels.front.at[1] - m.wheels.rear.at[1], cgToFront: m.wheels.front.at[1], cgToRear: -m.wheels.rear.at[1], ...m.physics },
  tuning: { powerCv: m.engine.ref.powerCv, drivetrain: 'RWD', turbo: { stockBar: 0, bar: [0, 0, 0], gainPerBar: 0, spoolRpm: 9e9 }, maxTorqueMul: 1.6, nitro: null, exhaust: [] },
});

export const MOTORCYCLES = {
  scooter_50: moto({
    name: 'Scooter 125',
    category: 'Scooter',
    about: 'Leve, fácil de guiar e a mais econômica da loja. Boa para a cidade.',
    model: 'assets/models/vehicles/motos/scooter_50.glb',
    colors: ['#eceae4', '#b3202a', '#1f4fa3', '#15171a', '#e0a21c', '#2f7d5b'],
    steer: [1.02, 0.318],
    wheels: WHEELS([0.232, 0.779, 0.232], [0.232, -0.638, 0.232]),
    rider: { hip: [0.9, -0.2], grip: [0.28, 1.05, 0.225], peg: [0.12, 0.42, 0.14], lean: 0.35, ground: [0.32, 0.1, -0.02], pillion: { hip: [0.98, -0.55], peg: [0.21, 0.44, -0.3] } },
    leanMax: 0.62, parkLean: 0,
    lights: LIGHTS(1.05, 0.45),
    cockpitCamera: [0, 1.62, 0.02],
    bodyHalfSize: [0.34, 0.99],
    physics: { mass: 185, yawInertia: 62, cgHeight: 0.58, gearRatios: [-18, 0, 19, 13.4, 10, 8] },
    brakes: { force: 1650, bias: 0.55, handbrake: 1.2, text: 'disco na frente, tambor atrás' },
    sound: { baseFrequency: 52, frequencyRange: 150 },
    fuel: { tankLiters: 7, cityKmL: 38, highwayKmL: 42, idleLph: 0.25 },
    engine: {
      id: 'gy6_125', weight: 26, size: 1, name: '125 cc, 1 cilindro, a ar',
      layout: 'I1', cylinders: 1, bore: 52.4, stroke: 57.8, compression: 9.2, fuelSystem: 'carb', idle: 1600, limiter: 9000,
      cam: { rpm: 6800, ve: 1, low: 4950, high: 7450 }, flow: { intake: 0.1, head: 0.1, exhaust: 0.09 }, eff: 0.82, friction: 0.92, knockLimit: 11,
      limits: { pistons: 30, rods: 30, crank: 30, valvetrainRpm: 9600, rodsRpm: 9800, crankRpm: 9900 },
      inertia: 0.004, wheelInertia: 0.09, driveline: 0.86, shiftTime: 0.08, aero: { cda: 0.42, crr: 0.016 }, nitroShotCv: 0,
      ref: { powerCv: 9.8, powerRpm: 8000, torque: 9.6, torqueRpm: 6000, zeroTo100: null, topSpeed: 95, source: 'Scooters 125 a ar (Honda Lead/GY6): ~9,8 cv e ~95 km/h' },
    },
  }),

  scooter_retro: moto({
    name: 'Scooter Retrô',
    category: 'Scooter',
    about: 'Estilo dos anos 60, com malas e bagagem de viagem. Tranquila e muito econômica.',
    model: 'assets/models/vehicles/motos/scooter_retro.glb',
    colors: ['#46b3ac', '#c8402f', '#e3b23c', '#5b7fa8', '#d98aa0', '#2b2d30'],
    paintMask: { hue: [165, 190], minSat: 0.3, minVal: 0.3 },
    steer: [1.059, 0.203],
    wheels: WHEELS([0.203, 0.675, 0.203], [0.203, -0.531, 0.203]),
    rider: { hip: [0.83, -0.17], grip: [0.28, 1.12, 0.17], peg: [0.12, 0.36, 0.1], lean: 0.35, ground: [0.32, 0.1, 0.0], pillion: { hip: [1.05, -0.42], peg: [0.2, 0.44, -0.2] } },
    leanMax: 0.58, parkLean: 0.13,
    lights: LIGHTS(0.98, 0.44),
    cockpitCamera: [0, 1.56, 0.02],
    bodyHalfSize: [0.4, 0.87],
    physics: { mass: 205, yawInertia: 60, cgHeight: 0.58, gearRatios: [-17, 0, 18, 12.4, 9, 7] },
    brakes: { force: 1650, bias: 0.52, handbrake: 1.2, text: 'tambor nas duas rodas' },
    sound: { baseFrequency: 46, frequencyRange: 130 },
    fuel: { tankLiters: 6, cityKmL: 40, highwayKmL: 43, idleLph: 0.22 },
    engine: {
      id: 'retro_110', weight: 24, size: 1, name: '110 cc, 1 cilindro, a ar',
      layout: 'I1', cylinders: 1, bore: 50, stroke: 55.6, compression: 9, fuelSystem: 'carb', idle: 1500, limiter: 8800,
      cam: { rpm: 6500, ve: 1.01, low: 5530, high: 6250 }, flow: { intake: 0.1, head: 0.1, exhaust: 0.09 }, eff: 0.82, friction: 1.02, knockLimit: 11,
      limits: { pistons: 28, rods: 28, crank: 28, valvetrainRpm: 9400, rodsRpm: 9600, crankRpm: 9700 },
      inertia: 0.004, wheelInertia: 0.08, driveline: 0.86, shiftTime: 0.08, aero: { cda: 0.47, crr: 0.016 }, nitroShotCv: 0,
      ref: { powerCv: 8, powerRpm: 7500, torque: 8.4, torqueRpm: 5500, zeroTo100: null, topSpeed: 85, source: 'Scooters 110 a ar: ~8 cv e ~85 km/h' },
    },
  }),

  seventy_two: moto({
    name: 'Harley-Davidson Seventy-Two', short: 'Seventy-Two',
    category: 'Chopper',
    about: 'Guidão alto, frente comprida e o V2 1200 batendo baixo. Feita para passear na estrada.',
    model: 'assets/models/vehicles/motos/seventy_two.glb',
    colors: ['#a3101c', '#16181b', '#1d4c9c', '#d9d5c8', '#c4641a', '#2c5e45'],
    steer: [0.905, 0.375],
    wheels: WHEELS([0.337, 0.885, 0.337], [0.321, -0.761, 0.321]),
    rider: { hip: [0.86, -0.33], grip: [0.34, 1.13, 0.2], peg: [0.24, 0.47, 0.34], lean: 0.3, ground: [0.36, 0.1, -0.12], pillion: { hip: [1.0, -0.62], peg: [0.24, 0.5, -0.2] } },
    leanMax: 0.55, parkLean: 0.03,
    lights: LIGHTS(0.92, 0.7),
    cockpitCamera: [0, 1.56, -0.13],
    bodyHalfSize: [0.4, 1.16],
    physics: { mass: 330, yawInertia: 118, cgHeight: 0.55, gearRatios: [-9, 0, 9.5, 6.7, 5.1, 4.25, 3.75] },
    brakes: { force: 3000, bias: 0.55, handbrake: 1.25, text: 'disco nas duas rodas' },
    sound: { baseFrequency: 21, frequencyRange: 62 },
    fuel: { tankLiters: 8, cityKmL: 17, highwayKmL: 21, idleLph: 0.9 },
    engine: {
      id: 'evo_1200', weight: 90, size: 2, name: 'V2 Evolution 1200',
      layout: 'V2', cylinders: 2, bore: 88.9, stroke: 96.8, compression: 10, fuelSystem: 'mpfi', idle: 950, limiter: 6200,
      cam: { rpm: 4680, ve: 1.06, low: 4070, high: 5010 }, flow: { intake: 0.1, head: 0.1, exhaust: 0.1 }, eff: 0.78, friction: 0.88, knockLimit: 11.5,
      limits: { pistons: 190, rods: 190, crank: 200, valvetrainRpm: 6600, rodsRpm: 6800, crankRpm: 6900 },
      inertia: 0.06, wheelInertia: 0.42, driveline: 0.88, shiftTime: 0.22, aero: { cda: 0.58, crr: 0.015 }, nitroShotCv: 0,
      ref: { powerCv: 66, powerRpm: 5500, torque: 96, torqueRpm: 3500, zeroTo100: 5.6, topSpeed: 175, source: 'Harley-Davidson XL1200V 2012–2015: 96 N·m a 3.500 rpm, ~66 cv' },
    },
  }),

  fat_boy: moto({
    name: 'Harley-Davidson Fat Boy 1990', short: 'Fat Boy 1990',
    category: 'Cruiser',
    about: 'A cruiser pesada de 1990: pneus largos, V2 1340 e muito torque em baixa.',
    model: 'assets/models/vehicles/motos/fat_boy.glb',
    colors: ['#17181a', '#8f1420', '#1c3f7a', '#d8d4c8', '#5a5d61', '#b5561b'],
    paintMask: { dark: 0.2 },
    steer: [0.966, 0.487],
    wheels: WHEELS([0.359, 0.9, 0.357], [0.338, -0.767, 0.338]),
    rider: { hip: [0.86, -0.37], grip: [0.4, 1.25, 0.2], peg: [0.25, 0.42, 0.24], lean: 0.32, ground: [0.38, 0.1, -0.14], pillion: { hip: [0.87, -0.68], peg: [0.27, 0.46, -0.25] } },
    leanMax: 0.5, parkLean: 0.13,
    lights: LIGHTS(1.05, 0.7),
    cockpitCamera: [0, 1.58, -0.16],
    bodyHalfSize: [0.42, 1.2],
    physics: { mass: 390, yawInertia: 145, cgHeight: 0.54, gearRatios: [-8.5, 0, 9.3, 6.5, 4.95, 4.1, 3.65] },
    brakes: { force: 3400, bias: 0.55, handbrake: 1.25, text: 'disco nas duas rodas' },
    sound: { baseFrequency: 19, frequencyRange: 55 },
    fuel: { tankLiters: 16, cityKmL: 14.5, highwayKmL: 19, idleLph: 1.0 },
    engine: {
      id: 'evo_1340', weight: 110, size: 2, name: 'V2 Evolution 1340',
      layout: 'V2', cylinders: 2, bore: 88.8, stroke: 108, compression: 8.5, fuelSystem: 'carb', idle: 900, limiter: 5500,
      cam: { rpm: 3880, ve: 1, low: 5720, high: 4150 }, flow: { intake: 0.1, head: 0.1, exhaust: 0.1 }, eff: 0.78, friction: 0.64, knockLimit: 10.5,
      limits: { pistons: 200, rods: 200, crank: 210, valvetrainRpm: 5900, rodsRpm: 6100, crankRpm: 6200 },
      inertia: 0.08, wheelInertia: 0.5, driveline: 0.88, shiftTime: 0.24, aero: { cda: 0.6, crr: 0.016 }, nitroShotCv: 0,
      ref: { powerCv: 58, powerRpm: 5000, torque: 103, torqueRpm: 3000, zeroTo100: 6.8, topSpeed: 165, source: 'Harley-Davidson FLSTF 1990 (Evolution 1340): ~58 cv e ~103 N·m' },
    },
  }),

  yzf_r1: moto({
    name: 'Yamaha YZF-R1',
    category: 'Superesportiva',
    about: 'Quatro cilindros, 200 cv e corte lá em cima. A mais rápida da loja, e pede respeito no acelerador.',
    model: 'assets/models/vehicles/motos/yzf_r1.glb',
    colors: ['#1a1b1e', '#1546b8', '#c01822', '#e6e7e8', '#6d7277', '#e2c21a'],
    paintMask: { dark: 0.2 },
    steer: [0.909, 0.384],
    wheels: WHEELS([0.3, 0.687, 0.3], [0.329, -0.715, 0.329]),
    rider: { hip: [0.96, -0.34], grip: [0.29, 0.86, 0.36], peg: [0.2, 0.44, -0.26], lean: 0.85, ground: [0.34, 0.1, -0.16], pillion: { hip: [1.09, -0.68], peg: [0.19, 0.6, -0.42] } },
    leanMax: 0.92, parkLean: 0.13,
    lights: LIGHTS(0.8, 0.78),
    cockpitCamera: [0, 1.42, 0.06],
    bodyHalfSize: [0.36, 1.03],
    physics: { mass: 275, yawInertia: 88, cgHeight: 0.6, gearRatios: [-11, 0, 11.2, 9.0, 7.5, 6.4, 5.7, 5.2] },
    brakes: { force: 3500, bias: 0.62, handbrake: 1.1, text: 'dois discos de 320 mm na frente, disco atrás' },
    sound: { baseFrequency: 44, frequencyRange: 250 },
    fuel: { tankLiters: 17, cityKmL: 13, highwayKmL: 16.5, idleLph: 1.1 },
    engine: {
      id: 'cp4_998', weight: 65, size: 2, name: '998 cc crossplane, 4 cilindros',
      layout: 'I4', cylinders: 4, bore: 79, stroke: 50.9, compression: 13, fuelSystem: 'mpfi', idle: 1300, limiter: 14200,
      cam: { rpm: 12200, ve: 1.125, low: 17820, high: 10500 }, flow: { intake: 0.05, head: 0.06, exhaust: 0.06 }, eff: 0.86, friction: 0.61, knockLimit: 15,
      limits: { pistons: 220, rods: 220, crank: 230, valvetrainRpm: 14800, rodsRpm: 15000, crankRpm: 15200 },
      inertia: 0.012, wheelInertia: 0.3, driveline: 0.9, shiftTime: 0.06, aero: { cda: 0.37, crr: 0.015 }, nitroShotCv: 0,
      ref: { powerCv: 200, powerRpm: 13500, torque: 112, torqueRpm: 11500, zeroTo100: 3.1, topSpeed: 295, source: 'Yamaha YZF-R1 (2020): 200 cv a 13.500 rpm, 112,4 N·m a 11.500 rpm, 299 km/h limitados' },
    },
  }),
};
