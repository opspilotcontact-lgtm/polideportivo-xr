// La bolera: pista de madera barnizada (tablas, flechas, aceite en la rugosidad), canaletas, cubierta
// de bolos, foso con cortina, máquina (barredora y colocador), retorno de bola y, en RV, la sala con
// pistas vecinas, techo con luces, pantallas y moqueta. En RM la sala solo se ve a través del portal.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { M, posicionesBolos } from './medidas.js';
import { geometriaBolo } from './modelos.js';

// ---------- texturas ----------
const cacheTex = new Map();
function texturaTablas(entorno, { clave, base, variacion = 22, largoPx = 1024, semilla = 3 }) {
  if (cacheTex.has(clave)) return cacheTex.get(clave).clone();
  const W = 512, H = largoPx, n = entorno.ruido2D(semilla), n2 = entorno.ruido2D(semilla + 11);
  const tex = entorno.texturaLienzo(W, H, (g) => {
    const img = g.createImageData(W, H), d = img.data;
    const tonos = [], juntas = [];
    for (let b = 0; b < M.tablas; b++) {
      const k = (Math.sin(b * 12.9898 + semilla) * 43758.5453) % 1;
      tonos.push(base.map((c, i) => c + (Math.abs(k) - 0.5) * variacion * (i === 2 ? 0.7 : 1)));
      juntas.push(Math.floor(Math.abs((Math.sin(b * 78.233 + semilla * 3) * 12345.678) % 1) * H));
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const bf = x / W * M.tablas, b = Math.floor(bf), fx = bf - b;
      const veta = n(bf * 2.3, y / H * 9, 3), fina = n2(bf * 9, y / H * 70, 2);
      let f = 0.86 + 0.22 * veta + 0.08 * fina;
      if (fx < 0.045 || fx > 0.955) f *= 0.72;                    // junta entre tablas
      if (Math.abs(y - juntas[b]) < 1.2) f *= 0.8;                // junta a tope
      const t = tonos[b], i = (y * W + x) * 4;
      d[i] = Math.min(255, t[0] * f); d[i + 1] = Math.min(255, t[1] * f); d[i + 2] = Math.min(255, t[2] * f); d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  cacheTex.set(clave, tex);
  return tex.clone();
}

/** Rugosidad a lo largo de la pista: el aceite brilla más que el tramo seco del final. */
function texturaAceite(entorno, largo, aceite) {
  return entorno.texturaLienzo(4, 512, (g, w, h) => {
    for (let r = 0; r < h; r++) {
      const d = (1 - (r + 0.5) / h) * largo;
      const t = THREE.MathUtils.smoothstep(d, aceite - 1.5, aceite + 0.5);
      const v = Math.round((0.35 + 0.45 * t + (d < 0.5 ? 0.2 : 0)) * 255);
      g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, r, w, 1);
    }
  }, { color: false });
}

function texturaMoqueta(entorno) {
  return entorno.texturaLienzo(512, 512, (g, w, h) => {
    g.fillStyle = '#141028'; g.fillRect(0, 0, w, h);
    const cols = ['#3b2a8a', '#0e6e8c', '#8a2a6b', '#c49a2a'];
    let s = 9;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 260; i++) {
      g.fillStyle = cols[i % 4]; g.globalAlpha = 0.55;
      const x = rnd() * w, y = rnd() * h, r = 3 + rnd() * 9;
      if (i % 3 === 0) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
      else { g.save(); g.translate(x, y); g.rotate(rnd() * 6); g.fillRect(-r, -1.5, r * 2, 3); g.restore(); }
    }
    g.globalAlpha = 1;
  }, { repetir: [10, 4] });
}

function texturaFriso(entorno) {
  return entorno.texturaLienzo(1024, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0f1530'); gr.addColorStop(1, '#1d1036');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.lineWidth = 5;
    for (let k = 0; k < 7; k++) {
      g.strokeStyle = ['#2fd0ff', '#ff4fa8', '#ffd23f'][k % 3]; g.globalAlpha = 0.75;
      g.beginPath();
      for (let x = 0; x <= w; x += 8) { const y = h * (0.25 + 0.08 * k) + Math.sin(x / w * Math.PI * 4 + k) * 22; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    g.globalAlpha = 1;
  }, { repetir: [3, 1] });
}

// ---------- geometrías ----------
function plano(ancho, largo, x, y, d0) {
  const g = new THREE.PlaneGeometry(ancho, largo); g.rotateX(-Math.PI / 2); g.translate(x, y, -(d0 + largo / 2));
  return g;
}
function caja(w, h, l, x, y, d0) { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y + h / 2, -(d0 + l / 2)); return g; }

/** Canaleta: medio tubo de ancho w y profundidad p, de d0 a d1, con su borde interior en x0. lado ±1. */
export function geometriaCanaleta(x0, lado, d0, d1, segLargo = 20, segAncho = 12) {
  const w = M.anchoCanaleta, p = M.profCanaleta;
  const pos = [], idx = [], uv = [];
  for (let j = 0; j <= segLargo; j++) {
    const z = -(d0 + (d1 - d0) * j / segLargo);
    for (let i = 0; i <= segAncho; i++) {
      const u = i / segAncho, xl = u * w, t = (xl - w / 2) / (w / 2);
      pos.push(x0 + lado * xl, -p * Math.sqrt(Math.max(0, 1 - t * t)), z); uv.push(u, j / segLargo);
    }
  }
  for (let j = 0; j < segLargo; j++) for (let i = 0; i < segAncho; i++) {
    const a = j * (segAncho + 1) + i, b = a + 1, c = a + segAncho + 1, d = c + 1;
    if (lado > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function flechasYPuntos(L) {
  const gs = [];
  const tabla = M.anchoPista / M.tablas;
  const xTabla = b => M.mitad - (b - 0.5) * tabla;        // tabla 1 a la derecha (diestro)
  for (let k = 0; k < 7; k++) {
    const b = 5 + 5 * k, d = 4.88 - Math.abs(k - 3) * 0.305;
    const s = new THREE.Shape(); s.moveTo(-tabla * 0.45, 0); s.lineTo(tabla * 0.45, 0); s.lineTo(0, 0.17); s.closePath();
    const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2); g.translate(xTabla(b), 0.0012, -d);
    gs.push(g);
  }
  for (const b of [3, 5, 8, 11, 14, 26, 29, 32, 35, 37]) {
    const g = new THREE.CircleGeometry(0.0085, 12); g.rotateX(-Math.PI / 2); g.translate(xTabla(b), 0.0012, -2.13); gs.push(g);
  }
  // línea de falta
  gs.push(plano(M.anchoPista + 2 * M.anchoCanaleta, 0.0095, 0, 0.0012, -0.005));
  // marcas de los puntos de bolo en la cubierta
  for (const p of posicionesBolos(L)) { const g = new THREE.RingGeometry(0.026, 0.03, 20); g.rotateX(-Math.PI / 2); g.translate(p.x, 0.0012, p.z); gs.push(g); }
  return mergeGeometries(gs.map(g => g.toNonIndexed ? (g.index ? g.toNonIndexed() : g) : g).map(g => { for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k); return g; }));
}

/**
 * Construye la pista y su entorno.
 * opts: { L (m hasta el bolo 1), aceite (m), modo: 'vr'|'ar'|'pc', portal: d del portal (solo RM) | null, corta: bool }
 * Devuelve { grupo, barredora, colocador, retorno, tabla: Object3D para el marcador, materiales, iluminacion(cosmico), luzSombra }
 */
export function construirBolera(ctx, opts) {
  const { entorno, renderer } = ctx;
  const { L, aceite, modo, portal = null, corta = false } = opts;
  const rv = modo !== 'ar';
  const grupo = new THREE.Group(); grupo.name = 'bolera';
  const finCubierta = L + 3 * M.filaBolos + 0.075;              // borde del foso
  const largoPista = L - 0.45;                                    // empieza la cubierta 45 cm antes del bolo 1
  const mats = {};
  const neones = [];

  // ---- pista (madera barnizada) ----
  const texPista = texturaTablas(entorno, { clave: 'pino', base: [196, 150, 98], semilla: 3 });
  texPista.repeat.set(1, largoPista / 4.5);
  mats.pista = new THREE.MeshStandardMaterial({ map: texPista, roughnessMap: texturaAceite(entorno, largoPista, aceite), roughness: 0.22, metalness: 0, envMapIntensity: 1.1 });
  const pista = new THREE.Mesh(plano(M.anchoPista, largoPista, 0, 0, 0), mats.pista);
  pista.receiveShadow = true; pista.name = 'pista'; grupo.add(pista);

  const texCub = texturaTablas(entorno, { clave: 'arce', base: [222, 186, 138], semilla: 8, variacion: 14 });
  texCub.repeat.set(1, 0.3);
  mats.cubierta = new THREE.MeshStandardMaterial({ map: texCub, roughness: 0.2, envMapIntensity: 1.1 });
  const cubierta = new THREE.Mesh(plano(M.anchoPista, finCubierta - largoPista, 0, 0, largoPista), mats.cubierta);
  cubierta.receiveShadow = true; grupo.add(cubierta);

  mats.marcas = new THREE.MeshStandardMaterial({ color: '#3a1410', roughness: 0.25, emissive: new THREE.Color('#39ff88'), emissiveIntensity: 0, polygonOffset: true, polygonOffsetFactor: -2 });
  const marcas = new THREE.Mesh(flechasYPuntos(L), mats.marcas); marcas.receiveShadow = true; grupo.add(marcas);

  // ---- canaletas ----
  mats.canaleta = new THREE.MeshStandardMaterial({ color: '#23252c', roughness: 0.32, metalness: 0.55, side: THREE.DoubleSide });
  const geoCan = mergeGeometries([geometriaCanaleta(M.mitad, 1, 0, finCubierta), geometriaCanaleta(-M.mitad, -1, 0, finCubierta)]);
  const canaletas = new THREE.Mesh(geoCan, mats.canaleta); canaletas.receiveShadow = true; grupo.add(canaletas);

  // ---- separadores (capping), parachoques laterales (kickbacks), foso y cortina ----
  mats.oscuro = new THREE.MeshStandardMaterial({ color: '#15161b', roughness: 0.55, metalness: 0.2 });
  mats.lateral = new THREE.MeshStandardMaterial({ color: '#1b1d26', roughness: 0.4, metalness: 0.3 });
  const anchoSep = !corta ? (M.entreCalles - 2 * M.borde) / 2 : 0.07;
  const geosOsc = [
    caja(anchoSep, 0.035, finCubierta - 0.6, M.borde + anchoSep / 2, -0.005, 0),
    caja(anchoSep, 0.035, finCubierta - 0.6, -M.borde - anchoSep / 2, -0.005, 0),
    // foso: suelo, frente y fondo
    caja(2 * M.borde, 0.04, 1.2, 0, -0.30, finCubierta),
    caja(2 * M.borde, 0.27, 0.03, 0, -0.27, finCubierta),
    caja(2 * M.borde + 0.1, 1.25, 0.06, 0, -0.30, finCubierta + 1.2),
  ];
  grupo.add(new THREE.Mesh(mergeGeometries(geosOsc), mats.oscuro));
  const geoKick = mergeGeometries([
    caja(0.05, 0.75, finCubierta + 1.2 - (L - 0.7), M.borde + 0.025, -0.3, L - 0.7),
    caja(0.05, 0.75, finCubierta + 1.2 - (L - 0.7), -M.borde - 0.025, -0.3, L - 0.7),
  ]);
  const kick = new THREE.Mesh(geoKick, mats.lateral); kick.receiveShadow = true; grupo.add(kick);
  // cortina (tela con pliegues)
  {
    const g = new THREE.PlaneGeometry(2 * M.borde, 1.0, 48, 4);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 40) * 0.015);
    g.computeVertexNormals(); g.translate(0, 0.25, -(finCubierta + 0.75));
    mats.cortina = new THREE.MeshStandardMaterial({ color: '#08080b', roughness: 0.95, side: THREE.DoubleSide });
    grupo.add(new THREE.Mesh(g, mats.cortina));
  }

  // ---- máquina: carcasa (masking), barredora y colocador ----
  const maquina = new THREE.Group(); maquina.name = 'maquina'; grupo.add(maquina);
  const anchoMasc = !corta ? M.entreCalles : 2 * M.borde + 0.12;
  mats.friso = new THREE.MeshStandardMaterial({ map: texturaFriso(entorno), roughness: 0.6, emissive: new THREE.Color('#ffffff'), emissiveMap: null, emissiveIntensity: 0 });
  mats.friso.emissiveMap = mats.friso.map;
  const altoBase = 0.82, dMasc = L - 0.85;
  maquina.add(new THREE.Mesh(caja(anchoMasc, 1.5, 0.08, 0, altoBase, dMasc), [mats.oscuro, mats.oscuro, mats.oscuro, mats.oscuro, mats.friso, mats.oscuro]));
  maquina.add(new THREE.Mesh(mergeGeometries([
    caja(anchoMasc, 0.05, finCubierta + 1.2 - dMasc, 0, altoBase + 0.2, dMasc),    // techo interior
  ]), mats.oscuro));
  // tira de luz bajo la carcasa (ilumina los bolos)
  mats.tira = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff3dc').multiplyScalar(2.2) });
  maquina.add(new THREE.Mesh(caja(2 * M.borde, 0.02, 0.05, 0, altoBase - 0.02, dMasc - 0.04), mats.tira));
  // barredora
  mats.metal = new THREE.MeshStandardMaterial({ color: '#8d939c', roughness: 0.35, metalness: 0.85 });
  const barredora = new THREE.Mesh(new THREE.BoxGeometry(2 * M.mitad + 0.12, 0.13, 0.025), mats.metal);
  barredora.castShadow = true; barredora.name = 'barredora';
  barredora.userData.reposo = new THREE.Vector3(0, 0.75, -(L - 0.55));
  barredora.position.copy(barredora.userData.reposo);
  maquina.add(barredora);
  // colocador: mesa con diez copas
  const colocador = new THREE.Group(); colocador.name = 'colocador';
  {
    const L3 = 3 * M.filaBolos;
    const placa = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.04, L3 + 0.35), mats.oscuro);
    placa.position.set(0, 0.07, -(L + L3 / 2));
    colocador.add(placa);
    const copas = [];
    for (const p of posicionesBolos(L)) { const g = new THREE.CylinderGeometry(0.05, 0.06, 0.07, 14, 1, true); g.translate(p.x, 0.015, p.z); copas.push(g); }
    colocador.add(new THREE.Mesh(mergeGeometries(copas), mats.metal));
  }
  colocador.userData.alto = 0.95;            // altura de reposo (base de las copas sobre la cubierta)
  colocador.position.y = colocador.userData.alto;
  maquina.add(colocador);

  // ---- retorno de bola (junto al jugador, a la derecha) ----
  const retorno = new THREE.Group(); retorno.name = 'retorno';
  const xRet = rv && !corta ? M.entreCalles / 2 : M.borde + 0.32;
  {
    mats.retorno = new THREE.MeshStandardMaterial({ color: '#2a2f3d', roughness: 0.3, metalness: 0.4 });
    mats.capota = new THREE.MeshPhysicalMaterial({ color: '#3a4f9a', roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.1, emissive: new THREE.Color('#38e1ff'), emissiveIntensity: 0 });
    const base = new THREE.Mesh(caja(0.32, 0.66, 1.0, xRet, 0, -1.55), mats.retorno);
    base.castShadow = true; base.receiveShadow = true; retorno.add(base);
    const capota = new THREE.Mesh(new THREE.SphereGeometry(0.22, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), mats.capota);
    capota.scale.set(1, 0.9, 1.2); capota.position.set(xRet, 0.66, 0.65); capota.castShadow = true; retorno.add(capota);
    const railes = [];
    for (const s of [-1, 1]) { const g = new THREE.CylinderGeometry(0.012, 0.012, 0.95, 10); g.rotateX(Math.PI / 2); g.translate(xRet + s * 0.065, 0.71, 1.02); railes.push(g); }
    retorno.add(new THREE.Mesh(mergeGeometries(railes), mats.metal));
  }
  retorno.userData.salida = new THREE.Vector3(xRet, 0.66 + M.radioBola * 0.6, 0.62);
  retorno.userData.reposo = new THREE.Vector3(xRet, 0.71 + 0.03 + Math.sqrt(M.radioBola ** 2 - 0.065 ** 2) - 0.012, 1.3);
  grupo.add(retorno);

  // ---- luces ----
  const centroZ = -(L / 2);
  const luz = entorno.luzConSombra({ intensidad: 2.4, desde: [0.6, 9, centroZ + 3.5], hacia: [0, 0, centroZ], caja: 1, mapa: 2048 });
  const cs = luz.shadow.camera;
  cs.up.set(0, 0, -1);
  cs.left = -1.3; cs.right = 1.3; cs.top = L / 2 + 3.5; cs.bottom = -(L / 2 + 3.5); cs.far = 20; cs.updateProjectionMatrix();
  luz.shadow.bias = -0.0006; luz.shadow.normalBias = 0.015;
  grupo.add(luz, luz.target);
  const hemi = new THREE.HemisphereLight('#ffe7c8', '#2a1c12', rv ? 0.55 : 0.35);
  grupo.add(hemi);
  const foco = new THREE.SpotLight('#fff1dd', rv ? 26 : 14, 4, 0.7, 0.6, 1.6);
  foco.position.set(0, altoBase - 0.05, -(dMasc - 0.1)); foco.target.position.set(0, 0, -(L + 0.4));
  grupo.add(foco, foco.target);

  // ---- sala (RV) o sala tras el portal (RM, recortada por el plano del portal) ----
  const sala = new THREE.Group(); sala.name = 'sala'; grupo.add(sala);
  const recortes = [];
  if (!corta) construirSala(ctx, sala, { L, finCubierta, rv, mats, neones, pista, cubierta, canaletas, marcas, kick, maquina, retorno, dMin: rv ? -9 : portal + 0.06 });
  if (!rv && !corta) {
    // portal: plano con agujero que solo escribe profundidad (oculta la sala salvo por la abertura)
    const ancho = 2 * M.borde + 0.5, alto = 2.3;
    const s = new THREE.Shape(); s.moveTo(-40, -10); s.lineTo(40, -10); s.lineTo(40, 25); s.lineTo(-40, 25); s.closePath();
    const h = new THREE.Path(); h.moveTo(-ancho / 2, 0); h.lineTo(-ancho / 2, alto); h.lineTo(ancho / 2, alto); h.lineTo(ancho / 2, 0); h.closePath();
    s.holes.push(h);
    const oc = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true }));
    oc.position.z = -portal; oc.renderOrder = -100; oc.name = 'oclusorPortal';
    grupo.add(oc);
    // marco luminoso
    mats.marco = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a0').multiplyScalar(1.6) });
    const m = 0.035;
    const marco = new THREE.Mesh(mergeGeometries([
      caja(m, alto + m, m, -ancho / 2 - m / 2, 0, portal - m / 2), caja(m, alto + m, m, ancho / 2 + m / 2, 0, portal - m / 2),
      caja(ancho + 2 * m, m, m, 0, alto, portal - m / 2),
    ]), mats.marco);
    grupo.add(marco);
    neones.push({ mat: mats.marco, normal: new THREE.Color('#ffd9a0').multiplyScalar(1.6), cosmico: new THREE.Color('#c45cff').multiplyScalar(2) });
    // la sala de más allá del portal se recorta en el plano del portal (lo de delante no debe tapar tu salón)
    recortes.push(new THREE.Plane(new THREE.Vector3(0, 0, -1), -portal));
  }
  // neón de las canaletas (cósmico)
  {
    mats.neonCan = new THREE.MeshBasicMaterial({ color: new THREE.Color('#00e5ff').multiplyScalar(2) });
    const g = mergeGeometries([caja(0.012, 0.012, finCubierta - 0.3, M.borde + 0.004, 0.025, 0.2), caja(0.012, 0.012, finCubierta - 0.3, -M.borde - 0.004, 0.025, 0.2)]);
    const neon = new THREE.Mesh(g, mats.neonCan); neon.visible = false; neon.name = 'neonCanaletas'; grupo.add(neon);
    neones.push({ obj: neon });
  }

  /** Recorta la sala con el plano del portal (planos en coordenadas de mundo: llamar tras colocar el grupo). */
  function actualizarRecortes() {
    if (!recortes.length) return;
    grupo.updateMatrixWorld(true);
    const mundo = recortes.map(p => p.clone().applyMatrix4(grupo.matrixWorld));
    sala.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.clippingPlanes = mundo; });
  }

  let cosmico = false;
  function iluminacion(c) {
    cosmico = c;
    hemi.intensity = c ? 0.12 : (rv ? 0.55 : 0.35);
    hemi.color.set(c ? '#6b3cff' : '#ffe7c8');
    luz.intensity = c ? 0.5 : 2.4; luz.color.set(c ? '#7a4dff' : '#fff4e6');
    foco.intensity = c ? 6 : (rv ? 26 : 14); foco.color.set(c ? '#8a5cff' : '#fff1dd');
    mats.pista.envMapIntensity = mats.cubierta.envMapIntensity = c ? 0.35 : 1.1;
    mats.marcas.emissiveIntensity = c ? 2.2 : 0;
    mats.friso.emissiveIntensity = c ? 1.3 : 0.12;
    mats.capota.emissiveIntensity = c ? 1.2 : 0;
    mats.tira.color.set(c ? '#7b3cff' : '#fff3dc').multiplyScalar(2.2);
    for (const n of neones) {
      if (n.obj) n.obj.visible = c;
      if (n.mat && n.normal) n.mat.color.copy(c ? n.cosmico : n.normal);
    }
    sala.traverse(o => { if (o.userData.alCambiarLuz) o.userData.alCambiarLuz(c); });
  }

  return { grupo, barredora, colocador, retorno, maquina, mats, luz, hemi, iluminacion, actualizarRecortes, finCubierta, largoPista, get cosmico() { return cosmico; } };
}

/** Pistas vecinas, suelo del área de lanzamiento, moqueta, paredes, techo con luces y pantallas. */
function construirSala(ctx, sala, o) {
  const { entorno } = ctx;
  const { L, finCubierta, rv, mats, neones, pista, cubierta, canaletas, marcas, kick, maquina, retorno, dMin } = o;
  const n = 2, anchoSala = (2 * n + 1) * M.entreCalles + 1.6, xPared = anchoSala / 2;
  const fondoSala = finCubierta + 1.4, techo = 3.5;
  // pistas vecinas (comparten geometrías y materiales; bolos decorativos instanciados)
  const geoBolo = geometriaBolo();
  const matBoloDeco = new THREE.MeshPhysicalMaterial({ color: '#f4f1ea', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  const bolosDeco = new THREE.InstancedMesh(geoBolo, matBoloDeco, 4 * n * 10);
  bolosDeco.castShadow = false;
  bolosDeco.userData.alCambiarLuz = c => { matBoloDeco.emissive.set('#9fc8ff'); matBoloDeco.emissiveIntensity = c ? 0.55 : 0; };
  let ib = 0;
  const seps = [];
  const m4 = new THREE.Matrix4();
  for (let k = -n; k <= n; k++) {
    if (k === 0) continue;
    const x = k * M.entreCalles;
    for (const src of [pista, cubierta, canaletas, marcas, kick]) { const c = src.clone(); c.position.x = x; c.castShadow = false; sala.add(c); }
    const mq = maquina.clone(true); mq.position.x = x; sala.add(mq);
    for (const p of posicionesBolos(L)) { m4.makeTranslation(x + p.x, 0, p.z); bolosDeco.setMatrixAt(ib++, m4); }
    // separadores de las vecinas (el grupo principal solo trae los suyos)
    const as = (M.entreCalles - 2 * M.borde) / 2;
    for (const s of [-1, 1]) seps.push(caja(as, 0.035, finCubierta - 0.6, x + s * (M.borde + as / 2), -0.005, 0));
    if (k % 2 === 1 || k === -1) { const r = retorno.clone(true); r.position.x = x; if (rv) sala.add(r); }
  }
  sala.add(new THREE.Mesh(mergeGeometries(seps), mats.oscuro));
  bolosDeco.count = ib; bolosDeco.instanceMatrix.needsUpdate = true;
  sala.add(bolosDeco);

  // suelos: zona de lanzamiento de madera (solo RV) y moqueta detrás
  const d0 = Math.max(dMin ?? -9, -9);
  if (rv) {
    const texApp = texturaTablas(entorno, { clave: 'arce', base: [222, 186, 138], semilla: 8, variacion: 14 });
    texApp.repeat.set((2 * n + 1) * M.entreCalles / M.anchoPista, 4.6 / 4.5);
    const matApp = new THREE.MeshStandardMaterial({ map: texApp, roughness: 0.18, envMapIntensity: 1 });
    const app = new THREE.Mesh(plano((2 * n + 1) * M.entreCalles, 4.6, 0, 0.0, -4.6), matApp);
    app.receiveShadow = true; sala.add(app);
    // puntos guía del área de lanzamiento
    const pts = [];
    for (let k = -n; k <= n; k++) for (const d of [-2.0, -4.0]) for (const b of [-0.32, -0.16, 0, 0.16, 0.32]) { const g = new THREE.CircleGeometry(0.011, 10); g.rotateX(-Math.PI / 2); g.translate(k * M.entreCalles + b, 0.001, -d); pts.push(g); }
    sala.add(new THREE.Mesh(mergeGeometries(pts), mats.marcas));
    const moq = new THREE.Mesh(plano(anchoSala, 4.6, 0, -0.002, -9.2), new THREE.MeshStandardMaterial({ map: texturaMoqueta(entorno), roughness: 0.95 }));
    moq.receiveShadow = true; sala.add(moq);
    // sofás y mesas bajas
    const matSofa = new THREE.MeshStandardMaterial({ color: '#4b1f2e', roughness: 0.7 });
    const sofas = [];
    for (let k = -n; k <= n; k++) {
      sofas.push(caja(1.3, 0.42, 0.55, k * M.entreCalles, 0, -7.6), caja(1.3, 0.8, 0.18, k * M.entreCalles, 0, -8.15));
    }
    sala.add(new THREE.Mesh(mergeGeometries(sofas), matSofa));
  }
  // suelo bajo las pistas fuera de ellas (entre la pared y la primera pista)
  const matPared = new THREE.MeshStandardMaterial({ color: '#191a2c', roughness: 0.75 });
  const matTecho = new THREE.MeshStandardMaterial({ color: '#0d0d14', roughness: 0.9 });
  const largoSala = fondoSala - d0;
  const lateral = (n + 0.5) * M.entreCalles;
  const paredes = [
    caja(0.1, techo, largoSala, xPared + 0.05, 0, d0), caja(0.1, techo, largoSala, -xPared - 0.05, 0, d0),
    caja(anchoSala, techo, 0.1, 0, 0, fondoSala),
    caja(xPared - lateral, 0.02, largoSala, (xPared + lateral) / 2, -0.02, d0), caja(xPared - lateral, 0.02, largoSala, -(xPared + lateral) / 2, -0.02, d0),
  ];
  if (rv) paredes.push(caja(anchoSala, techo, 0.1, 0, 0, d0 - 0.1));
  sala.add(new THREE.Mesh(mergeGeometries(paredes), matPared));
  const geoTecho = plano(anchoSala, largoSala, 0, techo, d0); geoTecho.rotateZ(Math.PI); geoTecho.translate(0, 2 * techo, 0);
  sala.add(new THREE.Mesh(geoTecho, matTecho));
  // friso de la máquina que cubre toda la sala y pared sobre él
  sala.add(new THREE.Mesh(caja(anchoSala, techo - 2.3, 0.1, 0, 2.3, L - 0.95), matTecho));
  // luces del techo (tiras emisivas)
  const matLuz = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff0d6').multiplyScalar(2.4) });
  const tiras = [];
  for (let d = Math.ceil(d0 / 3) * 3; d < L - 2; d += 3) tiras.push(caja(anchoSala - 1, 0.04, 0.12, 0, techo - 0.05, d));
  const luces = new THREE.Mesh(mergeGeometries(tiras), matLuz);
  sala.add(luces);
  neones.push({ mat: matLuz, normal: new THREE.Color('#fff0d6').multiplyScalar(2.4), cosmico: new THREE.Color('#3a1cff').multiplyScalar(0.8) });
  // estrellas pintadas con pintura fluorescente (solo se ven con luz negra)
  {
    const n2 = 500, pos = new Float32Array(n2 * 3);
    for (let i = 0; i < n2; i++) {
      const lado = i % 3;
      if (lado === 0) pos.set([(Math.random() - 0.5) * (anchoSala - 0.4), techo - 0.06, -(d0 + Math.random() * largoSala)], i * 3);
      else pos.set([(lado === 1 ? 1 : -1) * (xPared - 0.02), 0.8 + Math.random() * (techo - 1), -(d0 + Math.random() * largoSala)], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const estrellas = new THREE.Points(g, new THREE.PointsMaterial({ color: '#9effff', size: 0.035, sizeAttenuation: true }));
    estrellas.visible = false; sala.add(estrellas); neones.push({ obj: estrellas });
  }
  // neón en los laterales de las pistas vecinas
  {
    const matNeon = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2fd0').multiplyScalar(2) });
    const gs = [];
    for (let k = -n; k <= n; k++) for (const s of [-1, 1]) gs.push(caja(0.012, 0.012, finCubierta - 0.3, k * M.entreCalles + s * (M.borde + 0.004), 0.025, Math.max(0.2, d0)));
    const neon = new THREE.Mesh(mergeGeometries(gs), matNeon); neon.visible = false; sala.add(neon); neones.push({ obj: neon });
  }
  // pantallas de las vecinas (marcadores decorativos)
  if (rv) {
    const tex = entorno.texturaLienzo(512, 128, (g, w, h) => {
      g.fillStyle = '#0b0f1c'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffb020'; g.font = '700 30px system-ui'; g.fillText('PISTA', 16, 40);
      g.fillStyle = '#cfd5e2'; g.font = '600 26px system-ui';
      for (let f = 0; f < 10; f++) { g.strokeStyle = 'rgba(255,255,255,.2)'; g.strokeRect(16 + f * 48, 56, 44, 56); g.fillText(String(Math.floor(Math.random() * 9)), 30 + f * 48, 98); }
    });
    const matPant = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    for (let k = -n; k <= n; k++) {
      if (k === 0) continue;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.38), matPant); p.position.set(k * M.entreCalles, 2.45, -2.5); sala.add(p);
    }
    const carc = [];
    for (let k = -n; k <= n; k++) carc.push(caja(1.62, 0.5, 0.06, k * M.entreCalles, 2.2, 2.46 + 0.035));
    sala.add(new THREE.Mesh(mergeGeometries(carc), mats.oscuro));
  }
  void neones; void lateral;
}
