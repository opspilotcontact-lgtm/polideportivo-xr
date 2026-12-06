// Putter en la mano: el mango sale del puño hacia −Z (convención del gripSpace), la cabeza es un mazo de
// dos caras con normal = ±X del mando y eje talón-punta = Y. El golpe se detecta con un barrido continuo
// entre la pose de la cabeza del fotograma anterior y la actual (a 4 m/s la cabeza avanza 5 cm por
// fotograma: sin barrido atravesaría la bola).
import * as THREE from 'three';
import { R_BOLA } from './construir.js';

export const CABEZA = { medioGrosor: 0.017, medioLargo: 0.056, medioAlto: 0.013 };

export class Palo {
  constructor(color = '#c62828') {
    this.grupo = new THREE.Group(); this.grupo.name = 'putter';
    this.largo = 0.88;
    const goma = new THREE.MeshStandardMaterial({ color: '#1c1c1e', roughness: 0.85 });
    const metal = new THREE.MeshStandardMaterial({ color: '#d9dde2', roughness: 0.18, metalness: 1 });
    this.matCabeza = new THREE.MeshPhysicalMaterial({ color: '#2b2f36', roughness: 0.35, metalness: 0.8, clearcoat: 0.5, transparent: true });
    this.matCara = new THREE.MeshStandardMaterial({ color, roughness: 0.6, transparent: true });
    const mango = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.011, 0.27, 16).rotateX(Math.PI / 2), goma);
    mango.position.z = -0.08; this.grupo.add(mango);
    const tapon = new THREE.Mesh(new THREE.SphereGeometry(0.0135, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), goma);
    tapon.position.z = 0.055; this.grupo.add(tapon);
    this.vara = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0042, 1, 12).rotateX(Math.PI / 2), metal);
    this.grupo.add(this.vara);
    // cabeza
    this.cabeza = new THREE.Group();
    const cuerpo = new THREE.Mesh(caja(CABEZA.medioGrosor * 2 * 0.86, CABEZA.medioLargo * 2, CABEZA.medioAlto * 2, 0.006), this.matCabeza);
    this.cabeza.add(cuerpo);
    for (const sg of [-1, 1]) {
      const cara = new THREE.Mesh(caja(0.004, CABEZA.medioLargo * 1.7, CABEZA.medioAlto * 1.5, 0.0015), this.matCara);
      cara.position.x = sg * CABEZA.medioGrosor * 0.88; this.cabeza.add(cara);
    }
    const linea = new THREE.Mesh(new THREE.BoxGeometry(0.0015, 0.002, CABEZA.medioAlto * 0.2), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    linea.position.set(0, 0, -CABEZA.medioAlto - 0.0001); linea.rotation.z = 0; this.cabeza.add(linea);
    const cuello = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.03, 10).rotateX(Math.PI / 2), metal);
    cuello.position.z = CABEZA.medioAlto + 0.012; this.cabeza.add(cuello);
    this.grupo.add(this.cabeza);
    this.grupo.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.ajustar(this.largo);
    this.listo = true;
  }
  ajustar(largo) {
    this.largo = largo;
    const z0 = -0.2, z1 = -largo + CABEZA.medioAlto + 0.02;
    this.vara.scale.set(1, 1, Math.max(0.05, z0 - z1)); this.vara.position.z = (z0 + z1) / 2;
    this.cabeza.position.z = -largo;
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

function caja(x, y, z, r) {
  const s = new THREE.Shape(), hx = x / 2, hy = y / 2;
  s.moveTo(-hx + r, -hy); s.lineTo(hx - r, -hy); s.quadraticCurveTo(hx, -hy, hx, -hy + r); s.lineTo(hx, hy - r); s.quadraticCurveTo(hx, hy, hx - r, hy);
  s.lineTo(-hx + r, hy); s.quadraticCurveTo(-hx, hy, -hx, hy - r); s.lineTo(-hx, -hy + r); s.quadraticCurveTo(-hx, -hy, -hx + r, -hy);
  const g = new THREE.ExtrudeGeometry(s, { depth: z, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -z / 2);
  return g;
}

/**
 * Barrido cabeza-bola en coordenadas del recorrido. H0/H1: centro de la cabeza antes/ahora; n, a, s:
 * normal de la cara, eje talón-punta y eje del mango (unitarios, pose actual). B: centro de la bola.
 * Devuelve { f, dir } con la fracción del contacto y la dirección de empuje, o null.
 */
export function barrido(H0, H1, n, a, s, B) {
  const lim = CABEZA.medioGrosor + R_BOLA;
  const d0 = n.x * (B.x - H0.x) + n.y * (B.y - H0.y) + n.z * (B.z - H0.z);
  const d1 = n.x * (B.x - H1.x) + n.y * (B.y - H1.y) + n.z * (B.z - H1.z);
  if (Math.abs(d0) < lim) return null;                       // ya estaba encima: no cuenta
  if (Math.sign(d0) === Math.sign(d1) && Math.abs(d1) >= lim) return null;
  const objetivo = Math.sign(d0) * lim;
  const f = Math.max(0, Math.min(1, (d0 - objetivo) / (d0 - d1)));
  const hx = H0.x + (H1.x - H0.x) * f, hy = H0.y + (H1.y - H0.y) * f, hz = H0.z + (H1.z - H0.z) * f;
  const rx = B.x - hx, ry = B.y - hy, rz = B.z - hz;
  if (Math.abs(a.x * rx + a.y * ry + a.z * rz) > CABEZA.medioLargo + R_BOLA * 0.6) return null;
  if (Math.abs(s.x * rx + s.y * ry + s.z * rz) > CABEZA.medioAlto + R_BOLA * 1.1) return null;
  return { f, dir: n.clone().multiplyScalar(Math.sign(d0)), punto: new THREE.Vector3(hx, hy, hz) };
}
