# 01 — Diagnóstico e referências

## Objetivo

Saber de onde o jogo parte, o que já funciona em jogos parecidos e o que precisa ser provado primeiro.

- **Resultado observável:** lista de reaproveitamento, lacunas, diferencial e menor protótipo que testa a diversão.
- **Dependências:** nenhuma.
- **Decisões aplicáveis:** [D01](decisoes.md#d01), [D02](decisoes.md#d02), [D20](decisoes.md#d20), [D22](decisoes.md#d22).

## O que existe hoje

Tudo abaixo foi *observado* no código em 2026-12-30, no commit `32310d1`, salvo indicação.

| Área | Situação | Onde |
| --- | --- | --- |
| Base | TypeScript 5.9.3 estrito, Three.js 0.182, Rapier `rapier3d-compat` 0.19.3, React 19 só na interface, Vite 7.3, Vitest 5. Node 22 na CI | `package.json`, `.github/workflows/ci.yml` |
| Tamanho | Cerca de 14,3 mil linhas em `src/`, 390 testes | `src/`, `test/` |
| Física | Passo fixo de 1/60 s com interpolação, atrás do contrato `PhysicsWorld` | `src/physics/PhysicsWorld.ts`, `src/physics/RapierPhysicsWorld.ts` |
| Veículo | Dinâmica própria: suspensão, pneu, roda com inércia, motor, câmbio, diferenciais, ABS, tração e estabilidade. Cada roda usa um raio do Rapier | `src/vehicle/` |
| Repetibilidade | Mesmos comandos dão a mesma trajetória bit a bit a 30, 60 e 144 FPS, na mesma máquina | `test/physics/vehicle-determinism.test.ts` |
| Carros | BMW M4 e Mercedes G63, calibrados por testes reais publicados | `src/data/vehicles/` |
| Mundo | Plano de 2 km com três caixas | `src/components/Environment.ts`, `src/render/Ground.ts` |
| Imagem | WebGL2, sombras em cascata, bloom, resolução adaptativa, três qualidades | `src/render/`, `src/managers/LightingManager.ts` |
| Câmera | Externa com mola, capô, cockpit e passeio de inspeção | `src/components/CameraController.ts`, `src/camera/` |
| Entrada | Teclado e controle convertidos em `InputFrame` | `src/input/` |
| Interface | HUD e menu de pausa em React, com configurações salvas | `src/ui/`, `src/settings/` |
| Transições | Abertura de garagem com carro de luz e "amanhecer" reutilizável | `src/opening/`, `src/render/DawnTransition.ts` |
| Medição | Contagem de quadros, testes de cenário e scripts avulsos; não há painel de tempo por sistema | `src/managers/PerformanceManager.ts`, item P3-1 do `ROADMAP.md` |

### Medições

| O quê | Valor | Condição |
| --- | --- | --- |
| Passo completo de um carro | mediana 0,033 ms, média 0,038 ms, p99 0,15 ms | Node 24, i5-13420H, piso plano, 6 mil passos |
| 50 carros, um mundo físico cada | 1,82 ms por tique | mesma máquina, um processo |
| Imagem na placa de vídeo | cerca de 3,9 ms | RTX 3050, 1080p, qualidade média, cenário vazio |
| Download inicial | cerca de 15 MB | registro anterior no `docs/HANDOFF.md` |

As duas primeiras linhas foram medidas para este plano. Elas não incluem relevo, obstáculos nem rede.

### Lacunas que o plano precisa resolver

1. **O piso é um plano infinito em vários lugares.** `createGroundCollider`, a altura fixa de `src/render/TireMarks.ts`, o `Ground` e a cena de caixas supõem `y = 0`.
2. **Pneu parado em rampa.** O projeto registra que o carro deve deslizar lentamente numa subida, mesmo freado (`docs/HANDOFF.md`, não medido). Sem corrigir isso, não há serra.
3. **Aderência única.** `WheelStepInput.grip` já existe por roda, mas só recebe o fator do eixo. É o ponto de entrada natural para asfalto, areia e grama.
4. **Repetibilidade só na mesma máquina.** O Rapier em WASM é determinístico entre plataformas, mas a documentação avisa que `Math.sin` e similares não são. O código do veículo usa essas funções em 8 arquivos de `src/vehicle/`.
5. **Botão de impulso.** `boostTorqueMultiplier` aumenta o torque em 30%. Precisa de regra antes de existir recorde.
6. **`main.ts` concentra o fluxo.** São 520 linhas; garagem, viagem e tentativa não cabem ali.
7. **Marcas reais.** Nomes, modelos 3D e pneus de marcas registradas podem impedir uma publicação aberta ou comercial ([D22](decisoes.md#d22)).

### Reaproveitar, mudar e deixar de fora

- **Reaproveitar:** `src/vehicle/` inteiro, `PhysicsWorld`, `InputFrame`, câmeras, HUD, menus, `SettingsStore`, `DawnTransition`, aquecimento de shaders e os cenários de teste.
- **Mudar:** a fonte do piso, `Environment`, `Ground`, `TireMarks`, o fluxo de `main.ts` e o catálogo de carros.
- **Fora desta etapa:** qualquer código.

## Referências consultadas

Consulta em 2026-12-30. "Observado" é o que a fonte publica; nenhuma linha afirma como o jogo funciona por dentro, salvo quando o próprio autor explica.

| Referência | Observado | Limitação | Aplicação aqui |
| --- | --- | --- | --- |
| [Slow Roads, artigo do autor](https://web.dev/case-studies/slow-roads) | Three.js. O eixo da via é gerado bem à frente, o detalhe fica num corredor ao lado da estrada, o trabalho pesado é distribuído no tempo e a colisão com a via usa a distância ao eixo | O próprio autor diz que isso só funciona porque a via não tem bifurcações | Corredor de detalhe, eixo antecipado e contato por função em vez de malha. Bifurcações exigem solução própria ([05](05-estrada-terreno-e-colisoes.md)) |
| [No Hesi, atualização de dezembro](https://nohesi.gg/garage/december-update-2026-ty9ktfm) e [placar](https://nohesi.gg/leaderboard) | Modos com placares separados; o placar mostra pontos, combo, carro, velocidade média, distância e tempo. Lido só no resumo da busca | Não achei as regras oficiais de pontuação | Guardar as mesmas colunas numa tentativa; não copiar regra que não foi confirmada |
| [Shuto Score, mod do BeamNG](https://www.beamng.com/resources/shuto-score.39913/) | Pontos a partir de 80 km/h, combo até x100, duas batidas leves toleradas com perda de 25% do combo | Regras de um imitador, não do No Hesi | Erro leve custa combo em vez de encerrar tudo ([08](08-direcao-adaptativa-e-pontuacao.md)) |
| [Highway Hesi](https://www.highwayhesi.com/how-to-play) | Jogo gratuito de trânsito no estilo No Hesi. Só o resumo da busca foi lido | Página não carregou na consulta | Mostra que o nicho "desviar do trânsito" já tem concorrente direto |
| Forza Horizon 6, [guia de comboio](https://www.destructoid.com/how-to-create-a-convoy-in-forza-horizon-6-and-play-with-friends/) e [encontros vazios](https://www.notebookcheck.net/This-is-sad-Why-Forza-Horizon-6-s-Car-Meets-feel-deserted.1311167.0.html) | Comboio de até 12 jogadores. Uma reportagem descreve encontros de carros que parecem desertos | O número de jogadores por mundo não tem fonte oficial confirmada; as fontes divergem sobre visitar propriedades | Comboio pequeno e reserva de vaga; juntar gente em vez de espalhar ([14](14-regioes-instancias-e-expansao.md)) |
| Trackmania, [zonas](https://doc.trackmania.com/web/tm-com) e [análise de replays](https://donadigo.com/tmx1) | Rankings por mundo, continente, país e região. O replay guarda os comandos e a física determinística permite reproduzi-los | A mesma análise mostra trapaça com comandos manipulados: reproduzir não prova que foi uma pessoa | Reexecutar comandos no servidor e ainda assim manter denúncia e análise ([12](12-bairros-persistentes-e-disputas-online.md)) |
| [Test Drive Unlimited 2](https://en.wikipedia.org/wiki/Test_Drive_Unlimited_2) | Casas ligadas a garagens; até 8 jogadores na exploração livre; os servidores oficiais fecharam em 2018 | — | Casa e garagem como posse; o jogo não pode morrer sem servidor |
| [TDU Solar Crown, lançamento](https://overtake.gg/news/tdu-solar-crown-launch-highlights-always-online-issues-again.2393) | Conexão obrigatória e servidores instáveis derrubaram as avaliações | — | Solo sempre funciona offline ([R17](decisoes.md#requisitos-do-usuário)) |
| GTA Online, [imóveis](https://www.gtabase.com/grand-theft-auto-v/guides/property-types/apartments) e [sessões](https://www.wikipedia.org/wiki/GTA_RP) | Garagens de 2, 6 e 10 carros conforme o imóvel; 30 jogadores por sessão na versão atual | Não confirmei em fonte oficial como os interiores são separados | Expansão da garagem por andares; interior fora da simulação da rua é proposta nossa |
| [Moradia no Final Fantasy XIV](https://dotesports.com/mmo/news/how-do-wards-work-in-final-fantasy-xiv) e [crise de imóveis](https://www.pcgamer.com/final-fantasy-14s-real-estate-crisis-continues) | Bairros de 60 lotes, várias cópias por distrito e prédios de apartamentos com 90 unidades; mesmo assim faltou moradia | Números mudaram a cada expansão | Responde à dúvida do usuário: prédios ajudam muito, e moradia não pode ser escassa ([14](14-regioes-instancias-e-expansao.md)) |
| [Pastel Drive](https://discourse.threejs.org/t/pastel-drive-a-cozy-browser-driving-game-where-deliveries-bring-the-colors-back/97000) | Three.js, direção sem fim, biomas com música própria, entregas que devolvem as cores e carros especiais por bioma | Não cita melhorias nem disputa entre jogadores | Concorrente mais próximo no passeio; restaurar o mundo dirigindo já está ocupado por ele |
| [Strada Passo Sera](https://aiidelist.com/blog/strada-passo-sera-gpt-6-3-astra) | Three.js, estrada fixa de 24 km, três carros, sessões privadas de dois jogadores, código aberto | Fonte secundária; rota única | Mostra que 24 km contínuos e dois jogadores cabem no navegador |
| [Highvale](https://highvalegame.com/) | Three.js, mapa aberto, 24 carros; carga inicial anunciada de 180 MB, com versão de 69 MB | Material de divulgação | Nossa carga de cerca de 15 MB é vantagem a proteger ([02](02-fundamentos-da-simulacao.md#orçamentos-iniciais)) |

### Documentação técnica

| Fonte | O que garante |
| --- | --- |
| [Rapier: determinismo](https://rapier.rs/docs/user_guides/javascript/determinism) | Mesma versão, mesmas condições iniciais e **mesma ordem de criação e remoção** dão o mesmo resultado em navegadores e processadores diferentes. Valores de entrada precisam vir de operações também determinísticas |
| [Rapier: `FIX_INTERNAL_EDGES`](https://rapier.rs/javascript3d/enums/TriMeshFlags.html) | Existe em malha e em campo de altura e reduz trancos nas arestas internas |
| [MDN: funções Math](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math) | A precisão de várias funções depende do navegador |
| [MDN: cotas de armazenamento](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) | Dados locais podem ser apagados; no Safari, após sete dias de uso sem interação, em certas condições |
| [MDN: WebTransport](https://developer.mozilla.org/docs/Web/API/WebTransport_API) e [análise de 2026](https://webrtc.ventures/2026/04/webtransport-is-now-baseline-what-it-means-for-real-time-media/) | Disponível nos navegadores principais desde março de 2026; o Node ainda não tem suporte nativo |
| [Colyseus: escala](https://github.com/colyseus/docs/blob/master/pages/scalability.mdx) e [reconexão](https://github.com/colyseus/docs/blob/master/pages/room/reconnection.mdx) | Reserva de vaga, vários processos com Redis e janela de reconexão |
| [PhysX: mudança de origem](https://docs.nvidia.com/gameworks/content/gameworkslibrary/physx/guide/3.3.4/Manual/OriginShift.html) | Deslocar a origem é prática conhecida, e cara o bastante para ser rara |

**Existe um jogo igual?** Não encontrei um que junte viagem procedural, garagem evolutiva e disputa entre bairros ligados por estrada. A busca não foi exaustiva.

## Diferencial

**A estrada é o menu, a partida e o caminho até o rival.** Três coisas que, juntas, não achei em outro jogo:

1. O ritmo do jogador escolhe o modo. Não há tela de "relaxar" ou "competir".
2. O rival mora em algum lugar, e chega-se lá dirigindo.
3. Vencer muda um lugar físico: o carro do campeão fica na praça do bairro alheio.

## Para quem

| Perfil | Quer | O que o prende |
| --- | --- | --- |
| Passeio | Descansar 10 a 20 min | Paisagem nova, descobertas, garagem crescendo sem pressão |
| Ritmo | Melhorar a própria marca | Corrida limpa, multiplicador, fantasma próprio |
| Coleção | Ter e montar carros | Vagas, melhorias, configurações, exposição |
| Comunidade | Pertencer e disputar | Bairro, campeão, comboio (a partir de M6) |

## Ciclos

- **Viagem (5 a 20 min):** escolher a saída → ver a paisagem mudar → encontrar o ritmo → arriscar ou aliviar → chegar, descobrir ou voltar → receber créditos.
- **Várias sessões:** créditos → pneu, freio, carro ou vaga → uma rota antes difícil fica possível → percurso, recorde, bairro vizinho.

## Menor protótipo que testa a diversão

Um carro, uma estrada gerada de asfalto com relevo, sem garagem, sem economia e com um único ambiente. Duas perguntas:

1. **Passeio:** depois de 10 minutos sem objetivo, a pessoa quer continuar?
2. **Ritmo:** depois da primeira corrida perdida, ela tenta de novo sem que alguém peça?

O critério está em [08](08-direcao-adaptativa-e-pontuacao.md#primeiro-protótipo-jogável). Antes dele, a [pista curta da etapa 03](03-conducao-e-camera.md) decide se dirigir em relevo já é bom.

## Riscos a investigar primeiro

| Risco | Por que cedo | Prova |
| --- | --- | --- |
| Contato da roda com relevo gera trancos | Estraga a direção inteira | T03.2 |
| Gerar o terreno trava o quadro | Estraga a sensação de viagem | T05.9 e T06.6 |
| Simulação diverge entre navegador e servidor | Derruba o recorde oficial | T02.4 |
| Estrada gerada fica monótona | Derruba o passeio | T05.8 com pessoas jogando |
| Visual gerado parece artificial | O usuário prefere materiais e modelos reais | T07.2 e aprovação visual por ambiente |

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T01.1 | Mostrar tempo de CPU por sistema e de GPU por quadro no modo de desenvolvimento, com exportação | — | M | `src/managers/PerformanceManager.ts`, `src/main.ts` |
| T01.2 | Registrar a linha de base nos equipamentos de [02](02-fundamentos-da-simulacao.md#equipamentos-de-referência) | T01.1 | P | `docs/` |
| T01.3 | Levantar licença de cada modelo, textura e som, e o uso de marcas reais | — | P | `assets-src/`, `public/` |

## Critérios de aceite e passagem

- Cada lacuna acima tem uma tarefa responsável em outra etapa.
- A linha de base cobre os cenários de medição da etapa 02 que já existem.
- **Libera a etapa 02** quando este documento estiver revisado. T01.2 é validação futura.

## O que a próxima etapa pode assumir

- A dinâmica do veículo é própria e fica ([D01](decisoes.md#d01)).
- Um carro custa cerca de 0,04 ms por passo em piso plano.
- Não há mundo além de um plano; nenhum sistema de rota existe para preservar.
