// Trilha do Guru do Drift: gera src/drift/trail.json (jogo) e server/src/main/resources/drift-trail.json (servidor), iguais.
//   node tools/gerar_trilha.mjs
// Para aumentar a trilha (100, 150, 200 níveis...): acrescente capítulos em CHAPTERS e, a cada 50 níveis, uma skin em SKINS.
// Nada mais muda: o servidor, a tela do Guru e os testes leem daqui quantos níveis existem.
import { writeFileSync } from 'node:fs';

/** Skins exclusivas de cada marco de 50 níveis. Sem nível correspondente na trilha, o marco aparece como "em breve". */
const SKINS = [
  { id: 'fenix', level: 50, name: 'Fênix Holográfica', tagline: 'Película holográfica com chamas que mudam de cor conforme o ângulo.', paint: '#d6361f:lenda-fenix', colors: ['#ff4d1f', '#ffc24a', '#33e0ff'] },
  { id: 'aurora', level: 100, name: 'Cromo Aurora', tagline: 'Metal líquido espelhado, com ondas de aurora boreal correndo pela lataria.', paint: '#cfd8e2:lenda-aurora', colors: ['#7dffcf', '#5b8cff', '#d58bff'] },
  { id: 'nebulosa', level: 150, name: 'Nebulosa', tagline: 'Preto profundo com uma galáxia viva por baixo do verniz.', paint: '#0b0820:lenda-nebulosa', colors: ['#2a0f5e', '#ff4fc3', '#43c6ff'] },
  { id: 'kintsugi', level: 200, name: 'Samurai Kintsugi', tagline: 'Laca negra partida e emendada com veios de ouro.', paint: '#14100e:lenda-kintsugi', colors: ['#14100e', '#ffc24a', '#7a1010'] },
];

// [nome, pista, segundos, pontos, exigências a mais, dica]
// single: um drift só que valha isso · combo: chegar a esse multiplicador · drifts: [quantos, de quantos pontos cada]
// hold: segundos no mesmo drift · angle: [graus, segundos somados] · speed: [km/h, segundos somados] · clean: sem bater
const CHAPTERS = [
  { name: 'Primeiros ângulos', levels: [
    ['Soltando a traseira', 'ilha', 90, 1500, {}, 'Segunda marcha, gira o volante e dá um toque no freio de mão. O resto é acelerador.'],
    ['Um atrás do outro', 'ilha', 90, 2400, { drifts: [3, 300] }, 'Não precisa ser longo. Três drifts curtos e certinhos já contam.'],
    ['Segura mais um pouco', 'ilha', 80, 3000, { hold: 4 }, 'Quatro segundos no mesmo drift: volante para o lado da rabeira e pé constante.'],
    ['Pétalas na pista', 'sakura', 90, 4000, {}, 'Curvas largas. Entre cedo e deixe o carro escorregar até a saída.'],
    ['Combo dobrado', 'sakura', 85, 5000, { combo: 2 }, 'O combo sobe a cada dois segundos sem alinhar. Quem alinha perde o embalo.'],
    ['Sem encostar no muro', 'sakura', 85, 5200, { clean: true }, 'Bateu, acabou. Prefira menos ângulo e mais controle.'],
    ['Luz de letreiro', 'neon', 85, 6200, {}, 'Esquina de 90 graus pede freio de mão antes da curva, não no meio dela.'],
    ['Cinco esquinas', 'neon', 90, 7000, { drifts: [5, 700] }, 'Cada esquina é um drift. Alinhe na reta e recomece.'],
    ['De lado e ligeiro', 'neon', 80, 7600, { speed: [50, 6] }, 'Só valem os segundos de lado acima de 50 por hora.'],
    ['Primeira noite de show', 'show', 80, 9500, { single: 3500 }, 'Casa cheia! Um drift só, longo, valendo 3.500. Use o oval inteiro.'],
  ] },
  { name: 'Mão no volante', levels: [
    ['Volta no reator', 'orbita', 80, 10000, {}, 'No miolo da estação, gire em volta do reator sem soltar o acelerador.'],
    ['Ângulo aberto', 'orbita', 80, 10500, { angle: [30, 8] }, 'Trinta graus ou mais. Se rodar, foi acelerador demais.'],
    ['Sete segundos no vácuo', 'orbita', 75, 11500, { hold: 7 }, 'Curva de raio constante é feita para segurar.'],
    ['Porta do inferno', 'inferno', 85, 13500, {}, 'Raio longo, terceira marcha. A lava fica do lado de fora do muro, relaxe.'],
    ['Brasa acesa', 'inferno', 80, 13800, { speed: [60, 9] }, 'Aqui a velocidade paga mais que o ângulo.'],
    ['Travessia limpa', 'inferno', 80, 14200, { clean: true }, 'Sem bater. Olhe para a saída da curva, não para o muro.'],
    ['Combo triplo', 'sakura', 80, 15000, { combo: 3 }, 'Oito segundos sem alinhar. Emende os esses trocando o peso de lado.'],
    ['Ritmo de tambor', 'sakura', 80, 15500, { drifts: [6, 1500] }, 'Seis batidas, uma por curva.'],
    ['Chuva de letreiros', 'neon', 75, 16000, { angle: [32, 11] }, 'Asfalto molhado ajuda o ângulo. Dose o pé.'],
    ['Bis!', 'show', 75, 19500, { single: 8000 }, 'A plateia quer um drift de 8.000. Contorne os dois palcos num oito só.'],
  ] },
  { name: 'Consistência', levels: [
    ['Sem pausa', 'ilha', 75, 19500, { combo: 3 }, 'A ilha de novo, agora sem respirar entre as curvas.'],
    ['Dez segundos', 'ilha', 70, 19500, { hold: 10 }, 'O pátio de 360 graus é seu amigo.'],
    ['Três pontas', 'orbita', 70, 20500, { drifts: [4, 3500] }, 'Quatro drifts grandes. Use as pontes para trocar de lado.'],
    ['Órbita limpa', 'orbita', 70, 21000, { clean: true, combo: 3 }, 'Combo alto e lataria inteira.'],
    ['Lava na janela', 'inferno', 70, 22000, { speed: [65, 12] }, 'Doze segundos de lado acima de 65. Não levante o pé.'],
    ['Coração da cratera', 'inferno', 65, 21500, { angle: [35, 13] }, 'A praça do meio aceita ângulo de sobra.'],
    ['Esquina perfeita', 'neon', 70, 23000, { drifts: [6, 2200] }, 'Seis esquinas valendo 2.200 cada.'],
    ['Combo máximo', 'neon', 70, 24500, { combo: 4 }, 'Doze segundos de lado, sem alinhar. É o teto do combo.'],
    ['Portal vermelho', 'sakura', 70, 25500, { hold: 11 }, 'Rodeie o pagode sem perder a pose.'],
    ['Noite de gala', 'show', 65, 28500, { single: 15000, clean: true }, 'Um drift de 15.000 e nenhum arranhão.'],
  ] },
  { name: 'Pressão', levels: [
    ['Relógio curto', 'ilha', 55, 23000, {}, 'Menos de um minuto. A primeira curva já tem de contar.'],
    ['Sangue frio', 'orbita', 55, 23500, { clean: true, hold: 9 }, 'O vazio está logo ali. Sem pressa e sem bater.'],
    ['Fogo cruzado', 'inferno', 55, 24500, { drifts: [4, 4500] }, 'Quatro drifts de 4.500 em menos de um minuto.'],
    ['Atalho da praça', 'neon', 55, 25000, { angle: [38, 13] }, 'Entre pela praça e abra o ângulo.'],
    ['Vento nas cerejeiras', 'sakura', 55, 25500, { speed: [68, 13] }, 'Rápido e de lado, o caminho todo.'],
    ['Dois palcos', 'show', 55, 27500, { combo: 4 }, 'Combo cheio dando a volta nos dois.'],
    ['Quatorze segundos', 'ilha', 55, 28000, { hold: 14 }, 'Respire. É só manter.'],
    ['Gravidade zero', 'orbita', 55, 28500, { angle: [40, 14], clean: true }, 'Muito ângulo e zero erro.'],
    ['Erupção', 'inferno', 55, 29500, { single: 17000 }, 'Junte tudo num drift só.'],
    ['Encore', 'show', 50, 30000, { single: 18000, combo: 4 }, 'Cinquenta segundos para calar a arena.'],
  ] },
  { name: 'Lenda', levels: [
    ['Quarenta segundos', 'neon', 40, 21500, {}, 'Não dá tempo de aquecer. Largou, virou.'],
    ['Lâmina', 'sakura', 50, 29500, { clean: true, combo: 4 }, 'Combo cheio, muro longe.'],
    ['Velocidade de fuga', 'orbita', 50, 30500, { speed: [72, 15] }, 'Quinze segundos de lado acima de 72.'],
    ['Rio de lava', 'inferno', 50, 31500, { drifts: [3, 9000] }, 'Três drifts de 9.000. Não desperdice nenhum.'],
    ['Curto-circuito', 'neon', 50, 32000, { angle: [42, 17] }, 'Quase de costas, a cidade inteira.'],
    ['Mestre da ilha', 'ilha', 50, 33000, { hold: 18 }, 'Dezoito segundos no mesmo drift, em casa.'],
    ['Sem rede', 'orbita', 45, 31000, { clean: true, single: 20000 }, 'Um drift de 20.000 e nada de muro.'],
    ['Último portal', 'sakura', 45, 32000, { angle: [40, 18], combo: 4 }, 'Tudo o que você aprendeu, em 45 segundos.'],
    ['Olho do vulcão', 'inferno', 45, 33500, { speed: [70, 16], clean: true }, 'Rápido, limpo e quente.'],
    ['A Fênix', 'show', 60, 48000, { single: 30000, combo: 4, clean: true }, 'É aqui que nasce uma lenda. A casa está cheia por sua causa.'],
  ] },
];

const MILESTONE = 50, levels = [], chapters = [];
for (const c of CHAPTERS) {
  chapters.push({ name: c.name, from: levels.length + 1, to: levels.length + c.levels.length });
  for (const [name, arena, time, points, g, tip] of c.levels) {
    const n = levels.length + 1, bonus = n % MILESTONE === 0 ? 3 : n % 10 === 0 ? 1.8 : 1;
    const goals = { points };
    if (g.single) goals.single = g.single;
    if (g.combo) goals.combo = g.combo;
    if (g.drifts) goals.drifts = { n: g.drifts[0], min: g.drifts[1] };
    if (g.hold) goals.hold = g.hold;
    if (g.angle) goals.angle = { deg: g.angle[0], secs: g.angle[1] };
    if (g.speed) goals.speed = { kmh: g.speed[0], secs: g.speed[1] };
    if (g.clean) goals.clean = true;
    levels.push({ n, name, arena, time, goals, reward: Math.round((100 + 15 * n + 0.7 * n * n) * bonus / 10) * 10, tip });
  }
}
const text = JSON.stringify({ version: 1, milestone: MILESTONE, chapters, skins: SKINS, levels }, null, 1) + '\n';
for (const file of ['src/drift/trail.json', 'server/src/main/resources/drift-trail.json']) writeFileSync(new URL('../' + file, import.meta.url), text);
console.log(levels.length, 'níveis,', levels.reduce((s, l) => s + l.reward, 0), 'moedas');
