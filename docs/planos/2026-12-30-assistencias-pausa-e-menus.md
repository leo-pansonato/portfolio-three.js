# Plano: ABS, tração, estabilidade, pausa e menus

- **Status:** aprovado; concluído, entregas 1 a 6 feitas em 2026-12-30. Mudou no caminho: luzes dentro do conta-giros, no estilo do Forza Horizon 6, com luz própria para a tração e a do ABS piscando ao agir (pedido do usuário)
- **Itens do roteiro:** P2-2 (assistências) e P2-6 (interface)

## O que o jogador ganha

1. O carro de fábrica: a eletrônica segura a M4 na saída de curva, e dá para desligá-la por carro.
2. Luzes no conta-giros iguais às do carro real.
3. Esc pausa o jogo e abre os menus; tudo o que for escolhido continua valendo na próxima visita.

## Como os carros reais se comportam

| Situação | Luz | Fonte |
| --- | --- | --- |
| Estabilidade ou tração agindo | símbolo do carro derrapando **pisca** | manuais do BMW M3/M4 e do Classe G |
| Estabilidade desligada | mesmo símbolo com **OFF**, aceso fixo | manual do Classe G; FMVSS 126 |
| M4 em modo M Dynamic (MDM) | **MDM** e **DSC OFF** acesas; a do DSC pisca quando ele age | manual do M4 |
| ABS fora de ação | **ABS** amarelo aceso fixo | ISO 2575 |
| ABS agindo | não encontrei fonte que mostre a luz piscando; o motorista sente no pedal e ouve | a confirmar no manual |

- **M4 (F82):** um toque no botão entra em MDM; segurar cerca de 3 s desliga o DSC.
- **G63:** ESP ligado, SPORT ou desligado. No Classe G, com o ESP desligado ele ainda ajuda na freada. O modo SPORT foi visto no manual de outro AMG, não no do G63.
- **Tração não tem luz própria** nesses carros: usa a da estabilidade.
- **Nenhum dos dois tem botão para desligar o ABS.** No jogo haverá, e a luz se comporta como no carro real com o ABS fora de ação.

![Luzes do painel](luzes-do-painel.webp)

Os símbolos serão SVG próprios no traçado da ISO 2575 (ABS, estabilidade, estabilidade desligada, freio de mão).

## Assistências (física)

Um módulo em `src/vehicle/assists/`, sem THREE nem DOM, entre `VehicleControl` e `VehiclePhysics.applyCommands`, no passo fixo. Lê a telemetria e altera acelerador e freio **por roda** (hoje o freio é por eixo). São algumas dezenas de contas por passo, sem alocação.

| Sistema | Regra | Meta mensurável |
| --- | --- | --- |
| ABS | por roda: solta, segura e reaplica o freio em torno do pico de escorregamento, com a velocidade de um modulador hidráulico; desligado quase parado | freio passa a sobrar sobre o pneu; 100–0 em 34–36 m na M4 e 36–39 m no G63; nenhuma roda travada acima de 10 km/h; volante responde freando |
| Tração | reduz o acelerador e, se preciso, freia a roda que patina | 0–100 da M4 de 4,1 s ou menos, sem patinagem longa |
| Estabilidade | compara a guinada com a que o volante pede (modelo de bicicleta, limitada pela aderência); saindo de traseira freia a dianteira externa, de frente a traseira interna, e corta motor | acelerador todo em curva a 60 km/h: a M4 hoje gira 180° em 2 s; com o sistema, deriva abaixo de ~5° |

- **Níveis por carro** em `VehicleDefinition.assists`: M4 com DSC, MDM (deriva até ~10°, valor inicial) e desligado; G63 com ESP, SPORT e desligado.
- **ABS, tração e estabilidade desligam separadamente.** Desligar a estabilidade não desliga o ABS.
- **O limite do volante no teclado**, já no jogo, vira a opção “Ajuda no volante”.
- **Telemetria:** `absActive`, `tractionActive` e `stabilityActive`, que alimentam luzes, som do ABS e vibração do controle.

## Pausa e configurações

- **Pausa:** Esc, Start do controle ou perder o foco da janela. Para física, áudio e tempo; desenha um quadro e não redesenha até algo mudar, então o consumo da placa cai a quase zero. Volta sem salto.
- **Armazenamento:** um módulo `src/settings/`, com objeto tipado e versionado em `localStorage`, valores validados na leitura (o que estiver inválido volta ao padrão) e funcionamento normal se o navegador bloquear o acesso. O modo dev, que já usa `localStorage`, migra para ele.
- **Geral:** gráficos (qualidade, resolução automática), áudio (geral, motor, pneus e vento), câmera, unidades e teclas.
- **Por carro:** ABS, tração, estabilidade e ajuda no volante.

## Interface

Linguagem da referência enviada, com identidade própria:

![Menu de pausa, aba Carro](menu-carro.webp)

- **Botões e abas:** paralelogramos inclinados 12°, texto em itálico pesado e largo; laranja só no que está escolhido e na ação principal.
- **Painéis:** quase pretos, linhas finas em vez de caixas empilhadas; um painel lateral explica o efeito da escolha.
- **Controles:** interruptor, seletor com setas e marcadores, barra deslizante; tudo por teclado, mouse e controle, com foco visível.
- **Movimento:** o destaque laranja desliza entre abas em ~180 ms; respeita movimento reduzido.
- **Texto:** Archivo (licença OFL), servida pelo próprio jogo. O conta-giros mantém a Barlow Condensed e troca o rosa pelo laranja.
- **Fundo:** o próprio jogo congelado atrás do painel.
- As legendas de 6 px no canto saem; os comandos passam a ficar na aba Controles.

## Entregas

Uma branch e um PR por linha, cada um jogável sozinho:

1. **ABS**, com freio por roda.
2. **Tração e estabilidade**, com modos por carro e tecla provisória.
3. **Luzes do painel** no conta-giros.
4. **Configurações salvas e pausa.**
5. **Menus** Jogo, Carro, Gráficos, Áudio e Controles.
6. **Troca de carro pelo menu**, usando o amanhecer já pronto (`DawnTransition`).

As entregas 1 a 3 vêm antes porque mudam o que mais incomoda ao dirigir. A 4 não depende delas.

## Fora deste plano

Marchas manuais, controle de largada, temperatura do pneu mudando a aderência, piso molhado e danos.

## Riscos

- **ABS a 60 passos por segundo:** o ciclo real fica perto de 10 por segundo, então há cerca de 6 passos por ciclo. Se oscilar, o controle roda em subpassos só da roda, sem mudar o passo da física.
- **Estabilidade discreta demais ou intrusiva demais:** os limiares são ajustados pelos cenários de teste e depois dirigindo.
