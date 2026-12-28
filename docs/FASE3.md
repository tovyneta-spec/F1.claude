# Fase 3 · Prueba mínima de red

Objetivo (PLAN §9): dos coches provisionales en dos navegadores, con 100 ms de
latencia y un 2 % de mensajes retrasados. Se valida con una prueba E2E en
Playwright y capturas de los dos lados.

## Qué hay

- **Servidor** (`apps/server`): Node + WebSocket en `/ws`. Crea salas con código de
  5 letras, asigna puesto y color, y reenvía los estados de cada coche a los demás.
  - También sirve la web compilada (`npm start`).
  - Valida la versión del protocolo, la sala llena y el código incorrecto.
  - Limita cada cliente a 60 estados por segundo.
  - Borra las salas vacías.
- **Protocolo** (`packages/shared/src/net`):
  - Mensajes de control en JSON.
  - Estado del coche en binario: 73 bytes a 30 Hz, unos 2,2 KB/s por rival.
  - El estado lleva posición, orientación, velocidades, dirección, marcha,
    revoluciones, pedales, DRS, compresión de suspensión y temperatura de discos.
- **Reloj común**: estilo NTP. Se queda con la mediana de la mitad de muestras de
  menor ida y vuelta.
  - El socket y el reloj viven en un hilo aparte (Web Worker), así que un
    fotograma lento no falsea la hora de llegada.
  - Error medido en la prueba E2E: 1,5-2,2 ms (los dos navegadores están en la
    misma máquina, así que el desfase real es 0).
- **Coches remotos**: se dibujan en el presente, extrapolando el último estado con
  su velocidad y velocidad angular. Las correcciones se suavizan en 120 ms y las
  recolocaciones (volver a pista, parrilla) saltan sin deslizarse.
- **Choques entre coches**:
  - Huella rectangular con test SAT.
  - Impulso inelástico: restitución 0,2, cada coche se lleva la mitad del cambio
    de velocidad.
  - Muelle limitado a 2,5 g para el solape en reposo.
  - Cada cliente aplica la fuerza solo a su coche. Durante la latencia más 60 ms
    supone que el rival reacciona igual y en sentido opuesto.
- **Red simulada**:
  - Configurable con `?netsim=` en el navegador o `NETSIM=` en el servidor.
  - Respeta el orden como TCP: un mensaje retrasado retrasa a los de detrás.
- **Interfaz**:
  - Sección «Online» en la pausa: nombre, Crear sala, Entrar con código, Copiar
    enlace y Salir.
  - Panel de red arriba a la izquierda: sala, ping, jugadores con su color y la
    edad de sus datos.
  - Avisos de entrada y salida.

## Decisión que cambia el plan: rivales en el presente, no 100 ms en el pasado

El plan decía «búfer de interpolación de ~100 ms más extrapolación». Lo medí y lo
cambié:

| Con 100 ms y 2 % | Interpolando (búfer de 154 ms) | En el presente (extrapolando) |
|---|---|---|
| Error de forma (p95) | 22 cm | 1,0 m |
| Dónde se dibuja el rival | **9-13 m por detrás** de donde está de verdad a 250 km/h | donde está |

- Interpolar se ve más suave, pero dibuja al rival en el pasado.
- Con el 2 % de retrasos, el búfer necesitaba 150-400 ms: un mensaje retrasado
  bloquea a los de detrás.
- A 250 km/h eso es correr contra un fantasma 10 m más atrás: adelantamientos y
  choques no cuadrarían entre las dos pantallas.
- Extrapolar con la velocidad es muy preciso en un coche de carreras, que no
  cambia de trayectoria de golpe.
- Si alguna vez prefieres suavidad a exactitud, se cambia con un parámetro
  (`maxDelayMs`).

## Pruebas automáticas

46 tests (Vitest), todos en verde, también en GitHub Actions. Los de red:

| Test | Resultado |
|---|---|
| Servidor real con red simulada 50 ms ± 10 por sentido, 2 % +200 ms | ping mediano 103 ms; latencia de estados A→B mediana 106 ms, máxima 304 ms; 90 de 90 estados en orden |
| Salidas y errores | aviso de salida, sala llena, código malo, versión mala, sala vacía borrada |
| Reloj con 100 ms y variación | error máximo < 15 ms |
| Rival a 60 fps con 100 ms y 2 % | error p50 13 cm, p95 1,0 m; salto máximo entre fotogramas 30 cm |
| Recolocación | el rival aparece en el sitio nuevo sin deslizarse |
| Alcance trasero a 100 km/h | sin atravesarse (hueco mínimo 4,2 m entre centros); el de delante sale a 65 km/h y el de detrás sigue a 36 km/h (ideal 60/40) |
| Arquitectura | física, pista y red no importan Three.js ni el navegador; el servidor no importa el cliente |

## Prueba E2E con dos navegadores

`tools/e2e/net2.cjs` hace lo siguiente:

1. Compila la web y arranca el servidor de producción con `NETSIM=50,10,2,200`
   (100 ms entre clientes).
2. Abre dos Chromium en la sala `PRUEB`: Ana y Bea, cada una con piloto automático.
3. Las suelta a la vez y graba durante 45 s.
4. Compara lo que cada una dibuja de la otra con la posición real de la otra.

| Medida | Ana ve a Bea | Bea ve a Ana |
|---|---|---|
| Error mediano | 12 cm | 11 cm |
| Error p95 | 82 cm | 68 cm |
| Error máximo | 3,1 m | 1,8 m |
| Error máximo contando los momentos de captura | 5,1 m | 25,9 m |

Otros resultados:

- Reloj: desfase 1,5 ms (Ana) y 2,2 ms (Bea), con ping de 89 ms.
- Ancho de banda: unos 2 KB/s de bajada por jugador.
- Al cerrar Bea su navegador, Ana deja de verla y recibe el aviso «Bea ha salido».
- Ningún error de JavaScript.

**Aviso honesto sobre el entorno de prueba:**

- El servidor de pruebas no tiene tarjeta gráfica: los dos navegadores dibujan por
  software a **8 fotogramas por segundo**.
- Cada captura a 1280×720 congela la página varios segundos. Por eso el máximo
  contando las capturas llega a 25,9 m: es el coche que se queda quieto en una
  página congelada, no la red.
- En un ordenador normal a 60 fps el error es el de los tests unitarios.

Arreglado gracias a esta prueba:

- El reloj se sesgaba unos 55 ms cuando el navegador iba lento. La solución fue
  pasar el socket a un Web Worker.
- La física no se ponía al día tras un tirón.
- La hora de cada paso podía retroceder.
- Un coche recolocado se deslizaba cientos de metros por la pantalla del otro.

## Otras correcciones

- **Interior de la horquilla**: el margen de hierba se cruzaba consigo mismo en
  abanico, se solapaba con el del otro tramo y el terreno asomaba por encima.
  - Los márgenes se recortan al radio de la curva y a la zona de su tramo.
  - El terreno queda siempre por debajo de la pista.
  - Ahora se ve también el piano interior de la salida, que antes quedaba tapado.
  - Captura 5.
- **En parrilla**, mientras se espera la salida, el coche ya no mete la marcha
  atrás automática por tener el freno pisado.

## Capturas (`docs/capturas/fase3`)

1. `1-parrilla-ana` / `1-parrilla-bea`: los dos en la sala antes de salir, cada uno
   ve al otro en su puesto.
2. `2-juntos-ana` / `2-juntos-bea`: rueda con rueda a 275-300 km/h en la recta,
   vistos desde cada navegador.
3. `3-horquilla-ana` / `3-horquilla-bea`: entrando en la horquilla.
4. `4-ana-tras-salir-bea`: Bea cierra el navegador, su coche desaparece y sale el
   aviso.
5. `5-horquilla-aerea-corregida`: el interior de la horquilla ya sin defectos.

## Lo que falta para cerrar la fase

El plan pide además **probar con un amigo desde otra casa**. Eso necesita que el
servidor esté en internet, que es la fase 9 (Fly.io). Opciones:

- **Misma red de casa**: funciona ya. `npm run dev` en un ordenador y el otro abre
  `http://IP-del-ordenador:5173/#/sala/CODIGO`.
- **Desde otra casa ahora**: adelantar solo el despliegue básico en Fly.io. El
  servidor ya sirve la web compilada, así que es poco trabajo, pero necesita tu
  cuenta.
- **Esperar a la fase 9**, como dice el plan.

Fuera de esta fase, como estaba previsto: migración de anfitrión, reconexión en
30 s y salida y vueltas oficiales (fase 7).
