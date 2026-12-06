// Cabeza del rival: malla esculpida a partir de una esfera con rasgos (nariz, cuencas, cejas, pómulos,
// labios, mentón, mandíbula), ojos con párpados (agujero almendrado que se cierra en el shader),
// boca que se abre (la mandíbula gira en el shader y la comisura se abre por descarte de fragmentos),
// hinchazón por zonas (desplazamiento de vértices en el shader con pesos precalculados), orejas,
// protector bucal y pelo (cáscara con alphaHash).
//
// Ejes locales: origen en el centro del cráneo, +Y arriba, +Z hacia delante (la cara), +X = izquierda del rival.
import * as THREE from 'three';
import { suave, gauss, clamp } from './util.js';

export const RX = 0.074, RY = 0.113, RZ = 0.097;

// Zonas de hinchazón (centro en coordenadas frontales fx, fy y radio en metros)
export const ZONAS = [
  { id: 'cejaI', fx: 0.40, fy: 0.17, r: 0.017, max: 0.010 },
  { id: 'cejaD', fx: -0.40, fy: 0.17, r: 0.017, max: 0.010 },
  { id: 'pomI', fx: 0.52, fy: -0.12, r: 0.022, max: 0.013 },
  { id: 'pomD', fx: -0.52, fy: -0.12, r: 0.022, max: 0.013 },
  { id: 'ojoI', fx: 0.43, fy: -0.07, r: 0.014, max: 0.0135 },
  { id: 'ojoD', fx: -0.43, fy: -0.07, r: 0.014, max: 0.0135 },
  { id: 'labioSup', fx: 0.04, fy: -0.41, r: 0.013, max: 0.0085 },
  { id: 'labioInf', fx: -0.05, fy: -0.54, r: 0.014, max: 0.0095 },
  { id: 'nariz', fx: 0, fy: -0.17, r: 0.016, max: 0.0075 },
  { id: 'frente', fx: 0.05, fy: 0.45, r: 0.026, max: 0.008 },
  { id: 'mandI', fx: 0.66, fy: -0.55, r: 0.024, max: 0.008 },
  { id: 'mandD', fx: -0.66, fy: -0.55, r: 0.024, max: 0.008 },
];
export const IDX_ZONA = Object.fromEntries(ZONAS.map((z, i) => [z.id, i]));

// Ojo: centro frontal y semiejes (en fx, fy)
export const OJO = { fx: 0.42, fy: 0.0, hw: 0.16, hh: 0.046 };
const CRES_FY = -0.47;          // comisura de los labios (aprox.; se ajusta a la fila real de la malla)
const BOCA_W = 0.30;            // semiancho de la boca en fx

// perfil de la nariz: (fy, altura)
const NARIZ = [[0.24, 0], [0.12, 0.0045], [0.0, 0.010], [-0.12, 0.018], [-0.21, 0.027], [-0.255, 0.0275], [-0.29, 0.016], [-0.33, 0.004], [-0.40, 0]];
function perfilNariz(fy) {
  if (fy >= NARIZ[0][0] || fy <= NARIZ[NARIZ.length - 1][0]) return 0;
  for (let i = 0; i < NARIZ.length - 1; i++) {
    const [y0, h0] = NARIZ[i], [y1, h1] = NARIZ[i + 1];
    if (fy <= y0 && fy >= y1) { const t = (y0 - fy) / (y0 - y1); return h0 + (h1 - h0) * (t * t * (3 - 2 * t)); }
  }
  return 0;
}
function nariz(fx, fy) {
  const h = perfilNariz(fy);
  const w = 0.055 + 0.07 * suave(0.05, -0.24, fy);
  let d = h * Math.exp(-((fx / w) ** 2));
  d += 0.010 * (gauss(fx, fy, 0.13, -0.265, 0.065, 0.055) + gauss(fx, fy, -0.13, -0.265, 0.065, 0.055));
  d -= 0.006 * (gauss(fx, fy, 0.065, -0.305, 0.03, 0.018) + gauss(fx, fy, -0.065, -0.305, 0.03, 0.018));
  return d;
}

/** Posición esculpida (sin hinchazón) para la dirección unitaria (nx, ny, nz). `forma` ajusta la cara. */
export function esculpir(nx, ny, nz, out = new THREE.Vector3(), forma = {}) {
  const mand = forma.mandibula ?? 1;            // anchura de mandíbula (complexión)
  let x = nx * RX, y = ny * RY, z = nz * RZ;
  const bajo = suave(0.0, -0.95, ny);
  x *= 1 - (0.32 - 0.10 * (mand - 1)) * bajo * bajo - 0.04 * bajo;
  const alto = suave(-0.1, 0.8, ny);
  x *= 1 + 0.05 * alto * suave(0.5, -0.5, nz);
  if (nz < 0) z *= 1 + 0.12 * suave(-0.6, 0.4, ny) - 0.40 * suave(-0.3, -0.95, ny);
  else z *= 1 - 0.07 * suave(0.4, 1, nz) * (1 - bajo);
  if (ny > 0.6) y *= 1 - 0.04 * suave(0.6, 1, ny);
  // frente que se inclina hacia atrás
  if (nz > 0) z -= 0.008 * suave(0.35, 0.9, ny);
  const fx = nx, fy = ny;
  const delante = suave(0.2, 0.75, nz);
  if (delante > 0) {
    let dz = 0;
    dz -= 0.0125 * (gauss(fx, fy, OJO.fx, 0.0, 0.18, 0.125) + gauss(fx, fy, -OJO.fx, 0.0, 0.18, 0.125));
    dz += 0.0058 * (gauss(fx, fy, 0.36, 0.165, 0.27, 0.06) + gauss(fx, fy, -0.36, 0.165, 0.27, 0.06));
    dz += 0.0042 * gauss(fx, fy, 0, 0.13, 0.12, 0.08);
    dz += nariz(fx, fy);
    dz += 0.0042 * (gauss(fx, fy, 0.52, -0.13, 0.17, 0.12) + gauss(fx, fy, -0.52, -0.13, 0.17, 0.12));
    dz -= 0.0032 * (gauss(fx, fy, 0.27, -0.35, 0.05, 0.13) + gauss(fx, fy, -0.27, -0.35, 0.05, 0.13));
    dz += 0.0068 * gauss(fx, fy, 0, -0.405, 0.27, 0.05) * (1 - 0.3 * gauss(fx, fy, 0, -0.38, 0.035, 0.04));
    dz += 0.0070 * gauss(fx, fy, 0, -0.535, 0.25, 0.055);
    dz -= 0.0042 * Math.exp(-(((fy - CRES_FY) / 0.018) ** 2)) * Math.exp(-((fx / 0.33) ** 4));
    dz -= 0.0042 * gauss(fx, fy, 0, -0.645, 0.24, 0.05);
    dz += 0.0095 * gauss(fx, fy, 0, -0.82, 0.24, 0.12);
    dz += 0.0065 * gauss(fx, fy, 0, -0.45, 0.42, 0.26);
    z += dz * delante;
  }
  const sx = Math.sign(nx) || 1, ax = Math.abs(nx);
  x -= sx * 0.0035 * suave(0.55, 0.95, ax) * Math.exp(-(((ny - 0.3) / 0.2) ** 2));
  x += sx * 0.006 * mand * gauss(ax, ny, 0.78, -0.55, 0.16, 0.15) * suave(-0.3, 0.2, nz);
  return out.set(x, y, z);
}

/** Construye la geometría de la cabeza con los atributos del shader. */
function geometriaCabeza(forma) {
  const W = 176, H = 128;
  const n = (W + 1) * (H + 1);
  const pos = new Float32Array(n * 3), dir = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const filaNy = [];
  const v = new THREE.Vector3();
  for (let j = 0; j <= H; j++) {
    // más filas en la banda de la cara: th = π·g(s) con g' = 1 − 0.45·cos(2πs)
    const s = j / H, th2 = Math.PI * (s - 0.45 * Math.sin(2 * Math.PI * s) / (2 * Math.PI));
    filaNy.push(Math.cos(th2));
    for (let i = 0; i <= W; i++) {
      const q = i / W * 2 - 1;                          // -1..1
      const a = Math.PI * (0.45 * q + 0.55 * q * q * q); // más columnas delante
      const k = j * (W + 1) + i;
      const nx = Math.sin(th2) * Math.sin(a), ny = Math.cos(th2), nz = Math.sin(th2) * Math.cos(a);
      dir[k * 3] = nx; dir[k * 3 + 1] = ny; dir[k * 3 + 2] = nz;
      esculpir(nx, ny, nz, v, forma);
      pos[k * 3] = v.x; pos[k * 3 + 1] = v.y; pos[k * 3 + 2] = v.z;
      uv[k * 2] = 0.5 + a / (2 * Math.PI); uv[k * 2 + 1] = 1 - th2 / Math.PI;
    }
  }
  const idx = [];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = j * (W + 1) + i, b = a + W + 1;
    if (j > 0) idx.push(a, b, a + 1);
    if (j < H - 1) idx.push(a + 1, b, b + 1);
  }
  // fila de la comisura: la más cercana a CRES_FY
  let filaC = 0; for (let j = 0; j <= H; j++) if (Math.abs(filaNy[j] - CRES_FY) < Math.abs(filaNy[filaC] - CRES_FY)) filaC = j;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  g.setIndex(idx); g.computeVertexNormals();
  // pesos de hinchazón y de mandíbula
  const w0 = new Float32Array(n * 4), w1 = new Float32Array(n * 4), w2 = new Float32Array(n * 4), mand = new Float32Array(n);
  const centros = ZONAS.map(z => esculpir(z.fx, z.fy, Math.sqrt(Math.max(0, 1 - z.fx * z.fx - z.fy * z.fy)), new THREE.Vector3(), forma));
  const P = new THREE.Vector3();
  const nyC = filaNy[filaC];
  for (let k = 0; k < n; k++) {
    P.fromArray(pos, k * 3);
    const arr = [w0, w1, w2];
    for (let z = 0; z < ZONAS.length; z++) {
      const d2 = P.distanceToSquared(centros[z]);
      arr[z >> 2][k * 4 + (z & 3)] = Math.exp(-d2 / (ZONAS[z].r * ZONAS[z].r));
    }
    const j = Math.floor(k / (W + 1));
    const nx = dir[k * 3], ny = dir[k * 3 + 1], nz = dir[k * 3 + 2];
    const enBoca = 1 - suave(BOCA_W * 0.9, BOCA_W + 0.14, Math.abs(nx));
    const duro = j > filaC ? 1 : 0;
    const blando = suave(nyC, nyC - 0.22, ny);
    mand[k] = (enBoca * duro + (1 - enBoca) * blando) * suave(-0.45, 0.15, nz) * (ny < 0.05 ? 1 : 0);
  }
  g.setAttribute('aW0', new THREE.BufferAttribute(w0, 4));
  g.setAttribute('aW1', new THREE.BufferAttribute(w1, 4));
  g.setAttribute('aW2', new THREE.BufferAttribute(w2, 4));
  g.setAttribute('aJaw', new THREE.BufferAttribute(mand, 1));
  return { g, bocaY0: filaNy[filaC] - 1e-4, bocaY1: filaNy[filaC + 1] + 1e-4 };
}

/** Parchea un MeshPhysicalMaterial con hinchazón, mandíbula, párpados y boca. */
function parchear(mat, u) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute vec3 aDir; attribute vec4 aW0; attribute vec4 aW1; attribute vec4 aW2; attribute float aJaw;
uniform vec4 uH0; uniform vec4 uH1; uniform vec4 uH2; uniform float uJaw; uniform vec3 uPivote; uniform float uMueca;
varying vec3 vDir;
mat3 rotXb(float a){ float c = cos(a), s = sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
objectNormal = rotXb(uJaw * aJaw) * objectNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float hin = dot(aW0, uH0) + dot(aW1, uH1) + dot(aW2, uH2);
transformed += normal * hin;
// mueca de dolor: las cejas bajan y se juntan, los pómulos suben (ojos apretados)
transformed.y += uMueca * (-0.0045 * (aW0.x + aW0.y) + 0.0035 * (aW0.z + aW0.w));
transformed.x -= uMueca * 0.0018 * (aW0.x - aW0.y);
transformed = uPivote + rotXb(uJaw * aJaw) * (transformed - uPivote);
vDir = aDir;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vDir; uniform vec2 uOjo; uniform float uJaw; uniform vec4 uBoca; uniform vec4 uOjoGeo; uniform float uLab;
float almendra(vec2 p, float lado, float abre) {
  vec2 q = vec2((p.x - lado * uOjoGeo.x) / uOjoGeo.z, (p.y - uOjoGeo.y + 0.25 * uOjoGeo.w * (1. - abre)) / (uOjoGeo.w * max(abre, 0.002)));
  if (abs(q.x) > 1.15) return 10.;
  float lim = pow(max(0.0, 1. - q.x * q.x), 0.8);
  return abs(q.y) / max(lim, 0.02);
}`)
      .replace('#include <clipping_planes_fragment>', `
float pest = 10.;
if (vDir.z > 0.3) {
  float mI = almendra(vDir.xy, 1., uOjo.x), mD = almendra(vDir.xy, -1., uOjo.y);
  if (mI < 1. && uOjo.x > 0.05) discard;
  if (mD < 1. && uOjo.y > 0.05) discard;
  pest = min(uOjo.x > 0.05 ? mI : 10., uOjo.y > 0.05 ? mD : 10.);
  // boca abierta (mandíbula) o labios retraídos con los dientes apretados (se ve el protector)
  float lab = uLab * 0.034 * (1. - smoothstep(0.55, 1.0, abs(vDir.x) / uBoca.z));
  if ((uJaw > 0.012 || lab > 0.002) && vDir.y < uBoca.x + lab && vDir.y > uBoca.y - lab * 0.8 && abs(vDir.x) < uBoca.z * (uJaw > 0.012 ? 1. : 0.85)) discard;
}
#include <clipping_planes_fragment>`)
      .replace('#include <map_fragment>', `#include <map_fragment>
diffuseColor.rgb *= mix(0.22, 1.0, smoothstep(1.0, 1.7, pest));`);
  };
  mat.customProgramCacheKey = () => 'cabezaBoxeo';
}

/**
 * Crea la cabeza. materiales: { cara (MeshPhysicalMaterial con map de la cara), piel (resto) }.
 * Devuelve { grupo, uniformes, api … }.
 */
export function crearCabeza({ matCara, matPiel, forma = {}, colorProtector = '#2b78c9' }) {
  const grupo = new THREE.Group(); grupo.name = 'cabeza';
  const { g, bocaY0, bocaY1 } = geometriaCabeza(forma);
  const u = {
    uH0: { value: new THREE.Vector4() }, uH1: { value: new THREE.Vector4() }, uH2: { value: new THREE.Vector4() },
    uJaw: { value: 0 }, uMueca: { value: 0 }, uLab: { value: 0 }, uPivote: { value: new THREE.Vector3(0, -0.012, -0.012) },
    uOjo: { value: new THREE.Vector2(1, 1) }, uBoca: { value: new THREE.Vector4(bocaY0, bocaY1, BOCA_W * 0.93, 0) },
    uOjoGeo: { value: new THREE.Vector4(OJO.fx, OJO.fy, OJO.hw, OJO.hh) },
  };
  parchear(matCara, u);
  const malla = new THREE.Mesh(g, matCara); malla.name = 'cara';
  malla.castShadow = true; malla.receiveShadow = true;
  grupo.add(malla);

  // ojos
  const ojos = [];
  const matEsclera = new THREE.MeshPhysicalMaterial({ map: texturaOjo(), roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
  const matCuenca = new THREE.MeshStandardMaterial({ color: '#4a1f1f', roughness: 0.8 });
  for (const lado of [1, -1]) {
    const nz = Math.sqrt(1 - OJO.fx ** 2 - OJO.fy ** 2);
    const S = esculpir(lado * OJO.fx, OJO.fy, nz, new THREE.Vector3(), forma);
    const r = 0.0122;
    const ojo = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), matEsclera);
    ojo.position.set(S.x - lado * 0.0005, S.y, S.z - r + 0.0028);
    ojo.userData.z0 = ojo.position.z;
    grupo.add(ojo);
    const cuenca = new THREE.Mesh(new THREE.SphereGeometry(0.017, 12, 8), matCuenca);
    cuenca.position.copy(ojo.position).add(new THREE.Vector3(0, 0, -0.006)); cuenca.scale.set(1.25, 0.8, 1);
    grupo.add(cuenca);
    ojos.push(ojo);
  }
  // boca: cavidad oscura y protector bucal
  const cav = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), new THREE.MeshStandardMaterial({ color: '#2a0c0e', roughness: 0.6 }));
  const yb = Math.cos(Math.acos(CRES_FY)) * RY;
  cav.position.set(0, yb - 0.004, 0.05); cav.scale.set(1.1, 0.75, 0.8); grupo.add(cav);
  const matProt = new THREE.MeshPhysicalMaterial({ color: colorProtector, roughness: 0.25, clearcoat: 0.8, transmission: 0, thickness: 0.01 });
  const prot = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0055, 8, 24, Math.PI), matProt);
  prot.rotation.x = Math.PI / 2; prot.rotation.z = Math.PI; prot.position.set(0, yb + 0.001, 0.058); prot.scale.set(1, 1.05, 1.3);
  grupo.add(prot);
  // orejas
  for (const lado of [1, -1]) {
    const o = oreja(matPiel);
    o.position.set(lado * (RX * 0.96), -0.006, -0.006);
    o.rotation.y = lado * 0.28; o.scale.x = lado;
    grupo.add(o);
  }
  const pelo = new THREE.Group(); pelo.name = 'pelo'; grupo.add(pelo);

  return { grupo, malla, u, ojos, protector: prot, pelo, forma };
}

function oreja(mat) {
  const g = new THREE.SphereGeometry(1, 20, 16);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // forma de C: más ancha arriba, lóbulo abajo
    const sy = v.y > 0 ? 0.032 : 0.028;
    let x = v.x * 0.0075, y = v.y * sy, z = v.z * (0.019 + 0.004 * v.y);
    // concha: hunde la cara exterior dentro del borde
    const rr = Math.hypot(v.y * 1.1, v.z);
    if (v.x > 0) x -= 0.006 * suave(0.85, 0.45, rr) * v.x;
    if (v.x > 0 && v.y < -0.1 && v.y > -0.5 && v.z > -0.2 && v.z < 0.5) x -= 0.0025;
    p.setXYZ(i, x + 0.004, y, z);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.castShadow = true;
  return m;
}

function texturaOjo() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#efe8e2'; x.fillRect(0, 0, 256, 128);
  // venitas
  x.strokeStyle = 'rgba(170,40,40,0.35)'; x.lineWidth = 0.8;
  for (let k = 0; k < 40; k++) { x.beginPath(); let px = Math.random() * 256, py = 40 + Math.random() * 48; x.moveTo(px, py); for (let s = 0; s < 5; s++) { px += (Math.random() - 0.5) * 14; py += (Math.random() - 0.5) * 8; x.lineTo(px, py); } x.stroke(); }
  // iris centrado en u=0.25: la SphereGeometry de three mira a +Z ahí (lookAt orienta +Z)
  const cx = 64, cy = 64;
  const gr = x.createRadialGradient(cx, cy, 1, cx, cy, 26);
  gr.addColorStop(0, '#050403'); gr.addColorStop(0.3, '#0a0705'); gr.addColorStop(0.34, '#3a2414'); gr.addColorStop(0.8, '#2e1b0e'); gr.addColorStop(0.95, '#140b06'); gr.addColorStop(1, 'rgba(20,10,6,0)');
  x.fillStyle = gr; x.beginPath(); x.ellipse(cx, cy, 26, 26, 0, 0, Math.PI * 2); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Clasifica un punto local de la cabeza en zona de golpe. Devuelve { zona, lado, ko } */
export function clasificarGolpe(p) {
  const nx = p.x / RX, ny = p.y / RY, nz = p.z / RZ;
  const ax = Math.abs(nx), lado = nx >= 0 ? 'I' : 'D';
  if (nz < -0.35) return { zona: 'nuca', lado, ko: 0.9, nombre: 'nuca' };
  if (ny < -0.62 && ax < 0.45) return { zona: 'menton', lado, ko: 1.6, nombre: 'mentón' };
  if (ax < 0.2 && ny > -0.36 && ny < 0.12 && nz > 0.5) return { zona: 'nariz', lado, ko: 1.15, nombre: 'nariz' };
  if (ny <= -0.36 && ny > -0.62 && ax < 0.38 && nz > 0.4) return { zona: 'boca', lado, ko: 1.25, nombre: 'boca' };
  if (ny > 0.3) return { zona: 'frente', lado, ko: 0.8, nombre: 'frente' };
  if (ax > 0.72 && ny > -0.3) return { zona: 'sien', lado, ko: 1.35, nombre: 'sien' };
  if (ny > 0.09 && ax >= 0.12) return { zona: 'ceja', lado, ko: 1.0, nombre: 'ceja' };
  if (ny > -0.2 && ax >= 0.2 && ax < 0.62) return { zona: 'ojo', lado, ko: 1.05, nombre: 'ojo' };
  if (ny < -0.4) return { zona: 'mandibula', lado, ko: 1.45, nombre: 'mandíbula' };
  return { zona: 'pomulo', lado, ko: 1.1, nombre: 'pómulo' };
}

/** Coordenadas frontales (fx, fy) de un punto local de la cabeza (para pintar en la textura). */
export function frontal(p) { const d = new THREE.Vector3(p.x / RX, p.y / RY, p.z / RZ).normalize(); return { fx: d.x, fy: d.y, fz: d.z }; }

/** Punto local de la superficie para coordenadas frontales (para colocar cortes y gotas). */
export function puntoCara(fx, fy, forma, out = new THREE.Vector3()) {
  const nz = Math.sqrt(Math.max(0, 1 - fx * fx - fy * fy));
  return esculpir(fx, fy, nz, out, forma);
}

/** Pelo: cáscara sobre el cráneo. estilo: 'calvo' | 'rapado' | 'corto' | 'rizado'. */
export function crearPelo(estilo, color, forma) {
  if (estilo === 'calvo' || estilo === 'rapado') return null;
  const grosor = estilo === 'rizado' ? 0.014 : 0.0055;
  const W = 96, H = 64;
  const pos = [], col = [], idx = [], uv = [];
  const v = new THREE.Vector3(), nrm = new THREE.Vector3(), v2 = new THREE.Vector3();
  const mascara = (nx, ny, nz) => {
    const a = Math.atan2(nx, nz), c = Math.cos(a);
    let h = c > 0 ? 0.18 + (0.47 - 0.18) * c : 0.18 + (-0.5 - 0.18) * -c;
    h -= 0.22 * Math.exp(-(((Math.abs(a) - 1.22) / 0.13) ** 2));       // patillas
    return suave(h - 0.03, h + 0.06, ny);
  };
  const r2D = (a, b) => Math.sin(a * 41.3 + b * 17.1) * Math.sin(a * 13.7 - b * 29.3) * 0.5 + 0.5;
  for (let j = 0; j <= H; j++) {
    const th = Math.PI * j / H * 0.78;
    for (let i = 0; i <= W; i++) {
      const a = (i / W) * 2 * Math.PI - Math.PI;
      const nx = Math.sin(th) * Math.sin(a), ny = Math.cos(th), nz = Math.sin(th) * Math.cos(a);
      esculpir(nx, ny, nz, v, forma);
      // normal aproximada por diferencias
      esculpir(nx * 0.999 + 0.001 * nx, ny * 0.999 + 0.001 * ny, nz * 0.999 + 0.001 * nz, v2, forma);
      nrm.set(nx / RX, ny / RY, nz / RZ).normalize();
      const m = mascara(nx, ny, nz);
      const bulto = estilo === 'rizado' ? 0.5 + 0.5 * r2D(a, th) : 1;
      v.addScaledVector(nrm, (0.0012 + grosor * m * bulto));
      pos.push(v.x, v.y, v.z);
      col.push(1, 1, 1, m);
      uv.push(i / W, j / H);
    }
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = j * (W + 1) + i, b = a + W + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const tex = texturaPelo(estilo);
  const mat = new THREE.MeshStandardMaterial({ color, map: tex, roughness: 0.75, vertexColors: true, alphaHash: true, bumpMap: tex, bumpScale: 2 });
  const malla = new THREE.Mesh(g, mat); malla.castShadow = true;
  return malla;
}

function texturaPelo(estilo) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#8a8a8a'; x.fillRect(0, 0, 512, 256);
  if (estilo === 'rizado') {
    for (let k = 0; k < 2600; k++) { const px = Math.random() * 512, py = Math.random() * 256, r = 2 + Math.random() * 3; x.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},0.35)`; x.lineWidth = 1; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.stroke(); }
  } else {
    for (let k = 0; k < 7000; k++) { const px = Math.random() * 512, py = Math.random() * 256; const l = 3 + Math.random() * 6; x.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${0.2 + Math.random() * 0.3})`; x.lineWidth = 0.8; x.beginPath(); x.moveTo(px, py); x.lineTo(px + (Math.random() - 0.5) * 2, py + l); x.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Pone en los uniformes la hinchazón actual (array de metros por zona). */
export function aplicarHinchazon(u, h) {
  u.uH0.value.set(h[0], h[1], h[2], h[3]);
  u.uH1.value.set(h[4], h[5], h[6], h[7]);
  u.uH2.value.set(h[8], h[9], h[10], h[11]);
}
export { clamp };
