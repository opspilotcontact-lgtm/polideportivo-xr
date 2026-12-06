// Física de un hoyo con Rapier: colisores de malla (calle, bandas, fondo del agua) con aristas internas
// corregidas, cajas/cilindros de obstáculos, cuerpos cinemáticos (molino, péndulo, compuertas) y la bola:
// CCD, resistencia a la rodadura del césped (deceleración constante μ·g), frenado fuerte en arena,
// detección de golpes contra bandas (para sonido y háptica), de hoyo, agua y fuera de límites.
// Lo usan el juego y el comprobador (que simula golpes sin gráficos).
import * as THREE from 'three';
import { R_BOLA } from './construir.js';

export const MU_CESPED = 0.065, MU_ARENA = 0.6, MASA_BOLA = 0.046;
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _n = new THREE.Vector3(), _m = new THREE.Matrix4();

export class MundoHoyo {
  constructor(R, mundo) {
    this.R = R; this.mundo = mundo;
    this.colisores = []; this.cuerpos = []; this.cinematicos = [];
    this.zonas = []; this.datos = null;
  }
  montar(d) {
    this.desmontar();
    const R = this.R, W = this.mundo;
    this.datos = d;
    const flags = R.TriMeshFlags ? (R.TriMeshFlags.FIX_INTERNAL_EDGES | R.TriMeshFlags.MERGE_DUPLICATE_VERTICES) : undefined;
    const malla = (tri, friccion, rebote, tipo) => {
      if (!tri || !tri.indices.length) return;
      let desc;
      try { desc = flags !== undefined ? R.ColliderDesc.trimesh(tri.vertices, tri.indices, flags) : R.ColliderDesc.trimesh(tri.vertices, tri.indices); }
      catch { desc = R.ColliderDesc.trimesh(tri.vertices, tri.indices); }
      desc.setFriction(friccion).setRestitution(rebote);
      const c = W.createCollider(desc); c.__tipo = tipo; this.colisores.push(c);
    };
    malla(d.fisica.suelo, 0.9, 0.12, 'suelo');
    malla(d.fisica.bandas, 0.12, 0.74, 'banda');
    malla(d.fisica.agua, 1, 0, 'agua');
    for (const cj of d.cajas) {
      cj.m.decompose(_p, _q, _s);
      const c = W.createCollider(R.ColliderDesc.cuboid(...cj.medio).setTranslation(_p.x, _p.y, _p.z).setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }).setRestitution(cj.rebote).setFriction(0.2));
      c.__tipo = 'banda'; this.colisores.push(c);
    }
    for (const ci of d.cilindros) {
      ci.m.decompose(_p, _q, _s);
      const c = W.createCollider(R.ColliderDesc.cylinder(ci.medioAlto, ci.radio).setTranslation(_p.x, _p.y, _p.z).setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }).setRestitution(ci.rebote).setFriction(0.15));
      c.__tipo = 'banda'; this.colisores.push(c);
    }
    for (const mv of d.moviles) {
      mv.pose(0, _p, _q);
      const b = W.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(_p.x, _p.y, _p.z).setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }));
      for (const co of mv.colisores) {
        const desc = co.tipo === 'bola' ? R.ColliderDesc.ball(co.radio) : R.ColliderDesc.cuboid(...co.medio);
        desc.setTranslation(...co.pos).setRotation({ x: co.q[0], y: co.q[1], z: co.q[2], w: co.q[3] }).setRestitution(0.6).setFriction(0.2);
        const c = W.createCollider(desc, b); c.__tipo = 'movil';
      }
      this.cuerpos.push(b); this.cinematicos.push({ b, mv });
    }
    this.zonas = d.zonas.map(z => z.tipo === 'arena' ? { ...z, inv: z.m.clone().invert() } : z);
  }
  desmontar() {
    for (const c of this.colisores) try { this.mundo.removeCollider(c, false); } catch { /* ya */ }
    for (const b of this.cuerpos) try { this.mundo.removeRigidBody(b); } catch { /* ya */ }
    this.colisores = []; this.cuerpos = []; this.cinematicos = []; this.zonas = [];
  }
  /** Mueve los cinemáticos a su pose en el instante t (antes del paso). */
  cinematicosA(t) {
    for (const { b, mv } of this.cinematicos) {
      mv.pose(t, _p, _q);
      b.setNextKinematicTranslation({ x: _p.x, y: _p.y, z: _p.z });
      b.setNextKinematicRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
    }
  }
  /** ¿En qué zona está un punto? 'arena' | 'agua' | null */
  zonaEn(p) {
    for (const z of this.zonas) {
      if (z.tipo === 'arena') {
        _z.copy(p).applyMatrix4(z.inv);
        if (Math.abs(_z.y) < 0.05 && (_z.x / z.ry) ** 2 + (_z.z / z.rx) ** 2 <= 1) return 'arena';
      } else if (z.tipo === 'agua') {
        _z.copy(p).sub(z.centro);
        if (Math.abs(_z.dot(z.T)) < z.medioLargo && Math.abs(_z.dot(z.L)) < z.medioAncho && p.y < z.yLimite) return 'agua';
      }
    }
    return null;
  }
}

/** Bola de golf con CCD y la lógica de rodadura. */
export class Bola {
  constructor(R, mundo, pos) {
    this.R = R; this.mundo = mundo;
    this.cuerpo = mundo.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setCcdEnabled(true).setLinearDamping(0.04).setAngularDamping(0.25).setCanSleep(false));
    const vol = 4 / 3 * Math.PI * R_BOLA ** 3;
    const desc = R.ColliderDesc.ball(R_BOLA).setDensity(MASA_BOLA / vol).setFriction(0.55).setRestitution(0.05);
    if (R.CoefficientCombineRule) desc.setRestitutionCombineRule(R.CoefficientCombineRule.Max);
    this.colisor = mundo.createCollider(desc, this.cuerpo);
    this.rayo = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.enSuelo = false; this.normal = new THREE.Vector3(0, 1, 0); this.zona = null;
    this.vAntes = new THREE.Vector3(); this.impacto = null;   // {fuerza, tipo, vertical}
    this.quieta = 0;
  }
  get pos() { const t = this.cuerpo.translation(); return _p.set(t.x, t.y, t.z); }
  posicion(out = new THREE.Vector3()) { const t = this.cuerpo.translation(); return out.set(t.x, t.y, t.z); }
  velocidad(out = new THREE.Vector3()) { const v = this.cuerpo.linvel(); return out.set(v.x, v.y, v.z); }
  colocar(p) {
    this.cuerpo.setTranslation({ x: p.x, y: p.y, z: p.z }, true);
    this.cuerpo.setLinvel({ x: 0, y: 0, z: 0 }, true); this.cuerpo.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.vAntes.set(0, 0, 0); this.quieta = 0;
  }
  golpear(v) {
    this.cuerpo.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
    // empieza ya rodando (sin derrape inicial): ω = n × v / r
    const w = new THREE.Vector3().crossVectors(this.normal, v).divideScalar(R_BOLA);
    this.cuerpo.setAngvel({ x: w.x, y: w.y, z: w.z }, true);
    this.vAntes.copy(v); this.quieta = 0;
  }
  /** Antes de cada paso fijo: contacto con el suelo, rodadura, zonas e impactos del paso anterior. */
  paso(h, mh) {
    const t = this.cuerpo.translation(), lv = this.cuerpo.linvel();
    _v.set(lv.x, lv.y, lv.z);
    // impactos: cambio de velocidad no explicado por la gravedad
    const dvx = _v.x - this.vAntes.x, dvy = _v.y - this.vAntes.y + 9.81 * h, dvz = _v.z - this.vAntes.z;
    const lat = Math.hypot(dvx, dvz);
    if (lat > 0.12 || dvy > 0.35) this.impacto = { fuerza: Math.max(lat, dvy * 0.6), vertical: dvy > lat };
    // suelo
    this.rayo.origin = { x: t.x, y: t.y, z: t.z };
    const hit = this.mundo.castRayAndGetNormal(this.rayo, R_BOLA + 0.01, true, undefined, undefined, this.colisor, this.cuerpo);
    this.enSuelo = !!hit;
    if (hit) {
      this.normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
      this.zona = mh ? mh.zonaEn(_p.set(t.x, t.y, t.z)) : null;
      const mu = this.zona === 'arena' ? MU_ARENA : MU_CESPED;
      const vn = _v.dot(this.normal);
      const vt = _n.copy(_v).addScaledVector(this.normal, -vn);
      const sp = vt.length();
      let dec = mu * 9.81 * h * this.normal.y;
      if (this.zona === 'arena') dec += sp * 2.2 * h;
      const av = this.cuerpo.angvel();
      if (sp <= dec) {
        this.cuerpo.setLinvel({ x: this.normal.x * vn, y: this.normal.y * vn, z: this.normal.z * vn }, false);
        this.cuerpo.setAngvel({ x: 0, y: 0, z: 0 }, false);
        _v.copy(this.normal).multiplyScalar(vn);
      } else {
        const k = (sp - dec) / sp;
        vt.multiplyScalar(k).addScaledVector(this.normal, vn);
        this.cuerpo.setLinvel({ x: vt.x, y: vt.y, z: vt.z }, false);
        this.cuerpo.setAngvel({ x: av.x * k, y: av.y * k, z: av.z * k }, false);
        _v.copy(vt);
      }
    } else { this.zona = mh ? mh.zonaEn(_p.set(t.x, t.y, t.z)) : null; }
    this.vAntes.copy(_v);
    const rapidez = _v.length();
    if (rapidez < 0.025 && this.enSuelo) this.quieta += h; else this.quieta = 0;
  }
  destruir() { try { this.mundo.removeRigidBody(this.cuerpo); } catch { /* ya */ } }
}

/** Monta un mundo Rapier independiente con un hoyo (para el comprobador). */
export function mundoAparte(R, datos) {
  const mundo = new R.World({ x: 0, y: -9.81, z: 0 });
  mundo.timestep = 1 / 120;
  const mh = new MundoHoyo(R, mundo); mh.montar(datos);
  const bola = new Bola(R, mundo, datos.salida);
  return { mundo, mh, bola, liberar() { try { mundo.free(); } catch { /* ya */ } } };
}
void _m;
const _z = new THREE.Vector3();   // temporal propio de zonaEn (no pisar _v, que usa Bola.paso)
