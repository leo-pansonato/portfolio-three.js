# 12 — Bairros persistentes e disputas online

## Objetivo

Fazer duas comunidades disputarem um recorde sem precisarem estar conectadas ao mesmo tempo.

- **Resultado observável:** uma pessoa toma o título de outro bairro; o antigo campeão descobre no dia seguinte, corre contra o fantasma dela e o recupera.
- **Dependências:** [04](04-mundo-deterministico-e-persistencia.md), [10](10-progressao-e-economia.md#conta-online), [11](11-recordes-locais-e-fantasmas.md).
- **Decisões aplicáveis:** [D14](decisoes.md#d14), [D15](decisoes.md#d15), [D16](decisoes.md#d16), [D17](decisoes.md#d17), [D19](decisoes.md#d19), [D22](decisoes.md#d22).

## Situação

- **Já existe:** nada online. O jogo é um conjunto de arquivos estáticos.
- **Reaproveita:** tentativa, percurso, fantasma, manifesto e o núcleo que roda em Node.
- **Muda:** entram um serviço HTTP, um banco relacional e armazenamento de objetos.
- **Fica fora:** ver outros jogadores ao vivo.

## Identidade e moradia

| Conceito | Regra |
| --- | --- |
| **Conta** | Opcional. Entrada por provedor externo; o jogo não guarda senha. Nome público escolhido, com filtro e denúncia |
| **Bairro de origem** | Um por conta. Sugerido por região, idioma e amigos; o jogador confirma |
| **Residência** | Uma vaga com número no bairro de origem. A garagem é a mesma em qualquer lugar |
| **Visita** | Livre e ilimitada, dirigindo ou por viagem rápida depois da descoberta |
| **Mudança** | Uma a cada 30 dias. Marcas antigas continuam com o bairro da época |
| **Reputação** | Por pessoa e bairro: cresce com visitas, percursos concluídos, conquistas e defesas. Só muda aparência e textos |
| **Exclusão** | Apagar a conta remove nome e dados pessoais; a marca vira "piloto anônimo" |

### Fundar e ligar bairros

1. Um bairro novo é fundado quando os existentes da região passam de 80% das vagas de moradia ([capacidade](14-regioes-instancias-e-expansao.md#cinco-números-diferentes)).
2. Recebe nome, disposição e marco próprios a partir do kit de peças, revisado por uma pessoa antes de publicar.
3. É ligado por uma ou duas rotas a nós com saída livre. Nada existente muda, pela regra de [expansão do atlas](04-mundo-deterministico-e-persistencia.md#atlas).
4. Moradores antigos não são movidos. Grupos podem reservar vagas juntos.

**Começo com pouca gente:** só Midnight Valley e Sunset Hills. Dois bairros cheios valem mais que dez vazios.

## Uma disputa completa

```mermaid
sequenceDiagram
    participant V as Visitante (Midnight Valley)
    participant S as Servidor
    participant R as Validador
    participant B as Banco
    participant M as Morador (Sunset Hills, offline)
    V->>V: dirige até Sunset Hills e para na placa
    V->>S: pedir recorde e fantasma
    S-->>V: marca 204.000, fantasma, evidência não incluída
    V->>S: iniciar tentativa
    S-->>V: bilhete com percurso, versões, carro e validade
    V->>V: corre: última parcial à frente do recorde
    V->>S: enviar resultado, comandos e bilhete
    S->>B: gravar como "em validação"
    S-->>V: "215.300: aguardando confirmação"
    S->>R: refazer a tentativa
    R-->>S: 215.300 confirmado
    S->>B: na mesma transação: marca oficial, fim do reinado, novo campeão, aviso
    S-->>V: "Recorde oficial"
    Note over B: praça passa a mostrar o carro como estava
    M->>S: entra no dia seguinte
    S-->>M: resumo: título perdido, por quem, diferença, fantasma
    M->>S: desafiar e enviar 217.900
    S->>B: novo campeão; reinado anterior fechado com duração
```

## Validação

1. **Bilhete:** emitido antes da largada, para uma única marca. A tentativa precisa terminar em até 15 min; o envio é aceito até 24 h depois. Fixa conta, percurso, carro montado e versões. Sem internet, a tentativa é só pessoal.
2. **Conferência rápida:** formato, tamanho, versões, bilhete, parciais e duração.
3. **Refazer:** mesma simulação, em Node, a partir dos comandos. O resultado que vale é o calculado, não o enviado.
4. **Comparar** pontos, passos e resumos de estado. Tudo igual: **oficial**.
5. **Diferente:** repetir uma vez. Se persistir, fica **em análise**, com o primeiro ponto de diferença registrado, e o jogador é informado sem acusação.

| Estado | Aparece | Muda a praça? | Avisa moradores? | Paga? |
| --- | --- | --- | --- | --- |
| Em validação | Só para quem correu | Não | Não | Não |
| **Oficial** | Para todos | Sim | Sim | Sim |
| Em análise | Só para quem correu, como provisória | Não | Não | Não |
| Recusada | Para quem correu, com motivo | Não | Não | Não |

**Custo:** 3 min de corrida são 10.800 passos, cerca de 0,4 s de processador na medição atual; com folga de três vezes para relevo e máquina mais lenta, 1,2 s. Só tentativas que superariam a melhor marca pessoal são enviadas.

**Suspeitas:** comandos impossíveis para uma pessoa, repetição idêntica entre contas e saltos de desempenho entram numa fila de revisão. Uma pessoa decide. Existe contestação.

**Plano alternativo,** se [T11.4](11-recordes-locais-e-fantasmas.md#tarefas) falhar: o servidor confere as poses contra limites de aceleração, aderência, trajeto e pontuação. As marcas ficam **provisórias**, com esse nome na placa, e não há troféu coletivo até a validação completa existir.

## Reenvio e disputa simultânea

- **Reenvio:** a tentativa tem identificador único. Enviar de novo devolve o resultado já conhecido.
- **Fila de envio:** se a conexão cair depois da chegada, o pacote fica no aparelho e é reenviado enquanto o bilhete aceitar envio.
- **Duas quebras ao mesmo tempo:** a troca do campeão trava a linha daquele quadro no banco, relê o campeão atual e só substitui se a nova marca for melhor pela [regra de desempate](11-recordes-locais-e-fantasmas.md#resultado-e-empate).

| Ordem de confirmação, recorde atual 204.000 | Resultado |
| --- | --- |
| 215.300 e depois 210.000 | A primeira vira campeã; a segunda entra em 2º, sem aviso de recorde |
| 210.000 e depois 215.300 | Dois reinados seguidos; o primeiro pode durar segundos |
| 215.300 duas vezes, mesmo identificador | Uma marca só |

- **"Mais antiga"** no desempate é a hora de chegada ao servidor.
- **Avisos** são gravados na mesma transação da troca, com chave única por quadro e reinado, e enviados depois. Se o envio falhar, repete-se sem duplicar. Trocas dentro de 60 s são juntadas em um aviso.

## Avisos

| Evento | Quando | Quem recebe | Limite |
| --- | --- | --- | --- |
| **Desafiante externo** | Visitante começa a terceira tentativa no mesmo percurso | Campeão atual | 1 por percurso a cada 6 h |
| **Quase** | Marca **oficial** de visitante acima de 97% do recorde | Campeão atual | 1 por percurso por dia |
| **Novo recorde** | Troca oficial | Moradores que optaram e o antigo campeão | Juntados em até 60 s; no máximo 3 por hora por pessoa |
| **Recuperado** | Título volta a um morador | Moradores que optaram | Igual ao anterior |

Exemplos de texto:

- Desafiante: "Alguém de Midnight Valley está tentando a Saída Oeste. Seu recorde: 204.000."
- Quase: "Faltaram 2% para o seu recorde na Saída Oeste cair."
- Novo recorde: "A Saída Oeste tem novo campeão: Nome, de Midnight Valley, com 215.300."
- Para quem perdeu: "Seu título na Saída Oeste durou 6 dias. O fantasma de Nome já está na largada."

Regras:

- **Durante o passeio:** nada aparece. Os avisos esperam o carro parar, o jogador voltar para casa ou abrir o menu.
- **Durante uma tentativa ou corrida:** idem.
- **Offline:** um resumo ao entrar, com até cinco linhas, do que mais importa ao que menos importa: título perdido, título de amigos, novidades do bairro.
- **Preferências:** tudo, só os meus, nada; e silenciar por percurso.
- Só dentro do jogo. E-mail ou notificação do sistema exigem escolha separada e ficam para depois.

## Campeão na praça

Ao confirmar a marca, guarda-se uma **cópia da aparência**: modelo, versão, cor, rodas, placa e peças visíveis. Vender ou pintar o carro depois não muda o pedestal.

- **Mostra:** nome, bairro de origem, classe, percurso, marca, carro, data e há quanto tempo reina.
- **Ações:** ver o fantasma na largada, desafiar, ver campeões anteriores.
- **Histórico:** todos os reinados, com começo, fim, duração e quem encerrou.
- **Modelo retirado do jogo:** usa-se a silhueta de luz, com o nome preservado.
- Um pedestal por classe em disputa; os demais percursos aparecem no quadro.

## Rankings

| Ranking | Uso | Decisão |
| --- | --- | --- |
| Percurso + classe | O título do bairro | **Principal** |
| Pessoal e amigos | Motivação diária | **Desde o início** |
| Temporada (8 semanas) | Recomeço periódico | Quando houver mais de 50 marcas por semana em algum quadro |
| Histórico | Memória entre versões e temporadas | Só leitura |
| Mundial por classe | Comparação geral | Depois; percursos diferentes não são comparáveis |

- **Evitar quadros vazios:** estreia com 2 percursos × 2 classes = 4 quadros.
- Classe Pista abre quando pelo menos 30 pessoas tiverem carros nela.
- Um quadro com menos de 5 marcas mostra também as medalhas.

## Recompensas

| Feito | Recompensa |
| --- | --- |
| Primeiro título num percurso | 3.000 cr, troféu e adesivo do bairro vencido |
| Recuperar o título para o próprio bairro | 3.000 cr, uma vez por semana por percurso |
| Defender: seguir campeão com três ou mais desafiantes na semana | 1.000 cr e marca de defesa no troféu |
| Bairro com mais títulos na temporada | Decoração na praça e cor de luz, até a próxima |

- Nada disso muda desempenho.
- **Contra combinação de resultados:** valem os limites semanais, e troca repetida entre as mesmas contas não paga.

## Serviço e dados

- **Um serviço** em Node com o núcleo compartilhado, e um processo separado para validar. Mesma base de código.
- **Banco relacional:** contas, bairros, residências, percursos, bilhetes, tentativas, quadros, reinados, avisos e alterações do mundo.
- **Objetos:** comandos e fantasmas. Campeões ficam para sempre; as demais evidências, 30 dias.
- **Indisponível?** O jogo solo não percebe. A praça mostra o último estado conhecido, com a data.
- **Dados pessoais:** só o necessário, com exportação e exclusão. Regras de privacidade e idade mínima precisam ser definidas antes de abrir contas.

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T12.1 | Escolher hospedagem, banco e entrada de contas; ADR com custos | T11.4 | M | `docs/decisions/` |
| T12.2 | Contas, bairro de origem, residência e exclusão | T12.1 | G | `server/` (novo) |
| T12.3 | Bilhete, envio, fila e reenvio | T12.2, T11.6 | M | `server/`, `src/net/` (novos) |
| T12.4 | Validador por reexecução, com limites de tempo e memória | T12.3 | G | `server/` |
| T12.5 | Quadros, reinados e troca de campeão, com testes de concorrência | T12.4 | M | `server/` |
| T12.6 | Praça, histórico e aparência congelada | T12.5, T11.5 | M | `src/ui/`, `src/render/` |
| T12.7 | Avisos, preferências e resumo | T12.5 | M | `server/`, `src/ui/` |
| T12.8 | Levar progresso solo à conta, uma vez | T12.2, T10.3 | M | `server/`, `src/persistence/` |
| T12.9 | Denúncia, análise e contestação | T12.5 | M | `server/` |

## Riscos

| Risco | Resposta |
| --- | --- |
| Pouca gente para disputar | Dois bairros, quatro quadros, medalhas e fantasma próprio |
| Trapaça por comandos gerados | Análise e contestação; prêmio só de aparência |
| Validador vira alvo de sobrecarga | Bilhete por conta, uma tentativa por vez, limite de tamanho e de tempo |
| Marca registrada nos carros | [D22](decisoes.md#d22) resolvida antes de abrir contas |

## Critérios de aceite

- A sequência completa da disputa roda em teste automático, com o morador offline.
- 100 envios simultâneos de marcas diferentes terminam com o melhor campeão, um reinado por troca e nenhum aviso repetido.
- Reenviar o mesmo pacote dez vezes não cria nada novo.
- Nenhum aviso sai antes do estado oficial.
- Vender o carro campeão não altera a praça.
- Com o serviço desligado, o jogo solo passa em todos os seus testes.

**Libera a etapa 13** com T12.5 em funcionamento.

## O que a próxima etapa pode assumir

- Existem conta, bairro de origem e serviço que conhece o manifesto.
- O servidor já executa a mesma simulação do cliente.
