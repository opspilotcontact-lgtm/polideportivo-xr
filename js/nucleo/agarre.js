// Agarre: cómo se sujeta un objeto (pala, guante, putter…) respecto a la pose del mando, ajustable
// por el jugador en las gafas y guardado en localStorage ('poli.agarre.<id>').
//
// Ejes del gripSpace de WebXR (especificación, §10.1 XRInputSource):
//   · origen en el centro de los dedos cerrados;
//   · −Z a lo largo de una barra empuñada, HACIA EL PULGAR (el mango del mando);
//   · +X sale del DORSO de la mano derecha (la palma derecha mira a −X; en la izquierda al revés);
//   · +Y aproximadamente hacia el brazo (el codo). Es dextrógiro: con la palma en −X y el pulgar en −Z,
//     +Y apunta hacia atrás, así que los nudillos / la dirección del golpe van a −Y.
// La inclinación física del mando de la Quest respecto a esos ejes no está documentada: por eso el ajuste.
//
// Uso en un juego:
//   const ag = ctx.agarre('guante', { rot: [0, 0, 0], pos: [0, 0, 0] });  // grados y metros, para la mano DERECHA
//   ag.grupo(ctx.entrada.der).add(miGuante);    // grupo hijo del grip con el ajuste (izquierda en espejo)
//   o bien ag.matriz('der') → Matrix4 (grip → objeto) si colocas el objeto tú cada fotograma.
import * as THREE from 'three';

const R = THREE.MathUtils.degToRad;

export class Agarre {
  constructor(id, nombre, def) {
    this.id = id; this.nombre = nombre || id;
    this.def = { rot: [...(def.rot || [0, 0, 0])], pos: [...(def.pos || [0, 0, 0])] };
    this.v = cargar(id, this.def);
    this.grupos = new Map();   // mano → Group
    this.oyentes = [];
    this._m = { izq: new THREE.Matrix4(), der: new THREE.Matrix4() };
    this._calc();
  }
  _calc() {
    for (const lado of ['izq', 'der']) {
      const s = lado === 'izq' ? -1 : 1;   // espejo en X para la mano izquierda
      const [rx, ry, rz] = this.v.rot, [px, py, pz] = this.v.pos;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(R(rx), R(ry) * s, R(rz) * s, 'YXZ'));
      this._m[lado].compose(new THREE.Vector3(px * s, py, pz), q, new THREE.Vector3(1, 1, 1));
    }
    for (const [mano, g] of this.grupos) {
      this._m[mano.lado].decompose(g.position, g.quaternion, g.scale);
      g.updateMatrixWorld(true);
    }
    for (const fn of this.oyentes) fn(this);
  }
  /** Group colgado del grip de esa mano con el ajuste aplicado. */
  grupo(mano) {
    if (!this.grupos.has(mano)) {
      const g = new THREE.Group(); g.name = `agarre:${this.id}:${mano.lado}`;
      mano.grip.add(g); this.grupos.set(mano, g); this._calc();
    }
    return this.grupos.get(mano);
  }
  matriz(lado) { return this._m[lado]; }
  alCambiar(fn) { this.oyentes.push(fn); }
  ajustar(drot, dpos) {
    for (let i = 0; i < 3; i++) { this.v.rot[i] = ((this.v.rot[i] + drot[i] + 540) % 360) - 180; this.v.pos[i] = THREE.MathUtils.clamp(this.v.pos[i] + dpos[i], -0.25, 0.25); }
    this._calc();
  }
  guardar() { localStorage.setItem('poli.agarre.' + this.id, JSON.stringify(this.v)); }
  restablecer() { this.v = { rot: [...this.def.rot], pos: [...this.def.pos] }; localStorage.removeItem('poli.agarre.' + this.id); this._calc(); }
  /** Al salir del juego: quita los grupos de los grips (y lo que cuelgue de ellos). */
  soltar(liberar) {
    for (const g of this.grupos.values()) { g.removeFromParent(); liberar?.(g); }
    this.grupos.clear();
  }
}

function cargar(id, def) {
  try {
    const v = JSON.parse(localStorage.getItem('poli.agarre.' + id));
    if (v && Array.isArray(v.rot) && Array.isArray(v.pos) && v.rot.length === 3 && v.pos.length === 3) return v;
  } catch { /* por defecto */ }
  return { rot: [...def.rot], pos: [...def.pos] };
}

/**
 * Modo «Ajustar agarre» (se abre desde la pausa). El juego sigue corriendo para ver el objeto en la mano,
 * pero los sticks y los botones A/B/X no le llegan.
 *   stick izq.: X gira (guiñada) · Y inclina (cabeceo)
 *   stick dcho.: X alabea · Y desliza a lo largo del mango (con agarre izq. pulsado: a lo largo del brazo)
 *   A (o Y) guarda y sale · B restablece · X siguiente objeto
 */
export class Calibrador {
  constructor(panel, entrada) { this.panel = panel; this.entrada = entrada; this.lista = []; this.i = 0; this.activo = false; }
  empezar(lista) { this.lista = lista; this.i = 0; this.activo = lista.length > 0; this.pintar(); }
  terminar() { this.activo = false; this.panel.mesh.visible = false; }
  pintar() {
    const a = this.lista[this.i], p = this.panel.vaciar();
    if (!a) return;
    p.titulo('Ajustar agarre: ' + a.nombre, { tam: 40 });
    p.parrafo('Pon la mano como en el juego (guardia, golpe…) y gira hasta que el objeto quede natural. Se copia en espejo a la otra mano.', { tam: 24 });
    p.parrafo(`Giro ${a.v.rot.map(x => Math.round(x) + '°').join(' · ')}   Desplazamiento ${a.v.pos.map(x => Math.round(x * 100) + ' cm').join(' · ')}`, { tam: 24, color: '#eef1f6' });
    p.parrafo('Stick izq.: girar / inclinar · Stick dcho.: alabear / deslizar (con agarre izq.: subir/bajar)\nA guardar · B restablecer' + (this.lista.length > 1 ? ' · X siguiente objeto' : ''), { tam: 22 });
    p.pintar();
  }
  paso(dt) {
    const { izq, der } = this.entrada, a = this.lista[this.i];
    if (!a) return 'fin';
    const vel = 60 * dt, mov = 0.08 * dt, z = x => (Math.abs(x) > 0.15 ? x : 0);
    const drot = [-z(izq.stick.y) * vel, -z(izq.stick.x) * vel, -z(der.stick.x) * vel];
    const dpos = izq.mantenido('agarre') ? [0, -z(der.stick.y) * mov, 0] : [0, 0, z(der.stick.y) * mov];
    if (drot.some(x => x) || dpos.some(x => x)) { a.ajustar(drot, dpos); this._sucio = (this._sucio || 0) + dt; if (this._sucio > 0.1) { this._sucio = 0; this.pintar(); } }
    let res = null;
    if (der.pulsado('a') || izq.pulsado('b')) { a.guardar(); der.vibrar(0.5, 40); res = 'fin'; }
    else if (der.pulsado('b')) { a.restablecer(); this.pintar(); }
    else if (izq.pulsado('a') && this.lista.length > 1) { this.i = (this.i + 1) % this.lista.length; this.pintar(); }
    // que el juego no reciba estos controles
    for (const m of [izq, der]) { m.stick.set(0, 0); for (const b of ['a', 'b']) { m.ahora[b] = false; m.antes[b] = false; } }
    return res;
  }
}
