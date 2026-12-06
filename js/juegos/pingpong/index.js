// Ping pong: mesa reglamentaria con física propia de la pelota (ver fisica.js), pala en la mano con barrido
// continuo, saque lanzando la pelota con la otra mano, rival IA con estilo y errores, reglas oficiales
// (11 puntos, diferencia de 2, saque cada 2) y modo peloteo con lanzapelotas.
// Todo el juego vive en el MARCO DE LA MESA (grupo `mesa`): en RV/PC está fija delante del jugador y en RM
// se coloca sobre tu suelo con sitio.colocar. Depuración: window.__pingpong.
import * as THREE from 'three';
import * as F from './fisica.js';
import { crearMesa, crearPala, crearPelota, crearSala, crearRival, crearLanzador, crearAyuda, PALA } from './modelos.js';
import { prepararSonidos, porImpulso } from './sonidos.js';
import { Rival } from './rival.js';

const COLORES_GOMA = ['#b3172b', '#1f5fbf', '#2f8f3a', '#c2185b', '#6a3fb5', '#e0e0e0'];
const COLORES_MESA = ['#1d3f73', '#1f4d36', '#202326', '#3c4a5a', '#6a2430'];
const OPCIONES = [
  { id: 'modo', nombre: 'Modo', tipo: 'opcion', opciones: [{ v: 'partido1', n: 'Partido' }, { v: 'partido3', n: 'Al mejor de 3' }, { v: 'peloteo', n: 'Peloteo' }], def: 'partido1' },
  { id: 'dificultad', nombre: 'Dificultad', tipo: 'opcion', opciones: [{ v: 'facil', n: 'Fácil' }, { v: 'normal', n: 'Normal' }, { v: 'dificil', n: 'Difícil' }, { v: 'pro', n: 'Pro' }], def: 'normal' },
  { id: 'estilo', nombre: 'Rival', tipo: 'opcion', opciones: [{ v: 'equilibrado', n: 'Equilibrado' }, { v: 'atacante', n: 'Atacante' }, { v: 'defensivo', n: 'Defensivo' }], def: 'equilibrado' },
  { id: 'agarre', nombre: 'Agarre', tipo: 'opcion', opciones: [{ v: 'clasico-d', n: 'Clásico' }, { v: 'clasico-i', n: 'Cl. zurdo' }, { v: 'lapiz-d', n: 'Lápiz' }, { v: 'lapiz-i', n: 'Lápiz zurdo' }], def: 'clasico-d' },
  { id: 'colorGoma', nombre: 'Goma', tipo: 'color', opciones: COLORES_GOMA, def: COLORES_GOMA[0] },
  { id: 'colorMesa', nombre: 'Mesa', tipo: 'color', opciones: COLORES_MESA, def: COLORES_MESA[0] },
  { id: 'ayudas', nombre: 'Ayudas', tipo: 'opcion', opciones: [{ v: 'no', n: 'Ninguna' }, { v: 'tray', n: 'Trayectoria' }, { v: 'golpe', n: 'Tray. + golpe' }], def: 'tray' },
  { id: 'lanzFrec', nombre: 'Lanzapelotas', tipo: 'numero', min: 15, max: 60, paso: 5, def: 30, formato: v => `${v} bolas/min` },
  { id: 'lanzEfecto', nombre: 'Efecto máquina', tipo: 'opcion', opciones: [{ v: 'liftado', n: 'Liftado' }, { v: 'cortado', n: 'Cortado' }, { v: 'lateral', n: 'Lateral' }, { v: 'mixto', n: 'Mixto' }], def: 'mixto' },
];

export default {
  id: 'pingpong',
  nombre: 'Ping pong',
  descripcion: 'Física de efecto real y rival con estilo. Saca soltando la pelota con el gatillo de la otra mano.',
  opciones: OPCIONES,
  async crear(ctx) { const j = new PingPong(ctx); await j.iniciar(); return j.instancia(); },
};

const otro = q => (q === 'J' ? 'R' : 'J');
const V = () => new THREE.Vector3();
const Q = () => new THREE.Quaternion();
const VEL_MAQUINA = { facil: 4.6, normal: 6.2, dificil: 7.8, pro: 9.5 };
const Z_PC = F.MESA.mz + 0.13;           // plano de la pala con el ratón

// Agarre por defecto (mano DERECHA; la izquierda se espeja). Marco de la pala: +Y hacia la hoja, +Z cara de derecho.
// Ejes del grip (WebXR, mano derecha): −Z = mango hacia el pulgar, palma = −X (dorso +X), y para que la terna sea
// directa los nudillos/dedos apuntan a −Y (el contrato dice +Y; con −Z pulgar y −X palma solo puede ser −Y).
// La hoja sale del antebrazo inclinada hacia el pulgar (β) más la inclinación hacia delante del mango del mando (α).
export const AGARRE_CLASICO = { beta: 35, alfa: 15, mango: 0.105 };
export const AGARRE_LAPIZ = { beta: 65, alfa: 15, mango: 0.095 };
export function agarrePorDefecto(lapiz) {
  const { beta, alfa, mango } = lapiz ? AGARRE_LAPIZ : AGARRE_CLASICO, d = (beta + alfa) * Math.PI / 180;
  const cy = new THREE.Vector3(0, -Math.cos(d), -Math.sin(d));   // hacia la hoja
  const cz = new THREE.Vector3(-1, 0, 0);                         // cara de derecho = lado de la palma
  const cx = new THREE.Vector3().crossVectors(cy, cz);
  const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(cx, cy, cz), 'YXZ');
  const g = r => Math.round(r * 57.29578 * 10) / 10;
  // el origen del grip cae en el mango, a «mango» m del centro de la hoja
  return { rot: [g(e.x), g(e.y), g(e.z)], pos: [0, 0, 0].map((_, i) => Math.round(cy.getComponent(i) * mango * 1e4) / 1e4) };
}

class PingPong {
  constructor(ctx) {
    this.ctx = ctx; this.o = { ...ctx.opciones };
    this.pc = ctx.modo === 'pc';
    this.t = 0;
    // pala del jugador: poses en el marco de la mesa (anterior y actual)
    this.P0 = V(); this.Q0 = Q(); this.P1 = V(); this.Q1 = Q(); this.hayPose = false;
    this.montajeP = V(); this.montajeQ = Q();
    const d = ctx.datos();
    this.vPC = V(); this.empuje = 0; this.tEmpuje = -1;
    this.cooldown = 0;
    this.bolas = [];
    this.fase = 'inicio';
    this.marcador = { J: 0, R: 0, jJ: 0, jR: 0, primerSaque: 'J' };
    this.punto = null;
    this.pel = { lanzadas: 0, buenas: 0, racha: 0, mejor: d.mejorRacha || 0, siguiente: 0 };
    this.tAyuda = 0;
    // temporales
    this._a = V(); this._b = V(); this._c = V(); this._q = Q(); this._m = new THREE.Matrix4();
    this._PA = V(); this._PB = V(); this._QA = Q(); this._QB = Q();
  }

  get manoPala() { return this.o.agarre.endsWith('-i') ? this.ctx.entrada.izq : this.ctx.entrada.der; }
  get manoLibre() { return this.o.agarre.endsWith('-i') ? this.ctx.entrada.der : this.ctx.entrada.izq; }
  get nivelAyudaGolpe() { return this.pc ? 1 : this.o.ayudas === 'golpe' ? 0.55 : 0; }
  get partido() { return this.o.modo !== 'peloteo'; }

  async iniciar() {
    const { THREE: T, raiz, entorno, modo, audio } = this.ctx;
    prepararSonidos(audio);
    try {
      const { entorno: env } = await entorno.cargarHDRI(this.ctx.renderer, 'gimnasio');
      if (env) { this.ctx.escena.environment = env; this.ctx.escena.environmentIntensity = modo === 'ar' ? 0.8 : 0.65; }
    } catch { /* se queda el entorno por defecto */ }
    const mesa = this.mesa = new T.Group(); mesa.name = 'marcoMesa'; raiz.add(mesa);
    this.modeloMesa = crearMesa(entorno, this.o.colorMesa); mesa.add(this.modeloMesa);
    // luz principal con sombra sobre la mesa + relleno
    const luz = entorno.luzConSombra({ desde: [1.1, 5.2, 1.6], hacia: [0, 0.7, -0.1], caja: 2.3, intensidad: modo === 'ar' ? 1.6 : 2.6, mapa: 2048 });
    luz.shadow.camera.far = 12; luz.shadow.bias = -0.0003; luz.shadow.normalBias = 0.01;
    mesa.add(luz, luz.target);
    if (modo === 'ar') {
      mesa.add(new T.HemisphereLight('#ffffff', '#55504a', 0.5));
      const rs = entorno.receptorSombras(5, 6, 0.38); rs.position.y = 0.002; mesa.add(rs);
    } else {
      this.sala = crearSala(entorno); this.sala.position.z = 0; mesa.add(this.sala);
      mesa.add(new T.HemisphereLight('#eef2ff', '#4a3a34', 0.9));
      this.ctx.escena.background = new T.Color('#1a1c20');
    }
    // pala del jugador
    this.pala = crearPala(entorno, this.o.colorGoma, this.colorReves());
    mesa.add(this.pala);
    // rival y su pala
    this.rivalVis = crearRival(); mesa.add(this.rivalVis);
    this.palaRival = crearPala(entorno, '#b3172b', '#18181a'); this.palaRival.rotation.order = 'XYZ'; mesa.add(this.palaRival);
    this.rival = new Rival(this.rivalVis, this.palaRival);
    this.rival.config(this.o.dificultad, this.o.estilo); this.rival.reiniciar();
    // lanzapelotas
    this.lanzador = crearLanzador(); this.lanzador.position.set(0, F.TY, -F.MESA.mz + 0.12); mesa.add(this.lanzador);
    // ayudas
    this.ayuda = crearAyuda(); mesa.add(this.ayuda.puntos, this.ayuda.marca, this.ayuda.cruce);
    // marcador
    this.panel = new this.ctx.Panel({ ancho: 0.62, alto: 0.34, interactivo: false, nombre: 'marcadorPingPong' });
    this.panel.mesh.position.set(F.MESA.mx + 0.55, 1.35, 0.25);
    this.panel.mesh.rotation.y = Math.atan2(-(F.MESA.mx + 0.55), 2.4 - 0.25);
    mesa.add(this.panel.mesh);
    this.calcularMontaje();
    // colocación
    this.ctx.pc.camara([0, 1.42, 0.55], [0, 0.95, -1.7]);
    window.__pingpong = this;
    if (modo === 'ar') this.colocar().then(() => { if (!this.destruido) this.empezar(); });
    else { mesa.position.set(0, 0, -(F.MESA.mz + 0.42)); this.empezar(); }
    return this;
  }

  colorReves() { return this.o.colorGoma === '#e0e0e0' || this.o.colorGoma === '#1f5fbf' ? '#b3172b' : '#18181a'; }

  async colocar() {
    this.fase = 'colocar';
    const T = this.ctx.THREE;
    const fantasma = new T.Group();
    const caja = new T.Mesh(new T.BoxGeometry(F.MESA.mx * 2, 0.02, F.MESA.mz * 2), new T.MeshBasicMaterial({ color: '#7fd3ff', transparent: true, opacity: 0.25, depthWrite: false }));
    caja.position.y = F.TY; fantasma.add(caja);
    const borde = new T.LineSegments(new T.EdgesGeometry(caja.geometry), new T.LineBasicMaterial({ color: '#ffffff' }));
    borde.position.y = F.TY; fantasma.add(borde);
    const red = new T.Mesh(new T.BoxGeometry(F.RED.mx * 2, F.RED.alto, 0.01), caja.material); red.position.y = F.TY + F.RED.alto / 2; fantasma.add(red);
    this.mesa.visible = false;
    setTimeout(() => this.ctx.avisar('Apunta al suelo y pulsa el gatillo', 6), 60);
    const r = await this.ctx.sitio.colocar({ sobre: 'suelo', fantasma });
    fantasma.traverse(o => { o.geometry?.dispose(); });
    if (this.destruido || !r) return;    // se salió del juego mientras colocaba
    this.mesa.position.copy(r.pos); this.mesa.quaternion.copy(r.quat);
    this.mesa.visible = true;
    this.hayPose = false;
  }
  async recolocar() { await this.colocar(); if (!this.destruido) this.empezar(); }

  empezar() {
    for (const b of this.bolas) this.quitarBola(b);
    this.bolas = [];
    this.rival.config(this.o.dificultad, this.o.estilo); this.rival.reiniciar();
    const partido = this.partido;
    this.rivalVis.visible = partido; this.palaRival.visible = partido;
    this.lanzador.visible = !partido;
    if (partido) {
      this.marcador = { J: 0, R: 0, jJ: 0, jR: 0, primerSaque: 'J' };
      this.principal = this.nuevaBola();
      this.prepararSaque();
      this.avisarLuego(this.pc ? 'Saque: Espacio lanza, clic golpea' : (this.o.agarre.endsWith('-i') ? 'Saque: gatillo derecho, suelta arriba' : 'Saque: gatillo izquierdo, suelta arriba'), 4);
    } else {
      this.fase = 'peloteo';
      this.pel.lanzadas = 0; this.pel.buenas = 0; this.pel.racha = 0; this.pel.siguiente = this.t + 1.5;
      this.principal = null;
      this.avisarLuego('Peloteo: devuélvelas al otro campo', 3);
    }
    this.pintarMarcador();
  }

  avisarLuego(texto, s) { setTimeout(() => { if (!this.destruido) this.ctx.avisar(texto, s); }, 80); }

  // ---------- pelotas ----------
  nuevaBola() {
    const b = { f: new F.Bola(), malla: crearPelota(), activa: true, sujeta: false, estado: 'nueva', tSuelo: 0, tNace: this.t };
    b.f.quieta = true;
    this.mesa.add(b.malla); this.bolas.push(b);
    return b;
  }
  quitarBola(b) { b.malla.removeFromParent(); b.malla.geometry.dispose(); b.malla.material.dispose(); b.activa = false; }

  // ---------- pala del jugador ----------
  /** Agarre (calibrable desde la pausa) del estilo elegido; se crea una sola vez por estilo. */
  agarreActual() {
    const lapiz = this.o.agarre.startsWith('lapiz'), id = lapiz ? 'pala-lapiz' : 'pala-clasico';
    this.agarres = this.agarres || {};
    if (!this.agarres[id]) {
      const ag = this.agarres[id] = this.ctx.agarre(id, agarrePorDefecto(lapiz), lapiz ? 'Pala (lápiz)' : 'Pala (clásico)');
      ag.alCambiar(() => { if (this.agarres[this.idAgarre()] === ag) this.calcularMontaje(); });
    }
    return this.agarres[id];
  }
  idAgarre() { return this.o.agarre.startsWith('lapiz') ? 'pala-lapiz' : 'pala-clasico'; }
  /** Pose pala respecto al grip (de ag.matriz) → montajeP/Q, usados por poseJugador y el barrido de golpe. */
  calcularMontaje() {
    if (this.pc) return;
    const lado = this.manoPala.lado;
    this._m.copy(this.agarreActual().matriz(lado)).decompose(this.montajeP, this.montajeQ, new THREE.Vector3());
  }

  /** Pose de la pala en el marco de la mesa (P1, Q1); guarda la anterior en P0, Q0. */
  poseJugador(dt) {
    const { entrada } = this.ctx;
    this.mesa.updateMatrixWorld();
    const inv = this._m.copy(this.mesa.matrixWorld).invert();
    const qInv = this.mesa.getWorldQuaternion(this._q).invert();
    this.P0.copy(this.P1); this.Q0.copy(this.Q1);
    if (this.pc) {
      const der = entrada.der;
      const o = der.rayo.getWorldPosition(V()).applyMatrix4(inv);
      const d = new THREE.Vector3(0, 0, -1).applyQuaternion(der.rayo.getWorldQuaternion(Q())).applyQuaternion(qInv);
      // clic = empujón hacia delante (golpe)
      if (der.pulsado('gatillo') && !der.ocupadaUI) this.tEmpuje = this.t;
      const te = this.t - this.tEmpuje;
      this.empuje = te >= 0 && te < 0.32 ? (te < 0.08 ? te / 0.08 : Math.max(0, 1 - (te - 0.08) / 0.24)) * 0.2 : 0;
      const zp = Z_PC - this.empuje;
      if (Math.abs(d.z) > 1e-3) {
        const k = (zp - o.z) / d.z;
        if (k > 0) this.P1.copy(o).addScaledVector(d, k);
      }
      this.P1.y = Math.max(this.P1.y, F.TY - 0.05);
      // hoja hacia arriba, cara de derecho hacia el rival y algo abierta
      const a = 0.18;
      const cy = new THREE.Vector3(0, Math.cos(a), Math.sin(a)), cz = new THREE.Vector3(0, Math.sin(a), -Math.cos(a));
      this.Q1.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(cy, cz), cy, cz));
      if (!this.hayPose) this.P0.copy(this.P1);
      const inst = this._a.subVectors(this.P1, this.P0).divideScalar(Math.max(dt, 1e-3));
      this.vPC.lerp(inst, 0.6);
    } else {
      const m = this.manoPala;
      const pw = this._a.copy(this.montajeP).applyQuaternion(m.quat).add(m.pos);
      this.P1.copy(pw).applyMatrix4(inv);
      this.Q1.copy(qInv).multiply(this._q.copy(m.quat).multiply(this.montajeQ));
    }
    if (!this.hayPose) { this.P0.copy(this.P1); this.Q0.copy(this.Q1); this.hayPose = true; }
    this.pala.position.copy(this.P1); this.pala.quaternion.copy(this.Q1);
    this.dtFrame = dt;
  }

  /** Velocidad (marco mesa) de un punto de la pala: regresión de la mano (entrada) + barrido del fotograma. */
  velPunto(cMesa, local, out) {
    if (this.pc) return out.copy(this.vPC);
    const m = this.manoPala;
    const cw = this._c.copy(cMesa).applyMatrix4(this.mesa.matrixWorld);
    const vReg = m.velocidadEn(cw, V()).applyQuaternion(this.mesa.getWorldQuaternion(Q()).invert());
    const c0 = V().copy(local).applyQuaternion(this.Q0).add(this.P0);
    const c1 = V().copy(local).applyQuaternion(this.Q1).add(this.P1);
    const vBar = c1.sub(c0).divideScalar(Math.max(this.dtFrame, 1e-3));
    return out.copy(vReg).multiplyScalar(0.5).addScaledVector(vBar, 0.5);
  }

  /** Barrido continuo pala–pelota en un subpaso (pala de PA,QA a PB,QB; pelota de p0 a p). */
  barridoPala(b) {
    const f = b.f, RT = F.R + PALA.medio;
    const la = this._a.set(f.p0[0], f.p0[1], f.p0[2]).sub(this._PA).applyQuaternion(this._q.copy(this._QA).invert());
    const lb = this._b.set(f.p[0], f.p[1], f.p[2]).sub(this._PB).applyQuaternion(this._q.copy(this._QB).invert());
    const s = Math.sign(la.z) || 1;
    const za = s * la.z, zb = s * lb.z;
    if (zb >= RT) return null;
    let k;
    if (za >= RT) k = (za - RT) / Math.max(1e-9, za - zb);
    else if (za > -RT) k = 0;           // ya pegada al empezar (pala muy rápida o bola encima)
    else return null;
    const x = la.x + (lb.x - la.x) * k, y = la.y + (lb.y - la.y) * k;
    const ea = PALA.a + F.R * 0.3, eb = PALA.b + F.R * 0.3;
    if ((x / ea) ** 2 + (y / eb) ** 2 > 1) return null;
    const Pc = V().lerpVectors(this._PA, this._PB, k), Qc = Q().slerpQuaternions(this._QA, this._QB, k);
    const n = new THREE.Vector3(0, 0, s).applyQuaternion(Qc);
    const centro = new THREE.Vector3(x, y, s * RT).applyQuaternion(Qc).add(Pc);
    f.p[0] = centro.x; f.p[1] = centro.y; f.p[2] = centro.z;
    const contacto = centro.clone().addScaledVector(n, -F.R);
    const vs = this.velPunto(contacto, new THREE.Vector3(x, y, s * PALA.medio), V());
    const r = F.impacto(f, [n.x, n.y, n.z], [vs.x, vs.y, vs.z], F.MAT.pala);
    if (!r) return null;
    // tope realista de giro (~160 rps)
    const wm = Math.hypot(...f.w); if (wm > 1000) for (let i = 0; i < 3; i++) f.w[i] *= 1000 / wm;
    return { ...r, cara: s, vPala: vs.length() };
  }

  // ---------- bucle ----------
  actualizar(dt, t) {
    this.t = t;
    if (this.fase === 'colocar') return;
    this.poseJugador(dt);
    if (this.partido) this.logicaSaque(dt, t);
    else this.logicaLanzador(t);
    if (this.partido) this.rival.actualizar(dt, t, this.principal?.f);
    // subpasos
    const n = Math.max(1, Math.ceil(dt / F.H)), h = dt / n;
    const ev = [];
    for (let k = 0; k < n; k++) {
      const ts = t - dt + (k + 1) * h, a0 = k / n, a1 = (k + 1) / n;
      this._PA.lerpVectors(this.P0, this.P1, a0); this._PB.lerpVectors(this.P0, this.P1, a1);
      this._QA.slerpQuaternions(this.Q0, this.Q1, a0); this._QB.slerpQuaternions(this.Q0, this.Q1, a1);
      for (const b of this.bolas) {
        if (!b.activa || b.sujeta || b.f.quieta) continue;
        ev.length = 0;
        F.paso(b.f, h, ev, ts);
        if (ts > this.cooldown) {
          const r = this.barridoPala(b);
          if (r) { this.cooldown = ts + 0.06; ev.push({ tipo: 'pala', quien: 'J', vn: r.vn, jn: r.jn, t: ts, cara: r.cara }); }
        }
        if (this.autoJugador && this.autoGolpe(b)) ev.push({ tipo: 'pala', quien: 'J', vn: 8, t: ts, auto: true });
        if (this.partido && b === this.principal && this.fase === 'juego' && this.rival.probarGolpe(b.f, ts)) ev.push({ tipo: 'pala', quien: 'R', vn: 8, t: ts });
        for (const e of ev) this.evento(b, e);
      }
    }
    if (this.partido && this.fase === 'juego' && this.punto && t - this.punto.tUltimo > 4) this.finPunto(this.punto.botes.length === 1 ? this.punto.ultimo : otro(this.punto.ultimo), 'Bola muerta');
    if (this.fase === 'entrePuntos' && t > this.tSiguiente) this.siguientePunto();
    // mallas y limpieza
    for (const b of this.bolas) {
      if (!b.activa) continue;
      b.malla.position.set(b.f.p[0], b.f.p[1], b.f.p[2]);
      if (!this.partido && (b.f.quieta || (b.tSuelo && t - b.tSuelo > 2.5))) this.quitarBola(b);
    }
    if (!this.partido) this.bolas = this.bolas.filter(b => b.activa);
    this.actualizarAyuda(t);
  }

  /** Depuración: jugador automático (window.__pingpong.autoJugador = { vh, giro, fallo }) para probar reglas e IA. */
  autoGolpe(b) {
    const f = b.f, A = this.autoJugador, P = this.punto;
    const saque = this.partido && this.fase === 'lanzada' && P?.servidor === 'J';
    if (saque) {
      if (f.v[1] > 0 || f.p[1] > F.TY + 0.2) return false;
      const w = F.giro(0, -1, A.giro ?? -150);
      const v = F.apuntarSaque([...f.p], w, { x: (Math.random() - 0.5) * 0.8, z: -0.9 });
      if (!v) return false;
      f.v.splice(0, 3, ...v); f.w.splice(0, 3, ...w); return true;
    }
    const toca = this.partido ? this.fase === 'juego' && P.ultimo === 'R' && P.botes.length === 1 : b.estado === 'ida';
    if (!toca || f.v[2] <= 0 || f.p[2] < F.MESA.mz + 0.05 || f.p[1] < F.TY + 0.02) return false;
    if (b._auto === b.f.v[2]) return false;
    const obj = { x: (Math.random() - 0.5) * 1.1, z: -(0.6 + Math.random() * 0.6) };
    const w = F.giro(obj.x - f.p[0], obj.z - f.p[2], A.giro ?? 200);
    const v = F.apuntarFlexible([...f.p], w, obj, A.vh ?? 8);
    if (!v) return false;
    if (Math.random() < (A.fallo ?? 0)) v[1] -= 1;
    f.v.splice(0, 3, ...v); f.w.splice(0, 3, ...w);
    return true;
  }

  // ---------- saque ----------
  servidorActual() {
    const m = this.marcador, tot = m.J + m.R;
    const turno = tot < 20 ? Math.floor(tot / 2) : tot;   // cada 2; desde 10-10, cada punto
    return turno % 2 === 0 ? m.primerSaque : otro(m.primerSaque);
  }
  prepararSaque() {
    const b = this.principal;
    this.fase = 'preparar';
    this.punto = { servidor: this.servidorActual(), ultimo: null, botes: [], esSaque: false, saquePrimer: false, redSaque: false, tUltimo: this.t };
    this.rival.cancelar(); this.rival.saque = null;
    b.f.quieta = true; b.sujeta = false; b.estado = 'mano';
    this.tSaqueRival = this.t + 1.2;
    this.pintarMarcador();
  }
  logicaSaque(dt, t) {
    const P = this.punto, b = this.principal;
    if (!P || !b) return;
    if (this.fase === 'preparar' && P.servidor === 'J') {
      const pos = this.posMano();
      if (this.autoJugador && t - P.tUltimo > 0.8) { b.f.fijar([pos.x, pos.y, pos.z]); this.lanzarSaque([0, 2.4, 0]); return; }
      if (this.pc) {
        b.f.fijar([pos.x, pos.y, pos.z]); b.f.quieta = true;
        const e = this.ctx.entrada;
        if (e.izq.pulsado('gatillo') || e.der.pulsado('a')) this.lanzarSaque([0, 2.4, 0]);
      } else {
        const m = this.manoLibre;
        b.f.fijar([pos.x, pos.y, pos.z]); b.f.quieta = true;
        if (m.pulsado('gatillo') && !m.ocupadaUI) { b.sujeta = true; m.vibrar(0.2, 15); this.velLanz = []; }
        if (b.sujeta) { this.velLanz.push(m.vel.clone()); if (this.velLanz.length > 8) this.velLanz.shift(); }
        if (m.soltado('gatillo') && b.sujeta) {
          // al soltar la mano ya frena: se usa la velocidad más alta de los últimos ~100 ms
          const pico = this.velLanz.reduce((a, x) => (x.lengthSq() > a.lengthSq() ? x : a), m.vel);
          const v = pico.clone().applyQuaternion(this.mesa.getWorldQuaternion(Q()).invert());
          this.lanzarSaque([v.x, v.y, v.z]);
        }
      }
    } else if (this.fase === 'preparar' && P.servidor === 'R') {
      // la pelota en la mano libre del rival
      const rv = this.rivalVis.position;
      b.f.fijar([rv.x + 0.24, 1.0, rv.z + 0.35]); b.f.quieta = true;
      if (t > this.tSaqueRival) {
        const s = this.rival.prepararSaque(this.o.dificultad);
        s.fase = 'espera'; s.tGolpe = t + s.tCae;
        b.f.fijar(s.p0, [0, s.vyLanz, 0]);
        this.fase = 'lanzada';
      }
    } else if (this.fase === 'lanzada' && P.servidor === 'R') {
      const s = this.rival.saque;
      if (s && s.fase === 'espera' && t >= s.tGolpe) {
        b.f.fijar(s.pg, s.v, s.w); s.fase = 'golpe';
        this.evento(b, { tipo: 'pala', quien: 'R', vn: 6, t });
        setTimeout(() => { if (this.rival.saque === s) this.rival.saque = null; }, 400);
      }
    }
    if (this.fase === 'lanzada' && P.servidor === 'J' && b.f.p[1] < F.TY - 0.1) this.reponerSaque();
  }
  posMano() {
    if (this.pc) return new THREE.Vector3(-0.12, F.TY + 0.12, F.MESA.mz + 0.06);
    const m = this.manoLibre;
    // sobre la palma abierta: −X del grip en la mano derecha, +X en la izquierda (gripSpace), algo hacia los dedos
    const w = this._c.set(m.lado === 'izq' ? 0.05 : -0.05, -0.02, 0).applyQuaternion(m.quat).add(m.pos);
    return w.applyMatrix4(this._m.copy(this.mesa.matrixWorld).invert());
  }
  lanzarSaque(v) {
    const b = this.principal;
    b.sujeta = false; b.f.quieta = false;
    b.f.v[0] = v[0]; b.f.v[1] = v[1]; b.f.v[2] = v[2]; b.f.w[0] = b.f.w[1] = b.f.w[2] = 0;
    this.fase = 'lanzada'; this.punto.tUltimo = this.t;
  }
  reponerSaque() {
    if (this.fase !== 'lanzada') return;
    this.ctx.avisar('Vuelve a lanzar la pelota', 1.2);
    this.prepararSaque();
  }

  // ---------- eventos de la pelota ----------
  evento(b, e) {
    const { audio } = this.ctx;
    if (this.registro) { this.registro.push({ t: +e.t?.toFixed(3), tipo: e.tipo, lado: e.lado, quien: e.quien, z: e.z && +e.z.toFixed(2), vel: +b.f.rapidez.toFixed(2), rps: +b.f.rps.toFixed(1), fase: this.fase }); if (this.registro.length > 400) this.registro.shift(); }
    const en = this._c.set(b.f.p[0], b.f.p[1], b.f.p[2]).applyMatrix4(this.mesa.matrixWorld).clone();
    if (e.tipo === 'pala') {
      const s = porImpulso(e.vn, 10);
      audio.sonar('pp_pala', { en, volumen: s.volumen, tono: s.tono });
      if (e.quien === 'J') {
        const m = this.pc ? null : this.manoPala;
        m?.vibrar(Math.min(1, 0.25 + e.vn / 12), Math.round(12 + Math.min(30, e.vn * 2.5)));
        this.ultimoGolpe = { vn: e.vn, vel: b.f.rapidez, rps: b.f.rps, t: e.t };
      }
    } else if (e.tipo === 'mesa') { const s = porImpulso(e.vn, 6); audio.sonar('pp_mesa', { en, volumen: s.volumen, tono: s.tono }); }
    else if (e.tipo === 'red') { const s = porImpulso(e.vn, 8); audio.sonar('pp_red', { en, volumen: s.volumen * 0.8, tono: s.tono }); }
    else if (e.tipo === 'suelo') { const s = porImpulso(e.vn, 6); audio.sonar('pp_suelo', { en, volumen: s.volumen * 0.7, tono: s.tono }); if (!b.tSuelo) b.tSuelo = this.t; }
    else if (e.tipo === 'canto') audio.sonar('pp_canto', { en, volumen: 0.4 });
    if (e.tipo === 'pala' && e.quien === 'J' && this.nivelAyudaGolpe > 0 && (this.fase === 'juego' || this.fase === 'lanzada' || this.fase === 'peloteo')) this.asistir(b, this.fase === 'lanzada');
    this.tAyuda = 0;   // repinta la trayectoria
    if (this.partido) { if (b === this.principal) this.reglas(b, e); }
    else this.reglasPeloteo(b, e);
  }

  /** Ayuda al golpe: mezcla la salida física con una trayectoria que bota en el otro campo. */
  asistir(b, saque) {
    const f = b.f, v = f.v, p = f.p, nivel = this.nivelAyudaGolpe;
    let va = null;
    if (saque) va = F.apuntarSaque([...p], [...f.w], { x: F.clamp(p[0] - v[0] * 0.2, -0.5, 0.5), z: -0.95 });
    else {
      if (v[2] > -0.3 && nivel < 0.9) return;
      const vh = F.clamp(Math.hypot(v[0], v[2]), 4, 13);
      const zt = -F.clamp(0.55 + vh * 0.05, 0.65, 1.2);
      const dir = v[2] < -0.3 ? v[0] / -v[2] : 0;
      const x = F.clamp(p[0] + dir * (p[2] - zt), -0.62, 0.62);
      va = F.apuntarFlexible([...p], [...f.w], { x, z: zt }, vh);
    }
    if (va) for (let i = 0; i < 3; i++) v[i] += (va[i] - v[i]) * nivel;
  }

  // ---------- reglas del partido ----------
  reglas(b, e) {
    const P = this.punto;
    if (!P) return;
    if (this.fase === 'lanzada' && P.servidor === 'J' && (e.tipo === 'mesa' || e.tipo === 'suelo' || e.tipo === 'red')) { this.reponerSaque(); return; }
    if (e.tipo === 'pala') {
      if (this.fase === 'lanzada' && e.quien === P.servidor) {
        this.fase = 'juego';
        Object.assign(P, { esSaque: true, ultimo: e.quien, botes: [], saquePrimer: false, redSaque: false, tUltimo: e.t });
        if (e.quien === 'J') this.rival.planificar(b.f, e.t, this.P1.x, true);
        return;
      }
      if (this.fase !== 'juego') return;
      if (P.ultimo === e.quien) return this.finPunto(otro(e.quien), 'Doble golpe');
      if (P.esSaque && !P.saquePrimer) return this.finPunto(P.ultimo, 'Sin bote en el saque');
      if (P.botes.length === 0) {
        const sobreMesa = Math.abs(b.f.p[2]) <= F.MESA.mz && Math.abs(b.f.p[0]) <= F.MESA.mx + 0.1;
        return sobreMesa ? this.finPunto(P.ultimo, 'Volea sobre la mesa') : this.finPunto(e.quien, 'Iba fuera');
      }
      Object.assign(P, { ultimo: e.quien, botes: [], esSaque: false, tUltimo: e.t });
      if (e.quien === 'J') this.rival.planificar(b.f, e.t, this.P1.x, false);
      else this.rival.cancelar();
      return;
    }
    if (this.fase !== 'juego') return;
    const receptor = otro(P.ultimo);
    if (e.tipo === 'mesa') {
      P.tUltimo = e.t;
      if (P.esSaque && !P.saquePrimer) {
        if (e.lado === P.servidor) { P.saquePrimer = true; return; }
        return this.finPunto(receptor, 'Saque sin bote propio');
      }
      if (P.botes.length === 0) {
        if (e.lado === receptor) {
          P.botes.push(e.lado);
          if (P.esSaque && P.redSaque) { this.ctx.avisar('Let: se repite el saque', 1.5); this.fase = 'entrePuntos'; this.tSiguiente = this.t + 1.0; this.repetir = true; this.rival.cancelar(); }
          return;
        }
        return this.finPunto(receptor, P.esSaque ? 'Saque fallido' : 'Botó en su propio campo');
      }
      return this.finPunto(P.ultimo, e.lado === receptor ? 'Doble bote' : 'No la devolvió');
    }
    if (e.tipo === 'red' && P.esSaque) { P.redSaque = true; return; }
    if (e.tipo === 'suelo' || e.tipo === 'fuera') {
      if (P.botes.length === 1) return this.finPunto(P.ultimo, P.ultimo === 'J' ? 'Buen golpe' : 'No llegaste');
      return this.finPunto(receptor, P.ultimo === 'J' ? (P.esSaque ? 'Saque fallido' : 'Fuera') : 'Fallo del rival');
    }
  }

  finPunto(ganador, motivo) {
    if (this.fase !== 'juego' && this.fase !== 'lanzada') return;
    const m = this.marcador;
    m[ganador]++;
    this.rival.cancelar();
    this.ctx.audio.sonar('pp_punto', { volumen: ganador === 'J' ? 0.6 : 0.35, tono: ganador === 'J' ? 1 : 0.8 });
    this.registro?.push({ punto: ganador, motivo, J: m.J, R: m.R });
    this.ultimoMotivo = `${ganador === 'J' ? 'Punto tuyo' : 'Punto rival'}: ${motivo.toLowerCase()}`;
    this.fase = 'entrePuntos'; this.tSiguiente = this.t + 1.6; this.repetir = false;
    // ¿fin de juego?
    if ((m.J >= 11 || m.R >= 11) && Math.abs(m.J - m.R) >= 2) {
      const g = m.J > m.R ? 'J' : 'R';
      if (g === 'J') m.jJ++; else m.jR++;
      const necesarios = this.o.modo === 'partido3' ? 2 : 1;
      if (m.jJ >= necesarios || m.jR >= necesarios) {
        this.fase = 'fin';
        const gano = m.jJ > m.jR;
        this.ctx.audio.sonar('pp_fin', { volumen: 0.6 });
        this.ctx.avisar(gano ? '¡Has ganado el partido!' : 'Gana el rival', 5);
        const d = this.ctx.datos(); d.ganados = (d.ganados || 0) + (gano ? 1 : 0); d.jugados = (d.jugados || 0) + 1; this.ctx.guardarDatos(d);
      } else {
        this.ctx.avisar(`Juego para ${g === 'J' ? 'ti' : 'el rival'} (${m.J}-${m.R})`, 2.5);
        this.cambioDeJuego = true; this.tSiguiente = this.t + 2.6;
      }
    } else this.ctx.avisar(this.ultimoMotivo, 1.4);
    this.pintarMarcador();
  }

  siguientePunto() {
    const m = this.marcador;
    if (this.cambioDeJuego) { this.cambioDeJuego = false; m.J = 0; m.R = 0; m.primerSaque = otro(m.primerSaque); }
    this.prepararSaque();
    if (this.punto.servidor === 'J') this.ctx.avisar(this.pc ? 'Sacas tú (Espacio)' : 'Sacas tú', 1.0);
  }

  // ---------- peloteo ----------
  logicaLanzador(t) {
    const L = this.lanzador.userData.cabeza;
    if (t < this.pel.siguiente) { L.position.z = Math.max(0, L.position.z - 0.002); return; }
    this.pel.siguiente = t + 60 / this.o.lanzFrec;
    let tipo = this.o.lanzEfecto;
    if (tipo === 'mixto') tipo = ['liftado', 'cortado', 'lateral', 'plano'][Math.floor(Math.random() * 4)];
    const p = [this.lanzador.position.x, F.TY + 0.2, this.lanzador.position.z + 0.12];
    const obj = { x: (Math.random() - 0.5) * 1.1, z: 0.65 + Math.random() * 0.5 };
    const dx = obj.x - p[0], dz = obj.z - p[2];
    const k = { facil: 0.6, normal: 0.85, dificil: 1, pro: 1.2 }[this.o.dificultad] || 0.85;
    const w = tipo === 'liftado' ? F.giro(dx, dz, 260 * k) : tipo === 'cortado' ? F.giro(dx, dz, -220 * k) : tipo === 'lateral' ? F.giro(dx, dz, 60, (Math.random() < 0.5 ? -1 : 1) * 200 * k) : [0, 0, 0];
    const v = F.apuntarFlexible(p, w, obj, VEL_MAQUINA[this.o.dificultad] || 6);
    if (!v) return;
    if (this.bolas.length > 10) this.quitarBola(this.bolas.shift());
    const b = this.nuevaBola(); b.f.fijar(p, v, w); b.estado = 'ida';
    L.rotation.y = Math.atan2(v[0], v[2]); L.rotation.x = -Math.atan2(v[1], Math.hypot(v[0], v[2]));
    L.position.z = 0.012;
    const en = new THREE.Vector3(...p).applyMatrix4(this.mesa.matrixWorld);
    this.ctx.audio.sonar('pp_maquina', { en, volumen: 0.5 });
    this.pel.lanzadas++; this.pintarMarcador();
  }
  reglasPeloteo(b, e) {
    const P = this.pel;
    if (e.tipo === 'pala' && e.quien === 'J' && b.estado === 'ida') { b.estado = 'vuelta'; return; }
    if (b.estado !== 'vuelta') return;
    if (e.tipo === 'mesa' && e.lado === 'R') {
      b.estado = 'hecha'; P.buenas++; P.racha++;
      if (P.racha > P.mejor) { P.mejor = P.racha; this.ctx.guardarDatos({ ...this.ctx.datos(), mejorRacha: P.mejor }); }
      this.pintarMarcador();
    } else if ((e.tipo === 'mesa' && e.lado === 'J') || e.tipo === 'suelo' || (e.tipo === 'red' && !e.cinta)) {
      b.estado = 'hecha'; P.racha = 0; this.pintarMarcador();
    }
  }

  // ---------- ayudas visuales ----------
  actualizarAyuda(t) {
    const A = this.ayuda, ver = this.pc || this.o.ayudas !== 'no';
    let b = null;
    if (ver) {
      if (this.partido) b = this.principal && !this.principal.f.quieta && (this.fase === 'juego' || this.fase === 'lanzada') ? this.principal : null;
      else b = [...this.bolas].reverse().find(x => x.activa && !x.f.quieta && (x.estado === 'ida' || x.estado === 'vuelta'));
    }
    if (!b) { A.puntos.count = 0; A.marca.visible = false; A.cruce.visible = false; return; }
    if (t < this.tAyuda) return;
    this.tAyuda = t + 0.08;
    const pr = F.predecir(b.f, { tMax: 1.4, maxMesa: 2 });
    const m4 = this._m; let n = 0;
    for (let i = 2; i < pr.muestras.length && n < A.N; i += 4) { const s = pr.muestras[i]; m4.makeTranslation(s.x, s.y, s.z); A.puntos.setMatrixAt(n++, m4); }
    A.puntos.count = n; A.puntos.instanceMatrix.needsUpdate = true;
    const bote = pr.eventos.find(e => e.tipo === 'mesa');
    A.marca.visible = !!bote; if (bote) A.marca.position.set(bote.x, F.TY + 0.002, bote.z);
    // en el PC: dónde cruzará la pelota el plano de la pala (para pelotear con el ratón)
    A.cruce.visible = false;
    if (this.pc && b.f.v[2] > 0) {
      const iB = pr.eventos.findIndex(e => e.tipo === 'mesa' && e.lado === 'J');
      const tb = iB >= 0 ? pr.eventos[iB].t : 0;
      const c = pr.muestras.find(s => s.t > tb && s.z >= Z_PC && s.vz > 0);
      if (c && iB >= 0) { A.cruce.visible = true; A.cruce.position.set(c.x, c.y, Z_PC); }
    }
  }

  // ---------- marcador ----------
  pintarMarcador() {
    const p = this.panel.vaciar(), W = p.w, m = this.marcador;
    if (this.partido) {
      const saca = this.punto?.servidor;
      const fila = (y, nombre, pts, juegos, sirve, color) => {
        p.caja(24, y, W - 48, 118, 'rgba(255,255,255,0.06)', 14);
        if (sirve) p.caja(40, y + 50, 18, 18, '#ffb020', 9);
        p.texto(74, y + 32, nombre, { tam: 46, peso: 700, color });
        if (this.o.modo === 'partido3') p.texto(W - 190, y + 40, String(juegos), { tam: 40, peso: 600, color: '#9aa3b5', alinear: 'center' });
        p.texto(W - 60, y + 18, String(pts), { tam: 86, peso: 800, alinear: 'right' });
      };
      fila(24, 'Tú', m.J, m.jJ, saca === 'J', '#eef1f6');
      fila(156, 'Rival', m.R, m.jR, saca === 'R', '#eef1f6');
      const est = this.fase === 'fin' ? 'Partido terminado' : `${{ facil: 'Fácil', normal: 'Normal', dificil: 'Difícil', pro: 'Pro' }[this.o.dificultad]} · ${this.o.estilo}`;
      p.texto(W / 2, 288, est, { tam: 26, peso: 500, color: '#9aa3b5', alinear: 'center' });
    } else {
      const P = this.pel;
      p.texto(36, 28, 'Peloteo', { tam: 46, peso: 700 });
      p.texto(W - 36, 36, `${this.o.lanzFrec}/min · ${this.o.lanzEfecto}`, { tam: 26, peso: 500, color: '#9aa3b5', alinear: 'right' });
      p.texto(36, 112, `Buenas ${P.buenas} de ${P.lanzadas}`, { tam: 44, peso: 600 });
      p.texto(36, 190, `Racha ${P.racha}`, { tam: 54, peso: 800, color: '#ffb020' });
      p.texto(W - 36, 204, `Mejor ${P.mejor}`, { tam: 34, peso: 600, color: '#9aa3b5', alinear: 'right' });
    }
    p.pintar();
  }

  // ---------- contrato ----------
  instancia() {
    const self = this;
    return {
      mandosOcultos: true,
      actualizar: (dt, t) => self.actualizar(dt, t),
      destruir: () => { self.destruido = true; self.ctx.sitio.cancelarColocar(); if (window.__pingpong === self) delete window.__pingpong; },
      aplicarOpciones: (v, id) => self.aplicarOpciones(v, id),
      acciones: () => [
        { texto: 'Nueva partida', fn: () => { if (!self.partido) self.o.modo = 'partido1'; self.empezar(); } },
        { texto: self.partido ? 'Peloteo' : 'Partido', fn: () => { self.o.modo = self.partido ? 'peloteo' : 'partido1'; self.empezar(); } },
      ],
      recolocar: () => self.recolocar(),
    };
  }
  aplicarOpciones(v, id) {
    const antes = this.o; this.o = { ...v };
    if (id === 'colorGoma') this.pala.userData.colorear(v.colorGoma, this.colorReves());
    else if (id === 'colorMesa') this.modeloMesa.userData.colorear(v.colorMesa);
    else if (id === 'agarre') this.calcularMontaje();
    else if (id === 'dificultad' || id === 'estilo') this.rival.config(v.dificultad, v.estilo);
    else if (id === 'modo' && antes.modo !== v.modo) this.empezar();
    this.pintarMarcador();
  }
}
