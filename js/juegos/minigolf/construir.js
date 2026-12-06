// Construcción de un hoyo a partir de su trazado: calle (césped), bandas con bisel, zócalo hasta el suelo,
// green con hoyo de verdad (malla radial con el agujero), copa, bandera, alfombrilla de salida, puente con
// agua, obstáculos. Todo lo estático se fusiona por material. Devuelve también los triángulos y colisores
// para Rapier y las zonas (arena, agua).
import * as THREE from 'three';
import { Lote, tira, perfilBanda, matrizEjes } from './geometria.js';
import { crearObstaculo } from './obstaculos.js';

export const R_BOLA = 0.02135, R_COPA = 0.054, PROF_COPA = 0.1;
const ARRIBA = new THREE.Vector3(0, 1, 0);
const cerca = (a, b) => (a.p.x - b.p.x) ** 2 + (a.p.z - b.p.z) ** 2 < 1e-8;

export function construirHoyo({ hoyo, traz, rej, dims, M, numero, modo, azar }) {
  const { t, hb } = dims, bisel = Math.min(0.008, t * 0.22);
  const vis = new Map();            // material → Lote
  const fisSuelo = new Lote(), fisBandas = new Lote(), fisAgua = new Lote();
  const resolver = (nombre) => {
    if (nombre.startsWith('neon')) return M.neon ? M.neon[(+nombre.slice(4) + numero) % M.neon.length] : M.acento;
    return M[nombre] || M.blanco;
  };
  const poner = (mat, geom, m = null, fis = null) => {
    const material = typeof mat === 'string' ? resolver(mat) : mat;
    if (!vis.has(material)) vis.set(material, new Lote());
    vis.get(material).agregar(geom, m);
    if (fis) fis.agregar(geom, m);
  };
  const muestras = traz.muestras;
  // coordenada u (metros a lo largo) acumulada en 3D
  let acum = 0;
  muestras.forEach((m, i) => { if (i) acum += m.p.distanceTo(muestras[i - 1].p); m.u = acum; });

  // ---------- calle ----------
  const ultK = hoyo.celdas.length - 1;
  const idxPrimeraHoyo = muestras.findIndex(m => m.k === ultK && !m.bucle);
  const calle = muestras.slice(0, idxPrimeraHoyo + 1);
  partirEnTramos(calle, (a, b) => cerca(a, b) && (Math.abs(a.p.y - b.p.y) > 1e-4 || Math.abs(a.fl - b.fl) > 1e-4 || Math.abs(a.fr - b.fr) > 1e-4 || a.mat !== b.mat), (tramo, sig) => {
    if (tramo.length >= 2) {
      const secs = tramo.map(m => [borde(m, -m.fr), borde(m, (m.fl - m.fr) / 2), borde(m, m.fl)]);
      const g = tira(secs, tramo.map(m => m.u), [-tramo[0].fr, (tramo[0].fl - tramo[0].fr) / 2, tramo[0].fl]);
      poner(tramo[0].mat === 'madera' ? 'madera' : 'cesped', g, null, fisSuelo);
      g.dispose();
    }
    const a = tramo[tramo.length - 1];
    if (sig && a.p.y - sig.p.y > 1e-3) {           // escalón: cara vertical
      const lo = Math.max(a.fr, sig.fr), li = Math.max(a.fl, sig.fl);
      const g = tira([[borde(a, -lo), borde(a, li)], [borde(sig, -lo), borde(sig, li)]], [0, a.p.y - sig.p.y], [-lo, li]);
      poner('zocalo', g, null, fisSuelo); g.dispose();
    }
  });

  // ---------- bandas, paredes y zócalo ----------
  for (const lado of [1, -1]) {
    const ext = m => lado > 0 ? m.bl : m.br, modo = m => lado > 0 ? m.modoL : m.modoR;
    partirEnTramos(muestras, (a, b) => modo(a) !== modo(b) || (cerca(a, b) && (Math.abs(a.p.y - b.p.y) > 1e-4 || Math.abs(ext(a) - ext(b)) > 1e-4)), (tramo, sig) => {
      if (tramo.length < 2) return;
      const md = modo(tramo[0]);
      const us = tramo.map(m => m.u);
      if (md === 'banda') {
        const perfiles = tramo.map(m => {
          const fuera = m.L.clone().multiplyScalar(lado), e = borde(m, lado * ext(m));
          const yIn = m.agua ? m.p.y - dims.profAgua - 0.01 : null;
          return perfilBanda(e, m.N, fuera, hb, t, bisel, yIn, null);
        });
        const segs = [[0, 1, 'banda'], [1, 2, 'banda'], [2, 3, 'bandaTop'], [3, 4, 'banda'], [4, 5, 'banda']];
        for (const [i0, i1, mat] of segs) {
          const secs = perfiles.map(p => lado > 0 ? [p[i0], p[i1]] : [p[i1], p[i0]]);
          const lon = perfiles[0][i0].distanceTo(perfiles[0][i1]);
          const g = tira(secs, us, lado > 0 ? [0, lon] : [lon, 0]);
          const matR = mat === 'bandaTop' && M.neon ? (numero % 2 ? 'bandaTop2' : 'bandaTop') : mat;
          poner(matR, g, null, fisBandas); g.dispose();
        }
        // zócalo bajo la banda
        const zs = tramo.map((m, i) => ({ m, p: perfiles[i][5] })).filter(z => z.m.zocalo);
        if (zs.length >= 2) zocalo(zs.map(z => z.p), zs.map(z => z.m), lado);
        // tapas de la banda en los extremos
        tapa(perfiles[0], tramo[0].T.clone().negate());
        tapa(perfiles[perfiles.length - 1], tramo[tramo.length - 1].T.clone());
      } else {
        // pared real: colisor invisible y zócalo desde el borde de la calle
        const secs = tramo.map(m => { const e = borde(m, lado * ext(m)); const arriba = e.clone().addScaledVector(ARRIBA, 0.3); return lado > 0 ? [e, arriba] : [arriba, e]; });
        const g = tira(secs, us, [0, 0.3]); fisBandas.agregar(g); g.dispose();
        const zs = tramo.filter(m => m.zocalo);
        if (zs.length >= 2) zocalo(zs.map(m => borde(m, lado * ext(m))), zs, lado);
      }
      // cambio de anchura (pared ↔ banda): tapón transversal
      if (sig && cerca(tramo[tramo.length - 1], sig) && Math.abs(ext(tramo[tramo.length - 1]) - ext(sig)) > 0.01) {
        const a = tramo[tramo.length - 1], e0 = Math.min(ext(a), ext(sig)), e1 = Math.max(ext(a), ext(sig)) + (modo(a) === 'banda' && modo(sig) === 'banda' ? t : 0);
        const haciaAtras = ext(a) > ext(sig) ? -1 : 1;   // el tapón va en el tramo más ancho
        const centro = a.p.clone().addScaledVector(a.L, lado * (e0 + e1) / 2).addScaledVector(a.T, haciaAtras * t / 2).addScaledVector(ARRIBA, hb / 2);
        const g = new THREE.BoxGeometry(e1 - e0, hb, t);
        const mm = matrizEjes(centro, a.L, ARRIBA, a.L.clone().cross(ARRIBA));
        poner('banda', g, mm, fisBandas); g.dispose();
      }
    });
  }
  function borde(m, lat) { return m.p.clone().addScaledVector(m.L, lat); }
  function zocalo(puntos, ms, lado) {
    const secs = puntos.map((p, i) => { const abajo = p.clone(); abajo.y = Math.min(p.y, ms[i].apoyo); return lado > 0 ? [p, abajo] : [abajo, p]; });
    const g = tira(secs, ms.map(m => m.u), lado > 0 ? [0, 0.1] : [0.1, 0]);
    poner('zocalo', g); g.dispose();
  }
  function tapa(perfil, dir) {
    const pts = perfil, pos = [];
    for (let i = 1; i < pts.length - 1; i++) {
      let a = pts[0], b = pts[i], c = pts[i + 1];
      const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
      if (n.dot(dir) < 0) [b, c] = [c, b];
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2));
    poner('banda', g); g.dispose();
  }

  // ---------- extremos: banda trasera de la salida y del hoyo ----------
  for (const [m, sg] of [[muestras[0], -1], [muestras[muestras.length - 1], 1]]) {
    const ancho = m.bl + m.br + 2 * t, lat = (m.bl - m.br) / 2;
    const base = m.p.clone().addScaledVector(m.L, lat).addScaledVector(m.T, sg * t / 2);
    const ez = m.L.clone().cross(ARRIBA);
    const g = new THREE.BoxGeometry(ancho, hb, t);
    poner('banda', g, matrizEjes(base.clone().addScaledVector(ARRIBA, hb / 2), m.L, ARRIBA, ez), fisBandas); g.dispose();
    if (M.neon) { const gt = new THREE.BoxGeometry(ancho, 0.004, t * 0.5); poner(numero % 2 ? 'bandaTop2' : 'bandaTop', gt, matrizEjes(base.clone().addScaledVector(ARRIBA, hb + 0.002), m.L, ARRIBA, ez)); gt.dispose(); }
    const alto = m.p.y - Math.min(m.p.y, m.apoyo);
    if (alto > 0.002) { const gz = new THREE.BoxGeometry(ancho, alto, t); poner('zocalo', gz, matrizEjes(base.clone().addScaledVector(ARRIBA, -alto / 2), m.L, ARRIBA, ez)); gz.dispose(); }
  }

  // ---------- green con hoyo ----------
  const cp = traz.copa;
  const R0 = Math.max(R_COPA * 1.6, Math.min(cp.fl, cp.fr, cp.atras) * 0.92);
  const amp = hoyo.verde === 'cuenco' ? -Math.max(0.008, 0.016 * dims.e) : hoyo.verde === 'volcan' ? Math.max(0.012, 0.022 * dims.e) : 0;
  const hVerde = r => amp * (1 - suaveEntre(R_COPA * (amp > 0 ? 1.15 : 1), R0, r));
  {
    const angs = [];
    for (let i = 0; i < 64; i++) angs.push(i / 64 * Math.PI * 2);
    const esq = [[cp.delante, cp.fl], [-cp.atras, cp.fl], [-cp.atras, -cp.fr], [cp.delante, -cp.fr]];
    for (const [x, y] of esq) angs.push((Math.atan2(y, x) + Math.PI * 2) % (Math.PI * 2));
    angs.sort((a, b) => a - b);
    const J = 7, secs = [], us = [];
    const radioBorde = a => {
      const ca = Math.cos(a), sa = Math.sin(a);
      let r = Infinity;
      if (ca > 1e-6) r = Math.min(r, cp.delante / ca); if (ca < -1e-6) r = Math.min(r, -cp.atras / ca);
      if (sa > 1e-6) r = Math.min(r, cp.fl / sa); if (sa < -1e-6) r = Math.min(r, -cp.fr / sa);
      return r;
    };
    for (const a of [...angs, angs[0] + Math.PI * 2]) {
      const Rb = radioBorde(a), sec = [];
      for (let j = J; j >= 0; j--) {
        const r = R_COPA + (Rb - R_COPA) * (j / J) ** 1.35;
        sec.push(cp.pos.clone().addScaledVector(cp.T, Math.cos(a) * r).addScaledVector(cp.L, Math.sin(a) * r).add(new THREE.Vector3(0, hVerde(r), 0)));
      }
      secs.push(sec); us.push(a * R0);
    }
    const g = tira(secs, us, Array.from({ length: J + 1 }, (_, j) => j * 0.05));
    // UV planas (el césped no se estira)
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { const dx = p.getX(i) - cp.pos.x, dz = p.getZ(i) - cp.pos.z; uv.setXY(i, dx * cp.T.x + dz * cp.T.z + 10, dx * cp.L.x + dz * cp.L.z); }
    poner('cesped', g, null, fisSuelo); g.dispose();
  }
  // copa (paredes con normales hacia dentro + fondo) y borde blanco
  const yBorde = cp.pos.y + hVerde(R_COPA);
  {
    const N = 32, secs = [], cols = [];
    for (let i = 0; i <= N; i++) {
      const a = i / N * Math.PI * 2, x = Math.cos(a) * R_COPA, z = Math.sin(a) * R_COPA;
      secs.push([new THREE.Vector3(cp.pos.x + x, yBorde - PROF_COPA, cp.pos.z + z), new THREE.Vector3(cp.pos.x + x, yBorde, cp.pos.z + z)]);
    }
    const g = tira(secs, secs.map((_, i) => i / N), [0, 1]);
    for (let i = 0; i < g.attributes.position.count; i++) { const y = g.attributes.position.getY(i); const k = 0.25 + 0.75 * Math.max(0, 1 - (yBorde - y) / 0.06); cols.push(k, k, k); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    fisSuelo.agregar(g);
    const fondo = new THREE.CircleGeometry(R_COPA, 32); fondo.rotateX(-Math.PI / 2); fondo.translate(cp.pos.x, yBorde - PROF_COPA, cp.pos.z);
    fisSuelo.agregar(fondo);
    const cf = []; for (let i = 0; i < fondo.attributes.position.count; i++) cf.push(0.22, 0.22, 0.22);
    fondo.setAttribute('color', new THREE.Float32BufferAttribute(cf, 3));
    var copaMalla = new THREE.Mesh(mergeSimple([g, fondo]), M.copa); copaMalla.receiveShadow = true;
    const aro = new THREE.RingGeometry(R_COPA, R_COPA + 0.007, 40); aro.rotateX(-Math.PI / 2); aro.translate(cp.pos.x, yBorde + 0.0006, cp.pos.z);
    poner('borde', aro); aro.dispose(); g.dispose(); fondo.dispose();
  }

  // ---------- salida: alfombrilla ----------
  const sal = traz.salida;
  {
    const g = new THREE.BoxGeometry(Math.min(0.5 * dims.w, 0.3), 0.005, Math.min(0.38 * rej.c, 0.32));
    poner('goma', g, matrizEjes(sal.pos.clone().add(new THREE.Vector3(0, 0.0015, 0)), sal.L, ARRIBA, sal.L.clone().cross(ARRIBA))); g.dispose();
    const pto = new THREE.CircleGeometry(0.012, 16); pto.rotateX(-Math.PI / 2); pto.translate(sal.pos.x, sal.pos.y + 0.0045, sal.pos.z);
    poner('blanco', pto); pto.dispose();
  }

  // ---------- agua bajo el puente ----------
  const zonas = [];
  if (traz.rangoAgua) {
    const ag = muestras.filter(m => m.agua);
    const yBase = ag.length ? Math.min(...ag.map(m => m.p.y)) : 0;
    const yAgua = yBase - dims.profAgua * 0.4, yFondo = yBase - dims.profAgua;
    if (ag.length >= 2) {
      const us = ag.map(m => m.u);
      for (const lado of [1, -1]) {
        const plano = (m, lat, y) => { const q = m.p.clone().addScaledVector(m.L, lat); q.y = y; return q; };
        // superficie del agua
        let secs = ag.map(m => lado > 0 ? [plano(m, m.fl, yAgua), plano(m, m.bl, yAgua)] : [plano(m, -m.br, yAgua), plano(m, -m.fr, yAgua)]);
        let g = tira(secs, us, [0, 0.3]); poner('agua', g); g.dispose();
        // costado del tablero
        secs = ag.map(m => { const arr = borde(m, lado * (lado > 0 ? m.fl : m.fr)), ab = arr.clone(); ab.y = yFondo; return lado > 0 ? [arr, ab] : [ab, arr]; });
        g = tira(secs, us, [0, 0.1]); poner('madera', g); g.dispose();
      }
      // fondo
      const secsF = ag.map(m => [((q) => { q.y = yFondo; return q; })(borde(m, -m.br)), ((q) => { q.y = yFondo; return q; })(borde(m, m.bl))]);
      let g = tira(secsF, us, [0, 1]); poner('fondoAgua', g, null, fisAgua); g.dispose();
      // paredes de los extremos de la piscina
      for (const [m, sgn] of [[ag[0], 1], [ag[ag.length - 1], -1]]) {
        for (const lado of [1, -1]) {
          const a0 = lado > 0 ? m.fl : -m.br, a1 = lado > 0 ? m.bl : -m.fr;
          const arriba = [borde(m, a0), borde(m, a1)].map(q => { q.y = yBase; return q; });
          const abajo = arriba.map(q => { const r = q.clone(); r.y = yFondo; return r; });
          g = tira(sgn > 0 ? [arriba, abajo] : [abajo, arriba], [0, 0.1], [0, 0.3]); poner('zocalo', g); g.dispose();
        }
      }
      // postes del puente
      for (const m of [ag[0], ag[ag.length - 1]]) for (const sg of [1, -1]) {
        const pp = borde(m, sg * (m.fl + 0.012)); const hpp = 0.06 + 0.05 * dims.e;
        const gp = new THREE.CylinderGeometry(0.008 + 0.006 * dims.e, 0.008 + 0.006 * dims.e, hpp + dims.profAgua, 10);
        gp.translate(pp.x, yFondo + (hpp + dims.profAgua) / 2, pp.z); poner('madera', gp); gp.dispose();
      }
      // bordillos en fácil
      if (hoyo.dificultad === 0) for (const sg of [1, -1]) {
        const secs = ag.map(m => { const e = borde(m, sg * (sg > 0 ? m.fl : m.fr)); const ar = e.clone().addScaledVector(ARRIBA, 0.022); return sg > 0 ? [e, ar] : [ar, e]; });
        const gb = tira(secs, us, [0, 0.02]); poner('madera', gb, null, fisBandas); gb.dispose();
      }
      const a = ag[0], b = ag[ag.length - 1];
      const centro = a.p.clone().add(b.p).multiplyScalar(0.5);
      zonas.push({ tipo: 'agua', centro, T: a.T.clone(), L: a.L.clone(), medioLargo: a.p.distanceTo(b.p) / 2 + 0.01, medioAncho: Math.max(a.bl, a.br) + 0.01, yLimite: yBase - 0.004, yAgua });
    }
  }

  // ---------- obstáculos ----------
  const cajas = [], cilindros = [], moviles = [];
  const tunelYa = new Set();
  for (const r of hoyo.rasgos) {
    if (r.id === 'puente' || r.id === 'loop' || r.id === 'ondas') continue;
    const k = r.celdas[0];
    const ms = muestras.filter(m => m.k === k && !m.bucle);
    if (!ms.length) continue;
    const mc = ms.reduce((best, m) => Math.abs(m.a - 0.5) < Math.abs(best.a - 0.5) ? m : best, ms[0]);
    // marco: x = L, y = arriba (o perpendicular a la pendiente en túneles), z = T
    let T3 = mc.T.clone();
    if (r.id === 'tunel') {
      const i = muestras.indexOf(mc), a = muestras[Math.max(0, i - 1)], b = muestras[Math.min(muestras.length - 1, i + 1)];
      T3 = b.p.clone().sub(a.p).normalize();
      if (tunelYa.has(k)) continue; tunelYa.add(k);
    }
    const Lx = mc.L.clone(); Lx.y = 0; Lx.normalize();
    const Y = T3.clone().cross(Lx).normalize();
    const base = mc.p.clone(); base.y -= Math.max(0, mc.fl * Math.sin(0));
    const marco = { M: matrizEjes(base, Lx, Y, T3) };
    const ob = crearObstaculo(r.id, marco, { ...dims, c: rej.c }, hoyo.dificultad, M, azar);
    for (const e of ob.estatico) { poner(e.mat, e.geom, e.m); e.geom.dispose(); }
    cajas.push(...ob.cajas); cilindros.push(...ob.cilindros);
    for (const z of ob.zonas) zonas.push(z);
    for (const mv of ob.moviles) {
      const grupo = new THREE.Group();
      for (const p of mv.partes) {
        const mesh = new THREE.Mesh(p.geom, resolver(p.mat));
        p.m.decompose(mesh.position, mesh.quaternion, mesh.scale);
        mesh.castShadow = true; mesh.receiveShadow = true;
        grupo.add(mesh);
      }
      mv.grupo = grupo; moviles.push(mv);
    }
  }

  // ---------- bandera ----------
  const bandera = crearBandera(M, numero, dims, yBorde);
  bandera.position.set(cp.pos.x, 0, cp.pos.z);

  // ---------- cartel con número (RV) ----------
  const grupo = new THREE.Group(); grupo.name = 'hoyo' + numero;
  if (modo !== 'ar') {
    const m0 = muestras[0];
    const pos = m0.p.clone().addScaledVector(m0.T, -t - 0.25).addScaledVector(m0.L, m0.bl + 0.25);
    const cartel = crearCartel(numero, hoyo.par, M);
    cartel.position.set(pos.x, 0, pos.z);
    cartel.rotation.y = Math.atan2(-m0.T.x, -m0.T.z) + Math.PI;
    grupo.add(cartel);
  }

  // ---------- mallas ----------
  for (const [mat, lote] of vis) {
    if (lote.vacio) continue;
    const mesh = new THREE.Mesh(lote.geometria(), mat);
    mesh.castShadow = mat !== M.agua && mat !== M.borde && mat !== M.goma && mat !== M.arena;
    mesh.receiveShadow = true;
    grupo.add(mesh);
  }
  grupo.add(copaMalla, bandera);
  const caja = new THREE.Box3().setFromObject(grupo);
  for (const mv of moviles) grupo.add(mv.grupo);
  return {
    grupo, bandera, moviles, zonas, cajas, cilindros,
    fisica: { suelo: fisSuelo.triangulos(), bandas: fisBandas.triangulos(), agua: fisAgua.vacio ? null : fisAgua.triangulos() },
    copa: { pos: new THREE.Vector3(cp.pos.x, yBorde, cp.pos.z), r: R_COPA },
    salida: sal.pos.clone().add(new THREE.Vector3(0, R_BOLA + 0.003, 0)),
    caja, yMin: Math.min(...muestras.map(m => m.p.y)) - PROF_COPA,
    muestras,
  };
}

function suaveEntre(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

/** Recorre muestras partiéndolas donde corta(a, b) es cierto; fn(tramo, siguiente). */
function partirEnTramos(ms, corta, fn) {
  let tramo = [ms[0]];
  for (let i = 1; i < ms.length; i++) {
    if (corta(ms[i - 1], ms[i])) { fn(tramo, ms[i]); tramo = [ms[i]]; }
    else tramo.push(ms[i]);
  }
  fn(tramo, null);
}

function mergeSimple(gs) {
  const l = new Lote(); for (const g of gs) l.agregar(g, null, null);
  const geo = l.geometria();
  const cols = []; for (const g of gs) { const c = g.attributes.color; for (let i = 0; i < c.count; i++) cols.push(c.getX(i), c.getY(i), c.getZ(i)); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  return geo;
}

function crearBandera(M, numero, dims, yBorde) {
  const g = new THREE.Group(); g.name = 'bandera';
  const alto = 0.32 + 0.38 * dims.e;
  const palo = new THREE.Group(); palo.name = 'palo';
  const tubo = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, alto, 10), M.blanco);
  tubo.position.y = alto / 2; tubo.castShadow = true; palo.add(tubo);
  const franja = new THREE.Mesh(new THREE.CylinderGeometry(0.0047, 0.0047, alto * 0.12, 10), M.acento); franja.position.y = alto * 0.3; palo.add(franja);
  const bola = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 8), M.metal); bola.position.y = alto; palo.add(bola);
  const fw = 0.08 + 0.12 * dims.e, fh = 0.055 + 0.07 * dims.e;
  const tela = new THREE.PlaneGeometry(fw, fh, 10, 4); tela.translate(fw / 2, 0, 0);
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 80;
  const cx = cv.getContext('2d'); cx.fillStyle = '#' + M.bandera.color.getHexString(); cx.fillRect(0, 0, 128, 80);
  cx.fillStyle = '#ffffff'; cx.font = '700 60px system-ui, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(String(numero), 64, 44);
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
  const mat = M.bandera.clone(); mat.map = tx; mat.color.set('#ffffff');
  const flag = new THREE.Mesh(tela, mat); flag.position.y = alto - fh / 2 - 0.01; flag.castShadow = true; flag.name = 'tela';
  flag.userData.base = Float32Array.from(tela.attributes.position.array); flag.userData.ancho = fw;
  palo.add(flag);
  palo.position.y = yBorde - PROF_COPA + 0.005;
  palo.userData.y0 = palo.position.y;
  g.add(palo);
  return g;
}

function crearCartel(numero, par, M) {
  const g = new THREE.Group();
  const poste = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.9, 0.06), M.madera); poste.position.y = 0.45; poste.castShadow = true; g.add(poste);
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 192;
  const c = cv.getContext('2d');
  c.fillStyle = '#1d2a1f'; c.fillRect(0, 0, 256, 192);
  c.strokeStyle = '#' + M.acento.color.getHexString(); c.lineWidth = 10; c.strokeRect(5, 5, 246, 182);
  c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = '800 96px system-ui, sans-serif'; c.fillText(String(numero), 128, 82);
  c.font = '600 34px system-ui, sans-serif'; c.fillText('PAR ' + par, 128, 156);
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
  const tabla = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.025), [M.madera, M.madera, M.madera, M.madera, new THREE.MeshStandardMaterial({ map: tx, roughness: 0.6 }), M.madera]);
  tabla.position.y = 0.95; tabla.castShadow = true; g.add(tabla);
  return g;
}

/** Ondea la tela de la bandera (barato: 55 vértices). */
export function ondearBandera(bandera, t, viento = 1) {
  const tela = bandera.getObjectByName('tela'); if (!tela) return;
  const p = tela.geometry.attributes.position, b = tela.userData.base, fw = tela.userData.ancho;
  for (let i = 0; i < p.count; i++) {
    const x = b[i * 3], k = x / fw;
    p.setZ(i, Math.sin(t * 5.5 * viento - x * 22) * 0.012 * k * viento + Math.sin(t * 3.1 + b[i * 3 + 1] * 30) * 0.003 * k);
  }
  p.needsUpdate = true; tela.geometry.computeVertexNormals();
}
