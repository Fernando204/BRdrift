# Chevette SL e Saveiro — jogo de carro 3D

Jogo de drift online em Three.js com dois carros modelados no Blender (Chevrolet Chevette SL e VW Saveiro G7 Robust), três mapas (um circuito, as ruas reais de Salto de Pirapora/SP com GPS e a Enseada do Sol, uma cidade de praia inventada, ligada a Salto por um túnel), personagem que entra e sai do carro, partida no motor, câmbio manual/automático e modos de condução normal (com TC/ESC) e drift.

Com o servidor (pasta `server/`, Java + Spring Boot) o jogo tem conta, moedas, concessionária, garagens, oficina, ranking e multiplayer. Sem ele, dá para jogar offline (nada é salvo).

## Como jogar

- **Online (completo):** suba o servidor (veja [Servidor](#servidor)) e acesse `http://localhost:8080`.
- **Offline:** abra `index.html` direto no navegador (funciona por `file://`) ou rode `python -m http.server 8765`. A tela de login oferece "Jogar offline" quando não há servidor.

### Progresso online

- **Conta:** nome de usuário (único, 3 a 20 caracteres), e-mail confirmado por link e senha (8 ou mais). Contas novas entram com o e-mail; as antigas, só com usuário e senha, continuam entrando como sempre e podem adicionar um e-mail na aba **Conta** (aí entram com os dois e podem recuperar a senha). A aba também tem troca de senha, sessões abertas (encerrar uma ou todas as outras) e histórico de acesso. O login fica num cookie de sessão que vence após 30 dias sem uso (no máximo 90). Sem envio de e-mails configurado (como agora), a conta nova pede só usuário e senha, entra na hora, e a recuperação de senha fica desativada. Produção, e-mail e variáveis: [docs/autenticacao/producao.md](docs/autenticacao/producao.md).
- **Primeiro carro:** no primeiro acesso você escolhe o Chevette ou a Saveiro de graça; ele fica na sua Garagem 1 de Salto de Pirapora. Os outros carros saem na concessionária (não há mais aba "Loja" no menu).
- **Concessionária (DRIFT BR MOTORS):** fica na Rua Belarmino Cerqueira César, em Salto de Pirapora, perto da oficina (ícone vermelho com um carrinho no minimapa e no mapa do GPS). Dois carros ficam expostos no pátio e quatro em plataformas giratórias no salão de vidro; a pé, diante do balcão, **FALAR COM O VENDEDOR** abre o painel de compra. A vitrine tem **6 carros de modelo e cor sorteados, iguais para todos os jogadores** (o servidor sorteia pela semente do catálogo e pelo número do dia) e **muda a cada dia do jogo** (o ciclo de dia e noite de 20 minutos), às 6h da manhã; o painel mostra quanto falta. **Raridade:** cada modelo tem um peso (`catalog.json`, `dealer.rarities`): comuns (Gol, Chevette e Saveiro) aparecem muito mais, incomuns (Astra, Civic, Escort XR3 e Golf) menos, e os **raros (os dois Mustangs, o Porsche e o Civic Type R)** só de vez em quando (cerca de 7% de cada vaga). No máximo dois carros do mesmo modelo por dia, e o preço do dia varia ±8% em torno do preço do catálogo. **Tunados:** cada vaga tem 10% de chance de vir com um carro preparado: sempre com rodas esportivas e rebaixado e, às vezes, body-kit, turbo, kit de nitro com o cilindro cheio e neon; o preço inclui 75% do valor das peças. Cada jogador compra cada carro da vitrine uma vez por dia, e ao comprar escolhe para qual das suas garagens ele vai (precisa de vaga). Sem conta (offline) a vitrine é só de enfeite.
- **Garagens:** 3 em Salto de Pirapora (Rua Benedito de Barros, Rodovia João Guimarães e Rua Olegário Guilherme da Rocha) e 3 na Enseada do Sol (Avenida Beira-Mar, Rua da Areia Branca e Rua das Algas), com ícone verde no mapa. Cada uma é um **galpão** com portão de enrolar para os carros e porta de pedestre, e guarda **4 carros**. Você começa com duas (a Garagem 1 de cada cidade); as outras custam **5.000 moedas** cada (placa À VENDA no pátio: o botão abre a compra). Com as 6, são até **24 carros**, e dá para ter vários do mesmo modelo (cada carro tem o seu id, a sua pintura, peças, tanque e hodômetro). Chegando perto, o botão do pátio leva para **dentro do galpão**, um cenário próprio onde ficam os carros daquela garagem estacionados lado a lado, cada um na sua vaga (vaga numerada no piso, guardada no servidor): **a pé**, junto à fachada, **ENTRAR NA GARAGEM N**; **de carro**, devagar diante do portão, **ENTRAR COM O CARRO**, que **guarda o carro** nesta garagem (você desce ao lado dele, na vaga). Se a garagem estiver cheia, de carro aparece **GARAGEM N CHEIA**: só dá para entrar a pé. Lá dentro, em primeira pessoa: chegue na porta do motorista de qualquer carro e **ENTRAR**; ao volante, **DAR PARTIDA** (tecla de partida, ou RT / direcional ← no controle) sai pelo portão com esse carro, de motor ligado (ou **SAIR DO CARRO**). Pela porta de pedestre, **SAIR A PÉ** volta ao pátio sem carro nenhum: se você tinha entrado com o carro, ele fica guardado (some da rua, os outros jogadores também não o veem, e continua guardado se você sair da sala) até você voltar a uma garagem e sair dirigindo. **O carro em uso conta como se estivesse na última garagem em que foi guardado** (a vaga dele fica reservada): se você estacionar na rua e entrar a pé em outra garagem para pegar outro carro, o que ficou na rua volta a contar na garagem dele. Contas de antes das garagens são convertidas sozinhas no primeiro acesso: ganham as duas garagens iniciais e, se tinham carros demais, as próximas de graça (ninguém perde carro).
- **Transporte de carros:** leva carros de uma garagem para outra sem dirigir até lá. **TRANSPORTAR CARROS** aparece dentro de qualquer garagem sua, diante do quadro azul entre o portão e a porta, e também no pátio dela. No painel, escolha a garagem de destino e marque um ou mais carros, de qualquer garagem: eles chegam na hora. Custa por carro **150 moedas na mesma cidade** e **400 para outra cidade** (`garages.transport` em `catalog.json`). O destino precisa ter vaga para todos, senão nenhum vai. O carro em uso só pode ser transportado se estiver guardado. Só no modo com conta.
- **Corridas de rua:** 6 percursos, 3 em cada cidade: em Salto, o **Circuito do Centro** (3 voltas de 1,4 km pela Vicente Ferreira, Belarmino e Francisco de Barros Leite), a **Arrancada da Rodovia** (2,3 km da Rodovia João Guimarães até o centro) e o **Anel Viário** (1 volta de 4,4 km pela Rodovia João Leme dos Santos e a Avenida Vicente Leme dos Santos); na Enseada, a **Avenida Beira-Mar** (2,3 km pela orla), o **Circuito das Palmeiras** (2 voltas de 1,7 km) e a **Subida da Serra** (1,4 km da praia ao alto da serra). Cada largada tem um pórtico sobre a rua (faixa LARGADA com o nome), a linha quadriculada e as 6 vagas do grid pintadas no asfalto, e bandeira quadriculada no minimapa e no mapa do GPS. A barra de luz do pórtico diz o estado: âmbar (livre), verde piscando (corrida aberta esperando pilotos) e vermelho (correndo). De carro, devagar perto da linha, **CORRIDA: NOME** abre o painel com o tipo, a distância, os prêmios, os recordes e o seu melhor tempo. **Online:** **Correr** abre a corrida para a sala: quem estiver no mesmo mapa recebe o aviso e tem 25 s para chegar à largada (**ENTRAR NA CORRIDA**); quem abriu pode **LARGAR AGORA**. Na largada, todos vão para a sua vaga do grid (sorteada), os **pilotos NPC completam os 6 carros**, e o semáforo conta 3, 2, 1, VAI (o carro fica preso até lá). Durante a corrida: portais de luz no próximo checkpoint e no seguinte (VOLTA e CHEGADA quadriculados), faixa laranja com setas no asfalto mostrando o percurso, e no canto a posição (1º a 6º), o tempo, a volta, o checkpoint e a lista dos pilotos; no minimapa, o percurso, o próximo checkpoint e os NPCs. Na chegada, o painel mostra a colocação, o tempo, o prêmio, o recorde e a classificação, que se completa enquanto os outros chegam. **Prêmios** do 1º, 2º e 3º lugares (cerca de 850 moedas por km + 400 para o 1º: 4.000 no Circuito do Centro; o 2º leva metade e o 3º, um quarto). Parado, dá para **ABANDONAR CORRIDA**. **Treino solo e offline:** a corrida é local (você e 5 NPCs, larga na hora), vale só o tempo (o melhor fica guardado no navegador) e não paga moedas.
- **Vertical Park (edifício-garagem com circuito de drift):** na Avenida Vicente Leme dos Santos, em Salto de Pirapora (ícone azul "P" no minimapa; a corrida Anel Viário passa na frente). É parte do mundo aberto (não é tela separada): entra-se de carro ou a pé pelo portão do térreo e dá para rodar por todos os andares. São **7 níveis** (térreo, 5 pisos e a cobertura, 4,2 m de piso a piso), em concreto aparente, com pilares, vigas, lajes, muretas com corrimão, aletas na fachada, vagas pintadas, setas e o nome de cada andar no piso, placas de andar e de direção, luminárias de LED no teto, faixas de neon de cor diferente em cada andar, grafites e pichações nas paredes, marcas de pneu nas curvas, carros estacionados, o letreiro **VERTICAL PARK** em neon na frente e, na cobertura, postes de luz e um **mirante** com bancos para assistir. A circulação é o circuito: no meio do prédio, **rampas retas em tesoura** de 48 m (até 10%, com concordância suave nas pontas) sobem do térreo à cobertura, alternando de lado, com uma **curva de 180°** em cada andar; na ponta leste, a **espiral** (torre com 6 voltas, uma por andar, pista de 8 m e 6% de inclinação) desce da cobertura ao térreo e liga com todos os andares. Cada andar tem ainda um anel de circulação em volta das rampas. **Provas** (largada nos pórticos dentro do prédio, mesmas regras das corridas de rua, online e no treino): **Circuito Vertical** (3 voltas de 950 m: sobe todas as rampas e desce a espiral), **Time Attack Vertical** (1 volta sem NPCs, largando no meio da rampa do 2º piso; ouro, prata e bronze pelo tempo, em múltiplos do tempo de referência do seu carro), **Subida Vertical** (do térreo à cobertura, contra NPCs), **Descida da Espiral** (da cobertura ao térreo, contra NPCs) e **Desafio de Drift: Espiral** (sem NPCs: valem os pontos de drift da descida; 4.000 bronze, 9.000 prata, 15.000 ouro). No time attack e no drift o prêmio é pela medalha. No térreo, um **placar** mostra o recorde de cada prova do prédio (online, do servidor; offline, os seus).
- **Andares na física:** o chão de cada ponto é escolhido pela altura de quem pergunta (`map.surfaceHeight(x, z, y)`): o andar mais alto até 1 m acima dela. Assim o carro (física, suspensão, marcas de pneu e fumaça), o personagem a pé, os outros jogadores e os NPCs ficam no andar certo mesmo com rampas e voltas da espiral umas sobre as outras; as paredes e muretas do prédio só batem em quem está no andar delas, e a câmera de fora não passa da laje de cima. Numa rampa lisa o carro sente só o peso (sobe mais devagar, desce embalando); a pancada de degrau fica para meio-fio e quinas.
- **Pilotos NPC:** usam os carros do jogo, com motorista, nome e cor sorteados; os modelos são parecidos com o carro mais rápido do grid. O servidor sorteia o **tempo de chegada** de cada um (de 4% a 24% acima do tempo de referência do carro mais rápido do grid, em `game.race`) e todos os clientes desenham o NPC pelo mesmo tempo (ritmo pela curvatura do percurso, com variações para eles se ultrapassarem), então todo mundo da sala vê o mesmo NPC no mesmo lugar, inclusive quem só está assistindo. Eles mudam de faixa para não encostar uns nos outros nem no seu carro, tiram o trânsito do caminho, e o seu carro bate neles como num carro pesado (eles não perdem tempo com a batida).
- **Corridas: quem manda é o servidor.** O servidor (`mp/RoomRace.java`) abre a corrida, sorteia o grid e os NPCs, marca a hora do VAI pelo relógio dele e mede cada jogador **pelos estados do carro que já recebe**: checkpoints em ordem (raio = meia largura da rua + 7 m), tempo de chegada, velocidade possível entre dois checkpoints (até 95 m/s em linha reta) e tempo mínimo para o carro (60% do tempo de referência do modelo, em `races.json`). Sair do carro por mais de 20 s, ficar 150 s sem passar um checkpoint, atravessar o túnel ou sair da sala é abandono. A colocação sai na hora da chegada (os NPCs têm tempo fixo); o prêmio e o recorde são gravados uma única vez por corrida (id do evento + bloqueio otimista do documento). Os percursos vêm de `tools/gerar_corridas.mjs`: a rota entre os pontos de passagem segue as ruas do mapa preferindo as avenidas, e o mesmo cálculo (linha suavizada, limite de velocidade nas curvas, aceleração de cada carro medida com a física do jogo) dá o tempo de referência que o servidor usa.
- **Classes dos carros nas corridas:** cada carro tem uma **nota** de 0 a 999, pelo tempo que faz num conjunto de percursos medido com a física do jogo, e a nota define a classe: **D** (até 239), **C** (240 a 399), **B** (400 a 569), **A** (570 a 689) e **S** (690 ou mais). De fábrica: Chevette, Escort XR3 e caminhão são D; Saveiro, Gol G5, Astra e Civic 1996 são C; Mustang 1965 e Golf GTI são B; Porsche, Mustang RTR e Civic Type R são A; a S é dos carros preparados. Motor trocado, turbo, peças, pneus, suspensão, nitro e propulsores mudam a nota (a oficina mostra antes e depois; a concessionária mostra a de cada oferta). Quem abre a corrida define a classe dela: carros de classe maior não entram, os de classe menor podem. Os NPCs usam carros da classe, e o ritmo deles acompanha o seu carro, puxado um pouco para o meio da classe: no topo dela você leva uma pequena vantagem. Com jogadores de carros diferentes, os NPCs se espalham do ritmo do mais rápido ao do mais lento. Time attack e drift não têm classe. O servidor não roda a física: usa a tabela `classes.json` (`race/CarClasses.java`), a mesma do jogo (`CarClass.js`), gerada por `tools/gerar_classes.mjs`; 90% das preparações ficam a até ~50 pontos da física. Rode o gerador depois de mudar física, motores, peças, carros ou percursos.
- **Movimento dos NPCs:** cada NPC passa a chegada no tempo que o servidor decidiu. A velocidade é contínua, a troca de faixa tem aceleração limitada (5 m/s²) e a trajetória é arredondada nas esquinas. Sem espaço para passar, ele segura atrás por até 1,6 s e recupera antes da chegada. O relógio dos NPCs anda com os quadros e converge aos poucos para a hora do servidor, que desconta o atraso da rede.
- **Moedas:** vêm do drift (nas salas online e no táxi; o treino solo não vale moedas), das corridas de táxi e das corridas de rua. O drift começa a contar quando o carro anda de lado a mais de ~22 km/h: ângulo de deriva acima de ~11° no modo drift (~15° no modo normal, que tem controle de estabilidade) por 0,3 s; depois de começar, continua enquanto passar de ~7° e a velocidade não cair demais. Curva comum e toque rápido de volante não pontuam. Os pontos sobem com velocidade × ângulo, e o combo (até ×4) cresce a cada 2 s de drift sem parar. Bater zera o drift. Ao terminar, cada ponto vale 0,02 moeda (5000 pts = 100 moedas). O servidor confere se a pontuação é possível antes de pagar.
- **Modo Táxi (multiplayer):** nas salas online (global ou privada), em qualquer cidade do jogo (Salto de Pirapora, Enseada do Sol, Jua, Tupi, Maraca, Pitanga, Monte Aurora e Itaverá; não na rodovia nem no circuito), o botão **🚕 Modo táxi** (ao lado do Modo drift) liga e desliga o serviço. Em serviço, os passageiros NPC que esperam nas calçadas, nos postos e na porta da boate aparecem com uma seta amarela (e como pontos amarelos no minimapa e no mapa do GPS) e o painel do canto mostra a oferta mais próxima: distância até o embarque, destino, viagem, tempo previsto, valor previsto e XP. **Aceitar** reserva o passageiro para você (só o primeiro aceite confirmado pelo servidor vale; os outros taxistas veem que ele foi reservado). O GPS leva ao embarque; pare ao lado dele e use **EMBARCAR PASSAGEIRO** (botão do painel ou ação contextual): ele senta no banco do passageiro, visível para toda a sala, e o GPS leva ao destino. Parando no destino ele desce e a corrida é paga. Com corrida em andamento o botão do serviço pede um segundo toque para cancelar. Os próprios jogadores também chamam táxi: marque o destino no mapa (**M**) e toque em **🚖 Chamar táxi**; o pedido chega aos taxistas em serviço, quem aceitar aparece para você com a distância e a chegada prevista, e você entra pelo banco do passageiro (**ENTRAR COMO PASSAGEIRO**, o mesmo de sempre). A tarifa é cobrada do passageiro (no máximo o que ele tem) e vai inteira para o taxista.
- **Carreira de taxista:** 5 níveis por XP acumulado: **Novato** (0), **Iniciante** (1.500), **Profissional** (5.000), **Especialista** (12.000) e **Elite** (25.000), com cor e estrelas próprias (painel, nome do taxista e resultado da corrida). A tarifa por km cresce com o nível: R$ 8, 10, 13, 16 e 20 (1 R$ = 5 moedas), cobrada pelo nível que o taxista tinha **ao aceitar** a corrida. O XP de uma corrida é 25 + 75 por km rodado (até 8 km) e ganha até +35% se terminar bem antes do tempo previsto da rota (previsto = rota prevista ÷ 11 m/s; o bônus é proporcional à distância e tem teto, então correr não compensa), ou perde 20% se levar mais que o dobro. Níveis, tarifas e regras de XP ficam em `game.taxi` no `application.yml`. A tela de resultado mostra distância, tempo, valor, XP, a barra até o próximo nível e o aviso de novo nível. XP, nível, corridas, distância, dinheiro e as últimas 20 corridas ficam salvos na conta (aba **Ranking** do menu).
- **Táxi: quem manda é o servidor.** O servidor (`mp/RoomTaxi.java`) cria os passageiros NPC a partir do catálogo de pontos (`taxi-spots.json`, gerado por `tools/gerar_pontos_taxi.mjs`: calçadas espalhadas pela cidade, postos e a boate de Salto; cada cidade tem o seu catálogo e os seus passageiros, que só aparecem para quem está nela), um de cada vez até 4 + 2 por jogador (máximo 14), iguais para todos (id, ponto e semente da aparência); guarda os pedidos, reserva as corridas e mede a distância e o tempo **pelos estados do carro que já recebe** (quem teletransporta, não percorre a distância ou anda mais rápido que 45 m/s em média não recebe). Pagamento e XP são gravados uma única vez por corrida (id da corrida + bloqueio otimista do documento). Se o taxista ou o passageiro cai, a corrida é cancelada e o passageiro NPC volta a esperar; sair do mapa (túnel) também cancela. Quem reconecta recebe o estado atual e a carreira, sem duplicar nada.
- **Combustível:** nas salas online e no táxi o carro gasta gasolina; no treino solo (e no circuito, que não tem posto) não. O tanque é de cada carro e fica salvo na conta: o que sobrou numa sala continua igual no táxi. Tanque e consumo são os dos carros reais (Chevette SL 1.6: 58 L, 10,4/13,7 km/l; Saveiro Robust 1.6: 55 L, 10,9/12,1 km/l; Mustang 1965 V8 289: 61 L, ~5,1/7,2 km/l na cidade/estrada); o consumo do jogo vem da potência e do giro do motor e é calibrado para chegar perto desses números. Carro novo vem com meio tanque. No painel, embaixo do velocímetro, ficam o marcador e os litros que restam (ex.: "23,4 de 58 L").
- **Portas, capô e motor:** a pé, perto de qualquer porta ou do capô, a tecla de ação (**G**) ou **O** abre e fecha cada um separadamente (também clicando nele em 1ª pessoa, com a edição desligada); os carros de quatro portas têm as quatro. No Porsche o que abre é a tampa traseira e no caminhão a cabine bascula. Aberto, aparece o motor instalado no carro (o original de cada um ou o da troca, com o turbo). Ao andar, o que ficou aberto fecha. Desligar o motor apaga faróis, lanternas, setas e neon (o freio e o pisca-alerta continuam); ao religar, tudo volta como estava. Cada carro se configura em `vehicles.config.js` (`door`, `rearDoor`, `hood`); ver `src/vehicles/Openings.js`.
- **Hodômetro:** embaixo do conta-giros, os km rodados com cada carro (contam em qualquer modo e ficam salvos na conta) e o parcial da partida.
- **Postos:** os 7 postos de Salto de Pirapora que dava para localizar estão nos lugares reais (2 pelas coordenadas do OpenStreetMap, 5 estimados pelo endereço; ver `tools/gerar_postos.py`). Pare ao lado de uma bomba e desligue o motor: o frentista vem e completa o tanque, a **6 moedas o litro** (ou até onde as moedas dão). Ligar o motor ou "Parar de abastecer" encerra antes. Na reserva o GPS marca o posto mais perto; em pane seca, o guincho leva o carro até lá, e sem moedas o frentista dá 5 L de cortesia.
- **Oficina (Auto Mecânica Pirapora):** fica na cidade, na Rua Belarmino Cerqueira César, em Salto de Pirapora (ícone azul com uma chave no minimapa e no mapa do GPS). Dirija até o pátio, pare devagar diante do portão e escolha **ENTRAR NA OFICINA**: a tela escurece por um instante, o carro entra sozinho até o elevador (você continua ao volante), o elevador sobe e abre o painel da oficina, com a câmera girando em volta do carro (arraste para girar, roda do mouse para aproximar). As mudanças aparecem no próprio carro; **Confirmar** paga, **Desfazer** volta ao que já foi pago. **Sair da oficina** (ou Esc) fecha o painel, desce o elevador e o carro sai de ré até o pátio, com o que foi confirmado. Pintura: escolha a cor e clique nas peças (150 moedas cada); pintar o carro inteiro custa a soma das peças com 10% de desconto. Baixar ou erguer a suspensão custa 30 moedas por centímetro alterado. Sem conta (offline), a oficina só troca a cor e a altura, de graça e sem salvar na conta. O mecânico (macacão azul e boné) trabalha na bancada, no motor do cavalete, no macaco e no rack de pneus, e vai até o seu carro quando ele está no elevador. A antiga aba "Oficina" do menu foi removida: o menu Jogar explica onde ela fica.
- **Ilha do Drift (complexo de drift, Rodovia do Mar, km 1,7):** um autódromo de drift numa ilha ao lado da ponte, com trevo próprio: placas a 1000 e 600 m, faixa de desaceleração de 250 m, alças e viaduto, sem cruzamento em nível, para quem vem **dos dois sentidos** (e a volta para os dois). Passando o pórtico ficam a **oficina** à direita, o **estacionamento** à esquerda, a **praça** (food trucks, mesas, pódio, torre de controle) e, em frente, o **portão da pista**. A **pista** é um anel de ~740 m, com 22 a 36 m de largura e raio variável (uma dobra a oeste quebra o círculo), e no miolo um **pátio de 360°**, um **S**, um **grampo** e ligações: tudo asfalto na mesma altura, para emendar o que quiser. Em volta há zebras, asfalto de escape, brita, muros com pneus e tela, portão e via de serviço e a cerca. As **arquibancadas** (cinco setores, em cerca de dois terços da volta) têm público sentado e em pé, que acompanha o seu carro com a cabeça e **comemora os seus drifts**; o **telão** mostra os pontos e o combo do **Modo drift** ao vivo. À noite acendem os refletores, os postes e a oficina. Carros do trânsito entram, estacionam e vão embora. **Voltar à pista (R)** lá dentro devolve o carro ao meio do anel ou à avenida. No mapa (M) e no minimapa aparecem a ilha, a pista e o ícone da oficina. No estacionamento há um encontro com 62 carros (os modelos do jogo, preparados: rodas, rebaixamento, body-kit e cores), parados em turmas e com colisão.
- **Drift Garage (oficina da Ilha do Drift):** é a mesma oficina da Auto Mecânica Pirapora, em outro lugar: **ENTRAR NA OFICINA** diante do portão abre o mesmo painel (pintura, body-kit, rodas, suspensão, neon e desempenho), com os mesmos preços e regras.
- **Árvore de Natal da Ilha do Drift:** no centro do pátio de 360°, uma árvore de 27 m com bolas, luzes em espiral que piscam, estrela e presentes na base; à noite ela ilumina o asfalto em volta. A base é sólida, dá para fazer drift em volta dela, e a árvore aparece no minimapa e no mapa. Posição e tamanho: `XMAS_TREE` em `DriftLayout.js`.
- **Pisca-pisca nos carros:** em qualquer oficina, em Estética › Pintura, **Pôr pisca-pisca no carro** cobre a lataria com lâmpadas de Natal. São cinco conjuntos de cores (colorido, Natal, branco quente, gelo e Brasil) e quatro efeitos (aceso, piscando, suave e correndo). É grátis, vale para todos os carros, fica salvo em cada um e os outros jogadores veem. Tem bateria própria: continua aceso com o motor desligado. Cores e efeitos ficam em `src/vehicles/FairyLights.js`; uma opção nova também entra em `FAIRY_LIGHTS`, no `GarageService.java`.
- **Guru do Drift:** fica em pé na frente da Drift Garage. A pé, perto dele, **FALAR COM O GURU DO DRIFT** abre a avaliação do carro em uso: nota de 0 a 100 para drift, sete componentes explicados com os números do carro, pontos fortes, problemas e até cinco peças da loja que mais sobem a nota (com o preço e quantos pontos). **Ver na oficina** leva o carro para o elevador já na peça, se ele estiver parado a até 60 m. A nota é refeita a cada conversa.
- **Casa do protagonista (Rua Mário Antunes dos Santos):** o prédio onde ele mora fica em Salto de Pirapora (ícone laranja de casa com o número 4 no minimapa). Na garagem do térreo, de carro e devagar diante do portão aparece o botão **ABRIR/FECHAR PORTÃO** (só o botão: a tecla de ação continua saindo do carro); as duas folhas de grade abrem para dentro e o carro sobe a rampa até a vaga do AP 4 (ou do AP 3). A pé, o portão social abre com a tecla de ação. No fundo da garagem, a porta de alumínio tem **ENTRAR**: dentro, em primeira pessoa, o corredor do térreo leva à escada em U (degraus de cerâmica bege, patamares com as portas dos apartamentos) até o 2º andar, onde a porta do **APARTAMENTO 4** tem **ENTRAR**. O apartamento (sala, cozinha, área de serviço, banheiro e quarto) é carregado só quando você entra no prédio; **SAIR** volta ao patamar e, lá embaixo, à garagem, no mesmo lugar e virado para o mesmo lado. Com `?debug=casa` o jogo começa na rua, diante do portão. No modo online, enquanto você está dentro do prédio os outros jogadores te veem parado na garagem.
- **Body-kit (Chevette, Civic e Astra):** na Oficina, a seção Body-kit vende cada peça separada: aerofólio (450), para-choque dianteiro esportivo com faróis de neblina (600), para-choque traseiro com difusor (550) e saias laterais (400). Cada peça é paga uma vez; depois dá para tirar (volta a peça original) e recolocar de graça, uma a uma ou tudo com "Voltar ao original". Instalada, a peça vem da cor da carroceria (o aerofólio, da cor da tampa do porta-malas) e entra na lista de pintura para pintar como as outras (150 moedas; o carro inteiro inclui as peças do kit instaladas). Os outros jogadores veem o kit no modo online. O Civic e o Astra têm as mesmas peças, modeladas para cada carro (não são as do Chevette redimensionadas) e com preço próprio: Civic 500 / 650 / 600 / 450, Astra 480 / 620 / 580 / 420 (aerofólio / dianteiro / traseiro / saias). O que foi comprado fica salvo por carro, então o kit de um não aparece no outro. Os três carros têm duas opções de aerofólio: o GT (asa alta sobre hastes) e o clássico (Chevette 350, Civic 400, Astra 380): no Chevette e no Civic é uma lâmina larga e grossa, com o bordo de fuga levantado, apoiada em dois pés largos na tampa; no Astra tem desenho próprio, no estilo do aerofólio de fábrica do Astra G: uma peça só em arco, lâmina fina com a planta curvada para a frente nas pontas, que desce em suportes integrados até os cantos da tampa. As duas são alternativas: instalar uma tira a outra, e trocar entre as já compradas é de graça.
- **Body-kits do Mustang GT RTR 2015:** 32 peças avulsas, desenhadas a partir de fotos de preparações reais do S550 e instaláveis em qualquer mistura (uma por parte do carro): para-choques dianteiros (Roush, Saleen Black Label, GT350), splitters (RTR Spec 5, Anderson, Liberty Walk), saias (Roush, Anderson, Liberty Walk, Clinched), para-choques traseiros com difusor (Saleen, GT350R), difusores para o para-choque original (Anderson, GT350R, Liberty Walk), aerofólios (Roush, ducktail, GT350R, GT Wing), alargadores (RTR discretos, widebody Liberty Walk e Clinched) e capôs (Roush, GT350, Saleen), que abrem como o original. Com os alargadores grandes as rodas acompanham os para-lamas (`wheelOut` em `vehicles.config.js`), só na aparência. Modelos: `blender -b blender/mustang_rtr.blend --python blender/scripts/importados/mustang_kits.py -- saida.blend saida.glb` (instruções no início do script). A segunda leva trouxe splitter e asa no estilo APR, canards, capôs Super Snake e Ram Air, persiana do vidro traseiro e tomadas do vidro lateral.
- **Body-kits dos outros carros:** Golf GTI (13 peças, estilos Maxton, Clubsport e TCR), Civic Type R (11, Mugen e track), Escort XR3 (10, RS Turbo, Cosworth e rali), Gol G5 (10, street, track e Rallye), Porsche 911 Turbo (10, RSR e RWB), Mustang 1965 (10, GT350 R e Trans-Am) e Saveiro (12, street, track e Cross, mais santo antônio e capota marítima). Valem as mesmas regras: peças avulsas, uma por parte do carro, em qualquer mistura. No Porsche os aerofólios ficam sobre a cauda original e abrem com a tampa do motor. Os modelos saem de `blender/scripts/importados/kits_carros.py` (ferramentas e medidas de cada carro) e `kits_carros_pecas.py` (as peças); depois, `optimize:<carro>`, `lods`, `embed` e `build`. O **Civic Cupê 1996** soma 14 peças às 5 que já tinha (lábio e ducktail no estilo Spoon, asa no estilo Mugen, saias Type R, peças de pista em carbono, asa GT 3D, widebody Hyper Wide, molduras discretas, dois acessórios de capô e defletor do vidro traseiro); os dois para-choques esportivos foram refeitos (faróis de neblina na boca, fendas laterais, recorte traseiro com aletas) sobre o pé dos originais, então splitter, canards, difusor e alargadores servem em qualquer um. O caminhão Actros não tem kit.
- **Kit Drift do Chevette SL:** seis peças vendidas e instaladas separadamente, em qualquer combinação: aerofólio com base na tampa, suportes largos e lâmina preta (550), para-choque dianteiro com entrada de ar central, faróis de milha e lábio avançado (700), para-choque traseiro com pontas junto às rodas, difusor de aletas e ponteira (680), saia esquerda e saia direita (240 cada) e persiana de lâminas no vidro traseiro (320). Dividem o lugar com as peças antigas (instalar uma tira a outra; o par de saias antigo ocupa os dois lados), a persiana vai com qualquer coisa e é sempre preta, e as outras seguem a cor da carroceria e se pintam como as demais. São objetos `Kit_Drift_*` do `chevette.glb`, calculados sobre a superfície da lataria por `blender/scripts/chevette/kit_drift.py` (ferramentas e gravação) e `kit_drift_pecas.py` (desenho de cada peça).
- **Ducktails do Chevette SL:** quatro aerofólios rabo de pato, desenhados sobre fotos de peças reais para o Chevette 83-93 e de clássicos (Escort RS, Kadett C): clássico (lábio baixo que morre na tampa, 320), esportivo (lâmina média de pontas levantadas, 420), largo (três partes, com ponteiras moldadas nos para-lamas, 580) e agressivo (lâmina alta e muito curva, abas laterais e régua preta, 640). Dividem o lugar com os outros aerofólios, seguem a cor da tampa e se pintam à parte; o largo e o agressivo têm aba parafusada com recorte para a fechadura e tiram os letreiros da tampa. São objetos `Kit_Ducktail_*` do `chevette.glb`, calculados sobre a superfície da lataria por `blender/scripts/chevette/ducktails.py` (ferramentas, conferência e gravação) e `ducktails_pecas.py` (desenho de cada um).
- **Rodas (todos os carros):** na Oficina, a aba Rodas monta **cada eixo separado**: modelo, aro e cor (ou os dois eixos de uma vez). São 17 modelos, de 300 a 1.400 moedas: os de outros carros do jogo (aço do Chevette, liga leve da Saveiro, cromada do Mustang), 5 raios, raios duplos, turbofan, tala funda, multirraios, e orbital nacional, clássica 8 raios, palito 30 raios, estrela funda, malha, forjada 6 raios, côncava 10 raios, ypsilon diamantada e competição. O **aro** (350) vai do menor ao maior que cabe no carro, com pneu de perfil mais baixo no aro maior; o raio que sai da medida é o da física (giro das rodas, relação entre rpm e velocidade, altura e centro de gravidade), e o pneu que cresce reduz o quanto dá para rebaixar. A aderência não muda com o aro. Modelo e aro são pagos uma vez por carro e valem para os dois eixos; voltar ao original é de graça. Os outros jogadores veem tudo. O caminhão troca o modelo e a cor, não o aro.
- **Modelo do pneu:** na mesma aba, cada eixo pode levar um pneu diferente: Altivo Street SR (rua esportivo, 400 moedas), Tangente R2 (semi-slick, 500), Derrape D90 (drift, 550), Vortak GP-S (slick, 650) e Brasa Custom Racing (800). É só visual: a física não muda. Pago uma vez por carro, vale para os dois eixos; o caminhão não tem.
- **Tipo de pintura:** na aba Pintura da oficina, cada cor pode ser **normal, brilhante, fosca, metálica ou perolizada** (a cor muda de leve com o ângulo), por peça ou no carro inteiro, pelo mesmo preço da pintura. "Aplicar só o tipo" mantém as cores que o carro já tem. O tipo é guardado junto com a cor (`#b01522:fosca`) e os outros jogadores o veem; prateado, cromado e dourado já são um acabamento e não têm tipo. No modo offline é de graça e vale para o carro inteiro. As rodas não têm tipo. Ver `PAINT_TYPES` em `src/vehicles/Finishes.js`.
- **Verniz e reflexos da pintura:** todos os carros usam o mesmo verniz (`polishPaint` em `src/vehicles/CityLight.js`), e a pintura reflete um ambiente próprio e macio (`DAY_PAINT`/`NIGHT_PAINT`), sem nuvens recortadas nem janelas; vidros, rodas, cromados e lentes continuam com o ambiente detalhado. É outra textura no mesmo shader, sem custo por quadro.
- **Cor das rodas e acabamentos metálicos:** pintar o aro custa uma peça de pintura por eixo (lábio polido, parafusos e pneu ficam como são; as rodas originais do caminhão não têm aro separado e não se pintam). **Prateado, cromado e dourado** são metal de verdade, e servem para as rodas e para o carro (oficina, menu, tecla P e modo de edição). Ver `src/vehicles/Finishes.js`.
- **Luz interna:** na câmera interna, **K** liga e desliga a luz de teto (luz amarelada, com a luminária no forro). Funciona com o motor desligado, continua acesa ao trocar de câmera e apaga sozinha alguns segundos depois de sair do carro.
- **Dia e noite online:** nas salas online o dia inteiro dura **20 minutos** (1 hora do jogo = 50 s) e segue o relógio do servidor, então é a mesma hora para todos. O sol nasce às 6 h e cruza o céu (as sombras mudam), o céu fica alaranjado no amanhecer (5h–6h30) e no entardecer (18h–19h30), e à noite as janelas e os postes acendem e os faróis ligam sozinhos (e desligam ao amanhecer, se foram ligados pelo ciclo). A hora aparece no alto da tela. Online não dá para trocar dia/noite (a tecla N e a opção Horário só valem no treino solo, no táxi e offline).
- **Floresta e túnel:** Salto de Pirapora é cercada por um anel de mata a ~3,1 km do centro; as ruas que saem da cidade terminam numa cancela no meio da floresta. Na saída leste (Rodovia João Guimarães) fica o **Túnel da Serra**: entrando nele de carro aparece a tela de carregamento e você sai pelo túnel do outro lado, na **Enseada do Sol** (e vice-versa). O túnel funciona em todos os modos da cidade: no treino solo, no táxi (com passageiro, termine a corrida antes) e nas salas online, onde você continua na mesma sala e passa a ver só quem está no mesmo mapa (o servidor só repassa a posição entre jogadores do mesmo mapa).
- **Enseada do Sol:** cidade litorânea fictícia (`tools/gerar_praia.py`), planejada quadra a quadra como as outras cidades: orla com calçadão de pedra portuguesa, prédios, coqueiros, pérgolas, guarda-sóis e quiosques, centro comercial, bairros, galpões, praças e feira, ruas em grade até o pé da serra, um posto, morros com mata, farol na ponta da enseada e um pier de madeira (para ir a pé: desça do carro e suba pela rampa).
- **Lancha:** na ponta do pier fica atracada uma lancha com dois motores de popa (modelo `assets/models/boats/speedboat.glb`), com a física do jogo de pesca "Maré Mansa": motor, arrasto, quilha, ondas empurrando e balanço; a proa sobe quando ela plana, as hélices giram e os motores e o volante viram com o leme, e as luzes de navegação acendem à noite. A pé, perto dela, aparece a opção para pilotar; use acelerar/frear (motor) e virar (leme), até ~36 nós. No multiplayer, a lancha é compartilhada: um jogador pilota e até três entram como passageiros, acompanhando o casco em movimento; o estado do barco e os ocupantes são sincronizados na sala. Para sair, encoste no pier ou na areia. Ela bate no pier, nos costões e no raso; mar adentro demais, volta para trás como em terra.
- **Pesca:** em qualquer lago ou mar do jogo (Tupi, Monte Aurora, Itaverá, Maracá e Enseada do Sol), a pé, de frente para a água, aparece "Pescar" (tecla de ação, **G**); depois, **Espaço** recolhe, fisga e puxa a linha, e andar recolhe. Nos lagos saem peixes de água doce (lambari, tilápia, traíra, pacu e tucunaré). Na Rodovia do Mar é proibido pescar, e há placas avisando. No barco da Enseada, quase parado, também aparece "Pescar" (**Espaço**), com a boia para o lado direito. Nos dois casos, depois de 3 a 12 s o peixe morde (a boia afunda) e é preciso fisgar na hora (Espaço de novo). Na briga, segure Espaço (ou o botão "Puxar") para recolher a linha e solte quando o peixe correr, senão a linha arrebenta; se ficar solto demais, o peixe escapa. Quanto mais longe da areia, maiores e mais raros os peixes: sardinha e tainha na beira; corvina, robalo e pescada-amarela no meio; anchova, garoupa, bonito e dourado mar adentro (pesos e preços em `catalog.json`, lista `fish`). Online, quem sorteia o peixe e confere os tempos é o servidor.
- **Caixa térmica:** os peixes pescados nas salas online e no táxi vão para a caixa térmica da conta, com limite de **10 peixes** (`game.fishing.box-size`); cheia, não dá para lançar. O botão 🐟 no canto da tela mostra a caixa e permite soltar peixes. No treino solo e offline o peixe é solto depois de pescado.
- **Peixaria:** fica na Rua dos Ipês, na Enseada do Sol (ícone azul com um peixe no minimapa e no mapa). A pé, perto do peixeiro, atrás do balcão, aparece "Vender peixes": a tela mostra os peixes da caixa, você marca quais vender e recebe **peso × preço do kg** de cada um (de 9 a 16 moedas o kg, conforme a espécie). No treino solo a peixaria não compra.
- **Personagens 3D:** os jogadores (você e os outros online) usam o modelo "The DJ"; os NPCs (passageiros do táxi, frentistas, peixeiro, mecânico, gente da boate) são humanoides com esqueleto e animações (parado, caminhar, trotar, correr, pular, entrar e sair do carro, dirigir com as mãos no volante, sentar, conversar, abastecer, dançar, consertar ajoelhado). Cada NPC tem corpo, tom de pele, cabelo e roupas sorteados. O modelo do jogador pisca os olhos e usa as mesmas animações (passadas para o esqueleto dele ao carregar).
- **A pé:** W/S/A/D andam em relação à direção horizontal da câmera (1ª ou 3ª pessoa): W vai para onde a câmera olha, S para trás dela, A/D para os lados; as diagonais têm a mesma velocidade. O personagem vira suavemente para onde está andando (nunca anda de costas nem desliza de lado) e, em 3ª pessoa, a câmera segue o mouse, não o corpo. A câmera continua em primeira pessoa por padrão (o seu personagem só aparece na sombra e com a câmera de fora, tecla C).
- **Gente na boate (Astral Night Club):** à noite a boate funciona: o **Guto** (dono da casa, modelo próprio) fica sentado no camarote do meio do VIP, com uma long neck na mão direita (de vez em quando dá um gole) e três acompanhantes sentadas conversando com ele; o **DJ** (com fones) mixa atrás da cabine no palco, no ritmo; o **bartender** (camisa branca) circula atrás do balcão preparando drinks na coqueteleira, passando o pano, pegando garrafas na bancada do fundo e atendendo quem está no balcão; a pista tem gente dançando sozinha ou em rodinhas, com cinco danças diferentes (velocidade e início variados, pausas entre uma música e outra) em vagas espaçadas dentro da pista; e outros frequentadores circulam entre o bar, as mesas altas, a pista, o VIP (sentam nos sofás e pufes) e os banheiros, desviando uns dos outros e de você (ninguém atravessa ninguém, nem paredes). A lotação varia com a hora (enche a partir das 21 h, pico de 0 h a 3 h; menos gente na qualidade gráfica baixa). De dia a boate fica fechada e vazia, com as luzes de festa, o telão e a pista apagados. Se anoitecer com você lá dentro, as pessoas vão chegando pela porta; se amanhecer, todos vão embora.
- **Online a pé:** nas salas você vê os outros jogadores sentados ao volante, saindo do carro (a porta abre), andando, correndo e pulando, e entrando de novo. Não dá para atravessar os carros nem as pessoas da sala.
- **Painel do carro:** os mostradores (giro, velocidade, combustível, hodômetro) e as setas só aparecem com o jogador dentro do carro.
- **Fim do mapa:** não há parede invisível. Quem sai da área jogável (de carro ou a pé: além da floresta, na água da praia, fora da estrada da serra ou longe demais da pista no circuito) é levado de volta para trás, a um ponto por onde passou há pouco, virado para dentro.
- **Mar:** ondas de Gerstner num shader (inspirado no jogo de pesca "Maré Mansa"), com reflexo do céu e do sol, cor pela profundidade, espuma nas cristas e ondas mansas na praia: elas perdem altura chegando na areia, viram faixas de espuma e a água sobe e desce na areia. O barquinho boia nas mesmas ondas.
- **Posição online:** no modo online o jogo guarda na conta onde você estava (mapa, carro e, se estava a pé, onde estava): ao sair da sala, ao fechar a aba e a cada 15 s. Entrando de novo numa sala do mesmo mapa (ou do outro lado do túnel), você volta para lá.
- **Salas:** a sala global (Salto de Pirapora, até 32 jogadores) é só entrar. Salas privadas têm nome, senha e mapa; cada jogador pode ter uma aberta, com até 8 pessoas, e ela fecha quando fica vazia (se o último jogador caiu, a sala espera por ele até 5 minutos).
- **Amigos:** cada conta tem um **ID de jogador** permanente (`BR-XXXX-XXXX`, criado pelo servidor), na aba **Amigos** do menu, para copiar ou compartilhar. Pelo ID se acha o perfil de alguém e se envia o pedido. A aba mostra os pedidos, quem está online (carro, classe e lugar, em tempo real) e os bloqueados. **Convidar** chama para andar junto (mesma sala, ao lado de quem chamou), correr ou fazer drift; o convite vale 60 s e se responde no aviso ou com as teclas **1** (aceitar) e **2** (recusar).
- **Corrida e drift entre amigos:** 2 a 8 pilotos, com um anfitrião que escolhe a pista e as regras, inicia quando todos estão prontos e pode encerrar. **Corrida:** 22 percursos, de 1 a 10 voltas, por ordem de chegada ou melhor volta, com classe máxima opcional; só nela entram as barreiras que fecham cruzamentos, saídas e atalhos daquela pista, e elas somem no fim. **Drift:** 8 pistas como elas são, sem barreiras; 1 a 10 rodadas de 30 s a 5 min, todos juntos ou um de cada vez (quem espera assiste), valendo a soma, a melhor rodada ou o maior drift, com os pontos calculados pelo servidor. No fim, classificação e volta para a sala, o treino ou o menu de onde cada um veio. Não gasta combustível nem paga prêmio. Detalhes em `docs/amizades/`.
- **Queda de conexão:** se a internet cair numa sala, a partida continua onde está e aparece no alto o aviso **Conexão perdida: tentando se conectar novamente**, com **Tentar agora** e **Sair para o menu**. O jogo tenta sozinho, com esperas de 0,3 s até 10 s, e volta para a mesma sala, no mesmo lugar e com o mesmo carro (`src/net/Reconnector.js`, `Game.#rejoin`). A queda é percebida mesmo quando o navegador não avisa: sem resposta do servidor por 9 s, a conexão é dada como perdida. O **destino do GPS permanece** e **você continua na corrida**, na rua e no autódromo (também esperando a largada): cronômetro, checkpoints e NPCs seguem no seu jogo, e o servidor guarda a vaga por até 3 minutos (`game.race.away-seconds`). Ao voltar, o jogo manda os tempos dos checkpoints passados sem conexão (`race_resume`); o servidor confere os limites de sempre e dá colocação e prêmio pela hora da chegada, mesmo se você cruzou a linha sem internet. Os outros veem **sem sinal** ao lado do seu nome. A corrida de táxi em andamento é cancelada (o caminho fica no GPS), e o túnel fica fechado até voltar. No treino solo o mesmo aviso aparece quando o progresso não está sendo salvo. Só param de tentar: sala encerrada, sessão expirada e conta aberta em outra janela (nesse caso o jogo volta para o menu).
- **Ranking:** os 20 melhores drifts.

Os controles podem ser trocados em **Menu → Controles**. Os padrões são:

| Tecla | Ação |
|---|---|
| W / S | acelerar / frear e ré |
| A / D | virar |
| Espaço | freio de mão · pescando: recolher, fisgar e (segurando) puxar a linha (no barco, também lança) |
| O | abrir / fechar a porta ou o capô mais perto |
| I | partida |
| G | porta / entrar / sair |
| C | câmera |
| M | mapa/GPS (cidade) |
| L | faróis |
| K | luz interna (na câmera interna) |
| Q / E / H | setas / alerta |
| Shift / Ctrl | marchas |
| T | manual/automático |
| B | modo normal/drift |
| N | dia/noite (fora do modo online, onde vale o ciclo de 20 min) |
| P | pintura (só offline; online é na Oficina) |
| R | voltar à pista/rua |
| Esc | menu |

**Controle Xbox:** é detectado sozinho pelo navegador (aperte qualquer botão para ele aparecer) e faz tudo o que o teclado e o mouse fazem, inclusive menus, mapa, oficina e edição do carro. **Dirigindo:** RT acelera (com o motor desligado, dá partida), LT freia/ré, LS esterça, RS olha, A ou RB freio de mão, LB nitro, Y sai do veículo, X/B setas (no câmbio manual, reduz/aumenta a marcha), direcional → ação do momento ou faróis, ← motor, ↑ mapa, View câmera (segurar + RS: zoom), RS apertado olha para trás. **A pé:** LS anda, A corre, X pula, Y entra no veículo, B interage, RT usa o que está na mira. **Direcional ↓** abre a **roda de ações** com todo o resto (segure e escolha com o RS, ou toque e use A). **Nas telas:** direcional ou LS movem o foco, A confirma, B volta, LB/RB trocam de aba; campos de texto abrem um teclado na tela. A lista completa fica em **Menu → Controles** (ou Pausa → **Comandos do controle**), junto com sensibilidade, zona morta, inversão vertical e vibração. As dicas da tela mostram os botões do controle enquanto ele está em uso e voltam para as teclas ao tocar no teclado ou no mouse. O mapa de botões é um só, em `src/input/gamepad/PadMapping.js` (jogo, dicas, lista de comandos e testes leem dele).

**Volantes e controles personalizados:** em **Menu → Controles → Volante e controles personalizados**, escolha o dispositivo e clique em **Calibrar**. O assistente descobre pelo seu gesto (girar, pisar, apertar) quais eixos e botões são direção, acelerador, freio, embreagem, freio de mão e câmbio, inclusive pedais invertidos ou combinados num eixo só, sem presumir marca ou modelo; o perfil fica salvo por dispositivo (`localStorage`, chave `wheel`) e pode ser exportado/importado. Há medidores ao vivo, zona morta, curva, giro físico × giro usado no jogo, inversões, influência da velocidade no esterço, ângulo máximo das rodas no modo drift (25 a 55°), quanto as rodas acompanham a derrapada (cáster) e suavização do sinal (desligada de fábrica; até 100 ms). Com volante o esterço é direto e proporcional (sem o filtro nem a curva do teclado). Force feedback não é suportado (a Gamepad API não o oferece).

**Táxi, entregas e menus pelo volante:** dá para fazer o serviço inteiro sem largar o volante, e os avisos da tela mostram o botão dele. Os comandos (todos em **Menu → Controles**, remapeáveis):

| Comando | O que faz |
|---|---|
| Dar partida / desligar o motor | só isso; nunca aceita, embarca ou abre a porta |
| Ação do momento | aceitar, embarcar, retirar, entregar, abrir o painel do restaurante; sem botão próprio de porta, também entra e sai do carro parado |
| Recusar / cancelar | toque recusa a oferta; **segurar 1 s** cancela a corrida ou o pedido em andamento |
| Menu rápido | todo o resto: modo táxi, chamar táxi, encerrar as entregas, faróis, câmera, mapa… |
| Entrar / sair do carro · Ligar / desligar o modo táxi | atalhos opcionais |

Sem botão próprio, os comandos novos usam os que já existem (recusar = voltar; menu rápido = direcional ↓ ou **segurar a ação**; sem direcional, as marchas andam pelos menus), então perfis salvos antes continuam valendo e 4 botões bastam (duas marchas, partida e ação). O mesmo botão pode ter uma função dirigindo e outra nos menus; repetido na mesma situação é conflito, avisado no painel, e vale a última escolha. Lógica em `src/input/wheel/WheelCommands.js` (regras, testadas) e `WheelController.js`.

Análise e plano: `docs/volantes/ANALISE_TECNICA_VOLANTES.md`. Código em `src/input/wheel/` e `src/ui/WheelSettings.js`.

## Transporte de cargas

Com o **Actros + carreta prancha** (única combinação que carrega), cada uma das 6 cidades tem dois centros logísticos fixos (`src/freight/FreightSites.js`, achados com `tools/achar_centros.mjs`): **carga** (verde, galpão fechado com docas) e **descarga** (laranja, galpão aberto). Estacione o conjunto inteiro, paralelo, na vaga pintada e use a ação do HUD (não precisa descer do caminhão).

- **Central de Fretes** (centro de carga): 6 contratos por cidade, renovados a cada 20 min (`FreightRules.generateContracts`, determinístico por ciclo). Sempre entre cidades diferentes, 1 a 4 paradas, madeira ou ferro, 6 a 28 t, às vezes com prazo.
- **Carga visível** na carreta (`CargoLayout`/`CargoModels`, 1 peça = 1 t, 4 variantes) que some peça a peça a cada entrega; o pórtico do centro anima carga e descarga.
- **GPS** guia ao centro de descarga da próxima parada; entre cidades guia ao túnel (a Rodovia do Mar não tem GPS: o painel mostra saída e km).
- **Pagamento** (`tools/gerar_fretes.mjs` gera `src/freight/freight.rules.json` e `server/.../freight.json`, mesma tabela nos dois lados): por km, mercadoria, toneladas, paradas e prazo; abandonar custa multa.
- **Carreta parada:** desengatada, ela fica onde foi deixada, também depois de sair e entrar no jogo (a conta guarda mapa e posição: `/api/trailer`), e aparece no mapa e no minimapa para o dono. Engatada, vai junto pelos túneis; desengatada, fica no mapa em que foi deixada.
- **Servidor** (`/api/freight/*`): um contrato por conta, entrega só na ordem, paga uma vez, recusa entrega impossível de tão rápida, retoma o contrato ao entrar. Sem login (modo offline) o frete funciona mas não paga moedas.

## Itaverá

Cidade grande (raio de 2,9 km, uns 20 mil lotes) no vale de um rio, com relevo próprio: aparece na escolha de mapas (treino solo e salas) e liga-se a Salto de Pirapora pelo **Túnel de Itaverá**, no fim da Estrada Vicinal João Vermelho. Tem centro, bairros, distrito de oficinas e concessionárias, polo industrial, porto seco e área em expansão; avenidas de canteiro central, 18 rotatórias de mão única, um anel viário e quatro viadutos por onde se passa por cima e por baixo.

- **Gerador:** `python tools/gerar_itavera.py` (malha viária orgânica em `tools/malha_organica.py`, planejamento urbano, relevo e terrenos dos serviços em `src/environment/maps/itavera.sites.json`). Depois dele, nesta ordem: `gerar_corridas.mjs`, `gerar_circuitos.mjs`, `gerar_classes.mjs`, `gerar_fretes.mjs`, `gerar_entregas.mjs`, `gerar_pontos_taxi.mjs`, `npm run embed` e `npm run build`.
- **Viadutos** (`src/environment/maps/city/Viaducts.js`): o tabuleiro é um segundo piso do relevo. As consultas de altura recebem a altura de quem pergunta (`terrain.heightAt(x, z, refY)`), então quem está em cima fica em cima e quem passa por baixo não é puxado.
- **Corridas:** 8 percursos de rua em regiões diferentes, mais as 5 provas do edifício-garagem.

## Aviação

Toda cidade tem um aeroporto (✈ no mapa): pista de 920 m com luzes e números do rumo, taxiamento, pátio, torre, terminal, hangares, loja e acesso pela rua. Ninguém começa com avião nem hangar; tudo é comprado com moedas.

1. **Hangar:** a pé diante da porta, tecla de ação (**G**). Cada um tem 3 vagas (Jua, Tupi, Maracá e Pitanga 10.000; Enseada do Sol 12.000; Salto 15.000; Monte Aurora e Itaverá 18.000).
2. **Loja de aviões:** no balcão, **G** abre a vitrine 3D (fora, cabine, cores e ficha). O avião comprado vai para o hangar escolhido.
3. **Retirar e guardar:** no painel do hangar, "Retirar" põe o avião no pátio com você a bordo (a frente precisa estar livre). Para guardar, pare diante de um hangar seu, em qualquer cidade.

| Avião | Inspirado em | Preço | Máxima | Caráter |
|---|---|---|---|---|
| Sabiá S-172 (monomotor) | Cessna 172S | 18.000 | 227 km/h | estável, decola e pousa curto |
| Carcará X-330 (esportivo) | Extra 330 | 42.000 | 403 km/h | rola e sobe muito rápido |
| Albatroz AX-300 (executivo) | Embraer Phenom 300E | 120.000 | 594 km/h | jato, trem recolhível, pede mais pista |

| Teclado | Função |
|---|---|
| W / S | potência (em zero, S freia no chão) |
| ↓ / ↑ | nariz para cima / para baixo |
| ← / → | rolagem (no chão também vira a bequilha) |
| A / D | leme |
| Espaço | freio no chão |
| G | trem de pouso no ar; parado, guardar ou desembarcar |
| B | escolhe a cidade de destino |

No controle: analógico esquerdo para nariz e rolagem, RT/LT potência, LB/RB leme, A freio. No volante: girar rola, borboletas mexem no nariz, acelerador é a potência. No toque, os botões do avião entram no lugar dos do carro.

- **Entre cidades:** ao cruzar o limite do espaço aéreo, o avião segue para a cidade do rumo (ou a escolhida com B) e chega alinhado com a pista. O carro aparece no estacionamento do aeroporto.
- **Batida, água ou pouso duro:** resgate sem custo; o avião volta para o hangar. Sair do jogo com ele fora também o devolve.
- **Servidor** (`/api/aviation/*`, catálogo em `server/src/main/resources/aviation.json`): preços, vagas e posse são conferidos lá. Só um avião por conta fica fora.
- **Rede:** 12 estados por segundo voando e 2 parado (`air`, `air_state`); o modelo dos outros só carrega a menos de 1.500 m.
- **Hangares e loja** (`src/environment/airport/`): modelos em `HangarModel.js` e `ShopModel.js`, material único em `Obra.js`, montagem, porta e hora do dia em `AirportBuildings.js`, painéis em `AirportBoards.js`. Não há lâmpada dinâmica: a luz de dentro é pré-calculada nos vértices. **Mudou a forma de um deles?** `node tools/assar_luz_aeroporto.mjs hangar` (ou `loja`; uns 50 s), `python tools/embed_assets.py` e `npm run build`; o teste acusa luz desatualizada. O interior só é montado com alguém por perto.
- **Avião novo:** script em `blender/scripts/avioes/` → GLB em `assets/models/aircraft/` (nomes de peças como nos outros), entrada em `src/aviation/aircraft.config.js` e em `aviation.json`, `python tools/embed_assets.py`, `node tools/gerar_fotos_avioes.mjs` e `npm run build`.
- **Aeroporto novo:** entrada em `src/environment/airport/airports.config.js`; `test/Airport.test.js` confere ruas, táxi e hangares.

## Motocicletas

Cinco motos (Scooter 125, Scooter Retrô, Harley-Davidson Seventy-Two e Fat Boy 1990, Yamaha YZF-R1), com registro próprio (`src/vehicles/motorcycles.config.js`), separado do dos carros. `vehicles/registry.js` responde pelos dois.

- **Loja GARAGEM 2T:** uma em cada cidade com concessionária, a mais de 1 km dela (`maps/citySites.js`, `motos`; os terrenos saíram de `tools/achar_lojas_motos.mjs`). No balcão ou ao lado de uma moto exposta abre o painel de compra, com a moto em 3D (`ui/MotoShopPanel.js`, `vehicles/MotoStudio.js`). As motos estão sempre à venda, pelo preço de `catalog.json` (`motorcycles`).
- **Garagens:** 4 vagas de carro e 4 de moto (`garages.capacity` e `garages.motoCapacity`), que não se misturam. **VER AS VAGAS** mostra as oito em duas abas, com Retirar e Guardar.
- **Física:** `physics.leans`: rodas numa linha só, inclinação na curva, sem modo drift; a "ré" é o piloto empurrando (5 km/h). O piloto apoia o pé parado (`Character.js`).
- **Pintura:** seis cores na compra e, em qualquer oficina, qualquer cor com os cinco tipos de pintura; a moto é uma peça só (`Pintura`) e paga o preço de uma. A lataria é o material `Moto_Pintura*`; quando a cor está na textura, `paintMask` diz qual trecho dela é tinta (`vehicles/PaintMask.js`).
- **Táxi, entregas e carona:** valem para as motos. O passageiro (NPC ou jogador) vai na garupa (`rider.pillion`), com as mãos na cintura do piloto.
- **Só para carros:** corridas, drift, trilha do Guru, fretes, kits, rodas, neon, suspensão e desempenho. O jogo e o servidor recusam.
- **Modelo novo:** `blender/scripts/importados/motos.py`, `npm run optimize:motos`, `node tools/build_vehicle_lods.mjs <id>`, `python tools/embed_assets.py`, entrada no registro e no catálogo, foto com `tools/gerar_fotos_carros.mjs` e `npm run build`.

## Desenvolvimento

O código-fonte está em `src/` (módulos ES). O navegador carrega o pacote compilado `dist/game.js`, que vai versionado para o jogo abrir sem compilar nada.

```powershell
npm install
```

```powershell
npm run build
```

Para recompilar a cada mudança e servir em `http://localhost:8765`:

```powershell
npm run dev
```

| Script | O que faz |
|---|---|
| `npm run build` | compila `src/main.js` em `dist/game.js` (minificado, com source map) |
| `npm run dev` | compila a cada alteração e serve na porta 8765 |
| `npm run optimize:chevette` | comprime `blender/export/chevette.glb` em `assets/models/vehicles/chevette/chevette.glb` |
| `npm run optimize:rodas` | comprime `blender/export/rodas.glb` (biblioteca de rodas) em `assets/models/wheels/rodas.glb` |
| `npm run lods` | gera os níveis de detalhe dos carros e das rodas (`<modelo>.lod.bin`); rode depois de mudar o `.glb` de um carro e antes de `embed` |
| `npm run embed` | gera as cópias `*.js` dos assets, usadas no modo `file://` |
| `npm run player` | prepara o modelo do jogador (`blender/import/player/The_DJ.glb` → `assets/characters/player/dj.glb`) e roda `embed` |
| `npm run characters` | gera os personagens 3D (`assets/characters/`) a partir dos pacotes em `blender/import/characters/` e depois roda `embed` |
| `npm run characters:animations` | refaz só a biblioteca de animações (`humanoid.glb`, inclui a dança e o "consertar ajoelhado") e roda `embed` |
| `npm run npc:guto` | prepara o modelo do Guto (`blender/import/npc/GUTO.glb` → `assets/characters/npc/guto.glb`, mesma aparência) e roda `embed` |
| `npm run assets` | executa `optimize:chevette`, `optimize:mustang`, `optimize:saveiro`, `optimize:civic`, `optimize:porsche`, `optimize:mustang_rtr`, `optimize:golf_gti`, `optimize:gol_g5`, `optimize:astra`, `optimize:escort_xr3`, `optimize:civic_type_r`, `optimize:rodas` e depois `lods` e `embed` |
| `npm run city` | regera o mapa da cidade a partir de `data/export.geojson` |

## Servidor

Back-end em `server/` (Java 21, Spring Boot 3, Maven). Ele guarda contas e progresso no **MongoDB**, atende a API REST, o WebSocket do multiplayer e também serve o jogo (`index.html`, `dist/`, `assets/`), assim cookie e WebSocket ficam na mesma origem.

É preciso um MongoDB rodando. Por padrão o servidor usa `mongodb://localhost:27017/cargame`; para outro endereço, defina a variável `CARGAME_MONGODB_URI`. O banco usado é sempre `cargame` (ou o de `CARGAME_MONGODB_DATABASE`), mesmo que a URL termine com outro nome, para o jogo nunca gravar no banco de outro projeto do mesmo cluster. O nome do banco aparece no log ao iniciar. Depois:

```powershell
cd server; mvn spring-boot:run
```

e acesse `http://localhost:8080`. Os testes do servidor usam o MongoDB local, no banco `cargame_test` (apagado a cada teste):

```powershell
cd server; mvn test
```

**Banco de dados** (banco `cargame`):

| Coleção | Conteúdo |
|---|---|
| `users` | conta (nome, e-mail, hash da senha), moedas, recordes, garagens (`garages`), compras do dia na concessionária e os carros: ficam dentro do documento, cada um com id próprio, garagem e box, cores das peças, altura, peças, tanque e hodômetro |
| `sessions` | sessões de login (só o hash do token do cookie) com o aparelho e a validade; um índice TTL apaga as vencidas |
| `auth_tokens` | links de confirmação e de senha nova (só o hash), de uso único e com prazo |
| `access_events` | histórico de acesso de cada conta, por 180 dias |
| `rate_limits` | contagem de tentativas por conta e por IP |
| `race_records` | melhor tempo de cada jogador em cada percurso das corridas de rua (um documento por percurso e jogador) |

Cada compra, pintura, ajuste de suspensão ou drift grava um único documento, então a operação é atômica sem transação. O campo `version` impede que duas requisições ao mesmo tempo gastem o mesmo saldo. Os índices (nome de usuário único, TTL e ranking) são criados sozinhos na primeira execução.

### Docker e Render

O `Dockerfile` da raiz compila o JavaScript e o servidor e gera uma imagem só com o Java, o servidor e os arquivos do jogo:

```powershell
docker build -t drift-br .
```

```powershell
docker run -p 8080:8080 -e CARGAME_MONGODB_URI=mongodb://host.docker.internal:27017/cargame drift-br
```

Para publicar no [Render](https://render.com): envie o repositório ao GitHub e, no painel, use **New → Blueprint** (lê o `render.yaml`) ou **New → Web Service** com o runtime **Docker**. O servidor usa a porta que o Render passa em `PORT`, e o cookie de login sai como `Secure` atrás do HTTPS dele. O WebSocket funciona direto no mesmo endereço.

**Banco:** o Render não oferece MongoDB, então use o [MongoDB Atlas](https://www.mongodb.com/atlas) (o plano M0 é gratuito):

1. Crie um cluster M0, um usuário do banco e, em **Network Access**, libere o acesso (`0.0.0.0/0`, porque o Render não tem IP fixo no plano gratuito).
2. Copie a string de conexão (**Connect → Drivers**) e acrescente o nome do banco: `mongodb+srv://usuario:senha@cluster.xxxxx.mongodb.net/cargame`.
3. No Render, defina a variável `CARGAME_MONGODB_URI` com essa string (o Blueprint pede o valor ao criar o serviço).

Os dados ficam no Atlas, então nada se perde a cada deploy.

**E-mail (opcional):** a confirmação de cadastro e a recuperação de senha precisam de um servidor SMTP (`CARGAME_SMTP_*` e `CARGAME_MAIL_FROM`). O plano gratuito do Render bloqueia as portas 25, 465 e 587: use a 2525. Passo a passo em [docs/autenticacao/producao.md](docs/autenticacao/producao.md).

No plano gratuito o serviço também dorme após 15 minutos sem acesso, e o primeiro acesso depois disso demora cerca de um minuto.

Preços e limites ficam em `server/src/main/resources/application.yml` (`game.economy`, `game.rooms`, `game.fishing`, `game.race`); carros, peças pintáveis, body-kit, rodas, peixes, garagens (`garages`: capacidade, preço, iniciais) e a concessionária (`dealer`: vagas, ciclo, raridades, chance de tunado, cores) em `catalog.json`.

| Rota | O que faz |
|---|---|
| `POST /api/auth/register` | cria a conta à espera da confirmação (`{username, email, password, passwordConfirm}`); não abre sessão. Sem envio de e-mails, já nasce liberada e o e-mail é ignorado |
| `GET /api/auth/options` | `{email}`: o servidor envia e-mails? |
| `POST /api/auth/login` | entra (`{login, password}`: e-mail ou usuário); devolve o perfil e grava o cookie `CG_SESSION` |
| `POST /api/auth/link`, `/confirm`, `/confirm/resend` | confere um link de e-mail, confirma o e-mail (`{token}`) e reenvia a confirmação (`{email}`) |
| `POST /api/auth/password/forgot`, `/password/reset` | pede o link de senha nova (`{email}`; a resposta não diz se a conta existe) e troca a senha (`{token, password, passwordConfirm}`) |
| `POST /api/auth/logout` | encerra a sessão no servidor |
| `GET /api/account`, `/account/sessions`, `/account/history` | dados da conta, sessões abertas e histórico de acesso (`?page=&size=`) |
| `POST /api/account/email`, `/account/email/resend`, `DELETE /api/account/email/pending` | vincula ou troca o e-mail (`{email, password}`), reenvia o link, desiste |
| `POST /api/account/password` | troca a senha (`{currentPassword, password, passwordConfirm}`) e encerra as outras sessões |
| `POST /api/account/sessions/{id}/revoke`, `/account/sessions/revoke-others` | encerra uma sessão ou todas as outras |
| `GET /api/me` | perfil: moedas, carro em uso, carros com cores e altura, recordes |
| `GET /api/catalog` | carros, peças, body-kit, rodas (`wheels`) e preços |
| `POST /api/garage/starter` | escolhe o carro inicial (`{carId}`: o modelo); ele vai para a Garagem 1 de Salto |
| `GET /api/dealer` | vitrine da concessionária hoje (`{cycle, startsAt, endsAt, now, cars, bought}`; cada carro com raridade, cor, se é tunado, o que tem e a aparência completa) |
| `POST /api/dealer/buy` | compra um carro da vitrine (`{cycle, slot, garage}`) e manda para a garagem escolhida; recusa se a vitrine já mudou (`stock_changed`), se a garagem está cheia (`garage_full`) ou se já comprou esse carro hoje |
| `POST /api/garage/select` | sai da garagem (`{carId, garage}`) com um carro guardado nela: ele vira o carro em uso (o que estava em uso continua na garagem dele) |
| `POST /api/garage/store` | entrou de carro no galpão: o carro em uso fica guardado nesta garagem (`{garage}`; precisa de vaga) |
| `POST /api/garage/transport` | leva carros para outra garagem do jogador (`{cars: [ids], garage}`), todos ou nenhum; devolve `{profile, cost}`. Recusa com `garage_full`, `already_here`, `garage_not_owned`, `not_owned`, `no_car` ou `insufficient_coins` |
| `POST /api/garages/buy` | compra uma garagem (`{garage}`, 5.000 moedas) |
| `POST /api/garage/paint` | pinta peças (`{carId, colors: {peça: "#rrggbb"}}`) ou o carro inteiro (`{carId, fullColor}`). Nesta e nas rotas de oficina, combustível e nitro, `carId` é o **id do carro na conta** (o do perfil; o nome do modelo ainda é aceito e vale o primeiro carro daquele modelo) |
| `POST /api/garage/suspension` | altura (`{carId, lowering: 0..1}`) |
| `POST /api/garage/wheels` | rodas do carro (`{carId, wheels, wheelsRear, rimFront, rimRear, tireLook, tireLookRear, wheelColor, wheelColorRear}`; `null` = originais; atrás, `null` = igual à dianteira e `"original"` = a do carro). Só cobra modelo, aro e pneu ainda não comprados e cada eixo que muda de cor |
| `POST /api/garage/bodykit` | peças do body-kit que ficam no carro (`{carId, installed: ["aerofolio", ...]}`; lista vazia = tudo original). Só cobra as peças ainda não compradas; peças do mesmo `group` do catálogo (as opções de aerofólio, por exemplo; uma peça pode ter mais de um grupo, separados por espaço) não vão juntas: `kit_conflict` |
| `POST /api/score/drift` | registra um drift (`{points, durationMs}`) e paga as moedas |
| `POST /api/fish/cast` | lança a linha (`{distance, fresh}`: metros de água desde a margem; `fresh`: num lago); o servidor sorteia o peixe e devolve só a espera (`{waitMs}`) |
| `POST /api/fish/hook` | fisga (a partir da hora da mordida); devolve o peixe (`{species, weightKg}`) |
| `POST /api/fish/land` | peixe puxado até o barco (pelo menos 1,5 s depois de fisgar): vai para a caixa térmica (`fishBox` no perfil) |
| `POST /api/fish/release`, `/api/fish/sell` | solta / vende peixes da caixa (`{ids}`); a venda paga peso × preço do kg |
| `POST /api/position` | grava onde o jogador está no modo online (`{map, carX, carZ, carH, onFoot, x, z, h}`); volta no perfil em `position` |
| `POST /api/fuel/report` | informa quanto resta no tanque e o hodômetro (`{carId, liters, odometerKm}`); o nível só desce e o hodômetro só sobe |
| `POST /api/fuel/refill` | abastece no posto (`{carId, currentLiters, liters}`) e cobra as moedas |
| `GET /api/taxi/rates` | tabela da carreira de táxi (níveis, tarifas, regras de XP e limites) |
| `GET /api/taxi/career` | carreira do jogador: XP, nível, corridas, distância, dinheiro e histórico (a corrida em si é medida e paga pelo servidor, pelo WebSocket) |
| `GET /api/leaderboard` | ranking |
| `GET /api/races/records` | corridas de rua: os 5 melhores tempos de cada percurso, os seus e as suas estatísticas (chegadas, vitórias, pódios, moedas). A corrida em si é aberta, medida e paga pela sala, pelo WebSocket |
| `GET/POST /api/rooms` | lista salas / cria sala privada (`{name, password, map}`) |
| `WS /ws` | multiplayer (mensagens JSON com campo `t`: `join`, `s` estado dos jogadores, `boat_board`/`boat_leave` e `boat_state`, `look`, `leave`; táxi `taxi_*`; corridas de rua: `race_open {race}`, `race_go`, `race_leave` e, do servidor, `race_world`, `race_event`, `race_event_del`, `race_cp`, `race_finish`, `race_out`, `race_result`, `race_end`) |

## Estrutura

```
index.html                 página: só a marcação; CSS e JS em arquivos próprios
dist/game.js               pacote gerado por "npm run build" (não editar)
src/
  main.js                  ponto de entrada
  core/                    infraestrutura
    Game.js                orquestra os sistemas e a ordem de atualização de cada quadro
    GameLoop.js            requestAnimationFrame com dt limitado
    Renderer.js            WebGLRenderer (sombras, tone mapping), as três passadas e a compilação dos shaders
    VehicleLights.js       luzes que só iluminam os carros, sem mudar o número de luzes entre as passadas
    SceneStats.js          contagens do painel de desempenho (veículos, pessoas, luzes, memória de vídeo)
    Camera.js              câmeras de perseguição, cockpit, a pé e órbita do menu
    AssetManager.js        carregamento sob demanda, cache sem duplicatas, release() libera a GPU
    Settings.js            opções salvas (localStorage "opts")
  systems/
    PhysicsSystem.js       dinâmica do carro (quatro rodas, carga, motor/câmbio, freios, TC/ESC, drift)
    CollisionSystem.js     colisões carro/jogador × obstáculos
    InputSystem.js         teclado, toque, Gamepad API e leitura centralizada de controles (mapa do controle Xbox em src/input/gamepad/)
    AudioSystem.js         motor, pneus, pisca, motor de arranque (Web Audio)
    MusicSystem.js         rádio e música de cada pista (assets/music), com entrada e saída suaves
    VehicleSystem.js       cria e descarta veículos (modelos compartilhados com contagem de uso)
    TrafficSystem.js       trânsito urbano em pool, rotas da malha viária e colisões simplificadas
    DriftScoring.js        pontos e combo de drift
    Fishing.js             pesca no barco e nas margens: vara, linha, boia, mordida, briga e o peixe pendurado
    FishRules.js           sorteio do peixe, preço e a briga (sem gráficos, testados no node)
    FishShop.js            peixeiro, botão "Vender" e a tela da caixa térmica / peixaria
    race/                  corridas de rua
      races.data.js        percursos (gerado por tools/gerar_corridas.mjs; o servidor tem a cópia em races.json)
      classes.data.js      nota de cada carro, motor e turbo, peso das peças e tempo por nota em cada percurso (gerado por tools/gerar_classes.mjs; cópia em classes.json)
      CarClass.js          nota e classe dos carros, ritmo e carros dos rivais (a mesma conta de race/CarClasses.java)
      RaceTrack.js         linha suavizada, limite nas curvas, checkpoints, grid, tempo de referência e o ritmo dos NPCs (sem Three.js)
      RaceSystem.js        largadas abertas, espera, grid, semáforo, checkpoints, posições, resultado; corrida local no treino
      RaceRivals.js        carros dos pilotos NPC (com motorista), faixas, colisão com o seu carro e com o trânsito
      RaceMarkers.js       portais dos checkpoints e a faixa do percurso no asfalto
  vehicles/
    vehicles.config.js     REGISTRO DE VEÍCULOS (modelo, peças, luzes, física, som)
    Vehicle.js             parte visual: monta o glTF, funde malhas estáticas, anima rodas/porta/luzes, body-kit e rodas trocadas
    TireModel.js           força do pneu: escorregamento longitudinal e lateral combinados, pico, queda e carga
    Differential.js        rotação das rodas de um eixo com diferencial aberto, blocante ou soldado
    WheelLibrary.js        biblioteca de rodas (rodas.glb), carregada sob demanda e compartilhada
    WheelSize.js           aro, medida do pneu e raio de cada eixo (o mesmo no desenho e na física)
    WheelSwap.js           monta, redimensiona e pinta a roda de cada eixo
    TireDesigns.js         modelos de pneu: malha com sulcos, desenho da banda e letras (só visual)
    TireHeat.js            calor de cada pneu, que manda na quantidade de fumaça
    Finishes.js            tipos de pintura (brilhante, fosca, metálica, perolizada), prateado, cromado e dourado
    CabinLight.js          luz interna do carro do jogador (no shader dos carros)
    GeometryLods.js        índices simplificados de cada malha (<modelo>.lod.bin), com os mesmos vértices
    CarBake.js             carro inteiro em poucas malhas (cores, brilho e luzes por vértice)
    CarLod.js              escolhe o nível de cada carro pelo erro na tela (jogador, outros jogadores, trânsito, vagas)
    Lens.js                lentes de farol e lanterna sem *transmission*
    VehicleController.js   estado do motorista: marcha, motor, faróis, setas, modo
  characters/              personagens 3D (jogador, outros jogadores, NPCs)
    Character.js           o personagem no jogo: andar, virar, entrar/sair do carro, sentar, gestos, IK
    CharacterAnimator.js   máquina de estados de animação (crossfade, locomoção pela velocidade real)
    CharacterModel.js      cópia do modelo com a aparência (1 material por regiões de roupa), LOD, acessórios
    CharacterLibrary.js    carrega uma vez os corpos e as animações (assets/characters)
    CharacterManager.js    atualiza todos por quadro: LOD e frequência de animação pela distância
    CharacterIK.js         IK de dois ossos (mãos no volante, pés nos pedais, aceno) e olhar
    ProceduralClips.js     animações geradas no jogo (danças, DJ, bartender, Guto com a cerveja), assadas uma vez
    Appearance.js          aparência aleatória (NPCs) ou pelo nome (jogadores)
  player/
    PlayerController.js    andar, abrir porta, entrar e sair
    FirstPersonController.js  movimento a pé relativo à câmera (base horizontal), giro suave do corpo, pulo e colisões
  environment/
    Environment.js         céu, neblina, reflexos, gramado
    Lighting.js            sol e sombras
    DayCycle.js            ciclo de dia e noite online (20 min, pelo relógio do servidor)
    World.js               mapa ativo: carrega sob demanda e descarta o anterior
    textures.js            texturas de canvas
    Showroom.js            estúdio dos menus (o carro girando, separado do cenário)
    effects/               marcas de pneu e fumaça (buffers e sprites reaproveitados)
    maps/
      maps.config.js       REGISTRO DE MAPAS
      TrackMap.js          circuito (voltas e recorde)
      CityMap.js           cidades (ruas, prédios, árvores, minimapa) e os extras de cada uma:
      city/Forest.js       anel de mata e cancelas (Salto)
      city/Tunnel.js       túnel entre os mapas (boca, tubo e morro)
      city/Coast.js        mar, areia, pier, barco, coqueiros, morros e farol (praia)
      city/FishMarket.js   peixaria (rua sorteada da praia): loja, toldo, balcão e ícone no mapa
      city/LakeWater.js    água dos lagos (ondas leves, cor pela profundidade) e a areia da prainha
      city/RoadNetwork.js  grafo de ruas, índice espacial e rotas A*
      city/GpsRoute.js     destino, linha da rota e marcador
      HighwayMap.js        Rodovia do Mar (ponte de 25 km, posto, trevos, retorno); as peças ficam em highway/
      highway/Interchange.js  trevo em desnível das cidades e da Ilha do Drift
      highway/Drift*.js    Ilha do Drift (complexo de drift):
        DriftLayout.js     TODAS as medidas: traçado, piso, arquibancadas, público, sólidos, vagas, rotas (sem Three.js)
        DriftCollision.js  colisão do carro (caixa) e do jogador com muros, blocos e postes (sem Three.js)
        DriftComplex.js    monta tudo, visibilidade por distância, visitas do trânsito, voltar à pista
        DriftKit.js        materiais, luz noturna, texturas, placas e montadores de malha
        DriftTrack.js      ilha, ruas, pista, zebras, marcas de pneu, muros, telas e cerca
        DriftGround.js     desgaste do chão no shader (borracha, manchas, terra, tinta gasta), concreto das muretas e folhagem
        DriftGreenery.js   árvores, palmeiras e touceiras de grama
        DriftStands.js     arquibancadas (malha por setor; assentos de verdade só nos 4 módulos mais perto)
        DriftCrowd.js      público instanciado em 3 níveis de detalhe, animado no shader, e os personagens da praça
        DriftFacilities.js pórtico, praça, torre, pátio das equipes, luzes, bandeiras, carros parados e telão
        DriftXmasTree.js   árvore de Natal do meio da pista
        DriftMap.js        a ilha no minimapa e no mapa em tela cheia
    club/                  Astral Night Club (Rua Sorocaba, Salto): entra pela porta, interior em cena própria
      ClubLayout.js        medidas, referencial do terreno, pisos, zonas das portas, colisão do interior
      ClubExterior.js      extra do CityMap: prédio, fachada, letreiro ASTRAL, calçada, estacionamento, totem
      ClubParking.js       carros estacionados à noite (sorteio por sessão, modelos do jogo instanciados)
      ClubInterior.js      interior: hall, pista de LED, palco/DJ/telão, bar, VIP, banheiros (Scene própria)
      ClubLighting.js      neon/emissivos do exterior (dia apagado, noite acesa) e as luzes do interior
      ClubInteraction.js   botões ENTRAR (calçada diante da porta) e SAIR (porta interna)
      ClubManager.js       liga tudo: prepara o interior por perto, transição, guarda/restaura a posição, abre à noite
      ClubNavigation.js    grafo de pontos de passagem do interior, caminhos e os lugares de cada atividade (sem Three.js)
      ClubCrowd.js         gente da boate: Guto e acompanhantes, DJ, bartender, pista e frequentadores
    workshop/              oficinas físicas: Auto Mecânica Pirapora (Salto) e Drift Garage (Ilha do Drift)
      WorkshopLayout.js    medidas, portão, elevador, zona do botão, sólidos (sem Three.js); createWorkshopFrame: o referencial de cada oficina
      WorkshopExterior.js  extra do CityMap: galpão, fachada e letreiro, pátio, elevador, bancada, pneus, escritório
      WorkshopMechanic.js  o mecânico e seus postos de trabalho
      WorkshopManager.js   ENTRAR NA OFICINA, carro até o elevador e de volta, câmera, luzes do serviço e o painel (serve à oficina do mapa ativo: map.workshop)
      DriftWorkshopLayout.js  Drift Garage: medidas, móveis e colisão (sem Three.js)
      DriftWorkshop.js     Drift Garage: galpão com dois boxes, recepção, elevadores, ferramentas, peças e o carro em montagem
    guru/DriftGuru.js      Guru do Drift: personagem, animações, nome e botão de conversa
    DisplayCars.js         carros parados com a aparência completa (vitrine da concessionária e boxes das garagens)
    dealer/                concessionária DRIFT BR MOTORS (Rua Belarmino Cerqueira César, Salto)
      DealerLayout.js      lugar, salão, balcão, vagas da vitrine, zona do vendedor, sólidos (sem Three.js)
      DealerExterior.js    extra do CityMap: salão de vidro, plataformas giratórias, balcão, letreiro, totem
      DealerManager.js     vitrine do dia (do servidor) exposta, vendedor e o botão FALAR COM O VENDEDOR
      DealerStock.js       vitrine de enfeite do modo offline (sem Three.js)
    garage/                garagens dos jogadores (3 em Salto, 3 na Enseada)
      GarageLayout.js      lugares (ids do servidor), galpão, zonas dos botões, saídas, interior e vagas (sem Three.js)
      GarageExterior.js    extra do CityMap: galpões com portão de enrolar animado, porta de pedestre, placa À VENDA
      GarageInterior.js    interior (Scene própria, igual nas 6): vagas pintadas, estantes, pneus, luzes, porta SAÍDA
      GarageManager.js     entrar a pé ou com o carro (guarda), carros nas vagas, sentar, partida, sair, carro guardado
    race/RaceStarts.js     extra do CityMap: pórticos de largada, linha e vagas do grid pintadas, luz do estado, ícone no mapa
    parking/               edifício-garagem VERTICAL PARK (Av. Vicente Leme dos Santos, Salto)
      ParkingLayout.js     medidas, andares, rampas, espiral, pisos por altura, paredes por andar, vagas e os percursos das provas (sem Three.js)
      ParkingStructure.js  extra do CityMap: concreto, lajes, rampas, espiral, LED/neon, placas, grafites, mirante, placar, carros estacionados
      ParkingTextures.js   texturas em canvas: concreto, faixas, marcas de pneu, grafites, placas, letreiro e placar
    residence/             casa do protagonista (Rua Mário Antunes dos Santos, Salto): prédio, escadaria e apartamento 4
      ResidenceLayout.js   lugar e referencial do lote, garagem, vagas, portões, sólidos e zonas dos botões (sem Three.js)
      ResidenceInteriorLayout.js  escadaria (pisos por andar, paredes) e planta do apartamento 4, móveis (sem Three.js)
      ResidenceExterior.js extra do CityMap: fachada, varandas, garagem com portões de grade, rampa, colisão do lote
      ResidenceStairwell.js  áreas comuns: corredor, escada em U de cerâmica, patamares e portas (Scene própria)
      PlayerApartment4.js  apartamento 4: sala, cozinha, área de serviço, banheiro e quarto (Scene própria)
      ResidenceMaterials.js / ResidenceInteriorGeometry.js  materiais e peças compartilhados dos interiores
      ResidenceInteraction.js  botões ABRIR/FECHAR PORTÃO, ENTRAR e SAIR conforme onde o jogador está
      ResidenceManager.js  liga tudo: interiores sob demanda, transições, guarda/restaura posição e câmera
  net/
    ApiClient.js           chamadas REST ao servidor (cookie de sessão)
    Session.js             perfil, catálogo e cálculo de preços (espelho do servidor)
    MultiplayerClient.js   WebSocket das salas
  multiplayer/
    RemotePlayers.js       outros jogadores: carro e personagem (interpolação, nomes, colisão)
  ui/
    Interface.js           telas: login, carro inicial, menu (Jogar, Ranking, Opções, Controles), pausa
    GaragePanel.js         painel da garagem à venda (compra) e aviso do modo offline
    RacePanel.js           painel da largada (percurso, prêmios, recordes, Correr) e do resultado da corrida
    ClassBadge.js          selo da classe e da nota do carro
    TransportPanel.js      painel do transporte de carros entre garagens: destino, carros e preço
    DealerPanel.js         painel da concessionária: vitrine do dia, raridade, tunados, escolha da garagem
    GuruPanel.js           avaliação do Guru do Drift
    Garage.js              painel da oficina física: pintura por peça/inteira, body-kit, rodas e suspensão, com prévia e carrinho
    Menu.js                opções e controles
    GamepadNavigator.js    foco e navegação das telas com o controle
    ActionWheel.js         roda de ações do controle
    PadHints.js            dicas de botões na tela e lista de comandos do controle
    PadDialogs.js          teclado e seletor de cor na tela, para o controle
    ...                    HUD, mostradores, mapa do GPS, botões de toque
  utils/                   constantes, matemática, helpers (DOM, storage, dispose)
  styles/                  main.css (base), interface.css (menus), menus.css (opções e GPS), hud.css, gamepad.css (controle)
server/                    back-end Spring Boot (pacote br.com.cargame: auth, garage, score, race, mp, config)
assets/
  models/vehicles/chevette/chevette.glb      modelos otimizados usados pelo jogo
  models/vehicles/saveiro/saveiro.glb
  models/wheels/rodas.glb                    biblioteca de rodas (as dos carros e as esportivas)
  characters/base/male.glb, female.glb       corpos dos personagens (gerados por tools/build_characters.mjs)
  characters/animations/humanoid.glb         animações compartilhadas (mesmo esqueleto)
  characters/npc/guto.glb                    Guto, dono da boate (carregado só perto dela; npm run npc:guto)
  characters/CREDITS.md                      origem, licença (CC0) e por que esses modelos
  maps/salto_de_pirapora/salto_de_pirapora.json
  (cada um com uma cópia .js, usada só no modo file://)
blender/
  chevette.blend           arquivo de trabalho do Chevette
  saveiro.blend            arquivo de trabalho da Saveiro (coleções Saveiro_G7 e Estudio)
  export/chevette.glb      exportação original do Blender (fonte do modelo otimizado)
  import/characters/       pacotes CC0 da Quaternius (só os arquivos usados), fonte dos personagens
  rodas.blend              biblioteca de rodas: um Empty "Roda_<id>" por modelo (roda esquerda, face de fora em +X)
  scripts/rodas_esportivas.py  modela as rodas esportivas (rodar com rodas.blend aberto)
  backups/                 versões anteriores do .blend
data/export.geojson        ruas do OpenStreetMap (fonte do mapa da cidade)
tools/
  optimize_glb.mjs         compressão Meshopt sem alterar a hierarquia
  build_vehicle_lods.mjs   níveis de detalhe dos carros e das rodas (npm run lods)
  embed_assets.py          gera as cópias .js para file://
  build_characters.mjs     roupas, cabelos, LOD, texturas e animações dos personagens (npm run characters)
  gerar_cidade.py          GeoJSON para o JSON do mapa
  gerar_praia.py           gera a Enseada do Sol (cidade de praia inventada)
  gerar_corridas.mjs       percursos das corridas de rua: rota pelas ruas, linha, checkpoints, prêmios e tempos de referência
  gerar_classes.mjs        classificação dos carros nas corridas, medida com a física (~1 min)
```

### Como as peças se ligam

`Game` cria os sistemas uma única vez. A cada quadro, na ordem:

1. física em passos fixos de 8,5 ms;
2. jogador a pé;
3. motor;
4. ações contextuais;
5. GPS;
6. marcas de pneu;
7. HUD;
8. áudio;
9. visual do veículo;
10. câmera;
11. render.

Os objetos passados a cada quadro são reaproveitados, para não alocar memória no laço.

## Física do drift

O carro é simulado por roda (`src/systems/PhysicsSystem.js`, `src/vehicles/TireModel.js` e `src/vehicles/Differential.js`). Não há "modo de derrapagem": o ângulo é o resultado das forças nos quatro pneus.

- **Força até o chão:** torque do motor × marcha × diferencial chega às rodas motrizes, que têm inércia e velocidade próprias. Com aderência elas acompanham o carro; com torque demais, giram mais rápido e patinam.
- **Pneu:** a força sai da diferença entre a velocidade da roda e a do carro (longitudinal) e do ângulo em que ela anda (lateral), somadas no mesmo círculo de atrito. Passa por um pico e cai aos poucos: uma roda que patina perde força de lado, e é isso que solta a traseira.
- **Peso:** acelerar, frear e virar transferem carga entre os eixos e entre os lados, com um pequeno atraso.
- **Diferencial:** as rodas de dentro e de fora giram diferente no aberto; o blocante passa torque para a que tem chão; soldado, as duas giram juntas. É uma peça da oficina (**Desempenho → Transmissão → Blocante do diferencial**).
- **Direção:** no teclado e no controle, o contra-esterço ganha curso com o ângulo e as rodas soltas seguem parte da derrapada, como o cáster de um carro de verdade. Nada alinha o carro sozinho.
- **Direção com volante:** o ângulo das rodas é proporcional ao da mão, somado ao que o cáster leva sozinho para o lado da derrapada (num carro de verdade o volante gira na mão do piloto; aqui o jogo não consegue girá-lo). Acima de ~30 km/h o cáster também resiste quando a mão leva as rodas para além da direção do movimento (`HOLD`), e por isso a força da frente se inverte aos poucos, ao longo do volante, e o carro mantém a inércia. Pouco contra-esterço deixa o ângulo crescer até rodar; demais joga o carro para o outro lado. `test/WheelDrift.test.js` dirige com um piloto de reflexos humanos (150 ms de atraso, mãos a 800°/s).
- **Borboleta do acelerador:** com pouco pedal o motor perde força conforme o giro sobe. Por isso o pé controla a velocidade em que as rodas patinam, e não só se elas patinam ou não. É o que permite dosar um zerinho.
- **Ângulo de esterço:** cada carro tem o seu (`steerLock`, de 34° a 42°). O kit da oficina (**Estética → Suspensão e direção**) acrescenta 8° ou 17°. A largura do pneu de cada eixo também muda a aderência dele.
- **Modo normal × drift:** pneus e forças são os mesmos. O normal liga o controle de tração e o de estabilidade (que freia rodas de um lado); o drift desliga os dois.

**Como fazer drift:** carros fortes de tração traseira (Mustang RTR) soltam a traseira só com o acelerador em 2ª ou 3ª. Nos fracos (Chevette original) é preciso embalo e o freio de mão ou um pêndulo (virar para um lado e voltar de uma vez), e o drift dura pouco; turbo, blocante, freio de mão hidráulico e pneu de drift mudam isso. Mais acelerador abre o ângulo, aliviar recupera, e o contra-esterço segura.

**Zerinho (Chevette preparado, modo drift, 1ª):** vire tudo, acelere fundo e, ao passar de uns 12 km/h, dê um toque no freio de mão. Quando a traseira soltar, traga o volante para perto do centro e segure no pé. Mais pé e menos volante para dentro abrem o círculo; menos pé e mais volante fecham. Para sair, solte o acelerador e contra-esterce.

**Ajustes:** pico, queda e aderência do pneu ficam no topo de `TireModel.js`; curso do volante, cáster, ABS, TC, ESC e atraso de carga, no topo de `PhysicsSystem.js`; o equilíbrio de cada carro, em `vehicles.config.js`; as peças, em `ChassisParts.js`. Depois de mudar, rode `node --test test/DriftPhysics.test.js test/WheelDrift.test.js`, `node tools/gerar_corridas.mjs` e `node tools/gerar_classes.mjs`.

**Nota do Guru** (`src/vehicles/DriftAdvisor.js`): potência e torque 15, peso/potência 10, tração e diferencial 20, pneus 15, direção 15, suspensão 15, câmbio, embreagem e freio de mão 10. Os pesos ficam em `DRIFT_WEIGHTS` e as curvas em `SCORE`. Cada recomendação é uma peça da loja "instalada" numa cópia da configuração: só aparece se a nota subir. Teste: `test/DriftGuru.test.js`.

## Adicionar um veículo

1. **Modelo.** Exporte o carro do Blender para `blender/export/<id>.glb`, com os mesmos tipos de peça do Chevette: 4 rodas, volante e as peças da porta do motorista. Os nomes dos objetos e materiais são livres, porque são informados na configuração.
2. **Compressão.** Rode `node tools/optimize_glb.mjs blender/export/<id>.glb assets/models/vehicles/<id>/<id>.glb`. Em seguida, rode `npm run lods` (níveis de detalhe) e `npm run embed`.
3. **Registro.** Copie a entrada `chevette` em `src/vehicles/vehicles.config.js` com um novo id e ajuste:
   - `model`;
   - `paintMaterial` e `colors`;
   - os nomes das peças: `wheels`, `steeringWheel` e `door.parts`;
   - `door.hinge`;
   - `lights`;
   - `cockpitCamera` e `driverSeat`;
   - `bodyHalfSize` e `tireContacts`;
   - `physics`: massa, entre-eixos, relações de marcha, torque etc.; `diff` (blocante: `preload`, `power`, `coast`; sem ele, aberto), `tireWidth` (`[dianteiro, traseiro]` em mm, quando são diferentes) e `rollFront` (parte da rolagem na dianteira) definem o equilíbrio do carro. A tração vem de `tuning.drivetrain` (`FWD`, `RWD` ou `AWD`, com `physics.awdFront`);
   - `sound`;
   - `suspension.maxDrop`: quanto o carro pode ser rebaixado (Menu → Opções → Rebaixamento), medido entre o topo do pneu e a caixa de roda;
   - `bodyKit` (opcional): para cada peça, os objetos do modelo que aparecem quando ela está instalada (`objects`), as peças originais que somem no lugar dela (`replaces`) e de qual peça pintável ela copia a cor (`paintFrom`). Nome e preço ficam em `server/src/main/resources/catalog.json` (`bodyKit`, com os mesmos ids); `group` (opcional) junta peças que são opções da mesma coisa, e só uma delas fica instalada por vez (hoje, `aerofolio` e `aerofolio_classico`). Chevette, Civic e Astra usam os mesmos ids de peça (`aerofolio`, `aerofolio_classico`, `parachoque_dianteiro`, `parachoque_traseiro`, `saias`), cada um com seus próprios objetos `Kit_*` no modelo e seus preços. As peças do Civic e do Astra são geradas por `blender/scripts/importados/body_kit.py`: com o `.blend` do carro aberto, rode `run('civic_cupe')` ou `run('astra')` (`partes=('aerofolio_classico',)` refaz só uma peça; o clássico do Astra vem de `aerofolio_astra` (modelo `astra_g` em `CARROS`), os outros de `aerofolio_classico`; no `chevette` o script só cria o aerofólio clássico, as outras peças dele vieram de antes) e o script mede a carroceria com raios, constrói cada peça colada nela (para-choques que seguem o contorno do original, saias que seguem a lateral, aerofólio assentado na tampa do porta-malas) e exporta o GLB em `blender/export/`. Depois `npm run optimize:civic` (ou `optimize:astra`), `npm run lods`, `npm run embed` e `npm run build`.
4. **Uso.** O carro aparece sozinho em Menu → Carro (um botão por entrada do registro). A troca carrega o modelo sob demanda, mantém o carro no mesmo lugar e o jogador sentado, e libera o modelo anterior da memória. A escolha fica salva (`opts.car`). Na exportação do Blender, selecione só a coleção do carro, sem estúdio, luzes ou câmeras.
5. **Build.** Rode `npm run build`.

Nenhum outro arquivo precisa mudar: física, câmera, porta, luzes e colisões leem tudo da configuração.

## Adicionar um mapa

1. **Classe.** Crie uma classe em `src/environment/maps/` com a mesma interface de `TrackMap`/`CityMap`:
   - `static create(assets, config)`;
   - `group`, `id`, `fogFar`, `groundScale`, `bodyClass`;
   - `isOnRoad`, `surfaceUnder`, `forEachObstacleNear`, `collideVehicle`, `collideBody`;
   - `spawn`, `updateProgress`, `resetLaps`, `shiftTimers`, `timerText`;
   - `drawMinimap`, `setNight`, `dispose`;
   - `gps`, opcional, para ter o mapa em tela cheia.
2. **Dados.** Se o mapa usa dados externos, coloque-os em `assets/maps/<id>/` e carregue com `assets.loadJSON(config.data)`. Depois rode `npm run embed`.
3. **Registro.** Registre o mapa em `src/environment/maps/maps.config.js`. Para aparecer no menu, adicione o botão em `#o-map` (`index.html`) e o id em `Menu`/`Settings`.

## Rádio e música das pistas

Cada pista tem uma música própria, em quatro versões: são as estações do rádio (Originais, Phonk, Phonk pesado e Batidão). Em Opções o jogador escolhe a estação (ou todas misturadas) e a música: a da pista, que só toca nas pistas, uma específica ou aleatória, que tocam também dentro do carro. De fábrica vem tudo misturado e aleatório. Teclas `,` (estação) e `.` (próxima música), ou a página Rádio da roda de ações.
Elas são compostas por código (`tools/musicas/musicas.py`; remixes phonk em `remixes.py`, gravados em `assets/music/phonk`; segunda leva, mais agressiva, em `pesados.py`, gravada em `assets/music/phonk_pesado`, e a versão batidão dela (pancada curta, sem 808 comprido) em `assets/music/phonk_batidao`):

```
python tools/musicas/gerar.py <pasta dos wav> [--phonk | --pesado | --batidao] [nome ...]
blender -b --factory-startup -P tools/musicas/mp3.py -- <pasta dos wav> assets/music
```

Pista nova: uma função em `musicas.py` com o id dela, os remixes em `remixes.py` e `pesados.py`, o nome em `TRACK_MUSIC` (`src/systems/MusicSystem.js`) e, se não for uma arena, o lugar em `musicAt`.

## Adicionar uma roda

1. Em `blender/rodas.blend`, crie um Empty `Roda_<id>` com as malhas da roda como filhas: roda do lado esquerdo do carro, eixo no X, face de fora virada para +X, cubo na origem (o tamanho não importa: no jogo ela é ajustada ao pneu de cada carro). As esportivas são geradas por `blender/scripts/rodas_esportivas.py`.
2. Exporte o glTF binário para `blender/export/rodas.glb` e rode `npm run optimize:rodas`, `npm run lods` e `npm run embed`.
3. Coloque a roda em `wheels` no `server/src/main/resources/catalog.json` (`{id, name, price}`; `fromCar` se for a original de um carro). Para a cor do aro funcionar, o material principal dele se chama `Aro_…`.

## Atualizar o modelo do Chevette

1. No Blender, abra `blender/chevette.blend`.
2. Exporte o glTF binário para `blender/export/chevette.glb`.
3. Rode:

```powershell
npm run assets
```

## Memória e desempenho

- **Modelo:** 6,6 MB → 2,2 MB com Meshopt. As normais são quantizadas em 10 bits. As posições ficam em float para preservar as transformações das rodas, do volante e da porta. A hierarquia, os nomes e os materiais foram verificados como idênticos ao original. Draco não foi usado: comprime menos que Meshopt para o tamanho do decodificador e exigiria um WASM extra.
- **Carros:** cada carro tem 5 níveis de detalhe (`vehicles/CarLod.js`). Um nível só entra quando a maior diferença dele para o modelo original fica abaixo de um terço de pixel, na resolução e no zoom do momento; de perto, a imagem é a mesma. O carro é desenhado em poucas malhas (`CarBake.js`) e volta ao modelo completo com uma porta aberta, quando a aparência muda e com a câmera dentro do carro de outra pessoa. Vale para o carro do jogador, os outros jogadores, o trânsito, os rivais, as vitrines e os estacionados. Os níveis ficam em `<modelo>.lod.bin`; sem esse arquivo (ou se ele não combinar com o `.glb`), o jogo usa o modelo completo. Números em [docs/desempenho/06-otimizacao-geral.md](docs/desempenho/06-otimizacao-geral.md).
- **Número de luzes:** tem de ser igual nas três passadas e constante durante o jogo. Quando muda, o Three.js reavalia o shader de todos os materiais. Luz que só vale para os carros entra por `addVehicleLight()` (`core/VehicleLights.js`), e a dos restaurantes é calculada nos próprios materiais (`environment/RoomLight.js`). Material transparente com `DoubleSide` leva `forceSinglePass: true`; sem isso é desenhado duas vezes. Nenhum material do mapa usa `transmission`: ela redesenha a cena inteira.
- **Shaders:** compilam em paralelo na tela de carregamento (`Game.prewarmShaders()`), com faróis acesos e apagados, e a partida espera por eles.
- **Montagem do mapa:** em blocos curtos, com pausas para o navegador responder.
- **Jogo pausado ou com o mapa em tela cheia:** 30 quadros por segundo.
- **Prédios e árvores da cidade** usam `InstancedMesh`. As peças estáticas do modelo completo do carro são fundidas por material.
- **Trânsito urbano:** até 8 carros reutilizados em pool, inicialmente distribuídos entre 45 e 180 m do jogador, com modelos compartilhados e vidros sem *transmission*. A configuração fica em `TRAFFIC` (`src/systems/TrafficSystem.js`); a IA reduz a frequência conforme a distância, segue o grafo de ruas e considera os semáforos existentes.
- **Carregamento sob demanda:** o mapa da cidade só é baixado quando escolhido. Ao trocar de mapa, o anterior é descartado (geometrias, materiais, texturas) e seus dados saem do cache. No modo `file://`, o script injetado e o registro em `window` são apagados depois do uso.
- **Efeitos:** fumaça e marcas de pneu usam pools e buffers circulares fixos.
- **Renderização em passadas:** o mapa de sombra é desenhado numa passada 0 (câmera-sonda com todas as camadas), depois o cenário e, por último, o carro (camada `VEHICLE`), com luzes próprias e sem o desfoque de velocidade. As camadas estão em `RENDER_LAYERS` (`src/utils/Constants.js`).
- **Cidade em regiões de 400 m** (`city/ChunkGrid.js`): o que fica além da neblina total não é desenhado, e no LOD distante somem troncos e faixas. Só as instâncias num raio de 100 m do jogador entram no mapa de sombra (`city/ShadowCasters.js`).
- **Personagens:** um só modelo de cada corpo e uma só biblioteca de animações na memória (cada personagem é uma cópia leve, com esqueleto próprio e geometria/texturas compartilhadas). Corpo, LOD e cabelo de cada um usam o mesmo esqueleto; o corpo é uma chamada de desenho (as roupas são regiões de um material só). Pela distância: olhos e sobrancelhas só até 18 m, corpo simplificado além de 45 m, nada além de 170 m (ou da distância de visão); a animação roda todo quadro até 35 m, a cada 2–4 quadros mais longe e a cada 6 fora da tela. A sombra vem sempre do corpo simplificado. Não há instancing: o Three.js não instancia malhas com esqueleto. Números em [docs/desempenho/03-personagens.md](docs/desempenho/03-personagens.md).
- **Ilha do Drift:** o que é fixo vira uma malha por região; árvores, pneus, assentos e público são instanciados. O público (~1.400 pessoas nas arquibancadas) tem três níveis de detalhe pela distância e é animado no shader; só até 6 personagens completos ficam ativos na praça, por perto. As árvores longe da câmera usam uma versão simples. As luzes da noite são pintadas nos materiais (nenhuma luz a mais no cenário), e detalhes, mobiliário e carros em exposição somem com a distância. Malhas que trocam de instâncias usam a esfera do complexo, e não `frustumCulled = false`, para não serem desenhadas de novo na passada de sombra. Números em [docs/desempenho/05-ilha-do-drift.md](docs/desempenho/05-ilha-do-drift.md). Os carros do encontro (`DriftParked.js`) são fundidos uma vez por estilo e divididos entre os iguais, com nível de detalhe próprio; os shaders são compilados em segundo plano antes de aparecerem.
- **Opções gráficas** (Menu → Opções): predefinições Baixa/Média/Alta em `GRAPHICS_PRESETS` (`src/utils/Constants.js`), mais ajustes de sombras, resolução e distância.
- **Diagnóstico:** `F3` (ou Opções → Painel de desempenho) mostra FPS (agora, média e 1 % pior), tempos de CPU/GPU, gargalo, draw calls e triângulos por passada, veículos, jogadores, pessoas, luzes e objetos em cena, shaders reavaliados e memória (vídeo e JavaScript). Fechado, não mede nada disso.
- **Benchmark reproduzível:** abra `index.html?bench=salto`, `?bench=salto&noite=1` ou `?bench=circuito`.
- **Superfícies, árvores e sombras:** todos os mapas usam a mesma base: `environment/surfaces.js` (desgaste pelo ruído comum: `surface(material, tipo)` e `weather(grupo)`), `environment/flora.js` (`TreeField`: árvores em três níveis de detalhe) e a sombra do sol em dois alcances (`environment/shadowChunks.js`). Um cenário novo deve usar essas peças em vez de criar materiais e árvores próprios. Números em [docs/desempenho/08-atualizacao-grafica.md](docs/desempenho/08-atualizacao-grafica.md).
- **Relatórios:** detalhes e números em [docs/desempenho](docs/desempenho/01-auditoria.md).

## Créditos

Ruas de Salto de Pirapora: © colaboradores do OpenStreetMap (ODbL). Casas e prédios são genéricos. A Enseada do Sol e as ruas dela são inventadas. Civic Cupê 1996: "Honda Civic (Mk6) coupe 1996" de Nieve5677 (CC-BY-4.0, https://sketchfab.com/3d-models/honda-civic-mk6-coupe-1996-1860f7cc43544306a4148ba5953cfac4). Porsche 911 Turbo 1975: "Porsche 911 (930) Turbo 1975" de Lexyc16 (CC-BY-4.0, https://sketchfab.com/3d-models/porsche-911-930-turbo-1975-de1ffd344c41481892511f7fd332c136). Os dois foram alterados para o jogo (escala, peças separadas, materiais das luzes; no Civic, rodas simplificadas e o retrovisor direito espelhado do esquerdo; no Porsche, interior e forro novos) pelos scripts de `blender/scripts/importados/`. Mustang GT RTR 2015: "2015 Ford Mustang RTR" de Ddiaz Design (CC-BY-NC-SA-4.0, https://sketchfab.com/3d-models/2015-ford-mustang-rtr-6ceaeec6654848a48fdabc44de53fddc). Golf GTI 2014: "VW Golf GTi MK7 | www.vecarz.com" de vecarz (CC-BY-NC-4.0, https://sketchfab.com/3d-models/vw-golf-gti-mk7-wwwvecarzcom-60c87f48ba28491c9748a083371fd8ce). Atenção: as licenças desses dois (NC) não permitem uso comercial; se o jogo for vendido, eles precisam sair ou ser trocados. Gol G5 1.6: "VW+GOL+G5" de vinishows-1753d1 (CC-BY-4.0, https://sketchfab.com/3d-models/vwgolg5-aeb6f3a944184ec78cc0dc1e1bb69107). Astra Sedã 2.0: "02 Chevrolet Astra" de foxcgi (CC-BY-4.0, https://sketchfab.com/3d-models/02-chevrolet-astra-4dbf081570584f6d911fa6e009d35234). Esses quatro também foram alterados (escala real, peças separadas para portas, pintura e luzes, rodas endireitadas, malhas simplificadas) pelos scripts de `blender/scripts/importados/`. Escort XR3 1986: "1986 Ford Escort XR3" de Ezo (CC-BY-4.0, https://sketchfab.com/3d-models/1986-ford-escort-xr3-69eb711566834234b5dfbde3c6d4ee0a), alterado por `escort_xr3.py` (peças separadas, faixas laterais refeitas para aceitar qualquer cor) e com interior novo, modelado em `escort_interior.py`. Civic Type R 2023: "2023 Honda Civic Type R" de Ddiaz Design (CC-BY-NC-SA-4.0, https://sketchfab.com/3d-models/2023-honda-civic-type-r-8c9484184a2b4254aafd67418b8c18db), alterado por `civic_type_r.py` (escala real, peças separadas, luzes, malhas simplificadas); como a do Mustang RTR e a do Golf, a licença dele (NC) não permite uso comercial. Caminhão Actros com carreta prancha: "Mercedes Actros com semi-reboque prancha carrega" de LuizZed36 (CC-BY-4.0, Sketchfab), alterado para o jogo (cavalo e carreta separados em dois modelos, rodas como peças próprias, escala real) por `tools/build_caminhao.mjs` (`npm run import:actros`). Lancha: "Speedboat" de tevy.dev (CC0), com as texturas convertidas por `tools/import_boat.mjs` (`npm run import:boat`). Personagens e animações: Universal Base Characters e Universal Animation Library, de Quaternius (CC0) — detalhes em [assets/characters/CREDITS.md](assets/characters/CREDITS.md). O Guto é o modelo próprio fornecido para o jogo (`GUTO.glb`), com a aparência original; o arquivo veio em escala reduzida (~1,12 m) e o jogo o aumenta por igual nos três eixos até 1,76 m, sem mudar proporções. Motos (CC-BY-4.0, Sketchfab): "Generic Scooter" de tonielpro520, "Scooter" de TiqKai, "Harley-Davidson Seventy-Two" de Alex.Ka, "Harley Davidson Fatboy 1990" de ProfMusanches e "Yamaha YZF-R1 (Race)" de dragos12_, adaptadas para o jogo.
