# Plano: som direcional e acústica por câmera

- **Status:** etapas 1 a 3 feitas em 2027-01-01; as demais, previstas
- **Base:** [ADR-0007](../decisions/ADR-0007-audio-veicular.md), itens 3, 4 e 7

## O que o jogador ganha

1. O motor soa na frente do carro e o escapamento, atrás: girar a câmera muda o que se ouve.
2. Cada câmera tem a própria acústica: aberta por fora, motor em cima de você no capô, abafada na cabine.
3. Batidas e raspagens soam do lado em que encostaram.

## Referências

- **Gran Turismo 7:** grava admissão, cofre do motor, cabine e escapamento em separado e posiciona cada um conforme a câmera; o som interno é tratado à parte ([GTPlanet](https://www.gtplanet.net/polyphony-digital-explains-how-gran-turismo-7-engine-sounds-work-reveals-lotus-evora-and-amg-one-20260925/)).
- **BeamNG:** motor e escapamento são duas camadas, com filtro de cabine por carro, conferidas nas câmeras externa, do capô e interna ([documentação](https://documentation.beamng.com/modding/vehicle/sections/sounds/engine_audio/)).
- **Cabine real:** a parede corta-fogo barra sobretudo os agudos; graves de 20 a 200 Hz chegam pela estrutura ([revisão](https://journals.pan.pl//Content/110274/PDF/aoa.2019.126366.pdf)).

Os números (cortes, níveis, distâncias) são nossos, acertados por medição: nenhuma fonte pública traz os de um jogo.

## Como funciona

| Som | Lugar | Por fora | Capô | Cabine |
| --- | --- | --- | --- | --- |
| Motor (médios e agudos da gravação) | cofre | abafado por trás | o mais forte | corte em 1.700 Hz |
| Escapamento (graves e estalos) | traseira | abafado pela frente | fraco, corte em 1.600 Hz | corte em 750 Hz |
| Pneus | cada eixo | pela distância | dianteiros mais fortes | corte em 1.500 Hz |
| Vento e piso | em volta | aberto | mais forte | corte em 1.500 Hz |

A cabine soma uma ressonância em 85 Hz e reflexões de 80 ms.

**Por que não HRTF:** ele distingue frente e trás em fones, mas muda o timbre e custa uma convolução por som. O lado pelo estéreo e a frente e trás pelo abafamento funcionam em fones e caixas.

## Etapas

1. **Palco sonoro** (`audio/SoundStage`, `audio/SoundSource`): lugar, distância e abafamento. Feita.
2. **Motor e escapamento separados**, a partir da mesma gravação; estalos só atrás. Feita.
3. **Acústica da cabine** (`audio/CabinAcoustics`) e lado das batidas. Feita.
4. **Carros do trânsito:** motor simples, com efeito Doppler ao passar. Depende dos modelos definitivos.
5. **Túneis, pontes e muros:** reflexão do ambiente pelo piso e pelas paredes próximas. Depende do mapa.
6. **Gravações próprias** de admissão, escapamento e cabine no lugar da divisão por filtro; motor do G63.
