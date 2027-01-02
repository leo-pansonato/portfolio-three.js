# Handoff

Estado para retomar o trabalho sem depender do histórico da conversa. Atualizar ao fim de cada bloco de trabalho.

## Bloco de 2027-01-02: menu enxuto e direção rápida

Pedidos do usuário; valem para o que vier depois.

- **Menu** (ARCHITECTURE §3.5): saíram as abas Testes e Garagem, o pátio, a pista de testes, os atalhos 1 e 2 e a cópia do progresso. Carro e destino só se trocam na garagem, e nenhuma escolha fecha o menu: as de pista valem quando ele fecha. Não recriar aba de testes.
- **Direção no teclado e no toque** (ARCHITECTURE §3.3): suavização forte foi sentida como atraso. A tecla começa em 50% do comando, chega ao fim em 0,08 s e gira o volante do carro 2,5 vezes mais rápido; metade da curva sai em cerca de 0,1 s, e metade disso é do próprio carro. Mais rápido que isso fica arisco acima de 150 km/h. No controle, o usuário pediu uma redução leve: 0,14 s e volante 1,5 vez mais rápido.
- **Celular:** setas são o padrão.

## Bloco de 2027-01-01: gráficos realistas

[Plano](planos/2027-01-01-graficos-realistas.md), com custos previstos e critérios por item. Uma entrega por PR.

- **Desfoque de movimento** (Esc → Vídeo → Desfoque de movimento; ARCHITECTURE §3.5): rastro na pista, na paisagem e no aro das rodas; o carro, os pneus, a sombra dele e as faíscas continuam nítidos (pedido do usuário). Custo a 145 km/h (item `correndo` do `tools/perf/bench.mjs`): de 0,8 a 1,1 ms na Ultra e até 0,9 ms na Média; parado, zero.
- **Reflexo dos carros no piso da garagem** (Esc → Vídeo → Reflexos no piso; ARCHITECTURE §3.5, Garagem): de 0,1 a 0,2 ms com o carro parado; até 0,5 ms na Ultra e 0,4 ms na Média com a câmera em movimento.
- **Vegetação viva** (Esc → Vídeo → Vegetação; ARCHITECTURE §3.5, Paisagens): a luz atravessa as folhas, e o campo tem capim fechado na cor do chão. Na Baixa, o capim continua em tufos soltos.
- **Pintura metálica e halo nas lâmpadas do túnel** (ARCHITECTURE §3.5): o brilho granulado só aparece de perto, na garagem.
- **Fim de tarde nas estradas** (`data/biomes/skies.ts`): pedido do usuário, que achava o mapa claro demais; meio-termo, com céu ainda azul e luz dourada. Trocou o céu `nuvens`.
- **Postes com fios** (ARCHITECTURE §3.5; estradas sem fim): os postes seguram o carro. Folhas levantadas pelo carro entraram e saíram: o usuário não gostou. Balizadores ficaram de fora: sem corpo o carro os atravessaria, e com corpo rígido cada toque seria uma batida.
- **Feixes de luz, testados e deixados de fora** (branch `feat/feixes-de-luz`): calculados pelos mapas de sombra. Com o sol alto e folhas miúdas, fracos não se veem e fortes acinzentam a floresta. Valem de novo quando houver sol baixo ou neblina.

## Bloco de 2026-12-30 (2): ABS, tração, estabilidade e novo conta-giros

- **Assistências** (`vehicle/assists/`, ARCHITECTURE §3.3), ligadas por padrão e separadas por carro. Teclas provisórias: T (estabilidade), Y (tração), B (ABS). Salvas por carro no `SettingsStore`.
- **Pausa e configurações salvas** (ARCHITECTURE §3): entrega 4 do [plano](planos/2026-12-30-assistencias-pausa-e-menus.md). A câmera salva só entra quando o carro completo aparece, para não abrir dentro do carro de luz.
- **Menus** (entrega 5): as teclas provisórias T, Y e B continuam, agora trocáveis na aba Controles. Fonte Archivo pelo Google Fonts, como a do conta-giros; servir as duas pelo próprio jogo está em aberto.
- **Controles** (ARCHITECTURE §3.3, `src/input`, `src/ui/prompts`, `src/haptics`): PS5, PS4, Xbox, Nintendo e genéricos, com símbolos, troca de botões, vibração e navegação completa. Conferido só com controles simulados; falta um controle físico. Pelo código do Chromium, o DualSense não vibra no Chrome do Windows; gatilhos adaptativos exigiriam WebHID.
- **Celular** (ARCHITECTURE §3.3, `src/ui/touch`, `src/input/TouchDriving`, `src/app/MobilePlatform`): conferido só no Chrome simulando celular (844×390, 667×331) e tablet, com toque múltiplo. **Falta um aparelho de verdade**: desempenho, calor, memória, Safari do iPhone, inclinação e conforto dos botões. Começa na qualidade Baixa, a 60 quadros e densidade 1,5 (`HANDHELD_SETTINGS`). A floresta ainda desenha ~0,6 milhão de triângulos por quadro nela, 0,24 do carro em uso e 0,2 do terreno: se faltar folga, comece por aí.
- **Menu reorganizado**: abas Jogo, Direção, Câmera, Interface (unidades de medida), Vídeo, Som e Controles. **Vídeo** tem os níveis Baixa, Média, Alta e Ultra, cada item ajustável e o custo medido na hora. Textos para o jogador final, sem siglas nem jargão. Exportação da medição e linhas de depuração só com `?dev` no endereço.
- **Contraesterço automático** (`vehicle/assists/counterSteer`, ARCHITECTURE §3.3): liga e desliga por carro; intensidade, rapidez e comando do jogador valem para todos. M4 sem estabilidade nem tração, 72 manobras simuladas: 43 rodadas sem ele, 1 com ele. Não muda a condução sem derrapagem (teste). Com acelerador a fundo e a tecla presa para dentro, a M4 ainda pode rodar.
- **Câmbio semiautomático** (`vehicle/GearSelector`, ARCHITECTURE §3.3): E sobe, Q reduz (B e X no controle), G alterna o modo, gravado por carro. O som de redução passou a tocar nas trocas pedidas; falta ouvi-lo.
- **Aderência por piso** (`data/surfaces`, T03.4 do [plano do jogo](planejamento-jogo/03-conducao-e-camera.md)): asfalto gasto, zebra e areia mudam aderência e resistência de cada roda. A pista de prova, com todos os pisos, só existe nos testes e na volta que mede a classe.
- **Carro e piso, bloco 1 completo** (T03.1 a T03.7): além da aderência, o carro fica parado em rampa, o R devolve ao último ponto seguro, a câmera acompanha o relevo e marcas, fumaça, poeira e som seguem o piso. Falta a sessão com pessoas (T03.8), que depende do usuário.
- **Simulação repetível, bloco 2** (T01.1, T02.2 a T02.5): medidor na telemetria com exportação, limites de módulos no lint, `src/core` (matemática, sorteio e coordenadas) e comparação bit a bit entre Node, Chromium, Firefox e WebKit no CI. Coordenadas e sorteio ainda sem uso no jogo; entram com a estrada gerada. A linha de base só existe para a máquina atual.
- **Telemetria** (pedido do usuário): F2 abre as páginas, no desenho da do Forza Horizon 5.
- **Progresso salvo** (T10.3, ARCHITECTURE §3.6): créditos e distância por carro; cartão em Esc → Jogo, sem exportar nem importar (removidos a pedido do usuário). Peças compradas entraram na versão 3 do formato, e carros comprados, na 4. Conferido no Chrome com registro danificado, duas abas e versão mais nova; IndexedDB não tem teste automático, porque o Node não o traz.
- **Compra de carros** (na própria garagem): créditos viram carros e peças, com os números e a classe medidos antes de pagar. O primeiro carro é grátis, depois de experimentar todos; quem já jogava ficou com os que dirigiu. Classe e índice vêm de uma volta simulada na pista de prova (M4 de fábrica = B 560, G63 = D 392), com letras, faixas e cores no modelo do Forza; cada conjunto de peças sobe uma letra. As peças saem da tunagem, na garagem. Preços em `game/economy`, ainda por validar com jogo real. A classe ainda não muda nada na corrida; entra com os recordes (bloco 8). Faltam carros novos (T10.7).
- **Créditos no passeio** (pedido do usuário; `game/economy/CruisePay`): 300 por minuto nas estradas sem fim, acima de 30 km/h e sem repetir caminho, com um aviso curto no rodapé. O valor cobre a falta de destinos e descobertas; baixar quando eles entrarem.
- **Som por câmera** (pedido do usuário; [plano](planos/2027-01-01-som-por-camera.md), ARCHITECTURE §3.6.1): motor na frente, escapamento atrás, pneus por eixo, batidas do lado certo e acústica própria na cabine e no capô. Ajustado por medição, sem ouvir: níveis em `SoundStage` e `VehicleAudio`. Faltam trânsito com Doppler, ambiente do cenário e gravações separadas.
- **Vidro na câmera interna:** some só nela; o material espelhado cobria a pista com o reflexo do céu.
- **Direção em alta velocidade** (pedido do usuário; `vehicle/SteeringResponse`, ARCHITECTURE §3.2): antes, 10% do analógico a 200 km/h já usava toda a aderência; agora 10% pede ~0,1 g, 50% ~0,5 g e 100% o mesmo de antes (95 a 100%). Toque de 0,1 s na tecla: de 0,67 g para 0,04 g. Ajustes em Esc → Direção → Volante. Nos testes, `analog.steer` é parte da aderência, não ângulo; pilotos usam `steerToward`. Falta: opinião com controle físico.
- **Corrida de pontos** (pedido do usuário, no modelo do No Hesi; [regras](planejamento-jogo/08-direcao-adaptativa-e-pontuacao.md#corrida-na-rodovia-implementada)): começa sozinha acima de 120 km/h nas duas estradas sem fim; modo em Esc → Jogo. As melhores corridas são separadas por classe (formato 5 do progresso; as antigas ficam sem classe). O formato 6 acrescenta os ajustes de cada carro. Falta: opinião de quem joga sobre combo e distâncias, e onde gastar os créditos (oficina, T10.5).
- **Impactos**: o colisor segue a carroceria de cada carro, e a suspensão absorve quedas e quinas (ADR-0003, etapa 4).
- **Rodovia com trânsito** (destino padrão, na garagem; nível do trânsito em Esc → Jogo): quatro faixas no mesmo sentido, curvas abertas, 22 a 52 carros em volta do jogador. Os modelos do trânsito são versões leves da M4 e do G63, provisórias: quem usa o jogo vai enviar modelos próprios (trocar em `data/traffic/trafficCars.ts` e `tools/assets/build_traffic.mjs`).
- **Estrada sem fim, bloco 4** (destino na garagem; Esc → Jogo → "Sortear outra" troca o número, que fica salvo): traçado, relevo, terreno, colisores e entrega aos poucos, com visual simples. Falta do bloco: bifurcações, manifesto e publicação de rotas (T04.1, T04.3, T04.4, T04.6), que só fazem sentido com destinos, e a avaliação das estradas por quem joga (T05.8). Andamento e medidas no [plano](planejamento-jogo/05-estrada-terreno-e-colisoes.md#andamento).
- **Paisagens** (Esc → Jogo → Paisagem: Viagem, Campo, Deserto, Floresta; nas duas estradas sem fim): cores, solos, plantas, céu e aderência próprios, com transição de 2,5 km. Qualidade em Esc → Vídeo → Vegetação. Faltam placas e som ambiente.
- **Garagem com três vagas** ([detalhes](planejamento-jogo/09-bairro-garagem-e-viagens.md#andamento)): o jogo começa nela; setas trocam de vaga, Enter ou o acelerador saem dirigindo para o destino escolhido ali mesmo, E abre a tunagem, Esc → Jogo → Ir para a garagem volta. Faltam andares, bairro e destinos.
- **Tunagem** (pedido do usuário: como a do Forza Horizon 6; [detalhes](planejamento-jogo/10-progressao-e-economia.md#tunagem)): 13 peças, melhoria automática por classe, ajuste fino em nove áreas e três ajustes guardados por carro. Alinhamento e pressão de fábrica são estimativas. A tela do Forza foi refeita a partir de descrições de sites de fãs, sem capturas de tela: se o usuário mandar uma, comparar.
- **Sala da garagem:** ao mudar medidas da sala (`data/world/garage.json`), recompilar com `tools/assets/build_garage.mjs`.
- **Pontes, túneis e guarda-corpos** ([detalhes](planejamento-jogo/05-estrada-terreno-e-colisoes.md#andamento)): uma estrutura a cada 2 km, nas duas estradas sem fim. Fumaça, faíscas e marcas de pneu ainda não recebem a luz do túnel, e o som não muda lá dentro.
- **Destinos na garagem** (pedido do usuário: tudo no link principal, sem endereço por pista): a rodovia é o padrão e a estrada sem fim, a outra opção; a escolha fica no `SettingsStore`. Pista nova = uma classe `Track` em `components/tracks` e uma linha em `data/world/tracks`.
- **Ordem pedida pelo usuário:** funcional primeiro, mapa e estruturas 3D depois ([blocos](planejamento-jogo/15-roteiro-de-construcao-e-revisao.md#ordem-de-execução-funcional-primeiro)).
- **Som sumindo no Edge** (relato de 2026-12-30, noutro PC; no Chrome não): não reproduzido no Edge 159 daqui. Hipótese: segurança reforçada do Edge, que desliga o JIT, com a síntese em JavaScript atrasando a thread de áudio. Forçando 192 kHz sem JIT, o som falha (relógio a 71–80%). Mitigado com 48 kHz fixo e mais folga; confirmar no PC do relato.
- **Troca de carro**: só na garagem; o modelo exposto fica no lugar até o novo carregar.

| | M4 com | M4 sem | G63 com | G63 sem |
| --- | --- | --- | --- | --- |
| 100–0 km/h | 33,9 m | 41,8 m | 36,1 m | 43,8 m |
| 0–100 km/h | 4,4 s | 4,9 s | 4,2 s | 4,1 s |
| Acelerador todo em curva, deriva máxima | 5° (MDM 10°) | roda em 1,5 s | 2° | 3° |

- **Pneu:** a curva longitudinal ficou mais pontuda (`shape` 1,5), para a roda travada ou patinando perder cerca de 20% da aderência, e o freio passou a sobrar sobre o pneu. Por isso o 0–100 sem tração ficou mais lento que na tabela do bloco seguinte.
- **Conta-giros** refeito a pedido, copiando o do Forza Horizon 6: arco em segmentos, ponteiro curto, velocidade no canto e luzes em arco acima da marcha. Raios, ângulos e espessuras foram medidos na imagem de referência; o usuário não quer fundo atrás dos símbolos e prefere a semelhança ao contraste.
- **Diferenças do carro real:** a tração tem luz própria (nos dois carros ela divide a da estabilidade); a do ABS pisca ao agir; e há como desligar o ABS.
- **Falta sentir ao volante** com uma pessoa e com controle: as tolerâncias ficam em `assists.stability` de cada carro.

## Bloco de 2026-12-30: aderência real, fumaça e plano dos próximos passos

- **Aderência e desempenho medidos contra testes publicados** (mesma pista plana, 1/60 s, sem controle de tração nem ABS):

| | M4 antes | M4 agora | M4 real | G63 antes | G63 agora | G63 real |
| --- | --- | --- | --- | --- | --- | --- |
| 0–100 km/h | 4,40 s | 4,13 s | 4,1 s (fábrica) | 4,27 s | 4,03 s | 4,3 s (Auto Zeitung), 4,5 s (fábrica) |
| 0–200 km/h | 13,7 s | 13,2 s | 13,5–13,7 s (Sport Auto e fórum) | 22,1 s | 16,8 s | 16,5 s (Auto Zeitung) |
| 402 m | 12,4 s a 119 mph | 12,2 s a 120 mph | 12,1 s a 119 mph (Car and Driver) | 12,7 s a 106 mph | 12,4 s a 111 mph | 12,3–12,5 s a 108–111 mph |
| 100–0 km/h | 40,5 m | 36,3 m | 36 m (Car and Driver, convertido de 70–0 mph) | 42,7 m | 38,9 m | 36 m (Auto Zeitung), 39 m (Edmunds, convertido) |
| Curva de 91 m | 0,96 g | 1,00 g | 0,94–1,00 g (Car and Driver) | 0,82 g | 0,82 g | 0,72–0,81 g (Edmunds) |

- **O que segurava os carros:** freio fraco demais para o pneu; `linearDamping` do chassi (0,5 m/s² a 180 km/h); centro de massa no meio do carro; e, no teclado, esterço de 28° a qualquer velocidade, que passava 3 a 4 vezes do pico e só arrastava a dianteira.
- **Centro de massa** (52% e 53% na dianteira), `axleGrip` e expoente de carga são estimativas: as fontes abertas não trazem esses números para estes carros.
- **Fumaça pelo calor** (`vehicle/TireHeat` → `wheel.vaporPower` → `render/TireSmoke`): só sai com a superfície acima de 200 °C. Queima parada fumega em ~2 s; arrancada e derrapada curta só marcam o piso; roda travada solta pouco. Custa 0,4 ms de GPU numa queima (RTX 3050, 720p). Ajuste fino: `SKIN_HEAT_CAPACITY` (quanto demora) e `DENSE_SMOKE_POWER` (quão densa). A temperatura ainda não muda a aderência.
- **Sem controle de estabilidade** a M4 ainda roda com acelerador todo em curva, como a real com o DSC desligado.

- **Plano aprovado, entregas 1 a 3 feitas:** [ABS, tração, estabilidade, pausa e menus](planos/2026-12-30-assistencias-pausa-e-menus.md), com a linguagem visual da referência que ele enviou.

## Bloco de 2026-12-29 (2): abertura "Antes do amanhecer"

PRs 9 a 15. Desenho em ARCHITECTURE §3.5.

- **Abertura (decisão do usuário):** a cada F5, as cenas da garagem (`opening/GarageOpening`). O amanhecer (`render/DawnTransition`) fica guardado para criar outro carro ou reposicionar o atual no mapa, que são funcionalidades futuras; as receitas estão no comentário da classe e já foram exercitadas no jogo. Um clique ou tecla nas cenas leva à vaga, sem dirigir direto (pedido do usuário).
- **Fila de shaders** (`render/gpuWarmup`): nada pode ser desenhado antes de passar por ela; um material novo na cena fora da fila volta a causar engasgos de 0,2 a 0,6 s. Para conferir, procure quadros acima de 45 ms depois da marca `madrugada-pronta` (as marcas `madrugada-pronta`, `cenario-pronto` e `carro-pronto` estão em `performance`).
- **Shaders no loading** (PR 17): compilam durante o download e são comuns aos dois carros. Contra a versão anterior, intercalado, RTX 3050 sem cache: carro completo 7,2 → 5,0 s (rede local) e 11,6 → 9,2 s (4G simulado); shaders compilados na troca de carro, 10 → 0. O custo por quadro não mudou.
- **Oclusão assada ligada** (`render/vertexOcclusion`; `?ao=0` compara): o `_AO` dos modelos era gerado e nenhum shader o lia.
- **Correções pedidas:** pneu com o relevo original; fim da oclusão de contato por caixas (o usuário não quer sombra artificial sob o carro); marcas de pneu que sumiam conforme a câmera (piso em quadrados de 50 m).
- **Faíscas no freio** (`vehicle/brakeScrape` → `render/BrakeSparks`): só com o freio já abaixo de 90% da força (560 °C nos carros de fábrica), e mais densas quanto pior ele fica. Para ver: freadas fortes em seguida. Ajuste: `SPARK_RATE` e `SPARK_REACH` (`VehicleView`). O som gerado de metal soou artificial e o usuário preferiu ficar sem som.
- **Discos de freio** com a cor da temperatura real (`render/BrakeGlow`, tabela `GLOW`): uma freada só não os acende; os modelos não têm pinças.
- **Aberto:** a página caiu uma vez em dezenas de aberturas automatizadas, com a máquina carregada, e não se repetiu; causa desconhecida.

## Bloco de 2026-12-29: desempenho, gráficos e áudio

Integrado por PR (1 a 7), uma branch por escopo. Detalhes em ARCHITECTURE §3.5 e §3.6.1.

- **Assets compilados:** originais em `assets-src/`, versões do jogo em `public/`, ferramentas em `tools/assets/`. Download inicial de 51 para 15 MB.
- **Desempenho (RTX 3050, 1080p, quadro mediano):** câmera externa 13,2 → 3,1 ms; cockpit 8,5 → 2,7; capô 9,3 → 2,2; G63 14,6 → 3,2. Primeira troca para o G63: maior quadro de 2761 para 59 ms (`render/ModelWarmup`). Resolução adaptativa (`?adaptive=0` desliga).
- **Gráficos:** asfalto fotografado (Poly Haven, CC0) com pista pintada; volante, ponteiros e luzes vivos; marcas de pneu e fumaça.
- **Áudio:** motor síncrono ao virabrequim em AudioWorklet, com o mesmo banco; pneus, vento e rolamento sintéticos em barramento próprio; batidas e raspagens por gravações reais e modernas em camadas (as antigas, de cinema, só iam até 8 kHz e soaram abafadas para o usuário; níveis em `LEVEL`, `BodyContactSampler`, e nas faixas de `bodyContact`). O usuário aprovou as batidas; achou o arranhado grave e alto, e ele foi aliviado (`highpass` no JSON do banco, `LEVEL.scrape`). O resto ele ainda não comentou: níveis em `EVENT_MIX` (`EngineSynth`), `LEVEL` (`SurfaceSynth`), `SURFACE_BUS_GAIN` e `CABIN` (`VehicleAudio`).
- **Regras novas do usuário:** uma branch, PR e merge por escopo; nenhuma atribuição ao Claude em commit, PR ou texto; preferir material fotografado ou gravado a gerado, que só entra se ficar bom.
- **iPhone 16 Pro Max (relato do usuário, antes das mudanças para celular):** 24 a 45 quadros. Confirmar no aparelho, com a página Desempenho e o campo "Atraso do som".
- **Não verificado:** GPU integrada, celular, Firefox e Safari; luz de ré em captura; ponteiros do G63 em movimento.
- **Aberto:** gravações reais de pneu (OpenGameArt e Kenney pedem login no proxy da rede do usuário); abertura ainda com quadros longos antes de o carro aparecer; remoção de assets sem uso (`textures/realisticSkybox/golden_gate_hills_4k.hdr`, `cartoonSkybox/`, `cartoonSKY.jpg`, `logo.png`, `assets/models/wheel2/`) e de `components/Material.ts` (P3-5), que depende do usuário.

## Estado (2026-11-04)

- `master` = `origin/master`. P0 completo, P1 completo (P1-1…P1-8, lint/format no CI); P2-1, P2-5, P2-7, P2-8 (protótipo) e P2-9 concluídos.
- Mundo em SI (ADR-0002): BMW 1.550 kg, G63 2.500 kg, plano de 2 km. 263 testes (cenários, eventos de contato, impactos, camadas e eventos do motor, mapeamento de áudio, trem de força acoplado, diferenciais, freio-motor, suspensão, pneu e roda, skidpad, freio de mão, independência de FPS/passo, interpolação, plausibilidade, ciclo de vida).
- Usuário pediu autonomia total: seguir o ROADMAP em ordem, commits `tipo(escopo): ...` (máx. 3 linhas, sem coautoria), pouco chat, poucos comentários; integrar após build e testes verdes (desde 2026-12-29, por PR).
- Usuário proibiu multiagentes (2026-11-04): sem subagentes nem worktrees.

## Em andamento

- P2-5 câmeras concluído (perseguição rígida, fica para fora da curva pela guinada; analógico direito). Sensação ainda em ajuste com o usuário: `turnLeadTime`/`maxTurnLead`/`headingTimeConstant` em `camera/ChaseCamera`.
- P2-4 parcial (ADR-0006): pós WebGL2 com MSAA 4× + bloom só no sol; céu HDR mantido (céu procedural rejeitado pelo usuário).
- P2-6 parcial (ADR-0004): HUD de corrida em React (`src/ui/`); menus de pausa em `src/ui/menu/`; falta uma tela de seleção de veículo.
- Zoom pela roda em todas as câmeras, clique da roda reseta a câmera ativa, órbita sem auto-centro (feito).

- P2-8 concluído como protótipo procedural (`src/audio/`, tecla M); usuário reprovou o timbre (agudo, artificial, derrapagem irreconhecível, impacto inaudível). Refatoração nos padrões da indústria registrada como P2-11; ADR-0007 aceito com a opção A (motor próprio por amostras); falta a origem das gravações.
- P2-1 concluído: etapa 4 (trem de força acoplado: motor com rotação própria, embreagem/conversor, diferenciais com bloqueio, freio-motor) integrada (409f384); ré chega a ~65 km/h no corte (rever relação de ré). P2-9 (debug físico interpolado) concluído; P2-10 (worker) planejado.

## Retomar: P2-11 — áudio veicular nos padrões da indústria

Ler antes: [ADR-0007](decisions/ADR-0007-audio-veicular.md), ROADMAP P2-11, ARCHITECTURE §3.6.1.

- **Feito (2026-11-04):** etapa 2 completa — telemetria com `engineLoad` (acelerador efetivo), `revLimiterActive` e `normalizedSlip` por roda; `PhysicsWorld` com eventos de força de contato (`ColliderConfig.contactForceThreshold`, `contactEventCount`/`getContactEvent`, buffer de 64 por update). Áudio lê carga e escorregamento da telemetria (não do input). Impactos por `audio/ContactImpactDetector` (chassi com limiar 1 kN): verificado no navegador, uma batida por contato a 57 e 160 km/h. **[Investigar]** resolvido: caixas de 5 kg davam < 1 g; o impacto nunca disparava.
- **Feito (2026-11-04, noite):** motor por amostras com gravação livre do M4 F82 em `C:\Users\leopa\Downloads\sounds` (11 mp3 curtos nomeados pelo usuário). Rotação pela 1,5ª ordem (rpm = Hz × 40; `idle_to_7500` termina em 188 Hz); a versão anterior usava a 3ª e tocava 2× agudo. Banco `bmw_s55` versionado (24 laços: lenta 1090 de `idle.mp3`, sem descer de tom abaixo dela; com carga 1300–7500, sem carga 1700–2900 e 4100–5800; eventos partida, trocas 1–2/3–4, reduções com blip, corte, estalos). No navegador: partida ao carregar, troca, corte e redução disparam; tom segue a rpm. Usuário ouviu: pediu cortar o motor antes da ação nas trocas/reduções (sensação de dois motores) e lenta nova; feito (eventos começam na ação, laços a 10% durante eles). Depois: troca para cima só com a troca gravada e laços mudos; redução sem som acelerando; câmbio escolhe as marchas à frente pela velocidade para a frente (de ré a 65 km/h, acelerar fica na 1ª até andar para a frente). Trocas com os cortes do usuário (`*_gear_change.mp3` inteiros). Motor procedural removido a pedido: só o banco (mudo até carregar); `VehicleSoundConfig` tem só `engineBank`.
- **Regerar o banco:** venv com `numpy scipy imageio-ffmpeg` e `python tools/audio/build_engine_bank.py tools/audio/bmw_s55.json <pasta das gravações> public/audio/engines`. Trechos, curvas-guia de rpm, alvos e eventos em `tools/audio/bmw_s55.json`.
- **Bloqueios do usuário:** gravação do M177 (G63 usa a do S55), sem carga entre 2900 e 4100 rpm (hoje crossfade com ±19% de tom), amostras de pneus/impactos CC0 (baixar com conta do Freesound). Ajustes de escuta: `EVENT_MIX` (abafamento e retorno por evento), `LOAD_TIME`, `POPS_CHANCE`, limites de velocidade dos eventos.
- **Sem bloqueio, próximos:** som do corte de giro (o BMW fica ~1,5 s no corte em 1ª; hoje só a camada de 7500 com carga parcial); `PannerNode` com ouvinte na câmera. Raspagem contínua pelos eventos (velocidade tangencial no ponto via `getVelocityAtPoint`). Batente de suspensão pela telemetria (pouso de salto).
- **Reaproveitar:** `vehicleSound.ts` e `ContactImpactDetector.ts` (puros, testes em `test/audio/`), partida do `AudioContext` no primeiro gesto, tecla M, suspensão com a aba oculta.
- **Verificação no navegador com o painel oculto:** o rAF para e `document.hidden` suspende o áudio. Servir uma cópia temporária do `index.html` (ex.: `audio-check.html` na raiz, apagar depois) com script inline antes do `main.ts` trocando `requestAnimationFrame` por `setTimeout`, forçando `document.hidden = false` e envolvendo `AudioContext`/`createBufferSource` para contar vozes; teclas sintéticas em `document`. Para posicionar caixas, expor o `Game` em `window` temporariamente (não commitar). Há um volante G29 conectado no navegador do usuário.

## Próximos itens (ordem)

1. P2-2 (controle de tração e ESC): o BMW roda com acelerador pleno em curva e patina a traseira na arrancada; o G63 patina as quatro.
2. P2-3 mundo (heightfield, superfícies; ligar ao áudio dos pneus), P2-4 renderização (reflexos, CSM), P2-6 menus.
3. Pendências menores: `Game.dispose()` chamando `environment/lightingManager/physicsManager/renderer.dispose`; placeholder do chassi ainda registrado no `PhysicsWorld`; `clearCache()` nunca chamado.

## Pendências conhecidas

- `Game` (main.ts) não chama `Environment.dispose`/`LightingManager.dispose` nem tem `dispose` próprio; o placeholder do chassi continua registrado no `PhysicsWorld` após o modelo carregar.
- Medir `renderer.info` com a janela oculta: o rAF para; servir uma cópia temporária do `index.html` que troca `requestAnimationFrame` por `setTimeout` e captura o renderer em `Scene.prototype.onBeforeRender`.


- G63 0–100 em 4,27 s e BMW 4,40 s, sem controle de tração; μx do G63 em 1,0 por decisão do usuário (faixa do teste 4,0–6 s).
- Sem controle de tração: BMW roda com acelerador pleno em curva fechada e patina na 2ª (P2-2).
- Pneu sem estado de deformação: parado em rampa deve deslizar ~g·sinθ·dt por passo, mesmo freado (não medido, sem cenário de rampa).
- Ponto morto existe no estado, mas o jogador não o seleciona.
- Sem massa não suspensa; reação da suspensão e do pneu não vai ao corpo atingido.
- Intensidade das luzes não revista para AgX.
- Pasta `.claude/worktrees/` pode sobrar no disco (ignorada pelo Git).
- Caixas do cenário com 5 kg num cubo de 3 m (mais leves que o ar); rever no P2-3.
- BMW fica ~2 s no corte de giro em 1ª na arrancada com as traseiras patinando (escorregamento normalizado ~50): P2-2.
- Lint: 4 avisos de `no-explicit-any` em `src/` (`GameComponent.update`, `PerformanceManager.update`, `traverse` em `VehicleManager`); promover a erro quando corrigidos.

## Fatos técnicos que não estão óbvios no código

- `RigidBody.linvel()` do chassi apoiado no controlador Rapier ≈ g·dt em repouso; medir movimento por deslocamento.
- Freios em N·m por roda (`configs.brakeTorque.front/rear`, `handbrakeTorque`, `rollingResistanceTorque`); o freio de mão substitui o traseiro.
- Controle do veículo roda no pré-passo (`Player.updateControl` → `VehicleControl.step` → `VehiclePhysics.applyCommands`); `Player.update` só chama `VehicleView.update`. Meshes ficam até 1 passo atrás (interpolação); `PhysicsWorld.resetInterpolation` após teleporte.
- Física: só `src/physics/` importa a Rapier; código novo usa `PhysicsWorld` (`physics/PhysicsWorld.ts`) e só `main.ts`/testes criam `RapierPhysicsWorld`. Leituras de `PhysicsBody` escrevem em `out`.
- Passo de 1/120 s avaliado e não adotado: curva do G63 −3% de velocidade/+3,5% de guinada, resto < 1% (ARCHITECTURE §3.1).
- `linearDamping` do chassi afeta muito a aceleração (0,2 → −35%).
- Suspensão própria (`vehicle/Suspension`) em N/m e N·s/m; pneu e roda próprios (`vehicle/Tire`, `vehicle/WheelDynamics`); não há mais controlador Rapier.
- As forças das quatro rodas são calculadas no mesmo estado do chassi e aplicadas depois (aplicar uma a uma criava assimetria e o carro desviava em reta).
- A massa do contato no pneu inclui a rolagem/arfagem do chassi (1/(1/m + h²/I)); com só a massa pela carga, o pneu lateral passava do ponto parado.
- Rotação do motor é estado do `Driveline` (física); `VehicleState.engineRpm` é cópia lida pelo controle no início do passo (`VehicleControl.step(..., engineRpm)`).
- Trem de força: rodas motrizes linearizadas (dω/dT da `WheelDynamics`), diferenciais em forma fechada, motor + embreagem por falsa posição, até 4 iterações de Newton; sem subpassos. Na troca, embreagem e conversor reacoplam ao longo de `shiftTime` e o acelerador é proporcional ao erro de rotação (liga-desliga oscilava).
- Conversor do G63 desacopla parado sem acelerador (sem *creep*); a embreagem do BMW fecha pela rotação do motor na arrancada.
- Ao escrever o estado do chassi, as rodas são sincronizadas com a velocidade do chassi no ponto de fixação e o motor com a rotação da marcha do último comando (`restoreChassisState`); o ponto de partida das iterações do trem de força é zerado.
- Rolagem em teste: medir pelo +Z local contra o plano horizontal (`2(qw·qx − qy·qz)`); a fórmula antiga variava com o rumo.
- A Rapier integra em 4 subpassos: `linvel()` ao fim do passo difere da velocidade média em g·dt·3/8; por isso a suspensão mede a velocidade de compressão pela variação de comprimento (e pela velocidade do corpo só no passo seguinte a uma escrita de estado).
- Consultas de raio veem os colisores do fim do último passo (o broad phase só atualiza no `step`).
- Testes que precisam de outra `VehicleDefinition` usam `test/support/vehicleRig.ts` (sem `Player`); teleporte nesses testes por `VehiclePhysics.restoreChassisState`, não `setPosition`, para invalidar o comprimento anterior da suspensão.
- `rapierSim` expõe `player` e `physicsWorld` para testes que precisam de telemetria ou pré-passo próprio; terceiro argumento = meia-largura do chão (velocidade máxima precisa de 8 km). `sim.analog.throttle/steer` dão acelerador e volante analógicos (skidpad, curva em regime).
- Testes: harness em `test/support/` (`rapierSim.ts`, `scenarios.ts`, `baseline.ts`); `UPDATE_BASELINE=1 npm test` regrava `test/baselines/rapier.json`.
