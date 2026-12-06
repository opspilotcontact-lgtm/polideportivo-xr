# Contrato de un juego

Cada juego vive en `js/juegos/<id>/` (el que quiera, varios archivos) y su `index.js` exporta por defecto:

```js
export default {
  id: 'bolos',
  nombre: 'Bolos',
  descripcion: 'Texto de 1-2 frases para el menú.',
  opciones: [ /* esquema de personalización, ver abajo */ ],
  async crear(ctx) { /* monta todo bajo ctx.raiz */ return instancia; },
};
```

## La instancia que devuelve `crear`

| Miembro | Obligatorio | Qué hace |
|---|---|---|
| `actualizar(dt, t, frame)` | sí | Cada fotograma (no se llama en pausa). `dt` en s, ya limitado a 0,05. |
| `destruir()` | sí | Libera lo que no cuelgue de `ctx.raiz` (física `f.destruir()`, bucles de audio, listeners, `puntero.quitar`). Lo que cuelga de `ctx.raiz` lo libera el núcleo. |
| `aplicarOpciones(valores, idCambiado)` | no | Aplica la personalización en caliente. Si falta, el menú ofrece «Aplicar y reiniciar». |
| `acciones()` | no | `[{ texto, fn }]` extra en el menú de pausa (p.ej. «Nueva partida», «Tiros libres»). |
| `recolocar()` | no | Solo RM: vuelve a colocar el juego en la habitación (usa `ctx.sitio.colocar`). |
| `mandosOcultos` | no | `true` si el juego sustituye los mandos por sus objetos (palas, guantes). |

## `ctx`

- `THREE`, `escena`, `raiz` (Group del juego), `camara`, `renderer`.
- `modo`: `'ar'` (RM, passthrough: fondo `null`, NO tapar la habitación), `'vr'` (pista completa) o `'pc'`.
- `entrada`: `entrada.izq` / `entrada.der` → `pos`, `quat`, `vel`, `velAng`, `pre` (pos anterior), `grip` (Group con la pose, cuelga ahí lo que lleve la mano), `gatillo`/`agarre` (0..1), `pulsado(b)`, `soltado(b)`, `mantenido(b)` con b ∈ `gatillo, agarre, stick, a, b`; `stick` (Vector2), `vibrar(intensidad, ms)`, `velocidadEn(puntoMundo)`, `ocupadaUI` (el rayo está sobre un panel: ignora su gatillo). `entrada.verMandos(bool)`. `entrada.tecla(code)` / `teclaPulsada(code)` para el PC.
  - Botón **Y** (izquierda `b`) está reservado para el menú. Libres: gatillos, agarres, A/B derecha, X izquierda, sticks.
- `audio`: `buffer(nombre, s, fn)` sintetiza y cachea; `sonar(nombre, { en, volumen, tono, filtro })`; `bucle(nombre, {en}) → { ajustar(vol, tono, pos), parar }`. Generadores en `js/nucleo/audio.js` (`golpe`, `ruidoFiltrado`).
- `fisica`: `{ cargarRapier, Fisica }` (ver `js/nucleo/fisica.js`): paso fijo, mallas interpoladas, `cinematico()` para palas/guantes, `alContacto()`, `cadaPaso()` para fuerzas propias, `trimesh()`.
- `agarre(id, { rot: [gx, gy, gz] (grados, Euler YXZ), pos: [x, y, z] (m) }, nombre)` → ajuste de cómo se sujeta un objeto respecto al mando, definido para la mano DERECHA (la izquierda va en espejo). Cuelga tu objeto de `ag.grupo(mano)` (hijo del grip) o usa `ag.matriz('der'|'izq')`; `ag.alCambiar(fn)`. El jugador lo calibra desde la pausa («Ajustar agarre», con los sticks) y queda guardado. El núcleo quita y libera esos grupos al salir.
  - Ejes del gripSpace (especificación WebXR §10.1): origen en el centro de los dedos cerrados; **−Z a lo largo del mango hacia el pulgar**; **+X sale del dorso** de la mano derecha (palma derecha → −X; en la izquierda al revés); **+Y ≈ hacia el brazo (el codo)**: es dextrógiro, así que con palma −X y pulgar −Z, +Y apunta hacia atrás. Así, con el puño cerrado: nudillos/golpe ≈ **−Y**, palma ≈ −X (derecha), pulgar ≈ −Z.
- `sitio` (RM): `colocar({ sobre: 'suelo'|'mesa'|'pared', fantasma })` → `{ pos, quat, normal, yaw }`; `planos`, `mesas()`, `paredes()`, `suelo()`, `habitacion()` → `{ poligono, obstaculos, ySuelo, real, mallas }`. En RV/PC `colocar` usa un plano virtual y `habitacion()` da 3×3 m.
- `entorno.cargarHDRI(renderer, nombre)` → `Promise<{ entorno, fondo }>` con HDRI reales de Poly Haven (CC0) en `assets/hdri/`: `estudio`, `neutro`, `gimnasio`, `bolera`, `nave`, `atardecer`, `cielo`, `noche`, `anochecer` (ver `entorno.HDRI`). Pon `escena.environment = entorno` SIEMPRE (también en RM: da reflejos reales) y `escena.background = fondo` solo en RV (en RM el fondo es `null`). Son compartidas: no las liberes; el núcleo restaura el entorno al salir. `escena.backgroundIntensity`/`environmentIntensity` para ajustar.
- `entorno`: `luzConSombra`, `receptorSombras` (OBLIGATORIO en RM bajo los objetos), `texturaLienzo`, `ruido2D`, `normalDesdeAltura`, `mapaDesdeEscena`, `liberar`.
- `Panel` (UI en el mundo; ver `js/nucleo/panel.js`) y `puntero.registrar(panel)` para que sea pulsable. Para marcadores usa `new Panel({ interactivo: false })`.
- `guardarOpciones({ id: valor })` guarda cambios de personalización hechos desde el juego (p.ej. una acción de pausa).
- `opciones` (valores actuales), `datos()` / `guardarDatos(obj)` (récords en localStorage), `avisar(texto, s)`, `pausar()`, `volverAlMenu()`, `mapaEntorno`.
- `pc.camara([x,y,z], [x,y,z])`: coloca la cámara en el PC (en XR no hace nada).

## Esquema de opciones

```js
{ id: 'peso', nombre: 'Peso de la bola', tipo: 'opcion', opciones: [{ v: 12, n: '12 lb' }, …], def: 14 }
{ id: 'color', nombre: 'Color', tipo: 'color', opciones: ['#c0392b', '#2c3e50', …], def: '#c0392b' }
{ id: 'velocidad', nombre: 'Velocidad del rival', tipo: 'numero', min: 0.5, max: 1.5, paso: 0.1, def: 1, formato: v => `${Math.round(v*100)} %` }
{ id: 'ayudas', nombre: 'Ayudas', tipo: 'si', def: true }
```

## Reglas comunes

- Coordenadas: metros, suelo en y=0 (local-floor), el jugador empieza en el origen mirando a −Z.
- RM: `escena.background` es `null`; NO pintes suelo ni paredes que tapen la habitación (sí el objeto de juego, sombras con `receptorSombras`). Coloca el juego con `sitio.colocar` al empezar.
- RV: construye la pista/sala entera y bien iluminada.
- Todo procedural o CC0; nada de marcas, logos ni personajes reales.
- Rendimiento Quest 3S: ~72 fps. Pocas luces con sombra (1, como mucho 2), geometrías fusionadas, texturas ≤ 2048, sin postprocesado pesado.
- Pruebas en el PC: `python servir_lan.py --local` → http://127.0.0.1:18765/?pc&juego=<id> ; RV emulada: `?emular&juego=<id>`.
