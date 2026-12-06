// Comprobador de hoyos: en un mundo Rapier aparte (misma física que el juego: calle, bandas, molinos…)
// juega cada hoyo con un «golfista» voraz: en cada golpe prueba varias direcciones (hacia puntos de la
// línea central más adelante y al hoyo) y varias fuerzas, simula hasta que la bola para y se queda con el
// golpe que más avanza por el recorrido. Si mete la bola, el hoyo es completable; da también los golpes.
import * as THREE from 'three';
import { mundoAparte } from './mundo.js';
import { masCercana, fueraDelRecorrido } from './trazado.js';
import { R_BOLA, R_COPA } from './construir.js';

const H = 1 / 120;
let ultimaPausa = 0;
export const estadisticas = { pasos: 0, ms: 0 };

export async function comprobarRecorrido(R, rec, obtener, { maxGolpes = 10, maxMs = 45000, hoyos = null, log = true } = {}) {
  const res = [];
  const lista = hoyos || rec.hoyos.map((_, k) => k);
  for (const k of lista) {
    const C = obtener(k);
    const t0 = performance.now();
    const r = await comprobarHoyo(R, C, rec.hoyos[k], { maxGolpes, maxMs });
    r.hoyo = k + 1; r.par = rec.hoyos[k].def.par; r.ms = Math.round(performance.now() - t0);
    r.rasgos = rec.hoyos[k].def.rasgos.map(x => x.id).join(',');
    res.push(r);
    if (log) console.log(`hoyo ${r.hoyo}: ${r.ok ? 'OK en ' + r.golpes : 'NO completado'} (par ${r.par}) [${r.rasgos}] ${r.ms} ms` + (r.ok ? '' : ' ' + r.traza.map(t => `${t.resultado}:${t.v}:${t.s}`).join(' ')));
  }
  return res;
}

export async function comprobarHoyo(R, C, hoyo, { maxGolpes = 10, maxMs = 45000 } = {}) {
  const tIni = performance.now();
  const sim = mundoAparte(R, C);
  const { mundo, mh, bola } = sim;
  const ms = C.muestras.filter(m => !m.bucle);
  const sFin = ms[ms.length - 1].s;
  const copa = C.copa.pos;
  let t = 0;
  const progreso = p => { const c = masCercana(ms, p.x, p.z); return c ? c.s - Math.max(0, c.d - 0.5) : 0; };

  function simular(desde, v, t0) {
    bola.colocar(desde); t = t0;
    bola.golpear(v);
    const p = new THREE.Vector3();
    for (let n = 0; n < 120 * 16; n++) {
      t += H; mh.cinematicosA(t); bola.paso(H, mh); mundo.step(); estadisticas.pasos++;
      bola.posicion(p);
      if (Math.hypot(p.x - copa.x, p.z - copa.z) < R_COPA - 0.002 && p.y < copa.y - R_BOLA * 0.5) return { r: 'hoyo', p, t };
      if (bola.zona === 'agua') return { r: 'agua', p, t };
      if (p.y < C.yMin - 0.3) return { r: 'fuera', p, t };
      if (bola.quieta > 0.35) return { r: fueraDelRecorrido(C.muestras, p) ? 'fuera' : 'quieta', p, t };
    }
    return { r: fueraDelRecorrido(C.muestras, p) ? 'fuera' : 'quieta', p, t };
  }

  let pos = C.salida.clone(), tReloj = 0, golpes = 0, ok = false;
  const traza = [];
  const vels = [0.8, 1.4, 2.2, 3.2, 4.4, 5.8];
  while (golpes < maxGolpes && !ok && performance.now() - tIni < maxMs) {
    golpes++;
    const s0 = progreso(pos);
    const metas = [copa.clone()];
    for (const ds of [0.4, 0.7, 1.0, 1.5, 2.1, 2.8, 3.6]) {
      const m = ms.find(x => x.s >= s0 + ds * hoyo.rej.c);
      if (m) metas.push(m.p.clone());
    }
    // además: a lo largo de la tangente local (y algo hacia el centro), útil pegado a una banda
    const cerca = masCercana(ms, pos.x, pos.z);
    if (cerca?.m) {
      const Tm = cerca.m.T, haciaC = cerca.m.p.clone().sub(pos); haciaC.y = 0;
      metas.push(pos.clone().addScaledVector(Tm, 1));
      if (haciaC.length() > 0.02) metas.push(pos.clone().addScaledVector(Tm, 1).addScaledVector(haciaC.normalize(), 0.25));
    }
    let mejor = null;
    for (const meta of metas) {
      const dir = meta.clone().sub(pos); dir.y = 0; if (dir.lengthSq() < 1e-6) continue; dir.normalize();
      for (const off of meta === metas[0] ? [0, -0.1, 0.1] : [0]) {
        const d = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), off);
        const dCopa = Math.hypot(pos.x - copa.x, pos.z - copa.z);
        const vs = meta === metas[0] && dCopa < 1.5 ? [0.22, 0.32, 0.45, 0.6, 0.8, 1.0, 1.2, 1.5, 1.9, 2.6, 3.4] : vels;
        for (const v of vs) {
          const r = simular(pos, d.clone().multiplyScalar(v), tReloj);
          let pts;
          if (r.r === 'hoyo') pts = 1e9;
          else if (r.r !== 'quieta') pts = -1e9;
          else pts = progreso(r.p) - r.p.distanceTo(copa) * 0.05;
          if (!mejor || pts > mejor.pts) mejor = { pts, r: r.r, p: r.p.clone(), t: r.t, v, meta };
          if (r.r === 'hoyo') break;
        }
        if (mejor?.r === 'hoyo') break;
      }
      if (mejor?.r === 'hoyo') break;
      if (performance.now() - ultimaPausa > 1500) { await new Promise(res => setTimeout(res, 0)); ultimaPausa = performance.now(); }
    }
    traza.push({ golpe: golpes, resultado: mejor?.r, v: mejor?.v, s: mejor ? +progreso(mejor.p).toFixed(2) : null, p: mejor ? mejor.p.toArray().map(x => +x.toFixed(3)) : null });
    if (!mejor || mejor.pts <= -1e9) { golpes++; continue; }
    if (mejor.r === 'hoyo') { ok = true; break; }
    pos = mejor.p.clone(); tReloj = mejor.t;
  }
  sim.liberar();
  return { ok, golpes: ok ? golpes : null, traza, largo: +sFin.toFixed(2) };
}
