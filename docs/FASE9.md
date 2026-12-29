# Fase 9 · Menús, podio, optimización y publicación

## Qué hay

- **Menú principal**: nombre, crear sala, entrar con código, contrarreloj, garaje y ajustes.
- **Garaje**: el coche gira en un plató; se elige decoración y neumáticos.
- **Pausa y ajustes** por apartados: conducción, gráficos, sonido y teclas.
- **Podio 3D** con los tres primeros, su casco, sus coches y confeti, junto a la tabla de resultados.
- **Pantalla de carga** mientras se prepara el circuito.

## Optimización

Llamadas de dibujo con 10 coches (máximo, incluidas sombras):

| Calidad | Parrilla antes | Parrilla ahora | En carrera antes | En carrera ahora | Presupuesto del plan |
|---|---|---|---|---|---|
| Alta | 2.263 | ~750 | 1.395-2.066 | ~335-650 | 400 |
| Media | 688 | 356 | 686-688 | 175-182 | 250 |
| Baja | 424 | 152 | 343-495 | 150-162 | 150 |

- Los rivales medianos y lejanos son mallas fundidas (8 piezas y 1 pieza, antes 43).
- La sombra de cada coche cercano es una silueta, no 15 piezas.
- Los niveles de detalle tienen en cuenta el zoom: en la cámara de espectador no se ven simplificados.
- La calidad alta sigue por encima de lo previsto con muchos coches juntos. Está pensada para
  gráficas dedicadas y Mac; si no llega a 60 FPS, la resolución dinámica baja sola.

## Publicación

- Servicio `org` de Northflank, conectado a la rama `main`: **cada subida se publica sola**.
  Un único servidor Node sirve la web y las salas.
- Web comprimida (brotli) y con caché para los archivos con huella.
- Consumo del servidor con 4 jugadores y 6 bots: 2 % de un núcleo y 83 MB.

## Prueba del criterio final

`tools/e2e/final.cjs`: cuatro navegadores entran por enlace, corren contra 6 bots y se comprueba que
nadie se desconecta, que todos ven el mismo resultado y que el podio respeta el orden.

```bash
node tools/e2e/final.cjs e2e-out local 5 6
```

Con la dirección publicada en lugar de `local`, prueba el servidor real. Resultado allí, el
29-12-2026, con 5 vueltas, 4 jugadores (piloto automático) y 6 bots: carrera de 9,5 minutos sin
desconexiones, los 10 en meta, mismo resultado en los cuatro y podio en orden
([informe](capturas/fase9/informe-final.json)).

## Límites

- Publicar una versión nueva reinicia el servidor: corta las carreras en curso y cierra las salas.
- Las salas viven en la memoria de una sola instancia: el servicio no debe escalarse a dos.
- Los toques en la salida pueden dejar a un coche parado unos segundos tras un trompo.
- FPS reales, tacto y sonido solo se pueden juzgar en tus equipos.
