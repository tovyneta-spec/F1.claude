# Fase 1 — Plan técnico, estructura y riesgos

Proyecto: juego de carreras online de monoplazas V10 en el navegador.
Estado: **aprobado el 2026-12-27** con las opciones por defecto:
- Alojamiento: Fly.io, un único servidor Node para la web y el WebSocket.
- Velocidad punta de referencia: 340 km/h **sin DRS**.
- Nombre visible del juego: **Sierra 125** (el repo sigue siendo `f1.claude`).
- GitHub Actions con los tests: sí. Penalización de +3 s por atajo con ganancia: sí.

---

## 1. Decisiones de arquitectura

| Tema | Decisión | Motivo |
|---|---|---|
| Lenguaje y build | TypeScript estricto, Vite, monorepo con *npm workspaces* | Un solo repo, tipos compartidos entre cliente, servidor, bots y tests |
| Render | Three.js con **WebGLRenderer (WebGL2)** | WebGPU en Three.js aún da sorpresas en Safari y en gráficas integradas; WebGL2 es estable en ambas plataformas objetivo |
| Postproceso | Librería `postprocessing` (pmndrs) | Combina pases en un único shader: más barato que el `EffectComposer` de Three |
| Físicas | Motor de vehículo propio, TS puro, sin Three.js ni DOM | Lo exige el documento; se ejecuta igual en el navegador, en Node (tests) y en el equipo del anfitrión (bots) |
| Paso de físicas | 120 Hz fijos con acumulador; render interpolado entre los dos últimos estados | Desacopla FPS y físicas; el coche se siente igual a 30 o a 144 FPS |
| HUD y menús | DOM + CSS encima del canvas | Texto nítido a cualquier resolución, animaciones baratas, fácil de pulir |
| Sonido | Web Audio API con **AudioWorklet** para el motor | Síntesis en tiempo real sin muestras, fuera del hilo principal |
| Red | Node.js + `ws`; JSON en la sala de espera, **binario** (ArrayBuffer) en carrera | ~60 bytes por coche y mensaje; 10 coches a 30 Hz ≈ 18 KB/s por jugador |
| Tests | Vitest (físicas, pista, red), Playwright (dos navegadores, capturas) | Ya hay Chromium y Playwright en el entorno |

### Estructura del repositorio

```
f1.claude/
├─ config/
│  └─ car.config.ts        ← ÚNICO archivo con todos los parámetros del coche
├─ packages/
│  ├─ physics/             ← TS puro: chasis, suspensión, neumático, motor,
│  │                         caja, diferencial, frenos, aero, ayudas
│  ├─ track/               ← TS puro: spline del circuito, consultas de
│  │                         superficie, sectores, límites, trazada ideal
│  ├─ ai/                  ← TS puro: bots (piloto sobre las mismas físicas)
│  └─ shared/              ← protocolo de red, matemáticas, reloj, tipos
├─ apps/
│  ├─ client/              ← Vite + Three.js: render, modelo del coche,
│  │                         malla del circuito, HUD, cámaras, audio,
│  │                         entrada, cliente de red
│  └─ server/              ← Node + ws: salas, salida, vueltas, posiciones,
│                            resultados, relevo de anfitrión
├─ tools/
│  ├─ photobooth/          ← capturas automáticas del coche (5 vistas)
│  ├─ benchmark/           ← vuelta grabada con 10 coches; informe de FPS
│  └─ netsim/              ← retardo, variación y paquetes retrasados
├─ tests/
│  ├─ physics/             ← valores de referencia (±10 %)
│  └─ e2e/                 ← dos navegadores contra el servidor
└─ docs/
```

Regla de dependencias: `physics`, `track` y `ai` no importan nada de `client`
ni del navegador. Un test lo comprobará (un *lint* de imports).

---

## 2. Físicas del coche

### 2.1 Modelo

- **Chasis**: sólido rígido en 3D (6 grados de libertad), Euler semiimplícito a 120 Hz.
- **Suspensión**: cuatro esquinas independientes con muelle, amortiguador y barra
  estabilizadora. El contacto de cada rueda se calcula consultando la superficie
  del circuito (altura, normal y material) bajo la rueda. Rueda sin masa propia:
  muelle de suspensión y rigidez vertical del neumático en serie. Así no aparece
  una oscilación de 20 Hz que a 120 Hz daría problemas.
- **Ruedas y transmisión**: el giro de las ruedas, el diferencial y el motor se
  integran con **4 subpasos internos** dentro de cada paso de 120 Hz. Las ruedas
  tienen poca inercia y un neumático muy rígido: sin subpasos vibran o se vuelven
  inestables. El resto del coche sigue a 120 Hz.
- **Neumático**: Pacejka simplificado (B, C, D, E) longitudinal y lateral.
  - Deslizamiento combinado con el vector de deslizamiento normalizado.
  - Sensibilidad a la carga: el coeficiente de agarre baja con la carga vertical.
  - Longitud de relajación, para que el coche no tiemble parado o a baja velocidad.
  - Temperatura con un nodo por neumático: se calienta con la energía de
    deslizamiento y se enfría con el aire. Ventana óptima según el compuesto.
  - Desgaste proporcional a esa misma energía; reduce el agarre.
  - Tres compuestos: blando (más agarre, más desgaste, se calienta antes), medio y duro.
- **Superficies**: asfalto 1,00 · piano ≈0,90 (y vibración) · hierba ≈0,55 ·
  grava ≈0,45 más resistencia a la rodadura alta, que frena el coche.
- **Aerodinámica**: carga y resistencia ∝ v², con reparto delante/detrás y algo
  de sensibilidad a la altura. **DRS**: menos Cl y Cd en el alerón trasero.
  **Rebufo**: cono detrás de cada coche. Dentro, menos resistencia y también
  menos carga (aire sucio). Las posiciones de los otros coches entran en el
  módulo como dato; no las busca él mismo, así sigue siendo puro.
- **Motor V10**: tabla de par contra rpm (floja hasta ~10.000 rpm, explosiva de
  13.000 a 18.500), corte a 19.000, inercia, freno motor según las rpm.
  - Embrague con deslizamiento para la salida.
  - 8 marchas con cambio de ~30 ms con corte de encendido.
- **Diferencial**: autoblocante de discos, con precarga y bloqueo distintos al
  acelerar y al retener.
- **Frenos**: par por rueda con reparto delante/detrás ajustable (por defecto
  ~57 % delante). El bloqueo surge del propio neumático; no se simula aparte.

### 2.2 Ayudas (capa encima de las físicas, nunca las modifican)

| Ayuda | Cómo funciona |
|---|---|
| ABS | Por rueda: suelta presión de freno si el deslizamiento pasa del óptimo |
| Control de tracción | Recorta el acelerador hacia el deslizamiento óptimo de las traseras |
| Estabilidad | Compara la guiñada real con la de un modelo de bicicleta. Frena una rueda, recorta motor y, en modo fuerte, corrige un poco la dirección |
| Cambio automático | Sube marcha cerca del corte y baja según velocidad y frenada, sin pasar de vueltas el motor |
| Trazada con color | Trazada ideal pintada en verde, amarillo o rojo según la frenada que hace falta para tu velocidad actual |

Cada ayuda se activa y desactiva por separado. La sala puede limitar las
ayudas permitidas.

### 2.3 Teclado

- La dirección es un valor objetivo con **velocidad de giro** y **ángulo máximo**
  que dependen de la velocidad. A 300 km/h una pulsación gira poco y despacio;
  en una horquilla, mucho. Al soltar, vuelve al centro de forma suave.
- Acelerador y freno con **rampa de subida y de bajada** configurable.
- Capa de entrada abstracta: teclado → acciones (`steer`, `throttle`, `brake`,
  `shiftUp`…) con valores de 0 a 1 o de −1 a 1. Un mando se podrá conectar
  después a la misma capa sin tocar el resto.
- Teclas reconfigurables y guardadas en `localStorage`. Tecla de **volver a
  pista**: te coloca en el punto válido más cercano, parado. En multijugador,
  3 s sin colisiones.

### 2.4 Valores de referencia: ¿son compatibles?

Los he comprobado con cálculo a mano antes de proponer parámetros.
**Los seis son compatibles entre sí** con estos valores físicamente razonables:

| Parámetro derivado | Valor |
|---|---|
| Masa / reparto estático | 720 kg / ~45 % delante, 55 % detrás |
| Potencia | 950 CV ≈ 708 kW; rendimiento de la transmisión ~92 % |
| CdA (DRS cerrado) | ≈ 1,18 m² |
| ClA | ≈ 4,5 m² (eficiencia L/D ≈ 3,8) |
| μ pico del neumático | ≈ 1,75 con carga de referencia, ≈ 1,5 con carga alta |
| Rueda | 18" de llanta, ~720 mm de diámetro exterior |
| Desarrollo de 8.ª | ~340 km/h a ~18.700 rpm |

Comprobación rápida:

- **Velocidad punta**: (708 kW × 0,92 − rodadura ≈ 45 kW) = ½·ρ·CdA·v³ → con
  CdA 1,18 sale v ≈ 94 m/s = **340 km/h**. ✔
- **Frenada 200-0**: deceleración = μ·(m·g + carga aero) + resistencia. Integrado
  de 200 a 0 sale **≈ 58 m** más ≈ 5 m de subida del pedal → **≈ 63 m**. ✔
- **2 g en curva lenta** (80 km/h): μ 1,7 con poca carga aero → **≈ 2,0 g**. ✔
- **4-5 g en curva rápida** (250-280 km/h): la carga aero triplica el peso;
  con μ ≈ 1,5 por sensibilidad a la carga → **4,5-5,0 g**. ✔
- **0-200 en 4,8 s**: a partir de ~120 km/h manda la potencia y la carga aero ya
  ayuda a la tracción. Sale **≈ 4,6-4,9 s** según los tiempos de cambio. ✔
- **0-100 en 2,5 s**: es el **más ajustado**. Sin carga aero a baja velocidad,
  un tracción trasera de 720 kg se apoya solo en ~4,6 kN sobre las ruedas
  traseras (contando la transferencia). Con μ ≈ 1,75 sale **≈ 2,55-2,65 s**.
  Entra en la tolerancia (2,25-2,75 s), pero cerca del borde. Si en los tests
  queda fuera, la palanca honesta es el agarre del neumático trasero a baja
  carga, no inflar la potencia.

Condiciones de los tests (para que sean reproducibles): asfalto llano, compuesto
medio a temperatura óptima, sin viento ni rebufo. Para la salida, el frenado y
la curva, un "piloto ideal" automático con TC y ABS en su punto óptimo.
Aceleración lateral medida en círculo de radio constante (*skidpad*) a 80 y a
260 km/h. **Velocidad punta sin DRS** (con DRS saldría ≈ 352 km/h). Ver la
pregunta 2.

---

## 3. Modelo 3D del coche (por código)

- **Carrocería por *loft***: unas 40 secciones transversales a lo largo del coche.
  Cada sección es una superelipse deformable (ancho, alto, exponente, desplazamiento
  vertical), y cada parámetro sigue una spline a lo largo de la longitud. De ahí
  sale una malla continua con normales suaves: morro, monocasco, pontones con
  socavado, tapa motor con aleta y aleta de tiburón, y caída hacia la caja de cambios.
- **Alerones**: perfiles alares generados por ecuación (familia NACA de 4 cifras,
  muy curvados), extruidos a lo largo de la envergadura con cuerda y torsión
  variables. Delantero con 4 elementos y trasero con 2 (el superior gira con el
  DRS), con huecos entre elementos. Placas laterales con perfil propio y lamas.
- **Halo**: tubo de sección variable sobre spline, con pilar central.
- **Otras piezas**: fondo plano con canales, difusor con aletas, toma de aire
  sobre el piloto, retrovisores con soporte aerodinámico, brazos de suspensión
  con sección de ala, varillas *push/pull*.
- **Ruedas**: neumático por revolución de un perfil con flanco abombado, llanta
  de 18" con radios, tapacubos, disco y pinza. Banda de color según el compuesto.
- **Cockpit**: volante con pantalla (textura dinámica con rpm, marcha y delta),
  piloto con casco (casco con visera recortada y pintura propia), guantes y hombros.
- **Materiales PBR**: pintura con barniz (*clearcoat*) y algo de escama
  metálica; fibra de carbono con tejido procedural y anisotropía; goma con
  microrrugosidad; metal; frenos con emisión según la temperatura. Reflejos del
  cielo de atardecer (PMREM).
- **Decoraciones**: 10 diseños ficticios definidos como datos (colores base,
  franjas, degradados, número, nombre inventado del equipo). Se aplican en el
  espacio UV del *loft*, así funcionan en cualquier LOD.
- **LOD**: el mismo generador con más o menos resolución. LOD0 ≈ 120 k triángulos
  (tu coche y rivales cercanos), LOD1 ≈ 35 k y LOD2 ≈ 8 k.
- **Partes móviles**: ruedas (giro y dirección), suspensión, DRS, volante, luz
  trasera y discos incandescentes. Como no hay sistema híbrido, la luz trasera
  hace de luz de posición y parpadea en los 3 s tras volver a pista.
- **Validación**: `tools/photobooth` saca cinco capturas con Playwright (frente,
  perfil, planta, tres cuartos y cockpit) superpuestas a una cuadrícula con
  5,5 m × 2 m y la batalla de 3,6 m. Corrijo proporciones y huecos antes de
  enseñártelas.

---

## 4. Circuito

### 4.1 Representación

- Spline cerrada con puntos de control que llevan: posición 3D, ancho izquierdo
  y derecho, peralte, tipo de piano y tipo de escapatoria.
- Se muestrea cada 1 m en una **tabla de pista** compartida por las físicas
  (consulta de superficie con una rejilla espacial), los bots, el render y los
  límites de pista.
- **Trazada ideal** precalculada: mínima curvatura más perfil de velocidad según
  la capacidad del coche. La usan los bots, la línea de frenada y el minimapa.

### 4.2 Trazado propuesto (ficticio, ≈ 5,1 km, 15 curvas, sentido horario)

> **Sustituido en la fase 5** por el plano «Sierra 125» (18 curvas): ver [FASE5.md](FASE5.md).

| # | Curva | Tipo | ~km/h |
|---|---|---|---|
| — | Recta de meta, 950 m, **DRS 1** | — | 335 |
| T1 | Horquilla derecha en bajada — **adelantamiento 1** | Lenta | 70 |
| T2 | Izquierda de salida | Media | 140 |
| T3-T4 | Enlazadas rápidas en subida (S) | Rápida | 240-265 |
| T5 | Izquierda larga con 8° de peralte | Media-rápida | 185 |
| — | Recta de atrás, 1,1 km cuesta abajo, **DRS 2** | — | 325 |
| T6-T7 | Chicane derecha-izquierda — **adelantamiento 2** | Lenta | 90 |
| T8 | Derecha en subida | Media | 150 |
| T9 | **Izquierda ciega en cambio de rasante** | Rápida | 215 |
| T10 | Izquierda en bajada | Lenta | 95 |
| T11-T13 | Enlazadas técnicas | Media | 120-170 |
| T14 | Derecha rápida | Rápida | 245 |
| T15 | Última izquierda hacia meta (salida clave) | Media-lenta | 110 |

- Desnivel total ≈ 30 m; ancho de 12 a 15 m (15 m en la recta y en T1).
- Sectores: S1 de meta a T5, S2 de la recta de atrás a T9, S3 de T10 a meta.
- Límites de pista: aviso si las cuatro ruedas salen de la línea blanca. La
  vuelta no cuenta como mejor vuelta. **Atajos**: zonas marcadas en T6-T7 y
  T11-T13. Si cortas y ganas tiempo, +3 s al resultado (ver la pregunta 4).
- Entorno: pianos, grava, barreras de neumáticos y de hormigón, vallas, marcas
  de goma (textura en las zonas de frenada), boxes con edificio, parrilla
  pintada, semáforo de salida, gradas con público animado e instanciado,
  carteles de 100, 200 y 300 m, árboles instanciados con impostores lejanos,
  y colinas de fondo.
- Luz: sol bajo de atardecer, cielo físico, niebla atmosférica, sombras en
  cascada (CSM) y oclusión ambiental en calidad alta.

---

## 5. Rendimiento y calidad

| | Alta (Mac) | Media | Baja (integrada Windows) |
|---|---|---|---|
| Resolución interna | 100 % (dinámica 85-100 %) | 85 % (70-100 %) | 75 % (50-100 %) |
| Sombras | CSM 3 cascadas, 4096 | 2 cascadas, 2048 | 1 cascada cercana, 1024 |
| Postproceso | AO, bloom, SMAA, gradación | Bloom, SMAA | FXAA, sin bloom |
| Rivales | LOD0 < 25 m, LOD1 < 80 m | LOD1 < 40 m | LOD2 salvo el más cercano |
| Público y árboles | 100 % | 60 % | 30 % + impostores |
| Presupuesto | < 400 *draw calls*, ~1,5 M triángulos | < 250 | < 150, ~400 k |

- **Detección automática**: nombre de la GPU (`WEBGL_debug_renderer_info`) más
  una prueba de 2 s en la pantalla de carga. Se puede cambiar a mano.
- **Resolución dinámica**: se mide el tiempo de *frame* con media móvil y se
  ajusta la escala de render por pasos, con histéresis para que no oscile.
- Orden de recorte del documento, si no basta: **(1)** gráficos → **(2)** bots
  con menos subpasos internos de rueda (mismo neumático y mismas fuerzas) →
  **(3)** menos coches. Los coches remotos no cuestan físicas: solo se
  interpolan.

---

## 6. Multijugador

- **Salas**: código de 5 letras y enlace `…/#/sala/ABCDE`. Nombre y decoración,
  sin registro. Chat, estado "listo", opciones del anfitrión (vueltas, bots,
  dificultad, ayudas permitidas, colisiones sí/no).
- **Autoridad**:
  - Cada cliente simula **su** coche y envía su estado a 30 Hz.
  - El servidor es autoritativo en la sala, la salida (hora de apagado del
    semáforo en reloj de servidor), los pasos por meta y sector, las posiciones
    y los resultados.
  - El servidor contrasta el progreso que llega con la tabla de pista: sin
    saltos imposibles ni vueltas fantasma.
- **Reloj**: sincronización tipo NTP (varias medidas de ida y vuelta, mediana).
  Todos los tiempos de vuelta se calculan en reloj de servidor.
- **Coches remotos**: búfer de interpolación de ~100 ms más extrapolación
  corta (*dead reckoning*) con suavizado si llega tarde un paquete.
- **Contactos**: cada cliente calcula el contacto entre su coche y la forma
  simplificada (varias cápsulas) de los remotos, y **solo se aplica la fuerza
  a sí mismo**. Fuerza de muelle-amortiguador con **tope máximo** y basada en
  la velocidad relativa: el retardo puede dar un empujón, nunca un vuelo. Con
  las colisiones desactivadas, los rivales se ven semitransparentes cuando
  están cerca.
- **Bots**: se simulan en el equipo del anfitrión y se emiten como un jugador
  más. Cada segundo se envía el **estado completo** (ruedas, motor, neumáticos)
  al servidor. Si el anfitrión se va, el servidor nombra a otro jugador
  anfitrión y le pasa el último estado completo: los bots siguen sin saltos.
- **Reconexión de 30 s**: mientras tanto el anfitrión conduce ese coche con un
  bot desde su último estado completo. Al volver, el jugador recupera el coche
  donde esté.
- **Prueba**: `tools/netsim` mete retardo (100 ms), variación y un 2 % de
  paquetes retrasados en cliente y servidor. Test E2E con dos navegadores de
  Playwright.

---

## 7. Bots

- Mismo `physics`, mismas entradas que un jugador (dirección, acelerador,
  freno). Sin trampas.
- Piloto en capas:
  1. Seguimiento de la trazada (*pure pursuit* con anticipación según la velocidad).
  2. Control de velocidad con el perfil de la trazada.
  3. Táctica: rebufo, línea alternativa para adelantar, defensa por dentro.
  4. Errores: frenadas tarde y salidas de pista según la personalidad.
- Tres dificultades: ritmo objetivo del 93, 97 y 100 % de la trazada ideal,
  con agresividad y fallos distintos.
- 10 personalidades (una por decoración): agresivo, constante, defensivo…

---

## 8. HUD, cámaras y sonido

- **HUD** con estilo de retransmisión y diseño propio:
  - Abajo en el centro: velocidad grande, marcha y luces de RPM en arco.
  - Indicador de DRS y neumáticos (temperatura y desgaste por rueda).
  - Torre de clasificación a la izquierda con diferencias y animación al cambiar
    de puesto.
  - Arriba a la derecha: vuelta, mejor vuelta y sectores en morado, verde y amarillo.
  - Minimapa con todos los coches.
  - Avisos animados: semáforo, bandera amarilla (coche parado o lento cerca),
    límites de pista y última vuelta.
  - Tipografía de licencia abierta incluida en el proyecto (sin cargarla de
    servidores externos).
- **Menús** con el mismo lenguaje visual: principal, garaje (coche girando en
  plató), sala, ajustes (gráficos, sonido, controles, ayudas), pausa, podio 3D
  y resultados.
- **Cámaras**: persecución (con muelle y retraso), onboard (encima del halo),
  morro, cockpit (volante y halo a la vista) y espectador (cámaras de TV fijas
  repartidas por el circuito, con cambio automático al coche más interesante).
- **Motor V10 sintetizado** (AudioWorklet):
  - Tren de pulsos de combustión por cilindro, con el orden de encendido y
    pequeñas irregularidades.
  - Resonancias de escape y admisión (filtros y guía de onda).
  - La carga cambia el brillo y la aspereza del sonido.
  - Corte en el cambio, *blip* al reducir y petardeo al retener.
  - Comprobación: a 19.000 rpm la frecuencia de encendido es 19.000/60 × 10/2
    = **1.583 Hz**. Lo verifico con render offline y análisis espectral, y te
    paso archivos WAV.
- **Otros sonidos**: viento según la velocidad, chirrido según el
  deslizamiento, golpeteo de pianos, golpes, público. Rivales con posición 3D
  (HRTF) y **Doppler** según la velocidad relativa.

---

## 9. Cómo se verifica cada fase

| Fase | Criterio de terminado | Lo que verifico yo | Lo que necesito de ti |
|---|---|---|---|
| 2 Físicas | Los 6 valores dentro de ±10 % en tests automáticos; vuelta con teclado y telemetría | Tests y capturas de la pista de pruebas con telemetría | Conducir 10 min y decirme cómo se siente |
| 3 Red mínima | Dos coches provisionales en dos navegadores con 100 ms y 2 % | E2E con Playwright y capturas de los dos lados | Probar con un amigo desde otra casa |
| 4 Coche | 5 capturas sin huecos ni proporciones raras | Photobooth | Opinión estética |
| 5 Circuito | ≈ 5 km, 15 curvas, desniveles, entorno completo | Tests de geometría y capturas del recorrido | Una vuelta |
| 6 V1 contrarreloj | HUD, cámaras, sonido y contrarreloj pulidos | Capturas, WAV y benchmark en el contenedor | **Benchmark en tu Mac y en el portátil** |
| 7 Online | Carrera completa con amigos | E2E de 4 clientes | Carrera real |
| 8 Bots | Bots que adelantan, defienden y fallan | Carreras de 10 bots sin humanos con estadísticas | Carrera contra bots |
| 9 Publicación | El criterio final del documento | Despliegue y prueba remota | La carrera de 5 vueltas con 3 amigos |

---

## 10. Riesgos

| # | Riesgo | Impacto | Mitigación |
|---|---|---|---|
| 1 | **No puedo medir FPS reales, ni sentir el tacto, ni oír el sonido**: trabajo en un contenedor sin GPU, teclado ni altavoces. El Chromium de aquí renderiza por software | Alto | Benchmark integrado que genera un informe (FPS, tiempo de *frame* por pase) que me pegas; telemetría grabable; WAV y espectros; validación tuya en cada fase |
| 2 | Tacto con teclado frente a físicas de simulador | Alto | Las ayudas son una capa aparte: con todas activadas, conducible; sin ellas, exigente. Sesiones de ajuste contigo en la fase 2 |
| 3 | Estabilidad numérica (neumático rígido, rueda ligera, 120 Hz) | Medio | Subpasos de rueda, relajación del neumático, tests de coche parado y de baja velocidad |
| 4 | 60 FPS con 10 coches en una integrada | Alto | Presupuestos por nivel, LOD, instanciado, resolución dinámica y el orden de recorte del documento |
| 5 | Coche procedural que parezca "de programador" | Medio | Loft con splines (no primitivas), materiales PBR cuidados, varias rondas de capturas antes de enseñarlo |
| 6 | Relevo de anfitrión y reconexión sin cortes | Medio | Estado completo periódico, tests E2E que matan al anfitrión a mitad de carrera |
| 7 | Contactos con retardo | Medio | Fuerza aplicada solo a uno mismo, con tope, y modo sin colisiones |
| 8 | Safari: audio bloqueado hasta un clic, rendimiento de WebGL2 algo menor | Bajo | Pantalla de inicio que desbloquea el audio y perfiles de calidad probados en Safari |
| 9 | Alojamiento con WebSocket | Bajo | Un único servidor Node sirve la web y el WebSocket: una URL. Ver la pregunta 1 |
| 10 | Tamaño del proyecto: es mucho trabajo, varias sesiones por fase | Alto | Fases cerradas con criterios medibles, commits frecuentes y empujados al repo (el contenedor es efímero) |

---

## 11. Añadidos que propongo (fuera del documento; necesitan tu OK)

1. **GitHub Actions** que pasa los tests de físicas y de pista en cada commit.
   Es solo una herramienta de desarrollo; no cambia el juego.
2. **Nombre visible del juego sin "F1"**: "F1" y "Fórmula 1" son marcas
   registradas y el documento prohíbe marcas reales. El repo puede llamarse
   `f1.claude`, pero en pantalla propongo otro nombre (pregunta 3).
3. **Penalización de +3 s por atajo** con ganancia de tiempo. El documento pide
   detectar atajos, pero no dice qué pasa después.
