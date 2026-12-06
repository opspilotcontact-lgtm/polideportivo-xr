// Generador procedural de hoyos sobre una rejilla.
// 1) Paseos aleatorios autoevitantes (muchos intentos con la misma semilla → determinista) desde una salida
//    hasta el hoyo, con reglas: para subir a una mesa o meseta hacen falta k celdas rectas de rampa antes;
//    para bajar, k celdas rectas de rampa después (o un escalón si es bajo); salida y hoyo siempre planos.
//    Por construcción el camino existe: cada celda está conectada con la siguiente por su lado.
// 2) Se puntúan los caminos (largo, curvas, desniveles, tramos rectos para obstáculos) y gana el mejor.
// 3) Se reparten rasgos en las celdas que los admiten (molino, péndulo, puertas, postes, arena, ondas,
//    túnel, puente sobre agua, loop) y se calcula el par.
import { DIRS } from './rejilla.js';

export const RASGOS = {
  molino: { celdas: 1, nombre: 'Molino' },
  pendulo: { celdas: 1, nombre: 'Péndulo' },
  puertas: { celdas: 1, nombre: 'Compuertas' },
  postes: { celdas: 1, nombre: 'Postes' },
  arena: { celdas: 1, nombre: 'Búnker' },
  ondas: { celdas: 1, nombre: 'Ondas' },
  tunel: { celdas: 1, nombre: 'Túnel', rampaVale: true },
  puente: { celdas: 2, nombre: 'Puente' },
  loop: { celdas: 2, nombre: 'Loop' },
};

/** Celdas de rampa para salvar dh con pendiente máxima pend (perfil con transiciones suaves). */
export function celdasRampa(dh, c, pend) { return Math.max(1, Math.ceil(dh * 1.25 / (pend * c) - 1e-6)); }

/** Perfil de rampa 0→1 con aceleración y frenado suaves (pendiente máxima 1.25× la media). */
export function perfilRampa(x) {
  const q = 0.2; x = Math.max(0, Math.min(1, x));
  if (x < q) return x * x / (2 * q * (1 - q));
  if (x > 1 - q) return 1 - (1 - x) * (1 - x) / (2 * q * (1 - q));
  return (x - q / 2) / (1 - q);
}

function paseo(rej, azar, conf) {
  const libres = [];
  for (let j = 0; j < rej.filas; j++) for (let i = 0; i < rej.cols; i++) if (rej.libre(i, j) && rej.tipo[rej.idx(i, j)] === 'suelo') libres.push([i, j]);
  if (!libres.length) return null;
  const [ti, tj] = azar.elegir(libres);
  const objetivo = azar.entero(conf.minLong, conf.maxLong);
  const celdas = [[ti, tj]], dirs = [], visit = new Set([rej.idx(ti, tj)]);
  const enRampa = [false], rampas = [], caidas = [];
  let pend = 0, pendAlt = 0, pendCaida = false;
  const alt = (i, j) => rej.altura(i, j);
  while (celdas.length < objetivo) {
    const [ci, cj] = celdas[celdas.length - 1];
    const dprev = dirs.length ? dirs[dirs.length - 1] : -1;
    const cand = dprev < 0 ? [0, 1, 2, 3] : [dprev, (dprev + 1) % 4, (dprev + 3) % 4];
    const ops = [];
    for (const d of cand) {
      if ((pend > 0 || pendCaida) && d !== dprev) continue;
      const ni = ci + DIRS[d][0], nj = cj + DIRS[d][1];
      if (!rej.libre(ni, nj) || visit.has(rej.idx(ni, nj))) continue;
      const hc = alt(ci, cj), hn = alt(ni, nj);
      let peso = dprev < 0 ? 1 : d === dprev ? conf.pesoRecto : conf.pesoGiro;
      let accion = null;
      if (pend > 0) { if (Math.abs(hn - pendAlt) > 1e-3) continue; }
      else if (hn > hc + 1e-3) {
        if (pendCaida) continue;
        const k = celdasRampa(hn - hc, rej.c, conf.pendMax), L = celdas.length;
        if (k > conf.maxRampa || L - k < 1) continue;
        let ok = true;
        for (let m = L - k; m < L && ok; m++) if (enRampa[m] || Math.abs(alt(...celdas[m]) - hc) > 1e-3) ok = false;
        for (let m = L - k - 1; m <= L - 2 && ok; m++) if (dirs[m] !== d) ok = false;
        if (!ok) continue;
        accion = { tipo: 'subir', k, h0: hc, h1: hn };
        peso *= conf.pesoSubir;
      } else if (hn < hc - 1e-3) {
        const dh = hc - hn;
        if (dh <= conf.maxCaida + 1e-6 && d === dprev && !pendCaida) { accion = { tipo: 'caida' }; peso *= 1.4; }
        else {
          const k = celdasRampa(dh, rej.c, conf.pendMax);
          if (k > conf.maxRampa) continue;
          accion = { tipo: 'bajar', k, h0: hc, h1: hn };
        }
      }
      ops.push({ d, ni, nj, peso, accion });
    }
    if (!ops.length) break;
    const o = azar.pesado(ops);
    const L = celdas.length;
    celdas.push([o.ni, o.nj]); dirs.push(o.d); visit.add(rej.idx(o.ni, o.nj)); enRampa.push(false);
    if (pendCaida) pendCaida = false;
    if (pend > 0) { pend--; const r = rampas[rampas.length - 1]; if (L <= r.hasta) enRampa[L] = true; }
    if (o.accion?.tipo === 'subir') {
      rampas.push({ desde: L - o.accion.k, hasta: L - 1, h0: o.accion.h0, h1: o.accion.h1 });
      for (let m = L - o.accion.k; m < L; m++) enRampa[m] = true;
    } else if (o.accion?.tipo === 'bajar') {
      rampas.push({ desde: L, hasta: L + o.accion.k - 1, h0: o.accion.h0, h1: o.accion.h1 });
      enRampa[L] = true; pend = o.accion.k; pendAlt = o.accion.h1;
    } else if (o.accion?.tipo === 'caida') { caidas.push(L); pendCaida = true; }
  }
  const n = celdas.length;
  if (n < conf.minLong || pend > 0 || enRampa[n - 1]) return null;
  // una rampa que sube no puede acabar en la última celda (el hoyo va arriba, plano)
  if (rampas.some(r => r.hasta >= n - 1)) return null;
  return { celdas, dirs, rampas, caidas, enRampa, objetivo };
}

function tramosRectos(p) {
  // índices de celdas rectas y planas (sin rampa ni escalón), agrupados en tramos consecutivos
  const n = p.celdas.length, tramos = [];
  let act = [];
  for (let k = 1; k < n - 1; k++) {
    const recta = p.dirs[k - 1] === p.dirs[k] && !p.enRampa[k] && !p.caidas.includes(k);
    if (recta) act.push(k); else { if (act.length) tramos.push(act); act = []; }
  }
  if (act.length) tramos.push(act);
  return tramos;
}

function puntuar(p, rej, conf) {
  const n = p.celdas.length;
  let giros = 0, rectoMax = 0, recto = 0;
  for (let k = 1; k < p.dirs.length; k++) {
    if (p.dirs[k] !== p.dirs[k - 1]) { giros++; recto = 0; } else { recto++; rectoMax = Math.max(rectoMax, recto); }
  }
  const tramos = tramosRectos(p);
  const usos = p.celdas.map(([i, j]) => rej.tipo[rej.idx(i, j)]);
  const mesa = usos.includes('mesa'), meseta = usos.includes('meseta');
  const final = usos[n - 1];
  let pts = -Math.abs(n - conf.largoIdeal) * 1.1;
  pts += Math.min(giros, conf.girosIdeal) * 0.9 - Math.max(0, giros - conf.girosIdeal - 2) * 0.6;
  pts += p.rampas.length * 1.3 + p.caidas.length * 0.8;
  pts += (mesa ? conf.bonusMesa : 0) + (final === 'mesa' ? conf.bonusMesa * 0.6 : 0) + (meseta ? 1.2 : 0);
  pts += Math.min(3, tramos.filter(t => t.length >= 2).length) * 0.8 + Math.min(4, tramos.length) * 0.3;
  pts -= Math.max(0, rectoMax - 4) * 0.8;
  return pts;
}

/**
 * Genera un hoyo. conf: { dificultad 0..2, minLong, maxLong, largoIdeal, girosIdeal, pendMax, maxRampa,
 * maxCaida, pesoRecto, pesoGiro, pesoSubir, bonusMesa, intentos, rasgos: [ids permitidos], nRasgos, estrella }
 */
export function generarHoyo(rej, azar, conf) {
  let mejor = null;
  for (let it = 0; it < conf.intentos; it++) {
    const p = paseo(rej, azar, conf);
    if (!p) continue;
    p.pts = puntuar(p, rej, conf) + azar.r() * 0.4;
    if (!mejor || p.pts > mejor.pts) mejor = p;
  }
  if (!mejor) return null;
  return completar(mejor, rej, azar, conf);
}

function completar(p, rej, azar, conf) {
  const n = p.celdas.length;
  const celdas = p.celdas.map(([i, j], k) => {
    const din = k > 0 ? p.dirs[k - 1] : null, dout = k < n - 1 ? p.dirs[k] : null;
    const tipo = k === 0 ? 'salida' : k === n - 1 ? 'hoyo' : din === dout ? 'recta' : 'curva';
    const idx = rej.idx(i, j);
    return { i, j, din, dout, tipo, alt: rej.alt[idx], apoyo: rej.apoyo[idx], suelo: rej.tipo[idx], rampa: null, caida: p.caidas.includes(k), rasgo: null, pared: [0, 1, 2, 3].map(s => rej.pared[idx * 4 + s]) };
  });
  p.rampas.forEach((r, id) => { for (let k = r.desde; k <= r.hasta; k++) celdas[k].rampa = id; });

  // rasgos
  const tramos = tramosRectos(p);
  const usadas = new Set();
  const rasgos = [];
  const colocar = (id) => {
    const def = RASGOS[id];
    const huecos = [];
    for (const t of tramos) for (let a = 0; a + def.celdas <= t.length; a++) {
      const ks = t.slice(a, a + def.celdas);
      if (ks.some(k => usadas.has(k) || usadas.has(k - 1) && def.celdas > 1)) continue;
      if (ks.some(k => usadas.has(k))) continue;
      // no pegado al hoyo ni a la salida para los obstáculos grandes
      if (['molino', 'loop', 'puente', 'pendulo', 'puertas'].includes(id) && (ks[0] <= 1 && n > 5 || ks[ks.length - 1] >= n - 2 && n > 5)) continue;
      huecos.push(ks);
    }
    if (id === 'tunel') for (let k = 1; k < n - 1; k++) if (celdas[k].din === celdas[k].dout && !usadas.has(k) && !celdas[k].caida) huecos.push([k]);
    if (!huecos.length) return false;
    const ks = azar.elegir(huecos);
    for (const k of ks) { usadas.add(k); celdas[k].rasgo = id; }
    rasgos.push({ id, celdas: ks });
    return true;
  };
  let lista = conf.rasgos.filter(r => r !== conf.estrella);
  lista = azar.barajar(lista);
  if (conf.estrella && conf.rasgos.includes(conf.estrella)) lista.unshift(conf.estrella);
  let puestos = 0;
  for (const id of lista) { if (puestos >= conf.nRasgos) break; if (colocar(id)) puestos++; }

  // forma del green
  const verde = azar.elegir(conf.dificultad === 0 ? ['cuenco', 'plano', 'cuenco'] : conf.dificultad === 1 ? ['plano', 'cuenco', 'volcan'] : ['volcan', 'plano', 'volcan']);

  // par
  let giros = 0; for (let k = 1; k < p.dirs.length; k++) if (p.dirs[k] !== p.dirs[k - 1]) giros++;
  let extra = n / 6 + giros / 4 + p.rampas.length * 0.5 + p.caidas.length * 0.2;
  for (const r of rasgos) extra += { molino: 0.5, loop: 0.6, puente: 0.6, pendulo: 0.4, puertas: 0.4, arena: 0.3, postes: 0.2, ondas: 0.1, tunel: 0.1 }[r.id] || 0;
  if (verde === 'volcan') extra += 0.4;
  const par = Math.max(2, Math.min(5, Math.round(1.2 + extra)));

  return { celdas, rampas: p.rampas, rasgos, verde, par, giros, dificultad: conf.dificultad };
}

/** Configuración del generador según modo, dificultad y tamaño disponible. */
export function confGenerador({ modo, dificultad, libres, indice, total, estrella }) {
  const rm = modo === 'ar';
  const progreso = total > 1 ? indice / (total - 1) : 0.5;
  const base = rm ? Math.min(14, Math.max(5, Math.round(libres * 0.42))) : 11;
  const largo = Math.round(base * (0.75 + 0.2 * dificultad + 0.25 * progreso));
  const rasgos = ['postes', 'arena', 'ondas', 'tunel', 'molino', 'pendulo', 'puertas', 'puente'];
  if (dificultad >= 1) rasgos.push('loop');
  return {
    dificultad, intentos: 260,
    minLong: Math.max(3, Math.round(largo * 0.6)), maxLong: Math.max(4, Math.round(largo * 1.25)), largoIdeal: largo,
    girosIdeal: 2 + dificultad + (rm ? 0 : 1),
    pendMax: rm ? 0.46 : 0.36, maxRampa: rm ? 5 : 3, maxCaida: rm ? 0.11 : 0.12,
    pesoRecto: 2.2 - 0.4 * dificultad, pesoGiro: 1, pesoSubir: rm ? 3 : 1.6, bonusMesa: rm ? (dificultad === 0 ? 1.5 : 4) : 0,
    rasgos, estrella,
    nRasgos: (rm ? 1 : 2) + dificultad + (progreso > 0.6 ? 1 : 0) - (indice === 0 ? 1 : 0),
  };
}
