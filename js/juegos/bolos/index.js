// Bolos: bolera con pista aceitada (gancho real por fricción), bola con agarre, 10 bolos torneados
// con colisor convexo compuesto, partida oficial de 10 frames, máquina que barre y recoloca y retorno
// de bola. RV: bolera completa. RM: la pista sale de tu suelo y entra en la bolera por un portal
// (o pista corta adaptada a la habitación). PC: arrastrar el ratón hacia arriba y soltar; la curva
// del arrastre y las flechas ← → dan efecto.
import * as THREE from 'three';
import { M, posicionesBolos, friccionPista } from './medidas.js';
import { geometriaBolo, materialBolo, propiedadesBolo, envolventesBolo, materialBola, AGUJEROS, dirEsfera } from './modelos.js';
import { construirBolera, geometriaCanaleta } from './bolera.js';
import { calcular, tocaRackNuevo, pintarTabla } from './puntuacion.js';
import { prepararSonidos } from './sonido.js';

const LB = 0.45359237;
const COLORES = ['#8e1b2b', '#1f4fb4', '#0f7a5a', '#d98a1c', '#18181d', '#6a2bb8', '#d9d9e0'];

export default {
  id: 'bolos',
  nombre: 'Bolos',
  descripcion: 'Bolera reglamentaria con aceite en la pista: gira la muñeca al soltar y la bola engancha al final. Coge la bola con el agarre, balancea el brazo y abre la mano. 10 frames con strikes y spares.',
  opciones: [
    { id: 'peso', nombre: 'Peso de la bola', tipo: 'opcion', opciones: [{ v: 10, n: '10 lb' }, { v: 12, n: '12 lb' }, { v: 14, n: '14 lb' }, { v: 15, n: '15 lb' }, { v: 16, n: '16 lb' }], porFila: 5, def: 14 },
    { id: 'color', nombre: 'Color de la bola', tipo: 'color', opciones: COLORES, def: '#8e1b2b' },
    { id: 'acabado', nombre: 'Acabado', tipo: 'opcion', opciones: [{ v: 'pulido', n: 'Pulido' }, { v: 'perlado', n: 'Perlado' }, { v: 'mate', n: 'Mate' }], def: 'pulido' },
    { id: 'luz', nombre: 'Iluminación', tipo: 'opcion', opciones: [{ v: 'normal', n: 'Normal' }, { v: 'cosmica', n: 'Cósmica' }], def: 'normal' },
    { id: 'ayudas', nombre: 'Guía y estela', tipo: 'si', def: true },
    { id: 'potencia', nombre: 'Fuerza del brazo', tipo: 'numero', min: 0.8, max: 1.6, paso: 0.1, def: 1.1, formato: v => `${Math.round(v * 100)} %` },
    { id: 'efecto', nombre: 'Efecto de muñeca', tipo: 'numero', min: 0.5, max: 2, paso: 0.25, def: 1, formato: v => `${Math.round(v * 100)} %` },
    { id: 'rm', nombre: 'Pista en RM', tipo: 'opcion', opciones: [{ v: 'portal', n: 'Portal a la bolera' }, { v: 'corta', n: 'Corta (cabe en tu sala)' }], porFila: 2, def: 'portal' },
    { id: 'largoCorta', nombre: 'Largo pista corta', tipo: 'numero', min: 3, max: 10, paso: 0.5, def: 6, formato: v => `${v.toFixed(1)} m` },
  ],

  async crear(ctx) {
    const { raiz, entrada, audio, entorno, sitio, escena, renderer, camara } = ctx;
    const R = await ctx.fisica.cargarRapier();
    const op = { ...ctx.opciones };
    prepararSonidos(audio);
    const hdri = await entorno.cargarHDRI(renderer, 'bolera');
    escena.environment = hdri.entorno;
    escena.environmentIntensity = 0.9;
    const clippingAntes = renderer.localClippingEnabled;

    const pistaG = new THREE.Group(); pistaG.name = 'pistaBolos'; raiz.add(pistaG);
    const qPistaInv = new THREE.Quaternion();
    if (ctx.modo !== 'ar') pistaG.position.set(0, 0, -1.2);

    // ---------- estado de juego ----------
    let J = null;                  // todo lo montado (física, mallas, bolera)
    let tiradas = [];
    let enPie = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    let fase = 'montando';          // colocando | lista | rodando | asentando | maquina
    let tFase = 0;
    let mensaje = '';
    let instantanea = null;         // para «Repetir tirada»
    const datos = ctx.datos();
    let record = datos.record || 0;
    let giroPC = 0;
    const pc = ctx.modo === 'pc';

    // ---------- utilidades ----------
    const v3 = () => new THREE.Vector3();
    const aLocalP = (w, out = v3()) => pistaG.worldToLocal(out.copy(w));
    const aLocalV = (w, out = v3()) => out.copy(w).applyQuaternion(qPistaInv);
    const aMundoP = (l, out = v3()) => pistaG.localToWorld(out.copy(l));

    // ---------- montaje ----------
    function distanciaPared(origen, dir) {
      let mejor = null;
      for (const p of sitio.paredes()) {
        const n = p.normal, den = n.dot(dir);
        if (Math.abs(den) < 0.25) continue;
        const t = n.dot(p.centro.clone().sub(origen)) / den;
        if (t < 1 || t > 25) continue;
        const hit = origen.clone().addScaledVector(dir, t);
        const ext = Math.max(...p.poligono.map(q => Math.hypot(q.x - p.centro.x, q.z - p.centro.z)));
        if (Math.hypot(hit.x - p.centro.x, hit.z - p.centro.z) > ext + 0.3) continue;
        if (mejor === null || t < mejor) mejor = t;
      }
      return mejor;
    }

    function montar() {
      pistaG.updateMatrixWorld(true);
      qPistaInv.copy(pistaG.quaternion).invert();
      let L = M.focoAlBolo, aceite = M.aceiteReal, portal = null, corta = false;
      if (ctx.modo === 'ar') {
        const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(pistaG.quaternion);
        const pared = distanciaPared(pistaG.position.clone().setY(1), dir);
        if (op.rm === 'corta') {
          corta = true;
          L = THREE.MathUtils.clamp(Math.min(op.largoCorta, pared ? pared - 1.25 : 99), 2.5, 10);
          aceite = L * 0.62;
        } else portal = THREE.MathUtils.clamp(pared ? pared - 0.03 : 3.2, 1.6, 9);
      }
      const bolera = construirBolera(ctx, { L, aceite, modo: ctx.modo, portal, corta });
      pistaG.add(bolera.grupo);
      if (portal) { renderer.localClippingEnabled = true; bolera.actualizarRecortes(); }
      const extra = new THREE.Group(); pistaG.add(extra);
      if (ctx.modo === 'ar') {
        const largo = (portal ?? L + 2) + 3.5;
        const rs = entorno.receptorSombras(4, largo, 0.4); rs.position.set(0, 0.002, 3 - largo / 2); extra.add(rs);
      }

      // ---- física ----
      const f = new ctx.fisica.Fisica(R, { hz: 180, maxPasos: 9 });
      try { f.mundo.numSolverIterations = 8; } catch { /* versión sin el ajuste */ }
      const tipos = new Map();
      const fijo = (desc, tipo) => { const c = f.mundo.createCollider(desc); tipos.set(c.handle, tipo); return c; };
      const fin = bolera.finCubierta, largoPista = bolera.largoPista;
      fijo(R.ColliderDesc.cuboid(4, 0.05, 3).setTranslation(0, -0.05, 3).setFriction(0.5), 'suelo');
      const colPista = fijo(R.ColliderDesc.cuboid(M.mitad, 0.05, largoPista / 2).setTranslation(0, -0.05, -largoPista / 2)
        .setFriction(M.muAceite).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0.1), 'pista');
      fijo(R.ColliderDesc.cuboid(M.mitad, 0.05, (fin - largoPista) / 2).setTranslation(0, -0.05, -(largoPista + fin) / 2).setFriction(0.24).setRestitution(0.2), 'cubierta');
      for (const lado of [1, -1]) {
        const g = geometriaCanaleta(lado * M.mitad, lado, -0.05, fin, 30, 10);
        const pos = new Float32Array(g.attributes.position.array), idx = new Uint32Array(g.index.array);
        fijo(R.ColliderDesc.trimesh(pos, idx).setFriction(0.3).setRestitution(0.1), 'canaleta');
        g.dispose();
        fijo(R.ColliderDesc.cuboid(0.06, 0.05, fin / 2).setTranslation(lado * (M.borde + 0.06), -0.02, -fin / 2), 'separador');
        fijo(R.ColliderDesc.cuboid(0.025, 0.4, (fin + 1.25 - (L - 0.7)) / 2).setTranslation(lado * (M.borde + 0.025), 0.1, -((L - 0.7) + (fin + 1.25)) / 2).setRestitution(0.35).setFriction(0.3), 'lateral');
      }
      fijo(R.ColliderDesc.cuboid(M.borde, 0.05, 0.7).setTranslation(0, -0.31, -(fin + 0.6)).setFriction(0.6), 'foso');
      fijo(R.ColliderDesc.cuboid(M.borde, 0.5, 0.03).setTranslation(0, 0.25, -(fin + 0.75)).setRestitution(0.02).setFriction(0.8), 'cortina');
      fijo(R.ColliderDesc.cuboid(M.borde, 0.6, 0.05).setTranslation(0, 0.3, -(fin + 1.25)), 'fondo');
      fijo(R.ColliderDesc.cuboid(M.borde, 0.03, (fin + 1.2 - (L - 0.85)) / 2).setTranslation(0, 1.05, -((L - 0.85) + fin + 1.2) / 2), 'techo');

      // bolos
      const props = propiedadesBolo(), hulls = envolventesBolo();
      const geoB = geometriaBolo(), matB = materialBolo();
      const spots = posicionesBolos(L);
      const bolos = spots.map((s, i) => {
        const cuerpo = f.mundo.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(s.x, 0, s.z).setCcdEnabled(true)
          .setAdditionalMassProperties(props.masa, { x: 0, y: props.cm, z: 0 }, props.inercia, { x: 0, y: 0, z: 0, w: 1 })
          .setLinearDamping(0.05).setAngularDamping(0.15));
        for (const h of hulls) {
          const d = R.ColliderDesc.convexHull(h);
          if (!d) continue;
          d.setDensity(0).setFriction(0.32).setRestitution(0.55).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
          const c = f.mundo.createCollider(d, cuerpo); tipos.set(c.handle, 'bolo');
        }
        const malla = new THREE.Mesh(geoB, matB); malla.castShadow = true; malla.receiveShadow = true; malla.name = 'bolo' + (i + 1);
        extra.add(malla); f.vincular(cuerpo, malla);
        return { i, cuerpo, malla, spot: s, activo: true };
      });

      // bola
      const geoBola = new THREE.SphereGeometry(M.radioBola, 64, 40);
      const mallaBola = new THREE.Mesh(geoBola, materialBola(op.color, op.acabado, entorno.ruido2D));
      mallaBola.castShadow = true; mallaBola.name = 'bola'; extra.add(mallaBola);
      const cuerpoBola = f.mundo.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(bolera.retorno.userData.reposo.x, bolera.retorno.userData.reposo.y, bolera.retorno.userData.reposo.z).setCcdEnabled(true).setCanSleep(false));
      const colBola = f.mundo.createCollider(R.ColliderDesc.ball(M.radioBola).setMass(op.peso * LB).setFriction(1).setFrictionCombineRule(R.CoefficientCombineRule.Min)
        .setRestitution(0.2).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), cuerpoBola);
      tipos.set(colBola.handle, 'bola');
      mallaBola.position.copy(bolera.retorno.userData.reposo);

      // barredora (cinemática: empuja de verdad los bolos caídos al foso)
      const cuerpoBarr = f.mundo.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 3, -(L - 0.55)));
      f.mundo.createCollider(R.ColliderDesc.cuboid(M.mitad + 0.06, 0.065, 0.03).setFriction(0.2), cuerpoBarr);

      // aceite: la fricción de la pista depende de dónde esté la bola
      f.cadaPaso(() => {
        if (!cuerpoBola.isDynamic()) return;
        colPista.setFriction(friccionPista(-cuerpoBola.translation().z, aceite));
      });
      f.alContacto(alContacto);

      // sombras de contacto (oclusión falsa bajo bolos y bola)
      const texSombra = entorno.texturaLienzo(64, 64, (g, w, h) => {
        const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
      });
      const matSombra = new THREE.MeshBasicMaterial({ map: texSombra, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
      const geoSombra = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      const sombras = [...bolos.map(() => 0.13), 0.24].map(s => { const m = new THREE.Mesh(geoSombra, matSombra.clone()); m.scale.setScalar(s); m.renderOrder = 1; extra.add(m); return m; });

      // estela y guía (ayudas)
      const NE = 400;
      const geoEstela = new THREE.BufferGeometry();
      geoEstela.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NE * 2 * 3), 3));
      const idxE = []; for (let i = 0; i < NE - 1; i++) { const a = 2 * i; idxE.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      geoEstela.setIndex(idxE); geoEstela.setDrawRange(0, 0);
      const estela = new THREE.Mesh(geoEstela, new THREE.MeshBasicMaterial({ color: '#ffcf6b', transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
      estela.frustumCulled = false; estela.renderOrder = 2; extra.add(estela);
      const guia = new THREE.Mesh(new THREE.PlaneGeometry(0.014, 1).rotateX(-Math.PI / 2).translate(0, 0.004, -0.5), new THREE.MeshBasicMaterial({ color: '#7fe7ff', transparent: true, opacity: 0.5, depthWrite: false }));
      guia.visible = false; guia.renderOrder = 2; extra.add(guia);

      // marcador
      const tabla = new ctx.Panel({ ancho: 1.56, alto: 0.41, ppm: 1200, interactivo: false, fondo: null, nombre: 'tablaBolos' });
      tabla.mesh.material.depthTest = true;
      if (ctx.modo === 'ar') {
        if (portal) { tabla.mesh.position.set(0, 2.62, -(portal - 0.06)); tabla.mesh.scale.setScalar(Math.max(1, portal / 3)); }
        else { tabla.mesh.position.set(-(M.borde + 0.75), 1.35, -Math.min(1.6, L * 0.4)); tabla.mesh.rotation.y = 0.45; tabla.mesh.scale.setScalar(0.8); }
      } else tabla.mesh.position.set(0, 2.45, -2.44);
      extra.add(tabla.mesh);

      // bucles de sonido
      const rodar = audio.bucle('bolos.rodar', { en: aMundoP(mallaBola.position) });
      const canal = audio.bucle('bolos.canaleta', { en: aMundoP(mallaBola.position) });

      J = { f, bolera, extra, L, aceite, portal, corta, fin, largoPista, colPista, bolos, mallaBola, cuerpoBola, colBola, cuerpoBarr, tipos,
        sombras, estela, guia, NE, nEstela: 0, tabla, rodar, canal, matB,
        bola: { estado: 'rack', mano: null, boton: null, hist: [], tocoBolos: false, dMax: 0, quieta: 0, t: 0, ultimoSonido: 0, enFoso: false },
        maq: null, ret: null, sonidos: { t: 0, n: 0 } };
      aplicarLuz();
      J.guia.visible = false; estela.visible = op.ayudas;
      for (const b of bolos) b.activo = true;
      enPie = new Set(bolos.map(b => b.i));
      fase = 'lista'; tFase = 0;
      pintar();
      if (pc) colocarCamaraPC(true);
    }

    function desmontar() {
      if (!J) return;
      J.rodar.parar(); J.canal.parar();
      J.f.destruir();
      J.tabla.destruir();
      entorno.liberar(J.bolera.grupo); J.bolera.grupo.removeFromParent();
      entorno.liberar(J.extra); J.extra.removeFromParent();
      J = null;
    }

    // ---------- materiales en caliente ----------
    function aplicarLuz() {
      if (!J) return;
      const c = op.luz === 'cosmica';
      J.bolera.iluminacion(c);
      J.matB.emissiveIntensity = c ? 0.55 : 0;
      J.mallaBola.material.emissiveIntensity = c ? 0.35 : 0;
      escena.environmentIntensity = c ? 0.3 : 0.9;
      pintar();
    }
    function aplicarBola() {
      if (!J) return;
      const viejo = J.mallaBola.material;
      J.mallaBola.material = materialBola(op.color, op.acabado, entorno.ruido2D);
      viejo.map?.dispose(); viejo.dispose();
      try { J.colBola.setMass(op.peso * LB); } catch { /* sin setMass */ }
      aplicarLuz();
    }

    // ---------- marcador ----------
    function pintar() {
      if (!J) return;
      pintarTabla(J.tabla, tiradas, { record, enPie, mensaje, cosmico: op.luz === 'cosmica' });
    }

    // ---------- sonidos de contacto ----------
    function alContacto(c1, c2, empieza) {
      if (!empieza || !J) return;
      const t1 = J.tipos.get(c1.handle), t2 = J.tipos.get(c2.handle);
      const b1 = c1.parent(), b2 = c2.parent();
      const v1 = b1 ? b1.linvel() : { x: 0, y: 0, z: 0 }, v2 = b2 ? b2.linvel() : { x: 0, y: 0, z: 0 };
      const vrel = Math.hypot(v1.x - v2.x, v1.y - v2.y, v1.z - v2.z);
      const ahora = performance.now();
      const pos = aMundoP(new THREE.Vector3().copy((b1 && t1 !== 'pista' ? b1 : b2)?.translation() || { x: 0, y: 0, z: 0 }));
      const par = [t1, t2].sort().join('-');
      if (par === 'bola-bolo') {
        if (!J.bola.tocoBolos) {
          J.bola.tocoBolos = true;
          audio.sonar('bolos.estruendo', { en: pos, volumen: Math.min(1.4, 0.35 + vrel / 7), tono: 0.95 + Math.random() * 0.1, distanciaRef: 3 });
          J.bola.mano?.vibrar?.(0.25, 80);
          (J.bola.ultimaMano)?.vibrar(Math.min(1, vrel / 10), 120);
        }
        audio.sonar('bolos.impacto', { en: pos, volumen: Math.min(1.2, vrel / 6), tono: 0.9 + Math.random() * 0.2, distanciaRef: 2.5 });
        return;
      }
      if (vrel < 0.35) return;
      if (ahora - J.sonidos.t < 18) return;
      J.sonidos.t = ahora;
      if (par === 'bolo-bolo') audio.sonar(Math.random() < 0.5 ? 'bolos.madera' : 'bolos.madera2', { en: pos, volumen: Math.min(1, vrel / 4), tono: 0.88 + Math.random() * 0.3, distanciaRef: 2 });
      else if (t1 === 'bolo' || t2 === 'bolo') audio.sonar('bolos.madera2', { en: pos, volumen: Math.min(0.7, vrel / 6), tono: 0.65 + Math.random() * 0.15, distanciaRef: 2 });
      else if (par === 'bola-pista' || par === 'bola-suelo' || par === 'bola-cubierta') {
        if (Math.abs(v1.y - v2.y) > 0.6) audio.sonar('bolos.caida', { en: pos, volumen: Math.min(1, Math.abs(v1.y - v2.y) / 3), distanciaRef: 2 });
      }
    }

    // ---------- bola: agarrar, sostener, soltar ----------
    const HOLD = new THREE.Vector3(0, -0.085, 0.03);   // centro de la bola respecto a la palma (espacio de agarre)
    const qOffset = (() => {
      // en la bola: dirección hacia los agujeros (A) y del pulgar a los dedos (B)
      const ds = AGUJEROS.map(a => dirEsfera(a.lon, a.lat));
      const A = ds.reduce((s, d) => s.add(d), v3()).normalize();
      const B = ds[0].clone().add(ds[1]).multiplyScalar(0.5).sub(ds[2]); B.addScaledVector(A, -B.dot(A)).normalize();
      // en la mano: hacia la palma (−HOLD) y adelante (−Z)
      const a = HOLD.clone().negate().normalize();
      const b = new THREE.Vector3(0, 0, -1); b.addScaledVector(a, -b.dot(a)).normalize();
      const mb = new THREE.Matrix4().makeBasis(A, B, A.clone().cross(B));
      const mh = new THREE.Matrix4().makeBasis(a, b, a.clone().cross(b));
      return new THREE.Quaternion().setFromRotationMatrix(mh.multiply(mb.invert()));
    })();
    function poseEnMano(mano, pos, quat) {
      pos.copy(HOLD).applyQuaternion(mano.quat).add(mano.pos);
      quat.copy(mano.quat).multiply(qOffset);
    }
    const _p = v3(), _q = new THREE.Quaternion(), _w = v3();

    function bolaKinematica() {
      const c = J.cuerpoBola;
      if (!c.isKinematic()) c.setBodyType(R.RigidBodyType.KinematicPositionBased, true);
      J.f.desvincular(c);
    }
    function bolaARack() {
      const r = J.bolera.retorno.userData.reposo;
      bolaKinematica();
      J.cuerpoBola.setEnabled(true);
      J.f.colocar(J.cuerpoBola, r);
      J.mallaBola.position.copy(r); J.mallaBola.visible = true;
      J.bola.estado = 'rack'; J.bola.mano = null;
    }
    function coger(mano, boton, armado = true) {
      bolaKinematica();
      J.bola.estado = 'mano'; J.bola.mano = mano; J.bola.boton = boton; J.bola.hist = []; J.bola.armado = armado;
      mano.vibrar(0.5, 40);
    }
    function soltar(v, w) {
      const b = J.bola, c = J.cuerpoBola;
      const quien = b.mano; b.ultimaMano = quien; b.mano = null;
      if (calcular(tiradas).terminada) { tiradas = []; mensaje = ''; pintar(); }
      tomarInstantanea();
      J.ret = null; c.setEnabled(true); J.mallaBola.visible = true;
      c.setBodyType(R.RigidBodyType.Dynamic, true);
      J.f.colocar(c, J.mallaBola.position, J.mallaBola.quaternion);
      c.setLinvel(v, true); c.setAngvel(w, true);
      J.f.vincular(c, J.mallaBola);
      b.estado = 'libre'; b.tocoBolos = false; b.dMax = 0; b.quieta = 0; b.t = 0; b.enFoso = false;
      J.nEstela = 0; J.estela.geometry.setDrawRange(0, 0);
      quien?.vibrar?.(0.3, 30);
      fase = 'rodando'; tFase = 0;
    }

    /** Velocidad y giro de salida a partir de la mano (suavizado: media de los últimos fotogramas). */
    function salidaDesdeMano() {
      const h = J.bola.hist.slice(-4);
      const v = v3(), w = v3();
      for (const s of h) { v.add(s.v); w.add(s.w); }
      v.divideScalar(Math.max(1, h.length)); w.divideScalar(Math.max(1, h.length));
      aLocalV(v, v); aLocalV(w, w);
      const horiz = new THREE.Vector3(v.x, 0, v.z);
      const vel = horiz.length();
      const dir = vel > 0.2 ? horiz.clone().normalize() : new THREE.Vector3(0, 0, -1);
      horiz.multiplyScalar(op.potencia);
      const out = new THREE.Vector3(horiz.x, Math.min(v.y, 1.5), horiz.z);
      if (out.length() > 12) out.setLength(12);
      // giro: la componente de la rotación de la mano a lo largo de la dirección de salida (giro de muñeca)
      const lateral = THREE.MathUtils.clamp(w.dot(dir) * 2.2 * op.efecto, -40, 40);
      const rodadura = new THREE.Vector3(0, 1, 0).cross(dir).multiplyScalar(0.15 * out.length() / M.radioBola);
      const giro = dir.clone().multiplyScalar(lateral).add(rodadura);
      giro.y += THREE.MathUtils.clamp(w.y * 0.3, -8, 8);
      return { v: out, w: giro };
    }

    function entradaXR() {
      const b = J.bola;
      if (b.estado === 'rack' && fase === 'lista') {
        for (const m of [entrada.der, entrada.izq]) {
          if (!m.conectada) continue;
          const cerca = m.pos.distanceTo(aMundoP(J.mallaBola.position, _w)) < 0.24;
          if (cerca && m.pulsado('agarre')) { coger(m, 'agarre'); return; }
          if (cerca && m.pulsado('gatillo') && !m.ocupadaUI) { coger(m, 'gatillo'); return; }
          // llamar a la bola: A / X
          if (m.pulsado('a')) { coger(m, 'agarre', m.mantenido('agarre')); avisar('Aprieta el agarre para sujetarla'); return; }
        }
      }
      if (b.estado === 'mano') {
        const m = b.mano;
        poseEnMano(m, _p, _q);
        aLocalP(_p, J.mallaBola.position);
        J.mallaBola.quaternion.copy(qPistaInv).multiply(_q);
        J.cuerpoBola.setNextKinematicTranslation(J.mallaBola.position);
        b.hist.push({ v: m.velocidadEn(_p, v3()), w: m.velAng.clone() });
        if (b.hist.length > 8) b.hist.shift();
        if (!b.armado) { if (m.mantenido(b.boton)) b.armado = true; else return; }
        const suelta = b.boton === 'agarre' ? !m.mantenido('agarre') : !m.mantenido('gatillo') && !m.mantenido('agarre');
        if (suelta) { const s = salidaDesdeMano(); soltar(s.v, s.w); }
      }
    }

    // PC: la bola sigue al ratón en la línea de falta; arrastrar hacia arriba y soltar lanza
    const arrastre = { activo: false, muestras: [] };
    function entradaPC(dt) {
      const b = J.bola;
      if (entrada.teclaPulsada('ArrowLeft')) giroPC = Math.max(-1, giroPC - 0.25);
      if (entrada.teclaPulsada('ArrowRight')) giroPC = Math.min(1, giroPC + 0.25);
      if (entrada.teclaPulsada('ArrowDown')) giroPC = 0;
      hudPC();
      if (fase !== 'lista') { arrastre.activo = false; return; }
      if (b.estado === 'rack') { bolaKinematica(); b.estado = 'raton'; }
      if (b.estado !== 'raton') return;
      const r = entrada.raton;
      if (!arrastre.activo) {
        const x = THREE.MathUtils.clamp(r.x * 0.75, -M.mitad + 0.12, M.mitad - 0.12);
        J.mallaBola.position.lerp(_p.set(x, M.radioBola + 0.004, 0.35), Math.min(1, dt * 14));
        J.mallaBola.rotation.set(0, 0, 0);
        J.cuerpoBola.setNextKinematicTranslation(J.mallaBola.position);
        J.guia.visible = op.ayudas; J.guia.position.set(J.mallaBola.position.x, 0, 0.35); J.guia.rotation.y = 0; J.guia.scale.z = J.L + 0.35;
        if (entrada.der.pulsado('gatillo') && !entrada.der.ocupadaUI) { arrastre.activo = true; arrastre.muestras = [{ t: performance.now() / 1000, x: r.x, y: r.y }]; }
        return;
      }
      const t = performance.now() / 1000;
      arrastre.muestras.push({ t, x: r.x, y: r.y });
      if (entrada.der.mantenido('gatillo')) {
        // la bola se adelanta un poco mientras arrastras (sensación de balanceo)
        const m0 = arrastre.muestras[0];
        J.mallaBola.position.z = 0.35 - THREE.MathUtils.clamp((r.y - m0.y) * 0.25, -0.1, 0.25);
        J.cuerpoBola.setNextKinematicTranslation(J.mallaBola.position);
        const ang = Math.atan2(r.x - m0.x, Math.max(0.05, r.y - m0.y)) * 0.12;
        J.guia.rotation.y = -ang;
        return;
      }
      arrastre.activo = false;
      const ms = arrastre.muestras, ult = ms[ms.length - 1];
      const rec = ms.filter(s => ult.t - s.t <= 0.1);
      const p0 = rec[0], dtm = Math.max(0.016, ult.t - p0.t);
      const vy = (ult.y - p0.y) / dtm;
      const velocidad = THREE.MathUtils.clamp(vy * 2.4 * op.potencia, 0, 11);
      if (velocidad < 1.5) { avisar('Arrastra hacia arriba más rápido y suelta'); return; }
      // dirección: primera mitad del arrastre; giro: cuánto se curva la segunda mitad + flechas
      const mid = ms[Math.floor(ms.length / 2)], ini = ms[0];
      const a1 = Math.atan2(mid.x - ini.x, Math.max(0.02, mid.y - ini.y)), a2 = Math.atan2(ult.x - mid.x, Math.max(0.02, ult.y - mid.y));
      const ang = THREE.MathUtils.clamp(a1 * 0.12, -0.06, 0.06);
      const curva = THREE.MathUtils.clamp(a2 - a1, -1.2, 1.2);
      const lateral = THREE.MathUtils.clamp((-curva * 22 - giroPC * 30) * op.efecto, -40, 40);
      lanzar({ v: velocidad, ang, giro: lateral, x: J.mallaBola.position.x, z: J.mallaBola.position.z });
    }

    /** Lanza la bola desde (x, z) local con velocidad v (m/s), ángulo ang (rad, + hacia la derecha) y giro lateral (rad/s, + engancha a la izquierda). */
    function lanzar({ v = 8, ang = 0, giro = 0, x = 0, z = -0.25, rodadura = 0.15, y = M.radioBola + 0.003 }) {
      if (!J) return;
      bolaKinematica();
      J.mallaBola.position.set(x, y, z); J.mallaBola.quaternion.identity();
      const dir = new THREE.Vector3(Math.sin(ang), 0, -Math.cos(ang));
      const vel = dir.clone().multiplyScalar(v);
      const w = dir.clone().multiplyScalar(-giro).add(new THREE.Vector3(0, 1, 0).cross(dir).multiplyScalar(rodadura * v / M.radioBola));
      J.bola.mano = null;
      J.guia.visible = false;
      soltar(vel, w);
      J.bola.ultimaMano = entrada.der;
    }

    // ---------- fases ----------
    function enPieAhora() {
      const s = new Set();
      for (const b of J.bolos) {
        if (!b.activo) continue;
        const t = b.cuerpo.translation(), r = b.cuerpo.rotation();
        const arriba = 1 - 2 * (r.x * r.x + r.z * r.z);
        const d = -t.z;
        if (arriba > 0.86 && t.y > -0.03 && t.y < 0.08 && Math.abs(t.x) < M.mitad && d > J.largoPista - 0.2 && d < J.fin) s.add(b.i);
      }
      return s;
    }
    function bolosQuietos() {
      for (const b of J.bolos) {
        if (!b.activo || b.cuerpo.isSleeping() || !b.cuerpo.isDynamic()) continue;
        const v = b.cuerpo.linvel(), w = b.cuerpo.angvel();
        if (Math.hypot(v.x, v.y, v.z) > 0.04 || Math.hypot(w.x, w.y, w.z) > 0.25) return false;
      }
      return true;
    }

    function actualizarBolaLibre(dt) {
      const b = J.bola, c = J.cuerpoBola;
      if (!c.isEnabled() || !c.isDynamic()) return;
      const t = c.translation(), v = c.linvel();
      const vel = Math.hypot(v.x, v.y, v.z);
      b.t += dt;
      b.dMax = Math.max(b.dMax, -t.z);
      b.quieta = vel < 0.06 ? b.quieta + dt : 0;
      // estela
      if (op.ayudas && -t.z > -0.5 && t.y > -0.2) {
        const pos = J.estela.geometry.attributes.position;
        const n = J.nEstela;
        const ultimo = n ? new THREE.Vector3(pos.getX(2 * n - 2) / 2 + pos.getX(2 * n - 1) / 2, 0, pos.getZ(2 * n - 2)) : null;
        if (!ultimo || Math.hypot(ultimo.x - t.x, ultimo.z - t.z) > 0.06) {
          if (n < J.NE) {
            const y = Math.max(0.003, t.y - M.radioBola + 0.003);
            pos.setXYZ(2 * n, t.x - 0.012, y, t.z); pos.setXYZ(2 * n + 1, t.x + 0.012, y, t.z);
            J.nEstela++; pos.needsUpdate = true;
            J.estela.geometry.setDrawRange(0, Math.max(0, (J.nEstela - 1) * 6));
          }
        }
      }
      if (-t.z > J.fin + 0.1 || t.y < -0.4) b.enFoso = true;
    }

    function actualizarFase(dt) {
      tFase += dt;
      const b = J.bola;
      if (fase === 'rodando') {
        actualizarBolaLibre(dt);
        const terminada = b.enFoso || b.quieta > 0.8 || b.t > 14;
        if (!terminada) return;
        if (b.dMax < 0.4) {               // no ha llegado a la pista: tirada nula, la bola vuelve
          avisar('Tirada nula: suelta la bola rodando hacia los bolos');
          tiradas = instantanea ? [...instantanea.tiradas] : tiradas;
          iniciarRetorno(0.6);
          fase = 'lista'; return;
        }
        fase = 'asentando'; tFase = 0;
      } else if (fase === 'asentando') {
        actualizarBolaLibre(dt);
        if ((tFase > 1.2 && bolosQuietos()) || tFase > 4.5) contar();
      }
    }

    function contar() {
      const ahora = enPieAhora();
      const antes = enPie;
      let caidos = 0;
      for (const i of antes) if (!ahora.has(i)) caidos++;
      tiradas.push(caidos);
      const e = calcular(tiradas);
      const rackNuevo = tocaRackNuevo(tiradas);
      const fueRackLleno = antes.size === 10;
      if (caidos === 10 && fueRackLleno) { mensaje = '¡STRIKE!'; vibrarAmbas(0.9, 220); }
      else if (caidos === antes.size && caidos > 0) { mensaje = '¡SPARE!'; vibrarAmbas(0.6, 150); }
      else if (J.bola.dMax > 0 && caidos === 0) mensaje = esCanaleta() ? 'Canaleta' : 'Cero';
      else mensaje = `${caidos} ${caidos === 1 ? 'bolo' : 'bolos'}`;
      if (e.terminada) {
        const nuevoRecord = e.puntos > record;
        record = Math.max(record, e.puntos);
        const d = ctx.datos();
        ctx.guardarDatos({ ...d, record, partidas: (d.partidas || 0) + 1, ultima: e.puntos });
        mensaje = `Partida: ${e.puntos}${nuevoRecord ? ' · ¡nuevo récord!' : ''}`;
        avisar(mensaje, 4);
      } else if (mensaje.startsWith('¡')) avisar(mensaje, 1.6);
      enPie = rackNuevo ? new Set(J.bolos.map(x => x.i)) : new Set([...antes].filter(i => ahora.has(i)));
      pintarConPie(rackNuevo ? ahora : enPie);
      iniciarMaquina(rackNuevo, ahora);
    }
    let canaletaVista = false;
    function esCanaleta() { return canaletaVista; }
    function pintarConPie(set) { pintarTabla(J.tabla, tiradas, { record, enPie: set, mensaje, cosmico: op.luz === 'cosmica' }); }
    function vibrarAmbas(i, ms) { entrada.der.vibrar(i, ms); entrada.izq.vibrar(i, ms); }

    // ---------- máquina ----------
    const PICK = M.altoBolo - 0.035;       // altura del colocador cuando sus copas abrazan las cabezas
    function iniciarMaquina(rackNuevo, enPieSet) {
      const c = J.cuerpoBola;
      c.setEnabled(false); J.mallaBola.visible = false; J.f.desvincular(c);
      const llevar = rackNuevo ? [] : J.bolos.filter(b => b.activo && enPieSet.has(b.i));
      J.maq = { t: 0, rackNuevo, llevar, dur: rackNuevo ? 3.6 : 4.4, hecho: {} };
      audio.sonar('bolos.maquina', { en: aMundoP(new THREE.Vector3(0, 0.9, -J.L)), volumen: 0.7, distanciaRef: 3 });
      fase = 'maquina'; tFase = 0;
      iniciarRetorno(J.maq.dur);
    }
    const suave = (a, b, t) => { const x = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
    function hacerKinematico(b) { b.cuerpo.setBodyType(R.RigidBodyType.KinematicPositionBased, true); }
    function hacerDinamico(b) { b.cuerpo.setBodyType(R.RigidBodyType.Dynamic, true); b.cuerpo.setLinvel({ x: 0, y: 0, z: 0 }, true); b.cuerpo.setAngvel({ x: 0, y: 0, z: 0 }, true); }
    function desactivar(b) { b.activo = false; b.cuerpo.setEnabled(false); b.malla.visible = false; }

    function actualizarMaquina(dt) {
      const q = J.maq; if (!q) return;
      q.t += dt;
      const t = q.t, barr = J.bolera.barredora, col = J.bolera.colocador, alto = col.userData.alto;
      const zIni = -(J.L - 0.55), zFin = -(J.fin + 0.55);
      const yAbajo = 0.07, yArriba = 0.75;
      let yb, zb, yc;
      if (!q.rackNuevo) {
        yb = THREE.MathUtils.lerp(yArriba, yAbajo, suave(0, 0.5, t) - suave(3.8, 4.3, t));
        zb = THREE.MathUtils.lerp(zIni, zFin, suave(1.5, 2.6, t) - suave(2.6, 3.3, t));
        yc = THREE.MathUtils.lerp(alto, PICK, suave(0.5, 1.0, t) - suave(1.0, 1.5, t) + suave(3.3, 3.8, t) - suave(3.8, 4.3, t));
        if (t >= 1.0 && !q.hecho.coger) {
          q.hecho.coger = true;
          for (const b of q.llevar) {
            const p = b.cuerpo.translation(), r = b.cuerpo.rotation();
            b.base = { x: p.x, y: Math.max(0, p.y), z: p.z, q: { x: r.x, y: r.y, z: r.z, w: r.w } };
            hacerKinematico(b);
          }
        }
        if (q.hecho.coger && !q.hecho.soltar) {
          for (const b of q.llevar) J.f.cinematico(b.cuerpo, { x: b.base.x, y: b.base.y + (yc - PICK), z: b.base.z }, b.base.q);
        }
        if (t >= 3.3 && !q.hecho.limpiar) { q.hecho.limpiar = true; for (const b of J.bolos) if (b.activo && !q.llevar.includes(b)) desactivar(b); }
        if (t >= 3.8 && !q.hecho.soltar) {
          q.hecho.soltar = true;
          for (const b of q.llevar) { J.f.colocar(b.cuerpo, { x: b.base.x, y: b.base.y, z: b.base.z }, b.base.q); hacerDinamico(b); }
        }
      } else {
        yb = THREE.MathUtils.lerp(yArriba, yAbajo, suave(0, 0.5, t) - suave(2.9, 3.4, t));
        zb = THREE.MathUtils.lerp(zIni, zFin, suave(0.5, 1.5, t) - suave(1.5, 2.2, t));
        yc = THREE.MathUtils.lerp(alto, PICK, suave(2.3, 2.9, t) - suave(2.95, 3.5, t));
        if (t >= 2.25 && !q.hecho.limpiar) {
          q.hecho.limpiar = true;
          for (const b of J.bolos) {
            b.activo = true; b.cuerpo.setEnabled(true); b.malla.visible = true;
            hacerKinematico(b);
            J.f.colocar(b.cuerpo, { x: b.spot.x, y: alto - PICK, z: b.spot.z }, { x: 0, y: 0, z: 0, w: 1 });
          }
        }
        if (q.hecho.limpiar && !q.hecho.soltar) for (const b of J.bolos) J.f.cinematico(b.cuerpo, { x: b.spot.x, y: yc - PICK, z: b.spot.z }, { x: 0, y: 0, z: 0, w: 1 });
        if (t >= 2.95 && !q.hecho.soltar) {
          q.hecho.soltar = true;
          for (const b of J.bolos) { J.f.colocar(b.cuerpo, { x: b.spot.x, y: 0, z: b.spot.z }, { x: 0, y: 0, z: 0, w: 1 }); hacerDinamico(b); }
        }
      }
      barr.position.set(0, yb, zb);
      J.f.cinematico(J.cuerpoBarr, { x: 0, y: yb < 0.6 ? yb : 3, z: zb });
      col.position.y = yc;
      if (t >= q.dur) {
        J.maq = null;
        barr.position.copy(barr.userData.reposo); col.position.y = alto;
        J.f.cinematico(J.cuerpoBarr, { x: 0, y: 3, z: zIni });
        fase = 'lista'; tFase = 0; mensaje = '';
        pintar();
      }
    }

    // ---------- retorno de bola ----------
    function iniciarRetorno(dur) {
      J.ret = { t: 0, dur: Math.max(0.6, dur) };
      J.cuerpoBola.setEnabled(false); J.mallaBola.visible = false; J.f.desvincular(J.cuerpoBola);
      J.bola.estado = 'retorno';
    }
    function actualizarRetorno(dt) {
      const r = J.ret; if (!r) return;
      r.t += dt;
      const ini = r.dur - 0.9;
      if (r.t >= ini) {
        if (!r.sono) { r.sono = true; audio.sonar('bolos.retorno', { en: aMundoP(J.bolera.retorno.userData.salida), volumen: 0.8 }); }
        const k = THREE.MathUtils.clamp((r.t - ini) / 0.9, 0, 1), e = 1 - (1 - k) * (1 - k);
        const a = J.bolera.retorno.userData.salida, b = J.bolera.retorno.userData.reposo;
        J.mallaBola.visible = true;
        J.mallaBola.position.lerpVectors(a, b, e);
        J.mallaBola.rotateX(-dt * 6 * (1 - k));
      }
      if (r.t >= r.dur) { J.ret = null; bolaARack(); }
    }

    // ---------- presentación por fotograma ----------
    function actualizarAudioYSombras() {
      const c = J.cuerpoBola, b = J.bola;
      const pos = J.mallaBola.position;
      let volR = 0, tonoR = 1, volC = 0;
      if (c.isEnabled() && c.isDynamic()) {
        const v = c.linvel(), vel = Math.hypot(v.x, v.z), t = c.translation();
        const enPista = Math.abs(t.x) < M.mitad && t.y < M.radioBola + 0.012 && -t.z > -0.6 && -t.z < J.fin;
        const enCanal = Math.abs(t.x) >= M.mitad && Math.abs(t.x) < M.borde && t.y < M.radioBola + 0.01 && -t.z > 0;
        if (enPista) { volR = Math.min(1, vel / 7) * 0.95; tonoR = 0.55 + vel / 12; }
        if (enCanal) { volC = Math.min(1, vel / 6) * 0.8; canaletaVista = !b.tocoBolos; }
      }
      const mundo = aMundoP(pos);
      J.rodar.ajustar(volR, tonoR, mundo);
      J.canal.ajustar(volC, 0.7 + volC * 0.5, mundo);
      // sombras de contacto
      J.bolos.forEach((bo, i) => {
        const s = J.sombras[i];
        s.visible = bo.activo && bo.malla.visible && bo.malla.position.y > -0.05;
        if (!s.visible) return;
        const p = bo.malla.position, qn = bo.malla.quaternion;
        const arriba = 1 - 2 * (qn.x * qn.x + qn.z * qn.z);
        s.position.set(p.x, Math.max(0.0015, 0.0015), p.z);
        s.material.opacity = THREE.MathUtils.clamp(0.25 + arriba * 0.6 - p.y * 4, 0, 0.9);
      });
      const sb = J.sombras[J.sombras.length - 1];
      sb.visible = J.mallaBola.visible && Math.abs(pos.x) < M.mitad;
      if (sb.visible) {
        const h = Math.max(0, pos.y - M.radioBola);
        sb.position.set(pos.x, 0.0015, pos.z); sb.material.opacity = THREE.MathUtils.clamp(0.85 - h * 2.5, 0, 0.85);
        sb.scale.setScalar(0.24 + h * 0.3);
      }
      // guía en RV/RM: desde la bola en la mano, en la dirección en la que miras
      if (!pc) {
        const ver = op.ayudas && b.estado === 'mano';
        J.guia.visible = ver;
        if (ver) {
          const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camara.getWorldQuaternion(_q)); aLocalV(dir, dir); dir.y = 0;
          if (dir.lengthSq() > 1e-4) {
            dir.normalize();
            const x = THREE.MathUtils.clamp(pos.x, -M.mitad, M.mitad);
            J.guia.position.set(x, 0, Math.min(0.2, pos.z));
            J.guia.rotation.y = Math.atan2(-dir.x, -dir.z);
            J.guia.scale.z = Math.max(0.5, (J.L + Math.min(0.2, pos.z)) / Math.max(0.3, -dir.z));
          }
        }
      }
    }

    // cámara del PC: sigue a la bola por la pista y vuelve
    const camPC = { pos: new THREE.Vector3(), mira: new THREE.Vector3() };
    function colocarCamaraPC(ya = false) {
      if (!pc || !J) return;
      const objP = v3(), objM = v3();
      const b = J.mallaBola.position;
      if ((fase === 'rodando' || fase === 'asentando') && J.mallaBola.visible && -b.z > 1) {
        const z = Math.max(b.z + 2.6, -(J.L - 4.6));
        objP.set(b.x * 0.4, 0.62, z); objM.set(0, 0.2, -(J.L + 0.3));
      } else if (fase === 'maquina' && J.maq && J.maq.t < 1.6) {
        objP.set(0, 0.62, -(J.L - 4.6)); objM.set(0, 0.2, -(J.L + 0.3));
      } else { objP.set(0, 1.45, 2.5); objM.set(0, 0.15, -(J.L * 0.75)); }
      aMundoP(objP, objP); aMundoP(objM, objM);
      if (ya) { camPC.pos.copy(objP); camPC.mira.copy(objM); }
      camPC.pos.lerp(objP, ya ? 1 : 0.06); camPC.mira.lerp(objM, ya ? 1 : 0.08);
      ctx.pc.camara(camPC.pos.toArray(), camPC.mira.toArray());
    }
    let hud = null;
    function hudPC() {
      if (!hud) {
        hud = document.createElement('div');
        hud.style.cssText = 'position:fixed;right:14px;bottom:14px;padding:8px 12px;background:rgba(8,8,14,.7);border:1px solid rgba(255,255,255,.12);font:13px system-ui;color:#cfd5e2;z-index:3';
        document.body.appendChild(hud);
      }
      const marcas = '◀◀◀◀●▶▶▶▶'.split('').map((ch, i) => (i - 4) / 4 === giroPC ? `<b style="color:#ffb020">${ch}</b>` : ch).join('');
      const txt = `Bolos · mueve el ratón para elegir tabla, <b>arrastra hacia arriba y suelta</b> (curva el final = efecto) · efecto ← → ${marcas}`;
      if (hud.innerHTML !== txt) hud.innerHTML = txt;
    }
    function avisar(t, s = 2.5) { ctx.avisar(t, s); }

    // ---------- instantánea («Repetir tirada») ----------
    function tomarInstantanea() {
      instantanea = {
        tiradas: [...tiradas], enPie: new Set(enPie),
        bolos: J.bolos.map(b => { const p = b.cuerpo.translation(), r = b.cuerpo.rotation(); return { activo: b.activo, p: { x: p.x, y: p.y, z: p.z }, r: { x: r.x, y: r.y, z: r.z, w: r.w } }; }),
      };
    }
    function repetirTirada() {
      if (!J || !instantanea) { avisar('Aún no hay tirada que repetir'); return; }
      J.maq = null; J.ret = null;
      J.bolera.barredora.position.copy(J.bolera.barredora.userData.reposo); J.bolera.colocador.position.y = J.bolera.colocador.userData.alto;
      J.f.colocar(J.cuerpoBarr, { x: 0, y: 3, z: -(J.L - 0.55) });
      tiradas = [...instantanea.tiradas]; enPie = new Set(instantanea.enPie);
      J.bolos.forEach((b, i) => {
        const s = instantanea.bolos[i];
        b.activo = s.activo; b.cuerpo.setEnabled(s.activo); b.malla.visible = s.activo;
        if (!b.cuerpo.isDynamic()) b.cuerpo.setBodyType(R.RigidBodyType.Dynamic, true);
        J.f.colocar(b.cuerpo, s.p, s.r);
      });
      mensaje = ''; fase = 'lista'; bolaARack(); pintar();
      J.nEstela = 0; J.estela.geometry.setDrawRange(0, 0);
    }
    function nuevaPartida() {
      if (!J) return;
      J.maq = null; J.ret = null;
      J.bolera.barredora.position.copy(J.bolera.barredora.userData.reposo); J.bolera.colocador.position.y = J.bolera.colocador.userData.alto;
      J.f.colocar(J.cuerpoBarr, { x: 0, y: 3, z: -(J.L - 0.55) });
      tiradas = []; instantanea = null; mensaje = '';
      for (const b of J.bolos) {
        b.activo = true; b.cuerpo.setEnabled(true); b.malla.visible = true;
        if (!b.cuerpo.isDynamic()) b.cuerpo.setBodyType(R.RigidBodyType.Dynamic, true);
        J.f.colocar(b.cuerpo, { x: b.spot.x, y: 0, z: b.spot.z }, { x: 0, y: 0, z: 0, w: 1 });
      }
      enPie = new Set(J.bolos.map(b => b.i));
      fase = 'lista'; bolaARack(); pintar();
      J.nEstela = 0; J.estela.geometry.setDrawRange(0, 0);
    }

    // ---------- colocación en RM ----------
    let fantasma = null;
    function colocarRM() {
      fase = 'colocando';
      if (!fantasma) {
        fantasma = new THREE.Group();
        const m = new THREE.MeshBasicMaterial({ color: '#ffb020', transparent: true, opacity: 0.35, depthWrite: false });
        const p = new THREE.Mesh(new THREE.PlaneGeometry(M.anchoPista, 3).rotateX(-Math.PI / 2).translate(0, 0.004, -1.5), m);
        const l = new THREE.Mesh(new THREE.PlaneGeometry(M.anchoPista + 0.47, 0.03).rotateX(-Math.PI / 2).translate(0, 0.006, 0), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
        fantasma.add(p, l);
      }
      avisar('Apunta al suelo donde quieres la línea de falta y pulsa el gatillo (stick: girar)', 6);
      sitio.colocar({ sobre: 'suelo', fantasma }).then(res => {
        if (destruido) return;
        pistaG.position.copy(res.pos); pistaG.quaternion.copy(res.quat);
        montar();
        avisar('Coge la bola del retorno (a tu derecha) con el agarre, o pulsa A para llamarla', 5);
      });
    }

    // ---------- arranque ----------
    let destruido = false;
    if (ctx.modo === 'ar') colocarRM();
    else {
      montar();
      if (!pc) avisar('Coge la bola del retorno (a tu derecha) con el agarre, o pulsa A para llamarla', 5);
    }

    const inst = {
      actualizar(dt) {
        if (!J) return;
        if (pc) entradaPC(dt); else entradaXR();
        J.f.paso(dt);
        actualizarFase(dt);
        actualizarMaquina(dt);
        actualizarRetorno(dt);
        actualizarAudioYSombras();
        if (pc) colocarCamaraPC();
      },
      aplicarOpciones(v, id) {
        Object.assign(op, v);
        if (id === 'color' || id === 'acabado' || id === 'peso') aplicarBola();
        else if (id === 'luz') aplicarLuz();
        else if (id === 'ayudas' && J) { J.estela.visible = op.ayudas; if (!op.ayudas) J.guia.visible = false; }
        else if ((id === 'rm' || id === 'largoCorta') && ctx.modo === 'ar' && J) { desmontar(); montar(); avisar(op.rm === 'corta' ? `Pista corta de ${J.L.toFixed(1)} m` : 'Pista con portal a la bolera'); }
      },
      acciones() {
        return [
          { texto: 'Nueva partida', fn: nuevaPartida },
          { texto: 'Repetir tirada', fn: repetirTirada },
        ];
      },
      recolocar() { desmontar(); colocarRM(); },
      destruir() {
        destruido = true;
        sitio.cancelarColocar();
        desmontar();
        hud?.remove();
        renderer.localClippingEnabled = clippingAntes;
        escena.environmentIntensity = 1;
        if (window.__bolos?.inst === inst) delete window.__bolos;
      },
    };

    // ---------- gancho de depuración ----------
    window.__bolos = {
      inst,
      lanzar: o => lanzar(o),
      /** Avanza la simulación seg segundos de golpe (sin esperar a los fotogramas). */
      simular(seg = 6, dt = 1 / 60) { for (let t = 0; t < seg; t += dt) inst.actualizar(dt); return this.estado(); },
      estado: () => J && ({
        fase, tiradas: [...tiradas], enPie: [...enPie], enPieAhora: [...enPieAhora()], puntos: calcular(tiradas).puntos,
        bola: (() => { const t = J.cuerpoBola.translation(); return { estado: J.bola.estado, x: +t.x.toFixed(3), y: +t.y.toFixed(3), d: +(-t.z).toFixed(2), dMax: +J.bola.dMax.toFixed(2) }; })(),
        L: J.L, portal: J.portal,
      }),
      /** Traza x(d) de la bola cada 1 m durante un lanzamiento simulado. */
      trazar(o, seg = 4) {
        lanzar(o);
        const tr = [];
        let sig = 0;
        for (let t = 0; t < seg && fase === 'rodando'; t += 1 / 120) {
          inst.actualizar(1 / 120);
          const p = J.cuerpoBola.translation();
          if (-p.z >= sig) { const v = J.cuerpoBola.linvel(); tr.push({ d: +(-p.z).toFixed(1), x: +p.x.toFixed(3), v: +Math.hypot(v.x, v.z).toFixed(2) }); sig += 1; }
        }
        return tr;
      },
      nuevaPartida, repetirTirada,
      J: () => J,
    };
    return inst;
  },
};
