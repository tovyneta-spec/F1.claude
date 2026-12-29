# Fase 12: realismo gráfico

Pedido: mejorar muchísimo el realismo y los gráficos. El trazado, las físicas y la red no cambian.

## Qué cambia

| Elemento | Antes | Ahora | Archivo |
|---|---|---|---|
| Cielo y luz | Atardecer lavado, sin nubes | Media tarde con cúmulos y cirros; de él salen los reflejos y la luz ambiente | `render/sky.ts` |
| Asfalto | Ruido plano | Árido con relieve, paños de extendido, junta, grietas selladas y rodadas de goma difuminadas | `render/pbr.ts` |
| Césped y grava | Color casi liso | Briznas y cantos con relieve, zonas secas y franjas de siega | `render/pbr.ts` |
| Hierba junto a la pista | No había | Matas 3D que se mueven con el viento (alta y media) | `render/track/grass.ts` |
| Árboles y arbustos | Conos y bolas de caras planas | Troncos y ramas con hojas; los lejanos, dibujos del mismo árbol | `render/track/foliage.ts` |
| Muros | Dibujo plano | Hormigón manchado, roca en estratos y pilas de neumáticos con relieve | `render/pbr.ts` |
| Líneas y pianos | Color puro | Pintura gastada y sucia | `render/pbr.ts` |
| Montañas | Siluetas lisas | Crestas y barrancos iluminados por el sol | `render/track/scenery.ts` |
| Público | Muñecos de un color | Cuatro personas distintas, con ropa, piel y pelo | `render/track/facilities.ts` |

Todo se genera al arrancar: no se descarga ninguna imagen nueva ni se usan archivos de terceros.

## Rendimiento

Coste relativo por fotograma, medido sin gráfica (640×360, dos puntos de la pista). Sirve para comparar versiones,
no para saber los FPS:

| Calidad | Fase 11 | Fase 12 |
|---|---|---|
| Baja | 96 / 113 ms | 148 / 139 ms |
| Media | 171 / 177 ms | 258 / 326 ms |
| Alta | 572 / 706 ms | 884 / 943 ms |

- Pesa más. En «Automática», el juego vuelve a medir el equipo la primera vez y elige la calidad.
- Quien tenga una calidad fija la conserva: si va justo, conviene bajar un nivel.
