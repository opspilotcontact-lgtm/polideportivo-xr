// Sonidos sintetizados del boxeo (sin muestras). Se registran una vez en la caché del audio del núcleo.
const ruido = () => Math.random() * 2 - 1;

/** Paso-banda de dos polos muy simple sobre ruido, con estado propio. */
function bandaRuido(f, q, sr = 48000) {
  const w = 2 * Math.PI * f / sr, alfa = Math.sin(w) / (2 * q);
  const b0 = alfa, b2 = -alfa, a0 = 1 + alfa, a1 = -2 * Math.cos(w), a2 = 1 - alfa;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return x => { const y = (b0 * x + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}
function pasoBajo(corte) { let y = 0; return x => (y += corte * (x - y)); }

export function registrarSonidos(audio) {
  const sr = audio.ctx.sampleRate;
  // golpe en la cara: cuerpo grave con caída de tono + chasquido de piel/cuero
  for (let k = 0; k < 3; k++) {
    const f0 = 95 + k * 22, bp = bandaRuido(1600 + k * 500, 0.9, sr), lp = pasoBajo(0.25);
    audio.buffer('cara' + k, 0.32, t => {
      const tono = f0 * (1 + 1.4 * Math.exp(-t * 45));
      const cuerpo = Math.sin(2 * Math.PI * tono * t) * Math.exp(-t * 22) * 0.9;
      const chas = bp(ruido()) * Math.exp(-t * 70) * 2.6;
      const sordo = lp(ruido()) * Math.exp(-t * 30) * 1.2;
      return Math.tanh((cuerpo + chas + sordo) * Math.min(1, t / 0.0006) * 1.4);
    });
  }
  // golpe al cuerpo: más grave y hueco
  for (let k = 0; k < 2; k++) {
    const lp = pasoBajo(0.12), bp = bandaRuido(700 + k * 200, 1.2, sr);
    audio.buffer('cuerpo' + k, 0.4, t => {
      const tono = 62 + k * 10 + 40 * Math.exp(-t * 30);
      const s = Math.sin(2 * Math.PI * tono * t) * Math.exp(-t * 14) + lp(ruido()) * Math.exp(-t * 20) * 1.6 + bp(ruido()) * Math.exp(-t * 60) * 1.2;
      return Math.tanh(s * Math.min(1, t / 0.001) * 1.3);
    });
  }
  // bloqueado: cuero contra cuero, acolchado
  { const lp = pasoBajo(0.18), bp = bandaRuido(420, 1.4, sr);
    audio.buffer('bloqueo', 0.25, t => Math.tanh((Math.sin(2 * Math.PI * 150 * t) * Math.exp(-t * 35) * 0.6 + lp(ruido()) * Math.exp(-t * 40) * 1.5 + bp(ruido()) * Math.exp(-t * 45) * 1.4) * Math.min(1, t / 0.001))); }
  // aire del puñetazo (silbido) y espiración del rival al golpear
  { const bp = bandaRuido(900, 0.8, sr);
    audio.buffer('aire', 0.22, t => bp(ruido()) * Math.sin(Math.PI * t / 0.22) ** 2 * 1.4); }
  { const bp = bandaRuido(3200, 1.1, sr), bp2 = bandaRuido(1200, 2, sr);
    audio.buffer('resoplido', 0.2, t => (bp(ruido()) * 1.2 + bp2(ruido()) * 0.6) * Math.exp(-t * 18) * Math.min(1, t / 0.008)); }
  // campana del ring: parciales inarmónicos con caída larga
  audio.buffer('campana', 2.6, t => {
    const f = 720, parc = [[1, 1], [2.76, 0.55], [5.4, 0.32], [8.93, 0.18], [0.5, 0.3]];
    let s = 0; for (const [r, w] of parc) s += w * Math.sin(2 * Math.PI * f * r * t) * Math.exp(-t * (1.2 + r * 0.6));
    return Math.tanh(s * 0.9 * Math.min(1, t / 0.0015) + ruido() * Math.exp(-t * 300) * 0.4);
  });
  // caída a la lona: golpe grave enorme con rebote de tablas
  { const lp = pasoBajo(0.06);
    audio.buffer('lona', 0.9, t => {
      const s = Math.sin(2 * Math.PI * (48 + 30 * Math.exp(-t * 12)) * t) * Math.exp(-t * 7) * 1.2 + lp(ruido()) * Math.exp(-t * 9) * 3
        + (t > 0.13 ? Math.sin(2 * Math.PI * 70 * (t - 0.13)) * Math.exp(-(t - 0.13) * 16) * 0.5 : 0);
      return Math.tanh(s * Math.min(1, t / 0.002));
    }); }
  // cuenta del árbitro: palmada seca en la lona
  { const bp = bandaRuido(1100, 0.7, sr);
    audio.buffer('cuenta', 0.18, t => Math.tanh((bp(ruido()) * 3 + Math.sin(2 * Math.PI * 180 * t) * 0.6) * Math.exp(-t * 40))); }
  // impacto recibido (sin espacializar): golpe sordo dentro de la cabeza + pitido
  { const lp = pasoBajo(0.05);
    audio.buffer('recibido', 0.5, t => Math.tanh((Math.sin(2 * Math.PI * (70 + 60 * Math.exp(-t * 25)) * t) * Math.exp(-t * 10) * 1.4 + lp(ruido()) * Math.exp(-t * 12) * 3) * Math.min(1, t / 0.001))); }
  audio.buffer('pitido', 2.5, t => Math.sin(2 * Math.PI * 4100 * t) * 0.18 * Math.min(1, t / 0.05) * Math.exp(-t * 1.6));
  // público: murmullo (ruido marrón modulado) y ovación
  { const lp = pasoBajo(0.03), bp = bandaRuido(500, 0.6, sr);
    audio.buffer('publico', 6, t => (lp(ruido()) * 3 + bp(ruido()) * 0.5) * (0.75 + 0.25 * Math.sin(t * 1.7) * Math.sin(t * 0.63 + 1))); }
  { const bp = bandaRuido(700, 0.5, sr), bp2 = bandaRuido(1800, 0.7, sr);
    audio.buffer('ovacion', 2.4, t => (bp(ruido()) * 1.4 + bp2(ruido()) * 0.7) * Math.sin(Math.PI * Math.min(1, t / 2.4)) ** 1.5 * (0.8 + 0.2 * Math.sin(t * 23))); }
  // respiración agitada del rival (bucle de 1,2 s: inspira-espira)
  { const bp = bandaRuido(1500, 0.9, sr), bp2 = bandaRuido(600, 1.2, sr);
    audio.buffer('respira', 1.2, t => {
      const fase = t / 1.2, env = fase < 0.42 ? Math.sin(Math.PI * fase / 0.42) * 0.55 : Math.sin(Math.PI * (fase - 0.42) / 0.58) * 1.0;
      return (bp(ruido()) * 1.1 + bp2(ruido()) * 0.8) * env ** 1.4;
    }); }
  // voz de dolor: tren de pulsos glotales (f0 que cae, con temblor) por dos/tres formantes + aire.
  // vocal: [F1, F2, F3]; dur; f0 inicial y final; aire (0..1); cierre: corte seco (gruñido) o cola (gemido)
  const voz = (nombre, { dur, f0a, f0b, formantes, aire = 0.3, ataque = 0.01, caida = 6, ronco = 0 }) => {
    const filtros = formantes.map(([f, q]) => bandaRuido(f, q, sr)), pb = bandaRuido(1800, 0.7, sr);
    let fase = 0;
    audio.buffer(nombre, dur, t => {
      const x = t / dur, f0 = f0a + (f0b - f0a) * x + Math.sin(t * 31) * 3 + (Math.random() - 0.5) * 6 * (1 + ronco);
      fase += f0 / sr; if (fase >= 1) fase -= 1;
      let g = fase < 0.45 ? Math.sin(Math.PI * fase / 0.45) ** 2 : 0;
      g = g - 0.28 + (Math.random() - 0.5) * ronco * 0.5;
      let v = 0; filtros.forEach((f, i) => { v += f(g) * (i === 0 ? 1.6 : i === 1 ? 1.0 : 0.5); });
      v += pb(ruido()) * aire * 1.2;
      const env = Math.min(1, t / ataque) * Math.exp(-x * caida) * (1 - suaveFin(x));
      return Math.tanh(v * env * 2.2);
    });
  };
  const suaveFin = x => (x > 0.85 ? (x - 0.85) / 0.15 : 0);
  // quejidos cortos al recibir en la cabeza («ugh», «agh», «mmh»)
  voz('quejido0', { dur: 0.32, f0a: 150, f0b: 105, formantes: [[640, 4], [1150, 5], [2500, 6]], aire: 0.35, caida: 3.5 });
  voz('quejido1', { dur: 0.28, f0a: 135, f0b: 95, formantes: [[520, 4], [1000, 5], [2400, 6]], aire: 0.45, caida: 4, ronco: 0.6 });
  voz('quejido2', { dur: 0.4, f0a: 170, f0b: 110, formantes: [[750, 4], [1250, 5], [2600, 6]], aire: 0.3, caida: 3 });
  voz('quejido3', { dur: 0.22, f0a: 120, f0b: 100, formantes: [[300, 5], [900, 5], [2300, 6]], aire: 0.25, caida: 5, ronco: 0.3 });   // «mmh» con dientes apretados
  // gemido largo (hígado)
  voz('gemido', { dur: 0.9, f0a: 125, f0b: 88, formantes: [[560, 4], [980, 5], [2400, 6]], aire: 0.55, ataque: 0.06, caida: 1.6, ronco: 0.8 });
  // expiración forzada al cuerpo: «uff» (aire con poco tono)
  for (let k = 0; k < 2; k++) {
    const bp = bandaRuido(900 + k * 400, 0.9, sr), bp2 = bandaRuido(350, 1.5, sr);
    audio.buffer('expira' + k, 0.38, t => (bp(ruido()) * 1.6 + bp2(ruido()) * 0.9 + Math.sin(2 * Math.PI * (95 - 20 * t) * t) * 0.25) * Math.min(1, t / 0.006) * Math.exp(-t * 9));
  }
  // golpe bloqueado: sordo, ahogado por el acolchado (sin chasquido)
  { const lp = pasoBajo(0.08);
    audio.buffer('bloqueoSordo', 0.22, t => Math.tanh((Math.sin(2 * Math.PI * (110 + 40 * Math.exp(-t * 40)) * t) * Math.exp(-t * 30) * 0.8 + lp(ruido()) * Math.exp(-t * 35) * 2.2) * Math.min(1, t / 0.0015))); }
  // parada: palmada de cuero contra cuero
  { const bp = bandaRuido(1300, 1.1, sr);
    audio.buffer('parada', 0.12, t => Math.tanh(bp(ruido()) * 3 * Math.exp(-t * 55) * Math.min(1, t / 0.0005))); }
  // corte que salpica (húmedo)
  { const bp = bandaRuido(2400, 1.5, sr);
    audio.buffer('salpica', 0.15, t => bp(ruido()) * Math.exp(-t * 30) * 1.6 * (1 + 0.5 * Math.sin(t * 900))); }
}
