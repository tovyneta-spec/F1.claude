# Fase 2 · Físicas, pista de pruebas, teclado y telemetría

Estado: **pendiente de visto bueno**.

## Valores de referencia (tests automáticos, ±10 %)

Medidos con `npm test` en `tests/physics/reference.test.ts`. El coche es el del
archivo `config/car.config.ts`, con neumático medio a temperatura de trabajo.

| Prueba | Medido | Objetivo | Margen usado |
|---|---|---|---|
| 0-100 km/h | 2,40 s | 2,5 s | −4 % |
| 0-200 km/h | 4,53 s | 4,8 s | −5,6 % |
| Velocidad punta (sin DRS) | 339,7 km/h | 340 km/h | 0 % |
| Velocidad punta (con DRS, informativo) | 349,4 km/h | — | — |
| Frenada 200-0 km/h | 61,2 m | 65 m | −6 % |
| Curva lenta (radio 25 m, 82 km/h) | 1,93 g | 2 g | −3,5 % |
| Curva rápida (radio 130 m, 282 km/h) | 4,80 g | 4-5 g | dentro |
| Curva rápida (radio 160 m, 306 km/h) | 4,52 g | 4-5 g | dentro |

## Valores en tensión (explicación pedida en el documento)

**La frenada 200-0 y la curva lenta tiran en sentidos opuestos.**

Las dos dependen casi solo del agarre del neumático (μ), porque a 81 km/h la carga
aerodinámica es pequeña. Lo medí cambiando solo μ:

| μ | Curva lenta | Frenada 200-0 |
|---|---|---|
| 1,80 | 1,87 g (−6,5 %) | 62,3 m (−4 %) |
| **1,85 (elegido)** | **1,93 g (−3,5 %)** | **61,2 m (−6 %)** |
| 1,90 | 1,99 g (−0,5 %) | 59,8 m (−8 %) |
| 2,00 | 2,11 g (+5,5 %) | 57,6 m (−11 %, fuera) |

No hay un μ que clave las dos a la vez:

- Si la curva lenta da 2,0 g exactos, la frenada se queda a 1 m del límite del ±10 %.
- Si la frenada da 65 m exactos (μ ≈ 1,68, extrapolando la tabla), la curva lenta bajaría a unos 1,73 g, fuera del ±10 %.

He elegido μ = 1,85, que reparte el error entre las dos (−3,5 % y −6 %). Cumplir
las dos exactas exigiría inventar agarre extra a baja velocidad, que el coche real
no tiene. No lo he hecho.

Las demás referencias son compatibles entre sí.

## Qué hay

- **Modelo de vehículo** (`packages/physics`), TypeScript puro sin navegador.
  El neumático se calienta por deslizamiento y por flexión de la carcasa, y se
  enfría con el aire. Componentes:
  - Sólido rígido de 6 grados de libertad a 120 Hz fijos.
  - Suspensión por rueda con barras estabilizadoras.
  - Neumático con deslizamiento combinado, sensibilidad a la carga, temperatura,
    desgaste y tres compuestos.
  - Aerodinámica con carga, resistencia, DRS, rebufo y aire sucio.
  - Motor V10 con curva de par, corte a 19.000 rpm y cambios de 30 ms.
  - Embrague de salida.
  - Diferencial autoblocante.
  - Frenos con reparto.
  - Superficies: asfalto, piano, hierba y grava.
- **Ayudas** activadas por defecto e independientes:
  - ABS.
  - Control de tracción, que tiene en cuenta la elipse de fricción.
  - Control de estabilidad.
  - Cambio automático.
  - Trazada coloreada según la frenada.
- **Teclado:**
  - Dirección progresiva, con un límite según la velocidad calibrado con la física:
    con la tecla a fondo, la rueda llega justo al agarre máximo.
  - Acelerador y freno en rampa.
  - Teclas reconfigurables (se guardan en el navegador).
  - Tecla de volver a pista.
  - La capa de entrada está preparada para mando.
- **Pista de pruebas** de 4,6 km: recta de 2 km, horquilla con grava, curvas rápidas,
  chicane, cambio de rasante y curva peraltada de 8°.
- **Telemetría** (tecla T):
  - Gráficas de 10 s.
  - Diagrama g-g.
  - Carga, fuerzas, uso de agarre, temperatura y desgaste por rueda.
  - Grabación a CSV.
  - Botón «Banco de pruebas», que repite las pruebas de referencia dentro del navegador.
- **Cronometraje:** sectores con colores, vuelta válida o inválida.

## Tests (32)

- **Referencia:** los seis valores, más la comprobación de que el ESC no recorta el agarre lateral.
- **Estabilidad:**
  - Coche en reposo 10 s sin moverse.
  - Parado con freno en una pendiente del 15 %.
  - Salida suave.
  - Patinaje sin ayudas y bloqueo sin ABS.
  - Slalom.
  - Rampa y dirección progresiva del teclado.
  - El paquete de física no usa navegador ni Three.js.
- **Funciones:**
  - Rebufo y aire sucio.
  - Hierba y grava.
  - Compuestos, temperatura y desgaste.
  - Temperatura en uso real: tras tres vueltas, el medio trabaja a 99 °C
    a ritmo de carrera (ventana 100 ± 14) y a 81 °C a ritmo lento; en una
    recta larga a fondo apenas cambia.
- **Pista:**
  - El trazado cierra.
  - Materiales y peralte.
  - Vuelta con piloto automático: 80,1 s, sin salirse.
  - **Vuelta conduciendo solo con teclas digitales** (pulsar y soltar, 100 ms de reacción): 90,6 s, sin salirse. Pasa también con μ = 1,8 y μ = 1,9, así que no depende de un ajuste fino.

## Lo que no puedo comprobar desde aquí

En este entorno no hay tarjeta gráfica: las capturas se hacen con render por
software, a pocos fotogramas por segundo. Los fotogramas por segundo reales y la
sensación de conducción con tu teclado solo se pueden validar en tu ordenador:
`npm install`, luego `npm run dev`, y abrir http://localhost:5173.

## Pendiente para fases siguientes (no forma parte de esta)

- El coche provisional es de cajas a propósito. El coche procedural, las 10
  decoraciones y los 3 niveles de detalle son la fase 4.
- En parrilla se bloqueará la marcha atrás automática (`allowReverse = false`).

## Capturas

Hechas con render por software (sin tarjeta gráfica), con el piloto automático
(`?auto=1`) para llegar a cada curva.

| | |
|---|---|
| ![Parrilla](capturas/fase2/01-parrilla.jpg) | ![Telemetría](capturas/fase2/03-telemetria.jpg) |
| Salida, cámara exterior | Telemetría (T) a 212 km/h |
| ![Frenada](capturas/fase2/a-frenada-horquilla.jpg) | ![Horquilla](capturas/fase2/b-horquilla.jpg) |
| Llegando a la horquilla a 283 km/h | Horquilla con grava, 61 km/h |
| ![Chicane](capturas/fase2/c-chicane.jpg) | ![Peraltada](capturas/fase2/d-peraltada.jpg) |
| Chicane | Curva peraltada, cámara onboard, 2,9 g |
| ![Cockpit](capturas/fase2/e-curva-media-cockpit.jpg) | ![Pausa](capturas/fase2/06-pausa.jpg) |
| Cámara cockpit | Pausa: ayudas, compuesto y teclas |
