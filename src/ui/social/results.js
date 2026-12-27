import { trackName } from '../../social/names.js';
import { carLabel, esc, lap, n, ord, pts } from './common.js';

const MODES = { corrida: 'Ordem de chegada', volta: 'Melhor volta', soma: 'Soma das rodadas', rodada: 'Melhor rodada', drift: 'Maior drift' };

/** Classificação final da última disputa (party.results, como o servidor mandou). */
export function resultTable(p, me) {
  const { rows, mode, track } = p.results, drift = p.kind === 'drift';
  const best = rows.find(r => r.place === 1);
  return `<p class="muted small">${esc(trackName(track))} · ${MODES[mode] || ''}</p><ol class="cp-class dp-class">` + rows.map(r => {
    const main = drift ? pts(r.score) : mode === 'volta' ? lap(r.bestLap) : r.ms !== undefined ? (r === best || best?.ms === undefined ? lap(r.ms) : `+${((r.ms - best.ms) / 1000).toFixed(3)}`) : 'não terminou';
    const extra = drift ? `${r.rounds?.length > 1 ? r.rounds.map(n).join(' · ') + ' · ' : ''}maior drift ${n(r.best)}` : r.bestLap ? `melhor volta ${lap(r.bestLap)}` : '';
    return `<li class="${r.user === me ? 'eu' : ''}"><b>${ord(r.place)}</b><span>${esc(r.name)}<small>${esc(carLabel(r.carId))}${extra ? ' · ' + extra : ''}${r.out ? ` · ${esc(r.out)}` : ''}</small></span><i>${main}</i></li>`;
  }).join('') + '</ol>';
}

/** Cartão do fim da disputa: a minha colocação, a classificação e o que fazer agora. */
export function resultCard(p, me, backLabel) {
  const mine = p.results.rows.find(r => r.user === me), winner = p.results.rows.find(r => r.place === 1), drift = p.kind === 'drift';
  const title = !mine ? 'Classificação' : mine.place === 1 ? 'Vitória' : mine.place ? `${ord(mine.place)} lugar` : 'Não terminou';
  const value = !mine ? '' : drift ? pts(mine.score) : p.results.mode === 'volta' ? lap(mine.bestLap) : lap(mine.ms);
  return `<div class="caixa-head"><span></span><button class="fechar" type="button" data-fechar aria-label="Fechar">✕</button></div><div class="cp-podium ${mine?.place && mine.place <= 3 ? 'p' + mine.place : ''}"><b>${title}</b><span>${value === '–' ? '' : value}</span></div>` +
    `${winner && winner.user !== me ? `<p>Venceu <b>${esc(winner.name)}</b>.</p>` : ''}${resultTable(p, me)}` +
    `<div class="garagem-foot"><span></span><button class="btn" type="button" data-fim="voltar">${esc(backLabel)}</button><button class="btn-primary" type="button" data-fim="outra">Outra disputa</button></div>`;
}
