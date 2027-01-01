# 07 — Biomas e jornadas

## Objetivo

Fazer a viagem mudar de lugar aos poucos, com cada ambiente dirigível à sua maneira.

- **Resultado observável:** sair do bairro no asfalto novo e, 2,5 km depois, estar no deserto sem conseguir apontar onde mudou.
- **Dependências:** [03](03-conducao-e-camera.md), [05](05-estrada-terreno-e-colisoes.md), [06](06-streaming-e-desempenho.md).
- **Decisões aplicáveis:** [D05](decisoes.md#d05), [D06](decisoes.md#d06), [D08](decisoes.md#d08).

## Situação

- **Já existe:** céu fotografado de amanhecer, dois asfaltos fotografados, som de rolagem sintético, fumaça e marcas.
- **Reaproveita:** todos, no ambiente inicial.
- **Muda:** o ambiente vira dado, não código.
- **Fica fora:** clima dinâmico e ciclo de dia e noite. Os contratos abaixo já os separam.

## Cinco coisas separadas

| Conceito | Responde | Exemplo |
| --- | --- | --- |
| **Bioma** | Como é a paisagem? | deserto |
| **Tipo de via** | Como é a estrada? | [serra, estrada ou rodovia](05-estrada-terreno-e-colisoes.md#tipos-de-via) |
| **Piso** | De que é feito este ponto? | asfalto gasto |
| **Clima** | O que está acontecendo no ar? | vento, chuva (depois) |
| **Condição** | Como o clima deixou o piso? | seco, molhado (depois) |

Aderência final = piso × condição. Um deserto pode ter rodovia impecável, e uma floresta, terra batida.

**Alternativa descartada:** uma classe por bioma, com regras próprias. Multiplicaria sistemas a cada ambiente novo.

## Superfícies

Fonte única dos valores. *Hipóteses iniciais*, a ajustar em T07.1. No jogo (T03.4): asfalto, asfalto gasto, zebra e areia compacta. Aderência é relativa ao asfalto seco; a resistência é o `rollingCoefficient` de [`SurfaceProbe`](03-conducao-e-camera.md#consulta-do-piso).

| Superfície | Aderência | Resistência | Vale como via | Efeito |
| --- | --- | --- | --- | --- |
| Asfalto | 1,00 | 0 | sim | marca de borracha |
| Asfalto gasto | 0,93 | 0,002 | sim | trepidação leve |
| Asfalto com areia | 0,75 | 0,005 | sim | poeira fina |
| Zebra e faixa elevada | 0,90 | 0,002 | sim | vibração |
| Terra batida | 0,65 | 0,020 | se for a pista | poeira |
| Areia compacta | 0,60 | 0,050 | se for a pista | poeira, sulco |
| Cascalho | 0,60 | 0,030 | se for a pista | pedras, ruído |
| Grama | 0,50 | 0,040 | não | sulco verde |
| Areia fofa | 0,45 | 0,120 | não | freia muito |

Cada ponto guarda até três superfícies com pesos que somam 1. Aderência e resistência são médias pelos pesos; som e efeitos usam os mesmos pesos.

## Os três primeiros biomas

| | Campo | Deserto | Floresta |
| --- | --- | --- | --- |
| Sensação | Aberta, velocidade constante | Vasta, retas longas e areia traiçoeira | Fechada, ritmo e curvas |
| Relevo | ondulado baixo | planície com mesas de rocha | morros e vales |
| Vias | rodovia, estrada | rodovia, estrada | serra, estrada |
| Pisos | asfalto, grama | asfalto gasto, com areia, areia compacta | asfalto, terra batida em desvios |
| Pontos de interesse | mirante, moinho, ponte sobre rio | formação rochosa, posto abandonado, cânion | ponte alta, túnel, lago |
| Especialidade | velocidade | tração | equilíbrio e freio |

Escolhi os três porque pedem coisas diferentes do carro e porque campo reaproveita o que já existe.

### Contrato de bioma

```ts
/** (novo) src/data/biomes/types.ts — só dados */
interface BiomeDefinition {
	id: string;
	relief: { amplitudes: readonly number[] };          // m, por escala da etapa 05
	roads: readonly { type: RoadType; weight: number }[];
	surfaces: { lane: SurfaceMix; shoulder: SurfaceMix; ground: SurfaceMix };
	scatter: readonly ScatterRule[];                    // espécie, densidade, inclinação, colisão
	landmarks: readonly LandmarkRule[];                 // peça autoral e distância mínima
	atmosphere: { sky: string; airColor: string; airDensity: number }; // densidade em 1/m
	audio: { ambience: string };
	neighbors: readonly string[];                       // com quem pode se misturar
}
```

**Acrescentar um bioma** (serra, litoral, neve, cidade) é escrever um arquivo destes, trazer os recursos e passar na lista:

- [ ] sem código novo; se precisar, o contrato muda para todos;
- [ ] transição com pelo menos dois vizinhos;
- [ ] três pontos de interesse próprios;
- [ ] dentro do [orçamento de download e de desenho](02-fundamentos-da-simulacao.md#orçamentos-iniciais);
- [ ] capturas aprovadas pelo usuário, de perto, de longe e na transição;
- [ ] recursos fotografados ou modelos reais, com licença registrada. Cada download é autorizado antes, com nome, origem e tamanho.

Neve acrescenta superfícies e cidade acrescenta nós densos; ambas ficam para depois das três primeiras.

## Tipos de viagem

| Viagem | Como começa | Ambiente | Fim |
| --- | --- | --- | --- |
| **Região fixa** | Saída temática do bairro, sentido "seguir sem fim" | O mesmo do começo ao fim | Quando o jogador quiser |
| **Jornada dinâmica** | A mesma saída, com a opção "deixar a paisagem mudar" | Troca a cada 6 a 12 km, só entre vizinhos | Quando o jogador quiser |
| **Destino** | Placa com nome e distância | O da rota | Chegada ao nó |

- A escolha é feita dirigindo: depois do portal há uma bifurcação sinalizada. O menu oferece o mesmo, para quem preferir.
- Região fixa e jornada dinâmica usam o mesmo sistema de [jornada](04-mundo-deterministico-e-persistencia.md#jornada); muda só a regra de escolha do próximo bioma.
- **Nas bifurcações,** a placa mostra o ambiente de cada lado: "Floresta à esquerda, deserto à direita".

## Transição

O avanço `t` vai de 0 a 1 ao longo de `s`. Depende da estrada, não do relógio: parar o carro para a transição, e voltar a desfaz.

Saída para o deserto, com 2.500 m:

| Sistema | Começa em t | Termina em t | O que o jogador percebe |
| --- | --- | --- | --- |
| Vegetação | 0,00 | 0,50 | árvores rareiam, depois arbustos secos |
| Cor do solo | 0,10 | 0,60 | verde → palha → ocre |
| Desgaste do asfalto | 0,20 | 0,70 | remendos, faixas apagadas |
| Areia nas laterais | 0,30 | 0,80 | acostamento some, línguas de areia na pista |
| Irregularidade | 0,50 | 0,90 | ondulação de até 2 cm |
| Som | 0,30 | 0,90 | vento, areia batendo |
| Ar e luz | 0,20 | 1,00 | horizonte quente, poeira |

- Cada sistema usa curva suave de entrada e saída. Os limites têm variação sorteada por lugar, para a divisa não formar uma linha.
- **O pneu acompanha o que está desenhado:** a aderência vem dos pesos de superfície, então muda na mesma mancha de areia que se vê.
- Relevo dos dois biomas é somado pelos pesos; a via já é calculada sobre a soma.
- **Recursos do próximo ambiente** são pedidos quando `t` ainda está em zero, pelo menos 3 km antes.

### Emenda com a parte fixa

A saída do bairro tem 300 m feitos à mão. No fim dela, posição, direção, inclinação, largura e pesos de superfície são publicados como condição inicial do primeiro trecho gerado. O traçado, a curvatura e as normais seguem dali; `t` começa em zero ainda na parte fixa. O teste é o mesmo das [emendas da etapa 05](05-estrada-terreno-e-colisoes.md#critérios-de-aceite).

## Viagem de 100 km

Meta futura de validação (cenário CM5). Não foi executada.

- **Roteiro:** jornada com seed fixa: 30 km de campo, 40 km de deserto, 30 km de floresta. No km 60, voltar 5 km e retomar. O piloto de teste dirige a 160 km/h onde a via permite.
- **Repetição:** os mesmos comandos por passo em outro aparelho e em Node.

| Métrica | Tolerância |
| --- | --- |
| Impressões dos trechos, inclusive os revisitados | idênticas |
| Resumo do estado do carro a cada 10 s | idêntico |
| Quadros, memória e travadas | [orçamentos](02-fundamentos-da-simulacao.md#orçamentos-iniciais) |
| Rodas sem piso | zero |
| Trechos entregues com atraso | zero |
| Recursos do primeiro bioma no km 60 | liberados |
| Soma de `s` avançado × comprimento do caminho | igual, em milímetros |

**Diagnóstico:** ao falhar, o relatório grava seed, versões, `tick`, trecho, primeira grandeza diferente e fila naquele momento. Com isso, o trecho é regenerado sozinho.

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T07.1 | Contratos de bioma e superfície; campo como primeiro dado | T05.4, T03.4 | M | `src/data/biomes/` (novo) |
| T07.2 | Lista de recursos por bioma, com origem, licença e tamanho, para aprovação | T07.1 | P | `docs/` |
| T07.3 | Mistura por `t` em relevo, superfície e vegetação | T07.1, T06.5 | G | `src/world/biomes/` (novo) |
| T07.4 | Deserto completo e transição campo → deserto | T07.2, T07.3 | G | `src/data/biomes/`, `src/render/world/` (novos) |
| T07.5 | Ar, luz e troca de céu fotografado; comparar mistura gradual e troca em túnel | T07.4 | M | `src/render/Sky.ts`, `src/render/EnvironmentFilter.ts` |
| T07.6 | Floresta completa | T07.4 | G | `src/data/biomes/` |
| T07.7 | Escolha de viagem por placa, bifurcação e menu | T04.4, T07.3 | M | `src/world/journey/` (novo), `src/ui/menu/` |
| T07.8 | Som por superfície e ambiente | T07.3 | M | `src/audio/` |
| T07.9 | Executar CM5 e corrigir | T07.6, T06.6, T02.6 | M | `test/`, `src/debug/` |

## Riscos

| Risco | Resposta |
| --- | --- |
| Três biomas parecem a mesma estrada pintada | Vias, relevo e pontos de interesse próprios; avaliação com pessoas |
| Misturar dois céus fotografados custa caro ou fica estranho | T07.5 compara; o túnel é a saída segura |
| Download cresce por bioma | Orçamento por bioma e carga antecipada |
| Areia irrita quem quer relaxar | Na via principal, areia nunca cobre mais de 40% da largura; pista inteira de areia só em desvio sinalizado |

## Critérios de aceite

- Em teste cego, a maioria das pessoas erra em mais de 500 m o ponto em que "o bioma mudou".
- O segundo e o terceiro biomas entram sem alterar `src/world/` fora do contrato.
- Voltar pela transição mostra exatamente a sequência inversa.
- CM5 aprovado antes de M4.

**Libera a etapa 08** assim que o campo existir; deserto e floresta podem avançar em paralelo.

## O que a próxima etapa pode assumir

- Todo ponto da via tem aderência, resistência e a informação "vale como via".
- [Superfícies](#superfícies) têm dono aqui.

## Andamento

- **2027-01-01:** T07.2 a T07.6 feitas: campo, deserto e floresta com transição gradual, escolhidas no menu. T07.1 em `src/data/biomes/`. Da T07.7, só a escolha no menu. Faltam T07.7 (placas e bifurcações), T07.8 (som ambiente) e T07.9 (viagem de 100 km).

## Horário do dia (pedido do usuário, a planejar)

O sol já muda de cor, força e direção em tempo real, e dois céus já se misturam. Caminho recomendado, a validar com um protótipo antes de virar tarefa:

1. **Céu:** degradê, sol, lua e estrelas calculados pela hora, com nuvens de fotos reais por cima, tingidas pela luz. Nuvens volumétricas ficam de fora: custam milissegundos por quadro, e o céu todo calculado já foi rejeitado pelo usuário. Só trocar fotos por horário deixaria dois sóis na mistura.
2. **Iluminação:** refazer o mapa de ambiente aos poucos, como já acontece entre paisagens, sem passar de 1 ms por quadro.
3. **Noite:** faróis que iluminem a via, lanternas, postes no bairro e exposição própria. É a parte mais trabalhosa.

Depende do bairro (etapa 09) para os postes e as janelas acesas.
