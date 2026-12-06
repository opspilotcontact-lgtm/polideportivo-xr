# Ping pong · notas

## Archivos
- `fisica.js`: integrador propio de la pelota (sin Rapier ni THREE; se prueba en Node). Subpaso de juego 480 Hz.
  Gravedad, arrastre cuadrático (Cd 0,45), Magnus con CL de Sawicki, amortiguación del giro, rebote en mesa
  con Coulomb limitado a rodadura (esfera hueca), red (cuerpo blando + roce de cinta), cantos del tablero y suelo.
  `vuelo`/`predecir` (predicción a 240 Hz), `apuntar`/`apuntarFlexible` (bisección + corrección de deriva),
  `apuntarSaque` (doble bote), `giro(dx, dz, liftado, lateral)`.
- `index.js`: juego, reglas, saque, peloteo, ayudas, marcador, opciones y acciones de pausa.
- `rival.js`: IA (predicción, reacción, velocidad y aceleración máximas, golpe por estilo, errores, saque con efecto).
- `modelos.js`: mesa, red, pala, pelota, sala de club, maniquí rival con IK del brazo, lanzapelotas, ayudas.
- `sonidos.js`: pala, mesa, red, suelo, canto, máquina, punto y fin (sintetizados; volumen y tono según impulso).

## Decisiones
- Todo ocurre en el marco de la mesa (grupo `marcoMesa`): en RV/PC fijo delante del jugador; en RM lo coloca
  `sitio.colocar` (la retícula marca el CENTRO de la mesa). La colocación en RM no bloquea `crear`.
- Velocidad del punto de impacto = 50 % `entrada.velocidadEn()` (regresión, va ~30 ms por detrás) + 50 % barrido
  real del fotograma (pose anterior → actual de la pala). Barrido continuo por subpaso con poses interpoladas.
- Agarre clásico: hoja 0,62 rad por debajo del eje del puño (−Z del grip), cara de derecho hacia el lado de la palma
  (−X en la mano derecha). Lápiz: hoja colgando hacia delante. El stick Y de la mano de la pala ajusta el ángulo en
  juego (se guarda en `datos().angulo`; acción de pausa «Ángulo de pala 0°» lo reinicia). PENDIENTE probar en las Quest.
- Ayuda al golpe («Tray. + golpe»; siempre en el PC): mezcla la salida física con una trayectoria resuelta que bota en
  el otro campo, conservando el giro. En el PC: la pala va en un plano tras la línea de fondo, clic = empujón,
  Espacio/Q lanza la pelota del saque y un aro azul marca dónde cruzará la pelota.
- HDRI `gimnasio` solo como entorno (reflejos); la sala de club es propia (sin `background` del HDRI).

## Depuración
`window.__pingpong` es la instancia. Útiles:
- `g.registro = []` → guarda eventos (pala/mesa/red/suelo) y puntos con motivo.
- `g.autoJugador = { vh: 8, giro: 200, fallo: 0.1 }` → jugador automático (saca y devuelve) para probar reglas e IA.
- `g.rival.ultimo`, `g.punto`, `g.marcador`, `g.pel`.

## Probado
- Node: tiempos de vuelo (golpe de 10 m/s ≈ 0,32 s al bote; saque ≈ 0,49 s al segundo bote), liftado bota más
  rápido y más bajo (5,3 m/s, 23°) que plano (3,6 m/s, 31°); cortado se va largo por sustentación.
- PC: saque y peloteo con el ratón (pointer events sintéticos), rallies de 13+ golpes contra la IA; partido con
  jugador automático: reglas, rotación de saque cada 2, fin a 11, errores del rival (red/larga/ancha).
- Pala por barrido (PC): bloqueo, drive (~18 m/s), liftado (44 rps), cortado (35 rps).
- RV emulada: pala en la mano derecha, pelota en la izquierda, lanzamiento con gatillo (velocidad de pico de la mano)
  y golpe por la ruta XR (velocidadEn + barrido) → 17 m/s y 43 rps de liftado.
- RM emulada: colocación, sin fondo, receptor de sombras.

## Falta / no probado
- Sensación real en las Quest (ángulo del agarre, háptica, latencia) y rendimiento a 72 fps en la 3S.
- `apuntarSaque` del rival tarda ~13 ms en el PC (en la Quest puede costar un fotograma al lanzar la pelota).
- Cambio de lado entre juegos y regla de aceleración: no implementados.

## Núcleo
Nada imprescindible. Sería útil: (1) que IWER permitiera mover los mandos por código para pruebas
(`controller.position.set` no tiene efecto con el DevUI); (2) `ctx.guardarOpciones` para que las acciones de pausa
(Peloteo/Partido) persistan el modo en la personalización.
