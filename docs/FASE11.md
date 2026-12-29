# Fase 11: modo principiante

El juego se abre en **Principiante**. El nivel se cambia en el menú o en Ajustes > Conducción.
En **Experto** el coche y las físicas son los de siempre, con las ayudas que elija cada uno.

## Qué hace el modo principiante

| Ayuda | Cómo funciona | Archivo |
|---|---|---|
| Frenada automática | El coche no supera la velocidad segura de cada curva, aunque no se suelte el gas. Sale un aviso cuando frena | `packages/track/src/coach.ts` |
| Apoyo de dirección | Solo si el coche va a salirse en menos de un segundo: empuja un poco el volante hacia dentro | `coach.ts` |
| Dirección más suave | Las teclas giran más despacio | `config/car.config.ts`, `beginner` |
| ABS, tracción, estabilidad, cambio automático y trazada | Siempre puestos; tracción y estabilidad actúan antes | `beginner` |
| Hierba y grava | Más agarre y menos freno | `beginner` |
| Rescate | Tras 2,5 s atascado o del revés, el coche vuelve solo a la pista, si no hay otro encima | `coach.ts` |

La línea del suelo se pone roja donde frena esta ayuda, no donde frenaría un experto.

## Además

- **Vuelta guiada**: botón del menú. Una frase cada vez, en el momento en que hace falta.
- **Bots «Muy fácil»**: vuelta de unos 120 s (los fáciles, 103 s). Los que van por delante de todos los
  jugadores levantan el pie, más cuanto más lejos están. Es la dificultad inicial de las salas que crea un principiante.
- **Regla de sala «Modo principiante»**: el anfitrión puede prohibirlo.
- El récord de contrarreloj es común a los dos niveles. El modo principiante es más lento en asfalto,
  y salirse sigue anulando la vuelta.

## Comprobaciones

- `tests/track/beginner.test.ts`: un novato simulado que nunca suelta el gas ni frena, reacciona tarde y
  gira a toques completa la vuelta en unos 115 s sin chocar. Con las mismas manos, en experto se sale y choca.
- `tests/ai`: ritmo de «Muy fácil» y espera al jugador.
- `tools/e2e/principiante.cjs`: el mismo novato, con teclas en el navegador, corre contra 5 bots «Muy fácil».
- `final.cjs`: 4 jugadores y 6 bots terminan. Antes falló una vez porque el piloto automático de las pruebas
  se quedaba empotrado y no sabía volver a la pista (muy probablemente, lo mismo que en la fase 10). Ya vuelve solo.

## Límites

- El novato simulado no es una persona: falta que lo pruebe alguien que no haya jugado.
- La frenada automática mira las curvas, no los coches: con el gas pisado se puede embestir al de delante.
  En dos pruebas de carrera, el novato acabó segundo (con un toque en T1 que lo dejó fuera un 7 % del tiempo) y primero, sin salirse.
- El apoyo de dirección corrige, no conduce: sin girar, el coche se sale.
- «Muy fácil» no espera a quien va más de media vuelta por detrás.
