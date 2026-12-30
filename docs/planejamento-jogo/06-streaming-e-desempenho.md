# 06 — Streaming e desempenho

## Objetivo

Fazer a estrada chegar pronta antes do carro e sair da memória depois dele, sem travar o quadro.

- **Resultado observável:** 10 km a 200 km/h dentro dos [orçamentos](02-fundamentos-da-simulacao.md#orçamentos-iniciais), sem ver o mundo aparecer.
- **Dependências:** [02](02-fundamentos-da-simulacao.md), [05](05-estrada-terreno-e-colisoes.md).
- **Decisões aplicáveis:** [D03](decisoes.md#d03), [D09](decisoes.md#d09), [D10](decisoes.md#d10).

## Situação

- **Já existe:** compilação antecipada de shaders (`src/render/gpuWarmup.ts`), resolução adaptativa, troca de qualidade sem travar, descarte de recursos testado.
- **Reaproveita:** todos.
- **Muda:** surge uma fila de trabalho e workers de geração.
- **Fica fora:** física em worker. Volta à pauta se o passo passar de 2 ms.

## Ciclo de um trecho

```mermaid
stateDiagram-v2
    [*] --> Previsto: eixo conhecido
    Previsto --> Gerando: entrou na antecipação
    Gerando --> Dados: worker terminou e a impressão confere
    Gerando --> Previsto: pedido cancelado
    Dados --> Fisico: consulta e colisores perto do carro
    Dados --> Visivel: malha na placa de vídeo
    Fisico --> Dados: longe do carro
    Visivel --> Dados: fora de vista
    Dados --> [*]: saiu do cache
```

*Físico* e *Visível* são independentes. A física nunca espera pela imagem.

## Antecipação

`distância = raio necessário + v × (espera na fila + geração + entrega + margem)`

- **Raio necessário:** 256 m para a física; 700 m para a imagem próxima, onde hoje o piso termina de se fundir ao horizonte.
- **Premissa até a prova T05.9:** fila, geração e entrega somam 1,5 s no pior caso; a margem é de mais 1,5 s.

| Velocidade | Física | Trechos | Imagem próxima | Trechos | Duração de um trecho |
| --- | --- | --- | --- | --- | --- |
| 130 km/h | 364 m | 2 | 808 m | 4 | 7,1 s |
| 200 km/h | 423 m | 2 | 867 m | 4 | 4,6 s |
| 300 km/h | 506 m | 2 | 950 m | 4 | 3,1 s |
| 350 km/h | 548 m | 3 | 992 m | 4 | 2,6 s |

- **Regra:** no mínimo 3 trechos com física à frente e 4 com imagem. O eixo é calculado 5 km à frente.
- **Bifurcação:** a 1 km dela, os dois primeiros trechos de cada lado entram na fila. O lado escolhido ganha prioridade quando o carro entra na faixa correspondente.
- **Retorno:** 2 trechos atrás continuam completos, e os dados de até 64 trechos recentes ficam em memória, cerca de 16 MB pela premissa de armazenamento da etapa 04.
- **Recalibrar:** com o p99 real de T05.9, refazer a tabela. Se a soma passar de 3 s, aumentar o mínimo.

### Quando o próximo trecho não está pronto

| Tempo até chegar lá | Ação |
| --- | --- |
| Menos de 4 s | Vai para o topo da fila; pausa tudo que é decorativo |
| Menos de 1,5 s | Gera só a física na linha principal, aceitando uma travada registrada |
| Já chegou | Segura o tempo da simulação; a imagem continua, com escurecimento suave; retoma sem salto |

O terceiro caso é defeito e entra no relatório de medição. Em tentativa oficial ele não ocorre, porque tudo é carregado antes ([11](11-recordes-locais-e-fantasmas.md#condições-de-uma-tentativa)).

## Fila e workers

1. **Prioridade:** física à frente → física atrás → imagem à frente → terreno distante → decoração.
2. **Desempate:** menor tempo até o carro chegar.
3. **Cancelamento:** cada pedido leva o número da viagem e o ramal. Mudou de ramal, inverteu o sentido ou trocou de lugar: pedidos que deixaram de ser necessários saem da fila; os em andamento terminam e são descartados se ninguém os quiser.
4. **Workers:** começar com 2, no máximo núcleos menos 2, limitado a 4.
5. **Transferência:** dados em `ArrayBuffer` transferido, sem cópia; os buffers voltam ao worker para reuso.
6. **Ordem:** a chegada varia, então nada que afete a repetibilidade pode depender dela. A criação de colisores segue a ordem de `s`, uma vez por passo.

### Entrega gradual

- Orçamento por quadro definido em [02](02-fundamentos-da-simulacao.md#orçamentos-iniciais) para "entregar trechos prontos".
- Uma malha por quadro para a placa de vídeo; objetos repetidos entram por instâncias com capacidade já reservada.
- Colisores criados no máximo um grupo por passo, com pelo menos um trecho de folga.
- Nenhum material novo durante a viagem: os shaders de um ambiente são compilados antes da entrada dele.

## Imagem

| Faixa | Terreno | Objetos |
| --- | --- | --- |
| até 128 m | grade de 2 m, igual à física | modelo completo, sombra |
| 128 a 384 m | 4 m | modelo simplificado, sombra só na qualidade alta |
| 384 a 768 m | 8 m | figura plana para árvores |
| 768 m a 3 km | manto único de 32 m, refeito por partes | só silhuetas do ambiente |

- Emendas entre níveis fechadas por saia vertical; troca com mistura por pontilhado.
- Instâncias por espécie e por grupo de células, para o descarte por visão funcionar.
- Texturas compartilhadas pelo ambiente. Geometria de trecho é exclusiva e volta para uma reserva.
- Sombras: as cascatas atuais de 200 m.

**A qualidade gráfica nunca altera física.** Baixar a qualidade muda distância, densidade decorativa e sombra; árvore que colide é sempre desenhada.

## Descarte

| Recurso | Dono | Quando sai |
| --- | --- | --- |
| Geometria do trecho | trecho | fora de vista; vai para a reserva |
| Colisores | bolha | a mais de 2 trechos do carro |
| Dados do trecho | cache | menos usado, acima de 64 |
| Texturas e modelos do ambiente | ambiente | 2 km depois de sair dele, se não for o próximo |
| Shaders | jogo | nunca durante a sessão |

## Com mais jogadores

Contrato para a [etapa 13](13-multiplayer-em-tempo-real.md); não é trabalho desta etapa.

| Situação | Em cada cliente | No servidor |
| --- | --- | --- |
| Três jogadores distantes | Só o entorno do próprio carro | Três bolhas, cada uma com seus colisores; dados de trechos compartilhados se coincidirem |
| Dois se encontram | Cada um desenha o outro; o mundo local não muda | Ainda duas bolhas; uma única se os dois aceitarem contato |
| O último sai | — | Bolha encerrada; dados ficam no cache do processo por 60 s; nada é gravado, porque tudo se regenera |

- **Compartilhar:** dados físicos são imutáveis e valem para todas as salas do processo. Colisores pertencem à bolha.
- **Descartar no servidor** só quando não houver jogador, veículo nem evento usando o trecho.
- **Tamanho:** cerca de 0,25 MB de dados físicos por trecho, pela premissa da etapa 04. Vinte jogadores totalmente espalhados, com 6 trechos cada, somam cerca de 30 MB; juntos, menos de 2 MB.

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T06.1 | Estados do trecho e fila com prioridade e cancelamento, testados em Node | T04.3 | M | `src/world/streaming/` (novo) |
| T06.2 | Workers de geração com reuso de memória | T06.1, T05.4 | M | `src/world/streaming/` (novo) |
| T06.3 | Entrega gradual de malha e colisores | T06.2, T05.3, T05.5, T05.7 | G | `src/render/world/` (novo), `src/physics/` |
| T06.4 | Níveis de detalhe e manto distante | T06.3 | G | `src/render/world/` (novo) |
| T06.5 | Instâncias de vegetação e objetos | T06.3 | M | `src/render/world/` (novo) |
| T06.6 | Piloto de teste e relatório de CM2, CM4 e CM6 | T06.3, T01.1 | M | `src/debug/` (novo) |
| T06.7 | Tratamento de trecho atrasado, com atraso forçado em teste | T06.3 | P | `src/world/streaming/` |

## Riscos

| Risco | Resposta |
| --- | --- |
| Criar malha de colisão trava um passo | Dividir por célula; medir em T06.6; alternativa: só campo de altura e caixas para o chassi |
| Memória cresce sem parar | Contadores por dono; CM5 exige crescimento abaixo de 5% |
| Vídeo integrado não alcança a meta | Reduzir decoração e distância antes de resolução; nunca a física |
| Worker não carrega em algum navegador | Mesmo código na linha principal, com orçamento menor |

## Critérios de aceite

- CM2 e CM4 dentro do orçamento em EQ-A; EQ-B medido e registrado.
- Com atraso artificial de 2 s em toda geração, nenhuma roda fica sem piso a 200 km/h.
- Inverter o sentido dez vezes não deixa pedido órfão nem colisor duplicado.
- Depois de 10 km e volta ao início, contagem de geometrias, texturas e corpos retorna ao valor inicial, com tolerância de 2%.

**Libera as etapas 07 e 08** com T06.3 e T06.6 aprovadas.

## O que a próxima etapa pode assumir

- O carro nunca encontra um trecho sem física.
- Um ambiente pode pedir seus recursos com antecedência e liberá-los depois.
- Existe um piloto de teste para medições repetíveis.
