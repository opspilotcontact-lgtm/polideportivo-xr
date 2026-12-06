// Gotas de sangre (InstancedMesh) con gravedad que dejan manchas en el suelo/lona (InstancedMesh de discos).
import * as THREE from 'three';
import { lienzo } from './util.js';

const MAX_GOTAS = 80, MAX_MANCHAS = 140;

function texturaMancha() {
  const n = 128, c = lienzo(n, n), x = c.getContext('2d');
  for (let k = 0; k < 14; k++) {
    const r = k === 0 ? 34 : 4 + Math.random() * 12, a = Math.random() * Math.PI * 2, d = k === 0 ? 0 : 30 + Math.random() * 24;
    const px = 64 + Math.cos(a) * d, py = 64 + Math.sin(a) * d;
    const g = x.createRadialGradient(px, py, r * 0.5, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  return t;
}

export class Sangre {
  constructor(padre) {
    this.gotas = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshPhysicalMaterial({ color: '#5a0207', roughness: 0.15, clearcoat: 1 }), MAX_GOTAS);
    this.gotas.frustumCulled = false; this.gotas.count = 0;
    this.manchas = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshPhysicalMaterial({ color: '#4a0306', roughness: 0.25, clearcoat: 0.8, alphaMap: texturaMancha(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), MAX_MANCHAS);
    this.manchas.frustumCulled = false; this.manchas.count = 0; this.manchas.renderOrder = 1;
    padre.add(this.gotas, this.manchas);
    this.lista = []; this.nManchas = 0; this.ySuelo = 0; this.activa = true;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3();
  }
  emitir(pos, vel, n = 1, tam = 1) {
    if (!this.activa) return;
    for (let i = 0; i < n; i++) {
      if (this.lista.length >= MAX_GOTAS) this.lista.shift();
      this.lista.push({ p: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.01, (Math.random() - 0.5) * 0.01, (Math.random() - 0.5) * 0.01)),
        v: vel.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, Math.random() * 0.3, (Math.random() - 0.5) * 0.6).multiplyScalar(vel.length() * 0.3 + 0.2)), r: (0.0025 + Math.random() * 0.003) * tam });
    }
  }
  mancha(p, r) {
    const i = this.nManchas % MAX_MANCHAS; this.nManchas++;
    this._q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28);
    this._m.compose(new THREE.Vector3(p.x, this.ySuelo + 0.002 + (i % 7) * 0.0002, p.z), this._q, this._s.set(r, 1, r * (0.8 + Math.random() * 0.4)));
    this.manchas.setMatrixAt(i, this._m); this.manchas.count = Math.min(MAX_MANCHAS, this.nManchas);
    this.manchas.instanceMatrix.needsUpdate = true;
  }
  actualizar(dt) {
    const vivas = [];
    for (const g of this.lista) {
      g.v.y -= 9.81 * dt; g.v.multiplyScalar(1 - 0.4 * dt);
      g.p.addScaledVector(g.v, dt);
      if (g.p.y <= this.ySuelo + 0.002) { this.mancha(g.p, g.r * (6 + Math.random() * 6)); continue; }
      vivas.push(g);
    }
    this.lista = vivas;
    this.gotas.count = vivas.length;
    vivas.forEach((g, i) => {
      const s = g.r, e = Math.min(2.5, 1 + g.v.length() * 0.25);
      this._q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), g.v.lengthSq() > 1e-6 ? g.v.clone().normalize() : new THREE.Vector3(0, 1, 0));
      this._m.compose(g.p, this._q, this._s.set(s, s * e, s));
      this.gotas.setMatrixAt(i, this._m);
    });
    this.gotas.instanceMatrix.needsUpdate = true;
  }
  limpiar() { this.lista = []; this.nManchas = 0; this.manchas.count = 0; this.gotas.count = 0; }
}
