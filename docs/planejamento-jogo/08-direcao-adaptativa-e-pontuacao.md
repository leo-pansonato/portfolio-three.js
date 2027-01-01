# 08 — Direção adaptativa e pontuação

## Objetivo

Deixar o jogador passear ou competir só com o pé direito, com pontos justos em qualquer carro e piso.

- **Resultado observável:** quem passeia vê quase nada na tela; quem acelera de verdade vê a corrida nascer, crescer e acabar com clareza.
- **Dependências:** [03](03-conducao-e-camera.md), [05](05-estrada-terreno-e-colisoes.md), [07](07-biomas-e-jornadas.md#superfícies).
- **Decisões aplicáveis:** [D11](decisoes.md#d11), [D12](decisoes.md#d12), [D20](decisoes.md#d20).

## Corrida na rodovia (implementada)

Em 2026-12-31 o usuário pediu o modelo do No Hesi. Estas regras valem no jogo; as seções seguintes ficam como referência para o recorde oficial. Fonte única dos números: `src/game/scoring/rules.ts`. O No Hesi não publica os dele: estes são nossos.

`pontos = metros inéditos × combo × velocidade × bônus`, em passo fixo (`ScoreRun`), sem depender do FPS.

| Regra | Valor |
| --- | --- |
| Começo | Sozinha, ao passar de 120 km/h dentro das faixas |
| Velocidade | 1 a 120 km/h, 10 a partir de 300 km/h; abaixo de 120, nada |
| Passagem | Pelo menos 20 km/h mais rápido que o outro carro |
| Limpa (até 2,6 m) | combo +0,1 e 100 pontos × multiplicador |
| Perto (até 1,25 m) | +0,25 e 250 |
| Raspando (até 0,55 m) | +0,5 e 500 |
| Entre dois carros | +1 e 1.000 |
| Combo | De 1 a 10; dura 6 s depois de cada passagem e então cai 2 por segundo |
| Acostamento | 3 s fora das faixas param a pontuação, que volta depois do mesmo tempo dentro |
| Batida leve | Combo pela metade; quatro custam uma vida |
| Batida forte (perda de 4 m/s) | Uma vida e o combo |
| Fim | Sem vidas (3), 8 s abaixo de 120 km/h, fim do tempo, troca de carro ou de pista. Os pontos ficam |
| Tecla R | Zera o combo, a corrida segue |
| Bônus | Câmera interna × 1,2; câmbio manual × 1,1 |
| Modos | Livre, 3 minutos e 10 minutos, cada um com as três melhores corridas de cada [classe](10-progressao-e-economia.md#classes) |

Piloto simulado, 10 minutos: ritmo médio a 180 km/h fez 1,2 a 1,8 milhão; ousado a 230 km/h, 1,4 a 6,7 milhões.

## Situação

- **Já existe:** HUD em React com conta-giros, evento de batida com impulso (`ContactForceEvent`), telemetria de escorregamento por roda.
- **Reaproveita:** todos.
- **Muda:** entram ritmo, multiplicador e uma camada de interface que aparece e some.
- **Fica fora:** recorde oficial ([11](11-recordes-locais-e-fantasmas.md)) e ultrapassagens.

## Velocidade de referência

Para cada ponto da via e cada classe, calculada uma vez por trecho.

1. **Reta:** `v_reta = V_classe × (0,4 + 0,6 × aderência)`.
2. **Curva:** `v_curva = √( g × R × (m + e) / (1 − m × e) )`, com `m = 0,85 × μ_classe × aderência`, `R` o raio e `e` a superelevação.
3. **Menor das duas,** ponto a ponto.
4. **Suavização:** percorrer de trás para a frente limitando a frenagem, e de frente para trás limitando a aceleração. Assim a referência já baixa antes da curva, e frear para ela não prejudica ninguém.

A aderência é a média no centro da faixa, vinda de [07](07-biomas-e-jornadas.md#superfícies).

| Classe | V_classe | μ_classe | Aceleração usada | Frenagem usada |
| --- | --- | --- | --- | --- |
| D a B | 200 km/h | 1,00 | 3 m/s² | 7 m/s² × aderência |
| A e S1 | 240 km/h | 1,15 | 4 m/s² | 8 m/s² × aderência |
| S2 e R | 280 km/h | 1,35 | 5 m/s² | 10 m/s² × aderência |

O que define a classe de um carro está em [10](10-progressao-e-economia.md#classes).

## Fórmula

A cada passo, com `Δs` metros de **avanço inédito**:

`pontos += Δs × I(u) × M × P`

| Parcela | Definição |
| --- | --- |
| Ritmo `u` | velocidade ÷ velocidade de referência |
| Intensidade `I(u)` | `10 × x²`, com `x = (u − 0,6) ÷ 0,4`, limitado entre 0 e 1,5 |
| Multiplicador `M` | de 1 a 5 |
| Precisão `P` | de 1 a 1,25, só onde a curva limita a referência |

- **Não depende do FPS:** usa distância e passo fixo.
- **Começa a pontuar em u = 0,6:** 120 km/h numa reta de asfalto na classe B; cerca de 60 km/h numa curva de serra.
- **Teto em u = 1,2:** passar muito da referência deixa de render, para que potência pura não resolva.

| u | 0,6 | 0,7 | 0,8 | 0,9 | 1,0 | 1,1 | ≥ 1,2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pontos por metro, com M = 1 | 0 | 0,6 | 2,5 | 5,6 | 10 | 15,6 | 22,5 |

### Multiplicador

- Sobe 0,1 a cada 250 m inéditos limpos com `u ≥ 0,8`. Chega a 5 depois de 10 km.
- Fica parado entre 0,6 e 0,8.
- Abaixo de 0,6 por mais de 5 s, cai 0,25 por segundo.

### Precisão

`P = 1 + 0,25 × (1 − excesso)`. O `excesso` é quanto o escorregamento médio das rodas (`normalizedSlip`) passa de 1, limitado entre 0 e 1. Curva no limite da aderência ganha 25%; curva deslizando não perde, apenas não ganha.

### Erros

| Situação | Efeito |
| --- | --- |
| 1 ou 2 rodas fora da via por mais de 1 s | Intensidade pela metade; `M` parado |
| 3 ou 4 rodas fora por mais de 2 s | Sem pontos; `M` cai 0,5 por segundo |
| 3 ou 4 rodas fora por mais de 5 s | Corrida encerrada; os pontos ficam |
| Toque: variação de velocidade abaixo de 1 m/s | Nada |
| Batida leve: 1 a 4 m/s | `M` cai pela metade, mínimo 1; 2 s sem nova punição |
| Batida grave: acima de 4 m/s | Corrida encerrada; os pontos ficam |
| Voltar à pista (R) | Corrida encerrada; os pontos ficam |
| Botão de impulso | Não pontua enquanto estiver ativo |

- A variação de velocidade é o impulso do contato dividido pela massa do carro.
- Os pontos já feitos nunca são tirados. O castigo é perder o embalo, que demora a voltar.

### Avanço inédito

- Por viagem, cada metro de cada trecho conta **uma vez por sentido**. Voltar pela mesma estrada vale; ir e vir num pedaço, não.
- Conta o avanço de `s` do ponto mais distante já alcançado. Ré, círculos e retornos não somam.
- **Atalho:** o avanço só vale se o carro estiver a menos de 1,5 largura de via do eixo. Um salto de `s` sem percorrer o meio encerra a corrida.
- Uma viagem nova começa ao sair de um bairro.

### Exemplos

Classe Rua, com os valores acima.

| Situação | Conta | Pontos |
| --- | --- | --- |
| **Reta:** 1 km a 200 km/h, M = 2 | u = 1,0 → 10 × 1.000 × 2 | 20.000 |
| **Reta mais rápida:** 1 km a 220 km/h, M = 2 | u = 1,1 → 15,6 × 1.000 × 2 | 31.250 |
| **Curva:** 250 m, raio 150 m, inclinada 6%, a 128 km/h, M = 2, limpa | referência 135 km/h; u = 0,95 → 7,5 × 250 × 2 × 1,25 | 4.691 |
| **Areia compacta:** 1 km a 140 km/h, M = 2 | referência 152 km/h; u = 0,92 → 6,4 × 1.000 × 2 | 12.884 |
| **6 km limpos,** ritmo 0,95, M a partir de 1 | — | 98.766 |
| **Os mesmos 6 km,** batida leve no km 3 | M de 2,2 para 1,1 | 73.500 |
| **Os mesmos 6 km,** batida grave no km 3 | corrida encerrada | 35.602 |

**Potência compra tudo?** Dentro da classe, carros diferentes têm a mesma referência. Em curva e areia, ela depende de aderência; em reta, há teto. A prova T08.5 usa o mesmo piloto de teste em dois carros da classe, em três tipos de via. A meta é que o mais fraco fique a até 10% do mais forte na serra e a até 20% na rodovia.

## Interface adaptativa

**Em parte (2027-01-01):** passeio e corrida já trocam de painel (`src/ui/HudPresence.ts`). O conta-giros aparece acima de 90 km/h ou com mais de 70% do acelerador por meio segundo, some depois de 4 s sem nenhum dos dois e na corrida fica sempre inteiro (regra pedida pelo usuário). A preferência é Automático, Completo ou Oculto, na tecla H. O ritmo `u` e o nome do lugar dependem das rotas.

```mermaid
stateDiagram-v2
    [*] --> Passeio
    Passeio --> Aquecendo: u ≥ 0,85 por 3 s
    Aquecendo --> Ritmo: mais 3 s mantidos
    Aquecendo --> Passeio: u < 0,75 por 2 s
    Ritmo --> Encerrando: u < 0,6 por 10 s, corrida encerrada ou parado por 3 s
    Encerrando --> Ritmo: u ≥ 0,85 por 2 s
    Encerrando --> Passeio: depois de 5 s
```

- **Duração mínima** de Ritmo: 8 s, exceto se a corrida encerrar.
- **Frenagem legítima:** a referência já cai antes da curva. Além disso, com freio acionado e referência diminuindo à frente, o tempo de saída não corre.
- **Preferência manual,** no menu: Automática (padrão), Sempre calma, Sempre completa. Uma tecla alterna durante a viagem.

| Estado | Na tela |
| --- | --- |
| **Passeio** | Velocidade discreta. Conta-giros some depois de 4 s sem aceleração forte. Nome do lugar e próxima placa aparecem e somem |
| **Aquecendo** | Conta-giros completo volta; uma linha fina cresce em volta dele |
| **Ritmo** | Pontos, multiplicador e arco de ritmo. Perda de `M` pisca uma vez, sem texto longo |
| **Encerrando** | Total da corrida, melhor da viagem e créditos, recolhendo-se sozinho |

- O estilo é o do HUD atual: fino, suave e sem fundo.
- O som acompanha: ambiente à frente no Passeio; em Ritmo, uma camada leve de tensão, com volume próprio.
- Nada pede confirmação enquanto se dirige.

## Pontuação livre e recorde

| | Corrida | Tentativa |
| --- | --- | --- |
| Onde | Qualquer viagem | Percurso fixo |
| Início | Sozinha | Largada parada |
| Vale para | Créditos e melhor pessoal | Recorde |
| Condições | Quaisquer | [Fixas](11-recordes-locais-e-fantasmas.md#condições-de-uma-tentativa) |
| Fórmula | A desta página | A desta página |

## O que fica para depois

O trânsito e as passagens próximas já entraram, na [corrida na rodovia](#corrida-na-rodovia-implementada).

## Primeiro protótipo jogável

Fecha o marco M2.

- **Conteúdo:** pista de prova aprovada, uma jornada no campo sem fim, os dois carros, pontuação e HUD adaptativo, melhor corrida salva no navegador.
- **Sem:** garagem nova, créditos, bairro, outros biomas.
- **Teste:** 8 pessoas, 15 minutos, sem instrução além das teclas.

| Pergunta | Passa se |
| --- | --- |
| Passear agrada? | 5 de 8 dirigem 5 min seguidos em Passeio, ou dizem que dirigiriam |
| Competir vicia? | 5 de 8 começam uma nova corrida por conta própria depois de perder uma |
| A troca é clara? | 6 de 8 explicam sozinhas por que a interface mudou |
| A regra é justa? | Nenhuma reclamação repetida de punição sem motivo |

**Se não for divertido, cortar nesta ordem:** precisão, preferência manual, bifurcações e variedade de vias. **Não cortar:** condução, continuidade da estrada, quadros por segundo e som. Se depois disso duas rodadas ainda falharem, revisar a proposta antes de construir garagem e economia.

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T08.1 | Velocidade de referência por trecho e classe | T05.2, T07.1 | M | `src/game/scoring/` (novo) |
| T08.2 | Pontos, multiplicador, erros e avanço inédito, com os exemplos como testes | T08.1, T04.3 | M | `src/game/scoring/` (novo) |
| T08.3 | Estados da interface, com tempo e histerese testados | T08.2 | P | `src/game/` (novo) |
| T08.4 | HUD de passeio e de ritmo | T08.3 | M | `src/ui/` |
| T08.5 | **Prova:** comparar carros da mesma classe com o piloto de teste | T08.2, T06.6 | P | `test/` |
| T08.6 | Montar e avaliar o protótipo com pessoas | T08.4, T03.8, T04.4, T05.8, T06.6, T06.7 | M | `docs/` |

## Riscos

| Risco | Resposta |
| --- | --- |
| Andar muito rápido vira a única forma boa de jogar | Passeio rende créditos próprios ([10](10-progressao-e-economia.md#ganhos)) |
| Interface liga e desliga | Histerese, duração mínima e opção manual |
| Referência errada numa curva estraga a justiça | Mostrar a referência no modo de desenvolvimento; teste por amostragem de curvas |

## Critérios de aceite

- Os sete exemplos passam como testes, com erro de até 1%.
- A mesma corrida a 30, 60 e 144 FPS dá exatamente os mesmos pontos.
- Dez minutos em círculos rendem zero depois da primeira volta.
- O protótipo passa nas quatro perguntas.

**Libera a etapa 09** só com o protótipo aprovado.

## O que a próxima etapa pode assumir

- A [fórmula](#fórmula) e as classes de referência estão definidas.
- Uma viagem produz avanço, corridas e melhor resultado.
