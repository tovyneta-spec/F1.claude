# Fase 13: edificios, puestos y pilotos realistas

El trazado, las físicas y la red no cambian.

| Elemento | Antes | Ahora | Archivo |
|---|---|---|---|
| Boxes | Bloque liso con puertas pintadas | 33 garajes con fondo, ruedas, carros y luces; persianas a distinta altura; balcón, cristalera que refleja el cielo y rótulo de cada equipo | `render/track/pits.ts` |
| Gradas | Escalones de color | Butacas una a una, pasillos, barandilla y cubierta con vigas en celosía | `render/track/facilities.ts` |
| Camiones y puestos | Cajas de color | Carrocería redondeada, ruedas, ventana con género, toldo ondulado, carteles, mesas y sombrillas | `render/track/stalls.ts` |
| Pilotos del podio | Cápsulas unidas | Cuerpo por secciones, mono con pliegues, guantes con dedos, botas y casco brillante | `render/podium.ts` |
| Desgaste | Color plano | Chorretones y polvo en boxes, gradas y parque (alta y media) | `render/pbr.ts` |
| Velocidad | Imagen siempre nítida | Desenfoque de movimiento de cámara; los coches quedan nítidos | `render/motionBlur.ts` |

- El desenfoque actúa en alta y media, y se quita en Ajustes > Gráficos. Usa una obturación fija de 1/90 s: el efecto no depende de los FPS.
- En baja, las gradas conservan los escalones de color, sin butacas.
- Corregido: los puestos de las zonas de fans daban la espalda a la pista.

## Rendimiento

Coste relativo por fotograma, sin gráfica, a 640×360 y en dos puntos de la pista. Compara versiones; no son FPS.

| Calidad | Fase 12 | Fase 13 |
|---|---|---|
| Baja | 148 / 139 ms | 113 / 138 ms |
| Media | 258 / 326 ms | 280 / 303 ms |
| Alta, con desenfoque | 884 / 943 ms | 992 / 1.033 ms |

Las diferencias de menos de un 10 % entran en el margen de la medida.

## Límites

- El público sigue siendo siluetas planas: de cerca, en las zonas de fans, se nota.
- El desenfoque trata los rivales como nítidos, sin el rastro de su propio movimiento.
