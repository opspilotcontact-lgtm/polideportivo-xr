// Piel del rival: texturas pintadas en lienzo (cara, torso y resto del cuerpo), materiales físicos
// (brillo de sudor con clearcoat, borde rojizo con sheen como sustituto barato de la dispersión subsuperficial)
// y el pintor de daños: enrojecimiento → moratón morado → amarillento con el tiempo, cortes, regueros de
// sangre, manchas y marcas en el cuerpo.
import * as THREE from 'three';
import { lienzo, suave, clamp } from './util.js';

const S = 1024;          // lado del lienzo de la cara
const ST = 512;          // lado del lienzo del torso

/** Píxel del lienzo de la cara para coordenadas frontales (fx, fy) (fz se deduce si falta). */
export function pxCara(fx, fy, fz = null) {
  if (fz === null) fz = Math.sqrt(Math.max(0, 1 - fx * fx - fy * fy));
  const a = Math.atan2(fx, fz), th = Math.acos(clamp(fy, -1, 1));
  return [(0.5 + a / (2 * Math.PI)) * S, th / Math.PI * S];
}
/** Escala local (px por unidad de fx / fy) cerca de un punto, para dibujar elipses. */
function escala(fx, fy) {
  const [x0, y0] = pxCara(fx, fy), [x1] = pxCara(fx + 0.01, fy), [, y1] = pxCara(fx, fy - 0.01);
  return [Math.abs(x1 - x0) / 0.01, Math.abs(y1 - y0) / 0.01];
}

function hexRGB(hex) { const c = new THREE.Color(hex); return [c.r * 255, c.g * 255, c.b * 255]; }
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mezcla = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ruido de valor rápido para las texturas
function ruido(sem = 1) {
  const h = (x, y) => { let n = (x * 374761393 + y * 668265263 + sem * 1442695) | 0; n = (n ^ (n >>> 13)) * 1274126177; return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
  const b = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    const a = h(xi, yi), bb = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1); return a + (bb - a) * su + (c - a) * sv + (a - bb - c + d) * su * sv; };
  return (x, y, o = 4) => { let s = 0, amp = 0.5, f = 1, n = 0; for (let i = 0; i < o; i++) { s += amp * b(x * f, y * f); n += amp; amp *= 0.5; f *= 2; } return s / n; };
}

/** Lienzo de piel base con moteado (tamaño n), color hex. */
function pielMoteada(n, hex, sem) {
  const c = lienzo(n, n), x = c.getContext('2d'), img = x.createImageData(n, n), r = ruido(sem), base = hexRGB(hex);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = r(i / 22, j / 22, 4), b = r(i / 5 + 50, j / 5, 2), k = (j * n + i) * 4;
    const f = 0.9 + 0.14 * a + 0.05 * (b - 0.5), rojo = 1 + 0.06 * (r(i / 40 + 9, j / 40, 2) - 0.5);
    img.data[k] = clamp(base[0] * f * rojo, 0, 255); img.data[k + 1] = clamp(base[1] * f, 0, 255); img.data[k + 2] = clamp(base[2] * f * (2 - rojo), 0, 255); img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return c;
}

/** Mapa normal de poros (repetible). */
function texturaPoros() {
  const n = 256, r = ruido(7), alt = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const p = r(i / 3.1, j / 3.1, 2), q = r(i / 18, j / 18, 3);
    alt[j * n + i] = 0.65 * q + 0.35 * (p < 0.3 ? p * 0.4 : p);
  }
  const c = lienzo(n, n), x = c.getContext('2d'), img = x.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const l = alt[j * n + (i + n - 1) % n], rr = alt[j * n + (i + 1) % n], u = alt[((j + n - 1) % n) * n + i], d = alt[((j + 1) % n) * n + i];
    let nx = (l - rr) * 3, ny = (d - u) * 3; const nz = 1, m = Math.hypot(nx, ny, nz);
    const k = (j * n + i) * 4; img.data[k] = (nx / m * 0.5 + 0.5) * 255; img.data[k + 1] = (ny / m * 0.5 + 0.5) * 255; img.data[k + 2] = (nz / m * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

/** Elipse difuminada en coordenadas frontales. */
function elipse(x, fx, fy, rfx, rfy, color, alfa, desenfoque = 0.6, op = 'source-over') {
  const [cx, cy] = pxCara(fx, fy), [kx, ky] = escala(fx, fy);
  const rx = Math.max(1, rfx * kx), ry = Math.max(1, rfy * ky);
  x.save(); x.globalCompositeOperation = op;
  x.translate(cx, cy); x.scale(1, ry / rx);
  const g = x.createRadialGradient(0, 0, rx * (1 - desenfoque), 0, 0, rx);
  g.addColorStop(0, rgba(color, alfa)); g.addColorStop(1, rgba(color, 0));
  x.fillStyle = g; x.beginPath(); x.arc(0, 0, rx, 0, Math.PI * 2); x.fill();
  x.restore();
}

/** Pinta la base de la cara (sin daños) en un lienzo de S×S. */
function pintarCaraBase(op) {
  const c = lienzo(S, S), x = c.getContext('2d');
  const piel = hexRGB(op.piel), pelo = hexRGB(op.colorPelo);
  x.imageSmoothingEnabled = true;
  x.drawImage(pielMoteada(512, op.piel, 3), 0, 0, S, S);
  const rojo = mezcla(piel, [190, 60, 60], 0.6), oscuro = mezcla(piel, [60, 35, 40], 0.5);
  // rubor y zonas vascularizadas
  for (const s of [1, -1]) {
    elipse(x, s * 0.5, -0.2, 0.2, 0.16, rojo, 0.16, 1);
    elipse(x, s * 0.42, -0.1, 0.13, 0.05, oscuro, 0.22, 1);       // ojera
    elipse(x, s * 0.42, 0.07, 0.15, 0.05, oscuro, 0.12, 1);       // párpado superior
    elipse(x, s * 0.97, -0.02, 0.12, 0.25, rojo, 0.12, 1);        // junto a la oreja
  }
  elipse(x, 0, -0.22, 0.09, 0.07, rojo, 0.16, 1);
  elipse(x, 0, -0.05, 0.05, 0.12, mezcla(piel, [255, 230, 210], 0.4), 0.10, 1);   // brillo dorso nasal
  // labios
  const labio = mezcla(piel, [140, 50, 55], 0.42);
  x.save(); x.filter = 'blur(2px)';
  elipse(x, 0, -0.43, 0.29, 0.042, labio, 0.85, 0.35);
  elipse(x, 0, -0.52, 0.27, 0.055, labio, 0.85, 0.4);
  x.restore();
  elipse(x, 0, -0.51, 0.16, 0.02, mezcla(labio, [255, 200, 200], 0.2), 0.35, 1);
  // comisura y fosas nasales
  { const [x0, y0] = pxCara(-0.29, -0.47), [x1] = pxCara(0.29, -0.47), [xm, ym] = pxCara(0, -0.472);
    x.save(); x.filter = 'blur(1px)'; x.strokeStyle = 'rgba(55,18,20,0.75)'; x.lineWidth = 3;
    x.beginPath(); x.moveTo(x0, y0 - 1); x.quadraticCurveTo(xm, ym + 3, x1, y0 - 1); x.stroke(); x.restore(); }
  for (const s of [1, -1]) elipse(x, s * 0.066, -0.305, 0.032, 0.016, [40, 15, 15], 0.85, 0.4);
  // barba
  if (op.barba !== 'no') {
    const n = op.barba === 'barba' ? 26000 : 14000, alfa = op.barba === 'barba' ? 0.55 : 0.22;
    for (let k = 0; k < n; k++) {
      const fx = (Math.random() * 2 - 1) * 0.95, fy = -0.3 - Math.random() * 0.7;
      const enBoca = Math.abs(fx) < 0.31 && fy < -0.36 && fy > -0.6;
      const mejilla = fy > -0.38 && Math.abs(fx) > 0.32;
      if (enBoca || (fy > -0.34 && Math.abs(fx) > 0.25) || (mejilla && Math.random() < 0.7)) continue;
      if (fx * fx + fy * fy > 1) continue;
      const [px, py] = pxCara(fx, fy);
      x.fillStyle = rgba(pelo, alfa * Math.random()); x.fillRect(px, py, 1.4, 1.4 + (op.barba === 'barba' ? 1.5 : 0));
    }
  }
  // pelo rapado / sombra del nacimiento del pelo
  if (op.pelo !== 'calvo') {
    const n = op.pelo === 'rapado' ? 60000 : 30000, alfa = op.pelo === 'rapado' ? 0.55 : 0.6;
    for (let k = 0; k < n; k++) {
      const a = (Math.random() * 2 - 1) * Math.PI, th = Math.random() * Math.PI * 0.75;
      const nx = Math.sin(th) * Math.sin(a), ny = Math.cos(th), nz = Math.sin(th) * Math.cos(a);
      const cA = Math.cos(a); let h = cA > 0 ? 0.18 + 0.29 * cA : 0.18 - 0.68 * -cA;
      h -= 0.22 * Math.exp(-(((Math.abs(a) - 1.22) / 0.13) ** 2));
      if (ny < h + (Math.random() - 0.5) * 0.04) continue;
      const [px, py] = pxCara(nx, ny, nz);
      x.fillStyle = rgba(pelo, alfa * (0.3 + 0.7 * Math.random())); x.fillRect(px, py, 1.5, 1.5);
    }
  }
  // cejas: trazos cortos inclinados
  for (const s of [1, -1]) {
    for (let k = 0; k < 420; k++) {
      const t = Math.random(), fx = s * (0.17 + 0.47 * t), fy = 0.155 + 0.06 * Math.sin(Math.PI * (0.25 + 0.7 * t)) + (Math.random() - 0.5) * 0.045 * (1 - 0.6 * t);
      const [px, py] = pxCara(fx, fy);
      x.strokeStyle = rgba(mezcla(pelo, [0, 0, 0], 0.2), 0.35 + Math.random() * 0.4); x.lineWidth = 1.1;
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + s * (3 + Math.random() * 3), py - 1.5 - Math.random() * 2); x.stroke();
    }
  }
  return c;
}

/** Lienzo base del torso: piel moteada + pezones + ombligo + sombra de vello. u=0,5 es el frente. */
function pintarTorsoBase(op) {
  const c = lienzo(ST, ST), x = c.getContext('2d');
  x.drawImage(pielMoteada(256, op.piel, 11), 0, 0, ST, ST);
  const piel = hexRGB(op.piel), areola = mezcla(piel, [90, 45, 40], 0.45);
  for (const s of [1, -1]) {
    const u = 0.5 + s * 0.068, v = 1 - 0.735;
    const g = x.createRadialGradient(u * ST, v * ST, 1, u * ST, v * ST, 7);
    g.addColorStop(0, rgba(mezcla(areola, [60, 30, 30], 0.3), 0.95)); g.addColorStop(0.6, rgba(areola, 0.8)); g.addColorStop(1, rgba(areola, 0));
    x.fillStyle = g; x.beginPath(); x.arc(u * ST, v * ST, 7, 0, Math.PI * 2); x.fill();
  }
  { const u = 0.5, v = 1 - 0.28; const g = x.createRadialGradient(u * ST, v * ST, 0, u * ST, v * ST, 5);
    g.addColorStop(0, 'rgba(40,20,20,0.8)'); g.addColorStop(1, 'rgba(40,20,20,0)'); x.fillStyle = g; x.beginPath(); x.arc(u * ST, v * ST, 5, 0, Math.PI * 2); x.fill(); }
  return c;
}

export const TONOS = ['#e8c3aa', '#cf9f84', '#a8765a', '#7d543d', '#523628'];

/** Crea materiales y pintores. op: { piel, pelo, colorPelo, barba } */
export function crearPiel(op) {
  const poros = texturaPoros(); poros.repeat.set(7, 7);
  const lienzoCara = lienzo(S, S), lienzoTorso = lienzo(ST, ST);
  const texCara = new THREE.CanvasTexture(lienzoCara); texCara.colorSpace = THREE.SRGBColorSpace; texCara.anisotropy = 8;
  const texTorso = new THREE.CanvasTexture(lienzoTorso); texTorso.colorSpace = THREE.SRGBColorSpace;
  const lienzoCuello = lienzo(128, 128);
  const texCuello = new THREE.CanvasTexture(lienzoCuello); texCuello.colorSpace = THREE.SRGBColorSpace;
  const texCuerpo = new THREE.CanvasTexture(pielMoteada(256, op.piel, 21)); texCuerpo.colorSpace = THREE.SRGBColorSpace;
  texCuerpo.wrapS = texCuerpo.wrapT = THREE.RepeatWrapping;
  const comun = {
    roughness: 0.56, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color('#8a3a2c'),
    clearcoat: 0.05, clearcoatRoughness: 0.32, normalMap: poros, normalScale: new THREE.Vector2(0.28, 0.28), envMapIntensity: 0.8,
  };
  const matCara = new THREE.MeshPhysicalMaterial({ ...comun, map: texCara });
  const matTorso = new THREE.MeshPhysicalMaterial({ ...comun, map: texTorso });
  const matPiel = new THREE.MeshPhysicalMaterial({ ...comun, map: texCuerpo });
  const matCuello = new THREE.MeshPhysicalMaterial({ ...comun, map: texCuello });
  const piel = {
    matCara, matTorso, matPiel, matCuello, texCara, texTorso, texCuello, lienzoCara, lienzoTorso, lienzoCuello,
    baseCara: null, baseTorso: null, baseCuello: null, op: { ...op },
    rehacer(nuevo) {
      this.op = { ...nuevo };
      this.baseCara = pintarCaraBase(this.op);
      this.baseTorso = pintarTorsoBase(this.op);
      this.baseCuello = pielMoteada(128, this.op.piel, 33);
      lienzoCuello.getContext('2d').drawImage(this.baseCuello, 0, 0); texCuello.needsUpdate = true;
      const c = pielMoteada(256, this.op.piel, 21);
      texCuerpo.image = c; texCuerpo.needsUpdate = true;
    },
    /** Brillo de sudor 0..1 */
    sudor(s) {
      for (const m of [matCara, matTorso, matPiel, matCuello]) { m.clearcoat = 0.05 + 0.75 * s; m.clearcoatRoughness = 0.32 - 0.2 * s; m.roughness = 0.56 - 0.14 * s; }
    },
  };
  piel.rehacer(op);
  return piel;
}

/**
 * Pintor de daños de la cara. Mantiene moratones, cortes, regueros y manchas y repinta el lienzo
 * de la cara (base + daños) cuando hace falta (como mucho ~6 veces por segundo).
 */
export class DanosCara {
  constructor(piel) {
    this.piel = piel;
    this.moratones = [];   // {fx, fy, s, t0, r}
    this.cortes = [];      // {fx, fy, ang, largo, sev, t0, sangra, rastros:[{pts, largo, max}]}
    this.manchas = [];     // {fx, fy, ang, l, a}
    this.nariz = { sangra: 0, rastros: [] };
    this.marcas = [];      // torso: {u, v, s, t0}
    this.cuello = [];      // regueros del cuello: {u, largo, max, ancho}
    this.pecho = [];       // regueros del pecho: {pts:[[u,v]], largo, max, ancho}
    this.gotasPecho = [];  // salpicaduras en el pecho: {u, v, r, a}
    this.sucio = true; this.ultimo = -1; this.ultimoEnvejecer = 0;
    this.sangre = true;
    this.gore = 1;         // 0 sin sangre · 1 moderado · 1.8 intenso
  }
  reiniciar() { this.moratones = []; this.cortes = []; this.manchas = []; this.nariz = { sangra: 0, rastros: [] }; this.marcas = []; this.cuello = []; this.pecho = []; this.gotasPecho = []; this.sucio = true; }

  golpe(fx, fy, intensidad, t) {
    // fusiona con un moratón cercano
    for (const m of this.moratones) {
      if (Math.hypot(m.fx - fx, m.fy - fy) < 0.07) {
        const total = m.s + intensidad;
        m.t0 = (m.t0 * m.s + t * intensidad) / total;    // edad ponderada
        m.s = Math.min(2.2, total); m.r = Math.min(0.2, m.r + 0.01 * intensidad);
        m.fx = (m.fx * 3 + fx) / 4; m.fy = (m.fy * 3 + fy) / 4;
        this.sucio = true; return m;
      }
    }
    const m = { fx, fy, s: Math.min(1.5, intensidad), t0: t, r: 0.06 + 0.03 * Math.min(1, intensidad) };
    this.moratones.push(m);
    if (this.moratones.length > 40) this.moratones.shift();
    this.sucio = true;
    return m;
  }
  /** Abre (o agranda) un corte. Devuelve el corte. */
  corte(fx, fy, sev, t, ang = null) {
    let c = this.cortes.find(k => Math.hypot(k.fx - fx, k.fy - fy) < 0.08);
    // un corte que vuelve a recibir se abre más (y sangra más cuanto más gore)
    if (c) { c.sev = Math.min(2.2, c.sev + sev * 0.6); c.sangra = Math.min(2.5 * this.gore + 0.5, c.sangra + sev * this.gore); c.largo = Math.min(0.16, c.largo + 0.012 + 0.008 * sev); }
    else {
      c = { fx, fy, ang: ang ?? (Math.random() - 0.5) * 0.8, largo: 0.04 + 0.03 * sev, sev, t0: t, sangra: 0.6 + sev, rastros: [] };
      this.cortes.push(c);
    }
    if (this.sangre) this._rastro(c.rastros, fx, fy, 0.12 + 0.25 * c.sev);
    this.sucio = true;
    return c;
  }
  sangradoNasal(intensidad) {
    this.nariz.sangra = Math.min(1 + 1.4 * this.gore, this.nariz.sangra + intensidad * Math.max(0.5, this.gore));
    const max = this.gore > 1.2 ? 5 : 3;
    if (this.sangre && this.nariz.rastros.length < max) for (const s of [1, -1]) if (Math.random() < 0.7) this._rastro(this.nariz.rastros, s * (0.05 + Math.random() * 0.03), -0.31, 0.35 + 0.25 * Math.min(1, this.nariz.sangra / 2));
    this.sucio = true;
  }
  mancha(fx, fy, ang, l) {
    if (!this.sangre) return;
    this.manchas.push({ fx, fy, ang, l, a: 0.5 + Math.random() * 0.3 });
    if (this.manchas.length > 25) this.manchas.shift();
    this.sucio = true;
  }
  marcaCuerpo(u, v, s, t) {
    for (const m of this.marcas) if (Math.hypot(m.u - u, m.v - v) < 0.05) { m.s = Math.min(2, m.s + s); m.t0 = t; this.sucio = true; return; }
    this.marcas.push({ u, v, s: Math.min(1.5, s), t0: t });
    if (this.marcas.length > 30) this.marcas.shift();
    this.sucio = true;
  }
  _rastro(lista, fx, fy, max) {
    // reguero que baja por la cara con pequeñas desviaciones; si llega a la barbilla, sigue por el cuello y el pecho
    const pts = []; let x = fx, y = fy;
    for (let i = 0; i < 60; i++) { pts.push([x, y]); y -= 0.02; x += (Math.random() - 0.5) * 0.012 - x * 0.01; if (y < -0.97) break; }
    const hasta = Math.min(pts.length * 0.02, Math.min(1.2, max * (0.8 + 0.4 * this.gore)));
    lista.push({ pts, largo: 0, max: hasta, ancho: 2 + Math.random() * 2 * Math.min(1.5, this.gore), barbilla: pts[pts.length - 1][1] < -0.9 && hasta >= pts.length * 0.02 - 0.03 });
    if (lista.length > 6) lista.shift();
  }
  /** La sangre que llega a la barbilla sigue por el cuello y el pecho. lado: fx de la gota. */
  _chorreo(fx) {
    if (!this.sangre || this.gore <= 0) return;
    const s = fx >= 0 ? 1 : -1;
    if (this.cuello.length < 6) this.cuello.push({ u: s > 0 ? 0.01 + Math.random() * 0.08 : 0.91 + Math.random() * 0.08, largo: 0, max: 0.7 + Math.random() * 0.3, ancho: 1.5 + Math.random() * 1.8 });
    if (this.pecho.length < 10) {
      const pts = []; let u = 0.5 + s * (0.01 + Math.random() * 0.05), v = 0.99;
      for (let i = 0; i < 40; i++) { pts.push([u, v]); v -= 0.02; u += (Math.random() - 0.5) * 0.006 + (0.5 - u) * 0.01; }
      this.pecho.push({ pts, largo: 0, max: 0.25 + Math.random() * 0.35 * this.gore, ancho: 2.5 + Math.random() * 3, retraso: 0.9 });
    }
    this.sucio = true;
  }
  /** Salpicaduras de sangre en el pecho del rival (golpes sobre zonas cortadas). */
  salpicarPecho(n = 4) {
    if (!this.sangre || this.gore <= 0) return;
    for (let i = 0; i < n; i++) this.gotasPecho.push({ u: 0.5 + (Math.random() - 0.5) * 0.25, v: 0.62 + Math.random() * 0.35, r: 1 + Math.random() * 3.5, e: 0.8 + Math.random() * 0.6, a: 0.6 + Math.random() * 0.35 });
    while (this.gotasPecho.length > 120) this.gotasPecho.shift();
    this.sucio = true;
  }
  /** Avanza el sangrado (crece la longitud de los regueros). */
  actualizar(dt, t) {
    const avanza = (lista, ritmo) => {
      for (const r of lista) if (r.largo < r.max && ritmo > 0) {
        r.largo = Math.min(r.max, r.largo + dt * 0.05 * ritmo * (0.6 + 0.4 * this.gore)); this.sucio = true;
        if (r.barbilla && r.largo >= r.max - 1e-3 && !r.cayo) { r.cayo = true; this._chorreo(r.pts[0][0]); }
      }
    };
    for (const c of this.cortes) { avanza(c.rastros, c.sangra); c.sangra = Math.max(0, c.sangra - dt * 0.004); }
    avanza(this.nariz.rastros, this.nariz.sangra); this.nariz.sangra = Math.max(0, this.nariz.sangra - dt * 0.01);
    const flujo = 0.2 + Math.min(2, this.nariz.sangra + this.cortes.reduce((m, c) => m + c.sangra, 0) * 0.5);
    for (const r of this.cuello) if (r.largo < r.max) { r.largo = Math.min(r.max, r.largo + dt * 0.25 * flujo); this.sucio = true; }
    for (const r of this.pecho) { if (r.retraso > 0) { r.retraso -= dt * flujo; continue; } if (r.largo < r.max) { r.largo = Math.min(r.max, r.largo + dt * 0.04 * flujo); this.sucio = true; } }
    if (t - this.ultimoEnvejecer > 2) { this.ultimoEnvejecer = t; if (this.moratones.length || this.marcas.length) this.sucio = true; }
    if (this.sucio && t - this.ultimo > 0.16) { this.repintar(t); this.ultimo = t; this.sucio = false; }
  }
  /** Entre asaltos: el cutman limpia la sangre y contiene los cortes (vaselina). */
  limpiar() {
    for (const c of this.cortes) { c.rastros = []; c.sangra *= 0.35; }
    this.nariz.rastros = []; this.nariz.sangra *= 0.3; this.manchas = [];
    this.cuello = []; this.pecho = []; this.gotasPecho = this.gotasPecho.filter(() => Math.random() < 0.25);   // el pecho queda algo manchado
    this.sucio = true;
  }

  repintar(t) {
    const p = this.piel;
    if (!p.baseCara) return;
    const x = p.lienzoCara.getContext('2d');
    x.globalCompositeOperation = 'source-over';
    x.drawImage(p.baseCara, 0, 0);
    // moratones
    for (const m of this.moratones) {
      const a = Math.max(0, t - m.t0), s = Math.min(1.2, m.s);
      const rojo = s * Math.exp(-a / 30), morado = s * suave(3, 35, a) * (1 - 0.45 * suave(150, 320, a)), amarillo = s * suave(50, 200, a);
      if (amarillo > 0.01) elipse(x, m.fx, m.fy, m.r * 1.5, m.r * 1.3, [205, 190, 95], 0.55 * amarillo, 0.9, 'multiply');
      if (morado > 0.01) elipse(x, m.fx, m.fy, m.r, m.r * 0.85, [95, 50, 115], Math.min(1, morado * 1.1), 0.85, 'multiply');
      if (morado > 0.4) elipse(x, m.fx, m.fy, m.r * 0.55, m.r * 0.5, [60, 25, 70], 0.6 * Math.min(1, morado - 0.4), 0.9, 'multiply');
      if (rojo > 0.01) elipse(x, m.fx, m.fy, m.r * 1.1, m.r, [225, 60, 60], 0.8 * Math.min(1, rojo), 0.85, 'multiply');
      if (rojo > 0.3) elipse(x, m.fx, m.fy, m.r * 0.6, m.r * 0.55, [200, 40, 50], 0.35 * Math.min(1, rojo), 0.9, 'source-over');
    }
    // cortes
    for (const c of this.cortes) {
      const [cx, cy] = pxCara(c.fx, c.fy), [kx] = escala(c.fx, c.fy);
      const l = c.largo * kx;
      x.save(); x.translate(cx, cy); x.rotate(c.ang);
      // labios de la herida hinchados y enrojecidos, carne abierta y el hueco oscuro con brillo húmedo
      const ab = 1.2 + 2.2 * c.sev * (this.sangre ? Math.min(1.4, 0.7 + 0.4 * this.gore) : 0.6);
      x.globalCompositeOperation = 'multiply';
      x.fillStyle = 'rgba(205,85,85,0.65)'; x.beginPath(); x.ellipse(0, 0, l * 0.7, 5 + 4 * c.sev, 0, 0, Math.PI * 2); x.fill();
      x.globalCompositeOperation = 'source-over';
      if (this.sangre) { x.fillStyle = 'rgba(190,70,80,0.9)'; x.beginPath(); x.ellipse(0, 0, l * 0.53, ab + 1.5, 0, 0, Math.PI * 2); x.fill(); }
      x.fillStyle = this.sangre ? 'rgba(70,2,8,0.97)' : 'rgba(110,40,45,0.9)';
      x.beginPath(); x.ellipse(0, 0, l / 2, ab, 0, 0, Math.PI * 2); x.fill();
      if (this.sangre) { x.strokeStyle = 'rgba(255,170,170,0.35)'; x.lineWidth = 1; x.beginPath(); x.moveTo(-l * 0.35, -ab * 0.4); x.lineTo(l * 0.3, -ab * 0.5); x.stroke(); }
      x.restore();
    }
    // regueros de sangre
    if (this.sangre) {
      const dibujar = (r) => {
        const n = Math.max(2, Math.floor(r.largo / 0.02));
        x.lineCap = 'round'; x.lineJoin = 'round';
        x.strokeStyle = 'rgba(105,0,8,0.88)'; x.lineWidth = r.ancho;
        x.beginPath();
        for (let i = 0; i < Math.min(n, r.pts.length); i++) { const [px, py] = pxCara(r.pts[i][0], r.pts[i][1]); if (i) x.lineTo(px, py); else x.moveTo(px, py); }
        x.stroke();
        const ult = r.pts[Math.min(n, r.pts.length) - 1], [gx, gy] = pxCara(ult[0], ult[1]);
        x.fillStyle = 'rgba(95,0,6,0.95)'; x.beginPath(); x.ellipse(gx, gy + 1, r.ancho * 0.9, r.ancho * 1.3, 0, 0, Math.PI * 2); x.fill();
      };
      for (const c of this.cortes) for (const r of c.rastros) dibujar(r);
      for (const r of this.nariz.rastros) dibujar(r);
      for (const m of this.manchas) {
        const [cx, cy] = pxCara(m.fx, m.fy);
        x.save(); x.translate(cx, cy); x.rotate(m.ang);
        const g = x.createLinearGradient(0, 0, m.l * 120, 0);
        g.addColorStop(0, `rgba(120,5,12,${m.a})`); g.addColorStop(1, 'rgba(120,5,12,0)');
        x.fillStyle = g; x.beginPath(); x.ellipse(m.l * 50, 0, m.l * 60, 6, 0, 0, Math.PI * 2); x.fill();
        x.restore();
      }
    }
    p.texCara.needsUpdate = true;
    // torso
    if (p.baseTorso) {
      const y = p.lienzoTorso.getContext('2d');
      y.globalCompositeOperation = 'source-over'; y.drawImage(p.baseTorso, 0, 0);
      for (const m of this.marcas) {
        const a = Math.max(0, t - m.t0), rojo = m.s * Math.exp(-a / 40), morado = m.s * suave(10, 60, a) * 0.6;
        const cx = m.u * ST, cy = (1 - m.v) * ST, r = 18 + 8 * m.s;
        for (const [col, al] of [[[215, 60, 60], rojo], [[110, 60, 120], morado]]) {
          if (al < 0.01) continue;
          y.globalCompositeOperation = 'multiply';
          const g = y.createRadialGradient(cx, cy, 0, cx, cy, r);
          g.addColorStop(0, rgba(col, Math.min(0.7, al))); g.addColorStop(1, rgba(col, 0));
          y.fillStyle = g; y.beginPath(); y.arc(cx, cy, r, 0, Math.PI * 2); y.fill();
        }
      }
      // sangre en el pecho: regueros desde el cuello y salpicaduras
      y.globalCompositeOperation = 'source-over';
      if (this.sangre) {
        y.lineCap = 'round'; y.lineJoin = 'round';
        for (const r of this.pecho) {
          const n = Math.floor(r.largo / 0.02); if (n < 1) continue;
          y.strokeStyle = 'rgba(110,2,10,0.85)'; y.lineWidth = r.ancho; y.beginPath();
          for (let i = 0; i <= Math.min(n, r.pts.length - 1); i++) { const [u, v] = r.pts[i]; if (i) y.lineTo(u * ST, (1 - v) * ST); else y.moveTo(u * ST, (1 - v) * ST); }
          y.stroke();
          const [u, v] = r.pts[Math.min(n, r.pts.length - 1)]; y.fillStyle = 'rgba(100,0,8,0.9)'; y.beginPath(); y.ellipse(u * ST, (1 - v) * ST + 1, r.ancho * 0.8, r.ancho * 1.2, 0, 0, Math.PI * 2); y.fill();
        }
        for (const g of this.gotasPecho) { y.fillStyle = `rgba(115,4,12,${g.a})`; y.beginPath(); y.ellipse(g.u * ST, (1 - g.v) * ST, g.r, g.r * g.e, 0, 0, Math.PI * 2); y.fill(); }
      }
      p.texTorso.needsUpdate = true;
    }
    // cuello
    if (p.baseCuello) {
      const z = p.lienzoCuello.getContext('2d'), N = p.lienzoCuello.width;
      z.drawImage(p.baseCuello, 0, 0);
      if (this.sangre) {
        z.lineCap = 'round'; z.strokeStyle = 'rgba(105,2,10,0.85)';
        for (const r of this.cuello) {
          const h = r.largo * N;
          for (const off of [0, N, -N]) {
            const x0 = r.u * N + off; if (x0 < -10 || x0 > N + 10) continue;
            z.lineWidth = r.ancho; z.beginPath(); z.moveTo(x0, 0);
            for (let y = 6; y <= h; y += 6) z.lineTo(x0 + Math.sin(y * 0.13 + r.u * 40) * 0.6, y);
            z.stroke();
            z.fillStyle = 'rgba(95,0,6,0.9)'; z.beginPath(); z.ellipse(x0, h, r.ancho * 0.8, r.ancho * 1.2, 0, 0, Math.PI * 2); z.fill();
          }
        }
      }
      p.texCuello.needsUpdate = true;
    }
  }
}
