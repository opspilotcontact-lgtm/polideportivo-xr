// Parque temático de RV: suelo, caminos, plaza central con su pieza estrella, vegetación o neones y
// decorado en las celdas bloqueadas. Todo fusionado por material (pocas llamadas de dibujo).
import * as THREE from 'three';
import { Lote } from './geometria.js';

const c3 = h => new THREE.Color(h);

function texSuelo(entorno, tema) {
  const N = 512, r = entorno.ruido2D(77, 16), f = entorno.ruido2D(78, 64);
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(N, N);
  const base = tema === 'jardin' ? c3('#4f8a2c') : tema === 'neon' ? c3('#07060f') : c3('#d9a86a');
  const alt = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, g = r(x / N * 16, y / N * 16, 4), h = f(x / N * 64, y / N * 64, 2);
    let k = 0.75 + 0.35 * g + 0.15 * h;
    if (tema === 'jardin') k *= 0.9 + 0.2 * Math.abs(Math.sin((x + h * 30) * 0.9)) ** 8;
    if (tema === 'desierto') k *= 0.92 + 0.1 * Math.sin((y / N * 6 + g * 1.5) * Math.PI * 2);
    img.data[i * 4] = Math.min(255, base.r * 255 * k); img.data[i * 4 + 1] = Math.min(255, base.g * 255 * k); img.data[i * 4 + 2] = Math.min(255, base.b * 255 * k); img.data[i * 4 + 3] = 255;
    alt[i] = tema === 'jardin' ? h : g * 0.5 + h * 0.5;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(40, 40); t.anisotropy = 8;
  const n = entorno.normalDesdeAltura(alt, N, N, tema === 'jardin' ? 3 : 1.5, { repetir: [40, 40] });
  return { t, n };
}
function texRejillaNeon() {
  const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, N, N);
  c.strokeStyle = '#6a2cff'; c.lineWidth = 3; c.strokeRect(0, 0, N, N);
  c.strokeStyle = '#2a1166'; c.lineWidth = 1; c.beginPath(); c.moveTo(N / 2, 0); c.lineTo(N / 2, N); c.moveTo(0, N / 2); c.lineTo(N, N / 2); c.stroke();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(70, 70); t.anisotropy = 8;
  return t;
}

/**
 * regiones: [{ rej, centro, yaw }] parcelas de los hoyos. Devuelve { grupo, animar(t), liberar() }.
 */
export function construirParque({ entorno, tema, regiones, M, azar, radio }) {
  const grupo = new THREE.Group(); grupo.name = 'parque';
  const lotes = new Map();
  const mats = {};
  const poner = (mat, g, m, color = null) => { if (!lotes.has(mat)) lotes.set(mat, new Lote()); lotes.get(mat).agregar(g, m, color); };
  const mx = (x, y, z, ry = 0, s = 1, sy = null) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(s, sy ?? s, s));

  // suelo
  const st = texSuelo(entorno, tema);
  mats.suelo = new THREE.MeshStandardMaterial({ map: st.t, normalMap: st.n, roughness: tema === 'neon' ? 0.5 : 0.95, metalness: tema === 'neon' ? 0.3 : 0 });
  if (tema === 'neon') { mats.suelo.emissiveMap = texRejillaNeon(); mats.suelo.emissive = c3('#ffffff'); mats.suelo.emissiveIntensity = 1.2; }
  const gs = new THREE.CircleGeometry(80, 96); gs.rotateX(-Math.PI / 2);
  if (tema === 'desierto') { // dunas lejos de la zona de juego
    const p = gs.attributes.position, r = entorno.ruido2D(5, 0);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), d = Math.hypot(x, z); const k = Math.max(0, Math.min(1, (d - radio - 10) / 15)); p.setY(i, k * (r(x * 0.05, z * 0.05, 3) * 6 - 1)); }
    gs.computeVertexNormals();
  }
  const suelo = new THREE.Mesh(gs, mats.suelo); suelo.receiveShadow = true; suelo.position.y = -0.002; grupo.add(suelo);

  // caminos: anillo exterior e interior y plaza
  mats.camino = new THREE.MeshStandardMaterial({ color: tema === 'jardin' ? '#cbbd9f' : tema === 'neon' ? '#16122e' : '#e8cf9c', roughness: 0.9, metalness: tema === 'neon' ? 0.4 : 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  if (tema === 'neon') { mats.camino.emissive = c3('#2a0d55'); mats.camino.emissiveIntensity = 0.6; }
  const anillo = new THREE.RingGeometry(radio - 4.6, radio - 3.4, 96, 1); anillo.rotateX(-Math.PI / 2); poner('camino', anillo, mx(0, 0.002, 0));
  const plaza = new THREE.CircleGeometry(radio - 7.5, 64); plaza.rotateX(-Math.PI / 2); poner('camino', plaza, mx(0, 0.002, 0));

  const hoja = new THREE.IcosahedronGeometry(1, 1), tronco = new THREE.CylinderGeometry(0.08, 0.13, 1, 8);
  const esfera = new THREE.SphereGeometry(1, 10, 8), cil = new THREE.CylinderGeometry(1, 1, 1, 12), roca = new THREE.DodecahedronGeometry(1, 0);
  const libre = (x, z, margen = 1.2) => !regiones.some(rg => {
    const q = rg.rej.aRejilla(x, z);
    return q.u > -margen && q.v > -margen && q.u < rg.rej.cols * rg.rej.c + margen && q.v < rg.rej.filas * rg.rej.c + margen;
  });
  const verde = () => new THREE.Color().setHSL(0.27 + azar.rango(-0.04, 0.05), azar.rango(0.5, 0.7), azar.rango(0.12, 0.22));
  const arbol = (x, z, s) => {
    poner('tronco', tronco, mx(x, 0.5 * s * 1.6, z, 0, s, s * 1.6));
    for (let k = 0; k < 3; k++) poner('hoja', hoja, mx(x + azar.rango(-0.4, 0.4) * s, (1.6 + k * 0.45 + azar.rango(0, 0.3)) * s, z + azar.rango(-0.4, 0.4) * s, azar.r() * 6, s * azar.rango(0.7, 1.0)), verde());
  };
  const cactus = (x, z, s) => {
    const col = new THREE.Color().setHSL(0.3, 0.35, azar.rango(0.25, 0.33));
    poner('cactus', cil, mx(x, 1.1 * s, z, 0, 0.16 * s, 2.2 * s), col); poner('cactus', esfera, mx(x, 2.2 * s, z, 0, 0.16 * s), col);
    for (const sg of [-1, 1]) if (azar.prob(0.75)) {
      const h = azar.rango(0.8, 1.4) * s, ry = azar.r() * 6, dx = Math.cos(ry) * sg, dz = Math.sin(ry) * sg;
      poner('cactus', cil, mx(x + dx * 0.3 * s, h, z + dz * 0.3 * s, 0, 0.1 * s, 0.1 * s).multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(-dz, 0, dx).normalize(), Math.PI / 2)).multiply(new THREE.Matrix4().makeScale(1, 3, 1)), col);
      poner('cactus', cil, mx(x + dx * 0.45 * s, h + 0.35 * s, z + dz * 0.45 * s, 0, 0.1 * s, 0.75 * s), col);
      poner('cactus', esfera, mx(x + dx * 0.45 * s, h + 0.72 * s, z + dz * 0.45 * s, 0, 0.1 * s), col);
    }
  };
  const piedra = (x, z, s, col = '#9a7b5c') => poner('roca', roca, mx(x, 0.25 * s, z, azar.r() * 6, s, s * azar.rango(0.45, 0.8)), c3(col).multiplyScalar(azar.rango(0.8, 1.1)));
  const pilarNeon = (x, z, s, k) => {
    poner('oscuro', cil, mx(x, 1.3 * s, z, 0, 0.09 * s, 2.6 * s));
    for (let a = 0; a < 3; a++) poner('neon' + ((k + a) % 3), new THREE.TorusGeometry(0.13 * s, 0.018 * s, 6, 20).rotateX(Math.PI / 2), mx(x, (0.6 + a * 0.85) * s, z));
  };
  const palmeraNeon = (x, z, s, k) => {
    for (let a = 0; a < 6; a++) poner('oscuro', cil, mx(x + a * 0.04 * s, (0.3 + a * 0.5) * s, z, 0, (0.1 - a * 0.008) * s, 0.5 * s));
    const tope = new THREE.Vector3(x + 0.24 * s, 3.1 * s, z);
    for (let h = 0; h < 7; h++) {
      const a = h / 7 * Math.PI * 2, m = new THREE.Matrix4().compose(tope, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, -0.5)), new THREE.Vector3(1, 1, 1));
      poner('neon' + (k % 3), new THREE.BoxGeometry(1.4 * s, 0.03 * s, 0.12 * s).translate(0.7 * s, 0, 0), m);
    }
  };
  const flores = (x, z) => {
    for (let k = 0; k < 9; k++) poner('flor', esfera, mx(x + azar.rango(-0.35, 0.35), 0.06, z + azar.rango(-0.35, 0.35), 0, 0.045), new THREE.Color().setHSL(azar.elegir([0.0, 0.08, 0.14, 0.83, 0.6]), 0.8, 0.6));
    poner('hoja', esfera, mx(x, 0.03, z, 0, 0.42, 0.12), verde());
  };

  // vegetación / decorado repartido fuera de las parcelas
  const N = tema === 'neon' ? 34 : 70;
  for (let i = 0; i < N * 3 && i < 400; i++) {
    const a = azar.r() * Math.PI * 2, d = azar.elegir([azar.rango(3, radio - 8), azar.rango(radio - 3, radio + 12), azar.rango(radio + 4, radio + 22)]);
    const x = Math.sin(a) * d, z = -Math.cos(a) * d;
    if (!libre(x, z, 1.4) || Math.hypot(x, z) < 4.5) continue;
    if (Math.abs(Math.hypot(x, z) - (radio - 4)) < 1) continue;
    const s = azar.rango(0.8, 1.4);
    if (tema === 'jardin') { if (azar.prob(0.55)) arbol(x, z, s); else if (azar.prob(0.5)) flores(x, z); else poner('hoja', esfera, mx(x, 0.25 * s, z, 0, 0.5 * s, 0.35 * s), verde()); }
    else if (tema === 'desierto') { if (azar.prob(0.5)) cactus(x, z, s); else piedra(x, z, s * 0.7); }
    else { if (azar.prob(0.4)) palmeraNeon(x, z, s, i); else if (azar.prob(0.5)) pilarNeon(x, z, s * 0.8, i); }
  }
  // decorado de las celdas bloqueadas de cada parcela
  for (const rg of regiones) for (const d of rg.rej.decor) {
    const ce = rg.rej.centro(d.i, d.j), p = rg.rej.aMundo(ce.u, ce.v), s = rg.rej.c / 0.9;
    if (tema === 'jardin') { if (d.semilla % 2) arbol(p.x, p.z, 0.55 * s); else flores(p.x, p.z); }
    else if (tema === 'desierto') { if (d.semilla % 2) cactus(p.x, p.z, 0.45 * s); else piedra(p.x, p.z, 0.4 * s); }
    else pilarNeon(p.x, p.z, 0.5 * s, d.semilla);
  }
  // lejanías del desierto: mesetas rojas
  if (tema === 'desierto') for (let k = 0; k < 9; k++) {
    const a = azar.r() * Math.PI * 2, d = azar.rango(50, 68), w = azar.rango(5, 12), h = azar.rango(4, 11);
    poner('roca', cil, mx(Math.sin(a) * d, h / 2 - 1, -Math.cos(a) * d, 0, w, h), c3('#b65a32').multiplyScalar(azar.rango(0.8, 1.05)));
  }
  // farolas (jardín) alrededor del camino
  if (tema === 'jardin') for (let k = 0; k < 18; k++) {
    const a = (k + 0.5) / 18 * Math.PI * 2, d = radio - 3.2, x = Math.sin(a) * d, z = -Math.cos(a) * d;
    if (!libre(x, z, 0.3)) continue;
    poner('metalOscuro', cil, mx(x, 1.3, z, 0, 0.035, 2.6)); poner('bombilla', esfera, mx(x, 2.65, z, 0, 0.11));
  }

  // pieza central
  const animables = [];
  if (tema === 'jardin') {
    poner('piedraP', cil, mx(0, 0.25, 0, 0, 2.6, 0.5)); poner('piedraP', cil, mx(0, 0.9, 0, 0, 0.35, 1.3)); poner('piedraP', cil, mx(0, 1.6, 0, 0, 0.9, 0.12));
    const agua = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.45, 0.05, 48), M.agua); agua.position.y = 0.45; agua.receiveShadow = true; grupo.add(agua);
    const chorro = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.9, 12, 1, true), new THREE.MeshStandardMaterial({ color: '#dff4ff', transparent: true, opacity: 0.55, roughness: 0.1 }));
    chorro.position.y = 2.1; grupo.add(chorro); animables.push(t => { chorro.scale.y = 1 + 0.08 * Math.sin(t * 7); });
  } else if (tema === 'neon') {
    const nudo = new THREE.Mesh(new THREE.TorusKnotGeometry(1.1, 0.12, 160, 12, 2, 3), new THREE.MeshStandardMaterial({ color: '#111', emissive: c3('#ff2bd6'), emissiveIntensity: 2.2, metalness: 0.5, roughness: 0.3 }));
    nudo.position.y = 3; grupo.add(nudo);
    const aro = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.05, 8, 64), new THREE.MeshStandardMaterial({ color: '#111', emissive: c3('#00e5ff'), emissiveIntensity: 2.5 }));
    aro.rotation.x = Math.PI / 2; aro.position.y = 0.05; grupo.add(aro);
    poner('oscuro', cil, mx(0, 0.6, 0, 0, 0.5, 1.2));
    animables.push(t => { nudo.rotation.y = t * 0.4; nudo.rotation.x = Math.sin(t * 0.3) * 0.3; });
  } else {
    // arco de roca y oasis
    const arco = new THREE.TorusGeometry(2.2, 0.55, 10, 24, Math.PI);
    poner('roca', arco, mx(0, 0, -1.2, 0, 1, 1.25), c3('#c46a3b'));
    const agua = new THREE.Mesh(new THREE.CircleGeometry(1.8, 40).rotateX(-Math.PI / 2), M.agua); agua.position.set(0, 0.02, 1.2); grupo.add(agua);
    for (let k = 0; k < 3; k++) { const a = k * 2.1; piedra(Math.cos(a) * 2.2, 1.2 + Math.sin(a) * 2.2, 0.5); }
  }

  // materiales del parque
  mats.hoja = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.85 });
  mats.flor = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.6 });
  mats.tronco = new THREE.MeshStandardMaterial({ color: '#5b3d26', roughness: 0.95 });
  mats.cactus = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.75 });
  mats.roca = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.92, flatShading: true });
  mats.oscuro = new THREE.MeshStandardMaterial({ color: '#0d0d16', roughness: 0.3, metalness: 0.6 });
  mats.metalOscuro = new THREE.MeshStandardMaterial({ color: '#2a2d33', roughness: 0.4, metalness: 0.8 });
  mats.bombilla = new THREE.MeshStandardMaterial({ color: '#fff3d0', emissive: c3('#ffd58a'), emissiveIntensity: 1.5 });
  mats.piedraP = M.piedra;
  const neones = ['#00e5ff', '#ff2bd6', '#7cff4f'];
  neones.forEach((c, i) => { mats['neon' + i] = new THREE.MeshStandardMaterial({ color: '#111', emissive: c3(c), emissiveIntensity: 2.3 }); });

  for (const [nombre, lote] of lotes) {
    if (lote.vacio) continue;
    const geo = lote.geometria();
    if (!lote.col && mats[nombre]?.vertexColors) { const n = geo.attributes.position.count; geo.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(1), 3)); }
    const mesh = new THREE.Mesh(geo, mats[nombre]);
    mesh.castShadow = !['camino'].includes(nombre); mesh.receiveShadow = true;
    grupo.add(mesh);
  }
  for (const g of [hoja, tronco, esfera, cil, roca]) g.dispose();
  return { grupo, animar: t => animables.forEach(f => f(t)) };
}
