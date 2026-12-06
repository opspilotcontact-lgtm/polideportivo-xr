// Marcador pequeño (en la muñeca o en la esquina en el PC) y tarjeta de puntuación.
export const NOMBRES_RESULTADO = (golpes, par) => {
  if (golpes === 1) return '¡Hoyo en uno!';
  const d = golpes - par;
  return d <= -3 ? 'Albatros' : d === -2 ? 'Eagle' : d === -1 ? 'Birdie' : d === 0 ? 'Par' : d === 1 ? 'Bogey' : d === 2 ? 'Doble bogey' : `+${d}`;
};
const colorRes = (g, par) => g == null ? '#9aa3b5' : g < par ? '#4cd964' : g === par ? '#eef1f6' : g === par + 1 ? '#ffb020' : '#ff6b5b';

export function pintarMarcador(p, e) {
  p.vaciar();
  const w = p.w, h = p.h;
  p.texto(28, 18, `HOYO ${e.hoyo}/${e.total}`, { tam: 40, peso: 800, color: '#ffb020' });
  p.texto(w - 28, 18, `PAR ${e.par}`, { tam: 40, peso: 700, alinear: 'right' });
  p.texto(28, 78, `${e.golpes}`, { tam: 120, peso: 800 });
  p.texto(28 + (e.golpes >= 10 ? 150 : 82), 118, e.golpes === 1 ? 'golpe' : 'golpes', { tam: 38, peso: 500, color: '#9aa3b5' });
  const dif = e.totalGolpes - e.totalPar;
  p.texto(w - 28, 96, `Total ${e.totalGolpes}`, { tam: 38, peso: 600, alinear: 'right' });
  p.texto(w - 28, 146, dif === 0 ? 'E' : dif > 0 ? `+${dif}` : `${dif}`, { tam: 46, peso: 800, alinear: 'right', color: dif < 0 ? '#4cd964' : dif === 0 ? '#eef1f6' : '#ff6b5b' });
  if (e.aviso) p.texto(28, h - 58, e.aviso, { tam: 32, peso: 600, color: '#9fd3ff' });
  p.pintar();
}

/** e: { titulo, sub, pares[], golpes[], actual, botones: [{texto, fn, activo}] } */
export function pintarTarjeta(p, e) {
  p.vaciar();
  p.titulo(e.titulo, { tam: 54 });
  if (e.sub) p.parrafo(e.sub, { tam: 26 });
  p.espacio(8);
  const n = e.pares.length, x0 = 36, wEt = 140, wTot = 120;
  const wc = (p.w - x0 * 2 - wEt - wTot) / n, y = p.y, fila = 62;
  const filas = [['Hoyo', i => String(i + 1), 'Σ'], ['Par', i => String(e.pares[i]), String(e.pares.reduce((a, b) => a + b, 0))],
    ['Golpes', i => e.golpes[i] == null ? '·' : String(e.golpes[i]), String(e.golpes.reduce((a, b) => a + (b || 0), 0))]];
  filas.forEach(([et, fn, tot], f) => {
    const yy = y + f * fila;
    p.caja(x0, yy, p.w - x0 * 2, fila - 6, f === 0 ? 'rgba(255,176,32,0.16)' : 'rgba(255,255,255,0.05)', 8);
    p.texto(x0 + 14, yy + 12, et, { tam: 28, peso: 700, color: f === 0 ? '#ffb020' : '#eef1f6' });
    for (let i = 0; i < n; i++) {
      const cx = x0 + wEt + wc * i + wc / 2;
      if (i === e.actual) p.caja(cx - wc / 2 + 3, yy + 3, wc - 6, fila - 12, 'rgba(255,255,255,0.12)', 6);
      p.texto(cx, yy + 12, fn(i), { tam: 30, peso: f === 2 ? 800 : 600, alinear: 'center', color: f === 2 ? colorRes(e.golpes[i], e.pares[i]) : '#eef1f6' });
    }
    p.texto(p.w - x0 - wTot / 2, yy + 12, tot, { tam: 30, peso: 800, alinear: 'center' });
  });
  p.y = y + fila * 3 + 14;
  if (e.linea) p.parrafo(e.linea, { tam: 28, color: '#eef1f6' });
  if (e.botones?.length) { p.y = Math.max(p.y + 6, p.h - 120); p.botones(e.botones, { alto: 84, tam: 30 }); }
  p.pintar();
}
