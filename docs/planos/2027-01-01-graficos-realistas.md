# Plano: gráficos realistas

Pedido do usuário: nove técnicas, com o máximo de realismo e beleza, sempre com o desempenho como foco. Este plano diz onde cada uma melhora a imagem **neste** jogo, quanto pode custar e como conferir.

## O que as fotos de hoje mostram

Vistas da versão 3447f6a em Ultra, 1080p, com o carro parado e a 160 km/h.

| Falha mais visível | Onde | Itens que resolvem |
| --- | --- | --- |
| A 160 km/h a imagem é igual à do carro parado: pista, árvores e raios das rodas congelados | todas as pistas | 9 |
| O piso da garagem reflete as lâmpadas, mas não reflete o carro que está em cima dele | garagem | 4 |
| Folhas com um lado quase preto, como papelão; nenhuma luz as atravessa | campo e floresta | 7 |
| Capim em tufos escuros e ralos sobre um chão claro de outra cor | campo | 2, 3 |
| O ar não tem presença: nenhum feixe entre as árvores, na boca do túnel ou no amanhecer | floresta, túnel, pátio | 8 |
| Pintura metálica lisa, sem os grãos de metal | carros de perto | 3 |
| Estrada vazia: nada passa perto do carro além do capim | campo e deserto | 1, 6 |

## Os nove itens

### 9. Desfoque de movimento por objeto

- **Hoje:** não existe.
- **Como se faz:** um mapa de velocidade por ponto e uma média ao longo dele, com o cuidado de não borrar o que está parado na frente ([Guertin, McGuire e Nowrouzezahrai](https://research.nvidia.com/sites/default/files/pubs/2013-11_A-Fast-and/Guertin2013MotionBlur-small.pdf), ~3 ms no artigo; [exemplo da NVIDIA](https://docs.nvidia.com/gameworks/content/gameworkslibrary/graphicssamples/opengl_samples/motionblurgl4gles3advancedsample.htm)). O Three.js só traz isso pronto no `WebGPURenderer` ([`VelocityNode`](https://threejs.org/docs/pages/VelocityNode.html)), que o [ADR-0006](../decisions/ADR-0006-renderizacao-webgl-pos.md) deixou de fora. Nas rodas o desfoque reto falha, porque o ponto anda em arco; a Unreal usa um [desfoque radial à parte](https://dev.epicgames.com/documentation/en-us/unreal-engine/using-radial-motion-blur-in-unreal-engine).
- **Aqui:** a velocidade sai da profundidade e das câmeras deste quadro e do anterior. Cada carro é uma **caixa** desenhada sobre essa imagem, que troca a velocidade dos pontos dentro dela pela do carro. Nenhum material muda e nenhuma malha é redesenhada. As rodas do jogador são cilindros que refazem a cor em arco, em volta do eixo.
- **Alternativa barata:** desfoque radial fixo a partir do centro da tela. Rejeitada: borra o próprio carro e tem cara de artificial.
- **Orçamento:** Média 0,9 ms, Ultra 1,3 ms (0,35 ms são a profundidade, que os itens 8 e 6 aproveitam).
- **Aceite:** a 160 km/h a pista perto corre, o carro do jogador fica nítido e sem contorno borrado, e os raios viram disco; parado, a imagem é igual à de hoje, ponto a ponto; o efeito é o mesmo a 30, 60 e 144 quadros por segundo.

### 4. Reflexões planares

- **Hoje:** só o mapa de ambiente, corrigido para o tamanho da sala na garagem.
- **Como se faz:** a cena desenhada de novo por uma câmera espelhada ([`Reflector`](https://threejs.org/docs/pages/Reflector.html)). Custa uma cena a mais e não borra em piso áspero.
- **Aqui:** no piso da garagem. As paredes e lâmpadas já estão no reflexo; faltam só os **carros**, então só eles são espelhados, em meia resolução, e o resto continua vindo do mapa. O reflexo é nítido junto ao pneu e se desfaz com a altura, conforme a aspereza do concreto.
- **Asfalto molhado:** o reflexo mais bonito de um jogo de carro, mas pista molhada com aderência de pista seca seria mentira. Fica para o fim, junto com a física ([ver abaixo](#fora-deste-plano-por-enquanto)). O asfalto seco não reflete o carro na vida real.
- **Alternativa barata:** reflexo em espaço de tela. Rejeitada: o lado do carro que o piso mostra não está na tela.
- **Orçamento:** Média 0,5 ms, Ultra 0,8 ms, só na garagem.
- **Aceite:** o carro aparece no piso, encostado nos pneus, sem descolar; a sombra aprovada não muda; nada aparece do lado de fora.

### 7. Dispersão de subsuperfície

- **Hoje:** não existe; as folhas recebem a mesma luz dos dois lados.
- **Como se faz:** nas folhas, a luz que entra por trás sai tingida do outro lado ([GPU Gems 3, cap. 16, a vegetação de Crysis](https://developer.nvidia.com/gpugems/GPUGems3/gpugems3_ch16.html); [aproximação da Frostbite](https://es.slideshare.net/colinbb/colin-barrebrisebois-gdc-2011-approximating-translucency-for-a-fast-cheap-and-convincing-subsurfacescattering-look-7170855)). São algumas contas por ponto.
- **Aqui:** árvores, capim e samambaias. Pele e cera, os usos famosos, não existem no jogo.
- **Orçamento:** 0,15 ms em qualquer qualidade (nenhuma leitura de textura a mais).
- **Aceite:** contra o sol as folhas acendem em verde-amarelado; a favor dele a cor quase não muda; a sombra continua valendo.

### 2. Instanciamento de GPU

- **Hoje:** já é usado em plantas, pedras, trânsito, fumaça e faíscas.
- **Aqui rende:** mais capim perto da câmera, com a cor da base igual à do chão, o que faz os tufos virarem um campo. [Ghost of Tsushima](https://gdcvault.com/play/1027214/contactUs) usa muitas folhas perto e poucas e largas longe.
- **Orçamento:** Média 0,3 ms, Ultra 0,6 ms no campo.
- **Aceite:** não se vê mais o chão liso entre os tufos a menos de 30 m; sem linha marcada onde o capim acaba.

### 8. Iluminação volumétrica

- **Hoje:** não existe; só a fusão do que está longe com o céu (`render/haze`).
- **Como se faz:** dar alguns passos pelo ar de cada ponto da tela, perguntando ao mapa de sombra se há sol ali, em meia resolução ou menos ([Killzone Shadow Fall](https://www.guerrilla-games.com/media/News/Files/GDC2014_Valient_Killzone_Graphics.pdf); [Lords of the Fallen](https://de.slideshare.net/BenjaminGlatzel/volumetric-lighting-for-many-lights-in-lords-of-the-fallen)). O truque de 2007, [raios a partir do sol na tela](https://developer.nvidia.com/gpugems/GPUGems3/gpugems3_ch13.html), só funciona com o sol dentro da imagem, e nas estradas ele fica atrás.
- **Aqui:** feixes entre as árvores, na boca do túnel e no amanhecer do pátio, pelos mapas de sombra que já existem. O efeito só pode escurecer ou acender de leve: a cena clara e lavada já foi rejeitada.
- **Orçamento:** Média 0,4 ms, Ultra 0,8 ms.
- **Aceite:** feixes visíveis na floresta; céu, contraste e cores médias da imagem mudam menos de 3%.
- **Resultado:** fica de fora. Com menos de 3% os feixes não se veem; mais fortes, acinzentam a floresta. Código na branch `feat/feixes-de-luz`.

### 3. Materiais PBR

- **Hoje:** todos já são PBR, com fotos no asfalto, solos e concreto, verniz na pintura e oclusão assada.
- **Aqui rende:** grãos metálicos na pintura, sob o verniz ([modelo em camadas](https://help.autodesk.com/cloudhelp/2016/ENU/mental-ray-docs/mr_docs/shaders/paint/paint.html)). Somem com a distância, porque [menores que um ponto da tela eles cintilam](https://help.maxon.net/r3d/3dsmax/en-us/Content/html/Shader+Flakes.html).
- **Feito**, com o halo das lâmpadas do túnel.
- **Orçamento:** 0,1 ms.
- **Aceite:** de perto a pintura tem brilho granulado; a 5 m e em movimento não há cintilação; só a pintura metálica muda (o G63 branco é sólido).

### 6. Simulação de partículas

- **Hoje:** fumaça, poeira e faíscas, animadas na placa de vídeo.
- **Aqui rende:** folhas secas que o carro levanta ao passar. Fumaça que se funde à lataria foi avaliada e rende pouco: ela já some junto ao piso e raramente encosta no carro.
- **Orçamento:** 0,1 ms.
- **Aceite:** folhas só onde há árvores, que seguem o vento do carro; zero custo parado.
- **Feito**, com a folha desenhada no shader: em movimento ela tem poucos pontos na tela, e uma foto não se distinguiria.

### 1. Geometria procedural

- **Hoje:** estrada, terreno, pontes, túneis e guarda-corpos já são gerados.
- **Aqui rende:** o que passa perto da janela e dá sensação de velocidade: postes de madeira com fios ao longo da estrada e balizadores na beira.
- **Orçamento:** 0,1 ms.
- **Aceite:** os fios ligam os postes sem quebrar nas curvas e no relevo, somem nas pontes e nos túneis, e poste tem corpo físico.
- **Feito**, com postes de concreto e sem balizadores.

### 5. Cinemática inversa

- **Hoje:** não existe, e **não há nada na tela que a use**. As rodas já seguem a suspensão; os modelos não têm braços de suspensão nem motorista, e por fora os vidros são quase espelhos.
- **Onde renderia:** um motorista com as mãos no volante, visto na câmera interna ([duas juntas resolvidas por trigonometria](https://docs.unrealengine.com/4.26/en-US/AnimatingObjects/SkeletalMeshAnimation/NodeReference/SkeletalControls/TwoBoneIK), custo de processador desprezível). Precisa de um modelo de pessoa com esqueleto, e um corpo gerado por código teria cara de artificial.
- **Decisão:** depende de o usuário aprovar o download de um modelo. Não entra sem isso.

## Ordem

Ganho visual sobre custo, e primeiro o que não toca os arquivos da tunagem.

| Ordem | Entrega | Itens | Média | Ultra | Opção em Esc > Vídeo |
| --- | --- | --- | --- | --- | --- |
| 1 | Desfoque de movimento | 9 | 0,9 | 1,3 | Desfoque de movimento |
| 2 | Piso da garagem com reflexo | 4 | 0,5 | 0,8 | Reflexos |
| 3 | Vegetação viva | 7, 2 | 0,4 | 0,7 | Vegetação (já existe) |
| 4 | Feixes de luz | 8 | 0,4 | 0,8 | Feixes de luz |
| 5 | Pintura metálica | 3 | 0,1 | 0,1 | — |
| 6 | Beira da estrada e folhas | 1, 6 | 0,2 | 0,2 | Vegetação |
| — | Motorista | 5 | — | — | espera aprovação |

Valores em ms de placa de vídeo por quadro (RTX 3050, 1080p). Teto de todos juntos: o pior lugar, o túnel ou a floresta, abaixo de 11 ms em Ultra e de 8 ms em Média. Baixa não recebe nenhum efeito pago.

## Como medir

- `tools/perf/bench.mjs` em Média e Ultra, a versão nova contra a `master`, uma de cada vez e na mesma hora. O teste mede com o carro parado, e o desfoque só trabalha em movimento: ele ganha uma medida em velocidade.
- Fotos da mesma vista antes e depois, com a M4 e o G63.
- Console sem erro novo, e nenhum shader compilando depois da abertura.

## Arquitetura

O desfoque e os feixes leem a profundidade da cena, que hoje é descartada. Ela só é guardada quando um dos dois está ligado. A cadeia de `render/PostProcessing` ganha um passo entre a cena e o halo; o renderizador e o formato dos alvos não mudam, então não há ADR novo.

## Fora deste plano, por enquanto

- **Pista molhada:** muda aderência, frenagem e assistências; precisa de decisão do usuário.
- **Oclusão em espaço de tela:** o usuário já recusou sombra de contato artificial sob o carro.
