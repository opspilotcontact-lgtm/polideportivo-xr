// Baloncesto · tiros libres, práctica y «21» contra un rival. RV: pista de barrio al atardecer.
// RM: cuelgas la canasta en tu pared (o la pones con poste) y la pista se pinta en tu suelo.
import { Juego } from './juego.js';
import { ASPECTOS } from './rival.js';
import { PASARSE } from './reglas.js';

export default {
  id: 'basket',
  nombre: 'Baloncesto',
  descripcion: `Coge con el agarre, lanza con el brazo, bota con la mano abierta. 21: de fuera de la de 3 vale 2, de dentro 1, y tras canasta tiras libres; tras un fallo hay que limpiar fuera de la de 3. A 21 exactos: si te pasas, vuelves a ${PASARSE}.`,
  opciones: [
    { id: 'modo', nombre: 'Modo', tipo: 'opcion', opciones: [{ v: 'libres', n: 'Tiros libres' }, { v: '21', n: '21 vs rival' }, { v: 'entreno', n: 'Práctica' }], def: 'libres' },
    { id: 'dificultad', nombre: 'Dificultad', tipo: 'opcion', opciones: [{ v: 'facil', n: 'Fácil' }, { v: 'normal', n: 'Normal' }, { v: 'dificil', n: 'Difícil' }, { v: 'leyenda', n: 'Leyenda' }], def: 'normal' },
    { id: 'rival', nombre: 'Rival', tipo: 'opcion', opciones: Object.entries(ASPECTOS).map(([v, a]) => ({ v, n: a.nombre })), def: 'marcos' },
    { id: 'balon', nombre: 'Balón', tipo: 'opcion', opciones: [{ v: 'clasico', n: 'Clásico' }, { v: 'calle', n: 'Callejero' }, { v: 'tricolor', n: 'Tricolor' }, { v: 'noche', n: 'Noche' }], def: 'clasico' },
    { id: 'altura', nombre: 'Altura del aro', tipo: 'opcion', opciones: [{ v: 3.05, n: '3,05 m' }, { v: 2.6, n: '2,60 m' }], def: 3.05 },
    { id: 'red', nombre: 'Red', tipo: 'opcion', opciones: [{ v: 'cuerda', n: 'Cuerda' }, { v: 'cadena', n: 'Cadena' }], def: 'cuerda' },
    { id: 'montaje', nombre: 'Canasta en RM', tipo: 'opcion', opciones: [{ v: 'pared', n: 'En la pared' }, { v: 'poste', n: 'Con poste' }], def: 'pared' },
    { id: 'ayudas', nombre: 'Ayudas', tipo: 'si', def: true },
  ],
  async crear(ctx) {
    const j = new Juego(ctx);
    await j.iniciar();
    return {
      actualizar: (dt, t) => j.actualizar(dt, t),
      destruir: () => j.destruir(),
      aplicarOpciones: (v, id) => j.aplicarOpciones(v, id),
      acciones: () => j.acciones(),
      recolocar: () => j.recolocar(),
    };
  },
};
