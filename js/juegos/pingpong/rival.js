// Rival IA: predice la trayectoria con el mismo integrador que la pelota, elige un punto de golpeo según
// su estilo, se mueve con límites humanos (tiempo de reacción, velocidad y aceleración máximas), golpea con
// efecto y colocación y comete errores (más cuanto más difícil es la bola que le llega).
import * as THREE from 'three';
import * as F from './fisica.js';
import { brazoIK } from './modelos.js';

const NIVELES = {
  facil: { reaccion: 0.3, vmax: 2.4, amax: 11, errPos: 0.03, pErr: 0.2, vel: 0.72, giro: 0.6, punteria: 0.3 },
  normal: { reaccion: 0.22, vmax: 3.2, amax: 15, errPos: 0.02, pErr: 0.11, vel: 0.85, giro: 0.8, punteria: 0.55 },
  dificil: { reaccion: 0.16, vmax: 4.0, amax: 19, errPos: 0.012, pErr: 0.055, vel: 1.0, giro: 1.0, punteria: 0.8 },
  pro: { reaccion: 0.11, vmax: 4.8, amax: 25, errPos: 0.006, pErr: 0.025, vel: 1.12, giro: 1.2, punteria: 0.95 },
};
const ALCANCE = 0.095;     // distancia bola–centro de la hoja para darle
const SWING = 0.14;        // s de golpe (desde la preparación hasta el impacto)
const PREP = 0.22;         // m de recorrido de preparación antes del impacto
const al = (a, b) => a + Math.random() * (b - a);
const gauss = () => { let s = 0; for (let i = 0; i < 4; i++) s += Math.random(); return (s - 2) / 0.577; };

export class Rival {
  constructor(visual, pala) {
    this.visual = visual; this.pala = pala;
    this.p = new THREE.Vector3(-0.25, F.TY + 0.25, -1.75); this.v = new THREE.Vector3();
    this.cuerpoX = 0; this.cuerpoZ = -2.05;
    this.plan = null; this.inclina = 0; this.giroPala = 0;
    this.config('normal', 'equilibrado');
    this.saque = null;
    this.ultimo = null;   // info del último golpe (depuración)
  }
  config(dificultad, estilo) { this.n = NIVELES[dificultad] || NIVELES.normal; this.estilo = estilo; }
  get zBase() { return this.estilo === 'defensivo' ? -2.15 : this.estilo === 'atacante' ? -1.72 : -1.9; }

  reiniciar() { this.plan = null; this.saque = null; this.p.set(-0.25, F.TY + 0.25, this.zBase); this.v.set(0, 0, 0); this.cuerpoX = 0; }

  /** Tras un golpe del jugador: predice y planifica. jugadorX = posición x de la pala del jugador (para abrir ángulos). */
  planificar(bola, t, jugadorX = 0, esSaque = false) {
    const pr = F.predecir(bola, { tMax: 2.6, maxMesa: 3 });
    const botes = pr.eventos.filter(e => e.tipo === 'mesa');
    const b0 = botes[0];
    // tiene que botar primero en el campo del jugador si es saque; buscamos el primer bote en nuestro campo
    const iR = botes.findIndex(e => e.lado === 'R');
    if (iR !== (esSaque ? 1 : 0) || (esSaque && b0.lado !== 'J')) { this.plan = { nada: true, t0: t }; return; }
    const bR = botes[iR], sig = botes[iR + 1];
    const tFin = sig ? sig.t : 9;
    const est = this.estilo;
    const yObj = est === 'defensivo' ? F.TY + 0.12 : est === 'atacante' ? F.TY + 0.32 : F.TY + 0.24;
    const zObj = est === 'defensivo' ? -2.25 : est === 'atacante' ? -1.55 : -1.8;
    let mejor = null, mejorS = -Infinity;
    for (const m of pr.muestras) {
      if (m.t <= bR.t + 0.03 || m.t >= tFin) continue;
      if (m.z > -1.25 || m.z < -2.8 || m.y < F.TY + 0.04 || m.y > F.TY + 0.8 || Math.abs(m.x) > 1.3) continue;
      const tDisp = m.t - this.n.reaccion - SWING * 0.5;
      const dist = Math.hypot(m.x - this.p.x, m.y - this.p.y, m.z - this.p.z);
      const tNec = dist / this.n.vmax + this.n.vmax / this.n.amax * 0.5;
      const llega = tDisp >= tNec;
      const s = -Math.abs(m.y - yObj) * 3 - Math.abs(m.z - zObj) * 1.2 - (llega ? 0 : 10 + (tNec - tDisp) * 20);
      if (s > mejorS) { mejorS = s; mejor = { ...m, llega }; }
    }
    if (!mejor) { this.plan = { nada: true, t0: t }; return; }
    const e = this.n.errPos;
    const err = new THREE.Vector3(gauss() * e, gauss() * e, gauss() * e * 0.5);
    // dirección del golpe según el giro que llega y el estilo
    const giroIn = Math.hypot(...bola.w) / (2 * Math.PI), velIn = Math.hypot(bola.v[0], bola.v[2]);
    const corta = est === 'defensivo' || (est === 'equilibrado' && this._llegaCortada(bola) && Math.random() < 0.5);
    this.plan = {
      t0: t, tGolpe: t + mejor.t, punto: new THREE.Vector3(mejor.x, mejor.y, mejor.z).add(err), llega: mejor.llega,
      dir: new THREE.Vector3(0, corta ? -0.45 : 0.55, 1).normalize(), corta, hecho: false,
      dificultad: Math.max(0, (velIn - 7) * 0.02) + Math.max(0, giroIn - 25) * 0.003,
      jugadorX,
    };
  }
  _llegaCortada(bola) {
    // cortado relativo a su dirección: ω · (ŷ × d) < 0
    const dx = bola.v[0], dz = bola.v[2], n = Math.hypot(dx, dz) || 1;
    return (bola.w[0] * dz / n - bola.w[2] * dx / n) < -60;
  }
  cancelar() { this.plan = null; }

  /** Se llama en cada subpaso: si la bola está en la hoja en el momento del plan, la devuelve. */
  probarGolpe(bola, t) {
    const pl = this.plan;
    if (!pl || pl.nada || pl.hecho) return false;
    if (t > pl.tGolpe + 0.08) { pl.hecho = true; return false; }
    if (Math.abs(t - pl.tGolpe) > 0.06) return false;
    if (!pl.preparado && this.p.distanceTo(pl.punto) > 0.07) return false;
    pl.bloqueo = !pl.preparado;
    const d = Math.hypot(bola.p[0] - pl.punto.x, bola.p[1] - pl.punto.y, bola.p[2] - pl.punto.z);
    if (d > ALCANCE) return false;
    pl.hecho = true;
    this._devolver(bola, pl);
    return true;
  }

  _devolver(bola, pl) {
    const n = this.n, est = this.estilo;
    const alta = bola.p[1] > F.TY + 0.42;
    let vh, s, ly = 0, zObj;
    if (pl.bloqueo) { vh = al(4.5, 6); s = al(20, 80); zObj = al(0.7, 1.1); }
    else if (pl.corta) { vh = al(4.6, 6.2); s = -al(140, 240); zObj = al(0.75, 1.2); }
    else if (est === 'atacante' || alta) { vh = alta ? al(11, 13.5) : al(8.5, 11); s = alta ? al(60, 120) : al(200, 330); zObj = al(0.8, 1.22); }
    else { vh = al(6.5, 8.5); s = al(110, 220); zObj = al(0.7, 1.2); }
    vh *= n.vel; s *= n.giro;
    if (Math.random() < 0.25 * n.giro) ly = al(-90, 90);
    // colocación: los buenos abren ángulos lejos de la pala del jugador
    const lejos = -Math.sign(pl.jugadorX || (Math.random() - 0.5));
    let x = Math.random() < n.punteria ? lejos * al(0.35, 0.65) : al(-0.45, 0.45);
    const obj = { x: F.clamp(x, -0.68, 0.68), z: zObj };
    const p = bola.p;
    const dx = obj.x - p[0], dz = obj.z - p[2];
    const w = F.giro(dx, dz, s, ly);
    let v = F.apuntarFlexible(p, w, obj, vh) || [dx * 0.4, 1.6, 5.5];
    // errores: más probables con bolas difíciles
    const pErr = n.pErr + pl.dificultad + (pl.bloqueo ? 0.08 : 0);
    let fallo = null;
    if (Math.random() < pErr) {
      const r = Math.random();
      if (r < 0.4) { v[1] -= al(0.5, 1.1); fallo = 'red'; }
      else if (r < 0.75) { v = v.map(c => c * al(1.1, 1.2)); v[1] += al(0.2, 0.5); fallo = 'larga'; }
      else { const a = (Math.random() < 0.5 ? -1 : 1) * al(0.14, 0.22), c = Math.cos(a), sn = Math.sin(a); v = [v[0] * c + v[2] * sn, v[1], -v[0] * sn + v[2] * c]; fallo = 'ancha'; }
    }
    bola.v[0] = v[0]; bola.v[1] = v[1]; bola.v[2] = v[2];
    bola.w[0] = w[0]; bola.w[1] = w[1]; bola.w[2] = w[2];
    this.ultimo = { vh, rps: Math.abs(s) / 6.283, corta: pl.corta, fallo, obj };
  }

  /** Saque del rival: devuelve una posición de lanzamiento y prepara la solución (cálculo pesado aquí). */
  prepararSaque(dificultad) {
    const x = al(-0.45, 0.1), p0 = [x, F.TY + 0.12, -1.52];
    // la bola sube y baja: la golpea al caer a ~10 cm sobre la mesa
    const vyLanz = 2.3, tCae = (vyLanz + Math.sqrt(vyLanz * vyLanz - 2 * F.G * 0.06)) / F.G;
    const pg = [x, F.TY + 0.18, -1.52];
    const tipos = dificultad === 'facil' ? ['plano', 'cortado'] : ['cortado', 'liftado', 'lateral', 'cortado'];
    const tipo = tipos[Math.floor(Math.random() * tipos.length)];
    const obj = { x: al(-0.5, 0.5), z: al(0.6, 1.1) };
    const dx = obj.x - x, dz = obj.z + 1.52;
    const k = { facil: 0.5, normal: 0.8, dificil: 1, pro: 1.2 }[dificultad] || 0.8;
    const w = tipo === 'cortado' ? F.giro(dx, dz, -220 * k) : tipo === 'liftado' ? F.giro(dx, dz, 180 * k) : tipo === 'lateral' ? F.giro(dx, dz, -80 * k, (Math.random() < 0.5 ? -1 : 1) * 220 * k) : [0, 0, 0];
    let v = F.apuntarSaque(pg, w, obj);
    let wf = w;
    if (!v) { wf = [0, 0, 0]; v = F.apuntarSaque(pg, wf, { x: 0, z: 0.9 }) || [0, -1.5, 5.5]; }
    this.saque = { p0, pg, tCae, v, w: wf, tipo, vyLanz };
    return this.saque;
  }

  /** Movimiento de la pala y del cuerpo; llamar una vez por fotograma. */
  actualizar(dt, t, bola) {
    const pl = this.plan, n = this.n;
    const reposo = new THREE.Vector3(-0.22 + this.cuerpoX * 0.3, F.TY + 0.22, this.zBase + 0.25);
    let obj = reposo, directo = false;
    if (this.saque && this.saque.fase) {
      // saque: la pala espera a la derecha de la bola y barre hacia delante al golpear
      const s = this.saque, pg = new THREE.Vector3(...s.pg);
      const dir = new THREE.Vector3(s.v[0], 0, s.v[2]).normalize();
      if (s.fase === 'golpe') obj = pg.clone().addScaledVector(dir, Math.min(0.25, (t - s.tGolpe) * 2));
      else obj = pg.clone().addScaledVector(dir, -0.22).add(new THREE.Vector3(0, 0.05, 0));
      directo = s.fase === 'golpe';
    } else if (pl && !pl.nada && t >= pl.t0 + n.reaccion) {
      const tg = pl.tGolpe;
      if (t < tg - SWING) obj = pl.punto.clone().addScaledVector(pl.dir, -PREP);
      else if (t <= tg + 0.25) {
        // golpe: barrido por el punto de impacto a velocidad de golpe real
        if (!pl.evaluado && t >= tg - SWING) pl.evaluado = true, pl.preparado = this.p.distanceTo(pl.punto.clone().addScaledVector(pl.dir, -PREP)) < 0.16;
        if (pl.preparado) { const f = (t - tg) / SWING; obj = pl.punto.clone().addScaledVector(pl.dir, PREP * Math.max(-1, Math.min(1.4, f))); directo = true; }
        else obj = pl.punto;
      } else if (pl.hecho) this.plan = null;
    }
    if (directo) { this.v.subVectors(obj, this.p).divideScalar(Math.max(dt, 1e-3)); this.p.copy(obj); }
    else {
      // frenada óptima (bang-bang) con velocidad y aceleración máximas: llega rápido sin pasarse
      const ultimo = pl && !pl.nada && pl.evaluado && !pl.preparado;     // golpe corto a la desesperada
      const vmax = n.vmax * (ultimo ? 1.6 : 1), amax = n.amax * (ultimo ? 1.6 : 1);
      const dif = obj.clone().sub(this.p), dist = dif.length();
      const des = dist > 1e-4 ? dif.multiplyScalar(Math.min(vmax, Math.sqrt(2 * amax * dist) * 0.9, dist / Math.max(dt, 1e-3)) / dist) : dif.set(0, 0, 0);
      const acc = des.sub(this.v); const am = amax * dt * 1.5;
      if (acc.length() > am) acc.setLength(am);
      this.v.add(acc); this.p.addScaledVector(this.v, dt);
    }
    // cuerpo: se coloca para que la pala quede a su derecha (−X) y por delante
    const fx = this.p.x + 0.3, fz = Math.min(this.p.z - 0.32, this.zBase);
    this.cuerpoX += (F.clamp(fx, -1.4, 1.4) - this.cuerpoX) * Math.min(1, dt * 6);
    this.cuerpoZ += (fz - this.cuerpoZ) * Math.min(1, dt * 4);
    this._pose(dt, t, bola);
  }

  _pose(dt, t, bola) {
    const vis = this.visual, u = vis.userData;
    vis.position.set(this.cuerpoX, 0, this.cuerpoZ);
    u.cuerpo.rotation.z = -this.v.x * 0.03;
    u.cuerpo.rotation.x = 0.15 + Math.max(0, (F.TY + 0.3 - this.p.y)) * 0.6;   // se agacha a por bolas bajas
    // mira a la bola
    if (bola) { u.cabeza.rotation.y = F.clamp(Math.atan2(bola.p[0] - vis.position.x, bola.p[2] - vis.position.z), -1, 1) * 0.6; u.cabeza.rotation.x = -F.clamp(bola.p[1] - 1.6, -0.6, 0.4) * 0.6; }
    // pala: cara de derecho hacia el jugador (+Z), cerrada al liftar, abierta al cortar
    const pl = this.plan;
    const abierta = (pl && pl.corta) || (this.saque && this.saque.tipo === 'cortado') ? 0.55 : -0.35;
    this.inclina += (abierta - this.inclina) * Math.min(1, dt * 8);
    this.pala.position.copy(this.p);
    this.pala.rotation.set(this.inclina, 0, 0.5 - this.v.x * 0.05);
    this.pala.updateMatrix();
    // brazo por IK hasta el mango (13 cm bajo el centro de la hoja, en el marco de la pala)
    const mango = new THREE.Vector3(0, -0.13, 0).applyEuler(this.pala.rotation).add(this.p).sub(vis.position);
    const hombro = new THREE.Vector3(-0.21, 1.42, 0).applyEuler(u.cuerpo.rotation);
    brazoIK(vis, hombro, mango, new THREE.Vector3(-0.6, -1, -0.4).normalize());
  }
}
