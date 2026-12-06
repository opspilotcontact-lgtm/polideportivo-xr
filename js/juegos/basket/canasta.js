// Canasta completa: aro (colisor de anillo con cápsulas), tablero de metacrilato con marco, soporte
// (a pared o con poste y protección), red simulada. Visual en el marco local del campo; colisores en mundo.
import * as THREE from 'three';
import { Red } from './red.js';
import { R_ARO, Z_ARO } from './campo.js';

export const MONTAJE = { pared: 'pared', poste: 'poste' };
const R_TUBO = 0.009;               // el aro es una varilla de ~18 mm

/** Modelo visual (sin física). Sirve también de fantasma al colocar. */
export function modeloCanasta(ctx, { H = 3.05, montaje = 'poste', fantasma = false, texTablero = null }) {
  const { entorno } = ctx;
  const g = new THREE.Group(); g.name = 'canasta';
  const sombras = o => { if (!fantasma) { o.castShadow = true; o.receiveShadow = true; } return o; };
  const m = fantasma
    ? Object.fromEntries(['aro', 'metal', 'acero', 'cristal', 'pintura', 'goma'].map(k => [k, new THREE.MeshBasicMaterial({ color: k === 'aro' ? '#ff6a2a' : '#ffffff', transparent: true, opacity: k === 'cristal' ? 0.15 : 0.45, depthWrite: false })]))
    : {
      aro: new THREE.MeshStandardMaterial({ color: '#d4431c', metalness: 0.55, roughness: 0.38 }),
      metal: new THREE.MeshStandardMaterial({ color: '#a9aeb3', metalness: 1, roughness: 0.3 }),
      acero: new THREE.MeshStandardMaterial({ color: '#2d3138', metalness: 0.7, roughness: 0.45 }),
      cristal: new THREE.MeshPhysicalMaterial({ color: '#dfeef0', metalness: 0, roughness: 0.04, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 1.6, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide }),
      pintura: new THREE.MeshStandardMaterial({ map: texTablero || entorno.texturaLienzo(4, 4, c => { c.fillStyle = '#fff'; c.fillRect(0, 0, 4, 4); }), transparent: true, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      goma: new THREE.MeshStandardMaterial({ color: '#1d2a44', roughness: 0.85 }),
    };
  const yTab = H - 0.15 + 0.525;   // centro del tablero (borde inferior 15 cm bajo el aro)
  // aro
  const aro = sombras(new THREE.Mesh(new THREE.TorusGeometry(R_ARO + R_TUBO, R_TUBO, 10, 56), m.aro));
  aro.rotation.x = Math.PI / 2; aro.position.set(0, H, Z_ARO); g.add(aro);
  // ganchos de la red (12 pestañas bajo el aro)
  const gancho = new THREE.TorusGeometry(0.012, 0.0025, 4, 8);
  for (let k = 0; k < 12; k++) {
    const a = k * Math.PI * 2 / 12;
    const gm = new THREE.Mesh(gancho, m.aro);
    gm.position.set(Math.cos(a) * (R_ARO + 0.004), H - 0.012, Z_ARO + Math.sin(a) * (R_ARO + 0.004));
    gm.rotation.y = -a; g.add(gm);
  }
  // soporte del aro al tablero (placa + escuadras)
  const placa = sombras(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.012), m.aro)); placa.position.set(0, H - 0.05, 0.006); g.add(placa);
  const brazo = sombras(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 0.16), m.aro)); brazo.position.set(0, H - 0.005, 0.085); g.add(brazo);
  for (const sx of [-1, 1]) {
    const esc = sombras(new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.1, 0.14), m.aro));
    esc.position.set(sx * 0.045, H - 0.06, 0.075); esc.rotation.x = -0.55; g.add(esc);
  }
  // tablero: metacrilato + pintura + marco de aluminio + protección inferior
  const tab = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.05, 0.022), m.cristal); tab.position.set(0, yTab, -0.011); tab.renderOrder = 2; g.add(tab);
  const pin = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.05), m.pintura); pin.position.set(0, yTab, 0.0015); pin.renderOrder = 3; g.add(pin);
  const marco = [[1.84, 0.035, 0, 0.525], [1.84, 0.035, 0, -0.525], [0.035, 1.06, 0.9, 0], [0.035, 1.06, -0.9, 0]];
  for (const [w, h, x, y] of marco) { const b = sombras(new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.045), m.metal)); b.position.set(x, yTab + y, -0.012); g.add(b); }
  const pad = sombras(new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.05, 0.06), m.goma)); pad.position.set(0, yTab - 0.55, -0.01); g.add(pad);
  // bastidor trasero
  for (const sx of [-0.45, 0.45]) { const v = sombras(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.9, 0.05), m.acero)); v.position.set(sx, yTab, -0.06); g.add(v); }
  const hz = sombras(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.05, 0.05), m.acero)); hz.position.set(0, yTab - 0.25, -0.06); g.add(hz);
  if (montaje === 'pared') {
    // dos brazos hasta la pared (a 15 cm detrás del tablero)
    for (const sx of [-0.35, 0.35]) for (const dy of [-0.3, 0.2]) {
      const b = sombras(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.12), m.acero)); b.position.set(sx, yTab + dy, -0.13); g.add(b);
    }
    const base = sombras(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.012), m.acero)); base.position.set(0, yTab - 0.05, -0.19); g.add(base);
  } else {
    // poste de cuello de cisne: columna a 1 m detrás del tablero, brazo hasta el bastidor, protección acolchada
    const zP = -1.0;
    const col = sombras(new THREE.Mesh(new THREE.BoxGeometry(0.15, H + 0.25, 0.15), m.acero)); col.position.set(0, (H + 0.25) / 2, zP); g.add(col);
    for (const dy of [-0.25, 0.25]) {
      const b = sombras(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, -zP - 0.06), m.acero));
      b.position.set(0, yTab + dy, (zP - 0.06) / 2); g.add(b);
    }
    const diag = sombras(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.85), m.acero));
    diag.position.set(0, yTab - 0.55, zP + 0.35); diag.rotation.x = -0.6; g.add(diag);
    const prot = sombras(new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.8, 0.3), m.goma)); prot.position.set(0, 0.9, zP); g.add(prot);
    const zapata = sombras(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.04, 0.6), m.acero)); zapata.position.set(0, 0.02, zP); g.add(zapata);
  }
  g.userData.materiales = m;
  return g;
}

/**
 * Canasta con física. Devuelve { grupo, red, colisores: Map(handle → material), actualizarRed, destruir }.
 */
export function crearCanasta(ctx, f, campo, { montaje = 'poste', red = 'cuerda', texTablero }) {
  const R = f.R, H = campo.H;
  const grupo = modeloCanasta(ctx, { H, montaje, texTablero });
  grupo.position.copy(campo.origen); grupo.quaternion.copy(campo.quat);
  const colisores = new Map();
  const cuerpo = f.mundo.createRigidBody(R.RigidBodyDesc.fixed());
  const q = campo.quat;
  const poner = (desc, local, material, rotLocal = null) => {
    const p = campo.aMundo(local);
    const rq = rotLocal ? q.clone().multiply(rotLocal) : q.clone();
    desc.setTranslation(p.x, p.y, p.z).setRotation({ x: rq.x, y: rq.y, z: rq.z, w: rq.w });
    desc.setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    const c = f.mundo.createCollider(desc, cuerpo);
    colisores.set(c.handle, material);
    return c;
  };
  // aro: 24 cápsulas tangentes formando un toro
  const N = 24, rc = R_ARO + R_TUBO;
  const largo = 2 * rc * Math.sin(Math.PI / N);
  for (let k = 0; k < N; k++) {
    const a = (k + 0.5) * 2 * Math.PI / N;
    const local = new THREE.Vector3(Math.cos(a) * rc * Math.cos(Math.PI / N), H, Z_ARO + Math.sin(a) * rc * Math.cos(Math.PI / N));
    const tang = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    const rot = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tang);
    poner(R.ColliderDesc.capsule(largo / 2, R_TUBO).setRestitution(0.32).setFriction(0.5), local, 'aro', rot);
  }
  // soporte del aro y tablero
  poner(R.ColliderDesc.cuboid(0.055, 0.015, 0.075).setRestitution(0.3), new THREE.Vector3(0, H - 0.01, 0.08), 'aro');
  poner(R.ColliderDesc.cuboid(0.92, 0.535, 0.02).setRestitution(0.55).setFriction(0.35), new THREE.Vector3(0, H - 0.15 + 0.525, -0.012), 'tablero');
  if (montaje === 'poste') {
    poner(R.ColliderDesc.cuboid(0.15, 0.9, 0.15).setRestitution(0.4), new THREE.Vector3(0, 0.9, -1.0), 'poste');
    poner(R.ColliderDesc.cuboid(0.075, (H + 0.25) / 2, 0.075).setRestitution(0.5), new THREE.Vector3(0, (H + 0.25) / 2, -1.0), 'poste');
  }
  const laRed = new Red({ centro: campo.aro, quat: campo.quat, tipo: red });
  return {
    grupo, red: laRed, colisores, cuerpo,
    destruir() {
      try { f.mundo.removeRigidBody(cuerpo); } catch { /* mundo ya libre */ }
      laRed.destruir();
      grupo.removeFromParent();
      ctx.entorno.liberar(grupo);
    },
  };
}
