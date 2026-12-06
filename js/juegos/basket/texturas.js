// Texturas procedurales del baloncesto: balón (gajos + granulado), asfalto, pista pintada, verja,
// fachadas, tablero y camisetas. Todo a mano con lienzos: nada descargado.
import * as THREE from 'three';
import { dibujarLineas, FIBA } from './campo.js';

// ---------- ruido 3D de valor (para el granulado del balón, sin costuras en la esfera) ----------
function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
function ruido3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v), w);
}

export const ESTILOS_BALON = {
  clasico: { base: [196, 86, 28], costura: [26, 20, 16], rug: 0.68, mugre: 0.15 },
  calle: { base: [166, 84, 44], costura: [58, 50, 44], rug: 0.8, mugre: 0.5 },
  tricolor: { base: [196, 40, 40], b2: [28, 64, 150], b3: [235, 232, 225], costura: [22, 22, 26], rug: 0.6, mugre: 0.1 },
  noche: { base: [28, 28, 30], costura: [255, 120, 20], rug: 0.55, mugre: 0.05, brilloCostura: true },
};

/**
 * Balón de 8 gajos: dos círculos máximos (planos x=0 e y=0) y dos círculos menores |z| = c,
 * en mapeo equirectangular igual que SphereGeometry. Devuelve { map, normalMap, roughnessMap, emissiveMap? }.
 */
export function texturasBalon(entorno, estilo = 'clasico', W = 1024) {
  const E = ESTILOS_BALON[estilo] || ESTILOS_BALON.clasico;
  const H = W / 2;
  const col = new Uint8ClampedArray(W * H * 4), rug = new Uint8ClampedArray(W * H * 4);
  const alt = new Float32Array(W * H);
  const emis = E.brilloCostura ? new Uint8ClampedArray(W * H * 4) : null;
  const C = 0.62, ANCHO = 0.022;
  for (let j = 0; j < H; j++) {
    const theta = (j + 0.5) / H * Math.PI, st = Math.sin(theta), y = Math.cos(theta);
    for (let i = 0; i < W; i++) {
      const phi = (i + 0.5) / W * 2 * Math.PI;
      const x = -Math.cos(phi) * st, z = Math.sin(phi) * st;
      const d = Math.min(Math.abs(x), Math.abs(y), Math.abs(Math.abs(z) - C));
      const surco = 1 - smooth(ANCHO * 0.5, ANCHO * 1.5, d);      // 1 en el surco
      const negro = 1 - smooth(ANCHO * 0.75, ANCHO * 1.05, d);
      // granulado: «pepitas» de ~1,5 mm (radio 120 mm → frecuencia ~90)
      const g = ruido3(x * 95 + 11, y * 95 + 7, z * 95 + 3);
      const pep = smooth(0.42, 0.75, g);
      const grande = ruido3(x * 4 + 1, y * 4 + 2, z * 4 + 5);
      const mugre = E.mugre * smooth(0.45, 0.9, ruido3(x * 7 + 9, y * 7 + 9, z * 7 + 9));
      let base = E.base;
      if (E.b2) {   // tricolor: gajos alternos
        const cap = Math.abs(z) > C;
        base = cap ? E.b3 : (x * y > 0 ? E.base : E.b2);
      }
      const k = (j * W + i) * 4;
      const luz = 0.9 + 0.12 * grande + 0.07 * pep - mugre * 0.35;
      for (let c = 0; c < 3; c++) col[k + c] = (base[c] * luz) * (1 - negro) + E.costura[c] * negro;
      col[k + 3] = 255;
      const r = (E.rug + 0.1 * pep - 0.08 * (1 - pep) + mugre * 0.2 + negro * 0.1) * 255;
      rug[k] = rug[k + 1] = rug[k + 2] = r; rug[k + 3] = 255;
      alt[j * W + i] = 0.55 + 0.18 * pep - 0.65 * surco;
      if (emis) { emis[k] = E.costura[0] * negro; emis[k + 1] = E.costura[1] * negro; emis[k + 2] = E.costura[2] * negro; emis[k + 3] = 255; }
    }
  }
  const aTex = (data, color) => entorno.texturaLienzo(W, H, ctx => { const im = ctx.createImageData(W, H); im.data.set(data); ctx.putImageData(im, 0, 0); }, { color });
  const out = { map: aTex(col, true), roughnessMap: aTex(rug, false), normalMap: entorno.normalDesdeAltura(alt, W, H, 3.2) };
  if (emis) out.emissiveMap = aTex(emis, true);
  return out;
}

function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

// ---------- asfalto (mosaico) ----------
export function texturasAsfalto(entorno, { semilla = 3, tam = 512, claro = 1 } = {}) {
  const n = entorno.ruido2D(semilla, 16);
  const alt = new Float32Array(tam * tam);
  const map = entorno.texturaLienzo(tam, tam, (ctx, w, h) => {
    const im = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w * 16, v = y / h * 16;
      const grande = n(u * 0.25, v * 0.25, 3);
      const grano = hash3(x, y, semilla);
      const piedra = grano > 0.93 ? 0.35 : grano < 0.05 ? -0.25 : 0;
      const val = (0.27 + 0.08 * grande + 0.05 * (grano - 0.5) + piedra * 0.25) * claro;
      const k = (y * w + x) * 4;
      im.data[k] = val * 255; im.data[k + 1] = val * 252; im.data[k + 2] = val * 248; im.data[k + 3] = 255;
      alt[y * w + x] = 0.5 + 0.35 * (grano - 0.5) + piedra * 0.5;
    }
    ctx.putImageData(im, 0, 0);
    // grietas finas
    ctx.strokeStyle = 'rgba(15,15,15,0.55)'; ctx.lineWidth = 1.2;
    let s = semilla * 97;
    const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let g = 0; g < 5; g++) {
      let px = r() * w, py = r() * h, a = r() * 6.28; ctx.beginPath(); ctx.moveTo(px, py);
      for (let p = 0; p < 40; p++) { a += (r() - 0.5) * 0.9; px += Math.cos(a) * 5; py += Math.sin(a) * 5; ctx.lineTo(px, py); }
      ctx.stroke();
    }
  }, { repetir: [1, 1] });
  const normalMap = entorno.normalDesdeAltura(alt, tam, tam, 4, { repetir: [1, 1] });
  return { map, normalMap };
}

/**
 * Pista exterior pintada (RV): superficie acrílica gastada sobre asfalto, zona de otro color y líneas.
 * Cubre x ∈ [-ancho/2, ancho/2], z ∈ [z0, z0+fondo] del marco local. Devuelve { map, roughnessMap }.
 */
export function texturaPista(entorno, { ancho, fondo, z0, ppm = 100 }) {
  const W = Math.round(ancho * ppm), H = Math.round(fondo * ppm);
  const n = entorno.ruido2D(21);
  const x0 = -ancho / 2;
  const X = x => (x - x0) * ppm, Z = z => (z - z0) * ppm;
  const F = FIBA, cz = 0.375;
  const map = entorno.texturaLienzo(W, H, (ctx) => {
    // asfalto de base
    ctx.fillStyle = '#4a4846'; ctx.fillRect(0, 0, W, H);
    // pista: verde gastado, exterior terracota
    ctx.fillStyle = '#8a4a36'; ctx.fillRect(X(-F.banda - 1), Z(cz + F.fondo - 1), (2 * F.banda + 2) * ppm, (F.medio - F.fondo + 1.5) * ppm);
    ctx.fillStyle = '#3d6656'; ctx.fillRect(X(-F.banda), Z(cz + F.fondo), 2 * F.banda * ppm, (F.medio - F.fondo) * ppm);
    // zona y círculo de libres en terracota
    ctx.fillStyle = '#9a4d36';
    ctx.fillRect(X(-F.zona), Z(cz + F.fondo), 2 * F.zona * ppm, (F.libres - F.fondo) * ppm);
    ctx.beginPath(); ctx.arc(X(0), Z(cz + F.libres), F.circulo * ppm, 0, Math.PI); ctx.fill();
    dibujarLineas(ctx, { x0, z0, ppm, s: 1, medioCampo: true, color: 'rgba(238,236,228,0.92)' });
    // desgaste: el acrílico se levanta y asoma el asfalto (más bajo el aro y en la línea de libres)
    const im = ctx.getImageData(0, 0, W, H), d = im.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const lx = x / ppm + x0, lz = y / ppm + z0;
      const dAro = Math.hypot(lx, lz - cz), dLib = Math.hypot(lx, lz - cz - F.libres);
      const uso = Math.exp(-dAro * dAro / 6) * 0.5 + Math.exp(-dLib * dLib / 1.5) * 0.35;
      const r = n(lx * 1.3, lz * 1.3, 4), fino = hash3(x, y, 5);
      const gasto = 0.7 * smooth(0.7 - uso * 0.4, 0.86 - uso * 0.3, r + (fino - 0.5) * 0.06);
      const k = (y * W + x) * 4;
      const as = 0.26 + 0.08 * fino;
      const mancha = 0.88 + 0.12 * n(lx * 0.35 + 9, lz * 0.35, 3);
      for (let c = 0; c < 3; c++) d[k + c] = (d[k + c] * mancha) * (1 - gasto) + as * 255 * gasto;
    }
    ctx.putImageData(im, 0, 0);
  }, { aniso: 16 });
  const rough = entorno.texturaLienzo(256, 256, (ctx, w, h) => {
    const im = ctx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { const v = 200 + 40 * hash3(i, 3, 9); im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
    ctx.putImageData(im, 0, 0);
  }, { color: false, repetir: [8, 8] });
  return { map, roughnessMap: rough };
}

/** Líneas pintadas sobre el suelo real (RM), con recorte por paredes. Lienzo con transparencia. */
export function texturaLineasRM(entorno, { ancho, fondo, z0, s, recorte, semiplanos, ppm = 110 }) {
  const W = Math.min(2048, Math.round(ancho * ppm)), H = Math.min(2048, Math.round(fondo * ppm));
  const ppmX = W / ancho;
  return entorno.texturaLienzo(W, H, (ctx) => {
    ctx.clearRect(0, 0, W, H);
    dibujarLineas(ctx, { x0: -ancho / 2, z0, ppm: ppmX, s, recorte, semiplanos, color: 'rgba(250,248,240,0.92)', grosor: 0.05 });
  }, { aniso: 16 });
}

/** Malla de simple torsión (verja metálica) en alfa. */
export function texturaVerja(entorno) {
  return entorno.texturaLienzo(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#c9ccd0'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, h / 2); ctx.lineTo(w / 2, 0); ctx.lineTo(w, h / 2); ctx.lineTo(w / 2, h); ctx.closePath();
    ctx.moveTo(-w / 2, 0); ctx.lineTo(0, h / 2); ctx.moveTo(w, h / 2); ctx.lineTo(w * 1.5, 0);
    ctx.stroke();
  }, { repetir: [1, 1] });
}

/** Fachada de bloque de pisos al atardecer: ventanas, algunas encendidas. { map, emissiveMap }. */
export function texturasFachada(entorno) {
  const W = 512, H = 512, cols = 4, filas = 4;
  let s = 12345; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const enc = [];
  const dibujar = (emisivo) => (ctx) => {
    ctx.fillStyle = emisivo ? '#000' : '#ffffff'; ctx.fillRect(0, 0, W, H);
    if (!emisivo) for (let y = 0; y < H; y += 4) { ctx.fillStyle = `rgba(0,0,0,${0.03 + 0.03 * Math.sin(y)})`; ctx.fillRect(0, y, W, 2); }
    for (let f = 0; f < filas; f++) for (let c = 0; c < cols; c++) {
      const k = f * cols + c;
      if (enc[k] === undefined) enc[k] = r() < 0.32 ? 0.5 + r() * 0.5 : 0;
      const x = c * W / cols + 22, y = f * H / filas + 28, w = W / cols - 44, h = H / filas - 52;
      if (emisivo) { if (enc[k]) { ctx.fillStyle = `rgba(255,${170 + 50 * enc[k]},${90 + 40 * enc[k]},${enc[k]})`; ctx.fillRect(x, y, w, h); } continue; }
      ctx.fillStyle = '#2a2d33'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(120,140,170,0.25)'; ctx.fillRect(x, y, w, h * 0.45);
      ctx.fillStyle = '#d8ccba'; ctx.fillRect(x - 6, y + h, w + 12, 8);           // alféizar
      ctx.fillStyle = '#6b5a48'; ctx.fillRect(x, y - 10, w, 10);                  // persiana
      if (r() < 0.4) { ctx.fillStyle = '#5c5048'; ctx.fillRect(x, y, w, h * (0.3 + r() * 0.6)); }
      ctx.strokeStyle = '#3a3a3a'; ctx.lineWidth = 3; ctx.strokeRect(x + w / 2, y, 0.1, h);
    }
  };
  const map = entorno.texturaLienzo(W, H, dibujar(false), { repetir: [1, 1] });
  const emissiveMap = entorno.texturaLienzo(W, H, dibujar(true), { repetir: [1, 1] });
  return { map, emissiveMap };
}

/** Pintura del tablero: recuadro exterior y rectángulo del tirador en blanco (con alfa). */
export function texturaTablero(entorno, color = '#f4f4f0') {
  const ppm = 400, W = Math.round(1.8 * ppm), H = Math.round(1.05 * ppm);
  return entorno.texturaLienzo(1024, 512, (ctx, w, h) => {
    const sx = w / W, sy = h / H;
    ctx.scale(sx, sy);
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = color; const g = 0.05 * ppm;
    ctx.lineWidth = g; ctx.strokeRect(g / 2, g / 2, W - g, H - g);
    // rectángulo del tirador: 59 × 45 cm, base a la altura del aro (15 cm sobre el borde inferior)
    const rw = 0.59 * ppm, rh = 0.45 * ppm, bx = (W - rw) / 2, by = H - 0.15 * ppm - rh;
    ctx.strokeRect(bx + g / 2, by + g / 2, rw - g, rh - g);
  });
}

/** Camiseta (tirantes) con número a la espalda y al pecho. */
export function texturaNumero(entorno, numero, color, tinta) {
  return entorno.texturaLienzo(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.font = '900 180px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 12; ctx.strokeStyle = color; ctx.strokeText(String(numero), w / 2, h / 2 + 8);
    ctx.fillStyle = tinta; ctx.fillText(String(numero), w / 2, h / 2 + 8);
  });
}
