// Boxeo: rival humanoide procedural con daño visible en la cara, IA que esquiva, bloquea, se cansa y
// devuelve golpes; asaltos con campana, descanso, KO / KOT / puntos. RV (ring con público) y RM (el rival
// en tu habitación). Ver NOTAS.md en esta carpeta.
import * as THREE from 'three';
import { registrarSonidos } from './sonidos.js';
import { crearRival } from './cuerpo.js';
import { crearPelo, clasificarGolpe, frontal, puntoCara, RX, RY, RZ, IDX_ZONA, ZONAS } from './cabeza.js';
import { TONOS } from './piel.js';
import { crearGuante } from './guante.js';
import { IA } from './ia.js';
import { crearRing } from './ring.js';
import { Sangre } from './sangre.js';
import { clamp, lerp, azar, dist2PuntoSegmento } from './util.js';

const FORMATOS = { '3x60': [3, 60], '3x120': [3, 120], '3x180': [3, 180], '6x180': [6, 180] };
const R_GUANTE = 0.06;                                   // radio de colisión del guante
const CENTRO_GUANTE = new THREE.Vector3(0, 0.006, -0.05); // en el espacio del guante
const DESCANSO = 30;
// Agarre por defecto del guante (mano DERECHA; la izquierda va en espejo), en el gripSpace de WebXR:
// −Z a lo largo del mango hacia el pulgar, +X sale del dorso, y por tanto +Y apunta hacia el antebrazo
// (los nudillos quedan hacia −Y). El mango de la Quest va inclinado ~35° hacia delante respecto a la
// perpendicular del antebrazo, así que la dirección del golpe en el grip es F = (0, −cos35°, −sin35°) y
// el «arriba» del puño (lado del pulgar) es U = (0, sin35°, −cos35°). El guante (−Z golpe, +Y dorso,
// −X pulgar) se lleva a esos ejes con Euler YXZ = (−55°, 0°, −90°). El desplazamiento centra el puño
// cerrado (unos 3 cm detrás de la cara de golpeo) en el origen del grip, que es el centro de los dedos.
const INCLINACION_MANGO = 35;
const AGARRE_GUANTE = { rot: [-(90 - INCLINACION_MANGO), 0, -90], pos: [0.004, 0.025, 0.017] };

export default {
  id: 'boxeo',
  nombre: 'Boxeo',
  descripcion: 'Golpea de verdad: el rival esquiva, bloquea, se cansa, se marca y sangra. Asaltos con campana, KO, KOT o puntos. Protege la cara con los guantes y mueve la cabeza para esquivar.',
  opciones: [
    { id: 'dificultad', nombre: 'Dificultad', tipo: 'opcion', opciones: [{ v: 'facil', n: 'Fácil' }, { v: 'normal', n: 'Normal' }, { v: 'dificil', n: 'Difícil' }, { v: 'campeon', n: 'Campeón' }], def: 'normal' },
    { id: 'estilo', nombre: 'Rival', tipo: 'opcion', opciones: [{ v: 'equilibrado', n: 'Completo' }, { v: 'fajador', n: 'Fajador' }, { v: 'estilista', n: 'Estilista' }, { v: 'saco', n: 'No pega' }], def: 'equilibrado' },
    { id: 'piel', nombre: 'Piel', tipo: 'color', opciones: TONOS, def: TONOS[1] },
    { id: 'pelo', nombre: 'Pelo', tipo: 'opcion', opciones: [{ v: 'calvo', n: 'Calvo' }, { v: 'rapado', n: 'Rapado' }, { v: 'corto', n: 'Corto' }, { v: 'rizado', n: 'Rizado' }], def: 'corto' },
    { id: 'barba', nombre: 'Barba', tipo: 'opcion', opciones: [{ v: 'no', n: 'Afeitado' }, { v: 'sombra', n: 'Sombra' }, { v: 'barba', n: 'Barba' }], def: 'sombra' },
    { id: 'complexion', nombre: 'Complexión', tipo: 'opcion', opciones: [{ v: 'ligero', n: 'Ligero' }, { v: 'medio', n: 'Medio' }, { v: 'pesado', n: 'Pesado' }], def: 'medio' },
    { id: 'guantes', nombre: 'Tus guantes', tipo: 'color', opciones: ['#b3121b', '#1d3f9c', '#141414', '#e8e4da', '#c9961a', '#1f7a3a'], def: '#b3121b' },
    { id: 'formato', nombre: 'Asaltos', tipo: 'opcion', opciones: [{ v: '3x60', n: '3 × 1 min' }, { v: '3x120', n: '3 × 2 min' }, { v: '3x180', n: '3 × 3 min' }, { v: '6x180', n: '6 × 3 min' }], def: '3x120' },
    { id: 'sangre', nombre: 'Sangre', tipo: 'opcion', opciones: [{ v: 'no', n: 'No' }, { v: 'moderado', n: 'Moderada' }, { v: 'intenso', n: 'Intensa' }], def: 'moderado' },
  ],
  async crear(ctx) {
    // migración: la v1 guardaba la sangre como sí/no; quien la tenía desactivada sigue sin sangre
    try { if (JSON.parse(localStorage.getItem('poli.boxeo'))?.sangre === false) { ctx.opciones.sangre = 'no'; ctx.guardarOpciones({ sangre: 'no' }); } } catch { /* sin datos */ }
    const j = new Boxeo(ctx); await j.iniciar(); return j;
  },
};

/** Nivel de gore: 0 sin sangre · 1 moderado · 1.8 intenso (acepta el antiguo sí/no). */
export function nivelGore(v) { return v === 'intenso' ? 1.8 : v === 'no' || v === false ? 0 : 1; }
function colorPelo(piel) { return piel === TONOS[0] ? '#4a2e1c' : piel === TONOS[1] ? '#2a1c14' : '#120d0b'; }
function opRival(o) {
  return { piel: o.piel, pelo: o.pelo, colorPelo: colorPelo(o.piel), barba: o.barba, complexion: o.complexion,
    calzon: o.guantes === '#1d3f9c' ? '#8e1a22' : '#1d3f9c', guantes: o.guantes === '#1d3f9c' || o.guantes === '#141414' ? '#a3161f' : '#183a8f', protector: '#2b78c9', sangre: nivelGore(o.sangre) > 0, gore: nivelGore(o.sangre) };
}

class Boxeo {
  constructor(ctx) {
    this.ctx = ctx; this.op = { ...ctx.opciones };
    this.mandosOcultos = true;
    this.t = 0; this.estado = 'cargando';
    this._v = new THREE.Vector3(); this._w = new THREE.Vector3(); this._q = new THREE.Quaternion();
  }

  async iniciar() {
    const { THREE: T, raiz, escena, entorno, audio, modo } = this.ctx;
    void T;
    registrarSonidos(audio);
    // entorno: HDRI de la nave para reflejos; en RV el fondo es nuestro pabellón oscuro
    try {
      const { entorno: env } = await entorno.cargarHDRI(this.ctx.renderer, 'nave');
      escena.environment = env;
    } catch { /* se queda el del núcleo */ }
    this._intensidadPrevia = escena.environmentIntensity ?? 1;
    if (modo === 'ar') { escena.background = null; escena.environmentIntensity = 0.9; }
    else { escena.background = new THREE.Color('#050609'); escena.environmentIntensity = 0.45; escena.fog = new THREE.FogExp2('#06070a', 0.035); }
    // luz principal con sombra (sigue al combate)
    this.luz = entorno.luzConSombra({ caja: 1.6, desde: [1.2, 4.5, 1.0], hacia: [0, 0, -0.5], mapa: 2048, intensidad: modo === 'ar' ? 1.6 : 3.2, color: '#fff3e2' });
    this.luz.shadow.camera.far = 12;
    raiz.add(this.luz, this.luz.target);
    if (modo === 'ar') { raiz.add(new THREE.HemisphereLight('#ffffff', '#555048', 0.5)); }
    // RV: ring; RM: receptor de sombras
    this.centro = new THREE.Vector3(0, 0, -0.9);
    if (modo !== 'ar') {
      this.ring = crearRing({ centro: this.centro });
      raiz.add(this.ring.grupo);
      // relleno frontal suave (sin sombra) para que la cara no quede negra
      const rel = new THREE.DirectionalLight('#cfd8ff', 0.6); rel.position.set(-1, 2, 2); raiz.add(rel);
      this.publico = audio.bucle('publico', { volumen: 0 });
      this.publico.ajustar(0.12);
    } else {
      this.receptor = entorno.receptorSombras(4, 4, 0.4);
      raiz.add(this.receptor);
    }
    this.sangre = new Sangre(raiz); this.sangre.activa = this.gore > 0;
    // rival
    this._crearRival();
    // guantes del jugador: cuelgan del agarre (ajustable desde la pausa). Ver AGARRE_GUANTE y NOTAS.md.
    this.ag = this.ctx.agarre('guante', AGARRE_GUANTE, 'Guantes');
    this.jug = {
      salud: 100, aguante: 100, conciencia: 100, puntos: 0,
      manos: ['izq', 'der'].map(lado => {
        const g = crearGuante({ color: this.op.guantes, pulgar: lado === 'der' ? -1 : 1, jugador: true });
        if (modo === 'pc') raiz.add(g.grupo); else this.ag.grupo(this.ctx.entrada[lado]).add(g.grupo);
        return { lado, g, pos: new THREE.Vector3(), pre: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(), enfriar: 0, dentro: false, lanzando: false, primera: true, pcPrev: new THREE.Vector3(), tipo: 'recto' };
      }),
      cabeza: new THREE.Vector3(), cuerpo: new THREE.Vector3(),
    };
    this.ctx.entrada.verMandos(false);
    // PC: cámara y golpes de teclado/ratón
    this.pc = { golpe: { izq: null, der: null }, esquiva: new THREE.Vector3(), base: new THREE.Vector3(0, 1.66, 0.05) };
    this.ctx.pc.camara([0, 1.66, 0.05], [0, 1.55, -1]);
    // interfaz
    this._crearHUD();
    this._crearViñeta();
    // audio del rival
    this.respira = audio.bucle('respira', { en: new THREE.Vector3(0, 1.6, -1), volumen: 0 });
    // pelea
    this.ia = new IA(this.R, { dificultad: this.op.dificultad, estilo: this.op.estilo === 'saco' ? 'equilibrado' : this.op.estilo, contraataca: this.op.estilo !== 'saco' });
    this._eventosIA();
    window.__boxeo = this._depuracion();
    if (modo === 'ar') await this._colocarRM();
    else this.nuevaPelea();
  }

  _crearRival() {
    const ctx = this.ctx;
    const R = crearRival(opRival(this.op));
    ctx.raiz.add(R.contenedor);
    R.alPaso = (p) => { if (Math.random() < 0.5) ctx.audio.sonar('cuenta', { en: p, volumen: 0.05, tono: 1.8 + Math.random() * 0.3 }); };
    this.R = R;
    if (this.ia) { this.ia.R = R; this._eventosIA(); }
  }
  _eventosIA() {
    const a = this.ctx.audio;
    this.ia.eventos.lanzar = (g) => {
      a.sonar('resoplido', { en: this.R.alturaCabeza(), volumen: 0.35 + 0.3 * Math.random(), tono: 0.9 + Math.random() * 0.25 });
      a.sonar('aire', { en: this.R.brazos[g.def.lado].centro, volumen: 0.25, tono: 1.2 });
    };
    this.ia.eventos.caer = (tipo) => {
      const suave = tipo === 'rodillas' || tipo === 'cuerdas';
      a.sonar('lona', { en: this.R.base.position, volumen: suave ? 0.6 : 1, tono: suave ? 1.15 : 0.95 });
      this.ctx.entrada.izq.vibrar(0.3, 80); this.ctx.entrada.der.vibrar(0.3, 80);
      if (this.publico) a.sonar('ovacion', { volumen: 0.8 });
    };
    // derribo (también el diferido del hígado): empieza la cuenta
    this.ia.eventos.derribo = () => { if (this.estado === 'asalto') this._empezarCuenta('rival'); };
    this.ia.eventos.separar = () => this._decir('break');
    this.ia.eventos.dolor = (zona, f, tipo) => {
      if (this.t - (this._ultDolor || 0) < 0.22) return;
      this._ultDolor = this.t;
      const en = this.R.alturaCabeza();
      if (zona === 'cabeza') { if (f > 0.2) a.sonar('quejido' + Math.floor(Math.random() * 4), { en, volumen: Math.min(1, 0.3 + f * 0.6), tono: 0.92 + Math.random() * 0.16 }); }
      else {
        a.sonar('expira' + Math.floor(Math.random() * 2), { en, volumen: Math.min(1, 0.4 + f * 0.5), tono: 0.95 + Math.random() * 0.1 });
        if (zona === 'higado' && f > 0.4) setTimeout(() => a.sonar('gemido', { en: this.R.alturaCabeza(), volumen: Math.min(1, 0.35 + f * 0.4), tono: 0.95 + Math.random() * 0.1 }), 260);
      }
    };
  }

  // ---------------- RM: colocar al rival en la habitación ----------------
  async _colocarRM() {
    this.estado = 'colocando';
    this.R.contenedor.visible = false;
    const fantasma = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: '#ffb020', transparent: true, opacity: 0.35, depthWrite: false });
    const cuerpo = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 1.2, 4, 12), mat); cuerpo.position.y = 0.85; fantasma.add(cuerpo);
    const cab = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), mat); cab.position.y = 1.65; fantasma.add(cab);
    const flecha = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.15, 12), mat); flecha.rotation.x = Math.PI / 2; flecha.position.set(0, 0.05, 0.3); fantasma.add(flecha);
    this.ctx.avisar('Apunta al suelo y pulsa el gatillo para colocar al rival', 6);
    const r = await this.ctx.sitio.colocar({ sobre: 'suelo', fantasma });
    fantasma.traverse(o => { o.geometry?.dispose(); }); mat.dispose();
    this.centro.copy(r.pos);
    this.R.contenedor.visible = true;
    this.nuevaPelea();
  }
  recolocar() { if (this.ctx.modo === 'ar') this._colocarRM(); }

  // ---------------- pelea ----------------
  nuevaPelea() {
    const [n, dur] = FORMATOS[this.op.formato] || FORMATOS['3x120'];
    this.asaltos = n; this.duracion = dur; this.asalto = 1; this.reloj = dur;
    this.tarjeta = []; this.puntosAsalto = { j: 0, r: 0 }; this.resultado = null;
    const ia = this.ia;
    ia.salud = 100; ia.aguante = 100; ia.conciencia = 100; ia.caidas = 0; ia.caidasAsalto = 0; ia.sudor = 0.05; ia.estado = 'quieto';
    ia.golpe = null; ia.cola = []; ia.reiniciarPose(); this._ocultarCuenta?.();
    for (const m of this.jug?.manos || []) m.g.limpiar();
    this.R.hinchazon.fill(0); this.R.hinchazonObj.fill(0); this.R.danos.reiniciar(); this.sangre.limpiar();
    this.cortes = [];
    Object.assign(this.jug, { salud: 100, aguante: 100, conciencia: 100, caidas: 0 });
    // posiciones de salida
    const jugPos = this._cabezaJugador(this._v).setY(this.centro.y);
    let pos;
    if (this.ctx.modo === 'ar') { pos = this.centro.clone(); this.ia.radio = 1.4; }
    else { pos = new THREE.Vector3(jugPos.x, 0, jugPos.z - 1.0); this.ia.radio = this.ring.medida / 2 - 0.45; }
    this.ia.centro.copy(this.centro);
    this.ia.ring = this.ring ? { centro: this.centro.clone(), medio: this.ring.medida / 2 } : null;
    this.sangre.ySuelo = this.centro.y;
    const a = this._w.copy(jugPos).sub(pos);
    ia.colocar(pos, Math.atan2(a.x, a.z));
    this.estado = 'previo'; this.cuentaAtras = 3;
    this.evento = 'Asalto 1';
    this._pintarMarcador(true);
    this.ctx.avisar(`Asalto 1 de ${n} · protege la cara`, 2.5);
  }
  _campana(veces = 1) { for (let i = 0; i < veces; i++) setTimeout(() => this.ctx.audio.sonar('campana', { volumen: 0.7 }), i * 260); }

  _empezarAsalto() {
    this.estado = 'asalto'; this.reloj = this.duracion; this.puntosAsalto = { j: 0, r: 0 };
    this.ia.pelear(); this._campana(1); this.evento = `Asalto ${this.asalto}`; this._pintarMarcador(true);
  }
  _finAsalto() {
    this._campana(3);
    this._puntuarAsalto();
    if (this.asalto >= this.asaltos) { this._decision(); return; }
    // ¿para el médico la pelea por un corte?
    const corte = this.R.danos.cortes.reduce((m, c) => Math.max(m, c.sev), 0);
    if (corte > 1.25 && Math.random() < 0.5) { this._terminar('KOT', 'El médico para la pelea por el corte del rival: ganas'); return; }
    this.estado = 'descanso'; this.reloj = DESCANSO; this.limpio = false;
    let esq;
    if (this.ring) { const h = this.ring.medida / 2 - 0.45; esq = new THREE.Vector3(this.centro.x - h * 0.85, 0, this.centro.z - h * 0.85); }
    else { const d = this._w.copy(this.ia.pos).sub(this._cabezaJugador(this._v)).setY(0).normalize(); esq = this.ia.pos.clone().addScaledVector(d, 0.6); }
    this.ia.descanso(esq);
    this.evento = 'Descanso'; this._pintarMarcador(true);
  }
  _puntuarAsalto() {
    const p = this.puntosAsalto;
    let j = 10, r = 10;
    if (p.j > p.r * 1.12 + 3) r = 9; else if (p.r > p.j * 1.12 + 3) j = 9;
    r -= this.ia.caidasAsalto; j -= this.jug.caidasAsalto || 0;
    this.tarjeta.push([Math.max(6, j), Math.max(6, r)]);
    this.jug.caidasAsalto = 0;
  }
  _decision() {
    const tj = this.tarjeta.reduce((s, x) => s + x[0], 0), tr = this.tarjeta.reduce((s, x) => s + x[1], 0);
    const txt = tj > tr ? `Ganas a los puntos ${tj}-${tr}` : tj < tr ? `Pierdes a los puntos ${tj}-${tr}` : `Empate ${tj}-${tr}`;
    this._terminar('Puntos', txt);
  }
  _terminar(tipo, texto) {
    this.estado = 'fin'; this.resultado = { tipo, texto };
    this.evento = `${tipo}: ${texto}`;
    if (this.ia.estado !== 'ko' && this.ia.estado !== 'caido') this.ia.descanso(null);
    this._pintarMarcador(true);
    this.ctx.avisar(`${tipo} · ${texto}`, 6);
    const d = this.ctx.datos(); d.peleas = (d.peleas || 0) + 1; if (/ganas/i.test(texto)) d.victorias = (d.victorias || 0) + 1; this.ctx.guardarDatos(d);
    if (this.publico) this.ctx.audio.sonar('ovacion', { volumen: 1 });
  }

  // ---------------- cuenta ----------------
  _empezarCuenta(quien) {
    this.cuenta = { quien, n: 0, t: 0, levanta: 11, mash: 0 };
    if (quien === 'rival') {
      const ia = this.ia;
      const pKO = 0.12 * (ia.caidas - 1) + (ia.salud < 30 ? 0.35 : 0) + (ia.salud < 12 ? 1 : 0);
      this.cuenta.levanta = Math.random() < pKO ? 11 : clamp(Math.round(9 - ia.salud / 16 + azar(0, 3)), 3, 9);
      if (ia.caidasAsalto >= 3) { this.cuenta.levanta = 99; }
      this.estado = 'caidaRival';
      this.evento = '¡Al suelo!';
    } else {
      this.estado = 'caidaJugador'; this.evento = 'Estás en la lona: pulsa los gatillos';
      this.jug.caidas = (this.jug.caidas || 0) + 1; this.jug.caidasAsalto = (this.jug.caidasAsalto || 0) + 1;
      this.ia.descanso(null); this.ia.estado = 'descanso';
    }
    this._pintarMarcador(true);
  }
  _tickCuenta(dt) {
    const c = this.cuenta;
    c.t += dt;
    if (c.quien === 'rival' && this.ia.estado === 'caido' && !this.ia.tocoLona) return;   // la cuenta empieza al tocar la lona
    if (c.t >= 1) {
      c.t -= 1; c.n++;
      this.ctx.audio.sonar('cuenta', { volumen: 0.8, en: this.R.base.position });
      this._decir(['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'][c.n - 1]);
      this._pintarCuenta(c.n);
      if (c.quien === 'rival') {
        if (this.ia.caidasAsalto >= 3 && c.n >= 3) { this._ocultarCuenta(); this.ia.noqueado(); this._terminar('KOT', 'Tres caídas en el asalto: ganas'); return; }
        if (c.n === c.levanta) this.ia.levantarse();
        if (c.n >= 10 && this.ia.estado !== 'pelea' && this.ia.estado !== 'levantando') { this._ocultarCuenta(); this.ia.noqueado(); this._terminar('KO', `Ganas por KO en el asalto ${this.asalto}`); return; }
      } else {
        if (c.n >= 10) { this._ocultarCuenta(); this._terminar('KO', 'Te han noqueado'); return; }
      }
    }
    if (c.quien === 'rival' && this.ia.estado === 'pelea') { this._ocultarCuenta(); this.estado = 'asalto'; this.evento = 'Sigue la pelea'; this._pintarMarcador(true); }
    if (c.quien === 'jugador') {
      // levantarse: pulsar gatillos (o clic / Q en el PC)
      const e = this.ctx.entrada;
      for (const m of [e.izq, e.der]) if (m.pulsado('gatillo') || m.pulsado('a')) c.mash += 10 + this.jug.salud * 0.08;
      c.mash = Math.max(0, c.mash - dt * 6);
      if (c.mash >= 100) {
        this._ocultarCuenta(); this.estado = 'asalto'; this.jug.conciencia = 35 + this.jug.salud * 0.3;
        if (this.jug.caidasAsalto >= 3) { this._terminar('KOT', 'Tres caídas en el asalto: pierdes'); return; }
        this.ia.pelear(); this.evento = 'Sigue la pelea'; this._pintarMarcador(true);
      }
    }
  }
  _decir(texto) {
    try {
      if (!window.speechSynthesis) return;
      const u = new SpeechSynthesisUtterance(texto); u.lang = 'es-ES'; u.rate = 1.05; u.pitch = 0.8; u.volume = 0.9;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch { /* sin voz */ }
  }

  // ---------------- jugador ----------------
  get gore() { return nivelGore(this.op.sangre); }
  _cabezaJugador(out) { return this.pc?.vista ? out.copy(this.pc.base) : this.ctx.camara.getWorldPosition(out); }

  _actualizarGuantes(dt) {
    const e = this.ctx.entrada, cam = this.ctx.camara, pc = this.ctx.modo === 'pc';
    for (const m of this.jug.manos) {
      const mano = e[m.lado];
      m.pre.copy(m.pos);
      if (!pc) {
        // el guante cuelga de ag.grupo(mano): su matriz de mundo ya lleva el ajuste del agarre
        const g = m.g.grupo;
        g.position.set(0, 0, 0); g.updateMatrixWorld(true);
        g.matrixWorld.decompose(this._v, m.quat, this._w);
        m.pos.copy(CENTRO_GUANTE).applyMatrix4(g.matrixWorld);
        mano.velocidadEn(m.pos, m.vel);
        g.visible = mano.conectada;
      } else this._guantePC(m, dt, cam);
      if (m.primera) { m.pre.copy(m.pos); m.primera = false; }
      m.enfriar = Math.max(0, m.enfriar - dt);
      // gasto de aguante al lanzar
      const v = m.vel.length();
      if (!m.lanzando && v > 3) { m.lanzando = true; this.jug.aguante = Math.max(0, this.jug.aguante - (2.5 + v * 0.35)); if (v > 4.5) this.ctx.audio.sonar('aire', { en: m.pos, volumen: Math.min(0.3, v * 0.03), tono: 0.9 + v * 0.04 }); }
      else if (m.lanzando && v < 1.5) m.lanzando = false;
    }
  }
  /** PC: guardia delante de la cara; clic = directo de derecha, botón dcho. = gancho de derecha, Q = jab, E = gancho de izquierda, Espacio = cubrirse. */
  _guantePC(m, dt, cam) {
    const e = this.ctx.entrada, lado = m.lado === 'der' ? 1 : -1;
    const cubre = e.tecla('Space');
    const guardia = cubre ? new THREE.Vector3(lado * 0.075, -0.06, -0.22) : new THREE.Vector3(lado * 0.17, -0.2, -0.36);
    // apuntar: rayo del ratón
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(e.der.quat);
    const ojo = cam.getWorldPosition(new THREE.Vector3());
    // el blanco está a la profundidad de la cabeza del rival; si el ratón apunta cerca, ayuda a apuntar
    const cabR = this.R.alturaCabeza();
    const blanco = ojo.clone().addScaledVector(dir, clamp(cabR.distanceTo(ojo), 0.45, 1.1));
    if (blanco.distanceTo(cabR) < 0.3) blanco.lerp(cabR, 0.6);
    const gp = this.pc.golpe;
    if (!gp[m.lado]) {
      const pulsa = m.lado === 'der' ? (e.der.pulsado('gatillo') && !e.der.ocupadaUI ? 'recto' : e.der.pulsado('agarre') ? 'gancho' : null)
        : (e.izq.pulsado('gatillo') ? 'recto' : e.izq.pulsado('agarre') ? 'gancho' : null);
      if (pulsa && this.estado !== 'caidaJugador') gp[m.lado] = { tipo: pulsa, t: 0, ida: pulsa === 'recto' ? 0.095 : 0.14, vuelta: 0.17 };
    }
    const g0 = guardia.clone().applyQuaternion(cam.quaternion).add(ojo);
    let p = g0;
    // mano virtual: antebrazo F y lado del pulgar U (en la cámara); guardia con el pulgar arriba-dentro
    const F = new THREE.Vector3(-lado * 0.12, 0.22, -1), U = new THREE.Vector3(-lado * Math.sin(0.45), Math.cos(0.45), 0);
    const g = gp[m.lado];
    if (g) {
      g.t += dt;
      const fin = blanco.clone().addScaledVector(dir, 0.12);
      let k = 0;
      if (g.t < g.ida) {
        k = g.t / g.ida; const s = 1 - (1 - k) ** 2;
        if (g.tipo === 'recto') p = g0.clone().lerp(fin, s);
        else { const c = g0.clone().lerp(fin, 0.5).add(new THREE.Vector3(lado * 0.35, 0.05, 0.1).applyQuaternion(cam.quaternion)); p = bez(g0, c, fin, s); }
      } else if (g.t < g.ida + g.vuelta) { k = 1 - (g.t - g.ida) / g.vuelta; p = fin.clone().lerp(g0, 1 - k * k * (3 - 2 * k)); }
      else gp[m.lado] = null;
      const s = k * k * (3 - 2 * k);
      if (g.tipo === 'recto') { F.lerp(dir.clone().applyQuaternion(cam.quaternion.clone().invert()), s); U.lerp(new THREE.Vector3(-lado, 0, 0), s * 0.9); }   // el directo gira el puño (palma abajo)
      else { F.lerp(new THREE.Vector3(-lado, 0.05, -0.35), s); U.lerp(new THREE.Vector3(0, 1, 0.1), s); }                                                 // gancho: antebrazo cruzado, puño vertical
    }
    const qGrip = gripVirtual(F.applyQuaternion(cam.quaternion), U.applyQuaternion(cam.quaternion));
    const A = this.ag.matriz(m.lado);
    const cLoc = CENTRO_GUANTE.clone().applyMatrix4(A).applyQuaternion(qGrip);
    const M = new THREE.Matrix4().compose(p.clone().sub(cLoc), qGrip, new THREE.Vector3(1, 1, 1)).multiply(A);
    if (this.ctx.raiz.parent) M.premultiply(this.ctx.raiz.matrixWorld.clone().invert());
    M.decompose(m.g.grupo.position, m.g.grupo.quaternion, this._w);
    m.quat.copy(m.g.grupo.quaternion);
    m.pos.copy(p);
    const v = this._v.subVectors(m.pos, m.pcPrev).divideScalar(Math.max(1e-3, dt));
    m.vel.lerp(v, 0.7); m.pcPrev.copy(m.pos);
    if (m.primera) m.vel.set(0, 0, 0);
  }
  _camaraPC(dt) {
    if (this.ctx.modo !== 'pc') return;
    if (this.pc.vista) { this.ctx.pc.camara(...this.pc.vista); return; }
    const e = this.ctx.entrada;
    const obj = new THREE.Vector3((e.tecla('KeyD') ? 0.2 : 0) - (e.tecla('KeyA') ? 0.2 : 0), e.tecla('KeyS') ? -0.25 : 0, e.tecla('KeyW') ? -0.1 : 0);
    if (this.estado === 'caidaJugador') obj.set(0.1, -1.0, 0.3);
    this.pc.esquiva.lerp(obj, 1 - Math.exp(-dt * 14));
    const b = this.pc.base, s = this.pc.esquiva, sac = this.sacudida || 0;
    const ox = (Math.random() - 0.5) * sac * 0.03, oy = (Math.random() - 0.5) * sac * 0.03;
    this.ctx.pc.camara([b.x + s.x + ox, b.y + s.y + oy, b.z + s.z], [s.x * 0.6 + ox, 1.55 + s.y * 0.8, -1]);
    this.sacudida = Math.max(0, sac - dt * 4);
  }

  // ---------------- golpes del jugador ----------------
  _comprobarGolpes() {
    if (!['asalto'].includes(this.estado)) return;
    const R = this.R, ia = this.ia;
    if (ia.estado !== 'pelea') return;
    const inv = R.cabezaInv, invPrev = R.cabezaInvPrev;
    const pL = new THREE.Vector3(), cL = new THREE.Vector3(), loc = new THREE.Vector3(), pt = new THREE.Vector3();
    const ax = RX + R_GUANTE, ay = RY + R_GUANTE, az = RZ + R_GUANTE;
    const A = R.cadera.getWorldPosition(new THREE.Vector3()).add(this._v.set(0, 0.06, 0));
    const B = R.pecho.getWorldPosition(new THREE.Vector3()).add(this._v.set(0, 0.1, 0));
    const rT = 0.15 * R.cx.w + R_GUANTE;
    for (const m of this.jug.manos) {
      if (m.enfriar > 0 || m.vel.lengthSq() < 1.2 * 1.2) continue;
      pL.copy(m.pre).applyMatrix4(invPrev); cL.copy(m.pos).applyMatrix4(inv);
      const largo = m.pre.distanceTo(m.pos);
      const n = Math.max(1, Math.ceil(largo / 0.015));
      let res = null;
      for (let i = 1; i <= n && !res; i++) {
        const s = i / n;
        pt.lerpVectors(m.pre, m.pos, s);
        // ¿guante o antebrazo del rival en medio? → bloqueo
        for (const L of ['I', 'D']) {
          const b = R.brazos[L];
          if (pt.distanceToSquared(b.centro) < (0.058 + R_GUANTE) ** 2 || dist2PuntoSegmento(pt, b.E, b.F) < (0.038 + R_GUANTE * 0.8) ** 2) { res = { tipo: 'bloqueo', punto: pt.clone(), L }; break; }
        }
        if (res) break;
        loc.lerpVectors(pL, cL, s);
        if ((loc.x / ax) ** 2 + (loc.y / ay) ** 2 + (loc.z / az) ** 2 < 1) {
          // punto de la superficie y normal (gradiente del elipsoide)
          const sup = loc.clone().divide(new THREE.Vector3(ax, ay, az)).normalize().multiply(new THREE.Vector3(RX, RY, RZ));
          const nrm = new THREE.Vector3(sup.x / (RX * RX), sup.y / (RY * RY), sup.z / (RZ * RZ)).transformDirection(R.cabezaMatriz);
          res = { tipo: 'cabeza', local: sup, punto: sup.clone().applyMatrix4(R.cabezaMatriz), normal: nrm };
          break;
        }
        const cierre = new THREE.Vector3();
        if (dist2PuntoSegmento(pt, A, B, cierre) < rT * rT && ia.R.pose.caida < 0.1) {
          const nrm = pt.clone().sub(cierre).normalize();
          res = { tipo: 'cuerpo', punto: cierre.clone().addScaledVector(nrm, rT - R_GUANTE), normal: nrm };
        }
      }
      if (res) this._golpeJugador(m, res);
    }
  }
  /** Aplica un golpe del jugador. res: { tipo: 'cabeza'|'cuerpo'|'bloqueo', punto, normal, local } */
  _golpeJugador(m, res, vForzada = null) {
    const R = this.R, ia = this.ia, a = this.ctx.audio, mano = this.ctx.entrada[m.lado];
    const vRel = this._v.copy(m.vel);
    if (res.tipo === 'cabeza') vRel.sub(R.cabezaVel);
    const nrm = res.normal || this._w.copy(vRel).normalize().negate();
    let vImp = vForzada ?? Math.max(0, -vRel.dot(nrm));
    m.enfriar = 0.22;
    if (res.tipo === 'bloqueo') {
      vImp = vForzada ?? m.vel.length();
      if (vImp < 1) return;
      // golpe parado: sonido sordo, los guantes ceden algo, la cabeza apenas se mueve y casi no duele
      const parada = ia.reaccion?.tipo === 'parada';
      a.sonar(parada ? 'parada' : 'bloqueoSordo', { en: res.punto, volumen: Math.min(1, 0.3 + vImp / 7), tono: 0.9 + Math.random() * 0.2 });
      if (!parada && vImp > 4) a.sonar('bloqueo', { en: res.punto, volumen: Math.min(0.5, vImp / 16), tono: 0.8 });
      mano.vibrar(Math.min(1, 0.2 + vImp / 10), 25);
      const dirB = m.vel.clone().normalize();
      ia.bloqueado(dirB, vImp, parada ? res.L : null);
      R.impulsoPecho(dirB.clone().multiplyScalar(vImp * 0.25));
      R.impulsoCabeza(R.alturaCabeza().add(this._w.set(0, -0.05, 0)), dirB.multiplyScalar(vImp * 0.12));
      this.puntosAsalto.j += 0.3;
      return;
    }
    if (vImp < 0.9) { a.sonar(res.tipo === 'cabeza' ? 'cara0' : 'cuerpo0', { en: res.punto, volumen: 0.12, tono: 1.3 }); return; }
    const cans = 0.55 + 0.45 * this.jug.aguante / 100;
    const contra = ia.atacando;
    let D = 1.15 * Math.pow(Math.max(0, vImp - 0.9), 1.3) * cans * (contra ? 1.4 : 1);
    const dir = m.vel.clone().normalize();
    const J = dir.clone().multiplyScalar(2.3 * vImp * 0.55);
    const tipo = this._tipoGolpe(m.vel, res.tipo);
    m.tipo = tipo;
    if (res.tipo === 'cabeza') {
      const z = clasificarGolpe(res.local);
      D *= z.zona === 'nuca' ? 0.4 : 1;
      R.impulsoCabeza(res.punto, J);
      a.sonar('cara' + Math.floor(Math.random() * 3), { en: res.punto, volumen: Math.min(1.2, 0.25 + vImp / 7), tono: 1.08 - Math.min(0.25, vImp * 0.025) + Math.random() * 0.08 });
      mano.vibrar(Math.min(1, 0.3 + vImp / 7), Math.round(25 + vImp * 6));
      ia.recibir(D, z.ko, dir, 'cabeza', { tipo, zonaCara: z.zona, f: D / 20, punto: res.punto });
      this._marcarCara(res.local, z, D, dir, m);
      this.puntosAsalto.j += D + 2;
      if (contra && D > 6) this.evento = '¡Contragolpe!';
      if (D > 16 && this.publico) a.sonar('ovacion', { volumen: Math.min(1, D / 30) });
    } else {
      // cuerpo: hígado (lado derecho del rival, -X local) o plexo
      const loc = R.base.worldToLocal(res.punto.clone());
      const higado = loc.x < -0.03 && loc.y > 0.95 && loc.y < 1.2;
      R.impulsoPecho(J.clone().multiplyScalar(1.6));
      a.sonar('cuerpo' + Math.floor(Math.random() * 2), { en: res.punto, volumen: Math.min(1.2, 0.3 + vImp / 7), tono: 1 + Math.random() * 0.1 });
      mano.vibrar(Math.min(1, 0.35 + vImp / 7), Math.round(30 + vImp * 5));
      ia.recibir(D * 0.8, 0.15, dir, higado ? 'higado' : 'cuerpo', { tipo, punto: res.punto });
      const ang = Math.atan2(loc.x, loc.z), u = 0.5 + ang / (2 * Math.PI), v = clamp((loc.y - 0.82) / 0.685, 0, 1);
      R.danos.marcaCuerpo(u, v, D / 14, this.t);
      this.puntosAsalto.j += D * 0.8 + 1;
      if (higado && D > 12) this.evento = 'Al hígado';
    }
    this._pintarMarcador();
  }
  /** Tipo de golpe por la dirección del guante en el espacio del rival (que mira a +Z). */
  _tipoGolpe(vel, zona) {
    const l = vel.clone().applyQuaternion(this.R.base.quaternion.clone().invert());
    const adelante = Math.max(0, -l.z), lat = Math.abs(l.x), sube = l.y;
    if (sube > 0.6 * vel.length() && sube > adelante * 0.7) return 'upper';
    if (lat > adelante * 0.8) return 'gancho';
    return zona === 'cuerpo' ? 'cuerpo' : 'recto';
  }

  /** Daño visible: moratón, hinchazón por zonas, cortes, sangre. */
  _marcarCara(local, z, D, dir, m = null) {
    const R = this.R, dn = R.danos, f = frontal(local);
    dn.golpe(f.fx, f.fy, D / 16, this.t);
    const hinchar = (id, k = 1) => { const i = IDX_ZONA[id]; R.hinchazonObj[i] = Math.min(ZONAS[i].max, R.hinchazonObj[i] + D * 0.00022 * k); };
    const L = z.lado;
    switch (z.zona) {
      case 'ceja': hinchar('ceja' + L); hinchar('ojo' + L, 0.4); break;
      case 'ojo': hinchar('ojo' + L); hinchar('pom' + L, 0.5); hinchar('ceja' + L, 0.3); break;
      case 'pomulo': hinchar('pom' + L); hinchar('ojo' + L, 0.5); break;
      case 'boca': hinchar(f.fy > -0.47 ? 'labioSup' : 'labioInf'); hinchar(f.fy > -0.47 ? 'labioInf' : 'labioSup', 0.3); break;
      case 'nariz': hinchar('nariz'); hinchar('ojoI', 0.2); hinchar('ojoD', 0.2); break;
      case 'frente': hinchar('frente'); break;
      case 'sien': hinchar('ceja' + L, 0.6); hinchar('frente', 0.4); break;
      case 'mandibula': hinchar('mand' + L); break;
      case 'menton': hinchar('labioInf', 0.5); hinchar('mandI', 0.3); hinchar('mandD', 0.3); break;
    }
    // cortes y sangre
    const s = L === 'I' ? 1 : -1;
    // el gore progresa con el combate: con el daño acumulado (y el nivel elegido) la piel se abre antes
    const G = this.gore, desgaste = clamp(1 - this.ia.salud / 100, 0, 1);
    const umbral = (x) => x * (1.15 - 0.45 * desgaste) / Math.max(0.6, Math.sqrt(G || 1));
    const prob = (p) => Math.min(0.95, p * (0.7 + 0.6 * desgaste) * (G > 1.2 ? 1.35 : 1));
    const manoJ = m;
    let corte = null;
    if (z.zona === 'ceja' || z.zona === 'sien') {
      const h = R.hinchazon[IDX_ZONA['ceja' + L]];
      if (D > umbral(10) && (h > 0.003 || D > umbral(19)) && Math.random() < prob(0.55)) corte = dn.corte(s * azar(0.3, 0.5), azar(0.19, 0.25), Math.min(1.4, D / 25), this.t, s * azar(-0.5, 0.1));
    } else if (z.zona === 'boca' && D > umbral(9) && Math.random() < prob(0.45)) {
      corte = dn.corte(azar(-0.15, 0.15), f.fy > -0.47 ? -0.42 : -0.53, Math.min(1.2, D / 25), this.t, azar(-0.3, 0.3) + Math.PI / 2);
      hinchar(f.fy > -0.47 ? 'labioSup' : 'labioInf', 1.5);   // labio partido: se hincha más
    }
    else if (z.zona === 'pomulo' && D > umbral(21) && Math.random() < prob(0.35)) corte = dn.corte(s * 0.48, -0.15, Math.min(1.2, D / 28), this.t);
    else if (z.zona === 'nariz' && D > umbral(7)) dn.sangradoNasal(D / 20 * (1 + desgaste));
    // un golpe junto a un corte lo abre aunque no lo clasifique en esa zona
    for (const c of dn.cortes) if (!corte && Math.hypot(c.fx - f.fx, c.fy - f.fy) < 0.15 && D > umbral(8)) { corte = dn.corte(c.fx, c.fy, D / 40, this.t); }
    if (corte && !this.cortes.includes(corte)) { this.cortes.push(corte); this.evento = corte.fy < -0.3 ? 'Labio partido' : corte.fy < 0 ? 'Corte en el pómulo' : 'Corte en la ceja'; }
    // salpicadura si golpeas encima de una herida que sangra: a la lona, a tus guantes y a su pecho
    if (G > 0) {
      for (const c of dn.cortes) {
        if (Math.hypot(c.fx - f.fx, c.fy - f.fy) < 0.22 && c.sangra > 0.2) {
          const p = puntoCara(c.fx, c.fy, R.cab.forma, new THREE.Vector3()).applyMatrix4(R.cabezaMatriz);
          this.sangre.emitir(p, dir.clone().multiplyScalar(1.2).add(new THREE.Vector3(0, 0.6, 0)), Math.round((3 + D / 5) * G), 1.1);
          dn.mancha(c.fx, c.fy, Math.atan2(-dir.y, dir.x) + azar(-0.3, 0.3), 0.6 + D / 30);
          manoJ?.g.manchar(Math.min(2, (0.5 + c.sangra * 0.5) * G));
          dn.salpicarPecho(Math.round((2 + D / 6) * G));
          this.ctx.audio.sonar('salpica', { en: p, volumen: 0.4 });
        }
      }
      if (z.zona === 'nariz' && dn.nariz.sangra > 0.5) {
        const p = puntoCara(0, -0.3, R.cab.forma, new THREE.Vector3()).applyMatrix4(R.cabezaMatriz);
        this.sangre.emitir(p, dir.clone().multiplyScalar(0.8), Math.round(2 * G + dn.nariz.sangra), 0.8);
        manoJ?.g.manchar(0.5 * G);
        if (G > 1.2) dn.salpicarPecho(2);
      }
    }
  }

  /** Goteo de las heridas cada fotograma. */
  _goteo(dt) {
    const G = this.gore;
    if (!G) return;
    const R = this.R, dn = R.danos;
    const gotear = (fx, fy, ritmo) => {
      if (ritmo <= 0.05 || Math.random() > ritmo * dt * 1.6 * G) return;
      // la gota sale por debajo de la herida (la sangre baja por la cara)
      const p = puntoCara(fx * 0.9, Math.max(-0.95, fy - 0.35), R.cab.forma, new THREE.Vector3()).applyMatrix4(R.cabezaMatriz);
      this.sangre.emitir(p, R.cabezaVel.clone().multiplyScalar(0.3).add(new THREE.Vector3(0, -0.2, 0)), 1, 0.9);
    };
    for (const c of dn.cortes) gotear(c.fx, c.fy, c.sangra);
    if (dn.nariz.sangra > 0) gotear(0, -0.5, dn.nariz.sangra * 0.8);
    // gotas que caen de la barbilla cuando los regueros llegan abajo
    const barbilla = dn.cortes.reduce((n, c) => n + c.rastros.filter(r => r.cayo).length, 0) + dn.nariz.rastros.filter(r => r.cayo).length;
    if (barbilla && Math.random() < barbilla * dt * 0.8 * G) {
      const p = puntoCara(azar(-0.15, 0.15), -0.95, R.cab.forma, new THREE.Vector3()).applyMatrix4(R.cabezaMatriz);
      this.sangre.emitir(p, R.cabezaVel.clone().multiplyScalar(0.3).add(new THREE.Vector3(0, -0.3, 0)), 1, 1);
    }
  }

  // ---------------- golpes del rival ----------------
  _comprobarRival() {
    const ia = this.ia;
    if (!ia.enGolpe || ia.golpe.conectado || this.estado !== 'asalto') return;
    const g = ia.golpe, b = this.R.brazos[g.def.lado];
    const cab = this.jug.cabeza, cuerpo = this.jug.cuerpo;
    const largo = b.prev.distanceTo(b.centro), n = Math.max(1, Math.ceil(largo / 0.015));
    const p = new THREE.Vector3();
    for (let i = 1; i <= n; i++) {
      p.lerpVectors(b.prev, b.centro, i / n);
      for (const m of this.jug.manos) {
        if (p.distanceToSquared(m.pos) < (0.07 + 0.055) ** 2) { this._golpeRecibido(g, 'bloqueo', m); return; }
      }
      if (p.distanceToSquared(cab) < (0.105 + 0.065) ** 2) { this._golpeRecibido(g, 'cabeza'); return; }
      if (g.alCuerpo && p.distanceToSquared(cuerpo) < (0.18 + 0.065) ** 2) { this._golpeRecibido(g, 'cuerpo'); return; }
    }
  }
  _golpeRecibido(g, donde, mano = null) {
    const ia = this.ia, a = this.ctx.audio, e = this.ctx.entrada;
    ia.impacto();
    const base = g.def.dano * ia.d.dano * (0.6 + 0.4 * ia.aguante / 100);
    if (donde === 'bloqueo') {
      a.sonar('bloqueo', { en: mano.pos, volumen: 0.6, tono: 0.85 });
      e[mano.lado].vibrar(0.5, 40);
      this.jug.aguante = Math.max(0, this.jug.aguante - base * 0.3);
      this.jug.conciencia -= base * 0.12;
      this.puntosAsalto.r += 0.3;
      this.rojo = Math.max(this.rojo || 0, 0.12);
      return;
    }
    const D = donde === 'cabeza' ? base : base * 0.6;
    this.jug.salud = Math.max(0, this.jug.salud - D * 0.6);
    this.jug.conciencia -= D * (donde === 'cabeza' ? 1.5 : 0.5);
    this.jug.aguante = Math.max(0, this.jug.aguante - D * (donde === 'cuerpo' ? 1.5 : 0.4));
    this.puntosAsalto.r += D + 2;
    this.rojo = Math.min(1, (this.rojo || 0) + D / 10);
    this.sacudida = Math.min(1, (this.sacudida || 0) + D / 10);
    a.sonar('recibido', { volumen: Math.min(1, 0.4 + D / 15) });
    a.sonar('cara' + Math.floor(Math.random() * 3), { en: this.jug.cabeza, volumen: 0.5, tono: 0.9 });
    if (D > 9) a.sonar('pitido', { volumen: Math.min(0.6, D / 25) });
    const lado = g.def.lado === 'I' ? 'der' : 'izq';    // su izquierda te da en tu lado derecho
    e[lado].vibrar(Math.min(1, 0.5 + D / 15), 120); e[lado === 'der' ? 'izq' : 'der'].vibrar(Math.min(1, 0.3 + D / 20), 90);
    if (this.jug.conciencia <= 0) this._empezarCuenta('jugador');
    this._pintarMarcador();
  }

  // ---------------- interfaz ----------------
  _crearHUD() {
    const { Panel } = this.ctx;
    this.marcador = new Panel({ ancho: 0.62, alto: 0.34, interactivo: false, nombre: 'marcadorBoxeo' });
    this.ctx.raiz.add(this.marcador.mesh);
    this.marcador.mesh.position.set(0.9, 2.0, -1.6);
    this.panelCuenta = new Panel({ ancho: 0.36, alto: 0.3, interactivo: false, nombre: 'cuentaBoxeo', fondo: 'rgba(10,10,14,0.6)' });
    this.panelCuenta.mesh.visible = false; this.ctx.raiz.add(this.panelCuenta.mesh);
    this._marcadorT = 0;
  }
  _pintarMarcador(forzar = false) {
    if (!forzar && this.t - this._marcadorT < 0.25) { this._marcadorPend = true; return; }
    this._marcadorT = this.t; this._marcadorPend = false;
    const p = this.marcador.vaciar(), w = p.w;
    const mm = Math.max(0, Math.ceil(this.reloj ?? 0)), txtReloj = `${Math.floor(mm / 60)}:${String(mm % 60).padStart(2, '0')}`;
    const cab = this.estado === 'descanso' ? `DESCANSO · ${txtReloj}` : this.estado === 'fin' ? 'FINAL' : `ASALTO ${this.asalto ?? 1}/${this.asaltos ?? 3} · ${txtReloj}`;
    p.texto(w / 2, 22, cab, { tam: 46, peso: 800, alinear: 'center', color: this.estado === 'descanso' ? '#9ad0ff' : '#ffffff' });
    const fila = (y, nombre, salud, aguante, color) => {
      p.texto(30, y, nombre, { tam: 30, peso: 700, color });
      p.caja(170, y + 4, w - 200, 18, 'rgba(255,255,255,0.12)', 4); p.caja(170, y + 4, (w - 200) * clamp(salud / 100, 0, 1), 18, '#d33a3a', 4);
      p.caja(170, y + 28, w - 200, 10, 'rgba(255,255,255,0.12)', 3); p.caja(170, y + 28, (w - 200) * clamp(aguante / 100, 0, 1), 10, '#ffb020', 3);
    };
    fila(100, 'TÚ', this.jug.salud, this.jug.aguante, '#ff8a80');
    fila(160, 'RIVAL', this.ia.salud, this.ia.aguante, '#8ab4ff');
    const tj = (this.tarjeta || []).reduce((s, x) => s + x[0], 0), tr = (this.tarjeta || []).reduce((s, x) => s + x[1], 0);
    p.texto(30, 222, `Tarjeta ${tj}-${tr}  ·  caídas ${this.ia.caidas}-${this.jug.caidas || 0}`, { tam: 26, peso: 500, color: '#9aa3b5' });
    if (this.evento) p.texto(30, 262, this.evento, { tam: 32, peso: 700, color: '#ffb020' });
    if (this.estado === 'fin') p.texto(30, 305, 'Menú (Y / Esc) → Revancha', { tam: 24, peso: 500, color: '#9aa3b5' });
    p.pintar();
  }
  _colocarMarcador(dt) {
    const cab = this.jug.cabeza, r = this.ia.pos;
    const d = this._v.copy(r).sub(cab).setY(0); const l = d.length() || 1; d.divideScalar(l);
    const lado = this._w.set(-d.z, 0, d.x);
    const obj = cab.clone().addScaledVector(d, Math.max(1.4, l + 0.6)).addScaledVector(lado, 0.95); obj.y = this.centro.y + 2.05;
    const m = this.marcador.mesh;
    if (!this._marcadorPuesto) { m.position.copy(obj); this._marcadorPuesto = true; }
    m.position.lerp(obj, 1 - Math.exp(-dt * 1.5));
    m.lookAt(cab);
    if (this.panelCuenta.mesh.visible) {
      const pc = this.panelCuenta.mesh;
      if (this.cuenta?.quien === 'jugador') { const q = this.ctx.camara.getWorldQuaternion(this._q); pc.position.copy(cab).add(this._v.set(0, -0.05, -0.6).applyQuaternion(q)); pc.quaternion.copy(q); }
      else { pc.position.copy(this.R.base.position).add(this._v.set(0, 1.5, 0)).addScaledVector(d, -0.3); pc.lookAt(cab); }
    }
  }
  _pintarCuenta(n) {
    const p = this.panelCuenta.vaciar();
    p.texto(p.w / 2, 30, String(n), { tam: 220, peso: 800, alinear: 'center' });
    if (this.cuenta?.quien === 'jugador') p.texto(p.w / 2, 270, 'pulsa los gatillos', { tam: 26, peso: 600, alinear: 'center', color: '#ffb020' });
    p.pintar(); this.panelCuenta.mesh.visible = true;
  }
  _ocultarCuenta() { this.panelCuenta.mesh.visible = false; }

  _crearViñeta() {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { uRojo: { value: 0 }, uNegro: { value: 0 }, uFatiga: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uRojo; uniform float uNegro; uniform float uFatiga;
        void main(){ vec2 p = vUv * 2. - 1.; float r = length(p * vec2(1.0, 1.15));
          float vig = smoothstep(0.25, 1.3, r);
          vec3 c = mix(vec3(0.55, 0.0, 0.02), vec3(0.0), clamp(uNegro + uFatiga * 0.5, 0., 1.));
          float a = clamp(vig * (uRojo * 1.0 + uFatiga * 0.6) + uRojo * 0.08 + uNegro * (0.55 + 0.45 * vig), 0., 0.97);
          gl_FragColor = vec4(c, a); }`,
    });
    this.vineta = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    this.vineta.frustumCulled = false; this.vineta.renderOrder = 990;
    this.ctx.camara.add(this.vineta);
  }

  // ---------------- bucle ----------------
  actualizar(dt, t) {
    if (this.congelado) { this._camaraPC(dt); return; }
    this.t = t;
    const cab = this._cabezaJugador(this.jug.cabeza);
    const camQ = this.ctx.camara.getWorldQuaternion(this._q);
    this.jug.cuerpo.copy(cab).add(this._v.set(0, -0.42, 0.05).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, new THREE.Euler().setFromQuaternion(camQ, 'YXZ').y, 0))));
    this._camaraPC(dt);
    this._actualizarGuantes(dt);
    if (this.estado === 'colocando' || this.estado === 'cargando') return;
    // reloj
    if (this.estado === 'previo') { this.cuentaAtras -= dt; if (this.cuentaAtras <= 0) this._empezarAsalto(); }
    else if (this.estado === 'asalto') { this.reloj -= dt; if (this.reloj <= 0) this._finAsalto(); }
    else if (this.estado === 'descanso') {
      this.reloj -= dt;
      if (!this.limpio && this.reloj < DESCANSO - 4) {
        // el cutman limpia la sangre, aplica vaselina y baja algo la hinchazón
        this.limpio = true; this.R.danos.limpiar(); this.ia.recuperarDescanso();
        for (let i = 0; i < 12; i++) this.R.hinchazonObj[i] *= 0.85;
        this.jug.salud = Math.min(100, this.jug.salud + 12); this.jug.aguante = 100; this.jug.conciencia = Math.max(this.jug.conciencia, 70);
      }
      if (this.reloj <= 0) { this.asalto++; this._empezarAsalto(); }
    }
    else if (this.estado === 'caidaRival' || this.estado === 'caidaJugador') this._tickCuenta(dt);
    // jugador: recuperación
    const j = this.jug;
    if (this.estado === 'asalto') {
      j.aguante = Math.min(100, j.aguante + dt * 7);
      j.conciencia = Math.min(40 + j.salud * 0.6, j.conciencia + dt * 6);
    }
    // IA y animación
    const adelante = this._w.set(0, 0, -1).applyQuaternion(camQ).setY(0);
    if (this.pc.vista || adelante.lengthSq() < 1e-4) adelante.set(0, 0, -1);
    this.ia.actualizar(dt, t, { cabeza: cab, manos: j.manos, adelante: adelante.normalize().clone() });
    this._comprobarGolpes();
    this._comprobarRival();
    this._noAtravesar();
    this._goteo(dt);
    this.sangre.actualizar(dt);
    // marcador cada segundo y posición
    if (Math.floor(this.reloj ?? 0) !== this._ultSeg || this._marcadorPend) { this._ultSeg = Math.floor(this.reloj ?? 0); this._pintarMarcador(); }
    this._colocarMarcador(dt);
    // viñeta: golpe recibido, cansancio, caída
    this.rojo = Math.max(0, (this.rojo || 0) - dt * 1.6);
    const u = this.vineta.material.uniforms;
    u.uRojo.value = this.rojo;
    u.uFatiga.value = clamp(1 - j.conciencia / 60, 0, 1) * 0.6 + clamp(1 - j.aguante / 40, 0, 1) * 0.25;
    u.uNegro.value += ((this.estado === 'caidaJugador' ? 0.82 : 0) - u.uNegro.value) * Math.min(1, dt * 3);
    // audio de ambiente
    const cabR = this.R.alturaCabeza();
    this.respira.ajustar(clamp(this.ia.cansancio * 0.9 - 0.1, 0, 0.7) * (this.ia.estado === 'ko' ? 0.3 : 1), 0.9 + this.ia.cansancio * 0.25, cabR);
    if (this.ring) this.ring.actualizar(t, this.estado === 'caidaRival' ? 1 : this.estado === 'asalto' ? 0.25 + 0.4 * (this.rojo || 0) : 0.1);
    // luz y receptor siguen al combate
    const mid = this._w.copy(cab).setY(this.centro.y).lerp(this.ia.pos, 0.5);
    this.luz.target.position.copy(mid); this.luz.position.copy(mid).add(this._v.set(1.2, 4.5, 1.0));
    if (this.receptor) this.receptor.position.set(mid.x, this.centro.y + 0.001, mid.z);
  }

  /** Que los guantes no se metan dentro de la cabeza o el torso del rival (solo lo que se ve). */
  _noAtravesar() {
    const R = this.R, loc = new THREE.Vector3();
    for (const m of this.jug.manos) {
      loc.copy(m.pos).applyMatrix4(R.cabezaInv);
      const ax = RX + R_GUANTE * 0.85, ay = RY + R_GUANTE * 0.85, az = RZ + R_GUANTE * 0.85;
      const k = (loc.x / ax) ** 2 + (loc.y / ay) ** 2 + (loc.z / az) ** 2;
      if (k < 1) {
        // desplaza el guante (en el espacio de su padre: el agarre en XR, la raíz en el PC)
        const fuera = loc.clone().multiplyScalar(1 / Math.sqrt(k)).applyMatrix4(R.cabezaMatriz);
        const g = m.g.grupo, origen = g.getWorldPosition(new THREE.Vector3()).add(fuera.sub(m.pos));
        g.position.copy(g.parent.worldToLocal(origen));
      }
    }
  }

  acciones() {
    const l = [{ texto: 'Revancha', fn: () => this.nuevaPelea() }];
    if (this.estado === 'descanso') l.push({ texto: 'Saltar descanso', fn: () => { this.reloj = 0.01; } });
    return l;
  }

  aplicarOpciones(v, id) {
    this.op = { ...v };
    const ia = this.ia;
    if (id === 'dificultad' || id === 'estilo') ia.ajustar(v.dificultad, v.estilo === 'saco' ? 'equilibrado' : v.estilo, v.estilo !== 'saco');
    if (id === 'guantes') {
      for (const m of this.jug.manos) { m.g.mat.color.set(v.guantes); m.g.matCierre.color.set(v.guantes).multiplyScalar(0.55); }
      const o = opRival(v);
      for (const L of ['I', 'D']) { this.R.brazos[L].guante.mat.color.set(o.guantes); this.R.brazos[L].guante.matCierre.color.set(o.guantes).multiplyScalar(0.55); }
      this.R.matCalzon.color.set(o.calzon); this.R.matCalzon.sheenColor.set(o.calzon).lerp(new THREE.Color('#ffffff'), 0.55);
    }
    if (id === 'sangre') {
      const G = nivelGore(v.sangre);
      this.R.danos.sangre = G > 0; this.R.danos.gore = G; this.sangre.activa = G > 0;
      if (!G) { this.sangre.limpiar(); this.R.danos.limpiar(); for (const m of this.jug.manos) m.g.limpiar(); }
      this.R.danos.sucio = true;
    }
    if (id === 'piel' || id === 'pelo' || id === 'barba') {
      const o = opRival(v);
      this.R.piel.rehacer({ piel: o.piel, pelo: o.pelo, colorPelo: o.colorPelo, barba: o.barba });
      this.R.ponerPelo(o.pelo, o.colorPelo);
      this.R.danos.sucio = true;
    }
    if (id === 'complexion') this._rehacerRival();
    if (id === 'formato') this.ctx.avisar('Se aplicará en la próxima pelea (Revancha)', 2.5);
    void crearPelo;
  }
  _rehacerRival() {
    const viejo = this.R;
    const pos = this.ia.pos.clone(), yaw = this.ia.yaw;
    viejo.contenedor.removeFromParent(); this.ctx.entorno.liberar(viejo.contenedor);
    this._crearRival();
    // conserva el daño
    this.R.hinchazon = viejo.hinchazon; this.R.hinchazonObj = viejo.hinchazonObj;
    const d = this.R.danos; Object.assign(d, { moratones: viejo.danos.moratones, cortes: viejo.danos.cortes, manchas: viejo.danos.manchas, nariz: viejo.danos.nariz, marcas: viejo.danos.marcas, cuello: viejo.danos.cuello, pecho: viejo.danos.pecho, gotasPecho: viejo.danos.gotasPecho, sucio: true });
    this.R.colocar(pos, yaw); this.ia.iniciado = false;
  }

  destruir() {
    const e = this.ctx.escena;
    this.vineta.removeFromParent(); this.vineta.geometry.dispose(); this.vineta.material.dispose();
    this.publico?.parar(); this.respira?.parar();
    try { speechSynthesis?.cancel(); } catch { /* */ }
    e.environmentIntensity = this._intensidadPrevia ?? 1; e.fog = null;
    if (window.__boxeo?.juego === this) delete window.__boxeo;
  }

  // ---------------- depuración ----------------
  _depuracion() {
    const j = this;
    return {
      juego: j,
      get R() { return j.R; }, get ia() { return j.ia; },
      /**
       * Simula un golpe del jugador en una zona: 'menton', 'ceja', 'ojo', 'pomulo', 'boca', 'nariz', 'frente', 'cuerpo', 'higado'.
       * tipo: 'recto' | 'gancho' | 'upper' (cambia la dirección del guante y con ella la reacción).
       */
      golpear(zona = 'menton', v = 6, lado = 'I', mano = 'der', tipo = 'recto') {
        const R = j.R, s = lado === 'I' ? 1 : -1;
        const torcer = (dir) => {
          if (tipo === 'gancho') dir.multiplyScalar(0.45).add(new THREE.Vector3(-s, 0, 0).applyQuaternion(R.base.quaternion)).normalize();
          if (tipo === 'upper') dir.multiplyScalar(0.45).add(new THREE.Vector3(0, 1, 0)).normalize();
          return dir;
        };
        const sitios = { menton: [0, -0.85], ceja: [s * 0.4, 0.2], ojo: [s * 0.42, -0.02], pomulo: [s * 0.55, -0.15], boca: [s * 0.08, -0.5], nariz: [0, -0.15], frente: [0, 0.5], mandibula: [s * 0.7, -0.55], sien: [s * 0.85, 0.15] };
        const m = j.jug.manos.find(x => x.lado === mano);
        if (zona === 'cuerpo' || zona === 'higado') {
          const p = R.base.localToWorld(new THREE.Vector3(zona === 'higado' ? -0.1 : 0, 1.1, 0.13));
          const dir = torcer(p.clone().sub(j.jug.cabeza).normalize());
          m.vel.copy(dir).multiplyScalar(v);
          j._golpeJugador(m, { tipo: 'cuerpo', punto: p, normal: dir.clone().negate() }, v);
          return;
        }
        const [fx, fy] = sitios[zona] || sitios.menton;
        const local = puntoCara(fx, fy, R.cab.forma, new THREE.Vector3());
        const punto = local.clone().applyMatrix4(R.cabezaMatriz);
        const nrm = new THREE.Vector3(local.x / (RX * RX), local.y / (RY * RY), local.z / (RZ * RZ)).transformDirection(R.cabezaMatriz);
        const dir = torcer(nrm.clone().negate());
        m.vel.copy(dir).multiplyScalar(v);
        const est = j.estado; if (j.ia.estado === 'pelea') j._golpeJugador(m, { tipo: 'cabeza', local, punto, normal: nrm }, v); else return est;
      },
      estado() { return { estado: j.estado, reloj: j.reloj, asalto: j.asalto, rival: { salud: j.ia.salud, aguante: j.ia.aguante, conciencia: j.ia.conciencia, estado: j.ia.estado, caidas: j.ia.caidas }, jugador: { ...j.jug, manos: undefined }, evento: j.evento, hinchazon: j.R.hinchazon.map(x => +x.toFixed(4)) }; },
      /** Golpe que choca con su guante (bloqueado). */
      bloquear(v = 6, L = 'I') { const b = j.R.brazos[L], m = j.jug.manos[1]; m.vel.copy(b.centro).sub(j.jug.cabeza).normalize().multiplyScalar(v); j._golpeJugador(m, { tipo: 'bloqueo', punto: b.centro.clone(), L }, v); },
      /** Fuerza una defensa: 'alta' | 'codos' | 'parada' | 'esquiva' | 'agacha' | 'atras' | 'retrocede' | 'abrazo'. */
      defender(tipo = 'alta') {
        const ia = j.ia, m = j.jug.manos[1];
        if (tipo === 'abrazo') { ia.reaccion = null; ia._abrazar(); return; }
        ia.reaccion = { tipo, lado: 1, t: 0, ent: 0.1, dur: 1.5, desde: m, guante: 'I', error: new THREE.Vector3() };
      },
      /** Fuerza una caída: 'espaldas' | 'lado' | 'rodillas' | 'cuatro' | 'cuerdas' (cuerdas solo en RV). */
      caer(tipo = 'espaldas') {
        const ia = j.ia, dir = new THREE.Vector3(0, 0, -1).applyQuaternion(j.R.base.quaternion);
        const info = { espaldas: { tipo: 'upper' }, lado: { tipo: 'gancho' }, rodillas: { zona: 'higado' }, cuatro: { zona: 'cuerpo' }, cuerdas: {} }[tipo] || {};
        if (tipo === 'cuerdas' && !ia.ring) return 'sin ring';
        const r = Math.random, cc = ia._cercaCuerdas; Math.random = () => (tipo === 'cuatro' ? 0.7 : 0.01); ia._cercaCuerdas = () => tipo === 'cuerdas';
        try { ia.caer(dir, info); } finally { Math.random = r; ia._cercaCuerdas = cc; }
        return ia.caidaTipo;
      },
      empezar() { if (j.estado === 'fin') j.nuevaPelea(); if (j.estado === 'previo') j._empezarAsalto(); },
      quieto(si = true) { j.ia.contraataca = !si; },
      tiempo(seg) { j.reloj = seg; },
      congelar(si = true) { j.congelado = si; },
      /** PC: cámara fija para inspeccionar (null para volver). vista([x,y,z],[x,y,z]) o vista('cara') */
      vista(pos, mira) {
        if (pos === 'cara' || pos === 'perfil' || pos === 'cuerpo') {
          const c = j.R.alturaCabeza(), f = new THREE.Vector3(0, 0, 1).applyQuaternion(j.R.base.quaternion), l = new THREE.Vector3(1, 0, 0).applyQuaternion(j.R.base.quaternion);
          if (pos === 'cuerpo') { c.y -= 0.55; pos = c.clone().addScaledVector(f, 1.6).addScaledVector(l, 0.5).toArray(); }
          else pos = c.clone().addScaledVector(f, pos === 'cara' ? 0.36 : 0.15).addScaledVector(l, pos === 'perfil' ? 0.32 : 0).toArray();
          mira = c.toArray();
        }
        j.pc.vista = pos ? [pos, mira] : null;
      },
    };
  }
}

/**
 * Pose del grip que tendría una mano real con el antebrazo hacia F y el lado del pulgar hacia U (mundo),
 * según los ejes del gripSpace (+X dorso de la derecha / palma de la izquierda, −Z pulgar, +Y hacia el
 * brazo) y con el mango inclinado INCLINACION_MANGO hacia delante. Vale para las dos manos: X = F × U.
 */
function gripVirtual(F, U) {
  const f = F.clone().normalize(), u = U.clone().addScaledVector(f, -U.dot(f)).normalize();
  const a = THREE.MathUtils.degToRad(INCLINACION_MANGO);
  const x = new THREE.Vector3().crossVectors(f, u).normalize();
  const z = u.clone().multiplyScalar(-Math.cos(a)).addScaledVector(f, -Math.sin(a)).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
function bez(a, c, b, t) { const u = 1 - t; return new THREE.Vector3(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y, u * u * a.z + 2 * u * t * c.z + t * t * b.z); }
void lerp;
