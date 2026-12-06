// Sonidos sintetizados del ping pong: cada material suena distinto y el volumen/tono siguen al impulso.
import { golpe } from '../../nucleo/audio.js';

export function prepararSonidos(audio) {
  // pala: «toc» de goma sobre madera, cuerpo medio-grave y chasquido corto
  audio.buffer('pp_pala', 0.12, golpe({ frecs: [[1180, 1], [2350, 0.35], [540, 0.55], [3900, 0.12]], caida: 52, ruido: 0.35, caidaRuido: 420 }));
  // mesa: tablero hueco, «tac» con resonancia grave del tablero
  audio.buffer('pp_mesa', 0.16, golpe({ frecs: [[640, 1], [1520, 0.5], [235, 0.7], [3100, 0.15]], caida: 34, ruido: 0.28, caidaRuido: 500 }));
  // suelo: más seco y agudo
  audio.buffer('pp_suelo', 0.09, golpe({ frecs: [[2150, 0.8], [3450, 0.4], [950, 0.3]], caida: 75, ruido: 0.45, caidaRuido: 600 }));
  // canto del tablero: apagado
  audio.buffer('pp_canto', 0.08, golpe({ frecs: [[880, 1], [300, 0.6]], caida: 70, ruido: 0.2, caidaRuido: 700 }));
  // red: roce de malla (ruido filtrado) y un golpe sordo
  let y = 0;
  audio.buffer('pp_red', 0.18, t => {
    y += 0.18 * ((Math.random() * 2 - 1) - y);
    return Math.tanh(y * 3.2 * Math.exp(-t * 28) + 0.5 * Math.sin(2 * Math.PI * 170 * t) * Math.exp(-t * 30));
  });
  // lanzapelotas: golpe de rueda + soplido
  let z = 0;
  audio.buffer('pp_maquina', 0.22, t => {
    z += 0.08 * ((Math.random() * 2 - 1) - z);
    return Math.tanh(0.8 * Math.sin(2 * Math.PI * 95 * t) * Math.exp(-t * 40) + z * 4 * Math.exp(-t * 14) * Math.min(1, t * 80));
  });
  // punto: campanilla suave de dos notas
  audio.buffer('pp_punto', 0.6, t => 0.35 * (Math.sin(2 * Math.PI * 880 * t) * Math.exp(-t * 6) + (t > 0.12 ? Math.sin(2 * Math.PI * 1320 * (t - 0.12)) * Math.exp(-(t - 0.12) * 6) : 0)));
  audio.buffer('pp_fin', 1.2, t => 0.3 * [523, 659, 784].reduce((s, f, i) => s + (t > i * 0.14 ? Math.sin(2 * Math.PI * f * (t - i * 0.14)) * Math.exp(-(t - i * 0.14) * 3) : 0), 0));
}

/** Volumen y tono según la velocidad normal del impacto (m/s). */
export function porImpulso(vn, ref = 8) {
  const k = Math.min(1, vn / ref);
  return { volumen: 0.15 + 0.85 * Math.sqrt(k), tono: 0.9 + 0.18 * k + (Math.random() - 0.5) * 0.05 };
}
