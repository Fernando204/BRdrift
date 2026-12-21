# Relevo de Salto de Pirapora — etapa 0: dados do relevo

O heightmap do relevo real está gerado e passou em todas as verificações da etapa 0. (Na etapa 2 o gerador ganhou um leito de ruas mais coerente: os números de muros, conflitos de talude e tamanho do arquivo estão atualizados em [03-etapa-2-malha-e-ruas.md](03-etapa-2-malha-e-ruas.md).) O jogo **ainda não carrega** estes arquivos: isso é a etapa 1. Planejamento completo: documento "BR-Drift — Topografia de Salto de Pirapora: pesquisa e plano de implementação".

| Arquivo | Conteúdo | Tamanho |
|---|---|---|
| `assets/maps/salto_de_pirapora/salto_de_pirapora.terrain.bin` | Grade fina (4 m, ±3300 m, 1651²) e grade grossa (32 m, ±4224 m, 265²). Int16 em cm, diferença ao vizinho da linha, zlib | 1,83 MB |
| `assets/maps/salto_de_pirapora/salto_de_pirapora.terrain.json` | Metadados, cota de cada um dos 14.817 lotes, muros, resultado das verificações | 0,29 MB |
| `*.terrain.bin.js`, `*.terrain.json.js` | Cópias para abrir o jogo via `file://` (`tools/embed_assets.py`) | 2,4 MB e 0,3 MB |
| `tools/gerar_terreno.py` | O gerador (só numpy e scipy, já instalados; leitores próprios de GeoTIFF e HGT) | — |

## Como gerar de novo

```powershell
python tools/gerar_terreno.py --baixar
```

```powershell
python tools/embed_assets.py
```

- `--baixar` só baixa o que falta em `data/dem/`, pasta que fica fora do git (`.gitignore`).
- `--sem-imagens` pula as imagens.
- O resultado é sempre o mesmo, e a geração leva ~15 s.

## Fontes

| Fonte | Arquivo | Tamanho | Origem |
|---|---|---|---|
| Copernicus DEM GLO-30 (2011–2015, 1") | `Copernicus_DSM_COG_10_S24_00_W048_00_DEM.tif` | 42,7 MB | bucket público `copernicus-dem-30m` (AWS) |
| SRTM 1" (fev/2000) | `S24W048.hgt.gz` | 11,2 MB | terrain tiles públicos `elevation-tiles-prod/skadi` (AWS) |

O tile SRTM é o mesmo SRTM usado na pesquisa: contra as 4.489 amostras da API OpenTopoData, a diferença foi 0,0 ± 0,3 m. As licenças de distribuição devem ser conferidas antes de publicar o jogo, com atribuição a Copernicus/ESA e a NASA/USGS.

## Como o relevo foi montado

1. **Fusão.**
   - Onde os dois modelos concordam (|dif| ≤ 15 m, 96,3% da área), vale a média deles.
   - Onde divergem, vale a **menor** cota. O Copernicus fica 15–20 m mais alto sobre manchas de bordas retas (2,7% da área): plantios de eucalipto feitos depois de 2000, cuja copa o radar mede. Ele fica mais baixo (1,0%) onde a cava se aprofundou. Nos dois casos, a superfície mais baixa é a mais perto do chão de hoje.
   - A diferença média entre os modelos é Copernicus − SRTM = −1,26 m, desvio-padrão 5,87 m.
2. **Limpeza do modelo de superfície.** Abertura morfológica de 3×3 px (~90 m): tira telhados e copas isoladas, no máximo 8 m (média de 0,38 m, p95 de 2,1 m). Depois, uma suavização gaussiana de ~30 m.
3. **Grade do jogo.** Amostragem bicúbica com a **mesma projeção** de `tools/gerar_cidade.py`.
4. **Ruas (245 km).**
   - Perfil longitudinal suavizado: σ = 20 m nas vias principais, 10 m nas locais, 8 m em serviço e terra.
   - Rampa máxima: 12% nas principais, 16% nas locais, 20% em serviço e terra.
   - Cota única por cruzamento, com a relaxação descrita abaixo.
   - Platô plano (rampa ≤ 3%) em volta de cada cruzamento: meia largura + 6 m, ou só o núcleo quando os cruzamentos são colados.
   - Seção transversal plana.
   - Relaxação: as cotas dos nós se aproximam até caberem na rampa máxima da via que os liga.
5. **Gravação na grade.**
   - Leito + calçada na cota do perfil.
   - Taludes até o terreno natural: corte 1:1,5, aterro 1:2, alcance de 40 m.
   - Lotes num platô na cota da calçada em frente, calculada como em `BuildingKit.buildLots`.
6. **Datum.** y = altitude − 625,91 m: o Calçadão fica em y = 0. Na grade, y vai de −110,5 m (fundo da cava) a +95,1 m (canto sudeste, fora do círculo).

## Verificações (critérios da seção 14, geografia)

| Critério | Resultado | Valor |
|---|---|---|
| 17 pontos de referência a ±7 m do SRTM (cava excluída) | OK | pior: −6,5 m (topo oeste; o Copernicus dá 10–12 m a menos ali) |
| Calçadão y = 0 ± 0,5; topo oeste +69 ± 7; saída norte −54 ± 7 | OK | 0,0 / +63,4 / −52,1 m |
| Drenagem: Ourives e vale leste saem para o norte | OK | os dois chegam à borda norte em (−644, −3300) |
| Sem poças novas acima de 0,5 m sobre ruas | OK | 0 novas; 469 células de rua em depressões que já existem (Lago dos Ourives, cava, açude, várzea rasa) |
| Rampa máxima por tipo de via (a cada 4 m) | OK | 0 trechos acima do limite |
| Rampa média das vias da seção 4 a ±1,5 ponto percentual | OK | maior diferença: 1,4 (Rodovia João Guimarães, 3,7% contra 5,1%) |
| Cruzamentos: rampa ≤ 3% e diferença ≤ 2 cm entre os perfis | OK | 1.216 cruzamentos; 3,0% e 0,0 cm |
| Decodificação em JavaScript (como a etapa 1 vai ler) | OK | diferença ≤ 5,5 cm, que é o arredondamento do relatório; Calçadão = 0,000 |
| `npm test` | OK | 262 testes, 0 falhas |

As rampas médias medidas aqui ficam 0,3 a 1,4 ponto abaixo das da pesquisa nas mesmas vias. A diferença vem da limpeza e da suavização do modelo, e o condicionamento quase não muda o natural:

| Via | Pesquisa (SRTM bruto) | Terreno limpo | Condicionada | Rampa máx. em 90 m |
|---|---|---|---|---|
| Estrada Municipal SLR-403 | 3,9% | 3,3% | 3,3% | 8,7% |
| Rodovia João Leme dos Santos | 4,4% | 3,8% | 3,6% | 9,0% |
| Estrada Vicinal Mário Leite de Oliveira | 4,6% | 3,5% | 3,4% | 9,4% |
| Estrada Vicinal Roberto Ferraz de Souza | 4,7% | 3,8% | 3,8% | 10,0% |
| Rodovia João Guimarães | 5,1% | 3,9% | 3,7% | 9,4% |
| Avenida Pedro Pires de Mello | 3,7% | 3,5% | 3,4% | 11,4% |
| Avenida Lydia David Haddad | 6,3% | 6,0% | 5,8% | 12,0% |
| Rua Vicente Marcello dos Santos | 5,1% | 4,5% | 4,5% | 10,9% |
| Rua Capitão Jesuíno Cerqueira César | 5,4% | 5,3% | 5,2% | 8,8% |
| Rua Francisco de Barros Leite | 2,4% | 2,1% | 2,1% | 5,4% |

## Conferência com imagem de satélite (Google Maps, imagens Airbus/Maxar de 2026)

- **Rio Pirapora confirmado.** O mapa rotula o rio passando ao sul das cavas e subindo para o norte num vale de mata em x ≈ 1260, z ≈ −600. É o "vale leste" deduzido do relevo. O Córrego dos Ourives aparece rotulado ao norte do Centro.
- **A cava é seca e ativa**, com bancadas, ao sul da Rod. João Guimarães. Há outras cavas grandes a nordeste, perto da borda do mapa. Os modelos mostram o fundo deslocado entre 2000 e 2015, e a regra da menor cota junta os dois: o fundo fica a ~540 m (y ≈ −86 m).
- **Plantios de eucalipto** (manchas retas de mata escura) coincidem com as manchas em que o Copernicus fica mais alto. Isso confirma a regra da fusão.

![Relevo condicionado](relevo_condicionado.jpg)

![Cortes e aterros](cortes_aterros.jpg)

![Diferença entre as fontes](fontes_diferenca.jpg)

## O que mudou em relação ao planejamento

- **Base do relevo.** O plano previa o SRTM como base e o Copernicus como conferência. Ficou a fusão dos dois (regra acima), que corrige os plantios do Copernicus e mantém a cava atual.
- **`tools/gerar_cidade.py` e o JSON do mapa não foram mexidos.** A cota de cada lote está no `.terrain.json`, na mesma ordem de `lotes`, com uma soma de conferência (`mapa.soma_lotes`) para detectar se o mapa for gerado de novo sem o terreno.
- **O Calçadão** (polígono de `pracas`) é estreito demais para a grade de 4 m: segue as ruas vizinhas. O tratamento dele fica para a etapa 4.
- **Poça "artificial"** passou a ser definida como depressão de mais de 0,5 m onde o terreno natural não tinha nenhuma (menos de 0,25 m). A várzea do Pirapora já é cheia de depressões rasas naturais.

## Pendências (para as próximas etapas)

- **Muros dos lotes (etapa 4).** Com cada lote num platô único na cota da calçada, o desnível aparece nas divisas:
  - 6.815 registros em 6.178 lotes. Cada divisa entre dois lotes conta dos dois lados, então são ~3.400 muros.
  - Por altura: 2.676 até 2 m, 2.765 de 2 a 3 m, 1.259 de 3 a 5 m e 115 acima de 5 m (máximo 9,7 m, nos fundos de lotes entre ruas paralelas em encosta).
  - A etapa 4 deve dividir esses lotes em dois níveis (casa na rua, quintal em outro nível), como previsto no plano.
- **Conflitos de talude (etapa 4).** 224 células onde duas vias próximas pedem taludes incompatíveis: viram muro.
- **Platôs dos extras e morro sobre os túneis (etapa 5).** Boate, oficina, residência, garagens, concessionária, edifício-garagem, postos, restaurantes, centros de carga e largadas.
- **Carta IBGE 1:50.000** (folha SF-23-Y-C-IV-2) não foi consultada. Baixá-la é outro download e precisa de autorização.

## Formato (para o carregador da etapa 1)

- `zlib` sobre int16 little-endian. Primeiro vem a grade fina inteira (1651 × 1651), depois a grossa (265 × 265).
- Linha = z, do norte (−meia) para o sul (+meia); coluna = x, do oeste para o leste.
- Cada linha guarda o primeiro valor e depois as diferenças ao vizinho: soma acumulada por linha.
- Altitude = `base` + valor × `escala`; y do jogo = altitude − `datum` (base 515 m, escala 0,01, datum 625,91 m).
- No navegador, abre com `new DecompressionStream('deflate')`, que é o formato zlib.
