# Glossário, requisitos e decisões

Vocabulário comum e histórico das decisões que afetam mais de uma etapa. A definição detalhada fica na seção apontada em cada linha.

## Glossário

| Termo | Significado |
| --- | --- |
| **Bairro** | Comunidade com identidade própria: moradores, praça, percursos e campeões. Existe independentemente de quantas salas estejam abertas |
| **Sala** | Cópia em execução de um lugar no servidor, com jogadores conectados. Só existe a partir do multiplayer |
| **Rota** | Estrada persistente que liga dois nós do mapa |
| **Nó** | Ponto do mapa onde rotas se encontram: bairro, posto ou cruzamento |
| **Atlas** | Mapa persistente formado por nós e rotas |
| **Jornada** | Exploração livre, sem destino, num espaço próprio que não ocupa lugar no atlas |
| **Trecho** | Pedaço longitudinal de 256 m de uma rota ou jornada |
| **Célula** | Quadrado de terreno de 128 m de lado |
| **Setor** | Quadrado de 4.096 m usado só para escrever posições globais. Não tem relação com as parciais de tempo |
| **s, d** | Distância ao longo da rota e distância lateral ao eixo da via, em metros |
| **Percurso** | Parte fixa de uma rota usada para comparar tentativas |
| **Parcial** | Ponto intermediário de um percurso |
| **Corrida** | Sequência de pontos numa viagem qualquer, sem valor oficial |
| **Tentativa** | Execução de um percurso sob condições fixas; é o que disputa recorde |
| **Marca** | Resultado de uma tentativa: provisória ou oficial |
| **Ritmo (u)** | Velocidade atual dividida pela velocidade de referência do lugar |
| **Classe** | Faixa de desempenho em que carros são comparados |
| **Bolha** | Mundo físico local em torno de um carro ou de carros que podem se tocar |
| **Fantasma** | Repetição visual de uma tentativa, sem colisão |

## Requisitos do usuário

| Id | Requisito |
| --- | --- |
| R01 | Estrada gerada proceduralmente, sem fim perceptível |
| R02 | Escolher o bioma, ou deixá-lo mudar durante a viagem |
| R03 | Passeio relaxante com interface mínima e calma |
| R04 | Modo competitivo automático: velocidade sustentada, sem sair da pista nem bater |
| R05 | Todos os biomas pontuam a partir de certa velocidade |
| R06 | Progressão boa: comprar carros, melhorar carros, ver a garagem |
| R07 | Bairro inicial como ponto de partida dos modos; o jogador nasce na própria garagem |
| R08 | Garagem com três vagas, câmera que vai ao foco de cada carro, expansão para cima |
| R09 | Entradas temáticas progressivas: a estrada muda antes de o trecho gerado começar |
| R10 | Sem tráfego de IA na primeira versão, previsto para depois |
| R11 | Multiplayer futuro integrado: comboio e visita a garagens |
| R12 | Bairros que crescem com os jogadores, em servidores regionais, sem superlotar |
| R13 | Recordes por bairro, com carro do campeão na praça e disputa entre comunidades |
| R14 | Rota física entre bairros: dá para chegar dirigindo e voltar |
| R15 | Direção realista e divertida, com o menor custo de processamento possível |
| R16 | Three.js e Rapier 3D WASM mantidos |
| R17 | Jogo solo funciona antes da infraestrutura online |
| R18 | Soluções escaláveis inspiradas no que já funciona em outros jogos |

A ligação entre requisito, tarefa e critério está na [matriz da etapa 15](15-roteiro-de-construcao-e-revisao.md#matriz-de-requisitos).

## Decisões

Status: **aceita** (já vale no projeto), **proposta** (recomendada por este plano; vira aceita quando o usuário aprovar e, se mudar contrato do projeto, vira também um ADR em `docs/decisions/`), **hipótese** (depende de prova técnica), **substituída**.

<a id="d01"></a>
### D01 — Manter a dinâmica própria do veículo

- **Status:** aceita (ADR-0003). **Origem:** observado, R15 e R16.
- **Contexto:** o carro já tem suspensão, pneu, roda e trem de força próprios sobre um corpo do Rapier, calibrados por testes reais.
- **Escolha:** manter. O Rapier cuida do chassi e das colisões.
- **Consequência:** relevo e superfícies entram pela consulta do piso, sem trocar o modelo do carro.
- **Detalhe:** [03](03-conducao-e-camera.md#comparação-das-abordagens).

<a id="d02"></a>
### D02 — Um só pacote, com núcleo sem tela

- **Status:** proposta. **Origem:** R15, R17.
- **Contexto:** navegador e futuro servidor precisam das mesmas regras.
- **Escolha:** pastas com fronteira clara dentro de `src/`. Separar em pacotes só quando o servidor existir.
- **Alternativa descartada:** monorepo desde já, que cobra manutenção antes de dar retorno.
- **Consequência:** uma regra de lint impede o núcleo de importar tela, DOM ou cena.
- **Detalhe:** [02](02-fundamentos-da-simulacao.md#limites-entre-módulos).

<a id="d03"></a>
### D03 — Posição global por setor e origem que se desloca em passos de 512 m

- **Status:** proposta. **Origem:** R01, R14.
- **Contexto:** o Rapier e a placa de vídeo usam números de 32 bits, que perdem precisão longe da origem: 0,06 mm até 1 km, 2 mm a 20 km.
- **Escolha:** guardar posição global como setor mais deslocamento e simular perto da origem, deslocando em múltiplos de 512 m.
- **Consequência:** nada fora do mundo local pode guardar posição local. O deslocamento é decidido pelo passo da simulação, nunca pelo quadro.
- **Detalhe:** [02](02-fundamentos-da-simulacao.md#coordenadas).

<a id="d04"></a>
### D04 — A roda consulta uma função do piso, não uma malha

- **Status:** aprovada em 2026-12-30, pela [prova do contato](03-conducao-e-camera.md#prova-do-contato). **Origem:** R15; inspirada no contato por distância ao eixo do Slow Roads.
- **Contexto:** hoje cada roda lança um raio nos colisores do Rapier. Em relevo, isso depende de malha pronta, traz trancos nas emendas e não diz de que material é o piso.
- **Escolha:** as rodas perguntam altura, normal e superfície a uma função calculada dos mesmos dados que desenham a estrada. Os colisores do Rapier ficam para o chassi e para obstáculos. Em lugares montados à mão, como o bairro, a mesma pergunta é respondida por raio.
- **Consequência:** desenho e contato precisam usar a mesma grade e a mesma interpolação.
- **Volta atrás:** se a prova falhar, manter o raio contra malha com `FIX_INTERNAL_EDGES` e guardar o material por faixa de triângulos.
- **Detalhe:** [03](03-conducao-e-camera.md#consulta-do-piso).

<a id="d05"></a>
### D05 — Dois espaços: atlas persistente e jornada livre

- **Status:** proposta. **Origem:** R01, R02, R14.
- **Contexto:** uma estrada sem fim não cabe no mesmo mapa que cresce com novos bairros; uma acabaria atravessando a outra.
- **Escolha:** rotas entre bairros ficam no **atlas**, igual para todos. A exploração livre acontece numa **jornada**, espaço próprio criado por uma seed. A passagem entre os dois usa um trecho de ligação idêntico nos dois lados, dentro de um túnel ou vale fechado.
- **Alternativa descartada:** um único mapa infinito, em que cada passeio livre congelaria terreno para sempre.
- **Consequência:** quem está numa jornada só encontra quem entrou nela junto.
- **Detalhe:** [04](04-mundo-deterministico-e-persistencia.md#modelo-de-mundo).

<a id="d06"></a>
### D06 — O mundo é gerado por operações reproduzíveis e guardado em inteiros

- **Status:** proposta. **Origem:** R13, R14.
- **Escolha:** sorteio por inteiros, a partir de seed, sistema e coordenada; nenhuma dependência da ordem de geração; altura e posição arredondadas ao milímetro antes de virar física.
- **Consequência:** cada trecho físico tem uma impressão digital comparável entre cliente e servidor.
- **Detalhe:** [04](04-mundo-deterministico-e-persistencia.md#sorteio-e-bordas).

<a id="d07"></a>
### D07 — Publicar o traçado, regenerar o resto

- **Status:** proposta. **Origem:** R12, R15.
- **Contexto:** guardar malhas de uma rota de 20 km custaria cerca de 214 MB; regenerar tudo a partir da seed obrigaria a repetir uma busca de caminho cara e delicada.
- **Escolha:** rotas do atlas têm o traçado calculado uma vez, na publicação, e guardado no manifesto. Terreno, malha e colisão são regenerados no aparelho. O perfil da via, de cerca de 0,16 MB, é um cache opcional.
- **Alternativas:** malhas completas (caras de guardar e transmitir); só a seed (mais arriscado em versões futuras).
- **Detalhe:** [04](04-mundo-deterministico-e-persistencia.md#armazenamento-e-tráfego).

<a id="d08"></a>
### D08 — Cada rota fica presa à versão do gerador que a criou

- **Status:** proposta. **Origem:** R13.
- **Escolha:** mudança física no gerador não altera rota publicada. A rota só muda por nova versão, com aviso, e os recordes da versão anterior viram histórico. O cenário decorativo tem versão separada e pode mudar sempre.
- **Consequência:** o jogo carrega no máximo duas versões do gerador ao mesmo tempo.
- **Detalhe:** [04](04-mundo-deterministico-e-persistencia.md#versões).

<a id="d09"></a>
### D09 — Trecho de 256 m e célula de 128 m

- **Status:** proposta. **Origem:** R01, R15.
- **Escolha:** a estrada é dividida ao longo do caminho e o terreno, numa grade fixa. São coisas diferentes e têm donos diferentes.
- **Consequência:** a 300 km/h, um trecho dura 3,1 s; dá tempo de preparar o próximo sem manter malhas enormes.
- **Detalhe:** [05](05-estrada-terreno-e-colisoes.md#grade-e-trechos) e [06](06-streaming-e-desempenho.md).

<a id="d10"></a>
### D10 — Nunca simular o carro sobre um piso que ainda não existe

- **Status:** proposta. **Origem:** R01.
- **Escolha:** os dados físicos têm prioridade sobre qualquer imagem. Se mesmo assim faltarem, o jogo gera só a física na hora e, em último caso, segura o tempo da simulação.
- **Alternativa descartada:** deixar o carro cair ou colocar um chão plano provisório.
- **Detalhe:** [06](06-streaming-e-desempenho.md#quando-o-próximo-trecho-não-está-pronto).

<a id="d11"></a>
### D11 — Pontos por avanço inédito, combo e velocidade

- **Status:** substituída em 2026-12-31 a pedido do usuário, que escolheu o No Hesi como modelo (antes: ritmo relativo à velocidade de referência do lugar). **Origem:** R04, R05.
- **Contexto:** no trânsito, a tensão vem de passar perto dos carros, não da curva perfeita.
- **Escolha:** cada metro novo vale combo × velocidade; o combo cresce ao passar perto dos carros. As regras são nossas: o No Hesi não publica os números dele.
- **Consequência:** um carro potente leva vantagem na velocidade, mas o combo pesa igual. Ficar rodando no mesmo lugar não rende. Classes e velocidade de referência ficam para os recordes oficiais ([11](11-recordes-locais-e-fantasmas.md)).
- **Detalhe:** [08](08-direcao-adaptativa-e-pontuacao.md#corrida-na-rodovia-implementada).

<a id="d12"></a>
### D12 — A interface muda sozinha, a regra não

- **Status:** aceita e implementada; o placar aparece ao passar de 80 km/h numa estrada sem fim e some quando a corrida acaba. **Origem:** R03, R04.
- **Escolha:** a contagem de pontos roda sempre. O que aparece ou some é só a interface.
- **Consequência:** esconder o HUD nunca apaga uma corrida, e uma corrida boa aparece mesmo para quem não a procurou.
- **Detalhe:** [08](08-direcao-adaptativa-e-pontuacao.md#interface-adaptativa).

<a id="d13"></a>
### D13 — Classe medida por volta simulada, não por tabela de peças

- **Status:** proposta. **Origem:** R06, R13.
- **Contexto:** somar pontos por peça cria combinações quebradas, que parecem fracas no papel e vencem na pista.
- **Escolha:** cada configuração dá uma volta na pista de prova com o piloto de teste, sem imagem. O tempo vira o índice do carro e o índice define a classe.
- **Por que é viável:** um minuto simulado custa cerca de 0,14 s hoje.
- **Implementada em 2027-01-01** (T10.2), com o índice pela quarta potência da velocidade média.
- **Consequência:** mexer na física muda índices; por isso eles pertencem a `versaoFisica`.
- **Detalhe:** [10](10-progressao-e-economia.md#classes).

<a id="d14"></a>
### D14 — Sete classes em letras, e só duas nas disputas de estreia

- **Status:** proposta. **Origem:** R13.
- **Escolha:** D, C, B, A, S1, S2 e R, como no Forza Horizon 6 (pedido do usuário em 2027-01-01). As disputas online começam com B e A.
- **Substitui:** as três classes Rua, Esporte e Pista.
- **Consequência:** poucos quadros de recorde, com mais gente em cada um.
- **Detalhe:** [10](10-progressao-e-economia.md#classes) e [12](12-bairros-persistentes-e-disputas-online.md#rankings).

<a id="d15"></a>
### D15 — Progresso solo é do jogador; resultado oficial é do servidor

- **Status:** proposta. **Origem:** R17, R13.
- **Escolha:** o jogo solo salva tudo no aparelho e nunca exige conta. Ao criar conta, carros e garagem podem ser levados uma vez, com limites; marcas locais não viram oficiais.
- **Detalhe:** [10](10-progressao-e-economia.md#conta-online).

<a id="d16"></a>
### D16 — Quem tem a largada tem o recorde

- **Status:** proposta. **Origem:** R13, R14.
- **Contexto:** uma rota pertence a dois bairros ao mesmo tempo.
- **Escolha:** cada percurso começa na saída de um bairro e pertence a ele. A mesma rota tem dois percursos, um por sentido, em pedaços diferentes da estrada.
- **Detalhe:** [11](11-recordes-locais-e-fantasmas.md#percursos).

<a id="d17"></a>
### D17 — O recorde oficial é refeito pelo servidor

- **Status:** hipótese; depende de T02.4 e T11.4. **Origem:** R13, observado.
- **Contexto:** pontos calculados no navegador podem ser alterados. Reexecutar três minutos de corrida custa hoje cerca de 0,4 s de processador.
- **Escolha:** o jogador envia os comandos de cada passo; o servidor roda a mesma simulação e calcula o resultado. Só o resultado dele vale.
- **Limite conhecido:** prova que os comandos geram aquela marca, não que uma pessoa os executou. O caso do Trackmania mostra isso.
- **Volta atrás:** marcas provisórias com verificação de limites físicos.
- **Detalhe:** [12](12-bairros-persistentes-e-disputas-online.md#validação).

<a id="d18"></a>
### D18 — Tentativa em mundo físico isolado e carregado por inteiro

- **Status:** proposta. **Origem:** R13.
- **Contexto:** o Rapier só repete resultados se corpos e colisores forem criados e removidos na mesma ordem, e o streaming não garante isso.
- **Escolha:** ao entrar na largada, a física do percurso inteiro é montada num mundo novo, em ordem fixa, com o carro parado num estado padrão.
- **Consequência:** tentativa não tem contato com outros jogadores.
- **Detalhe:** [11](11-recordes-locais-e-fantasmas.md#condições-de-uma-tentativa).

<a id="d19"></a>
### D19 — Disputa assíncrona antes da presença ao vivo

- **Status:** proposta. **Origem:** R13, R17.
- **Contexto:** presença ao vivo precisa de muita gente conectada ao mesmo tempo; disputa assíncrona funciona com dez pessoas.
- **Escolha:** contas, recordes e praça primeiro; tempo real depois.
- **Consequência:** a maior parte da rivalidade entre bairros existe sem servidor de sala.
- **Detalhe:** [12](12-bairros-persistentes-e-disputas-online.md).

<a id="d20"></a>
### D20 — Trânsito antecipado para a rodovia

- **Status:** substituída em 2026-12-31 a pedido do usuário (antes: "sem trânsito na primeira versão"). **Origem:** R10.
- **Escolha:** a rodovia tem trânsito e a pontuação segue o No Hesi; a estrada de duas faixas continua vazia, para passear.
- **Consequência:** na rodovia a tensão vem de passar perto dos carros; na estrada, de velocidade e curva.
- **Detalhe:** [08](08-direcao-adaptativa-e-pontuacao.md#o-que-fica-para-depois) e [14](14-regioes-instancias-e-expansao.md#expansões-posteriores).

<a id="d21"></a>
### D21 — Servidor simula todos os carros, cada um na própria bolha

- **Status:** hipótese, a provar em T13.2. **Origem:** R11, R15, observado.
- **Contexto:** um carro custa cerca de 0,04 ms por passo. Simular 50 no servidor ocupou 1,8 ms de cada 16,7 ms na medição atual. O Rapier perde precisão se carros distantes dividirem o mesmo mundo.
- **Escolha:** o cliente envia comandos; o servidor simula. Cada carro tem um mundo físico local, igual ao do jogo solo. Só carros que aceitaram contato e estão próximos dividem uma bolha.
- **Alternativas:** cliente decide a própria posição (mais simples, fácil de trapacear); um mundo físico por sala (precisão ruim e custo de contatos).
- **Consequência:** por padrão, jogadores atravessam uns aos outros.
- **Detalhe:** [13](13-multiplayer-em-tempo-real.md#autoridade).

<a id="d22"></a>
### D22 — Marcas reais só até a publicação aberta

- **Status:** hipótese; depende do usuário. **Origem:** observado.
- **Contexto:** BMW, Mercedes-Benz e Goodyear são marcas registradas, e cada modelo 3D tem licença própria.
- **Escolha provisória:** o nome exibido, o logotipo e o modelo ficam separados do identificador interno do carro, para poder trocá-los sem perder progresso.
- **Consequência:** decidir antes de M6, quando o jogo passa a ter contas e público.
- **Detalhe:** T01.3 em [01](01-diagnostico-e-referencias.md#tarefas).

<a id="d23"></a>
### D23 — Matemática própria onde o resultado precisa ser igual em toda parte

- **Status:** proposta. **Origem:** observado, R13.
- **Contexto:** `Math.sin`, `Math.atan`, `Math.pow`, `Math.exp` e `Math.hypot` podem variar entre navegadores.
- **Escolha:** um módulo pequeno com essas funções feitas só de soma, multiplicação, divisão e raiz quadrada, usado pela simulação e pelo gerador.
- **Alternativa descartada:** aceitar diferenças e comparar com tolerância. Não serve para reexecutar minutos de corrida.
- **Consequência:** as referências de teste do carro mudam uma única vez, em commit separado e declarado.
- **Detalhe:** [02](02-fundamentos-da-simulacao.md#repetibilidade).

<a id="d24"></a>
### D24 — WebSocket primeiro, WebTransport quando a medição pedir

- **Status:** proposta. **Origem:** observado.
- **Contexto:** WebTransport chegou aos navegadores principais em 2026, mas o Node ainda não o traz pronto. WebSocket funciona em toda parte.
- **Escolha:** contrato de mensagens independente do transporte, começando por WebSocket com Colyseus para salas, reserva de vaga e reconexão.
- **Consequência:** perda de pacote atrasa os seguintes; a interpolação precisa absorver isso.
- **Detalhe:** [13](13-multiplayer-em-tempo-real.md#transporte-e-ferramentas).

<a id="d25"></a>
### D25 — O bairro é a comunidade; a sala é só uma cópia aberta

- **Status:** proposta. **Origem:** R12, dúvida direta do usuário.
- **Contexto:** o usuário perguntou se deveria abrir servidores por região ou erguer prédios e ir acumulando gente.
- **Escolha:** os dois, para problemas diferentes. Prédios resolvem **moradia**, que é barata porque a garagem é um interior separado. Salas resolvem **gente ao mesmo tempo**, que custa rede e desenho. Quando a moradia enche, funda-se um bairro novo ligado por estrada.
- **Referência:** Final Fantasy XIV usa lotes, apartamentos e várias cópias de cada bairro.
- **Detalhe:** [14](14-regioes-instancias-e-expansao.md#comparação).
