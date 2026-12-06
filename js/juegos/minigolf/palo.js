// Putter en la mano. Cuelga del grupo de agarre (ctx.agarre('putter')), que ya inclina el palo respecto al
// mando. Dentro: grupo → pivote (inclinación extra cuando la cabeza toca el suelo, con centro en el puño)
// → mango, vara y cabeza. El mango sale del puño hacia −Z del grupo, la cabeza es un mazo de dos caras con
// normal = ±X y eje talón-punta = Y; su «arriba» (el cuello) es +Z. La cabeza se puede girar sobre su
// normal (cabeza.rotation.x) para que la suela quede plana contra el suelo.
import * as THREE from 'three';
import { R_BOLA } from './construir.js';

export const CABEZA = { medioGrosor: 0.017, medioLargo: 0.056, medioAlto: 0.013 };
/** Zona de toque (algo más permisiva que la caja real + radio de la bola). */
export const ZONA = {
  n: CABEZA.medioGrosor + R_BOLA + 0.003,          // a lo largo de la normal de la cara
  a: CABEZA.medioLargo + R_BOLA * 0.9,             // talón-punta
  u: CABEZA.medioAlto + R_BOLA * 1.25,             // alto
};
export const V_MIN_GOLPE = 0.25;                   // m/s en la normal: por debajo solo «acompaña» (no golpea)

export class Palo {
  constructor(color = '#c62828') {
    this.grupo = new THREE.Group(); this.grupo.name = 'putter';
    this.pivote = new THREE.Group(); this.grupo.add(this.pivote);
    this.largo = 0.88; this.largoVisto = 0.88;
    const goma = new THREE.MeshStandardMaterial({ color: '#1c1c1e', roughness: 0.85 });
    const metal = new THREE.MeshStandardMaterial({ color: '#d9dde2', roughness: 0.18, metalness: 1 });
    this.matCabeza = new THREE.MeshPhysicalMaterial({ color: '#2b2f36', roughness: 0.35, metalness: 0.8, clearcoat: 0.5, transparent: true });
    this.matCara = new THREE.MeshStandardMaterial({ color, roughness: 0.6, transparent: true });
    const mango = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.011, 0.27, 16).rotateX(Math.PI / 2), goma);
    mango.position.z = -0.08; this.pivote.add(mango);
    const tapon = new THREE.Mesh(new THREE.SphereGeometry(0.0135, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), goma);
    tapon.position.z = 0.055; this.pivote.add(tapon);
    this.vara = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0042, 1, 12).rotateX(Math.PI / 2), metal);
    this.pivote.add(this.vara);
    // cabeza
    this.cabeza = new THREE.Group();
    const cuerpo = new THREE.Mesh(caja(CABEZA.medioGrosor * 2 * 0.86, CABEZA.medioLargo * 2, CABEZA.medioAlto * 2, 0.006), this.matCabeza);
    this.cabeza.add(cuerpo);
    for (const sg of [-1, 1]) {
      const cara = new THREE.Mesh(caja(0.004, CABEZA.medioLargo * 1.7, CABEZA.medioAlto * 1.5, 0.0015), this.matCara);
      cara.position.x = sg * CABEZA.medioGrosor * 0.88; this.cabeza.add(cara);
    }
    const linea = new THREE.Mesh(new THREE.BoxGeometry(0.0015, 0.002, CABEZA.medioAlto * 0.2), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    linea.position.set(0, 0, CABEZA.medioAlto + 0.0001); this.cabeza.add(linea);
    const cuello = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.03, 10).rotateX(Math.PI / 2), metal);
    cuello.position.z = CABEZA.medioAlto + 0.012; this.cabeza.add(cuello);
    this.pivote.add(this.cabeza);
    this.grupo.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.ajustar(this.largo);
    this.listo = true;
  }
  /** Largo nominal (puño → centro de la cabeza). */
  ajustar(largo) { this.largo = largo; this.verLargo(largo); }
  /** Largo visible (se acorta si la cabeza se hunde más de lo que permite inclinar el palo). */
  verLargo(largo) {
    if (this._iniciado && Math.abs(largo - this.largoVisto) < 1e-5) return;
    this._iniciado = true;
    this.largoVisto = largo;
    const z0 = -0.2, z1 = -largo + CABEZA.medioAlto + 0.02;
    this.vara.scale.set(1, 1, Math.max(0.05, z0 - z1)); this.vara.position.z = (z0 + z1) / 2;
    this.cabeza.position.set(0, 0, -largo);
  }
  color(c) { this.matCara.color.set(c); }
  /** Semitransparente mientras no se puede golpear. */
  activo(si) {
    if (si === this.listo) return;
    this.listo = si;
    this.matCabeza.opacity = this.matCara.opacity = si ? 1 : 0.35;
    this.matCabeza.depthWrite = this.matCara.depthWrite = si;
  }
  liberar() { this.grupo.removeFromParent(); this.grupo.traverse(o => { o.geometry?.dispose(); if (o.material) o.material.dispose(); }); }
}

const _n = new THREE.Vector3(), _a = new THREE.Vector3(), _u = new THREE.Vector3(), _h = new THREE.Vector3(), _q = new THREE.Quaternion(), _d = new THREE.Vector3();

/**
 * Barrido cabeza-bola con subpasos (coordenadas del recorrido). La cabeza va de (H0, Q0) a (H1, Q1): centro y
 * orientación (X = normal de la cara, Y = talón-punta, Z = arriba). B: centro de la bola (quieta). v: velocidad
 * del punto de impacto (suavizada). mem: { lado } recuerda por qué cara estaba la bola mientras no la tocaba,
 * para no cambiar de cara si la cabeza la atraviesa despacio y para golpear aunque el fotograma empiece solapado.
 * Devuelve { golpe: { dir, vn, f, punto, solapado } } (solapado: ya estaba en contacto al empezar el fotograma) si sale la bola, { lento: { dir, pen } } si la toca sin fuerza, o null.
 */
export function barrido(H0, Q0, H1, Q1, B, v, mem, vMin = V_MIN_GOLPE) {
  const dist = H0.distanceTo(H1);
  const N = Math.max(1, Math.min(64, Math.ceil(dist / 0.004)));
  let lento = null, fuera = false;
  const yaDentro = !!mem.dentro;
  for (let i = 1; i <= N; i++) {
    const f = i / N;
    _h.lerpVectors(H0, H1, f);
    _q.slerpQuaternions(Q0, Q1, f);
    _n.set(1, 0, 0).applyQuaternion(_q); _a.set(0, 1, 0).applyQuaternion(_q); _u.set(0, 0, 1).applyQuaternion(_q);
    _d.subVectors(B, _h);
    const dn = _n.dot(_d), da = _a.dot(_d), du = _u.dot(_d);
    const dentro = Math.abs(dn) < ZONA.n && Math.abs(da) < ZONA.a && Math.abs(du) < ZONA.u;
    mem.dentro = dentro;
    if (!dentro) { fuera = true; if (Math.abs(dn) > 1e-4) mem.lado = Math.sign(dn); continue; }
    let lado = mem.lado || 0;
    if (!lado) lado = Math.sign(v.dot(_n));          // empieza ya solapada: la cara que va delante
    if (!lado) continue;
    const dir = _n.clone().multiplyScalar(lado);
    const vn = v.dot(dir);
    if (vn >= vMin) return { golpe: { dir, vn, f, punto: _h.clone(), solapado: yaDentro && !fuera } };
    mem.lado = lado;
    const pen = CABEZA.medioGrosor + R_BOLA - lado * dn;   // cuánto ha entrado por esa cara
    lento = { dir, pen: Math.max(0, Math.min(pen, ZONA.n * 2)) };
  }
  return lento ? { lento } : null;
}

function caja(x, y, z, r) {
  const s = new THREE.Shape(), hx = x / 2, hy = y / 2;
  s.moveTo(-hx + r, -hy); s.lineTo(hx - r, -hy); s.quadraticCurveTo(hx, -hy, hx, -hy + r); s.lineTo(hx, hy - r); s.quadraticCurveTo(hx, hy, hx - r, hy);
  s.lineTo(-hx + r, hy); s.quadraticCurveTo(-hx, hy, -hx, hy - r); s.lineTo(-hx, -hy + r); s.quadraticCurveTo(-hx, -hy, -hx + r, -hy);
  const g = new THREE.ExtrudeGeometry(s, { depth: z, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -z / 2);
  return g;
}
