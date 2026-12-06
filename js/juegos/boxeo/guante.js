// Guante de boxeo procedural: cuerpo acolchado, pulgar cosido, puño con cierre de velcro y ribete.
// Ejes locales: origen en la palma (pose de agarre del mando), -Z hacia los nudillos, +Y arriba.
// pulgar = -1 para la mano derecha (el pulgar queda hacia dentro, a la izquierda), +1 para la izquierda.
import * as THREE from 'three';
import { suave, lienzo } from './util.js';

let normalCuero = null;
function texturaCuero() {
  if (normalCuero) return normalCuero;
  const n = 256, c = lienzo(n, n), x = c.getContext('2d'), alt = new Float32Array(n * n);
  for (let k = 0; k < 900; k++) {   // arrugas: segmentos suaves
    const px = Math.random() * n, py = Math.random() * n, a = Math.random() * Math.PI, l = 6 + Math.random() * 22;
    for (let s = 0; s < l; s++) {
      const qx = Math.floor(px + Math.cos(a) * s + n) % n, qy = Math.floor(py + Math.sin(a) * s + n) % n;
      alt[qy * n + qx] += 0.25;
    }
  }
  for (let i = 0; i < n * n; i++) alt[i] += Math.random() * 0.15;
  const img = x.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const l = alt[j * n + (i + n - 1) % n], r = alt[j * n + (i + 1) % n], u = alt[((j + n - 1) % n) * n + i], d = alt[((j + 1) % n) * n + i];
    const nx = (l - r) * 1.2, ny = (d - u) * 1.2, m = Math.hypot(nx, ny, 1), k = (j * n + i) * 4;
    img.data[k] = (nx / m * 0.5 + 0.5) * 255; img.data[k + 1] = (ny / m * 0.5 + 0.5) * 255; img.data[k + 2] = (1 / m * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  normalCuero = new THREE.CanvasTexture(c); normalCuero.wrapS = normalCuero.wrapT = THREE.RepeatWrapping; normalCuero.repeat.set(3, 3);
  normalCuero.userData.compartida = true;
  return normalCuero;
}

export function materialCuero(color) {
  return new THREE.MeshPhysicalMaterial({
    color, roughness: 0.4, clearcoat: 0.75, clearcoatRoughness: 0.3, normalMap: texturaCuero(), normalScale: new THREE.Vector2(0.35, 0.35),
    sheen: 0.2, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.6,
  });
}

let geoCache = null;
function geometrias() {
  if (geoCache) return geoCache;
  // cuerpo: esfera deformada (puño cerrado acolchado)
  const cuerpo = new THREE.SphereGeometry(1, 40, 30);
  const p = cuerpo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let x = v.x * 0.055, y = v.y * 0.058, z = v.z * 0.08;
    if (y < 0) y *= 0.78;                                       // palma más plana
    if (z < 0) z *= 1 - 0.12 * suave(0.6, 1, -v.z);             // cara de golpeo algo plana
    y += 0.010 * Math.max(0, v.y) * suave(0.2, -0.9, v.z);       // acolchado sobre los nudillos
    x *= 1 + 0.08 * suave(0.3, -0.8, v.z);                      // más ancho delante
    // costura central de los dedos (ligero surco)
    if (v.y > 0.2 && v.z < 0) y -= 0.0018 * Math.exp(-((v.x / 0.08) ** 2));
    p.setXYZ(i, x, y + 0.006, z - 0.048);
  }
  cuerpo.computeVertexNormals();
  const pulgar = new THREE.CapsuleGeometry(0.0185, 0.05, 6, 14);
  const puno = new THREE.CylinderGeometry(0.046, 0.05, 0.12, 32, 1, true).rotateX(Math.PI / 2).translate(0, -0.002, 0.065);
  puno.scale(0.95, 1, 1);
  const cierre = new THREE.CylinderGeometry(0.0525, 0.0535, 0.055, 32, 1, false).rotateX(Math.PI / 2).translate(0, -0.002, 0.07);
  cierre.scale(0.95, 1, 1);
  const ribete = new THREE.TorusGeometry(0.0505, 0.004, 8, 32).translate(0, -0.002, 0.125);
  ribete.scale(0.95, 1, 1);
  const interior = new THREE.CircleGeometry(0.048, 24).rotateY(0).translate(0, -0.002, 0.118);
  geoCache = { cuerpo, pulgar, puno, cierre, ribete, interior };
  Object.values(geoCache).forEach(g => { g.userData.compartida = true; });
  return geoCache;
}

/** Crea un guante. Devuelve { grupo, mat (cuero principal) }. */
export function crearGuante({ color = '#b3121b', pulgar = -1, colorCierre = null } = {}) {
  const g = geometrias();
  const mat = materialCuero(color);
  const matCierre = materialCuero(colorCierre || new THREE.Color(color).multiplyScalar(0.55).getStyle());
  const matRibete = new THREE.MeshStandardMaterial({ color: '#e9e6df', roughness: 0.6 });
  const matInterior = new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.9, side: THREE.DoubleSide });
  const grupo = new THREE.Group(); grupo.name = 'guante';
  const add = (geo, m, f) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; o.receiveShadow = true; f?.(o); grupo.add(o); return o; };
  add(g.cuerpo, mat);
  add(g.pulgar, mat, o => { o.position.set(pulgar * 0.045, 0.004, -0.045); o.rotation.set(Math.PI / 2 - 0.25, 0, pulgar * -0.18); });
  add(g.puno, mat);
  add(g.cierre, matCierre);
  add(g.ribete, matRibete);
  add(g.interior, matInterior);
  return { grupo, mat, matCierre };
}
