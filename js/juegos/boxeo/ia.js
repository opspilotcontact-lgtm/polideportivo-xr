// IA y animación procedural del rival: desplazamiento con distancia de combate, guardia que baja con el
// cansancio, defensa variada (cubrirse alto, cerrar los codos, parar con el guante, esquivar, agacharse,
// echarse atrás, retroceder, abrazar) que se vuelve lenta y torpe con el cansancio y el daño, combinaciones
// con telegrafía (amago visible antes de soltar), reacciones a cada golpe según zona, lado, tipo y fuerza
// (latigazo de cabeza, doblarse al hígado o al plexo, trastabillar hacia atrás, rodilla que cede, muecas),
// caídas variadas (de espaldas, de lado, de rodillas, a cuatro patas, contra las cuerdas) con levantadas
// distintas, descanso entre asaltos y KO.
import * as THREE from 'three';
import { clamp, lerp, suave, azar, elegir } from './util.js';
import { poseSuelo } from './cuerpo.js';

export const DIFICULTAD = {
  facil: { reaccion: 0.34, pDef: 0.22, agresividad: 0.35, velocidad: 0.82, dano: 0.6, resistencia: 1.35, amago: 0.42, aguante: 0.8 },
  normal: { reaccion: 0.23, pDef: 0.42, agresividad: 0.55, velocidad: 1.0, dano: 1.0, resistencia: 1.0, amago: 0.28, aguante: 1 },
  dificil: { reaccion: 0.16, pDef: 0.6, agresividad: 0.75, velocidad: 1.12, dano: 1.3, resistencia: 0.85, amago: 0.2, aguante: 1.15 },
  campeon: { reaccion: 0.11, pDef: 0.75, agresividad: 0.9, velocidad: 1.25, dano: 1.55, resistencia: 0.7, amago: 0.14, aguante: 1.3 },
};
export const ESTILO = {
  equilibrado: { distancia: 0.72, combos: 1, defensa: 1, esquiva: 0.35, abrazo: 1 },
  fajador: { distancia: 0.62, combos: 1.4, defensa: 0.75, esquiva: 0.2, abrazo: 1.6 },
  estilista: { distancia: 0.82, combos: 0.8, defensa: 1.2, esquiva: 0.6, abrazo: 0.6 },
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

// ---------------- posturas de suelo (espacio del rival: +Z hacia el jugador, +X su izquierda) ----------------
const P0 = poseSuelo();
const pose = (o) => Object.assign(poseSuelo(), { w: 1 }, o);
const POSES = {
  pie: P0,
  cede: pose({ cad: 0.2, incl: 0.3, flojo: 0.85, w: 0.4 }),
  espaldas: pose({ rx: -1.47, py: 0.11, tumb: 1, flojo: 1, manosW: 1, manoI: [0.45, 1.3, -0.02], manoD: [-0.45, 1.3, -0.02] }),
  lado: (s) => pose({ rx: -0.12, rz: -1.42 * s, py: 0.13, tumb: 1, flojo: 1, pieC: [0.11, 0.33, 0.3], manosW: 1, manoI: [0.18, 1.25, 0.3], manoD: [-0.2, 1.2, 0.28] }),
  rodillas: pose({ cad: 0.43, cadRx: 0.1, incl: 0.4, piesW: 1, pieI: [0.11, 0.12, -0.36], pieD: [-0.11, 0.12, -0.36], poloI: [0.1, -0.2, 1], poloD: [-0.1, -0.2, 1],
    manosW: 0.7, manoI: [0.16, 0.5, 0.25], manoD: [-0.16, 0.5, 0.25], flojo: 0.55, mira: 0.7 }),
  cuatro: pose({ cad: 0.45, cadRx: 1.2, incl: 0.3, piesW: 1, pieI: [0.12, 0.12, -0.42], pieD: [-0.12, 0.12, -0.42], poloI: [0.1, -0.2, 1], poloD: [-0.1, -0.2, 1],
    manosW: 1, manoI: [0.2, 0.07, 0.52], manoD: [-0.2, 0.07, 0.5], flojo: 0.6, mira: 1 }),
  rodilla1: pose({ cad: 0.3, cadRx: 0.25, incl: 0.3, piesW: 1, pieI: [0.13, 0.085, 0.32], pieD: [-0.11, 0.12, -0.34], poloI: [0.1, 0.5, 1], poloD: [-0.1, -0.3, 1],
    manosW: 0.85, manoI: [0.12, 0.62, 0.36], manoD: [-0.22, 0.5, 0.12], flojo: 0.4, mira: 0.35 }),
  sentado: pose({ cad: 0.8, cadRx: -0.2, incl: 0.25, piesW: 1, pieI: [0.16, 0.085, 0.6], pieD: [-0.15, 0.085, 0.5], poloI: [0.2, 1, 0.3], poloD: [-0.2, 1, 0.3],
    manosW: 1, manoI: [0.45, 0.55, -0.15], manoD: [-0.45, 0.55, -0.15], flojo: 0.9, mira: 0.5 }),
  apoyo: pose({ cad: 0.15, cadRx: -0.15, incl: -0.25, manosW: 1, manoI: [0.5, 1.0, -0.2], manoD: [-0.5, 1.0, -0.2], flojo: 0.6 }),
};
function mezclarPose(out, a, b, k) {
  for (const c in out) {
    if (Array.isArray(out[c])) for (let i = 0; i < out[c].length; i++) out[c][i] = lerp(a[c][i], b[c][i], k);
    else out[c] = lerp(a[c], b[c], k);
  }
  return out;
}
function copiarPose(out, a) { return mezclarPose(out, a, a, 0); }

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3(), _q = new THREE.Quaternion();

export class IA {
  constructor(R, { dificultad = 'normal', estilo = 'equilibrado', contraataca = true } = {}) {
    this.R = R;
    this.ajustar(dificultad, estilo, contraataca);
    this.salud = 100; this.aguante = 100; this.conciencia = 100;
    this.estado = 'pelea';         // pelea | descanso | caido | levantando | ko | quieto
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.yaw = 0;
    this.centro = new THREE.Vector3(); this.radio = 2.2; this.esquina = null; this.ring = null;
    this.circulo = 1; this.proxCambio = 2; this.proxAtaque = 1.5;
    this.golpe = null; this.cola = [];
    this.reaccion = null; this.amenazas = { izq: { decidida: false }, der: { decidida: false } };
    this.reac = null;              // reacción a un golpe recibido
    this.aturdido = 0; this.tambaleo = new THREE.Vector3(); this.higado = 0; this.plexo = 0; this.trastabilla = 0; this.rodilla = null;
    this.caidaDiferida = 0; this.infoDiferida = null;
    this.caidaT = 0; this.caidas = 0; this.caidasAsalto = 0; this.sudor = 0.05; this.tocoLona = false;
    this.seq = null; this.caidaTipo = 'espaldas';
    this.guantes = { I: new THREE.Vector3(), D: new THREE.Vector3() }; this.guantesV = { I: new THREE.Vector3(), D: new THREE.Vector3() };
    this.cede = { I: new THREE.Vector3(), D: new THREE.Vector3() }; this.cedeV = { I: new THREE.Vector3(), D: new THREE.Vector3() };
    this.iniciado = false; this.t = 0;
    this.eventos = { lanzar: null, caer: null, paso: null, dolor: null, derribo: null, separar: null };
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
  /** Torpeza 0..1: cansancio + daño acumulado. Hace la defensa más lenta, corta y descolocada. */
  get torpeza() { return clamp(this.cansancio * 0.8 + (1 - this.salud / 100) * 0.55, 0, 1); }
  get atacando() { return !!this.golpe && (this.golpe.fase === 'amago' || this.golpe.fase === 'golpe'); }
  get enGolpe() { return !!this.golpe && this.golpe.fase === 'golpe'; }
  get abrazando() { return this.reaccion?.tipo === 'abrazo' && this.reaccion.t > this.reaccion.ent * 0.6; }

  colocar(pos, yaw) { this.pos.copy(pos); this.yaw = yaw; this.vel.set(0, 0, 0); this.R.colocar(pos, yaw); this.iniciado = false; }
  reiniciarPose() {
    copiarPose(this.R.pose.suelo, P0); this.R.pose.caida = 0; this.R.pose.flojo = 0; this.seq = null;
    this.reac = null; this.reaccion = null; this.higado = 0; this.plexo = 0; this.trastabilla = 0; this.rodilla = null; this.caidaDiferida = 0; this.aturdido = 0;
  }

  // ---------------- entrada desde el juego ----------------
  /**
   * El jugador conecta: D daño de salud, k factor de conciencia, dir (mundo), zona
   * ('cabeza'|'cuerpo'|'higado'), info { tipo: 'recto'|'gancho'|'upper'|'cuerpo', zonaCara, punto }.
   */
  recibir(D, k, dir, zona, info = {}) {
    const r = this.d.resistencia, R = this.R;
    if (this.abrazando) D *= 0.5;
    this.salud = Math.max(0, this.salud - D * 0.55 * r);
    this.conciencia -= D * k * 1.15 * r;
    this.aguante = Math.max(0, this.aguante - D * 0.25);
    const f = clamp(D / 20, 0, 1.4);                 // fuerza de la reacción
    // dirección del impulso en el espacio del rival
    const dl = _v.copy(dir).setY(0).applyQuaternion(_q.copy(R.base.quaternion).invert());
    const lx = Math.sign(dl.x) || 1;
    const tipo = info.tipo || 'recto';
    // gestos de dolor: ojos apretados, dientes, boca abierta
    R.gesto = Math.min(1, R.gesto + 0.4 + D / 25);
    R.mueca = Math.min(1.3, R.mueca + 0.35 + f * 0.8);
    if (zona === 'cabeza') { if (Math.random() < 0.55) R.dientes = Math.min(1, R.dientes + 0.5 + f * 0.6); else R.bocaDolor = Math.min(1, 0.4 + f * 0.6); }
    else R.bocaDolor = Math.min(1, 0.6 + f * 0.5);
    if (zona === 'higado') {
      this.aguante = Math.max(0, this.aguante - D * 1.6);
      if (D > 7) this.higado = Math.max(this.higado, 0.5 + f * 1.3);
      if (D > 15 && Math.random() < 0.3 + (1 - this.salud / 100) * 0.4 && this.estado === 'pelea' && !this.caidaDiferida) { this.caidaDiferida = azar(0.45, 0.8); this.infoDiferida = { dir: dir.clone(), zona, tipo }; }
    }
    if (zona === 'cuerpo') { this.aguante = Math.max(0, this.aguante - D * 0.8); if (D > 6) this.plexo = Math.max(this.plexo, 0.4 + f * 0.8); }
    this.reac = { zona, tipo, f, lx, t: 0, dur: 0.3 + 0.45 * f };
    // un golpe fuerte interrumpe su ataque
    if (this.golpe && D > 7 && this.golpe.fase !== 'vuelta') this._vuelta();
    if (D > 10 || this.conciencia < 40) { this.aturdido = Math.max(this.aturdido, 0.4 + D / 30 + (this.conciencia < 40 ? 1 : 0)); this.tambaleo.copy(dir).setY(0).multiplyScalar(0.25 + D / 60); }
    // retrocede por el impulso; si es fuerte, trastabilla unos pasos para recuperar el equilibrio
    this.vel.addScaledVector(_v.copy(dir).setY(0).normalize(), 0.15 + D * 0.03 + (f > 0.45 && zona === 'cabeza' ? 0.5 + f * 0.7 : 0));
    if (f > 0.45 && zona === 'cabeza') this.trastabilla = Math.max(this.trastabilla, 0.35 + f * 0.5);
    // la rodilla cede cuando está muy tocado
    if (zona === 'cabeza' && (this.conciencia < 30 || f > 0.95) && this.conciencia > 0 && Math.random() < 0.6) this.rodilla = { lado: Math.random() < 0.5 ? 1 : -1, t: 0, dur: 0.6 + 0.4 * f };
    this.eventos.dolor?.(zona, f, tipo, info.punto);
    if (this.conciencia <= 0 && this.estado === 'pelea') { this.caer(dir, { zona, tipo, f, lx }); return; }
    // tocado: busca el abrazo para recuperarse
    if (this.estado === 'pelea' && !this.reaccion && (this.conciencia < 38 || this.salud < 30) && Math.random() < 0.3 * this.e.abrazo) {
      setTimeoutJuego(this, 0.3, () => this._abrazar());
    }
  }
  /** Golpe parado por sus guantes/antebrazos: los guantes ceden algo y apenas le duele. */
  bloqueado(dir, v = 3, L = null) {
    this.aguante = Math.max(0, this.aguante - 1.5); this.vel.addScaledVector(_v.copy(dir).setY(0), 0.12);
    this.salud = Math.max(0, this.salud - v * 0.06 * this.d.resistencia);
    const empuje = Math.min(0.08, 0.01 + v * 0.008);
    for (const l of L ? [L] : ['I', 'D']) this.cedeV[l].addScaledVector(dir, empuje * 22);
    this.R.parpadeo = 1;
  }
  /** Su golpe conecta (o se bloquea): vuelve a la guardia. */
  impacto() { if (this.golpe && this.golpe.fase === 'golpe') { this.golpe.conectado = true; this._vuelta(); } }

  _abrazar() {
    if (this.estado !== 'pelea' || this.reaccion || this.golpe?.fase === 'golpe') return;
    this.golpe = null; this.cola = [];
    this.reaccion = { tipo: 'abrazo', t: 0, ent: 0.35, dur: azar(1.6, 2.6) };
  }

  /** Cae a la lona. info: { zona, tipo, f, lx } decide cómo cae. */
  caer(dir, info = {}) {
    this.estado = 'caido'; this.golpe = null; this.cola = []; this.reaccion = null; this.reac = null; this.rodilla = null; this.caidaDiferida = 0;
    this.caidas++; this.caidasAsalto++;
    const R = this.R;
    const dl = _v.copy(dir).setY(0).applyQuaternion(_q.copy(R.base.quaternion).invert());
    const lx = info.lx ?? (Math.sign(dl.x) || 1);
    const { zona = 'cabeza', tipo = 'recto' } = info;
    const r = Math.random();
    let t;
    if (this._cercaCuerdas(dir) && r < 0.8) t = 'cuerdas';
    else if (zona === 'higado' || zona === 'cuerpo') t = r < 0.55 ? 'rodillas' : 'cuatro';
    else if (tipo === 'upper' || (info.zonaCara === 'menton' && (info.f || 0) > 0.8)) t = r < 0.75 ? 'espaldas' : 'rodillas';
    else if (tipo === 'gancho') t = r < 0.6 ? 'lado' : r < 0.85 ? 'cuatro' : 'espaldas';
    else t = r < 0.45 ? 'espaldas' : r < 0.75 ? 'rodillas' : 'lado';
    if (this.caidas >= 2 && this.salud < 25 && (t === 'rodillas' || t === 'cuatro') && Math.random() < 0.5) t = 'espaldas';
    this.caidaTipo = t; this.ladoCaida = lx;
    const S = R.pose.suelo, cede = [POSES.cede, 0.2, 'suave'];
    const pasos = {
      espaldas: [cede, [POSES.espaldas, 0.55, 'gravedad']],
      lado: [cede, [POSES.lado(lx), 0.55, 'gravedad']],
      rodillas: Math.random() < 0.45 ? [[POSES.cede, 0.15, 'suave'], [POSES.rodillas, 0.4, 'gravedad'], [POSES.rodillas, 0.45, 'suave'], [POSES.cuatro, 0.5, 'suave']]
        : [[POSES.cede, 0.15, 'suave'], [POSES.rodillas, 0.4, 'gravedad']],
      cuatro: [[POSES.cede, 0.15, 'suave'], [POSES.rodillas, 0.35, 'gravedad'], [POSES.cuatro, 0.35, 'gravedad']],
      cuerdas: [[POSES.apoyo, 0.4, 'suave'], [POSES.apoyo, 0.15, 'suave'], [POSES.sentado, 0.6, 'gravedad']],
    }[t];
    this.seq = { pasos, i: 0, t: 0, desde: copiarPose(poseSuelo(), S), contacto: t === 'cuerdas' ? 2 : 1, levantar: false };
    if (t === 'cuerdas') { this.cuerdasDesde = this.pos.clone(); this.cuerdasHasta = this._puntoCuerdas(dir); }
    this.caidaT = 0; this.tocoLona = false;
    this.eventos.derribo?.(t);
  }
  levantarse() {
    if (this.estado !== 'caido') return;
    this.estado = 'levantando';
    const S = this.R.pose.suelo, t = this.caidaTipo;
    const pie = [POSES.pie, 0.7, 'suave'], rod = [POSES.rodilla1, 0.7, 'suave'];
    const pasos = t === 'cuerdas' ? [[POSES.apoyo, 1.0, 'suave'], [POSES.pie, 0.6, 'suave']]
      : t === 'espaldas' || t === 'lado' ? [[POSES.cuatro, 0.9, 'suave'], rod, pie]
        : [rod, pie];
    this.seq = { pasos, i: 0, t: 0, desde: copiarPose(poseSuelo(), S), levantar: true };
    if (t === 'cuerdas') { this.cuerdasHasta = this.cuerdasDesde || this.pos.clone(); this.cuerdasDesde = this.pos.clone(); }
  }
  noqueado() { this.estado = 'ko'; }
  descanso(esquina) { this.estado = 'descanso'; this.golpe = null; this.cola = []; this.reaccion = null; this.esquina = esquina?.clone() || null; }
  pelear() { if (this.estado !== 'ko') this.estado = 'pelea'; this.caidasAsalto = 0; this.proxAtaque = 1.2; }
  recuperarDescanso() {
    this.aguante = Math.min(100, this.aguante + 45); this.conciencia = Math.min(100, Math.max(this.conciencia, 60) + 30);
    this.salud = Math.min(100, this.salud + 6); this.sudor = Math.max(0.15, this.sudor - 0.35);
  }
  _cercaCuerdas(dir) {
    if (!this.ring) return false;
    const d = _w.copy(dir).setY(0).normalize(), q = _u.copy(this.pos).addScaledVector(d, 0.8).sub(this.ring.centro);
    return Math.max(Math.abs(q.x), Math.abs(q.z)) > this.ring.medio - 0.2;
  }
  _puntoCuerdas(dir) {
    const d = new THREE.Vector3().copy(dir).setY(0).normalize(), p = this.pos.clone();
    for (let i = 0; i < 100; i++) {
      const q = _u.copy(p).addScaledVector(d, 0.02).sub(this.ring.centro);
      if (Math.max(Math.abs(q.x), Math.abs(q.z)) > this.ring.medio - 0.3) break;
      p.addScaledVector(d, 0.02);
    }
    return p;
  }

  // ---------------- cada fotograma ----------------
  /** jug: { cabeza: Vector3, manos: [{pos, vel}], adelante } */
  actualizar(dt, t, jug) {
    this.t = t;
    const R = this.R, P = R.pose, d = this.d;
    const cans = this.cansancio;
    P.cansancio = cans;
    P.mira.copy(jug.cabeza);
    // recuperación
    if (this.estado === 'pelea' || this.estado === 'descanso') {
      const tope = 40 + this.salud * 0.6;
      const abr = this.abrazando ? 10 : 0;
      this.conciencia = Math.min(tope, this.conciencia + dt * ((this.estado === 'descanso' ? 14 : 5) + abr));
      this.aguante = Math.min(100, this.aguante + dt * ((this.golpe ? 0.5 : this.estado === 'descanso' ? 6 : 3.2) + abr * 0.5) * d.aguante);
      this.sudor = Math.min(1, this.sudor + dt * (this.estado === 'pelea' ? 0.004 + 0.01 * cans : -0.004));
    }
    this.aturdido = Math.max(0, this.aturdido - dt);
    this.higado = Math.max(0, this.higado - dt * 0.35);
    this.plexo = Math.max(0, this.plexo - dt * 0.7);
    this.trastabilla = Math.max(0, this.trastabilla - dt);
    if (this.caidaDiferida > 0 && this.estado === 'pelea') {
      this.caidaDiferida -= dt;
      if (this.caidaDiferida <= 0) { const i = this.infoDiferida; this.caidaDiferida = 0; this.caer(i.dir, { zona: i.zona, tipo: i.tipo }); }
    }
    R.piel.sudor(this.sudor);

    // ---- objetivo de posición ----
    const aJug = _v.copy(jug.cabeza).setY(0).sub(_w.copy(this.pos).setY(0));
    const dist = aJug.length() || 1; aJug.divideScalar(dist);
    this._aJug = (this._aJug || new THREE.Vector3()).copy(aJug);
    const velObj = new THREE.Vector3();
    const abrazo = this.reaccion?.tipo === 'abrazo';
    if (this.estado === 'pelea') {
      this.proxCambio -= dt;
      if (this.proxCambio <= 0) { this.circulo = Math.random() < 0.5 ? -1 : 1; if (Math.random() < 0.3) this.circulo = 0; this.proxCambio = azar(1.2, 3.5); }
      const ideal = abrazo ? 0.4 : this.golpe ? this.e.distancia - 0.1 : this.e.distancia + (cans > 0.6 ? 0.12 : 0) + (this.aturdido > 0 ? 0.15 : 0);
      const radial = clamp((dist - ideal) * (abrazo ? 5 : 3.2), -1.2, 1.2);
      velObj.copy(aJug).multiplyScalar(radial);
      // girar alrededor del jugador, pero sin salirse de su campo de visión (±30° de hacia donde mira)
      let circ = abrazo ? 0 : this.circulo;
      if (jug.adelante && !abrazo) {
        const lado = -aJug.x * jug.adelante.z + aJug.z * jug.adelante.x;     // <0: el rival está a la derecha del jugador
        const frente = -(aJug.x * jug.adelante.x + aJug.z * jug.adelante.z); // coseno del ángulo
        if (frente < 0.87) circ = lado > 0 ? -1 : 1;                        // vuelve hacia el frente
        if (frente < 0.5) circ *= 2.2;
      }
      velObj.add(_w.set(-aJug.z, 0, aJug.x).multiplyScalar(circ * 0.35 * (1 - cans * 0.6)));
      if (this.aturdido > 0 && !abrazo) velObj.add(_w.copy(this.tambaleo).multiplyScalar(Math.sin(t * 5) * 1.5)).multiplyScalar(0.7);
      velObj.multiplyScalar(d.velocidad * (1 - 0.35 * cans));
      if (this.golpe?.fase === 'golpe') velObj.addScaledVector(aJug, this.golpe.def.paso / this.golpe.dur * 0.6);
      if (this.trastabilla > 0) velObj.multiplyScalar(0.2);   // el impulso manda: se deja llevar
    } else if (this.estado === 'descanso' && this.esquina) {
      const a = _w.copy(this.esquina).sub(this.pos).setY(0); const l = a.length();
      if (l > 0.05) velObj.copy(a).multiplyScalar(Math.min(0.7, l * 1.5) / l);
    }
    if (this.estado === 'pelea' || this.estado === 'descanso') {
      this.vel.lerp(velObj, 1 - Math.exp(-dt * (this.trastabilla > 0 ? 2.5 : 6)));
      this.pos.addScaledVector(this.vel, dt);
      // no meterse dentro del jugador (en el abrazo se pega más)
      const dd = _w.copy(this.pos).setY(0).sub(_u.copy(jug.cabeza).setY(0));
      const ld = dd.length(), min = abrazo ? 0.36 : 0.5;
      if (ld < min) this.pos.addScaledVector(ld > 1e-4 ? dd.divideScalar(ld) : dd.set(0, 0, -1), min - ld);
      // dentro de la zona (ring o habitación)
      const c = _w.copy(this.pos).sub(this.centro).setY(0);
      if (c.length() > this.radio) this.pos.copy(this.centro).add(c.setLength(lerp(c.length(), this.radio, Math.min(1, dt * 8)))).setY(this.centro.y);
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
    const tz = this.torpeza;
    const obj = { agachar: 0.12 + 0.1 * cans, inclinar: 0.12, lateral: 0, giro: -0.12, dx: 0, dz: 0 };
    let rebote = 0.011 * Math.sin(t * Math.PI * 2 * 1.55) * (1 - cans) * (this.estado === 'pelea' ? 1 : 0.2);
    if (this.estado === 'descanso') { obj.agachar = 0.05; obj.inclinar = 0.04 + 0.12 * cans; obj.giro = 0; }
    const r = this.reaccion;
    if (r) {
      r.t += dt;
      const k = r.t < r.ent ? suave(0, r.ent, r.t) : 1 - suave(r.dur - 0.15, r.dur, r.t);
      const amp = 1 - 0.4 * tz;
      if (r.tipo === 'esquiva') { obj.lateral = r.lado * 0.38 * k * amp; obj.dx = r.lado * 0.09 * k * amp; obj.agachar += 0.2 * k * amp; }
      if (r.tipo === 'agacha') { obj.agachar += 0.7 * k * (1 - 0.3 * tz); obj.inclinar += 0.28 * k; }
      if (r.tipo === 'atras') { obj.inclinar -= 0.32 * k * amp; obj.dz = -0.07 * k * amp; }
      if (r.tipo === 'retrocede') { obj.inclinar -= 0.12 * k; if (r.t < 0.15) this.vel.addScaledVector(this._aJug, -dt * 9 * amp); }
      if (r.tipo === 'alta') { obj.agachar += 0.12 * k; obj.inclinar += 0.14 * k; obj.giro *= 1 - k; }
      if (r.tipo === 'codos') { obj.agachar += 0.2 * k; obj.inclinar += 0.22 * k; obj.giro += r.lado * 0.2 * k; }
      if (r.tipo === 'parada') { obj.giro += -r.lado * 0.15 * k; }
      if (r.tipo === 'abrazo') { obj.inclinar += 0.4 * k; obj.agachar += 0.15 * k; obj.giro = lerp(obj.giro, 0, k); P.mira.y -= 0.35 * k; }
      if (r.t >= r.dur) {
        if (r.tipo === 'abrazo') { this.vel.addScaledVector(this._aJug, -1.3); this.eventos.separar?.(); this.proxAtaque = Math.max(this.proxAtaque, 0.8); }
        this.reaccion = null;
      }
    }
    if (this.golpe) {
      const g = this.golpe, s = g.def.lado === 'I' ? 1 : -1;
      const k = g.fase === 'amago' ? suave(0, g.amago, g.t) * -0.35 : g.fase === 'golpe' ? lerp(-0.35, 1, suave(0, g.dur * 0.7, g.t)) : 1 - suave(0, g.vuelta, g.t);
      obj.giro += -s * g.def.giro * k;
      obj.inclinar += 0.1 * Math.max(0, k);
      if (g.def.forma === 'upper' || g.def.forma === 'cuerpo') obj.agachar += 0.25 * (g.fase === 'amago' ? suave(0, g.amago, g.t) : Math.max(0, 1 - k * 0.5));
      if (g.def.forma === 'gancho') obj.lateral += s * 0.12 * k;
    }
    this._posturaGolpeado(obj, dt);
    if (this.aturdido > 0) { obj.lateral += Math.sin(t * 3.1) * 0.15 * Math.min(1, this.aturdido); obj.agachar += 0.15; rebote = 0; }
    if (this.higado > 0) { const h = Math.min(1, this.higado); obj.agachar += 0.5 * h; obj.inclinar += 0.45 * h; obj.lateral += 0.3 * h; obj.giro += 0.2 * h; rebote = 0; }
    if (this.plexo > 0) { const h = Math.min(1, this.plexo); obj.agachar += 0.3 * h; obj.inclinar += 0.5 * h; }
    obj.agachar = Math.max(-0.05, obj.agachar);
    for (const kk in obj) { const e = { x: this.m[kk], v: this.mv[kk] }; const w = 14; const n = Math.max(1, Math.ceil(dt * w / 0.5)), h = dt / n; for (let i = 0; i < n; i++) { e.v += (w * w * (obj[kk] - e.x) - 2 * w * e.v) * h; e.x += e.v * h; } this.m[kk] = e.x; this.mv[kk] = e.v; }
    P.agachar = this.m.agachar; P.inclinar = this.m.inclinar + P.suelo.incl; P.lateral = this.m.lateral; P.giro = this.m.giro;
    P.desplaza.set(this.m.dx, 0, this.m.dz); P.rebote = rebote;

    // ---- caída / levantarse ----
    this._caida(dt);
    if (P.suelo.mira > 0) P.mira.lerp(_w.set(0, 0, 0.7).applyMatrix4(R.base.matrixWorld).setY(this.pos.y), P.suelo.mira);

    // ---- guantes ----
    this._guantes(dt, jug);

    // ---- boca y respiración ----
    const resp = 0.5 + 0.5 * Math.sin(t * (2.4 + 3 * cans));
    P.boca = clamp(cans * 0.75 * resp + R.gesto * 0.25 + R.bocaDolor * 0.85 + P.flojo * 0.6 + (this.golpe?.fase === 'golpe' ? 0.15 : 0), 0, 1);
    R.actualizar(dt, t);
  }

  /** Postura de la reacción al golpe recibido: latigazo, doblarse, trastabillar, rodilla que cede. */
  _posturaGolpeado(obj, dt) {
    const rc = this.reac;
    if (rc) {
      rc.t += dt;
      const k = rc.t < 0.06 ? rc.t / 0.06 : 1 - suave(0.06, rc.dur, rc.t), f = Math.min(1.2, rc.f);
      if (rc.zona === 'cabeza') {
        if (rc.tipo === 'recto') { obj.inclinar -= 0.38 * f * k; obj.dz -= 0.05 * f * k; obj.giro += rc.lx * 0.12 * f * k; }
        else if (rc.tipo === 'gancho') { obj.lateral -= rc.lx * 0.4 * f * k; obj.giro += rc.lx * 0.35 * f * k; obj.dx += rc.lx * 0.04 * f * k; }
        else if (rc.tipo === 'upper') { obj.inclinar -= 0.5 * f * k; obj.agachar -= 0.15 * f * k; }
      } else {
        obj.inclinar += 0.3 * f * k; obj.agachar += 0.2 * f * k;
        if (rc.tipo === 'gancho') obj.lateral -= rc.lx * 0.2 * f * k;
      }
      if (rc.t >= rc.dur) this.reac = null;
    }
    if (this.trastabilla > 0) { const k = Math.min(1, this.trastabilla * 2); obj.inclinar -= 0.18 * k; obj.agachar += 0.08 * k; obj.lateral += Math.sin(this.t * 9) * 0.1 * k; }
    const ro = this.rodilla;
    if (ro) {
      ro.t += dt;
      const k = Math.sin(Math.PI * clamp(ro.t / ro.dur, 0, 1));
      obj.agachar += 0.6 * k; obj.lateral += -ro.lado * 0.3 * k; obj.dx += ro.lado * 0.03 * k; obj.inclinar += 0.15 * k;
      if (ro.t >= ro.dur) this.rodilla = null;
    }
  }

  _defensa(dt, jug) {
    const d = this.d, R = this.R;
    const cabeza = R.alturaCabeza();
    const pecho = R.pecho.getWorldPosition(_u).clone();
    const tz = this.torpeza;
    jug.manos.forEach((m, i) => {
      const a = i ? this.amenazas.der : this.amenazas.izq;
      const vel = m.vel.length();
      if (vel < 1.3) { a.decidida = false; return; }
      if (a.decidida || this.reaccion || vel < 2.2) return;
      // ¿va a la cabeza o al cuerpo? (aproximación más cercana de la trayectoria)
      const vd = _w.copy(m.vel).divideScalar(vel);
      const cerca = (P) => _v.subVectors(P, m.pos).cross(vd).length();
      const alCuerpo = cerca(pecho) + 0.06 < cerca(cabeza);
      const obj = alCuerpo ? pecho : cabeza;
      _v.subVectors(obj, m.pos); const dist = _v.length(); _v.divideScalar(dist);
      const hacia = m.vel.dot(_v) / vel;
      if (hacia < 0.55 || dist > 0.8) return;
      a.decidida = true;
      const tImpacto = dist / Math.max(0.1, m.vel.dot(_v));
      let p = d.pDef * this.e.defensa * (1 - 0.55 * tz) * (this.aturdido > 0 ? 0.3 : 1) * (this.golpe?.fase === 'golpe' ? 0.25 : 1);
      if (tImpacto < d.reaccion * 0.6) p *= 0.4;   // demasiado rápido para verlo
      if (Math.random() > p) return;
      // tipo de defensa: trayectoria, estilo, cansancio y daño (tocado: se tapa más y se mueve menos)
      const lateral = Math.abs(vd.dot(_u.set(1, 0, 0).applyQuaternion(R.base.quaternion)));
      const fresco = 1 - tz, esq = this.e.esquiva, tocado = this.salud < 45 || this.conciencia < 45;
      const pesos = alCuerpo
        ? { codos: 0.6 + 0.3 * tz, retrocede: 0.25 * fresco, parada: 0.12 * fresco, atras: 0.1 * fresco }
        : lateral > 0.6
          ? { alta: 0.35 + 0.35 * tz, agacha: 0.45 * fresco * (0.5 + esq), atras: 0.15 * fresco, retrocede: 0.12, abrazo: tocado ? 0.25 * this.e.abrazo : 0 }
          : { alta: 0.25 + 0.4 * tz, parada: 0.3 * fresco, esquiva: 0.7 * fresco * esq, atras: 0.15 * fresco, retrocede: 0.12, agacha: 0.08 * fresco, abrazo: tocado && dist < 0.9 ? 0.25 * this.e.abrazo : 0 };
      let tipo = elegirPeso(pesos);
      // lado: alejarse del puño / con qué guante parar
      const loc = R.base.worldToLocal(_w.copy(m.pos));
      const lado = loc.x > 0 ? -1 : 1;
      const retraso = d.reaccion * azar(0.7, 1.2) * (1 + 0.9 * tz);
      setTimeoutJuego(this, retraso, () => {
        if (this.estado !== 'pelea' || this.reaccion) return;
        if (tipo === 'abrazo') { this._abrazar(); return; }
        const cubre = tipo === 'alta' || tipo === 'codos';
        this.reaccion = { tipo, lado, t: 0, ent: (cubre ? 0.08 : 0.09) * (1 + 0.6 * tz), dur: (cubre ? 0.5 : tipo === 'retrocede' ? 0.45 : 0.5) * (1 + 0.6 * tz * (cubre ? 1 : 0)),
          desde: m, guante: loc.x > 0 ? 'I' : 'D', error: new THREE.Vector3(azar(-1, 1), azar(-1, 0.3), azar(-1, 1)).multiplyScalar(0.035 * tz) };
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
    if (this.aturdido > 0.2 || this.higado > 0.3 || this.plexo > 0.3 || this.trastabilla > 0 || this.reaccion || this.reac?.f > 0.5) return;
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

  /** Secuencias de caída y de levantada: interpola entre posturas de suelo. */
  _caida(dt) {
    const P = this.R.pose, S = P.suelo, sq = this.seq;
    if ((this.estado === 'caido' || this.estado === 'ko' || this.estado === 'levantando') && sq) {
      this.caidaT += dt;
      if (sq.i < sq.pasos.length) {
        const [destino, dur, curva] = sq.pasos[sq.i];
        sq.t += dt;
        const x = clamp(sq.t / dur, 0, 1);
        const k = curva === 'gravedad' ? x * x : x * x * (3 - 2 * x);
        mezclarPose(S, sq.desde, destino, k);
        // contra las cuerdas: se desliza hasta ellas (o vuelve al centro al levantarse)
        if (this.caidaTipo === 'cuerdas' && this.cuerdasHasta && (sq.levantar ? sq.i === sq.pasos.length - 1 : sq.i === 0)) {
          this.pos.lerpVectors(this.cuerdasDesde, this.cuerdasHasta, x * x * (3 - 2 * x));
          this.R.base.position.copy(this.pos); this.R.base.updateMatrixWorld(true);
        }
        if (x >= 1) {
          if (!sq.levantar && sq.i === sq.contacto && !this.tocoLona) { this.tocoLona = true; this.eventos.caer?.(this.caidaTipo); }
          sq.i++; sq.t = 0; copiarPose(sq.desde, S);
        }
      } else if (sq.levantar) {
        this.estado = 'pelea'; this.seq = null; copiarPose(S, P0);
        this.aturdido = 2.5; this.conciencia = Math.max(this.conciencia, 35 + this.salud * 0.3); this.tocoLona = false;
        this.vel.set(0, 0, 0);
      } else {
        // en la lona: respira, algún intento torpe de moverse
        S.flojo = Math.min(1, S.flojo + dt * 0.2);
      }
      // si aún cae y no ha tocado (p.ej. contacto en el último paso), marca el contacto al terminar
      if (!sq.levantar && sq.i >= sq.pasos.length && !this.tocoLona) { this.tocoLona = true; this.eventos.caer?.(this.caidaTipo); }
    } else if (this.estado !== 'caido' && this.estado !== 'ko') {
      // de pie: vuelve a la postura neutra si quedó algo
      if (S.w > 0) mezclarPose(S, S, P0, Math.min(1, dt * 6));
    }
    if (this.seq) P.flojo = S.flojo; else P.flojo = Math.max(S.flojo, Math.max(0, P.flojo - dt * 2));
    P.caida = clamp(Math.max(S.tumb, S.cad / 0.45, S.piesW * 0.8, S.manosW * 0.5), 0, 1);
  }

  _guantes(dt, jug) {
    const R = this.R, P = R.pose, cans = this.cansancio, tz = this.torpeza;
    const cab = R.alturaCabeza();
    const m = R.base.matrixWorld;
    const bq = R.base.quaternion;
    const guardia = (L) => {
      const s = L === 'I' ? 1 : -1;
      const baja = 0.17 * cans + (this.aturdido > 0 ? 0.08 : 0) + (this.estado === 'descanso' ? 0.55 : 0);
      const loc = L === 'I' ? _v.set(0.1, -0.085 - baja, 0.2 - baja * 0.3) : _v.set(-0.085, -0.1 - baja, 0.12 - baja * 0.2);
      if (this.estado === 'descanso') loc.set(s * 0.26, -0.75, 0.05);
      // posición relativa a la cabeza, orientada con el cuerpo
      loc.applyQuaternion(bq);
      return loc.add(cab);
    };
    const objetivo = { I: guardia('I').clone(), D: guardia('D').clone() };
    const polo = { I: new THREE.Vector3(0.55, -1, -0.25), D: new THREE.Vector3(-0.55, -1, -0.25) };
    const rodar = { I: 1.15, D: 1.15 };
    let rapidez = 18;
    const enPecho = (x, y, z) => R.pecho.localToWorld(_w.set(x, y, z));
    // defensa
    const r = this.reaccion;
    if (r) {
      const k = r.t < r.ent ? suave(0, r.ent, r.t) : 1 - suave(r.dur - 0.12, r.dur, r.t);
      if (r.tipo === 'alta') {
        // guantes pegados a las sienes y la frente, codos cerrados; cansado los sube menos y peor
        for (const L of ['I', 'D']) {
          const s = L === 'I' ? 1 : -1;
          const tapa = _u.set(s * 0.06, 0.015 - 0.04 * tz, 0.105).applyQuaternion(bq).add(cab).add(r.error);
          objetivo[L].lerp(tapa, k); polo[L].set(s * 0.15, -1, 0.1);
        }
        rodar.I = rodar.D = 1.45; rapidez = 34;
      } else if (r.tipo === 'codos') {
        // cierra los codos sobre las costillas, guantes junto a la barbilla
        for (const L of ['I', 'D']) {
          const s = L === 'I' ? 1 : -1;
          objetivo[L].lerp(_u.copy(enPecho(s * 0.075, 0.1 - 0.05 * tz, 0.17)).add(r.error), k); polo[L].set(s * 0.25, -1, 0.15);
        }
        rodar.I = rodar.D = 1.5; rapidez = 32;
      } else if (r.tipo === 'parada') {
        // un guante sale a desviar el puño que llega
        const L = r.guante, s = L === 'I' ? 1 : -1;
        const pred = _u.copy(r.desde.pos).addScaledVector(r.desde.vel, 0.05);
        const dd = pred.sub(cab); if (dd.length() > 0.3) dd.setLength(0.3);
        const p = dd.add(cab).add(_w.set(s * 0.05 * k, 0, 0).applyQuaternion(bq));
        objetivo[L].lerp(p, k); rodar[L] = 1.6; rapidez = 46 * (1 - 0.4 * tz);
      } else if (r.tipo === 'abrazo') {
        // abraza: guantes por detrás de los hombros del jugador
        const aj = this._aJug, lat = _u.set(-aj.z, 0, aj.x);
        for (const L of ['I', 'D']) {
          const s = L === 'I' ? 1 : -1;
          const p = new THREE.Vector3().copy(jug.cabeza).addScaledVector(lat, -s * 0.21).addScaledVector(aj, 0.1); p.y -= 0.26;
          objetivo[L].lerp(p, k); polo[L].set(s, -0.4, -0.3);
        }
        rodar.I = rodar.D = 0.4; rapidez = 14;
      }
    }
    // golpeado: la guardia se abre; al cuerpo se tapa el costado
    const rc = this.reac;
    if (rc && rc.zona === 'cabeza' && rc.f > 0.35) {
      const k = (1 - suave(0, rc.dur, rc.t)) * Math.min(1, rc.f);
      for (const L of ['I', 'D']) { const s = L === 'I' ? 1 : -1; objetivo[L].add(_u.set(s * 0.09 * k, -0.08 * k, -0.05 * k).applyQuaternion(bq)); }
    }
    if (this.trastabilla > 0) {
      const k = Math.min(1, this.trastabilla * 2);
      for (const L of ['I', 'D']) { const s = L === 'I' ? 1 : -1; objetivo[L].add(_u.set(s * 0.16 * k, -0.18 * k + Math.sin(this.t * 11 + s) * 0.04 * k, -0.04 * k).applyQuaternion(bq)); }
    }
    if (this.higado > 0) {
      const k = Math.min(1, this.higado);
      objetivo.D.lerp(enPecho(-0.12, -0.2, 0.12), k * 0.85); polo.D.set(-0.2, -1, 0);
      objetivo.I.lerp(enPecho(0.05, -0.12, 0.2), k * 0.5);
    }
    if (this.plexo > 0) {
      const k = Math.min(1, this.plexo);
      for (const L of ['I', 'D']) { const s = L === 'I' ? 1 : -1; objetivo[L].lerp(enPecho(s * 0.06, -0.08, 0.17), k * 0.7); }
    }
    // golpe
    const g = this.golpe;
    if (g) {
      const L = g.def.lado, s = L === 'I' ? 1 : -1;
      if (g.fase === 'amago') {
        const k = suave(0, g.amago, g.t);
        // telegrafía: el guante retrocede y baja; el hombro carga
        const atras = _v.set(s * 0.04, g.def.forma === 'upper' ? -0.14 : -0.03, -0.07).applyQuaternion(bq);
        if (g.def.forma === 'gancho') atras.add(_w.set(s * 0.1, 0.02, -0.02).applyQuaternion(bq));
        objetivo[L].addScaledVector(atras, k);
      } else if (g.fase === 'golpe') {
        const k = clamp(g.t / g.dur, 0, 1), e = 1 - (1 - k) ** 2.2;
        if (g.def.forma === 'recto' || g.def.forma === 'cuerpo') { objetivo[L].lerpVectors(g.inicio, g.fin, e); rodar[L] = lerp(1.15, 0.1, e); polo[L].set(s * 1, -0.6, -0.3); }
        else if (g.def.forma === 'gancho') {
          const ctrl = _u.copy(g.inicio).lerp(g.fin, 0.5).add(_w.set(s * 0.38, 0.02, -0.05).applyQuaternion(bq));
          bezier(objetivo[L], g.inicio, ctrl, g.fin, e); rodar[L] = lerp(1.15, 1.5, e); polo[L].set(s * 1, 0.25, -0.4);
        } else {
          const ctrl = _u.copy(g.inicio).lerp(g.fin, 0.5).add(_w.set(0, -0.2, -0.02).applyQuaternion(bq));
          bezier(objetivo[L], g.inicio, ctrl, g.fin, e); rodar[L] = lerp(1.15, 2.3, e); polo[L].set(s * 0.6, -1, -0.1);
        }
      } else if (g.fase === 'vuelta') {
        const k = suave(0, g.vuelta, g.t);
        objetivo[L].lerpVectors(g.desde[L], objetivo[L], k);
      }
    }
    // en el suelo: los guantes van donde diga la postura (en el marco del cuerpo que cae)
    const S = P.suelo;
    if (S.manosW > 0.01) {
      for (const L of ['I', 'D']) {
        const s = L === 'I' ? 1 : -1;
        objetivo[L].lerp(_u.fromArray(L === 'I' ? S.manoI : S.manoD).applyMatrix4(R.caida.matrixWorld), Math.min(1, S.manosW));
        polo[L].lerp(_w.set(s, S.tumb > 0.5 ? 0 : -0.5, 0), Math.min(1, S.manosW));
      }
    }
    // los guantes que ceden al recibir un golpe bloqueado (muelle que vuelve)
    for (const L of ['I', 'D']) {
      const c = this.cede[L], cv = this.cedeV[L], w = 16;
      cv.addScaledVector(c, -w * w * dt).multiplyScalar(Math.max(0, 1 - 2 * 0.55 * w * dt)); c.addScaledVector(cv, dt);
      c.clampLength(0, 0.12);
      objetivo[L].add(c);
    }
    for (const L of ['I', 'D']) {
      // en golpe va directo; si no, muelle (más lento cuanto más tocado)
      if (g && g.def.lado === L && g.fase === 'golpe') { this.guantes[L].copy(objetivo[L]); this.guantesV[L].set(0, 0, 0); }
      else {
        const w = rapidez * (1 - 0.45 * tz);
        const st = { x: this.guantes[L], v: this.guantesV[L] };
        if (!this.iniciado) { st.x.copy(objetivo[L]); st.v.set(0, 0, 0); }
        const n = Math.max(1, Math.ceil(dt * w / 0.5)), h = dt / n;
        for (let i = 0; i < n; i++) { st.v.addScaledVector(_v.subVectors(objetivo[L], st.x), w * w * h).addScaledVector(st.v, -2 * w * h); st.x.addScaledVector(st.v, h); }
      }
      P.guante[L].copy(this.guantes[L]);
      P.polo[L].copy(polo[L]).transformDirection(m).normalize();
      P.rodar[L] = rodar[L];
    }
    this.iniciado = true;
  }
}

function bezier(out, a, c, b, t) {
  const u = 1 - t;
  out.set(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y, u * u * a.z + 2 * u * t * c.z + t * t * b.z);
  return out;
}
function elegirPeso(pesos) {
  let total = 0; for (const k in pesos) total += Math.max(0, pesos[k]);
  let r = Math.random() * total;
  for (const k in pesos) { r -= Math.max(0, pesos[k]); if (r <= 0) return k; }
  return Object.keys(pesos)[0];
}
// temporizador en tiempo de juego (respeta la pausa)
function setTimeoutJuego(ia, s, fn) { (ia._cola ||= []).push({ t: s, fn }); }
