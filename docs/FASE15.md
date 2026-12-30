# Fase 15: menos retraso entre jugadores

El coche propio nunca ha dependido del ping: se calcula en cada equipo. Esta fase reduce lo que tardan
en llegar los datos de los rivales.

- **Conexión directa** (`apps/client/src/net/directLinks.ts`): los estados van de un jugador a otro por WebRTC,
  sin reenvíos ni orden, así que un paquete perdido no retiene a los siguientes. El servidor solo presenta a los dos.
- **Respaldo**: todo se sigue mandando al servidor, que lleva la clasificación. A quien ya recibe directo le reenvía
  1 estado de cada 4. Si la vía directa calla 1,8 s, vuelve a reenviarle todos.
- **60 estados por segundo** en vez de 30.
- **Retraso a la vista**: la torre muestra los ms que tardan en llegar los datos de cada jugador; en turquesa si
  llegan directos. El número de la cabecera sigue siendo el ping con el servidor, que esta fase no cambia.
- **Ajustes → Conducción → Conexión directa entre jugadores**: activada por defecto.

## Medidas

`node tools/e2e/directo.cjs <salida>`: tres navegadores en este equipo, con 50 ms por sentido simulados en el servidor.

| | Resultado |
|---|---|
| Retraso por el servidor | 175-250 ms |
| Retraso directo | 85-121 ms: se ahorra el paso por el servidor. El resto es lo que tardan estos navegadores, sin gráfica, en cada fotograma |
| Se corta la vía directa | El dato más viejo tuvo entre 430 y 604 ms; el coche no se queda parado |
| Servidor parado 3 s | Los conectados directamente se siguen viendo (dato de hace 94-153 ms) |

CPU del servidor con 8 jugadores y 2 bots a 60 Hz: 4,3 % de un núcleo si todo pasa por él; 1,9 % con todos directos.

## Límites

- No se ha probado entre casas distintas: la ganancia real depende de lo cerca que estén los jugadores.
- Algunas redes (empresas, datos móviles) impiden la conexión directa. Ese par sigue por el servidor.
- Los jugadores de la sala pueden ver la IP de los demás. Para conocer la propia, el navegador pregunta a los
  servidores STUN públicos de Cloudflare y Google; por ellos no pasan datos del juego.
