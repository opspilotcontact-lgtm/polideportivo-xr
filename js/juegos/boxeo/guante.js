// Guante de boxeo procedural: cuerpo acolchado con el rollo de los dedos y el pliegue de los nudillos,
// cara de golpeo aplanada, pulgar cosido pegado al costado, ribete (vivo) blanco que separa palma y dorso,
// costuras pintadas, puño con cierre de velcro y lengüeta con un emblema genérico (sin marcas reales),
// cuero con brillo (clearcoat) y arrugas (mapa normal). Para el jugador, el cuero lleva un lienzo propio
// donde se pintan las salpicaduras de sangre (manchar).
//
// Ejes locales: origen en la palma, −Z hacia los nudillos (cara de golpeo), +Y el dorso, −X el pulgar en la
// mano derecha (pulgar = −1); en la izquierda pulgar = +1 (espejo).
// Draw calls por guante: cuero, cierre, emblema, ribete e interior (5).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { suave, lienzo } from './util.js';

let normalCuero = null;
function texturaCuero() {
  if (normalCuero) return normalCuero;
  const n = 256, c = lienzo(n, n), x = c.getContext('2d'), alt = new Float32Array(n * n);
  for (let k = 0; k < 900; k++) {   // arrugas: segmentos suaves
    const px = Math.random() * n, py = Math.random() * n, a = Math.random() * Math.PI, l = 6 + Math.random() * 22;
    for (let s = 0; s < l; s++) {
      const qx = Math.floor(px + Math.cos(a) * s + n) % n, qy = Math.floor(py + Math.sin(a) * s + n) % n;
      alt[qy * n + qx] += 0.25;
    }
  }
  for (let i = 0; i < n * n; i++) alt[i] += Math.random() * 0.15;
  const img = x.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const l = alt[j * n + (i + n - 1) % n], r = alt[j * n + (i + 1) % n], u = alt[((j + n - 1) % n) * n + i], d = alt[((j + 1) % n) * n + i];
    const nx = (l - r) * 1.2, ny = (d - u) * 1.2, m = Math.hypot(nx, ny, 1), k = (j * n + i) * 4;
    img.data[k] = (nx / m * 0.5 + 0.5) * 255; img.data[k + 1] = (ny / m * 0.5 + 0.5) * 255; img.data[k + 2] = (1 / m * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  normalCuero = new THREE.CanvasTexture(c); normalCuero.wrapS = normalCuero.wrapT = THREE.RepeatWrapping; normalCuero.repeat.set(3, 3);
  normalCuero.userData.compartida = true;
  return normalCuero;
}

// Regiones del UV del cuero (geometría fusionada): cuerpo v∈[0.25,1], pulgar v∈[0,0.1], puño v∈[0.12,0.22]
const V_CUERPO = (v) => 0.25 + 0.75 * v;

/** Lienzo base del cuero: blanco con veta suave, costuras junto al vivo y pliegues oscuros en la muñeca. */
function pintarCueroBase(x, n) {
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, n, n);
  for (let k = 0; k < 1400; k++) { x.fillStyle = `rgba(0,0,0,${Math.random() * 0.035})`; x.fillRect(Math.random() * n, Math.random() * n, 2 + Math.random() * 5, 1 + Math.random() * 2); }
  // pliegues de la muñeca (zona del cuerpo que mira al puño: u≈0.25)
  for (let k = 0; k < 9; k++) {
    const y = (1 - V_CUERPO(0.2 + Math.random() * 0.6)) * n, x0 = (0.17 + Math.random() * 0.05) * n;
    const g = x.createLinearGradient(x0, 0, x0 + 18, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,0.16)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(x0, y - 2, 18, 4);
  }
  // costuras: dos pespuntes paralelos al vivo del ecuador (v = 0.5 del cuerpo)
  x.strokeStyle = 'rgba(30,20,20,0.55)'; x.lineWidth = 1.2; x.setLineDash([3, 3]);
  for (const dv of [-0.035, 0.035]) { const y = (1 - V_CUERPO(0.5 + dv)) * n; x.beginPath(); x.moveTo(0, y); x.lineTo(n, y); x.stroke(); }
  // costura central del rollo de los dedos (de la cara de golpeo hacia el dorso)
  { const u = 0.75 * n; x.beginPath(); x.moveTo(u, (1 - V_CUERPO(0.52)) * n); x.lineTo(u, (1 - V_CUERPO(0.9)) * n); x.stroke(); }
  x.setLineDash([]);
}
let mapaCompartido = null;
function mapaCuero(propio) {
  if (!propio && mapaCompartido) return { tex: mapaCompartido, lienzo: null };
  const n = 256, c = lienzo(n, n), x = c.getContext('2d');
  pintarCueroBase(x, n);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  if (!propio) { tex.userData.compartida = true; mapaCompartido = tex; }
  return { tex, lienzo: c };
}

let emblemaTex = null;
function texturaEmblema() {
  if (emblemaTex) return emblemaTex;
  const c = lienzo(256, 192), x = c.getContext('2d');
  x.clearRect(0, 0, 256, 192);
  x.strokeStyle = 'rgba(255,255,255,0.95)'; x.fillStyle = 'rgba(255,255,255,0.95)'; x.lineWidth = 9;
  // escudo genérico: rombo con un rayo y «16 OZ»
  x.beginPath(); x.moveTo(128, 14); x.lineTo(206, 70); x.lineTo(128, 126); x.lineTo(50, 70); x.closePath(); x.stroke();
  x.beginPath(); x.moveTo(140, 34); x.lineTo(104, 76); x.lineTo(128, 76); x.lineTo(114, 108); x.lineTo(154, 62); x.lineTo(130, 62); x.closePath(); x.fill();
  x.font = '800 40px sans-serif'; x.textAlign = 'center'; x.fillText('16 OZ', 128, 176);
  emblemaTex = new THREE.CanvasTexture(c); emblemaTex.colorSpace = THREE.SRGBColorSpace; emblemaTex.userData.compartida = true;
  return emblemaTex;
}

export function materialCuero(color, map = null) {
  return new THREE.MeshPhysicalMaterial({
    color, map, roughness: 0.36, clearcoat: 0.85, clearcoatRoughness: 0.22, normalMap: texturaCuero(), normalScale: new THREE.Vector2(0.4, 0.4),
    sheen: 0.25, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.55,
  });
}

/** Forma del cuerpo para una dirección unitaria v (sin trasladar). */
function formaCuerpo(v, out) {
  let x = v.x * 0.057, y = v.y * 0.06, z = v.z * 0.082;
  if (y < 0) y *= 0.74;                                           // palma más plana
  if (z < 0) z *= 1 - 0.13 * suave(0.55, 1, -v.z);                // cara de golpeo aplanada
  y += 0.012 * Math.max(0, v.y) * suave(0.1, -0.8, v.z);          // acolchado sobre los nudillos (rollo de los dedos)
  x *= 1 + 0.09 * suave(0.3, -0.8, v.z);                          // más ancho delante
  if (v.z > 0) { const k = suave(0.3, 1, v.z); x *= 1 - 0.14 * k; y *= 1 - 0.1 * k; }   // se estrecha hacia la muñeca
  // pliegue de los nudillos: el rollo de los dedos se separa del dorso
  y -= 0.0028 * Math.exp(-(((v.z + 0.02) / 0.09) ** 2)) * Math.max(0, v.y) ** 1.5;
  // en la palma, la punta de los dedos doblados deja un surco
  y += 0.003 * Math.exp(-(((v.z + 0.42) / 0.1) ** 2)) * Math.max(0, -v.y);
  // surco central del rollo
  if (v.y > 0.2 && v.z < 0) y -= 0.0018 * Math.exp(-((v.x / 0.08) ** 2));
  return out.set(x, y + 0.006, z - 0.048);
}

let geoCache = null;
function geometrias() {
  if (geoCache) return geoCache;
  const v = new THREE.Vector3(), o = new THREE.Vector3();
  // cuerpo
  const cuerpo = new THREE.SphereGeometry(1, 44, 32);
  { const p = cuerpo.attributes.position, uv = cuerpo.attributes.uv;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); formaCuerpo(v, o); p.setXYZ(i, o.x, o.y, o.z); uv.setY(i, V_CUERPO(uv.getY(i))); }
    cuerpo.computeVertexNormals(); }
  // pulgar: cápsula aplastada contra el costado, curvada hacia el rollo de los dedos, que se afina en la punta
  const pulgarDe = (lado) => {
    const g = new THREE.CapsuleGeometry(0.0185, 0.056, 8, 16);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const t = (v.y + 0.046) / 0.092;                 // 0 base … 1 punta
      v.x *= 0.82 * (1 - 0.18 * t); v.z *= 1 - 0.15 * t;
      // eje del pulgar: de atrás (+Z) hacia delante (−Z), con una curva hacia dentro (hacia el cuerpo)
      const a = -0.25 + 0.55 * t;                       // ángulo de curvatura
      const zz = -v.y, xx = v.x * Math.cos(a) - lado * 0.019 * t * t, yy = v.z;
      p.setXYZ(i, lado * 0.05 + xx, yy + 0.002 + 0.006 * t, zz - 0.03);
      uv.setXY(i, uv.getX(i) * 0.5, uv.getY(i) * 0.1);
    }
    // asegurar que la cara de dentro toca el cuerpo
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) - lado * 0.004);
    g.computeVertexNormals();
    return g;
  };
  // puño: cilindro abierto algo cónico (más ancho en la boca)
  const puno = new THREE.CylinderGeometry(0.0505, 0.0455, 0.12, 36, 1, true).rotateX(Math.PI / 2).translate(0, -0.002, 0.065);
  puno.scale(0.95, 1, 1);
  { const uv = puno.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 0.12 + 0.1 * uv.getY(i)); }
  const cueroDe = (lado) => mergeGeometries([cuerpo, pulgarDe(lado), puno]);
  // cierre: banda de velcro + lengüeta que la cruza por el dorso
  const banda = new THREE.CylinderGeometry(0.054, 0.0525, 0.058, 36, 1, false).rotateX(Math.PI / 2).translate(0, -0.002, 0.072);
  banda.scale(0.95, 1, 1);
  const lengueta = new THREE.BoxGeometry(0.056, 0.006, 0.062, 4, 1, 4);
  { const p = lengueta.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const r = 0.057 - v.x * v.x * 6; p.setY(i, v.y + r); } lengueta.translate(0, -0.002, 0.072); lengueta.computeVertexNormals(); }
  const cierre = mergeGeometries([banda.toNonIndexed(), lengueta.toNonIndexed()]);
  cierre.computeVertexNormals();
  // emblema sobre la lengüeta
  const emblema = new THREE.PlaneGeometry(0.04, 0.03).rotateX(-Math.PI / 2).translate(0, 0.0595, 0.072);
  // ribete: boca del puño + vivo que recorre el ecuador del cuerpo (separa palma y dorso)
  const boca = new THREE.TorusGeometry(0.0505, 0.0042, 8, 36).translate(0, -0.002, 0.125);
  boca.scale(0.95, 1, 1);
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const f = Math.PI * (0.32 + 1.36 * i / 40);        // de un costado de la muñeca, por delante, al otro
    v.set(Math.sin(f), -0.08, Math.cos(f)).normalize();
    formaCuerpo(v, o); o.multiplyScalar(1).add(new THREE.Vector3(Math.sign(o.x) * 0.0008, 0, -0.0008 * Math.max(0, -Math.cos(f))));
    pts.push(o.clone());
  }
  const vivo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 0.0022, 6, false);
  const ribete = mergeGeometries([boca, vivo]);
  const interior = new THREE.CircleGeometry(0.048, 24).translate(0, -0.002, 0.118);
  geoCache = { cuero: { '-1': cueroDe(-1), '1': cueroDe(1) }, cierre, emblema, ribete, interior };
  for (const g of [geoCache.cuero['-1'], geoCache.cuero['1'], cierre, emblema, ribete, interior]) g.userData.compartida = true;
  return geoCache;
}

/**
 * Crea un guante. Devuelve { grupo, mat (cuero principal), matCierre, manchar(k), limpiar() }.
 * jugador: el cuero lleva su propio lienzo para pintar la sangre que recoge al golpear.
 */
export function crearGuante({ color = '#b3121b', pulgar = -1, colorCierre = null, jugador = false } = {}) {
  const g = geometrias();
  const { tex, lienzo: lz } = mapaCuero(jugador);
  const mat = materialCuero(color, tex);
  const matCierre = materialCuero(colorCierre || new THREE.Color(color).multiplyScalar(0.55).getStyle());
  matCierre.roughness = 0.6; matCierre.clearcoat = 0.3;
  const matRibete = new THREE.MeshPhysicalMaterial({ color: '#ece9e2', roughness: 0.45, clearcoat: 0.6 });
  const matInterior = new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.9, side: THREE.DoubleSide });
  const matEmblema = new THREE.MeshStandardMaterial({ map: texturaEmblema(), transparent: true, alphaTest: 0.3, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
  const grupo = new THREE.Group(); grupo.name = 'guante';
  const add = (geo, m, sombra = true) => { const o = new THREE.Mesh(geo, m); o.castShadow = sombra; o.receiveShadow = true; grupo.add(o); return o; };
  add(g.cuero[String(pulgar)], mat);
  add(g.cierre, matCierre);
  add(g.emblema, matEmblema, false);
  add(g.ribete, matRibete);
  add(g.interior, matInterior, false);
  let manchas = 0;
  return {
    grupo, mat, matCierre,
    /** Salpica de sangre la cara de golpeo (k ≈ 0..2). */
    manchar(k = 1) {
      if (!lz) return;
      const x = lz.getContext('2d'), n = lz.width;
      const gotas = 2 + Math.floor(k * 5);
      x.globalCompositeOperation = 'multiply';
      for (let i = 0; i < gotas; i++) {
        const u = 0.75 + (Math.random() - 0.5) * 0.28, vv = V_CUERPO(0.45 + Math.random() * 0.4);
        const r = (1.5 + Math.random() * 5) * (0.6 + 0.4 * k);
        const gr = x.createRadialGradient(u * n, (1 - vv) * n, 0, u * n, (1 - vv) * n, r);
        gr.addColorStop(0, `rgba(110,8,14,${0.55 + 0.3 * Math.random()})`); gr.addColorStop(0.7, 'rgba(120,10,16,0.4)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = gr; x.beginPath(); x.ellipse(u * n, (1 - vv) * n, r * (1 + Math.random()), r, Math.random() * 3, 0, Math.PI * 2); x.fill();
      }
      x.globalCompositeOperation = 'source-over';
      manchas += gotas; tex.needsUpdate = true;
    },
    limpiar() { if (!lz || !manchas) return; pintarCueroBase(lz.getContext('2d'), lz.width); manchas = 0; tex.needsUpdate = true; },
  };
}
