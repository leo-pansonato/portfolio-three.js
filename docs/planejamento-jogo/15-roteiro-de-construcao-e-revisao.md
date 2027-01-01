# 15 — Roteiro de construção e revisão

## Objetivo

Transformar o plano em entregas jogáveis, na ordem certa, e registrar a revisão cruzada.

- **Resultado observável:** cada entrega pode ser jogada, medida e recusada.
- **Dependências:** todas as etapas.
- **Situação:** E0 a E3 em andamento; T01.1, T02.1 a T02.6, T03.1 a T03.7, T04.2, T05.1 a T05.5, T06.1, T06.3, T07.1 a T07.6 e T10.1 a T10.3 concluídas; T05.6 falta só nas bifurcações; T01.2 feita só no EQ-A.

## Entregas

Peso: P = 1, M = 2, G = 4. Serve para comparar entregas, não para prever prazo.

| Entrega | Marco | Demonstração | Tarefas | Peso |
| --- | --- | --- | --- | --- |
| **E0 — Base e provas** | — | Mesmo jogo de hoje, medido e com a mesma simulação em vários navegadores | T01.1 a T01.3, T02.1 a T02.5 | 12 |
| **E1 — Conduzir** | M1 | Pista de prova com subida, curva inclinada e areia | T03.1 a T03.8 | 14 |
| **E2 — Estrada** | M2 | Jornada sem fim no campo, com passeio, pontos e HUD adaptativo | T02.6, T04.1 a T04.5, T05.1 a T05.5, T05.7 a T05.9, T06.1 a T06.7, T07.1, T08.1 a T08.6 | 65 |
| **E3 — Paisagens** | M3 | Campo, deserto e floresta, com pontes, túneis e viagem de 100 km | T05.6, T07.2 a T07.9 | 25 |
| **E4 — Casa** | M4 | Garagem, bairro, rota até Sunset Hills e volta | T02.7, T04.6, T04.7, T09.1 a T09.6 | 24 |
| **E5 — Progresso** | M4 | Créditos, peças, classes, andares e um carro novo | T09.7, T10.1 a T10.7 | 21 |
| **E6 — Rival de ontem** | M5 | Percurso, placa e fantasma próprio, offline | T11.1 a T11.6 | 13 |
| **E7 — Rival de verdade** | M6 | Disputa completa entre dois bairros, sem presença ao vivo | T12.1 a T12.9 | 22 |
| **E8 — Comboio** | M7 | Dois amigos chegam juntos | T13.1 a T13.9 | 26 |
| **E9 — Cidade viva** | M8 | Várias salas, torres e segunda região | T14.1 a T14.8 | 20 |

E2 é a maior por larga margem. Ela se divide em três cortes demonstráveis:

1. **E2a — faixa:** eixo, piso e pista, sem terreno detalhado (T04.1, T04.2, T05.1 a T05.3).
2. **E2b — corredor:** terreno, colisores, fila, malhas e entrega gradual (T02.6, T04.3, T04.5, T05.4, T05.5, T05.7, T05.9, T06.1 a T06.7).
3. **E2c — ritmo:** campo, bifurcação, pontos, HUD e avaliação (T04.4, T05.8, T07.1, T08.1 a T08.6).

```mermaid
flowchart LR
    E0 --> E1 --> E2 --> P{Protótipo<br/>divertido?}
    P -- não --> A[Ajustar condução,<br/>estrada e regras] --> P
    P -- sim --> E3 --> E4 --> E5 --> E6 --> V{Reexecução<br/>confere?}
    V -- sim --> E7
    V -- não --> ALT[Marcas provisórias] --> E7
    E7 --> E8 --> G{Gatilhos de<br/>capacidade?}
    G -- sim --> E9
```

### Ordem de execução: funcional primeiro

Pedido do usuário em 2026-12-30: primeiro o que faz o jogo funcionar, depois mapa e estruturas 3D. As entregas e seus critérios não mudam; muda a ordem das tarefas entre elas. Até o bloco 6, o cenário usa desenho simples. Ordem conferida por script contra as dependências.

| Bloco | Tarefas, em ordem |
| --- | --- |
| 1. Carro e piso | T03.2, T03.4, T03.3, T03.7, T03.5, T03.6, T03.8 |
| 2. Simulação repetível | T01.1, T01.2, T02.2 a T02.5 |
| 3. Progresso e peças | T10.1, T10.3 |
| 4. Estrada gerada | T04.2, T04.1, T04.3, T05.1 a T05.5, T05.9, T02.6, T05.7 (sem acabamento), T04.5, T06.1 a T06.3, T06.7, T06.6, T04.4, T04.6, T05.8 |
| 5. Pontos e ritmo | T07.1, T08.1 a T08.6 |
| 6. Fluxo e economia | T02.7, T09.1, T10.2, T10.4, T10.6 |
| 7. Mapa e estruturas 3D | T01.3, T07.2, acabamento de T05.7, T06.4, T06.5, T05.6, T04.7, T07.3 a T07.9, T09.2 a T09.6, T10.5, T09.7, T10.7 |
| 8. Recordes locais | T11.1 a T11.6 |

Recordes locais vêm depois do mapa porque os percursos dependem das rotas entre bairros (T09.5). E7 a E9 seguem como estavam.

### Critério para avançar

| De | Só avança se |
| --- | --- |
| E0 | T02.1 sem mudar referência; linha de base registrada; T02.4 com resultado conhecido, mesmo que negativo |
| E1 | Tabela de condução verde e avaliação com média 4 ou mais |
| E2 | Quatro perguntas do protótipo aprovadas e CM2 e CM4 no orçamento |
| E3 | CM5 aprovado e capturas dos três biomas aceitas pelo usuário |
| E4 | Ida e volta entre bairros sem tela de espera |
| E5 | Progresso salvo com migração testada e economia dentro de 15% da tabela |
| E6 | 50 tentativas refeitas, ou plano alternativo escolhido |
| E7 | Concorrência e disputa completa em teste; licenças e privacidade resolvidas |
| E8 | Prova de dois aprovada em rede ruim |
| E9 | Um gatilho da etapa 14 atingido |

## Caminho crítico

A maior cadeia de dependências até cada ponto, calculada a partir das tabelas de tarefas:

- **Até o protótipo:** T02.2 → T02.3 → T04.2 → T05.1 → T05.2 → T05.4 → T05.7 → T06.3 → T05.8 ou T06.6 → T08.6.
- **Até o segundo bairro:** segue por T06.5 → T07.3 → T07.4 → T09.5.
- **Até o recorde oficial:** T11.1 → T11.2 → T11.3 → T11.4 → T12.1 → T12.2 → T12.3 → T12.4 → T12.5.
- **Até o comboio:** T13.2 → T13.3 → T13.6.

O gargalo é o conjunto eixo, terreno e entrega gradual. Nada de garagem, economia ou rede encurta esse caminho.

**Pode andar em paralelo:** T01.3 (licenças), T07.2 (lista de recursos), T10.1 (peças), T10.3 (progresso salvo) e T02.7 (fluxo do jogo). O usuário proibiu vários agentes neste projeto; paralelo aqui significa ordem livre, não equipe simultânea.

## Provas técnicas antecipadas

Prova responde uma pergunta e pode ser jogada fora. Não conta como funcionalidade.

| Prova | Pergunta | Quando | Se falhar |
| --- | --- | --- | --- |
| T02.4 | A simulação é igual em todo navegador? | E0 | Marcas provisórias em E7 |
| T03.2 | O contato por função é liso e fiel? **Sim** ([medição](03-conducao-e-camera.md#prova-do-contato)) | E1 | Raio contra malha |
| T05.9 | Gerar um trecho cabe no tempo? | E2 | Baixar perfis prontos |
| T08.5 | Carro fraco compete na própria classe? | E2 | Rever referência e teto |
| T11.4 | O servidor refaz a tentativa? | E6 | Plano alternativo da etapa 12 |
| T13.2 | Dirigir online é tão bom quanto solo? | E8 | Não lançar presença ao vivo |

## Menores recortes

| Para testar | Menor versão | Fica de fora |
| --- | --- | --- |
| Condução | Um carro, pista de prova, câmera externa | Marcas e som por superfície |
| Estrada | Campo, um tipo de via, sem bifurcação | Pontes, túneis, vegetação densa |
| Solo com garagem | Três vagas, um bairro, uma rota até o segundo, pneus e motor | Andares, decoração, aerodinâmica |
| Disputa assíncrona | Dois percursos, classe B, quadro e campeão | Temporada, troféu coletivo, avisos além do essencial |
| Comboio | Dois jogadores, convite por link, sem contato | Visita a garagem, troca de sala |
| Expansão | Segunda sala do mesmo bairro | Torres, outra região |

### Ordem de corte por prazo ou desempenho

1. Temporada, troféus coletivos, decoração.
2. Contato entre carros, visita a garagens.
3. Terceiro bioma, classes S2 e R, túneis longos.
4. Andares da garagem, diferencial e aerodinâmica como peças.
5. Vegetação densa e distância de visão.

**Nunca cortar:** condução, continuidade da estrada, quadros por segundo, progresso salvo com segurança e jogo solo sem internet.

## Matriz de requisitos

| Requisito | Responsável | Tarefas | Critério verificável |
| --- | --- | --- | --- |
| [R01](decisoes.md#requisitos-do-usuário) Estrada sem fim | [05](05-estrada-terreno-e-colisoes.md), [06](06-streaming-e-desempenho.md) | T04.4, T05.2, T05.4, T06.3 | CM4 e CM5 no orçamento, nenhuma roda sem piso |
| R02 Escolher bioma ou deixar mudar | [07](07-biomas-e-jornadas.md#tipos-de-viagem) | T07.3, T07.7 | Os três tipos de viagem acessíveis dirigindo e pelo menu |
| R03 Passeio calmo | [08](08-direcao-adaptativa-e-pontuacao.md#interface-adaptativa) | T08.3, T08.4 | Pergunta 1 do protótipo |
| R04 Competição automática | [08](08-direcao-adaptativa-e-pontuacao.md) | T08.2, T08.3 | Perguntas 2 e 3 |
| R05 Todo bioma pontua | [08](08-direcao-adaptativa-e-pontuacao.md#velocidade-de-referência) | T08.1, T07.1 | Exemplo da areia como teste |
| R06 Progressão | [10](10-progressao-e-economia.md) | T10.1 a T10.7 | Segundo carro em até 90 min sem competir |
| R07 Bairro inicial | [09](09-bairro-garagem-e-viagens.md) | T09.1 a T09.4 | Da vaga à saída em até 90 s |
| R08 Garagem de três vagas e para cima | [09](09-bairro-garagem-e-viagens.md#garagem) | T09.2, T09.7 | Troca de foco sem quadro acima de 50 ms |
| R09 Entradas progressivas | [07](07-biomas-e-jornadas.md#transição) | T07.3, T07.4, T09.4 | Teste cego do ponto de mudança |
| R10 Trânsito, antecipado pelo usuário | [D20](decisoes.md#d20) | — | Rodovia com trânsito e corrida de pontos na `master` |
| R11 Comboio e visitas | [13](13-multiplayer-em-tempo-real.md) | T13.6, T13.8 | Sequência do comboio em teste |
| R12 Bairros que crescem, regiões | [14](14-regioes-instancias-e-expansao.md) | T14.2 a T14.8 | Ensaios e gatilhos |
| R13 Recorde e campeão por bairro | [11](11-recordes-locais-e-fantasmas.md), [12](12-bairros-persistentes-e-disputas-online.md) | T11.1 a T11.6, T12.3 a T12.6 | Disputa completa em teste |
| R14 Rota física de ida e volta | [04](04-mundo-deterministico-e-persistencia.md#atlas), [09](09-bairro-garagem-e-viagens.md#ida-e-volta) | T04.6, T09.5 | Mesmas impressões nos dois sentidos |
| R15 Direção realista e barata | [03](03-conducao-e-camera.md), [02](02-fundamentos-da-simulacao.md#orçamentos-iniciais) | T03.1 a T03.8, T01.1 | Tabela de condução e orçamento |
| R16 Three.js e Rapier | [02](02-fundamentos-da-simulacao.md#limites-entre-módulos) | T02.1, T02.2 | Só o adaptador importa o Rapier |
| R17 Solo antes do online | [D15](decisoes.md#d15), [D19](decisoes.md#d19) | E0 a E6 | Solo passa com o serviço desligado |
| R18 Inspiração em soluções provadas | [01](01-diagnostico-e-referencias.md#referências-consultadas) | — | Fontes com link e data |

## Três jornadas no papel

### 1. Passeio sem pressão

| Momento | Documento | Dados e estados | Pode falhar | Aceite |
| --- | --- | --- | --- | --- |
| Abre o jogo na garagem | 09 | Progresso salvo, estado garagem | Arquivo corrompido: volta à cópia | Até duas ações para dirigir |
| Sai pelo norte e segue sem fim | 07, 04 | Seed da jornada, ramal 0 | Trecho atrasado: prioridade e, no limite, segurar o tempo | Sem tela de espera |
| Dirige a 90 km/h | 08 | HUD em Passeio; intensidade zero | HUD aparece à toa: histerese | Nada de competição na tela |
| Encontra um mirante | 10 | Descoberta, transação única | Pago duas vezes: identificador | Um pagamento |
| Volta para casa pelo menu | 09, 10 | Fim da viagem, créditos | Fecha a aba: gravação a cada 30 s | Perde no máximo 30 s |

Rende créditos sem nunca pontuar. Nenhum passo usa rede.

### 2. Recorde em bairro vizinho, campeão offline

| Momento | Documento | Dados e estados | Pode falhar | Aceite |
| --- | --- | --- | --- | --- |
| Chega dirigindo a Sunset Hills | 09, 04 | `s` até 18,4 km, destino descoberto | Impressão diferente: perfil do servidor | Mesma estrada para todos |
| Lê a placa da Saída Oeste | 11, 12 | Quadro, reinado | Serviço fora: último estado, com data | Tentativa oficial indisponível e avisada |
| Larga | 11, 12 | Bilhete, mundo isolado, tick 0 | Versão antiga: pede recarga | Mesmas condições para todos |
| Supera a marca | 11, 08 | Comandos, parciais | Conexão cai: fila e reenvio | Uma única marca |
| Espera confirmação | 12 | Em validação → oficial | Diferença: em análise, sem aviso | Nenhum aviso antes de oficial |
| Carro na praça | 12 | Aparência congelada, reinado | Duas quebras juntas: trava e releitura | Um campeão |
| Morador volta amanhã | 12, 11 | Resumo, fantasma | Fantasma não baixa: tentativa segue sem ele | Pode recuperar o título |

### 3. Comboio com troca de sala e reconexão

| Momento | Documento | Dados e estados | Pode falhar | Aceite |
| --- | --- | --- | --- | --- |
| Convite e reserva | 13, 14 | Vagas do grupo | Sala cheia: outra para todos | Ninguém separado |
| Entrada | 13, 04 | Manifesto, versões, impressões | Versão diferente: recarga antes de reservar | Mesmo mundo |
| Viagem | 13 | Bolhas separadas, previsão | Rede ruim: interpolação e correção | Limites da prova |
| Meio da rota, troca de sala | 14 | Mandato, passo combinado | Sala B não responde: A continua | Um dono por vez |
| Queda de 30 s | 13 | Vaga guardada por 60 s | Passou de 60 s: entra de novo por encontro | Volta perto do grupo |
| Chegada juntos | 13, 10 | Bônus, transações | Reenvio: identificador | Pago uma vez |

## Revisão cruzada

Feita em 2026-12-30, sobre os arquivos salvos. É revisão de planejamento: nada foi testado no jogo.

**Como:** um verificador automático conferiu links e âncoras, identificadores repetidos, dependências inexistentes, ciclos e a ordem das 102 tarefas entre as entregas. As regras que se cruzam (pontos, versões, coordenadas, capacidades, recompensas e estados) foram relidas e comparadas à mão. Os exemplos de pontos, a economia, a antecipação, o armazenamento e a carga foram calculados por script.

| Encontrado | Corrigido na origem |
| --- | --- |
| A via podia cruzar o próprio caminho, porque o limite de direção valia só dentro do ramal | [04](04-mundo-deterministico-e-persistencia.md#jornada): limite em relação à entrada |
| Critério do deslocamento de origem comparava duas viagens longas que divergem por arredondamento | [02](02-fundamentos-da-simulacao.md#critérios-de-aceite): compara antes e depois de cada deslocamento |
| Entrega gradual e protótipo não dependiam da consulta do piso nem do tratamento de atraso | [06](06-streaming-e-desempenho.md#tarefas) e [08](08-direcao-adaptativa-e-pontuacao.md#tarefas) |
| Prazo do bilhete e do reenvio se contradiziam | [12](12-bairros-persistentes-e-disputas-online.md#validação): 15 min para correr, 24 h para enviar |
| Garagem previa quatro andares, e a economia, três | [09](09-bairro-garagem-e-viagens.md#para-cima): três andares, nove carros |
| Critério de geração usava 79 trechos, número da estimativa de 20 km, e não os 72 da rota do exemplo | [04](04-mundo-deterministico-e-persistencia.md#critérios-de-aceite) |
| Nomes de versão em português no manifesto e em inglês na tentativa | [04](04-mundo-deterministico-e-persistencia.md#versões): correspondência única |
| Reta da pista de prova curta demais para 200 km/h | [03](03-conducao-e-camera.md#pista-de-prova) |

**Confirmado:**

- todo requisito tem documento, critério e tarefa; R10 e R18 não pedem construção;
- nenhuma tarefa depende de outra de uma entrega posterior, e não há ciclos;
- E0 a E6 não usam servidor;
- o recorde oficial só existe depois da reexecução ou, no plano alternativo, continua provisório;
- campeão, moradores e placas pertencem ao bairro, nunca à sala.

### Hipóteses em aberto

| Assunto | Impacto | Resolve em |
| --- | --- | --- |
| Simulação igual entre navegadores | Recorde oficial | T02.4, T11.4 |
| Tempo de gerar um trecho | Antecipação e download | T05.9 |
| Aderência e resistência por superfície | Areia, pontos | T03.4, T07.1 |
| Limites das classes | Economia e quadros | Fixados em T10.2; rever com cada carro novo |
| Pontos por minuto de quem compete | Preços | T10.6 |
| Carga por sala | Limite de 32 | T14.1 |
| Preço de hospedagem | Orçamento do online | T12.1 |

### Decisões do usuário

| Decisão | Impacto | Até quando |
| --- | --- | --- |
| Aprovar as decisões propostas | Libera a construção | Antes de E0 |
| Qual aparelho representa o vídeo integrado | Metas de EQ-B | E0 |
| Marcas reais ou nomes próprios | Publicação aberta | Antes de E7 |
| Autorizar cada download de recurso | Biomas, carros e bairro | Em T07.2 e T10.7 |
| Gastar com servidor | Tudo a partir de E7 | T12.1 |

## Tarefas

Esta etapa não cria tarefas de construção. A manutenção é: ao concluir uma entrega, atualizar o estado no [índice](README.md), as decisões que mudaram e, quando um contrato do projeto mudar, `ARCHITECTURE.md`, `ROADMAP.md` e um ADR.

## Primeira tarefa

**T02.1 — As rodas passam a perguntar o piso por um contrato.**

- **Fazer:** criar `SurfaceProbe` com uma versão plana e ligar `VehiclePhysics` a ela, sem mudar nenhum número.
- **Arquivos:** `src/world/SurfaceProbe.ts` (novo), `src/vehicle/VehiclePhysics.ts`, `test/support/`.
- **Aceite:** os 390 testes atuais passam sem regravar referências; a trajetória do teste de determinismo é idêntica à anterior nos dois carros; o passo não fica mais lento que 5%; as caixas do cenário continuam sendo obstáculo para o chassi.
- **Atenção:** hoje a roda sobe em qualquer colisor, inclusive nas caixas. Se a versão plana mudar esse comportamento, combinar com o raio atual para objetos, em vez de alterar o resultado.
- **Depois:** T03.1, a pista de prova.

**Resultado (2026-12-30, concluída):**

- **Como ficou:** a roda usa o que estiver mais perto, piso ou objeto. Com diferença de até 1 mm entre os dois, vale o raio, e por isso nada muda no plano.
- **Trajetória:** idêntica bit a bit nos dois carros, em 24,5 s de roteiro, com e sem caixas no caminho, quando o mundo já foi simulado uma vez.
- **Única mudança:** antes do primeiro passo o Rapier ainda não enxerga o chão. O G63, que nasce ao alcance dele, levava um tranco para cima de 2,2 m/s; agora assenta.
- **Tempo do passo:** mediana de 0,069 ms antes e depois, medida alternando as versões.
- **Testes:** os 390 passaram sem regravar referências; entraram 9 novos.
- **Indício para T03.2:** sem colisor de chão, só com a consulta, a posição final difere menos de 1 cm da obtida com o colisor.
