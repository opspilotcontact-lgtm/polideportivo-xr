// Sitio: la habitación real en realidad mixta (RM) y la colocación de cosas en ella.
// - Planos detectados (plane-detection): suelo, mesas, paredes, sofás… con su polígono en mundo.
// - Mallas detectadas (mesh-detection, Quest 3/3S): la habitación como triángulos (muebles incluidos).
// - colocar(): retícula que sigue al rayo del mando derecho (hit-test en RM; plano virtual en RV/PC),
//   el stick gira el objeto fantasma y el gatillo (o A) confirma. Devuelve { pos, quat, normal }.
// En RV y PC no hay habitación: habitacion() devuelve un rectángulo de 3×3 m por defecto.
import * as THREE from 'three';

const ARRIBA = new THREE.Vector3(0, 1, 0);

export class Sitio {
  constructor(renderer, escena, entrada) {
    this.renderer = renderer; this.escena = escena; this.entrada = entrada;
    this.modo = 'pc'; this.sesion = null;
    this.planos = [];        // {plano, orientacion, etiqueta, matriz, poligono:[Vector3 mundo], centro, normal, y}
    this.mallas = [];        // {malla, etiqueta, matriz, vertices: Float32Array (local), indices: Uint32Array}
    this.fuentesHit = new Map();   // XRInputSource → XRHitTestSource
    this._vistos = new Map(); this._mallasVistas = new Map();
    this.colocando = null;
    // retícula
    const g = new THREE.Group();
    const anillo = new THREE.Mesh(new THREE.RingGeometry(0.07, 0.085, 48), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthTest: false }));
    anillo.rotation.x = -Math.PI / 2; g.add(anillo);
    const punto = new THREE.Mesh(new THREE.CircleGeometry(0.012, 16), anillo.material); punto.rotation.x = -Math.PI / 2; g.add(punto);
    const flecha = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.05, 12), anillo.material);
    flecha.rotation.x = -Math.PI / 2; flecha.position.z = -0.12; g.add(flecha);
    g.renderOrder = 998; g.visible = false; g.traverse(o => { o.renderOrder = 998; });
    this.reticula = g; escena.add(g);
    this.ultimoHit = null;
  }

  async iniciar(sesion, modo) {
    this.sesion = sesion; this.modo = modo;
    this.planos = []; this.mallas = []; this._vistos.clear(); this._mallasVistas.clear(); this.fuentesHit.clear();
    if (!sesion) return;
    const pedir = async (fuente) => {
      if (fuente.handedness !== 'right' || this.fuentesHit.has(fuente) || !sesion.requestHitTestSource) return;
      try { this.fuentesHit.set(fuente, await sesion.requestHitTestSource({ space: fuente.targetRaySpace })); } catch { /* sin hit-test */ }
    };
    for (const f of sesion.inputSources) pedir(f);
    sesion.addEventListener('inputsourceschange', e => {
      for (const f of e.added) pedir(f);
      for (const f of e.removed) { this.fuentesHit.get(f)?.cancel?.(); this.fuentesHit.delete(f); }
    });
  }
  terminar() { this.sesion = null; this.fuentesHit.clear(); this.planos = []; this.mallas = []; this.reticula.visible = false; }

  get esRM() { return this.modo === 'ar'; }
  get hayPlanos() { return this.planos.length > 0; }
  /** Pide al sistema que escanee la habitación (Quest) si no hay planos. */
  async escanear() { try { await this.sesion?.initiateRoomCapture?.(); return true; } catch { return false; } }

  actualizar(frame) {
    const ref = this.renderer.xr.getReferenceSpace();
    if (frame && ref) {
      this._leerPlanos(frame, ref);
      this._leerMallas(frame, ref);
      this.ultimoHit = null;
      for (const [, src] of this.fuentesHit) {
        const r = frame.getHitTestResults(src);
        if (r.length) { const p = r[0].getPose(ref); if (p) this.ultimoHit = new THREE.Matrix4().fromArray(p.transform.matrix); }
      }
    }
    if (this.colocando) this._pasoColocar();
  }

  _leerPlanos(frame, ref) {
    const det = frame.detectedPlanes;
    if (!det) return;
    let cambio = false;
    for (const pl of det) {
      const prev = this._vistos.get(pl);
      if (prev && prev.t === pl.lastChangedTime) continue;
      const pose = frame.getPose(pl.planeSpace, ref);
      if (!pose) continue;
      const m = new THREE.Matrix4().fromArray(pose.transform.matrix);
      const poligono = pl.polygon.map(p => new THREE.Vector3(p.x, p.y, p.z).applyMatrix4(m));
      const centro = poligono.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(Math.max(1, poligono.length));
      const normal = new THREE.Vector3(0, 1, 0).transformDirection(m);
      this._vistos.set(pl, { t: pl.lastChangedTime, d: { plano: pl, orientacion: pl.orientation, etiqueta: pl.semanticLabel || '', matriz: m, poligono, centro, normal, y: centro.y } });
      cambio = true;
    }
    for (const k of [...this._vistos.keys()]) if (!det.has(k)) { this._vistos.delete(k); cambio = true; }
    if (cambio) this.planos = [...this._vistos.values()].map(v => v.d);
  }
  _leerMallas(frame, ref) {
    const det = frame.detectedMeshes;
    if (!det) return;
    let cambio = false;
    for (const ms of det) {
      const prev = this._mallasVistas.get(ms);
      if (prev && prev.t === ms.lastChangedTime) continue;
      const pose = frame.getPose(ms.meshSpace, ref);
      if (!pose) continue;
      this._mallasVistas.set(ms, { t: ms.lastChangedTime, d: { malla: ms, etiqueta: ms.semanticLabel || '', matriz: new THREE.Matrix4().fromArray(pose.transform.matrix), vertices: ms.vertices, indices: ms.indices } });
      cambio = true;
    }
    for (const k of [...this._mallasVistas.keys()]) if (!det.has(k)) { this._mallasVistas.delete(k); cambio = true; }
    if (cambio) this.mallas = [...this._mallasVistas.values()].map(v => v.d);
  }

  /** Altura del suelo real (0 con local-floor si no hay plano de suelo). */
  suelo() {
    const s = this.planos.filter(p => p.etiqueta === 'floor' || (p.orientacion === 'horizontal' && p.y < 0.25));
    return s.length ? Math.min(...s.map(p => p.y)) : 0;
  }
  /** Superficies horizontales elevadas (mesas, escritorios…), de mayor a menor área. */
  mesas() {
    return this.planos.filter(p => p.orientacion === 'horizontal' && p.y > 0.35 && p.y < 1.3 && p.etiqueta !== 'ceiling')
      .sort((a, b) => area(b.poligono) - area(a.poligono));
  }
  paredes() { return this.planos.filter(p => p.orientacion === 'vertical' || p.etiqueta === 'wall'); }

  /**
   * Resumen de la habitación para juegos que se adaptan a ella (p.ej. minigolf).
   * poligono: contorno del suelo en XZ (Vector2[], mundo). obstaculos: cajas de muebles
   * {centro: Vector3, tam: Vector3, yaw, etiqueta}. En RV/PC: rectángulo 3×3 m sin obstáculos.
   */
  habitacion() {
    const suelo = this.planos.find(p => p.etiqueta === 'floor') ||
      this.planos.filter(p => p.orientacion === 'horizontal' && p.y < 0.25).sort((a, b) => area(b.poligono) - area(a.poligono))[0];
    const poligono = suelo ? suelo.poligono.map(p => new THREE.Vector2(p.x, p.z))
      : [[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]].map(([x, z]) => new THREE.Vector2(x, z - 1));
    const obstaculos = [];
    for (const p of this.planos) {
      if (p === suelo || p.etiqueta === 'ceiling' || p.etiqueta === 'wall' || p.etiqueta === 'floor' || p.orientacion !== 'horizontal' || p.etiqueta === 'door' || p.etiqueta === 'window') continue;
      const xs = p.poligono.map(v => v.x), zs = p.poligono.map(v => v.z);
      const caja = { min: new THREE.Vector2(Math.min(...xs), Math.min(...zs)), max: new THREE.Vector2(Math.max(...xs), Math.max(...zs)) };
      obstaculos.push({
        centro: new THREE.Vector3((caja.min.x + caja.max.x) / 2, p.y / 2, (caja.min.y + caja.max.y) / 2),
        tam: new THREE.Vector3(caja.max.x - caja.min.x, p.y, caja.max.y - caja.min.y), yaw: 0, etiqueta: p.etiqueta, plano: p,
      });
    }
    return { poligono, obstaculos, ySuelo: suelo ? suelo.y : 0, real: !!suelo, mallas: this.mallas };
  }

  /**
   * Colocar algo con la retícula. opciones:
   *   sobre: 'suelo' | 'mesa' | 'pared' | 'cualquiera'
   *   fantasma: Object3D que se mueve con la retícula (se añade/quita de la escena solo)
   *   alturaVirtual: altura del plano invisible en RV/PC (por defecto 0 suelo, 0.75 mesa)
   * Devuelve Promise<{ pos: Vector3, quat: Quaternion, normal: Vector3 }>.
   */
  colocar({ sobre = 'suelo', fantasma = null, alturaVirtual = null, yaw = 0 } = {}) {
    this.cancelarColocar();
    return new Promise(resolver => {
      if (fantasma) this.escena.add(fantasma);
      this.colocando = { sobre, fantasma, yaw, resolver, pos: null, normal: ARRIBA.clone(), alturaVirtual: alturaVirtual ?? (sobre === 'mesa' ? 0.75 : 0), espera: 0.25 };
      this.reticula.visible = true;
    });
  }
  cancelarColocar() {
    if (!this.colocando) return;
    this.colocando.fantasma?.removeFromParent();
    this.colocando = null; this.reticula.visible = false;
  }
  get estaColocando() { return !!this.colocando; }

  _pasoColocar() {
    const c = this.colocando, der = this.entrada.der;
    c.espera = Math.max(0, c.espera - 1 / 72);
    let pos = null, normal = ARRIBA.clone();
    if (this.esRM && this.ultimoHit) {
      const p = new THREE.Vector3(), q = new THREE.Quaternion();
      this.ultimoHit.decompose(p, q, new THREE.Vector3());
      normal = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const horizontal = normal.y > 0.8;
      const vale = c.sobre === 'cualquiera' || (c.sobre === 'pared' ? Math.abs(normal.y) < 0.3 : horizontal && (c.sobre === 'suelo' ? p.y < 0.3 : p.y >= 0.3));
      if (vale) pos = p;
    } else {
      // plano virtual horizontal (RV/PC o RM sin hit-test)
      const o = new THREE.Vector3(), d = new THREE.Vector3(0, 0, -1);
      der.rayo.getWorldPosition(o); d.applyQuaternion(der.rayo.getWorldQuaternion(new THREE.Quaternion()));
      const y = c.alturaVirtual;
      if (Math.abs(d.y) > 1e-3) { const t = (y - o.y) / d.y; if (t > 0 && t < 15) pos = o.addScaledVector(d, t); }
    }
    // girar con el stick (o flechas en PC)
    if (Math.abs(der.stick.x) > 0.4) c.yaw -= der.stick.x * 0.04;
    if (pos) {
      c.pos = pos; c.normal = normal;
      this.reticula.position.copy(pos);
      const q = c.sobre === 'pared' ? new THREE.Quaternion().setFromUnitVectors(ARRIBA, normal) : new THREE.Quaternion().setFromAxisAngle(ARRIBA, c.yaw);
      this.reticula.quaternion.copy(q);
      if (c.fantasma) { c.fantasma.visible = true; c.fantasma.position.copy(pos); c.fantasma.quaternion.copy(q); }
      this.reticula.visible = true;
    } else {
      this.reticula.visible = false; if (c.fantasma) c.fantasma.visible = false;
    }
    if (c.pos && pos && c.espera <= 0 && !der.ocupadaUI && (der.pulsado('gatillo') || der.pulsado('a'))) {
      const res = { pos: c.pos.clone(), quat: this.reticula.quaternion.clone(), normal: c.normal.clone(), yaw: c.yaw };
      c.fantasma?.removeFromParent();
      this.colocando = null; this.reticula.visible = false;
      der.vibrar(0.6, 40);
      c.resolver(res);
    }
  }
}

function area(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a.x * b.z - b.x * a.z; }
  return Math.abs(s) / 2;
}
