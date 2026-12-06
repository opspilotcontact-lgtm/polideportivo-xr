# Baloncesto · notas para el núcleo

Cosas que el juego resuelve dentro de su carpeta y que convendría llevar al núcleo.

## Lo que toca fuera de `raiz`

- **Rotación y brillo del cielo.** En RV gira el HDRI con `escena.backgroundRotation` y `escena.environmentRotation` (el sol queda delante a la izquierda) y cambia `environmentIntensity` y `backgroundIntensity`. La app no los restablece al cambiar de juego, así que `destruir()` los deja como estaban. Propuesta: que el núcleo los restablezca al cambiar de juego, o que `cargarHDRI` acepte un giro.
- **Locomoción en RV.** El jugador se mueve con el stick izquierdo y gira de 30 en 30 grados con el derecho. Para eso cambia el espacio de referencia (`renderer.xr.setReferenceSpace` con un `getOffsetReferenceSpace`) y `destruir()` deja el original. Propuesta: una API común de rig o locomoción en el núcleo, porque otros juegos la van a necesitar.
- **Fantasma al colocar.** Para orientar la canasta fantasma lee `ctx.sitio.colocando`, que es interno (posición y normal del impacto). Propuesta: exponer la pose del impacto en `sitio.colocar` mediante un callback `alMover(pos, normal)`.
- **Ayuda de teclas en PC.** Reescribe el texto del `#teclas` del DOM con los controles del baloncesto y lo restaura en `destruir()`. Propuesta: `ctx.pc.ayuda(texto)`.

## Depuración

`window.__basket` solo existe mientras el juego está activo y expone `{ j, tirar(x, z, factor, alturaMano), estado(), redForma() }`. `tirar` lanza un tiro calibrado desde el punto del campo que le pases.

## Sin probar

- Con unas Quest reales: la sensación del tiro y del bote, la háptica y el rendimiento a 72 fps en la Quest 3S.
- La RM con una habitación real (malla, paredes y muebles de verdad). Solo está probada en el emulador.
