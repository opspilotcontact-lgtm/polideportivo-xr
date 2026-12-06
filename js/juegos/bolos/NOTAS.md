# Bolos · notas

## Archivos
- `index.js`: contrato, estado de partida, agarre/lanzamiento (XR y PC), fases (lista → rodando → asentando → máquina), retorno de bola, sonidos de contacto, RM (colocación y portal), gancho `window.__bolos`.
- `medidas.js`: medidas reglamentarias, perfil del bolo, posiciones de los 10 bolos y fricción de la pista según el aceite.
- `modelos.js`: bolo torneado (LatheGeometry), franjas, masa/centro de masas/inercia integrados del perfil, envolventes convexas para el colisor compuesto, bola de resina veteada con agujeros.
- `bolera.js`: pista, canaletas, cubierta, foso, cortina, máquina (barredora + colocador), retorno, luces, sala RV, portal RM.
- `puntuacion.js`: reglas oficiales de 10 frames y tabla tipo bolera.
- `sonido.js`: sonidos sintetizados (rodar, canaleta, madera, impacto, estruendo, máquina, retorno).

## Física
- Rapier a 180 Hz, CCD en bola y bolos, 8 iteraciones del solver.
- Aceite: un único colisor de pista cuya fricción se cambia en `fisica.cadaPaso` según dónde va la bola (0,04 hasta ~10,4 m, rampa hasta 0,2 al final). La bola usa `CoefficientCombineRule.Min`, así manda la pista.
- El gancho sale solo de la fricción de Coulomb: patina en el aceite y engancha en lo seco.
- Bolo: 4 envolventes convexas por tramos del perfil, masa 1,53 kg con centro de masas a 14,8 cm.
- La barredora es un cuerpo cinemático: empuja de verdad los bolos caídos al foso.

## Depuración (`window.__bolos`)
- `lanzar({ v, x, ang, giro, z })`: giro > 0 engancha a la izquierda (diestro).
- `simular(seg)`: avanza la simulación sin esperar a los fotogramas.
- `trazar(opts, seg)`: x de la bola cada metro.
- `estado()`, `nuevaPartida()`, `repetirTirada()`.

## Lo que necesitaría el núcleo (no lo he tocado)
- Nada que bloquee. Aun así:
  - `entrada.raton` lo leo directamente para el arrastre en el PC. Un getter documentado en el contrato vendría bien.
  - Activo `renderer.localClippingEnabled` (para recortar la sala del portal en RM) y lo restauro en `destruir`. Si el núcleo lo pusiera a `false` al descargar un juego, sería más robusto.
  - Restauro `escena.environmentIntensity = 1` al salir; quizá debería hacerlo `descargarJuego`.
  - Emulador: el DevUI de IWER vuelve a fijar la pose del mando en cada fotograma, así que `controllers.right.position.set()` no sirve para probar lanzamientos por script. Para probar, envolví `entrada._leerXR`.
  - El HUD de ayuda del PC es un `div` propio (abajo a la derecha) que quito al salir.

## Pendiente o sin probar
- Sensación real en las Quest: pose de la bola en la mano (`HOLD` en index.js), ganancia del giro de muñeca (2,2 × «Efecto de muñeca») y fuerza del brazo.
- Rendimiento en una Quest 3S: en el PC se ven unas 131 llamadas de dibujo y 142 mil triángulos.
