# Trânsito distante e custo da imagem — 2027-01-01

Medido com `tools/perf/bench.mjs` (jogo compilado, EQ-A: RTX 3050 6 GB, Chrome sem janela, 1920 × 1080, resolução inteira, carro parado no mesmo ponto).

| Cenário | Qualidade | Placa de vídeo (ms) | Chamadas | Mil triângulos |
| --- | --- | --- | --- | --- |
| patio | Média | 3,4 → 2,2 | 136 → 127 | 387 → 371 |
| campo | Média | 4,5 → 3,4 | 194 → 183 | 726 → 705 |
| deserto | Média | 4,0 → 2,9 | 182 → 173 | 605 → 581 |
| floresta | Média | 7,1 → 4,8 | 217 → 203 | 889 → 836 |
| rodovia | Média | 4,5 → 3,4 | 227 → 223 | 1207 → 926 |
| floresta | Alta | 10,8 → 7,1 | 217 → 203 | 1158 → 1075 |

Dirigindo, o processador ficou igual (mediana de 3 ms por quadro, 20% ocupado, nenhuma função acima de 1%) e nenhum quadro passou de 30 ms.

## O que mudou

| Mudança | Efeito |
| --- | --- |
| Não juntar as amostras da profundidade, que ninguém lê | −0,35 ms em toda cena |
| Bloom somado no passe de saída, não no alvo com MSAA; desfoque com metade das leituras | −0,45 ms em toda cena |
| Um alvo de cena em vez de dois alternados | cerca de 100 MB a menos de memória de vídeo em 1080p (calculado, não medido) |
| Piso desenhado depois de carros e árvores | −0,2 a −0,4 ms na floresta |
| As duas cascatas de sombra de longe em rodízio, uma por quadro | um mapa a menos por quadro |
| Folhas e terra com a luz média do céu no lugar do reflexo | −0,4 ms na floresta |
| Trânsito: nível simples além de 120 m, fora da tela não é desenhado, some no ar entre 380 e 500 m | −280 mil triângulos na rodovia |

## O que foi testado e não compensou

- **Ordenar as plantas por distância:** mesma placa de vídeo e 0,5 a 1 ms a mais de processador no pico; desfeito.

## Como repetir

Ver o cabeçalho de `tools/perf/bench.mjs`. Uma medição de cada vez: com outro navegador aberto medindo junto, aparecem quadros de 50 a 70 ms que não existem no jogo.
