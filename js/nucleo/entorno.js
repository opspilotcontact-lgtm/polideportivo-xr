// Entorno visual común: render físico (ACES, sRGB, sombras suaves), mapa de entorno para reflejos
// PBR, cielo/fondo en RV, receptor de sombras transparente en RM y utilidades de texturas procedurales.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

// HDRI reales (Poly Haven, CC0) en assets/hdri. Las «puresky» son solo cielo: sirven de fondo con suelo propio.
export const HDRI = {
  estudio: 'photo_studio_loft_hall_1k',          // vestíbulo / menú
  neutro: 'brown_photostudio_02_1k',             // luz neutra para RM (passthrough)
  gimnasio: 'gym_entrance_1k',                   // interior deportivo (ping pong)
  bolera: 'warm_restaurant_night_1k',            // interior cálido nocturno (bolos)
  nave: 'empty_warehouse_01_1k',                 // nave industrial (boxeo)
  atardecer: 'industrial_sunset_puresky_2k',     // cielo de atardecer (basket exterior)
  cielo: 'kloofendal_48d_partly_cloudy_puresky_2k', // cielo de día con nubes (minigolf jardín)
  noche: 'dikhololo_night_2k',                   // noche estrellada (minigolf neón)
  anochecer: 'qwantani_dusk_2_2k',               // anochecer en campo abierto (minigolf desierto)
};
const cacheHDRI = new Map();
/**
 * Carga un HDRI por nombre (clave de HDRI) → { entorno, fondo }:
 *   entorno: mapa prefiltrado (PMREM) para escena.environment (reflejos y luz PBR)
 *   fondo:   textura equirectangular para escena.background (RV)
 * Ambas compartidas y cacheadas: NO las liberes. Si falla la descarga, devuelve el entorno neutro de estudio.
 */
export function cargarHDRI(renderer, nombre) {
  const archivo = HDRI[nombre] || nombre;
  if (!cacheHDRI.has(archivo)) {
    cacheHDRI.set(archivo, new RGBELoader().loadAsync(new URL(`../../assets/hdri/${archivo}.hdr`, import.meta.url).href).then(tex => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      const pm = new THREE.PMREMGenerator(renderer);
      const entorno = pm.fromEquirectangular(tex).texture; pm.dispose();
      tex.userData.compartida = true; entorno.userData.compartida = true;
      return { entorno, fondo: tex };
    }).catch(err => {
      console.warn('HDRI no disponible', archivo, err);
      cacheHDRI.delete(archivo);
      const e = mapaEntorno(renderer); return { entorno: e, fondo: null };
    }));
  }
  return cacheHDRI.get(archivo);
}

export function prepararRender(renderer) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
}

const cacheEnv = new WeakMap();
/** Mapa de entorno neutro (estudio) prefiltrado: reflejos creíbles en barnices, metales y piel. */
export function mapaEntorno(renderer) {
  if (cacheEnv.has(renderer)) return cacheEnv.get(renderer);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
  tex.userData.compartida = true;
  cacheEnv.set(renderer, tex);
  return tex;
}

/** Mapa de entorno a partir de una escena propia (p.ej. la bolera o el gimnasio iluminados). */
export function mapaDesdeEscena(renderer, escena, sigma = 0.04) {
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(escena, sigma).texture;
  pm.dispose();
  return tex;
}

/** Plano que solo recibe sombras (invisible salvo la sombra): imprescindible en RM para «apoyar» objetos. */
export function receptorSombras(ancho = 6, fondo = 6, opacidad = 0.35) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(ancho, fondo), new THREE.ShadowMaterial({ opacity: opacidad, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true; m.renderOrder = -1;
  m.name = 'receptorSombras';
  return m;
}

/** Luz direccional con sombra ajustada a una caja de juego. */
export function luzConSombra({ color = '#fff4e6', intensidad = 2.2, desde = [2, 5, 2], hacia = [0, 0, 0], caja = 4, mapa = 2048, sesgo = -0.0004 } = {}) {
  const l = new THREE.DirectionalLight(color, intensidad);
  l.position.set(...desde); l.target.position.set(...hacia);
  l.castShadow = true;
  l.shadow.mapSize.set(mapa, mapa);
  const c = l.shadow.camera; c.left = -caja; c.right = caja; c.top = caja; c.bottom = -caja; c.near = 0.1; c.far = 30;
  l.shadow.bias = sesgo; l.shadow.normalBias = 0.02; l.shadow.radius = 3;
  return l;
}

// ---------- texturas procedurales ----------
/** Lienzo → textura. dibujar(ctx, w, h). color=true para albedo (sRGB), false para datos (rugosidad, normal). */
export function texturaLienzo(w, h, dibujar, { color = true, repetir = null, aniso = 8 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  dibujar(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  if (repetir) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repetir); }
  t.anisotropy = aniso;
  return t;
}

/** Ruido de valor 2D con octavas, determinista por semilla. Devuelve f(x, y) en [0, 1]. Periódico si se da periodo. */
export function ruido2D(semilla = 1, periodo = 0) {
  const hash = (x, y) => {
    if (periodo) { x = ((x % periodo) + periodo) % periodo; y = ((y % periodo) + periodo) % periodo; }
    let h = (x * 374761393 + y * 668265263 + semilla * 982451653) | 0;
    h = (h ^ (h >>> 13)) * 1274126177; h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  };
  const suave = t => t * t * (3 - 2 * t);
  const base = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    const u = suave(xf), v = suave(yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  return (x, y, octavas = 4) => {
    let s = 0, amp = 0.5, f = 1, norma = 0;
    for (let o = 0; o < octavas; o++) {
      s += amp * base(x * f, y * f); norma += amp;
      amp *= 0.5; f *= 2;
    }
    return s / norma;
  };
}

/** Convierte un mapa de alturas (Float32Array w*h en [0,1]) en textura normal (datos, no sRGB). */
export function normalDesdeAltura(alt, w, h, fuerza = 2, opciones = {}) {
  return texturaLienzo(w, h, (ctx) => {
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const l = alt[y * w + ((x - 1 + w) % w)], r = alt[y * w + ((x + 1) % w)];
      const u = alt[((y - 1 + h) % h) * w + x], d = alt[((y + 1) % h) * w + x];
      let nx = (l - r) * fuerza, ny = (d - u) * fuerza, nz = 1;
      const n = Math.hypot(nx, ny, nz); nx /= n; ny /= n; nz /= n;
      img.data[i * 4] = (nx * 0.5 + 0.5) * 255; img.data[i * 4 + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i * 4 + 2] = (nz * 0.5 + 0.5) * 255; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, { color: false, ...opciones });
}

/** Libera geometrías, materiales y texturas de un árbol de objetos. */
export function liberar(obj) {
  obj.traverse(o => {
    if (o.shadow?.map) { o.shadow.map.dispose(); o.shadow.map = null; }   // el mapa de sombras es un render target propio
    o.geometry?.dispose?.();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      for (const k in m) { const v = m[k]; if (v && v.isTexture && !v.userData?.compartida) v.dispose(); }
      m.dispose?.();
    }
  });
}
