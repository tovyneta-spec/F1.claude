# Fase 14: público en 3D

El trazado, las físicas y la red no cambian. Todo está en `apps/client/src/render/track/crowd.ts`.

| Elemento | Antes | Ahora |
|---|---|---|
| Personas cercanas | Siluetas planas | Cuerpos en 3D con cinco aspectos y posturas; ropa, piel y altura distintas |
| Personas lejanas | Cuatro dibujos vistos siempre de frente | Las mismas personas 3D, dibujadas desde 8 ángulos: el cambio de cerca a lejos no salta |
| Gradas | Todos de pie, muchos de espaldas a la pista | Sentados en su butaca; más de la mitad se levanta y anima cuando se acerca un coche |
| Zonas de fans | Gente repartida al azar | Quien vende, quien compra, gente sentada a las mesas y gente mirando la pista |
| Podio | Sin reacción | El público celebra mientras dura |

- Alta: hasta 700 personas en 3D a 42 m. Media: 260 a 28 m. Si no caben, el radio se encoge.
- Baja: solo siluetas, con el mismo aspecto y la misma animación.

## Rendimiento

Coste relativo por fotograma, sin gráfica, a 640×360. Compara versiones; no son FPS.

| Punto | Fase 13 | Fase 14 |
|---|---|---|
| Recta de gradas, media | 407 ms | 371 ms |
| Recta de gradas, alta | 1.243 ms | 1.173 ms |
| Resto de la pista, baja (dos puntos) | 113 / 138 ms | 140 / 120 ms |

Las diferencias entran en el margen de la medida: el coste queda igual.

## Límites

- Hay cinco aspectos; el resto de la variedad sale del color, la altura y el giro.
- Las caras son sencillas (ojos o gafas, nariz): desde el coche no se aprecian.
