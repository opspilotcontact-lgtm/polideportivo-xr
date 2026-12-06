// Materiales PBR procedurales por tema: césped artificial con fibras y normal map, madera con veta,
// piedra arenisca, arena, agua con normal animada, bola con hoyuelos. Todo generado en lienzos.
import * as THREE from 'three';

export const TEMAS = {
  jardin: {
    nombre: 'Jardín', hdri: 'cielo', cesped: '#3d8c34', banda: 'madera', colorBanda: '#a06a3a', zocalo: '#6e4b2f', zocaloTex: 'piedra',
    agua: '#2c86b8', arena: '#e2c890', bandera: '#e53935', acento: '#e53935', enlucido: '#f1e9da', tejado: '#b24a32', piedra: '#9c958a',
    goma: '#30343a', neon: null, sonidoBanda: 'madera', exposicion: 1.0,
  },
  neon: {
    nombre: 'Neón', hdri: 'noche', cesped: '#241c66', banda: 'liso', colorBanda: '#15151e', zocalo: '#0c0c14', zocaloTex: null,
    agua: '#00d9c0', arena: '#ff9a2e', bandera: '#ff2bd6', acento: '#ff2bd6', enlucido: '#1b1b2b', tejado: '#2a2a40', piedra: '#262636',
    goma: '#101018', neon: ['#00e5ff', '#ff2bd6', '#7cff4f', '#ffd400'], sonidoBanda: 'plastico', exposicion: 1.05,
  },
  desierto: {
    nombre: 'Desierto', hdri: 'anochecer', cesped: '#b9603a', banda: 'piedra', colorBanda: '#d7a56c', zocalo: '#a5683f', zocaloTex: 'piedra',
    agua: '#27b2c2', arena: '#ecca83', bandera: '#2e86de', acento: '#2e86de', enlucido: '#dcae78', tejado: '#9b4a2a', piedra: '#c99a66',
    goma: '#3a2a22', neon: null, sonidoBanda: 'piedra', exposicion: 1.0,
  },
};

function lienzo(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); return c; }
function tex(canvas, { color = true, repetir = [1, 1] } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repetir); t.anisotropy = 8;
  return t;
}
const c3 = hex => new THREE.Color(hex);

/** Césped artificial: fibras cortas con variación de tono; normal desde una altura de fibras. */
function texCesped(entorno, base, semilla = 3) {
  const N = 256, ruido = entorno.ruido2D(semilla, 16), fino = entorno.ruido2D(semilla + 7, 64);
  const alt = new Float32Array(N * N);
  const col = c3(base);
  const cv = lienzo(N, N, (ctx) => {
    const img = ctx.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const g = ruido(x / N * 16, y / N * 16, 3), f = fino(x / N * 64, y / N * 64, 2);
      const fibra = Math.abs(Math.sin((x * 0.9 + y * 2.7 + f * 9) * 1.7)) ** 6;
      const h = 0.55 * f + 0.35 * fibra + 0.1 * g;
      alt[i] = h;
      const k = 0.78 + 0.32 * h + 0.12 * (g - 0.5);
      img.data[i * 4] = Math.min(255, col.r * 255 * k * (0.96 + 0.08 * f));
      img.data[i * 4 + 1] = Math.min(255, col.g * 255 * k);
      img.data[i * 4 + 2] = Math.min(255, col.b * 255 * k * (0.95 + 0.1 * g));
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
  return { map: tex(cv, { repetir: [1 / 0.45, 1 / 0.45] }), normal: entorno.normalDesdeAltura(alt, N, N, 3.2, { repetir: [1 / 0.45, 1 / 0.45] }) };
}

/** Madera de tablas a lo largo de u (1,2 m × 0,3 m por mosaico). */
function texMadera(entorno, base, semilla = 5) {
  const W = 512, H = 128, r = entorno.ruido2D(semilla, 8);
  const col = c3(base), alt = new Float32Array(W * H);
  const cv = lienzo(W, H, (ctx) => {
    const img = ctx.createImageData(W, H);
    const tablas = 4, altoT = H / tablas;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, t = Math.floor(y / altoT), dentro = (y % altoT) / altoT;
      const off = t * 137;
      const n = r(((x + off) % W) / W * 8, y / H * 8 * 0.25, 3);
      const veta = Math.sin((y * 0.9 + n * 26 + Math.sin((x + off) * 0.012) * 4) * 1.3) * 0.5 + 0.5;
      const junta = dentro < 0.04 || dentro > 0.96 || ((x + t * 211) % 340) < 2 ? 0.55 : 1;
      const k = (0.78 + 0.28 * veta * (0.7 + 0.3 * n)) * junta * (0.92 + 0.16 * ((t * 7919) % 13) / 13);
      img.data[i * 4] = Math.min(255, col.r * 255 * k); img.data[i * 4 + 1] = Math.min(255, col.g * 255 * k); img.data[i * 4 + 2] = Math.min(255, col.b * 255 * k); img.data[i * 4 + 3] = 255;
      alt[i] = veta * 0.3 + (junta < 1 ? -1 : 0);
    }
    ctx.putImageData(img, 0, 0);
  });
  return { map: tex(cv, { repetir: [1 / 1.2, 1 / 0.3] }), normal: entorno.normalDesdeAltura(alt, W, H, 1.6, { repetir: [1 / 1.2, 1 / 0.3] }) };
}

/** Piedra / arenisca en bloques (0,6 m por mosaico). */
function texPiedra(entorno, base, semilla = 9) {
  const N = 256, r = entorno.ruido2D(semilla, 8), f = entorno.ruido2D(semilla + 3, 32);
  const col = c3(base), alt = new Float32Array(N * N);
  const cv = lienzo(N, N, (ctx) => {
    const img = ctx.createImageData(N, N);
    const filas = 4, altoF = N / filas;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, fila = Math.floor(y / altoF), largo = N / 2;
      const xs = (x + (fila % 2) * largo / 2) % largo;
      const borde = Math.min(y % altoF, altoF - (y % altoF), xs, largo - xs);
      const junta = borde < 2 ? 0 : Math.min(1, borde / 6);
      const n = r(x / N * 8, y / N * 8, 4), g = f(x / N * 32, y / N * 32, 2);
      const k = (0.7 + 0.35 * n + 0.1 * g) * (0.55 + 0.45 * junta) * (0.9 + 0.2 * (((fila * 31 + Math.floor((x + (fila % 2) * largo / 2) / largo) * 17) % 7) / 7));
      img.data[i * 4] = Math.min(255, col.r * 255 * k); img.data[i * 4 + 1] = Math.min(255, col.g * 255 * k); img.data[i * 4 + 2] = Math.min(255, col.b * 255 * k); img.data[i * 4 + 3] = 255;
      alt[i] = junta * 0.6 + n * 0.3 + g * 0.1;
    }
    ctx.putImageData(img, 0, 0);
  });
  return { map: tex(cv, { repetir: [1 / 0.6, 1 / 0.6] }), normal: entorno.normalDesdeAltura(alt, N, N, 2.4, { repetir: [1 / 0.6, 1 / 0.6] }) };
}

function texArena(entorno, base, semilla = 11) {
  const N = 256, r = entorno.ruido2D(semilla, 32), o = entorno.ruido2D(semilla + 1, 4);
  const col = c3(base), alt = new Float32Array(N * N);
  const cv = lienzo(N, N, (ctx) => {
    const img = ctx.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, g = r(x / N * 32, y / N * 32, 2), ond = Math.sin((y / N * 4 + o(x / N * 4, y / N * 4, 2) * 2) * Math.PI * 2) * 0.5 + 0.5;
      const grano = Math.random();
      const k = 0.82 + 0.18 * g + 0.08 * ond + (grano > 0.97 ? 0.15 : grano < 0.03 ? -0.15 : 0);
      img.data[i * 4] = Math.min(255, col.r * 255 * k); img.data[i * 4 + 1] = Math.min(255, col.g * 255 * k); img.data[i * 4 + 2] = Math.min(255, col.b * 255 * k); img.data[i * 4 + 3] = 255;
      alt[i] = ond * 0.6 + g * 0.4;
    }
    ctx.putImageData(img, 0, 0);
  });
  return { map: tex(cv, { repetir: [1 / 0.5, 1 / 0.5] }), normal: entorno.normalDesdeAltura(alt, N, N, 2, { repetir: [1 / 0.5, 1 / 0.5] }) };
}

function texAguaNormal(entorno, semilla = 13) {
  const N = 256, r = entorno.ruido2D(semilla, 8), alt = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) alt[y * N + x] = r(x / N * 8, y / N * 8, 4);
  return entorno.normalDesdeAltura(alt, N, N, 4, { repetir: [1 / 0.7, 1 / 0.7] });
}

/** Hoyuelos de la bola: puntos de Fibonacci sobre la esfera → altura en equirectangular → normal. */
let hoyuelos = null;
export function texHoyuelos(entorno) {
  if (hoyuelos) return hoyuelos;
  const W = 256, H = 128, NP = 220, pts = [];
  const oro = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < NP; i++) { const y = 1 - 2 * (i + 0.5) / NP, r = Math.sqrt(1 - y * y), a = i * oro; pts.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
  const rho = 0.15, alt = new Float32Array(W * H);
  for (let py = 0; py < H; py++) {
    const th = (py + 0.5) / H * Math.PI, st = Math.sin(th), ct = Math.cos(th);
    for (let px = 0; px < W; px++) {
      const ph = (px + 0.5) / W * 2 * Math.PI, d = [-Math.cos(ph) * st, ct, Math.sin(ph) * st];
      let mejor = -1;
      for (const p of pts) { const dot = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]; if (dot > mejor) mejor = dot; }
      const ang = Math.acos(Math.min(1, mejor));
      alt[py * W + px] = ang < rho ? -(1 - (ang / rho) ** 2) : 0;
    }
  }
  hoyuelos = entorno.normalDesdeAltura(alt, W, H, 1.2, {});
  hoyuelos.wrapS = THREE.RepeatWrapping; hoyuelos.userData.compartida = true;
  return hoyuelos;
}

/** Todos los materiales del recorrido para un tema. */
export function crearMateriales(entorno, idTema) {
  const T = TEMAS[idTema] || TEMAS.jardin;
  const M = { tema: T, id: idTema };
  const ces = texCesped(entorno, T.cesped);
  M.cesped = new THREE.MeshStandardMaterial({ map: ces.map, normalMap: ces.normal, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.93, metalness: 0 });
  if (T.neon) { M.cesped.emissive = c3(T.cesped).multiplyScalar(0.25); }
  const mad = texMadera(entorno, T.banda === 'madera' ? T.colorBanda : '#b07b4a');
  M.madera = new THREE.MeshStandardMaterial({ map: mad.map, normalMap: mad.normal, roughness: 0.62, metalness: 0 });
  const pie = texPiedra(entorno, T.piedra);
  M.piedra = new THREE.MeshStandardMaterial({ map: pie.map, normalMap: pie.normal, roughness: 0.88 });
  if (T.banda === 'madera') M.banda = M.madera;
  else if (T.banda === 'piedra') { const p2 = texPiedra(entorno, T.colorBanda, 21); M.banda = new THREE.MeshStandardMaterial({ map: p2.map, normalMap: p2.normal, roughness: 0.8 }); }
  else M.banda = new THREE.MeshStandardMaterial({ color: T.colorBanda, roughness: 0.22, metalness: 0.35 });
  M.bandaTop = T.neon ? new THREE.MeshStandardMaterial({ color: '#111', emissive: c3(T.neon[0]), emissiveIntensity: 2.2, roughness: 0.3 }) : M.banda;
  if (T.neon) M.bandaTop2 = new THREE.MeshStandardMaterial({ color: '#111', emissive: c3(T.neon[1]), emissiveIntensity: 2.2, roughness: 0.3 });
  if (T.zocaloTex === 'piedra') { const z = texPiedra(entorno, T.zocalo, 31); M.zocalo = new THREE.MeshStandardMaterial({ map: z.map, normalMap: z.normal, roughness: 0.9 }); }
  else M.zocalo = new THREE.MeshStandardMaterial({ color: T.zocalo, roughness: 0.5, metalness: 0.2 });
  const ar = texArena(entorno, T.arena);
  M.arena = new THREE.MeshStandardMaterial({ map: ar.map, normalMap: ar.normal, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  if (T.neon) { M.arena.emissive = c3(T.arena).multiplyScalar(0.35); }
  M.aguaNormal = texAguaNormal(entorno);
  M.agua = new THREE.MeshStandardMaterial({ color: T.agua, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.82, normalMap: M.aguaNormal, normalScale: new THREE.Vector2(0.5, 0.5) });
  if (T.neon) { M.agua.emissive = c3(T.agua); M.agua.emissiveIntensity = 0.6; }
  M.fondoAgua = new THREE.MeshStandardMaterial({ color: new THREE.Color(T.agua).multiplyScalar(0.35), roughness: 0.9 });
  M.copa = new THREE.MeshStandardMaterial({ color: '#f2f2f0', roughness: 0.45, vertexColors: true });
  M.borde = new THREE.MeshStandardMaterial({ color: '#f5f5f2', roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  M.metal = new THREE.MeshStandardMaterial({ color: '#d4d8de', roughness: 0.22, metalness: 1 });
  M.goma = new THREE.MeshStandardMaterial({ color: T.goma, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  M.acento = new THREE.MeshStandardMaterial({ color: T.acento, roughness: 0.4, metalness: 0.05 });
  if (T.neon) { M.acento.emissive = c3(T.acento); M.acento.emissiveIntensity = 1.4; }
  M.blanco = new THREE.MeshStandardMaterial({ color: '#f3f1ea', roughness: 0.5 });
  M.enlucido = new THREE.MeshStandardMaterial({ color: T.enlucido, roughness: 0.85 });
  M.tejado = new THREE.MeshStandardMaterial({ color: T.tejado, roughness: 0.7 });
  M.oscuro = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.9 });
  M.bandera = new THREE.MeshStandardMaterial({ color: T.bandera, roughness: 0.75, side: THREE.DoubleSide });
  if (T.neon) { M.bandera.emissive = c3(T.bandera); M.bandera.emissiveIntensity = 0.8; }
  M.neon = T.neon ? T.neon.map(cn => new THREE.MeshStandardMaterial({ color: '#111', emissive: c3(cn), emissiveIntensity: 2.4 })) : null;
  M.todos = () => Object.values(M).filter(m => m && m.isMaterial);
  return M;
}

/** Material de la bola (color elegible, hoyuelos y barniz). */
export function materialBola(entorno, color) {
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12, normalMap: texHoyuelos(entorno), normalScale: new THREE.Vector2(0.9, 0.9) });
}
