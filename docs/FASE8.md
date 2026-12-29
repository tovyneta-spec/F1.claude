# Fase 8 · Bots

## Qué hay

- **Hasta 9 bots**, que rellenan la parrilla hasta 10 coches. Se eligen en la sala, con tres
  dificultades. Se puede correr solo contra ellos: crear sala, poner bots y empezar.
- **Mismas físicas que tú** (`packages/ai`): cada bot solo mueve volante, gas, freno y DRS de un
  coche completo, con rebufo, contactos, desgaste y la misma regla de DRS. Llevan siempre las ayudas puestas.
- **Conducción**: trazada ideal, frenada según el agarre, adelantamientos por el lado libre,
  defensa del interior (una sola maniobra), espacio al coche de al lado y fallos (frenar tarde).
- **Diez pilotos** (`packages/shared/src/bots.ts`), uno por decoración, con más o menos ataque,
  defensa, fallos, ritmo y reacción en la salida.
- **Parrilla** por sorteo en la primera carrera con bots; después, el orden de la anterior.
- **Dónde se simulan**: en el equipo del anfitrión. Siguen aunque oculte la pestaña. Si se va,
  otro jugador los toma en marcha.
- **Quien pierde la conexión**: un bot conduce su coche hasta 30 s, y al volver lo recupera donde esté.

## Medido

| | Resultado |
|---|---|
| Mejor vuelta de un bot rodando solo | Fácil 1:43 · Media 1:38,5 · Difícil 1:35,7 |
| 3 vueltas, 10 bots sin humanos | los 10 en meta; 10-15 puestos ganados, 7-26 fallos, 0-2 recolocados |
| Relevo de anfitrión (100 ms, 2 % retrasados) | desviación máxima de un coche: 0,8 m |
| Coste | 0,25 ms por paso de física los 10 (unos 0,5 ms por fotograma) |

Las dificultades son el 93, 97 y 100 % de la vuelta ideal calculada (1:35,7), como decía el plan.

## Arreglado de fases anteriores

- La búsqueda de la posición en pista podía fallar unos 20 m con varios coches en el mismo equipo
  y lanzarlos por los aires. Con un solo coche no ocurría.
- El giro de un coche en el aire tiene ahora un tope: podía crecer sin límite.

## Límites

- "Fácil" puede ser rápido para alguien que empieza con teclado: se cambia con un número
  (`DIFFICULTIES` en `bots.ts`).
- En la primera curva hay toques: unos 10-18 en tres vueltas entre los 10 coches.
- Con 10 coches, calidad media hace 593 llamadas de dibujo (el plan pedía 250). Se optimiza en la fase 9.
- Aquí no se pueden medir los FPS reales.
