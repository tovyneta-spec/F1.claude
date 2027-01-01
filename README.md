# Sierra 125

Juego de carreras online de monoplazas V10 en el navegador, para correr entre amigos.
Uso privado. Repositorio de trabajo: `f1.claude`.

## Estado

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Plan técnico ([docs/PLAN.md](docs/PLAN.md)) | Aprobada |
| 2 | Físicas, pista de pruebas, teclado y telemetría ([docs/FASE2.md](docs/FASE2.md)) | Aprobada |
| 3 | Prueba mínima de red: dos coches en dos navegadores ([docs/FASE3.md](docs/FASE3.md)) | Aprobada |
| 4 | Coche definitivo generado por código, 10 decoraciones ([docs/FASE4.md](docs/FASE4.md)) | Aprobada |
| 5 | Circuito Sierra 125: 18 curvas, barreras, atajos y entorno ([docs/FASE5.md](docs/FASE5.md)) | Aprobada |
| 6 | HUD, cámaras, sonido y contrarreloj ([docs/FASE6.md](docs/FASE6.md)) | Aprobada |
| 7 | Salas y carreras online ([docs/FASE7.md](docs/FASE7.md)) | Aprobada |
| 8 | Bots ([docs/FASE8.md](docs/FASE8.md)) | Aprobada |
| 9 | Menús, podio, optimización y publicación ([docs/FASE9.md](docs/FASE9.md)) | Aprobada |
| 10 | Ambientación: río, túnel, invernadero, hitos y fuegos artificiales ([docs/FASE10.md](docs/FASE10.md)) | Aprobada |
| 11 | Modo principiante, vuelta guiada y bots «Muy fácil» ([docs/FASE11.md](docs/FASE11.md)) | Aprobada |
| 12 | Realismo gráfico: cielo, materiales con relieve, hierba 3D y árboles ([docs/FASE12.md](docs/FASE12.md)) | Aprobada |
| 13 | Boxes, gradas, puestos y pilotos realistas, y desenfoque de movimiento ([docs/FASE13.md](docs/FASE13.md)) | Aprobada |
| 14 | Público en 3D que se levanta y anima al pasar los coches ([docs/FASE14.md](docs/FASE14.md)) | Aprobada |
| 15 | Menos retraso entre jugadores: conexión directa y 60 envíos por segundo ([docs/FASE15.md](docs/FASE15.md)) | Aprobada |
| 16 | Circuitos con la silueta de las 50 provincias, Ceuta y Melilla; bordes © Instituto Geográfico Nacional, CC BY 4.0 ([docs/FASE16.md](docs/FASE16.md)) | Aprobada |
| 17 | Elegir provincia en el mapa de España, también en las salas; récord y fantasma por circuito ([docs/FASE17.md](docs/FASE17.md)) | Aprobada |
| 18 | Ambientación: costa, montaña, meseta e islas; bots más limpios; Madrid como circuito inicial ([docs/FASE18.md](docs/FASE18.md)) | Esperando visto bueno |

## Requisitos

Node.js 22.

## Arrancar

```bash
npm install
```

```bash
npm run dev
```

Arranca el servidor de juego (puerto 8787) y la web (puerto 5173). Abre
http://localhost:5173 en Chrome o Safari.

- `?auto=1`: el coche lo conduce un piloto automático (pruebas y capturas).
- `?auto=1&pace=0.98`: piloto automático más rápido.
- `?calidad=alta|media|baja`: sombras, efectos y densidad del entorno. Sin él, se
  usa la de los ajustes (por defecto, automática según tu equipo).
- `?bench=1`: prueba de rendimiento de 45 s con informe (también en Ajustes → Gráficos → Medir FPS).
- `?pista=pruebas`: la pista de pruebas de las fases 2 a 4.

Photobooth del coche (fase 4): http://localhost:5173/photobooth.html. Teclas
1-5 para las vistas, G galería, ←/→ decoración, L nivel de detalle, D DRS,
S dirección. Capturas automáticas (con la web compilada):

```bash
node tools/photobooth/photobooth.cjs photobooth-out 2
```

### Correr con amigos

1. En el menú, **Crear sala**: la dirección pasa a `…/#/sala/ABCDE`.
2. **Copiar enlace** y abrirlo en otro navegador (u otro ordenador de la misma red,
   cambiando `localhost` por la IP del equipo que ejecuta `npm run dev`).
3. Cada uno elige nombre y coche y pulsa **Estoy listo**; el anfitrión elige vueltas, bots
   y dificultad, y pulsa **Empezar carrera**. También puedes correr solo contra los bots.

Para probar con mala conexión: `?netsim=50,10,2,200` en la dirección del navegador
(50 ms ± 10 ms por sentido, 2 % de mensajes retrasados 200 ms más), o
`NETSIM=50,10,2,200 npm run server` para aplicarlo en el servidor a todos.

Versión de producción (web compilada servida por el propio servidor, puerto 8787;
`npm start` solo arranca el servidor, así que antes hay que compilar):

```bash
npm run prod
```

### Publicado

El servicio de Northflank conectado a este repositorio compila y publica cada subida a `main`.
Publicar reinicia el servidor: mejor no hacerlo durante una carrera.

## Tests

```bash
npm test
```

Incluyen los seis valores de referencia del coche (±10 %), estabilidad numérica,
el circuito (geometría, trazada, barreras y atajos),
una vuelta con piloto automático, una vuelta conduciendo solo con teclas digitales,
la red (protocolo, reloj, red simulada, interpolación, choques y servidor real) y
el sonido (frecuencia del V10, saturación), la resolución dinámica y
el coche (presupuesto de triángulos, medidas, piezas cerradas sin huecos y nada
dentro de las ruedas, también con la dirección girada).

Prueba de punta a punta con dos navegadores reales (compila la web, arranca el
servidor con red simulada de 100 ms y 2 %, y compara lo que ve cada uno):

```bash
npm run build
```

```bash
node tools/e2e/net2.cjs e2e-out 45
```

Carrera completa con cuatro navegadores y bots (vueltas y bots al final; en lugar de
`local`, la dirección publicada):

```bash
node tools/e2e/final.cjs e2e-out local 5 6
```

## Controles (por defecto, reconfigurables en la pausa)

| Acción | Teclas |
|---|---|
| Acelerar / frenar | ↑ ↓ o W S |
| Girar | ← → o A D |
| Marchas (sin cambio automático) | E / Q |
| DRS (en zona) | Espacio |
| Volver a pista | R |
| Reiniciar vuelta (salida lanzada) | Retroceso |
| Cámara | C |
| Telemetría | T |
| Ayudas: ABS, TC, ESC, cambio, trazada | 1 2 3 4 5 |
| Pausa, gráficos, sonido y teclas | Esc |

## Estructura

```
config/car.config.ts   ← todos los parámetros del coche
packages/physics       ← modelo de vehículo (TS puro, sin navegador)
packages/track         ← circuito, superficie, cronometraje, perfil de velocidad
packages/ai            ← bots
packages/shared        ← matemáticas y red (protocolo, reloj, red simulada, búfer de rivales)
apps/client            ← juego en el navegador (Vite + Three.js)
apps/server            ← servidor de salas (Node + WebSocket)
tests/                 ← Vitest
tools/screens          ← capturas automáticas con Playwright
tools/audio            ← WAV del motor y análisis de su espectro
tools/photobooth       ← capturas del coche (5 vistas y galería)
tools/e2e              ← pruebas con navegadores reales
```
