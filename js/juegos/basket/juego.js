// Baloncesto: orquesta física, canasta, balón, manos del jugador, rival, escenario y modo de juego.
import * as THREE from 'three';
import { Campo, R_ARO } from './campo.js';
import { crearCanasta, modeloCanasta } from './canasta.js';
import { Balon, R_BALON } from './balon.js';
import { Rival } from './rival.js';
import { crearBarrio, crearLineasRM, escalaParaHabitacion } from './pista.js';
import { prepararSonidos } from './sonidos.js';
import { texturaTablero } from './texturas.js';
import { crearModo } from './reglas.js';

const G = 9.81;
const ARRIBA = new THREE.Vector3(0, 1, 0);
const ALCANCE = 0.26;        // distancia mano-centro del balón para cogerlo
const R_MANO = 0.075;        // esfera de la palma (botar, tapones)

export const DIFICULTAD = {
  facil: { acierto: 0.38, libres: 0.55, vel: 2.3, reaccion: 0.65, robo: 0.12, dDef: 1.7, salto: 2.2, dos: 0.15, error: 1.3 },
  normal: { acierto: 0.52, libres: 0.7, vel: 3.0, reaccion: 0.42, robo: 0.3, dDef: 1.3, salto: 2.6, dos: 0.35, error: 1 },
  dificil: { acierto: 0.63, libres: 0.8, vel: 3.6, reaccion: 0.26, robo: 0.55, dDef: 1.05, salto: 2.9, dos: 0.5, error: 0.8 },
  leyenda: { acierto: 0.74, libres: 0.9, vel: 4.2, reaccion: 0.15, robo: 0.85, dDef: 0.9, salto: 3.1, dos: 0.65, error: 0.6 },
};

/** Velocidad de salida para que el balón pase por `destino` con ángulo de salida `ang` (rad). Compensa el arrastre. */
export function velocidadTiro(desde, destino, ang = null) {
  const dh = new THREE.Vector3(destino.x - desde.x, 0, destino.z - desde.z);
  const d = dh.length(), h = destino.y - desde.y;
  if (ang === null) ang = anguloEntrada(d, h);
  if (d < 1e-3) return new THREE.Vector3(0, 4, 0);
  const den = 2 * Math.cos(ang) ** 2 * (d * Math.tan(ang) - h);
  if (den <= 0) return velocidadTiro(desde, destino, ang + 0.1);
  const v = Math.sqrt(G * d * d / den) * (1.01 + 0.0105 * d);   // arrastre: ~1 % por metro
  dh.divideScalar(d);
  return dh.multiplyScalar(v * Math.cos(ang)).setY(v * Math.sin(ang));
}
/** Ángulo de salida para entrar en el aro con `entrada` grados de caída (tanθ = tanβ + 2h/d). */
export function anguloEntrada(d, h, entrada = 46) {
  return Math.atan(Math.tan(THREE.MathUtils.degToRad(entrada)) + 2 * h / Math.max(0.3, d));
}
/** Vuelo con gravedad y arrastre (Euler fino): posición tras T segundos. */
function volar(p, v, T) {
  const q = p.clone(), u = v.clone(), h = 1 / 240, k = 0.5 * 1.2 * 0.47 * Math.PI * 0.12 * 0.12 / 0.6;
  for (let t = 0; t < T; t += h) { const s = u.length(); u.x -= k * s * u.x * h; u.z -= k * s * u.z * h; u.y -= (G + k * s * u.y) * h; q.addScaledVector(u, h); }
  return q;
}
/** Velocidad para que llegue a `destino` en `T` segundos (pases), corrigiendo el arrastre por tiro de prueba. */
export function velocidadPase(desde, destino, T) {
  const v = new THREE.Vector3().subVectors(destino, desde).divideScalar(T);
  v.y += 0.5 * G * T;
  for (let i = 0; i < 3; i++) v.add(new THREE.Vector3().subVectors(destino, volar(desde, v, T)).divideScalar(T));
  return v;
}

/** Desplazamiento del jugador en RV con stick (espacio de referencia desplazado). */
class Rig {
  constructor(renderer) { this.r = renderer; this.base = null; this.M = new THREE.Matrix4(); this.giroListo = true; }
  _aplicar() {
    const xr = this.r.xr;
    if (!xr.isPresenting || typeof XRRigidTransform === 'undefined') return;
    if (!this.base) this.base = xr.getReferenceSpace();
    const p = new THREE.Vector3(), q = new THREE.Quaternion();
    this.M.clone().invert().decompose(p, q, new THREE.Vector3());
    xr.setReferenceSpace(this.base.getOffsetReferenceSpace(new XRRigidTransform({ x: p.x, y: p.y, z: p.z, w: 1 }, { x: q.x, y: q.y, z: q.z, w: q.w })));
  }
  mover(dx, dz) { this.M.premultiply(new THREE.Matrix4().makeTranslation(dx, 0, dz)); this._aplicar(); }
  girar(ang, c) {
    const m = new THREE.Matrix4().makeTranslation(c.x, 0, c.z).multiply(new THREE.Matrix4().makeRotationY(ang)).multiply(new THREE.Matrix4().makeTranslation(-c.x, 0, -c.z));
    this.M.premultiply(m); this._aplicar();
  }
  restaurar() { if (this.base) this.r.xr.setReferenceSpace(this.base); this.base = null; this.M.identity(); }
}

export class Juego {
  constructor(ctx) {
    this.ctx = ctx; this.ops = { ...ctx.opciones }; this.t = 0;
    this.dif = DIFICULTAD[this.ops.dificultad] || DIFICULTAD.normal;
    this.etiquetas = new Map();       // handle de colisor → material
    this.agarre = null;               // { manos: Set, principal, offP: Vector3, offQ: Quaternion, hist: [] }
    this.tiro = null;                 // tiro en curso
    this.bote = null;                 // { mano, t }
    this.ultimoToque = { quien: null, t: -9 };
    this.paseA = null;                // { para, t }
    this.estado = 'cargando';
    this._sonado = {};                // anti-ráfaga por sonido
    this._pPrev = new THREE.Vector3(); this._cruce = null;
    this.rig = new Rig(ctx.renderer);
    this.pc = { pos: new THREE.Vector3(0, 0, 0.3), carga: 0, cargando: false, enfriar: 0 };
    this.destruido = false;
  }

  async iniciar() {
    const ctx = this.ctx, { THREE: T, entorno, escena } = ctx;
    const R = this.R = await ctx.fisica.cargarRapier();
    const f = this.f = new ctx.fisica.Fisica(R, { hz: 120, maxPasos: 8 });
    prepararSonidos(ctx.audio);
    this.texTablero = texturaTablero(entorno);
    this.rm = ctx.modo === 'ar';
    // cielo y reflejos
    try {
      const { entorno: env, fondo } = await entorno.cargarHDRI(ctx.renderer, this.rm ? 'neutro' : 'atardecer');
      escena.environment = env;
      this.solDir = this.rm ? new T.Vector3(0.4, 0.85, 0.35).normalize() : solDelHDRI(fondo);
      if (!this.rm) {
        // giramos el cielo para que el sol quede delante a la izquierda (contraluz suave, sombras largas)
        const actual = Math.atan2(this.solDir.x, this.solDir.z), deseado = Math.atan2(-0.75, -0.66);
        this.giroCielo = deseado - actual;
        escena.background = fondo;
        escena.backgroundRotation?.set(0, -this.giroCielo, 0); escena.environmentRotation?.set(0, -this.giroCielo, 0);
        this.solDir.applyAxisAngle(ARRIBA, this.giroCielo);
        escena.backgroundIntensity = 1.0; escena.environmentIntensity = 0.9;
      }
    } catch (e) { console.warn('basket: sin HDRI', e); this.solDir = new T.Vector3(-0.5, 0.35, -0.45).normalize(); }
    if (!this.rm) { ctx.renderer.toneMappingExposure = 0.95; escena.fog = new T.Fog('#c98f6c', 45, 160); }
    // suelo físico (se ajusta a la altura del suelo real en RM)
    this.ySuelo = this.rm ? ctx.sitio.suelo() : 0;
    const suelo = f.mundo.createCollider(R.ColliderDesc.cuboid(40, 0.1, 40).setTranslation(0, this.ySuelo - 0.1, 0)
      .setRestitution(0.87).setFriction(0.85).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS));
    this.etiquetas.set(suelo.handle, 'suelo');
    // balón y rival
    this.balon = new Balon(ctx, f, this.ops.balon);
    this.balon.colocar(new T.Vector3(0.25, this.ySuelo + 1.0, -0.6));
    this.rival = new Rival(ctx, f, this.ops.rival);
    this.rival.ySuelo = this.ySuelo;
    this.etiquetas.set(this.rival.colisor.handle, 'cuerpo');
    this.rival.raiz.visible = false;
    this.rival.alBotar = () => this.sonar(this.rm ? 'bk_bote_sala' : 'bk_bote_calle', this.rival.puntoBalon, 0.55);
    // física: red, detección de canasta, contactos
    f.cadaPaso(h => this._paso(h));
    f.alContacto((a, b, empieza) => this._contacto(a, b, empieza));
    // marcador
    this.marcador = new ctx.Panel({ ancho: 1.1, alto: 0.46, ppm: 700, interactivo: false, nombre: 'marcadorBasket' });
    ctx.raiz.add(this.marcador.mesh);
    this.marcador.mesh.visible = false;
    if (ctx.modo === 'pc') this._hudPC();
    // pista
    if (this.rm) {
      this.receptor = entorno.receptorSombras(14, 14, 0.4); ctx.raiz.add(this.receptor);
      this._colisoresHabitacion();
      this.colocarRM();
    } else {
      // RV/PC: pista de barrio; el jugador empieza en la línea de tiros libres mirando al aro (−Z)
      const campo = new Campo({ origen: new T.Vector3(0, 0, -4.6), yaw: 0, H: this.ops.altura, s: 1 });
      const barrio = crearBarrio(ctx, campo);
      this.barrio = barrio.grupo; ctx.raiz.add(barrio.grupo); this.limitesBarrio = barrio.limites;
      this._colisoresVerja(campo, barrio.limites);
      this.montarCampo(campo);
      ctx.pc.camara([0, 1.65, 0.3], [0, 2.6, -4.2]);
      if (ctx.modo === 'vr') ctx.audio.tiene('bk_ambiente') && (this.ambiente = ctx.audio.bucle('bk_ambiente', { volumen: 0.05 }));
    }
    window.__basket = this.depuracion();
  }

  // ------------------------------------------------------------------ montaje
  montarCampo(campo) {
    const ctx = this.ctx;
    this.campo = campo;
    // luz con sombra
    if (this.luz) { this.luz.removeFromParent(); this.luz.target.removeFromParent(); this.luz.dispose?.(); }
    const centro = campo.punto(0, 2.2 * campo.s, this.ySuelo);
    const desde = this.rm ? centro.clone().add(new THREE.Vector3(0.8, 5, 1.6).applyQuaternion(campo.quat)) : centro.clone().addScaledVector(this.solDir, 22);
    this.luz = ctx.entorno.luzConSombra({ color: this.rm ? '#ffffff' : '#ffc890', intensidad: this.rm ? 2.0 : 3.0, desde: desde.toArray(), hacia: centro.toArray(), caja: this.rm ? 5 : 10, mapa: 2048 });
    this.luz.shadow.camera.far = 60;
    ctx.raiz.add(this.luz, this.luz.target);
    if (!this.hemi) { this.hemi = new THREE.HemisphereLight(this.rm ? '#ffffff' : '#a9bde0', this.rm ? '#8a8070' : '#6b4a35', this.rm ? 0.5 : 0.35); ctx.raiz.add(this.hemi); }
    if (this.receptor) { this.receptor.position.copy(campo.punto(0, 2.5 * campo.s, this.ySuelo + 0.001)); this.receptor.rotation.set(-Math.PI / 2, 0, 0); }
    // canasta y líneas
    this._construirCanasta();
    if (this.rm) {
      this.lineas?.removeFromParent(); if (this.lineas) ctx.entorno.liberar(this.lineas);
      const hab = ctx.sitio.habitacion();
      this.lineas = crearLineasRM(ctx, campo, { poligono: hab.real ? hab.poligono : null, paredes: ctx.sitio.paredes() });
      ctx.raiz.add(this.lineas);
    }
    // marcador a un lado del tablero
    const pm = campo.aMundo(new THREE.Vector3(1.55, Math.min(campo.H + 0.2, this.rm ? 2.6 : 9), 0.05));
    this.marcador.mesh.position.copy(pm); this.marcador.mesh.quaternion.copy(campo.quat);
    this.marcador.mesh.visible = true;
    this.estado = 'jugando';
    this.rival.raiz.visible = true;
    this.rival.pos.copy(campo.punto(1.6 * campo.s, 1.0, this.ySuelo)); this.rival.yaw = campo.yaw;
    this.cambiarModo(this.ops.modo);
  }

  _construirCanasta() {
    if (this.canasta) { for (const h of this.canasta.colisores.keys()) this.etiquetas.delete(h); this.canasta.destruir(); }
    const montaje = this.rm ? this.ops.montaje : 'poste';
    this.canasta = crearCanasta(this.ctx, this.f, this.campo, { montaje, red: this.ops.red, texTablero: this.texTablero });
    this.ctx.raiz.add(this.canasta.grupo, this.canasta.red.malla, this.canasta.red.nudos);
    for (const [h, m] of this.canasta.colisores) this.etiquetas.set(h, m);
  }

  _colisoresVerja(campo, L) {
    const R = this.R, cuerpo = this.f.mundo.createRigidBody(R.RigidBodyDesc.fixed());
    const cajas = [[(L.x0 + L.x1) / 2, L.z0 - 0.35, (L.x1 - L.x0) / 2 + 0.5, 0.05], [(L.x0 + L.x1) / 2, L.z1 + 0.35, (L.x1 - L.x0) / 2 + 0.5, 0.05], [L.x0 - 0.35, (L.z0 + L.z1) / 2, 0.05, (L.z1 - L.z0) / 2 + 0.5], [L.x1 + 0.35, (L.z0 + L.z1) / 2, 0.05, (L.z1 - L.z0) / 2 + 0.5]];
    for (const [x, z, hx, hz] of cajas) {
      const p = campo.aMundo(new THREE.Vector3(x, 6, z));
      const c = this.f.mundo.createCollider(R.ColliderDesc.cuboid(hx, 6, hz).setTranslation(p.x, p.y, p.z).setRotation(campo.quat).setRestitution(0.25).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), cuerpo);
      this.etiquetas.set(c.handle, 'verja');
    }
  }

  /** RM: paredes y muebles detectados como colisores (el balón rebota en tu salón). */
  _colisoresHabitacion() {
    const R = this.R, sitio = this.ctx.sitio;
    if (this._cuerpoHab) try { this.f.mundo.removeRigidBody(this._cuerpoHab); } catch { /* ya */ }
    const cuerpo = this._cuerpoHab = this.f.mundo.createRigidBody(R.RigidBodyDesc.fixed());
    for (const pl of sitio.paredes()) {
      const inv = pl.matriz.clone().invert();
      const loc = pl.poligono.map(p => p.clone().applyMatrix4(inv));
      const xs = loc.map(p => p.x), zs = loc.map(p => p.z);
      const c = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, -0.06, (Math.min(...zs) + Math.max(...zs)) / 2).applyMatrix4(pl.matriz);
      const q = new THREE.Quaternion().setFromRotationMatrix(pl.matriz);
      const col = this.f.mundo.createCollider(R.ColliderDesc.cuboid((Math.max(...xs) - Math.min(...xs)) / 2 + 0.05, 0.06, (Math.max(...zs) - Math.min(...zs)) / 2 + 0.05)
        .setTranslation(c.x, c.y, c.z).setRotation(q).setRestitution(0.45).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), cuerpo);
      this.etiquetas.set(col.handle, 'pared');
    }
    for (const o of sitio.habitacion().obstaculos) {
      const col = this.f.mundo.createCollider(R.ColliderDesc.cuboid(o.tam.x / 2, o.tam.y / 2, o.tam.z / 2).setTranslation(o.centro.x, o.centro.y, o.centro.z).setRestitution(0.35).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), cuerpo);
      this.etiquetas.set(col.handle, 'mueble');
    }
  }

  /** RM: colocar la canasta en una pared (o en el suelo con poste) y dibujar la pista desde ella. */
  async colocarRM() {
    const ctx = this.ctx;
    this.estado = 'colocando';
    this.modo?.parar?.();
    this.rival.raiz.visible = false; this.marcador.mesh.visible = false;
    const montaje = this.ops.montaje;
    this.fantasma = new THREE.Group();
    this.fantasma.add(modeloCanasta(ctx, { H: this.ops.altura, montaje, fantasma: true }));
    ctx.avisar(montaje === 'pared' ? 'Apunta a una pared y pulsa el gatillo para colgar la canasta' : 'Apunta al suelo y pulsa el gatillo para poner la canasta (stick: girar)', 6);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(ctx.camara.getWorldQuaternion(new THREE.Quaternion())); f.y = 0; f.normalize();
    const yaw = Math.atan2(-f.x, -f.z);
    const res = await ctx.sitio.colocar({ sobre: montaje === 'pared' ? 'pared' : 'suelo', fantasma: this.fantasma, yaw });
    ctx.entorno.liberar(this.fantasma); this.fantasma = null;
    if (this.destruido) return;
    this.ySuelo = ctx.sitio.suelo();
    this.rival.ySuelo = this.ySuelo;
    let campo = this._campoDesde(res.pos, res.normal, res.yaw, montaje, 1);
    const hab = ctx.sitio.habitacion();
    const s = hab.real ? escalaParaHabitacion(campo, hab.poligono) : 1;
    if (s < 1) { campo = this._campoDesde(res.pos, res.normal, res.yaw, montaje, s); ctx.avisar(`Pista adaptada a tu salón (${Math.round(s * 100)} %)`, 3); }
    this._colisoresHabitacion();
    this.montarCampo(campo);
  }

  _campoDesde(pos, normal, yaw, montaje, s) {
    const n = normal.clone(); n.y = 0;
    const ySuelo = this.rm ? this.ctx.sitio.suelo() : 0;
    if (montaje === 'pared' && n.lengthSq() > 0.5) {
      n.normalize();
      const origen = new THREE.Vector3(pos.x, ySuelo, pos.z).addScaledVector(n, 0.2);
      return new Campo({ origen, yaw: Math.atan2(n.x, n.z), H: this.ops.altura, s });
    }
    const adelante = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const origen = new THREE.Vector3(pos.x, ySuelo, pos.z).addScaledVector(adelante, 1.0);
    return new Campo({ origen, yaw, H: this.ops.altura, s });
  }

  recolocar() { if (this.rm) { this._soltarDelJugador(); this.colocarRM(); } }

  cambiarModo(id) {
    this.modo?.parar?.();
    this.ops.modo = id;
    this.tiro = null; this._cruce = null;
    this.modo = crearModo(id, this);
    this.modo.iniciar();
    this.repintarMarcador();
  }

  // ------------------------------------------------------------------ utilidades para los modos
  get jugadorTieneBalon() { return this.balon.sujeto?.quien === 'jugador'; }
  get rivalTieneBalon() { return this.balon.sujeto?.quien === 'rival'; }
  /** Posición del jugador (cabeza proyectada al suelo). */
  posJugador(d = new THREE.Vector3()) { this.ctx.camara.updateMatrixWorld(); this.ctx.camara.getWorldPosition(d); d.y = this.ySuelo; return d; }
  cabeza(d = new THREE.Vector3()) { this.ctx.camara.updateMatrixWorld(); return this.ctx.camara.getWorldPosition(d); }
  /** Punto donde se le pasa el balón al jugador (pecho). */
  pechoJugador() {
    const c = this.cabeza(), q = this.ctx.camara.getWorldQuaternion(new THREE.Quaternion());
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q); f.y = 0; f.normalize();
    if (this.ctx.modo === 'pc') return c.addScaledVector(f, 0.45).add(new THREE.Vector3(0, -0.2, 0));
    return c.addScaledVector(f, 0.35).add(new THREE.Vector3(0, -0.4, 0));
  }
  avisar(t, s = 2.5) { this.ctx.avisar(t, s); }
  sonar(nombre, en, volumen = 1, tono = 1) {
    if (this._sonado[nombre] && this.t - this._sonado[nombre] < 0.05) return;
    this._sonado[nombre] = this.t;
    this.ctx.audio.sonar(nombre, { en: en ? en.clone() : null, volumen: Math.min(1, volumen), tono });
  }
  repintarMarcador() { this._marcadorSucio = true; }
  datos() { return this.ctx.datos(); }
  guardarDatos(d) { this.ctx.guardarDatos(d); }

  /** Mantiene un punto dentro del juego (verja en RV, habitación en RM). */
  limitar(p) {
    if (!this.campo) return p;
    if (!this.rm) {
      const L = this.limitesBarrio, l = this.campo.aLocal(p);
      l.x = THREE.MathUtils.clamp(l.x, L.x0 + 0.3, L.x1 - 0.3); l.z = THREE.MathUtils.clamp(l.z, L.z0 + 1.2, L.z1 - 0.3);
      l.y = 0; this.campo.aMundo(l, p); p.y = this.ySuelo; return p;
    }
    const hab = this.ctx.sitio.habitacion();
    const l = this.campo.aLocal(p); if (l.z < 0.5) { l.z = 0.5; this.campo.aMundo(l, p); }
    if (hab.real && !dentro(hab.poligono, p.x, p.z, 0.35)) {
      const c = this.campo.punto(0, 1.2 * this.campo.s, this.ySuelo);
      let a = 0, b = 1;   // búsqueda binaria hacia el centro de la zona
      for (let i = 0; i < 10; i++) { const m = (a + b) / 2; const q = c.clone().lerp(p, m); if (dentro(hab.poligono, q.x, q.z, 0.35)) a = m; else b = m; }
      p.copy(c.lerp(p, a));
    }
    p.y = this.ySuelo; return p;
  }

  /** El rival coge el balón (cinemático en su mano). */
  rivalCoge(modo = 'sostener') {
    if (this.agarre) this._soltarDelJugador();
    this.balon.sujetar({ quien: 'rival' });
    this.rival.modo = modo;
    this.ultimoToque = { quien: 'rival', t: this.t };
    this.bote = null; this.paseA = null;
    this.sonar('bk_mano', this.balon.pos(), 0.5);
    this._resolverTiroAlCoger('rival');
    this.modo.alCoger?.('rival');
    this.repintarMarcador();
  }
  /** El rival suelta el balón con una velocidad (tiro, pase, pérdida). */
  rivalSuelta(pos, vel, w = null) {
    this.balon.soltar(pos, vel, w);
    this.rival.modo = this.rival.modo === 'botar' || this.rival.modo === 'sostener' ? 'quieto' : this.rival.modo;
    this.ultimoToque = { quien: 'rival', t: this.t };
  }
  /** Pase del rival al jugador. */
  rivalPasa() {
    if (!this.rivalTieneBalon || this.rival.modo === 'pasar') return;
    const pj = this.posJugador();
    this.rival.mirarA = pj;
    // primero se acerca (pases cortos y tensos) y se encara: si no, el balón le pega en el cuerpo
    if (this.rival.pos.distanceTo(pj) > 5) { this.rival.ir(this.limitar(pj.clone().lerp(this.rival.pos, 4 / this.rival.pos.distanceTo(pj))), 2.6); this.rival.modo = 'botar'; return; }
    const yawObj = Math.atan2(pj.x - this.rival.pos.x, pj.z - this.rival.pos.z);
    const dy = Math.atan2(Math.sin(yawObj - this.rival.yaw), Math.cos(yawObj - this.rival.yaw));
    if (Math.abs(dy) > 0.3) return;
    this.rival.ir(null);
    this.rival.pasar(pos => {
      const dest = this.pechoJugador();
      const T = THREE.MathUtils.clamp(pos.distanceTo(dest) / 6.5, 0.4, 0.8);
      this.rivalSuelta(pos, velocidadPase(pos, dest, T), new THREE.Vector3(0, 0, 0));
      this.paseA = { para: 'jugador', t: this.t };
    });
  }
  /** Tiro del rival: decide acierto por probabilidad y apunta con error acorde. */
  rivalTira({ libre = false, contestado = false } = {}) {
    this.rival.mirarA = this.campo.aro.clone();
    this.rival.tirar(pos => {
      const d = this.campo.distAro(pos);
      let p = libre ? this.dif.libres : this.dif.acierto * THREE.MathUtils.clamp(1.3 - 0.085 * d, 0.45, 1.2);
      if (contestado) p *= 0.72;
      const exito = Math.random() < p;
      const obj = this.campo.aro.clone();
      const dir = new THREE.Vector3().subVectors(obj, pos); dir.y = 0; dir.normalize();
      const lado = new THREE.Vector3(-dir.z, 0, dir.x);
      if (exito) obj.addScaledVector(dir, (Math.random() - 0.5) * 0.05).addScaledVector(lado, (Math.random() - 0.5) * 0.04);
      else {
        const a = Math.random() * Math.PI * 2, r = (0.17 + Math.random() * 0.16) * this.dif.error;
        obj.addScaledVector(dir, Math.cos(a) * r * 1.2).addScaledVector(lado, Math.sin(a) * r * 0.7);
      }
      const v = velocidadTiro(pos, obj);
      const w = new THREE.Vector3().crossVectors(new THREE.Vector3(v.x, 0, v.z).normalize(), ARRIBA).multiplyScalar(2 * Math.PI * 2.2);
      this.rivalSuelta(pos, v, w);
      this._registrarTiro('rival', this.rival.pos.clone());
    }, !libre);
  }

  // ------------------------------------------------------------------ tiros
  _registrarTiro(quien, desde) {
    this.tiro = { tirador: quien, desde: desde.clone(), t0: this.t, tocoAro: false, tocoTablero: false, tocado: false, resuelto: false };
    this._cruce = null;
    this.modo.alTirar?.(this.tiro);
    this.repintarMarcador();
  }
  _canasta() {
    const tiro = this.tiro;
    const p = this.campo.aro;
    const limpia = tiro && !tiro.tocoAro && !tiro.tocoTablero;
    const v = Math.abs(this.balon.vel().y);
    this.sonar(this.ops.red === 'cadena' ? 'bk_cadena' : limpia ? 'bk_red' : 'bk_red_suave', p, 0.5 + v * 0.12);
    if (!tiro || tiro.resuelto) { this.modo.alCanastaSuelta?.(); return; }
    tiro.resuelto = true; tiro.entro = true; tiro.limpia = limpia;
    this.modo.alCanasta?.(tiro);
    this.repintarMarcador();
  }
  _fallo() {
    const tiro = this.tiro;
    if (!tiro || tiro.resuelto) return;
    tiro.resuelto = true; tiro.entro = false;
    this.modo.alFallar?.(tiro);
    this.repintarMarcador();
  }
  _resolverTiroAlCoger(quien) {
    // coger el balón antes de que toque el suelo: si el tiro no entró, es un fallo (rebote)
    if (this.tiro && !this.tiro.resuelto && this.t - this.tiro.t0 > 0.25) this._fallo();
  }

  // ------------------------------------------------------------------ física por subpaso
  _paso(h) {
    if (!this.canasta || !this.campo) return;
    const b = this.balon;
    const p = b.pos(new THREE.Vector3());
    const red = this.canasta.red, aro = this.campo.aro;
    // red: el balón libre cerca del aro empuja los nudos y ellos lo frenan
    const cerca = b.libre && p.distanceTo(aro) < 0.75;
    if (cerca) {
      const bola = { p, v: b.vel(new THREE.Vector3()), r: R_BALON };
      const antes = bola.v.clone();
      const emp = red.paso(h, bola, 0.6);
      if (emp > 0) {
        b.ponerVel(bola.v);
        if (emp > 0.01 && this.t - (this._tRed || 0) > 0.25 && !this._cruce) { this._tRed = this.t; }
      }
      void antes;
    } else red.paso(h, null);
    // canasta: el centro cruza el plano del aro hacia abajo por dentro y sale por debajo
    if (b.libre) {
      const prev = this._pPrev;
      const dh = Math.hypot(p.x - aro.x, p.z - aro.z);
      if (prev.y > aro.y && p.y <= aro.y && dh < R_ARO - 0.02 && b.vel().y < 0) this._cruce = { t: this.t };
      if (this._cruce) {
        if (p.y < aro.y - 0.3 && dh < 0.32 && this.t - this._cruce.t < 1.5) { this._cruce = null; this._canasta(); }
        else if (p.y > aro.y + 0.02 || this.t - this._cruce.t > 1.5) this._cruce = null;
      }
    }
    this._pPrev.copy(p);
  }

  _contacto(a, b, empieza) {
    if (!empieza) return;
    const hb = this.balon.colisor.handle;
    let otro = null;
    if (a.handle === hb) otro = b; else if (b.handle === hb) otro = a; else return;
    const mat = this.etiquetas.get(otro.handle);
    if (!mat) return;
    const v = this.balon.vel(new THREE.Vector3());
    const imp = v.clone().sub(this.balon.vAntes).length();
    const p = this.balon.pos(new THREE.Vector3());
    const vol = THREE.MathUtils.clamp(imp / 7, 0, 1);
    if (mat === 'suelo') {
      if (imp > 0.4) this.sonar(this.rm ? 'bk_bote_sala' : 'bk_bote_calle', p, 0.2 + vol, 0.96 + Math.random() * 0.08);
      if (this.tiro && !this.tiro.resuelto && this.t - this.tiro.t0 > 0.3) this._fallo();
      this._asistirBote(p, v);
      this.modo.alSuelo?.();
    } else if (mat === 'aro') {
      if (imp > 0.3) this.sonar(imp > 2 ? 'bk_aro' : 'bk_aro_toque', p, 0.15 + vol * 0.9, 0.97 + Math.random() * 0.06);
      if (this.tiro) this.tiro.tocoAro = true;
      if (this.agarre) this.ctx.entrada[this.agarre.principal].vibrar(0.2, 20);
    } else if (mat === 'tablero') {
      if (imp > 0.3) this.sonar('bk_tablero', p, 0.2 + vol);
      if (this.tiro) this.tiro.tocoTablero = true;
    } else if (mat === 'poste' || mat === 'verja') {
      if (imp > 0.3) this.sonar(mat === 'poste' ? 'bk_poste' : 'bk_cadena', p, 0.1 + vol * 0.6);
    } else if (mat === 'pared' || mat === 'mueble') {
      if (imp > 0.3) this.sonar('bk_pared', p, 0.2 + vol);
    } else if (mat === 'cuerpo') {
      if (imp > 0.3) this.sonar('bk_cuerpo', p, 0.2 + vol * 0.6);
      if (this.tiro) this.tiro.tocado = true;
    }
  }

  /** Bote: tras empujarlo con la mano, el balón vuelve hacia ella (ayuda suave de dirección). */
  _asistirBote(p, v) {
    const bt = this.bote;
    if (!bt || this.t - bt.t > 1.4 || v.y <= 0.3) return;
    const mano = this.ctx.entrada[bt.mano];
    const destino = this.ctx.modo === 'pc' ? mano.pos.clone() : mano.pos.clone();
    const yh = destino.y - 0.05;
    let vy = v.y;
    const falta = yh - p.y;
    if (this.ops.ayudas && vy * vy < 2 * G * falta) vy = Math.sqrt(2 * G * Math.max(0, falta)) + 0.35;
    const disc = vy * vy - 2 * G * falta;
    if (disc < 0) return;
    const tSub = (vy - Math.sqrt(disc)) / G;
    if (tSub < 0.05) return;
    const vh = new THREE.Vector3((destino.x - p.x) / tSub, 0, (destino.z - p.z) / tSub);
    if (vh.length() > 3) vh.setLength(3);
    const k = this.ops.ayudas ? 0.75 : 0.4;
    this.balon.ponerVel(new THREE.Vector3(THREE.MathUtils.lerp(v.x, vh.x, k), vy, THREE.MathUtils.lerp(v.z, vh.z, k)));
  }

  // ------------------------------------------------------------------ manos del jugador
  _gripPunto(mano) { return mano.pos; }

  _coger(nombreMano) {
    const e = this.ctx.entrada, mano = e[nombreMano];
    const robo = this.rivalTieneBalon;
    if (robo) {
      // arrebatar al rival: más fácil si está botando bajo
      const prob = this.rival.modo === 'botar' ? 0.55 - this.dif.robo * 0.25 : 0.12;
      if (Math.random() > prob) { mano.vibrar(0.3, 30); return false; }
      this.avisar('¡Robo!', 1.5);
    }
    const bp = this.balon.pos(new THREE.Vector3());
    const yaLlevado = this.agarre && this.agarre.manos.size > 0;
    if (!yaLlevado) {
      if (!this.balon.sujeto || robo) this.balon.sujetar({ quien: 'jugador' });
      const inv = new THREE.Matrix4().compose(mano.pos, mano.quat, new THREE.Vector3(1, 1, 1)).invert();
      this.agarre = { manos: new Set([nombreMano]), principal: nombreMano, offP: bp.clone().applyMatrix4(inv), offQ: mano.quat.clone().invert().multiply(this.balon.malla.quaternion), hist: [] };
      if (robo) this.rival.modo = 'quieto';
      this.bote = null;
      const tirabaRival = this.tiro && this.tiro.tirador === 'rival';
      this._resolverTiroAlCoger('jugador');
      void tirabaRival;
      this.ultimoToque = { quien: 'jugador', t: this.t };
      const vRel = this.balon.vAntes.length();
      this.sonar('bk_mano', bp, 0.3 + Math.min(0.6, vRel * 0.1));
      mano.vibrar(0.35 + Math.min(0.5, vRel * 0.06), 35);
      this.paseA = null;
      this.modo.alCoger?.('jugador');
      this.repintarMarcador();
    } else this.agarre.manos.add(nombreMano);
    return true;
  }

  _soltarDelJugador() {
    if (!this.agarre) return;
    this.agarre = null;
    if (this.balon.sujeto?.quien === 'jugador') this.balon.soltar(this.balon.malla.position.clone(), new THREE.Vector3());
  }

  /** Suelta (lanzamiento) con la velocidad de la mano suavizada; giro hacia atrás si es un tiro. */
  _lanzar() {
    const ag = this.agarre; if (!ag) return;
    const e = this.ctx.entrada, mano = e[ag.principal];
    const pos = this.balon.malla.position.clone();
    // velocidad: pico de los últimos ~70 ms mezclado con la media de los últimos 3 fotogramas
    const h = ag.hist.slice(-6);
    let v = new THREE.Vector3();
    if (h.length) {
      const max = h.reduce((a, b) => (b.lengthSq() > a.lengthSq() ? b : a));
      const ult = h.slice(-3), media = ult.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(ult.length);
      v = max.clone().multiplyScalar(0.55).addScaledVector(media, 0.45);
    }
    this.agarre = null;
    const esTiro = v.y > 1.0 && v.length() > 2.2;
    if (esTiro && this.ops.ayudas) v = this._asistirTiro(pos, v);
    let w = mano.velAng.clone().multiplyScalar(0.35);
    if (esTiro) w.add(new THREE.Vector3().crossVectors(new THREE.Vector3(v.x, 0, v.z).normalize(), ARRIBA).multiplyScalar(2 * Math.PI * 2.0));
    this.balon.soltar(pos, v, w);
    this.ultimoToque = { quien: 'jugador', t: this.t };
    if (esTiro) this._registrarTiro('jugador', this.posJugador());
    else if (v.y < -1.2) this.bote = { mano: ag.principal, t: this.t };
  }

  /** Ayuda al tiro: si la intención es clara, acerca la velocidad a la ideal (sin hacerlo perfecto). */
  _asistirTiro(pos, v) {
    const aro = this.campo.aro;
    const dh = new THREE.Vector3(aro.x - pos.x, 0, aro.z - pos.z), d = dh.length();
    if (d < 0.6) return v;
    const vh = Math.hypot(v.x, v.z);
    const ang = Math.atan2(v.y, vh);
    if (ang < THREE.MathUtils.degToRad(22) || ang > THREE.MathUtils.degToRad(76)) return v;
    const err = new THREE.Vector3(v.x, 0, v.z).normalize().angleTo(dh.clone().normalize());
    if (err > THREE.MathUtils.degToRad(20)) return v;
    const ideal = velocidadTiro(pos, aro, Math.max(ang, anguloEntrada(d, aro.y - pos.y, 40)));
    const r = v.length() / ideal.length();
    if (r < 0.72 || r > 1.3) return v;
    return v.clone().lerp(ideal, 0.62);
  }

  /** Mano abierta contra el balón: bote, palmeo, tapón. */
  _contactoMano(centro, velMano, radio, quien, mano = null) {
    if (!this.balon.libre) return false;
    const bp = this.balon.pos(new THREE.Vector3());
    const d = bp.clone().sub(centro), dist = d.length();
    if (dist > R_BALON + radio || dist < 1e-4) return false;
    const n = d.divideScalar(dist);
    // bote: la mano por encima empuja casi en vertical (si no, cada palmada lo desvía de lado)
    if (mano && n.y < -0.2) { n.x *= 0.25; n.z *= 0.25; n.normalize(); }
    const vb = this.balon.vel(new THREE.Vector3());
    const vrel = velMano.clone().sub(vb).dot(n);
    if (vrel <= 0) return false;
    const e = 0.35;
    vb.addScaledVector(n, (1 + e) * vrel);
    this.balon.colocar(centro.clone().addScaledVector(n, R_BALON + radio + 0.002), vb);
    this.ultimoToque = { quien, t: this.t };
    if (this.tiro && this.tiro.tirador !== quien) this.tiro.tocado = true;
    this.sonar('bk_mano', bp, 0.2 + Math.min(0.7, vrel * 0.15));
    if (mano) {
      mano.vibrar(0.25 + Math.min(0.6, vrel * 0.12), 25);
      if (n.y < -0.4) this.bote = { mano: mano.lado, t: this.t };
    }
    this.modo.alToque?.(quien);
    return true;
  }

  _manosJugador(dt) {
    const e = this.ctx.entrada, pc = this.ctx.modo === 'pc';
    const bp = this.balon.pos(new THREE.Vector3());
    for (const nombre of ['izq', 'der']) {
      const mano = e[nombre];
      if (!mano.conectada || (pc && nombre === 'izq')) continue;
      const llevando = this.agarre?.manos.has(nombre);
      // coger: flanco del agarre o agarre mantenido cuando llega el balón (recibir pases)
      if (!llevando && !mano.ocupadaUI && (!pc || this.pc.enfriar <= 0) && (mano.pulsado('agarre') || (mano.mantenido('agarre') && !pc))) {
        const alcance = (this.agarre ? ALCANCE + 0.08 : ALCANCE) + (pc ? 0.25 : 0);
        if (mano.pos.distanceTo(bp) < alcance && (this.balon.libre || this.jugadorTieneBalon || (this.rivalTieneBalon && mano.pulsado('agarre')))) this._coger(nombre);
      }
      // soltar
      if (llevando && !mano.mantenido('agarre') && !(pc && this.agarre.pc)) {
        this.agarre.manos.delete(nombre);
        if (this.agarre.manos.size === 0) { this.agarre.principal = nombre; this._lanzar(); }
        else if (this.agarre.principal === nombre) {
          const otra = [...this.agarre.manos][0], m2 = e[otra];
          const inv = new THREE.Matrix4().compose(m2.pos, m2.quat, new THREE.Vector3(1, 1, 1)).invert();
          Object.assign(this.agarre, { principal: otra, offP: this.balon.malla.position.clone().applyMatrix4(inv), offQ: m2.quat.clone().invert().multiply(this.balon.malla.quaternion), hist: [] });
        }
      }
      // mano abierta: botar / palmear / tapón (y robar de un manotazo si el rival bota)
      if (!llevando && !mano.mantenido('agarre') && !pc) {
        this._contactoMano(mano.pos, mano.vel, R_MANO, 'jugador', mano);
        if (this.rivalTieneBalon && this.rival.modo === 'botar' && mano.vel.length() > 1.3 && mano.pos.distanceTo(this.rival.puntoBalon) < R_BALON + R_MANO + 0.02) {
          if (Math.random() < 0.65 - this.dif.robo * 0.3) {
            const v = mano.vel.clone().multiplyScalar(0.7);
            this.rivalSuelta(this.rival.puntoBalon.clone(), v);
            this.rival.modo = 'quieto'; this.ultimoToque = { quien: 'jugador', t: this.t };
            this.sonar('bk_mano', this.rival.puntoBalon, 0.7); mano.vibrar(0.6, 40);
            this.modo.alRobo?.('jugador');
          }
        }
      }
      // atraer: gatillo apuntando al balón (ayuda opcional)
      if (!pc && this.ops.ayudas && !llevando && !mano.ocupadaUI && mano.pulsado('gatillo') && this.balon.libre && (this.modo.permiteAtraer?.() ?? true)) {
        const o = mano.rayo.getWorldPosition(new THREE.Vector3()), dir = new THREE.Vector3(0, 0, -1).applyQuaternion(mano.rayo.getWorldQuaternion(new THREE.Quaternion()));
        const aB = bp.clone().sub(o);
        if (aB.length() < 12 && (dir.angleTo(aB) < 0.3 || aB.length() < 2.5)) this.atraer(mano.pos.clone().add(new THREE.Vector3(0, 0.05, 0)));
      }
    }
    // llevar el balón sujeto
    if (this.agarre && this.jugadorTieneBalon) {
      const m = e[this.agarre.principal];
      const pos = this.agarre.offP.clone().applyMatrix4(new THREE.Matrix4().compose(m.pos, m.quat, new THREE.Vector3(1, 1, 1)));
      if (pc) pos.copy(m.pos).add(new THREE.Vector3(0, -0.08, 0));
      const q = m.quat.clone().multiply(this.agarre.offQ);
      // velocidad del balón: media de las manos que lo sujetan
      const vs = [...this.agarre.manos].map(n => e[n].velocidadEn(pos, new THREE.Vector3()));
      const v = vs.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(Math.max(1, vs.length));
      this.agarre.hist.push(v); if (this.agarre.hist.length > 8) this.agarre.hist.shift();
      this.balon.llevar(pos, q);
      this._posLlevada = pos;
    } else this._posLlevada = null;
  }

  /** Pase del balón hacia una mano (ayuda «atraer»). */
  atraer(destino) {
    const p = this.balon.pos(new THREE.Vector3());
    const T = THREE.MathUtils.clamp(p.distanceTo(destino) / 6, 0.4, 1.0);
    this.balon.ponerVel(velocidadPase(p, destino, T));
    this.balon.ponerVelAng(new THREE.Vector3());
    this.paseA = { para: 'jugador', t: this.t };
    this.sonar('bk_tic', destino, 0.4);
  }

  // ------------------------------------------------------------------ PC
  _hudPC() {
    const d = this.hud = document.createElement('div');
    d.style.cssText = 'position:fixed;left:50%;bottom:58px;transform:translateX(-50%);width:280px;height:12px;background:rgba(8,8,14,.6);border:1px solid rgba(255,255,255,.25);z-index:4;pointer-events:none;display:none';
    const barra = document.createElement('div'); barra.style.cssText = 'height:100%;width:0;background:linear-gradient(90deg,#4aa3ff,#5fe08a 45%,#5fe08a 55%,#ff8a3d)';
    const marca = document.createElement('div'); marca.style.cssText = 'position:absolute;left:50%;top:-4px;width:2px;height:20px;background:#fff';
    d.append(barra, marca); document.body.appendChild(d); this.hudBarra = barra;
    const t = document.getElementById('teclas');
    if (t) { this._teclasAntes = t.innerHTML; t.innerHTML = 'Ratón = mano · <b>clic izq. mantenido</b> carga el tiro (suelta en la marca blanca) · <b>botón dcho.</b> coger/soltar · <b>Espacio</b> botar · <b>WASD</b> moverte · <b>F</b> pedir el balón · <b>R</b> revancha · <b>Esc</b> menú'; }
  }

  _pc(dt) {
    const e = this.ctx.entrada, der = e.der, cam = this.ctx.camara, pc = this.pc;
    // moverse (WASD) relativo a la vista, mirando siempre hacia la canasta
    const st = e.izq.stick;
    if (this.campo) {
      const aro = this.campo.aro;
      const fw = new THREE.Vector3(aro.x - pc.pos.x, 0, aro.z - pc.pos.z).normalize();
      const rt = new THREE.Vector3(-fw.z, 0, fw.x);
      pc.pos.addScaledVector(fw, -st.y * 3 * dt).addScaledVector(rt, st.x * 3 * dt);
      this.limitar(pc.pos);
      cam.position.set(pc.pos.x, this.ySuelo + 1.65, pc.pos.z);
      cam.lookAt(aro.x, this.ySuelo + 1.65 + (aro.y - 1.65 - this.ySuelo) * 0.5, aro.z);
    }
    pc.enfriar = Math.max(0, pc.enfriar - dt);
    const bp = this.balon.pos(new THREE.Vector3());
    // recoger automáticamente si llega cerca de la mano o de la cara
    if (this.balon.libre && pc.enfriar <= 0 && (der.pos.distanceTo(bp) < 0.45 || cam.position.distanceTo(bp) < 0.6)) {
      if (this._coger('der')) { this.agarre.pc = true; if (this.bote && e.tecla('Space')) pc.enfriar = 0; }
    }
    if (this.agarre?.pc) {
      // cargar tiro con el clic izquierdo
      if (der.pulsado('gatillo') && !der.ocupadaUI) { pc.cargando = true; pc.carga = 0; pc.tCarga = 0; }
      if (pc.cargando) {
        pc.tCarga += dt; const u = (pc.tCarga / 1.3) % 2; pc.carga = u < 1 ? u : 2 - u;
        this.hud.style.display = 'block'; this.hudBarra.style.width = (pc.carga * 100) + '%';
        if (!der.mantenido('gatillo')) { pc.cargando = false; this.hud.style.display = 'none'; this._tiroPC(pc.carga); }
      }
      // botar con Espacio
      if (this.agarre && e.tecla('Space') && !pc.cargando) {
        const pos = this.balon.malla.position.clone();
        const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); fw.y = 0; fw.normalize();
        this.agarre = null;
        this.balon.soltar(pos, new THREE.Vector3(fw.x * 0.25, -4.2, fw.z * 0.25), new THREE.Vector3());
        this.bote = { mano: 'der', t: this.t }; pc.enfriar = 0.25;
        this.ultimoToque = { quien: 'jugador', t: this.t };
      }
      // soltar/lanzar con el ratón (botón derecho): velocidad de la «mano» del ratón
      if (this.agarre && der.pulsado('agarre')) { this._lanzar(); pc.enfriar = 0.4; }
    }
    if (e.teclaPulsada('KeyF') && this.balon.libre && (this.modo.permiteAtraer?.() ?? true)) this.atraer(der.pos.clone());
  }

  /** Tiro con el ratón: dirección de la mano, arco fijo, potencia de la barra (la marca blanca es la ideal). */
  _tiroPC(carga) {
    const pos = this.balon.malla.position.clone();
    const der = this.ctx.entrada.der;
    const aro = this.campo.aro;
    const dirRaton = new THREE.Vector3(0, 0, -1).applyQuaternion(der.quat); dirRaton.y = 0; dirRaton.normalize();
    const d = Math.hypot(aro.x - pos.x, aro.z - pos.z);
    const destino = pos.clone().addScaledVector(dirRaton, d); destino.y = aro.y;
    const ideal = velocidadTiro(pos, destino);
    const v = ideal.multiplyScalar(0.8 + 0.4 * carga);
    this.agarre = null;
    const w = new THREE.Vector3().crossVectors(dirRaton, ARRIBA).multiplyScalar(2 * Math.PI * 2);
    this.balon.soltar(pos, v, w);
    this.ultimoToque = { quien: 'jugador', t: this.t };
    this.pc.enfriar = 0.6;
    this._registrarTiro('jugador', this.posJugador());
  }

  // ------------------------------------------------------------------ RV: moverse con el stick
  _locomocion(dt) {
    if (this.ctx.modo !== 'vr' || !this.ctx.renderer.xr.isPresenting) return;
    const e = this.ctx.entrada, st = e.izq.stick;
    if (st.lengthSq() > 0.04) {
      const q = this.ctx.camara.getWorldQuaternion(new THREE.Quaternion());
      const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(q); fw.y = 0; fw.normalize();
      const rt = new THREE.Vector3(-fw.z, 0, fw.x);
      const v = fw.multiplyScalar(-st.y).addScaledVector(rt, st.x).multiplyScalar(2.6 * dt);
      const cab = this.posJugador(); const dest = this.limitar(cab.clone().add(v));
      this.rig.mover(dest.x - cab.x, dest.z - cab.z);
    }
    const sx = e.der.stick.x;
    if (this.rig.giroListo && Math.abs(sx) > 0.7 && !this.ctx.sitio.estaColocando) { this.rig.girar(-Math.sign(sx) * Math.PI / 6, this.posJugador()); this.rig.giroListo = false; }
    if (Math.abs(sx) < 0.3) this.rig.giroListo = true;
  }

  /** Lleva al jugador a un punto mirando al aro (RV: desplaza el espacio; PC: mueve la cámara; RM: avisa). */
  llevarJugadorA(p, texto = 'Ve a la línea de tiros libres') {
    if (this.ctx.modo === 'pc') { this.pc.pos.copy(p); return; }
    if (this.ctx.modo === 'vr' && this.ctx.renderer.xr.isPresenting) {
      const cab = this.posJugador();
      this.rig.mover(p.x - cab.x, p.z - cab.z);
      const q = this.ctx.camara.getWorldQuaternion(new THREE.Quaternion());
      const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(q); fw.y = 0; fw.normalize();
      const al = new THREE.Vector3(this.campo.aro.x - p.x, 0, this.campo.aro.z - p.z).normalize();
      const ang = Math.atan2(fw.x * al.z - fw.z * al.x, fw.dot(al));
      this.rig.girar(-ang, p);
      return;
    }
    if (this.posJugador().distanceTo(p) > 0.6) this.avisar(texto, 3);
  }

  // ------------------------------------------------------------------ bucle
  actualizar(dt, t) {
    this.t = t;
    if (this.estado === 'colocando') { this._fantasma(); return; }
    if (this.estado !== 'jugando') return;
    const e = this.ctx.entrada;
    this._locomocion(dt);
    if (this.ctx.modo === 'pc') this._pc(dt);
    this._manosJugador(dt);
    this.modo.actualizar(dt);
    this.rival.actualizar(dt, p => this.limitar(p));
    if (this.rivalTieneBalon && !['botar', 'sostener', 'tirar', 'pasar'].includes(this.rival.modo)) this.rival.modo = 'sostener';
    if (this.rivalTieneBalon) {
      const q = this.balon.malla.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dt * (this.rival.modo === 'botar' ? -9 : 0)));
      this.balon.llevar(this.rival.puntoBalon, q);
    }
    // manos del rival: tapones y palmeos con física de contacto
    const recienSoltado = this.ultimoToque.quien === 'rival' && this.t - this.ultimoToque.t < 0.5;
    if (this.rival.raiz.visible && !this.rivalTieneBalon && !recienSoltado) for (const k of ['izq', 'der']) this._contactoMano(this.rival.manos[k], this.rival.velManos[k], 0.06, 'rival');
    this.f.paso(dt);
    if (this._posLlevada && this.jugadorTieneBalon) this.balon.malla.position.copy(this._posLlevada);
    if (this.rivalTieneBalon) this.balon.malla.position.copy(this.rival.puntoBalon);
    this.canasta.red.pintar();
    // balón perdido (fuera del mundo o encima del tablero)
    const bp = this.balon.pos(new THREE.Vector3());
    if (this.balon.libre && (bp.y < this.ySuelo - 1 || bp.distanceTo(this.campo.aro) > 45)) this.balon.colocar(this.campo.punto(0.5, 1.5, this.ySuelo + 1.2));
    else if (this.balon.libre && bp.y < this.ySuelo + 0.5) {
      // fuera de alcance (detrás de la verja o de un mueble): vuelve rodando a la pista
      const lim = this.limitar(bp.clone());
      if (Math.hypot(lim.x - bp.x, lim.z - bp.z) > 0.8) { this._fuera = (this._fuera || 0) + dt; if (this._fuera > 1.5) { this._fuera = 0; this.balon.colocar(lim.setY(this.ySuelo + R_BALON + 0.05)); } }
    }
    if (this.balon.libre && this.balon.vel().length() < 0.05 && bp.y > this.ySuelo + 1.5) {
      this._quieto = (this._quieto || 0) + dt;
      if (this._quieto > 2.5) { this.balon.ponerVel(new THREE.Vector3(0.3, 0.5, 1.2).applyQuaternion(this.campo.quat)); this._quieto = 0; }
    } else this._quieto = 0;
    if (e.der.pulsado('a') && !e.der.ocupadaUI && !this.ctx.sitio.estaColocando) this.modo.botonA?.();
    if (this.ctx.modo === 'pc' && e.teclaPulsada('KeyR')) this.modo.botonA?.();
    this.ambiente?.ajustar(0.05);
    if (this._marcadorSucio) { this._marcadorSucio = false; const p = this.marcador; p.vaciar(); this.modo.marcador(p); p.pintar(); }
  }

  _fantasma() {
    const c = this.ctx.sitio.colocando;
    if (!c || !this.fantasma || !c.pos) return;
    const campo = this._campoDesde(c.pos, c.normal, c.yaw, this.ops.montaje, 1);
    this.fantasma.position.copy(campo.origen); this.fantasma.quaternion.copy(campo.quat);
  }

  // ------------------------------------------------------------------ opciones y menú
  aplicarOpciones(v, id) {
    const antes = this.ops; this.ops = { ...v };
    if (id === 'balon') this.balon.estilo(v.balon);
    else if (id === 'rival') { this.rival.aspectoNuevo(v.rival); this.repintarMarcador(); }
    else if (id === 'dificultad') this.dif = DIFICULTAD[v.dificultad] || DIFICULTAD.normal;
    else if (id === 'modo') { if (this.campo && this.estado === 'jugando') this.cambiarModo(v.modo); }
    else if (id === 'montaje') { if (this.rm) this.recolocar(); }
    else if ((id === 'altura' || id === 'red') && this.campo && antes[id] !== v[id]) {
      const c = this.campo;
      this.campo = new Campo({ origen: c.origen, yaw: c.yaw, H: v.altura, s: c.s });
      const ag = this.agarre; void ag;
      this._construirCanasta();
      const pm = this.campo.aMundo(new THREE.Vector3(1.55, Math.min(this.campo.H + 0.2, this.rm ? 2.6 : 9), 0.05));
      this.marcador.mesh.position.copy(pm);
      this.modo.campoCambiado?.();
    }
  }

  acciones() {
    const a = [
      { texto: 'Tiros libres', fn: () => this._modoDesdeMenu('libres') },
      { texto: 'Partida a 21', fn: () => this._modoDesdeMenu('21') },
      { texto: 'Tiro libre (práctica)', fn: () => this._modoDesdeMenu('entreno') },
    ];
    return a;
  }
  _modoDesdeMenu(id) {
    if (this.estado !== 'jugando') return;
    this.ops.modo = id;
    this.cambiarModo(id);
  }

  depuracion() {
    const j = this;
    return {
      j,
      /** Tira desde un punto (relativo al aro: x, z en m) con la velocidad ideal (o un factor). */
      tirar(x = 0, z = 4.225, factor = 1, alturaMano = 2.1) {
        j._soltarDelJugador(); j.pc.enfriar = 2;
        const desde = j.campo.punto(x, z, j.ySuelo + alturaMano);
        const v = velocidadTiro(desde, j.campo.aro).multiplyScalar(factor);
        const w = new THREE.Vector3().crossVectors(new THREE.Vector3(v.x, 0, v.z).normalize(), ARRIBA).multiplyScalar(2 * Math.PI * 2);
        j.balon.soltar(desde, v, w);
        j.ultimoToque = { quien: 'jugador', t: j.t };
        j._registrarTiro('jugador', j.campo.punto(x, z, j.ySuelo));
        return { desde: desde.toArray(), v: v.toArray() };
      },
      estado() {
        return {
          modo: j.ops.modo, estado: j.estado, tiro: j.tiro && { ...j.tiro, desde: j.tiro.desde.toArray() },
          balon: j.balon.pos().toArray().map(v => +v.toFixed(3)), vel: j.balon.vel().toArray().map(v => +v.toFixed(2)),
          sujeto: j.balon.sujeto?.quien || null, redEnergia: +j.canasta.red.energia.toFixed(4),
          redDesplazamiento: +j.canasta.red.nodos.reduce((s, n) => s + n.p.distanceTo(n.ancla.clone().setY(n.ancla.y)), 0).toFixed(3),
          rival: { pos: j.rival.pos.toArray().map(v => +v.toFixed(2)), modo: j.rival.modo },
          marcador: j.modo.resumen?.(),
        };
      },
      redForma() { return j.canasta.red.nodos.map(n => n.p.toArray()); },
    };
  }

  destruir() {
    this.destruido = true;
    this.ctx.sitio.cancelarColocar();
    this.modo?.parar?.();
    this.rig.restaurar();
    this.ambiente?.parar();
    this.canasta?.red.destruir();
    this.balon?.destruir();
    this.rival?.destruir();
    this.f?.destruir();
    this.hud?.remove();
    const t = document.getElementById('teclas'); if (t && this._teclasAntes) t.innerHTML = this._teclasAntes;
    const esc = this.ctx.escena;
    esc.backgroundRotation?.set(0, 0, 0); esc.environmentRotation?.set(0, 0, 0);
    esc.backgroundIntensity = 1; esc.environmentIntensity = 1;
    if (window.__basket?.j === this) delete window.__basket;
  }
}

/** Dirección del sol: el píxel más brillante del HDRI (equirectangular, fila 0 arriba). */
function solDelHDRI(tex) {
  const img = tex?.image;
  if (!img?.data) return new THREE.Vector3(-0.5, 0.3, -0.5).normalize();
  const { data, width: W, height: H } = img;
  const half = data instanceof Uint16Array;
  const val = i => (half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i]);
  const canales = data.length / (W * H);
  let mejor = -1, bi = 0, bj = 0;
  for (let j = 0; j < H / 2; j += 2) for (let i = 0; i < W; i += 2) {
    const k = (j * W + i) * canales;
    const l = val(k) * 0.2126 + val(k + 1) * 0.7152 + val(k + 2) * 0.0722;
    if (l > mejor) { mejor = l; bi = i; bj = j; }
  }
  const u = (bi + 0.5) / W, v = 1 - (bj + 0.5) / H;
  const az = (u - 0.5) * 2 * Math.PI, el = (v - 0.5) * Math.PI;
  const d = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
  if (d.y < 0.12) { d.y = 0.12; d.normalize(); }   // sombras largas pero no infinitas
  return d.normalize();
}

function dentro(pol, x, z, margen = 0) {
  let c = false;
  for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) {
    const a = pol[i], b = pol[j];
    if (((a.y > z) !== (b.y > z)) && (x < (b.x - a.x) * (z - a.y) / (b.y - a.y) + a.x)) c = !c;
  }
  if (!c || !margen) return c;
  for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) {
    const a = pol[i], b = pol[j], ex = b.x - a.x, ez = b.y - a.y, L2 = ex * ex + ez * ez || 1;
    const t = THREE.MathUtils.clamp(((x - a.x) * ex + (z - a.y) * ez) / L2, 0, 1);
    if (Math.hypot(x - a.x - ex * t, z - a.y - ez * t) < margen) return false;
  }
  return true;
}
