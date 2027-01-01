# Fase 16: circuitos con la silueta de las provincias

52 circuitos de 5,1 km: las 50 provincias, Ceuta y Melilla. Se abren con `?pista=<id>` (por ejemplo `?pista=madrid`,
`?pista=a-coruna`, `?pista=ciudad-real`) en contrarreloj. El menú y las salas siguen con Sierra 125 hasta la fase 17.

## De la provincia al circuito

1. `tools/provincias/extraer.py` saca del mapa oficial el borde de la pieza mayor → `bordes.json`.
   En las provincias de islas: Mallorca, Tenerife y Fuerteventura.
2. `tools/provincias/generar.ts` lo suaviza (radio de 22 m o más, 64 m entre tramos, 22 curvas como mucho), endereza el
   lado más recto para la salida y los boxes (unos 595 m) y guarda el resultado en `packages/track/src/provincias.data.ts`.
3. `packages/track/src/provincias.ts` crea la pista: curvas con nombre, escapatorias, pianos, sectores, DRS, atajos
   vigilados y desnivel. El desnivel es inventado según el paisaje; no es el relieve real.

Parecido con la provincia (superficie común entre superficie total): del 91 % (Álava) al 100 % (Melilla).

## Comprobado

- Tests: geometría, recta de meta, barreras y una vuelta completa con las físicas en las 52.
- `tools/provincias/carreras.ts`: una vuelta con 10 bots en cada una. Llegan los 10 en todas; mejores vueltas de 74 a 107 s.
- `tools/e2e/provincias.cjs`: las 52 cargan y arrancan en el navegador sin errores.

## Límites

- Decoración básica: boxes, gradas, público, árboles y hierba. El paisaje propio llega en la fase 18.
- En unas pocas (Albacete, Asturias, Tenerife…) los bots se salen más que en el resto en las primeras curvas, con el pelotón junto.

## Origen de los datos

CartoBase ANE 1:3.000.000, © Instituto Geográfico Nacional, licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es),
descargado de [mapSpain](https://github.com/rOpenSpain/mapSpain/tree/sianedata). Bordes adaptados para el juego.
