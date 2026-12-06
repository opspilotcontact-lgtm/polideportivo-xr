// Rival humanoide procedural. Es una «marioneta»: el modo de juego le da órdenes (ir a, mirar, botar,
// tirar, pasar, defender, saltar) y él se anima solo: zancada procedural, IK de dos huesos en brazos y
// piernas, bote con la mano que acompaña al balón, salto, cuerpo cinemático en Rapier para que el balón
// rebote en él. Las articulaciones se calculan en el marco local (x derecha, y arriba, z delante).
import * as THREE from 'three';

export const ASPECTOS = {
  marcos: { nombre: 'Marcos', piel: '#c58b62', pelo: '#1d140e', peinado: 'corto', camiseta: '#b3202a', ribete: '#f4f4f4', pantalon: '#a81d27', numero: 23, altura: 1.92, zapas: '#f2f2f2' },
  tomas: { nombre: 'Tomás', piel: '#5b3a28', pelo: '#0d0a08', peinado: 'rapado', camiseta: '#efefef', ribete: '#1b2a52', pantalon: '#1b2a52', numero: 7, altura: 1.98, zapas: '#151515' },
  iker: { nombre: 'Iker', piel: '#efc6a6', pelo: '#a9542a', peinado: 'corto', camiseta: '#1f7a4a', ribete: '#f1e9d2', pantalon: '#1f7a4a', numero: 11, altura: 1.86, zapas: '#e8e8e8' },
  lucia: { nombre: 'Lucía', piel: '#d6a47c', pelo: '#3a2416', peinado: 'coleta', camiseta: '#f0b400', ribete: '#202020', pantalon: '#202020', numero: 9, altura: 1.8, zapas: '#ffffff' },
};

const Y = new THREE.Vector3(0, 1, 0);

/** IK de dos huesos: devuelve el codo/rodilla. */
function ik(A, T, l1, l2, polo, salida) {
  const d0 = new THREE.Vector3().subVectors(T, A);
  let d = d0.length();
  const dir = d > 1e-5 ? d0.divideScalar(d) : new THREE.Vector3(0, -1, 0);
  d = THREE.MathUtils.clamp(d, Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const p = polo.clone().addScaledVector(dir, -polo.dot(dir));
  if (p.lengthSq() < 1e-8) p.set(0, 0, 1);
  p.normalize();
  salida.copy(A).addScaledVector(dir, a).addScaledVector(p, h);
  return dir.multiplyScalar(d).add(A);   // punta efectiva (alcanzable)
}

export class Rival {
  constructor(ctx, f, aspecto = 'marcos') {
    this.ctx = ctx; this.f = f;
    this.raiz = new THREE.Group(); this.raiz.name = 'rival';
    ctx.raiz.add(this.raiz);
    this.pos = new THREE.Vector3(0, 0, -2); this.vel = new THREE.Vector3(); this.yaw = 0; this.ySuelo = 0;
    this.objetivo = null; this.velMax = 3.2; this.mirarA = null;
    this.modo = 'quieto';         // quieto | botar | sostener | tirar | pasar | defender | rebote | celebrar
    this.brazoArriba = 0;         // 0..1 (defensa: mano levantada)
    this.alcanceBalon = null;     // punto (mundo) hacia el que estira la mano (robo, rebote)
    this.salto = 0; this.vSalto = 0;
    this.fase = 0; this.tBote = 0; this.tAccion = 0;
    this.manos = { izq: new THREE.Vector3(), der: new THREE.Vector3() };
    this.manosAntes = { izq: new THREE.Vector3(), der: new THREE.Vector3() };
    this.velManos = { izq: new THREE.Vector3(), der: new THREE.Vector3() };
    this.puntoBalon = new THREE.Vector3();    // dónde está el balón si lo lleva (mundo)
    this.alSoltar = null;         // callback de tiro/pase: fn(posBalonMundo)
    this.alBotar = null;          // callback cuando el balón toca el suelo en su bote
    this._construir(aspecto);
    const R = f.R;
    this.cuerpo = f.mundo.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 1, -2));
    this.colisor = f.mundo.createCollider(R.ColliderDesc.capsule(0.55, 0.21).setRestitution(0.3).setFriction(0.6)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), this.cuerpo);
    this.actualizar(0);
  }

  _construir(clave) {
    const A = ASPECTOS[clave] || ASPECTOS.marcos;
    this.aspecto = A;
    for (const c of [...this.raiz.children]) { c.removeFromParent(); this.ctx.entorno.liberar(c); }
    const k = this.k = A.altura / 1.9;
    this.L = { muslo: 0.47 * k, pierna: 0.46 * k, brazo: 0.31 * k, antebrazo: 0.28 * k, cadera: 0.98 * k };
    const piel = new THREE.MeshStandardMaterial({ color: A.piel, roughness: 0.55, metalness: 0 });
    const tela = new THREE.MeshStandardMaterial({ color: A.camiseta, roughness: 0.85 });
    const pant = new THREE.MeshStandardMaterial({ color: A.pantalon, roughness: 0.82 });
    const ribete = new THREE.MeshStandardMaterial({ color: A.ribete, roughness: 0.8 });
    const pelo = new THREE.MeshStandardMaterial({ color: A.pelo, roughness: 0.9 });
    const zapa = new THREE.MeshStandardMaterial({ color: A.zapas, roughness: 0.6 });
    const suela = new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.9 });
    const blanco = new THREE.MeshStandardMaterial({ color: '#f3f1ec', roughness: 0.3 });
    const oscuro = new THREE.MeshStandardMaterial({ color: '#1a1410', roughness: 0.4 });
    const labio = new THREE.MeshStandardMaterial({ color: new THREE.Color(A.piel).multiplyScalar(0.7), roughness: 0.5 });
    const capsula = (r, L) => new THREE.CapsuleGeometry(r, Math.max(0.001, L - 2 * r), 4, 12).translate(0, L / 2, 0);
    const malla = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; this.raiz.add(m); return m; };
    const L = this.L;
    this.s = {
      musloI: malla(capsula(0.075 * k, L.muslo), piel), musloD: malla(capsula(0.075 * k, L.muslo), piel),
      perneraI: malla(capsula(0.1 * k, 0.3 * k), pant), perneraD: malla(capsula(0.1 * k, 0.3 * k), pant),
      piernaI: malla(capsula(0.055 * k, L.pierna), piel), piernaD: malla(capsula(0.055 * k, L.pierna), piel),
      calcetinI: malla(capsula(0.058 * k, 0.12 * k), blanco), calcetinD: malla(capsula(0.058 * k, 0.12 * k), blanco),
      brazoI: malla(capsula(0.05 * k, L.brazo), piel), brazoD: malla(capsula(0.05 * k, L.brazo), piel),
      antebrazoI: malla(capsula(0.042 * k, L.antebrazo), piel), antebrazoD: malla(capsula(0.042 * k, L.antebrazo), piel),
      torso: malla(capsula(0.15 * k, 0.56 * k), tela),
      cadera: malla(new THREE.CylinderGeometry(0.17 * k, 0.19 * k, 0.26 * k, 16), pant),
      cuello: malla(capsula(0.05 * k, 0.14 * k), piel),
    };
    this.s.torso.scale.set(1.3, 1, 0.78);
    this.s.cadera.scale.set(1.1, 1, 0.78);
    // tirantes y número
    const num = this.ctx.entorno.texturaLienzo(256, 256, (c, w, h) => {
      c.clearRect(0, 0, w, h); c.font = '900 170px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 14; c.strokeStyle = A.ribete; c.strokeText(String(A.numero), w / 2, h / 2 + 6);
      c.fillStyle = new THREE.Color(A.camiseta).getHSL({}).l > 0.6 ? A.ribete : '#ffffff'; c.fillText(String(A.numero), w / 2, h / 2 + 6);
    });
    const matNum = new THREE.MeshStandardMaterial({ map: num, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1 });
    for (const [z, ry] of [[0.152 * k, 0], [-0.152 * k, Math.PI]]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.2 * k, 0.2 * k), matNum);
      p.position.set(0, 0.33 * k, z); p.rotation.y = ry; this.s.torso.add(p);
    }
    const cuello = new THREE.Mesh(new THREE.TorusGeometry(0.075 * k, 0.012 * k, 6, 20), ribete);
    cuello.rotation.x = Math.PI / 2; cuello.position.y = 0.55 * k; this.s.torso.add(cuello);
    // cabeza
    const cab = this.cabeza = new THREE.Group(); this.raiz.add(cab);
    const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; cab.add(m); return m; };
    add(new THREE.SphereGeometry(0.105 * k, 24, 18), piel, 0, 0, 0, 0.9, 1.1, 1.0);
    add(new THREE.SphereGeometry(0.075 * k, 16, 12), piel, 0, -0.07 * k, 0.03 * k, 0.95, 0.75, 1);   // mandíbula
    if (A.peinado !== 'rapado') {
      const capa = new THREE.SphereGeometry(0.112 * k, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.52);
      add(capa, pelo, 0, 0.012 * k, -0.008 * k, 0.94, 1.08, 1.04);
      if (A.peinado === 'coleta') { add(new THREE.SphereGeometry(0.045 * k, 12, 10), pelo, 0, 0.02 * k, -0.12 * k, 0.9, 1.4, 1); add(new THREE.CapsuleGeometry(0.03 * k, 0.12 * k, 4, 8), pelo, 0, -0.08 * k, -0.135 * k); }
    } else {
      add(new THREE.SphereGeometry(0.107 * k, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), new THREE.MeshStandardMaterial({ color: A.pelo, roughness: 1, transparent: true, opacity: 0.55 }), 0, 0.005 * k, 0, 0.91, 1.1, 1.01);
    }
    for (const sx of [-1, 1]) {
      add(new THREE.SphereGeometry(0.028 * k, 10, 8), piel, sx * 0.095 * k, -0.005 * k, -0.005 * k, 0.45, 1, 0.8);     // orejas
      add(new THREE.SphereGeometry(0.0135 * k, 10, 8), blanco, sx * 0.036 * k, 0.012 * k, 0.093 * k);                     // ojos
      add(new THREE.SphereGeometry(0.0075 * k, 8, 6), oscuro, sx * 0.036 * k, 0.012 * k, 0.105 * k);                     // pupilas
      add(new THREE.BoxGeometry(0.035 * k, 0.007 * k, 0.01 * k), pelo, sx * 0.037 * k, 0.038 * k, 0.1 * k).rotation.z = -sx * 0.12;
    }
    add(new THREE.CapsuleGeometry(0.013 * k, 0.03 * k, 4, 8), piel, 0, -0.012 * k, 0.11 * k).rotation.x = 0.4;          // nariz
    add(new THREE.BoxGeometry(0.04 * k, 0.008 * k, 0.01 * k), labio, 0, -0.058 * k, 0.098 * k);                       // boca
    // manos y zapatillas
    this.manoI = malla(new THREE.SphereGeometry(0.048 * k, 12, 10), piel); this.manoI.scale.set(0.8, 1.15, 0.55);
    this.manoD = malla(new THREE.SphereGeometry(0.048 * k, 12, 10), piel); this.manoD.scale.set(0.8, 1.15, 0.55);
    const zap = () => { const g = new THREE.Group(); const z = new THREE.Mesh(new THREE.BoxGeometry(0.105 * k, 0.075 * k, 0.28 * k), zapa); z.position.set(0, 0.045 * k, 0.05 * k); z.castShadow = true; const s = new THREE.Mesh(new THREE.BoxGeometry(0.11 * k, 0.02 * k, 0.29 * k), suela); s.position.set(0, 0.01, 0.05 * k); g.add(z, s); this.raiz.add(g); return g; };
    this.pieI = zap(); this.pieD = zap();
  }

  aspectoNuevo(clave) { this._construir(clave); }

  /** Órdenes */
  ir(p, velMax = 3.2) { this.objetivo = p ? p.clone() : null; this.velMax = velMax; }
  saltar(v = 2.8) { if (this.salto <= 0.001) { this.vSalto = v; this.salto = 0.001; } }
  get enElAire() { return this.salto > 0.001; }
  /** Tiro: animación de recogida, salto y suelta en lo alto (llama a alSoltar). */
  tirar(alSoltar, conSalto = true) { this.modo = 'tirar'; this.tAccion = 0; this.alSoltar = alSoltar; this._saltoTiro = conSalto; this._soltado = false; }
  pasar(alSoltar) { this.modo = 'pasar'; this.tAccion = 0; this.alSoltar = alSoltar; this._soltado = false; }

  /** Posición mundo de un punto local del rival. */
  aMundo(v, d = new THREE.Vector3()) { return d.copy(v).applyAxisAngle(Y, this.yaw).add(this.pos); }
  aLocal(v, d = new THREE.Vector3()) { return d.copy(v).sub(this.pos).applyAxisAngle(Y, -this.yaw); }

  actualizar(dt, limitar = null) {
    const k = this.k, L = this.L;
    // ---- locomoción ----
    const deseo = new THREE.Vector3();
    if (this.objetivo) {
      deseo.subVectors(this.objetivo, this.pos); deseo.y = 0;
      const d = deseo.length();
      if (d > 0.05) deseo.multiplyScalar(Math.min(this.velMax, d * 2.8) / d); else deseo.set(0, 0, 0);
    }
    const dv = deseo.sub(this.vel); const acc = (this.enElAire ? 2 : 9) * dt;
    if (dv.length() > acc) dv.setLength(acc);
    this.vel.add(dv);
    const nueva = this.pos.clone().addScaledVector(this.vel, dt);
    if (limitar) limitar(nueva);
    if (dt > 0) this.vel.subVectors(nueva, this.pos).divideScalar(dt);
    this.pos.copy(nueva); this.pos.y = this.ySuelo;
    // salto
    if (this.salto > 0) { this.vSalto -= 9.81 * dt; this.salto += this.vSalto * dt; if (this.salto <= 0) { this.salto = 0; this.vSalto = 0; } }
    // giro: hacia mirarA o hacia donde camina
    let yawObj = this.yaw;
    if (this.mirarA) yawObj = Math.atan2(this.mirarA.x - this.pos.x, this.mirarA.z - this.pos.z);
    else if (this.vel.lengthSq() > 0.2) yawObj = Math.atan2(this.vel.x, this.vel.z);
    let dy = yawObj - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += THREE.MathUtils.clamp(dy, -9 * dt, 9 * dt);
    // ---- esqueleto (local) ----
    const vLoc = this.vel.clone().applyAxisAngle(Y, -this.yaw); vLoc.y = 0;
    const rapidez = vLoc.length();
    const zancada = 1.2 * k;
    this.fase += rapidez * dt / zancada * Math.PI * 2;
    const defensa = this.modo === 'defender';
    const agache = (defensa ? 0.13 : this.modo === 'botar' ? 0.07 : 0.03) * k + (this.modo === 'tirar' && this.tAccion < 0.28 ? 0.12 * k * Math.sin(this.tAccion / 0.28 * Math.PI) : 0);
    const bob = rapidez > 0.3 ? Math.abs(Math.sin(this.fase)) * 0.03 * k : 0;
    const P = L.cadera - agache + bob + this.salto;
    const lean = Math.min(0.12, rapidez * 0.03) + (defensa ? 0.08 : 0);
    const pelvis = new THREE.Vector3(0, P + 0.04 * k, 0);
    const pecho = new THREE.Vector3(0, P + 0.5 * k, lean * k);
    const cuelloBase = new THREE.Vector3(0, P + 0.6 * k, lean * 1.15 * k);
    const cabeza = new THREE.Vector3(0, P + 0.76 * k, lean * 1.25 * k + 0.01);
    const hombros = [new THREE.Vector3(-0.2 * k, P + 0.55 * k, lean * k), new THREE.Vector3(0.2 * k, P + 0.55 * k, lean * k)];
    const caderas = [new THREE.Vector3(-0.1 * k, P, 0), new THREE.Vector3(0.1 * k, P, 0)];
    // pies
    const ancho = (defensa ? 0.27 : 0.14) * k;
    const dirMov = rapidez > 0.05 ? vLoc.clone().divideScalar(rapidez) : new THREE.Vector3(0, 0, 1);
    const amp = Math.min(1, rapidez / 1.6) * zancada * 0.35;
    const pies = [0, 1].map(i => {
      const ph = this.fase + i * Math.PI;
      const p = new THREE.Vector3((i ? 1 : -1) * ancho, 0.075 * k, (defensa ? (i ? -0.08 : 0.12) : 0) * k).addScaledVector(dirMov, Math.sin(ph) * amp);
      p.y += Math.max(0, Math.cos(ph)) * Math.min(1, rapidez / 1.2) * 0.12 * k;
      if (this.salto > 0) { p.y += this.salto * 0.92; p.z += 0.05; }
      return p;
    });
    // ---- brazos: objetivos de las manos (local) ----
    const tieneBalon = this.modo === 'botar' || this.modo === 'sostener' || ((this.modo === 'tirar' || this.modo === 'pasar') && !this._soltado);
    let manoI = new THREE.Vector3(-0.3 * k, P - 0.02 * k, 0.05 - Math.sin(this.fase) * 0.12 * Math.min(1, rapidez));
    let manoD = new THREE.Vector3(0.3 * k, P - 0.02 * k, 0.05 + Math.sin(this.fase) * 0.12 * Math.min(1, rapidez));
    const bal = new THREE.Vector3();
    this.tAccion += dt;
    if (this.modo === 'botar') {
      const T = 0.56;
      const antes = this.tBote;
      this.tBote = (this.tBote + dt / T) % 1;
      if (antes < 0.5 && this.tBote >= 0.5) this.alBotar?.();
      const yMano = P - 0.05 * k;
      const yb = 0.12 + (yMano - 0.12 - 0.06) * (1 - Math.abs(Math.sin(Math.PI * this.tBote)));
      bal.set(0.3 * k, yb, 0.28 * k + (rapidez > 0.3 ? 0.15 : 0));
      manoD.set(bal.x + 0.02, Math.max(yb + 0.11 * k, yMano - 0.3 * k), bal.z - 0.02);
    } else if (this.modo === 'sostener') {
      bal.set(0.05 * k, P + 0.28 * k, 0.32 * k);
      manoI.set(bal.x - 0.12 * k, bal.y, bal.z - 0.02); manoD.set(bal.x + 0.12 * k, bal.y, bal.z - 0.02);
    } else if (this.modo === 'tirar') {
      const t = this.tAccion;
      const u = THREE.MathUtils.smoothstep(t, 0.05, 0.42);
      bal.set(0.08 * k, THREE.MathUtils.lerp(P + 0.28 * k, P + 0.95 * k, u), THREE.MathUtils.lerp(0.32, 0.18, u) * k);
      if (this._saltoTiro && t > 0.28 && t < 0.32) this.saltar(2.4);
      const tSuelta = this._saltoTiro ? 0.62 : 0.45;
      if (!this._soltado && t >= tSuelta) { this._soltado = true; const pb = this.aMundo(bal.clone().add(new THREE.Vector3(0, 0.06, 0.12))); this.alSoltar?.(pb); }
      if (!this._soltado) { manoI.set(bal.x - 0.12 * k, bal.y - 0.02, bal.z); manoD.set(bal.x + 0.02, bal.y - 0.1 * k, bal.z - 0.08 * k); }
      else { manoD.set(0.12 * k, P + 1.15 * k, 0.4 * k); manoI.set(-0.12 * k, P + 0.95 * k, 0.3 * k); }   // muñeca «metida en la canasta»
      if (t > 1.1 && !this.enElAire) this.modo = 'quieto';
    } else if (this.modo === 'pasar') {
      const t = this.tAccion, u = THREE.MathUtils.smoothstep(t, 0, 0.22);
      bal.set(0, P + 0.32 * k, THREE.MathUtils.lerp(0.25, 0.5, u) * k);
      if (!this._soltado && t >= 0.22) { this._soltado = true; this.alSoltar?.(this.aMundo(bal.clone())); }
      manoI.set(-0.12 * k, P + 0.32 * k, (0.25 + 0.3 * u) * k); manoD.set(0.12 * k, P + 0.32 * k, (0.25 + 0.3 * u) * k);
      if (t > 0.6) this.modo = 'quieto';
    } else if (this.modo === 'defender') {
      manoI.set(-0.5 * k, P + 0.1 * k, 0.3 * k);
      manoD.set(0.32 * k, P + 0.3 * k, 0.35 * k);
    } else if (this.modo === 'rebote' || this.modo === 'celebrar') {
      manoI.set(-0.25 * k, P + 1.15 * k, 0.12); manoD.set(0.25 * k, P + 1.15 * k, 0.12);
      if (this.modo === 'celebrar' && !this.enElAire && Math.random() < dt * 1.2) this.saltar(2.2);
    }
    if (this.brazoArriba > 0) manoD.lerp(new THREE.Vector3(0.22 * k, P + 1.2 * k, 0.3 * k), this.brazoArriba);
    if (this.alcanceBalon) {
      const loc = this.aLocal(this.alcanceBalon);
      const lado = loc.x >= 0 ? manoD : manoI;
      const hombro = loc.x >= 0 ? hombros[1] : hombros[0];
      const d = loc.clone().sub(hombro); if (d.length() > (L.brazo + L.antebrazo) * 0.98) d.setLength((L.brazo + L.antebrazo) * 0.98);
      lado.copy(hombro).add(d);
    }
    // ---- colocar segmentos ----
    const seg = (m, a, b) => { const d = new THREE.Vector3().subVectors(b, a); const l = d.length() || 1e-4; m.position.copy(a); m.quaternion.setFromUnitVectors(Y, d.divideScalar(l)); };
    const rod = new THREE.Vector3(), codo = new THREE.Vector3();
    const piernas = [[this.s.musloI, this.s.piernaI, this.s.perneraI, this.s.calcetinI, this.pieI], [this.s.musloD, this.s.piernaD, this.s.perneraD, this.s.calcetinD, this.pieD]];
    piernas.forEach(([muslo, pierna, pernera, calcetin, pie], i) => {
      const tob = ik(caderas[i], pies[i], L.muslo, L.pierna, new THREE.Vector3((i ? 0.15 : -0.15), 0, 1), rod);
      seg(muslo, caderas[i], rod); seg(pierna, rod, tob); seg(pernera, caderas[i].clone().add(new THREE.Vector3(0, 0.06 * k, 0)), rod); pernera.scale.set(1, 1, 1);
      seg(calcetin, tob.clone().lerp(rod, 0.28), tob);
      pie.position.set(tob.x, tob.y - 0.075 * k, tob.z); pie.rotation.set(this.salto > 0 ? 0.5 : 0, 0, 0);
    });
    const brazos = [[this.s.brazoI, this.s.antebrazoI, this.manoI, manoI, -1], [this.s.brazoD, this.s.antebrazoD, this.manoD, manoD, 1]];
    brazos.forEach(([brazo, ante, mano, obj, sx], i) => {
      const punta = ik(hombros[i], obj, L.brazo, L.antebrazo, new THREE.Vector3(sx * 0.7, -0.6, -0.5), codo);
      seg(brazo, hombros[i], codo); seg(ante, codo, punta);
      mano.position.copy(punta).addScaledVector(new THREE.Vector3().subVectors(punta, codo).normalize(), 0.04 * k);
    });
    seg(this.s.torso, pelvis.clone().add(new THREE.Vector3(0, 0.02, 0)), cuelloBase);
    this.s.cadera.position.copy(pelvis); this.s.cadera.position.y -= 0.02 * k;
    seg(this.s.cuello, cuelloBase.clone().add(new THREE.Vector3(0, -0.04, 0)), cabeza.clone().add(new THREE.Vector3(0, -0.06 * k, 0)));
    this.cabeza.position.copy(cabeza);
    // la cabeza mira al balón o a la canasta (inclinación)
    this.cabeza.rotation.set(this.modo === 'tirar' || this.modo === 'rebote' ? -0.35 : 0.05, 0, 0);
    // raíz en mundo
    this.raiz.position.copy(this.pos); this.raiz.rotation.set(0, this.yaw, 0);
    this.raiz.updateMatrixWorld(true);
    this.manosAntes.izq.copy(this.manos.izq); this.manosAntes.der.copy(this.manos.der);
    this.manoI.getWorldPosition(this.manos.izq); this.manoD.getWorldPosition(this.manos.der);
    if (dt > 0) { this.velManos.izq.subVectors(this.manos.izq, this.manosAntes.izq).divideScalar(dt); this.velManos.der.subVectors(this.manos.der, this.manosAntes.der).divideScalar(dt); }
    this.tieneBalon = tieneBalon;
    if (tieneBalon) this.aMundo(bal, this.puntoBalon);
    // cuerpo físico
    this.cuerpo.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + 0.98 * k + this.salto - agache * 0.5, z: this.pos.z });
  }

  destruir() {
    try { this.f.mundo.removeRigidBody(this.cuerpo); } catch { /* ya */ }
    this.raiz.removeFromParent();
    this.ctx.entorno.liberar(this.raiz);   // si no, sus geometrías se acumulan al cambiar de juego
  }
}
