# 13 — Multiplayer em tempo real

## Objetivo

Dois amigos na mesma estrada, com a mesma sensação de direção do jogo solo.

- **Resultado observável:** convite, comboio e chegada juntos ao bairro vizinho, mesmo com uma queda de conexão no caminho.
- **Dependências:** [02](02-fundamentos-da-simulacao.md), [03](03-conducao-e-camera.md), [04](04-mundo-deterministico-e-persistencia.md), [05](05-estrada-terreno-e-colisoes.md), [06](06-streaming-e-desempenho.md#com-mais-jogadores), [11](11-recordes-locais-e-fantasmas.md), [12](12-bairros-persistentes-e-disputas-online.md).
- **Decisões aplicáveis:** [D03](decisoes.md#d03), [D21](decisoes.md#d21), [D24](decisoes.md#d24), [D25](decisoes.md#d25).

## Situação

- **Reaproveita:** o validador da etapa 12 já roda carro, estrada e Rapier em Node. O servidor de sala é o mesmo núcleo, em tempo real.
- **Muda:** entram sessão, relógio comum, previsão e correção.
- **Fica fora:** voz, texto livre, corridas com contato competitivo e mais de 8 pessoas por comboio.

## Primeiro: a prova com dois

Antes de comboio, praça ou convite: dois navegadores, uma rota, carros que se atravessam, com 100 ms de ida e volta, variação de 20 ms e 2% de perda simulados. Se a direção piorar em relação ao solo, para-se aqui.

## Autoridade

| Assunto | Cliente envia | Servidor faz | Volta para o cliente |
| --- | --- | --- | --- |
| Carro próprio | Comandos por passo, numerados | Simula na bolha do carro | Estado exato do passo confirmado |
| Outros carros | — | Escolhe quem interessa | Pose compacta, 20 por segundo |
| Pontos | — | Calcula com a mesma regra | Total e multiplicador, 2 por segundo |
| Terreno | Impressão do trecho atual | Compara | Perfil do trecho, se diferente |
| Entrar, sair, contato, comboio | Pedido com identificador | Valida e decide | Confirmação |
| Compra e montagem | Pedido | Serviço da etapa 12 | Novo estado do carro |
| Câmera, qualidade, som, HUD | Nada | Nada | — |

**Recorde oficial não muda:** continua sendo tentativa isolada, validada como na [etapa 12](12-bairros-persistentes-e-disputas-online.md#validação). Durante uma tentativa, o jogador aparece aos outros como fantasma.

### O carro próprio

1. O cliente aplica o comando na hora e guarda comandos e estado de cada passo, por 1 s.
2. O relógio do cliente anda à frente do servidor por metade da ida e volta mais 2 a 3 passos de folga.
3. O servidor usa o comando do passo certo. Se não chegou, repete o último por até 10 passos, menos as trocas de marcha, e depois solta o acelerador.
4. Dez vezes por segundo, devolve o estado completo do carro e o último passo processado.
5. Se for diferente do guardado, o cliente volta àquele passo, corrige e refaz os seguintes. Refazer 10 passos custa cerca de 0,4 ms.
6. A imagem absorve a correção em até 150 ms, sem salto. Acima de 3 m, corrige de uma vez, com breve transição.

Como a simulação é repetível, a correção só deveria acontecer quando um comando se perde ou há contato.

### Os outros carros

- Desenhados com cerca de 100 ms de atraso, entre duas poses recebidas; sem pose nova, extrapolam por até 250 ms e depois somem aos poucos.
- Rodas, luzes, som e fumaça são calculados em cada aparelho.
- Pose compacta: 34 bytes, com posição em milímetros dentro do [setor](02-fundamentos-da-simulacao.md#coordenadas), rotação, velocidade, esterço, rotação do motor e luzes.

### Bolhas e contato

- **Padrão:** cada carro na sua bolha, com origem própria. Ninguém empurra ninguém, e duas pessoas distantes não disputam precisão.
- **Contato opcional:** se todos os membros de um comboio aceitarem, carros a menos de 50 m dividem uma bolha no servidor. O cliente prevê só o próprio carro; a batida chega com a correção.
- **Proteção:** ao entrar na bolha sobreposto a outro carro, o contato só liga depois de se afastarem.
- **Fora do comboio,** nunca há contato.

## Terreno e divergência

- Ao entrar, o cliente confere `versaoMundo`, `versaoGerador` e `versaoFisica`. Diferente: pede recarga.
- Cliente e servidor geram os mesmos trechos separadamente. O cliente manda a impressão do trecho em que está; se for outra, recebe o perfil e reconstrói ([divergência](04-mundo-deterministico-e-persistencia.md#divergência)).
- **Ninguém precisa do estado de todos.** Cada um confere só o próprio carro e os trechos em que anda. Clientes com áreas carregadas diferentes não são comparados entre si.
- Se o carro divergir mais de três vezes em 10 s sem perda de comando, o servidor manda o estado completo, registra o caso e a sessão perde o direito a pontos até voltar a conferir.

## Comboio

```mermaid
sequenceDiagram
    participant A as Ana, sala 1
    participant S as Serviço
    participant B as Bia, sala 2
    participant X as Sala de destino
    A->>S: convidar Bia
    S-->>B: convite, vale 2 min
    B->>S: aceitar
    S->>X: reservar vagas para o comboio inteiro
    X-->>S: vagas e bilhetes
    S-->>B: bilhete e versões
    B->>X: conectar com o bilhete
    X-->>B: manifesto, relógio e carros próximos
    B->>B: gerar trechos e conferir impressões
    B->>X: pronta
    X-->>A: Bia entrou
    A->>X: comandos por passo
    B->>X: comandos por passo
    X-->>A: próprio estado e pose de Bia
    X-->>B: próprio estado e pose de Ana
    Note over B: a conexão de Bia cai
    X->>X: guarda a vaga por 60 s, carro para e fica translúcido
    B->>X: reconectar
    X-->>B: estado atual, retorno à pista perto do comboio
    A->>X: chega ao portal de Sunset Hills
    B->>X: chega ao portal
    X-->>A: chegada do comboio
    X-->>B: chegada do comboio
```

| Situação | Regra |
| --- | --- |
| Tamanho | Até 8 |
| Sem vaga para todos | Ninguém é separado: o comboio vai para uma sala com espaço |
| Entrada tardia | Escolhe entre sair do bairro ou aparecer 200 m atrás do líder, na via, parado e translúcido por 5 s |
| Jornada em grupo | A seed e as escolhas do líder valem para o comboio |
| Bifurcação diferente | No atlas, cada um segue sua rota e o comboio continua. Na jornada, quem escolher outro lado recebe um aviso e pode voltar ou encontrar o grupo |
| Distância | Acima de 3 km, oferece "encontrar o grupo", fora de corrida |
| Líder sai | Passa a quem está há mais tempo |
| Pontos | Individuais. Bônus do comboio só na chegada: 500 cr a mais se pelo menos dois chegarem com até 2 min de diferença, uma vez por hora |
| Pausa | O menu abre, mas o mundo segue: o carro encosta e fica translúcido |

### Visitar garagens

Permissão do dono: ninguém, amigos, bairro ou todos (padrão: amigos). O visitante vê carros e decoração a partir de dados; é um interior só dele, sem física nem posição de outros. O dono não precisa estar conectado.

## Transporte e ferramentas

São três escolhas separadas.

| Camada | Opções | Recomendação |
| --- | --- | --- |
| **Protocolo** | WebSocket: em toda parte, em ordem, trava quando perde pacote. WebRTC: sem ordem, mais complexo de operar. WebTransport: sem ordem e moderno, sem suporte nativo no Node | WebSocket na prova; WebTransport se a perda real piorar a direção |
| **Biblioteca** | Colyseus: salas, reserva, reconexão, transporte trocável. `ws` ou uWebSockets.js: mínimo, com tudo por fazer. geckos.io: WebRTC | Colyseus para salas e ciclo de vida, com mensagens binárias próprias para comandos e poses |
| **Hospedagem** | Servidor próprio, máquina virtual perto dos jogadores, plataforma que gerencia salas | Uma máquina na região dos primeiros jogadores; decidir em T12.1 com preço real |

O estado sincronizado automaticamente da biblioteca serve para lista de jogadores e comboio, não para física a 60 passos por segundo.

### Mensagens

| Mensagem | Sentido | Frequência | Conteúdo |
| --- | --- | --- | --- |
| `Commands` | cliente → servidor | 20/s | 3 passos novos; em transporte sem garantia, também os 6 anteriores |
| `SelfState` | servidor → cliente | 10/s | Passo confirmado e estado do carro |
| `NearbyPoses` | servidor → cliente | 20/s | Até 24 carros |
| `ChunkCheck` | nos dois sentidos | por trecho | Índice e impressão |
| `Event` | nos dois sentidos | quando houver | Pedido ou fato, com identificador e confirmação |

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T13.1 | Mensagens com codificação própria e testes de ida e volta | T02.5, T11.3 | M | `src/net/protocol/` (novo) |
| T13.2 | **Prova:** dois clientes, previsão, correção e rede ruim simulada | T13.1, T12.4 | G | `server/rooms/`, `src/net/` (novos) |
| T13.3 | Sala: entrada, relógio, quem interessa, reconexão | T13.2 | G | `server/rooms/` |
| T13.4 | Outros carros na tela: interpolação, efeitos e translucidez | T13.2 | M | `src/render/`, `src/components/` |
| T13.5 | Conferência de trecho e correção | T13.3, T04.5 | M | `server/`, `src/net/` |
| T13.6 | Amigos, convite, comboio e reserva | T13.3, T12.2 | G | `server/`, `src/ui/` |
| T13.7 | Contato opcional em bolha comum | T13.3 | G | `server/rooms/` |
| T13.8 | Visita a garagens | T12.2, T09.7 | M | `src/app/`, `src/ui/` |
| T13.9 | Sons, nomes, silenciar, bloquear e denunciar | T13.6 | M | `src/ui/`, `server/` |

## Riscos

| Risco | Resposta |
| --- | --- |
| Direção pior que no solo | A prova T13.2 vem antes de todo o resto |
| Atraso em rede móvel com WebSocket | Medir perda real; trocar de transporte sem mudar mensagens |
| Contato entre carros parece errado | Continua opcional; pode não ser lançado |
| Assédio | Sem texto livre, bloqueio em todas as salas, carros que se atravessam |

## Critérios de aceite

- **Prova:** na rede simulada acima, correções visíveis abaixo de uma por minuto e erro de posição abaixo de 10 cm em 95% do tempo.
- Teste cego: a maioria não distingue o próprio carro solo do online a 100 ms.
- A sequência do comboio passa em teste automático, com queda de 30 s.
- Três jogadores em rotas diferentes não recebem dados uns dos outros.
- Um cliente alterado que envia posição não consegue mover o carro.

**Libera a etapa 14** com T13.3 medida.

## O que a próxima etapa pode assumir

- Uma sala tem entrada, saída, reserva e reconexão.
- O custo por carro e por mensagem pode ser medido em situação real.
