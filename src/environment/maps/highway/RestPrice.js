/** Preço da gasolina no totem do posto (o servidor define o preço; as outras linhas são só decoração). */
export function drawPrice(texture, price) {
  const g = texture.image.getContext('2d');
  g.fillStyle = '#10151b', g.fillRect(14, 246, 228, 104);
  g.fillStyle = '#fff', g.font = 'bold 28px system-ui,sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
  g.fillText('GASOLINA', 128, 272);
  g.fillStyle = '#ffd84a', g.font = 'bold 54px monospace', g.fillText(Number(price).toFixed(2).replace('.', ','), 128, 318);
  texture.needsUpdate = true;
}
