// Marco de la pista: todo se mide desde la canasta.
// Sistema local del campo: origen en el suelo bajo la cara delantera del tablero, +Z hacia la pista
// (hacia el tirador), +Y arriba. El centro del aro está en (0, H, 0.375) (FIBA: 15 cm del tablero al aro).
// Las líneas (FIBA) se escalan con `s` alrededor del centro del aro: en RM con habitación pequeña la pista
// se encoge (s < 1) para que la línea de libres y la de 3 quepan; el aro y el tablero nunca se escalan.
import * as THREE from 'three';

export const R_ARO = 0.225;          // radio interior del aro
export const Z_ARO = 0.375;          // del tablero al centro del aro
export const FIBA = {
  fondo: -1.575,      // línea de fondo (respecto al centro del aro, hacia atrás)
  libres: 4.225,      // línea de tiros libres (borde)
  zona: 2.45,         // media anchura de la zona
  tres: 6.75,         // radio del arco de 3
  esquina: 6.6,       // rectas de 3 en las esquinas
  banda: 7.5,         // media anchura del campo
  medio: 12.425,      // línea de medio campo
  circulo: 1.8,
  semicirculo: 1.25,  // zona sin carga
};

export class Campo {
  constructor({ origen = new THREE.Vector3(), yaw = 0, H = 3.05, s = 1 } = {}) {
    this.origen = origen.clone(); this.yaw = yaw; this.H = H; this.s = s;
    this.quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.matriz = new THREE.Matrix4().compose(this.origen, this.quat, new THREE.Vector3(1, 1, 1));
    this.inversa = this.matriz.clone().invert();
    this.aro = this.aMundo(new THREE.Vector3(0, H, Z_ARO));
    this.adelante = new THREE.Vector3(0, 0, 1).applyQuaternion(this.quat);
  }
  aMundo(v, destino = new THREE.Vector3()) { return destino.copy(v).applyMatrix4(this.matriz); }
  aLocal(v, destino = new THREE.Vector3()) { return destino.copy(v).applyMatrix4(this.inversa); }
  /** Coordenadas respecto al centro del aro en el plano (x, z'), sin escalar. */
  relAro(pMundo) { const l = this.aLocal(pMundo); return { x: l.x, z: l.z - Z_ARO }; }
  /** Distancia horizontal al centro del aro. */
  distAro(pMundo) { const r = this.relAro(pMundo); return Math.hypot(r.x, r.z); }
  get rTres() { return FIBA.tres * this.s; }
  get dLibres() { return FIBA.libres * this.s; }
  /** ¿Está el punto fuera de la línea de 3 (o «limpiando»)? */
  fueraDeTres(pMundo, margen = 0) {
    const { x, z } = this.relAro(pMundo), s = this.s;
    const zEsq = Math.sqrt(FIBA.tres ** 2 - FIBA.esquina ** 2) * s;
    if (z < zEsq) return Math.abs(x) > FIBA.esquina * s + margen;
    return Math.hypot(x, z) > FIBA.tres * s + margen;
  }
  /** ¿Está detrás de la línea de tiros libres (con tolerancia)? */
  detrasDeLibres(pMundo, tolerancia = 0.35) { return this.relAro(pMundo).z >= this.dLibres - tolerancia; }
  /** Punto en el suelo (mundo) dado en coordenadas relativas al aro (sin escalar). */
  punto(x, z, y = 0) { return this.aMundo(new THREE.Vector3(x, y, z + Z_ARO)); }
  /** Punto de tiros libres (detrás de la línea, en el centro). */
  puntoLibres(atras = 0.25) { return this.punto(0, this.dLibres + atras, this.origen.y); }
  /** Punto «arriba», justo fuera del arco de 3. */
  puntoArriba(fuera = 0.5) { return this.punto(0, this.rTres + fuera, this.origen.y); }
}

/**
 * Pinta las líneas de la pista en un lienzo. El lienzo cubre en el marco local x ∈ [x0, x0+ancho],
 * z ∈ [z0, z0+fondo] (z0 arriba del lienzo). ppm = píxeles por metro.
 * recorte: polígono en coordenadas locales del campo ([{x,z}]) fuera del cual no se pinta (paredes).
 */
export function dibujarLineas(ctx, { x0, z0, ppm, s, color = 'rgba(245,245,240,0.95)', grosor = 0.05, medioCampo = false, recorte = null, semiplanos = [] }) {
  const X = x => (x - x0) * ppm, Z = z => (z - z0) * ppm;
  ctx.save();
  if (recorte && recorte.length > 2) {
    ctx.beginPath(); recorte.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Z(p.z)) : ctx.moveTo(X(p.x), Z(p.z)))); ctx.closePath(); ctx.clip();
  }
  for (const sp of semiplanos) {     // {px, pz, nx, nz}: se conserva el lado hacia donde apunta n
    const L = 100, tx = -sp.nz, tz = sp.nx;
    ctx.beginPath();
    ctx.moveTo(X(sp.px + tx * L), Z(sp.pz + tz * L)); ctx.lineTo(X(sp.px - tx * L), Z(sp.pz - tz * L));
    ctx.lineTo(X(sp.px - tx * L + sp.nx * L), Z(sp.pz - tz * L + sp.nz * L)); ctx.lineTo(X(sp.px + tx * L + sp.nx * L), Z(sp.pz + tz * L + sp.nz * L));
    ctx.closePath(); ctx.clip();
  }
  ctx.strokeStyle = color; ctx.lineWidth = grosor * ppm; ctx.lineCap = 'butt';
  const cz = 0.375;   // centro del aro en z local
  const P = (x, z) => [X(x * s), Z(cz + z * s)];
  const linea = (a, b) => { ctx.beginPath(); ctx.moveTo(...P(...a)); ctx.lineTo(...P(...b)); ctx.stroke(); };
  const arco = (cx, czr, r, a0, a1, discontinuo = false) => {
    ctx.save(); if (discontinuo) ctx.setLineDash([0.375 * s * ppm, 0.3 * s * ppm]);
    ctx.beginPath(); ctx.arc(X(cx * s), Z(cz + czr * s), r * s * ppm, a0, a1); ctx.stroke(); ctx.restore();
  };
  const F = FIBA;
  // fondo y bandas
  linea([-F.banda, F.fondo], [F.banda, F.fondo]);
  linea([-F.banda, F.fondo], [-F.banda, F.medio]); linea([F.banda, F.fondo], [F.banda, F.medio]);
  if (medioCampo) { linea([-F.banda, F.medio], [F.banda, F.medio]); arco(0, F.medio, F.circulo, Math.PI, 2 * Math.PI); }
  // zona
  linea([-F.zona, F.fondo], [-F.zona, F.libres]); linea([F.zona, F.fondo], [F.zona, F.libres]);
  linea([-F.zona, F.libres], [F.zona, F.libres]);
  // marcas de posición en la zona
  for (const zz of [0.175, 1.025, 1.875, 2.725]) for (const sg of [-1, 1]) linea([sg * F.zona, zz], [sg * (F.zona + 0.1), zz]);
  // círculo de libres: mitad exterior continua, interior discontinua
  arco(0, F.libres, F.circulo, 0, Math.PI);
  arco(0, F.libres, F.circulo, Math.PI, 2 * Math.PI, true);
  // línea de 3
  const zEsq = Math.sqrt(F.tres ** 2 - F.esquina ** 2), ang = Math.atan2(zEsq, F.esquina);
  linea([-F.esquina, F.fondo], [-F.esquina, zEsq]); linea([F.esquina, F.fondo], [F.esquina, zEsq]);
  arco(0, 0, F.tres, ang, Math.PI - ang);
  // semicírculo sin carga
  arco(0, 0, F.semicirculo, 0, Math.PI);
  linea([-F.semicirculo, 0], [-F.semicirculo, -0.375]); linea([F.semicirculo, 0], [F.semicirculo, -0.375]);
  ctx.restore();
}
