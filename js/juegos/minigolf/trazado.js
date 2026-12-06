// Trazado: convierte las celdas de un hoyo en una línea central muestreada con todo lo que necesita
// la construcción: posición 3D, ejes (tangente T, lateral L hacia la izquierda, normal N), anchos de
// calle y de bandas a cada lado, pared real, material, peralte, rampas, ondas, puente y loop.
// Celda recta: de lado a lado por el centro. Curva: cuarto de círculo de radio c/2 alrededor de la esquina.
import * as THREE from 'three';
import { DIRS } from './rejilla.js';
import { perfilRampa } from './generador.js';

const ARRIBA = new THREE.Vector3(0, 1, 0);
const suave = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

/** dims: { w (ancho de calle), t (grosor de banda), hb (alto de banda), e (escala), rBucle, anchoBucle, anchoPuente } */
export function trazar(hoyo, rej, dims) {
  const c = rej.c, { w, t } = dims;
  const cel = hoyo.celdas, n = cel.length;
  // piezas en coordenadas de rejilla
  const piezas = cel.map((ce) => {
    const C = rej.centro(ce.i, ce.j);
    const D = d => ({ u: DIRS[d][0], v: DIRS[d][1] });
    if (ce.tipo === 'curva') {
      const di = D(ce.din), dout = D(ce.dout);
      const E = { u: C.u - di.u * c / 2, v: C.v - di.v * c / 2 };
      const K = { u: E.u + dout.u * c / 2, v: E.v + dout.v * c / 2 };
      const a0 = Math.atan2(E.v - K.v, E.u - K.u);
      const X = { u: C.u + dout.u * c / 2, v: C.v + dout.v * c / 2 };
      let da = Math.atan2(X.v - K.v, X.u - K.u) - a0;
      while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      const r = c / 2, sg = Math.sign(da);
      return {
        largo: Math.abs(da) * r, curva: true, K,
        en: a => { const an = a0 + da * a; return { u: K.u + r * Math.cos(an), v: K.v + r * Math.sin(an), tu: -Math.sin(an) * sg, tv: Math.cos(an) * sg }; },
      };
    }
    const d = ce.tipo === 'hoyo' ? ce.din : ce.dout;
    const dd = D(d);
    let A, B;
    if (ce.tipo === 'salida') { A = { u: C.u - dd.u * (c / 2 - t), v: C.v - dd.v * (c / 2 - t) }; B = { u: C.u + dd.u * c / 2, v: C.v + dd.v * c / 2 }; }
    else if (ce.tipo === 'hoyo') { A = { u: C.u - dd.u * c / 2, v: C.v - dd.v * c / 2 }; B = { u: C.u + dd.u * (c / 2 - t), v: C.v + dd.v * (c / 2 - t) }; }
    else { A = { u: C.u - dd.u * c / 2, v: C.v - dd.v * c / 2 }; B = { u: C.u + dd.u * c / 2, v: C.v + dd.v * c / 2 }; }
    const L = Math.hypot(B.u - A.u, B.v - A.v);
    return { largo: L, curva: false, dir: d, en: a => ({ u: A.u + (B.u - A.u) * a, v: A.v + (B.v - A.v) * a, tu: dd.u, tv: dd.v }) };
  });
  const s0 = [], s1 = [];
  let s = 0;
  for (let k = 0; k < n; k++) { s0.push(s); s += piezas[k].largo; s1.push(s); }

  // rasgos de dos celdas
  const loopEn = new Map(), puenteEn = new Map();
  for (const r of hoyo.rasgos) {
    if (r.id === 'loop') { loopEn.set(r.celdas[0], 'a'); loopEn.set(r.celdas[1], 'b'); }
    if (r.id === 'puente') { puenteEn.set(r.celdas[0], 'a'); puenteEn.set(r.celdas[1], 'b'); }
  }
  const sP0 = k => s0[k] + 0.3 * piezas[k].largo;
  const puente = hoyo.rasgos.find(r => r.id === 'puente');
  const rangoAgua = puente ? [s0[puente.celdas[0]] + 0.3 * c, s0[puente.celdas[1]] + 0.7 * c] : null;
  void sP0;

  const wn = dims.anchoBucle, o = (wn / 2 + t) * 1.06;
  const wb = dims.anchoPuente;

  function altura(k, a) {
    const ce = cel[k], ss = s0[k] + a * piezas[k].largo;
    let h;
    if (ce.rampa !== null) {
      const r = hoyo.rampas[ce.rampa];
      const sa = s0[r.desde], sb = s1[r.hasta];
      h = r.h0 + (r.h1 - r.h0) * perfilRampa((ss - sa) / (sb - sa));
    } else h = ce.alt;
    if (ce.rasgo === 'ondas') h += dims.amplOndas * (1 - Math.cos(2 * Math.PI * 2 * a)) / 2;
    if (rangoAgua && puenteEn.has(k) && ss >= rangoAgua[0] - 1e-6 && ss <= rangoAgua[1] + 1e-6) {
      const x = (ss - rangoAgua[0]) / (rangoAgua[1] - rangoAgua[0]);
      h += dims.arcoPuente * Math.sin(Math.PI * x) ** 2;
    }
    return h;
  }

  const muestras = [];
  function muestra(k, a, lado) {
    const ce = cel[k], pz = piezas[k], q = pz.en(a);
    const pm = rej.aMundo(q.u, q.v), tm = rej.dirMundo(q.tu, q.tv);
    const T = new THREE.Vector3(tm.x, 0, tm.z).normalize();
    const izq = new THREE.Vector3(T.z, 0, -T.x);
    const ss = s0[k] + a * pz.largo;
    let fl = w / 2, fr = w / 2, bl = w / 2, br = w / 2, modoL = 'banda', modoR = 'banda', mat = 'cesped', agua = false;
    // pared real como banda (solo celdas rectas)
    if (!pz.curva && !loopEn.has(k) && !puenteEn.has(k)) {
      const ladoIzq = (pz.dir + 3) % 4, ladoDer = (pz.dir + 1) % 4;
      if (ce.pared[ladoIzq] >= 0) { modoL = 'pared'; fl = bl = c / 2 + ce.pared[ladoIzq]; }
      if (ce.pared[ladoDer] >= 0) { modoR = 'pared'; fr = br = c / 2 + ce.pared[ladoDer]; }
    }
    // embudo del loop
    if (loopEn.has(k)) {
      const f = loopEn.get(k) === 'a' ? suave(a / 0.6) : 1 - suave((a - 0.4) / 0.6);
      const off = (loopEn.get(k) === 'a' ? -o : o) * f, half = w / 2 + (wn / 2 - w / 2) * f;
      fl = bl = off + half; fr = br = half - off;
    }
    // puente: tablero estrecho sobre el agua
    if (rangoAgua && puenteEn.has(k)) {
      const dentro = lado < 0 ? ss > rangoAgua[0] + 1e-6 && ss <= rangoAgua[1] + 1e-6 : ss >= rangoAgua[0] - 1e-6 && ss < rangoAgua[1] - 1e-6;
      if (dentro) { fl = fr = wb / 2; mat = 'madera'; agua = true; }
    }
    // peralte en curvas
    let beta = 0;
    if (pz.curva) {
      const giro = rej.dirMundo(DIRS[ce.dout][0], DIRS[ce.dout][1]);
      const entIzq = rej.dirMundo(...(() => { const d = DIRS[ce.din]; return [d[1], -d[0]]; })());
      const sg = giro.x * entIzq.x + giro.z * entIzq.z > 0 ? 1 : -1;
      beta = dims.peralte * Math.sin(Math.PI * a) * sg;
    }
    const sb = Math.sin(beta), cb = Math.cos(beta);
    const L = izq.clone().multiplyScalar(cb).addScaledVector(ARRIBA, -sb);
    const N = ARRIBA.clone().multiplyScalar(cb).addScaledVector(izq, sb);
    const h = altura(k, a);
    const y = rej.ySuelo + rej.base + h + Math.max(0, fl * sb, -fr * sb);
    return {
      k, a, s: ss, p: new THREE.Vector3(pm.x, y, pm.z), T, L, N, fl, fr, bl, br, modoL, modoR, mat, agua,
      zocalo: true, apoyo: ce.apoyo, bucle: false, hoyo: ce.tipo === 'hoyo',
    };
  }

  for (let k = 0; k < n; k++) {
    const ce = cel[k], pz = piezas[k];
    let m = pz.curva ? 12 : ce.tipo === 'salida' || ce.tipo === 'hoyo' ? 3 : 6;
    if (ce.rasgo === 'ondas' || loopEn.has(k) || puenteEn.has(k)) m = 16;
    if (ce.rampa !== null) m = Math.max(m, 10);
    const as = [];
    for (let q = 0; q <= m; q++) as.push(q / m);
    // cortes del agua
    if (rangoAgua && puenteEn.has(k)) for (const sc of rangoAgua) { const a = (sc - s0[k]) / pz.largo; if (a > 1e-4 && a < 1 - 1e-4) as.push(a); }
    as.sort((x, y) => x - y);
    for (const a of as) {
      const antes = muestra(k, a, -1), despues = muestra(k, a, 1);
      empujar(antes);
      if (difiere(antes, despues)) empujar(despues);
    }
    // loop entre la celda a y la b
    if (loopEn.get(k) === 'a') {
      const fin = muestras[muestras.length - 1];
      const R = dims.rBucle, P0 = fin.p.clone(), T = fin.T.clone(), izq = new THREE.Vector3(T.z, 0, -T.x);
      const M = 48;
      for (let q = 1; q < M; q++) {
        const th = 2 * Math.PI * q / M;
        const off = -o + 2 * o * suave(q / M);
        const p = P0.clone().addScaledVector(T, R * Math.sin(th)).addScaledVector(ARRIBA, R * (1 - Math.cos(th)));
        const tg = T.clone().multiplyScalar(Math.cos(th)).addScaledVector(ARRIBA, Math.sin(th)).normalize();
        const N = T.clone().multiplyScalar(-Math.sin(th)).addScaledVector(ARRIBA, Math.cos(th));
        empujar({ k, a: 1, s: fin.s + q * 0.001, p, T: tg, L: izq.clone(), N, fl: off + wn / 2, fr: wn / 2 - off, bl: off + wn / 2, br: wn / 2 - off, modoL: 'banda', modoR: 'banda', mat: 'cesped', agua: false, zocalo: false, apoyo: fin.apoyo, bucle: true });
      }
    }
  }

  function difiere(a, b) {
    return Math.abs(a.p.y - b.p.y) > 1e-4 || Math.abs(a.fl - b.fl) > 1e-4 || Math.abs(a.fr - b.fr) > 1e-4 || Math.abs(a.bl - b.bl) > 1e-4 || Math.abs(a.br - b.br) > 1e-4 || a.modoL !== b.modoL || a.modoR !== b.modoR || a.mat !== b.mat;
  }
  function empujar(m) {
    const u = muestras[muestras.length - 1];
    if (u && u.p.distanceToSquared(m.p) < 1e-10 && !difiere(u, m)) { u.k = m.k; u.a = m.a; u.hoyo = m.hoyo; return; }
    muestras.push(m);
  }

  // hoyo: centro de la última celda
  const ult = cel[n - 1], Cu = rej.centro(ult.i, ult.j), cm = rej.aMundo(Cu.u, Cu.v);
  const ultM = muestras[muestras.length - 1];
  const yHoyo = rej.ySuelo + rej.base + ult.alt;
  const pri = cel[0], Cp = rej.centro(pri.i, pri.j), pm = rej.aMundo(Cp.u, Cp.v);
  const priM = muestras[0];
  return {
    muestras, s0, s1, largo: s, piezas, rangoAgua, anchoPuente: wb,
    copa: { pos: new THREE.Vector3(cm.x, yHoyo, cm.z), T: ultM.T.clone(), L: ultM.L.clone(), fl: ultM.fl, fr: ultM.fr, atras: c / 2, delante: c / 2 - t, apoyo: ult.apoyo },
    salida: { pos: new THREE.Vector3(pm.x, rej.ySuelo + rej.base + pri.alt, pm.z), T: priM.T.clone(), L: priM.L.clone() },
  };
}

/** Punto más cercano de la línea central (en planta) a una posición: { i, s, d, m }. */
export function masCercana(muestras, x, z, desde = 0) {
  let mejor = null;
  for (let i = desde; i < muestras.length; i++) {
    const m = muestras[i]; if (m.bucle) continue;
    const d = (m.p.x - x) ** 2 + (m.p.z - z) ** 2;
    if (!mejor || d < mejor.d) mejor = { i, d, s: m.s, m };
  }
  if (mejor) mejor.d = Math.sqrt(mejor.d);
  return mejor;
}

/**
 * ¿La bola (centro p) ha quedado fuera de la calle? Mira la muestra más cercana de la línea central:
 * fuera de banda a banda, antes de la salida, pasada la copa o muy por debajo de la calle.
 * Sirve para el juego (penalizar y devolver) y para el comprobador.
 */
export function fueraDelRecorrido(muestras, p, holgura = 0.012) {
  const c = masCercana(muestras, p.x, p.z);
  if (!c) return false;
  const m = c.m, dx = p.x - m.p.x, dz = p.z - m.p.z;
  const lat = dx * m.L.x + dz * m.L.z, lon = dx * m.T.x + dz * m.T.z;
  if (lat > m.fl + holgura || lat < -m.fr - holgura) return true;
  let primera = 0; while (primera < muestras.length && muestras[primera].bucle) primera++;
  let ultima = muestras.length - 1; while (ultima > 0 && muestras[ultima].bucle) ultima--;
  if (c.i === primera && lon < -holgura) return true;
  if (c.i === ultima && lon > holgura) return true;
  return p.y < m.p.y - 0.08;
}
