# 10 — Progressão e economia

## Objetivo

Fazer cada sessão terminar com um próximo passo desejável, sem obrigar ninguém a competir ou repetir tarefas.

- **Resultado observável:** em meia hora o jogador melhorou o carro e sente a diferença; em uma hora, compra o segundo.
- **Dependências:** [03](03-conducao-e-camera.md), [08](08-direcao-adaptativa-e-pontuacao.md), [09](09-bairro-garagem-e-viagens.md).
- **Decisões aplicáveis:** [D13](decisoes.md#d13), [D14](decisoes.md#d14), [D15](decisoes.md#d15), [D22](decisoes.md#d22).

## Situação

- **Já existe:** `VehicleDefinition` imutável por carro, com motor, câmbio, pneu, suspensão, freio e aerodinâmica; eletrônica salva por carro.
- **Reaproveita:** a definição como base. Uma melhoria produz **outra** definição, calculada de base + peças, sem escrever no catálogo.
- **Muda:** entram créditos, peças, índice e progresso salvo.
- **Fica fora:** dinheiro real, caixas-surpresa, desgaste e tarefas diárias.

**Só faltam carros.** O jogo tem dois modelos. A lista de preços abaixo precisa de mais quatro, e cada um exige modelo licenciado, som e calibração. Até lá, a progressão de M4 usa os dois existentes, suas peças e a garagem.

## Ganhos

Um único dinheiro: **créditos (cr)**. Ganha-se dirigindo, de qualquer jeito.

| Fonte | Valor | Regra |
| --- | --- | --- |
| Conduzir | 300 cr/min (implementado) | Nas estradas sem fim, acima de 30 km/h, em trecho inédito e a até 30 m do eixo |
| Descobrir | 100 a 1.500 cr | Uma vez por mirante, ponto de interesse, bioma ou destino |
| Chegar dirigindo a um destino | 500 cr | Uma vez a cada viagem, com a rota percorrida |
| Pontos de corrida | 1 cr por 1.000 pontos (implementado) | Ao encerrar a corrida |
| Medalha de percurso | 500, 1.000 e 2.000 cr | Uma vez cada; bronze, prata e ouro |
| Boas-vindas | 1.500 cr | Uma vez |

- **Por que 300 (2027-01-01, `src/game/economy/CruisePay.ts`):** o valor planejado era 70, somado a descobertas, chegadas e boas-vindas, que ainda não existem. Sozinho, ele levaria quase 6 h até o segundo carro; com 300, são 80 min, dentro do [aceite](#aceite). **Baixar quando as outras fontes entrarem.** O passeio rende também durante a corrida de pontos.
- **Parado ou em círculos não rende,** porque todos os ganhos contínuos exigem avanço inédito, definido em [08](08-direcao-adaptativa-e-pontuacao.md#avanço-inédito).
- **Sem punição de dinheiro.** Bater ou sair da pista não custa créditos.
- Prêmios que só existem online ficam em [12](12-bairros-persistentes-e-disputas-online.md#recompensas) e [13](13-multiplayer-em-tempo-real.md#comboio).

## Classes

**Implementado (T10.2), 2027-01-01**, em `src/game/garage/` (`lap`, `performance`).

- **Índice** = 560 × (tempo da M4 original ÷ tempo do carro)⁴, de 100 a 998, na [pista de prova](03-conducao-e-camera.md#pista-de-prova), com largada parada, o piloto de teste e as ajudas ligadas. Um décimo de segundo vale cerca de 4 pontos.
- **Por que a quarta potência:** com ela, cada conjunto de peças sobe exatamente uma letra nos dois carros. Um teste garante isso.
- Calculado no aparelho ao montar o carro e recalculado pelo servidor quando houver recorde oficial.

Letras, faixas e selo no modelo do Forza Horizon 6 (pedido do usuário). As faixas vêm de um [site de fãs](https://forzahorizonhub.com/tools/pi-classes); não há tabela oficial pública. As cores ficam em `menu.css` (`.class-badge`).

| Classe | Índice | Cor |
| --- | --- | --- |
| D | 100 a 400 | Azul-claro |
| C | 401 a 500 | Amarelo |
| B | 501 a 600 | Laranja |
| A | 601 a 700 | Vermelho |
| S1 | 701 a 800 | Roxo |
| S2 | 801 a 900 | Azul |
| R | 901 a 998 | Verde |

Medido com os carros do jogo:

| Montagem | M4: volta e classe | G63: volta e classe |
| --- | --- | --- |
| De fábrica | 55,7 s · **B** 560 | 60,9 s · **D** 394 |
| Tudo Rua | 54,4 s · **A** 618 | 58,9 s · **C** 449 |
| Tudo Esportivo | 52,4 s · **S1** 718 | 56,7 s · **B** 523 |
| Tudo Corrida | 50,0 s · **S2** 867 | 54,5 s · **A** 615 |

- **O que mais sobe o índice:** pneus (M4: +31, +49 e +84 por nível), peso, motor e aerodinâmica.
- **Freios e suspensão quase não mudam o índice** (de −6 a +4 pontos). Uma volta só não esquenta o freio, e a pista é lisa. Servem a corridas longas e à sensação ao volante.

A referência de velocidade de cada classe pertence a [08](08-direcao-adaptativa-e-pontuacao.md#velocidade-de-referência).

**Os iniciais não perdem valor:** cada classe tem recorde próprio, o primeiro carro não pode ser vendido, e peças podem ser retiradas para voltar à classe de baixo.

## Melhorias

Três níveis por peça: Rua, Esporte e Pista. Comprada uma vez, a peça pertence àquele carro e pode ser trocada de graça.

**Implementado (T10.1), 2026-12-31.** Efeitos em `src/data/vehicles/parts.ts`; montagem em `src/game/garage/buildVehicle.ts`. Compra e montagem na [tunagem](#tunagem), que dividiu estas sete peças em 13 sem mudar a soma dos efeitos e dos preços.

| Peça | Muda na simulação | Nível Pista, medido (M4; G63) | Custo além do preço |
| --- | --- | --- | --- |
| Pneus | Atrito e rigidez | 100–0: −11%; −11%. Curva: +14%; +14% | Rolam pior; na areia seguram menos que os de fábrica nos níveis Esporte e Pista |
| Motor | Torque, faixa de giro, limitador | 80–160: −25%; −29% | Até 32 kg na dianteira; freada até 3% mais longa |
| Transmissão | Tempo de troca e perdas | 80–160: −6%; −6% | — |
| Freios | Calor que o disco absorve, temperatura da pastilha, torque | 8ª parada seguida de 200 km/h: −12%; −16% | Uma parada só não fica mais curta: o limite é o pneu |
| Suspensão | Mola, amortecedor, barras, altura | Rolagem: −49%; −44% | Mais dura em piso ruim; quase não muda a aderência em curva longa |
| Peso | Massa e altura do centro | 80–160: −11%; −12% | Cara |
| Aerodinâmica | Pressão vertical e arrasto | Curva a 160 km/h: +12%; +8% | Retomada até 2% mais lenta |

- **Conjunto completo no nível Pista:** 0–100 em 3,6 s na M4 e 2,9 s no G63 (de fábrica, 4,4 e 4,2 s).
- **Diferencial (voltou em 2027-01-01).** Na M4 ele não muda nada: o de fábrica já trava por completo quando uma roda perde aderência. No G63 só o primeiro nível faria diferença. Como peça, ele corta perdas e libera o ajuste do bloqueio.
- **Relação curta fora da transmissão.** Encurtar a relação piora o 0–100 da M4, que passa a precisar de mais uma troca. As relações ficam nas configurações salvas.
- **Ruído do 0–100 na M4:** ela troca da 2ª para a 3ª quase a 100 km/h, então peças pequenas mudam esse tempo em até 0,1 s para qualquer lado. A oficina deve mostrar a retomada de 80 a 160 junto.

- **Especialização:** velocidade, curva ou terra. São sugestões de montagem prontas, não uma trava.
- **Ajustes (implementado em 2027-01-01):** grátis e reversíveis, três guardados por carro, em `src/data/vehicles/tuning.ts`. Contam no índice, para o recorde por classe ser justo. A eletrônica continua na aba Direção.
- **Personalização:** cor, rodas e placa. Nunca muda o índice.
- **Antes de comprar (implementado):** a tela mostra classe, índice, volta de teste, potência, peso, 0–100, 80–160, frenagem, curva, inclinação e limite do freio, medidos com a física do jogo.

### Tunagem

**Implementada em 2027-01-01**, a pedido do usuário, no modelo do Forza Horizon 6. Na garagem, botão Tunagem ou tecla E.

- **Melhorias:** motor (escape, turbo, comando e pistões), plataforma (freios, suspensão, barra dianteira, barra traseira, peso), transmissão (câmbio, diferencial), pneus e aerodinâmica (dianteira, aerofólio). Cada nível mostra preço e classe antes da compra.
- **Melhoria automática:** escolhe-se a classe, e o jogo monta o carro o mais perto possível do topo dela. O jogador confere e paga.
- **Ajuste fino:** grátis. Cada área é liberada pela peça dela, como no Forza:

| Área | Ajusta | Peça que libera |
| --- | --- | --- |
| Pneus | Pressão, ±0,6 bar | Nenhuma |
| Marchas | Relação final, ±15%; cada marcha, ±6% | Câmbio Esportivo; câmbio de Corrida |
| Alinhamento | Cambagem −3 a +1,5°, convergência ±0,5°, cáster −2 a +3° | Suspensão de Corrida |
| Barras | ±50% em cada eixo | A barra de Corrida de cada eixo |
| Molas | Rigidez ±30% e altura ±20 mm em cada eixo | Suspensão de Corrida |
| Amortecedores | Compressão e volta, ±40% em cada eixo | Suspensão de Corrida |
| Aerodinâmica | −60 a +40% em cada ponta | A peça de Corrida de cada ponta |
| Freio | Parte na frente ±12 pontos; pressão ±20% | Freios de Corrida |
| Diferencial | Bloqueio acelerando e sem acelerar; divisão entre eixos | Diferencial Esportivo |

- **Ajustes feitos antes desta versão:** eram todos livres. Os que hoje pedem uma peça continuam guardados, aparecem em Guardados como "sem a peça" e voltam a valer quando ela for instalada.
- **Nem toda peça sobe o índice.** Barra dianteira e aerofólio trocam curva por estabilidade, e uma peça pequena de motor pode tirar 1 ponto da M4, que já patina na saída. É a mesma física da pista; o texto da peça avisa da troca.
- **Estimativas a conferir:** cambagem, cáster e pressão de fábrica dos dois carros, e quanto o pneu perde ao se inclinar.
- **Referências:** [guia de ajustes](https://github.com/connorf25/forza-horizon-6-mechanic/blob/main/guides/ForzaFire-TuningUpgradeGuide.md) e [lista de melhorias](https://forzagarage.com/cars/ford-gt-2016/garage/), sites de fãs; não houve acesso a capturas de tela do jogo.

## Preços

**Implementado em 2027-01-01**, em `src/game/economy/workshop.ts`, igual para todos os carros. Cada nível é comprado à parte, sem passar pelo anterior.

| Peça | Rua | Esportivo | Corrida |
| --- | --- | --- | --- |
| Pneus | 1.200 | 3.200 | 8.000 |
| Motor | 3.500 | 9.000 | 24.000 |
| Transmissão | 2.500 | 5.500 | 13.000 |
| Freios | 1.500 | 3.600 | 8.500 |
| Suspensão | 2.200 | 5.000 | 12.000 |
| Peso | 2.000 | 5.000 | 14.000 |
| Aerodinâmica | 1.800 | 4.500 | 12.000 |
| **Tudo** | **14.700** | **35.800** | **91.500** |

Dez minutos de corrida simulada pagam de 1.200 a 6.700 créditos. *Hipótese*, a validar com jogadores (T10.6).

| Ordem sugerida | Item | Preço (cr) |
| --- | --- | --- |
| 1 | Pneus nível Rua | 1.200 |
| 2 | Freios nível Rua | 1.500 |
| 3 | Carro popular | 6.500 |
| 4 | Transmissão nível Rua | 2.500 |
| 5 | Suspensão nível Rua | 2.200 |
| 6 | Motor nível Rua | 3.500 |
| 7 | O outro carro inicial (implementado) | 24.000 |
| 8 | 2º andar, três vagas | 9.000 |
| 9 | Aerodinâmica nível Esporte | 4.500 |
| 10 | Peso nível Esporte | 5.000 |
| 11 | Motor nível Esporte | 9.000 |
| 12 | Esportivo leve | 48.000 |
| 13 | Superesportivo | 110.000 |
| 14 | 3º andar | 30.000 |
| 15 | Hipercarro | 240.000 |

- **Implementado, 2027-01-01** (`src/game/economy/dealership.ts`, Esc → Garagem): no começo, o jogador dirige a M4 e o G63 à vontade e fica com um de graça. O outro é o primeiro grande objetivo.
- **Implementado:** revenda por 60% do preço do carro e das peças, exceto o primeiro.
- Garagem cheia impede compra; a tela oferece vender ou expandir.

## Simulação da economia

**Refeita em 2027-01-01 (T10.6)** com o que o jogo paga, comprando na ordem da tabela acima o que já existe:

- **Passeio:** 300 por minuto (`CRUISE_PAY`), valendo também durante a corrida. Por isso competir nunca rende menos que passear.
- **Competitivo:** soma cerca de 300 por minuto em pontos. É o meio da faixa medida: dez minutos simulados pagam de 1.200 a 6.700.
- **Estreia:** a primeira corrida em cada classe paga 1.500, uma vez só (`CLASS_PRIZE`).

| Tempo | Passeio: total ganho | Passeio: já comprou até | Competitivo: total ganho | Competitivo: já comprou até |
| --- | --- | --- | --- | --- |
| 5 min | 1.500 | pneus | 4.500 | freios |
| 30 min | 9.000 | suspensão | 19.500 | motor Rua |
| 1 h | 18.000 | motor Rua | 39.000 | o segundo carro |
| 5 h | 90.000 | tudo Esportivo no primeiro carro | 187.500 | tudo Corrida no primeiro carro |
| 20 h | 360.000 | as peças dos dois carros | 727.500 | as peças dos dois carros |
| 50 h | 900.000 | as peças dos dois carros | 1.807.500 | as peças dos dois carros |

- O competitivo ganha cerca de duas vezes mais: recompensa a habilidade sem desprezar o passeio.
- **Ponto fraco visto na conta:** hoje tudo o que existe se compra em cerca de 17 horas de passeio. Andares da garagem, carros novos e descobertas precisam entrar antes de mexer em preço.
- Baixar um ganho ou subir um preço já publicado só com aviso ao jogador.
- Os pontos por minuto vêm de piloto simulado; confirmar com jogadores.

## O que prende sem cansar

- Sempre há um objetivo próximo (peça), um médio (carro) e um distante (andar ou superesportivo).
- O próximo item desejado pode ser fixado e aparece só ao encerrar uma viagem.
- Descobertas e coleções avançam sozinhas durante o passeio.
- Nada expira, nada reinicia todo dia e não há perda por ausência.

## Progresso salvo

**Implementado (T10.3), 2026-12-31**, em `src/persistence/`, com créditos, carros, peças e distância por carro. Os demais itens de "O quê" entram com quem os cria, por versão nova do formato.

- **Onde:** IndexedDB, para comportar fantasmas; as configurações continuam no `localStorage`.
- **O quê:** perfil, créditos, carros, peças, configurações por carro, garagem, descobertas, jornadas, melhores marcas.
- **Transações:** cada ganho ou compra tem identificador único e é gravado junto com o saldo, na mesma operação. Repetir não soma duas vezes.
- **Quando:** ao encerrar corrida, chegar, comprar e a cada 30 s de viagem.
- **Versão:** número próprio; conversões em cadeia, com cópia do estado anterior até a próxima gravação boa.
- **Arquivo corrompido:** volta à cópia; se não der, avisa e oferece começar de novo. Nunca apaga em silêncio.
- **Duas abas:** só uma grava; a outra avisa.
- **Perda pelo navegador:** pedir armazenamento persistente. Exportar e importar arquivo saíram a pedido do usuário; a proteção completa vem com a conta online. O [Safari pode apagar dados](01-diagnostico-e-referencias.md#documentação-técnica) de quem fica dias sem interagir.

### Conta online

Só existe a partir da [etapa 12](12-bairros-persistentes-e-disputas-online.md).

| Item solo | Ao criar conta |
| --- | --- |
| Carros, peças e andares | Podem ser levados **uma vez**, até o equivalente a 20 h de jogo |
| Créditos | Até 20.000 |
| Personalização e descobertas | Levadas |
| Recordes e fantasmas | Continuam pessoais; nunca entram em ranking |

- O arquivo local pode ser alterado por quem quiser. Por isso o que ele pode trazer é limitado e não dá vantagem dentro de uma classe.
- O jogo solo continua no aparelho, com ou sem conta.

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T10.1 | **Concluída.** Montagem: base + peças = definição nova, com validação | — | M | `src/data/vehicles/`, `src/game/garage/` |
| T10.2 | **Concluída.** Índice por volta simulada; fixar limites das classes | T10.1, T03.1, T06.6 | M | `src/game/garage/` (novo) |
| T10.3 | **Concluída.** Progresso salvo, transações e versões | — | G | `src/persistence/` (novo) |
| T10.4 | **Em parte:** passeio, pontos de corrida, compra de peças, compra e venda de carros. Créditos, ganhos e compras | T10.3, T08.2, T09.1 | M | `src/game/economy/` (novo) |
| T10.5 | **Em parte:** tunagem na garagem e compra de carros no menu; falta a concessionária no bairro. Oficina, concessionária e configurações por carro | T10.2, T10.4, T09.3 | G | `src/ui/` |
| T10.6 | **Em parte:** contas refeitas com os ganhos do jogo; falta confirmar com jogadores. Simulação da economia como teste, com dados do protótipo | T10.4, T08.6 | P | `test/` |
| T10.7 | Primeiro carro novo completo, o popular: licença, modelo, som e calibração | T01.3, T10.2 | G | `assets-src/`, `src/data/vehicles/` |

## Riscos

| Risco | Resposta |
| --- | --- |
| Poucos carros para sustentar 50 h | Prioridade para T10.7; medir quanto custa cada carro antes de prometer lista |
| Índice errado abre combinação imbatível | O índice é o próprio desempenho; revisar percursos em que o vencedor foge do padrão |
| Aerodinâmica e peças não existem na física atual | Pressão vertical entra como contrato novo, com teste, antes da peça |
| Perda do progresso local | Cópia anterior e aviso |

## Critérios de aceite

- Cada peça muda ao menos um dos três números mostrados em mais de 3%, ou o texto explica quando ela se paga.
- Repetir a mesma transação dez vezes não altera o saldo.
- Um arquivo da versão 1 abre na versão atual em teste automático.
- A simulação da economia fica dentro de 15% da tabela, ou a tabela é revista.
- Um jogador que nunca entra em Ritmo compra o segundo carro em até 90 minutos.

**Libera a etapa 11** com T10.2 e T10.3 definidas.

## O que a próxima etapa pode assumir

- Um carro montado tem índice, classe e definição reproduzíveis.
- Existe armazenamento local versionado para marcas e fantasmas.
