# Linha de base de desempenho — 2026-12-30

Tarefa T01.2 do [planejamento](../planejamento-jogo/01-diagnostico-e-referencias.md#tarefas), com o medidor do modo de desenvolvimento (F2). Só o equipamento EQ-A foi medido; EQ-B (vídeo integrado) depende de haver um aparelho.

- **Equipamento:** EQ-A, i5-13420H com RTX 3050 6 GB, Windows 11, Chrome sem janela, 1920 × 1080, qualidade Média, resolução inteira.
- **Cenário:** pista de prova (na época, `?pista=prova`; saiu do jogo em 2027-01-02), câmera externa, cerca de 5 s por medida (~300 quadros), depois do carregamento. Linhas de depuração do modo dev desligadas.
- **Limite:** o quadro segue o monitor (~14,7 ms). Com folga, a placa reduz a frequência, então o tempo de GPU aqui é maior que o de uma placa em plena carga: serve para comparar medições feitas do mesmo jeito, não como custo mínimo.

Valores em ms: mediana / p95 / p99.

| Carro | Cenário | Quadro | CPU total | Física | Desenho (CPU) | GPU | Maior quadro |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M4 | Parado | 14,7 / 15,4 / 16,2 | 1,8 / 3,1 / 4,7 | 0,2 / 0,3 / 0,4 | 1,5 / 2,7 / 4,2 | 7,3 / 9,2 / 10,4 | 16,8 |
| M4 | Reta a partir de 180 km/h | 14,6 / 15,3 / 15,7 | 2,3 / 4,1 / 5,2 | 0,5 / 0,9 / 1,4 | 1,6 / 3,3 / 4,8 | 7,2 / 9,3 / 10,9 | 16,8 |
| M4 | Queima de pneu com fumaça | 14,6 / 15,2 / 15,5 | 1,6 / 4,0 / 4,7 | 0,2 / 0,3 / 0,5 | 1,3 / 3,6 / 4,5 | 7,3 / 9,2 / 10,4 | 15,9 |
| G63 | Parado | 14,7 / 15,6 / 16,3 | 2,4 / 3,2 / 4,0 | 0,2 / 0,3 / 0,5 | 2,1 / 2,9 / 3,7 | 7,6 / 9,2 / 11,2 | 16,7 |
| G63 | Reta a partir de 180 km/h | 14,6 / 15,4 / 15,8 | 2,9 / 4,4 / 5,2 | 0,6 / 0,9 / 1,1 | 2,2 / 3,6 / 4,2 | 7,7 / 9,5 / 11,3 | 16,2 |
| G63 | Queima de pneu com fumaça | 14,7 / 15,7 / 16,3 | 2,3 / 4,0 / 5,2 | 0,2 / 0,4 / 0,6 | 2,0 / 3,7 / 4,8 | 4,3 / 9,2 / 10,9 | 16,7 |

Chamadas de desenho: 123 (M4) e 148 (G63). Triângulos, somando sombras e passes de imagem: 439 mil e 476 mil. Memória JavaScript: 45 a 55 MB.

**Contra os [orçamentos](../planejamento-jogo/02-fundamentos-da-simulacao.md#orçamentos-iniciais):** quadro, chamadas, triângulos e memória cabem. Física e desenho cabem na mediana; na reta, o p99 da física (1,1 a 1,4 ms) passa um pouco de 1 ms. A GPU cabe na mediana e passa de 8 ms no p95, com a ressalva da frequência reduzida.

Os cenários de estrada (CM2, CM4 a CM6) entram quando houver estrada gerada.
