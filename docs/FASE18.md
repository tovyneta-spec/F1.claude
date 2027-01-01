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

Casi todos los choques ocurrían al adelantar en curva. Ahora un bot fuera de la trazada usa la velocidad de su propio carril, no empieza
un adelantamiento sin sitio y desiste si llega a la curva sin estar en paralelo. Una vuelta con 10 bots en las 52 provincias, antes → después:

| | Semilla 3 | Semilla 7 |
| --- | --- | --- |
| Segundos fuera de pista (suma) | 345 → 80 | 271 → 78 |
| Choques | 902 → 586 | 864 → 566 |
| Adelantamientos | sin medir → 142 | 259 → 158 |

El precio: adelantan menos.

Además, varios coches atascados juntos podían quedarse parados toda la carrera: ahora se recolocan en el primer hueco libre hacia atrás.

## Arreglos

- El público solo se oía en Sierra 125, y el confeti y los fuegos del podio solo salían allí. Ya están en todas.
- Los árboles lejanos se veían casi blancos a contraluz.

## Coste de dibujo

Media de 12 puntos de la vuelta, calidad media: Sierra 125, 203 llamadas y 1,59 M de triángulos; las cinco provincias medidas, 145–160 llamadas
y 1,25–1,34 M. Son cuentas de dibujo, no fotogramas por segundo: aquí no hay tarjeta gráfica.
