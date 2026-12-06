# Boxeo · notas

## Archivos
- `index.js`: el juego (estados, asaltos, cuenta, golpes del jugador y del rival, HUD, viñeta, PC, opciones, `window.__boxeo`).
- `cuerpo.js`: rival procedural (torso SkinnedMesh con 3 huesos, brazos y piernas por IK en mundo, muelles de cabeza y pecho, caída).
- `cabeza.js`: cabeza esculpida analíticamente. En el shader: hinchazón por 12 zonas, mandíbula, párpados y boca.
- `piel.js`: materiales de piel y `DanosCara`, que pinta en canvas moratones que envejecen, cortes, regueros, sangrado nasal y marcas del torso.
- `ia.js`: IA del rival (guardia, movimiento, defensa, combos telegrafiados, aguante, caída y levantarse). Dificultad y estilo.
- `guante.js`, `ring.js`, `sangre.js`, `sonidos.js` (sonido sintetizado, nada descargado), `util.js`.

## Depuración (`window.__boxeo`)
- `golpear(zona, v, lado, mano, tipo)`: `tipo` = recto · gancho · upper · cuerpo
- `bloquear(v, L)`: golpe parado (parada si `L` se da)
- `defender(tipo)`: alta · codos · parada · esquiva · agacha · atras · retrocede · abrazo
- `caer(tipo)`: espaldas · lado · rodillas · cuatro · cuerdas (cuerdas necesita ring, en RM devuelve «sin ring»)
- `estado()`
- `empezar()`
- `quieto()`
- `tiempo(s)`
- `congelar()`
- `vista('cara'|'perfil'|'cuerpo'|[pos],[mira])`

## Agarre del guante (v2)
- `ctx.agarre('guante', AGARRE_GUANTE, 'Guantes')`, el guante cuelga de `ag.grupo(mano)` y se recalibra desde la pausa («Ajustar agarre»). El PC usa la misma matriz con un grip virtual (`gripVirtual`), así que lo que se ve en PC es lo que se verá en las gafas.
- Ejes reales del gripSpace (mano derecha): −Z a lo largo del mango hacia el pulgar, +X sale del dorso (palma −X), **+Y apunta al codo**, así que los nudillos van hacia ≈ −Y. CONTRATO.md y `nucleo/agarre.js` dicen que los nudillos están en +Y: es un error del contrato, no se ha tocado porque está fuera de la carpeta.
- El mango del Quest va inclinado ~35° (`INCLINACION_MANGO`). Con el puño cerrado el golpe sale por F = (0, −cos35°, −sin35°) en coordenadas del grip. El guante tiene la cara de golpeo en −Z local, el dorso en +Y y el pulgar en −X. Para alinear eso sale Euler YXZ = (−55°, 0°, −90°), desplazado unos centímetros para centrar el puño en el guante. La izquierda va en espejo.
- Las zonas de impacto se calculan desde la matriz del guante (`CENTRO_GUANTE` × `matrixWorld`), así que se mueven si se recalibra.

## Reacciones, defensa, caídas y gore (v2)
- **Golpes limpios**: la reacción depende de la zona, el lado, el tipo (recto, gancho, upper o cuerpo, deducido de la velocidad del guante en el espacio del rival) y la fuerza. Puede haber mueca, ojos cerrados, trastabillar, flexionar rodilla, hígado con caída diferida, plexo o clinch.
- **Sonido**: quejidos sintetizados por formantes, distintos para cabeza, cuerpo e hígado.
- **Golpe bloqueado**: suena sordo o a parada. El guante del rival cede con un muelle, recibe poco daño y no pone mueca.
- **Defensa**: guardia alta, codos, parada, esquiva, agacharse, atrás, retroceder y clinch, elegidas por peso según la amenaza. Con el cansancio y el daño (`torpeza`) llegan tarde, abarcan menos y fallan.
- **Caídas**: de espaldas, de lado, de rodillas, a cuatro patas y sentado contra las cuerdas (solo en RV). Cada una se levanta de forma distinta: rodilla, sentado o apoyo en las cuerdas. La cuenta empieza al caer.
- **Gore** (opción «Sangre»: No, Moderada o Intensa; factor 0, 1 o 1,8):
  - Los cortes se abren antes según el daño acumulado y crecen con cada golpe que reciben encima.
  - Los regueros bajan por la cara, el cuello y el pecho, y caen gotas de la barbilla.
  - Al golpear sobre una herida salpica a la lona, a tus guantes y a su pecho.
  - Los labios partidos se hinchan más y el ojo se puede cerrar del todo.
  - Si hay guardado un `sangre=false` de la opción antigua, cae a «Moderada» porque el valor no es válido.

## Cuerpo y ropa (v2)
- **Torso**: tenía los triángulos del revés, así que desde delante se veía la pared interior; ya está corregido. Ahora tiene relieve de pectorales, clavículas, abdominales, serrato y oblicuos, con oclusión ambiental en los colores de vértice.
- **Miembros**: bíceps y tríceps, antebrazo, cuádriceps y gemelos.
- **Ropa**: cintura ancha con canalé y franjas, perneras con pliegues y botas altas con cordones y suela.
- **Rendimiento**: el rival con sus guantes suma ~90k triángulos en 50 mallas. Toda la escena en PC sale a ~105 draw calls y ~460k triángulos; la grada pesa mucho.

## Cosas resueltas dentro de la carpeta (el núcleo no se ha tocado)
- **`environmentIntensity`**: `entorno.liberar()` no lo restaura, así que `destruir()` lo devuelve a su valor anterior. Lo mismo hace con la niebla y con `speechSynthesis`.
- **Apuntado en PC**: el golpe va hacia el rayo del ratón a la profundidad de la cabeza rival. Si el ratón apunta cerca de la cabeza, ayuda a apuntar.
- **Golpes en reposo**: se ignora un guante a menos de 1,2 m/s, para que apoyarlo en la guardia no cuente como bloqueo.

## Cambios que vendrían bien en el núcleo (opcional)
1. Que `entorno.liberar()` restaure `escena.environmentIntensity`, `escena.fog` y `escena.background`.
2. En RM, exponer los límites de la sala (planos de pared). Así el rival no retrocedería atravesando muebles. Hoy se mueve libremente unos ±1,5 m alrededor del punto colocado.
3. En el emulador, los campos de rotación del mando se comportan de forma rara. Para colocar en RM hubo que bajar el mando (pos Y −1,3) para que el rayo tocara el suelo.

## Pendiente o sin probar
- Sin probar en una Quest real: rendimiento a 72 fps, hápticos y la sensación del barrido con mandos reales.
- Comprobar en las gafas el ángulo por defecto del guante. Si no convence, ajustarlo con «Ajustar agarre» y pasar los valores para fijarlos como defecto.
- En el emulador solo se comprobó que los guantes cuelgan del grip y que no hay errores. El emulador deja el mando horizontal y sin la inclinación de una mano real, así que la orientación allí no es representativa.
- Los guantes del rival tardan un instante en volver a la guardia tras «Revancha».
- Si el Quest no llega a 72 fps, bajar los anillos y segmentos del torso y los miembros, o quitar las sombras de los miembros.
