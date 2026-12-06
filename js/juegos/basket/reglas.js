// Modos de juego: tiros libres (racha, %, récord), práctica de tiro libre (cualquier sitio) y «21» contra
// el rival. Los modos reciben eventos del juego (tiro, canasta, fallo, coger) y mueven al rival.
//
// Reglas del 21 (variante de patio que usamos):
//  · Canasta desde fuera de la línea de 3 = 2 puntos; desde dentro = 1.
//  · Tras cada canasta, el que anotó tira tiros libres (1 punto cada uno) hasta fallar o meter 3;
//    con 3 de 3 recupera la bola arriba. Si falla un libre, el balón está vivo (rebote).
//  · Tras un fallo, quien coge el rebote tiene que «limpiar»: sacar la bola fuera de la línea de 3
//    antes de que su canasta valga. Lo mismo tras un robo.
//  · Se gana con 21 EXACTOS: si te pasas, vuelves a 13.
//  · En RM, si la línea de 3 no cabe en tu salón, se limpia (y vale 2) desde la línea de tiros libres.
import * as THREE from 'three';
import { R_BALON } from './balon.js';
import { TEMA } from '../../nucleo/panel.js';

export const PASARSE = 13;
const G = 9.81;

export function crearModo(id, j) {
  if (id === '21') return new Modo21(j);
  return new ModoLibres(j, id === 'entreno');
}

class Base {
  constructor(j) { this.j = j; this.r = j.rival; this.tSuelto = 0; }
  get campo() { return this.j.campo; }
  get nombreRival() { return this.r.aspecto.nombre; }
  textoA() { return this.j.ctx.modo === 'pc' ? 'R' : 'A'; }

  /** El rival va a por el balón suelto (predice dónde baja) y lo coge si lo tiene a mano. */
  perseguir(dt, { reaccion = 0, vel = null } = {}) {
    const j = this.j, r = this.r, b = j.balon;
    if (!b.libre) return false;
    if (j.t - this.tSuelto < reaccion) { r.ir(null); r.mirarA = b.pos().clone(); return false; }
    const p = b.pos(new THREE.Vector3()), v = b.vel(new THREE.Vector3());
    const q = p.clone(), u = v.clone();
    let objetivo = p.clone();
    for (let i = 0; i < 120; i++) {
      u.y -= G * 0.02; q.addScaledVector(u, 0.02);
      if (q.y < j.ySuelo + R_BALON) { q.y = j.ySuelo + R_BALON; u.y = -u.y * 0.8; u.x *= 0.9; u.z *= 0.9; }
      if (u.y < 0 && q.y < j.ySuelo + 1.5) { objetivo = q.clone(); break; }
      objetivo = q.clone();
    }
    objetivo.y = j.ySuelo;
    r.ir(j.limitar(objetivo), vel ?? j.dif.vel);
    r.mirarA = null;
    if (r.modo !== 'rebote' || !r.enElAire) r.modo = 'quieto';
    const dh = Math.hypot(p.x - r.pos.x, p.z - r.pos.z), k = r.k;
    // salto al rebote
    if (!r.enElAire && p.y > j.ySuelo + 2.0 && p.y < j.ySuelo + 3.3 && v.y < 1.5 && dh < 0.8) { r.saltar(j.dif.salto); r.modo = 'rebote'; }
    if (r.modo === 'rebote' && !r.enElAire && r.salto === 0) r.modo = 'quieto';
    // coger
    const pecho = r.pos.clone().add(new THREE.Vector3(0, 1.25 * k + r.salto, 0));
    const arriba = r.pos.clone().add(new THREE.Vector3(0, 2.25 * k + r.salto, 0));
    const reciente = j.ultimoToque.quien === 'jugador' && j.t - j.ultimoToque.t < 0.3;
    if (!reciente && (p.distanceTo(pecho) < 0.55 || (dh < 0.5 && p.y < j.ySuelo + 0.8) || (r.enElAire && p.distanceTo(arriba) < 0.45))) {
      j.rivalCoge(); return true;
    }
    return false;
  }

  /** Coloca al rival a un lado de la zona esperando el rebote. */
  esperarRebote() {
    const r = this.r, c = this.campo;
    r.ir(this.j.limitar(c.punto(1.6 * c.s, 0.9 * c.s, this.j.ySuelo)), 2.2);
    r.mirarA = c.aro.clone(); r.modo = 'quieto';
  }
  parar() { this.r.alcanceBalon = null; this.r.brazoArriba = 0; }
}

// ======================================================================= tiros libres / práctica
class ModoLibres extends Base {
  constructor(j, todos) { super(j); this.todos = todos; }
  iniciar() {
    const j = this.j, d = j.datos();
    this.mejor = d.mejorRacha || 0;
    this.mejorPct = d.mejorPct || 0;
    this.st = { tiros: 0, aciertos: 0, racha: 0, ultimo: null };
    j.llevarJugadorA(this.campo.puntoLibres(0.3), 'Ponte detrás de la línea de tiros libres');
    this.r.pos.copy(j.limitar(this.campo.punto(1.4 * this.campo.s, 0.8, j.ySuelo)));
    j._soltarDelJugador();
    j.rivalCoge();
    this.tPase = j.t + 0.9;
    j.sonar('bk_pito', null, 0.3);
    j.avisar(this.todos ? 'Práctica: tira desde donde quieras' : 'Tiros libres: desde detrás de la línea', 3);
  }
  actualizar(dt) {
    const j = this.j, r = this.r, b = j.balon;
    r.alcanceBalon = null; r.brazoArriba = 0;
    const vuelo = j.tiro && !j.tiro.resuelto;
    if (j.rivalTieneBalon) {
      r.ir(null); r.mirarA = j.posJugador(); if (r.modo !== 'pasar') r.modo = 'sostener';
      if (j.t > this.tPase && r.modo !== 'pasar') j.rivalPasa();
      return;
    }
    const paseEnCurso = j.paseA && j.t - j.paseA.t < 1.8;
    const delJugador = j.ultimoToque.quien === 'jugador' && j.t - j.ultimoToque.t < 2.0 && !(j.tiro && j.tiro.resuelto && j.ultimoToque.t <= j.tiro.t0);
    if (b.libre && !vuelo && !paseEnCurso && !delJugador) {
      if (this.perseguir(dt, { reaccion: 0.35, vel: 2.6 })) this.tPase = j.t + 0.5;
      return;
    }
    this.esperarRebote();
    if (j.jugadorTieneBalon) r.mirarA = j.posJugador();
  }
  alSuelo() { if (!this.j.balon.sujeto && this.tSuelto < this.j.t - 3) this.tSuelto = this.j.t; }
  alCoger() { }
  alTirar(tiro) {
    const c = this.campo;
    if (tiro.tirador !== 'jugador') return;
    tiro.dist = c.distAro(tiro.desde);
    tiro.valor = c.fueraDeTres(tiro.desde) ? 2 : 1;
    tiro.valido = this.todos || (c.detrasDeLibres(tiro.desde) && tiro.dist < c.dLibres + 1.8);
    if (!tiro.valido) this.j.avisar('No cuenta: tira desde detrás de la línea', 2);
  }
  alCanasta(tiro) {
    const j = this.j;
    this.tSuelto = j.t;
    if (tiro.tirador !== 'jugador' || !tiro.valido) { j.avisar(tiro.limpia ? '¡Limpia! (de práctica)' : 'Dentro (de práctica)', 1.5); return; }
    this.st.tiros++; this.st.aciertos++; this.st.racha++; this.st.ultimo = tiro;
    j.sonar('bk_acierto', null, 0.35);
    let msg = tiro.limpia ? '¡Limpia!' : tiro.tocoTablero ? '¡Con tablero!' : 'Dentro';
    if (this.st.racha > this.mejor) { this.mejor = this.st.racha; msg += ` · récord ${this.mejor}`; this._guardar(); }
    j.avisar(this.st.racha >= 3 ? `${msg} · racha ${this.st.racha}` : msg, 1.6);
    if (this.st.tiros >= 10) { const pct = Math.round(100 * this.st.aciertos / this.st.tiros); if (pct > this.mejorPct) { this.mejorPct = pct; this._guardar(); } }
  }
  alFallar(tiro) {
    this.tSuelto = this.j.t;
    if (tiro.tirador !== 'jugador' || !tiro.valido) return;
    this.st.tiros++; this.st.racha = 0; this.st.ultimo = tiro;
    this.j.avisar(tiro.tocoAro ? 'Fuera… escupe el aro' : tiro.tocoTablero ? 'Fuera, del tablero' : '¡Al aire!', 1.4);
  }
  _guardar() { const d = this.j.datos(); d.mejorRacha = this.mejor; d.mejorPct = this.mejorPct; this.j.guardarDatos(d); }
  botonA() { this.st = { tiros: 0, aciertos: 0, racha: 0, ultimo: null }; this.j.avisar('Marcador a cero', 1.2); this.j.repintarMarcador(); }
  permiteAtraer() { return true; }
  resumen() { return { ...this.st, ultimo: undefined, mejor: this.mejor }; }
  marcador(p) {
    const w = p.w, h = p.h, st = this.st;
    p.texto(30, 22, this.todos ? 'Práctica de tiro' : 'Tiros libres', { tam: 40, peso: 800, color: TEMA.acento });
    const pct = st.tiros ? Math.round(100 * st.aciertos / st.tiros) : 0;
    p.texto(w * 0.3, 82, `${st.aciertos}/${st.tiros}`, { tam: 104, peso: 800, alinear: 'center' });
    p.texto(w * 0.3, 196, 'canastas', { tam: 24, color: TEMA.suave, alinear: 'center' });
    p.texto(w * 0.74, 82, `${pct}%`, { tam: 104, peso: 800, alinear: 'center' });
    p.texto(w * 0.74, 196, 'acierto', { tam: 24, color: TEMA.suave, alinear: 'center' });
    let linea = `Racha ${st.racha} · récord ${this.mejor}`;
    if (this.todos && st.ultimo) linea = `Último: ${st.ultimo.dist.toFixed(1)} m (${st.ultimo.valor === 2 ? 'de 2' : 'de 1'}) · racha ${st.racha}`;
    p.texto(w / 2, h - 78, linea, { tam: 30, peso: 600, alinear: 'center' });
    p.texto(w / 2, h - 40, `${this.textoA()}: poner a cero`, { tam: 20, color: TEMA.suave, alinear: 'center' });
  }
}

// ======================================================================= 21
class Modo21 extends Base {
  iniciar() {
    const j = this.j, c = this.campo;
    this.pts = { jugador: 0, rival: 0 };
    this.fase = 'juego'; this.atacante = 'jugador'; this.limpia = true; this.tiroFallado = false;
    this.libres = null; this.ganador = null; this.puntoTiro = null; this.entrega = null; this.tDevolver = null;
    // ¿Cabe la línea de 3? Si no (RM pequeño), se limpia desde la línea de libres.
    const arriba = c.puntoArriba(0.4), lim = j.limitar(arriba.clone());
    this.limpiarEnLibres = lim.distanceTo(arriba) > 0.25;
    j._soltarDelJugador();
    const inicio = this.limpiarEnLibres ? c.puntoLibres(0.6) : c.puntoArriba(0.7);
    j.llevarJugadorA(inicio, 'Ponte arriba, fuera de la línea');
    if (this.limpiarEnLibres) j.avisar('Tu salón es pequeño: se limpia y vale 2 desde la línea de libres', 4);
    r_colocar(this.r, j.limitar(c.punto(0.6, (this.limpiarEnLibres ? c.dLibres : c.rTres) - 1.2, j.ySuelo)));
    j.rivalCoge();
    this.entregar('jugador', true);
    j.sonar('bk_pito', null, 0.4);
    if (!this.limpiarEnLibres) j.avisar(`21 contra ${this.nombreRival}: empiezas tú con la bola arriba`, 3);
  }
  /** ¿Fuera de la línea de limpiar (y de 2 puntos)? */
  fuera(p, margen = 0) {
    const c = this.campo;
    if (this.limpiarEnLibres) return c.relAro(p).z >= c.dLibres - 0.1 + margen || c.distAro(p) >= c.dLibres + 0.5 + margen;
    return c.fueraDeTres(p, margen);
  }
  get rLimpiar() { return this.limpiarEnLibres ? this.campo.dLibres + 0.3 : this.campo.rTres; }
  entregar(para, limpia) { this.entrega = { para, limpia, t: this.j.t }; this.tTiene = this.j.t; this.j.repintarMarcador(); }

  actualizar(dt) {
    const j = this.j, r = this.r, b = j.balon;
    r.alcanceBalon = null; r.brazoArriba = 0;
    if (this.fase === 'fin') { r.ir(null); r.mirarA = j.posJugador(); r.modo = this.ganador === 'rival' ? 'celebrar' : 'quieto'; return; }
    // limpiar la bola
    if (this.fase === 'juego' && this.atacante && !this.limpia && !this.entrega) {
      const esJ = this.atacante === 'jugador';
      const tiene = esJ ? (j.jugadorTieneBalon || (b.libre && j.ultimoToque.quien === 'jugador' && j.t - j.ultimoToque.t < 1.5)) : j.rivalTieneBalon;
      if (tiene && this.fuera(esJ ? j.posJugador() : r.pos, 0.05)) {
        this.limpia = true; j.sonar('bk_tic', null, 0.5);
        if (esJ) j.avisar('Bola limpia: ¡a por ella!', 1.4);
        j.repintarMarcador();
      }
    }
    if (this.entrega) return this._entrega(dt);
    if (this.fase === 'libres') return this._libres(dt);
    const vuelo = j.tiro && !j.tiro.resuelto;
    if (j.rivalTieneBalon) return this._ataque(dt);
    if (vuelo) {
      const tiro = j.tiro;
      if (tiro.tirador === 'jugador' && j.t - tiro.t0 < 0.3 && !r.enElAire && r.pos.distanceTo(j.posJugador()) < 1.7) { r.saltar(j.dif.salto); r.modo = 'rebote'; }
      if (j.t - tiro.t0 > 0.35) this.perseguir(dt, { reaccion: 0 });
      return;
    }
    const regateando = b.libre && j.ultimoToque.quien === 'jugador' && j.t - j.ultimoToque.t < 1.2 && this.atacante === 'jugador';
    if (j.jugadorTieneBalon || regateando) return this._defender(dt, regateando);
    if (b.libre) this.perseguir(dt, { reaccion: j.dif.reaccion });
  }

  _entrega(dt) {
    const j = this.j, r = this.r, e = this.entrega;
    if (j.rivalTieneBalon) {
      if (e.para === 'jugador') {
        r.ir(null); r.mirarA = j.posJugador();
        if (r.modo !== 'pasar') r.modo = 'sostener';
        if (j.t - this.tTiene > 0.7 && r.modo !== 'pasar') j.rivalPasa();
      } else { this.entrega = null; this.atacante = 'rival'; this.limpia = e.limpia; j.repintarMarcador(); }
      return;
    }
    if (j.jugadorTieneBalon) {
      if (e.para === 'rival') {
        this.tDevolver ??= j.t;
        if (j.t - this.tDevolver > 0.8) { this.tDevolver = null; j._soltarDelJugador(); j.rivalCoge(); }
      }
      return;
    }
    if (j.paseA && j.t - j.paseA.t < 1.6) { r.ir(null); r.mirarA = j.posJugador(); return; }
    this.perseguir(dt, { reaccion: 0.2, vel: 2.8 });
  }

  _libres(dt) {
    const j = this.j, r = this.r, c = this.campo;
    if (this.libres.tirador === 'rival') {
      if (!j.rivalTieneBalon) { if (!(j.tiro && !j.tiro.resuelto)) this.perseguir(dt, { reaccion: 0.2 }); return; }
      const punto = j.limitar(c.puntoLibres(0.25));
      r.ir(punto, 2.4); r.mirarA = r.pos.distanceTo(punto) < 0.4 ? c.aro.clone() : null;
      if (r.modo !== 'tirar') r.modo = r.pos.distanceTo(punto) < 0.4 ? 'sostener' : 'botar';
      if (r.pos.distanceTo(punto) < 0.2 && r.vel.length() < 0.25) {
        this.tEnLinea ??= j.t;
        if (j.t - this.tEnLinea > 0.7 && r.modo !== 'tirar') { this.tEnLinea = null; j.rivalTira({ libre: true }); }
      }
    } else {
      if (j.tiro && !j.tiro.resuelto && j.t - j.tiro.t0 > 0.3) { this.perseguir(dt, { reaccion: 0.15 }); return; }
      this.esperarRebote();
    }
  }

  _ataque(dt) {
    const j = this.j, r = this.r, c = this.campo;
    if (r.modo === 'tirar' || r.modo === 'pasar') return;
    r.modo = 'botar'; r.mirarA = null;
    if (!this.limpia) {
      const rel = c.relAro(r.pos);
      const ang = THREE.MathUtils.clamp(Math.atan2(rel.x, rel.z), -1.2, 1.2);
      const R = this.rLimpiar + 0.6;
      const obj = j.limitar(c.punto(Math.sin(ang) * R, Math.cos(ang) * R, j.ySuelo));
      r.ir(obj, j.dif.vel * 0.8);
      // si no se puede llegar más lejos, se da por limpia tras parar un momento
      if (r.pos.distanceTo(obj) < 0.25 && r.vel.length() < 0.3) { this.tAtasco ??= j.t; if (j.t - this.tAtasco > 1) { this.limpia = true; this.tAtasco = null; j.repintarMarcador(); } }
      return;
    }
    if (!this.puntoTiro) { this.puntoTiro = this._elegirPunto(); this.tAtaque = j.t; this.amago = false; }
    r.ir(this.puntoTiro, j.dif.vel * 0.85);
    const pj = j.posJugador();
    const cerca = pj.distanceTo(r.pos) < 1.0;
    if (r.pos.distanceTo(this.puntoTiro) < 0.35 || j.t - this.tAtaque > 5) {
      if (cerca && !this.amago && Math.random() < 0.55) {
        // amago y penetración hacia un lado
        this.amago = true; this.tAtaque = j.t;
        const rel = c.relAro(r.pos), a = Math.atan2(rel.x, rel.z) + (Math.random() < 0.5 ? -0.9 : 0.9);
        const R = Math.max(1.1, Math.hypot(rel.x, rel.z) * 0.55);
        this.puntoTiro = j.limitar(c.punto(Math.sin(a) * R, Math.cos(a) * R, j.ySuelo));
        return;
      }
      r.ir(null);
      const contestado = cerca;
      this.puntoTiro = null;
      j.rivalTira({ contestado });
    }
  }

  _elegirPunto() {
    const j = this.j, c = this.campo;
    const dos = Math.random() < j.dif.dos;
    const R = dos ? this.rLimpiar + 0.3 + Math.random() * 0.6 : 1.0 + Math.random() * Math.max(0.5, this.rLimpiar - 1.6);
    const a = (Math.random() - 0.5) * 2.2;
    return j.limitar(c.punto(Math.sin(a) * R, Math.cos(a) * R, j.ySuelo));
  }

  _defender(dt, regateando) {
    const j = this.j, r = this.r, c = this.campo, b = j.balon;
    const pj = j.posJugador(), aro = c.punto(0, 0, j.ySuelo);
    const dir = aro.clone().sub(pj); dir.y = 0; dir.normalize();
    r.ir(j.limitar(pj.clone().addScaledVector(dir, j.dif.dDef)), j.dif.vel);
    r.mirarA = pj; r.modo = 'defender';
    const bp = b.pos(new THREE.Vector3());
    r.brazoArriba = j.jugadorTieneBalon && bp.y > j.ySuelo + 1.5 ? 1 : 0.3;
    if (regateando && bp.y < j.ySuelo + 1.2 && bp.distanceTo(r.pos.clone().setY(j.ySuelo + 0.7)) < 0.85) {
      r.alcanceBalon = bp;
      const mano = Math.min(r.manos.der.distanceTo(bp), r.manos.izq.distanceTo(bp));
      if (mano < 0.25 && Math.random() < j.dif.robo * dt * 4) { j.rivalCoge('botar'); j.avisar(`¡${this.nombreRival} te roba!`, 1.6); }
    }
  }

  // ---------------- eventos
  alCoger(quien) {
    const j = this.j;
    if (this.entrega) {
      if (quien === this.entrega.para) {
        this.atacante = quien; this.limpia = this.entrega.limpia; this.entrega = null; this.tiroFallado = false;
        if (quien === 'jugador' && this.fase === 'libres') j.avisar(`Tiro libre ${this.libres.hechos + 1}/3: desde la línea`, 2);
      } else if (quien === 'rival') this.tTiene = j.t;
      j.repintarMarcador();
      return;
    }
    if (this.fase !== 'juego') return;
    if (quien !== this.atacante || this.tiroFallado) {
      const robo = !this.tiroFallado && this.atacante && quien !== this.atacante;
      this.atacante = quien; this.limpia = false; this.tiroFallado = false; this.puntoTiro = null;
      if (quien === 'jugador') j.avisar(robo ? '¡Robo! Limpia la bola fuera de la línea' : 'Rebote: limpia la bola fuera de la línea', 2);
      j.repintarMarcador();
    }
  }
  alRobo(quien) { if (quien === 'jugador') this.tSuelto = this.j.t; }
  alTirar(tiro) {
    const j = this.j, c = this.campo;
    if (this.fase === 'libres' && this.libres && tiro.tirador === this.libres.tirador && !this.entrega) {
      tiro.libre = true;
      tiro.valido = tiro.tirador === 'rival' || c.detrasDeLibres(tiro.desde);
      if (!tiro.valido) j.avisar('El libre se tira desde detrás de la línea: repite', 2);
      return;
    }
    tiro.valor = this.fuera(tiro.desde) ? 2 : 1;
    tiro.valido = this.fase === 'juego' && tiro.tirador === this.atacante && this.limpia && !this.entrega;
  }
  alCanasta(tiro) {
    const j = this.j, quien = tiro.tirador, otro = quien === 'jugador' ? 'rival' : 'jugador';
    const nom = quien === 'jugador' ? 'Tú' : this.nombreRival;
    if (tiro.libre) {
      if (!tiro.valido) { this.entregar(quien, true); return; }
      if (this.sumar(quien, 1)) return;
      this.libres.hechos++;
      if (this.libres.hechos >= 3) { j.avisar(`3 de 3: ${quien === 'jugador' ? 'bola arriba para ti' : 'bola arriba para ' + this.nombreRival}`, 2); this.fase = 'juego'; this.libres = null; this.entregar(quien, true); }
      else { j.avisar(`Libre dentro (${this.libres.hechos}/3)`, 1.4); this.entregar(quien, true); }
      return;
    }
    if (!tiro.valido) {
      j.avisar(quien === 'jugador' ? 'No vale: no limpiaste la bola' : `No vale: ${this.nombreRival} no limpió`, 2.2);
      this.fase = 'juego'; this.entregar(otro, true);
      return;
    }
    if (this.sumar(quien, tiro.valor)) return;
    j.avisar(`${nom} +${tiro.valor}${tiro.limpia ? ' · ¡limpia!' : ''} · ahora tiros libres`, 2.2);
    this.fase = 'libres'; this.libres = { tirador: quien, hechos: 0 };
    this.entregar(quien, true);
    if (quien === 'jugador') j.llevarJugadorA(this.campo.puntoLibres(0.3));
  }
  alFallar(tiro) {
    if (tiro.libre && !tiro.valido) { this.entregar(tiro.tirador, true); return; }
    if (tiro.libre) { this.fase = 'juego'; this.libres = null; this.j.avisar('Libre fuera: ¡rebote!', 1.4); }
    this.tiroFallado = true; this.atacante = null; this.tSuelto = this.j.t; this.puntoTiro = null;
    this.j.repintarMarcador();
  }
  /** Suma puntos; devuelve true si la partida ha terminado. */
  sumar(quien, n) {
    const j = this.j;
    this.pts[quien] += n;
    if (quien === 'jugador') j.sonar('bk_acierto', null, 0.35);
    if (this.pts[quien] > 21) {
      this.pts[quien] = PASARSE;
      j.avisar(quien === 'jugador' ? `¡Te pasaste de 21! Vuelves a ${PASARSE}` : `${this.nombreRival} se pasa: vuelve a ${PASARSE}`, 2.6);
    } else if (this.pts[quien] === 21) {
      this.fase = 'fin'; this.ganador = quien; this.entrega = null;
      j.sonar('bk_pito', null, 0.5);
      j.avisar(quien === 'jugador' ? '¡21 exactos! Ganas la partida' : `${this.nombreRival} llega a 21: pierdes`, 4);
      const d = j.datos(); d.ganadas = (d.ganadas || 0) + (quien === 'jugador' ? 1 : 0); d.perdidas = (d.perdidas || 0) + (quien === 'rival' ? 1 : 0); j.guardarDatos(d);
      j.repintarMarcador();
      return true;
    }
    j.repintarMarcador();
    return false;
  }
  botonA() { if (this.fase === 'fin') this.iniciar(); }
  permiteAtraer() { return !!this.entrega || this.fase === 'fin'; }
  resumen() { return { pts: { ...this.pts }, fase: this.fase, atacante: this.atacante, limpia: this.limpia, entrega: this.entrega?.para || null, libres: this.libres && { ...this.libres } }; }

  estadoTexto() {
    const n = this.nombreRival;
    if (this.fase === 'fin') return this.ganador === 'jugador' ? `¡Ganaste! · ${this.textoA()}: revancha` : `Gana ${n} · ${this.textoA()}: revancha`;
    if (this.fase === 'libres' && this.libres) return `Tiro libre de ${this.libres.tirador === 'jugador' ? 'ti' : n} · ${this.libres.hechos}/3`;
    if (this.entrega) return this.entrega.para === 'jugador' ? 'Bola para ti' : `Bola para ${n}`;
    if (this.atacante === 'jugador') return this.limpia ? 'Atacas tú' : 'Limpia la bola: sal de la línea';
    if (this.atacante === 'rival') return this.limpia ? `Ataca ${n}` : `${n} limpia la bola`;
    return '¡Rebote!';
  }
  marcador(p) {
    const w = p.w, h = p.h;
    p.texto(30, 20, '21', { tam: 44, peso: 800, color: TEMA.acento });
    p.texto(92, 32, `a 21 exactos · si te pasas, a ${PASARSE}`, { tam: 22, color: TEMA.suave });
    p.texto(w * 0.25, 82, 'TÚ', { tam: 26, peso: 700, color: TEMA.suave, alinear: 'center' });
    p.texto(w * 0.75, 82, this.nombreRival.toUpperCase(), { tam: 26, peso: 700, color: TEMA.suave, alinear: 'center' });
    p.texto(w * 0.25, 112, String(this.pts.jugador), { tam: 112, peso: 800, alinear: 'center', color: this.atacante === 'jugador' ? TEMA.tinta : '#c9ced8' });
    p.texto(w * 0.75, 112, String(this.pts.rival), { tam: 112, peso: 800, alinear: 'center', color: this.atacante === 'rival' ? TEMA.tinta : '#c9ced8' });
    p.texto(w / 2, 136, '–', { tam: 80, peso: 300, color: TEMA.suave, alinear: 'center' });
    p.texto(w / 2, h - 62, this.estadoTexto(), { tam: 30, peso: 600, alinear: 'center', color: this.limpia || this.fase !== 'juego' ? TEMA.tinta : TEMA.acento });
  }
}

function r_colocar(r, p) { r.pos.copy(p); r.vel.set(0, 0, 0); }
