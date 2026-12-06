// Red de la canasta: malla de rombos simulada con Verlet (nudos con masa, cuerdas como restricciones de
// distancia). El balón empuja los nudos y la red le devuelve el impulso: frena el balón al pasar y se
// queda balanceándose. Se pinta con un InstancedMesh de cilindros (un tramo de cuerda por instancia).
import * as THREE from 'three';

const ARRIBA = new THREE.Vector3(0, 1, 0);

export class Red {
  /**
   * centro: centro del aro (mundo); quat: orientación del campo; tipo: 'cuerda' | 'cadena'.
   */
  constructor({ centro, quat, tipo = 'cuerda', n = 12, filas = 6, largo = 0.42, rArriba = 0.222, rAbajo = 0.15 }) {
    this.tipo = tipo; this.n = n; this.filas = filas;
    const cadena = tipo === 'cadena';
    this.masa = cadena ? 0.012 : 0.0025;            // kg por nudo
    this.amort = cadena ? 0.985 : 0.965;            // la cuerda se para antes
    this.largo = cadena ? largo * 0.95 : largo;
    this.nodos = [];                                 // {p, q (anterior), fijo, ancla}
    this.aristas = [];                               // [i, j, reposo, rigidez, visible]
    const idx = (f, k) => f * n + ((k % n) + n) % n;
    for (let f = 0; f <= filas; f++) {
      const t = f / filas;
      const r = rArriba + (rAbajo - rArriba) * Math.pow(t, 0.75);
      const y = -0.012 - this.largo * t;
      for (let k = 0; k < n; k++) {
        const a = (k + 0.5 * (f % 2)) * 2 * Math.PI / n;
        const local = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).applyQuaternion(quat).add(centro);
        this.nodos.push({ p: local.clone(), q: local.clone(), fijo: f === 0, ancla: local.clone() });
      }
    }
    for (let f = 0; f < filas; f++) for (let k = 0; k < n; k++) {
      const a = idx(f, k);
      const vecinos = f % 2 === 0 ? [idx(f + 1, k - 1), idx(f + 1, k)] : [idx(f + 1, k), idx(f + 1, k + 1)];
      for (const b of vecinos) this.aristas.push([a, b, this.nodos[a].p.distanceTo(this.nodos[b].p), 1, true]);
    }
    // anillos horizontales flojos (no se pintan): mantienen la forma de cono
    for (let f = 1; f <= filas; f++) for (let k = 0; k < n; k++) {
      const a = idx(f, k), b = idx(f, k + 1);
      this.aristas.push([a, b, this.nodos[a].p.distanceTo(this.nodos[b].p), 0.18, false]);
    }
    // malla
    const visibles = this.aristas.filter(e => e[4]);
    this.visibles = visibles;
    const radio = cadena ? 0.0035 : 0.0028;
    const geo = new THREE.CylinderGeometry(radio, radio, 1, cadena ? 6 : 5, 1, true).translate(0, 0.5, 0);
    const mat = cadena
      ? new THREE.MeshStandardMaterial({ color: '#b9bec4', metalness: 1, roughness: 0.32 })
      : new THREE.MeshStandardMaterial({ color: '#f3f1ea', roughness: 0.92, metalness: 0 });
    this.malla = new THREE.InstancedMesh(geo, mat, visibles.length);
    this.malla.castShadow = true; this.malla.frustumCulled = false; this.malla.name = 'red';
    // nudos (pequeñas bolitas en los cruces): dan cuerpo a la red
    this.nudos = new THREE.InstancedMesh(new THREE.SphereGeometry(radio * 1.7, 6, 4), mat, this.nodos.length);
    this.nudos.frustumCulled = false;
    this.g = new THREE.Vector3(0, -9.81, 0);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this.energia = 0;   // cuánto se ha movido (para el sonido)
    this.pintar();
  }

  /**
   * Un subpaso de la red. bola: { p: Vector3, v: Vector3, r } (se modifica v con el impulso de la red).
   * Devuelve la suma de empujes (m) de este paso.
   */
  paso(h, bola, masaBola = 0.6) {
    const h2 = h * h, nodos = this.nodos;
    for (const nd of nodos) {
      if (nd.fijo) { nd.p.copy(nd.ancla); nd.q.copy(nd.ancla); continue; }
      const vx = (nd.p.x - nd.q.x) * this.amort, vy = (nd.p.y - nd.q.y) * this.amort, vz = (nd.p.z - nd.q.z) * this.amort;
      nd.q.copy(nd.p);
      nd.p.x += vx; nd.p.y += vy + this.g.y * h2; nd.p.z += vz;
    }
    let empuje = 0;
    const imp = this._v.set(0, 0, 0);
    for (let it = 0; it < 6; it++) {
      for (const [a, b, L, k] of this.aristas) {
        const A = nodos[a], B = nodos[b];
        const dx = B.p.x - A.p.x, dy = B.p.y - A.p.y, dz = B.p.z - A.p.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        // las cuerdas solo tiran (no empujan): permite que la red se arrugue
        if (d < L && k >= 1) continue;
        const c = (d - L) / d * 0.5 * k;
        const wa = A.fijo ? 0 : 1, wb = B.fijo ? 0 : 1, sw = wa + wb || 1;
        A.p.x += dx * c * 2 * wa / sw; A.p.y += dy * c * 2 * wa / sw; A.p.z += dz * c * 2 * wa / sw;
        B.p.x -= dx * c * 2 * wb / sw; B.p.y -= dy * c * 2 * wb / sw; B.p.z -= dz * c * 2 * wb / sw;
      }
      if (bola) {
        const R = bola.r + 0.004;
        for (const nd of nodos) {
          if (nd.fijo) continue;
          const dx = nd.p.x - bola.p.x, dy = nd.p.y - bola.p.y, dz = nd.p.z - bola.p.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= R * R) continue;
          const d = Math.sqrt(d2) || 1e-6, pen = R - d;
          nd.p.x += dx / d * pen; nd.p.y += dy / d * pen; nd.p.z += dz / d * pen;
          imp.x += dx / d * pen; imp.y += dy / d * pen; imp.z += dz / d * pen;
          empuje += pen;
        }
      }
    }
    if (bola && empuje > 0) {
      // conservación del momento: lo que ganan los nudos lo pierde el balón (limitado para no frenarlo en seco)
      const dv = imp.multiplyScalar(this.masa / (masaBola * h) * 0.9);
      const lim = 0.35;
      if (dv.length() > lim) dv.setLength(lim);
      bola.v.sub(dv);
    }
    this.energia = this.energia * 0.98 + empuje;
    return empuje;
  }

  /** Mueve los anclajes (si se recoloca la canasta) */
  pintar() {
    const m = this._m, q = this._q, s = this._s;
    this.visibles.forEach(([a, b], i) => {
      const A = this.nodos[a].p, B = this.nodos[b].p;
      const d = this._v.subVectors(B, A); const L = d.length() || 1e-4;
      q.setFromUnitVectors(ARRIBA, d.divideScalar(L));
      m.compose(A, q, s.set(1, L, 1));
      this.malla.setMatrixAt(i, m);
    });
    this.malla.instanceMatrix.needsUpdate = true;
    q.identity(); s.set(1, 1, 1);
    this.nodos.forEach((nd, i) => { m.compose(nd.p, q, s); this.nudos.setMatrixAt(i, m); });
    this.nudos.instanceMatrix.needsUpdate = true;
  }

  destruir() {
    this.malla.removeFromParent(); this.nudos.removeFromParent();
    this.malla.geometry.dispose(); this.nudos.geometry.dispose(); this.malla.material.dispose();
  }
}
