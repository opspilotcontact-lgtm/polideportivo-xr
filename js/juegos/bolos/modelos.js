// Modelos procedurales: bolo torneado (LatheGeometry con el perfil reglamentario, laca y franjas
// rojas), bola de resina con veteado y agujeros, y las propiedades físicas del bolo (masa, centro
// de masas e inercia integrados del propio perfil).
import * as THREE from 'three';
import { M, PERFIL_BOLO } from './medidas.js';

// ---------- bolo ----------
/** Perfil densificado (interpola entre puntos de la especificación para un torneado suave). */
function perfilSuave(pasos = 3) {
  const out = [];
  const P = PERFIL_BOLO;
  for (let i = 0; i < P.length - 1; i++) {
    const [r0, y0] = P[i], [r1, y1] = P[i + 1];
    // Catmull-Rom en r para suavizar la panza y el cuello
    const rm = P[Math.max(0, i - 1)][0], rp = P[Math.min(P.length - 1, i + 2)][0];
    for (let k = 0; k < pasos; k++) {
      const t = k / pasos;
      const r = 0.5 * ((2 * r0) + (-rm + r1) * t + (2 * rm - 5 * r0 + 4 * r1 - rp) * t * t + (-rm + 3 * r0 - 3 * r1 + rp) * t * t * t);
      out.push([Math.max(0, i === 0 ? r0 + (r1 - r0) * t : r), y0 + (y1 - y0) * t]);
    }
  }
  out.push(P[P.length - 1]);
  return out;
}

let geoBolo = null, perfilBolo = null;
export function geometriaBolo() {
  if (geoBolo) return geoBolo;
  perfilBolo = perfilSuave(2);
  geoBolo = new THREE.LatheGeometry(perfilBolo.map(([r, y]) => new THREE.Vector2(r, y)), 22);
  geoBolo.userData.compartida = true;
  return geoBolo;
}

/** Textura de las franjas: la coordenada v del torno va por índice de punto del perfil. */
function texturaBolo(cosmico = false) {
  geometriaBolo();
  const n = perfilBolo.length, H = 512;
  const c = document.createElement('canvas'); c.width = 8; c.height = H;
  const g = c.getContext('2d');
  for (let row = 0; row < H; row++) {
    const v = 1 - (row + 0.5) / H, f = v * (n - 1), i = Math.min(n - 2, Math.floor(f));
    const y = perfilBolo[i][1] + (perfilBolo[i + 1][1] - perfilBolo[i][1]) * (f - i);
    const franja = (y > 0.2355 && y < 0.2445) || (y > 0.2575 && y < 0.2665);
    g.fillStyle = franja ? (cosmico ? '#ff2a6d' : '#b3121b') : (cosmico ? '#f4f8ff' : '#f6f3ec');
    g.fillRect(0, row, 8, 1);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function materialBolo() {
  return new THREE.MeshPhysicalMaterial({
    map: texturaBolo(), roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06,
    emissive: new THREE.Color('#9fc8ff'), emissiveIntensity: 0,
  });
}

/** Masa, centro de masas e inercia principal de un bolo macizo con el perfil (escala a la masa real). */
export function propiedadesBolo() {
  geometriaBolo();
  let V = 0, My = 0;
  const P = perfilBolo;
  const sl = [];
  for (let i = 0; i < P.length - 1; i++) {
    const h = P[i + 1][1] - P[i][1]; if (h <= 0) continue;
    const r = (P[i][0] + P[i + 1][0]) / 2, y = (P[i][1] + P[i + 1][1]) / 2, v = Math.PI * r * r * h;
    sl.push({ r, y, h, v }); V += v; My += v * y;
  }
  const yc = My / V, rho = M.masaBolo / V;
  let Iy = 0, Ix = 0;
  for (const s of sl) {
    const m = rho * s.v;
    Iy += 0.5 * m * s.r * s.r;
    Ix += m * (s.r * s.r / 4 + s.h * s.h / 12) + m * (s.y - yc) ** 2;
  }
  // los bolos reales son de arce con núcleo hueco y base más densa: centro de masas algo más bajo
  return { masa: M.masaBolo, cm: Math.min(yc, 0.148), inercia: { x: Ix, y: Iy, z: Ix } };
}

/** Puntos (Float32Array) de envolventes convexas por tramos del perfil para el colisor compuesto. */
export function envolventesBolo() {
  geometriaBolo();
  const cortes = [0, 0.075, 0.175, 0.255, M.altoBolo];
  const P = perfilBolo, seg = 12;
  const rEn = y => { for (let i = 0; i < P.length - 1; i++) if (y >= P[i][1] && y <= P[i + 1][1]) { const t = (y - P[i][1]) / Math.max(1e-9, P[i + 1][1] - P[i][1]); return P[i][0] + (P[i + 1][0] - P[i][0]) * t; } return 0; };
  const out = [];
  for (let k = 0; k < cortes.length - 1; k++) {
    const a = cortes[k], b = cortes[k + 1];
    const ys = [a, ...P.map(p => p[1]).filter(y => y > a && y < b), b];
    const pts = [];
    for (const y of ys) {
      const r = Math.max(0.004, rEn(y));
      for (let s = 0; s < seg; s++) { const th = s / seg * Math.PI * 2; pts.push(Math.cos(th) * r, y, Math.sin(th) * r); }
    }
    out.push(new Float32Array(pts));
  }
  return out;
}

// ---------- bola ----------
export const ACABADOS = {
  pulido: { roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03 },
  perlado: { roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.08, iridescence: 0.6, metalness: 0.15 },
  mate: { roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.35 },
};

/** Agujeros en coordenadas esféricas (longitud, latitud) y radio en m: dos dedos y el pulgar. */
export const AGUJEROS = [
  { lon: Math.PI / 2 - 0.16, lat: 0.20, r: 0.0105 },
  { lon: Math.PI / 2 + 0.16, lat: 0.20, r: 0.0105 },
  { lon: Math.PI / 2, lat: -0.36, r: 0.0125 },
];
/** Dirección local (esfera de three) de un punto (lon, lat). */
export function dirEsfera(lon, lat, v = new THREE.Vector3()) {
  return v.set(-Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat));
}

function mezclar(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function rgb(hex) { const c = new THREE.Color(hex); return [c.r * 255, c.g * 255, c.b * 255]; }

/** Textura equirectangular de resina veteada (ruido con deformación de dominio) con los agujeros pintados. */
export function texturasBola(colorHex, ruido2D, semilla = 7) {
  const W = 1024, H = 512, w = 256, h = 128;
  const base = rgb(colorHex);
  const oscuro = base.map(v => v * 0.25), claro = base.map(v => Math.min(255, v * 1.6 + 40)), vena = base.map(v => Math.min(255, v * 0.6 + 120));
  const n1 = ruido2D(semilla, 8), n2 = ruido2D(semilla + 3, 8);
  const peq = document.createElement('canvas'); peq.width = w; peq.height = h;
  const pg = peq.getContext('2d'), img = pg.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w * 8, v = y / h * 4;
    const qx = n1(u, v, 3), qy = n2(u + 5.2, v + 1.3, 3);
    const s = n1(u + 3.5 * qx, v + 3.5 * qy, 4);
    const venas = Math.pow(1 - Math.abs(Math.sin(s * 18)), 6);
    let c = s < 0.5 ? mezclar(oscuro, base, s * 2) : mezclar(base, claro, (s - 0.5) * 2);
    c = mezclar(c, vena, venas * 0.55);
    const i = (y * w + x) * 4; img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
  }
  pg.putImageData(img, 0, 0);
  const color = document.createElement('canvas'); color.width = W; color.height = H;
  const g = color.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(peq, 0, 0, W, H);
  for (const a of AGUJEROS) {
    const cx = a.lon / (2 * Math.PI) * W, cy = (0.5 - a.lat / Math.PI) * H;
    const ry = a.r / M.radioBola / Math.PI * H, rx = a.r / (M.radioBola * Math.cos(a.lat)) / (2 * Math.PI) * W;
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0, '#020202'); grad.addColorStop(0.72, '#0b0b0b'); grad.addColorStop(0.86, '#2a2a2a'); grad.addColorStop(1, 'rgba(40,40,40,0)');
    g.save(); g.translate(cx, cy); g.scale(rx * 1.12, ry * 1.12); g.fillStyle = grad; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill(); g.restore();
  }
  const tc = new THREE.CanvasTexture(color); tc.colorSpace = THREE.SRGBColorSpace; tc.anisotropy = 8;
  return { mapa: tc };
}

export function materialBola(colorHex, acabado, ruido2D) {
  const { mapa } = texturasBola(colorHex, ruido2D);
  const mat = new THREE.MeshPhysicalMaterial({ map: mapa, ...ACABADOS[acabado] || ACABADOS.pulido, emissive: new THREE.Color(colorHex), emissiveIntensity: 0 });
  return mat;
}
