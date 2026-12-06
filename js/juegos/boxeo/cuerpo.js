// Rival humanoide procedural: torso con piel (SkinnedMesh de 3 huesos) y musculatura insinuada
// (pectorales, abdominales, dorsales, escápulas), cuello, cabeza esculpida, brazos y piernas con IK de
// dos huesos en espacio de mundo, guantes, pantalón satinado, vendas y botas. Pies que se plantan y dan pasos.
import * as THREE from 'three';
import { clamp, lerp, suave, gauss, tubo, cajaRedonda, ik2, orientarHueso } from './util.js';
import { crearCabeza, crearPelo } from './cabeza.js';
import { crearPiel, DanosCara } from './piel.js';
import { crearGuante } from './guante.js';

const ARRIBA = new THREE.Vector3(0, 1, 0);

export const COMPLEXION = {
  ligero: { w: 0.92, m: 0.9, panza: 0, alto: 1.0 },
  medio: { w: 1.0, m: 1.0, panza: 0, alto: 1.0 },
  pesado: { w: 1.1, m: 1.12, panza: 1, alto: 1.02 },
};

// alturas de reposo (m) en el espacio del rival
const Y_CADERA = 0.97, L_MUSLO = 0.44, L_PIERNA = 0.44, Y_TOBILLO = 0.085;
const L_BRAZO = 0.29, L_ANTEBRAZO = 0.265, OFF_GUANTE = 0.10;

/** Perfil del torso: [y, semiancho, semifondo]. */
const PERFIL = [[0.82, 0.155, 0.105], [0.9, 0.168, 0.11], [0.98, 0.165, 0.108], [1.05, 0.146, 0.103], [1.14, 0.15, 0.108], [1.23, 0.163, 0.117],
  [1.31, 0.178, 0.124], [1.38, 0.19, 0.118], [1.43, 0.178, 0.1], [1.465, 0.14, 0.085], [1.495, 0.085, 0.07], [1.51, 0.07, 0.062]];
function perfil(y) {
  if (y <= PERFIL[0][0]) return [PERFIL[0][1], PERFIL[0][2]];
  for (let i = 0; i < PERFIL.length - 1; i++) {
    const a = PERFIL[i], b = PERFIL[i + 1];
    if (y <= b[0]) { const t = (y - a[0]) / (b[0] - a[0]), s = t * t * (3 - 2 * t); return [lerp(a[1], b[1], s), lerp(a[2], b[2], s)]; }
  }
  const u = PERFIL[PERFIL.length - 1]; return [u[1], u[2]];
}

function geometriaTorso(cx) {
  const NA = 56, NY = 48, y0 = 0.82, y1 = 1.505;
  const pos = [], uv = [], si = [], sw = [], idx = [], relieve = [];
  const n = 2.5;
  for (let j = 0; j <= NY; j++) {
    const t = j / NY, y = y0 + (y1 - y0) * t;
    let [W, D] = perfil(y); W *= cx.w; D *= cx.w;
    for (let i = 0; i <= NA; i++) {
      const a = (i / NA - 0.5) * Math.PI * 2;          // 0 = delante (+Z)
      const sa = Math.sin(a), ca = Math.cos(a);
      let x = W * Math.sign(sa) * Math.abs(sa) ** (2 / n), z = D * Math.sign(ca) * Math.abs(ca) ** (2 / n);
      const dl = Math.max(0, ca), dt = Math.max(0, -ca);    // delante / detrás
      let r = 0;
      // pectorales (borde inferior marcado)
      for (const s of [1, -1]) {
        const g = gauss(x, y, s * 0.078 * cx.w, 1.32, 0.07, 0.055) * (y < 1.29 ? Math.exp(-(((1.29 - y) / 0.018) ** 2)) : 1);
        r += 0.03 * cx.m * g * dl;
      }
      r -= 0.005 * Math.exp(-((x / 0.012) ** 2)) * suave(1.0, 1.1, y) * (1 - suave(1.36, 1.42, y)) * dl;   // esternón / línea alba
      // clavículas
      for (const s of [1, -1]) r += 0.006 * Math.exp(-(((y - 1.445 + 0.03 * Math.abs(x)) / 0.012) ** 2)) * suave(0.02, 0.05, Math.abs(x)) * (1 - suave(0.13, 0.17, Math.abs(x))) * dl * (s > 0 ? 1 : 1) * 0.5;
      // abdominales (tres pares y el bajo vientre) con su surco
      for (const s of [1, -1]) for (const yk of [1.06, 1.13, 1.2]) r += 0.0085 * cx.m * gauss(x, y, s * 0.038, yk, 0.027, 0.026) * dl * (1 - cx.panza);
      r += 0.006 * cx.m * gauss(x, y, 0, 0.97, 0.06, 0.05) * dl * (1 - cx.panza);
      r += 0.035 * cx.panza * gauss(x, y, 0, 1.07, 0.13, 0.11) * dl;
      // serrato: dientes en el costado bajo el pectoral
      for (const yk of [1.17, 1.21, 1.25]) r += 0.0035 * cx.m * gauss(Math.abs(x), y, 0.135 * cx.w, yk, 0.02, 0.014) * dl;
      // oblicuos (la «V» hacia la ingle), dorsales y escápulas
      r += 0.006 * cx.m * gauss(Math.abs(x) - (y - 0.9) * 0.4, y, 0.12, 0.98, 0.03, 0.06) * dl;
      r += 0.016 * cx.m * gauss(Math.abs(x), y, 0.14 * cx.w, 1.3, 0.06, 0.1) * suave(0.3, 0.9, Math.abs(sa));
      for (const s of [1, -1]) r += 0.011 * gauss(x, y, s * 0.085, 1.33, 0.05, 0.07) * dt;
      r -= 0.007 * Math.exp(-((x / 0.016) ** 2)) * dt * suave(0.95, 1.05, y);
      // trapecio hacia el cuello
      const len = Math.hypot(x, z) || 1;
      x += x / len * r; z += z / len * r;
      relieve.push(r);
      // hombros: el trapecio sube algo detrás
      const yy = y + 0.01 * dt * suave(1.4, 1.48, y);
      pos.push(x, yy, z);
      uv.push(i / NA, t);
      const wC = 1 - suave(0.96, 1.08, y), wP = suave(1.14, 1.27, y), wM = Math.max(0, 1 - wC - wP);
      si.push(0, 1, 2, 0); sw.push(wC, wM, wP, 0);
    }
  }
  for (let j = 0; j < NY; j++) for (let i = 0; i < NA; i++) {
    const a = j * (NA + 1) + i, b = a + NA + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);   // antihorario visto desde fuera (antes estaba invertido y se veía la pared interior)
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  // oclusión ambiental en los colores de vértice: los surcos (relieve cóncavo) se oscurecen
  const col = [];
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NA; i++) {
    const k = j * (NA + 1) + i, r = relieve[k];
    const vec = (jj, ii) => relieve[clamp(jj, 0, NY) * (NA + 1) + ((ii + NA) % NA)];
    const lap = (vec(j - 1, i) + vec(j + 1, i) + vec(j, i - 1) + vec(j, i + 1)) / 4 - r;
    const ao = 1 - clamp(lap * 140, 0, 0.32) + clamp(-lap * 40, 0, 0.05);
    col.push(ao, ao * 0.98, ao * 0.97);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function materialSaten(color) {
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.38, sheen: 1, sheenRoughness: 0.35, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.55), clearcoat: 0.15, side: THREE.DoubleSide });
}

/** Cintura elástica del pantalón: blanca con dos franjas del color del pantalón y canalé. */
function texturaCinta(color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#f2f0ea'; x.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 256; i += 3) { x.fillStyle = 'rgba(0,0,0,0.06)'; x.fillRect(i, 0, 1, 64); }
  x.fillStyle = color; x.fillRect(0, 10, 256, 6); x.fillRect(0, 48, 256, 6);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(3, 1);
  return t;
}
/** Caña de la bota: cuero negro con ojales y cordones cruzados delante (u = 0 y 1 son el frente). */
function texturaBota() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 256, 128);
  for (let k = 0; k < 600; k++) { x.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; x.fillRect(Math.random() * 256, Math.random() * 128, 3, 1); }
  for (const off of [0, 256]) {
    x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(off - 22, 0, 44, 128);                    // lengüeta
    x.strokeStyle = '#d9d6cf'; x.lineWidth = 3;
    for (let y = 10; y < 124; y += 14) {
      x.beginPath(); x.moveTo(off - 16, y); x.lineTo(off + 16, y + 14); x.moveTo(off + 16, y); x.lineTo(off - 16, y + 14); x.stroke();
      x.fillStyle = '#9a9a9a'; for (const dx of [-17, 17]) { x.beginPath(); x.arc(off + dx, y, 2.5, 0, Math.PI * 2); x.fill(); }
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Crea el rival. op: { piel, pelo, colorPelo, barba, complexion, calzon, guantes, protector, sangre }
 */
export function crearRival(op) {
  const cx = COMPLEXION[op.complexion] || COMPLEXION.medio;
  const contenedor = new THREE.Group(); contenedor.name = 'rival';
  const base = new THREE.Group(); base.name = 'rivalBase'; contenedor.add(base);
  const caida = new THREE.Group(); base.add(caida);
  const miembros = new THREE.Group(); miembros.name = 'miembros'; contenedor.add(miembros);
  const piel = crearPiel({ piel: op.piel, pelo: op.pelo, colorPelo: op.colorPelo, barba: op.barba });
  const danos = new DanosCara(piel); danos.sangre = op.sangre; danos.gore = op.gore ?? 1;

  // ---------- esqueleto del tronco ----------
  const cadera = new THREE.Bone(); cadera.position.set(0, Y_CADERA, 0);
  const columna = new THREE.Bone(); columna.position.set(0, 0.13, 0); cadera.add(columna);
  const pecho = new THREE.Bone(); pecho.position.set(0, 0.17, 0); columna.add(pecho);
  const cuello = new THREE.Bone(); cuello.position.set(0, 0.19, 0.0); pecho.add(cuello);
  const nuca = new THREE.Group(); nuca.position.set(0, 0.075, 0.004); cuello.add(nuca);
  caida.add(cadera);
  const torso = new THREE.SkinnedMesh(geometriaTorso(cx), piel.matTorso);
  piel.matTorso.vertexColors = true;
  torso.castShadow = true; torso.receiveShadow = true; torso.frustumCulled = false;
  caida.add(torso);
  caida.updateMatrixWorld(true);
  const esq = new THREE.Skeleton([cadera, columna, pecho]);
  torso.bind(esq);

  // cuello
  const geoCuello = tubo(0.15, (t, a) => (0.066 * cx.w + 0.005 * Math.cos(a) * Math.exp(-(((t - 0.45) / 0.12) ** 2)) + 0.006 * gauss(Math.abs(Math.sin(a)), t, 0.8, 0.3, 0.3, 0.4)) * (1 + 0.15 * suave(0.3, 0, t)), { seg: 24, anillos: 10, cerrar: false });
  geoCuello.translate(0, -0.06, -0.005);
  const mCuello = new THREE.Mesh(geoCuello, piel.matCuello); mCuello.castShadow = true; mCuello.receiveShadow = true;
  cuello.add(mCuello);

  // cabeza
  const cab = crearCabeza({ matCara: piel.matCara, matPiel: piel.matPiel, forma: { mandibula: cx.m }, colorProtector: op.protector });
  cab.grupo.position.set(0, 0.098, 0.014);
  nuca.add(cab.grupo);
  const ponerPelo = (estilo, color) => {
    for (const h of [...cab.pelo.children]) { h.geometry.dispose(); h.material.map?.dispose(); h.material.dispose(); cab.pelo.remove(h); }
    const p = crearPelo(estilo, color, cab.forma); if (p) cab.pelo.add(p);
  };
  ponerPelo(op.pelo, op.colorPelo);

  // anclas
  const hombro = { I: new THREE.Object3D(), D: new THREE.Object3D() };
  hombro.I.position.set(0.165 * cx.w, 0.135, -0.012); hombro.D.position.set(-0.165 * cx.w, 0.135, -0.012);
  pecho.add(hombro.I, hombro.D);
  const caderaA = { I: new THREE.Object3D(), D: new THREE.Object3D() };
  caderaA.I.position.set(0.088 * cx.w, -0.07, 0); caderaA.D.position.set(-0.088 * cx.w, -0.07, 0);
  cadera.add(caderaA.I, caderaA.D);

  // ---------- pantalón ----------
  const matCalzon = materialSaten(op.calzon);
  const matCinta = materialSaten('#ffffff'); matCinta.map = texturaCinta(op.calzon); matCinta.side = THREE.FrontSide;
  const geoCintura = tubo(0.26, (t, a) => { const y = 0.8 + t * 0.26; const [W, D] = perfil(y); const sa = Math.sin(a), ca = Math.cos(a); return Math.hypot(W * cx.w * Math.abs(sa) ** 0.8, D * cx.w * Math.abs(ca) ** 0.8) + 0.014 + 0.006 * (1 - t) + 0.02 * cx.panza * Math.max(0, ca) * suave(0.5, 1, t); }, { seg: 40, anillos: 12, cerrar: false });
  geoCintura.translate(0, 0.8 - Y_CADERA, 0);
  const cintura = new THREE.Mesh(geoCintura, matCalzon); cintura.castShadow = true; cintura.receiveShadow = true; cadera.add(cintura);
  // cintura ancha (9 cm) con un ligero abombado
  const geoBanda = tubo(0.09, (t, a) => { const [W, D] = perfil(1.0); const sa = Math.sin(a), ca = Math.cos(a); return Math.hypot(W * cx.w * Math.abs(sa) ** 0.8, D * cx.w * Math.abs(ca) ** 0.8) + 0.021 + 0.004 * Math.sin(Math.PI * t) + 0.02 * cx.panza * Math.max(0, ca); }, { seg: 48, anillos: 6, cerrar: false });
  geoBanda.translate(0, 0.975 - Y_CADERA, 0);
  const banda = new THREE.Mesh(geoBanda, matCinta); banda.castShadow = true; cadera.add(banda);

  // ---------- miembros (en espacio de mundo) ----------
  const seg = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; const g = new THREE.Group(); g.add(m); miembros.add(g); return g; };
  // brazo: bíceps delante, tríceps detrás (dos cabezas), se estrecha hacia el codo
  const geoBrazo = tubo(L_BRAZO, (t, a) => (0.051 * cx.w + 0.019 * cx.m * Math.exp(-(((t - 0.52) / 0.2) ** 2)) * Math.max(0, Math.cos(a)) ** 1.5
    + 0.014 * cx.m * Math.exp(-(((t - 0.38) / 0.22) ** 2)) * Math.max(0, -Math.cos(a)) ** 1.2 + 0.004 * cx.m * Math.exp(-(((t - 0.3) / 0.15) ** 2)) * Math.abs(Math.sin(a))) * (1 - 0.24 * t), { seg: 24, anillos: 18 });
  const geoDeltoide = new THREE.SphereGeometry(0.062 * cx.w, 22, 14); geoDeltoide.scale(0.95, 1.55, 1.05); geoDeltoide.translate(0, 0.045, 0);
  // antebrazo: masa de los flexores cerca del codo, muñeca plana
  const geoAntebrazo = tubo(L_ANTEBRAZO, (t, a) => (0.044 * cx.w + 0.016 * cx.m * Math.exp(-(((t - 0.2) / 0.2) ** 2)) * (0.6 + 0.4 * Math.abs(Math.cos(a)))) * (1 - 0.3 * t) * (1 + 0.12 * Math.abs(Math.sin(a)) * t), { seg: 22, anillos: 16 });
  const geoVenda = new THREE.CylinderGeometry(0.031, 0.034, 0.05, 20, 1, true).translate(0, L_ANTEBRAZO - 0.02, 0);
  const matVenda = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.85 });
  const brazos = {};
  for (const L of ['I', 'D']) {
    const s = L === 'I' ? 1 : -1;
    const sup = seg(geoBrazo, piel.matPiel);
    const delt = new THREE.Mesh(geoDeltoide, piel.matPiel); delt.castShadow = true; sup.add(delt);
    const inf = seg(geoAntebrazo, piel.matPiel);
    const venda = new THREE.Mesh(geoVenda, matVenda); inf.add(venda);
    const codo = new THREE.Mesh(new THREE.SphereGeometry(0.03 * cx.w, 14, 10), piel.matPiel); codo.castShadow = true; inf.add(codo);
    const gv = crearGuante({ color: op.guantes, pulgar: s });
    miembros.add(gv.grupo);
    brazos[L] = { s, sup, inf, guante: gv, E: new THREE.Vector3(), F: new THREE.Vector3(), centro: new THREE.Vector3(), prev: new THREE.Vector3(), rodar: 0, dirF: new THREE.Vector3(0, 0, 1) };
  }
  // muslo con cuádriceps (vasto interno sobre la rodilla) e isquios; pierna con gemelos
  const geoMuslo = tubo(L_MUSLO, (t, a) => (0.086 * cx.w + 0.02 * cx.m * Math.exp(-(((t - 0.35) / 0.25) ** 2)) * Math.max(0, Math.cos(a))
    + 0.01 * cx.m * Math.exp(-(((t - 0.78) / 0.1) ** 2)) * Math.max(0, Math.cos(a - 0.9)) + 0.012 * cx.m * Math.exp(-(((t - 0.4) / 0.25) ** 2)) * Math.max(0, -Math.cos(a))) * (1 - 0.4 * t), { seg: 22, anillos: 16 });
  const geoPierna = tubo(L_PIERNA, (t, a) => (0.05 * cx.w + 0.026 * cx.m * Math.exp(-(((t - 0.28) / 0.16) ** 2)) * (0.35 + 0.65 * Math.max(0, -Math.cos(a)) ** 0.8)) * (1 - 0.36 * t), { seg: 22, anillos: 18 });
  // pernera: amplia, con vuelo hacia el bajo y pliegues de tela
  const geoPernera = tubo(0.3, (t, a) => (0.096 + 0.012 * t) * cx.w + 0.01 * Math.max(0, Math.cos(a)) + 0.005 * Math.sin(a * 7 + 1.3 + t * 2) * t ** 1.3 + 0.003 * Math.sin(a * 13) * t ** 2, { seg: 44, anillos: 8, cerrar: false });
  geoPernera.rotateX(Math.PI); geoPernera.translate(0, 0.285, 0);
  // bota alta de boxeo: caña con cordones, pie y suela clara
  const geoBota = new THREE.CylinderGeometry(0.046, 0.052, 0.24, 28, 1, false).translate(0, 0.1, 0);
  const geoPie = cajaRedonda(0.1, 0.075, 0.26, 0.035, 5); geoPie.translate(0, 0.0, 0.045);
  const geoSuela = cajaRedonda(0.108, 0.02, 0.272, 0.01, 3); geoSuela.translate(0, -0.03, 0.045);
  const geoCalcetin = new THREE.CylinderGeometry(0.042, 0.046, 0.03, 20, 1, true).translate(0, 0.235, 0);
  const matBota = new THREE.MeshPhysicalMaterial({ color: '#1b1b1e', roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.4 });
  const matCana = new THREE.MeshPhysicalMaterial({ color: '#2a2a2e', map: texturaBota(), roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.4 });
  const matSuela = new THREE.MeshStandardMaterial({ color: '#cfcac0', roughness: 0.8 });
  const piernas = {};
  for (const L of ['I', 'D']) {
    const s = L === 'I' ? 1 : -1;
    const muslo = seg(geoMuslo, piel.matPiel);
    const pern = new THREE.Mesh(geoPernera, matCalzon); pern.castShadow = true; muslo.add(pern);
    const pierna = seg(geoPierna, piel.matPiel);
    const rodilla = new THREE.Mesh(new THREE.SphereGeometry(0.043 * cx.w, 14, 10), piel.matPiel); pierna.add(rodilla);
    const bota = new THREE.Group(); miembros.add(bota);
    for (const [g, m] of [[geoBota, matCana], [geoPie, matBota], [geoSuela, matSuela], [geoCalcetin, matVenda]]) { const o = new THREE.Mesh(g, m); o.castShadow = true; bota.add(o); }
    piernas[L] = { s, muslo, pierna, bota, E: new THREE.Vector3(), F: new THREE.Vector3(), pie: new THREE.Vector3(), desde: new THREE.Vector3(), hacia: new THREE.Vector3(), fase: 1, yaw: 0 };
  }

  // ---------- estado de animación ----------
  const R = {
    contenedor, base, caida, miembros, cadera, columna, pecho, cuello, nuca, torso, cab, piel, danos, brazos, piernas, hombro, caderaA, cx,
    matCalzon, ponerPelo,
    // parámetros que fija el animador/IA cada fotograma
    pose: {
      agachar: 0, inclinar: 0, lateral: 0, giro: 0, desplaza: new THREE.Vector3(), rebote: 0,
      mira: new THREE.Vector3(0, 1.6, 0),
      guante: { I: new THREE.Vector3(), D: new THREE.Vector3() }, polo: { I: new THREE.Vector3(), D: new THREE.Vector3() }, rodar: { I: 1.2, D: 1.2 },
      boca: 0, ojos: [1, 1], caida: 0, caidaDir: 1, flojo: 0,
      suelo: poseSuelo(),   // postura de caída/levantada (ver POSES en ia.js); w = 0 de pie
    },
    // muelles de reacción (cabeza y pecho): ángulos (x cabeceo, y giro, z alabeo) y velocidades
    muelleCabeza: { a: new THREE.Vector3(), v: new THREE.Vector3() },
    muellePecho: { a: new THREE.Vector3(), v: new THREE.Vector3() },
    hinchazon: new Array(12).fill(0), hinchazonObj: new Array(12).fill(0),
    parpadeo: 0, proxParpadeo: 2, gesto: 0, mueca: 0, dientes: 0, bocaDolor: 0,
    pasoLado: 'I', ultimoPaso: 0,
    cabezaMatriz: new THREE.Matrix4(), cabezaInvPrev: new THREE.Matrix4(), cabezaInv: new THREE.Matrix4(), cabezaVel: new THREE.Vector3(), _cabPrev: new THREE.Vector3(),
  };
  // valores iniciales de pies
  R.colocar = (pos, yaw) => {
    base.position.copy(pos); base.rotation.y = yaw;
    base.updateMatrixWorld(true);
    for (const L of ['I', 'D']) { const p = piernas[L]; posturaPie(R, L, p.pie); p.desde.copy(p.pie); p.hacia.copy(p.pie); p.fase = 1; p.yaw = yaw; }
  };
  R.actualizar = (dt, t) => actualizarRival(R, dt, t);
  R.impulsoCabeza = (puntoMundo, J) => impulsoCabeza(R, puntoMundo, J);
  R.impulsoPecho = (J) => impulsoPecho(R, J);
  R.alturaCabeza = () => cab.grupo.getWorldPosition(new THREE.Vector3());
  return R;
}

// posición de reposo de cada pie (mundo), guardia ortodoxa: pie izquierdo delante
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();
function posturaPie(R, L, out) {
  const ancho = 0.13 * R.cx.w;
  if (L === 'I') out.set(ancho, 0, 0.17); else out.set(-ancho, 0, -0.15);
  out.applyMatrix4(R.base.matrixWorld);
  out.y = R.base.position.y;
  return out;
}

const _S = new THREE.Vector3(), _T = new THREE.Vector3(), _dir = new THREE.Vector3(), _polo = new THREE.Vector3(), _frente = new THREE.Vector3(), _m = new THREE.Matrix4();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _e = new THREE.Euler(), _qb = new THREE.Quaternion();

/** Postura de suelo neutra (de pie). Coordenadas en el espacio del rival (+Z hacia el jugador, +X su izquierda). */
export function poseSuelo() {
  return { w: 0, rx: 0, rz: 0, py: 0, pz: 0, cad: 0, cadRx: 0, incl: 0, tumb: 0, piesW: 0,
    pieI: [0.12, 0.085, 0.17], pieD: [-0.12, 0.085, -0.15], poloI: [0.25, 0, 1], poloD: [-0.25, 0, 1], pieC: [0.13, 0.085, 0.1],
    manosW: 0, manoI: [0.3, 0.6, 0.1], manoD: [-0.3, 0.6, 0.1], flojo: 0, mira: 0 };
}

function actualizarRival(R, dt, t) {
  const P = R.pose, cab = R.cab;
  // ---------- muelles de reacción (cabeza: latigazo; pecho: sacudida) ----------
  const aflojar = 1 - 0.6 * P.flojo;
  for (const [m, w, z] of [[R.muelleCabeza, 15 * aflojar, 0.32], [R.muellePecho, 9, 0.45]]) {
    const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (let i = 0; i < n; i++) { m.v.addScaledVector(m.a, -w * w * h).addScaledVector(m.v, -2 * z * w * h); m.a.addScaledVector(m.v, h); }
    m.a.clampScalar(-1.1, 1.1);
  }
  // ---------- tronco ----------
  // tumbado en la lona: el tronco se estira (sin inclinarse) y la cabeza cae hacia un lado
  const S = P.suelo;
  const tum = suave(0.3, 0.95, S.tumb);
  if (tum > 0) { P.inclinar *= 1 - tum; P.lateral *= 1 - tum; P.giro *= 1 - tum; P.agachar *= 1 - tum; }
  const agachar = P.agachar;
  R.cadera.position.set(P.desplaza.x, Y_CADERA - 0.13 * agachar + P.rebote + P.desplaza.y - S.cad, P.desplaza.z);
  R.cadera.rotation.set(0.1 * agachar + S.cadRx, P.giro * 0.35, P.lateral * 0.3);
  R.columna.rotation.set(P.inclinar * 0.45 + 0.08 * agachar + R.muellePecho.a.x * 0.4, P.giro * 0.3 + R.muellePecho.a.y * 0.4, P.lateral * 0.35 + R.muellePecho.a.z * 0.4);
  // respiración: el pecho se eleva y gira algo
  const resp = Math.sin(t * (2.2 + 2.4 * (P.cansancio || 0)));
  R.pecho.rotation.set(P.inclinar * 0.55 + R.muellePecho.a.x * 0.6 - 0.02 * resp * (0.4 + (P.cansancio || 0)), P.giro * 0.35 + R.muellePecho.a.y * 0.6, P.lateral * 0.35 + R.muellePecho.a.z * 0.6);
  R.pecho.scale.set(1 + 0.012 * resp, 1, 1 + 0.02 * resp * (0.5 + (P.cansancio || 0)));
  R.caida.rotation.set(S.rx, 0, S.rz);
  R.caida.position.set(0, S.py, S.pz);
  R.base.updateMatrixWorld(true);
  // cabeza: mirar al objetivo + muelle
  R.cuello.rotation.set(0, 0, 0); R.nuca.rotation.set(0, 0, 0);
  R.cuello.updateMatrixWorld(true);
  _v.copy(P.mira); R.nuca.worldToLocal(_v);
  const yawL = Math.atan2(_v.x, _v.z), pitchL = -Math.atan2(_v.y - 0.1, Math.hypot(_v.x, _v.z));
  const mc = R.muelleCabeza.a;
  R.cuello.rotation.set(clamp(pitchL, -0.6, 0.6) * 0.35 * (1 - tum) + mc.x * 0.35, clamp(yawL, -1, 1) * 0.4 * (1 - tum) + mc.y * 0.4, mc.z * 0.35);
  R.nuca.rotation.set((clamp(pitchL, -0.6, 0.6) * 0.65 + 0.35 * P.flojo) * (1 - tum) - 0.25 * tum + mc.x * 0.65, (clamp(yawL, -1, 1) * 0.6) * (1 - tum) + 0.5 * tum + mc.y * 0.6, mc.z * 0.65 + 0.3 * tum);
  R.base.updateMatrixWorld(true);

  // ---------- brazos (IK) ----------
  for (const L of ['I', 'D']) {
    const b = R.brazos[L];
    R.hombro[L].getWorldPosition(_S);
    // de la posición deseada del centro del guante a la muñeca
    _dir.subVectors(P.guante[L], _S); const d = _dir.length(); _dir.normalize();
    _T.copy(_S).addScaledVector(_dir, Math.max(0.05, d - OFF_GUANTE));
    _polo.copy(P.polo[L]);
    ik2(_S, _T, L_BRAZO, L_ANTEBRAZO, _polo, b.E, b.F);
    _frente.subVectors(b.F, _S);
    orientarHueso(b.sup, _S, b.E, _frente);
    _frente.copy(ARRIBA);
    orientarHueso(b.inf, b.E, b.F, _frente.set(0, 1, 0).applyQuaternion(R.pecho.getWorldQuaternion(_q)));
    // guante: -Z a lo largo del antebrazo, rodado según la fase del golpe
    b.dirF.subVectors(b.F, b.E).normalize();
    b.prev.copy(b.centro);
    b.centro.copy(b.F).addScaledVector(b.dirF, OFF_GUANTE);
    _z.copy(b.dirF).negate();
    _y.set(0, 1, 0).applyQuaternion(R.pecho.getWorldQuaternion(_q)); _y.addScaledVector(_z, -_y.dot(_z)).normalize();
    _x.crossVectors(_y, _z);
    _m.makeBasis(_x, _y, _z);
    const g = b.guante.grupo;
    g.quaternion.setFromRotationMatrix(_m);
    b.rodar += (P.rodar[L] - b.rodar) * Math.min(1, dt * 18);
    g.rotateZ(b.s * b.rodar);
    g.position.copy(b.F).addScaledVector(b.dirF, 0.055);
  }
  // ---------- piernas (IK + pasos) ----------
  const tumbado = S.tumb > 0.5, fijos = S.piesW > 0.01;
  for (const L of ['I', 'D']) {
    const p = R.piernas[L];
    posturaPie(R, L, _w);
    if (tumbado) { p.pie.copy(_w); p.fase = 1; }
    else if (fijos) {
      // pies colocados por la postura de suelo (de rodillas, sentado…): mezcla con el apoyo normal
      _v.fromArray(L === 'I' ? S.pieI : S.pieD).applyMatrix4(R.base.matrixWorld); _v.y -= Y_TOBILLO;
      p.pie.lerpVectors(_w, _v, Math.min(1, S.piesW)); p.fase = 1; p.desde.copy(p.pie); p.hacia.copy(p.pie);
    } else {
      if (p.fase >= 1) {
        const otro = R.piernas[L === 'I' ? 'D' : 'I'];
        const lejos = p.pie.distanceTo(_w), giro = Math.abs(angDif(p.yaw, R.base.rotation.y));
        if ((lejos > 0.085 || giro > 0.35) && otro.fase >= 1 && t - R.ultimoPaso > 0.09) {
          p.desde.copy(p.pie); p.hacia.copy(_w).addScaledVector(_dir.subVectors(_w, p.pie).setY(0), 0.25); p.hacia.y = _w.y; p.fase = 0; p.yaw0 = p.yaw; R.ultimoPaso = t;
        }
      }
      if (p.fase < 1) {
        p.fase = Math.min(1, p.fase + dt / 0.17);
        const s = p.fase * p.fase * (3 - 2 * p.fase);
        p.pie.lerpVectors(p.desde, p.hacia, s); p.pie.y += Math.sin(Math.PI * p.fase) * 0.045;
        p.yaw = p.yaw0 + angDif(R.base.rotation.y, p.yaw0) * s;
        if (p.fase >= 1) R.alPaso?.(p.pie);
      }
    }
    R.caderaA[L].getWorldPosition(_S);
    _T.copy(p.pie); _T.y += Y_TOBILLO;
    if (tumbado) { _v.set(p.s * S.pieC[0], S.pieC[1], S.pieC[2]); _T.copy(_v.applyMatrix4(R.caida.matrixWorld)); }
    // rodilla: hacia delante y algo hacia fuera
    _polo.set(p.s * 0.25, 0, 1).applyAxisAngle(ARRIBA, R.base.rotation.y);
    if (fijos && !tumbado) { _v.fromArray(L === 'I' ? S.poloI : S.poloD).applyQuaternion(R.base.quaternion); _polo.lerp(_v, Math.min(1, S.piesW)).normalize(); }
    if (tumbado) _polo.set(0, 1, 0.3 + S.pieC[2] * 2).applyQuaternion(R.caida.getWorldQuaternion(_q));
    ik2(_S, _T, L_MUSLO, L_PIERNA, _polo, p.E, p.F);
    orientarHueso(p.muslo, _S, p.E, _polo);
    orientarHueso(p.pierna, p.E, p.F, _frente.copy(_polo).negate());
    // muslo: el tubo va de la cadera a la rodilla con +Y; la pernera cuelga desde la cadera
    p.bota.position.copy(p.F); p.bota.position.y -= Y_TOBILLO * (tumbado ? 0 : 1);
    if (tumbado) { p.bota.quaternion.copy(R.caida.getWorldQuaternion(_q)); p.bota.position.copy(p.F).addScaledVector(_v.set(0, -Y_TOBILLO, 0).applyQuaternion(_q), 1); }
    else {
      p.bota.rotation.set(0, p.yaw + p.s * 0.25 * (L === 'D' ? 1.6 : 0.6), 0);
      if (fijos) {
        // con los pies fijados, la bota sigue a la espinilla (de rodillas apoya la punta)
        _dir.subVectors(p.E, p.F).normalize();
        _q.setFromUnitVectors(ARRIBA, _dir);
        _qb.copy(_q).multiply(p.bota.quaternion);
        p.bota.quaternion.slerp(_qb, clamp(S.piesW * suave(0.25, 0.9, 1 - _dir.y), 0, 1));
      }
      p.bota.position.copy(p.F).addScaledVector(_v.set(0, -Y_TOBILLO, 0).applyQuaternion(p.bota.quaternion), 1);
    }
  }
  // ---------- cara: hinchazón, párpados, boca, ojos ----------
  for (let i = 0; i < 12; i++) R.hinchazon[i] += (R.hinchazonObj[i] - R.hinchazon[i]) * Math.min(1, dt * 1.2);
  import_aplicar(R);
  R.parpadeo = Math.max(0, R.parpadeo - dt * 9);
  R.proxParpadeo -= dt;
  if (R.proxParpadeo <= 0) { R.parpadeo = 1; R.proxParpadeo = 1.5 + Math.random() * 4; }
  R.gesto = Math.max(0, R.gesto - dt * 2.5);
  R.mueca = Math.max(0, R.mueca - dt * 1.4); R.dientes = Math.max(0, R.dientes - dt * 1.6); R.bocaDolor = Math.max(0, R.bocaDolor - dt * 1.5);
  cab.u.uMueca.value = clamp(R.mueca, 0, 1);
  cab.u.uLab.value = clamp(R.dientes, 0, 1) * (1 - clamp(P.boca * 3, 0, 1));
  const parp = Math.sin(Math.min(1, R.parpadeo) * Math.PI);
  const cierreI = clamp((R.hinchazon[4] - 0.002) / 0.008, 0, 0.85) + clamp(R.hinchazon[0] / 0.04, 0, 0.12);
  const cierreD = clamp((R.hinchazon[5] - 0.002) / 0.008, 0, 0.85) + clamp(R.hinchazon[1] / 0.04, 0, 0.12);
  const base = 1 - 0.25 * (P.cansancio || 0) - 0.5 * R.gesto - 0.7 * P.flojo - 0.95 * clamp(R.mueca * 1.3, 0, 1);
  cab.u.uOjo.value.set(clamp((base - parp) * (1 - cierreI), 0, 1), clamp((base - parp) * (1 - cierreD), 0, 1));
  cab.u.uJaw.value = clamp(P.boca, 0, 1) * 0.28;
  // ojos miran al jugador; con el párpado cerrado el globo se hunde para no asomar por la piel
  cab.ojos.forEach((o, i) => { o.lookAt(P.mira); o.position.z = o.userData.z0 - 0.0055 * (1 - clamp((i ? cab.u.uOjo.value.y : cab.u.uOjo.value.x) * 2.5, 0, 1)); });
  // matrices de colisión de la cabeza
  R.cabezaInvPrev.copy(R.cabezaInv);
  cab.grupo.updateMatrixWorld(true);
  R.cabezaMatriz.copy(cab.grupo.matrixWorld); R.cabezaInv.copy(R.cabezaMatriz).invert();
  const cp = _v.setFromMatrixPosition(R.cabezaMatriz);
  if (dt > 0) R.cabezaVel.subVectors(cp, R._cabPrev).divideScalar(dt);
  R._cabPrev.copy(cp);
  // pintor de daños
  R.danos.actualizar(dt, t);
}

function import_aplicar(R) {
  const u = R.cab.u, h = R.hinchazon;
  u.uH0.value.set(h[0], h[1], h[2], h[3]); u.uH1.value.set(h[4], h[5], h[6], h[7]); u.uH2.value.set(h[8], h[9], h[10], h[11]);
}

function angDif(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

/** Impulso en la cabeza: J (N·s, mundo) aplicado en un punto. Gira la cabeza (latigazo) y algo el pecho. */
function impulsoCabeza(R, punto, J) {
  // a espacio local de la base (para separar cabeceo/giro/alabeo)
  const inv = _m.copy(R.base.matrixWorld).invert();
  const jl = _v.copy(J).transformDirection(inv).multiplyScalar(J.length());
  const piv = R.nuca.getWorldPosition(_w); const r = _S.subVectors(punto, piv).transformDirection(inv).multiplyScalar(_S.subVectors(punto, piv).length());
  const tau = _T.crossVectors(r, jl);           // momento angular (local)
  const I = 0.035;                               // inercia efectiva cabeza+cuello (kg·m²)
  R.muelleCabeza.v.x += tau.x / I; R.muelleCabeza.v.y += tau.y / I; R.muelleCabeza.v.z += tau.z / I;
  // los ganchos hacen girar la cara más de lo que da el brazo de palanca puro (la mandíbula es una palanca larga)
  R.muelleCabeza.v.y += tau.y / I * 0.6;
  R.muelleCabeza.v.clampLength(0, 26);
  impulsoPecho(R, J, 0.35);
}
function impulsoPecho(R, J, f = 1) {
  const inv = _m.copy(R.base.matrixWorld).invert();
  const jl = _v.copy(J).transformDirection(inv).multiplyScalar(J.length() * f);
  R.muellePecho.v.x += jl.z * 0.9; R.muellePecho.v.z += -jl.x * 0.7; R.muellePecho.v.y += jl.x * 0.4;
}
