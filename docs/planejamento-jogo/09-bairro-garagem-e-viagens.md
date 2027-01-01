# 09 — Bairro, garagem e viagens

## Objetivo

Dar ao jogador uma casa, um lugar reconhecível em volta e um vizinho aonde se chega dirigindo.

- **Resultado observável:** abrir o jogo na garagem, escolher um carro, sair, chegar a Sunset Hills pela estrada e voltar pelo mesmo caminho.
- **Dependências:** [04](04-mundo-deterministico-e-persistencia.md#atlas), [05](05-estrada-terreno-e-colisoes.md), [07](07-biomas-e-jornadas.md#emenda-com-a-parte-fixa), [08](08-direcao-adaptativa-e-pontuacao.md).
- **Decisões aplicáveis:** [D04](decisoes.md#d04), [D05](decisoes.md#d05), [D16](decisoes.md#d16).

## Situação

- **Já existe:** passeio de câmera da abertura (`src/opening/GarageOpening.ts`, `src/camera/InspectionCamera.ts`), carro de luz, troca de carro pelo amanhecer, menu de pausa.
- **Reaproveita:** todos. O F5 continua com as cenas de detalhe do carro, agora dentro da garagem de verdade.
- **Muda:** o ponto de partida deixa de ser o plano aberto.
- **Fica fora:** andar a pé, pedestres e interiores além da garagem.

## Bairro inicial: Midnight Valley

Cerca de 600 × 600 m, montado à mão, com vias a 40–60 km/h.

```mermaid
flowchart TB
    G[Garagem do jogador] --> R[Rua principal]
    R --> P[Praça dos recordes]
    P --> O[Oficina]
    P --> C[Concessionária]
    P --> MI[Mirante: vista das três saídas]
    P --> S1[Saída norte: campo]
    P --> S2[Saída leste: deserto, rota para Sunset Hills]
    P --> S3[Saída oeste: floresta]
```

- **Reconhecível de longe:** uma torre d'água no centro, visível de qualquer saída, e a praça em declive suave voltada para o leste.
- **Tempo:** da vaga à saída mais próxima, no máximo 60 s; à mais distante, 90 s.
- **Leitura pela paisagem:** ao longe, cada saída já mostra o ambiente para onde leva. A placa confirma, não explica.
- **Praça:** pedestal do carro campeão, placas dos percursos e lugar para parar.
- **Oficina e concessionária:** entra-se dirigindo; a câmera assume e abre a tela. Tudo também está no menu, para quem não quer ir até lá.
- **Piso:** consulta por raio nas peças marcadas como via ([D04](decisoes.md#d04)); a passagem para a consulta analítica ocorre nos 300 m fixos da saída.

### Segundo destino: Sunset Hills

O mínimo para provar a ligação: praça, pedestal, placas, uma garagem de visitante e duas saídas, em 300 × 300 m, com as mesmas peças em outra disposição, cor e marco. A rota tem cerca de 18 km e começa em campo, terminando no deserto.

## Garagem

- **Três vagas** no térreo. O jogador nasce olhando para o carro usado por último.
- **Troca de foco:** esquerda e direita movem a câmera por um arco de 1,2 s, sem corte. Durante o movimento, já aparecem nome, classe e duas forças do carro.
- **Inspeção:** as tomadas de detalhe da abertura, sob comando, e câmera livre em volta.
- **Sair:** confirmar o carro liga o motor, abre o portão e entrega o controle. A câmera desce para a externa no mesmo movimento.
- **Vaga vazia** mostra marcas no chão e o convite para comprar, sem insistir.

### Andamento

**T09.1 e T09.2 implementadas em 2027-01-01** (ARCHITECTURE §3.5). Diferenças em relação ao plano:

- O carro em foco só entra em uso ao confirmar, e o destino é escolhido na própria tela da garagem até o bairro existir.
- O arco leva cerca de 0,9 s e pode ser interrompido. Com menos movimento, vira corte.
- Os carros parados usam o modelo completo: com três vagas, cabe no orçamento. O modelo simplificado fica para os andares.
- As tomadas de detalhe ficaram só na abertura; no lugar da inspeção, entrou a tunagem ([10](10-progressao-e-economia.md#tunagem)), com vistas de cada parte do carro. A câmera livre não foi feita.
- Medido na RTX 3050 em 1080p, qualidade Média: 3,4 ms de placa de vídeo por quadro, e nenhum quadro acima de 20 ms ao trocar de vaga, entrar no carro e abrir o portão, com os dois carros.

### Para cima

- Cada andar acrescenta três vagas. O elevador leva o carro escolhido até a rua: a plataforma sobe ou desce em 3 s e esconde a carga do outro andar.
- **Carregamento:** só o andar atual e o destino. Cada carro fora do foco usa o modelo simplificado até a câmera chegar perto.
- **Memória:** no máximo quatro carros completos ao mesmo tempo.
- **Limite do primeiro lançamento:** 3 andares, 9 carros.
- **Decoração:** piso, parede, luz, um objeto por andar e a ordem dos carros. Só aparência.

O preço de cada andar está em [10](10-progressao-e-economia.md#preços).

## Do bairro para a estrada

1. **Rua do bairro,** montada à mão.
2. **300 m de saída,** à mão, onde o tema aparece ([07](07-biomas-e-jornadas.md#emenda-com-a-parte-fixa)).
3. **Portal:** ponto que marca o começo da viagem. Os primeiros trechos já foram pedidos quando o carro entrou na rua da saída.
4. **Bifurcação sinalizada:** destino, com nome e distância, ou estrada sem fim.
5. **Trecho gerado.**

Escolher o tema não exige menu, e nada é carregado com tela parada.

## Ida e volta

```mermaid
sequenceDiagram
    participant J as Jogador
    participant MV as Midnight Valley
    participant R as Rota mv-sh-desert
    participant SH as Sunset Hills
    J->>MV: sai da garagem, pega a saída leste
    MV->>R: portal em s = 0
    R->>R: s cresce até cerca de 18,4 km
    R->>SH: chega pela saída oeste
    SH-->>J: destino descoberto, créditos, garagem de visitante
    J->>SH: volta pela mesma saída
    SH->>R: portal em s = 18,4 km
    R->>R: mesma estrada, s diminui, mesma ponte no mesmo lugar
    R->>MV: chega pela saída leste
```

- **Placas de distância** a cada 2 km, com o nome do próximo nó, calculadas por `s`.
- **Descoberta:** um destino entra no mapa quando se chega a ele, ou quando se passa pela primeira placa que o cita.
- **Mapa:** simples, com nós, rotas conhecidas e posição. Sem ícones por toda parte.

## Evitar deslocamento repetitivo

| Situação | Alternativa |
| --- | --- |
| Voltar para casa | A qualquer momento, no menu. Usa o amanhecer; encerra a viagem e paga o que foi ganho |
| Ir a um destino já descoberto | Viagem rápida gratuita da garagem até o portal desse bairro |
| Só quero a estrada | "Começar na saída", com as três opções, a partir da segunda sessão |
| Repetir um percurso | Reinício em até 2 s, sem sair do lugar |
| Comprar peça | Oficina pelo menu |

Viagem rápida não paga chegada. Dirigir até lá paga.

## Tarefas

| Id | Tarefa | Depende de | Esforço | Áreas |
| --- | --- | --- | --- | --- |
| T09.1 | **Feita.** Estados garagem, bairro, viagem e destino no fluxo do jogo | T02.7 | M | `src/app/` (novo) |
| T09.2 | **Feita.** Garagem com três vagas, câmera entre carros e saída | T09.1 | G | `src/opening/`, `src/camera/`, `src/render/garage/` (novo) |
| T09.3 | Bairro inicial com peças, colisão e marcação de via | T05.5, T07.2 | G | `src/world/places/` (novo), `assets-src/` |
| T09.4 | Saídas temáticas ligadas a trechos gerados | T09.3, T07.3, T04.3 | M | `src/world/places/` (novo) |
| T09.5 | Publicar a rota e montar Sunset Hills mínimo | T04.6, T09.4, T07.4 | M | `tools/world/`, `src/data/world/` (novos) |
| T09.6 | Mapa, placas, descoberta e viagem rápida | T09.5 | M | `src/ui/`, `src/game/` |
| T09.7 | Andares e elevador | T09.2, T10.4 | M | `src/render/garage/` (novo) |

## Riscos

| Risco | Resposta |
| --- | --- |
| Montar bairros à mão consome o projeto | Kit pequeno de peças, dois bairros e nada mais até M6 |
| Garagem com vários carros estoura memória | Limite de quatro completos e modelos simplificados |
| Bairro vira corredor que se atravessa com tédio | Limite de 60 a 90 s e "começar na saída" |
| Recursos visuais sem licença adequada | T07.2 vale também para peças de bairro |

## Critérios de aceite

- Do carregamento ao carro em movimento na rua: no máximo duas ações.
- Trocar de carro na garagem não gera quadro acima de 50 ms em EQ-A.
- Ida e volta completas sem tela de espera, com o mesmo conjunto de impressões nos dois sentidos.
- Uma pessoa que nunca jogou escolhe corretamente a saída do deserto olhando do mirante.
- Voltar para casa a partir de qualquer ponto leva até 5 s em EQ-A.

**Libera a etapa 10** com T09.2 definida; o segundo andar depende de T10.4.

## O que a próxima etapa pode assumir

- Há lugar físico para carros, compras e campeões.
- Destinos, descobertas e viagens produzem eventos com identificador.
