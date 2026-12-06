// Sonidos sintetizados del baloncesto (sin muestras). Se generan una vez y quedan en la caché del núcleo.
import { golpe, ruidoFiltrado } from '../../nucleo/audio.js';

const rnd = () => Math.random() * 2 - 1;

/** Eco corto (sala) sobre un generador: copia retrasada y atenuada. */
function conEco(g, retardos) {
  return t => {
    let s = g(t);
    for (const [d, a] of retardos) if (t > d) s += a * g(t - d);
    return s;
  };
}

/** Siseo de la red: ruido en banda (dos polos) con envolvente que sube y se apaga. */
function siseo({ dur = 0.45, brillo = 0.35, grave = 0.05 } = {}) {
  let a = 0, b = 0;
  return t => {
    const n = rnd(); a += brillo * (n - a); b += grave * (a - b);
    const env = Math.min(1, t / 0.04) * Math.exp(-Math.max(0, t - 0.05) * (7 / dur * 0.45));
    return (a - b) * env * 2.2;
  };
}

/** Red de cadena: muchos golpecitos metálicos al azar. */
function cascabeleo(n = 22, dur = 0.6) {
  const ev = Array.from({ length: n }, () => ({ t: Math.random() ** 1.6 * dur, f: 2300 + Math.random() * 4200, a: 0.25 + Math.random() * 0.6 }));
  return t => {
    let s = 0;
    for (const e of ev) { const x = t - e.t; if (x > 0 && x < 0.15) s += e.a * Math.sin(2 * Math.PI * e.f * x) * Math.exp(-x * 45); }
    return Math.tanh(s * 0.8);
  };
}

export function prepararSonidos(audio) {
  // Bote: golpe grave del suelo + «ping» hueco de la cámara de aire + chasquido del cuero.
  const bote = golpe({ frecs: [[105, 1], [232, 0.6], [470, 0.35], [880, 0.12]], caida: 20, ruido: 0.55, caidaRuido: 280, ataque: 0.0005 });
  audio.buffer('bk_bote_calle', 0.45, bote);
  audio.buffer('bk_bote_sala', 0.6, conEco(golpe({ frecs: [[110, 1], [240, 0.6], [480, 0.35], [920, 0.14]], caida: 18, ruido: 0.45, caidaRuido: 300, ataque: 0.0005 }), [[0.043, 0.22], [0.091, 0.1]]));
  // Aro metálico: parciales inarmónicas con cola larga; versión corta para roces.
  audio.buffer('bk_aro', 1.8, golpe({ frecs: [[612, 0.45], [1174, 1], [1733, 0.55], [2951, 0.5], [4118, 0.3], [5290, 0.15]], caida: 3.0, ruido: 0.4, caidaRuido: 320 }));
  audio.buffer('bk_aro_toque', 0.5, golpe({ frecs: [[1174, 0.6], [2951, 0.4], [4118, 0.25]], caida: 12, ruido: 0.25, caidaRuido: 500 }));
  // Tablero: golpe sordo del metacrilato + vibración del aro.
  const tab = golpe({ frecs: [[92, 0.9], [168, 1], [405, 0.45], [760, 0.18]], caida: 17, ruido: 0.65, caidaRuido: 140 });
  const vib = golpe({ frecs: [[1174, 0.07], [2951, 0.05]], caida: 4, ruido: 0 });
  audio.buffer('bk_tablero', 0.9, t => tab(t) + vib(t));
  // Red: siseo de cuerda o cascabeleo de cadena.
  audio.buffer('bk_red', 0.6, siseo({ dur: 0.45 }));
  audio.buffer('bk_red_suave', 0.4, siseo({ dur: 0.25, brillo: 0.25 }));
  audio.buffer('bk_cadena', 0.8, cascabeleo());
  // Mano contra el balón (coger, botar), poste metálico, pared, cuerpo.
  audio.buffer('bk_mano', 0.12, golpe({ frecs: [[190, 0.6], [430, 0.3]], caida: 55, ruido: 0.9, caidaRuido: 95 }));
  audio.buffer('bk_poste', 1.0, golpe({ frecs: [[160, 0.8], [523, 0.6], [1390, 0.4]], caida: 7, ruido: 0.5, caidaRuido: 200 }));
  audio.buffer('bk_pared', 0.3, golpe({ frecs: [[88, 1], [196, 0.5]], caida: 30, ruido: 0.5, caidaRuido: 180 }));
  audio.buffer('bk_cuerpo', 0.2, golpe({ frecs: [[120, 1], [260, 0.3]], caida: 45, ruido: 0.6, caidaRuido: 120 }));
  // Silbato (inicio, fin) y «tic» de bola limpia.
  audio.buffer('bk_pito', 0.7, t => {
    const env = Math.min(1, t / 0.02) * (t < 0.55 ? 1 : Math.max(0, 1 - (t - 0.55) / 0.15));
    const f = 2950 + 60 * Math.sin(2 * Math.PI * 38 * t);
    return 0.5 * env * (Math.sin(2 * Math.PI * f * t) + 0.25 * rnd() * (0.6 + 0.4 * Math.sin(2 * Math.PI * 38 * t)));
  });
  audio.buffer('bk_tic', 0.15, golpe({ frecs: [[1320, 0.6], [1980, 0.4]], caida: 30, ruido: 0 }));
  audio.buffer('bk_acierto', 0.6, t => {
    const n = [880, 1108.7, 1318.5]; let s = 0;
    n.forEach((f, i) => { const x = t - i * 0.07; if (x > 0) s += Math.sin(2 * Math.PI * f * x) * Math.exp(-x * 7) * 0.3; });
    return s;
  });
  // Ambiente exterior: viento y ciudad lejana (ruido grave muy suave con vaivén).
  audio.buffer('bk_ambiente', 8, ruidoFiltrado({ corte: 0.015, volumen: 0.5, mod: t => 0.6 + 0.4 * Math.sin(t * 0.8) * Math.sin(t * 0.31 + 1) }));
}
