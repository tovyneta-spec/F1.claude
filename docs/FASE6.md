# Fase 6 · HUD, cámaras, sonido y contrarreloj

Primera versión completa: un coche y un circuito (PLAN §5, §8 y §9).

## Qué hay

- **HUD** (`ui/hud.ts`, `ui/minimap.ts`): arco de RPM con marcha y velocidad, gas y freno,
  DRS (gris fuera de zona, amarillo disponible, verde abierto), ayudas actuando, los cuatro
  neumáticos (número: temperatura; altura del color: goma que queda), tiempos con sectores
  en morado, verde y amarillo, diferencia en vivo con la mejor vuelta, vueltas de la sesión,
  minimapa y avisos. Letra Barlow Condensed (licencia abierta), incluida en el proyecto.
- **Cámaras** (`render/cameras.ts`, tecla C): persecución, onboard, morro, cockpit y
  espectador (cámaras fijas por el circuito, con zoom y cambio automático).
- **Sonido** (`audio/`), sin muestras grabadas:
  - V10 sintetizado combustión a combustión: corte al subir, petardeo al retener, limitador.
  - Viento, derrape, pianos, hierba y grava, golpes y público.
  - Rivales situados en 3D (HRTF) y con Doppler; también tu coche en la cámara de espectador.
- **Contrarreloj**: récord guardado en el navegador, fantasma de tu mejor vuelta y
  Retroceso para salir lanzado a 350 m de meta.
- **Rendimiento** (`render/performance.ts`): calidad según la gráfica y una prueba de 2 s la
  primera vez, resolución dinámica y tope de píxeles en pantallas Retina.
- **Ajustes** en la pausa: gráficos, volúmenes y fantasma. Todo se guarda.

El **fantasma** no estaba en tu documento; lo he añadido por "todo lo que tú veas bien".
Se quita en la pausa.

## Medido

| | Resultado |
|---|---|
| Encendido a 18.900 rpm (límite: 19.000) | 1.575 Hz medidos, 1.575 Hz teóricos |
| A 12.000 y 6.000 rpm | 1.000 y 500 Hz, exactos |
| Tests | 82, todos pasan |
| Vuelta con piloto automático | 1:44,505, igual que en la fase 5 |

## Pendiente y límites

- **No puedo oír el sonido**: lo he verificado por frecuencias y niveles. El timbre tienes
  que juzgarlo tú (los WAV están en [docs/capturas/fase6](capturas/fase6)).
- **No puedo medir FPS reales** (sin gráfica). En Pausa → **Medir FPS** sale un informe:
  cópialo y pégamelo, del Mac y del portátil.
- Necesitan una carrera, así que llegan en la **fase 7**: torre de clasificación con
  diferencias, semáforo, bandera amarilla y que el espectador elija el coche más interesante.
- En calidad baja hay puntos con hasta 214 llamadas de dibujo (plan: 150).

## Capturas

```bash
node tools/screens/fase6.cjs http://localhost:5173 capturas
```

```bash
npx tsx tools/audio/wav.ts capturas
```
