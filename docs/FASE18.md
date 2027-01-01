# Fase 18: ambientación de las provincias

Cuatro paisajes, según el tipo de provincia (`land` en `provincias.data.ts`). Se definen en `apps/client/src/render/landscape.ts`.

| Paisaje | Suelo | Vegetación | Horizonte | Propio |
| --- | --- | --- | --- | --- |
| Costa | Verde | Pinos piñoneros y encinas | Colinas bajas | Mar con playa, veleros, faro |
| Montaña | Verde intenso, laderas con bosque | Abetos | Picos nevados | Rocas, pueblos de tejado de pizarra |
| Meseta | Paja, con parcelas de cultivo | Encinas sueltas y chopos | Lomas secas | Molinos que giran, balas de paja |
| Isla | Ocre | Palmeras | Una gran montaña, mar alrededor | Rocas volcánicas, casas blancas, veleros |

- **El mar cae en su lado real:** norte en Cantabria, este en Valencia, sur en Granada. También en las de montaña con costa (Asturias, Gipuzkoa, Granada).
  El relieve y los pueblos son inventados.
- **Decoración automática:** jardines y banderines en las curvas y la recta, dos pantallas gigantes.
- **Sierra 125** ya no está en el selector; quien la tenía guardada pasa a Madrid, el circuito inicial. Sigue en `?pista=sierra` para pruebas.

## Bots

Casi todos los choques ocurrían al adelantar en curva. Ahora:

- Fuera de la trazada, un bot usa la velocidad de su propio carril, con más prudencia si tiene tres o más coches a menos de 35 m (la salida).
- No empieza un adelantamiento sin sitio, pero una vez lanzado lo termina.
- Si el otro ya ha metido el coche por dentro, el de fuera levanta y le deja la curva. También ante un jugador.

10 bots, sumas de todas las carreras: fase 17 → ahora.

| | 3 vueltas, 18 provincias, 3 semillas | 1 vuelta, 52 provincias, semilla 7 |
| --- | --- | --- |
| Adelantamientos | 327 → 348 | 259 → 238 |
| Choques | 1102 → 686 | 864 → 432 |
| Segundos fuera de pista | 540 → 319 | 271 → 146 |

Además, varios coches atascados juntos podían quedarse parados toda la carrera: ahora se recolocan en el primer hueco libre hacia atrás.

## Arreglos

- El público solo se oía en Sierra 125, y el confeti y los fuegos del podio solo salían allí. Ya están en todas.
- Los árboles lejanos se veían casi blancos a contraluz.

## Coste de dibujo

Media de 12 puntos de la vuelta, calidad media: Sierra 125, 203 llamadas y 1,59 M de triángulos; las cinco provincias medidas, 145–160 llamadas
y 1,25–1,34 M. Son cuentas de dibujo, no fotogramas por segundo: aquí no hay tarjeta gráfica.
