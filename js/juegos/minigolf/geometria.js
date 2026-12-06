// Utilidades de geometría: lotes (geometrías fusionadas por material: una llamada de dibujo por material)
// y tiras (superficies barridas a lo largo de secciones, con normales nítidas entre segmentos del perfil).
import * as THREE from 'three';

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _m3 = new THREE.Matrix3();

export class Lote {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = null; this.idx = []; this.n = 0; }
  get vacio() { return this.n === 0; }
  /** Añade una geometría (indexada o no) transformada por matriz. color opcional → atributo color. */
  agregar(geom, matriz = null, color = null) {
    const p = geom.attributes.position, nr = geom.attributes.normal, uv = geom.attributes.uv;
    if (matriz) _m3.getNormalMatrix(matriz);
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i); if (matriz) _v.applyMatrix4(matriz);
      this.pos.push(_v.x, _v.y, _v.z);
      if (nr) { _n.fromBufferAttribute(nr, i); if (matriz) _n.applyMatrix3(_m3).normalize(); this.nor.push(_n.x, _n.y, _n.z); } else this.nor.push(0, 1, 0);
      if (uv) this.uv.push(uv.getX(i), uv.getY(i)); else this.uv.push(0, 0);
      if (color) { (this.col ||= new Array(this.n * 3).fill(1)).push(color.r, color.g, color.b); } else if (this.col) this.col.push(1, 1, 1);
    }
    if (geom.index) for (let i = 0; i < geom.index.count; i++) this.idx.push(geom.index.getX(i) + this.n);
    else for (let i = 0; i < p.count; i++) this.idx.push(i + this.n);
    this.n += p.count;
    return this;
  }
  geometria() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
  /** Datos para un colisor de malla de Rapier. */
  triangulos() { return { vertices: new Float32Array(this.pos), indices: new Uint32Array(this.idx) }; }
}

/**
 * Tira barrida: secciones = [[Vector3 × P], …], us = coordenada a lo largo (m) por sección,
 * vs = coordenada transversal (m) por punto del perfil. Normal = (a lo largo) × (perfil).
 */
export function tira(secciones, us, vs, escalaUV = 1) {
  const S = secciones.length, P = secciones[0].length;
  const pos = new Float32Array(S * P * 3), uv = new Float32Array(S * P * 2), idx = [];
  for (let i = 0; i < S; i++) for (let j = 0; j < P; j++) {
    const q = secciones[i][j], o = i * P + j;
    pos[o * 3] = q.x; pos[o * 3 + 1] = q.y; pos[o * 3 + 2] = q.z;
    uv[o * 2] = us[i] * escalaUV; uv[o * 2 + 1] = vs[j] * escalaUV;
  }
  for (let i = 0; i < S - 1; i++) for (let j = 0; j < P - 1; j++) {
    const a = i * P + j, b = (i + 1) * P + j, cc = (i + 1) * P + j + 1, d = i * P + j + 1;
    idx.push(a, b, d, b, cc, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Perfil de banda (de dentro hacia fuera) desde un borde: puntos [ib, it, tb1, tb2, ot, ob]. */
export function perfilBanda(borde, N, fuera, hb, t, bisel, yAbajoIn = null, yAbajoOut = null) {
  const ib = borde.clone(); if (yAbajoIn !== null) ib.y = yAbajoIn;
  const it = borde.clone().addScaledVector(N, hb - bisel);
  const t1 = borde.clone().addScaledVector(N, hb).addScaledVector(fuera, bisel);
  const t2 = borde.clone().addScaledVector(N, hb).addScaledVector(fuera, t - bisel);
  const ot = borde.clone().addScaledVector(N, hb - bisel).addScaledVector(fuera, t);
  const ob = borde.clone().addScaledVector(fuera, t); if (yAbajoOut !== null) ob.y = Math.min(ob.y, yAbajoOut);
  return [ib, it, t1, t2, ot, ob];
}

/** Caja orientada por ejes (ex, ey, ez unitarios) como geometría lista para un lote. */
export function matrizEjes(centro, ex, ey, ez, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().makeBasis(ex.clone().multiplyScalar(sx), ey.clone().multiplyScalar(sy), ez.clone().multiplyScalar(sz)).setPosition(centro);
}

/** Ruido de una dimensión barato y determinista para variaciones. */
export function vaiven(x, semilla = 0) { return Math.sin(x * 12.9898 + semilla * 78.233) * 0.5 + Math.sin(x * 4.1 + semilla) * 0.5; }
