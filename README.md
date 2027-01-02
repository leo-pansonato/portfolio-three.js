# Three.js Car Game

Protótipo de jogo de direção 3D para navegador, escrito em TypeScript com Three.js (renderização) e um motor de física rígida em JavaScript/WASM. O jogador dirige um veículo (BMW M4 F82 ou Mercedes G63) em um cenário com obstáculos físicos, com três modos de câmera e um modo de desenvolvimento com telemetria e visualização de colisores.

![Three.js Car Game](public/textures/print.png)

## Objetivo e proposta técnica

A direção de longo prazo é um jogo de direção cuja qualidade percebida — gráfica e de simulação — tenha como referência a série Forza Horizon. Isso é uma **meta de produto**, não uma descrição do estado atual: hoje o projeto é um protótipo com um modelo de veículo do tipo *raycast vehicle* (herdado do Bullet), cenário mínimo e renderização WebGL padrão do Three.js.

A estratégia técnica, as limitações conhecidas e o caminho de evolução estão documentados em:

| Documento | Conteúdo |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Arquitetura real (implementado / planejado / pendente), fluxos, riscos |
| [ROADMAP.md](ROADMAP.md) | Etapas P0–P3, critérios de conclusão, dependências |
| [docs/decisions/ADR-0001-motor-de-fisica.md](docs/decisions/ADR-0001-motor-de-fisica.md) | Comparação `master` (cannon-es) × `refact/rapier3d` (Rapier) e recomendação |
| [CLAUDE.md](CLAUDE.md) | Regras operacionais para o Claude Code |
| [AGENTS.md](AGENTS.md) | Coordenação de múltiplos agentes |

## Tecnologias

| Item | Versão (package.json) | Uso |
|---|---|---|
| [Three.js](https://threejs.org/) | ^0.182.0 | Renderização WebGL, GLTFLoader, CSM (sombras em cascata), Stats |
| [@dimforge/rapier3d-compat](https://rapier.rs/) | ^0.19.3 | Física (WASM), `DynamicRayCastVehicleController` |
| TypeScript | ^5.9.3 | `strict`, `noUnusedLocals`, `noUnusedParameters` |
| Vite | ^7.3.0 | Servidor de desenvolvimento e build |

Modelos 3D em glTF binário (`public/assets/models`), compilados de `assets-src/` por `tools/assets`; skyboxes HDR e cúbicos em `public/textures`.

## Pré-requisitos

- Node.js com npm (o projeto usa `package-lock.json`; Vite 7 exige Node 20.19+ ou 22.12+).
- Navegador com WebGL 2.

## Instalação e execução

```bash
npm ci
```

```bash
npm run dev
```

O Vite serve em `http://localhost:5173`. Clique na tela para capturar o mouse (pointer lock). O jogo abre com um passeio de câmera pelos detalhes do carro; acelere a qualquer momento, mesmo durante o carregamento, para assumir o volante.

> Ao trocar para uma branch anterior à migração para Rapier, rode `npm ci` de novo: as dependências diferem.

### Controles

| Ação | Teclado | Gamepad |
|---|---|---|
| Menus: escolher / voltar / trocar de aba | Enter / Esc / Q, E | A / B / LB, RB (Cruz / Círculo / L1, R1) |
| Menus: atalhos do botão marcado / rolar | T, Z / roda | X, Y / analógico direito |
| Garagem: vaga / destino | ←, → ou Q, E / ↑, ↓ | D-pad ou LB, RB / D-pad |
| Garagem: dirigir ou comprar / tunagem / vender | Enter ou W (dirigir) / T / Z | A ou RT (dirigir) / X / Y (Cruz / Quadrado / Triângulo) |
| Tunagem: trocar de área / voltar | Q, E / Esc | LB, RB / B |
| Acelerar / frear e ré | W, ↑ / S, ↓ | RT / LT (analógico) |
| Direção | A, ← / D, → | Analógico esquerdo |
| Freio de mão | Espaço | A / X |
| Subir / reduzir marcha | E / Q | B / X |
| Câmbio automático ou semiautomático | G | — |
| Boost | Shift | RB / R1 |
| Trocar câmera (3ª pessoa → capô → 1ª pessoa) | C, V | Y / Triângulo |
| Olhar em volta (clique trava o mouse) | Mouse | Analógico direito |
| Zoom / voltar a câmera ao padrão | Roda / clique da roda | — / R3 |
| Reposicionar carro | R | Back / Share |
| Telemetria (abre e fecha) | F2 | D-pad ↓ |
| Página da telemetria: anterior / próxima | Page Up / Page Down | — / D-pad ↑ |
| Som liga/desliga (começa no primeiro clique ou tecla) | M | — |
| Pausa | Esc | Start |
| Estabilidade: ligada, modo esportivo, desligada | T | — |
| Controle de tração liga/desliga | Y | — |
| ABS liga/desliga | B | — |

Funciona com controles de PS5, PS4, Xbox e Nintendo, e com genéricos. A tela troca sozinha entre teclas e botões conforme o que está em uso, com os símbolos do controle ligado. Em Esc > Controles dá para trocar teclas e botões, escolher um esquema, os símbolos e a força da vibração, e ensinar os botões de um controle que o navegador não reconhece. A vibração depende do navegador: Firefox e Safari no iPhone não a oferecem.

### No celular

O jogo reconhece a tela de toque sozinho. Um polegar dirige, o outro cuida dos pedais, e o dedo que desliza de um pedal para o outro não precisa levantar; arrastar na pista move a câmera. Em Esc > Controles > Toque (ou no botão de pausa) há quatro modos de direção (setas, que é o padrão, deslizar, volante e inclinar o aparelho), aceleração automática, lados invertidos, tamanho, opacidade e sensibilidade.

- **Android (Chrome):** entra em tela cheia e em paisagem ao tocar em Dirigir. Dá para instalar pela mesma aba.
- **iPhone:** o Safari não oferece tela cheia nem vibração. Para jogar sem as barras: Compartilhar > Adicionar à Tela de Início.
- A imagem começa na qualidade Baixa, a 60 quadros, e muda em Vídeo.

## Build e verificações

| Comando | O que faz |
|---|---|
| `npm run typecheck` | `tsc --noEmit` (verificação estática) |
| `npm run lint` | ESLint com typescript-eslint |
| `npm run format` / `npm run format:check` | Prettier: formata / só verifica |
| `npm run build` | `tsc` + `vite build` → `dist/` |
| `npm run preview` | Serve o build de produção |
| `npm test` | Vitest em Node: cenários de referência da física do veículo |

Banco de áudio do motor (versionado em `public/audio/engines/`; regerar só ao mudar as gravações ou `tools/audio/bmw_s55.json`): `python tools/audio/build_engine_bank.py tools/audio/bmw_s55.json <pasta das gravações> public/audio/engines`, com `numpy`, `scipy` e `imageio-ffmpeg` instalados.

Banco de batidas e raspagens (`public/audio/impacts/`): `python tools/audio/build_impact_bank.py tools/audio/body_impacts.json <pasta das gravações> public/audio/impacts`. O JSON lista cada gravação (CC0, com autor, página de origem e a cópia usada, salva como `<nome>.<extensão>`) e as camadas de cada som.

Os testes montam o veículo real sem navegador e comparam repouso, aceleração, frenagem e curva com a linha de base em `test/baselines/`. O CI do GitHub Actions roda typecheck, lint, verificação de formatação, testes e build. PRs que tocam a simulação também a comparam, bit a bit, entre Chromium, Firefox e WebKit (`tools/determinism`). Mudanças na física ou nos controles também exigem um teste manual de direção (ver [CLAUDE.md](CLAUDE.md#validação)).

## Estrutura

```
├── index.html               # Página e primeiro quadro do carregamento
├── vite.config.ts           # base relativa: dist/ funciona em qualquer caminho
├── public/                  # Copiado como está para dist/ (carregado em runtime por URL)
│   ├── assets/models/       # .glb compilados dos veículos e rodas (gerados por tools/assets)
│   └── textures/            # Céu compilado (sky/), logo, screenshot
├── src/
│   ├── main.ts              # Classe Game: cria subsistemas e roda o loop
│   ├── styles/              # CSS e imagens importados (entram no bundle com hash)
│   ├── components/          # Objetos de jogo (GameComponent/Entity)
│   │   ├── Player.ts        # Veículo do jogador: física, direção, sincronização visual
│   │   ├── CameraController.ts
│   │   ├── Environment.ts   # Chão, skybox HDR, obstáculos
│   │   ├── Entity.ts, GameComponent.ts
│   │   └── Material.ts      # Não utilizado (ver ARCHITECTURE.md)
│   ├── managers/            # Serviços: física, input, iluminação, UI, desempenho, dev mode
│   └── loaders/ModelLoader.ts
├── test/                    # Vitest: harness headless, cenários e linhas de base
└── docs/decisions/          # Registros de decisão arquitetural (ADR)
```

## Estado atual

Funcional: carro dirigível (teclado e gamepad), dois veículos, três câmeras, obstáculos dinâmicos, CSM, telemetria em páginas. Física em Rapier, migrada da cannon-es com comportamento equivalente medido pelos cenários de referência ([ADR-0001](docs/decisions/ADR-0001-motor-de-fisica.md)).

Limitações principais (detalhes em [ARCHITECTURE.md](ARCHITECTURE.md)): o modelo de pneu é o atrito simplificado do *raycast vehicle* e não há interpolação entre passos de física.

## Licença

MIT.
