# 05 — Estrada, terreno e colisões

## Objetivo

Transformar um eixo em estrada dirigível, com terreno em volta e contato fiel ao que se vê.

- **Resultado observável:** uma rota de 20 km com curvas inclinadas, morros, pontes e um túnel, sem degrau nas emendas.
- **Dependências:** [03](03-conducao-e-camera.md#consulta-do-piso), [04](04-mundo-deterministico-e-persistencia.md#sorteio-e-bordas).
- **Decisões aplicáveis:** [D04](decisoes.md#d04), [D06](decisoes.md#d06), [D07](decisoes.md#d07), [D09](decisoes.md#d09).

## Situação

- **Já existe:** shader do piso com asfalto fotografado, faixas pintadas e fusão com o horizonte (`src/render/Ground.ts`); contrato de colisores no `PhysicsWorld`, sem malha nem campo de altura.
- **Reaproveita:** o material do asfalto, as sombras e o contrato da física, ampliado.
- **Muda:** o plano de 2 km é substituído. As coordenadas do desenho da pista passam a ser `s` e `d`.
- **Fica fora:** cidades densas, trilhas fora de estrada e destruição.

## Solução

**Eixo primeiro, terreno depois.** O relevo regional sugere por onde passar, a via define a forma exata e o terreno se ajusta a ela.

| Alternativa | Avaliação |
| --- | --- |
| Ruído puro, com a estrada pintada sobre ele | Curvas e inclinações imprevisíveis; ruim de dirigir |
| Só peças modulares prontas | Boa qualidade, repetição visível em poucos minutos |
| **Curva contínua + peças autorais pontuais** | **Escolhida.** Via variada, com pontes, mirantes e entradas feitos à mão |

## Grade e trechos

| | Trecho | Célula |
| --- | --- | --- |
| Forma | 256 m ao longo de `s` | quadrado de 128 m |
| Contém | pista, faixas, acostamento, defensas, pontes, túneis, placas | terreno, vegetação, rochas |
| Resolução física | 2 m em `s`, 17 colunas em `d` | grade de 2 m, 65 × 65 alturas |
| Dono de um objeto | trecho que contém seu `s` | célula que contém seu ponto de apoio |

Um trecho atravessa várias células e uma célula pode receber mais de uma via. A relação é calculada pelo traçado, nunca guardada como igualdade entre índices.

## Algoritmo

1. **Relevo regional.** Soma de poucas escalas de ruído sobre inteiros: 8 km (serras), 2 km (morros), 400 m (ondulação). O ambiente muda a amplitude.
2. **Traçado.**
   - *Rota do atlas:* busca de caminho entre os dois nós numa grade de 64 m, com custo para inclinação, curva fechada, água e reserva de outras rotas. Roda na [ferramenta de publicação](04-mundo-deterministico-e-persistencia.md#tarefas) e o resultado vai para o manifesto. O destino é alcançado por construção.
   - *Jornada:* a cada 64 m, escolher entre sete direções a de menor custo, olhando 512 m à frente, com o sorteio do ramal e dentro do [rumo permitido](04-mundo-deterministico-e-persistencia.md#jornada).
3. **Curva.** B-spline cúbica uniforme pelos pontos. A curvatura é contínua, então o volante nunca precisa saltar.
4. **Comprimento.** Tabela de `s` por passos de 2 m, somada com raiz quadrada.
5. **Correção de raio.** Onde a curva fica mais fechada que o permitido, afastar os pontos vizinhos, com número fixo de repetições.
6. **Perfil vertical.** Amostrar o relevo no eixo, suavizar, limitar inclinação e raio de crista.
7. **Superelevação.** Inclinar a pista conforme a curvatura, com transição mínima de 40 m.
8. **Seção.** Largura, faixas, acostamento e valeta, com alargamento em curva fechada.
9. **Estruturas.** Uma por vaga de 2.048 m, alternando ponte e túnel por sorteio. O traçado não muda: é o terreno em volta que ganha um vale sob a ponte ou um morro sobre o túnel, e a estrutura vai de onde o vão passa da altura mínima até onde volta a ela, em passos de 16 m. A regra anterior (aterro acima de 8 m vira ponte, corte acima de 15 m vira túnel) quase não acontecia: o perfil da via segue o relevo de propósito, para ser bom de dirigir.
10. **Terreno.** Em cada ponto da célula, misturar a altura natural com a da via mais próxima: dentro da seção, vale a via; até 60 m depois do acostamento, talude com inclinação máxima de 1:1,5 e retorno suave ao natural.
11. **Superfícies.** Pesos de material por ponto ([07](07-biomas-e-jornadas.md#superfícies)).
12. **Objetos.** Candidatos numa grade com deslocamento sorteado, recusados se estiverem na faixa livre da via, sob ponte ou em inclinação forte.
13. **Arredondar e assinar.** Inteiros e [impressão digital](04-mundo-deterministico-e-persistencia.md#divergência).
14. **Construir.** Malha visual, consulta do piso e colisores, todos a partir dos mesmos inteiros.

Os passos 1 a 3 cobrem a rota ou um bom pedaço à frente e são baratos. Do 4 em diante, cada trecho ou célula é independente.

### Tipos de via

Valores iniciais. Raio calculado por `v² / (g × (demanda lateral + superelevação))`, com superelevação de 6%.

| Via | Velocidade de projeto | Demanda lateral | Raio mínimo | Inclinação máxima | Faixas | Visibilidade mínima |
| --- | --- | --- | --- | --- | --- | --- |
| Serra | 60 km/h | 0,30 g | 80 m | 10% | 2 × 3,25 m | 50 m |
| Estrada | 110 km/h | 0,18 g | 400 m | 7% | 2 × 3,5 m | 120 m |
| Rodovia | 160 km/h | 0,15 g | 960 m | 5% | 4 × 3,75 m | 215 m |

- **Visibilidade:** distância de 2 s de reação mais frenagem a 0,8 g. Em curva, o corte do terreno e a vegetação recuam para respeitá-la.
- **Crista:** raio vertical mínimo de `v² / (0,4 g)` na velocidade de projeto. Saltos só em pontos autorais.
- São limites de conforto da estrada. O jogador pode andar acima deles; é aí que mora o desafio.

### Qualidade do traçado

Uma jornada é recusada e sorteada de novo, trecho a trecho, se quebrar uma regra:

- reta acima de 800 m na estrada ou 1.500 m na rodovia;
- menos de uma curva perceptível por quilômetro;
- mais de três curvas seguidas para o mesmo lado;
- ponto de interesse (mirante, ponte, túnel, posto, formação rochosa) mais distante que 4 km do anterior;
- a mesma peça autoral duas vezes em 10 km.

### Interseções

- Um cruzamento é um **nó** com área própria, de raio 128 m, montado por peça autoral adaptada à altura do terreno. As vias terminam na borda dessa área com direção, largura e inclinação combinadas.
- Bifurcação de jornada usa a mesma peça, com duas saídas.
- Cruzamento em desnível: cada via mantém sua faixa de altura e o terreno se molda à de baixo. A de cima é sempre ponte.

## Contato

Ordem de prioridade quando há mais de um piso no mesmo ponto: nó, via, terreno. Entre superfícies sobrepostas, a consulta devolve a mais alta que não passe de `maxY`, como define [`SurfaceProbe`](03-conducao-e-camera.md#consulta-do-piso).

| Elemento | Consulta da roda | Colisor do Rapier | Motivo |
| --- | --- | --- | --- |
| Pista e acostamento | Interpolação na grade do trecho | Malha estática com `FIX_INTERNAL_EDGES` | O chassi só toca em caso de capotagem ou fim de curso |
| Terreno | Interpolação na grade da célula | Campo de altura, também com a correção de arestas | Barato e regular |
| Ponte | Grade do trecho | Malha estática no tabuleiro, caixas nas laterais | Campo de altura não aceita dois pisos no mesmo ponto |
| Túnel | Grade do trecho | Malha estática simples nas paredes | Idem; o terreno abre um buraco na boca |
| Defensa | — | Caixas alongadas por segmento de 8 m | Deslizar sem prender |
| Árvore, poste, placa | — | Cápsula ou cilindro | Formato simples |
| Bairro e peças autorais | Raio contra malha marcada como piso | Malha e caixas | Geometria livre |

- **Desenho × física:** o contato usa sempre a grade de 2 m, seja qual for o nível de detalhe na tela. Até 128 m do carro, a malha visual usa a mesma grade; o detalhe simplificado só começa além disso.
- **Emendas:** vértices de borda iguais pelos dois lados; nenhuma malha de colisão se sobrepõe à vizinha; a defensa pertence ao trecho em que começa.
- **Colisão rápida:** o chassi liga detecção contínua. Ela só importa contra objetos finos, porque as rodas não dependem dela.

**Alternativa em caso de falha da D04:** raio contra as mesmas malhas estáticas, já presentes para o chassi.

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T05.1 | Relevo regional e ruído sobre inteiros | T04.2 | M | `src/world/terrain/` (novo) |
| T05.2 | Eixo: pontos, curva, `s`, raio, perfil e superelevação | T05.1 | G | `src/world/road/` (novo) |
| T05.3 | Consulta do piso da estrada | T05.2, T03.2 | M | `src/world/road/` (novo) |
| T05.4 | Terreno moldado à via, superfícies e arredondamento | T05.2 | G | `src/world/terrain/` (novo) |
| T05.5 | Campo de altura no contrato da física (a malha estática entrou na T03.1) | T05.4 | M | `src/physics/PhysicsWorld.ts`, `src/physics/RapierPhysicsWorld.ts` |
| T05.6 | Pontes, túneis, defensas e nós | T05.4, T05.5 | G | `src/world/structures/` (novo) |
| T05.7 | Malhas e materiais da pista e do terreno | T05.4 | G | `src/render/Ground.ts`, `src/render/world/` (novo) |
| T05.8 | Avaliar 10 seeds com pessoas e ajustar regras de qualidade | T05.7, T06.3 | M | `src/world/road/` |
| T05.9 | **Prova:** medir tempo e tamanho de gerar um trecho e suas células em EQ-A e EQ-B | T05.4 | P | `test/` |

## Andamento

**Relevo mais forte, 2027-01-02**, nas duas estradas sem fim: ladeiras, vales, dunas e serras no horizonte. Código em `src/world/road/Hills.ts`, `src/world/terrain/Dunes.ts`, `src/world/terrain/Mountains.ts` e `src/render/MountainRange.ts`.

- **Ladeiras:** uma a cada 3,5 km em média, a maioria com 10 a 24 m de altura, nunca nos primeiros 2 km nem junto de ponte ou túnel. Limites totais: rampa de 13% e raio de 600 m na estrada; 10% e 700 m na rodovia (no resto da via, 7% e 1400 m; 4,5% e 5000 m).
- **Sem decolar:** os dois carros com todas as peças de corrida, de 144 a 320 km/h, não tiraram roda do chão em nenhuma crista. Na rodovia do deserto, a carga mínima nos pneus ficou entre 52% e 92% do peso.
- **Dunas:** transversais, com vento fixo, barlavento longo e face de avalanche de até ~35°, no máximo 21 m. Cobrem cerca de metade do deserto.
- **Serras:** uma chamada de desenho, ~13 mil triângulos, ~0,05 ms de placa de vídeo em EQ-A (Ultra, ligando e desligando na mesma cena). São montadas aos poucos, 200 pontos por quadro.
- **Custo total em EQ-A (Ultra, 1080p, menor de 14 medições, antes → depois):** campo 5,7 → 5,7 ms, deserto 4,0 → 4,0, floresta 7,6 → 7,6, rodovia 5,2 → 5,1. Gerar o terreno do deserto custa ~30% a mais, dentro dos mesmos 2 ms por quadro.

**T05.6 implementada sem bifurcações, 2027-01-01**, nas duas estradas sem fim. Código em `src/world/structures`, `src/render/structureMaterial.ts` e `src/render/tunnelLight.ts`.

- **Colisão:** a via das estruturas, as muretas, as paredes, os pilares e os guarda-corpos são caixas de 8 m; as rodas seguem na consulta analítica. Trocar a malha da via por caixas baixou o passo da física no túnel de 1,2 para 1,0 ms (mediana).
- **Luz:** sem lâmpadas de verdade no Three.js. O shader de cada material sabe quanto falta de luz do dia e soma seis lâmpadas próximas, calculadas pelo lugar na via. A sombra do carro sai da mesma conta.
- **Custo em EQ-A (1080p, Média):** ponte 3,4 ms, túnel com trânsito intenso 4,6 ms; os lugares sem estrutura ficaram iguais aos de antes.
- **Dois pisos no mesmo lugar:** sob a ponte e sobre o túnel há dois pisos. `SurfaceProbe.roadDirection` recebe a altura do carro, para a tecla R e a luz do túnel não confundirem um com o outro.
- **Batida contra a mureta:** os dois carros, de lado a 72 km/h e em ângulo a 162 e 234 km/h, sem atravessar.


**Implementado, 2026-12-31**, no destino Estrada sem fim, escolhido na garagem: T04.2, T05.1 a T05.5, T05.7 sem acabamento, T05.9 em EQ-A, T02.6, T06.1, T06.3 e T06.6 em parte. Código em `src/world` e `src/components/tracks/RoadTrack.ts`.

| O que foi medido em EQ-A | Resultado |
| --- | --- |
| Gerar uma célula fina, um quadro distante, um trecho de via | mediana de 1,0, 0,07 e 1,5 ms (Node) |
| Mundo por quadro, no navegador | p99 de 0,5 ms, pior 3,7 ms |
| Quadro em 1080p sem limite de FPS | 5,3 ms; pátio 4,5 a 4,7, pista de testes 5,4 |
| 16 km simulados com cada carro, a 100 km/h | nenhuma roda sem piso, 19 deslocamentos da origem sem salto, pior 1,8 ms |
| Divisas entre quadrados do terreno, em quatro estradas | alturas idênticas em 82 mil pontos |

**Diferenças em relação ao plano, por simplicidade:**

- **Sem workers (T06.2) nem fila com cancelamento:** a geração cabe em 2 ms por quadro, e a fila é refeita a cada 32 m. Rever em aparelho lento, ainda não medido.
- **Trecho atrasado (T06.7):** o que falta a menos de 200 m é gerado na hora, então o carro nunca fica sem piso; o preço possível é um quadro longo.
- **A via não tem colisor próprio:** o relevo passa logo abaixo dela e segura a lataria; as rodas seguem a consulta.
- **O eixo avança sempre em +x**, o que evita que a estrada se cruze. Bifurcações, destinos e manifesto (T04.1, T04.3, T04.4, T04.6) ficam para quando houver para onde ir.
- **Diagonal dos quadrados:** a mesma do campo de altura da Rapier, conferida por raio em teste.

Pendente: viagem de 100 km (só 16 km foram simulados), EQ-B e a T05.8.

## Riscos

| Risco | Resposta |
| --- | --- |
| Terreno sobe por cima da pista | Teste em cada ponto da grade: o terreno fica pelo menos 5 cm abaixo dentro da seção |
| Duas vias próximas brigam pelo mesmo ponto | Mistura por distância; reserva de 300 m no atlas; separação mínima em bifurcação |
| Curva bonita e lenta demais | Tipos de via por ambiente e avaliação em T05.8 |
| Aparência artificial | Materiais fotografados e modelos reais; aprovação visual por ambiente em [07](07-biomas-e-jornadas.md) |

## Critérios de aceite

- **Emendas:** em 20 km, diferença de altura nas divisas igual a zero em milímetros e de normal abaixo de 0,1°.
- **Alta velocidade:** a 300 km/h, por piloto de teste, nenhuma força vertical de roda acima do dobro da estática fora de cristas.
- **Desnível:** carro passa por cima e por baixo do mesmo cruzamento, nos dois sentidos, sem trocar de piso.
- **Ordem:** o mesmo trecho gerado sozinho, por último ou de trás para a frente tem a mesma impressão no navegador e em Node.
- **Regras:** nenhum ponto abaixo do raio mínimo nem acima da inclinação máxima da via.
- **Duplicação:** nenhum objeto aparece duas vezes nas bordas.

**Libera a etapa 06** com T05.9 medida, porque a antecipação depende desse tempo.

## O que a próxima etapa pode assumir

- Cada trecho e cada célula se geram isoladamente e entregam dados, malha, consulta e colisores.
- O eixo é conhecido muito antes do terreno.
- O contato não depende do nível de detalhe visual.
