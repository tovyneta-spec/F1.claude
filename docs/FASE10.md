# Fase 10: ambientación de Sierra 125

Lleva al juego la imagen de concepto: túnel de cristal bajo el Río Espejo, Invernadero Invertido en
la salida de boxes y un parque alrededor de toda la vuelta. El trazado, sus cotas y las físicas no cambian.

## Qué hay

| Elemento | Dónde | Archivo |
|---|---|---|
| Río Espejo y túnel de cristal: acuario con peces y reflejos de luz, bocas con cascadas y rótulo | Entre T8 y T9 | `river.ts` |
| Invernadero Invertido: carril que serpentea bajo cristal, árboles colgados, flores gigantes y estanques | Salida de boxes | `greenhouse.ts` |
| Reloj gigante (marca la hora del ordenador), hotel, anillo de luz, torre trofeo, árbol de luces, noria | T1, recta, T7, T5, T10 y T8 | `park.ts` |
| Globos cautivos, drones de cámara, camiones de comida, puestos y zonas de fans | Toda la vuelta | `park.ts` |
| Arcos LED, pasarelas de público, torres de luz y paneles con nombres ficticios | Toda la vuelta | `park.ts` |
| Jardines con la paleta de cada sector | Detrás de las barreras | `park.ts` |
| Siete gradas más, con velas u ondas de cubierta | T2, T5, T7, T9, T11, T13 y T17 | `facilities.ts` |
| Fuegos artificiales y confeti | Meta, desde que llega el primero hasta volver a la sala | `park.ts` |

## Lo que afecta a la conducción

- **Los muros del túnel están a 10 m del eje** (antes, a 20,5 m), con escapatoria de asfalto. La
  transición empieza unos 55 m antes de la boca. Es un dato del circuito común a cliente y servidor.
- El río cruza por encima en una loma: la pista no sube ni baja.
- Arcos y pasarelas se apoyan detrás de las barreras y dejan más de 7 m libres.
- La salida de boxes es decorado: una valla cierra el carril junto al muro. Las paradas no forman parte del juego.

## Rendimiento

Llamadas de dibujo con 10 coches (`tools/screens/llamadas.cjs`; parrilla, T1 y T5):

| Calidad | Previsto | Fase 9 | Fase 10 |
|---|---|---|---|
| Alta | < 400 | 335-750 | 750-770, medido antes del último ajuste |
| Media | < 250 | 356 / 182 / 175 | 391 / 368 / 232 |
| Baja | < 150 | 150-162 | 191 / 145 / 158 |

- La ambientación sube el coste, y las tres calidades superan lo previsto con muchos coches juntos.
- Media solo da sombra al túnel, al invernadero y a los hitos; baja, a nada del parque.
- Los FPS reales no se pueden medir en este entorno, que no tiene gráfica.

## Comprobaciones

- 95 tests automáticos.
- `final.cjs`: 4 jugadores y 6 bots completan la carrera a través del túnel, sin desconexiones y con el mismo podio.
- `estados.cjs`: correcto. `bots.cjs`: correcto en la segunda ejecución. En la primera, el piloto
  automático de una jugadora no llegó a meta y no quedó registrado dónde se paró. La prueba ya anota ese dato.
