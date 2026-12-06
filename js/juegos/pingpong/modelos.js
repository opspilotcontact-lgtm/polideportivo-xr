// Modelos procedurales del ping pong: mesa reglamentaria (tablero mate con líneas, bastidor metálico,
// ruedas), red con malla y cinta, pala (madera + gomas con grano y esponja), pelota, sala de club (RV),
// rival maniquí con brazo por IK y lanzapelotas. Todo en el MARCO DE LA MESA (ver fisica.js).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MESA, RED, R, TY } from './fisica.js';

// ---------- utilidades ----------
function caja(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  return g.translate(x, y, z);
}
function cilindro(r, h, x, y, z, eje = 'y', seg = 16) {
  const g = new THREE.CylinderGeometry(r, r, h, seg);
  if (eje === 'x') g.rotateZ(Math.PI / 2); else if (eje === 'z') g.rotateX(Math.PI / 2);
  return g.translate(x, y, z);
}
/** Coloca un cilindro unitario (alto 1 en Y, centrado) entre los puntos a y b. */
const _d = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0);
export function segmento(malla, a, b) {
  _d.subVectors(b, a); const l = _d.length();
  malla.position.addVectors(a, b).multiplyScalar(0.5);
  malla.quaternion.setFromUnitVectors(_Y, _d.divideScalar(l || 1));
  malla.scale.set(1, l, 1);
}
function alturas(entorno, w, h, f) {
  const a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = f(x, y);
  return a;
}

// ---------- mesa ----------
export function crearMesa(entorno, color) {
  const g = new THREE.Group(); g.name = 'mesa';
  const ruido = entorno.ruido2D(7, 64);
  // tablero: albedo con líneas blancas (2 cm bordes, 3 mm central) y moteado muy suave de pintura mate
  const W = 512, Hh = 1024, ppm = W / (MESA.mx * 2);
  const pintar = (ctx, col) => {
    ctx.fillStyle = col; ctx.fillRect(0, 0, W, Hh);
    const img = ctx.getImageData(0, 0, W, Hh), d = img.data;
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
      const n = (ruido(x / 24, y / 24, 3) - 0.5) * 10 + (Math.random() - 0.5) * 4, i = (y * W + x) * 4;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
    ctx.fillStyle = '#f2f2ee';
    const b = 0.02 * ppm;
    ctx.fillRect(0, 0, W, b); ctx.fillRect(0, Hh - b, W, b); ctx.fillRect(0, 0, b, Hh); ctx.fillRect(W - b, 0, b, Hh);
    ctx.fillRect(W / 2 - 0.0015 * ppm, 0, Math.max(1.5, 0.003 * ppm), Hh);
  };
  const mapa = entorno.texturaLienzo(W, Hh, ctx => pintar(ctx, color));
  const rug = entorno.texturaLienzo(256, 512, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = 150 + (ruido(x / 10, y / 10, 3) - 0.5) * 50, i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    // la pintura de las líneas brilla algo más
    ctx.fillStyle = 'rgb(110,110,110)'; const b = 0.02 * w / (MESA.mx * 2);
    ctx.fillRect(0, 0, w, b); ctx.fillRect(0, h - b, w, b); ctx.fillRect(0, 0, b, h); ctx.fillRect(w - b, 0, b, h);
  }, { color: false });
  const nAlt = alturas(entorno, 256, 256, (x, y) => ruido(x / 3, y / 3, 2));
  const normal = entorno.normalDesdeAltura(nAlt, 256, 256, 0.6, { repetir: [6, 11] });
  const matTop = new THREE.MeshStandardMaterial({ map: mapa, roughnessMap: rug, roughness: 1, metalness: 0, normalMap: normal, normalScale: new THREE.Vector2(0.15, 0.15) });
  const matLado = new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
  const matBajo = new THREE.MeshStandardMaterial({ color: '#3a3d40', roughness: 0.9 });
  const tab = new THREE.Mesh(new THREE.BoxGeometry(MESA.mx * 2, MESA.grosor, MESA.mz * 2), [matLado, matLado, matTop, matBajo, matLado, matLado]);
  tab.position.y = TY - MESA.grosor / 2; tab.castShadow = true; tab.receiveShadow = true; tab.name = 'tablero';
  g.add(tab);
  // ranura central entre las dos mitades
  const ranura = new THREE.Mesh(new THREE.BoxGeometry(MESA.mx * 2 + 0.002, MESA.grosor * 0.8, 0.003), new THREE.MeshBasicMaterial({ color: '#0b0d10' }));
  ranura.position.y = TY - MESA.grosor / 2 - 0.001; g.add(ranura);

  // bastidor metálico: faldón perimetral, patas en tubo cuadrado, travesaños, chasis central con ruedas
  const met = [];
  const yF = TY - MESA.grosor - 0.03;
  for (const s of [-1, 1]) {
    met.push(caja(0.03, 0.05, MESA.mz * 2 - 0.1, s * (MESA.mx - 0.06), yF, 0));
    met.push(caja(MESA.mx * 2 - 0.12, 0.05, 0.03, 0, yF, s * (MESA.mz - 0.06)));
    met.push(caja(MESA.mx * 2 - 0.12, 0.04, 0.03, 0, yF, s * 0.12));
  }
  const yPata = (TY - MESA.grosor - 0.055) / 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    met.push(caja(0.04, TY - MESA.grosor - 0.055, 0.04, sx * 0.62, yPata + 0.02, sz * 1.0));
    // tirante diagonal hacia el centro
    const a = new THREE.Vector3(sx * 0.62, 0.22, sz * 1.0), b = new THREE.Vector3(sx * 0.3, 0.12, sz * 0.3);
    const d = b.clone().sub(a), l = d.length(), q = new THREE.Quaternion().setFromUnitVectors(_Y, d.normalize());
    met.push(new THREE.BoxGeometry(0.025, l, 0.025).applyMatrix4(new THREE.Matrix4().compose(a.clone().lerp(b, 0.5), q, new THREE.Vector3(1, 1, 1))));
  }
  for (const sz of [-1, 1]) met.push(caja(1.24, 0.03, 0.03, 0, 0.22, sz * 1.0));
  met.push(caja(0.04, 0.04, 0.7, -0.3, 0.12, 0), caja(0.04, 0.04, 0.7, 0.3, 0.12, 0), caja(0.64, 0.04, 0.04, 0, 0.12, 0));
  const matMet = new THREE.MeshStandardMaterial({ color: '#2d3136', roughness: 0.42, metalness: 0.85 });
  const bastidor = new THREE.Mesh(mergeGeometries(met.map(x => x.toNonIndexed())), matMet);
  bastidor.castShadow = true; g.add(bastidor);
  const gomas = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) gomas.push(cilindro(0.028, 0.02, sx * 0.62, 0.01, sz * 1.0));
  for (const sx of [-0.3, 0.3]) for (const sz of [-0.35, 0.35]) gomas.push(cilindro(0.04, 0.03, sx, 0.045, sz, 'x', 18));
  const ruedas = new THREE.Mesh(mergeGeometries(gomas.map(x => x.toNonIndexed())), new THREE.MeshStandardMaterial({ color: '#141516', roughness: 0.85 }));
  ruedas.castShadow = true; g.add(ruedas);

  // red: postes, abrazaderas, malla con transparencia y cinta blanca
  const red = new THREE.Group(); red.name = 'red';
  const matPoste = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.4, metalness: 0.7 });
  for (const s of [-1, 1]) {
    const poste = new THREE.Mesh(mergeGeometries([
      cilindro(0.009, RED.alto + 0.01, s * RED.mx, TY + (RED.alto + 0.01) / 2, 0, 'y', 12).toNonIndexed(),
      caja(0.16, 0.02, 0.05, s * (MESA.mx + 0.07), TY + 0.01, 0).toNonIndexed(),
      caja(0.05, 0.05, 0.05, s * (MESA.mx + 0.015), TY - 0.02, 0).toNonIndexed(),
    ]), matPoste);
    poste.castShadow = true; red.add(poste);
  }
  const malla = entorno.texturaLienzo(512, 64, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(20,24,34,0.95)'; ctx.lineWidth = 1.6;
    const paso = w / (RED.mx * 2 / 0.013);
    for (let x = 0; x <= w; x += paso) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += paso * 1.05) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    ctx.fillStyle = 'rgba(20,24,34,1)'; ctx.fillRect(0, h - 3, w, 3);
  }, { repetir: [4, 1] });
  const matMalla = new THREE.MeshStandardMaterial({ map: malla, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9 });
  const pm = new THREE.Mesh(new THREE.PlaneGeometry(RED.mx * 2, RED.alto - 0.012), matMalla);
  pm.position.set(0, TY + (RED.alto - 0.012) / 2, 0); pm.castShadow = true; red.add(pm);
  const cinta = new THREE.Mesh(new THREE.BoxGeometry(RED.mx * 2, 0.015, 0.004), new THREE.MeshStandardMaterial({ color: '#f4f4f0', roughness: 0.7 }));
  cinta.position.set(0, TY + RED.alto - 0.0075, 0); cinta.castShadow = true; red.add(cinta);
  g.add(red);

  // oclusión de contacto falsa bajo la mesa
  const ao = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 3.6), new THREE.MeshBasicMaterial({
    map: entorno.texturaLienzo(128, 128, (ctx, w, h) => {
      const gr = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
      gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
    }), transparent: true, depthWrite: false, toneMapped: false,
  }));
  ao.rotation.x = -Math.PI / 2; ao.position.y = 0.004; ao.renderOrder = -1; g.add(ao);

  g.userData.colorear = c => { matLado.color.set(c); mapa.image.getContext('2d') && pintar(mapa.image.getContext('2d'), c); mapa.needsUpdate = true; };
  return g;
}

// ---------- pala ----------
// Marco canónico: centro de la hoja en el origen, hoja en el plano XY, +Z = cara de derecho, mango hacia −Y.
export const PALA = { a: 0.075, b: 0.079, medio: 0.0049, mango: 0.1 };
const texturasGoma = new Map();
function texGoma(entorno) {
  if (texturasGoma.has('n')) return texturasGoma.get('n');
  const r = entorno.ruido2D(3, 128);
  const n = 256;
  // grano: micro-relieve de la goma lisa (pips hacia dentro bajo la lámina) + poro fino
  const alt = alturas(entorno, n, n, (x, y) => {
    const cx = (x % 8) - 4, cy = (y % 8) - 4;
    return 0.35 * Math.exp(-(cx * cx + cy * cy) / 10) + 0.65 * r(x / 2, y / 2, 2);
  });
  const t = entorno.normalDesdeAltura(alt, n, n, 1.4, { repetir: [22, 22] });
  texturasGoma.set('n', t); return t;
}
function texMadera(entorno, base = [196, 150, 100]) {
  const r = entorno.ruido2D(11, 0);
  return entorno.texturaLienzo(256, 256, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const veta = Math.sin((x * 0.09 + r(x / 40, y / 120, 3) * 9) * 3.1) * 0.5 + 0.5;
      const k = 0.82 + veta * 0.18 + (r(x / 5, y / 40, 2) - 0.5) * 0.1, i = (y * w + x) * 4;
      img.data[i] = base[0] * k; img.data[i + 1] = base[1] * k; img.data[i + 2] = base[2] * k; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, { repetir: [8, 8] });
}
export function crearPala(entorno, colorDerecho = '#b3172b', colorReves = '#18181a') {
  const g = new THREE.Group(); g.name = 'pala';
  const forma = new THREE.Shape();
  forma.absellipse(0, 0, PALA.a, PALA.b, 0, Math.PI * 2, false, 0);
  const madera = texMadera(entorno);
  const matMadera = new THREE.MeshStandardMaterial({ map: madera, roughness: 0.55 });
  const hoja = new THREE.Mesh(new THREE.ExtrudeGeometry(forma, { depth: 0.0058, bevelEnabled: false, curveSegments: 40 }).translate(0, 0, -0.0029), matMadera);
  hoja.castShadow = true; g.add(hoja);
  const normal = texGoma(entorno);
  const goma = (color, z, signo) => {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.42, normalMap: normal, normalScale: new THREE.Vector2(0.35, 0.35) });
    const esponja = new THREE.MeshStandardMaterial({ color: '#e9a23b', roughness: 0.9 });
    const geo = new THREE.ExtrudeGeometry(forma, { depth: 0.002, bevelEnabled: false, curveSegments: 40 });
    geo.translate(0, 0, signo > 0 ? z : -z - 0.002);
    // repetición de la textura en coordenadas de la forma (metros)
    const m = new THREE.Mesh(geo, [mat, esponja]);
    m.castShadow = true; g.add(m);
    return mat;
  };
  const matDer = goma(colorDerecho, 0.0029, 1);
  const matRev = goma(colorReves, 0.0029, -1);
  // escala de UV: ExtrudeGeometry usa coordenadas de la forma (±0,08) → normalMap repetida 22× en 1 m es poco
  normal.repeat.set(40, 40);
  // mango acampanado (FL)
  const perfil = new THREE.Shape();
  const y0 = -PALA.b + 0.012, y1 = y0 - PALA.mango;
  perfil.moveTo(-0.0125, y0); perfil.lineTo(0.0125, y0);
  perfil.bezierCurveTo(0.012, y0 - 0.05, 0.0125, y1 + 0.03, 0.017, y1 + 0.004);
  perfil.lineTo(0.016, y1); perfil.lineTo(-0.016, y1); perfil.lineTo(-0.017, y1 + 0.004);
  perfil.bezierCurveTo(-0.0125, y1 + 0.03, -0.012, y0 - 0.05, -0.0125, y0);
  const geoM = new THREE.ExtrudeGeometry(perfil, { depth: 0.017, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 4, curveSegments: 10 }).translate(0, 0, -0.0085);
  const mango = new THREE.Mesh(geoM, new THREE.MeshStandardMaterial({ map: texMadera(entorno, [214, 176, 128]), roughness: 0.45 }));
  mango.castShadow = true; g.add(mango);
  // hombros: cuña de madera entre hoja y mango
  const hombro = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.0125, 0.03, 16, 1).scale(1, 1, 0.35).translate(0, -PALA.b + 0.006, 0), matMadera);
  g.add(hombro);
  g.userData.colorear = (c1, c2) => { matDer.color.set(c1); matRev.color.set(c2); };
  return g;
}

// ---------- pelota ----------
export function crearPelota(color = '#f6f4ee') {
  const m = new THREE.Mesh(new THREE.SphereGeometry(R, 24, 16), new THREE.MeshStandardMaterial({ color, roughness: 0.36, metalness: 0 }));
  m.castShadow = true; m.name = 'pelota';
  return m;
}

// ---------- sala de club (RV) ----------
export function crearSala(entorno) {
  const g = new THREE.Group(); g.name = 'sala';
  const rz = entorno.ruido2D(21, 64);
  // suelo general: terrazo/cemento pulido
  const sueloMap = entorno.texturaLienzo(512, 512, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = 92 + (rz(x / 30, y / 30, 4) - 0.5) * 30 + (Math.random() - 0.5) * 10, i = (y * w + x) * 4;
      img.data[i] = v; img.data[i + 1] = v + 2; img.data[i + 2] = v + 6; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, { repetir: [6, 6] });
  const suelo = new THREE.Mesh(new THREE.PlaneGeometry(24, 28), new THREE.MeshStandardMaterial({ map: sueloMap, roughness: 0.55 }));
  suelo.rotation.x = -Math.PI / 2; suelo.receiveShadow = true; g.add(suelo);
  // pista de goma (rojo teja, grano fino)
  const gomaMap = entorno.texturaLienzo(256, 256, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = 1 + (Math.random() - 0.5) * 0.12 + (rz(x / 12, y / 12, 2) - 0.5) * 0.08, i = (y * w + x) * 4;
      img.data[i] = 128 * k; img.data[i + 1] = 50 * k; img.data[i + 2] = 44 * k; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, { repetir: [14, 24] });
  const gomaN = entorno.normalDesdeAltura(alturas(entorno, 128, 128, () => Math.random()), 128, 128, 0.8, { repetir: [60, 100] });
  const pista = new THREE.Mesh(new THREE.PlaneGeometry(7, 12), new THREE.MeshStandardMaterial({ map: gomaMap, roughness: 0.82, normalMap: gomaN, normalScale: new THREE.Vector2(0.4, 0.4) }));
  pista.rotation.x = -Math.PI / 2; pista.position.y = 0.003; pista.receiveShadow = true; g.add(pista);
  // vallas separadoras (2 m × 0,7 m) alrededor de la pista
  const matValla = new THREE.MeshStandardMaterial({ color: '#16264a', roughness: 0.6 });
  const matPie = new THREE.MeshStandardMaterial({ color: '#202226', roughness: 0.5, metalness: 0.6 });
  const pos = [];
  for (let z = -5; z <= 5; z += 2) { pos.push([-3.5, z, Math.PI / 2], [3.5, z, Math.PI / 2]); }
  for (const x of [-2.5, -0.5, 1.5]) { pos.push([x + 0.5, -6, 0], [x + 0.5, 6, 0]); }
  const vallas = new THREE.InstancedMesh(new THREE.BoxGeometry(1.98, 0.62, 0.025).translate(0, 0.4, 0), matValla, pos.length);
  const pies = new THREE.InstancedMesh(mergeGeometries([caja(0.04, 0.04, 0.36, -0.9, 0.02, 0), caja(0.04, 0.04, 0.36, 0.9, 0.02, 0), caja(0.02, 0.1, 0.02, -0.9, 0.08, 0), caja(0.02, 0.1, 0.02, 0.9, 0.08, 0)].map(x => x.toNonIndexed())), matPie, pos.length);
  const m4 = new THREE.Matrix4();
  pos.forEach(([x, z, r], i) => { m4.makeRotationY(r).setPosition(x, 0, z); vallas.setMatrixAt(i, m4); pies.setMatrixAt(i, m4); });
  vallas.castShadow = true; vallas.receiveShadow = true; g.add(vallas, pies);
  // franja blanca superior en las vallas
  const franja = new THREE.InstancedMesh(new THREE.BoxGeometry(1.98, 0.03, 0.027).translate(0, 0.69, 0), new THREE.MeshStandardMaterial({ color: '#d8dde6', roughness: 0.5 }), pos.length);
  pos.forEach(([x, z, r], i) => { m4.makeRotationY(r).setPosition(x, 0, z); franja.setMatrixAt(i, m4); });
  g.add(franja);
  // paredes, zócalo y techo
  const paredMap = entorno.texturaLienzo(256, 256, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = 196 + (rz(x / 20, y / 20, 3) - 0.5) * 14, i = (y * w + x) * 4;
      img.data[i] = v; img.data[i + 1] = v - 2; img.data[i + 2] = v - 8; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, { repetir: [4, 2] });
  const matPared = new THREE.MeshStandardMaterial({ map: paredMap, roughness: 0.92, envMapIntensity: 0.35 });
  const matZocalo = new THREE.MeshStandardMaterial({ color: '#23324d', roughness: 0.7, envMapIntensity: 0.5 });
  const AN = 12, FO = 14, AL = 7.5;
  const paredes = [[0, -FO, 0], [0, FO, Math.PI], [-AN, 0, Math.PI / 2], [AN, 0, -Math.PI / 2]];
  for (const [x, z, r] of paredes) {
    const largo = Math.abs(r) === Math.PI / 2 ? FO * 2 : AN * 2;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(largo, AL), matPared); p.position.set(x, AL / 2, z); p.rotation.y = r; g.add(p);
    const zc = new THREE.Mesh(new THREE.PlaneGeometry(largo, 1.3), matZocalo); zc.position.set(x, 0.65, z); zc.rotation.y = r; zc.translateZ(0.01); g.add(zc);
  }
  const techo = new THREE.Mesh(new THREE.PlaneGeometry(AN * 2, FO * 2), new THREE.MeshStandardMaterial({ color: '#3a3d42', roughness: 0.95, envMapIntensity: 0.3 }));
  techo.rotation.x = Math.PI / 2; techo.position.y = AL; g.add(techo);
  // luminarias LED en filas (emisivas)
  const focos = [];
  for (let x = -9; x <= 9; x += 3) for (let z = -11; z <= 11; z += 3.2) focos.push([x, z]);
  const lum = new THREE.InstancedMesh(new THREE.BoxGeometry(1.2, 0.05, 0.3), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff6e8', emissiveIntensity: 2.2 }), focos.length);
  focos.forEach(([x, z], i) => { m4.makeTranslation(x, AL - 0.03, z); lum.setMatrixAt(i, m4); });
  g.add(lum);
  // banco junto a la pared y un par de mesas más del club (sin sombra para ahorrar)
  const banco = new THREE.Mesh(mergeGeometries([caja(3, 0.05, 0.4, 0, 0.45, 0), caja(0.05, 0.45, 0.35, -1.4, 0.225, 0), caja(0.05, 0.45, 0.35, 1.4, 0.225, 0)].map(x => x.toNonIndexed())), new THREE.MeshStandardMaterial({ color: '#8a6a48', roughness: 0.6 }));
  banco.position.set(-AN + 0.4, 0, 3); banco.rotation.y = Math.PI / 2; g.add(banco);
  return g;
}

// ---------- rival: maniquí de entrenamiento ----------
export function crearRival() {
  const g = new THREE.Group(); g.name = 'rival';
  const piel = new THREE.MeshStandardMaterial({ color: '#c9c3ba', roughness: 0.55 });
  const camiseta = new THREE.MeshStandardMaterial({ color: '#25395e', roughness: 0.85 });
  const pantalon = new THREE.MeshStandardMaterial({ color: '#17181b', roughness: 0.8 });
  const zap = new THREE.MeshStandardMaterial({ color: '#e6e6e6', roughness: 0.6 });
  const cuerpo = new THREE.Group(); g.add(cuerpo);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.32, 6, 16).scale(1, 1, 0.68), camiseta); torso.position.y = 1.22; cuerpo.add(torso);
  const cadera = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.08, 6, 16).scale(1, 1, 0.75), pantalon); cadera.position.y = 0.93; cuerpo.add(cadera);
  const cuello = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 12), piel); cuello.position.y = 1.53; cuerpo.add(cuello);
  const cabeza = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 16).scale(0.9, 1.1, 1), piel); cabeza.position.y = 1.66; cuerpo.add(cabeza);
  for (const s of [-1, 1]) {
    const pierna = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.72, 4, 12), s > 0 ? pantalon : pantalon); pierna.position.set(s * 0.1, 0.46, 0); pierna.rotation.z = s * 0.06; cuerpo.add(pierna);
    const pie = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.26), zap); pie.position.set(s * 0.13, 0.035, 0.05); cuerpo.add(pie);
  }
  // brazo libre (izquierdo del rival, que mira a +Z → lado +X) algo flexionado
  const brazoL = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.5, 4, 10), piel); brazoL.position.set(0.23, 1.15, 0.08); brazoL.rotation.x = -0.6; brazoL.rotation.z = 0.15; cuerpo.add(brazoL);
  // brazo de la pala (derecho, lado −X): dos segmentos colocados por IK cada fotograma
  const seg = () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 1, 10), piel); m.castShadow = true; g.add(m); return m; };
  const brazo = seg(), antebrazo = seg();
  const mano = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), piel); g.add(mano);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.userData = { cuerpo, brazo, antebrazo, mano, torso, cabeza };
  return g;
}

/** IK de dos huesos: hombro → codo → mano. polo indica hacia dónde dobla el codo. */
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
export function brazoIK(rival, hombro, manoPos, polo, l1 = 0.3, l2 = 0.3) {
  const u = rival.userData;
  _a.subVectors(manoPos, hombro); let d = _a.length();
  d = Math.min(d, l1 + l2 - 1e-3); _a.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  _b.copy(polo).addScaledVector(_a, -polo.dot(_a)).normalize();
  const codo = _c.copy(hombro).addScaledVector(_a, x).addScaledVector(_b, h);
  const mano = hombro.clone().addScaledVector(_a, d);
  segmento(u.brazo, hombro, codo); segmento(u.antebrazo, codo, mano);
  u.mano.position.copy(mano);
}

// ---------- lanzapelotas ----------
export function crearLanzador() {
  const g = new THREE.Group(); g.name = 'lanzador';
  const gris = new THREE.MeshStandardMaterial({ color: '#2b2f35', roughness: 0.45, metalness: 0.5 });
  const naranja = new THREE.MeshStandardMaterial({ color: '#d9662b', roughness: 0.5 });
  const base = new THREE.Mesh(mergeGeometries([caja(0.2, 0.03, 0.16, 0, 0.015, 0), cilindro(0.018, 0.16, 0, 0.11, 0, 'y', 12)].map(x => x.toNonIndexed())), gris);
  const cabeza = new THREE.Group(); cabeza.position.y = 0.2;
  const cuerpo = new THREE.Mesh(new THREE.SphereGeometry(0.06, 20, 14).scale(1, 0.85, 1.2), naranja);
  const canon = new THREE.Mesh(cilindro(0.024, 0.09, 0, 0, 0.07, 'z', 16), gris);
  cabeza.add(cuerpo, canon);
  const tolva = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.05, 0.14, 24, 1, true), new THREE.MeshStandardMaterial({ color: '#cfe3f0', roughness: 0.1, transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
  tolva.position.set(0, 0.33, -0.03);
  g.add(base, cabeza, tolva);
  // unas pelotas en la tolva
  const bolas = new THREE.InstancedMesh(new THREE.SphereGeometry(R, 12, 8), new THREE.MeshStandardMaterial({ color: '#f4f2ea', roughness: 0.4 }), 9);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.03 + (i % 3) * 0.02; m4.makeTranslation(Math.cos(a) * r, 0.29 + Math.floor(i / 4) * 0.03, -0.03 + Math.sin(a) * r); bolas.setMatrixAt(i, m4); }
  g.add(bolas);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.userData.cabeza = cabeza;
  return g;
}

// ---------- ayudas visuales ----------
export function crearAyuda() {
  const N = 48;
  const puntos = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0055, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffd36b', transparent: true, opacity: 0.75, depthWrite: false }), N);
  puntos.count = 0; puntos.frustumCulled = false; puntos.renderOrder = 5;
  const marca = new THREE.Mesh(new THREE.RingGeometry(0.028, 0.04, 32), new THREE.MeshBasicMaterial({ color: '#ffd36b', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
  marca.rotation.x = -Math.PI / 2; marca.visible = false; marca.renderOrder = 5;
  const cruce = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.062, 32), new THREE.MeshBasicMaterial({ color: '#7fe0ff', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
  cruce.visible = false; cruce.renderOrder = 5;
  return { puntos, marca, cruce, N };
}
