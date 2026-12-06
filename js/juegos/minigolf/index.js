// Marcador de posición: prueba del núcleo (una bola que cae con Rapier). Se sustituye por el juego real.
export default {
  id: 'minigolf', nombre: 'minigolf', descripcion: 'En construcción.',
  opciones: [{ id: 'color', nombre: 'Color', tipo: 'color', opciones: ['#e74c3c', '#3498db', '#f1c40f'], def: '#e74c3c' }],
  async crear(ctx) {
    const { THREE, raiz, fisica, entorno } = ctx;
    const R = await fisica.cargarRapier();
    const f = new fisica.Fisica(R);
    f.mundo.createCollider(R.ColliderDesc.cuboid(5, 0.05, 5).setTranslation(0, -0.05, 0));
    const malla = new THREE.Mesh(new THREE.SphereGeometry(0.1, 32, 16), new THREE.MeshStandardMaterial({ color: ctx.opciones.color, roughness: 0.3 }));
    malla.castShadow = true; raiz.add(malla);
    raiz.add(entorno.luzConSombra({ caja: 2 }));
    if (ctx.modo === 'ar') raiz.add(entorno.receptorSombras()); else { const s = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshStandardMaterial({ color: '#444' })); s.rotation.x = -Math.PI / 2; s.receiveShadow = true; raiz.add(s); }
    const b = f.mundo.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 1.5, -1));
    f.mundo.createCollider(R.ColliderDesc.ball(0.1).setRestitution(0.7), b);
    f.vincular(b, malla);
    return {
      actualizar(dt) { f.paso(dt); if (ctx.entrada.der.pulsado('gatillo') && !ctx.entrada.der.ocupadaUI) f.colocar(b, { x: 0, y: 1.5, z: -1 }); },
      aplicarOpciones(v) { malla.material.color.set(v.color); },
      destruir() { f.destruir(); },
    };
  },
};
