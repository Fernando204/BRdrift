# Trailers das pistas

Um trailer geral (todas as pistas e todos os veículos) e um de cada pista, com a música dela. As cenas são do próprio jogo, com o carro
conduzido por script no traçado (não é um jogador ao volante); fumaça, marcas de pneu, luzes e público são os do jogo.

`<wav>`, `<quadros>` e `<artes>` são pastas temporárias, fora do repositório (os quadros passam de 3 GB).

1. `python tools/musicas/gerar.py <wav>`: músicas em WAV e `marcas.json` (compasso em que cada uma abre).
2. `python trailer/pistas/tempos.py <wav> <artes>`: cortes na batida.
3. `python trailer/pistas/artes.py <wav> <artes>`: legendas e a trilha de cada trailer.
4. `node trailer/pistas/gravar.mjs <endereço> final <pista ...>`: grava os quadros. Precisa do `playwright-core` (variável `PLAYWRIGHT` com o caminho do
   módulo) e de um servidor que sirva o jogo e grave o que chega em `POST /__f?p=<arquivo>`. `previa` no lugar de `final` tira 3 quadros
   pequenos por cena. No máximo dois Chromes ao mesmo tempo.
5. `blender -b --factory-startup -P trailer/pistas/montar.py -- <quadros> <artes> trailer <trailer ...>`: monta e renderiza (`geral`, `pista_neon`...).
6. `blender -b --factory-startup -P trailer/pistas/conferir.py -- <pasta> <mp4 ...>`: duração, som e uma folha de quadros.

Carros, kits e câmeras: `cenas.mjs`. Nomes, textos e ordem do trailer geral: `roteiro.json`.
