// Ring de boxeo para RV: lona con textura gastada, plataforma elevada con faldón, postes y esquinas
// acolchadas, cuatro cuerdas con catenaria, parrilla de focos, gradas oscuras y público tenue animado
// en el shader (una sola InstancedMesh).
import * as THREE from 'three';
import { lienzo } from './util.js';

export const MEDIDA = 5.5;           // lado interior entre cuerdas (m)
const ALTURAS = [0.46, 0.76, 1.07, 1.37];
const ALTO_PLATAFORMA = 1.0;

function texturaLona() {
  const n = 1024, c = lienzo(n, n), x = c.getContext('2d');
  x.fillStyle = '#c9c5bb'; x.fillRect(0, 0, n, n);
  const img = x.getImageData(0, 0, n, n);
  for (let i = 0; i < n * n; i++) { const v = (Math.random() - 0.5) * 10 + ((i % n) % 4 < 2 ? 3 : -3) + (Math.floor(i / n) % 4 < 2 ? 2 : -2); img.data[i * 4] += v; img.data[i * 4 + 1] += v; img.data[i * 4 + 2] += v; }
  x.putImageData(img, 0, 0);
  // rozaduras y manchas viejas
  for (let k = 0; k < 160; k++) {
    const px = Math.random() * n, py = Math.random() * n, r = 10 + Math.random() * 70;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    const col = Math.random() < 0.12 ? '90,40,35' : '70,65,60';
    g.addColorStop(0, `rgba(${col},${0.05 + Math.random() * 0.1})`); g.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
  }
  for (let k = 0; k < 400; k++) { x.strokeStyle = `rgba(60,55,50,${Math.random() * 0.12})`; x.lineWidth = 1 + Math.random() * 3; x.beginPath(); const px = Math.random() * n, py = Math.random() * n; x.moveTo(px, py); x.lineTo(px + (Math.random() - 0.5) * 60, py + (Math.random() - 0.5) * 60); x.stroke(); }
  // círculo central discreto
  x.strokeStyle = 'rgba(40,40,60,0.07)'; x.lineWidth = 8; x.beginPath(); x.arc(n / 2, n / 2, n * 0.14, 0, Math.PI * 2); x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function crearRing({ centro = new THREE.Vector3(0, 0, -0.9), sombra }) {
  const g = new THREE.Group(); g.name = 'ring'; g.position.copy(centro);
  const h = MEDIDA / 2, borde = h + 0.6;
  // lona
  const lona = new THREE.Mesh(new THREE.PlaneGeometry(borde * 2, borde * 2), new THREE.MeshStandardMaterial({ map: texturaLona(), roughness: 0.92 }));
  lona.rotation.x = -Math.PI / 2; lona.receiveShadow = true; lona.name = 'lona'; g.add(lona);
  // faldón
  const falda = new THREE.Mesh(new THREE.BoxGeometry(borde * 2, ALTO_PLATAFORMA, borde * 2), new THREE.MeshStandardMaterial({ color: '#15161c', roughness: 0.8 }));
  falda.position.y = -ALTO_PLATAFORMA / 2 - 0.005; g.add(falda);
  const cantos = new THREE.Mesh(new THREE.BoxGeometry(borde * 2 + 0.02, 0.06, borde * 2 + 0.02), new THREE.MeshStandardMaterial({ color: '#7a1d22', roughness: 0.6 }));
  cantos.position.y = -0.035; g.add(cantos);
  // postes, esquinas y cuerdas
  const matPoste = new THREE.MeshStandardMaterial({ color: '#b8bcc4', metalness: 1, roughness: 0.35 });
  const colores = ['#a3161f', '#f0ede6', '#1d3f9c', '#f0ede6'];   // esquina roja (jugador), neutrales y azul (rival)
  const orden = [[h, h], [-h, h], [-h, -h], [h, -h]];
  orden.forEach(([x, z], i) => {
    const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 1.6, 16), matPoste);
    poste.position.set(x * 1.03, 0.8, z * 1.03); poste.castShadow = true; g.add(poste);
    const almohadilla = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.1, 0.2), new THREE.MeshPhysicalMaterial({ color: colores[i], roughness: 0.45, clearcoat: 0.4 }));
    almohadilla.position.set(x * 0.985, 0.95, z * 0.985); almohadilla.rotation.y = Math.atan2(x, z) + Math.PI / 4; almohadilla.castShadow = true; g.add(almohadilla);
  });
  const matCuerda = new THREE.MeshPhysicalMaterial({ color: '#e9e6de', roughness: 0.5, sheen: 0.6, sheenColor: new THREE.Color('#ffffff') });
  const matCuerdaRoja = new THREE.MeshPhysicalMaterial({ color: '#9d1a20', roughness: 0.45, clearcoat: 0.3 });
  for (let k = 0; k < 4; k++) {
    const a = orden[k], b = orden[(k + 1) % 4];
    for (let j = 0; j < ALTURAS.length; j++) {
      const y = ALTURAS[j], pts = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16, comba = 0.035 * Math.sin(Math.PI * t);
        pts.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * t, y + 0.1 - comba, a[1] + (b[1] - a[1]) * t));
      }
      const tubo = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.021, 10), j === ALTURAS.length - 1 || j === 0 ? matCuerdaRoja : matCuerda);
      tubo.castShadow = true; g.add(tubo);
    }
  }
  // suelo del pabellón y gradas
  const suelo = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: '#0c0d10', roughness: 0.6 }));
  suelo.rotation.x = -Math.PI / 2; suelo.position.y = -ALTO_PLATAFORMA; g.add(suelo);
  const matGrada = new THREE.MeshStandardMaterial({ color: '#16171d', roughness: 0.9 });
  const asientos = [];
  for (let fila = 0; fila < 9; fila++) {
    const r = 6.2 + fila * 0.85, y = -ALTO_PLATAFORMA + 0.1 + fila * 0.42;
    for (let lado = 0; lado < 4; lado++) {
      const escalon = new THREE.Mesh(new THREE.BoxGeometry(r * 2, 0.42, 0.85), matGrada);
      escalon.position.set(0, y - 0.21, 0); escalon.position.z = -r; const piv = new THREE.Group(); piv.rotation.y = lado * Math.PI / 2; piv.add(escalon); g.add(piv);
      const n = Math.floor(r * 2 / 0.62);
      for (let i = 0; i < n; i++) {
        if (Math.random() < 0.18) continue;
        const px = -r + 0.4 + i * 0.62 + (Math.random() - 0.5) * 0.12;
        if (Math.abs(px) > r - 0.5) continue;
        const v = new THREE.Vector3(px, y, -r + (Math.random() - 0.5) * 0.15).applyAxisAngle(new THREE.Vector3(0, 1, 0), lado * Math.PI / 2);
        asientos.push(v);
      }
    }
  }
  // público: cuerpo + cabeza fusionados; balanceo en el shader. Pocos polígonos: está en penumbra y es
  // la mayor parte de los triángulos de la escena (Quest 3S)
  const cuerpoG = new THREE.CapsuleGeometry(0.2, 0.45, 2, 6).translate(0, 0.42, 0);
  const cabezaG = new THREE.SphereGeometry(0.11, 7, 5).translate(0, 0.95, 0);
  const geo = fusionar([cuerpoG, cabezaG]);
  const matPub = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, envMapIntensity: 0.15 });
  const uTiempo = { value: 0 }, uAnimo = { value: 0.2 };
  matPub.onBeforeCompile = sh => {
    sh.uniforms.uTiempo = uTiempo; sh.uniforms.uAnimo = uAnimo;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTiempo; uniform float uAnimo;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float fid = float(gl_InstanceID);
float salto = uAnimo * max(0., sin(uTiempo * (5. + mod(fid, 3.)) + fid * 1.7)) * 0.18;
transformed.y += salto * step(0.6, position.y) + 0.02 * sin(uTiempo * 0.8 + fid);
transformed.x += 0.03 * sin(uTiempo * 0.6 + fid * 2.3) * step(0.7, position.y);`);
  };
  const pub = new THREE.InstancedMesh(geo, matPub, asientos.length);
  const m = new THREE.Matrix4(), col = new THREE.Color();
  const tonos = ['#2b2f3a', '#3a2c2c', '#1f2a24', '#40372e', '#25252b', '#4a4a52', '#5a2222', '#22324a'];
  asientos.forEach((p, i) => {
    const s = 0.9 + Math.random() * 0.2;
    m.compose(p, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-p.x, -p.z)), new THREE.Vector3(s, s, s));
    pub.setMatrixAt(i, m); pub.setColorAt(i, col.set(tonos[i % tonos.length]).multiplyScalar(0.18 + Math.random() * 0.14));
  });
  pub.frustumCulled = false;
  g.add(pub);
  // parrilla de focos
  const matTruss = new THREE.MeshStandardMaterial({ color: '#2a2b30', metalness: 0.8, roughness: 0.4 });
  const yT = 5.2, lT = 3.6;
  for (let k = 0; k < 4; k++) {
    const barra = new THREE.Mesh(new THREE.BoxGeometry(lT * 2, 0.25, 0.25), matTruss);
    const piv = new THREE.Group(); piv.rotation.y = k * Math.PI / 2; barra.position.set(0, yT, -lT); piv.add(barra); g.add(piv);
  }
  const matFoco = new THREE.MeshBasicMaterial({ color: '#fff7e6' }); matFoco.color.multiplyScalar(6); matFoco.toneMapped = true;
  for (let k = 0; k < 4; k++) for (let i = -2; i <= 2; i++) {
    const f = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.22, 16), matTruss);
    const cara = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16), matFoco); cara.rotation.x = Math.PI / 2; cara.position.y = -0.112; f.add(cara);
    const piv = new THREE.Group(); piv.rotation.y = k * Math.PI / 2;
    f.position.set(i * 1.3, yT - 0.25, -lT); f.lookAt(0, 0, 0); f.rotateX(Math.PI / 2); piv.add(f); g.add(piv);
  }
  // luces: la principal con sombra viene de fuera (sombra), aquí relleno barato
  const hemi = new THREE.HemisphereLight('#c9d4ff', '#251a14', 0.35); g.add(hemi);
  if (sombra) g.add(sombra, sombra.target);
  return {
    grupo: g, lona, medida: MEDIDA,
    actualizar(t, animo) { uTiempo.value = t; uAnimo.value += (animo - uAnimo.value) * 0.05; },
  };
}

function fusionar(geos) {
  const pos = [], nor = [], idx = []; let base = 0;
  for (const g0 of geos) {
    const g = g0.index ? g0 : g0;
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    const ix = g.index.array; for (let i = 0; i < ix.length; i++) idx.push(ix[i] + base);
    base += p.count; g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}
