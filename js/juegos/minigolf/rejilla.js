// Rejilla de celdas cuadradas sobre la que se trazan los hoyos.
// - En RM sale de la habitación real (polígono del suelo + muebles + mesas): las celdas fuera del suelo
//   o bajo un mueble se bloquean, las que caen sobre una mesa son «mesa» (plataforma alta) y las que
//   tocan una pared lo apuntan (la pared hace de banda).
// - En RV es una parcela del parque con mesetas y rocas al azar.
// Coordenadas: (u, v) de la rejilla → (x, z) del recorrido con un giro yaw y un origen.

export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export class Rejilla {
  constructor({ origen, yaw, cols, filas, celda, base, ySuelo = 0 }) {
    this.ox = origen.x; this.oz = origen.z; this.yaw = yaw;
    this.cos = Math.cos(yaw); this.sin = Math.sin(yaw);
    this.cols = cols; this.filas = filas; this.c = celda; this.base = base; this.ySuelo = ySuelo;
    const n = cols * filas;
    this.estado = new Int8Array(n);            // 0 libre · -1 mueble/decorado · -2 fuera de la habitación
    this.alt = new Float32Array(n);            // altura extra de la superficie jugable sobre la base
    this.apoyo = new Float32Array(n).fill(ySuelo); // dónde apoya el zócalo (suelo o tablero de la mesa)
    this.tipo = new Array(n).fill('suelo');    // 'suelo' | 'mesa' | 'meseta'
    this.pared = new Float32Array(n * 4).fill(-1); // por lado: distancia extra del borde de la celda a la pared
    this.decor = [];                           // celdas bloqueadas con decorado (RV)
  }
  idx(i, j) { return j * this.cols + i; }
  dentro(i, j) { return i >= 0 && j >= 0 && i < this.cols && j < this.filas; }
  libre(i, j) { return this.dentro(i, j) && this.estado[this.idx(i, j)] === 0; }
  altura(i, j) { return this.alt[this.idx(i, j)]; }
  /** (u, v) → {x, z} del recorrido. */
  aMundo(u, v) { return { x: this.ox + this.cos * u - this.sin * v, z: this.oz + this.sin * u + this.cos * v }; }
  dirMundo(du, dv) { return { x: this.cos * du - this.sin * dv, z: this.sin * du + this.cos * dv }; }
  aRejilla(x, z) { const dx = x - this.ox, dz = z - this.oz; return { u: this.cos * dx + this.sin * dz, v: -this.sin * dx + this.cos * dz }; }
  centro(i, j) { return { u: (i + 0.5) * this.c, v: (j + 0.5) * this.c }; }
  clonar() {
    const r = new Rejilla({ origen: { x: this.ox, z: this.oz }, yaw: this.yaw, cols: this.cols, filas: this.filas, celda: this.c, base: this.base, ySuelo: this.ySuelo });
    r.estado.set(this.estado); r.alt.set(this.alt); r.apoyo.set(this.apoyo); r.tipo = [...this.tipo]; r.pared.set(this.pared);
    r.decor = this.decor.map(d => ({ ...d })); r.real = this.real; r.hab = this.hab;
    return r;
  }
  /** Esquinas del rectángulo de la rejilla en el recorrido (para luces y sombras). */
  caja() {
    const pts = [[0, 0], [this.cols * this.c, 0], [this.cols * this.c, this.filas * this.c], [0, this.filas * this.c]].map(([u, v]) => this.aMundo(u, v));
    const xs = pts.map(p => p.x), zs = pts.map(p => p.z);
    return { min: { x: Math.min(...xs), z: Math.min(...zs) }, max: { x: Math.max(...xs), z: Math.max(...zs) } };
  }
}

// ---------- geometría plana ----------
export function dentroPoligono(x, z, poly) {
  let d = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) d = !d;
  }
  return d;
}
export function distBorde(x, z, poly) {
  let m = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    const ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2));
    m = Math.min(m, Math.hypot(x - a.x - ex * t, z - a.z - ez * t));
  }
  return m;
}
function area(poly) { let s = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a.x * b.z - b.x * a.z; } return Math.abs(s) / 2; }

/**
 * Rejilla a partir de sitio.habitacion(). opciones: celda objetivo, base (altura de la calle sobre el
 * suelo), max (celdas por lado), centro (posición del jugador para recortar habitaciones grandes).
 */
export function rejillaDeHabitacion(hab, { celda = 0.5, base = 0.05, max = 11, centro = { x: 0, z: 0 } } = {}) {
  const ySuelo = hab.ySuelo || 0;
  const poly = hab.poligono.map(p => ({ x: p.x, z: p.y }));
  // orientación dominante de las paredes (media de ángulos módulo 90°)
  let C = 0, S = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const L = Math.hypot(b.x - a.x, b.z - a.z), ang = Math.atan2(b.z - a.z, b.x - a.x);
    C += L * Math.cos(4 * ang); S += L * Math.sin(4 * ang);
  }
  const yaw = Math.atan2(S, C) / 4;
  const co = Math.cos(yaw), si = Math.sin(yaw);
  const us = poly.map(p => co * p.x + si * p.z), vs = poly.map(p => -si * p.x + co * p.z);
  let umin = Math.min(...us), umax = Math.max(...us), vmin = Math.min(...vs), vmax = Math.max(...vs);
  // tamaño de celda que encaja un número entero de celdas en el ancho (pared con pared)
  const W = umax - umin;
  let c = W / Math.max(1, Math.round(W / celda));
  c = Math.min(0.6, Math.max(0.44, c));
  let cols = Math.floor(W / c + 1e-6), filas = Math.floor((vmax - vmin) / c + 1e-6);
  // habitaciones grandes: ventana alrededor del jugador
  if (cols > max) {
    const uc = co * centro.x + si * centro.z;
    const i0 = Math.max(0, Math.min(cols - max, Math.round((uc - umin) / c - max / 2)));
    umin += i0 * c; cols = max;
  }
  if (filas > max) {
    const vc = -si * centro.x + co * centro.z;
    const j0 = Math.max(0, Math.min(filas - max, Math.round((vc - vmin) / c - max / 2)));
    vmin += j0 * c; filas = max;
  }
  const origen = { x: co * umin - si * vmin, z: si * umin + co * vmin };
  const rej = new Rejilla({ origen, yaw, cols, filas, celda: c, base, ySuelo });
  rej.real = !!hab.real; rej.hab = hab;

  // obstáculos: planos horizontales (mesas, sofás…) y mallas detectadas
  const obst = [];
  for (const o of hab.obstaculos || []) {
    const top = o.plano ? o.plano.y : o.centro.y + o.tam.y / 2;
    const pol = o.plano?.poligono?.length >= 3 ? o.plano.poligono.map(p => ({ x: p.x, z: p.z }))
      : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: o.centro.x + a * o.tam.x / 2, z: o.centro.z + b * o.tam.z / 2 }));
    const alto = top - ySuelo;
    const esMesa = ['table', 'desk', ''].includes(o.etiqueta || '') && alto > 0.3 && alto < 1.15 && area(pol) > 0.18;
    obst.push({ pol, top, tipo: esMesa ? 'mesa' : 'mueble', etiqueta: o.etiqueta });
  }
  for (const m of hab.mallas || []) {
    const et = (m.etiqueta || '').toLowerCase();
    if (!m.vertices || ['global mesh', 'wall', 'floor', 'ceiling', 'door', 'window', 'wall art'].includes(et)) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y1 = -Infinity;
    const e = m.matriz.elements, vtx = m.vertices, paso = Math.max(3, Math.floor(vtx.length / 3 / 400) * 3);
    for (let k = 0; k < vtx.length; k += paso) {
      const x = vtx[k], y = vtx[k + 1], z = vtx[k + 2];
      const wx = e[0] * x + e[4] * y + e[8] * z + e[12], wy = e[1] * x + e[5] * y + e[9] * z + e[13], wz = e[2] * x + e[6] * y + e[10] * z + e[14];
      x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz); y1 = Math.max(y1, wy);
    }
    if (y1 - ySuelo < 0.06 || (x1 - x0) * (z1 - z0) > 6) continue;
    const pol = [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }];
    // si ya es una mesa por planos, no la bloquees encima
    if (obst.some(o => o.tipo === 'mesa' && dentroPoligono((x0 + x1) / 2, (z0 + z1) / 2, o.pol))) continue;
    obst.push({ pol, top: y1, tipo: 'mueble', etiqueta: et });
  }
  rej.obstaculos = obst;

  const MARGEN = 0.05, N = 4;
  for (let j = 0; j < filas; j++) for (let i = 0; i < cols; i++) {
    const k = rej.idx(i, j);
    // dentro del suelo (esquinas un poco hacia dentro y centro)
    const muestras = [];
    for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) muestras.push(rej.aMundo((i + (a + 0.5) / N) * c, (j + (b + 0.5) / N) * c));
    const esquinas = [[0.03, 0.03], [0.97, 0.03], [0.97, 0.97], [0.03, 0.97], [0.5, 0.5]].map(([a, b]) => rej.aMundo((i + a) * c, (j + b) * c));
    if (!esquinas.every(p => dentroPoligono(p.x, p.z, poly))) { rej.estado[k] = -2; continue; }
    for (const o of obst) {
      let dentroDuro = 0, cerca = 0;
      for (const p of muestras) {
        const den = dentroPoligono(p.x, p.z, o.pol);
        if (den && distBorde(p.x, p.z, o.pol) > 0.03) dentroDuro++;
        if (den || distBorde(p.x, p.z, o.pol) < MARGEN) cerca++;
      }
      if (o.tipo === 'mesa' && dentroDuro >= muestras.length - 2) {
        if (rej.tipo[k] !== 'mesa' || o.top > rej.apoyo[k]) {
          rej.tipo[k] = 'mesa'; rej.apoyo[k] = o.top; rej.alt[k] = o.top + 0.022 - ySuelo - base;
        }
      } else if ((o.tipo === 'mesa' && dentroDuro > muestras.length * 0.4) || (o.tipo === 'mueble' && cerca > 0)) { rej.estado[k] = -1; }
      // celdas que asoman bajo el borde de una mesa quedan libres: por ahí sube la rampa
    }
  }
  // paredes que pueden hacer de banda
  if (rej.real) {
    for (let j = 0; j < filas; j++) for (let i = 0; i < cols; i++) {
      const k = rej.idx(i, j);
      if (rej.estado[k] !== 0 || rej.tipo[k] !== 'suelo') continue;
      DIRS.forEach(([di, dj], s) => {
        const ni = i + di, nj = j + dj;
        if (rej.dentro(ni, nj) && rej.estado[rej.idx(ni, nj)] !== -2) return;
        // tres puntos del lado de la celda
        const pts = [0.15, 0.5, 0.85].map(f => {
          const a = di !== 0 ? (di > 0 ? 1 : 0) : f, b = dj !== 0 ? (dj > 0 ? 1 : 0) : f;
          return rej.aMundo((i + a) * c, (j + b) * c);
        });
        const ds = pts.map(p => dentroPoligono(p.x, p.z, poly) ? distBorde(p.x, p.z, poly) : 0);
        if (Math.max(...ds) < 0.16) rej.pared[k * 4 + s] = ds.reduce((x, y) => x + y, 0) / 3;
      });
    }
  }
  return rej;
}

/** Parcela de RV: rectángulo de celdas con mesetas y decorado al azar. */
export function rejillaParque(azar, { cols, filas, celda, centro, yaw, base, dificultad = 1 }) {
  const co = Math.cos(yaw), si = Math.sin(yaw);
  const hu = cols * celda / 2, hv = filas * celda / 2;
  const origen = { x: centro.x - co * hu + si * hv, z: centro.z - si * hu - co * hv };
  const rej = new Rejilla({ origen, yaw, cols, filas, celda, base, ySuelo: 0 });
  rej.real = false;
  // mesetas (plataformas elevadas de piedra o madera)
  const nMesetas = azar.prob(0.45 + 0.15 * dificultad) ? (azar.prob(0.25 * dificultad) ? 2 : 1) : 0;
  for (let m = 0; m < nMesetas; m++) {
    const w = azar.entero(2, 3), h = azar.entero(2, 3);
    const i0 = azar.entero(0, cols - w), j0 = azar.entero(0, filas - h);
    const alto = azar.prob(0.5) ? 0.1 : azar.elegir([0.24, 0.32]);
    for (let j = j0; j < j0 + h; j++) for (let i = i0; i < i0 + w; i++) {
      const k = rej.idx(i, j); rej.tipo[k] = 'meseta'; rej.alt[k] = alto;
    }
  }
  // rocas, árboles o macizos que el recorrido rodea
  const nDecor = azar.entero(1, 3 + dificultad);
  for (let n = 0; n < nDecor; n++) {
    const i = azar.entero(0, cols - 1), j = azar.entero(0, filas - 1), k = rej.idx(i, j);
    if (rej.estado[k] !== 0 || rej.tipo[k] !== 'suelo') continue;
    rej.estado[k] = -1; rej.decor.push({ i, j, semilla: azar.entero(1, 1e6) });
  }
  return rej;
}

/** Rejilla rectangular simple (RM sin planos: 3×3 m colocados con la retícula). */
export function rejillaRectangulo({ centro, yaw, ancho = 3, fondo = 3, celda = 0.5, base = 0.05, ySuelo = 0 }) {
  const cols = Math.max(3, Math.floor(ancho / celda + 1e-6)), filas = Math.max(3, Math.floor(fondo / celda + 1e-6));
  const co = Math.cos(yaw), si = Math.sin(yaw);
  const hu = cols * celda / 2, hv = filas * celda / 2;
  const origen = { x: centro.x - co * hu + si * hv, z: centro.z - si * hu - co * hv };
  const rej = new Rejilla({ origen, yaw, cols, filas, celda, base, ySuelo });
  rej.real = false; rej.obstaculos = [];
  return rej;
}
