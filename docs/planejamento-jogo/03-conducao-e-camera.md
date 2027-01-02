# 03 — Condução e câmera

## Objetivo

Provar que dirigir é bom em relevo e em pisos diferentes, antes de existir estrada infinita.

- **Resultado observável:** uma pista curta em que se sobe, desce, curva inclinado e cai na areia, com os dois carros, sem tranco e com vontade de repetir.
- **Dependências:** [02](02-fundamentos-da-simulacao.md).
- **Decisões aplicáveis:** [D01](decisoes.md#d01), [D04](decisoes.md#d04), [D20](decisoes.md#d20).

## Situação

- **Já existe:** aceleração, frenagem, câmbio, ABS, tração, estabilidade, calor do pneu, fumaça, marcas, som por gravação, três câmeras e HUD.
- **Reaproveita:** tudo.
- **Muda:** origem do piso, resistência por superfície, pneu parado em rampa, câmera em relevo.
- **Fica fora:** dano, combustível, desgaste de pneu, câmbio manual obrigatório e clima.

## Comparação das abordagens

| Abordagem | A favor | Contra | Veredito |
| --- | --- | --- | --- |
| **Dinâmica atual, com forças próprias por roda** | Calibrada por testes reais, repetível, 0,04 ms por passo, já tem ABS e estabilidade | Nenhuma que bloqueie; falta a sessão com pessoas (T03.8) | **Manter** |
| Controlador de veículo do Rapier | Pronto, pouco código | O projeto já saiu dele (ADR-0003); perde pneu, diferencial e eletrônica | Não |
| Carro com quatro corpos e juntas | Massa das rodas e contatos completos | Mais caro, mais instável, difícil de calibrar | Não |

**Nível de realismo:** simulação acessível. Números de fábrica com eletrônica ligada no começo, erros recuperáveis e nenhum conhecimento prévio exigido. Quem quer mais desliga as ajudas, que já são separadas por carro.

## Consulta do piso

Contrato único entre o mundo e o carro. A etapa [05](05-estrada-terreno-e-colisoes.md) entrega a versão da estrada; a [02](02-fundamentos-da-simulacao.md#tarefas) entrega a versão plana.

```ts
/** src/world/SurfaceProbe.ts — posições locais da bolha (m). Cada material é um conjunto de números, que se misturam entre dois pisos */
interface SurfaceSample {
	height: number;          // altura do piso (m)
	normal: Vec3Like;        // unitária
	grip: number;            // multiplica a carga efetiva do pneu (1 = asfalto seco)
	rollingCoefficient: number; // resistência adicional ao rolamento (adimensional)
	roughness: number;       // aspereza, para tremor e som (0–1)
	looseness: number;       // quanto é solto: sulco e poeira no lugar de borracha e fumaça (0–1)
}
interface SurfaceProbe {
	/** Piso mais alto que não passe de `maxY`; false se não houver. Escreve em `out`, sem alocar */
	sample(x: number, z: number, maxY: number, out: SurfaceSample): boolean;
	/** Sentido da via, unitário; false se o ponto não está nela, a pelo menos `margin` m da borda */
	roadDirection?(x: number, z: number, margin: number, out: { x: number; z: number }): boolean;
}
```

Por roda e por passo:

1. Partir do ponto de fixação da suspensão e pedir o piso abaixo dele. `maxY` é a altura desse ponto mais 0,3 m, para não escolher a ponte que passa por cima.
2. Cruzar a linha da suspensão com o plano do piso naquele ponto e repetir uma vez no ponto encontrado. O número de repetições é fixo, para manter a repetibilidade.
3. Usar a distância e a normal como hoje se usa o resultado do raio.
4. Multiplicar `grip` pelo fator do eixo já existente em `WheelStepInput.grip`.
5. Somar `rollingCoefficient × carga × raio` ao torque de resistência da roda.

**Metade do carro na areia** resolve-se por roda: as duas da areia freiam e seguram menos, e o carro puxa para o asfalto na frenagem. O ABS compensa ([medição](#aderência-por-piso)).

Entre dois pisos, `grip` e resistência são misturados pelos pesos de [07](07-biomas-e-jornadas.md#superfícies). Os valores de cada superfície moram lá.

### Aderência por piso

**Implementada (T03.4), 2026-12-30.** Valores em `src/data/surfaces.ts`, guardados por ponto da grade da via. Simulado com as ajudas ligadas e o volante solto, do lançamento até quase parar:

| Freada | M4 | G63 |
| --- | --- | --- |
| Asfalto, de 100 km/h | 37,9 m, como antes | 42,6 m, como antes |
| Areia compacta, de 80 km/h | 38,6 m | 40,1 m |
| Só o lado direito na areia, de 80 km/h | 35,8 m, desvio de 3,4° | 37,7 m, desvio de 3,0° |
| O mesmo, sem o equilíbrio entre os lados | 29,7 m, desvio de 13,9° | 34,0 m, desvio de 26,6° |
| Só o lado direito na areia, de 130 km/h | 77,1 m, desvio de 3,0° | 85,3 m, desvio de 3,6° |

- **O ABS precisou mudar.** Com a aderência por roda, o carro girava além do limite de 10°. Agora a roda do lado para o qual o carro gira é aliviada até ele voltar a ficar reto, a ideia da limitação de guinada dos carros reais. A freada em curva no asfalto não mudou.
- **A eletrônica conhece a resistência do piso.** Sem isso o controle de tração cortava o motor e a M4 não saía da areia.
- **Limite conhecido:** entrar freando a 180 km/h com um lado na areia ainda desvia o G63 cerca de 16° se ninguém corrigir no volante.

### Prova do contato

T03.2, 2026-12-30: função do piso contra raio na malha, no mesmo carro, trajeto e velocidade. Tranco é a variação brusca da força de cada roda entre passos vizinhos, sobre a carga estática (percentil 99).

| Trecho | Carro | Função | Malha da mesma grade | Malha 4 vezes mais fina |
| --- | --- | --- | --- | --- |
| Morro a 90 km/h | M4 | 3,0% | 14,8% | 3,2% |
| Morro a 90 km/h | G63 | 4,5% | 15,5% | 4,7% |
| Crista curta a 72 km/h | M4 | 3,7% | 17,3% | 4,3% |
| Crista curta a 72 km/h | G63 | 6,1% | 19,4% | 6,8% |
| Volta a 54 km/h | M4 | 5,5% | 8,6% | 8,6% |

- **Veredito:** a função é tão lisa quanto a malha quatro vezes mais fina, que tem 102 mil triângulos nesta volta. [D04](decisoes.md#d04) aprovada.
- **Custo do passo:** igual entre os três até 108 km/h (0,10 ms).
- **Atenção para T05.5 e T06.3:** a 250 km/h o passo sobe para 0,65 ms com a malha do chassi, e 1,35 ms com a fina: a detecção contínua de colisão do chassi visita mais triângulos. Colisores por trecho e sem detalhe extra.

## Pneu parado e baixa velocidade

**Implementado (T03.3), 2026-12-30.** O pneu calcula força a partir do escorregamento, então um carro parado numa rampa de 20% descia de 5 a 10 cm por segundo. Agora, abaixo de 0,25 m/s, cada pneu guarda a deformação que já sofreu, como uma mola presa ao chão, limitada pelo pico de aderência.

- **Medido:** com o freio de mão, 0,00 cm em 10 s na rampa de 20%, subindo, descendo e atravessado, nos dois carros. Numa ladeira de 90% o carro continua descendo.
- **Deslocamento, não velocidade:** a gravidade age em subpassos do motor de física, e o carro andava 1,2 cm/s terminando cada passo parado. A deformação conta o que ele andou de fato.
- **Efeito colateral:** ao parar, o pneu devolve até 1,2 cm/s por um instante. Referências de condução não mudaram.
- **Fora do escopo:** solto em D ou no pedal de freio (que parado engata a ré), o carro desce a rampa; assistente de partida em rampa fica para depois.

## Pista de prova

Volta fechada de cerca de 1,6 km, desenhada à mão com dados no mesmo formato da estrada gerada. Vira cenário fixo de teste.

**Implementada (T03.1).** Saiu do jogo a pedido do usuário; continua nos testes e na volta que mede a classe. Dados em `src/data/world/testTrack.ts`; forma e consulta em `src/world/road/`. Medido:

- Volta de 1.606 m. Os dois carros a completam no jogo e nos testes, com as quatro rodas no chão. A crista curta alivia a carga, mas nos ritmos testados não há salto.
- A 250 km/h numa rampa constante, a carga da roda oscila até 0,4% com alturas arredondadas em 0,1 mm (meta: menos de 5%). Com 1 mm, chega a 3,8%: por isso o arredondamento é de 0,1 mm.
- Desenho e piso das rodas diferem menos de 1 cm (teste).
- Passo da física do M4, na reta: mediana de 0,031 ms, igual ao piso plano (0,031 ms).
- Voltar à pista (T03.7, R): o carro volta parado ao último ponto da via em que andava para a frente com as quatro rodas no chão (`vehicle/SafePoint`), alinhado à via no sentido em que ia e apoiado na inclinação do piso. Onde não há via, é endireitado no lugar; fora do mundo, volta à largada.
- **Efeitos por piso (T03.6), 2026-12-30:** marcas e fumaça seguem altura e inclinação do piso. Em piso solto (`looseness`) toda roda deixa sulco e as de trás levantam poeira; o trabalho do pneu não aquece a borracha, então não há fumaça; o pneu não canta e o rolamento ganha o som dos grãos. No asfalto o som é idêntico ao anterior, amostra por amostra.


| Parte | Testa |
| --- | --- |
| Reta de 500 m | Arrancada, frenagem forte |
| Subida e descida de 12% | Força, freio-motor, parar e segurar |
| Crista suave e crista curta | Alívio de carga e pequeno salto |
| Curva de raio 60 m inclinada 6% | Superelevação |
| Sequência de raio 30 m | Transferência de peso |
| Asfalto gasto e zebra | Trepidação sem tranco |
| Areia só do lado direito, depois nos dois | Aderência por roda |

## Testes de condução

| Teste | Referência | Aceite |
| --- | --- | --- |
| 0–100 km/h em plano | M4 4,4 s; G63 4,2 s (observado hoje) | mudar no máximo 3% |
| 100–0 km/h com ABS em plano | M4 33,9 m; G63 36,1 m (observado hoje) | mudar no máximo 3% |
| Parado em rampa de 20%, freado, 10 s | — | desliza menos de 1 cm |
| Suspensão em crista a 100 km/h | — | volta ao repouso em até 2 oscilações |
| Emendas a 250 km/h em piso liso | — | variação de força vertical por roda abaixo de 5% |
| Curva em regime no plano | valores dos testes atuais | mudar no máximo 3% |
| Frenagem com lado direito na areia, 80 km/h, ajudas ligadas | — | para com desvio de rumo abaixo de 10° |
| Derrapagem de 15° a 100 km/h, estabilidade normal, volante solto | — | abaixo de 5° em até 2 s |
| Reta a 90% da velocidade máxima, ondulação de 1 cm | — | desvio lateral abaixo de 0,5 m em 10 s sem comando |

## Câmera e sensações

- **Externa:** a altura segue o piso sob a câmera, com folga mínima de 0,5 m, e o olhar antecipa subida e descida. A colisão da câmera, que hoje usa raio, passa a consultar também o piso.
- **Campo de visão:** cresce até 10° entre 80 e 250 km/h, com resposta lenta. O valor base continua por carro.
- **Velocidade percebida:** referências próximas à via (postes, faixas, vegetação baixa) valem mais que efeito na tela. Tremor leve só em piso áspero e alta velocidade.
- **Som:** camada de rolagem por superfície e transição pelo peso de cada roda. O motor não muda.
- **Controle:** vibração por superfície, ABS e perda de aderência, quando o navegador permitir.

| Opção de conforto | Padrão |
| --- | --- |
| Campo de visão dinâmico | ligado |
| Tremor da câmera, 0 a 100% | 40% |
| Horizonte estável na câmera interna | desligado |
| Vibração, 0 a 100% | 60% |
| Movimento reduzido do sistema | desliga campo de visão dinâmico e tremor |

Assistências, volumes e teclas já têm lugar no menu; as opções da câmera ficam na aba Jogo.

**Implementado (T03.5), 2026-12-30**, menos a vibração do controle, que ainda não tem tarefa e depende de um controle físico para testar. Medido no navegador:

- **Relevo:** na volta inteira a câmera externa ficou a pelo menos 1,5 m do piso, com o mesmo enquadramento na reta, na rampa e na crista. A inclinação acompanhada é a do piso entre a câmera e o carro; a mira sobe ou desce com a do trecho à frente, no arco que o carro descreve.
- **Campo de visão:** de 60° a 69° a 230 km/h.
- **Tremor:** só de rotação, pela aspereza do piso (`roughness`) e pela velocidade. Na areia a 130 km/h, 0,1° com a opção em 40% e 0,2° em 100%.
- **Horizonte estável:** numa curva a 70 km/h a imagem inclinava 2,3°; com a opção, 0°.

## Dirigir já é divertido?

Teste sem pontos, sem objetivo e sem explicação além das teclas.

- **Quem:** pelo menos 5 pessoas, das quais 2 que não costumam jogar corrida.
- **Quanto:** 10 minutos livres na pista de prova.
- **Observar:** se continuam depois do tempo, se repetem um trecho por vontade, quantas vezes pedem para voltar à pista, onde reclamam.
- **Perguntar:** de 1 a 5, "eu continuaria dirigindo" e "o carro fez o que eu pedi".
- **Passa** se as duas médias forem 4 ou mais e ninguém relatar enjoo na câmera externa.
- **Não passa:** ajustar direção e câmera antes de seguir. Pontuação não conserta condução ruim.

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T03.1 | Pista de prova como dados, com desenho simples | T02.1 | M | `src/world/` (novo), `src/components/Environment.ts` |
| T03.2 | **Prova:** comparar função do piso e raio contra malha (montada só no teste) em trancos, custo e fidelidade; fechar D04 | T03.1 | M | `test/physics/`, `src/world/` |
| T03.3 | Pneu parado em rampa | T03.1 | M | `src/vehicle/WheelDynamics.ts`, `src/vehicle/Tire.ts` |
| T03.4 | Aderência e resistência por superfície e por roda | T03.2 | M | `src/vehicle/VehiclePhysics.ts` |
| T03.5 | Câmeras em relevo e opções de conforto | T03.1 | M | `src/camera/ChaseCamera.ts`, `src/components/CameraController.ts`, `src/settings/settings.ts` |
| T03.6 | Marcas, fumaça e som por superfície em relevo | T03.4 | M | `src/render/TireMarks.ts`, `src/render/TireSmoke.ts`, `src/audio/SurfaceSynth.ts` |
| T03.7 | Voltar à pista: último ponto seguro, alinhado à via e parado | T03.1 | P | `src/components/Player.ts`, `src/vehicle/VehiclePhysics.ts` |
| T03.8 | Sessão de teste com pessoas e registro do resultado | T03.3 a T03.7 | P | `docs/` |

## Riscos

| Risco | Resposta |
| --- | --- |
| Função do piso e desenho não coincidem e o pneu afunda | Mesma grade para os dois; teste mede diferença máxima de 1 cm sob as rodas |
| Correção de baixa velocidade muda a arrancada | Testes de 0–100 dos dois carros fazem parte do aceite |
| Efeitos de câmera causam enjoo | Opções de conforto e respeito a movimento reduzido desde a primeira versão |

## Passagem

Libera a etapa 05 quando T03.2 fechar D04 e a tabela de testes estiver verde. Libera o primeiro protótipo quando T03.8 passar.

## O que a próxima etapa pode assumir

- O carro só conhece [`SurfaceProbe`](#consulta-do-piso).
- Uma via é boa para dirigir quando passa nos [testes de condução](#testes-de-condução).
- Existe um retorno à pista que recoloca o carro alinhado e parado.
