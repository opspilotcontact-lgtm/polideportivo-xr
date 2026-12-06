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
- `mandosOcultos: true`. El putter va en la mano elegida (opción `mano`), colgado de `ctx.agarre('putter')`
  (sale en «Ajustar agarre» de la pausa).
- `ctx.fisica.cargarRapier` y `Fisica`, con trimesh `FIX_INTERNAL_EDGES` y bola con CCD.
  El comprobador crea un mundo Rapier aparte y lo libera.

## Controles
- RV/RM: golpe con el palo (barrido cara-bola). **X** (izq. `a`) calibra el largo del palo apoyándolo en el suelo.
  El ángulo del palo respecto al mando se ajusta en la pausa → «Ajustar agarre».
  **B** devuelve la bola (+1). **A** continúa tras el hoyo.
  En RV, **A** o el clic del stick te llevan a la bola y el stick derecho gira 30°.
- PC: mantén el clic izquierdo, arrastra hacia dónde y cuánto, y suelta.
  Flechas/WASD orbitan la cámara, R devuelve la bola, N pasa al siguiente hoyo y Espacio continúa.

## El putter (tras la primera prueba en las Quest)
Queja del fundador: el palo atravesaba el suelo y el golpe «a veces lo pilla y otras no».

**Agarre por defecto `rot: [-50, 0, 0]`** (grados, mano derecha; la izquierda en espejo). Ejes del gripSpace:
−Z a lo largo del mango hacia el pulgar, +X sale del dorso de la mano derecha y, por la regla de la mano derecha,
**+Y apunta hacia el codo** (adelante del antebrazo = −Y; el CONTRATO decía lo contrario, ya corregido por el
coordinador). El putter de `palo.js` tiene el mango en −Z. Si lo dejáramos así (antes), el palo seguía el mango
del mando, que en un puño cerrado va a unos 70° del antebrazo: con los brazos colgando el palo salía casi
horizontal y había que doblar mucho la muñeca para llegar al suelo. En un putt real el palo sigue la línea del
antebrazo con un poco de desvío hacia el pulgar. El mando de la Quest tiene el mango inclinado hacia delante
(unos 20° respecto a un puño neutro), así que el antebrazo cae unos 60-70° del mango hacia −Y. Rx(−50°) lleva el
mango (0, 0, −1) a (0, −0,77, −0,64): el palo queda a 50° del mango hacia el antebrazo, unos 10-15° del antebrazo
hacia el pulgar. La cara sigue en ±X (la palma derecha mira al objetivo, como en un putt). Es una estimación: la
inclinación real del mando no está documentada, por eso el jugador la corrige con los sticks y queda guardada.

**Largo**: se queda en X (calibrar apoyando la cabeza) y en la opción «Largo del palo». No lo paso al ajuste de
agarre: su desplazamiento mueve el palo entero a lo largo del mango del mando, no a lo largo de la vara, y con
el apoyo en el suelo un palo algo largo ya no molesta (se apoya y se acorta solo).

**Apoyo en el suelo** (`actualizarPalo`, cada fotograma en XR): rayo de Rapier hacia abajo bajo la cabeza
(colisores `suelo`, `banda` y `agua`; si no toca nada, el suelo de la habitación). Si la cabeza quedaría por
debajo, sube EN VERTICAL hasta apoyarse (no se desplaza en planta, así el golpe pasa por donde lo lleva la
mano) y el palo se inclina y acorta desde el puño (`palo.pivote`, `palo.verLargo`). Cerca del suelo la cabeza
gira sobre la normal de su cara para dejar la suela plana (también en rampas). Al tocar: pulso suave y un
golpecito grave; deslizando: bucle `mg_roce` y pulsos de 14 ms según la velocidad.

**Golpe** (`barrido` en `palo.js`): subpasos de 4 mm entre la pose anterior y la actual de la cabeza ya
apoyada (posición lineal, orientación slerp), caja de la cabeza ampliada con el radio de la bola (zona algo más
permisiva en talón-punta y alto: `ZONA`). Recuerda por qué cara estaba la bola mientras no la tocaba, así que
pasar despacio a través o empezar el fotograma solapado no cambia de cara. Velocidad: `velocidadEn` de la mano
sobre la posición real de la cabeza, media con el fotograma anterior, proyectada en la normal de la cara;
golpe si ≥ 0,25 m/s (más lento la bola no se mueve y la cabeza se queda pegada a ella). Bola = 1,55 × vn
(tope de la cabeza 4,6 m/s → 7,1 m/s) + 8 % de la componente rasante. Si el empujón sale con la cara ya pegada,
espera hasta 4 fotogramas mientras la velocidad sube. Sin golpes 0,3 s tras volver a «apuntando», tras
teletransportes y tras un salto del seguimiento (>25 cm en un fotograma). Un golpe por estado (pasa a
«rodando»).

**Pruebas por JS** (emulador, envolviendo `entrada._leerXR` para inyectar la pose de la mano derecha con la
orientación calculada a partir de `J.ag.matriz('der')`): swings de péndulo con la cabeza nominal hundida 0, 10
y 30 cm bajo el césped, a 0,3-8 m/s: 24/24. Golpes de refilón (trayectoria a 20-60° de la cara, cara abierta o
cerrada 15-25°, talón y punta a ±7 cm, cabeza 2-3,5 cm en el aire, arco de péndulo, ruido de 8 mm): 22/22.
Empujón desde la bola, pasada lenta y vuelta rápida por la otra cara: salen. No salen (correcto): 0,15 y
0,2 m/s, cara a 10 cm del centro, cabeza 6 cm en el aire, temblor de 1 cm pegado a la bola (la bola no se
mueve ni 1 mm). La velocidad estimada queda un 5-20 % por debajo de la real en swings rápidos (ventana de
regresión del núcleo); el factor 1,55 ya contaba con ella.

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
- `comprobar()` tras el cambio del putter: semillas 298 y 4242, 9/9. Semilla 125: 8/9 (el hoyo 7, con arena,
  deja al solver voraz atascado repitiendo golpes de 0,8 m/s; es del comprobador, no del putter).
- Sin probar en Quest real (el emulador no permite un swing creíble):
  - el ángulo por defecto del agarre (−50°) y la fuerza ×1,55
  - el rendimiento (~72 fps)
  - la mano izquierda
  - el respaldo de 3×3 m sin planos
  El barrido cabeza-bola y el apoyo en el suelo sí tienen pruebas por JS (ver «El putter»).
