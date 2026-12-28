# V10 Club

Juego de carreras online de monoplazas V10 en el navegador, para correr entre amigos.
Uso privado. Repositorio de trabajo: `f1.claude`.

## Estado

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Plan técnico ([docs/PLAN.md](docs/PLAN.md)) | Aprobada |
| 2 | Físicas, pista de pruebas, teclado y telemetría ([docs/FASE2.md](docs/FASE2.md)) | Pendiente de visto bueno |
| 3-9 | Red, coche definitivo, circuito, HUD/sonido, online, bots, publicación | — |

## Requisitos

Node.js 20 o superior.

## Arrancar

```bash
npm install
```

```bash
npm run dev
```

Abre http://localhost:5173 en Chrome o Safari.

- `?auto=1`: el coche lo conduce un piloto automático (pruebas y capturas).
- `?auto=1&pace=0.98`: piloto automático más rápido.

## Tests

```bash
npm test
```

Incluyen los seis valores de referencia del coche (±10 %), estabilidad numérica,
una vuelta con piloto automático y una vuelta conduciendo solo con teclas digitales.

## Controles (por defecto, reconfigurables en la pausa)

| Acción | Teclas |
|---|---|
| Acelerar / frenar | ↑ ↓ o W S |
| Girar | ← → o A D |
| Marchas (sin cambio automático) | E / Q |
| DRS (en zona) | Espacio |
| Volver a pista | R |
| Cámara | C |
| Telemetría | T |
| Ayudas: ABS, TC, ESC, cambio, trazada | 1 2 3 4 5 |
| Pausa y teclas | Esc |

## Estructura

```
config/car.config.ts   ← todos los parámetros del coche
packages/physics       ← modelo de vehículo (TS puro, sin navegador)
packages/track         ← circuito, superficie, cronometraje, perfil de velocidad
packages/shared        ← matemáticas
apps/client            ← juego en el navegador (Vite + Three.js)
tests/                 ← Vitest
tools/screens          ← capturas automáticas con Playwright
```
