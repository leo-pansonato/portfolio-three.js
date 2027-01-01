# Arquitetura

Este documento descreve a arquitetura **como ela está no código** e, separadamente, a arquitetura para onde ela deve evoluir. Cada afirmação usa uma das três marcações:

- **[Implementado]** — verificado no código da `master` (e, quando dito, na `refact/rapier3d`).
- **[Planejado]** — evolução recomendada, ainda inexistente.
- **[Investigar]** — questão em aberto que exige análise antes de decidir.

Referência de base: branch `stabilize/rapier` (Rapier, ROADMAP P0-5). A implementação anterior com cannon-es e a `refact/rapier3d` são comparadas no [ADR-0001](docs/decisions/ADR-0001-motor-de-fisica.md).

---

## 1. Visão geral [Implementado]

Aplicação de navegador, sem servidor. Um único bundle Vite carrega `src/main.ts`, que instancia a classe `Game`. `Game` cria todos os subsistemas no construtor, guarda cada um em um campo público e roda um loop com `requestAnimationFrame`.

Não há ECS, injeção de dependência, barramento de eventos nem estado serializável. Os subsistemas recebem referências diretas uns dos outros pelo construtor. Mecanismos de publicação/assinatura: `DevModeManager` (singleton `devMode`) e as ações discretas do `InputManager` (`on(action, handler)`, assinadas em `main.ts`).

Tamanho: ~3,2 mil linhas de TypeScript em 24 arquivos de jogo. Testes: Vitest em Node (`test/`), com cenários de referência do veículo (§3.8).

```mermaid
flowchart TD
    main["main.ts — Game"]
    subgraph managers
        PM["PhysicsWorld<br/>(RapierPhysicsWorld)"]
        IM["input/InputManager<br/>(InputFrame, LookInput, ações)"]
        LM["LightingManager<br/>(CSM)"]
        UI["UIManager<br/>(DOM)"]
        PerfM["PerformanceManager<br/>(medidor)"]
        VM["VehicleManager<br/>(carregamento)"]
        DM(["devMode<br/>(singleton pub/sub)"])
    end
    subgraph components
        P["Player<br/>(orquestra o veículo)"]
        CC["CameraController"]
        Env["Environment"]
    end
    subgraph vehicle ["vehicle/ + data/"]
        VC["VehicleControl<br/>(input → comandos)"]
        VP["VehiclePhysics<br/>(chassi, suspensão, pneus)"]
        VS[("VehicleState")]
        VD[("data/vehicles<br/>(catálogo imutável)")]
    end
    VV["render/VehicleView<br/>(meshes, interpolação)"]
    ML["ModelLoader<br/>(GLTFLoader + cache)"]

    main --> PM & IM & LM & UI & PerfM & Env & P & CC
    P -. lê InputFrame .-> IM
    P --> VC --> VS
    P --> VP --> PM
    P --> VV --> VM --> ML
    VV -. lê .-> VP
    VV --> PM
    P -. lê .-> VD
    CC --> P
    CC -. lê LookInput .-> IM
    Env --> PM
    UI -. lê .-> P
    main -- "on(cycleCamera, selectVehicle*,<br/>resetVehicle, toggleTelemetry)" --> IM
    PM -.-> DM
    LM -.-> DM
    main -- "aba Testes" --> DM
```

## 2. Ciclo de execução [Implementado]

`Game.gameLoop` (`src/main.ts`), por quadro:

1. `deltaTime` = tempo real desde o último quadro, limitado a 0,1 s.
2. `inputManager.update()` lê teclado, mouse e gamepad e reescreve o `InputFrame` e o `LookInput` do quadro; botões do gamepad emitem ações discretas aqui (teclas, no `keydown`).
3. `physicsManager.update(dt)` → acumulador com passo fixo de 1/60 s. A cada passo: guarda a pose anterior das entidades, roda os *pre-step callbacks* (no `Player`: `VehicleControl.step` lê o `InputFrame` do quadro, integra o volante e gera motor/freio, `VehiclePhysics` guarda os comandos e calcula suspensão e pneus das quatro rodas, aplicando os impulsos no chassi) e `world.step()`. Depois, `alpha = acumulador / passo` e os meshes registrados recebem a pose interpolada entre os dois últimos passos; atualiza o debug renderer (sem interpolação).
4. `update(dt)` em `[environment, lightingManager, player, cameraController, performanceManager]`:
   - `Player.update` → `VehicleView.update`: só visual — chassi e rodas (suspensão, esterço, giro) interpolados pelo mesmo `alpha`.
   - `CameraController.update`: posiciona a câmera conforme o modo, a partir da pose interpolada do mesh do chassi.
   - `LightingManager.update` (depois da câmera): `csm.update()`.
5. `audio.update(dt)` (`VehicleAudio`) e `ui.updatePlayerInfo` (conta-giros ou a página de telemetria aberta).
6. `renderer.render(scene, camera)`.

Consequências:

- Input entra no primeiro passo do quadro (sem quadro de latência); o mesmo roteiro dá a mesma sequência de passos a 30, 60 e 144 FPS (teste em `vehicle-reference.test.ts`).
- O visual fica até 1 passo (16,7 ms) atrás da física, em troca de movimento uniforme a qualquer taxa de quadros.
- A ordem ainda está espalhada entre `Game.gameLoop`, `RapierPhysicsWorld.update` e a ordem de `components`; não há módulo `GameLoop` dedicado.

Inicialização assíncrona: `Game.initialize()` aguarda `RapierPhysicsWorld.create()` (`RAPIER.init()`, WASM).

## 3. Subsistemas

### 3.0 Base da simulação — `src/core/` [Implementado]

- `math`: seno, exponencial e parentes com o mesmo resultado em qualquer motor; a simulação não usa os do `Math` (lint). `random`: sorteio que depende só do lugar. `coordinates`: setor, célula, trecho e posição local **[ainda sem uso no jogo]**.
- **Núcleo** (`core`, `data`, `game`, `vehicle`, `world`, `physics/PhysicsWorld`): não importa apresentação, DOM, cena do Three, relógio nem `Math.random`; regras em `eslint.config.mjs`. `tools/determinism` compara a trajetória bit a bit entre motores no CI.

### 3.1 Física — `src/physics/` [Implementado]

- Contrato `PhysicsWorld` (`physics/PhysicsWorld.ts`): `PhysicsBody` (pose, velocidades, leituras em `out`, impulso no centro de massa e em ponto, velocidade em ponto), criação/remoção de corpos e colisores (`massProperties` dá massa, centro e inércia que não vêm da forma; `convex` é o sólido que contém os pontos), pré-passo, `update` em passo fixo, interpolação, `castRay` (distância ou null), `castRayWithNormal` (distância, ponto, normal e corpo atingido, com corpo excluído, em `out`; vê os colisores do fim do último passo), eventos de força de contato (`ColliderConfig.contactForceThreshold` em N; `contactEventCount`/`getContactEvent` com corpos, impulso em N·s e ponto médio, de todos os passos do último `update`, até 64, buffer pré-alocado), `countObjects`. SI e eixos do ADR-0002 documentados nos tipos.
- Adaptador `RapierPhysicsWorld` (+ `RapierBody`, `PhysicsDebugRenderer`): único lugar que importa `@dimforge/rapier3d-compat`. `main.ts` e os testes criam o adaptador; `VehiclePhysics`, `Environment`, `VehicleView`, `Player` e o harness só conhecem a interface.

- `RAPIER.World` (`@dimforge/rapier3d-compat` 0.19.3, WASM embutido no bundle), gravidade −9,82, criado por `RapierPhysicsWorld.create()` (assíncrono).
- Passo fixo por acumulador (`world.timestep` igual), 1/60 s por padrão, configurável em `RapierPhysicsWorld.create(scene, fixedTimeStep)`; *pre-step callbacks* para lógica que precisa rodar a cada passo.
- Interpolação: pose anterior/atual por entidade (`addEntity`), `getInterpolationAlpha()`, `getInterpolatedPose()`; `resetInterpolation()` após teleporte.
- Passo mantido em 1/60 s (avaliado 1/120 e 1/240 s): frenagem, aceleração e aceleração lateral mudam < 1%; a curva do G63 troca velocidade por guinada (~3% por halving do passo, sem convergir até 1/240 s) e o repouso baixa 3–4 mm. Custo da física desprezível nos dois casos (~6 vs ~9 µs por quadro em Node). Reavaliar no P2-1.
- Criação tipada: `createRigidBody(RigidBodyConfig)`, `createCollider(ColliderConfig)`, `createGroundCollider`, `createTrimeshCollider` (malha estática), `createHeightfieldCollider` (quadrado de relevo); `shiftOrigin` (leva o zero do mundo até o carro, com velocidades e contatos intactos); `castRay`/`castRayWithNormal` (o adaptador mantém um mapa handle → corpo para devolver o corpo atingido); `PhysicsBody.applyImpulse` (impulso no centro de massa, N·s), `applyImpulseAtPoint`, `getVelocityAtPoint`.
- Lista `entities` (corpo + alvo `PoseTarget`) para sincronização visual; `removeRigidBody` remove o corpo (e colisores) do mundo e do registro.
- `PhysicsDebugRenderer`: arestas de cada colisor criadas uma vez no espaço do corpo e posicionadas por quadro na pose interpolada, como as meshes (P2-9). Ligado pelo próprio adaptador via `devMode`; não faz parte da interface.
- Atenção: `RigidBody.linvel()` do chassi apoiado não é zero em repouso: a Rapier integra em 4 subpassos e a velocidade ao fim do passo difere da média em g·dt·3/8 (0,061 m/s a 60 Hz); meça movimento por deslocamento (a suspensão usa a variação de comprimento).

Unidades e eixos ([ADR-0002](docs/decisions/ADR-0002-unidades-e-eixos.md)): **SI**, 1 unidade = 1 m; mundo com +Y para cima. Modelos em escala 1, chassi 4,6 × 1,2 × 1,8 m, massas 1.550 kg (BMW) e 2.500 kg (G63); o HUD mostra km/h reais. A plataforma de 200 m do `Environment` é pequena para essas velocidades (o harness usa um chão de 1 km).

### 3.2 Veículo — `src/components/Player.ts`, `src/vehicle/`, `src/render/VehicleView.ts`, `src/data/vehicles/` [Implementado]

- `data/vehicles` (`types.ts`, um arquivo por veículo, `index.ts`): contrato `VehicleDefinition` e catálogo (`bmw_f82`, `mercedes_g63`) congelado; modelo, escala, física, câmeras, condução e rodas.
- `vehicle/VehicleState`: estado de runtime por instância (esterço, velocidade à frente, multiplicador de boost, cópia da rotação do motor, marcha (0 = ponto morto), troca em curso). A rotação do motor é estado do `Driveline`.
- `vehicle/VehicleControl`: `InputFrame` → `VehicleCommands` a cada passo — comando do volante traduzido em ângulo por `SteeringResponse`, rampa e retorno do volante, limite do esterço no pico de aderência dianteiro acima de 10 m/s (medido a partir de para onde o eixo anda, então o contraesterço fica livre; abaixo de 4 m/s vale o esterço todo), contraesterço automático (`assists/counterSteer`: com a deriva traseira além do pico do pneu, o centro do volante passa a ser a direção em que o eixo dianteiro anda; virar para dentro desvia dali e mantém o drift), trem de força, freio, ré quando quase parado, freio de mão, boost, resistência ao rolamento sempre presente. Sem THREE nem DOM; testes unitários em `test/vehicle/`.
- `vehicle/SteeringResponse` **[Implementado]**: em velocidade, o comando (−1 a 1) pede uma parte da aceleração lateral que os pneus dão, e não um ângulo: δ = L·a/v² + αf(a) − αr(a), com as derivas lidas da curva do pneu. A resposta fica proporcional em qualquer velocidade e o comando inteiro usa 98% da aderência dianteira. A tecla (`InputFrame.steerDigital`) enche em 0,5 s; analógico, volta ao centro e contraesterço levam 0,2 s; abaixo de 6 m/s não há suavização. Atravessado, o alcance se estende para o lado do contraesterço. Sem a assistência de direção, o fim do curso vai ao batente, em curva cúbica. Fator do jogador em `GameSettings.steering`.
- `vehicle/assists/DriverAssists` **[Implementado]**: entre `VehicleControl` e `VehiclePhysics.applyCommands`, a cada passo, corrige no lugar o acelerador, a embreagem e `VehicleCommands.wheelBrakeTorques` (freio por roda) com a telemetria do passo anterior; sem THREE nem DOM e sem alocação. `AntiLockBrakes`: por roda, limita o freio ao que o pneu transmite mais o que leva a roda ao escorregamento do pico; solta na hora e devolve em 0,35 s; não age abaixo de 7 km/h; com aderência diferente em cada lado, alivia a roda do lado para o qual o carro gira, até ele voltar a ficar reto (`balanceSides`). `TractionControl`: limita acelerador e embreagem ao torque que as motrizes passam ao piso; na arrancada o motor sobe até a rotação de acoplamento e a embreagem dosa. `StabilityControl`: compara a guinada com a do modelo de bicicleta (limitada pela aderência no asfalto; ele não conhece o piso, com 0,1 s de atraso, para o esterço menos `VehicleCommands.selfSteering`, a parte que o motorista não pediu) e a deriva do eixo traseiro com a tolerada; freia a dianteira de fora (saindo de traseira) ou a traseira de dentro (saindo de frente) e corta motor. O freio de mão suspende tração e estabilidade. Modos e nomes reais em `VehicleDefinition.assists` (M4: DSC/MDM; G63: ESP/SPORT); as escolhas (`AssistSettings`, parte de `VehicleSettings`) ficam no `Player`, por carro.
- `vehicle/Powertrain` (ADR-0003, etapas 1 e 4): central do motor e do câmbio, no controle, com a marcha escolhida pelo `GearSelector`: limitador de velocidade e boost. Comanda o trem de força (`DrivelineCommands`: acelerador, multiplicador, relação total, capacidade da embreagem, acoplamento do conversor): embreagem progressiva pela rotação da entrada do câmbio (e do motor na arrancada), reacoplamento e aceleração do motor até a rotação nova na troca. Dados em `VehicleDefinition.powertrain`.
- `vehicle/GearSelector` **[Implementado]**: escolhe a marcha. `automatic` troca com histerese pela velocidade do veículo para a frente (andando de ré, as marchas à frente ficam na 1ª); `manual` segura a marcha no corte e só mexe nela para proteger o motor. Pedidos do motorista (`request(±1)`, por `Player.shiftGear`) valem nos dois modos, em fila durante uma troca; no automático, seguram a redução por 6 s. O que passaria do giro ou afogaria o motor é recusado e contado em `refusals` (o aro da marcha acende). O pedido é um evento, não passa pelo `InputFrame`. O modo é de cada carro (`VehicleSettings` = eletrônica + câmbio).
- `vehicle/Driveline` (ADR-0003, etapa 4): dono da rotação do motor. Motor (`vehicle/Engine`: curva, freio-motor, controle de lenta, corte) com inércia, embreagem de Coulomb e conversor (`vehicle/TorqueConverter`), câmbio e árvore de diferenciais com repartição e bloqueio (pré-carga, por torque, viscoso). Resolve o motor e as rodas motrizes juntos no passo, implícito, sem subpassos.
- `game/garage/buildVehicle`: carro montado = definição do catálogo + peças (`data/vehicles/parts`, níveis 0 a 3), num objeto novo e congelado; sem peças devolve o próprio catálogo. Roda no núcleo, sem tela. O `Player` recebe `partsOf(id)` e monta o carro ao criá-lo.
- `game/economy/workshop`: preços (`PART_PRICES`) e `buildCar(progresso, carro, peças)`, que cobra só o que falta, instala tudo e, sem créditos, devolve o mesmo progresso.
- `game/economy/dealership`: preço dos carros (`CAR_PRICES`; carro novo no catálogo exige um), compra, venda por 60% e quem pode ser dirigido. `Progress.garage` guarda os carros do jogador; o primeiro é grátis e não se vende. Vazia, todos podem ser dirigidos até a escolha. `Game.syncGarage` mantém o carro em uso de acordo com ela.
- `game/economy/CruisePay`: créditos do passeio, por minuto em trecho novo das estradas sem fim, com ou sem corrida. O `ScoreKeeper` o alimenta a cada passo; `ProgressStore.earnDriving` soma ao progresso, e uma gravação que falha vai na próxima.
- `game/garage/figures`: mede um carro montado dirigindo-o (`testDrive`) num mundo de física só dele, com o mesmo `vehicle/driveStep` do `Player`: 0–100, 80–160, freada, curva e uma volta na pista de prova (`lap`, com um piloto que planeja a velocidade pela aderência medida). Cerca de 90 s simulados em 0,4 s, em fatias; `FiguresCache` mede cada montagem uma vez.
- `data/vehicles/build`: o que o jogador fez num carro, peças (`parts`) e ajustes grátis (`tuning`); `game/garage/buildVehicle` aplica os dois à definição de fábrica. O progresso guarda três ajustes por carro. São 13 peças de quatro níveis e 36 ajustes, sempre relativos ao carro montado; `activeTuning` ignora, sem apagar, os que as peças instaladas não liberam. Mola, amortecedor e altura têm fatores por eixo (`suspension.axles`).
- `vehicle/alignment`: aderência de cada roda com a cambagem, a convergência e o cáster escolhidos, **em relação** à geometria de fábrica na mesma situação. Com o carro de fábrica dá 1 e a conta é pulada, então a calibração dos pneus não muda. `game/garage/autoUpgrade` acha por busca binária (até 6 medições) as peças que levam o carro ao topo de uma classe, e `game/garage/ratings` faz as notas de 0 a 10.
- `game/garage/performance`: índice do carro pelo tempo dessa volta (M4 de fábrica = 560) e a classe em letra (D, C, B, A, S1, S2, R). O selo é `ui/ClassBadge`. As melhores corridas são guardadas por modo e classe; a classe do carro na pista é medida em segundo plano (`app/restBetweenSlices`: até 3 ms por quadro dirigindo). Se a física mudar o tempo de referência, um teste avisa: refaça `REFERENCE_LAP` e confira os limites.
- `vehicle/aerodynamics`: arrasto 0,5·ρ·Cd·A·v² e pressão vertical 0,5·ρ·Cl·A·v² (`VehicleDefinition.aerodynamics`; zero nos carros de fábrica), aplicados por `VehiclePhysics` como impulso a cada passo. O controle de estabilidade conta com a pressão.
- `vehicle/Suspension` (ADR-0003, etapa 2): forças por roda a partir da medição — mola (N/m), amortecedor de compressão/extensão (N·s/m), batente progressivo no fim de curso, barra estabilizadora por eixo (N/m de diferença de compressão). Dados em `VehicleDefinition.suspension`. Sem THREE nem motor; testes unitários e analíticos.
- **Impactos** (ADR-0003, etapa 4): o amortecedor segura mais na volta do que na ida e fica mais macio acima de 0,3 m/s; o batente trabalha em série com o pneu, que limita a força numa quina, e devolve só 30% dela. Em contato, a lataria amassa (`BODY_CRUSH`) e gasta giro, pelo `PhysicsBody.contactImpulse` do último passo. Os sólidos saem do modelo por `tools/assets/build_hulls.mjs` (`data/vehicles/hulls.json`, cerca de 110 pontos por carro).
- `vehicle/Tire` (ADR-0003, etapa 3): escorregamento longitudinal (ω·r − vx)/max(|vx|, vMín) e ângulo de deriva atan(vy/max(|vx|, vMín)); curva de Pacejka simplificada (B, C, μ, E) por direção; atrito combinado por escorregamento normalizado, dentro da elipse (μx·F, μy·F), com F a carga efetiva F0·(Fz/F0)^n (`effectiveLoad`, n = 0,85: a roda mais carregada perde coeficiente) vezes a aderência do eixo (`axleGrip`: traseira 12% acima, o que dá o subesterço de carro de rua). Dados em `VehicleDefinition.tire`. Sem estado.
- `vehicle/BrakeHeat`: temperatura do disco de cada roda (`configs.brakeDiscs`). A energia da frenagem o esquenta e o ar o esfria; acima de `fadeTemperature` a pastilha perde até metade da força. `VehiclePhysics.fadeBrakes` corta o pedido **antes** das assistências, porque o ABS conta com o torque que pede. A mesma temperatura dá a cor do disco (`render/BrakeGlow`).
- `vehicle/TireHeat`: calor na superfície de cada pneu que desliza (pele de 0,3 mm sobre a banda), dividido entre borracha e piso conforme cada um traz superfície fria ao contato. Acima de 200 °C parte dele sai como vapor. Roda no passo de física e escreve `surfaceTemperature` (°C) e `vaporPower` (W) na telemetria; não altera a aderência.
- `vehicle/WheelDynamics` (etapa 3): velocidade angular da roda (rad/s) com inércia da roda; o motor entra pelo `Driveline`. Euler implícito: a força de cada direção é a do escorregamento no fim do passo, raiz de uma equação monótona achada por falsa posição (Illinois), sem subpassos. Freio de Coulomb (trava ou se opõe ao giro, nunca inverte); elipse de atrito no fim. Quase parado (abaixo de 0,25 m/s), o pneu também guarda a deformação já sofrida (`longitudinalHold`, `lateralHold`), que segura o carro na rampa; ela conta o deslocamento real do chassi no passo, medido em `VehiclePhysics`. `prepare`/`solve`/`commit` com dω/dT para o trem de força.
- `vehicle/VehiclePhysics`: dono do chassi (corpo dinâmico com os sólidos convexos de `physics.hulls`, carroceria e cabine, e centro de massa em `physics.centerOfMass`), da `Suspension`, do `Tire` e do estado das rodas. No pré-passo acha o contato mais próximo de cada roda entre o piso (`world/SurfaceProbe`, cruzado com a linha da suspensão por `vehicle/surfaceContact`) e os objetos (`castRayWithNormal`, ignorando o chassi; a até 1 mm um do outro são o mesmo chão e vale o raio), guarda a aderência e a resistência ao rolamento do piso sob cada roda (objetos valem como asfalto; a eletrônica vê a resistência em `surfaceDragTorque`), calcula a suspensão, a velocidade do contato nos eixos da roda (frente esterçada e direita no plano de contato) e as forças do pneu; só depois aplica os impulsos das quatro rodas (suspensão ao longo da normal no ponto de fixação, pneu no ponto de contato), para nenhuma roda ver o impulso de outra. A massa do contato é a fração, pela carga, da massa efetiva do chassi para um impulso no chão (com rolagem e arfagem). Rodas motrizes resolvidas pelo `Driveline`, freio por eixo em N·m, freio de mão nas traseiras, arrasto. Ao escrever o estado do chassi, as rodas passam a rolar na velocidade do chassi e o motor gira na rotação da marcha do estado escrito. Usa THREE só para matemática.
- `render/VehicleView`: placeholders, carregamento do modelo via `VehicleManager` (ignora carregamentos obsoletos com `loadRequestId`), pose interpolada do chassi e das rodas com os ajustes de alinhamento, liberação via `VehicleManager.releaseObjects`. Na troca, as meshes antigas saem da cena e só são devolvidas depois de o novo carregamento reservar seus modelos, para a roda comum aos dois veículos não sair da GPU. Peças e ajustes novos no mesmo carro usam `refit`: a física é refeita, e o modelo continua na cena.
- `Player`: orquestra as peças — registra o pré-passo (telemetria → input → `VehicleControl` → `VehiclePhysics`), troca de veículo, *reset* e consultas para câmera e UI (`mesh`, `getPosition`, `getQuaternion`, `getRotation`, `getCameraConfig`, `getCurrentSpeed`, `getWheelAngle`, `getTelemetry`).
- `vehicle/VehicleTelemetry`: reescrita no lugar no início de cada pré-passo (resultado do passo anterior, sem alocação): velocidade, aceleração longitudinal/lateral em g (diferença de velocidade no passo, eixos do chassi), esterço e, por roda, contato, comprimento e compressão da suspensão (m), força da suspensão (N), impulsos (N·s) e forças (N) longitudinal e lateral do pneu, escorregamento, deriva (rad) e velocidade angular da roda (rad/s). O HUD de dev mostra força, escorregamento (%) e deriva (°) por roda. Inclui rpm (do `Driveline`), marcha, escorregamento da embreagem (rpm), embreagem travada, carga do motor (acelerador efetivo: fração do torque a plena carga, com lenta e corte), corte de giro ativo, torque do trem de força por roda (N·m) e escorregamento combinado normalizado ao pico por roda (1 no pico de aderência). Em repouso a soma das forças de suspensão é m·g (teste).
- `render/VehicleDetails`: volante, ponteiros (escala em `body.gauges`) e luzes do modelo, pela telemetria (`brake` é o pedal aplicado, 0 quando ele acelera a ré). Na câmera interna (`CameraController.viewpoint`), esconde os vidros: por dentro, o material espelhado cobria a pista com o reflexo do céu; por fora nada muda. `render/TireMarks` (fita de quads em buffer circular, que multiplica a cor do piso) e `render/TireSmoke` (baforadas instanciadas, animadas no vertex shader) reagem a `vehicle/tireSlide` (m/s de deslize da borracha) e ao piso: em piso solto (`surfaceLooseness` da telemetria) viram sulco e poeira. As duas malhas vivem com o `VehicleView`, que consulta altura e normal no `SurfaceProbe`.
- `VehicleManager`: carrega os glTF, com *fallback* para primitivas, e devolve objetos fora da cena; `releaseObjects` libera os recursos próprios (inclusive texturas) e devolve as instâncias ao cache.
- **Modelos compilados** (P3-2): `tools/assets/build_models.mjs` transforma `assets-src/models/*/scene.gltf` em `public/assets/models/*.glb`: uma primitiva por material, sem variantes escondidas, partes móveis em nós `part_steering`/`part_needle_*` (eixo de giro em +Z local), materiais com nome de papel (`paint`, `brake_light`, `reverse_light`, `daytime_light`, `tire`), oclusão ambiente por vértice em `_AO`, texturas WebP e geometria meshopt. A malha `shadow_proxy` (silhueta de ~14 mil triângulos) é a única a projetar sombra; `VehicleManager` cai para as malhas opacas se ela faltar.
- `loaders/ModelLoader`: cache por caminho, dono do modelo-base e de suas geometrias, materiais e texturas; um download por caminho mesmo com pedidos simultâneos. Cada `loadModel` é uma instância (clone) a devolver com `releaseModel`; sem instâncias, os recursos são liberados na GPU e o modelo fica em memória para reutilização sem novo download (`clearCache` descarta os não usados). `isCached` diz o que não pode ser liberado por quem usa a instância.
- `render/disposeObjects`: coleta geometrias, materiais e texturas (propriedades do material e uniforms) e libera, exceto os compartilhados.

Limitações:

- Eixos locais do chassi: frente +X, cima +Y, direita +Z (`VehiclePhysics.LOCAL_FORWARD` etc.); ângulo de esterço positivo vira à esquerda.
- Índices de roda fixos (0/1 dianteiras esquerda/direita, 2/3 traseiras; ímpares espelhadas) sem tipo que os represente.
- Recursos GPU: trocar de veículo 20 vezes mantém `renderer.info.memory` constante (P1-5, medido no navegador: BMW 392 geometrias/31 texturas, G63 608/40). Modelos-base ficam em memória de CPU pelo resto da sessão (dois veículos hoje).
- O mesh de *placeholder* continua registrado no `PhysicsWorld` depois que o modelo real é carregado.
- O `Player` recebe só o `InputFrame` (P1-4).

Modelo físico do veículo: todo próprio sobre o corpo rígido (ADR-0003): trem de força e arrasto (etapa 1), suspensão (etapa 2), pneu, roda com inércia e freio por torque (etapa 3), motor com rotação própria, embreagem/conversor, diferenciais com bloqueio e freio-motor (etapa 4) **[Implementado]**. O controlador *raycast* da Rapier não é mais usado nem faz parte do contrato. Sem controle de tração nem ESC (P2-2) **[Planejado]**. Sem massa não suspensa, sem sensibilidade do pneu à carga, sem Ackermann; a reação da suspensão e do pneu não vai ao corpo atingido.

### 3.3 Input — `src/input/` [Implementado]

- `InputFrame.ts` (contrato): `InputFrame` — `throttle`, `brake` (0–1), `steer` (−1…+1, positivo à direita), `steerDigital` (veio de tecla), `handbrake`, `boost` — e `LookInput` (delta do mouse em px, pointer lock, taxa do analógico em rad/s, passos de zoom da roda, segundos desde o último movimento). Dono: `InputManager`, que reescreve os dois objetos no lugar uma vez por quadro em `update()`, antes da física; consumidores recebem `Readonly<…>` no construtor (`Player` → `VehicleControl`; `CameraController`). Todos os passos de física do quadro leem o mesmo `InputFrame`.
- `InputBindings.ts`: mapeamento como dados (`DEFAULT_INPUT_BINDINGS`): teclas e botões por controle contínuo e por ação, eixo do volante e *deadzone*. O jogador troca teclas (`settings/keys`) e botões (`settings/padButtons`); pausar fica sempre no mesmo botão.
- `PadReader` põe qualquer controle na ordem padrão da Gamepad API (`PAD`, 16 botões e 4 eixos): o que o navegador traduz passa direto; senão vale o mapeamento que o jogador ensinou (`PadSetup`, guardado pelo nome do controle) ou um dos conhecidos em `padLayout` (Sony, Xbox por Bluetooth, Logitech em D, genéricos USB). Dirige o último controle em que se apertou um botão. Nada fora dele lê `navigator.getGamepads()`.
- `DeviceStore`: dispositivo em uso (teclas, controle, toque) e controle ligado. Troca por aperto, analógico além da metade ou 40 px de mouse, nunca por o controle só estar ligado. As telas o leem por `ui/prompts`.
- Gamepad: analógico com *deadzone* reescalada e expoente (`InputManager.steerDeadzone` e `steerCurve`, ajustes do jogador), gatilhos com limiar; teclado (digital, 1) sobrescreve o gamepad; esquerda + direita no teclado = direita.
- Ações discretas (`InputAction`: `toggleTelemetry`, `cycleCamera`, `resetCamera`, `selectVehicle1/2`, `resetVehicle`) são eventos tipados: `inputManager.on(action, handler)`, assinados em `Game.bindInputActions` (`main.ts`) por quem é dono de cada uma. Tecla: no `keydown`, sem repetição automática; botão do gamepad: borda de subida, durante `update()`. `src/input` não importa `Game`, `Player`, `CameraController` nem `devMode` (teste em `test/input/`).
- Sem alocação por quadro além de `navigator.getGamepads()`.
### 3.4 Câmera — `src/components/CameraController.ts`, `src/camera/` [Implementado]

- Três modos por veículo (`cameraSettings`): `FIRST_PERSON` (padrão) e `HOOD` presos ao chassi; `THIRD_PERSON` de perseguição. Olhar livre pelo mouse (pointer lock) e pelo analógico direito nos três modos; auto-centro ao soltar só nas câmeras presas (a órbita fica onde o jogador deixou). Zoom pela roda do mouse em todos os modos, guardado por modo (distância e altura × 0,6–2,5 na perseguição; FOV × 0,5–1,3 nas presas); clique da roda (ou R3) emite `resetCamera`: olhar ao centro e zoom 1 no modo ativo.
- `camera/ChaseCamera` (sem cena nem DOM): órbita rígida em volta do pivô (distância, altura e FOV fixos, o carro fica no centro) atrás da frente do chassi, desviada para fora da curva por guinada × 0,25 s (máx. 0,3 rad) acima de 1–5 m/s de avanço, então a lateral de fora aparece; parado e em ré, sem desvio. Só o rumo tem mola crítica (τ 0,15 s, forma fechada, independente do FPS) com a guinada como antecipação de taxa: sem atraso em curva constante. No relevo, a altura acompanha a inclinação do piso (`SurfaceProbe`), a mira antecipa a do trecho à frente e há folga mínima de 0,5 m. Colisão por raio do ponto de mira até a câmera (`PhysicsWorld.castRayWithNormal`, excluindo o chassi), com aproximação imediata e afastamento suave. Testes em `test/camera/`.
- Analógico: `LookInput.yawRate/pitchRate` em rad/s (zona morta radial 0,15, curva quadrática, 3 rad/s no fim de curso); só de controles com botões conhecidos, então o G29 não move a câmera.

### 3.5 Renderização e iluminação — `src/main.ts`, `src/managers/LightingManager.ts`, `src/components/Environment.ts` [Implementado]

- `WebGLRenderer` (WebGL2, ADR-0006), `shadowMap.type = PCFShadowMap` (o VSM redesenhava todas as malhas que recebem sombra em cada cascata), `pixelRatio = min(devicePixelRatio, 2)` × escala de resolução. Os itens que pesam (texturas, filtro, sombras e alcance, suavização, bloom, densidade) e os níveis prontos ficam em `render/graphicsOptions`; a configuração guarda o nível, e os itens só na personalizada. Trocar um item não recarrega o jogo: passes novos entram depois de compilados e as texturas do piso são relidas no tamanho pedido. `PerformanceManager.measureImage` mede a placa de vídeo com o menu aberto. Com pós-processamento (padrão), canvas sem MSAA e `render/PostProcessing` faz cena em HalfFloat → bloom (MSAA 4× no alvo; só radiância acima de 10 e as luzes que `render/lightHalo` marca no alfa da imagem, hoje as de freio) → `OutputPass` (tone mapping) → SMAA/FXAA opcionais; `?post=0` renderiza direto com MSAA; `?quality=baixa|media|alta`.
- Pipeline de cor (`RENDER_CONFIG` em `main.ts`): `outputColorSpace = SRGBColorSpace`, *tone mapping* AgX, exposição 1,3 (sobrescrevível com `?exposure=<n>` na URL). AgX foi escolhido em vez de ACES Filmic porque, com `dawn_4k.hdr`, o ACES desloca o azul saturado da pintura para violeta; o AgX preserva o matiz e suaviza o céu, ao custo de um pouco de saturação. `render/colorLook` devolve contraste (expoente 1,16) e saturação (1,38) logo depois da curva do AgX, em todos os shaders; sem isso as paisagens ficavam lavadas (retorno do usuário).
- Câmera perspectiva `near 0.1`, `far 1000` (razão 1e4). Conferido sem recorte no interior dos dois veículos em primeira pessoa na escala atual (~0,5); com a escala SI (P0-6) a folga aumenta. `logarithmicDepthBuffer` não é necessário.
- Piso (`render/Ground`): um plano com `MeshStandardMaterial` estendido por `onBeforeCompile`. Dois asfaltos fotografados CC0 (`GroundTextures`, compilados por `tools/assets/build_ground.mjs`), cada um em duas orientações misturadas por um ruído de grande escala que esconde a repetição; faixas pintadas, desgaste e emendas calculados no fragmento; fusão do piso distante com o céu desfocado (`Sky`). Não há oclusão de contato: a versão calculada por caixas foi removida a pedido do usuário (recorte escuro sob as rodas); sob o carro só existe a sombra do sol. O three reserva os mapas de sombra duas vezes ao contar unidades: com 4 cascatas o piso usa 16 de 16, então textura nova ali exige juntar outra.
- Céu e `scene.environment` (`render/Sky`): `tools/assets/build_sky.mjs` divide `assets-src/sky/dawn_4k.hdr` (25 MB) em base sRGB 4K e ganho log2 de baixa resolução (2 MB; erro médio de 0,03 stop, energia preservada). O fundo é um passe de tela cheia que decodifica as duas imagens no fragmento, desenhado depois dos opacos, sem cubemap em ponto flutuante; o PMREM sai de uma decodificação única em 2048×1024 no início. `LightingManager.setupMaterial` só configura materiais iluminados e encadeia o `onBeforeCompile` próprio deles.
- `LightingManager`: CSM do Three em escala SI — 4 cascatas terminando em 10, 26, 64 e 200 m (`maxFar 200`, modo `custom`), shadow map 2048 por cascata (4×2048² contra 3×4096² antes, ~⅓ da memória), `fade` entre cascatas, `lightMargin 50`, `lightFar 600`. `bias −0.00005` (≈3 cm na profundidade de 600 m) e `normalBias` de 1,5 texel calculado por cascata em `updateFrustums()` (≈1,7 cm na primeira, ≈34 cm na última). Texel na primeira cascata ≈1–1,5 cm, conforme o aspecto da tela.
- Luz do sol: cor, intensidade e direção de cada céu ficam em `data/biomes/skies.ts` e mudam com ele; `Environment.sun` guarda o valor do momento, e `LightingManager` o copia a cada quadro (`render/sunDirection` é o mesmo vetor para a fumaça). No pátio, amanhecer de frente; nas estradas, o sol vem de trás e da direita de quem segue, para a paisagem à frente ficar iluminada em vez de na contraluz.
- Materiais: `setupCSMMaterials()` cobre o que existe na inicialização; objetos adicionados à cena depois (veículos, rodas) são configurados pelo evento `childadded` da cena e removidos do mapa do CSM em `childremoved`. Antes disso os materiais dos veículos recebiam as N luzes das cascatas sem a seleção do CSM (N× a luz direta).
- Trânsito da rodovia (**Implementado**): `game/traffic/TrafficFlow` é a simulação pura, em coordenadas da via (`world/road/roadPlace`): seguir o da frente (IDM), trocar de faixa, entrar e sair longe dos olhos. `Traffic` conduz um corpo dinâmico por carro e o entrega à física quando o jogador o acerta. `render/TrafficView` desenha todos com `InstancedMesh`, em dois níveis de detalhe. `components/TrafficLayer` monta e desmonta os dois com a pista. Largura, faixas e limites de cada via ficam em `data/world/roads.ts`.
- `Environment`: céu, piso visual, muro de testes e a pista em uso. Cada pista é um `Track` (`components/tracks`: `YardTrack`, `RoadTrack`, `TestTrack`), dona do próprio piso das rodas, malhas e corpos; `setPlace` troca uma pela outra sem recarregar a página, e `Game.goTo` faz isso sob o amanhecer. **Estrada sem fim** (`RoadTrack` sobre `world/RoadWorld`): a cada quadro, antes da física, `Environment.follow` gera e descarta pedaços em volta do carro (2 ms por quadro; o que está a menos de 200 m sai na hora) e, a mais de 768 m do zero, recua o mundo em múltiplos de 512 m, o período das texturas do piso. Quem guarda posição no mundo implementa `shiftOrigin` (física, marcas, fumaça, faíscas, ponto seguro, madrugada). Pontes e túneis (`world/structures`): `Structures` diz onde há uma e qual é a seção do túnel; `Terrain` abre o vale ou ergue o morro e deixa o vão da boca; `structureMesh` devolve, por trecho de via, a malha única e as caixas da física. A luz do túnel (`render/tunnelLight`) entra por shader no piso, no concreto, nos carros e no trânsito, e é `RoadTrack` que diz a cada quadro qual é o túnel mais perto. Os pedaços ficam num grupo que nunca sai da cena enquanto a pista existe, para o material compartilhado não perder o CSM. `dispose()` remove meshes e corpos, libera geometrias, materiais e a textura do céu (também a que chegar depois). Não é chamado pelo `main.ts`.
- **Paisagens das estradas sem fim [Implementado]:** `data/biomes/biomes.ts` descreve campo, deserto e floresta (relevo, aderência, desgaste e areia da via, plantas, solo, céu). `world/biomes/BiomeMap` diz qual vale em cada `x`: fixa ou "viagem", que troca a cada 6 a 12 km com 2,5 km de transição. `world/biomes/scatter` semeia árvores e pedras por quadradinho, igual em qualquer ordem; troncos e pedras a até 64 m do carro têm corpo físico (`RoadTrack.placeSolids`). Tudo isso é núcleo, sem tela. Na imagem: `render/BiomeAssets` carrega os modelos e solos só das paisagens próximas, `render/Vegetation` desenha por instâncias em três níveis (malha, malha leve, foto de 8 vistas) com fusão pontilhada, `render/Ground` mistura os dois solos em manchas, `render/Sky` mistura os dois céus na imagem, na iluminação e no horizonte (`render/haze`). A sombra das árvores é sempre a da foto: a de folhas custava mais que a imagem (floresta na Alta, RTX 3050, 1600×900: de 15 para 9 ms). Recursos CC0 compilados por `tools/assets/build_nature.mjs`, `build_ground.mjs` e `build_sky.mjs --puro`; origem em `assets-src/nature/README.md`.
- **Custo da imagem [Implementado]:** a cena vai para um alvo HDR com MSAA sem resolver a profundidade; `render/BloomPass` só calcula o halo, e o passe de saída o soma antes do tone mapping. Os opacos seguem `DrawOrder` (`render/layers.ts`): o piso por último. `LightingManager` refaz as duas cascatas de longe em rodízio, e todas de uma vez num salto da câmera. Níveis de detalhe se fundem em pontos (`render/distanceFade`), nas plantas e no trânsito (`render/trafficMaterial`). Medidas em `docs/medicoes/2027-01-01-transito-e-desenho.md`.
- `LightingManager.update` roda depois da câmera (as cascatas usam a pose do quadro atual) e as recalcula quando o campo de visão ou a proporção mudam mais de 2%.
- `render/gpuWarmup`: fila de compilação de shaders (`compileAsync`, com o alvo do desenho, que faz parte da chave), três por vez: em lotes maiores, o processo gráfico do navegador congela ~0,6 s. Prioridades: `FIRST` (madrugada), `NORMAL` (cenário) e `BACKGROUND` (veículos). Enviar textura ocupa um turno exclusivo, porque com a fila cheia prenderia a thread. O cenário só é desenhado depois de pronto (`Game.prepareWorld`).
- **Compilação durante o download:** tudo o que entra na chave de um shader já nasce na forma final. `render/EnvironmentFilter` cria o alvo do mapa de iluminação vazio, `Ground.expectTextures` liga asfalto e horizonte, e `Sky` existe sem imagens; os arquivos só preenchem. Se um faltar, `Environment.ready` resolve `false` e a cena é recompilada na forma reduzida. Depois do download, nada novo deve ser pedido à fila.
- **Cadeia de imagem** (`render/PostProcessing`): cena no alvo HDR com MSAA → desfoque de movimento → bloom → saída (tom e cor da tela) → correção de bordas. A imagem pronta fica num alvo de 8 bits sem MSAA nem profundidade; com o `EffectComposer` ela ocupava outro HDR com MSAA.
- **Desfoque de movimento [Implementado]** (`render/motion`): `SceneMotion` guarda a câmera do quadro anterior, uma caixa por carro e um cilindro por roda; `MotionBlurPass` calcula o rastro do cenário pela profundidade, e o dos carros, pelas caixas. A exposição é fixa (1/90 s), e por isso o rastro não depende dos quadros por segundo. A caixa também separa o carro do chão: ele só borra pelo movimento que tem em relação à câmera. A roda é borrada em arco, em volta do eixo. `components/MotionLayer` lê as poses depois da câmera. Parado, os passes não rodam e a profundidade não é resolvida; pausado, vale o último movimento. Quem move o mundo chama `SceneMotion.shiftOrigin`. Plano em `docs/planos/2027-01-01-graficos-realistas.md`.
- **Envio de texturas** (`render/gpuWarmup.uploadTextures`): até 4 ms por quadro. Imagens grandes vão em faixas de até 512 mil pixels; inteiras, as de 2048 px paravam o quadro por até 25 ms.
- **Variantes comuns** (`render/shaderVariants`): `ModelLoader` completa cada material com texturas neutras de 1×1 e dupla face nos opacos, e os dois carros cabem em quatro shaders, mais dois das rodas (eram 13 e 10). `createVehicleShaderSamples` compila um exemplar de cada antes de os modelos chegarem e os mantém vivos: a troca de veículo não compila nada. Um material de veículo com recurso novo (transmissão, mapa de rugosidade…) exige outra amostra. Vidro de face única continua assim: por dentro ele não aparece.
- **Oclusão dos veículos** (`render/vertexOcclusion`): o shader comum aplica o `_AO` assado por vértice à luz indireta dos materiais opacos, com um piso de 0,35 para a luz rebatida e sem apagar o reflexo de espelhos e cromados. `?ao=0` desliga para comparar. `clone()` perde o gancho do shader: use `cloneVehicleMaterial`.
- **Primeira imagem:** HTML e CSS embutidos em `index.html` (anel em volta do conta-giros, `ui/LoadingRing`, com o progresso real de `loaders/LoadProgress`); depois, a madrugada, assim que os shaders dela ficam prontos (`Game.canRender`).
- **Abertura** (`opening/GarageOpening`), a cada carregamento da página: `camera/InspectionCamera` passeia em tomadas de 4 a 5 s pela roda, lanterna (com a luz de freio acendendo), dianteira, pintura, painel (só com o modelo) e traseira, sobre o carro de luz na madrugada. O cenário e o carro definitivos surgem juntos, sem corte, dentro da tomada em cena: `InspectionCamera.revealTime` espera ela ser vista por 1 s e ter ainda 2,6 s pela frente; a onda do amanhecer abre e a varredura de close (`ModelEntrance` `close-dianteiro`/`close-traseiro`, da ponta que a câmera mostra) dissolve o carro de luz numa faixa de 0,9 m. O passeio só começa com a primeira imagem na tela e acontece dentro da garagem: qualquer clique, tecla ou o acelerador o encerra com um corte e leva à vaga (dali, nunca se sai dirigindo), e o cenário então entra pelo amanhecer. Sem passeio (movimento reduzido), aparece direto.
- **Garagem [Implementado]:** onde o jogo começa; três vagas, um carro por vaga.
  - `app/GarageVisit` é o dono da visita (`GarageStore`: `details` → `choosing` ⇄ `tuning`; `choosing` → `leaving` → `away`). O carro em uso só muda ao confirmar; os outros são aparência e um corpo estático (`render/garage/ParkedCars`), carregados depois dele. Ao confirmar, o modelo exposto fica no lugar até o do jogador aparecer (`standIn`). `readControls` roda antes da física e segura o carro; `update`, depois da pose.
  - `camera/GarageCamera`: molas entre as vagas e entre as vistas de cada parte do carro (`show`), interrompíveis, e voo de 1,9 s até a câmera do jogo; capô, cabine e movimento reduzido usam corte com escurecimento.
  - `components/tracks/GarageTrack`: a sala é uma `Track` (paredes, pilares e um portão físico por vaga). Passar do portão leva ao destino salvo, sob o amanhecer.
  - Luz: a das lâmpadas é fixa. `tools/assets/build_garage.mjs` a calcula por vértice e gera a vista HDR da sala, usada como céu e reflexo; `render/garage/roomMaterial` corrige os reflexos para o tamanho da sala. Com o sol em zero, `LightingManager` não refaz as sombras dele, e o shader não o calcula. As medidas das lâmpadas ficam em `data/world/garage.json`, lidas pelo jogo e pela ferramenta.
  - Sombra dos carros (`render/garage/CarShadows`): a silhueta real de cada um (malhas com `castShadow`, sem o que é menor que 8 cm) é projetada no piso a partir de 144 pontos das seis lâmpadas, mais 48 do céu de fora perto do portão. A profundidade guarda a ordem dos pontos de luz, e por isso cada um conta uma vez só. O piso lê a fração de luz perdida numa textura, com uma faixa por vaga, refeita só quando o carro se move (com um quarto dos pontos) e completada quando ele para. Seis `SpotLight` com mapa de sombra custavam 2,5 ms por quadro, punham bolas de luz no capô e não davam a penumbra de um tubo de 10 m.
  - Reflexo dos carros no piso (`render/garage/FloorReflection`): só eles são desenhados de novo, por uma câmera espelhada e pela camada `MIRROR_LAYER`, numa imagem menor que a tela; paredes e lâmpadas já vêm do mapa de ambiente. O piso a borra conforme a aspereza e a altura do que reflete, lida da profundidade dela. Parada, a imagem é refeita só a cada 8 quadros. O shader da sala não lê o sol nem os mapas de sombra dele (não entra sol ali), e por isso cabem as duas texturas do reflexo no limite de 16.
  - Nada do lado de fora: as texturas do piso das pistas só são baixadas ao confirmar "Dirigir" ou ir para outro lugar (`Environment.prepareOutside`), e `trackReady` espera por elas sob a madrugada.
  - Interface (`ui/garage/GarageScreen`): a tela e o conta-giros ficam pintados com opacidade 0,001 enquanto escondidos, porque a primeira pintura parava a imagem por mais de 100 ms. Pelo mesmo motivo, `VehicleAudio.prepare` abre o dispositivo de som na abertura.
  - Tunagem (`ui/garage/tuning/TuningScreen`): peças por categoria, melhoria automática, ajuste fino em nove áreas e três ajustes guardados, com a câmera na parte do carro em questão. Comprar pede confirmação; o ajuste fino (`useTuningDraft`) vale na tela na hora e é gravado 0,35 s depois de parar de mexer, ou ao sair da área. Com ela aberta, os comandos do teclado e do controle vão para `GarageStore.onCommand`.
- **Transição do amanhecer** (`render/DawnTransition`), repetível e independente da abertura, para trocar o que está no mapa sem tirar o controle: `cover()` deixa só a camada `NIGHT_LAYER` na imagem, `reveal()` abre a onda, `drop()` mostra tudo de uma vez. `render/NightStage` é só o visual (céu, pista com faróis, caixas, onda) e fica em memória o jogo todo. As duas camadas são desenhadas juntas na onda, com a madrugada à frente do que está no mesmo lugar, e os shaders dela descartam o que a onda já alcançou; não há passe extra nem leitura de profundidade. Hoje só a abertura a usa; as receitas para criar outro veículo e para reposicionar o atual estão no comentário da classe.
- **Carro de luz** (`render/LightCar`): os vincos do modelo (`*.light.glb`, ~110 kB, gerados por `tools/assets`) no lugar do veículo até o modelo completo chegar, na abertura e nas trocas. Ele cobre o modelo e um plano o recorta da frente para a traseira (`setScan`); depois, os faróis diurnos piscam e, com o carro parado, o conta-giros vai ao fim da escala e volta. `Player.turnToLight` e `revealModel` fazem o mesmo com um modelo já carregado. A câmera de aquecimento fica na camada 0: a do jogo, na da madrugada, não vê as luzes e geraria outros shaders.
- `vehicle/brakeScrape`: quanto a pastilha raspa o disco (0–1), a partir de 90% da força (`SCRAPE_EFFICIENCY`) até 60%, vezes a potência da frenagem. Dela saem as faíscas de `render/BrakeSparks` (riscos instanciados, animados no vertex shader, que somem em até 2,1 m do disco). Sem som, por escolha do usuário.
- `render/BrakeGlow`: cor dos discos pela temperatura de cada um na física: escuro até 490 °C, vermelho escuro perto de 680, cereja e laranja de 780 a 980 (um pouco antes do ferro real, para se ver de dia). A abertura usa `warmTo`, só visual. Os modelos não têm pinças. A câmera de aquecimento fica na camada 0: a câmera do jogo na camada da madrugada não vê as luzes e geraria outros shaders.
- `render/ModelWarmup`: antes de objetos entrarem na cena, espera a iluminação definitiva (`Environment.ready`), configura o CSM e usa essa fila. Maior quadro na primeira troca: 2761 → 59 ms.
- `render/AdaptiveResolution`: reduz o `pixelRatio` (1; 0,85; 0,72; 0,6) quando a mediana do quadro passa de 1/52 s, com histerese, e desfaz a redução que não acelerou (limite de CPU ou monitor). `?adaptive=0` desliga.
- `LightingManager.dispose()`: tira luzes e helper da cena, libera os shadow maps e desfaz o CSM dos materiais. O helper do CSM é liberado por `disposeObjects` (o `CSMHelper.dispose` do Three falha antes do primeiro `update`).
- Sem pós-processamento, sem reflexos além do mapa de ambiente, sem LOD, sem instancing, sem compressão de texturas (glTF com PNG; `assets` ~49 MB, `textures` ~52 MB).

### 3.6 UI, dev mode, desempenho [Implementado]

- HUD de corrida (ADR-0004): React em `#hud` sobre o canvas, `src/ui/` (conta-giros com faixa vermelha e alerta de troca, velocidade, marcha). `UIManager.updateRaceHud` copia velocidade, rpm e marcha da telemetria para `HudStore.frame` e chama `publish(dt)` por quadro; o React só renderiza mudanças discretas, os valores contínuos são escritos direto no DOM. Escala do mostrador por veículo (`createHudVehicleSpec`, de `Player.getDefinition().powertrain`).
- Luzes do painel **[Implementado]**: `ui/telltales` decide o estado (espera, acesa, piscando; autoteste de 2 s na partida) e `components/TelltaleArc` desenha os símbolos da ISO 2575 em arco dentro do conta-giros. Piscando = o sistema está agindo; fixa com OFF, MDM ou SPORT = o motorista reduziu. Só há render do React quando uma luz muda.

- **Telemetria** **[Implementado]** (`src/ui/telemetry/`, F2): oito páginas no lugar do conta-giros, no desenho da do Forza Horizon 5: geral, movimento, pneus, aderência, suspensão, freios, assistências e desempenho. `TelemetryFeed` entrega as referências do jogo (`TelemetrySource`) a cada elemento no seu ritmo, números a 10 Hz e desenhos por quadro, sem render do React; fechada, não custa nada. Só mostra o que a simulação calcula. Os blocos têm colunas de largura fixa e nenhum texto quebra: campo longo leva `wide`. Página nova: um id em `pages.ts` e o conteúdo em `TelemetryPanel`; por roda, basta um `WheelPageSpec`.
- **Aba Testes** (`menu/tabs/TestsTab`): créditos para a garagem, freios no limite de temperatura e um muro para batidas. Com `?dev` no endereço, também a exportação da medição e as linhas de depuração. É o lugar de experimentar o que ainda não tem tela própria.
- **Garagem** (`menu/tabs/GarageTab`, partes em `menu/garage/`): escolhe um carro, compara com o que está em uso, compra ou vende, sempre com os números medidos antes de pagar; peças e ajustes ficam na tunagem, aberta dali (`MenuActions.tuneCar`). Cada negócio é uma transação (`MenuActions.trade`). As peças vêm do progresso salvo (`CarProgress.installed`): `Player.refit` remonta o carro no lugar e a corrida em curso termina.
- **Unidades** (`settings/units`): a simulação e o que é salvo ficam no SI; `formatQuantity` e `formatLength` convertem só na tela, com espaço que não quebra a linha. Escolha na aba Interface: velocidade (que decide também as distâncias), temperatura, potência, torque e peso. Unidade nova é uma linha na tabela `UNITS`.
- `DevModeManager`: liga as linhas de depuração (colisores e cascatas de sombra); singleton com assinantes por id; quem guarda o valor é o `SettingsStore`.
- `settings/SettingsStore` **[Implementado]**: fonte única das escolhas do jogador (`GameSettings`, imutável, por seção: jogo, unidades, câmera, gráficos, áudio, ajuste do contraesterço, teclas, telemetria, testes, e eletrônica e câmbio por carro). Valida cada valor ao ler do `localStorage` (chave `configuracoes`, com versão) e funciona sem gravar se o navegador bloquear. Fluxo em mão única: tecla ou menu → `SettingsStore` → `Game.applySettings`, que leva a cada sistema só a seção que mudou.
- **Corrida de pontos** **[Implementado]**: regras em `game/scoring` (`rules` com os números, `ScoreRun` com o estado, em passo fixo e coordenadas da via). `components/ScoreKeeper` liga as regras ao carro, à via e aos choques com o trânsito; `ui/score` desenha o placar: o que muda a cada quadro é lido de `HudStore.run`, o resto é `ScoreView`, novo só quando algo discreto muda. O resultado entra no progresso como transação (`finishRun`).
- **Progresso salvo** **[Implementado]** (`src/persistence/`, formato e regras em `game/progress/progress`): créditos, carros do jogador, melhores corridas e, por carro, distância e peças compradas e instaladas, no IndexedDB. `ProgressStore` é a fonte única; as gravações andam em fila e o estado só muda depois do `complete`. Ganho ou compra passa por `commit(id, mudança)`, que guarda o identificador na mesma transação: repetir não soma. A distância é gravada a cada 30 s dirigindo, na pausa e ao esconder a página. Cada gravação passa a anterior para uma cópia; registro danificado volta a ela, e o que não abre nunca é sobrescrito sem o jogador importar. Só uma aba grava (`claimWriter`, Web Locks); sem armazenamento, vale a memória. Mudou o formato: suba `PROGRESS_VERSION`, acrescente a conversão e guarde um arquivo da versão antiga em `test/persistence/`.
- **Pausa** (`Game.setPaused`): Esc, Start, perder o ponteiro ou o foco da janela (menos no passeio de abertura). O laço só lê a entrada; física, animações e desenho param, e um quadro é redesenhado quando algo muda (`needsRedraw`). O som some em ~0,1 s e o `AudioContext` é suspenso. `InputManager.menuOpen` deixa passar só a ação de pausa.
- **Menu de pausa** **[Implementado]** (`src/ui/menu/`, React em `#menu`, só existe aberto): abas Jogo, Garagem, Direção, Câmera, Interface, Vídeo, Som, Controles e Testes leem e escrevem no `SettingsStore`; ações do jogo (continuar, reposicionar, trocar de carro) chegam por `MenuActions`. Teclado e controle viram os mesmos `MenuCommand` (`InputManager.onMenuCommand`, `GamepadMenuReader`), e o foco anda pela posição na tela (`focusNavigation`). Um item novo só precisa do atributo `data-nav`. Atalhos da tela ficam no próprio botão (`data-shortcut`, X e Y ou T e Z), e `data-next` marca para onde o foco vai depois de uma compra. Cada aba lembra onde o foco estava.
- **Dicas de botão** (`src/ui/prompts/`): `Prompt`, `ControlPrompt` e `Legend` mostram a tecla ou o botão do dispositivo em uso, com os comandos trocados pelo jogador e os símbolos do controle dele (PlayStation, Xbox, Nintendo ou por posição). Símbolos próprios em SVG, sem marca.
- **Vibração** (`src/haptics/`): `DrivingFeel` traduz telemetria, assistências e batida em força por motor (sem DOM); `Rumble` a envia em efeitos de 130 ms renovados a cada 80 ms, nos gatilhos onde houver motor. Só vibra com o controle em uso, e para na pausa.
- **Teclas** (`settings/keys.ts`): cada comando guarda no máximo uma tecla escolhida; dar uma tecla já usada faz a troca entre os dois.
- **Qualidade de imagem:** muda sem recarregar; os passes novos só entram depois de compilados (`Game.changeQuality`). Baixa também limita a resolução a 1× e usa mapas de sombra de 1024 px.
- `PerformanceManager`: medidor da página Desempenho, fora da lista de componentes; o loop marca o fim de cada etapa (física, cena, som, painel, desenho). `diagnostics/FrameProfiler` guarda os últimos 3.600 quadros e `diagnostics/GpuTimer` lê a GPU sem esperar por ela. Com a página fechada, não mede. Exporta JSON pela aba Testes; linha de base em `docs/medicoes/`.

### 3.6.1 Áudio — `src/audio/` [Implementado]

- `vehicleSound.ts` (puro): da telemetria para os parâmetros do `SurfaceSynth` (deslize e carga da roda que mais desliza em cada eixo, velocidade, fração de rodas no chão, aspereza e quanto o piso é solto).
- `ContactImpactDetector.ts` (testado em Node): impactos do chassi pelos eventos de força de contato do `PhysicsWorld` (limiar de 150 N no colisor do chassi): soa só o início de cada contato por par de corpos (pausa > 0,1 s, intervalo mínimo 0,15 s), só se o carro vinha a mais de 1 km/h (velocidade do quadro anterior, porque a batida já o freou), nível logarítmico do impulso (20 N·s → 0,25; 20 kN·s → 1). Batida numa caixa do cenário a 72 km/h ≈ 0,5. Enquanto o contato continua, `scrape` dá o impulso por quadro e o deslize entre os corpos.
- `bodyContact.ts` (puro, testado em Node) e `BodyContactSampler.ts`: batidas e raspagens por gravações reais (banco `public/audio/impacts/`, 852 KB, estéreo a 192 kbps, montado de 14 gravações CC0 com som até perto de 20 kHz). Três sons pela força (encostada, batida, colisão), com 5 a 8 variações em camadas (impacto, lataria, cacos), sorteadas sem repetir a última; dois laços de raspagem (roçar e sulco) misturados pela força, com tom e agudos pela velocidade. Toca em nós nativos do Web Audio, sem custo na síntese, do lado do ponto de contato, e não passa pela cabine: chega pela estrutura. A batida abaixa o motor por um instante (`DUCK`, em `VehicleAudio`).
- `loadSampleBank.ts`: busca, valida e decodifica um banco (manifesto e áudio); usado pelo motor e pela lataria.
- `EngineLayerMixer.ts` (puro, testado em Node): camadas de motor gravadas em rpm fixa, conjuntos com carga e sem carga (a lenta é a camada mais baixa dos dois); crossfade de potência constante entre camadas vizinhas em log-rpm e entre conjuntos pela `engineLoad`; a lenta soma em potência nos dois conjuntos. `parseEngineBank` valida o manifesto.
- `EngineSynth.ts` (DSP puro, testado em Node): uma fase única do motor, em ciclos de duas voltas, comanda a leitura de todas as camadas. Na carga do banco, cada camada é girada para a fase de maior semelhança com a vizinha, e a mistura é corrigida pela correlação entre elas: o nível entre camadas varia ±0,5 dB (−4,9 a +2,7 dB com laços independentes). A cada 3 a 9 ciclos a leitura salta para outro ciclo gravado, na mesma fase, para o laço curto não se repetir igual. Abaixo da lenta (1090 rpm) o tom não desce. Rotação suavizada por amostra (12 ms, duas etapas), carga em 60 ms. Eventos (`EVENT_MIX`) calam o motor contínuo na partida e na troca para cima, deixam 10% na redução, usam a variante de rotação mais próxima (`pickEventClip`, velocidade 0,8–1,25) e devolvem o motor em cruzamento de potência constante.
- `engine.worklet.ts`: `AudioWorkletProcessor` que roda o `EngineSynth` na thread de áudio (cerca de 1% de um núcleo); quadro lento da página não interrompe o motor. Exige contexto seguro (HTTPS ou localhost).
- `SampledEngine.ts`: carrega sob demanda o banco de `VehicleDefinition.sound.engineBank` (manifesto JSON e `.m4a` AAC com laços e eventos), envia-o ao worklet e repassa rotação e carga por `AudioParam`. Partida ao ativar o banco e ao trocar de veículo; mudo até carregar.
- `EngineEventDetector.ts` (puro, testado em Node): troca para cima/baixo pela marcha (à frente; subida a partir de 5000 rpm com acelerador; redução a partir de 3200 rpm com carga ≤ 0,3 antes da troca, sem blip em kickdown); tirar o pé (carga ≥ 0,6 a ≤ 0,05 em até 0,25 s, ≥ 2000 rpm, fora de 0,5 s de troca) → corte gravado ou estalos (sorteio; abaixo de 3500 rpm só estalos); intervalo mínimo 0,3 s.
- `tools/audio/build_engine_bank.py` (autoria, Python com numpy/scipy/imageio-ffmpeg): por trecho marcado no JSON, rastreia a rotação pelo pico da 1,5ª ordem (a linha mais forte do S55) em ±25% de uma curva-guia; acha a janela de cada rpm-alvo, achata a rotação por reamostragem com fase, fecha o laço em número inteiro de ciclos com emenda de até 80 ms e copia os eventos, mantendo o nível relativo da gravação. Banco `bmw_s55` (gravação livre do M4 F82, `public/audio/engines/`, 690 KiB): lenta 1090 (laço de 0,9 s; abaixo dela o tom não desce), com carga 1300–7500 (14 camadas), sem carga 1700–5800 (9); eventos partida, 2 trocas, 2 reduções com blip, corte e 2 estalos; usado também no G63, provisoriamente.
- `SurfaceSynth.ts` (DSP puro, testado em Node; roda em `surface.worklet.ts`): por eixo, dois pneus que cantam por ciclos de aderir e soltar e o raspar da borracha (centro até 700 Hz, para não virar chiado), pelo deslize em m/s de `vehicle/tireSlide` e pela carga da roda; vento e rolamento como ruído contínuo, que clareia com a velocidade; em piso solto o pneu não canta e entram os estalos dos grãos. Sintético até haver gravações.
- `SoundStage.ts` (puro, testado em Node): onde está cada som em relação a quem ouve, a câmera. Motor no cofre, escapamento na traseira e pneus em cada eixo; por fora, distância, lado e quanto a carroceria abafa (motor visto por trás, escapamento visto pela frente); no capô e na cabine, tabela fixa de nível e corte (`ATTACHED`). `SoundSource.ts` leva isso a um filtro, um ganho e um `StereoPannerNode`. `CabinAcoustics.ts`: ressonância em 85 Hz e reflexões de 80 ms, só na cabine. Cerca de 2% de um núcleo, em nós nativos. [Plano e próximas etapas](docs/planos/2027-01-01-som-por-camera.md).
- `VehicleAudio.ts`: grafo Web Audio. O motor (`SampledEngine`, eventos do `EngineEventDetector`) passa pelo compressor e se divide em motor e escapamento por filtros (`TONES`), com os estalos só no escapamento; pneus e ar têm o próprio nível, sem abaixar o motor; as batidas não passam pela cabine, só mudam de lado. Quem ouve é a câmera, com `CameraController.viewpoint` (`outside`, `hood`, `cabin`). Recebe o `PhysicsWorld` só como fonte de eventos de contato. O `AudioContext` nasce no primeiro gesto (autoplay), fixo em 48 kHz e com `latencyHint: "balanced"`: atraso na thread de áudio cala o som inteiro; `M` suspende, aba oculta também.
- Avaliação do usuário: motor agudo e artificial, derrapagem irreconhecível, impacto inaudível; refatoração por amostras e eventos de contato proposta no ADR-0007 (P2-11).
- Limitações: pouso de salto não soa (o chassi não toca o chão; batente pela telemetria fica para o P2-11); os outros carros não têm som, e o cenário não reflete o do jogador; toda batida soa como metal, qualquer que seja o outro corpo.

### 3.7 Código morto [Implementado]

- `src/components/Material.ts` (`MaterialLibrary`): não importado; referencia texturas inexistentes.
- `Player.getMovimentDirection()`: não usado.

### 3.8 Testes — `test/` [Implementado]

- `test/support/sim.ts`: contrato `SimHandle` (quadro, snapshot) e `ScriptedInput`, um `InputFrame` roteirizado (teclado digital) no lugar do `InputManager`. `test/input/`: mapeamento de teclado/gamepad/mouse, eventos de ação e desacoplamento do `src/input` (DOM simulado).
- `test/support/rapierSim.ts`: `RapierPhysicsWorld` (usado como `PhysicsWorld`) + `Player` reais sobre um plano, mesma ordem do `Game.gameLoop`; `ModelLoader` é mockado no teste.
- `test/support/scenarios.ts`: repouso, aceleração, frenagem, curva, 0–100 km/h, frenagem de 100 km/h; métricas puras sobre snapshots. O chão do harness tem 1 km.
- `test/support/baseline.ts` + `test/baselines/rapier.json`: comparação com tolerância (2% relativo, 0,01 absoluto); `UPDATE_BASELINE=1` regrava.
- `test/baselines/cannon-master.json`: medições da implementação anterior (cannon-es), mantidas como referência histórica; não usadas nos testes.
- `vehicle-reference.test.ts` também exige resultados iguais a 30/60/144 FPS e frenagem igual com passo de 1/60 e 1/120 s; `interpolation.test.ts` verifica deslocamento visual uniforme por quadro a 144 Hz.
- `test/render/`: cache do `ModelLoader`, 20 trocas com GPU emulada (recurso alocado ao desenhar, liberado no evento `dispose`) mantendo geometrias/materiais/texturas constantes, carregamentos obsoletos, `Environment.dispose`, `LightingManager` (F2 antes do primeiro quadro, `dispose`). O `GLTFLoader`/`HDRLoader` são mockados.
- `test/physics/vehicle-lifecycle.test.ts`: trocar de veículo 20 vezes não acumula corpos, colisores nem objetos na cena e libera geometrias; carregamento obsoleto não substitui o veículo atual.
- `test/physics/physics-world-queries.test.ts` (raio com normal/corpo/exclusão, impulso e velocidade em ponto, centro de massa deslocado), `test/vehicle/Suspension.test.ts` (leis de força), `test/vehicle/Tire.test.ts` e `test/vehicle/WheelDynamics.test.ts` (etapa 3: pico, simetria, saturação, elipse, regularização parado, convergência sem oscilar, freio que trava sem inverter) e `test/physics/vehicle-suspension.test.ts` (ADR-0003, etapa 2: carga estática pelo CG, altura de repouso, frequência natural, razão de amortecimento, queda de 1 m com batente, rigidez de rolagem; rolagem em curva por aceleração lateral contra m·h/(K + m·g·d), com e sem barra, ±2%), montados por `test/support/vehicleRig.ts` (`VehiclePhysics` + `VehicleControl` de uma `VehicleDefinition` qualquer, sem `Player`).
- `test/vehicle/Powertrain.test.ts` e `test/physics/vehicle-powertrain.test.ts` (ADR-0003): fórmula da força nas rodas, troca com histerese, de ré a ~65 km/h acelerar fica na 1ª até andar para a frente, corte, limitador, ré, boost; 0–100 (BMW 3,8–5 s, G63 4,0–6 s), velocidade máxima em regime (BMW 250–300, G63 210–240 km/h, chão de 8 km via `createRapierSim(id, passo, meiaLargura)`), marchas monotônicas e rpm entre a lenta e o corte; arrasto analítico e aplicado pelo `PhysicsWorld`.
- Os cenários medem o comportamento atual para detectar regressões. `test/physics/vehicle-plausibility.test.ts` impõe limites físicos em SI: 0–100 km/h (BMW 3,8–5 s, G63 4,0–6 s), frenagem de 100 km/h (8–11 m/s²), aceleração lateral máxima em skidpad (BMW 0,85–1,1 g, G63 0,7–0,95 g), freio de mão que trava e faz a traseira escorregar, repouso estável.

### 3.9 Concorrência

Não há workers nem paralelismo. Tudo roda na thread principal. Carregamento de modelos é assíncrono (Promise) e não sincronizado com o estado do jogador.

---

## 4. Riscos e limitações que bloqueiam a evolução

| # | Problema | Consequência | Antes de… |
|---|---|---|---|
| R1 | Testes cobrem só o veículo em plano | Regressões de câmera, render e input só aparecem jogando | refatorar esses subsistemas |
| R2 | ~~Escala ~0,5 e massas arbitrárias~~ Resolvido no P0-6 (ADR-0002). Arrasto e câmbio no P2-1 etapa 1 (ADR-0003). Centro de massa abaixo do centro do collider desde a etapa 3. Resta o plano de 200 m (velocidade máxima leva ~5 km) | Faixas plausíveis, mas não um carro real | trabalhar em dinâmica veicular (P2-1) |
| R3 | ~~`Player` com 5 responsabilidades~~ — decomposto no P1-2 (§3.2). Resta: `main.ts` cria tudo | Dois agentes não conseguem trabalhar em física e input/câmera sem editar o mesmo arquivo | paralelizar trabalho |
| R4 | ~~Input e controle por quadro, sem interpolação~~ — resolvido em P1-1 (§2). Resta: ordem do loop espalhada (sem `GameLoop`), visual 1 passo atrás | — | — |
| R5 | ~~Controlador de veículo embutido (raycast, caixa-preta em WASM)~~ Substituído pelo modelo próprio (ADR-0003, etapas 3 e 4). Restam as assistências | Teto de qualidade da direção | P2-2 |
| R6 | ~~Estado no catálogo de configuração~~ — resolvido no P1-2 (`VehicleState`, catálogo congelado) | — | — |
| R7 | ~~Sem ciclo de vida de recursos~~ — resolvido em P1-5 (§3.2, §3.5). Resta: `Game` sem `dispose` (main.ts), placeholder do chassi continua registrado no `PhysicsWorld` | — | — |
| R8 | ~~Renderizador sem pipeline de cor/tone mapping definidos~~ — resolvido em P2-7 (§3.5) | — | — |

---

## 5. Arquitetura desejada [Planejado]

Princípio: **a simulação é independente da renderização e do DOM**. Ela roda em passos fixos, recebe comandos e produz estado; a renderização apenas lê esse estado (interpolado).

```mermaid
flowchart LR
    subgraph Plataforma
        Input["input/<br/>dispositivos → InputFrame"]
        Loop["core/GameLoop<br/>passo fixo + interpolação"]
    end
    subgraph Simulação ["Simulação (sem THREE, sem DOM; testável em Node)"]
        Ctrl["vehicle/VehicleControl<br/>InputFrame → comandos"]
        Dyn["vehicle/VehicleDynamics<br/>suspensão, pneu, trem de força"]
        Phys["physics/PhysicsWorld (interface)<br/>RapierPhysicsWorld (adaptador)"]
        World["world/ colisores, superfícies"]
    end
    subgraph Apresentação
        View["render/VehicleView, EnvironmentView"]
        Cam["camera/CameraRig"]
        Light["render/Lighting, PostFX"]
        HUD["ui/ HUD e menus"]
    end
    Data[("data/vehicles/*.ts<br/>definições imutáveis")]

    Input --> Loop --> Ctrl --> Dyn --> Phys
    World --> Phys
    Data --> Dyn & View
    Loop -- "estado + alpha" --> View & Cam & HUD
```

Contratos-chave (a definir no P1, ver ROADMAP):

- `PhysicsWorld`: criar/remover corpos e colisores, `castRay`/`castShape` com filtro, aplicar força/impulso em ponto, ler transformações, `step(dt)`, snapshot. Só o adaptador importa `@dimforge/rapier3d-compat`.
- `VehicleDefinition` (dados, imutável) × `VehicleState` (runtime, por instância).
- `InputFrame` **[Implementado]** (`src/input/InputFrame.ts`, §3.3): valores normalizados (`throttle`, `brake`, `steer`, `handbrake`, `boost`), independentes de dispositivo; produzido por quadro e lido por todos os passos do quadro.
- `SimulationSnapshot` legível pela apresentação: transformações atual e anterior para interpolação, telemetria por roda (telemetria **[Implementado]** em `VehicleTelemetry`, §3.2).
- Unidades SI (metro, quilograma, segundo, radiano, newton) e convenção de eixos única, documentadas no código.

Estado da migração: **[Implementado]** `world/SurfaceProbe` (contrato do piso para as rodas: altura, normal e material de `data/surfaces`, e o sentido da via, que `vehicle/SafePoint` usa para devolver o carro à pista, em `Environment.surface`, que repassa à pista em uso), `world/road` (via fechada como dados: `RoadLayout` → grade `RoadStrip`, de onde saem a consulta das rodas, o desenho e a malha do chassi), `data/vehicles` (`VehicleDefinition`), `vehicle/VehicleState`, `input/InputFrame` (contrato), `vehicle/VehicleControl` (recebe o `InputFrame`), `vehicle/VehiclePhysics` com `vehicle/Suspension`, `Tire`, `WheelDynamics` e `Driveline` (dinâmica própria sobre `PhysicsWorld`, sem o controlador da Rapier), `physics/PhysicsWorld` + `RapierPhysicsWorld` e `render/VehicleView`. Há impulso no centro de massa e em ponto, velocidade em ponto e raio com normal e corpo excluído (`castRayWithNormal`) e eventos de força de contato; ainda não há `castShape`, filtros por grupo nem snapshot. O resto continua **[Planejado]**.

Organização de diretórios proposta (por domínio, não por “manager/component”): `src/core`, `src/physics`, `src/vehicle`, `src/world`, `src/render`, `src/camera`, `src/input`, `src/ui`, `src/data`, `src/debug`. A migração deve ser incremental — mover um subsistema por vez, sem reescrever o que já funciona.

---

## 6. Decisões

| Id | Decisão | Status |
|---|---|---|
| [ADR-0001](docs/decisions/ADR-0001-motor-de-fisica.md) | Motor de física: adotar Rapier por integração curada da `refact/rapier3d` | **Aceita** (2026-11-01) |
| [ADR-0002](docs/decisions/ADR-0002-unidades-e-eixos.md) | Unidades SI e convenção de eixos | **Aceita** (2026-11-01) |
| [ADR-0003](docs/decisions/ADR-0003-dinamica-veicular.md) | Dinâmica veicular própria em 4 etapas (1 trem de força e arrasto, 2 suspensão, 3 pneu e roda: implementadas) | **Aceita** (2026-11-02) |
| ADR-0004 | Tecnologia de UI (DOM puro × React/Preact sobre o canvas) | A redigir (P2) |

Decisão já implícita no código e mantida: **Three.js imperativo** como camada de renderização, sem React Three Fiber. O loop de simulação em passo fixo e a física não devem depender de um reconciliador de UI. Se a interface (HUD, menus) crescer, React pode ser usado **apenas na camada de UI em DOM**, lendo um snapshot do estado do jogo — ver ADR-0004.

## 7. Questões pendentes [Investigar]

1. Efeito visual de os materiais dos veículos não passarem por `csm.setupMaterial`.
2. ~~WebGL × `WebGPURenderer`~~ — WebGL2 com a cadeia própria de `render/PostProcessing`, feita com os passes do Three.js (ADR-0006); reavaliar no P3-1.
3. Tamanho do bundle com Rapier: pacote não-`compat` com `.wasm` separado.
4. Orçamentos de desempenho (FPS-alvo, hardware-alvo, memória) — não existem medições.
5. Pipeline de assets: compressão (KTX2/Basis, Draco/Meshopt), limites por veículo; os modelos atuais somam ~49 MB.
6. Terreno: `heightfield` × `trimesh` na Rapier para direção (arestas internas, desempenho de consulta).
7. Necessidade de determinismo entre plataformas (rede) — define se usar `rapier3d-deterministic-compat`.
8. Áudio: motor por amostras (§3.6.1); pneus e vento ainda procedurais até haver amostras (orçamento de download, P3-2).
