# Personagens 3D: desempenho antes e depois

Troca dos personagens de caixas pelos humanoides animados (Quaternius, CC0; ver
`assets/characters/CREDITS.md`). Medido com o benchmark determinístico (`index.html?bench=salto`: mesmo
trajeto na cidade, passo fixo de 1/60 s, 600 quadros + 60 de aquecimento), na mesma máquina
(AMD Radeon integrada, ANGLE/Direct3D 11), com os quadros avançados um a um.

## Cena do benchmark (o motorista e o carro)

| | antes (caixas) | depois (humanoide) |
|---|---|---|
| CPU por quadro (média) | 1,11 ms | 1,26 ms |
| CPU p95 | 1,5 ms | 1,9 ms |
| — atualização do mundo | 0,18 ms | 0,29 ms |
| — render (CPU) | 0,90 ms | 0,94 ms |
| GPU por quadro | 2,34 ms | 2,22 ms |
| Chamadas de desenho | 96 | 91 |
| Triângulos | 101 mil | 105 mil |

O personagem novo custa ~0,15 ms de CPU (animação + IK das mãos e dos pés) e não pesa na GPU. Ele faz
menos chamadas de desenho que o de caixas (que tinha uma malha por bloco). Entre execuções iguais a GPU
varia ~0,3 ms, então a diferença de GPU está dentro do ruído.

## Teste de carga: +20 NPCs andando perto da câmera

Pior caso: os 20 a menos de 25 m (todos no nível completo, animando todo quadro, com sombra).

| | primeira versão | versão final |
|---|---|---|
| CPU por quadro | 12,6 ms | 3,1 ms |
| — render (CPU) | 9,9 ms | 2,0 ms |
| GPU por quadro | 11,0 ms | 2,8 ms |
| Chamadas de desenho | 185 | 148 |
| Triângulos | 589 mil | 364 mil |

O que mudou entre as duas:

1. **Um esqueleto por personagem.** A cópia do modelo dava um esqueleto a cada malha (corpo, LOD, cabelo,
   olhos, sobrancelhas): 5 conjuntos de matrizes calculados e enviados à GPU por personagem, em cada passada
   (sombra e imagem). Agora todas as malhas do personagem usam o mesmo esqueleto. Foi o maior ganho.
2. **Sombra pelo corpo simplificado.** O corpo completo (12,5 mil triângulos) não projeta sombra; quem
   projeta é o LOD1 (3,8 mil), invisível na imagem (camada `SHADOW_ONLY`). A silhueta da sombra é a mesma.
3. **Olhos e sobrancelhas só até 18 m** e corpo simplificado a partir de 45 m.

Com isso, 20 NPCs extras somam ~1,9 ms de CPU e ~0,6 ms de GPU por quadro nessa máquina.

## Rede

Cada cliente só envia o estado quando algo muda (até 12 vezes por segundo); parado, 2 vezes por segundo.
A pé o pacote tem 8 números (carro estacionado + pessoa) em vez de 9, e o estado de animação vai nos bits de
`f` (a pé, no ar, porta aberta, escondido): nenhuma mensagem nova no protocolo e nada a mudar no servidor
(que aceita até 12 números por pacote).
