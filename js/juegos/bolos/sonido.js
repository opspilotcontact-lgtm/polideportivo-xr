// Sonidos sintetizados de la bolera: rodar (bucle sin costura), canaleta, golpes de madera,
// estruendo de strike, máquina y retorno de bola.
import { golpe } from '../../nucleo/audio.js';

const azar = () => Math.random() * 2 - 1;

/** Bucle sin costura: genera n+fundido muestras y funde el final con el principio. */
function bucleSinCostura(audio, nombre, segundos, gen) {
  if (audio.tiene(nombre)) return;
  const sr = audio.ctx.sampleRate, n = Math.floor(segundos * sr), F = Math.floor(sr * 0.25);
  const x = new Float32Array(n + F);
  for (let i = 0; i < n + F; i++) x[i] = gen(i / sr);
  const b = audio.ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = i < F ? x[i] * (i / F) + x[i + n] * (1 - i / F) : x[i];
  audio.cache.set(nombre, b);
}

export function prepararSonidos(audio) {
  // rodar: retumbo grave de la bola sobre la madera (ruido muy filtrado + modulación lenta)
  {
    let a = 0, b = 0, c = 0;
    bucleSinCostura(audio, 'bolos.rodar', 3, t => {
      a += 0.012 * (azar() - a); b += 0.05 * (azar() - b); c += 0.25 * (azar() - c);
      const mod = 0.75 + 0.25 * Math.sin(2 * Math.PI * 3 * t) * Math.sin(2 * Math.PI * 0.7 * t);
      return Math.tanh((a * 9 + b * 1.4 + c * 0.12) * mod);
    });
  }
  // canaleta: más hueca y metálica, con traqueteo
  {
    let a = 0, b = 0, r1 = 0, r1v = 0;
    bucleSinCostura(audio, 'bolos.canaleta', 2, t => {
      a += 0.02 * (azar() - a); b += 0.2 * (azar() - b);
      // resonador simple a ~310 Hz
      const w = 2 * Math.PI * 310 / 48000; r1v += -w * w * r1 - 0.004 * r1v + b * 0.02; r1 += r1v;
      const traq = Math.random() < 0.0009 ? azar() * 2 : 0;
      return Math.tanh(a * 6 + r1 * 3 + traq);
    });
  }
  // golpe de bolo contra bolo: madera lacada, seca y brillante
  audio.buffer('bolos.madera', 0.35, golpe({ frecs: [[1180, 1], [2410, 0.55], [3720, 0.35], [640, 0.4]], caida: 22, ruido: 0.6, caidaRuido: 140 }));
  audio.buffer('bolos.madera2', 0.35, golpe({ frecs: [[960, 1], [2050, 0.5], [3150, 0.3], [520, 0.5]], caida: 20, ruido: 0.55, caidaRuido: 120 }));
  // bola contra bolo: golpe pesado con cuerpo
  audio.buffer('bolos.impacto', 0.6, golpe({ frecs: [[95, 1.2], [210, 0.8], [870, 0.6], [1500, 0.4]], caida: 9, ruido: 0.9, caidaRuido: 60 }));
  // bola que cae sobre la pista
  audio.buffer('bolos.caida', 0.5, golpe({ frecs: [[70, 1.4], [140, 0.6], [400, 0.25]], caida: 10, ruido: 0.4, caidaRuido: 90 }));
  // estruendo: muchos golpes de madera repartidos y un retumbo
  {
    const sr = audio.ctx.sampleRate;
    const golpes = [];
    for (let k = 0; k < 46; k++) golpes.push({ t0: Math.pow(Math.random(), 1.7) * 1.1, f: 800 + Math.random() * 1700, a: 0.25 + Math.random() * 0.8 });
    golpes.sort((p, q) => p.t0 - q.t0);
    audio.buffer('bolos.estruendo', 1.6, (t, i) => {
      let s = 0;
      for (const g of golpes) {
        const dt = t - g.t0; if (dt < 0) break; if (dt > 0.25) continue;
        const e = Math.exp(-dt * 26) * g.a;
        s += e * (Math.sin(2 * Math.PI * g.f * dt) + 0.5 * Math.sin(2 * Math.PI * g.f * 2.07 * dt)) + e * 0.5 * azar() * Math.exp(-dt * 150);
      }
      s += 0.9 * Math.sin(2 * Math.PI * 62 * t) * Math.exp(-t * 6);
      return Math.tanh(s * 0.7);
    });
    void sr;
  }
  // máquina: zumbido de motor con traqueteo
  audio.buffer('bolos.maquina', 2.2, t => {
    const env = Math.min(1, t * 4) * Math.min(1, (2.2 - t) * 3);
    return env * (0.35 * Math.sin(2 * Math.PI * 58 * t) + 0.2 * Math.sin(2 * Math.PI * 117 * t) + 0.12 * azar() * (0.5 + 0.5 * Math.sin(2 * Math.PI * 9 * t)));
  });
  // retorno de bola: retumbo y golpe sordo al llegar
  audio.buffer('bolos.retorno', 1.4, t => {
    let s = 0.5 * Math.sin(2 * Math.PI * 48 * t) * Math.min(1, t * 3) * Math.exp(-Math.max(0, t - 0.9) * 8);
    if (t > 1.05) s += Math.sin(2 * Math.PI * 140 * (t - 1.05)) * Math.exp(-(t - 1.05) * 25) * 1.2;
    return Math.tanh(s + 0.08 * azar() * Math.exp(-Math.max(0, t - 0.9) * 8));
  });
}
