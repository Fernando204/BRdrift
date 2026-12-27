# Amizades, convites e competições entre amigos: como ficou

## Onde está cada coisa

| Parte | Arquivos |
|---|---|
| ID, amizades, histórico | `server/.../social/` (coleções `friendships` e `competitions`; o ID fica em `users`) |
| Presença, convites, disputas | `server/.../mp/SocialHub`, `PartyHub`, `Party`, `OnlinePlayers`, `DriftJudge` |
| Lado do jogo | `src/social/` (`SocialSystem`, `PartyMatch`, `RaceBarriers`, `Circuits`) |
| Telas | `src/ui/social/`, `src/styles/social.css` |
| Percursos e barreiras | `tools/gerar_circuitos.mjs` → `src/social/circuits.data.js` e `server/src/main/resources/circuits.json` |

## Regras que o servidor garante

- Só amigos convidam; quem está bloqueado não acha, não adiciona e não convida o outro.
- Só o anfitrião muda regras, remove, inicia e encerra. A sala da disputa não aparece na lista e só entra quem está nela.
- Corrida: checkpoints em ordem, medidos pelos estados do carro, e tempo mínimo por carro; tempo impossível aparece como "Tempo inválido".
- Drift: pontos recalculados pelo servidor. O número no meio da tela é o do jogo e pode diferir um pouco; vale o do quadro da direita.
- Queda ou recarregar a página no meio da disputa: a vaga espera e a volta é no último checkpoint. Sair pelo menu é abandono.

## Limitações

- Disputas em andamento e convites ficam na memória do servidor: se ele reiniciar, terminam. Amizades, pedidos, IDs e resultados ficam no banco.
- Presença e disputas supõem uma única instância do servidor, como as salas do jogo.
- Bloquear impede contato, mas os dois ainda se veem se entrarem na mesma sala pública.
- Disputas entre amigos não pagam prêmio de corrida nem gravam recorde de rua.

## Mudar uma pista

Edite a pista em `tools/gerar_circuitos.mjs`, rode `node tools/gerar_circuitos.mjs` e confira com `node --test test/Circuits.test.js`.
