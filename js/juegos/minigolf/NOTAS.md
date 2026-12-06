# Minigolf: notas para el núcleo

Todo vive en `js/juegos/minigolf/`. No hace falta tocar el núcleo para que funcione. Estas notas son
sugerencias y avisos.

## Lo que usa del núcleo
- `ctx.entorno.cargarHDRI(renderer, nombre)`: jardín = `cielo`, neón = `noche`, desierto = `anochecer`.
  Pone `escena.environment` siempre y `escena.background` solo en RV. No libera los HDRI.
  El sol de la luz direccional sale del píxel más brillante del `fondo` equirectangular.
- `escena.fog`: la pone en RV y no la quita, porque `app.js` ya la deja a `null` al salir.
- `ctx.sitio.habitacion()`: suelo, paredes, mesas (`table`/`desk` y planos sin etiqueta a 0,3–1,15 m) y muebles.
  Si a los 3 s no hay planos, coloca un fantasma de 3×3 m con `sitio.colocar`.
- `mandosOcultos: true`. El putter va en la mano elegida (opción `mano`).
- `ctx.fisica.cargarRapier` y `Fisica`, con trimesh `FIX_INTERNAL_EDGES` y bola con CCD.
  El comprobador crea un mundo Rapier aparte y lo libera.

## Controles
- RV/RM: golpe con el palo (barrido cara-bola). **X** (izq. `a`) calibra el largo del palo apoyándolo en el suelo.
  **B** devuelve la bola (+1). **A** continúa tras el hoyo.
  En RV, **A** o el clic del stick te llevan a la bola y el stick derecho gira 30°.
- PC: mantén el clic izquierdo, arrastra hacia dónde y cuánto, y suelta.
  Flechas/WASD orbitan la cámara, R devuelve la bola, N pasa al siguiente hoyo y Espacio continúa.

## Sugerencias para el núcleo (opcionales)
1. **Panel de opciones alto**: con 8 opciones el panel del menú queda largo. Un scroll o dos columnas ayudaría.
2. **`entrada.profundidad` (rueda en PC)** no se usa. Sería útil un evento de rueda para el zoom de la cámara.
3. **`izq.pulsado('a')` = X**: si el núcleo reserva X para algo global, habría que mover la calibración.
4. **Planos de mesa en Quest real**: la etiqueta depende de la configuración de espacio del usuario.
   Si la mesa sale como `other`, no se sube a ella (se trata como mueble). Lo he comprobado solo con IWER `living_room`.

## Depuración
`window.__minigolf` (solo mientras el juego está activo):
- `estado()` y `hoyos()`
- `golpear(vel, ang)` y `saltar(k)`
- `nuevo(semilla)`
- `comprobar({hoyos, maxGolpes})`: juega cada hoyo con un solver voraz en un mundo Rapier aparte y dice si se completa y en cuántos golpes.

## Qué está probado y qué no
- Comprobador (`__minigolf.comprobar()`): 9/9 hoyos completables en RV (semillas 298 y 4242, temas jardín, neón y desierto)
  y en RM con la habitación `living_room` de IWER (semilla 782, dos hoyos suben a la mesa por rampa).
  El solver suele hacer par -1 o par: el par está calibrado para jugar con putter real, no para un solver perfecto.
- PC: golpe con arrastre de ratón probado.
- Sin probar en Quest real (el emulador no permite un swing creíble):
  - el tacto del putter (fuerza ×1,55, cara y barrido)
  - el rendimiento (~72 fps)
  - la mano izquierda
  - el respaldo de 3×3 m sin planos
  El barrido cabeza-bola sí tiene prueba unitaria por JS.
