# Polideportivo · plan v0 (6-dic-2026)

Cinco deportes en un mismo juego WebXR (Quest 3/3S, sin tienda de Meta): ping pong, bolos, boxeo,
baloncesto y minigolf. Cada uno funciona en RV (con su pista) y en RM (en tu habitación), lleva física real
y tiene su propia personalización. Se cambia de juego desde el menú (botón Y) sin salir de la sesión.

Stack: three.js 0.170 + Rapier 0.19 (wasm) por importmap, sin build. Núcleo en `js/nucleo/`, juegos en
`js/juegos/<id>/`, contrato en `CONTRATO.md`. Todo procedural (sin assets de terceros).

## Lo que hace que se SIENTA bien (común a todos)
1. **Velocidad de la mano bien medida** (regresión de 65 ms en `entrada.js`): lanzar y golpear usan esa velocidad,
   no la diferencia entre dos fotogramas.
2. **Barrido continuo** en golpes rápidos: comprobar la colisión entre la pose anterior y la actual (pala, guante, palo),
   o la pelota atraviesa la pala a 15 m/s.
3. **Háptica en cada contacto**, proporcional al impulso.
4. **Sonido sintetizado según el impulso** (volumen y tono) y el material.
5. **Sombra de contacto** siempre (en RM con `receptorSombras`): sin ella, en RM todo flota.
6. **Fotorrealismo sin assets**: PBR con mapa de entorno, rugosidad variable por textura procedural, normal maps,
   oclusión de contacto falsa (decal oscuro bajo objetos), ACES. Una sola luz con sombra.

## Juegos

### Ping pong
- Mesa reglamentaria (2,74×1,525×0,76 m), red de 15,25 cm, pelota 40 mm / 2,7 g.
- Física propia de la pelota (NO Rapier): gravedad, arrastre cuadrático, efecto Magnus por giro, rebote en mesa con
  pérdida y conversión de giro (liftado acelera y baja, cortado frena y sube), red como obstáculo.
- Pala en la mano (agarre configurable: clásico/lápiz), barrido continuo pala-pelota, la velocidad angular de la mano
  da el efecto. Rival IA con predicción de trayectoria, error humano y estilos (defensivo, atacante).
- Reglas: saque (lanzar con la otra mano con gatillo + golpe), puntos a 11, cambio de saque cada 2, marcador.
- Modos: partido contra la IA, peloteo libre (máquina lanzapelotas con frecuencia y efecto ajustables).
- RM: colocar la mesa en el suelo de tu salón. RV: sala de club con suelo de goma, vallas y focos.
- Personaliza: color de goma, color de mesa, dificultad, estilo del rival, agarre, ayudas (línea de trayectoria).

### Bolos
- Pista reglamentaria (18,29 m hasta el bolo 1, 1,05 m de ancho), canaletas, 10 bolos con forma real (perfil torneado
  por LatheGeometry, 1,5 kg, colisor compuesto), bola 6-7 kg con agujeros.
- Aceite: fricción baja los primeros ~12 m y alta al final → el giro de la muñeca al soltar produce gancho real.
- Coger la bola con agarre, soltarla al abrir: velocidad y giro de la mano. Retorno de bola, máquina que recoge bolos
  (barredora y colocador animados).
- Puntuación oficial de 10 frames (strikes, spares, décimo frame) con tabla.
- RM: la pista sale de tu suelo y «atraviesa» la pared hacia una bolera (portal), o modo corto.
- Personaliza: peso y color/acabado de la bola, ayudas (flechas/guías), longitud de pista en RM, iluminación (normal, cósmica).

### Boxeo
- Rival humanoide procedural (cuerpo, cuello, cabeza modelada con rasgos), animación procedural por IK:
  guardia, desplazamiento, esquivas (rotación, agacharse), bloqueos, golpes (jab, cross, gancho, uppercut) con telegrafía.
- Guantes en las manos (cuerpo cinemático), detección por zonas: cabeza (frente, mejillas, mandíbula, nariz, ojos), cuerpo
  (hígado, plexo). Daño = masa efectiva × velocidad del puño en la dirección del impacto; contra-golpe y golpe limpio cuentan más.
- **Desgaste y daño en la cara**: mapa de daño por zona que se pinta en textura (enrojecimiento → moratón morado → amarillento),
  hinchazón por desplazamiento de vértices (pómulo, ceja, labio), ceja/labio partido con sangre que gotea (partículas + decal),
  ojo que se cierra al hincharse, sudor (brillo creciente), boca abierta al cansarse. Reacción física: cabeza con muelle y
  amortiguación que recibe el impulso (latigazo), tambaleo, caída a la lona y cuenta.
- Rival con aguante (stamina) y salud: baja guardia al cansarse, respira fuerte, más lento; el jugador también recibe
  (visión roja/borrosa, vibración, viñeta) y tiene aguante propio.
- Asaltos de 3 min con campana, descanso, KO / KOT / puntos.
- RM: el rival aparece en tu habitación. RV: ring con cuerdas, focos y público tenue.
- Personaliza: rival (aspecto: piel, pelo, complexión), dificultad, color de guantes, duración del asalto, sangre sí/no.

### Baloncesto
- Canasta reglamentaria (aro a 3,05 m, 45 cm, tablero 1,83×1,07, red con física de cuerdas simplificada que se mueve),
  balón 24 cm / 600 g con textura de gajos y rugosidad.
- Coger con una o dos manos (agarre), lanzar con la velocidad de la mano, **botar** (empujar hacia abajo con la mano
  abierta: el balón vuelve a la mano).
- Modos: tiros libres (racha, %), «21» contra un NPC (rebote, el que coge el rebote ataca; tiro desde fuera = 2, dentro
  = 1 …; el NPC bota, se mueve, tira y defiende), y tiro desde posiciones.
- RM: **colocas la canasta donde quieras** (en una pared o en el suelo con poste); a partir de ella se dibujan en el suelo
  la línea de tiro libre, la zona y la línea de 3 (proyectadas sobre tu suelo). RV: pista exterior de barrio o pabellón.
- Personaliza: color del balón, aspecto del rival, dificultad, altura del aro (2,6 / 3,05), red (cuerda/cadena).

### Minigolf
- Generador procedural de hoyos (semilla compartible): rampas, curvas peraltadas, molinos, túneles, puentes, loops,
  obstáculos móviles, agua/arena. Física Rapier con colisores de malla y bola con rodadura y fricción de césped.
- Palo (putter) en la mano: barrido continuo palo-bola, la cara del palo determina la dirección.
- RM: **el recorrido se adapta a tu habitación**: lee el suelo y los muebles (planos/mallas detectadas) y genera hoyos que
  rodean tus muebles, usan las paredes como banda y tu mesa como plataforma alta con rampa.
- 9 hoyos, par, tarjeta de puntuación.
- Personaliza: color de bola, tema (jardín, neón, desierto), dificultad del generador, semilla.

## Fases
- F0 núcleo ✔ (este commit): entrada, física, audio, sitio RM, paneles, menú y cambio de juego.
- F1 los cinco juegos en paralelo (un agente por juego, rama `feat/<id>`), cada uno jugable en PC, RV y RM emulados.
- F2 fusión, QA de cambio de juego (fugas de memoria, audio), publicación en GitHub Pages si el fundador lo pide.
- Puerta: probar en las Quest (sensación de golpe, rendimiento ~72 fps).
