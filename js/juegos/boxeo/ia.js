// IA y animación procedural del rival: desplazamiento con distancia de combate, guardia que baja con el
// cansancio, reacciones defensivas (bloqueo, esquiva lateral, agacharse, echarse atrás) con tiempo de
// reacción según la dificultad, combinaciones con telegrafía (amago visible antes de soltar), golpes
// recibidos (gesto, tambaleo), caída a la lona, levantarse, descanso entre asaltos y KO.
import * as THREE from 'three';
import { clamp, lerp, suave, azar, elegir } from './util.js';

export const DIFICULTAD = {
  facil: { reaccion: 0.34, pDef: 0.22, agresividad: 0.35, velocidad: 0.82, dano: 0.6, resistencia: 1.35, amago: 0.42, aguante: 0.8 },
  normal: { reaccion: 0.23, pDef: 0.42, agresividad: 0.55, velocidad: 1.0, dano: 1.0, resistencia: 1.0, amago: 0.28, aguante: 1 },
  dificil: { reaccion: 0.16, pDef: 0.6, agresividad: 0.75, velocidad: 1.12, dano: 1.3, resistencia: 0.85, amago: 0.2, aguante: 1.15 },
  campeon: { reaccion: 0.11, pDef: 0.75, agresividad: 0.9, velocidad: 1.25, dano: 1.55, resistencia: 0.7, amago: 0.14, aguante: 1.3 },
};
export const ESTILO = {
  equilibrado: { distancia: 0.72, combos: 1, defensa: 1, esquiva: 0.35 },
  fajador: { distancia: 0.62, combos: 1.4, defensa: 0.75, esquiva: 0.2 },
  estilista: { distancia: 0.82, combos: 0.8, defensa: 1.2, esquiva: 0.6 },
};

// golpes: lado (I = izquierda/adelantada, D = derecha), forma, duración base del tramo de golpe
const GOLPES = {
  jab: { lado: 'I', forma: 'recto', dur: 0.13, dano: 5, giro: 0.18, paso: 0.1 },
  cross: { lado: 'D', forma: 'recto', dur: 0.17, dano: 9, giro: 0.55, paso: 0.08 },
  ganchoI: { lado: 'I', forma: 'gancho', dur: 0.2, dano: 10, giro: 0.6, paso: 0.03 },
  ganchoD: { lado: 'D', forma: 'gancho', dur: 0.21, dano: 10, giro: 0.6, paso: 0.03 },
  upperD: { lado: 'D', forma: 'upper', dur: 0.19, dano: 11, giro: 0.35, paso: 0.05 },
  upperI: { lado: 'I', forma: 'upper', dur: 0.19, dano: 10, giro: 0.3, paso: 0.05 },
  cuerpoD: { lado: 'D', forma: 'cuerpo', dur: 0.18, dano: 7, giro: 0.45, paso: 0.06 },
  cuerpoI: { lado: 'I', forma: 'gancho', dur: 0.2, dano: 7, giro: 0.5, paso: 0.03, cuerpo: true },
};
const COMBOS = [['jab'], ['jab'], ['jab', 'cross'], ['jab', 'jab', 'cross'], ['jab', 'cross', 'ganchoI'], ['cross', 'ganchoI'],
  ['jab', 'cuerpoD'], ['cuerpoI', 'ganchoI'], ['upperD', 'ganchoI'], ['jab', 'cross', 'ganchoI', 'cross'], ['ganchoD'], ['jab', 'upperD']];

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3(), _q = new THREE.Quaternion();

export class IA {
  constructor(R, { dificultad = 'normal', estilo = 'equilibrado', contraataca = true } = {}) {
    this.R = R;
    this.ajustar(dificultad, estilo, contraataca);
    this.salud = 100; this.aguante = 100; this.conciencia = 100;
    this.estado = 'pelea';         // pelea | descanso | caido | levantando | ko | quieto
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.yaw = 0;
    this.centro = new THREE.Vector3(); this.radio = 2.2; this.esquina = null;
    this.circulo = 1; this.proxCambio = 2; this.proxAtaque = 1.5;
    this.golpe = null; this.cola = [];
    this.reaccion = null; this.amenazas = { izq: { decidida: false }, der: { decidida: false } };
    this.aturdido = 0; this.tambaleo = new THREE.Vector3(); this.higado = 0;
    this.caidaT = 0; this.caidaVel = 0; this.caidas = 0; this.caidasAsalto = 0; this.sudor = 0.05;
    this.guantes = { I: new THREE.Vector3(), D: new THREE.Vector3() }; this.guantesV = { I: new THREE.Vector3(), D: new THREE.Vector3() };
    this.iniciado = false; this.t = 0;
    this.eventos = { lanzar: null, caer: null, paso: null };
    // muelles de postura
    this.m = { agachar: 0, inclinar: 0, lateral: 0, giro: 0, dx: 0, dz: 0 };
    this.mv = { agachar: 0, inclinar: 0, lateral: 0, giro: 0, dx: 0, dz: 0 };
  }
  ajustar(dificultad, estilo, contraataca) {
    this.d = DIFICULTAD[dificultad] || DIFICULTAD.normal;
    this.e = ESTILO[estilo] || ESTILO.equilibrado;
    this.contraataca = contraataca;
  }
  get cansancio() { return clamp(1 - this.aguante / 100, 0, 1) * 0.8 + clamp(1 - this.conciencia / 100, 0, 1) * 0.3; }
  get atacando() { return !!this.golpe && (this.golpe.fase === 'amago' || this.golpe.fase === 'golpe'); }
  get enGolpe() { return !!this.golpe && this.golpe.fase === 'golpe'; }

  colocar(pos, yaw) { this.pos.copy(pos); this.yaw = yaw; this.vel.set(0, 0, 0); this.R.colocar(pos, yaw); this.iniciado = false; }

  // ---------------- entrada desde el juego ----------------
  /** El jugador conecta: D daño de salud, k factor de conciencia, dir (mundo), zona. */
  recibir(D, k, dir, zona) {
    const r = this.d.resistencia;
    this.salud = Math.max(0, this.salud - D * 0.55 * r);
    this.conciencia -= D * k * 1.15 * r;
    this.aguante = Math.max(0, this.aguante - D * 0.25);
    this.R.gesto = Math.min(1, this.R.gesto + 0.4 + D / 25);
    if (zona === 'higado') { this.aguante = Math.max(0, this.aguante - D * 1.6); if (D > 12 && Math.random() < 0.5) this.higado = 1.2; }
    if (zona === 'cuerpo') this.aguante = Math.max(0, this.aguante - D * 0.8);
    // un golpe fuerte interrumpe su ataque
    if (this.golpe && D > 7 && this.golpe.fase !== 'vuelta') this._vuelta();
    if (D > 10 || this.conciencia < 40) { this.aturdido = Math.max(this.aturdido, 0.4 + D / 30 + (this.conciencia < 40 ? 1 : 0)); this.tambaleo.copy(dir).setY(0).multiplyScalar(0.25 + D / 60); }
    // retrocede por el impulso
    this.vel.addScaledVector(_v.copy(dir).setY(0), 0.15 + D * 0.03);
    if (this.conciencia <= 0 && this.estado === 'pelea') this.caer(dir);
  }
  bloqueado(dir) { this.aguante = Math.max(0, this.aguante - 1.5); this.vel.addScaledVector(_v.copy(dir).setY(0), 0.12); }
  /** Su golpe conecta (o se bloquea): vuelve a la guardia. */
  impacto() { if (this.golpe && this.golpe.fase === 'golpe') { this.golpe.conectado = true; this._vuelta(); } }

  caer(dir) {
    this.estado = 'caido'; this.golpe = null; this.cola = []; this.reaccion = null;
    this.caidas++; this.caidasAsalto++;
    // hacia dónde cae: atrás si el golpe viene de delante; a veces de lado
    const loc = _v.copy(dir); this.R.base.worldToLocal(loc.add(this.R.base.getWorldPosition(_w)));
    this.R.pose.caidaDir = 1; this.R.pose.caidaLado = clamp(-loc.x * 0.5, -0.35, 0.35);
    this.caidaT = 0; this.caidaVel = 0; this.R.pose.caida = 0; this.tocoLona = false;
  }
  levantarse() { if (this.estado === 'caido') { this.estado = 'levantando'; this.levT = 0; } }
  noqueado() { this.estado = 'ko'; }
  descanso(esquina) { this.estado = 'descanso'; this.golpe = null; this.cola = []; this.reaccion = null; this.esquina = esquina?.clone() || null; }
  pelear() { if (this.estado !== 'ko') this.estado = 'pelea'; this.caidasAsalto = 0; this.proxAtaque = 1.2; }
  recuperarDescanso() {
    this.aguante = Math.min(100, this.aguante + 45); this.conciencia = Math.min(100, Math.max(this.conciencia, 60) + 30);
    this.salud = Math.min(100, this.salud + 6); this.sudor = Math.max(0.15, this.sudor - 0.35);
  }

  // ---------------- cada fotograma ----------------
  /** jug: { cabeza: Vector3, manos: [{pos, vel}], suelo } */
  actualizar(dt, t, jug) {
    this.t = t;
    const R = this.R, P = R.pose, d = this.d;
    const cans = this.cansancio;
    P.cansancio = cans;
    P.mira.copy(jug.cabeza);
    // recuperación
    if (this.estado === 'pelea' || this.estado === 'descanso') {
      const tope = 40 + this.salud * 0.6;
      this.conciencia = Math.min(tope, this.conciencia + dt * (this.estado === 'descanso' ? 14 : 5));
      this.aguante = Math.min(100, this.aguante + dt * (this.golpe ? 0.5 : this.estado === 'descanso' ? 6 : 3.2) * d.aguante);
      this.sudor = Math.min(1, this.sudor + dt * (this.estado === 'pelea' ? 0.004 + 0.01 * cans : -0.004));
    }
    this.aturdido = Math.max(0, this.aturdido - dt);
    this.higado = Math.max(0, this.higado - dt * 0.35);
    R.piel.sudor(this.sudor);

    // ---- objetivo de posición ----
    const objetivoPos = _u.copy(this.pos);
    const aJug = _v.copy(jug.cabeza).setY(0).sub(_w.copy(this.pos).setY(0));
    const dist = aJug.length() || 1; aJug.divideScalar(dist);
    let velObj = new THREE.Vector3();
    if (this.estado === 'pelea') {
      this.proxCambio -= dt;
      if (this.proxCambio <= 0) { this.circulo = Math.random() < 0.5 ? -1 : 1; if (Math.random() < 0.3) this.circulo = 0; this.proxCambio = azar(1.2, 3.5); }
      const ideal = this.golpe ? this.e.distancia - 0.1 : this.e.distancia + (cans > 0.6 ? 0.12 : 0) + (this.aturdido > 0 ? 0.15 : 0);
      const radial = clamp((dist - ideal) * 3.2, -1.2, 1.2);
      velObj.copy(aJug).multiplyScalar(radial);
      // girar alrededor del jugador, pero sin salirse de su campo de visión (±30° de hacia donde mira)
      let circ = this.circulo;
      if (jug.adelante) {
        const lado = -aJug.x * jug.adelante.z + aJug.z * jug.adelante.x;     // <0: el rival está a la derecha del jugador
        const frente = -(aJug.x * jug.adelante.x + aJug.z * jug.adelante.z); // coseno del ángulo
        if (frente < 0.87) circ = lado > 0 ? -1 : 1;                        // vuelve hacia el frente
        if (frente < 0.5) circ *= 2.2;
      }
      const lateral = new THREE.Vector3(-aJug.z, 0, aJug.x).multiplyScalar(circ * 0.35 * (1 - cans * 0.6));
      velObj.add(lateral);
      if (this.aturdido > 0) velObj.add(_w.copy(this.tambaleo).multiplyScalar(Math.sin(t * 5) * 1.5)).multiplyScalar(0.7);
      velObj.multiplyScalar(d.velocidad * (1 - 0.35 * cans));
      if (this.golpe?.fase === 'golpe') velObj.addScaledVector(aJug, this.golpe.def.paso / this.golpe.dur * 0.6);
    } else if (this.estado === 'descanso' && this.esquina) {
      const a = _w.copy(this.esquina).sub(this.pos).setY(0); const l = a.length();
      if (l > 0.05) velObj.copy(a).multiplyScalar(Math.min(0.7, l * 1.5) / l);
    }
    if (this.estado === 'pelea' || this.estado === 'descanso') {
      this.vel.lerp(velObj, 1 - Math.exp(-dt * 6));
      this.pos.addScaledVector(this.vel, dt);
      // no meterse dentro del jugador
      const dd = _w.copy(this.pos).setY(0).sub(_u.copy(jug.cabeza).setY(0));
      const ld = dd.length();
      if (ld < 0.5) this.pos.addScaledVector(ld > 1e-4 ? dd.divideScalar(ld) : dd.set(0, 0, -1), 0.5 - ld);
      // dentro de la zona (ring o habitación)
      const c = _w.copy(this.pos).sub(this.centro).setY(0);
      if (c.length() > this.radio) this.pos.copy(this.centro).add(c.setLength(this.radio)).setY(this.centro.y);
      // mira al jugador
      const yawObj = Math.atan2(aJug.x, aJug.z);
      let dy = yawObj - this.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      this.yaw += dy * Math.min(1, dt * (this.estado === 'descanso' ? 2 : 8));
    }
    R.base.position.copy(this.pos); R.base.rotation.y = this.yaw;
    R.base.updateMatrixWorld(true);

    // ---- defensa ----
    if (this.estado === 'pelea') this._defensa(dt, jug);
    // ---- ataque ----
    if (this.estado === 'pelea' && this.contraataca) this._ataque(dt, jug, dist);

    // ---- postura ----
    const obj = { agachar: 0.12 + 0.1 * cans, inclinar: 0.12, lateral: 0, giro: -0.12, dx: 0, dz: 0 };
    let rebote = 0.011 * Math.sin(t * Math.PI * 2 * 1.55) * (1 - cans) * (this.estado === 'pelea' ? 1 : 0.2);
    if (this.estado === 'descanso') { obj.agachar = 0.05; obj.inclinar = 0.04 + 0.12 * cans; obj.giro = 0; }
    const r = this.reaccion;
    if (r) {
      r.t += dt;
      const k = r.t < r.ent ? suave(0, r.ent, r.t) : 1 - suave(r.dur - 0.15, r.dur, r.t);
      if (r.tipo === 'esquiva') { obj.lateral = r.lado * 0.38 * k; obj.dx = r.lado * 0.09 * k; obj.agachar += 0.2 * k; }
      if (r.tipo === 'agacha') { obj.agachar += 0.7 * k; obj.inclinar += 0.28 * k; }
      if (r.tipo === 'atras') { obj.inclinar -= 0.32 * k; obj.dz = -0.07 * k; }
      if (r.t >= r.dur) this.reaccion = null;
    }
    if (this.golpe) {
      const g = this.golpe, s = g.def.lado === 'I' ? 1 : -1;
      const k = g.fase === 'amago' ? suave(0, g.amago, g.t) * -0.35 : g.fase === 'golpe' ? lerp(-0.35, 1, suave(0, g.dur * 0.7, g.t)) : 1 - suave(0, g.vuelta, g.t);
      obj.giro += -s * g.def.giro * k;
      obj.inclinar += 0.1 * Math.max(0, k);
      if (g.def.forma === 'upper' || g.def.forma === 'cuerpo') obj.agachar += 0.25 * (g.fase === 'amago' ? suave(0, g.amago, g.t) : Math.max(0, 1 - k * 0.5));
      if (g.def.forma === 'gancho') obj.lateral += s * 0.12 * k;
    }
    if (this.aturdido > 0) { obj.lateral += Math.sin(t * 3.1) * 0.15 * Math.min(1, this.aturdido); obj.agachar += 0.15; rebote = 0; }
    if (this.higado > 0) { obj.agachar += 0.45 * Math.min(1, this.higado); obj.inclinar += 0.35 * Math.min(1, this.higado); obj.lateral -= 0.25 * Math.min(1, this.higado); }
    for (const kk in obj) { const e = { x: this.m[kk], v: this.mv[kk] }; const w = 14; const n = Math.max(1, Math.ceil(dt * w / 0.5)), h = dt / n; for (let i = 0; i < n; i++) { e.v += (w * w * (obj[kk] - e.x) - 2 * w * e.v) * h; e.x += e.v * h; } this.m[kk] = e.x; this.mv[kk] = e.v; }
    P.agachar = this.m.agachar; P.inclinar = this.m.inclinar; P.lateral = this.m.lateral; P.giro = this.m.giro;
    P.desplaza.set(this.m.dx, 0, this.m.dz); P.rebote = rebote;

    // ---- caída / levantarse ----
    this._caida(dt);

    // ---- guantes ----
    this._guantes(dt, jug);

    // ---- boca y respiración ----
    const resp = 0.5 + 0.5 * Math.sin(t * (2.4 + 3 * cans));
    P.boca = clamp(cans * 0.75 * resp + R.gesto * 0.4 + P.flojo * 0.6 + (this.golpe?.fase === 'golpe' ? 0.15 : 0), 0, 1);
    R.actualizar(dt, t);
  }

  _defensa(dt, jug) {
    const d = this.d, R = this.R;
    const cabeza = R.alturaCabeza();
    jug.manos.forEach((m, i) => {
      const a = i ? this.amenazas.der : this.amenazas.izq;
      const vel = m.vel.length();
      if (vel < 1.3) { a.decidida = false; return; }
      if (a.decidida || this.reaccion || vel < 2.2) return;
      _v.subVectors(cabeza, m.pos); const dist = _v.length(); _v.divideScalar(dist);
      const hacia = m.vel.dot(_v) / vel;
      if (hacia < 0.55 || dist > 0.75) return;
      a.decidida = true;
      const tImpacto = dist / Math.max(0.1, m.vel.dot(_v));
      let p = d.pDef * this.e.defensa * (1 - 0.6 * this.cansancio) * (this.aturdido > 0 ? 0.3 : 1) * (this.golpe?.fase === 'golpe' ? 0.25 : 1);
      if (tImpacto < d.reaccion * 0.6) p *= 0.4;   // demasiado rápido para verlo
      if (Math.random() > p) return;
      // tipo de defensa según la trayectoria
      const lateral = Math.abs(_w.copy(m.vel).normalize().dot(_u.set(1, 0, 0).applyQuaternion(R.base.quaternion)));
      let tipo;
      const r = Math.random();
      if (lateral > 0.6) tipo = r < 0.55 ? 'bloqueo' : 'agacha';
      else tipo = r < 0.55 - this.e.esquiva * 0.4 ? 'bloqueo' : r < 0.85 ? 'esquiva' : 'atras';
      // lado de la esquiva: alejarse del puño
      const loc = R.base.worldToLocal(_w.copy(m.pos));
      const lado = loc.x > 0 ? -1 : 1;
      const retraso = d.reaccion * azar(0.7, 1.2);
      setTimeoutJuego(this, retraso, () => {
        if (this.estado !== 'pelea') return;
        this.reaccion = { tipo, lado, t: 0, ent: 0.09, dur: tipo === 'bloqueo' ? 0.45 : 0.5, desde: m, cuerpo: false };
        if (this.golpe && this.golpe.fase === 'amago') this.golpe = null;
      });
    });
    this._pendientes(dt);
  }
  _pendientes(dt) { if (!this._cola) return; for (const p of this._cola) p.t -= dt; const ya = this._cola.filter(p => p.t <= 0); this._cola = this._cola.filter(p => p.t > 0); ya.forEach(p => p.fn()); }

  _ataque(dt, jug, dist) {
    const d = this.d;
    if (this.golpe) {
      const g = this.golpe; g.t += dt;
      if (g.fase === 'amago' && g.t >= g.amago) { g.fase = 'golpe'; g.t = 0; this._fijarObjetivo(g, jug); this.eventos.lanzar?.(g); }
      else if (g.fase === 'golpe' && g.t >= g.dur) this._vuelta();
      else if (g.fase === 'vuelta' && g.t >= g.vuelta * 0.45 && this.cola.length && this.aturdido <= 0) this._empezar(this.cola.shift(), true);
      else if (g.fase === 'vuelta' && g.t >= g.vuelta) this.golpe = null;
      return;
    }
    if (this.aturdido > 0.2 || this.higado > 0.3 || this.reaccion) return;
    this.proxAtaque -= dt * (0.4 + d.agresividad) * (1 - 0.5 * this.cansancio) * (dist < this.e.distancia + 0.18 ? 1.3 : 0.4);
    if (this.proxAtaque > 0 || this.aguante < 6) return;
    if (dist > this.e.distancia + 0.3) return;
    let combo = elegir(COMBOS).slice();
    if (this.e.combos < 1 && combo.length > 2) combo = combo.slice(0, 2);
    if (this.e.combos > 1 && Math.random() < 0.4) combo.push(elegir(['cross', 'ganchoI', 'cuerpoD']));
    if (this.cansancio > 0.6) combo = combo.slice(0, 1);
    this._empezar(combo.shift(), false);
    this.cola = combo;
    this.proxAtaque = azar(0.8, 2.6) / (0.5 + d.agresividad);
  }
  _empezar(nombre, encadenado) {
    const def = GOLPES[nombre], d = this.d;
    const vel = d.velocidad * (1 - 0.3 * this.cansancio);
    this.golpe = { nombre, def, fase: 'amago', t: 0, amago: (encadenado ? 0.05 : d.amago * azar(0.8, 1.25)) * (1 + 0.6 * this.cansancio), dur: def.dur / vel, vuelta: 0.2 / vel, objetivo: new THREE.Vector3(), inicio: new THREE.Vector3(), conectado: false };
    this.aguante = Math.max(0, this.aguante - (2 + def.dano * 0.25));
  }
  _fijarObjetivo(g, jug) {
    const s = g.def.lado;
    g.inicio.copy(this.guantes[s]);
    // apunta a la cabeza (o al cuerpo) del jugador, con un poco de error según la dificultad
    const err = (1 - this.d.pDef) * 0.07;
    g.objetivo.copy(jug.cabeza).add(_v.set(azar(-err, err), azar(-err, err) - 0.02, azar(-err, err)));
    if (g.def.forma === 'cuerpo' || g.def.cuerpo) g.objetivo.y -= 0.42;
    g.alCuerpo = g.def.forma === 'cuerpo' || !!g.def.cuerpo;
    // atraviesa el objetivo unos centímetros
    _v.subVectors(g.objetivo, g.inicio).normalize();
    g.fin = g.objetivo.clone().addScaledVector(_v, 0.09);
  }
  _vuelta() { if (this.golpe) { this.golpe.fase = 'vuelta'; this.golpe.t = 0; this.golpe.desde = { I: this.guantes.I.clone(), D: this.guantes.D.clone() }; } }

  _caida(dt) {
    const P = this.R.pose;
    if (this.estado === 'caido' || this.estado === 'ko') {
      this.caidaT += dt;
      if (this.caidaT < 0.28) { P.flojo = Math.min(1, P.flojo + dt * 5); this.m.agachar = Math.min(1.1, this.m.agachar + dt * 3); P.agachar = this.m.agachar; return; }
      // péndulo invertido hasta la lona, con un pequeño rebote
      const th = P.caida * 1.45;
      if (P.caida < 1) { this.caidaVel += (9.81 / 1.1) * Math.sin(th + 0.12) * dt; P.caida = Math.min(1, P.caida + this.caidaVel / 1.45 * dt); }
      if (P.caida >= 1 && !this.tocoLona) { this.tocoLona = true; this.eventos.caer?.(this.caidaVel); this.caidaVel = -this.caidaVel * 0.12; }
      else if (this.tocoLona) { P.caida = clamp(P.caida + this.caidaVel / 1.45 * dt, 0.94, 1); this.caidaVel += 6 * dt; if (P.caida >= 1) this.caidaVel = 0; }
      P.agachar = Math.max(0, P.agachar - dt * 1.2) ; this.m.agachar = P.agachar;
      P.flojo = 1;
    } else if (this.estado === 'levantando') {
      this.levT += dt;
      const k = clamp(this.levT / 1.8, 0, 1);
      P.caida = 1 - suave(0.1, 1, k);
      P.agachar = 0.9 * Math.sin(Math.PI * Math.min(1, k * 1.1)); this.m.agachar = P.agachar;
      P.flojo = 1 - k;
      if (k >= 1) { this.estado = 'pelea'; P.caida = 0; P.flojo = 0; this.aturdido = 2.5; this.conciencia = Math.max(this.conciencia, 35 + this.salud * 0.3); this.caidaVel = 0; this.tocoLona = false; }
    } else { P.flojo = Math.max(0, P.flojo - dt * 2); }
  }

  _guantes(dt, jug) {
    const R = this.R, P = R.pose, cans = this.cansancio;
    const cab = R.alturaCabeza();
    const m = R.base.matrixWorld;
    const guardia = (L) => {
      const s = L === 'I' ? 1 : -1;
      const baja = 0.17 * cans + (this.aturdido > 0 ? 0.08 : 0) + (this.estado === 'descanso' ? 0.55 : 0);
      const loc = L === 'I' ? _v.set(0.075, -0.05 - baja, 0.22 - baja * 0.3) : _v.set(-0.07, -0.085 - baja, 0.13 - baja * 0.2);
      if (this.estado === 'descanso') loc.set(s * 0.26, -0.75, 0.05);
      // posición relativa a la cabeza, orientada con el cuerpo
      loc.applyQuaternion(R.base.quaternion);
      return loc.add(cab);
    };
    const objetivo = { I: guardia('I').clone(), D: guardia('D').clone() };
    const polo = { I: new THREE.Vector3(0.55, -1, -0.25), D: new THREE.Vector3(-0.55, -1, -0.25) };
    const rodar = { I: 1.15, D: 1.15 };
    // bloqueo: guantes delante de la cara hacia la amenaza
    const r = this.reaccion;
    if (r && r.tipo === 'bloqueo') {
      const k = r.t < r.ent ? suave(0, r.ent, r.t) : 1 - suave(r.dur - 0.12, r.dur, r.t);
      _w.subVectors(r.desde.pos, cab).setLength(0.13);
      for (const L of ['I', 'D']) {
        const s = L === 'I' ? 1 : -1;
        const tapa = _u.copy(cab).add(_w).add(_v.set(s * 0.05, -0.01, 0).applyQuaternion(R.base.quaternion));
        objetivo[L].lerp(tapa, k);
      }
      rodar.I = rodar.D = 1.35;
    }
    // golpe
    const g = this.golpe;
    if (g) {
      const L = g.def.lado, s = L === 'I' ? 1 : -1;
      if (g.fase === 'amago') {
        const k = suave(0, g.amago, g.t);
        // telegrafía: el guante retrocede y baja; el hombro carga
        const atras = _v.set(s * 0.04, g.def.forma === 'upper' ? -0.14 : -0.03, -0.07).applyQuaternion(R.base.quaternion);
        if (g.def.forma === 'gancho') atras.add(_w.set(s * 0.1, 0.02, -0.02).applyQuaternion(R.base.quaternion));
        objetivo[L].addScaledVector(atras, k);
      } else if (g.fase === 'golpe') {
        const k = clamp(g.t / g.dur, 0, 1), e = 1 - (1 - k) ** 2.2;
        if (g.def.forma === 'recto' || g.def.forma === 'cuerpo') { objetivo[L].lerpVectors(g.inicio, g.fin, e); rodar[L] = lerp(1.15, 0.1, e); polo[L].set(s * 1, -0.6, -0.3); }
        else if (g.def.forma === 'gancho') {
          const ctrl = _u.copy(g.inicio).lerp(g.fin, 0.5).add(_w.set(s * 0.38, 0.02, -0.05).applyQuaternion(R.base.quaternion));
          bezier(objetivo[L], g.inicio, ctrl, g.fin, e); rodar[L] = lerp(1.15, 1.5, e); polo[L].set(s * 1, 0.25, -0.4);
        } else {
          const ctrl = _u.copy(g.inicio).lerp(g.fin, 0.5).add(_w.set(0, -0.2, -0.02).applyQuaternion(R.base.quaternion));
          bezier(objetivo[L], g.inicio, ctrl, g.fin, e); rodar[L] = lerp(1.15, 2.3, e); polo[L].set(s * 0.6, -1, -0.1);
        }
      } else if (g.fase === 'vuelta') {
        const k = suave(0, g.vuelta, g.t);
        objetivo[L].lerpVectors(g.desde[L], objetivo[L], k);
      }
    }
    // caído: guantes en la lona junto a los hombros
    if (P.caida > 0.05 || this.estado === 'ko') {
      const k = clamp(P.caida * 1.3, 0, 1);
      for (const L of ['I', 'D']) {
        const s = L === 'I' ? 1 : -1;
        const tirado = _v.set(s * 0.42, 1.25, 0.12).applyMatrix4(R.caida.matrixWorld);
        objetivo[L].lerp(tirado, k);
        polo[L].set(s, 0, 0).applyQuaternion(R.base.quaternion);
      }
    }
    for (const L of ['I', 'D']) {
      const s = L === 'I' ? 1 : -1;
      // en golpe va directo; si no, muelle rápido
      if (g && g.def.lado === L && g.fase === 'golpe') { this.guantes[L].copy(objetivo[L]); this.guantesV[L].set(0, 0, 0); }
      else {
        const w = r?.tipo === 'bloqueo' ? 34 : 18;
        const st = { x: this.guantes[L], v: this.guantesV[L] };
        if (!this.iniciado) { st.x.copy(objetivo[L]); st.v.set(0, 0, 0); }
        const n = Math.max(1, Math.ceil(dt * w / 0.5)), h = dt / n;
        for (let i = 0; i < n; i++) { st.v.addScaledVector(_v.subVectors(objetivo[L], st.x), w * w * h).addScaledVector(st.v, -2 * w * h); st.x.addScaledVector(st.v, h); }
      }
      P.guante[L].copy(this.guantes[L]);
      P.polo[L].copy(polo[L]).applyQuaternion(g || r || P.caida > 0.05 ? _q.identity() : _q.identity()).transformDirection(m).normalize();
      if (P.caida > 0.05) P.polo[L].copy(polo[L]);
      P.rodar[L] = rodar[L];
      void s;
    }
    this.iniciado = true;
  }
}

function bezier(out, a, c, b, t) {
  const u = 1 - t;
  out.set(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y, u * u * a.z + 2 * u * t * c.z + t * t * b.z);
  return out;
}
// temporizador en tiempo de juego (respeta la pausa)
function setTimeoutJuego(ia, s, fn) { (ia._cola ||= []).push({ t: s, fn }); }
