// Paneles de interfaz en el mundo (lienzo 2D → textura) y el puntero láser que los usa.
// Diseño por flujo: p.vaciar(); p.titulo('Bolos'); p.parrafo('…'); p.botones([...]); p.opciones(esquema, valores, cb); p.pintar();
// Coordenadas internas en píxeles del lienzo (ppm = píxeles por metro). Un panel sin botones sirve de marcador.
import * as THREE from 'three';

const FUENTE = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const TEMA = {
  fondo: 'rgba(14,16,22,0.9)', borde: 'rgba(255,255,255,0.10)', tinta: '#eef1f6', suave: '#9aa3b5',
  acento: '#ffb020', boton: 'rgba(255,255,255,0.08)', botonSobre: 'rgba(255,255,255,0.18)', activo: '#ffb020', tintaActivo: '#121316',
};

export class Panel {
  constructor({ ancho = 0.8, alto = 0.5, ppm = 1100, interactivo = true, fondo = TEMA.fondo, nombre = 'panel' } = {}) {
    this.w = Math.round(ancho * ppm); this.h = Math.round(alto * ppm); this.ppm = ppm;
    this.lienzo = document.createElement('canvas'); this.lienzo.width = this.w; this.lienzo.height = this.h;
    this.ctx = this.lienzo.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.lienzo); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(ancho, alto), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, toneMapped: false, depthWrite: false }));
    this.mesh.name = nombre; this.mesh.renderOrder = 900;
    this.mesh.userData.panel = this;
    this.interactivo = interactivo; this.fondo = fondo;
    this.elementos = []; this.y = 0; this.margen = 36; this.sobre = null;
    this.vaciar();
  }
  get visible() { return this.mesh.visible && !!this.mesh.parent; }

  vaciar() { this.elementos = []; this.y = this.margen; return this; }
  _el(e) { this.elementos.push(e); return e; }
  espacio(px = 16) { this.y += px; return this; }

  titulo(texto, { tam = 52, color = TEMA.tinta } = {}) { this._el({ tipo: 'texto', x: this.margen, y: this.y, texto, tam, peso: 700, color }); this.y += tam * 1.25; return this; }
  subtitulo(texto, { tam = 30, color = TEMA.acento } = {}) { this._el({ tipo: 'texto', x: this.margen, y: this.y, texto: texto.toUpperCase(), tam, peso: 700, color, espaciado: 2 }); this.y += tam * 1.4; return this; }
  parrafo(texto, { tam = 28, color = TEMA.suave, ancho = this.w - this.margen * 2 } = {}) {
    const lineas = this._partir(texto, tam, ancho, 400);
    for (const l of lineas) { this._el({ tipo: 'texto', x: this.margen, y: this.y, texto: l, tam, peso: 400, color }); this.y += tam * 1.35; }
    return this;
  }
  /** Texto libre en posición absoluta (marcadores). */
  texto(x, y, texto, { tam = 32, peso = 600, color = TEMA.tinta, alinear = 'left' } = {}) { this._el({ tipo: 'texto', x, y, texto, tam, peso, color, alinear }); return this; }
  /** Rectángulo de color (barras de vida, fichas). */
  caja(x, y, w, h, color, radio = 6) { this._el({ tipo: 'caja', x, y, w, h, color, radio }); return this; }

  /** Fila de botones: [{texto, fn, activo, sub}] repartidos en `cols` columnas. */
  botones(lista, { cols = lista.length, alto = 84, tam = 32, hueco = 14 } = {}) {
    const ancho = (this.w - this.margen * 2 - hueco * (cols - 1)) / cols;
    lista.forEach((b, i) => {
      const c = i % cols, f = Math.floor(i / cols);
      this._el({ tipo: 'boton', x: this.margen + c * (ancho + hueco), y: this.y + f * (alto + hueco), w: ancho, h: alto, texto: b.texto, sub: b.sub, fn: b.fn, activo: !!b.activo, tam, deshabilitado: !!b.deshabilitado });
    });
    this.y += Math.ceil(lista.length / cols) * (alto + hueco);
    return this;
  }
  boton(x, y, w, h, texto, fn, { activo = false, tam = 32, sub = null } = {}) { this._el({ tipo: 'boton', x, y, w, h, texto, fn, activo, tam, sub }); return this; }

  /**
   * Opciones de personalización a partir de un esquema:
   *  { id, nombre, tipo: 'opcion', opciones: [{v, n}] } · { id, nombre, tipo: 'color', opciones: ['#hex', …] }
   *  { id, nombre, tipo: 'numero', min, max, paso, formato?: v => texto } · { id, nombre, tipo: 'si' } (sí/no)
   * cb(id, valor) se llama al cambiar.
   */
  opciones(esquema, valores, cb, { tam = 28, alto = 64, etiqueta = 0.3 } = {}) {
    const x0 = this.margen, xa = this.margen + (this.w - this.margen * 2) * etiqueta, anchoCtl = this.w - this.margen - xa;
    for (const o of esquema) {
      this._el({ tipo: 'texto', x: x0, y: this.y + alto / 2 - tam * 0.62, texto: o.nombre, tam, peso: 600, color: TEMA.tinta });
      const v = valores[o.id];
      if (o.tipo === 'opcion' || o.tipo === 'si') {
        const ops = o.tipo === 'si' ? [{ v: true, n: 'Sí' }, { v: false, n: 'No' }] : o.opciones;
        const porFila = Math.min(ops.length, o.porFila || 4);
        const w = (anchoCtl - 10 * (porFila - 1)) / porFila;
        ops.forEach((op, i) => {
          const c = i % porFila, f = Math.floor(i / porFila);
          this._el({ tipo: 'boton', x: xa + c * (w + 10), y: this.y + f * (alto + 8), w, h: alto, texto: op.n, tam: tam * 0.9, activo: v === op.v, fn: () => cb(o.id, op.v) });
        });
        this.y += Math.ceil(ops.length / porFila) * (alto + 8) + 8;
      } else if (o.tipo === 'color') {
        const n = o.opciones.length, lado = Math.min(alto, (anchoCtl - 10 * (n - 1)) / n);
        o.opciones.forEach((col, i) => this._el({ tipo: 'muestra', x: xa + i * (lado + 10), y: this.y, w: lado, h: lado, color: col, activo: v === col, fn: () => cb(o.id, col) }));
        this.y += lado + 16;
      } else if (o.tipo === 'numero') {
        const fmt = o.formato || (x => String(Math.round(x * 100) / 100));
        const bw = alto * 1.3;
        this._el({ tipo: 'boton', x: xa, y: this.y, w: bw, h: alto, texto: '−', tam: tam * 1.3, fn: () => cb(o.id, Math.max(o.min, +(v - o.paso).toFixed(4))) });
        this._el({ tipo: 'texto', x: xa + anchoCtl / 2, y: this.y + alto / 2 - tam * 0.62, texto: fmt(v), tam, peso: 700, color: TEMA.tinta, alinear: 'center' });
        this._el({ tipo: 'barra', x: xa + bw + 14, y: this.y + alto - 10, w: anchoCtl - 2 * bw - 28, h: 6, f: (v - o.min) / (o.max - o.min) });
        this._el({ tipo: 'boton', x: xa + anchoCtl - bw, y: this.y, w: bw, h: alto, texto: '+', tam: tam * 1.3, fn: () => cb(o.id, Math.min(o.max, +(v + o.paso).toFixed(4))) });
        this.y += alto + 12;
      }
    }
    return this;
  }

  _partir(texto, tam, ancho, peso) {
    const ctx = this.ctx; ctx.font = `${peso} ${tam}px ${FUENTE}`;
    const out = [];
    for (const parr of String(texto).split('\n')) {
      let l = '';
      for (const p of parr.split(' ')) {
        const prueba = l ? l + ' ' + p : p;
        if (ctx.measureText(prueba).width > ancho && l) { out.push(l); l = p; } else l = prueba;
      }
      out.push(l);
    }
    return out;
  }

  pintar() {
    const ctx = this.ctx, w = this.w, h = this.h;
    ctx.clearRect(0, 0, w, h);
    if (this.fondo) { ctx.fillStyle = this.fondo; redondo(ctx, 0, 0, w, h, 28); ctx.fill(); ctx.strokeStyle = TEMA.borde; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.textBaseline = 'top';
    for (const e of this.elementos) {
      if (e.tipo === 'texto') {
        ctx.font = `${e.peso} ${e.tam}px ${FUENTE}`; ctx.fillStyle = e.color; ctx.textAlign = e.alinear || 'left';
        if (e.espaciado && 'letterSpacing' in ctx) ctx.letterSpacing = `${e.espaciado}px`;
        ctx.fillText(e.texto, e.x, e.y);
        if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      } else if (e.tipo === 'caja') {
        ctx.fillStyle = e.color; redondo(ctx, e.x, e.y, e.w, e.h, e.radio); ctx.fill();
      } else if (e.tipo === 'barra') {
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; redondo(ctx, e.x, e.y, e.w, e.h, 3); ctx.fill();
        ctx.fillStyle = TEMA.acento; redondo(ctx, e.x, e.y, Math.max(6, e.w * e.f), e.h, 3); ctx.fill();
      } else if (e.tipo === 'boton') {
        const sobre = this.sobre === e;
        ctx.fillStyle = e.activo ? TEMA.activo : sobre ? TEMA.botonSobre : TEMA.boton;
        redondo(ctx, e.x, e.y, e.w, e.h, 14); ctx.fill();
        if (sobre && !e.activo) { ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 3; ctx.stroke(); }
        ctx.fillStyle = e.deshabilitado ? 'rgba(255,255,255,0.3)' : e.activo ? TEMA.tintaActivo : TEMA.tinta;
        ctx.textAlign = 'center';
        if (e.sub) {
          ctx.font = `700 ${e.tam}px ${FUENTE}`; ctx.fillText(e.texto, e.x + e.w / 2, e.y + e.h * 0.22);
          ctx.font = `400 ${e.tam * 0.62}px ${FUENTE}`; ctx.fillStyle = e.activo ? TEMA.tintaActivo : TEMA.suave;
          const ls = this._partir(e.sub, e.tam * 0.62, e.w - 24, 400);
          ls.slice(0, 3).forEach((l, i) => ctx.fillText(l, e.x + e.w / 2, e.y + e.h * 0.22 + e.tam * 1.35 + i * e.tam * 0.8));
        } else {
          ctx.font = `600 ${e.tam}px ${FUENTE}`; ctx.fillText(e.texto, e.x + e.w / 2, e.y + e.h / 2 - e.tam * 0.6);
        }
      } else if (e.tipo === 'muestra') {
        ctx.fillStyle = e.color; redondo(ctx, e.x, e.y, e.w, e.h, e.w / 2); ctx.fill();
        ctx.lineWidth = e.activo ? 6 : 2; ctx.strokeStyle = e.activo ? '#ffffff' : 'rgba(255,255,255,0.25)'; ctx.stroke();
      }
    }
    ctx.textAlign = 'left';
    this.tex.needsUpdate = true;
    return this;
  }

  _enUV(uv) {
    const x = uv.x * this.w, y = (1 - uv.y) * this.h;
    for (let i = this.elementos.length - 1; i >= 0; i--) {
      const e = this.elementos[i];
      if ((e.tipo === 'boton' || e.tipo === 'muestra') && e.fn && !e.deshabilitado && x >= e.x && x <= e.x + e.w && y >= e.y && y <= e.y + e.h) return e;
    }
    return null;
  }
  flotar(uv) { const e = uv ? this._enUV(uv) : null; if (e !== this.sobre) { this.sobre = e; this.pintar(); return true; } return false; }
  pulsar(uv) { const e = this._enUV(uv); if (e) { e.fn(); return true; } return false; }
  destruir() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.tex.dispose(); }
}

function redondo(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/**
 * Puntero láser: con cualquier panel interactivo visible a la vista, cada mano lanza un rayo;
 * si toca un panel marca mano.ocupadaUI (los juegos ignoran ese gatillo) y el gatillo pulsa.
 * En el PC el ratón hace de rayo.
 */
export class Puntero {
  constructor(escena, camara, entrada, audio) {
    this.escena = escena; this.camara = camara; this.entrada = entrada; this.audio = audio;
    this.paneles = new Set();
    this.rc = new THREE.Raycaster();
    this.lasers = entrada.manos.map(() => {
      const g = new THREE.Group();
      const linea = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false }));
      const punto = new THREE.Mesh(new THREE.SphereGeometry(0.006, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      g.add(linea); g.userData = { linea, punto }; g.visible = false; punto.visible = false;
      escena.add(g, punto);
      return g;
    });
  }
  registrar(panel) { this.paneles.add(panel); return panel; }
  quitar(panel) { this.paneles.delete(panel); }

  actualizar() {
    const visibles = [...this.paneles].filter(p => p.interactivo && esVisible(p.mesh)).map(p => p.mesh);
    const enXR = this.entrada.modo === 'xr';
    this.entrada.manos.forEach((m, i) => {
      const laser = this.lasers[i];
      m.ocupadaUI = false; laser.visible = false; laser.userData.punto.visible = false;
      if (!visibles.length || !m.conectada) return;
      if (!enXR && m.lado === 'izq') return;
      const o = new THREE.Vector3(), q = new THREE.Quaternion();
      m.rayo.getWorldPosition(o); m.rayo.getWorldQuaternion(q);
      const d = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      this.rc.set(o, d); this.rc.far = 6;
      const hit = this.rc.intersectObjects(visibles, false)[0];
      const panel = hit?.object.userData.panel;
      for (const mesh of visibles) if (mesh.userData.panel !== panel || !hit) mesh.userData.panel._manos?.delete(m.lado);
      if (!hit) { for (const mesh of visibles) { const p = mesh.userData.panel; if (!p._manos?.size) p.flotar(null); } return; }
      m.ocupadaUI = true;
      (panel._manos ||= new Set()).add(m.lado);
      if (panel.flotar(hit.uv) && panel.sobre) m.vibrar(0.15, 10);
      if (enXR) {
        laser.visible = true; laser.position.copy(o); laser.quaternion.copy(q);
        laser.userData.linea.scale.set(1, 1, hit.distance);
        laser.userData.punto.visible = true; laser.userData.punto.position.copy(hit.point);
      }
      if (m.pulsado('gatillo') || m.pulsado('a')) {
        if (panel.pulsar(hit.uv)) { m.vibrar(0.4, 25); this.audio?.sonar('clic', { volumen: 0.5 }); }
      }
    });
  }
}

function esVisible(o) { for (let x = o; x; x = x.parent) { if (!x.visible) return false; if (x.isScene) return true; } return false; }
