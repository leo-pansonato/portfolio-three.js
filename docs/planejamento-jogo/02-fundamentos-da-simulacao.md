# 02 — Fundamentos da simulação

## Objetivo

Definir as bases que todas as outras etapas usam: módulos, unidades, tempo, coordenadas, repetibilidade e orçamentos.

- **Resultado observável:** o carro percorre 100 km num mundo sem relevo, com a origem se deslocando, sem tremor nem mudança de trajetória; o mesmo percurso roda em Node com o mesmo resultado.
- **Dependências:** [01](01-diagnostico-e-referencias.md).
- **Decisões aplicáveis:** [D01](decisoes.md#d01), [D02](decisoes.md#d02), [D03](decisoes.md#d03), [D23](decisoes.md#d23).

## Situação

- **Já existe:** passo fixo e interpolação em `RapierPhysicsWorld`, contrato `PhysicsWorld`, `InputFrame`, unidades e eixos do ADR-0002, simulação testada em Node.
- **Reaproveita:** tudo isso, mais o desenho de `SimulationHost` do item P2-10 do `ROADMAP.md`.
- **Muda:** posição absoluta deixa de ser global; funções matemáticas da simulação passam a ser próprias.
- **Fica fora:** mover a física para outro processo do navegador. Um passo custa menos de 0,05 ms, então ainda não se paga.

## Limites entre módulos

```mermaid
flowchart TB
    subgraph nucleo["Núcleo: roda no navegador e em Node"]
        regras["game/ (novo)<br/>pontos, tentativa, economia"]
        mundo["world/ (novo)<br/>gerador e consulta do piso"]
        sim["vehicle/ + physics/PhysicsWorld<br/>carro e contrato da física"]
        base["core/ (novo)<br/>tempo, coordenadas, matemática, sorteio"]
    end
    subgraph navegador["Só no navegador"]
        rend["render/ camera/ audio/ ui/"]
        entrada["input/"]
        guarda["persistence/ (novo)"]
        fluxo["app/ (novo)<br/>abertura, garagem, viagem"]
    end
    rapier["physics/RapierPhysicsWorld<br/>adaptador"]
    servidor["server/ (novo, só na etapa 13)"]
    regras --> mundo & sim & base
    mundo --> base
    sim --> base
    rapier --> sim
    fluxo --> regras & rend & entrada & guarda & rapier
    rend --> mundo & sim
    servidor -.-> regras & rapier
```

| Regra | Como verificar |
| --- | --- |
| O núcleo não importa `render`, `ui`, `audio`, DOM nem `THREE.Scene`. Classes de vetor do Three continuam permitidas, porque funcionam em Node | `eslint.config.mjs`, **implementado (T02.2)**: também barra `Math.random`, `Date` e `performance` no núcleo. O adaptador do Rapier fica fora, porque ainda desenha os colisores do modo dev |
| Só o adaptador importa o Rapier | já vale hoje |
| A apresentação lê estado e não decide regra | revisão |
| Persistência e rede recebem dados simples, sem classes | teste de ida e volta em JSON |

`app/` tira de `main.ts` o fluxo entre abertura, garagem, viagem e tentativa. `main.ts` fica só com a montagem.

**Alternativas.** Monorepo com pacotes agora: descartado em [D02](decisoes.md#d02). Tudo dentro das classes atuais: impede o servidor de reutilizar regras.

## Unidades e eixos

- Valem as do ADR-0002: metro, quilograma, segundo, radiano e newton; +Y para cima; no carro, +X frente e +Z direita.
- **Distância na rota:** metros a partir do nó A da rota, sempre crescente de A para B, qualquer que seja o sentido da viagem.
- **Lateral d:** metros a partir do eixo da via; positivo à direita de quem vai de A para B.
- **Velocidade** nas regras em m/s; km/h só em texto e tabelas.
- **Grandezas guardadas ou transmitidas** são inteiras: posição em milímetros, ângulo em 1/65.536 de volta, tempo em passos.

## Tempo

- **Passo:** 1/60 s, fixo. Contador `tick` inteiro por mundo físico.
- **Interpolação:** a que já existe; a imagem fica até um passo atrás.
- **Entrada:** uma amostra por passo. Hoje o `InputFrame` vale para todos os passos do quadro; ao gravar uma tentativa, guarda-se o valor usado em cada passo. A troca de marcha não está no `InputFrame`: é um evento (`GearSelector.request`), gravado no passo em que é atendido.
- **Regras de jogo** (pontos, tentativa, multiplicador) avançam por passo, nunca por quadro.
- **Quadro muito longo:** o limite atual de 0,1 s continua no passeio. Em tentativa, tempo descartado invalida a comparação e a tentativa é encerrada como interrompida.

## Coordenadas

| Referência | Tipo | Uso |
| --- | --- | --- |
| **Global** | `setorX`, `setorZ` inteiros + `x`, `z` em [0, 4096) m + `y` m | Mundo, gravação, rede, sorteio |
| **Local** | metros a partir da origem da bolha | Rapier, Three.js, câmera, efeitos |
| **Rota** | rota + `s` + `d` | Pontos, percurso, placas, fila de carregamento |
| **Trecho** | rota + índice, `floor(s / 256)` | Geração e descarte |
| **Célula** | índices globais inteiros de 128 m | Terreno e objetos |

- 1 setor = 32 células por lado; 1 trecho = 2 células de comprimento. Setor, célula e passo de origem são potências de 2, então os limites são exatos.
- `s` é a ordem ao longo do caminho, não substitui a posição: dois trechos podem estar próximos no espaço e distantes em `s`.

```ts
/** src/core/coordinates.ts (T02.5) */
interface GlobalPosition { sectorX: number; sectorZ: number; x: number; y: number; z: number } // m
interface RoutePosition { routeId: string; s: number; d: number } // m
```

### Origem que se desloca

1. No começo de um passo, antes do controle do carro, verificar a posição local do chassi.
2. Se `|x|` ou `|z|` passar de 768 m, escolher o múltiplo de 512 m que traz o carro para mais perto de zero.
3. Subtrair esse valor de todos os corpos, da pose anterior usada na interpolação, da câmera, das marcas e das partículas. Somá-lo à origem global da bolha.
4. Velocidade, rotação, suspensão, rodas, motor, `tick`, `s` e pontos não mudam.

| Cuidado | Tratamento |
| --- | --- |
| Precisão | Subtrair 512 de um valor entre 512 e 1.024 é exato em 32 bits. O carro não perde nada; objetos que se afastam da origem perdem no máximo 0,06 mm |
| Consulta de raio | Os raios enxergam os colisores do último passo. O deslocamento precisa propagar as posições antes de qualquer consulta, e a consulta analítica do piso ([D04](decisoes.md#d04)) reduz essa dependência |
| Contatos | Todos os corpos andam juntos, então a posição relativa se mantém |
| Marcas e fumaça | Guardam posição relativa à origem do trecho, não à do mundo |
| Repetição | A decisão depende só da posição no passo; a mesma tentativa desloca no mesmo `tick` |

**Alternativa:** recriar o mundo físico a cada deslocamento. Mais simples de entender, mas quebra contatos e custa mais.

## Identificadores

- **Conteúdo fixo** (carro, bairro, bioma, peça): texto estável em minúsculas, sem marca visível. O `bmw_f82` atual é mantido como identificador legado.
- **Conteúdo gerado:** calculado a partir do lugar, com a regra em [04](04-mundo-deterministico-e-persistencia.md#identificadores-gerados).
- **Fatos do jogador** (tentativa, transação, viagem): UUID criado uma vez, reaproveitado em reenvios.

## Repetibilidade

Dois níveis, porque o custo é diferente.

| Nível | Exige | Usado em |
| --- | --- | --- |
| **Mundo igual** | Mesmo gerador, mesmas operações permitidas | Todos os modos |
| **Simulação igual** | Mundo igual + mesma versão do Rapier + mesmos comandos por passo + mesma ordem de criação e remoção de corpos + matemática própria | Fantasma verificável e recorde oficial |

- **Operações permitidas** no núcleo repetível: `+ − × ÷`, `Math.sqrt`, comparação, inteiros de 32 bits com `Math.imul`. A raiz quadrada precisa de teste nos três navegadores, porque o texto que consultei a trata como exata mas não é garantia do padrão.
- **Substituir** seno, cosseno, arco tangente, potência, exponencial e hipotenusa por funções próprias, com erro máximo declarado e teste.
- **Proibido** no núcleo: `Math.random`, data e hora, ordem de chegada de tarefas.

**Implementado (T02.3 e T02.4), 2026-12-30.** As funções ficam em `src/core/math.ts` (erro de até 2 unidades da última casa; 4 em tangente e potência) e o sorteio em `src/core/random.ts`. O lint impede `Math.sin` e parentes, e o operador `**`, no núcleo.

- **Resultado:** o mesmo roteiro de 15 s, com os dois carros no plano e em três pontos da pista de prova, deu trajetória idêntica bit a bit no Node 22, Chromium 161, Firefox 162 e WebKit 27, no Linux do CI. A raiz quadrada também coincidiu.
- **Como repetir:** `.github/workflows/determinism.yml` compara os motores em cada PR que toca a simulação (`tools/determinism`).
- **Falta provar:** aparelhos com processador ARM, como celulares e Macs recentes; o CI só tem x86.
- **Custo:** passo mediano da física de 0,072 para 0,084 ms.

## Medição e orçamentos

### Equipamentos de referência

| Id | Equipamento | Situação |
| --- | --- | --- |
| **EQ-A** | i5-13420H com RTX 3050, 1080p | Máquina atual; medições existentes |
| **EQ-B** | Notebook com vídeo integrado, 1080p em qualidade baixa | **A confirmar** qual aparelho está disponível |
| **EQ-C** | Celular intermediário | Fora do compromisso até haver controle por toque |

### Cenários

| Id | Cenário | Mede |
| --- | --- | --- |
| CM1 | Parado na garagem | Custo de base |
| CM2 | 200 km/h por 60 s em estrada | Geração, quadro, travadas |
| CM3 | Derrapagem com fumaça e marcas | Efeitos |
| CM4 | Viagem de 10 km com piloto automático de teste | Percentis e memória |
| CM5 | Viagem de 100 km por três ambientes | Resistência ([07](07-biomas-e-jornadas.md#viagem-de-100-km)) |
| CM6 | Retorno de 3 km sobre a mesma rota | Descarte e reconstrução |

### Orçamentos iniciais

Metas *a validar*, com 60 quadros por segundo (16,7 ms).

| Item | EQ-A | EQ-B |
| --- | --- | --- |
| Quadro p95 / p99 | ≤ 16,7 / ≤ 20 ms | ≤ 16,7 / ≤ 25 ms |
| Quadro mais longo depois do início | ≤ 50 ms | ≤ 80 ms |
| CPU: simulação e regras | ≤ 1 ms | ≤ 2 ms |
| CPU: entregar trechos prontos | ≤ 2 ms | ≤ 3 ms |
| CPU: preparar o desenho | ≤ 4 ms | ≤ 6 ms |
| GPU por quadro | ≤ 8 ms | ≤ 14 ms |
| Chamadas de desenho | ≤ 400 | ≤ 250 |
| Triângulos visíveis | ≤ 1,5 milhão | ≤ 0,6 milhão |
| Memória JavaScript | ≤ 350 MB | ≤ 300 MB |
| Crescimento entre o km 10 e o km 100 | ≤ 5% | ≤ 5% |
| Download até dirigir | ≤ 20 MB | ≤ 20 MB |
| Download por ambiente novo | ≤ 12 MB | ≤ 8 MB |

Um orçamento estourado abre uma tarefa ou uma decisão; não se troca a meta em silêncio.

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T02.1 | Criar o contrato `SurfaceProbe` ([03](03-conducao-e-camera.md#consulta-do-piso)) com uma implementação plana e fazer as rodas usá-lo, sem mudar resultado | — | M | `src/vehicle/VehiclePhysics.ts`, `src/world/SurfaceProbe.ts` (novo), `test/support/` |
| T02.2 | Regra de lint dos limites de módulos | — | P | `eslint.config.mjs` |
| T02.3 | Matemática própria e sorteio reproduzível, com testes de erro máximo | T02.2 | M | `src/core/` (novo) |
| T02.4 | Usar a matemática própria na simulação e comparar o mesmo roteiro em Chrome, Firefox, Safari ou WebKit e Node | T02.3 | M | `src/vehicle/`, `test/physics/` |
| T02.5 | Coordenadas globais e conversões | T02.3 | P | `src/core/coordinates.ts` (novo) |
| T02.6 | Origem que se desloca, com teste de 100 km | T02.1, T02.5 | G | `src/physics/RapierPhysicsWorld.ts`, `src/render/TireMarks.ts`, `src/render/TireSmoke.ts`, câmeras |
| T02.7 | **Em parte:** a garagem tem estados próprios em `src/app/`; o resto do fluxo segue em `main.ts`. Extrair o fluxo de `main.ts` para estados de aplicação, sem mudar comportamento | T02.2 | G | `src/main.ts`, `src/app/` (novo) |

## Riscos

| Risco | Sinal | Resposta |
| --- | --- | --- |
| Deslocar a origem custa caro com muitos colisores | Quadro longo no `tick` do deslocamento | Medir em T02.6; se passar de 2 ms, deslocar só ao trocar de trecho, com menos colisores ativos |
| Resultado diferente entre navegadores mesmo com D23 | T02.4 falha | Procurar a primeira divergência por passo; se não houver solução, usar a [alternativa de validação da etapa 12](12-bairros-persistentes-e-disputas-online.md#validação) |
| Extração de `main.ts` vira reescrita | Muitas mudanças de comportamento juntas | Um estado por vez, com os testes atuais verdes |

## Critérios de aceite

- T02.1: todos os testes e referências atuais passam sem regravação.
- T02.4: a mesma tentativa de 3 min termina com o mesmo resumo de estado em todos os ambientes testados.
- T02.6: em cada deslocamento de uma viagem simulada de 100 km, a posição global do carro muda no máximo 0,01 mm, velocidade e rotação ficam idênticas, e câmera, marcas e `s` não saltam.
- Nenhum arquivo do núcleo importa código de tela.

**Libera a implementação da etapa 03** com T02.1 concluída. As demais tarefas podem seguir em paralelo até a etapa 05.

## O que a próxima etapa pode assumir

- Passo, unidades e [coordenadas](#coordenadas) definidos aqui.
- As rodas recebem o piso por um contrato, não por um colisor específico.
- [Orçamentos](#orçamentos-iniciais) e cenários têm identificador.
