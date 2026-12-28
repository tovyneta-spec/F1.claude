# Fase 4 · Coche definitivo

Objetivo (PLAN §3 y §9): el coche generado por código, sin modelos externos, con
10 decoraciones ficticias y tres niveles de detalle. Se valida con el photobooth:
cinco capturas sin huecos ni proporciones raras.

## Qué hay

- **Generador** (`apps/client/src/render/car/`). La geometría no toca el DOM, así
  que los tests la comprueban en Node.
  - `loft.ts`: carrocería y pontones con secciones superelípticas interpoladas con
    splines monótonas (`spline.ts`). Las secciones están en tablas: morro,
    monocasco, toma de aire, tapa motor y caja de cambios; los pontones con socavado.
  - `airfoil.ts`: alerones con perfil NACA de 4 dígitos y borde de salida cerrado.
    - Delantero: plano principal y 3 flaps por lado, con huecos entre elementos.
    - Trasero: plano principal y flap del DRS, que gira sobre su eje.
    - Beam wing.
    - Placas laterales con lamas.
  - `shapes.ts`: barridos de sección variable (halo con pilar central), placas
    extruidas con bisel y brazos de suspensión.
  - Otras piezas:
    - Fondo plano con canales, difusor con aletas, deflectores laterales.
    - Toma de aire, cámara de TV, retrovisores con soporte.
    - Luz trasera.
  - Ruedas: neumático por revolución con flanco abombado y banda de color del
    compuesto. Llanta de 18" con 10 radios, tapacubos, disco, pinza y campana.
  - Cockpit:
    - Volante con pantalla dinámica: 15 LED de revoluciones, marcha, rpm y delta
      con la mejor vuelta, actualizada a 15 Hz.
    - Casco con visera iridiscente y pintura del equipo.
    - Hombros, brazos y guantes.
- **Materiales PBR** (`carMaterials.ts`):
  - Pintura con barniz y escamas (ruido en la rugosidad).
  - Fibra de carbono de sarga con anisotropía.
  - Goma con mapa de rugosidad, metal y cristal.
  - Discos que brillan según su temperatura.
  - Reflejos del cielo de atardecer (PMREM).
- **Decoraciones** (`packages/shared/src/liveries.ts`): 10 equipos inventados
  definidos como datos.
  - Cada uno tiene colores base, segundo y acento, un patrón (franja, degradado,
    partido, chevrones, bandas o flecha), número, colores del casco y del mono.
  - Se pintan en un atlas de 2048×1024 en el espacio UV del *loft*, así que valen
    para los tres niveles de detalle.
  - Los equipos:

    | Equipo | Número |
    |---|---|
    | Cobalto Racing | 4 |
    | Escarlata GP | 7 |
    | Boreal | 12 |
    | Ámbar Motorsport | 18 |
    | Nébula | 21 |
    | Marea Azul | 25 |
    | Vértice | 30 |
    | Índigo Works | 33 |
    | Fénix | 47 |
    | Plata Ingeniería | 51 |
- **Niveles de detalle** (THREE.LOD): el mismo generador a otra resolución.

  | Nivel | Entra a | Triángulos | Objetivo del plan |
  |---|---|---|---|
  | LOD0 | 0 m | 127 318 | ≈ 120 k |
  | LOD1 | 25 m | 35 728 | ≈ 35 k |
  | LOD2 | 80 m | 10 188 | ≈ 8 k |

  LOD2 deja fuera las piezas que no se ven a esa distancia: lamas, canales del
  fondo, cámara, brazos del piloto, radios y pinzas.
- **Partes móviles**:
  - Ruedas: giro, dirección y suspensión.
  - Brazos de suspensión que siguen a la rueda.
  - Flap del DRS.
  - Volante: gira con la dirección.
  - Banda del compuesto.
  - Discos incandescentes.
  - Luz trasera: luz de posición que parpadea a 8 Hz durante los 3 s tras volver
    a pista.
  - Los coches remotos reciben marcha, revoluciones, compuesto y recolocaciones
    por la red (el compuesto va en los bits libres de `flags`). Cada puesto lleva
    su decoración.
- **Cronometraje**: delta en vivo contra la mejor vuelta (traza cada 5 m), para
  la pantalla del volante.
- **Photobooth** (`apps/client/photobooth.html` y `tools/photobooth/photobooth.cjs`):
  - El coche solo sobre una cuadrícula con la caja de 5,5 × 2 × 0,95 m (amarillo)
    y los ejes a 3,6 m (azul).
  - En pantalla, las medidas reales del modelo y el número de triángulos.
  - Opciones en la URL: `vista`, `deco`, `lod`, `dir` (grados de dirección) y
    `drs=1`.

## Cómo lo he comprobado

**Tests** (`tests/car/geometry.test.ts`, 4 tests nuevos; 51 en total, todos en verde):

- Presupuesto de triángulos de cada nivel (±30 % sobre 120 k / 35 k / 8 k).
- Medidas: 5,516 × 1,998 × 0,949 m, sin nada bajo el suelo.
- Piezas cerradas sin aristas abiertas y con las caras hacia fuera (volumen con
  signo positivo), en LOD0 y LOD2.
- Ningún vértice dentro de los neumáticos, también con las ruedas delanteras
  giradas al máximo hacia los dos lados.

**Photobooth:**

- Las cinco vistas del plan más la galería, revisadas una a una.
- Lo que corregí al verlas:
  - La tapa motor salía como un bloque cuadrado: ahora se estrecha hacia arriba.
  - Quité una aleta de tiburón que había añadido sobre la tapa motor y que no
    estaba en el plan.
  - Brazos y guantes del piloto con más segmentos (se veían facetados en el cockpit).
  - Cuadrícula tapada por el coche en la vista de tres cuartos.

**Juego:**

- Capturas conduciendo: persecución y cámara sobre el piloto.
- Prueba E2E con dos navegadores (100 ms de latencia y 2 % de mensajes retrasados):

  | Medida | Ana ve a Bea | Bea ve a Ana |
  |---|---|---|
  | Error p50 | 0,13 m | 0,13 m |
  | Error p95 | 1,13 m | 0,86 m |
  | Error máximo | 2,59 m | 1,54 m |

  - Reloj con 0,4 y 4,1 ms de error.
  - Salida detectada y sin errores en la página.
  - Valores parecidos a la fase 3, a 7,5 fps con render por software.
  - Informe en `capturas/fase4/informe-e2e.json`.

## Limitaciones conocidas

- LOD2 tiene 10,2 k triángulos, un 27 % por encima de los 8 k orientativos del
  plan (dentro del margen del test). Bajarlo más deforma las ruedas y el morro
  vistos de cerca. Como entra a 80 m, no se nota.
- Los brazos de suspensión tienen sección elíptica aplanada, no un perfil alar
  completo: a su tamaño en pantalla no se distingue.
- Las aletas del difusor se ven desde la cámara de persecución como una fila de
  placas bajo la caja de cambios. Es correcto, pero llama algo la atención.

## Capturas (`docs/capturas/fase4/`)

1. `1-perfil.jpg`, `2-frente.jpg`, `3-planta.jpg`, `4-tres-cuartos.jpg` y
   `5-cockpit.jpg`: las cinco vistas del photobooth.
2. `6-galeria.jpg`: las 10 decoraciones.
3. `7-juego-persecucion.jpg` y `8-juego-onboard.jpg`: en pista a 250-330 km/h.
4. `9-online-dos-coches.jpg`: prueba E2E con cada coche con su decoración.
5. `10-lod1-direccion-drs.jpg`: LOD1 con 18° de dirección y DRS abierto.
6. `11-lod2.jpg`: LOD2 visto de cerca.

## Despliegue

`npm start` ya no compila. En Northflank la build compila la web y después borra
las dependencias de desarrollo; si `npm start` volvía a compilar, fallaba con
«vite: not found». Para la versión de producción en local está `npm run prod`.
