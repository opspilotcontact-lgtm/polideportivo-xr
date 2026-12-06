// Utilidades del boxeo: matemáticas pequeñas, muelles, geometrías paramétricas e IK de dos huesos.
import * as THREE from 'three';

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const suave = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const gauss = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));
export const azar = (a = 0, b = 1) => a + Math.random() * (b - a);
export const elegir = lista => lista[Math.floor(Math.random() * lista.length)];

/** Muelle crítico escalar: acerca x a obj con frecuencia w (rad/s). Estado {x, v}. */
export function muelle(e, obj, w, dt, amort = 1) {
  const k = w * w, c = 2 * amort * w;
  // integración semi-implícita en subpasos para estabilidad con w alto
  const n = Math.max(1, Math.ceil(dt * w / 0.5)), h = dt / n;
  for (let i = 0; i < n; i++) { e.v += (k * (obj - e.x) - c * e.v) * h; e.x += e.v * h; }
  return e.x;
}
/** Muelle vectorial (Vector3) con estado {x: Vector3, v: Vector3}. */
export function muelle3(e, obj, w, dt, amort = 1) {
  const k = w * w, c = 2 * amort * w;
  const n = Math.max(1, Math.ceil(dt * w / 0.5)), h = dt / n;
  for (let i = 0; i < n; i++) {
    e.v.x += (k * (obj.x - e.x.x) - c * e.v.x) * h; e.v.y += (k * (obj.y - e.x.y) - c * e.v.y) * h; e.v.z += (k * (obj.z - e.x.z) - c * e.v.z) * h;
    e.x.addScaledVector(e.v, h);
  }
  return e.x;
}
export const estado3 = (v = new THREE.Vector3()) => ({ x: v.clone(), v: new THREE.Vector3() });

/**
 * Tubo paramétrico a lo largo de +Y (de 0 a L): radio(t, ang) da el radio en cada punto
 * (ang = 0 apunta a +Z, «delante» del miembro). Los extremos se cierran con radio → 0.
 */
export function tubo(L, radio, { seg = 20, anillos = 24, cerrar = true } = {}) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= anillos; j++) {
    const t = j / anillos;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      let r = radio(t, a);
      if (cerrar) { const c = Math.min(1, Math.sin(Math.min(1, t / 0.06) * Math.PI / 2), Math.sin(Math.min(1, (1 - t) / 0.06) * Math.PI / 2)); r *= c; }
      pos.push(Math.sin(a) * r, t * L, Math.cos(a) * r);
      uv.push(i / seg, t);
    }
  }
  for (let j = 0; j < anillos; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + seg + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Caja redondeada (ancho, alto, fondo, radio). */
export function cajaRedonda(w, h, d, r, seg = 6) {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const p = g.attributes.position, v = new THREE.Vector3(), c = new THREE.Vector3();
  const ix = w / 2 - r, iy = h / 2 - r, iz = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    c.set(clamp(v.x, -ix, ix), clamp(v.y, -iy, iy), clamp(v.z, -iz, iz));
    v.sub(c); if (v.lengthSq() > 1e-12) v.setLength(r);
    p.setXYZ(i, c.x + v.x, c.y + v.y, c.z + v.z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * IK de dos huesos: hombro S, objetivo T, longitudes L1, L2, dirección de polo (hacia donde apunta el codo).
 * Escribe el codo en E y el extremo alcanzable en F. Devuelve la distancia que faltó (0 si alcanza).
 */
const _d = new THREE.Vector3(), _b = new THREE.Vector3();
export function ik2(S, T, L1, L2, polo, E, F) {
  _d.subVectors(T, S);
  let dist = _d.length();
  const falta = Math.max(0, dist - (L1 + L2) * 0.999);
  dist = clamp(dist, Math.abs(L1 - L2) + 1e-3, (L1 + L2) * 0.999);
  _d.normalize();
  const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _b.copy(polo).addScaledVector(_d, -polo.dot(_d));
  if (_b.lengthSq() < 1e-8) _b.set(0, -1, 0).addScaledVector(_d, -_d.y);
  _b.normalize();
  E.copy(S).addScaledVector(_d, a).addScaledVector(_b, h);
  F.copy(S).addScaledVector(_d, dist);
  return falta;
}

/** Orienta un objeto (cuyo eje local +Y es el del hueso) de A a B, con +Z hacia `frente` (proyectado). */
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
export function orientarHueso(obj, A, B, frente) {
  _y.subVectors(B, A).normalize();
  _z.copy(frente).addScaledVector(_y, -frente.dot(_y));
  if (_z.lengthSq() < 1e-8) _z.set(0, 0, 1).addScaledVector(_y, -_y.z);
  _z.normalize(); _x.crossVectors(_y, _z);
  _m.makeBasis(_x, _y, _z);
  obj.position.copy(A); obj.quaternion.setFromRotationMatrix(_m);
}

/** Distancia² de un punto P al segmento AB. */
const _ab = new THREE.Vector3(), _ap = new THREE.Vector3();
export function dist2PuntoSegmento(P, A, B, cierre = null) {
  _ab.subVectors(B, A); _ap.subVectors(P, A);
  const t = clamp(_ap.dot(_ab) / Math.max(1e-9, _ab.lengthSq()), 0, 1);
  const cx = A.x + _ab.x * t, cy = A.y + _ab.y * t, cz = A.z + _ab.z * t;
  if (cierre) cierre.set(cx, cy, cz);
  return (P.x - cx) ** 2 + (P.y - cy) ** 2 + (P.z - cz) ** 2;
}

/** Lienzo 2D suelto. */
export function lienzo(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
