// Entrada unificada: mandos de las Quest (WebXR) o ratón+teclado en el PC.
// Cada mano expone pose (en coordenadas de la escena = espacio de referencia local-floor),
// velocidad lineal y angular estimadas (m/s, rad/s) con regresión sobre los últimos ~60 ms,
// botones analógicos y flancos (pulsado/soltado) y vibración.
//
// Convención de la pose de agarre (gripSpace de WebXR): origen en la palma, -Z apunta hacia delante
// a lo largo del puño (hacia donde apuntaría un palo agarrado), +Y hacia arriba del mando.
// En el PC la mano derecha sigue al ratón a una profundidad fija (rueda = más cerca/lejos) con la
// orientación de la cámara, de modo que golpear con el ratón también da velocidad.
import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';

const BOTONES = ['gatillo', 'agarre', 'touchpad', 'stick', 'a', 'b'];   // xr-standard 0..5
const VENTANA = 0.065;      // s de historia para estimar velocidades
const MAX_MUESTRAS = 24;

class Mano {
  constructor(lado) {
    this.lado = lado;                       // 'izq' | 'der'
    this.conectada = false;
    this.fuente = null;                     // XRInputSource
    this.grip = new THREE.Group();          // pose de agarre (los juegos cuelgan aquí sus objetos)
    this.rayo = new THREE.Group();          // pose del rayo (apuntar)
    this.modelo = null;                     // modelo 3D del mando (visible en el menú; los juegos lo ocultan)
    this.pos = new THREE.Vector3(); this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3(); this.velAng = new THREE.Vector3();
    this.pre = new THREE.Vector3();         // posición del fotograma anterior (para barridos/CCD)
    this.hist = [];                         // {t, p: Vector3, q: Quaternion}
    this.valor = Object.fromEntries(BOTONES.map(b => [b, 0]));
    this.antes = Object.fromEntries(BOTONES.map(b => [b, false]));
    this.ahora = Object.fromEntries(BOTONES.map(b => [b, false]));
    this.stick = new THREE.Vector2();
    this.ocupadaUI = false;                 // el rayo está sobre un panel: el juego debe ignorar el gatillo
  }
  get gatillo() { return this.valor.gatillo; }
  get agarre() { return this.valor.agarre; }
  pulsado(b) { return this.ahora[b] && !this.antes[b]; }
  soltado(b) { return !this.ahora[b] && this.antes[b]; }
  mantenido(b) { return this.ahora[b]; }
  /** Vibración: intensidad 0..1, duración en ms. */
  vibrar(intensidad = 0.5, ms = 30) {
    const gp = this.fuente?.gamepad;
    if (!gp) return;
    try {
      const h = gp.hapticActuators?.[0];
      if (h?.pulse) { h.pulse(Math.min(1, intensidad), ms); return; }
      gp.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: intensidad, weakMagnitude: intensidad });
    } catch { /* sin háptica */ }
  }
  /** Velocidad de un punto rígidamente unido a la mano (p.ej. la punta de una pala), en mundo. */
  velocidadEn(puntoMundo, destino = new THREE.Vector3()) {
    const r = destino.subVectors(puntoMundo, this.pos);
    return r.crossVectors(this.velAng, r).add(this.vel);
  }
  _muestra(t) {
    this.hist.push({ t, p: this.pos.clone(), q: this.quat.clone() });
    while (this.hist.length > MAX_MUESTRAS || (this.hist.length > 3 && t - this.hist[0].t > VENTANA * 2)) this.hist.shift();
    // velocidad lineal: regresión por mínimos cuadrados en la ventana (suave y sin retraso grande)
    const m = this.hist.filter(h => t - h.t <= VENTANA);
    if (m.length >= 3) {
      let st = 0, stt = 0; const n = m.length;
      for (const h of m) { const x = h.t - t; st += x; stt += x * x; }
      const den = n * stt - st * st;
      if (den > 1e-9) {
        const sp = new THREE.Vector3(), stp = new THREE.Vector3();
        for (const h of m) { const x = h.t - t; sp.add(h.p); stp.addScaledVector(h.p, x); }
        this.vel.copy(stp.multiplyScalar(n).addScaledVector(sp, -st)).divideScalar(den);
      }
      // velocidad angular: rotación entre la muestra más vieja de la ventana y la actual
      const a = m[0], dt = t - a.t;
      if (dt > 1e-4) {
        const dq = this.quat.clone().multiply(a.q.clone().invert());
        if (dq.w < 0) { dq.x = -dq.x; dq.y = -dq.y; dq.z = -dq.z; dq.w = -dq.w; }
        const ang = 2 * Math.acos(Math.min(1, dq.w)), s = Math.sqrt(1 - dq.w * dq.w);
        if (s > 1e-5) this.velAng.set(dq.x / s, dq.y / s, dq.z / s).multiplyScalar(ang / dt);
        else this.velAng.set(0, 0, 0);
      }
    } else if (m.length === 2) {
      this.vel.subVectors(m[1].p, m[0].p).divideScalar(Math.max(1e-4, m[1].t - m[0].t));
    }
  }
}

export class Entrada {
  constructor(renderer, escena, camara) {
    this.renderer = renderer; this.escena = escena; this.camara = camara;
    this.izq = new Mano('izq'); this.der = new Mano('der');
    this.manos = [this.izq, this.der];
    this.teclas = new Set(); this.teclasAntes = new Set(); this.pulsosTecla = new Set();
    this.modo = 'pc';
    this.t = 0;
    // PC: ratón
    this.raton = new THREE.Vector2(0, 0); this.profundidad = 0.55; this.botonesRaton = 0; this.pulsosRaton = 0;   // pulsos: clics más cortos que un fotograma
    this.rayoRaton = new THREE.Raycaster();
    const fabrica = new XRControllerModelFactory();
    this._modelos = [];
    for (let i = 0; i < 2; i++) {
      const grip = renderer.xr.getControllerGrip(i);
      const ray = renderer.xr.getController(i);
      escena.add(grip, ray);
      const modelo = fabrica.createControllerModel(grip);
      grip.add(modelo); this._modelos.push(modelo);
      grip.addEventListener('connected', e => this._conectar(i, e.data, grip, ray, modelo));
      grip.addEventListener('disconnected', () => this._desconectar(i));
      ray.addEventListener('connected', e => { ray.userData.fuente = e.data; });
    }
    this._xrGrips = [renderer.xr.getControllerGrip(0), renderer.xr.getControllerGrip(1)];
    this._xrRays = [renderer.xr.getController(0), renderer.xr.getController(1)];
    for (const m of this.manos) escena.add(m.grip, m.rayo);
    addEventListener('keydown', e => { this.teclas.add(e.code); this.pulsosTecla.add(e.code); if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); });
    addEventListener('keyup', e => this.teclas.delete(e.code));
    addEventListener('blur', () => this.teclas.clear());
    const lienzo = renderer.domElement;
    lienzo.addEventListener('pointermove', e => { this.raton.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); });
    lienzo.addEventListener('pointerdown', e => { this.botonesRaton = e.buttons; this.pulsosRaton |= e.buttons; });
    lienzo.addEventListener('pointerup', e => { this.botonesRaton = e.buttons; });
    lienzo.addEventListener('contextmenu', e => e.preventDefault());
    lienzo.addEventListener('wheel', e => { this.profundidad = THREE.MathUtils.clamp(this.profundidad - e.deltaY * 0.0006, 0.25, 3); }, { passive: true });
  }

  _conectar(i, fuente, grip, ray, modelo) {
    const mano = fuente.handedness === 'left' ? this.izq : this.der;
    mano.conectada = true; mano.fuente = fuente; mano._i = i;
    mano._xgrip = grip; mano._xray = ray; mano.modelo = modelo;
  }
  _desconectar(i) {
    for (const m of this.manos) if (m._i === i) { m.conectada = false; m.fuente = null; m._i = undefined; }
  }

  tecla(code) { return this.teclas.has(code) || this.pulsosTecla.has(code); }
  teclaPulsada(code) { return this.tecla(code) && !this.teclasAntes.has(code); }

  /** Muestra u oculta los modelos de los mandos (los juegos los cambian por palas, guantes, etc.). */
  verMandos(visible) { for (const m of this._modelos) m.visible = visible; }

  actualizar(dt, t) {
    this.t = t;
    const enXR = this.renderer.xr.isPresenting;
    this.modo = enXR ? 'xr' : 'pc';
    for (const m of this.manos) {
      m.pre.copy(m.pos);
      for (const b of BOTONES) m.antes[b] = m.ahora[b];
    }
    if (enXR) this._leerXR();
    else this._leerPC();
    for (const m of this.manos) {
      m.grip.position.copy(m.pos); m.grip.quaternion.copy(m.quat); m.grip.updateMatrixWorld(true);
      m._muestra(t);
    }
  }
  finFotograma() { this.teclasAntes = new Set(this.teclas); this.pulsosTecla.clear(); }

  _leerXR() {
    for (const m of this.manos) {
      if (!m.conectada || !m._xgrip) continue;
      m._xgrip.updateMatrixWorld(true);
      m._xgrip.matrixWorld.decompose(m.pos, m.quat, new THREE.Vector3());
      m._xray.updateMatrixWorld(true);
      m._xray.matrixWorld.decompose(m.rayo.position, m.rayo.quaternion, new THREE.Vector3());
      m.rayo.updateMatrixWorld(true);
      const gp = m.fuente?.gamepad;
      if (gp) {
        BOTONES.forEach((b, k) => {
          const bt = gp.buttons[k]; m.valor[b] = bt ? bt.value : 0;
          m.ahora[b] = bt ? (k === 0 || k === 1 ? bt.value > 0.55 || (m.ahora[b] && bt.value > 0.35) : bt.pressed) : false;
        });
        m.stick.set(gp.axes[2] || 0, gp.axes[3] || 0);
      }
    }
  }

  _leerPC() {
    const cam = this.camara;
    const der = this.der, izq = this.izq;
    der.conectada = true; izq.conectada = true;
    this.rayoRaton.setFromCamera(this.raton, cam);
    der.pos.copy(this.rayoRaton.ray.origin).addScaledVector(this.rayoRaton.ray.direction, this.profundidad);
    // la «mano» mira hacia donde apunta el ratón
    der.quat.setFromUnitVectors(new THREE.Vector3(0, 0, -1), this.rayoRaton.ray.direction);
    der.rayo.position.copy(this.rayoRaton.ray.origin);
    der.rayo.quaternion.copy(der.quat); der.rayo.updateMatrixWorld(true);
    // mano izquierda: fija abajo a la izquierda de la vista
    izq.pos.set(-0.25, -0.22, -0.45).applyQuaternion(cam.quaternion).add(cam.position);
    izq.quat.copy(cam.quaternion);
    izq.rayo.position.copy(izq.pos); izq.rayo.quaternion.copy(izq.quat); izq.rayo.updateMatrixWorld(true);
    const set = (m, b, v) => { m.valor[b] = v ? 1 : 0; m.ahora[b] = !!v; };
    const b = this.botonesRaton | this.pulsosRaton; this.pulsosRaton = 0;
    set(der, 'gatillo', b & 1);
    set(der, 'agarre', b & 2);
    set(der, 'a', this.tecla('Space'));
    set(der, 'b', this.tecla('KeyB'));
    set(izq, 'gatillo', this.tecla('KeyQ'));
    set(izq, 'agarre', this.tecla('KeyE'));
    set(izq, 'a', this.tecla('KeyX'));
    set(izq, 'b', this.tecla('KeyY'));
    der.stick.set((this.tecla('ArrowRight') ? 1 : 0) - (this.tecla('ArrowLeft') ? 1 : 0), (this.tecla('ArrowDown') ? 1 : 0) - (this.tecla('ArrowUp') ? 1 : 0));
    izq.stick.set((this.tecla('KeyD') ? 1 : 0) - (this.tecla('KeyA') ? 1 : 0), (this.tecla('KeyS') ? 1 : 0) - (this.tecla('KeyW') ? 1 : 0));
  }
}
