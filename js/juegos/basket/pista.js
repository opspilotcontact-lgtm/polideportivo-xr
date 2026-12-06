// Escenario de RV: pista exterior de barrio al atardecer (cielo HDRI aparte). Suelo de asfalto con la
// pista pintada y gastada, verja de simple torsión, farolas, bancos, árboles y bloques de pisos con
// ventanas encendidas. En RM: solo las líneas pintadas sobre tu suelo, recortadas por las paredes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { texturasAsfalto, texturaPista, texturaVerja, texturasFachada, texturaLineasRM } from './texturas.js';
import { Z_ARO, FIBA } from './campo.js';

/** Pista de barrio (RV/PC) en el marco del campo. Devuelve { grupo, colisionesVerja: [cajas] }. */
export function crearBarrio(ctx, campo) {
  const { entorno } = ctx;
  const g = new THREE.Group(); g.name = 'barrio';
  g.position.copy(campo.origen); g.quaternion.copy(campo.quat);
  // recinto (marco local): x ∈ [-9.5, 9.5], z ∈ [-3.2, 14.8]
  const X0 = -9.5, X1 = 9.5, Z0 = -3.2, Z1 = 14.8;
  const anchoR = X1 - X0, fondoR = Z1 - Z0;
  // suelo exterior (tierra y césped seco)
  const tierra = entorno.texturaLienzo(256, 256, (c, w, h) => {
    const n = entorno.ruido2D(8, 8), im = c.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = n(x / w * 8, y / h * 8, 4), k = (y * w + x) * 4, cesped = v > 0.5;
      const r = Math.random() * 0.08;
      im.data[k] = (cesped ? 72 : 112) * (0.8 + v * 0.4 + r); im.data[k + 1] = (cesped ? 84 : 92) * (0.8 + v * 0.4 + r); im.data[k + 2] = (cesped ? 44 : 66) * (0.8 + v * 0.4); im.data[k + 3] = 255;
    }
    c.putImageData(im, 0, 0);
  }, { repetir: [40, 40] });
  const fuera = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshStandardMaterial({ map: tierra, roughness: 0.95 }));
  fuera.rotation.x = -Math.PI / 2; fuera.position.set(0, -0.02, 5); fuera.receiveShadow = true; g.add(fuera);
  // acera de hormigón alrededor del recinto
  const acera = new THREE.Mesh(new THREE.PlaneGeometry(anchoR + 6, fondoR + 6), new THREE.MeshStandardMaterial({ color: '#8e8a84', roughness: 0.9 }));
  acera.rotation.x = -Math.PI / 2; acera.position.set(0, -0.01, (Z0 + Z1) / 2); acera.receiveShadow = true; g.add(acera);
  // pista pintada
  const tp = texturaPista(entorno, { ancho: anchoR, fondo: fondoR, z0: Z0, ppm: 80 });
  const asf = texturasAsfalto(entorno, { semilla: 4 });
  asf.normalMap.repeat.set(anchoR / 2.5, fondoR / 2.5);
  const matPista = new THREE.MeshStandardMaterial({ map: tp.map, roughnessMap: tp.roughnessMap, roughness: 0.92, normalMap: asf.normalMap, normalScale: new THREE.Vector2(0.55, 0.55) });
  asf.map.dispose();
  const pista = new THREE.Mesh(new THREE.PlaneGeometry(anchoR, fondoR), matPista);
  pista.rotation.x = -Math.PI / 2; pista.position.set(0, 0, (Z0 + Z1) / 2); pista.receiveShadow = true; pista.name = 'suelo';
  g.add(pista);
  // bordillo
  const bord = new THREE.MeshStandardMaterial({ color: '#b5b0a6', roughness: 0.85 });
  const piezasBord = [];
  for (const [w, d, x, z] of [[anchoR + 0.3, 0.15, 0, Z0 - 0.075], [anchoR + 0.3, 0.15, 0, Z1 + 0.075], [0.15, fondoR, X0 - 0.075, (Z0 + Z1) / 2], [0.15, fondoR, X1 + 0.075, (Z0 + Z1) / 2]])
    piezasBord.push(new THREE.BoxGeometry(w, 0.1, d).translate(x, 0.03, z));
  const bordillo = new THREE.Mesh(mergeGeometries(piezasBord), bord); bordillo.receiveShadow = true; bordillo.castShadow = true; g.add(bordillo);
  // verja
  const tv = texturaVerja(entorno);
  const alto = 3.6;
  const lados = [[X0, Z0, X1, Z0], [X1, Z0, X1, Z1], [X1, Z1, X0, Z1], [X0, Z1, X0, Z0]];
  const matVerja = new THREE.MeshStandardMaterial({ map: tv, alphaTest: 0.45, side: THREE.DoubleSide, metalness: 0.8, roughness: 0.45, color: '#d0d3d6' });
  const postes = [];
  for (const [ax, az, bx, bz] of lados) {
    const L = Math.hypot(bx - ax, bz - az);
    const t = tv.clone(); t.repeat.set(L / 0.12, alto / 0.12); t.needsUpdate = true;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(L, alto), matVerja.clone()); m.material.map = t;
    m.position.set((ax + bx) / 2, alto / 2 + 0.05, (az + bz) / 2); m.rotation.y = Math.atan2(-(bz - az), bx - ax);
    m.castShadow = true; m.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: t, alphaTest: 0.45 });
    g.add(m);
    const n = Math.ceil(L / 3);
    for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n; postes.push(new THREE.CylinderGeometry(0.03, 0.03, alto + 0.1, 8).translate(x, (alto + 0.1) / 2, z)); }
    const rail = new THREE.CylinderGeometry(0.022, 0.022, L, 6).rotateZ(Math.PI / 2).rotateY(Math.atan2(-(bz - az), bx - ax)).translate((ax + bx) / 2, alto + 0.08, (az + bz) / 2);
    postes.push(rail);
  }
  const matMetal = new THREE.MeshStandardMaterial({ color: '#6e747a', metalness: 0.85, roughness: 0.4 });
  const postesM = new THREE.Mesh(mergeGeometries(postes), matMetal); postesM.castShadow = true; g.add(postesM);
  // farolas (encendidas al atardecer)
  const farolas = [], lamparas = [];
  for (const [x, z] of [[X0 - 0.8, 2], [X1 + 0.8, 2], [X0 - 0.8, 11], [X1 + 0.8, 11]]) {
    const sx = Math.sign(x);
    farolas.push(new THREE.CylinderGeometry(0.06, 0.09, 6.5, 10).translate(x, 3.25, z));
    farolas.push(new THREE.BoxGeometry(1.1, 0.06, 0.06).translate(x - sx * 0.5, 6.45, z));
    lamparas.push(new THREE.BoxGeometry(0.5, 0.08, 0.22).translate(x - sx * 1.0, 6.4, z));
  }
  const far = new THREE.Mesh(mergeGeometries(farolas), matMetal); far.castShadow = true; g.add(far);
  g.add(new THREE.Mesh(mergeGeometries(lamparas), new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#ffd9a0', emissiveIntensity: 2.2 })));
  // bancos de madera junto a la verja
  const madera = new THREE.MeshStandardMaterial({ color: '#7a5233', roughness: 0.7 });
  const banco = [];
  for (const z of [4, 8.5]) {
    const x = X1 - 0.7;
    banco.push(new THREE.BoxGeometry(0.45, 0.05, 1.8).translate(x, 0.45, z), new THREE.BoxGeometry(0.05, 0.4, 1.8).translate(x + 0.22, 0.72, z));
    for (const dz of [-0.75, 0.75]) banco.push(new THREE.BoxGeometry(0.4, 0.43, 0.06).translate(x, 0.215, z + dz));
  }
  const bancos = new THREE.Mesh(mergeGeometries(banco), madera); bancos.castShadow = true; bancos.receiveShadow = true; g.add(bancos);
  // árboles (copas facetadas con color por vértice)
  const troncos = [], copas = [];
  let sem = 7; const r = () => { sem = (sem * 16807) % 2147483647; return sem / 2147483647; };
  for (let i = 0; i < 16; i++) {
    const a = r() * Math.PI * 2, d = 14 + r() * 10;
    const x = Math.cos(a) * d, z = 5.5 + Math.sin(a) * d * 0.9;
    if (Math.abs(x) < 11 && z > -5 && z < 16.5) continue;
    const h = 3 + r() * 2.5;
    troncos.push(new THREE.CylinderGeometry(0.12, 0.18, h, 7).translate(x, h / 2, z));
    for (let j = 0; j < 3; j++) {
      const c = deformar(new THREE.IcosahedronGeometry(1.3 + r() * 0.9, 2), r).translate(x + (r() - 0.5) * 1.2, h + 0.4 + j * 0.7, z + (r() - 0.5) * 1.2);
      const col = new THREE.Color().setHSL(0.24 + r() * 0.06, 0.45, 0.16 + r() * 0.08);
      const cols = new Float32Array(c.attributes.position.count * 3); for (let v = 0; v < cols.length; v += 3) { const f = 0.85 + Math.random() * 0.3; cols[v] = col.r * f; cols[v + 1] = col.g * f; cols[v + 2] = col.b * f; }
      c.setAttribute('color', new THREE.BufferAttribute(cols, 3)); copas.push(c.toNonIndexed());
    }
  }
  if (troncos.length) {
    const tr = new THREE.Mesh(mergeGeometries(troncos), new THREE.MeshStandardMaterial({ color: '#4a3424', roughness: 0.9 })); tr.castShadow = true; g.add(tr);
    const cp = new THREE.Mesh(mergeGeometries(copas.map(c => { c.deleteAttribute('uv'); return c; })), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true })); cp.castShadow = true; g.add(cp);
  }
  // bloques de pisos
  const fach = texturasFachada(entorno);
  const bloques = [];
  const ponerBloque = (x, z, w, d, h, rot) => {
    const b = new THREE.BoxGeometry(w, h, d);
    // UV por cara a escala (una baldosa de textura = 12 m × 12 m de fachada)
    const uv = b.attributes.uv, n = b.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
      const su = ny > 0.5 ? 0 : (nx > 0.5 ? d : w) / 12, sv = ny > 0.5 ? 0 : h / 12;
      uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    }
    b.rotateY(rot).translate(x * 1.45, h / 2, z * 1.45 + 2);
    const tinte = new THREE.Color(['#c9ad8d', '#b07a5e', '#d8c7a8', '#9c8f84', '#c49a6c', '#a86d55', '#bfb3a2'][bloques.length % 7]);
    const col = new Float32Array(b.attributes.position.count * 3); for (let i = 0; i < col.length; i += 3) { col[i] = tinte.r; col[i + 1] = tinte.g; col[i + 2] = tinte.b; }
    b.setAttribute('color', new THREE.BufferAttribute(col, 3));
    bloques.push(b);
  };
  ponerBloque(-30, 6, 12, 24, 18, 0); ponerBloque(31, 2, 12, 20, 24, 0); ponerBloque(0, -32, 36, 12, 15, 0);
  ponerBloque(-22, -24, 14, 12, 21, 0.6); ponerBloque(24, -26, 16, 12, 12, -0.5); ponerBloque(-6, 42, 30, 12, 18, 0); ponerBloque(26, 34, 12, 14, 27, 0.3);
  const matB = new THREE.MeshStandardMaterial({ vertexColors: true, map: fach.map, emissiveMap: fach.emissiveMap, emissive: '#ffffff', emissiveIntensity: 1.4, roughness: 0.85 });
  const blo = new THREE.Mesh(mergeGeometries(bloques), matB); blo.castShadow = false; blo.receiveShadow = true; g.add(blo);
  return { grupo: g, limites: { x0: X0 + 0.3, x1: X1 - 0.3, z0: Z0 + 0.3, z1: Z1 - 0.3 } };
}

/**
 * Líneas de la pista sobre el suelo real (RM). recorte: polígono del suelo (mundo, Vector2 x/z) o null;
 * paredes: planos verticales de sitio.paredes(). Devuelve la malla (en el marco del campo).
 */
export function crearLineasRM(ctx, campo, { poligono = null, paredes = [] } = {}) {
  const ancho = 16, z0 = -1.8, fondo = 15.5;
  const loc = v => { const l = campo.aLocal(new THREE.Vector3(v.x, 0, v.y !== undefined && v.z === undefined ? v.y : v.z)); return { x: l.x, z: l.z }; };
  const recorte = poligono ? poligono.map(loc) : null;
  const semiplanos = [];
  if (!recorte) for (const p of paredes) {
    const c = campo.aLocal(p.centro.clone()); const nW = p.normal.clone(); nW.y = 0; if (nW.lengthSq() < 0.1) continue; nW.normalize();
    const n = nW.applyQuaternion(campo.quat.clone().invert());
    // la normal debe apuntar hacia el aro
    const haciaAro = new THREE.Vector3(0 - c.x, 0, Z_ARO - c.z);
    if (n.dot(haciaAro) < 0) n.negate();
    semiplanos.push({ px: c.x, pz: c.z, nx: n.x, nz: n.z });
  }
  const tex = texturaLineasRM(ctx.entorno, { ancho, fondo, z0, s: campo.s, recorte, semiplanos });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(ancho, fondo), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.rotation.x = -Math.PI / 2; m.position.set(0, 0.003, z0 + fondo / 2); m.renderOrder = 1; m.receiveShadow = true;
  const g = new THREE.Group(); g.add(m); g.position.copy(campo.origen); g.quaternion.copy(campo.quat);
  g.name = 'lineasRM';
  return g;
}

/** Escala de la pista para que la línea de libres (y algo de la de 3) quepan en la habitación. */
export function escalaParaHabitacion(campo, poligono) {
  if (!poligono || poligono.length < 3) return 1;
  // distancia libre hacia delante desde el aro (rayo en el polígono)
  const o = campo.aro.clone(), d = campo.adelante;
  let tMin = Infinity;
  for (let i = 0; i < poligono.length; i++) {
    const a = poligono[i], b = poligono[(i + 1) % poligono.length];
    const ex = b.x - a.x, ez = b.y - a.y;
    const den = d.x * ez - d.z * ex; if (Math.abs(den) < 1e-6) continue;
    const t = ((a.x - o.x) * ez - (a.y - o.z) * ex) / den, u = ((a.x - o.x) * d.z - (a.y - o.z) * d.x) / den;
    if (t > 0.2 && u >= 0 && u <= 1) tMin = Math.min(tMin, t);
  }
  if (!isFinite(tMin)) return 1;
  const necesario = FIBA.libres + 0.9;   // libres + sitio para tirar detrás de la línea
  return THREE.MathUtils.clamp((tMin - 0.2) / necesario, 0.45, 1);
}

/** Copa orgánica: ruido en los vértices (los vértices repetidos se desplazan igual: sin grietas). */
function deformar(g, r) {
  const p = g.attributes.position, v = new THREE.Vector3(), semilla = r() * 100;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 2.1 + semilla) * Math.cos(v.y * 2.7 - semilla) * Math.sin(v.z * 1.9 + semilla * 0.5);
    v.multiplyScalar(1 + 0.22 * n); v.y *= 0.85;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}
