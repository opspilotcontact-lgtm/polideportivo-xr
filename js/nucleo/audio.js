// Audio: Web Audio con oyente en la cabeza (THREE.AudioListener) y sonidos espaciales.
// Todo el sonido es SINTETIZADO (sin muestras): crearBuffer genera un AudioBuffer con una función
// muestra a muestra y se cachea por nombre. Helpers para lo más común (choques secos, ruido filtrado).
//
//   audio.buffer('toc', 0.15, (t) => Math.sin(2*Math.PI*900*t) * Math.exp(-t*60))
//   audio.sonar('toc', { en: posicion, volumen: 0.8, tono: 1.1 })
//   const rodar = audio.bucle('ruidoRodar', { en: bola.position }); rodar.ajustar(vol, tono); rodar.parar();
import * as THREE from 'three';

export class Audio {
  constructor(camara) {
    this.oyente = new THREE.AudioListener();
    camara.add(this.oyente);
    this.ctx = this.oyente.context;
    this.cache = new Map();
    this.activos = new Set();
    this.raiz = null;               // grupo de la escena donde cuelgan los emisores
    this.maestro = this.oyente.getInput();
  }
  conectar(escena) { this.raiz = new THREE.Group(); this.raiz.name = 'audio'; escena.add(this.raiz); }
  async reanudar() { if (this.ctx.state !== 'running') try { await this.ctx.resume(); } catch { /* sin gesto */ } }
  set volumen(v) { this.oyente.setMasterVolume(v); }

  /** Crea (o devuelve de la caché) un buffer mono de `segundos` con fn(t, i, sr) en [-1, 1]. */
  buffer(nombre, segundos, fn) {
    if (this.cache.has(nombre)) return this.cache.get(nombre);
    const sr = this.ctx.sampleRate, n = Math.max(1, Math.floor(segundos * sr));
    const b = this.ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = fn(i / sr, i, sr);
    // evita clics al final
    const cola = Math.min(n, Math.floor(sr * 0.004));
    for (let i = 0; i < cola; i++) d[n - 1 - i] *= i / cola;
    this.cache.set(nombre, b);
    return b;
  }
  tiene(nombre) { return this.cache.has(nombre); }

  /** Sonido puntual. en: Vector3 (espacial) u omitido (no espacial). */
  sonar(nombre, { en = null, volumen = 1, tono = 1, distanciaRef = 1, filtro = null } = {}) {
    const b = typeof nombre === 'string' ? this.cache.get(nombre) : nombre;
    if (!b || this.ctx.state !== 'running') return null;
    const s = en ? new THREE.PositionalAudio(this.oyente) : new THREE.Audio(this.oyente);
    s.setBuffer(b); s.setVolume(volumen); s.setPlaybackRate(tono);
    if (en) { s.setRefDistance(distanciaRef); s.setRolloffFactor(1.2); s.setDistanceModel('inverse'); s.position.copy(en); (this.raiz || this.oyente.parent).add(s); }
    if (filtro) { const f = this.ctx.createBiquadFilter(); f.type = filtro.tipo || 'lowpass'; f.frequency.value = filtro.f || 2000; f.Q.value = filtro.q || 0.7; s.setFilter(f); }
    s.onEnded = () => { s.isPlaying = false; s.removeFromParent(); this.activos.delete(s); try { s.disconnect(); } catch { /* ya */ } };
    s.play(); this.activos.add(s);
    return s;
  }

  /** Bucle continuo (rodar, público, ambiente). Devuelve control con ajustar(vol, tono, pos) y parar(). */
  bucle(nombre, { en = null, volumen = 0, tono = 1 } = {}) {
    const b = this.cache.get(nombre);
    if (!b) return { ajustar() {}, parar() {} };
    const s = en ? new THREE.PositionalAudio(this.oyente) : new THREE.Audio(this.oyente);
    s.setBuffer(b); s.setLoop(true); s.setVolume(volumen); s.setPlaybackRate(tono);
    if (en) { s.setRefDistance(1); s.position.copy(en); (this.raiz || this.oyente.parent).add(s); }
    if (this.ctx.state === 'running') s.play();
    this.activos.add(s);
    const ctx = this.ctx;
    return {
      fuente: s,
      ajustar(vol, t = null, pos = null) {
        if (!s.isPlaying && ctx.state === 'running') s.play();
        s.gain.gain.setTargetAtTime(vol, ctx.currentTime, 0.03);
        if (t !== null && s.source) s.source.playbackRate.setTargetAtTime(t, ctx.currentTime, 0.03);
        if (pos) s.position.copy(pos);
      },
      parar: () => { try { if (s.isPlaying) s.stop(); } catch { /* ya */ } s.removeFromParent(); this.activos.delete(s); },
    };
  }

  /** Para todo (al salir de un juego). Conserva la caché de buffers. */
  pararTodo() {
    for (const s of this.activos) { try { if (s.isPlaying) s.stop(); } catch { /* ya */ } s.removeFromParent(); }
    this.activos.clear();
  }
}

// ---------- generadores reutilizables (devuelven fn(t) para Audio.buffer) ----------
const ruidoBlanco = () => Math.random() * 2 - 1;

/** Golpe seco con cuerpo tonal: frecuencias (Hz) con sus pesos, caída exponencial y chasquido de ruido. */
export function golpe({ frecs = [[800, 1]], caida = 40, ruido = 0.3, caidaRuido = 200, ataque = 0.0008 } = {}) {
  return t => {
    const env = Math.min(1, t / ataque);
    let s = 0;
    for (const [f, w] of frecs) s += w * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * caida * (0.6 + f / 4000));
    s += ruido * ruidoBlanco() * Math.exp(-t * caidaRuido);
    return Math.tanh(s * env);
  };
}

/** Ruido filtrado en paso-bajo simple de un polo (para rodar, viento, público). Estado propio. */
export function ruidoFiltrado({ corte = 0.05, volumen = 1, mod = null } = {}) {
  let y = 0;
  return t => { y += corte * (ruidoBlanco() - y); return y * volumen * (mod ? mod(t) : 1) * 4; };
}
