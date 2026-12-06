// Sonidos sintetizados del minigolf (prefijo mg_ en la caché compartida del núcleo).
import { golpe, ruidoFiltrado } from '../../nucleo/audio.js';

const PI2 = Math.PI * 2;
const ruido = () => Math.random() * 2 - 1;

export function prepararSonidos(audio) {
  // toque del putter: clic seco de bola de surlyn contra cara metálica
  audio.buffer('mg_putt', 0.22, golpe({ frecs: [[2150, 0.55], [3400, 0.32], [980, 0.35], [5200, 0.12]], caida: 46, ruido: 0.55, caidaRuido: 320 }));
  audio.buffer('mg_banda_madera', 0.28, golpe({ frecs: [[410, 0.9], [960, 0.5], [1900, 0.18]], caida: 34, ruido: 0.35, caidaRuido: 190 }));
  audio.buffer('mg_banda_piedra', 0.2, golpe({ frecs: [[1250, 0.6], [2700, 0.3], [600, 0.3]], caida: 60, ruido: 0.5, caidaRuido: 260 }));
  audio.buffer('mg_banda_plastico', 0.22, golpe({ frecs: [[820, 0.7], [1660, 0.4], [3100, 0.2]], caida: 42, ruido: 0.25, caidaRuido: 240 }));
  audio.buffer('mg_metal', 0.5, golpe({ frecs: [[1830, 0.5], [2950, 0.4], [4410, 0.25], [880, 0.2]], caida: 9, ruido: 0.2, caidaRuido: 300 }));
  audio.buffer('mg_suelo', 0.18, golpe({ frecs: [[210, 1], [470, 0.35]], caida: 40, ruido: 0.25, caidaRuido: 150 }));
  // rodar sobre césped artificial: ruido grave con un leve batido de las fibras (bucle de 1 s)
  audio.buffer('mg_rodar', 1.0, ruidoFiltrado({ corte: 0.07, volumen: 0.55, mod: t => 0.8 + 0.2 * Math.sin(PI2 * 9 * t) }));
  // roce de la cabeza del putter sobre el césped: siseo más agudo y granulado que el de la bola (bucle de 1 s)
  audio.buffer('mg_roce', 1.0, ruidoFiltrado({ corte: 0.32, volumen: 0.3, mod: t => 0.65 + 0.35 * Math.abs(Math.sin(PI2 * 23 * t)) * (0.8 + 0.2 * Math.sin(PI2 * 3 * t)) }));
  // caída en la copa: traqueteo de plástico y golpe hueco
  audio.buffer('mg_hoyo', 0.75, t => {
    const golpes = [[0, 1, 2250], [0.06, 0.65, 2600], [0.1, 0.5, 2050], [0.13, 0.32, 2480], [0.15, 0.2, 2300], [0.165, 0.12, 2400]];
    let s = 0;
    for (const [t0, a, f] of golpes) if (t >= t0) {
      const x = t - t0;
      s += a * (Math.sin(PI2 * f * x) * 0.55 + Math.sin(PI2 * f * 1.57 * x) * 0.3) * Math.exp(-x * 85);
      s += a * 0.7 * Math.sin(PI2 * (150 + 40 * Math.exp(-x * 30)) * x) * Math.exp(-x * 22);
    }
    return Math.tanh(s * 1.2);
  });
  // chapuzón
  let y = 0;
  audio.buffer('mg_agua', 0.9, t => {
    y += 0.18 * (ruido() - y);
    const env = Math.min(1, t / 0.008) * Math.exp(-t * 7);
    const plop = Math.sin(PI2 * (520 - 360 * Math.min(1, t * 6)) * t) * Math.exp(-t * 14) * 0.6;
    return Math.tanh((y * 3 * env) + plop);
  });
  audio.buffer('mg_arena', 0.25, (() => { let z = 0; return t => { z += 0.12 * (ruido() - z); return z * 4 * Math.exp(-t * 18) * Math.min(1, t / 0.005); }; })());
  // fanfarria breve (do-mi-sol-do)
  audio.buffer('mg_exito', 1.4, t => {
    const notas = [[0, 523.25], [0.09, 659.25], [0.18, 783.99], [0.3, 1046.5]];
    let s = 0;
    for (const [t0, f] of notas) if (t >= t0) { const x = t - t0; s += (Math.sin(PI2 * f * x) + 0.3 * Math.sin(PI2 * 2 * f * x) + 0.12 * Math.sin(PI2 * 3 * f * x)) * Math.exp(-x * 3.2) * Math.min(1, x / 0.004); }
    return Math.tanh(s * 0.45);
  });
  audio.buffer('mg_fallo', 0.5, t => Math.sin(PI2 * (330 - 140 * t) * t) * Math.exp(-t * 5) * 0.5);
  // teletransporte / aparición: soplo con barrido
  let w = 0;
  audio.buffer('mg_tele', 0.45, t => { const f = 0.02 + 0.25 * Math.sin(Math.PI * t / 0.45); w += f * (ruido() - w); return w * 3 * Math.sin(Math.PI * t / 0.45); });
  let v = 0;
  audio.buffer('mg_aparece', 1.2, t => {
    const f = 0.01 + 0.12 * (t / 1.2); v += f * (ruido() - v);
    const env = Math.sin(Math.PI * Math.min(1, t / 1.0)) ** 2;
    const brillo = t > 0.85 ? Math.sin(PI2 * 1318 * t) * Math.exp(-(t - 0.85) * 9) * 0.35 : 0;
    return v * 2.5 * env + brillo;
  });
}

export function sonidoBanda(tema) { return tema.sonidoBanda === 'piedra' ? 'mg_banda_piedra' : tema.sonidoBanda === 'plastico' ? 'mg_banda_plastico' : 'mg_banda_madera'; }
