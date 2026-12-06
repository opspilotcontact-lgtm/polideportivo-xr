// Minigolf procedural. RV/PC: parque temático con el recorrido completo. RM: cada hoyo se genera dentro
// de tu habitación (rodea muebles, usa paredes como banda, sube a la mesa con rampa).
// Piezas: azar (semilla) → rejilla → generador (camino + rasgos + par) → trazado (línea central) →
// construir (mallas + datos de física) → mundo (Rapier: calle, bandas, cinemáticos, bola) → este archivo
// (estado de juego, putter, ayudas, cámara, puntuación, UI). Depuración: window.__minigolf.
import * as THREE from 'three';
import { crearAzar, mezclar } from './azar.js';
import { generarRecorrido } from './recorrido.js';
import { construirHoyo, ondearBandera, R_BOLA, R_COPA } from './construir.js';
import { MundoHoyo, Bola } from './mundo.js';
import { crearMateriales, materialBola, TEMAS } from './materiales.js';
import { construirParque } from './parque.js';
import { Palo, barrido, CABEZA, V_MIN_GOLPE } from './palo.js';
import { prepararSonidos, sonidoBanda } from './sonidos.js';
import { pintarMarcador, pintarTarjeta, NOMBRES_RESULTADO } from './ui.js';
import { masCercana, fueraDelRecorrido } from './trazado.js';
import { comprobarRecorrido } from './comprobador.js';

const OPCIONES = [
  { id: 'color', nombre: 'Color de bola', tipo: 'color', opciones: ['#f4f4ee', '#ff5a36', '#ffd21f', '#2ee66b', '#2fa8ff', '#ff4fd8'], def: '#ff5a36' },
  { id: 'tema', nombre: 'Tema', tipo: 'opcion', opciones: [{ v: 'jardin', n: 'Jardín' }, { v: 'neon', n: 'Neón' }, { v: 'desierto', n: 'Desierto' }], def: 'jardin' },
  { id: 'dificultad', nombre: 'Dificultad', tipo: 'opcion', opciones: [{ v: 0, n: 'Fácil' }, { v: 1, n: 'Normal' }, { v: 2, n: 'Difícil' }], def: 1 },
  { id: 'hoyos', nombre: 'Hoyos', tipo: 'opcion', opciones: [{ v: 3, n: '3' }, { v: 6, n: '6' }, { v: 9, n: '9' }], def: 9 },
  { id: 'semilla', nombre: 'Semilla', tipo: 'numero', min: 0, max: 999, paso: 1, def: 0, formato: v => v === 0 ? 'Nueva cada vez' : '#' + v },
  { id: 'linea', nombre: 'Línea de tiro', tipo: 'si', def: true },
  { id: 'mano', nombre: 'Mano del palo', tipo: 'opcion', opciones: [{ v: 'der', n: 'Derecha' }, { v: 'izq', n: 'Izquierda' }], def: 'der' },
  { id: 'largo', nombre: 'Largo del palo', tipo: 'numero', min: 0.6, max: 1.1, paso: 0.02, def: 0.86, formato: v => `${Math.round(v * 100)} cm` },
];

const ARRIBA = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix3(), _s = new THREE.Vector3(), _q2 = new THREE.Quaternion();
// Agarre por defecto del putter (mano derecha; ver NOTAS.md): el palo sale del puño 50° por debajo del eje del
// mango (−Z del gripSpace) hacia −Y (adelante del antebrazo), o sea, casi en la línea del antebrazo.
const AGARRE_PUTTER = { rot: [-50, 0, 0], pos: [0, 0, 0] };
const V_CABEZA_MAX = 4.6, FACTOR_BOLA = 1.55, V_BOLA_MAX = 7.5;
const espera = ms => new Promise(r => setTimeout(r, ms));
const solCache = new WeakMap();

/** Dirección del sol (píxel más brillante) y color del horizonte de un HDRI equirectangular. */
function solDeHDRI(tex) {
  if (!tex?.image?.data) return null;
  if (solCache.has(tex)) return solCache.get(tex);
  const { data, width: W, height: H } = tex.image;
  const half = data instanceof Uint16Array, canales = data.length / (W * H);
  const val = i => half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i];
  let mejor = -1, bx = 0, by = 0;
  for (let y = 0; y < H * 0.5; y += 2) for (let x = 0; x < W; x += 2) {
    const i = (y * W + x) * canales, l = val(i) * 0.3 + val(i + 1) * 0.59 + val(i + 2) * 0.11;
    if (l > mejor) { mejor = l; bx = x; by = y; }
  }
  const hz = new THREE.Color(0, 0, 0); let n = 0;
  for (let y = Math.floor(H * 0.47); y < H * 0.5; y++) for (let x = 0; x < W; x += 8) { const i = (y * W + x) * canales; hz.r += val(i); hz.g += val(i + 1); hz.b += val(i + 2); n++; }
  hz.multiplyScalar(1 / n);
  const u = (bx + 0.5) / W, v = 1 - (by + 0.5) / H;
  const lat = (v - 0.5) * Math.PI, lon = (u - 0.5) * 2 * Math.PI;
  const dir = new THREE.Vector3(Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat));
  if (tex.flipY === false) dir.y = -dir.y;
  const r = { dir: dir.normalize(), horizonte: hz, brillo: mejor };
  solCache.set(tex, r);
  return r;
}

class Minigolf {
  constructor(ctx) {
    this.ctx = ctx; this.op = { ...ctx.opciones }; this.modo = ctx.modo;
    this.estado = 'cargando';
    this.tFis = 0; this.golpes = []; this.actual = 0; this.golpesHoyo = 0;
    this.construidos = []; this.efectos = [];
    this.camYaw = 0; this.camDist = 1.6; this.camAlt = 1.0; this.camPos = new THREE.Vector3(); this.camMira = new THREE.Vector3();
    this.ultimoReposo = new THREE.Vector3();
    this.cab = null; this.cabAntes = null; this.vCab = null;   // pose de la cabeza del putter (recorrido)
    this.memGolpe = { lado: 0 }; this.bloqueo = 0; this.tGolpe = 9; this.tRoce = 0; this.velRoce = 0;
    this.mandosOcultos = ctx.modo !== 'pc';
  }

  // ------------------------------------------------------------------ arranque
  async iniciar() {
    const { THREE: _T, fisica, audio, entorno, raiz } = this.ctx; void _T;
    this.R = await fisica.cargarRapier();
    this.f = new fisica.Fisica(this.R, { hz: 120, maxPasos: 8 });
    this.mh = new MundoHoyo(this.R, this.f.mundo);
    this.bola = new Bola(this.R, this.f.mundo, { x: 0, y: -50, z: 0 });
    this.f.cadaPaso(h => this.pasoFisico(h));
    prepararSonidos(audio);
    this.rodar = audio.bucle('mg_rodar', { en: new THREE.Vector3() });
    // bola
    this.mallaBola = new THREE.Mesh(new THREE.SphereGeometry(R_BOLA, 32, 20), materialBola(entorno, this.op.color));
    this.mallaBola.castShadow = true; this.mallaBola.name = 'bola';
    raiz.add(this.mallaBola);
    this.f.vincular(this.bola.cuerpo, this.mallaBola);
    // sombra de contacto falsa (en RM sin ella la bola flota)
    const sc = document.createElement('canvas'); sc.width = sc.height = 64;
    const g = sc.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    this.sombraBola = new THREE.Mesh(new THREE.PlaneGeometry(R_BOLA * 3.2, R_BOLA * 3.2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.sombraBola.renderOrder = 2; raiz.add(this.sombraBola);
    // luces (una sola con sombra)
    this.luz = entorno.luzConSombra({ caja: 3, mapa: 2048, intensidad: 2.4 });
    this.luz.shadow.normalBias = 0.01; this.luz.shadow.bias = -0.0003;
    raiz.add(this.luz, this.luz.target);
    this.hemi = new THREE.HemisphereLight('#dfe8ff', '#4a3b2a', 0.35); raiz.add(this.hemi);
    // línea de tiro
    this.linea = this.crearLinea(); raiz.add(this.linea);
    // putter
    const datos = this.ctx.datos();
    this.largo = datos.largo || this.op.largo;
    if (this.modo !== 'pc') {
      this.palo = new Palo(this.op.color); this.palo.ajustar(this.largo);
      this.ag = this.ctx.agarre('putter', AGARRE_PUTTER, 'Putter');
      this.roce = audio.bucle('mg_roce', { en: new THREE.Vector3() });
    }
    // marcador y tarjeta
    const { Panel, puntero } = this.ctx;
    this.marcador = new Panel({ ancho: 0.16, alto: 0.1, ppm: 2600, interactivo: false, nombre: 'marcadorMinigolf' });
    this.marcador.mesh.renderOrder = 950;
    this.tarjeta = puntero.registrar(new Panel({ ancho: 1.0, alto: 0.62, nombre: 'tarjetaMinigolf' }));
    this.tarjeta.mesh.visible = false; raiz.add(this.tarjeta.mesh);
    this.colocarManos();
    window.__minigolf = this.depuracion();
    this.preparar();   // sigue en segundo plano (en RM puede esperar a los planos o a la retícula)
  }

  async preparar() {
    try {
      await this.aplicarTema(this.op.tema, false);
      await this.nuevoRecorrido(this.semillaInicial());
    } catch (e) { console.error('Minigolf: error al preparar', e); this.ctx.avisar('Error en minigolf: ' + e.message, 5); }
  }
  semillaInicial() { return this.op.semilla > 0 ? this.op.semilla : 1 + Math.floor(Math.random() * 999); }

  colocarManos() {
    const { entrada, camara } = this.ctx;
    const manoPalo = this.op.mano === 'izq' ? entrada.izq : entrada.der;
    const otra = manoPalo === entrada.der ? entrada.izq : entrada.der;
    this.manoPalo = manoPalo; this.otraMano = otra;
    if (this.palo) { this.ag.grupo(manoPalo).add(this.palo.grupo); this.cab = null; }
    this.marcador.mesh.removeFromParent();
    if (this.modo === 'pc') { this.marcador.mesh.position.set(-0.22, 0.13, -0.5); this.marcador.mesh.rotation.set(0, 0, 0); this.marcador.mesh.scale.setScalar(1); camara.add(this.marcador.mesh); }
    else { this.marcador.mesh.position.set(0, 0.075, 0.03); this.marcador.mesh.rotation.set(-0.75, 0, 0); otra.grip.add(this.marcador.mesh); }
  }

  // ------------------------------------------------------------------ tema
  async aplicarTema(id, reconstruir = true) {
    const { entorno, renderer, escena } = this.ctx;
    this.tema = TEMAS[id] || TEMAS.jardin; this.idTema = TEMAS[id] ? id : 'jardin';
    const viejo = this.M;
    this.M = crearMateriales(entorno, this.idTema);
    const hdri = await entorno.cargarHDRI(renderer, this.tema.hdri);
    escena.environment = hdri.entorno;
    escena.environmentIntensity = this.idTema === 'neon' ? 0.55 : 1;
    if (this.modo !== 'ar') { escena.background = hdri.fondo; escena.backgroundIntensity = this.idTema === 'neon' ? 0.8 : 1; }
    const sol = solDeHDRI(hdri.fondo);
    this.dirSol = sol && sol.dir.y > 0.08 ? sol.dir.clone() : new THREE.Vector3(0.45, 0.8, 0.35).normalize();
    if (this.idTema === 'neon') this.dirSol = new THREE.Vector3(-0.3, 0.9, 0.25).normalize();
    if (this.modo === 'ar') this.dirSol = new THREE.Vector3(0.25, 1, 0.15).normalize();
    const colLuz = { jardin: '#fff2df', neon: '#a99cff', desierto: '#ffc690' }[this.idTema];
    this.luz.color.set(colLuz);
    this.luz.intensity = this.modo === 'ar' ? 1.6 : { jardin: 2.8, neon: 0.7, desierto: 2.4 }[this.idTema];
    this.hemi.intensity = this.modo === 'ar' ? 0.4 : this.idTema === 'neon' ? 0.15 : 0.25;
    renderer.toneMappingExposure = this.tema.exposicion;
    if (this.modo !== 'ar' && sol) {
      const hz = sol.horizonte.clone(); const m = Math.max(hz.r, hz.g, hz.b, 1e-3); if (m > 1) hz.multiplyScalar(1 / m);
      escena.fog = new THREE.Fog(hz.convertLinearToSRGB(), 35, 120);
    }
    if (reconstruir && this.rec) {
      this.desmontarVisual();
      this.montarVisual();
      this.empezarHoyo(this.actual, { conservar: true });
    }
    if (viejo) for (const m of viejo.todos()) { for (const k in m) { const v = m[k]; if (v && v.isTexture && !v.userData?.compartida) v.dispose(); } m.dispose(); }
  }

  // ------------------------------------------------------------------ recorrido
  async nuevoRecorrido(semilla) {
    const { sitio, avisar } = this.ctx;
    this.estado = 'cargando';
    this.semilla = semilla;
    let hab = null, rect = null;
    if (this.modo === 'ar') {
      const r = await this.obtenerHabitacion();
      hab = r.hab; rect = r.rect;
    }
    const cam = new THREE.Vector3(); this.ctx.camara.getWorldPosition(cam);
    const t0 = performance.now();
    this.rec = generarRecorrido({ semilla, modo: this.modo, dificultad: this.op.dificultad, nHoyos: this.op.hoyos, hab, rect, jugador: { x: cam.x, z: cam.z } });
    if (!this.rec.hoyos.length) { avisar('No cabe un hoyo aquí: busca más espacio libre y recoloca', 6); this.estado = 'sinHueco'; return; }
    this.generadoMs = performance.now() - t0;
    this.golpes = this.rec.hoyos.map(() => null);
    this.desmontarVisual();
    this.montarVisual();
    if (this.modo === 'ar') {
      const msg = this.rec.real ? `Recorrido adaptado a tu habitación${this.rec.hoyos.some(h => h.def.celdas.some(c => c.suelo === 'mesa')) ? ' (¡sube a tu mesa!)' : ''}` : 'Recorrido de 3×3 m';
      avisar(msg, 3);
    }
    void sitio;
    this.empezarHoyo(0);
  }

  async obtenerHabitacion() {
    const { sitio, avisar } = this.ctx;
    for (let i = 0; i < 30 && !sitio.hayPlanos; i++) await espera(100);
    if (sitio.hayPlanos) { const h = sitio.habitacion(); if (h.real) return { hab: h }; }
    // sin planos: rectángulo de 3×3 m colocado con la retícula
    this.estado = 'colocando';
    avisar('Sin escaneo de la habitación: apunta al suelo y pulsa el gatillo (3×3 m)', 6);
    const fantasma = new THREE.Group();
    const borde = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(3, 3).rotateX(-Math.PI / 2)), new THREE.LineBasicMaterial({ color: '#ffb020' }));
    borde.position.y = 0.01; fantasma.add(borde);
    const r = await sitio.colocar({ sobre: 'suelo', fantasma });
    fantasma.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
    return { rect: { centro: { x: r.pos.x, z: r.pos.z }, yaw: -r.yaw } };
  }

  /** Construye lo visible: en RV todos los hoyos + parque; en RM solo el hoyo actual (al empezarlo). */
  montarVisual() {
    const { raiz, entorno } = this.ctx;
    this.grupoRec = new THREE.Group(); this.grupoRec.name = 'recorrido'; raiz.add(this.grupoRec);
    this.construidos = this.rec.hoyos.map(() => null);
    if (this.modo !== 'ar') {
      this.rec.hoyos.forEach((_, k) => this.construir(k));
      this.parque = construirParque({ entorno, tema: this.idTema, regiones: this.rec.regiones, M: this.M, azar: crearAzar(mezclar(this.semilla, 999)), radio: this.rec.radio });
      this.grupoRec.add(this.parque.grupo);
    } else {
      const caja = this.rec.rejilla.caja();
      const rs = entorno.receptorSombras(caja.max.x - caja.min.x + 1, caja.max.z - caja.min.z + 1, 0.32);
      rs.position.set((caja.min.x + caja.max.x) / 2, this.rec.rejilla.ySuelo + 0.002, (caja.min.z + caja.max.z) / 2);
      this.grupoRec.add(rs);
    }
  }
  desmontarVisual() {
    if (!this.grupoRec) return;
    this.mh.desmontar();
    this.ctx.entorno.liberar(this.grupoRec); this.grupoRec.removeFromParent();
    this.grupoRec = null; this.construidos = []; this.parque = null;
  }
  construir(k) {
    if (this.construidos[k]) return this.construidos[k];
    const h = this.rec.hoyos[k];
    const C = construirHoyo({ hoyo: h.def, traz: h.traz, rej: h.rej, dims: h.dims, M: this.M, numero: k + 1, modo: this.modo, azar: crearAzar(mezclar(this.semilla, k, 77)) });
    C.salidaInicial = C.salida.clone();
    this.construidos[k] = C;
    this.grupoRec.add(C.grupo);
    return C;
  }
  quitarConstruido(k) {
    const C = this.construidos[k]; if (!C) return;
    this.ctx.entorno.liberar(C.grupo); C.grupo.removeFromParent(); this.construidos[k] = null;
  }

  empezarHoyo(k, { conservar = false } = {}) {
    if (!this.rec || k >= this.rec.hoyos.length) return;
    const anterior = this.actual;
    this.actual = k;
    if (this.modo === 'ar' && anterior !== k) this.quitarConstruido(anterior);
    const C = this.construir(k);
    this.C = C; this.H = this.rec.hoyos[k];
    if (this.modo === 'ar' && !conservar) { C.grupo.scale.y = 0.001; this.revelar = { t: 0 }; this.ctx.audio.sonar('mg_aparece', { volumen: 0.5 }); }
    this.mh.montar(C);
    this.mh.cinematicosA(this.tFis);
    if (!conservar) { this.golpesHoyo = 0; this.ultimoReposo.copy(C.salida); }
    this.bola.colocar(conservar ? this.ultimoReposo : C.salida);
    this.f.colocar(this.bola.cuerpo, conservar ? this.ultimoReposo : C.salida);
    this.estado = 'apuntando'; this.rearmar();
    this.tarjeta.mesh.visible = false;
    // luz que cubre el hoyo
    const caja = C.caja, centro = caja.getCenter(new THREE.Vector3()), tam = caja.getSize(new THREE.Vector3());
    const r = Math.max(tam.x, tam.z) / 2 + 0.6;
    const cam = this.luz.shadow.camera; cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 0.1; cam.far = 40; cam.updateProjectionMatrix();
    this.luz.target.position.copy(centro); this.luz.position.copy(centro).addScaledVector(this.dirSol, 15);
    this.luz.shadow.mapSize.set(this.modo === 'ar' ? 2048 : 2048, 2048);
    this.camYaw = this.yawHacia(this.bola.posicion(_a));
    if (this.modo === 'vr') this.irALaBola(true);
    this.actualizarMarcador();
    this.siguienteAuto = 0;
  }

  // ------------------------------------------------------------------ física
  pasoFisico(h) {
    this.tFis += h;
    this.mh.cinematicosA(this.tFis);
    this.bola.paso(h, this.mh);
  }

  golpear(v) {
    if (this.estado !== 'apuntando') return;
    this.ultimoReposo.copy(this.bola.posicion(_a));
    this.bola.golpear(v);
    this.golpesHoyo++;
    this.estado = 'rodando'; this.tRodando = 0;
    const vel = v.length();
    const p = this.mundoDe(this.ultimoReposo, new THREE.Vector3());
    this.ctx.audio.sonar('mg_putt', { en: p, volumen: Math.min(1, 0.25 + vel * 0.22), tono: 0.92 + Math.min(0.25, vel * 0.04) });
    this.manoPalo?.vibrar(Math.min(1, 0.25 + vel * 0.15), 28);
    this.actualizarMarcador();
  }

  // ------------------------------------------------------------------ bucle
  actualizar(dt, t) {
    this.t = t;
    if (this.revelar) {
      this.revelar.t += dt;
      const x = Math.min(1, this.revelar.t / 0.9), k = 1.70158;
      const eob = 1 + (k + 1) * Math.pow(x - 1, 3) + k * Math.pow(x - 1, 2);   // easeOutBack
      if (this.C) this.C.grupo.scale.y = Math.max(0.001, x >= 1 ? 1 : eob);
      if (x >= 1) this.revelar = null;
    }
    if (!this.C || this.estado === 'cargando' || this.estado === 'colocando' || this.estado === 'sinHueco') return;
    this.f.paso(dt);
    const tVis = this.tFis - this.f.h + this.f.alfa * this.f.h;
    for (const C of this.construidos) if (C) for (const mv of C.moviles) mv.pose(tVis, mv.grupo.position, mv.grupo.quaternion);
    ondearBandera(this.C.bandera, t, this.idTema === 'desierto' ? 1.3 : 1);
    if (this.M.aguaNormal) { this.M.aguaNormal.offset.x = t * 0.03; this.M.aguaNormal.offset.y = t * 0.017; }
    this.parque?.animar(t);
    this.ctx.raiz.updateMatrixWorld();
    this.inv = _m.copy(this.ctx.raiz.matrixWorld).invert();

    const B = this.bola.posicion(new THREE.Vector3());
    const v = this.bola.velocidad(new THREE.Vector3()), rapidez = v.length();
    // sonido de rodar, impactos
    const Bw = this.mundoDe(B, new THREE.Vector3());
    this.rodar.ajustar(this.bola.enSuelo && this.estado === 'rodando' ? Math.min(0.55, rapidez * 0.28) : 0, 0.75 + Math.min(0.6, rapidez * 0.15), Bw);
    if (this.bola.impacto) {
      const im = this.bola.impacto; this.bola.impacto = null;
      if (this.estado === 'rodando' || this.estado === 'enHoyo') {
        if (im.vertical) this.ctx.audio.sonar('mg_suelo', { en: Bw, volumen: Math.min(0.8, im.fuerza * 0.4) });
        else { this.ctx.audio.sonar(sonidoBanda(this.tema), { en: Bw, volumen: Math.min(1, 0.15 + im.fuerza * 0.35), tono: 0.9 + Math.random() * 0.2 }); this.manoPalo?.vibrar(Math.min(0.3, im.fuerza * 0.08), 12); }
      }
    }
    // sombra falsa
    if (this.bola.enSuelo && B.y > this.C.copa.pos.y - 0.02) {
      this.sombraBola.visible = true;
      this.sombraBola.position.copy(B).addScaledVector(this.bola.normal, -R_BOLA + 0.0015);
      this.sombraBola.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.bola.normal);
    } else this.sombraBola.visible = false;
    // bandera: se levanta cuando la bola rueda cerca
    const dCopa = Math.hypot(B.x - this.C.copa.pos.x, B.z - this.C.copa.pos.z);
    const palo = this.C.bandera.getObjectByName('palo');
    const subir = (this.estado === 'rodando' && dCopa < 0.9) || this.estado === 'enHoyo' ? 0.16 : 0;
    palo.position.y += (palo.userData.y0 + subir - palo.position.y) * Math.min(1, dt * 6);

    if (this.palo) this.actualizarPalo(dt);
    switch (this.estado) {
      case 'apuntando': this.entradaGolpe(B, dt); break;
      case 'rodando': {
        this.tRodando += dt;
        this.linea.visible = false; this.palo?.activo(false);
        if (dCopa < R_COPA - 0.002 && B.y < this.C.copa.pos.y - R_BOLA * 0.5) { this.alHoyo(); break; }
        if (this.bola.zona === 'agua') { this.penalizar('¡Al agua! +1', 'mg_agua', Bw); break; }
        if (B.y < this.C.yMin - 0.3) { this.penalizar('Fuera del recorrido: +1', 'mg_fallo', Bw); break; }
        if (this.bola.quieta > 0.35 || this.tRodando > 25) {
          if (fueraDelRecorrido(this.C.muestras, B)) { this.penalizar('Fuera del recorrido: +1', 'mg_fallo', Bw); break; }
          this.estado = 'apuntando'; this.rearmar(); this.ultimoReposo.copy(B);
          this.bola.colocar(B); this.f.colocar(this.bola.cuerpo, B);
          if (this.golpesHoyo >= this.H.def.par + 6) { this.ctx.avisar('Máximo de golpes', 2); this.terminarHoyo(); break; }
          this.camYaw = this.yawHacia(B);
          if (this.modo === 'vr') this.siguienteAuto = 0.35;
        }
        break;
      }
      case 'enHoyo':
        this.tHoyo += dt;
        if (this.tHoyo > 1.6 && !this.tarjeta.mesh.visible) this.mostrarTarjeta();
        if (this.tarjeta.mesh.visible && this.tHoyo > 9 && this.actual < this.rec.hoyos.length - 1) this.siguienteHoyo();
        break;
      case 'penalizado':
        this.tPen -= dt;
        if (this.tPen <= 0) {
          this.estado = 'apuntando'; this.rearmar();
          this.bola.colocar(this.ultimoReposo); this.f.colocar(this.bola.cuerpo, this.ultimoReposo);
          if (this.modo === 'vr') this.siguienteAuto = 0.2;
        }
        break;
    }
    if (this.siguienteAuto > 0) { this.siguienteAuto -= dt; if (this.siguienteAuto <= 0) this.irALaBola(); }
    this.controlesComunes(B);
    if (this.modo === 'pc') this.camaraPC(B, dt);
    this.animarEfectos(dt);
  }

  /** Entrada de golpe: putter en XR, arrastrar con el ratón en el PC. */
  entradaGolpe(B, dt) {
    void dt;
    const { entrada } = this.ctx;
    this.linea.visible = false;
    if (this.modo === 'pc') {
      const der = entrada.der;
      if (der.pulsado('gatillo') && !der.ocupadaUI) this.arrastre = true;
      if (this.arrastre) {
        if (der.pulsado('agarre')) { this.arrastre = false; return; }
        const o = der.rayo.getWorldPosition(_a), d = _b.set(0, 0, -1).applyQuaternion(der.rayo.getWorldQuaternion(_q));
        const ol = o.clone().applyMatrix4(this.inv), dl = d.clone().transformDirection(this.inv);
        if (Math.abs(dl.y) < 1e-3) return;
        const tt = (B.y - ol.y) / dl.y; if (tt <= 0) return;
        const p = ol.addScaledVector(dl, tt);
        const dir = p.sub(B); dir.y = 0;
        const dist = dir.length(); if (dist < 1e-3) return;
        dir.normalize();
        const vel = Math.min(7, Math.max(0.15, dist * 2.4));
        this.dibujarLinea(B, dir, Math.min(dist, 4), true, vel / 7);
        if (der.soltado('gatillo') || !der.mantenido('gatillo')) {
          this.arrastre = false;
          if (dist > 0.03) this.golpear(this.tangente(dir).multiplyScalar(vel));
        }
      }
      return;
    }
    // XR: barrido de la cabeza del putter (ya apoyada en el suelo, ver actualizarPalo) contra la bola
    const mano = this.manoPalo, c = this.cab;
    if (!mano.conectada || !c) return;
    this.palo.activo(true);
    const a0 = this.cabAntes || c;
    const vMin = this.bloqueo > 0 ? Infinity : V_MIN_GOLPE;
    if (this.bloqueo > 0) this.bloqueo -= dt;
    const r = barrido(a0.H, a0.Q, c.H, c.Q, B, this.vCab, this.memGolpe, vMin);
    if (r?.golpe?.solapado) {
      // empujón desde parado con la cara ya pegada: la velocidad estimada aún está subiendo; espera unos
      // fotogramas (máx. ~50 ms) y usa la mayor, para que el empujón no salga flojo
      const p = this.pendiente ??= { k: 0, vn: 0, dir: r.golpe.dir };
      p.k++;
      const subiendo = r.golpe.vn > p.vn * 1.04;
      p.vn = Math.max(p.vn, r.golpe.vn);
      if (subiendo && p.k < 4) return;
      r.golpe.vn = p.vn;
    }
    // si mientras esperaba la cabeza ya ha salido de la bola, el golpe pendiente sale igual
    const res = r?.golpe ? r : this.pendiente ? { golpe: { dir: this.pendiente.dir, vn: this.pendiente.vn, f: 0 } } : r;
    if (!res?.golpe) this.pendiente = null;
    if (res?.golpe) {
      this.pendiente = null;
      const { dir, vn } = res.golpe;
      const dirT = this.tangente(dir);
      if (dirT.lengthSq() > 1e-4) {
        dirT.normalize();
        const tang = this.tangente(this.vCab.clone().addScaledVector(dir, -vn));
        const vb = dirT.multiplyScalar(Math.min(V_CABEZA_MAX, vn) * FACTOR_BOLA).addScaledVector(tang, 0.08);
        if (vb.length() > V_BOLA_MAX) vb.setLength(V_BOLA_MAX);
        this.ultimoGolpe = { vn: +vn.toFixed(3), vb: +vb.length().toFixed(3), f: +res.golpe.f.toFixed(3) };
        this.golpear(vb);
        this.memGolpe.lado = 0; this.memGolpe.dentro = false; this.tGolpe = 0;
        return;
      }
    }
    if (r?.lento) {
      // toque sin fuerza: la bola no se mueve y la cabeza se queda pegada a ella en vez de atravesarla
      const off = _a.copy(r.lento.dir).multiplyScalar(-r.lento.pen).applyQuaternion(_q.copy(c.Qpiv).invert());
      this.palo.cabeza.position.add(off);
    }
    // línea de tiro: desde la bola, en la dirección de la cara que la mira, con el putter cerca
    if (this.op.linea && c.H.distanceTo(B) < 0.9) {
      const n = _b.set(1, 0, 0).applyQuaternion(c.Q), aT = _c.set(0, 1, 0).applyQuaternion(c.Q);
      const rel = _a.copy(B).sub(c.H);
      if (Math.abs(rel.dot(aT)) < 0.2) {
        const dir = n.clone().multiplyScalar(Math.sign(n.dot(rel)) || 1); dir.y = 0;
        if (dir.lengthSq() > 0.05) this.dibujarLinea(B, dir.normalize(), 3, false, 0.5);
      }
    }
  }

  /** Tras cada cambio a «apuntando» (o teletransporte): sin golpes un instante y sin memoria de cara. */
  rearmar() { this.memGolpe.lado = 0; this.memGolpe.dentro = false; this.pendiente = null; this.bloqueo = 0.3; this.cab = null; this.vCab = null; }

  /** Altura del recorrido bajo (x, z) (rayo hacia abajo desde yDesde): calle, rampas, bandas, obstáculos. */
  sueloBajo(x, z, yDesde) {
    const R = this.R;
    this._raySuelo ??= new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this._raySuelo.origin = { x, y: yDesde, z };
    this._filtroSuelo ??= col => col.__tipo === 'suelo' || col.__tipo === 'banda' || col.__tipo === 'agua';
    const hit = this.f.mundo.castRayAndGetNormal(this._raySuelo, 4, false, undefined, undefined, undefined, undefined, this._filtroSuelo);
    if (hit) {
      const n = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
      if (n.y < 0) n.negate();
      return { y: yDesde - (hit.timeOfImpact ?? hit.toi), n };
    }
    return { y: this.rec?.rejilla?.ySuelo ?? 0, n: ARRIBA.clone() };
  }

  /**
   * Cada fotograma (XR): pose del putter. Si la cabeza quedaría por debajo de la superficie, sube en vertical
   * hasta apoyarse y desliza sobre ella; el palo se inclina y acorta (pivote en el puño) para seguir unido a la
   * cabeza, y la suela se gira para quedar plana. Deja en this.cab la pose de la cabeza en coordenadas del recorrido.
   */
  actualizarPalo(dt) {
    const mano = this.manoPalo, P = this.palo;
    if (!mano.conectada || !this.inv) return;
    P.pivote.quaternion.identity(); P.cabeza.rotation.set(0, 0, 0); P.verLargo(this.largo); P.cabeza.position.set(0, 0, -this.largo);
    P.grupo.updateMatrixWorld(true);
    _m2.multiplyMatrices(this.inv, P.grupo.matrixWorld);
    const G = new THREE.Vector3(), Qg = new THREE.Quaternion(); _m2.decompose(G, Qg, _s);
    const u = new THREE.Vector3(0, 0, -1).applyQuaternion(Qg);
    const L = this.largo, hh = CABEZA.medioAlto;
    const Hn = G.clone().addScaledVector(u, L);
    this.cabNom = { G: G.clone(), u: u.clone(), H: Hn.clone() };
    const yRayo = Math.max(G.y, Hn.y) + 0.05;
    const suelo = this.sueloBajo(Hn.x, Hn.z, yRayo);
    const qIncl = new THREE.Quaternion(); let Lv = L; const H = Hn.clone();
    const contacto = Hn.y < suelo.y + hh;
    if (contacto) {
      // la cabeza sube en vertical hasta apoyarse (no se mueve en planta: el golpe pasa por donde lo lleva la
      // mano); el palo apunta del puño a la cabeza apoyada, así que se inclina y se acorta a la vez
      H.y = suelo.y + hh;
      const d = H.clone().sub(G); Lv = Math.max(0.05, d.length());
      qIncl.setFromUnitVectors(u, d.divideScalar(Lv));
    }
    // visual: inclinación en el marco del grupo y largo
    const Qpiv = qIncl.clone().multiply(Qg);                       // pivote → recorrido
    P.pivote.quaternion.copy(Qg).invert().multiply(qIncl).multiply(Qg);
    P.verLargo(Lv); P.cabeza.position.set(0, 0, -Lv);
    // suela plana cerca del suelo: giro de la cabeza sobre la normal de su cara
    const n1 = new THREE.Vector3(1, 0, 0).applyQuaternion(Qpiv), s1 = new THREE.Vector3(0, 0, 1).applyQuaternion(Qpiv);
    const w = contacto ? 1 : THREE.MathUtils.clamp(1 - (Hn.y - suelo.y - hh) / 0.05, 0, 1);
    let th = 0;
    if (w > 0) {
      const Np = suelo.n.clone().addScaledVector(n1, -n1.dot(suelo.n));
      if (Np.lengthSq() > 1e-4) { Np.normalize(); th = THREE.MathUtils.clamp(Math.atan2(n1.dot(_a.crossVectors(s1, Np)), s1.dot(Np)), -0.7, 0.7) * w; }
    }
    P.cabeza.rotation.x = th;
    const Q = Qpiv.clone().multiply(_q2.setFromAxisAngle(_a.set(1, 0, 0), th));
    // velocidad del punto de impacto: la de la mano (regresión del núcleo) en la posición real de la cabeza
    const Hw = this.mundoDe(H, new THREE.Vector3());
    const vw = mano.velocidadEn(Hw, new THREE.Vector3());
    const vl = vw.applyMatrix3(_m3.setFromMatrix4(this.inv));
    this.vCab = this.vCab ? this.vCab.lerp(vl, 0.5) : vl;
    this.cabAntes = this.cab;
    // salto del seguimiento (o de la mano entre fotogramas): sin barrido ni golpes un momento
    if (this.cabAntes && this.cabAntes.H.distanceTo(H) > 0.25) { this.cabAntes = null; this.bloqueo = Math.max(this.bloqueo, 0.15); this.vCab = vl; this.saltoVel = 0.12; }
    if (this.saltoVel > 0) { this.saltoVel -= dt; this.bloqueo = Math.max(this.bloqueo, 0.02); }
    this.cab = { H, Q, Qpiv, contacto, suelo: suelo.y };
    // roce: háptica suave y sonido mientras la cabeza desliza apoyada
    this.tGolpe += dt;
    const a0 = this.cabAntes;
    const vh = a0 ? Math.hypot(H.x - a0.H.x, H.z - a0.H.z) / Math.max(dt, 1e-3) : 0;
    this.velRoce += (Math.min(4, vh) - this.velRoce) * Math.min(1, dt * 15);
    if (contacto && a0 && !a0.contacto && this.tGolpe > 0.15) {
      mano.vibrar(0.14, 16);
      this.ctx.audio.sonar('mg_suelo', { en: Hw, volumen: 0.12, tono: 1.7 });
    }
    const roza = contacto && this.velRoce > 0.05;
    this.roce?.ajustar(roza ? Math.min(0.45, this.velRoce * 0.35) : 0, 0.8 + Math.min(0.6, this.velRoce * 0.25), Hw);
    this.tRoce -= dt;
    if (roza && this.tRoce <= 0 && this.tGolpe > 0.15) { mano.vibrar(Math.min(0.22, 0.04 + this.velRoce * 0.09), 14); this.tRoce = 0.07; }
  }

  /** Proyecta una velocidad sobre el plano del suelo bajo la bola. */
  tangente(v) {
    const nn = this.bola.enSuelo ? this.bola.normal : ARRIBA;
    return v.clone().addScaledVector(nn, -v.dot(nn));
  }

  controlesComunes(B) {
    const { entrada } = this.ctx;
    const der = entrada.der, izq = entrada.izq;
    if (this.modo === 'vr') {
      if ((der.pulsado('a') && !der.ocupadaUI) || der.pulsado('stick') || izq.pulsado('stick')) this.irALaBola();
      // giro rápido con el stick derecho
      const sx = der.stick.x;
      if (Math.abs(sx) > 0.7 && !this.giroHecho) { this.girarJugador(-Math.sign(sx) * Math.PI / 6); this.giroHecho = true; }
      if (Math.abs(sx) < 0.3) this.giroHecho = false;
    }
    if (this.modo !== 'pc' && izq.pulsado('a')) this.calibrarPalo(B);
    if ((der.pulsado('b') && this.modo !== 'pc') || entrada.teclaPulsada('KeyR')) this.devolverBola();
    if (this.modo === 'pc' && entrada.teclaPulsada('KeyN')) this.siguienteHoyo();
    if (this.estado === 'enHoyo' && this.tarjeta.mesh.visible && this.tHoyo > 2.5 && ((der.pulsado('a') && !der.ocupadaUI) || entrada.teclaPulsada('Space'))) this.continuar();
  }

  devolverBola() {
    if (this.estado !== 'apuntando' && this.estado !== 'rodando') return;
    this.golpesHoyo++;
    this.estado = 'penalizado'; this.tPen = 0.05;
    this.ctx.avisar('Bola devuelta: +1', 1.5);
    this.actualizarMarcador();
  }

  calibrarPalo(B) {
    void B;
    const m = this.manoPalo, cn = this.cabNom;
    if (!cn) return;
    if (cn.u.y > -0.5) { this.ctx.avisar('Apunta el palo al suelo y pulsa X', 2); return; }
    const suelo = this.sueloBajo(cn.H.x, cn.H.z, Math.max(cn.G.y, cn.H.y) + 0.05).y;
    const L = THREE.MathUtils.clamp((cn.G.y - suelo - CABEZA.medioAlto) / -cn.u.y, 0.5, 1.2);
    this.largo = L; this.palo.ajustar(L);
    const d = this.ctx.datos(); d.largo = L; this.ctx.guardarDatos(d);
    this.ctx.avisar(`Palo ajustado: ${Math.round(L * 100)} cm`, 1.6);
    m.vibrar(0.4, 40);
  }

  penalizar(texto, sonido, en) {
    this.golpesHoyo++;
    this.estado = 'penalizado'; this.tPen = 0.9;
    this.ctx.audio.sonar(sonido, { en, volumen: 0.8 });
    this.ctx.avisar(texto, 1.8);
    this.actualizarMarcador();
  }

  alHoyo() {
    this.estado = 'enHoyo'; this.tHoyo = 0;
    const p = this.mundoDe(this.C.copa.pos, new THREE.Vector3());
    this.ctx.audio.sonar('mg_hoyo', { en: p, volumen: 0.9 });
    this.golpes[this.actual] = this.golpesHoyo;
    const par = this.H.def.par, g = this.golpesHoyo;
    const nombre = NOMBRES_RESULTADO(g, par);
    this.ctx.avisar(`${nombre} · ${g} ${g === 1 ? 'golpe' : 'golpes'}`, 2.5);
    if (g <= par) setTimeout(() => this.ctx.audio.sonar('mg_exito', { volumen: g < par ? 0.7 : 0.45 }), 250);
    this.confeti(this.C.copa.pos, g === 1 ? 260 : g < par ? 160 : g === par ? 70 : 0);
    // háptica en ráfaga
    const m = this.manoPalo; if (m) { m.vibrar(0.6, 60); setTimeout(() => m.vibrar(0.4, 40), 140); if (g === 1) setTimeout(() => m.vibrar(0.8, 120), 320); }
    this.actualizarMarcador();
    this.guardarRecord();
  }
  terminarHoyo() { this.golpes[this.actual] = this.golpesHoyo; this.estado = 'enHoyo'; this.tHoyo = 1.6; this.actualizarMarcador(); }

  continuar() {
    if (this.actual < this.rec.hoyos.length - 1) this.siguienteHoyo();
    else this.tarjeta.mesh.visible = false;
  }
  siguienteHoyo() {
    if (!this.rec) return;
    if (this.actual >= this.rec.hoyos.length - 1) { this.mostrarTarjeta(); return; }
    this.empezarHoyo(this.actual + 1);
  }

  mostrarTarjeta() {
    const n = this.rec.hoyos.length, fin = this.golpes.every(g => g != null);
    const tot = this.golpes.reduce((a, b) => a + (b || 0), 0);
    const parJug = this.rec.hoyos.reduce((a, h, i) => a + (this.golpes[i] != null ? h.def.par : 0), 0);
    const dif = tot - parJug;
    const rec = this.record();
    const botones = fin
      ? [{ texto: 'Otra vez', fn: () => this.repetirRecorrido() }, { texto: 'Nuevo recorrido', activo: true, fn: () => this.nuevoRecorrido(1 + Math.floor(Math.random() * 999)) }]
      : [{ texto: 'Cerrar', fn: () => { this.tarjeta.mesh.visible = false; } }, { texto: this.estado === 'enHoyo' ? 'Siguiente hoyo' : 'Seguir', activo: true, fn: () => this.estado === 'enHoyo' ? this.continuar() : (this.tarjeta.mesh.visible = false) }];
    pintarTarjeta(this.tarjeta, {
      titulo: fin ? `Recorrido terminado · ${tot} golpes` : `Tarjeta · hoyo ${this.actual + 1} de ${n}`,
      sub: `Semilla #${this.semilla} · ${this.tema.nombre} · ${['Fácil', 'Normal', 'Difícil'][this.op.dificultad]}${this.modo === 'ar' ? (this.rec.real ? ' · tu habitación' : ' · 3×3 m') : ''}. Comparte la semilla para jugar el mismo recorrido.`,
      pares: this.rec.hoyos.map(h => h.def.par), golpes: this.golpes, actual: this.actual,
      linea: `${dif === 0 ? 'Al par' : dif > 0 ? `+${dif} sobre el par` : `${dif} bajo el par`}${rec ? ` · récord de esta semilla: ${rec}` : ''}`,
      botones,
    });
    // delante del jugador
    const { camara, raiz } = this.ctx;
    const pos = camara.getWorldPosition(new THREE.Vector3()), q = camara.getWorldQuaternion(new THREE.Quaternion());
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(q); dir.y = 0; dir.normalize();
    const p = pos.clone().addScaledVector(dir, this.modo === 'pc' ? 1.3 : 1.1); p.y = pos.y - (this.modo === 'pc' ? 0.1 : 0.2);
    const m = this.tarjeta.mesh;
    raiz.updateMatrixWorld();
    m.position.copy(raiz.worldToLocal(p.clone()));
    const mira = raiz.worldToLocal(new THREE.Vector3(pos.x, p.y, pos.z));
    m.lookAt(raiz.localToWorld(mira.clone()));
    m.visible = true;
  }

  repetirRecorrido() {
    this.golpes = this.rec.hoyos.map(() => null);
    this.empezarHoyo(0);
  }
  record() { const d = this.ctx.datos(); return d.records?.[this.claveRecord()] ?? null; }
  claveRecord() { return `${this.modo === 'ar' ? 'rm' : 'rv'}:${this.semilla}:${this.op.dificultad}:${this.op.hoyos}`; }
  guardarRecord() {
    if (!this.golpes.every(g => g != null)) return;
    const tot = this.golpes.reduce((a, b) => a + b, 0), d = this.ctx.datos();
    d.records ||= {}; const k = this.claveRecord();
    if (!d.records[k] || tot < d.records[k]) { d.records[k] = tot; this.ctx.guardarDatos(d); }
  }

  actualizarMarcador(aviso = null) {
    if (!this.rec) return;
    const totalGolpes = this.golpes.reduce((a, b) => a + (b || 0), 0) + (this.golpes[this.actual] == null ? this.golpesHoyo : 0);
    // respecto al par: solo hoyos terminados (el hoyo en juego no cuenta hasta acabarlo)
    const hechos = this.rec.hoyos.map((h, i) => this.golpes[i] != null ? i : -1).filter(i => i >= 0);
    const golpesHechos = hechos.reduce((a, i) => a + this.golpes[i], 0);
    const totalPar = hechos.reduce((a, i) => a + this.rec.hoyos[i].def.par, 0) + (totalGolpes - golpesHechos);
    pintarMarcador(this.marcador, { hoyo: this.actual + 1, total: this.rec.hoyos.length, par: this.H?.def.par ?? 0, golpes: this.golpesHoyo, totalGolpes, totalPar, aviso: aviso || `Semilla #${this.semilla}` });
  }

  // ------------------------------------------------------------------ jugador (RV) y cámara (PC)
  /** Dirección de juego desde la bola: hacia un punto de la línea central algo más adelante. */
  objetivoDesde(B) {
    const ms = this.C.muestras, c = masCercana(ms, B.x, B.z);
    if (!c) return this.C.copa.pos.clone();
    const meta = c.s + this.H.rej.c * 1.1;
    let m = ms.find(x => !x.bucle && x.s >= meta);
    if (!m || meta > ms[ms.length - 1].s - this.H.rej.c * 0.8) return this.C.copa.pos.clone();
    return m.p.clone();
  }
  yawHacia(B) { const o = this.objetivoDesde(B); return Math.atan2(o.x - B.x, -(o.z - B.z)); }

  irALaBola(instantaneo = false) {
    if (this.modo !== 'vr' || !this.C) return;
    const { camara, raiz } = this.ctx;
    const B = this.bola.posicion(new THREE.Vector3());
    const obj = this.objetivoDesde(B);
    const aL = obj.sub(B); aL.y = 0; if (aL.lengthSq() < 1e-6) aL.set(0, 0, -1); aL.normalize();
    const cab = camara.getWorldPosition(new THREE.Vector3());
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camara.getWorldQuaternion(_q)); f.y = 0;
    if (f.lengthSq() < 1e-4) f.set(0, 0, -1); f.normalize();
    const izqJ = new THREE.Vector3(f.z, 0, -f.x);
    const aW = this.op.mano === 'izq' ? izqJ.clone().negate() : izqJ;
    const psi = Math.atan2(aW.x, aW.z) - Math.atan2(aL.x, aL.z);
    raiz.quaternion.setFromAxisAngle(ARRIBA, psi);
    const lado = this.op.mano === 'izq' ? -1 : 1;
    const destino = cab.clone().addScaledVector(f, 0.36).addScaledVector(aW, 0.0 * lado); destino.y = 0;
    const Brot = new THREE.Vector3(B.x, 0, B.z).applyQuaternion(raiz.quaternion);
    raiz.position.set(destino.x - Brot.x, 0, destino.z - Brot.z);
    raiz.updateMatrixWorld(true);
    this.rearmar();
    if (!instantaneo) this.ctx.audio.sonar('mg_tele', { volumen: 0.35 });
  }
  girarJugador(ang) {
    const { camara, raiz } = this.ctx;
    const cab = camara.getWorldPosition(new THREE.Vector3()); cab.y = 0;
    const q = new THREE.Quaternion().setFromAxisAngle(ARRIBA, ang);
    raiz.position.sub(cab).applyQuaternion(q).add(cab);
    raiz.quaternion.premultiply(q);
    raiz.updateMatrixWorld(true); this.rearmar();
    this.ctx.audio.sonar('mg_tele', { volumen: 0.15, tono: 1.6 });
  }

  camaraPC(B, dt) {
    if (this.camLibre) return;
    const { entrada } = this.ctx;
    const gx = entrada.der.stick.x + entrada.izq.stick.x, gy = entrada.der.stick.y + entrada.izq.stick.y;
    this.camYawAct ??= this.camYaw;
    this.camYaw += gx * dt * 1.8;
    this.camDist = THREE.MathUtils.clamp(this.camDist + gy * dt * 1.5, 0.5, 4.5);
    let d = this.camYaw - this.camYawAct; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.camYawAct += d * Math.min(1, dt * 4);
    const dir = new THREE.Vector3(Math.sin(this.camYawAct), 0, -Math.cos(this.camYawAct));
    const alt = this.camAlt * this.camDist / 1.4 + 0.15;
    const objPos = B.clone().addScaledVector(dir, -this.camDist).add(new THREE.Vector3(0, alt, 0));
    const objMira = B.clone().addScaledVector(dir, 0.5 * this.camDist);
    if (!this.camIni) { this.camPos.copy(objPos); this.camMira.copy(objMira); this.camIni = true; }
    const k = Math.min(1, dt * 3.5);
    this.camPos.lerp(objPos, k); this.camMira.lerp(objMira, k);
    const pw = this.mundoDe(this.camPos, new THREE.Vector3()), mw = this.mundoDe(this.camMira, new THREE.Vector3());
    this.ctx.pc.camara([pw.x, pw.y, pw.z], [mw.x, mw.y, mw.z]);
  }

  mundoDe(pLocal, out) { return out.copy(pLocal).applyMatrix4(this.ctx.raiz.matrixWorld); }

  // ------------------------------------------------------------------ línea de tiro
  crearLinea() {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 8;
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 38, 8);
    const tx = new THREE.CanvasTexture(cv); tx.wrapS = THREE.RepeatWrapping;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(8 * 3), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(8 * 2), 2));
    geo.setIndex([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6]);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tx, transparent: true, opacity: 0.85, depthWrite: false, color: '#ffffff', side: THREE.DoubleSide, toneMapped: false }));
    mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 3;
    return mesh;
  }
  dibujarLinea(B, dir, largo, potencia = false, nivel = 0.5) {
    const R = this.R, W = this.f.mundo;
    const ray = new R.Ray({ x: B.x, y: B.y, z: B.z }, { x: dir.x, y: 0, z: dir.z });
    const hit = W.castRayAndGetNormal(ray, largo, true, undefined, undefined, this.bola.colisor, this.bola.cuerpo);
    const toi = hit ? (hit.timeOfImpact ?? hit.toi) : largo;
    const fin1 = B.clone().addScaledVector(dir, Math.max(0.02, toi - (hit ? R_BOLA : 0)));
    let fin2 = fin1.clone();
    if (hit && largo - toi > 0.05) {
      const n = new THREE.Vector3(hit.normal.x, 0, hit.normal.z); if (n.lengthSq() > 1e-4) n.normalize();
      const r = dir.clone().addScaledVector(n, -2 * dir.dot(n)); r.y = 0; r.normalize();
      const resto = Math.min(0.7, largo - toi);
      const ray2 = new R.Ray({ x: fin1.x, y: fin1.y, z: fin1.z }, { x: r.x, y: 0, z: r.z });
      const h2 = W.castRayAndGetNormal(ray2, resto, true, undefined, undefined, this.bola.colisor, this.bola.cuerpo);
      fin2 = fin1.clone().addScaledVector(r, h2 ? Math.max(0, (h2.timeOfImpact ?? h2.toi) - R_BOLA) : resto);
    }
    const pos = this.linea.geometry.attributes.position, uv = this.linea.geometry.attributes.uv;
    const ancho = 0.006, y = -R_BOLA + 0.004;
    const seg = (i0, a, b, u0) => {
      const d = _a.copy(b).sub(a); const L = d.length(); d.normalize();
      const lat = _b.set(d.z, 0, -d.x).multiplyScalar(ancho);
      const pts = [a.clone().add(lat), a.clone().sub(lat), b.clone().add(lat), b.clone().sub(lat)];
      pts.forEach((p, j) => { pos.setXYZ(i0 + j, p.x, p.y + y, p.z); uv.setXY(i0 + j, (j < 2 ? u0 : u0 + L) * 18, j % 2); });
      return u0 + L;
    };
    const u1 = seg(0, B, fin1, 0); seg(4, fin1, fin2, u1);
    pos.needsUpdate = true; uv.needsUpdate = true;
    this.linea.material.map.offset.x = -(this.t || 0) * 1.5;
    this.linea.material.color.setHSL(potencia ? 0.33 - 0.33 * nivel : 0.12, potencia ? 0.95 : 0, potencia ? 0.55 : 1);
    this.linea.visible = true;
  }

  // ------------------------------------------------------------------ efectos
  confeti(p, n) {
    if (!n) return;
    const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), col = new Float32Array(n * 3), vel = [];
    const paleta = this.M.neon ? this.tema.neon : ['#ff5a36', '#ffd21f', '#2ee66b', '#2fa8ff', '#ff4fd8', '#ffffff'];
    for (let i = 0; i < n; i++) {
      pos.set([p.x, p.y + 0.02, p.z], i * 3);
      const c = new THREE.Color(paleta[i % paleta.length]); col.set([c.r, c.g, c.b], i * 3);
      const a = Math.random() * Math.PI * 2, s = 0.4 + Math.random() * 1.2;
      vel.push(new THREE.Vector3(Math.cos(a) * s * 0.5, 1.8 + Math.random() * 2.2, Math.sin(a) * s * 0.5));
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.012, vertexColors: true, toneMapped: false }));
    this.ctx.raiz.add(pts);
    this.efectos.push({ pts, vel, t: 0 });
  }
  animarEfectos(dt) {
    for (const e of this.efectos) {
      e.t += dt;
      const p = e.pts.geometry.attributes.position;
      e.vel.forEach((v, i) => { v.y -= 4.5 * dt; v.multiplyScalar(1 - dt * 1.6); p.setXYZ(i, p.getX(i) + v.x * dt, p.getY(i) + v.y * dt, p.getZ(i) + v.z * dt); });
      p.needsUpdate = true;
    }
    this.efectos = this.efectos.filter(e => { if (e.t > 2.6) { e.pts.removeFromParent(); e.pts.geometry.dispose(); e.pts.material.dispose(); return false; } return true; });
  }

  // ------------------------------------------------------------------ contrato
  acciones() {
    return [
      { texto: 'Nuevo recorrido', fn: () => this.nuevoRecorrido(1 + Math.floor(Math.random() * 999)) },
      { texto: 'Repetir hoyo', fn: () => this.empezarHoyo(this.actual) },
      { texto: 'Siguiente hoyo', fn: () => this.siguienteHoyo() },
      { texto: 'Tarjeta', fn: () => this.mostrarTarjeta() },
    ];
  }
  async recolocar() {
    // RM: vuelve a leer la habitación y adapta el recorrido (misma semilla)
    const k = this.actual, golpes = this.golpes;
    await this.nuevoRecorrido(this.semilla);
    if (this.rec?.hoyos.length) { this.golpes = this.rec.hoyos.map((_, i) => golpes[i] ?? null); if (k < this.rec.hoyos.length) this.empezarHoyo(k); }
  }
  aplicarOpciones(v, id) {
    const antes = this.op; this.op = { ...v };
    if (id === 'color') { this.mallaBola.material.color.set(v.color); this.palo?.color(v.color); }
    else if (id === 'largo') { this.largo = v.largo; this.palo?.ajustar(v.largo); const d = this.ctx.datos(); delete d.largo; this.ctx.guardarDatos(d); }
    else if (id === 'mano') this.colocarManos();
    else if (id === 'tema') this.aplicarTema(v.tema);
    else if (['dificultad', 'hoyos'].includes(id) || (id === 'semilla' && v.semilla > 0 && v.semilla !== antes.semilla)) this.nuevoRecorrido(this.op.semilla > 0 ? this.op.semilla : this.semilla);
  }
  destruir() {
    this.f.destruir();
    this.rodar?.parar(); this.roce?.parar();
    this.palo?.liberar();
    this.marcador.destruir();
    if (window.__minigolf?.juego === this) delete window.__minigolf;
    this.ctx.sitio.cancelarColocar();
    for (const e of this.efectos) { e.pts.geometry.dispose(); e.pts.material.dispose(); }
    if (this.M) for (const m of this.M.todos()) { for (const k in m) { const x = m[k]; if (x && x.isTexture && !x.userData?.compartida) x.dispose(); } m.dispose(); }
  }

  // ------------------------------------------------------------------ depuración
  depuracion() {
    const j = this;
    return {
      juego: j,
      estado: () => ({ estado: j.estado, modo: j.modo, semilla: j.semilla, hoyo: j.actual + 1, golpes: j.golpesHoyo, tarjeta: j.golpes, pares: j.rec?.hoyos.map(h => h.def.par), generadoMs: j.generadoMs, bola: j.bola.posicion().toArray().map(x => +x.toFixed(3)) }),
      hoyos: () => j.rec?.hoyos.map((h, i) => ({ n: i + 1, par: h.def.par, celdas: h.def.celdas.length, giros: h.def.giros, rasgos: h.def.rasgos.map(r => r.id), rampas: h.def.rampas.length, mesa: h.def.celdas.some(c => c.suelo === 'mesa'), verde: h.def.verde, largo: +h.traz.largo.toFixed(2) })),
      /** Golpe directo: ángulo (rad, 0 = −Z) y velocidad (m/s), o hacia el objetivo si no se da ángulo. */
      golpear(vel = 2, ang = null) {
        const B = j.bola.posicion(new THREE.Vector3());
        let dir;
        if (ang === null) { dir = j.objetivoDesde(B).sub(B); dir.y = 0; dir.normalize(); }
        else dir = new THREE.Vector3(Math.sin(ang), 0, -Math.cos(ang));
        j.golpear(j.tangente(dir).multiplyScalar(vel));
      },
      saltar: k => j.empezarHoyo(k - 1),
      nuevo: s => j.nuevoRecorrido(s),
      /** Simula golpes en un mundo aparte para cada hoyo y dice en cuántos se completa. */
      comprobar: (opc = {}) => comprobarRecorrido(j.R, j.rec, (k) => j.construidos[k] || j.construirAparte(k), opc),
    };
  }
  construirAparte(k) {
    const h = this.rec.hoyos[k];
    const C = construirHoyo({ hoyo: h.def, traz: h.traz, rej: h.rej, dims: h.dims, M: this.M, numero: k + 1, modo: this.modo, azar: crearAzar(mezclar(this.semilla, k, 77)) });
    this.ctx.entorno.liberar(C.grupo);
    return C;
  }

  instancia() {
    const j = this;
    return {
      get mandosOcultos() { return j.mandosOcultos; },
      actualizar: (dt, t, frame) => j.actualizar(dt, t, frame),
      destruir: () => j.destruir(),
      aplicarOpciones: (v, id) => j.aplicarOpciones(v, id),
      acciones: () => j.acciones(),
      recolocar: () => j.recolocar(),
    };
  }
}

export default {
  id: 'minigolf',
  nombre: 'Minigolf',
  descripcion: 'Recorridos de 9 hoyos generados con una semilla: rampas, curvas peraltadas, molinos, péndulos, puentes sobre agua y loops. En realidad mixta el recorrido se adapta a tu salón: rodea los muebles, usa las paredes como banda y sube a tu mesa.',
  opciones: OPCIONES,
  async crear(ctx) {
    const j = new Minigolf(ctx);
    await j.iniciar();
    return j.instancia();
  },
};
