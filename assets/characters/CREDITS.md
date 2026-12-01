# Personagens 3D — origem, licença e créditos

Todos os modelos e animações desta pasta são **CC0 1.0 (domínio público)**: podem ser usados em projetos
pessoais, educacionais e comerciais, modificados e redistribuídos, sem exigir atribuição. Mesmo assim, o
crédito fica registrado aqui.

| Arquivo | Origem | Autor | Licença |
|---|---|---|---|
| `base/male.glb`, `base/female.glb` | [Universal Base Characters — Standard (grátis)](https://quaternius.itch.io/universal-base-characters) · [página](https://quaternius.com/packs/universalbasecharacters.html) | Quaternius | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| cabelos, olhos e sobrancelhas (dentro dos mesmos `.glb`) | mesmo pacote (pasta *Hairstyles → Rigged to Head Bone*) | Quaternius | CC0 1.0 |
| `animations/humanoid.glb` | [Universal Animation Library — Standard (grátis)](https://quaternius.itch.io/universal-animation-library) · [página](https://quaternius.com/packs/universalanimationlibrary.html) | Quaternius | CC0 1.0 |

Os pacotes originais (só os arquivos usados) ficam em `blender/import/characters/`, com os arquivos de
licença que vieram neles. Os `.glb` desta pasta são gerados por `tools/build_characters.mjs`
(`npm run characters`), que:

- veste os corpos-base (que vêm só de roupa íntima) com camiseta, calça/bermuda e tênis gerados a partir
  da própria malha (regiões pelo esqueleto, tecido levemente acima da pele), com cores escolhidas no jogo;
- re-encaixa os cabelos no esqueleto de cada corpo e cria um LOD com ~30% dos triângulos;
- reduz as texturas (pele 1024 px, cabelo 512 px, JPEG) e remove atributos não usados;
- separa só os 16 clipes usados pelo jogo, sem trilhas de escala e de translação (exceto a pelve), e mede a
  velocidade de cada clipe de locomoção na versão com *root motion* do mesmo pacote.

## Modelo do jogador

| Arquivo | Origem | Licença |
|---|---|---|
| `player/dj.glb` | "The DJ", gerado no **Ara 3D Gen** (character generator) e fornecido pelo dono do projeto (original em `blender/import/player/The_DJ.glb`) | definida pelos termos do Ara 3D Gen para quem gerou o modelo — confira antes de publicar o jogo |

`tools/build_player_model.mjs` (`npm run player`) reduz o arquivo de 11,1 MB para 2,4 MB: mantém só os morph
targets de piscar (de 34), remove dentes e língua, compacta as malhas, simplifica a corrente, cria um LOD
(~25%) e reduz as texturas. As animações do jogo são passadas para o esqueleto dele (padrão Mixamo) ao
carregar, em `src/characters/Retarget.js`. Ele é o modelo de **todos os jogadores** (você e os outros online);
os NPCs continuam com os corpos da Quaternius.

## Por que esses pacotes

Comparação feita em dezembro de 2026, procurando humanoides gratuitos, com esqueleto e animações
reutilizáveis, em glTF, de licença que permita uso em jogo:

| Opção | Resultado |
|---|---|
| **Quaternius UBC + UAL** (escolhida) | CC0, glTF, corpos com proporções humanas (1,77–1,81 m), ~12,5 mil triângulos, **o mesmo esqueleto de 65 ossos nos corpos e nas animações** (sem retargeting), e a biblioteca já tem `Driving_Loop`, `Sitting_Enter`/`Sitting_Exit`, caminhada, trote, corrida e pulo. |
| Mixamo (Adobe) | Bom acervo, mas exige conta da Adobe para baixar e a licença não permite redistribuir os arquivos soltos; FBX, precisaria converter. |
| Ready Player Me | Encerrado em 31/01/2026 (comprado pela Netflix); a API e o criador de avatares não funcionam mais. |
| Kenney (Animated Characters, Blocky Characters) | CC0, mas estilizados/blocados — o oposto do que se queria (sair do visual de caixas) — e com poucas animações. |
| Sketchfab | Muitos modelos CC-BY, mas cada um com esqueleto e animações próprios (sem biblioteca compartilhada), download exige conta, e a qualidade/licença varia caso a caso. |
| Quaternius *Modular Character Outfits — Fantasy* | Mesmo esqueleto, mas roupas medievais (ranger, camponês): não combinam com um jogo de carros. |
