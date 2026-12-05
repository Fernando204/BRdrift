import { Game } from './core/Game.js';
import { Character } from './characters/Character.js';
import { Appearance } from './characters/Appearance.js';
import { characterManager } from './characters/CharacterManager.js';
import { appBridge } from './platform/AppBridge.js';

/** Ponto de entrada: cria o jogo e começa a carregar o mapa e o carro. */
const game = new Game();
game.load();

// app Android: o botão Voltar pergunta ao jogo se havia algo para fechar (BRDriftGame.back())
if (appBridge.inApp) window.BRDriftGame = { back: () => game.appBack() };

// inspeção pelo console só quando pedida na URL (?bench=... ou ?debug)
const params = new URLSearchParams(location.search);
if (params.has('bench') || params.has('debug')) {
  window.__game = game;
  // teste de carga: __crowd(20) põe 20 NPCs andando em volta da câmera
  window.__crowd = n => {
    const list = [];
    for (let i = 0; i < n; i++) {
      const c = new Character(Appearance.random());
      const a = (i / n) * Math.PI * 2, r = 6 + (i % 5) * 4, f = game.focus;
      c.standIn(game.scene, f.x + Math.cos(a) * r, f.z + Math.sin(a) * r, a);
      list.push({ c, a, r, speed: i % 3 === 0 ? 0 : 1.3 + (i % 4) * 0.4 });
    }
    window.__crowdList = list;
    return list.length;
  };
  window.__crowdStep = dt => {
    const f = game.focus;
    for (const p of window.__crowdList || []) {
      p.a += (p.speed / p.r) * dt;
      p.c.moveTo(f.x + Math.cos(p.a) * p.r, f.z + Math.sin(p.a) * p.r, p.a + Math.PI / 2 * Math.sign(p.speed || 1), p.speed);
    }
  };
  window.__characters = characterManager;
}
