# Fase 5 · Circuito Sierra 125

Objetivo (PLAN §4 y §9): el circuito completo, con superficie, barreras, límites de
pista, trazada ideal y entorno.

## Cambio respecto al plan

El trazado de 15 curvas del PLAN §4.2 queda **sustituido por tu plano**
([sierra-125-decoracion-integral.svg](diseno/sierra-125-decoracion-integral.svg)).
El trazado sale del propio dibujo: se lee la curva del SVG y se escala.

| | Plano | Juego |
|---|---|---|
| Curvas | 18 (T1-T18), 6 sectores temáticos | Las mismas, en el mismo orden y sentido (horario) |
| Longitud | Sin escala | 5.100 m (la del plan) |
| Desnivel | No indicado | 27 m, entre 8 y 35 m de cota (elegido por mí; el punto alto está en T13) |
| Ancho | No indicado | 12 a 15 m (15 en la recta de meta) |

Diferencias con el dibujo:

- **T18**: a esa escala, la horquilla salía con 6 m de radio y un monoplaza no la puede
  tomar. Se ha abierto hasta 21,5 m; el resto del trazado se conserva.
- **Pantallas LED**: en su punto del plano las taparía el edificio de boxes. Una va sobre
  la cubierta de boxes y la otra junto a la barrera, a la misma altura de la recta.
- **Plaza a cuadros, jardines y banderines** que caían en la escapatoria, en la grada o en
  el carril de boxes se han apartado lo justo.
- El plano no tiene una segunda recta larga: el DRS 2 (T8-T10) mide unos 285 m. El
  adelantamiento principal es la frenada de T1.

## Qué hay

- **Trazado** (`packages/track/src/circuit.ts` y `pathLayout.ts`): todo son datos (curvas,
  escapatorias, pianos, peralte, cotas, sectores, DRS, atajos y decoración).
- **Trazada ideal** (`racingLine.ts`): mínima curvatura, con perfil de velocidad según el
  agarre y la carga aerodinámica. La usan la línea de color y el piloto automático.
- **Barreras con choque físico** (`packages/physics/src/barrier.ts`): muelle, rebote y
  rozamiento en 8 puntos de la carrocería. El neumático absorbe; el hormigón rebota.
- **Límites y atajos** (`timing.ts`): cuatro ruedas fuera anulan la vuelta y avisan. En
  T10-T11 y T13-T15, además, +3 s si se gana tiempo respecto a tu mejor paso limpio
  (o al ideal + 5 %, si aún no tienes ninguno).
- **Entorno** (`apps/client/src/render/track/`):
  - Pianos, grava, escapatorias, goma en las frenadas, parrilla, vallas y muros.
  - Boxes (solo decorado: las paradas están fuera del alcance), portal de meta y semáforo.
    El semáforo está apagado; se enciende con la salida (fase 7).
  - Gradas con público animado, carteles de 300/200/100 m y placas T1-T18.
  - Árboles con impostores lejanos y sierra de fondo.
  - Los 6 sectores del plano: Llegada, Cantil (piedra y luz cálida), Ola (cinta LED y
    velas), Cresta (paneles de montaña y tótem cóndor), Terraza (gradas ajardinadas) y
    Viento (rotores y corredor de luces). Además, 18 jardines, 19 banderines y 5 esculturas.
- **Luz**: atardecer con sombras en cascada, niebla y, según `?calidad=`:

  | | alta (por defecto) | media | baja |
  |---|---|---|---|
  | Sombras | 3 × 4096 | 2 × 2048 | 1 × 1024 |
  | Efectos | Oclusión, bloom, SMAA, gradación | Bloom, SMAA | FXAA |
  | Resolución | 100 % | 85 % | 75 % |
  | Público y árboles | 100 % | 60 % | 30 % |

## Comprobaciones

| Prueba | Resultado |
|---|---|
| Vuelta en el navegador con piloto automático | 1:44,5, válida, sin salirse |
| Vuelta desde parado con piloto automático (test) | 106,3 s, punta 294 km/h, 0 s fuera |
| Vuelta solo con teclas (test, reacción de 100 ms) | 120,4 s, 0 s fuera |
| Vuelta ideal teórica: trazada / eje de la pista | 95,7 s / 109,0 s |
| Muro de hormigón a 270 km/h y 20° | Rebota y sigue, sin atravesar ni volcar |
| Neumáticos de frente a 250 km/h (T1) | Casi parado, sin atravesar ni volcar |
| Dos navegadores en red (100 ms, 2 % de retrasos) | Sin cortes ni errores; el rival se ve a 0,4-0,6 m de su sitio (mediana) |
| Carga de la página | 3 s aquí (antes 56 s) |

**Presupuesto de dibujo**, medido en 12 puntos de la vuelta, sin rivales:

| | Llamadas | Plan | Triángulos | Plan |
|---|---|---|---|---|
| Alta | 177-480 | < 400 | 1,5-2,3 M | ~1,5 M |
| Media | 102-251 | < 250 | 0,7-1,0 M | — |
| Baja | 69-179 | < 150 | 0,43-0,58 M | ~0,4 M |

Se pasa del plan en algunos puntos (la recta y los sectores con más árboles). Incluye
sombras y oclusión, que dibujan la escena varias veces.

## Fallos encontrados y corregidos

- **Rectángulos negros en pantalla**: el brillo del carbono del coche (fase 4) dividía por
  cero en algunos píxeles y el bloom lo extendía. Corregido en el sombreador y en las UV.
- **Consulta de pista lenta** lejos del asfalto: once veces más rápida.
- **Línea blanca a trozos** donde cambia el peralte: el asfalto se dibuja ahora en 6 franjas.

## Pendiente y límites

- **No puedo medir FPS reales** (sin GPU). Prueba `?calidad=alta`, `media` y `baja` en tu
  equipo y dime cómo va.
- La **detección automática de calidad** y la **resolución dinámica** (PLAN §5) no están
  hechas. Propongo hacerlas en la fase 6 con el HUD.
- **T10 exige frenar pronto**, saliendo de T9 aún girado: el conductor simulado se iba a la
  grava si frenaba tarde (2,5 g) y la hace bien frenando a 1,8 g.
- **Red**: el error al dibujar al rival era de 0,13 m en la pista de pruebas y aquí es de 0,4-0,6 m.
  Con este mismo código, la pista antigua sigue dando 0,13 m, así que viene del circuito: tiene
  muchas más curvas. Medido a 7 FPS (sin GPU). Lo revisaré en la fase 7, antes de correr juntos.
- El **minimapa** llega con el HUD (fase 6).

## Capturas

En [docs/capturas/fase5](capturas/fase5): el plano junto a la planta del juego, la vuelta
completa, los sectores y los límites de pista. Para repetirlas, con `npm run dev` en marcha:

```bash
node tools/screens/vuelta.cjs "http://localhost:5173/?auto=1&calidad=media" capturas
```
