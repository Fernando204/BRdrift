import { CPU_CANVAS } from '../../textures.js';
import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { ARENAS } from './arenas.config.js';

/** Painel "Drift Tour" na praça da Ilha do Drift: dali, a pé ou de dentro do carro, abre a lista das pistas (Guru, aba Pistas). */
export const TERMINAL = Object.freeze({ u: -21, v: 278.6, hw: 5.2, hd: 0.5, range: 15, arrival: { u: -30, v: 269.4 } });

/** Desenha o painel no complexo da ilha: estrutura no buffer dos postes (cx.steel...) e a tela numa malha só. */
export function buildTerminal(cx, solid) {
  const T = TERMINAL, B = solid.at(T.u, T.v);
  B.box(0, 0.04, 0, T.hw * 2, 0.5, 1, '#2a2d35').box(0, 0.54, 0.12, T.hw * 2 - 0.2, 4.9, 0.3, '#15171d').box(0, 5.4, 0.05, T.hw * 2, 0.3, 0.5, '#c9281c');
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', CPU_CANVAS), W = canvas.width = 1024, H = canvas.height = 480;
  g.fillStyle = '#0b0d13', g.fillRect(0, 0, W, H), g.fillStyle = '#ff4d3a', g.fillRect(0, 0, W, 8);
  g.fillStyle = '#fff', g.font = 'italic 900 74px "Arial Black", Arial, sans-serif', g.fillText('DRIFT TOUR', 34, 88);
  g.fillStyle = '#ffc24a', g.font = '700 30px "Segoe UI", sans-serif', g.textAlign = 'right', g.fillText('5 arenas · pare aqui e escolha', W - 34, 80), g.textAlign = 'left';
  Object.values(ARENAS).forEach((a, i) => {
    const x = 24 + i * 197, w = 186, grad = g.createLinearGradient(x, 120, x + w, 450);
    grad.addColorStop(0, a.color), grad.addColorStop(1, '#0b0d13'), g.fillStyle = grad, g.fillRect(x, 120, w, 330);
    g.save(), g.translate(x + w / 2, 262), g.scale(0.62, 0.62), g.beginPath(), a.line.forEach(([p, q], k) => (k ? g.lineTo(p, q) : g.moveTo(p, q))), g.closePath(), g.strokeStyle = '#fff', g.lineWidth = 13, g.lineJoin = 'round', g.stroke(), g.restore();
    g.fillStyle = '#fff', g.font = '800 23px "Segoe UI", sans-serif', a.name.split(/ (?=\S+$)/).forEach((t, k) => g.fillText(t, x + 12, 402 + k * 28, w - 20));
  });
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace, map.anisotropy = 8;
  const screen = new Mesh(new PlaneGeometry(T.hw * 2 - 0.6, 4.6), new MeshBasicMaterial({ map, color: 0xd8d8d8 }));
  screen.position.set(T.u, 2.98, T.v - 0.06), screen.rotation.y = Math.PI;
  cx.add(screen, 'mid');
}
