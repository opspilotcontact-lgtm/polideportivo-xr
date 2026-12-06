# Boxeo · notas

## Archivos
- `index.js`: el juego (estados, asaltos, cuenta, golpes del jugador y del rival, HUD, viñeta, PC, opciones, `window.__boxeo`).
- `cuerpo.js`: rival procedural (torso SkinnedMesh con 3 huesos, brazos y piernas por IK en mundo, muelles de cabeza y pecho, caída).
- `cabeza.js`: cabeza esculpida analíticamente. En el shader: hinchazón por 12 zonas, mandíbula, párpados y boca.
- `piel.js`: materiales de piel y `DanosCara`, que pinta en canvas moratones que envejecen, cortes, regueros, sangrado nasal y marcas del torso.
- `ia.js`: IA del rival (guardia, movimiento, defensa, combos telegrafiados, aguante, caída y levantarse). Dificultad y estilo.
- `guante.js`, `ring.js`, `sangre.js`, `sonidos.js` (sonido sintetizado, nada descargado), `util.js`.

## Depuración (`window.__boxeo`)
- `golpear(zona, v, lado)`
- `estado()`
- `empezar()`
- `quieto()`
- `tiempo(s)`
- `congelar()`
- `vista('cara'|'perfil'|'cuerpo'|[pos],[mira])`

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
- El cuerpo aún parece algo de maniquí: relieve del torso plano y piernas finas. La cara está mucho más trabajada que el cuerpo.
- Sin probar con el emulador: esquivar con la cabeza y cubrirse con los guantes reales en RV. Sí se probaron en PC.
