# Fase 17: elegir provincia

- **Menú:** el botón con la silueta del circuito abre un mapa de España (y una lista). Se recuerda el último elegido.
- **Salas:** una sala nueva usa el circuito que tenga cargado quien la crea. Después lo cambia el anfitrión, solo en la sala de espera.
- **Récord y fantasma:** uno por circuito, guardados en el navegador. El selector enseña la mejor vuelta de cada uno.

## Cómo funciona

- Cambiar de circuito recarga la página. El servidor guarda el sitio, el coche y el puesto de anfitrión mientras tanto,
  y no deja empezar hasta que todos lo han cargado. Quien tarda el doble del plazo de reconexión (60 s) pierde el sitio.
- Al entrar por un enlace, el navegador pregunta antes `GET /api/sala/<CÓDIGO>` para cargar el circuito bueno a la primera.
- El servidor construye los circuitos en segundo plano al arrancar, uno cada 2 s y nunca con una carrera en marcha.
  Los tiempos ideales de los atajos van calculados de antemano (`tools/provincias/zonas.ts`).
- `PROTOCOL_VERSION` pasa a 6: las páginas abiertas antes de actualizar tienen que recargar.
- El mapa se genera con `tools/provincias/mapa.ts` a partir de `bordes.json`.

## Comprobado

`tests/net/circuito.test.ts` (servidor) y `tools/e2e/circuito.cjs` (dos navegadores: menú, sala, cambio de circuito y carrera con bots).
