// Balón: talla 7 (24 cm, 600 g), cáscara hueca (I = 2/3·m·r²), rebote ~0,85 en suelo duro, arrastre del aire
// y efecto Magnus suave. Puede estar libre (dinámico) o sujeto (cinemático: mano del jugador o del rival).
import * as THREE from 'three';
import { texturasBalon } from './texturas.js';

export const R_BALON = 0.12;
export const M_BALON = 0.6;
const CD = 0.5 * 1.2 * 0.47 * Math.PI * R_BALON * R_BALON;     // ½ρ·Cd·A
const MAGNUS = 0.0006;

export class Balon {
  constructor(ctx, f, estilo = 'clasico') {
    const R = f.R;
    this.ctx = ctx; this.f = f; this.R = R;
    this.mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0.9 });
    this.malla = new THREE.Mesh(new THREE.SphereGeometry(R_BALON, 64, 40), this.mat);
    this.malla.castShadow = true; this.malla.name = 'balon';
    ctx.raiz.add(this.malla);
    this.estilo(estilo);
    this.cuerpo = f.mundo.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 1.2, -1)
      .setCcdEnabled(true).setLinearDamping(0.02).setAngularDamping(0.35).setCanSleep(false));
    const I = 2 / 3 * M_BALON * R_BALON * R_BALON;
    this.colisor = f.mundo.createCollider(R.ColliderDesc.ball(R_BALON)
      .setMassProperties(M_BALON, { x: 0, y: 0, z: 0 }, { x: I, y: I, z: I }, { w: 1, x: 0, y: 0, z: 0 })
      .setRestitution(0.84).setFriction(0.75)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), this.cuerpo);
    f.vincular(this.cuerpo, this.malla);
    this.sujeto = null;           // null | { quien: 'jugador'|'rival', ... }
    this._v = new THREE.Vector3(); this._p = new THREE.Vector3(); this._w = new THREE.Vector3(); this._q = new THREE.Quaternion();
    this.vAntes = new THREE.Vector3();   // velocidad antes del último subpaso (para medir impactos)
    f.cadaPaso(h => this._fuerzas(h));
  }

  estilo(nombre) {
    const viejo = this.mat.map ? [this.mat.map, this.mat.normalMap, this.mat.roughnessMap, this.mat.emissiveMap] : [];
    const t = texturasBalon(this.ctx.entorno, nombre);
    Object.assign(this.mat, { map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, emissiveMap: t.emissiveMap || null });
    this.mat.normalScale.set(0.9, 0.9);
    this.mat.emissive.set(t.emissiveMap ? '#ffffff' : '#000000');
    this.mat.emissiveIntensity = t.emissiveMap ? 0.6 : 0;
    this.mat.needsUpdate = true;
    for (const v of viejo) v?.dispose();
  }

  get libre() { return !this.sujeto; }
  pos(d = this._p) { const t = this.cuerpo.translation(); return d.set(t.x, t.y, t.z); }
  vel(d = this._v) { const v = this.cuerpo.linvel(); return d.set(v.x, v.y, v.z); }
  velAng(d = this._w) { const v = this.cuerpo.angvel(); return d.set(v.x, v.y, v.z); }

  _fuerzas(h) {
    if (this.sujeto) return;
    const v = this.cuerpo.linvel();
    this.vAntes.set(v.x, v.y, v.z);
    const s = Math.hypot(v.x, v.y, v.z);
    if (s < 0.05) return;
    const w = this.cuerpo.angvel();
    // arrastre cuadrático + Magnus (ω × v)
    const ix = -CD * s * v.x + MAGNUS * (w.y * v.z - w.z * v.y);
    const iy = -CD * s * v.y + MAGNUS * (w.z * v.x - w.x * v.z);
    const iz = -CD * s * v.z + MAGNUS * (w.x * v.y - w.y * v.x);
    this.cuerpo.applyImpulse({ x: ix * h, y: iy * h, z: iz * h }, true);
  }

  /** Pasa a sujeto (cinemático). */
  sujetar(info) {
    this.sujeto = info;
    this.cuerpo.setBodyType(this.R.RigidBodyType.KinematicPositionBased, true);
  }
  /** Mueve el balón sujeto (pose del próximo paso y malla al instante, sin retraso de interpolación). */
  llevar(pos, quat = null) {
    this.cuerpo.setNextKinematicTranslation(pos);
    if (quat) this.cuerpo.setNextKinematicRotation(quat);
    this.malla.position.copy(pos);
    if (quat) this.malla.quaternion.copy(quat);
  }
  /** Suelta con velocidad lineal y angular. */
  soltar(pos, vel, velAng = null) {
    this.sujeto = null;
    this.cuerpo.setBodyType(this.R.RigidBodyType.Dynamic, true);
    this.f.colocar(this.cuerpo, pos, this.malla.quaternion);
    this.cuerpo.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);
    if (velAng) this.cuerpo.setAngvel({ x: velAng.x, y: velAng.y, z: velAng.z }, true);
    this.vAntes.copy(vel);
  }
  /** Teletransporta el balón libre. */
  colocar(pos, vel = null) {
    if (this.sujeto) { this.sujeto = null; this.cuerpo.setBodyType(this.R.RigidBodyType.Dynamic, true); }
    this.f.colocar(this.cuerpo, pos, null);
    if (vel) this.cuerpo.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);
  }
  ponerVel(v) { this.cuerpo.setLinvel({ x: v.x, y: v.y, z: v.z }, true); }
  ponerVelAng(w) { this.cuerpo.setAngvel({ x: w.x, y: w.y, z: w.z }, true); }

  destruir() { this.malla.removeFromParent(); this.malla.geometry.dispose(); this.ctx.entorno.liberar(this.malla); }
}
