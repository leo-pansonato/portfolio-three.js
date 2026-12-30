# 11 — Recordes locais e fantasmas

## Objetivo

Dar ao jogador um rival que ele respeita: ele mesmo ontem. E preparar os dados que servirão às disputas online.

- **Resultado observável:** correr um percurso, ver a placa mudar e tentar de novo contra o próprio fantasma, sem internet.
- **Dependências:** [04](04-mundo-deterministico-e-persistencia.md#versões), [08](08-direcao-adaptativa-e-pontuacao.md#fórmula), [09](09-bairro-garagem-e-viagens.md), [10](10-progressao-e-economia.md#classes).
- **Decisões aplicáveis:** [D08](decisoes.md#d08), [D13](decisoes.md#d13), [D16](decisoes.md#d16), [D18](decisoes.md#d18).

## Situação

- **Já existe:** teste que prova a repetição bit a bit da simulação na mesma máquina.
- **Atenção:** o replay que existia no modo de desenvolvimento foi removido **a pedido do usuário**. O que entra aqui é diferente: o fantasma do rival, pedido neste planejamento. Não há gravação livre nem reprodutor.
- **Muda:** entram percursos, tentativas e gravação de comandos só durante a tentativa.
- **Fica fora:** servidor e comparação com outras pessoas.

## Percursos

- **Definição:** rota, versão da rota, `s` inicial, `s` final e sentido. Tamanho padrão de 8 km, com parciais a cada 2 km.
- **Dono:** o bairro onde fica a largada ([D16](decisoes.md#d16)). Na rota de 18,4 km:

| Percurso | Dono | Trecho | Sentido |
| --- | --- | --- | --- |
| Saída Leste | Midnight Valley | s de 0,3 a 8,3 km | A → B |
| Saída Oeste | Sunset Hills | s de 18,1 a 10,1 km | B → A |

- Os dois não se sobrepõem. O meio da rota fica livre para passeio.
- Travessia completa de bairro a bairro é medalha pessoal, sem recorde de bairro.

### Chave de comparação

Duas marcas são comparáveis quando têm iguais: percurso, `versaoRota`, classe, `versaoFisica` e `versaoPontuacao`.

| Fator | Separa o quadro? | Tratamento |
| --- | --- | --- |
| Sentido | Sim | Já faz parte do percurso |
| Classe | Sim | [Índice](10-progressao-e-economia.md#classes) dentro do limite |
| Carro e peças | Não | Mostrados junto da marca |
| Ajudas | Não | Mostradas como símbolo; todas permitidas |
| Botão de impulso | — | Desativado durante a tentativa |
| Teclado, controle ou volante | Não | Mostrado |
| Câmera e qualidade gráfica | Não | Não afetam a física |

Ajudas não separam porque dividiriam o público, e porque uma ajuda bem calibrada custa um pouco de velocidade no limite. A hipótese se verifica nos dados: se marcas com ou sem ajuda dominarem o topo, reavaliar.

## Condições de uma tentativa

1. **Largada parada** na linha, piso seco, sem trânsito nem outros carros com colisão.
2. **Mundo físico novo,** com toda a física do percurso carregada em ordem de `s` ([D18](decisoes.md#d18)). São 32 trechos para 8 km, mais dois de cada lado.
3. **Carro em estado padrão:** parado, primeira marcha, motor em marcha lenta, pneus na temperatura ambiente, suspensão assentada por um número fixo de passos.
4. **Comandos** só depois da contagem de 3 s.
5. **Pontuação** a mesma da corrida livre, com `M = 1` no começo.
6. **Tempo real:** se o aparelho não acompanhar e descartar tempo, a tentativa é interrompida.
7. **Pausa** encerra a tentativa.

## Ciclo

```mermaid
stateDiagram-v2
    [*] --> Preparando: parou na largada e confirmou
    Preparando --> Contagem: física pronta
    Contagem --> Correndo: tick 0
    Correndo --> Correndo: parcial 1, 2, 3
    Correndo --> Concluida: cruzou s final com todas as parciais
    Correndo --> Encerrada: batida grave, fora da via, voltar à pista
    Correndo --> Abandonada: saiu, pausou, trocou de aba, fechou
    Concluida --> [*]: marca gravada
    Encerrada --> Preparando: reiniciar
    Abandonada --> [*]
```

- **Fim válido:** todas as parciais em ordem, avanço contínuo de `s`, sem erro que encerre a corrida.
- **Queda de energia ou fechamento:** nada é gravado; não existe meia tentativa.
- **Reinício:** até 2 s, reaproveitando os dados já gerados.
- **Limite de tempo:** 10 min.

### Resultado e empate

Vence quem tiver mais pontos. Em caso de empate: menos passos, depois a marca mais antiga.

A medida principal é de pontos, e não de tempo, porque a corrida livre usa a mesma e o jogador aprende uma regra só. O tempo aparece ao lado.

## Dados de uma tentativa

Contrato reutilizado pela [etapa 12](12-bairros-persistentes-e-disputas-online.md).

```ts
/** (novo) src/game/attempts/types.ts */
interface AttemptRecord {
	id: string;                 // UUID criado na largada
	courseId: string;
	routeVersion: number;
	physicsVersion: number;
	scoringVersion: number;
	vehicle: { id: string; build: BuildData; settings: VehicleSettings; counterSteer: CounterSteerSettings; index: number };
	score: number;              // pontos, inteiro
	ticks: number;              // passos de 1/60 s
	splits: readonly { ticks: number; score: number }[];
	stateHashes: Uint32Array;   // resumo do carro a cada 60 passos
	startedAt: string;          // ISO, só informativo
}
```

| Parte | Serve para | Conteúdo | Tamanho em 3 min |
| --- | --- | --- | --- |
| **Evidência** | Provar | Comandos de cada passo: volante em 16 bits, acelerador e freio em 8, botões em 8 | 54 KB antes de comprimir |
| **Fantasma** | Ver | 15 poses por segundo, 20 bytes cada: posição, rotação, esterço e luzes | 54 KB antes de comprimir |

- São coisas diferentes: um fantasma bonito não prova nada, e a evidência não precisa ser vista.
- Localmente guardam-se as duas para a melhor marca de cada chave, e as cinco últimas tentativas concluídas.
- Mudou `versaoFisica`: o fantasma antigo ainda pode ser **visto**, como histórico, porque são poses. A evidência não pode mais ser refeita na versão nova.

## Fantasma

- Carro de luz já existente (`src/render/LightCar.ts`), translúcido, sem colisão, som nem sombra.
- Some a menos de 6 m da câmera, para não atrapalhar.
- Opções: minha melhor marca, a última, medalha alvo ou nenhum.
- A diferença aparece só nas parciais e no fim, em pontos.

## Placas e praça

- **Na largada:** nome do percurso, melhor marca da classe, carro, data.
- **Na praça:** quadro com os percursos do bairro e o pedestal.
- **No solo,** o campeão é o próprio jogador. Antes da primeira marca, o quadro mostra as medalhas, com nomes de tempo-alvo do jogo, nunca pessoas inventadas.
- **Medalhas:** bronze, prata e ouro correspondem ao piloto de teste em ritmo 0,80, 0,90 e 1,00, medidos em cada percurso.

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T11.1 | Percurso, parciais e chave de comparação | T09.5, T08.2 | M | `src/game/attempts/` (novo) |
| T11.2 | Mundo isolado, estado padrão e largada | T11.1, T06.3 | G | `src/game/attempts/`, `src/physics/` |
| T11.3 | Gravação de comandos por passo e fantasma | T11.2 | M | `src/input/InputFrame.ts`, `src/game/attempts/` |
| T11.4 | **Prova:** refazer 50 tentativas em Node a partir de Chrome, Firefox e WebKit | T11.3, T02.4 | M | `test/` |
| T11.5 | Placas, praça, medalhas, reinício e comparação nas parciais | T11.3, T09.3, T06.6 | M | `src/ui/`, `src/render/` |
| T11.6 | Guardar, limitar e migrar marcas locais | T11.3, T10.3 | P | `src/persistence/` |

## Riscos

| Risco | Resposta |
| --- | --- |
| Refazer em Node dá resultado diferente | T11.4 acha o primeiro passo diferente pelos resumos; plano alternativo em [12](12-bairros-persistentes-e-disputas-online.md#validação) |
| Assentar a suspensão varia | Número fixo de passos e estado inicial comparado por resumo |
| Fantasma lembra o replay que o usuário não quis | Só aparece em percurso, pode ser desligado e não tem reprodutor |

## Critérios de aceite

- 50 tentativas refeitas em Node com pontos, passos e resumos idênticos.
- Atalho, percurso invertido, parcial pulada e pausa nunca geram marca.
- Reinício em até 2 s em EQ-A.
- Ao mudar `versaoFisica`, o quadro novo começa vazio e o antigo continua visível como histórico.

**Libera a etapa 12** com T11.4 aprovada, ou com o plano alternativo escolhido.

## O que a próxima etapa pode assumir

- Uma tentativa é um pacote pequeno, completo e com identificador único.
- Existe um caminho para refazê-la fora do navegador, ou a recusa registrada dele.
