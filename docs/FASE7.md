# Fase 7 · Salas y carreras online

## Qué hay

- **Sala** (`ui/lobby.ts`, `apps/server/src/room.ts`): enlace o código, nombre, decoración sin
  repetir, chat, "listo" y opciones del anfitrión: vueltas (1-30), colisiones y ayudas permitidas.
- **Salida**: parrilla según el orden de la carrera anterior, cinco luces y apagado a una hora
  aleatoria fijada en el reloj del servidor, la misma para todos. El coche está retenido hasta
  entonces: no hay salidas en falso.
- **Carrera** (`packages/track/src/race.ts`, la ejecuta el servidor): vueltas, posiciones,
  diferencias, atajos (+3 s) y resultado. Ignora avances imposibles, y ni dar marcha atrás en
  meta ni aparecer en otro sitio suma vueltas. Al acabar el primero, cada uno termina al pasar por meta
  (margen: 3 minutos).
- **HUD** (`ui/raceHud.ts`): clasificación con diferencias y cambios de puesto animados,
  semáforo, bandera amarilla, límites de pista y última vuelta. Tabla de resultados al final.
- **Rebufo y aire sucio** con los rivales. **DRS** en carrera: desde la 2.ª vuelta y a menos de
  1 s del coche de delante en el punto de detección.
- **Colisiones quitadas**: sin contacto, y el rival que tienes encima se ve translúcido.
- **Reconexión**: 30 s, también si recargas la página. Si solo se corta la red, sigues
  conduciendo y al volver cuenta lo recorrido.
- **Anfitrión**: si se va o pierde la conexión, releva el jugador que lleva más tiempo.
- **Al llegar a meta**: el piloto automático lleva tu coche despacio y la cámara sigue la pelea
  más apretada (C cambia). Quien entra con la carrera empezada también mira.

## Medido (100 ms entre clientes, 2 % de paquetes retrasados 200 ms)

| | Resultado |
|---|---|
| Carrera completa con 4 navegadores (`tools/e2e/sala.cjs`) | mismo resultado en los cuatro, sin errores |
| Error al dibujar al rival en Sierra 125 | mediana 1-3 cm (antes 0,4-0,6 m), p95 0,6 m |
| Corte de red de 5 s (`tools/e2e/estados.cjs`) | vuelve sola, con su coche |
| Pruebas automáticas | 86 |

La mejora del rival viene de predecir también con la aceleración: antes se dibujaba siguiendo
recto en las curvas.

## Límites

- **Falta para la fase 8**: bots y dificultad (sin opción en la sala todavía) y el bot que
  conduce el coche de quien pierde la conexión. Hoy ese coche desaparece hasta que vuelve.
- La carrera de prueba es de 1 vuelta y la conducen pilotos automáticos: falta la carrera real
  con amigos. Los FPS no se pueden juzgar en este entorno, que dibuja sin gráfica.
- Si el servidor se reinicia, las salas abiertas se pierden (viven en memoria).
- El podio es de la fase 9; de momento hay tabla de resultados.
