# 04 — Mundo determinístico e persistência

## Objetivo

Definir o que é o mundo, quem manda em cada dado e como reconstruí-lo igual, hoje ou daqui a um ano.

- **Resultado observável:** o mesmo manifesto produz a mesma estrada em dois navegadores e em Node, com trechos gerados em qualquer ordem, e uma jornada pode ser refeita de volta até a origem.
- **Dependências:** [02](02-fundamentos-da-simulacao.md).
- **Decisões aplicáveis:** [D03](decisoes.md#d03), [D05](decisoes.md#d05), [D06](decisoes.md#d06), [D07](decisoes.md#d07), [D08](decisoes.md#d08), [D09](decisoes.md#d09), [D23](decisoes.md#d23).

## Situação

- **Já existe:** `localStorage` com formato versionado e leitura validada (`src/settings/SettingsStore.ts`). O padrão serve de modelo.
- **Muda:** surge o conceito de mundo; `Environment` passa a ser só a apresentação dele.
- **Fica fora:** servidor. No protótipo, a autoridade é um arquivo local publicado junto com o jogo.

## Modelo de mundo

```mermaid
flowchart LR
    subgraph atlas["Atlas: igual para todos"]
        MV((Midnight Valley)) -- rota do deserto --- SH((Sunset Hills))
        MV -- rota da serra --- P((Posto))
        P -- rota da costa --- SH
    end
    subgraph jornada["Jornada: uma por viagem livre"]
        E[entrada] --> R0[ramal 0]
        R0 --> R1[ramal à esquerda]
        R0 --> R2[ramal à direita]
        R2 --> D[ligação com um destino]
    end
    MV -. túnel de ligação .-> E
    D -. túnel de ligação .-> SH
```

### Atlas

- **Nó:** posição global, tipo (bairro, posto ou cruzamento), raio reservado e saídas com direção e tema.
- **Rota:** nó A, nó B, comprimento, traçado, ambientes ao longo de `s`, tipo de via e versão do gerador. `s = 0` é sempre em A. Quem vem de B percorre `s` ao contrário e encontra exatamente a mesma ponte.
- **Expansão:** só acrescenta nós e rotas. Uma rota nova não pode passar a menos de 300 m de uma existente, exceto dentro do raio de um nó, porque o terreno perto da via é moldado por ela.
- **Mudança de rota publicada:** cria nova versão da rota ([D08](decisoes.md#d08)).

### Jornada

- **Seed:** nova a cada saída, ou escolhida pelo jogador para repetir ou compartilhar.
- **Rumo:** em qualquer ramal, a direção da via fica a menos de 80° do rumo da entrada. Ela sempre avança nesse eixo e, por isso, nunca cruza o próprio caminho.
- **Bifurcação:** nasce de `seed + ramal + trecho`. Os dois lados se separam por pelo menos 40° e têm os dois primeiros trechos prontos, então a escolha é visível antes de ser feita. O relevo ou a vegetação esconde o lado não escolhido.
- **Caminho ativo:** da entrada até o carro. O terreno é moldado só pelas vias do caminho ativo e pelos dois lados da bifurcação mais próxima.
- **Retorno:** o caminho é a lista de escolhas; voltar regenera os mesmos trechos, na ordem inversa. Escolher o outro lado troca o fim da lista.
- **Destino opcional:** de tempos em tempos, um lado da bifurcação mostra a placa de um bairro ou posto. Esse ramal termina num túnel de ligação e sai no atlas.
- **O que fica guardado:** seed, escolhas, versão do gerador e descobertas. Poucos bytes por viagem.

### Ligação entre os dois espaços

O túnel tem os mesmos 256 m de geometria no fim da jornada e no começo da rota. No meio dele, a referência de rota troca e a posição local do carro não muda. Quem está fora não vê a troca porque a boca do túnel é fechada pela curva.

## Sorteio e bordas

- **Função única:** `sorteio(seed, sistema, i, j, n)`, com inteiros de 32 bits. `sistema` separa relevo, via, superfície, vegetação, objetos e pontos de interesse. Mudar a grama não consome números da estrada.
- **Sem ordem:** nenhum resultado depende do que foi gerado antes. Um trecho pode consultar o traçado publicado, a si mesmo e os vizinhos imediatos.
- **Borda:** um vértice na divisa é calculado a partir de sua coordenada global inteira, então os dois lados obtêm o mesmo valor. As normais usam a função de altura, e não os triângulos de um lado só.
- **Arredondamento:** posição e altura em milímetros antes de virar malha, colisor ou impressão digital.
- **Físico × decorativo:** a posição e o raio de uma árvore que pode ser atingida são físicos. A espécie, as folhas e a grama são decorativas.

### Identificadores gerados

| Coisa | Identificador |
| --- | --- |
| Trecho de rota | `rota@versão/índice`, por exemplo `mv-sh-desert@1/42` |
| Trecho de jornada | `j:seed@gerador/ramal/índice`; o ramal é a sequência de escolhas, como `0.1.0` |
| Célula | `setorX,setorZ/i,j` dentro do espaço (atlas ou jornada) |
| Objeto físico | trecho ou célula dona + sistema + número do sorteio |

## Versões

Fonte única. Outros documentos citam estes nomes. No código e no manifesto eles viram, na mesma ordem, `formatVersion`, `worldVersion`, `routeVersion`, `generatorVersion`, `sceneryVersion`, `physicsVersion` e `scoringVersion`.

| Versão | Muda quando | Efeito |
| --- | --- | --- |
| `versaoFormato` | O arquivo do manifesto muda de estrutura | Conversão na leitura |
| `versaoMundo` | Qualquer publicação no atlas | Cliente baixa a diferença |
| `versaoRota` | Traçado, ambiente ou gerador de uma rota muda | Recordes antigos viram histórico |
| `versaoGerador` | Algoritmo **físico** muda | Só vale para rotas novas ou republicadas |
| `versaoCenario` | Vegetação, materiais e decoração mudam | Nenhum efeito em recorde |
| `versaoFisica` | Rapier, dinâmica do carro, dados do carro ou matemática mudam | Novo quadro de recordes; o antigo vira histórico |
| `versaoPontuacao` | Fórmula de pontos muda | Idem |

- **Cliente antigo:** joga solo com o que tem. Para entrar numa sala ou enviar uma tentativa, precisa das mesmas `versaoGerador`, `versaoFisica` e `versaoPontuacao`; caso contrário, o jogo pede para recarregar a página.
- **Alterações persistentes** (placa, prédio, campeão) apontam para um nó ou para `rota + s + d`. Numa nova versão da rota, cada alteração é reposicionada por `s`; as que não couberem são desativadas e listadas, nunca apagadas em silêncio.
- **Mudança física** é agrupada por temporada, para não derrubar recordes toda semana.

## Divergência

Cada trecho físico tem uma impressão digital de 64 bits calculada dos seus inteiros. O manifesto traz as impressões das rotas.

1. O aparelho gera o trecho e compara.
2. Se for diferente, gera de novo uma vez.
3. Se persistir, baixa o perfil pronto daquele trecho.
4. Se ainda assim divergir, o passeio continua, mas o percurso fica bloqueado para tentativas oficiais e o caso é registrado com versão, navegador e trecho.

O Rapier em WASM promete resultados iguais entre plataformas, desde que a versão, as entradas e a ordem de criação e remoção sejam iguais ([fonte](https://rapier.rs/docs/user_guides/javascript/determinism)). A ordem de chegada das tarefas de geração varia, então seed igual **não basta** para simulação igual. As condições completas estão em [02](02-fundamentos-da-simulacao.md#repetibilidade), e a tentativa oficial resolve a ordem carregando a física inteira do percurso antes da largada ([11](11-recordes-locais-e-fantasmas.md#condições-de-uma-tentativa)).

## Manifesto

Exemplo reduzido. Posições em milímetros, dentro do setor. Os campos ficam em inglês, como o restante do código.

```json
{
  "formatVersion": 1,
  "worldVersion": 12,
  "globalSeed": "7f3a19c2",
  "nodes": [
    { "id": "midnight-valley", "kind": "neighborhood", "sector": [0, 0], "pos": [2048000, 2048000], "radius": 400000,
      "exits": [{ "id": "east", "theme": "desert", "heading": 16384 }] },
    { "id": "sunset-hills", "kind": "neighborhood", "sector": [4, 1], "pos": [1024000, 3072000], "radius": 400000,
      "exits": [{ "id": "west", "theme": "desert", "heading": 49152 }] }
  ],
  "routes": [
    {
      "id": "mv-sh-desert", "routeVersion": 1, "generatorVersion": 1, "seed": "c41d08ee",
      "a": ["midnight-valley", "east"], "b": ["sunset-hills", "west"],
      "length": 18432000, "road": "highway",
      "biomes": [[0, "field"], [3000000, "desert"]],
      "trace": { "step": 64000, "points": "<base64 de inteiros: setor, x, z e altura desejada>" },
      "hashes": "<base64: 8 bytes por trecho>"
    }
  ],
  "changes": [
    { "id": "8b0c41f2", "kind": "sign", "target": { "route": "mv-sh-desert", "s": 300000, "d": 9000 }, "content": "local-record" }
  ]
}
```

## Dados por tipo

| Dado | Autoridade | Onde fica | Duração | Versão | Transmissão | Descarte e reconstrução |
| --- | --- | --- | --- | --- | --- | --- |
| Manifesto | Publicação do mundo; arquivo local no protótipo | Banco relacional; cópia em arquivo | Permanente | `versaoMundo` | Diferença ao entrar | Baixar de novo |
| Traçado da rota | Publicação | Dentro do manifesto | Permanente | `versaoRota` | Com o manifesto | Baixar de novo |
| Perfil da via | Derivado | Cache local ou armazenamento de objetos | Descartável | `versaoGerador` | Só em divergência | Regenerar |
| Malha e colisor | Derivado, em cada aparelho | RAM e placa de vídeo | Enquanto perto | `versaoGerador` | Nunca | Regenerar |
| Cenário decorativo | Derivado, só no cliente | RAM e placa de vídeo | Enquanto visível | `versaoCenario` | Nunca | Regenerar |
| Alterações do mundo | Servidor | Banco relacional | Permanente | `versaoMundo` | Diferença | Reaplicar sobre o gerado |
| Jornada | Jogador; servidor se for em grupo | Progresso salvo | Enquanto o jogador quiser | `versaoGerador` | Seed e escolhas | Regenerar |
| Progresso solo | Aparelho do jogador | [IndexedDB](10-progressao-e-economia.md#progresso-salvo) | Até apagar | própria | Nunca é tratado como oficial | Exportar e importar |
| Marca oficial | Servidor | Banco relacional | Permanente | as três de simulação | Consulta | Não é reconstruída |
| Fantasma e comandos | Servidor; local para os próprios | Armazenamento de objetos; IndexedDB | Campeões: permanente | as três de simulação | Sob demanda | Poses recriáveis pelos comandos |
| Carros e posições ao vivo | Servidor da sala | RAM | Sessão | `versaoFisica` | Contínua | Perdidos sem dano |
| Assets | Publicação do jogo | Arquivos estáticos | Por publicação | nome com hash | HTTP com cache | Baixar de novo |

**Infraestrutura:** um banco relacional, um armazenamento de objetos e memória do processo bastam. Redis só entra quando houver mais de um processo de sala ([14](14-regioes-instancias-e-expansao.md)). Não há motivo para banco de grafos: o atlas é pequeno e cabe inteiro na memória.

## Caminho de um trecho

```mermaid
sequenceDiagram
    participant M as Manifesto
    participant F as Fila de trechos
    participant W as Worker gerador
    participant C as Cliente (imagem e física)
    participant S as Servidor
    M->>F: rota, versão, traçado, impressões
    F->>W: pedir trecho 42
    W->>W: eixo → perfil → terreno → inteiros → impressão
    W-->>F: dados e impressão
    alt impressão confere
        F->>C: malhas, colisores e consulta do piso
    else não confere depois de repetir
        F->>S: pedir perfil do trecho 42
        S-->>F: perfil pronto
        F->>C: construir a partir do perfil
    end
    C->>C: carro se afasta → descarta malha e colisor
    Note over S: o servidor reinicia
    S->>M: ler manifesto e alterações do banco
    S->>S: regenerar só os trechos com carros
    S->>S: conferir impressões antes de aceitar jogadores
```

## Armazenamento e tráfego

Premissas: rota de 20 km (79 trechos); via com 17 colunas a cada 2 m; terreno a cada 2 m em cinco células de largura; vértice visual de 32 bytes; 200 objetos de 16 bytes por célula; perfil de 16 bytes a cada 2 m; sem compressão.

| Estratégia | Uma rota | 100 rotas | 1.000 viagens completas |
| --- | --- | --- | --- |
| Malhas completas | ~214 MB (19 física, 193 visual, 2,5 objetos) | ~21 GB | ~214 GB |
| Manifesto e regeneração | ~6 KB | ~0,6 MB | ~6 MB |
| Manifesto + perfil em cache | ~0,17 MB | ~17 MB | ~0,17 GB |

**Recomendação:** manifesto e regeneração, com perfil disponível para divergência e para aparelhos lentos. Se a prova T05.9 mostrar geração cara, o perfil passa a ser baixado por padrão sem mudar o contrato.

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T04.1 | Tipos e leitura validada do manifesto, com o exemplo como teste | T02.5 | M | `src/world/manifest/` (novo) |
| T04.2 | Sorteio por sistema e coordenada, com testes de ordem | T02.3 | P | `src/core/` (novo) |
| T04.3 | Atlas em memória: nós, rotas, saída, `s`, sentidos | T04.1 | M | `src/world/atlas/` (novo) |
| T04.4 | Jornada: ramais, bifurcação, caminho ativo e retorno | T04.2, T05.2 | G | `src/world/journey/` (novo) |
| T04.5 | Impressão digital por trecho e tratamento de divergência | T05.4 | M | `src/world/` (novo) |
| T04.6 | Ferramenta que publica uma rota: calcula traçado, impressões e reservas | T05.2, T04.5 | M | `tools/world/` (novo) |
| T04.7 | Túnel de ligação entre jornada e atlas | T04.4, T05.6 | M | `src/world/journey/` (novo) |

## Riscos

| Risco | Resposta |
| --- | --- |
| Uma versão antiga do gerador precisa ser mantida | Máximo de duas; republicar rotas na virada de temporada |
| Dois ramais disputam o mesmo terreno | Ângulo mínimo e molde só pelo caminho ativo |
| Seeds ruins geram vias feias | Jornadas passam por regras de qualidade ([05](05-estrada-terreno-e-colisoes.md#qualidade-do-traçado)); rotas do atlas são escolhidas por uma pessoa |

## Critérios de aceite

- Os 72 trechos da rota do exemplo, gerados em ordem crescente, decrescente e embaralhada, têm as mesmas impressões em Chrome, Firefox, WebKit e Node.
- Trocar `versaoCenario` não muda nenhuma impressão.
- Ir por três bifurcações, voltar à entrada e escolher outro lado reconstrói tudo sem emenda.
- Acrescentar uma rota ao manifesto não muda as impressões das outras.

**Libera a etapa 05** com T04.1 e T04.2 definidas.

## O que a próxima etapa pode assumir

- Um trecho é identificado e gerado sozinho, em qualquer ordem.
- O eixo da via vem do manifesto ou da jornada, sempre no mesmo formato.
- [Versões](#versões) e [identificadores](#identificadores-gerados) têm dono aqui.
