// Física: Rapier 3D (wasm incrustado, @dimforge/rapier3d-compat) con paso fijo y mallas interpoladas.
// Uso típico en un juego:
//   const R = await cargarRapier();
//   const f = new Fisica(R, { hz: 120 });
//   const cuerpo = f.mundo.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 1, 0).setCcdEnabled(true));
//   f.mundo.createCollider(R.ColliderDesc.ball(0.11).setRestitution(0.8), cuerpo);
//   f.vincular(cuerpo, malla);            // la malla sigue al cuerpo (interpolada entre pasos)
//   f.alContacto((a, b, empieza) => …);  // colisores con ActiveEvents.COLLISION_EVENTS
//   … en actualizar(dt): f.paso(dt);     y en destruir(): f.destruir();
// Cuerpos cinemáticos para palas/guantes/manos: f.cinematico(cuerpo, pos, quat) los mueve con
// setNextKinematic* para que Rapier calcule su velocidad y empuje bien lo que golpean.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

let promesa = null;
export function cargarRapier() {
  if (!promesa) promesa = RAPIER.init().then(() => RAPIER);
  return promesa;
}

export class Fisica {
  constructor(R, { gravedad = -9.81, hz = 120, maxPasos = 6 } = {}) {
    this.R = R;
    this.mundo = new R.World({ x: 0, y: gravedad, z: 0 });
    this.h = 1 / hz;
    this.mundo.timestep = this.h;
    this.maxPasos = maxPasos;
    this.acum = 0;
    this.alfa = 0;
    this.vinculos = [];               // {cuerpo, malla, p0, q0, p1, q1}
    this.eventos = new R.EventQueue(true);
    this.oyentes = [];
    this.antesDePaso = [];            // fn(h) antes de cada subpaso (fuerzas: Magnus, arrastre…)
  }
  /** Llama a fn(colliderA, colliderB, empieza) en cada contacto que empieza/termina. */
  alContacto(fn) { this.oyentes.push(fn); }
  /** fn(h) se ejecuta antes de cada subpaso fijo. */
  cadaPaso(fn) { this.antesDePaso.push(fn); }

  vincular(cuerpo, malla) {
    const v = { cuerpo, malla, p0: new THREE.Vector3(), q0: new THREE.Quaternion(), p1: new THREE.Vector3(), q1: new THREE.Quaternion() };
    this._leer(v.p1, v.q1, cuerpo); v.p0.copy(v.p1); v.q0.copy(v.q1);
    this.vinculos.push(v);
    return v;
  }
  desvincular(cuerpo) { this.vinculos = this.vinculos.filter(v => v.cuerpo !== cuerpo); }
  /** Teletransporta un cuerpo (y su malla vinculada sin interpolar el salto). */
  colocar(cuerpo, pos, quat, despertar = true) {
    cuerpo.setTranslation(pos, despertar);
    if (quat) cuerpo.setRotation(quat, despertar);
    if (cuerpo.isDynamic()) { cuerpo.setLinvel({ x: 0, y: 0, z: 0 }, despertar); cuerpo.setAngvel({ x: 0, y: 0, z: 0 }, despertar); }
    for (const v of this.vinculos) if (v.cuerpo === cuerpo) { this._leer(v.p1, v.q1, cuerpo); v.p0.copy(v.p1); v.q0.copy(v.q1); }
  }
  /** Mueve un cuerpo cinemático hacia la pose objetivo en el próximo paso. */
  cinematico(cuerpo, pos, quat) {
    cuerpo.setNextKinematicTranslation(pos);
    if (quat) cuerpo.setNextKinematicRotation(quat);
  }
  _leer(p, q, c) { const t = c.translation(), r = c.rotation(); p.set(t.x, t.y, t.z); q.set(r.x, r.y, r.z, r.w); }

  paso(dt) {
    this.acum += Math.min(dt, this.h * this.maxPasos);
    let n = 0;
    while (this.acum >= this.h && n < this.maxPasos) {
      for (const v of this.vinculos) { v.p0.copy(v.p1); v.q0.copy(v.q1); }
      for (const fn of this.antesDePaso) fn(this.h);
      this.mundo.step(this.eventos);
      this.eventos.drainCollisionEvents((a, b, empieza) => {
        const ca = this.mundo.getCollider(a), cb = this.mundo.getCollider(b);
        for (const fn of this.oyentes) fn(ca, cb, empieza);
      });
      for (const v of this.vinculos) this._leer(v.p1, v.q1, v.cuerpo);
      this.acum -= this.h; n++;
    }
    this.alfa = this.acum / this.h;
    for (const v of this.vinculos) {
      v.malla.position.lerpVectors(v.p0, v.p1, this.alfa);
      v.malla.quaternion.slerpQuaternions(v.q0, v.q1, this.alfa);
    }
  }

  /** Colisor de malla triangular estático a partir de una geometría three (con su matriz de mundo). */
  trimesh(malla, opciones = {}) {
    const R = this.R;
    malla.updateMatrixWorld(true);
    const g = malla.geometry.index ? malla.geometry.toNonIndexed() : malla.geometry.clone();
    g.applyMatrix4(malla.matrixWorld);
    const pos = g.attributes.position.array;
    const idx = new Uint32Array(pos.length / 3); for (let i = 0; i < idx.length; i++) idx[i] = i;
    const desc = R.ColliderDesc.trimesh(new Float32Array(pos), idx);
    if (opciones.friccion !== undefined) desc.setFriction(opciones.friccion);
    if (opciones.rebote !== undefined) desc.setRestitution(opciones.rebote);
    g.dispose();
    return this.mundo.createCollider(desc);
  }

  destruir() {
    this.vinculos = []; this.oyentes = []; this.antesDePaso = [];
    try { this.eventos.free(); } catch { /* ya libre */ }
    try { this.mundo.free(); } catch { /* ya libre */ }
  }
}
