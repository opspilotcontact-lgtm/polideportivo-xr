// Polideportivo · arranque, vestíbulo (menú de juegos), pausa y cambio de juego.
// Modos: 'ar' (realidad mixta, passthrough), 'vr' (realidad virtual) y 'pc' (ratón y teclado).
// Cada juego vive en js/juegos/<id>/index.js y cumple el contrato descrito en CONTRATO.md.
import * as THREE from 'three';
import { Entrada } from './nucleo/entrada.js';
import { Audio, golpe } from './nucleo/audio.js';
import { Sitio } from './nucleo/sitio.js';
import { Panel, Puntero } from './nucleo/panel.js';
import { cargarRapier, Fisica } from './nucleo/fisica.js';
import * as entorno from './nucleo/entorno.js';
import * as ajustes from './nucleo/ajustes.js';
import { JUEGOS } from './juegos/registro.js';
import { Agarre, Calibrador } from './nucleo/agarre.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);

// ---------- render ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('lienzo'), antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
entorno.prepararRender(renderer);

const escena = new THREE.Scene();
const camara = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.01, 200);
camara.position.set(0, 1.6, 0.6); camara.lookAt(0, 1.3, -1);
escena.add(camara);
addEventListener('resize', () => { camara.aspect = innerWidth / innerHeight; camara.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const entrada = new Entrada(renderer, escena, camara);
const audio = new Audio(camara); audio.conectar(escena);
const sitio = new Sitio(renderer, escena, entrada);
const puntero = new Puntero(escena, camara, entrada, audio);
audio.buffer('clic', 0.05, golpe({ frecs: [[2400, 0.5], [3900, 0.3]], caida: 120, ruido: 0.2 }));
let ENV = entorno.mapaEntorno(renderer);         // provisional hasta que carguen los HDRI
let ENV_VESTIBULO = ENV;
entorno.cargarHDRI(renderer, 'neutro').then(r => { ENV = r.entorno; });
entorno.cargarHDRI(renderer, 'estudio').then(r => { ENV_VESTIBULO = r.entorno; if (vestibulo.visible) escena.environment = ENV_VESTIBULO; });

// ---------- estado ----------
const A = {
  modo: null, juego: null, // { def, mod, inst, raiz, valores }
  pausa: false, cargando: false, t: 0,
};
window.__poli = { A, escena, camara, renderer, entrada, sitio, audio, lanzar: id => lanzar(id) };

// ---------- vestíbulo ----------
const vestibulo = new THREE.Group(); vestibulo.name = 'vestibulo'; escena.add(vestibulo);
{
  // RV: cúpula con degradado + suelo de parqué oscuro con brillo
  const cielo = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { a: { value: new THREE.Color('#1a1f2b') }, b: { value: new THREE.Color('#06070a') } },
    vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform vec3 a; uniform vec3 b; varying vec3 v; void main(){ gl_FragColor = vec4(mix(b, a, smoothstep(-0.1, 0.6, v.y)), 1.); }',
  }));
  cielo.name = 'cieloVestibulo'; vestibulo.add(cielo);
  const suelo = new THREE.Mesh(new THREE.CircleGeometry(8, 64), new THREE.MeshStandardMaterial({ color: '#2a2219', roughness: 0.35, metalness: 0 }));
  suelo.rotation.x = -Math.PI / 2; suelo.receiveShadow = true; suelo.name = 'sueloVestibulo'; vestibulo.add(suelo);
  const luz = new THREE.HemisphereLight('#cfd8ff', '#2a2015', 0.8); vestibulo.add(luz);
}
const menuPrincipal = puntero.registrar(new Panel({ ancho: 1.3, alto: 0.86, nombre: 'menuPrincipal' }));
menuPrincipal.mesh.position.set(0, 1.35, -1.2);
vestibulo.add(menuPrincipal.mesh);

let detalle = null; // juego abierto en el menú: { def, mod, valores }
function pintarMenuPrincipal() {
  const p = menuPrincipal.vaciar();
  if (!detalle) {
    p.titulo('Polideportivo', { tam: 64 });
    p.parrafo(A.modo === 'ar' ? 'Realidad mixta: los juegos se colocan en tu habitación.' : A.modo === 'vr' ? 'Realidad virtual: cada juego trae su pista.' : 'Modo PC: ratón para la mano derecha, rueda para acercarla.');
    p.espacio(10);
    p.botones(JUEGOS.map(j => ({ texto: j.nombre, sub: j.resumen, fn: () => abrirDetalle(j) })), { cols: 3, alto: 200, tam: 40 });
  } else {
    const { def, mod, valores } = detalle;
    p.titulo(def.nombre, { tam: 60 });
    p.parrafo(mod.default.descripcion || def.resumen);
    p.espacio(6); p.subtitulo('Personaliza');
    p.opciones(mod.default.opciones || [], valores, (id, v) => { valores[id] = v; ajustes.guardar(def.id, valores); pintarMenuPrincipal(); }, { alto: 54, tam: 26 });
    p.y = Math.max(p.y + 10, menuPrincipal.h - 120);
    p.botones([{ texto: 'Volver', fn: () => { detalle = null; pintarMenuPrincipal(); } }, { texto: 'Jugar', activo: true, fn: () => lanzar(def.id) }], { alto: 84 });
  }
  p.pintar();
}
async function abrirDetalle(def) {
  try {
    avisar('Cargando ' + def.nombre + '…', 1.2);
    const mod = await def.cargar();
    detalle = { def, mod, valores: ajustes.cargar(def.id, mod.default.opciones || []) };
    aviso.mesh.visible = false;
    pintarMenuPrincipal();
  } catch (e) { fallo('No se pudo cargar ' + def.nombre, e); }
}

// ---------- avisos (pegados a la vista) ----------
const aviso = new Panel({ ancho: 0.5, alto: 0.09, interactivo: false, nombre: 'aviso' });
aviso.mesh.visible = false; aviso.mesh.renderOrder = 999; aviso.mesh.material.depthTest = false;
escena.add(aviso.mesh);
let avisoHasta = 0;
function avisar(texto, segundos = 2.5) {
  aviso.vaciar(); aviso.texto(aviso.w / 2, aviso.h / 2 - 20, texto, { tam: 34, alinear: 'center' }); aviso.pintar();
  aviso.mesh.visible = true; avisoHasta = A.t + segundos;
}

// ---------- ajuste de agarre ----------
let agarres = [];   // los del juego actual
const panelAgarre = puntero.registrar(new Panel({ ancho: 0.8, alto: 0.36, interactivo: false, nombre: 'agarre' }));
panelAgarre.mesh.visible = false; escena.add(panelAgarre.mesh);
const calibrador = new Calibrador(panelAgarre, entrada);
function abrirCalibrador() {
  cerrarPausa();
  calibrador.empezar(agarres);
  colocarDelante(panelAgarre.mesh, A.modo === 'pc' ? 1.1 : 0.8, A.modo === 'pc' ? 0.25 : 0.35);
  panelAgarre.mesh.visible = true;
}

// ---------- pausa ----------
const pausa = puntero.registrar(new Panel({ ancho: 0.9, alto: 0.86, nombre: 'pausa' }));
pausa.mesh.visible = false; escena.add(pausa.mesh);
let pausaVista = 'principal';
function abrirPausa() {
  if (!A.juego || A.cargando) return;
  A.pausa = true; pausaVista = 'principal';
  colocarDelante(pausa.mesh, A.modo === 'pc' ? 1.15 : 0.75, -0.1);
  pausa.mesh.visible = true; pintarPausa();
  entrada.verMandos(true);
}
function cerrarPausa() { A.pausa = false; pausa.mesh.visible = false; if (A.juego?.inst?.mandosOcultos) entrada.verMandos(false); }
function pintarPausa() {
  const J = A.juego, p = pausa.vaciar();
  if (pausaVista === 'principal') {
    p.titulo(J.def.nombre);
    const lista = [{ texto: 'Seguir', activo: true, fn: cerrarPausa }];
    for (const a of J.inst.acciones?.() || []) lista.push({ texto: a.texto, fn: () => { cerrarPausa(); a.fn(); } });
    lista.push({ texto: 'Personalizar', fn: () => { pausaVista = 'personalizar'; pintarPausa(); } });
    if (agarres.length) lista.push({ texto: 'Ajustar agarre', fn: abrirCalibrador });
    if (A.modo === 'ar' && J.inst.recolocar) lista.push({ texto: 'Recolocar', fn: () => { cerrarPausa(); J.inst.recolocar(); } });
    p.botones(lista, { cols: 2, alto: 76 });
    p.espacio(8); p.subtitulo('Cambiar de juego');
    p.botones(JUEGOS.filter(j => j.id !== J.def.id).map(j => ({ texto: j.nombre, fn: () => lanzar(j.id) })), { cols: 2, alto: 70 });
    p.espacio(8);
    p.botones([{ texto: 'Menú de juegos', fn: () => volverAlMenu() }, { texto: 'Salir', fn: salir }], { alto: 70 });
  } else {
    p.titulo('Personalizar');
    const esq = J.mod.default.opciones || [];
    p.opciones(esq, J.valores, (id, v) => {
      J.valores[id] = v; ajustes.guardar(J.def.id, J.valores);
      if (J.inst.aplicarOpciones) J.inst.aplicarOpciones({ ...J.valores }, id);
      pintarPausa();
    }, { alto: 52, tam: 25 });
    p.y = Math.max(p.y + 8, pausa.h - 110);
    const lista = [{ texto: 'Hecho', activo: true, fn: () => { pausaVista = 'principal'; pintarPausa(); } }];
    if (!J.inst.aplicarOpciones) lista.push({ texto: 'Aplicar y reiniciar', fn: () => lanzar(J.def.id) });
    p.botones(lista, { alto: 76 });
  }
  p.pintar();
}
function colocarDelante(obj, dist = 0.75, dy = 0) {
  const pos = new THREE.Vector3(), q = new THREE.Quaternion();
  camara.getWorldPosition(pos); camara.getWorldQuaternion(q);
  const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(q); dir.y = 0; dir.normalize();
  obj.position.copy(pos).addScaledVector(dir, dist); obj.position.y += dy;
  obj.lookAt(pos.x, obj.position.y, pos.z);
}

// ---------- juegos ----------
function contexto(def, mod, valores, raiz) {
  const idJuego = def.id;
  return {
    THREE, escena, raiz, camara, renderer, modo: A.modo, entrada, audio, sitio, puntero,
    fisica: { cargarRapier, Fisica }, entorno, Panel, opciones: { ...valores }, mapaEntorno: ENV,
    guardarOpciones: parcial => { Object.assign(valores, parcial); ajustes.guardar(def.id, valores); },
    datos: () => ajustes.datos(def.id), guardarDatos: d => ajustes.guardarDatos(def.id, d),
    avisar, volverAlMenu, pausar: abrirPausa,
    agarre: (id, def = {}, nombre = id) => { const a = new Agarre(`${idJuego}.${id}`, nombre, def); agarres.push(a); return a; },
    pc: { camara: (pos, mira) => { if (A.modo === 'pc') { camara.position.set(...pos); camara.lookAt(...mira); } } },
  };
}
async function lanzar(id) {
  if (A.cargando) return;
  const def = JUEGOS.find(j => j.id === id);
  if (!def) return;
  A.cargando = true; cerrarPausa();
  try {
    descargarJuego();
    avisar('Cargando ' + def.nombre + '…', 30);
    const mod = await def.cargar();
    const valores = ajustes.cargar(def.id, mod.default.opciones || []);
    const raiz = new THREE.Group(); raiz.name = 'juego:' + id; escena.add(raiz);
    vestibulo.visible = false; detalle = null;
    escena.background = A.modo === 'ar' ? null : new THREE.Color('#0b0c10');
    escena.environment = ENV; escena.fog = null;
    const inst = await mod.default.crear(contexto(def, mod, valores, raiz));
    A.juego = { def, mod, inst, raiz, valores };
    if (inst.mandosOcultos) entrada.verMandos(false);
    avisoHasta = 0; aviso.mesh.visible = false;
    $('estado').textContent = `${def.nombre} · ${A.modo.toUpperCase()} · menú: botón Y (o Esc)`;
    const u = new URL(location); u.searchParams.set('juego', id); history.replaceState(null, '', u);
  } catch (e) {
    fallo('Error al abrir ' + def.nombre, e);
    descargarJuego(); vestibulo.visible = true; pintarMenuPrincipal();
  } finally { A.cargando = false; }
}
function descargarJuego() {
  const J = A.juego; A.juego = null;
  sitio.cancelarColocar();
  calibrador.terminar();
  for (const a of agarres) a.soltar(entorno.liberar);
  agarres = [];
  if (!J) return;
  try { J.inst.destruir?.(); } catch (e) { console.error(e); }
  for (const p of [...puntero.paneles]) if (p !== menuPrincipal && p !== pausa && isDescendiente(p.mesh, J.raiz)) puntero.quitar(p);
  entorno.liberar(J.raiz); J.raiz.removeFromParent();
  audio.pararTodo();
  entrada.verMandos(true);
  escena.environment = ENV; escena.fog = null; renderer.toneMappingExposure = 1;
  escena.environmentIntensity = 1; escena.backgroundIntensity = 1; escena.backgroundBlurriness = 0;
  escena.backgroundRotation.set(0, 0, 0); escena.environmentRotation.set(0, 0, 0); renderer.localClippingEnabled = false; renderer.clippingPlanes = [];
}
function isDescendiente(o, raiz) { for (let x = o; x; x = x.parent) if (x === raiz) return true; return false; }
function volverAlMenu() {
  cerrarPausa(); descargarJuego();
  vestibulo.visible = true; escena.background = A.modo === 'ar' ? null : new THREE.Color('#06070a');
  vestibulo.getObjectByName('cieloVestibulo').visible = A.modo !== 'ar';
  vestibulo.getObjectByName('sueloVestibulo').visible = A.modo !== 'ar';
  escena.environment = ENV_VESTIBULO;
  colocarDelante(menuPrincipal.mesh, 1.2, -0.25);
  detalle = null; pintarMenuPrincipal();
  $('estado').textContent = 'Polideportivo · elige un juego';
  const u = new URL(location); u.searchParams.delete('juego'); history.replaceState(null, '', u);
}
async function salir() {
  descargarJuego();
  try { await renderer.xr.getSession()?.end(); } catch { /* sin sesión */ }
  location.href = location.pathname;
}
function fallo(texto, e) {
  console.error(texto, e);
  $('estado').textContent = texto + ': ' + (e?.message || e);
  avisar(texto, 4);
}

// ---------- entrar ----------
async function entrar(modo) {
  A.modo = modo;
  $('portada').hidden = true;
  audio.reanudar();   // sin await: sin gesto del usuario la promesa no se resuelve nunca
  addEventListener('pointerdown', () => audio.reanudar());
  if (modo !== 'pc') {
    const tipo = modo === 'ar' ? 'immersive-ar' : 'immersive-vr';
    const sesion = await navigator.xr.requestSession(tipo, {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['hand-tracking', 'hit-test', 'plane-detection', 'mesh-detection', 'anchors', 'light-estimation', 'layers'],
    });
    renderer.xr.setFoveation(0.6);
    await renderer.xr.setSession(sesion);
    await sitio.iniciar(sesion, modo);
    sesion.addEventListener('end', () => { location.href = location.pathname; });
  } else {
    await sitio.iniciar(null, 'pc');
    $('teclas').hidden = false;
  }
  const inicial = params.get('juego');
  if (inicial && JUEGOS.some(j => j.id === inicial)) lanzar(inicial);
  else volverAlMenu();
}

async function comprobarXR() {
  const ar = await navigator.xr?.isSessionSupported('immersive-ar').catch(() => false);
  const vr = await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false);
  $('btnRM').disabled = !ar; $('btnVR').disabled = !vr;
  if (!ar && !vr) $('nota').textContent = 'Este navegador no ofrece WebXR: abre la página en las gafas o prueba en el PC.';
}
$('btnRM').onclick = () => entrar('ar').catch(e => fallo('No se pudo entrar en realidad mixta', e));
$('btnVR').onclick = () => entrar('vr').catch(e => fallo('No se pudo entrar en realidad virtual', e));
$('btnPC').onclick = () => entrar('pc').catch(e => fallo('No se pudo arrancar', e));
comprobarXR();
if (params.has('pc')) entrar('pc');

// ---------- bucle ----------
let antes = performance.now();
renderer.setAnimationLoop((ms, frame) => {
  const ahora = performance.now();
  const dt = Math.min(0.05, (ahora - antes) / 1000); antes = ahora;
  A.t += dt;
  entrada.actualizar(dt, A.t);
  sitio.actualizar(frame);
  puntero.actualizar();
  if (calibrador.activo && calibrador.paso(dt) === 'fin') calibrador.terminar();
  // menú: Y (mano izquierda) o Esc
  if (A.juego && !A.cargando && (entrada.izq.pulsado('b') || entrada.teclaPulsada('Escape'))) { if (A.pausa) cerrarPausa(); else abrirPausa(); }
  if (A.juego && !A.pausa) {
    try { A.juego.inst.actualizar?.(dt, A.t, frame); } catch (e) { fallo('Error en ' + A.juego.def.nombre, e); A.pausa = true; abrirPausa(); }
  }
  if (aviso.mesh.visible) {
    if (A.t > avisoHasta) aviso.mesh.visible = false;
    else { const p = new THREE.Vector3(0, -0.12, -0.7).applyMatrix4(camara.matrixWorld); aviso.mesh.position.lerp(p, aviso.mesh.userData.puesto ? 0.15 : 1); aviso.mesh.userData.puesto = true; aviso.mesh.quaternion.copy(camara.getWorldQuaternion(new THREE.Quaternion())); }
  } else aviso.mesh.userData.puesto = false;
  renderer.render(escena, camara);
  entrada.finFotograma();
});
