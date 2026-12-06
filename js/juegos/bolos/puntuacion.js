// Puntuación oficial de bolos (10 frames, strikes, spares y décimo frame) y tabla tipo bolera.

/** Recorre las tiradas y devuelve el estado de la partida. */
export function calcular(tiradas) {
  const frames = [];
  let i = 0;
  for (let f = 0; f < 10; f++) {
    const fr = { tiradas: [], total: null, marcas: [] };
    if (f < 9) {
      if (i < tiradas.length) {
        fr.tiradas.push(tiradas[i]);
        if (tiradas[i] === 10) {
          if (i + 2 < tiradas.length) fr.parcial = 10 + tiradas[i + 1] + tiradas[i + 2];
          i += 1;
        } else if (i + 1 < tiradas.length) {
          fr.tiradas.push(tiradas[i + 1]);
          if (tiradas[i] + tiradas[i + 1] === 10) { if (i + 2 < tiradas.length) fr.parcial = 10 + tiradas[i + 2]; }
          else fr.parcial = tiradas[i] + tiradas[i + 1];
          i += 2;
        } else i += 1;
      }
    } else {
      fr.tiradas = tiradas.slice(i, i + 3);
      const t = fr.tiradas;
      const extra = t.length >= 2 && (t[0] === 10 || t[0] + t[1] === 10);
      if ((t.length === 2 && !extra) || t.length === 3) fr.parcial = t.reduce((a, b) => a + b, 0);
      i = tiradas.length;
    }
    frames.push(fr);
  }
  // marcas y acumulados
  let acum = 0, roto = false;
  frames.forEach((fr, f) => {
    fr.marcas = marcas(fr.tiradas, f === 9);
    if (!roto && fr.parcial !== undefined) { acum += fr.parcial; fr.total = acum; } else roto = true;
  });
  // ¿en qué frame / bola estamos?
  let frame = 0, bola = 0, terminada = false;
  {
    let k = 0;
    for (frame = 0; frame < 9; frame++) {
      if (k >= tiradas.length) { bola = 0; break; }
      if (tiradas[k] === 10) { k += 1; continue; }
      if (k + 1 >= tiradas.length) { bola = 1; break; }
      k += 2;
    }
    if (frame === 9) {
      const t = tiradas.slice(k);
      bola = t.length;
      const extra = t.length >= 2 && (t[0] === 10 || t[0] + t[1] === 10);
      if ((t.length === 2 && !extra) || t.length >= 3) terminada = true;
    }
  }
  const puntos = frames.reduce((m, fr) => fr.total ?? m, 0);
  return { frames, frame, bola, terminada, puntos };
}

function marcas(t, decimo) {
  const m = [];
  if (!decimo) {
    if (t[0] === 10) return ['', 'X'];
    if (t.length) m.push(t[0] === 0 ? '-' : String(t[0]));
    if (t.length > 1) m.push(t[0] + t[1] === 10 ? '/' : t[1] === 0 ? '-' : String(t[1]));
    return m;
  }
  for (let k = 0; k < t.length; k++) {
    const v = t[k];
    // ¿esta bola se tira contra un rack nuevo?
    let rackNuevo = k === 0;
    if (k === 1) rackNuevo = t[0] === 10;
    if (k === 2) rackNuevo = (t[0] === 10 && t[1] === 10) || (t[0] !== 10 && t[0] + t[1] === 10);
    if (v === 10 && rackNuevo) m.push('X');
    else if (!rackNuevo && t[k - 1] + v === 10) m.push('/');
    else m.push(v === 0 ? '-' : String(v));
  }
  return m;
}

/** Tras registrar la última tirada: ¿la siguiente bola va contra 10 bolos nuevos? */
export function tocaRackNuevo(tiradas) {
  const e = calcular(tiradas);
  if (e.terminada) return true;
  if (e.frame < 9) return e.bola === 0;
  const k = tiradas.length - e.bola, t = tiradas.slice(k);
  if (t.length === 0) return true;
  if (t.length === 1) return t[0] === 10;
  if (t.length === 2) return (t[0] === 10 && t[1] === 10) || (t[0] !== 10 && t[0] + t[1] === 10);
  return true;
}

/** Pinta la tabla en un Panel del núcleo (lienzo 2D). enPie: Set de índices 0..9 que siguen en pie. */
export function pintarTabla(panel, tiradas, { record = 0, enPie = null, mensaje = '', cosmico = false } = {}) {
  const e = calcular(tiradas);
  const p = panel.vaciar();
  const W = panel.w, H = panel.h;
  const acento = cosmico ? '#7cf9ff' : '#ffb020';
  p.caja(0, 0, W, H, cosmico ? 'rgba(10,4,30,0.92)' : 'rgba(12,14,20,0.94)', 24);
  p.texto(32, 22, 'BOLOS', { tam: 40, peso: 800, color: acento });
  p.texto(190, 28, e.terminada ? 'Partida terminada' : `Frame ${e.frame + 1} · bola ${e.bola + 1}`, { tam: 32, peso: 600, color: '#cfd5e2' });
  p.texto(W - 32, 22, `Récord ${record}`, { tam: 34, peso: 700, color: '#cfd5e2', alinear: 'right' });
  const x0 = 32, y0 = 90, ancho = W - 64 - 230, alto = H - y0 - 70;
  const wf = ancho / 10.5;
  for (let f = 0; f < 10; f++) {
    const w = f === 9 ? wf * 1.5 : wf, x = x0 + f * wf;
    const actual = !e.terminada && f === e.frame;
    p.caja(x + 3, y0, w - 6, alto, actual ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)', 10);
    p.texto(x + w / 2, y0 + 6, String(f + 1), { tam: 22, peso: 600, color: '#8b93a6', alinear: 'center' });
    const fr = e.frames[f], nCas = f === 9 ? 3 : 2, cw = 46;
    for (let k = 0; k < nCas; k++) {
      const cx = x + w - 8 - (nCas - k) * cw;
      p.caja(cx, y0 + 36, cw - 4, 46, 'rgba(0,0,0,0.35)', 6);
      const mk = f === 9 ? fr.marcas[k] : (fr.marcas.length === 2 && fr.marcas[0] === '' ? (k === 1 ? 'X' : '') : fr.marcas[k]);
      if (mk) p.texto(cx + (cw - 4) / 2, y0 + 41, mk, { tam: 34, peso: 800, color: mk === 'X' || mk === '/' ? acento : '#eef1f6', alinear: 'center' });
    }
    if (fr.total !== null) p.texto(x + w / 2, y0 + alto - 58, String(fr.total), { tam: 44, peso: 800, color: '#ffffff', alinear: 'center' });
  }
  // diagrama de bolos en pie
  const dx = W - 32 - 200, dy = y0 + 10;
  p.caja(dx, y0, 200, alto, 'rgba(255,255,255,0.06)', 10);
  const filas = [[6, 7, 8, 9], [3, 4, 5], [1, 2], [0]];
  filas.forEach((fila, r) => fila.forEach((idx, j) => {
    const cx = dx + 100 + (j - (fila.length - 1) / 2) * 44, cy = dy + 26 + r * 40;
    const pie = !enPie || enPie.has(idx);
    p.caja(cx - 15, cy - 15, 30, 30, pie ? '#f3f3f3' : 'rgba(255,255,255,0.12)', 15);
  }));
  p.texto(dx + 100, y0 + alto - 40, `Total ${e.puntos}`, { tam: 30, peso: 800, color: acento, alinear: 'center' });
  if (mensaje) p.texto(W / 2, H - 56, mensaje, { tam: 38, peso: 800, color: acento, alinear: 'center' });
  p.pintar();
  return e;
}
