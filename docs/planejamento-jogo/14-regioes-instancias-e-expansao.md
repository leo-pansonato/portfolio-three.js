# 14 — Regiões, instâncias e expansão

## Objetivo

Crescer sem superlotar e, principalmente, sem espalhar poucos jogadores em lugares vazios.

- **Resultado observável:** um bairro com três salas abertas mostra o mesmo campeão, os mesmos moradores e o mesmo evento em todas.
- **Dependências:** [12](12-bairros-persistentes-e-disputas-online.md), [13](13-multiplayer-em-tempo-real.md).
- **Decisões aplicáveis:** [D21](decisoes.md#d21), [D24](decisoes.md#d24), [D25](decisoes.md#d25).

## Situação

- **Reaproveita:** salas da etapa 13, manifesto, contas e quadros.
- **Muda:** mais de uma sala por bairro e, depois, mais de uma região.
- **Fica fora:** um mundo único com todos os jogadores visíveis.

## Cinco números diferentes

| Capacidade | Pergunta | O que limita | Valor inicial a validar |
| --- | --- | --- | --- |
| **Moradia** | Quantos têm endereço aqui? | Identidade da comunidade | 128 por bairro |
| **Sala** | Quantos estão nesta cópia? | Processador e rede | 32 jogadores |
| **Visível** | Quantos carros vejo? | Desenho e rede | 24 mais próximos |
| **Bolha** | Quantos podem se tocar? | Física com contato | 8, o comboio |
| **Região** | Onde o processo roda? | Distância até o jogador | Uma região no lançamento |

## Comparação

| Estratégia | Resolve | Não resolve | Uso |
| --- | --- | --- | --- |
| Bairro de capacidade fixa | Simplicidade | Fica cheio ou vazio | Base |
| Crescer para os lados | Sensação de cidade | Deslocamento longo e montagem à mão | Rotas novas, com o tempo |
| **Prédios** | Muita moradia em pouco chão | Gente demais na rua ao mesmo tempo | **Moradia** |
| **Várias salas do mesmo bairro** | Picos de acesso | Amigos em cópias diferentes | **Presença**, com reserva para grupos |
| Juntar por proximidade, sem salas fixas | Estradas longas | Complexo; praça continua problema | Só se as salas não bastarem |
| **Híbrida** | Cada problema com sua ferramenta | Mais conceitos por dentro | **Recomendada** |

### Recomendação

- **Moradia:** 32 casas no térreo e até 3 torres de 32 garagens, somando 128. As torres aparecem conforme o bairro enche, e isso é visível: a comunidade cresce para cima.
- **A garagem é um interior próprio.** Cem moradores na mesma torre não pesam na rua.
- **Presença:** salas de até 32, abertas e fechadas conforme o movimento.
- **Bairro cheio:** com 80% de ocupação na região, funda-se outro, com [as regras da etapa 12](12-bairros-persistentes-e-disputas-online.md#fundar-e-ligar-bairros).
- **Moradia nunca é disputada por sorteio nem perdida por ausência.** Conta sem uso por 12 meses libera o endereço, mas não os carros.

## Bairro igual em todas as salas

| Dado | Dono | Nas salas |
| --- | --- | --- |
| Moradores, casas, torres | Serviço e banco | Lido ao abrir, atualizado por evento |
| Recordes, campeão, placas | Serviço e banco | Igual em todas, com até 5 s de atraso |
| Evento comunitário | Serviço | Mesmo início e fim; contagem somada no serviço |
| Quem está presente | Cada sala | Diferente; o mapa mostra o total do bairro |
| Posição dos carros | Cada sala | Só dela |

A sala nunca decide nada permanente. Se cair, nada do bairro se perde.

## Escolha da sala

1. Amigos ou comboio: a sala deles, se couber.
2. Região com menor latência para o jogador, medida ao entrar.
3. Nessa região, a sala **mais cheia** do bairro abaixo de 80%, para juntar gente.
4. Sem sala adequada, abre-se outra.
5. Ficando abaixo de 25% com outra sala disponível, ela para de receber gente e se esvazia sozinha. Ninguém é expulso no meio de uma viagem.

- **Reserva de comboio:** todas as vagas ou nenhuma, por 30 s.
- **20% de folga** é guardada para amigos e reconexão.
- **Latência alta:** acima de 150 ms, avisar e sugerir outra região; ir atrás de amigos continua permitido.

## Transferência entre salas

A maioria das viagens não troca de sala: uma sala cobre um bairro e a metade de cada rota ligada a ele. No meio da rota, longe de percursos, o carro passa à sala do outro bairro.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant A as Sala A, dona
    participant S as Serviço
    participant B as Sala B
    A->>S: carro a 2 km da divisa
    S->>B: reservar vaga, ou as do comboio
    B-->>A: bilhete
    A-->>C: bilhete
    C->>B: conectar em paralelo
    B->>B: gerar trechos e conferir impressões
    A->>B: estado do carro no passo N, assinado
    B-->>A: pronta para assumir no passo N + 60
    A-->>C: troca no passo N + 60
    B->>C: passa a confirmar os passos
    A->>A: encerra depois da confirmação
```

- **Um dono por vez:** até o passo combinado, vale A. Depois, B. O número do mandato cresce a cada troca, e mensagens do antigo dono são recusadas.
- **B não respondeu:** A continua dona, até 3 km além da divisa. Depois disso, oferece esperar numa área de descanso.
- **A caiu durante a troca:** o cliente reconecta em B com o último estado assinado, recolocado na pista.
- **Corrida em andamento** é levada junto, com pontos e avanço.
- **Comboio:** cruza junto; se um membro não couber, todos permanecem em A.

### Falhas

| Falha | Para o jogador | Recuperação |
| --- | --- | --- |
| Processo da sala cai | Tela mantém o carro andando por 2 s e então esmaece | Nova sala; volta ao último ponto seguro; corrida perdida, créditos já registrados mantidos |
| Serviço fora | Salas continuam; sem compra nem recorde | Fila local e reenvio |
| Banco fora | Só leitura do que já foi carregado | Nada é confirmado até voltar |
| Região fora | Oferece outra região ou jogo solo | Bairro reabre em outro lugar a partir do banco |

## Estimativa de carga

**Conta, não medição.** Premissas: 34 bytes por carro, 20 vezes por segundo, no máximo 24 visíveis, 60 bytes extras por pacote; no caso espalhado, 3 visíveis. Processador: 0,036 ms por carro e passo, medido em piso plano, e o triplo para relevo, rede e máquina mais lenta. Preço de saída de dados suposto em US$ 0,08 por GB.

| Jogadores | Descida por jogador, juntos | Saída da sala, juntos | Saída, espalhados | Um núcleo: medido / com folga | Dados de terreno: juntos / espalhados | Saída por hora, juntos |
| --- | --- | --- | --- | --- | --- | --- |
| 10 | 59 kbit/s | 0,26 GB/h | 0,12 GB/h | 2% / 7% | 2 / 15 MB | US$ 0,02 |
| 20 | 113 kbit/s | 1,0 GB/h | 0,23 GB/h | 4% / 13% | 2 / 30 MB | US$ 0,08 |
| 50 | 140 kbit/s | 3,2 GB/h | 0,58 GB/h | 11% / 32% | 2 / 75 MB | US$ 0,25 |
| 100 | 140 kbit/s | 6,3 GB/h | 1,2 GB/h | 22% / 65% | 2 / 150 MB | US$ 0,50 |

- O processo com 50 mundos físicos ocupou cerca de 134 MB na medição.
- **Leitura:** o limite provável não é o processador, e sim a rede e, na praça, o desenho de muitos carros no aparelho do jogador.
- Contato entre carros, geração de trechos e gravação não entram na conta.

### Ensaios

Para 10, 20, 50 e 100 clientes automáticos, em dois formatos: **agrupados** na praça e em comboio, **espalhados** por rotas.

- **Medir:** tempo do passo no servidor (p50, p95, p99), atraso de confirmação, dados por jogador, memória por 2 h, correções por minuto, FPS de um cliente real no meio do grupo.
- **Aceitar** um tamanho quando: passo p99 abaixo de 8 ms, memória estável, FPS dentro do [orçamento](02-fundamentos-da-simulacao.md#orçamentos-iniciais) e correções dentro do limite da [etapa 13](13-multiplayer-em-tempo-real.md#critérios-de-aceite).
- **Limite real** = o maior tamanho aprovado nos dois formatos, menos 25%. Só então o valor de 32 deixa de ser provisório.

## Dois extremos

**Poucos jogadores.** É o caso mais provável no início e o mais perigoso.

- Uma região, uma sala por bairro, dois bairros.
- A praça mostra rivais assíncronos: campeão, fantasmas, últimas marcas, moradores fora do ar com o carro na frente de casa.
- Eventos com horário marcado, para concentrar gente. Nada depende de completar um número mínimo.

**Praça lotada.**

- Os 24 mais próximos completos, depois simplificados, depois só luz e nome.
- Amigos e comboio têm prioridade na lista.
- Carros parados por 60 s viram decoração leve, com uma pose por segundo.
- Velocidade limitada a 40 km/h dentro da praça.
- Passou de 80%: novos visitantes vão para outra sala, com opção de esperar.

## Quando evoluir

| Passo | Gatilho objetivo |
| --- | --- |
| Segunda sala por bairro | Pico acima de 80% em três dias da mesma semana |
| Segundo processo, com Redis para coordenar | Um núcleo acima de 60% no pico |
| Primeira torre | 75% das casas ocupadas |
| Novo bairro | 80% da moradia da região e pelo menos 60 moradores ativos por semana em cada bairro existente |
| Segunda região | 20% dos jogadores ativos acima de 120 ms, com pelo menos 100 deles na mesma área |
| WebTransport | Perda ou atraso responsáveis por mais da metade das correções visíveis |
| Agrupar por proximidade | Salas cheias em estrada, com menos de 5 carros visíveis em média |

Sem o gatilho, não se constrói.

## Expansões posteriores

Pela relação entre valor esperado e dependências.

| Ordem | Expansão | Por quê | Depende de |
| --- | --- | --- | --- |
| 1 | Carros novos | Sustenta a progressão solo | Licenças, T10.7 |
| 2 | Quarto e quinto biomas | Renova o passeio, com custo previsível | Etapa 07 |
| 3 | **Trânsito de IA no solo** e ultrapassagens | Dá ao Ritmo o risco do No Hesi | Etapas 06 e 08 |
| 4 | Clubes entre bairros | Dá motivo para voltar | Etapa 12 |
| 5 | Eventos comunitários com hora marcada | Junta gente | Etapas 12 e 13 |
| 6 | Controle por toque e celular | Amplia muito o público | Orçamento de EQ-C |
| 7 | Clima e noite | Muda condução e imagem | Condição de piso da etapa 07 |
| 8 | Trânsito de IA em comboio | Precisa de carros iguais para todos | 3 e T13.7 |

Trânsito no solo pode vir antes do multiplayer sem bloquear nada, se o protótipo mostrar que o Ritmo precisa de mais tensão.

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T14.1 | Clientes automáticos e ensaios de carga | T13.3 | M | `tools/load/` (novo) |
| T14.2 | Escolha de sala, folga, abertura e esvaziamento | T13.6 | M | `server/` |
| T14.3 | Dados comuns do bairro distribuídos às salas | T12.5, T14.2 | M | `server/` |
| T14.4 | Moradia: casas, torres e endereço | T12.2, T09.7 | M | `server/`, `src/world/places/` |
| T14.5 | Transferência entre salas com mandato | T14.2, T13.5 | G | `server/rooms/` |
| T14.6 | Praça cheia: níveis de detalhe de carros e prioridade | T14.1 | M | `src/render/` |
| T14.7 | Segunda região e recuperação de falhas | T14.5 | G | infraestrutura |
| T14.8 | Fundação de bairro: kit, publicação e revisão | T04.6, T14.4 | M | `tools/world/` |

## Riscos

| Risco | Resposta |
| --- | --- |
| Construir para mil pessoas e ter dez | Gatilhos objetivos; disputa assíncrona sustenta o jogo |
| Amigos separados em salas | Reserva para o grupo inteiro e folga |
| Dois donos do mesmo carro na troca | Número de mandato e passo combinado |
| Custo de rede cresce sem receita | Limite de visíveis, medição mensal e teto de gasto com desligamento gradual das salas |

## Critérios de aceite

- Três salas do mesmo bairro mostram a troca do campeão em até 5 s.
- Comboio de 8 troca de sala 100 vezes em teste, sem perder nem duplicar carro.
- Derrubar uma sala com 20 clientes: todos voltam em até 15 s e nenhum dado permanente se perde.
- Os quatro tamanhos de ensaio têm relatório, e o limite de 32 foi confirmado ou trocado.

## O que a próxima etapa pode assumir

- Todas as capacidades têm valor inicial, forma de medir e gatilho.
