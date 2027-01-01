# Planejamento do jogo: estradas geradas, bairros e disputas

Índice vivo. Comece por aqui, siga a ordem da tabela e volte para saber em que ponto o plano está.

- **Situação:** planejamento concluído e revisado em 2026-12-30. Construção iniciada em 2026-12-30: T01.1, T02.1 a T02.5 e T03.1 a T03.7, T04.2, T05.1 a T05.5, T02.6, T06.1, T06.3, T07.1 a T07.6 e T10.1 a T10.3 concluídas; T05.6 falta só nas bifurcações; T01.2 feita na máquina atual ([medição](../medicoes/2026-12-30-linha-de-base.md)).
- **Início:** 2026-12-30.
- **Próxima ação:** ver [Próxima ação](#próxima-ação).

## Visão

O jogador sai da garagem, escolhe uma estrada pela paisagem e dirige pelo prazer de dirigir. Quando acelera com consistência, o jogo passa a contar pontos sem abrir menu. Quando alivia, volta o passeio. Mais tarde, ele chega dirigindo ao bairro de outra comunidade, supera o recorde local e vê o próprio carro exposto na praça até alguém recuperar o título.

## Escopo

| Dentro | Depois | Fora |
| --- | --- | --- |
| Estrada gerada, três ambientes, garagem, bairro, pontuação, economia e recordes, tudo individual | Disputas online assíncronas, comboio, salas regionais | Trânsito de IA na primeira versão, polícia, pedestres, dano visual, compra com dinheiro real |

- **Tecnologia mantida:** Three.js na renderização e Rapier 3D WASM na física.
- **Ordem obrigatória:** o jogo solo precisa ser divertido e funcionar sem servidor antes de qualquer infraestrutura online.

## Marcos jogáveis

| Marco | O que dá para jogar | Etapas de origem |
| --- | --- | --- |
| M1 — Conduzir | Pista curta com subida, curva inclinada e areia | 02, 03 |
| M2 — Estrada | Uma rota gerada sem fim, com passeio e pontos | 04, 05, 06, campo de 07, 08 |
| M3 — Paisagens | Três ambientes com entradas que mudam aos poucos | 07 |
| M4 — Casa | Garagem, bairro, segundo destino, compras e melhorias | 09, 10 |
| M5 — Rival de ontem | Recordes locais e fantasmas | 11 |
| M6 — Rival de verdade | Recordes oficiais entre bairros, sem presença simultânea | 12 |
| M7 — Comboio | Dois amigos na mesma estrada | 13 |
| M8 — Cidade viva | Salas, regiões e bairros que crescem | 14 |

O detalhamento das entregas fica em [15](15-roteiro-de-construcao-e-revisao.md).

## Etapas e estado

Estado do **planejamento**; validação no jogo é outra coisa e está nos critérios de cada etapa.

| Arquivo | Assunto de que é a fonte oficial | Depende de | Estado |
| --- | --- | --- | --- |
| [decisoes.md](decisoes.md) | Glossário, requisitos e decisões | — | vivo |
| [01-diagnostico-e-referencias.md](01-diagnostico-e-referencias.md) | Estado atual, referências, diferencial | — | revisado |
| [02-fundamentos-da-simulacao.md](02-fundamentos-da-simulacao.md) | Limites de módulos, unidades, tempo, coordenadas, orçamentos | 01 | revisado |
| [03-conducao-e-camera.md](03-conducao-e-camera.md) | Contato com o piso, dirigibilidade, câmera | 02 | revisado |
| [04-mundo-deterministico-e-persistencia.md](04-mundo-deterministico-e-persistencia.md) | Mundo, manifesto, seeds, versões, armazenamento | 02 | revisado |
| [05-estrada-terreno-e-colisoes.md](05-estrada-terreno-e-colisoes.md) | Algoritmo da estrada e do terreno, colisores | 03, 04 | revisado |
| [06-streaming-e-desempenho.md](06-streaming-e-desempenho.md) | Ciclo de vida dos trechos, filas, LOD | 02, 05 | revisado |
| [07-biomas-e-jornadas.md](07-biomas-e-jornadas.md) | Biomas, superfícies, transições | 03, 05, 06 | revisado |
| [08-direcao-adaptativa-e-pontuacao.md](08-direcao-adaptativa-e-pontuacao.md) | Pontos, HUD adaptativo, primeiro protótipo | 03, 05, 07 | revisado |
| [09-bairro-garagem-e-viagens.md](09-bairro-garagem-e-viagens.md) | Bairro, garagem, viagens | 04, 05, 07, 08 | revisado |
| [10-progressao-e-economia.md](10-progressao-e-economia.md) | Créditos, classes, melhorias, progresso salvo | 03, 08, 09 | revisado |
| [11-recordes-locais-e-fantasmas.md](11-recordes-locais-e-fantasmas.md) | Percursos, tentativas, fantasmas | 04, 08, 09, 10 | revisado |
| [12-bairros-persistentes-e-disputas-online.md](12-bairros-persistentes-e-disputas-online.md) | Identidade, moradia, recorde oficial, avisos | 04, 10, 11 | revisado |
| [13-multiplayer-em-tempo-real.md](13-multiplayer-em-tempo-real.md) | Autoridade, replicação, comboio | 02 a 06, 11, 12 | revisado |
| [14-regioes-instancias-e-expansao.md](14-regioes-instancias-e-expansao.md) | Capacidade, salas, regiões | 12, 13 | revisado |
| [15-roteiro-de-construcao-e-revisao.md](15-roteiro-de-construcao-e-revisao.md) | Entregas, matriz de requisitos, revisão | todas | revisado |

## Convenções

- **Uma regra, um lugar.** Fórmulas, contratos e limites têm um dono; os outros arquivos apontam para ele.
- **Tarefas:** `T<etapa>.<n>`, por exemplo `T05.3`. Identificadores não são reaproveitados.
- **Esforço relativo:** P (pequeno), M (médio), G (grande), GG (precisa ser dividido antes de começar).
- **Origem de cada afirmação:** *requisito* (pedido do usuário), *observado* (visto no código, medido ou lido na fonte citada), *proposta* e *hipótese* (falta validar).
- **Caminhos** marcados com (novo) ainda não existem.

## Próxima ação

1. **Usuário:** o plano foi aprovado em 2026-12-30; faltam as [decisões em aberto](15-roteiro-de-construcao-e-revisao.md#decisões-do-usuário).
2. **Construção:** a estrada sem fim já é dirigível ([andamento](05-estrada-terreno-e-colisoes.md#andamento)); a seguir, o bloco 5, pontos e ritmo. A T03.8 e a T05.8 (avaliação por quem joga) dependem do usuário. A ordem é [funcional primeiro](15-roteiro-de-construcao-e-revisao.md#ordem-de-execução-funcional-primeiro), a pedido do usuário.

**Para retomar em outra sessão:** ler este índice, as decisões e o documento da entrega em curso. Tarefa concluída é registrada no `ROADMAP.md`; decisão alterada, em `decisoes.md`.

## Hipóteses pendentes

As que mais podem mudar o plano: simulação igual em todos os navegadores e tempo de gerar um trecho. A lista completa, com a tarefa que resolve cada uma, está na [etapa 15](15-roteiro-de-construcao-e-revisao.md#hipóteses-em-aberto).
