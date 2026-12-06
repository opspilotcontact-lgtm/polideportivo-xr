// Recorrido completo: N hoyos deterministas a partir de una semilla.
// RM: todos los hoyos se generan dentro de la rejilla de la habitación (uno visible cada vez).
// RV/PC: cada hoyo en su parcela, parcelas en anillo alrededor de una plaza (todo visible).
import { crearAzar, mezclar } from './azar.js';
import { rejillaDeHabitacion, rejillaParque, rejillaRectangulo } from './rejilla.js';
import { generarHoyo, confGenerador } from './generador.js';
import { trazar } from './trazado.js';

export function dimensiones(modo, c, dificultad) {
  const rm = modo === 'ar';
  const t = rm ? 0.03 : 0.05, w = c - 2 * t - (rm ? 0.006 : 0.012), e = c / 0.9;
  return {
    c, t, w, e, hb: rm ? 0.05 : 0.075,
    rBucle: Math.max(0.14, 0.31 * c), anchoBucle: Math.max(0.11, 0.3 * w),
    anchoPuente: Math.max(0.12, w * [0.56, 0.46, 0.38][dificultad]),
    peralte: 0.1 + 0.03 * dificultad, amplOndas: Math.max(0.012, 0.028 * e), arcoPuente: 0.005 + 0.012 * e,
    profAgua: rm ? 0.044 : 0.08, base: rm ? 0.05 : 0.12,
  };
}

/**
 * opciones: { semilla, modo, dificultad, nHoyos, hab (sitio.habitacion() con planos), rect ({centro, yaw}),
 *             jugador ({x,z}) }
 */
export function generarRecorrido({ semilla, modo, dificultad, nHoyos, hab = null, rect = null, jugador = { x: 0, z: 0 } }) {
  const azar = crearAzar(mezclar(semilla, dificultad * 7 + 1, modo === 'ar' ? 3 : 5));
  const estrellas = azar.barajar(['molino', 'puente', 'pendulo', 'loop', 'puertas', 'tunel', 'arena', 'postes', 'molino', 'loop', 'puente', 'pendulo']);
  const hoyos = [], regiones = [];
  if (modo === 'ar') {
    const base = dimensiones('ar', 0.5, dificultad).base;
    const rej0 = hab ? rejillaDeHabitacion(hab, { celda: 0.5, base, centro: jugador })
      : rejillaRectangulo({ centro: rect.centro, yaw: rect.yaw, ancho: 3, fondo: 3, celda: 0.5, base });
    let libres = 0; for (let k = 0; k < rej0.estado.length; k++) if (rej0.estado[k] === 0) libres++;
    const dims = dimensiones('ar', rej0.c, dificultad);
    for (let k = 0; k < nHoyos; k++) {
      const az = azar.hijo(k);
      const rej = rej0.clonar();
      // a veces, un escalón de madera (plataforma baja) para tener desniveles aunque no haya mesa
      if (az.prob(0.45)) {
        const w = az.entero(2, 3), h = az.entero(2, 3), i0 = az.entero(0, Math.max(0, rej.cols - w)), j0 = az.entero(0, Math.max(0, rej.filas - h));
        for (let j = j0; j < Math.min(rej.filas, j0 + h); j++) for (let i = i0; i < Math.min(rej.cols, i0 + w); i++) {
          const q = rej.idx(i, j); if (rej.estado[q] === 0 && rej.tipo[q] === 'suelo') { rej.tipo[q] = 'meseta'; rej.alt[q] = 0.09; }
        }
      }
      let def = null;
      for (let intento = 0; intento < 4 && !def; intento++) {
        const conf = confGenerador({ modo, dificultad, libres: libres * (1 - intento * 0.25), indice: k, total: nHoyos, estrella: estrellas[k % estrellas.length] });
        def = generarHoyo(rej, az, conf);
      }
      if (!def) continue;
      hoyos.push({ def, rej, dims, traz: trazar(def, rej, dims) });
    }
    return { semilla, modo, dificultad, hoyos, rejilla: rej0, real: !!hab };
  }
  // parque
  const c = 0.9, cols = 7, filas = 5, dims = dimensiones(modo, c, dificultad);
  const radio = Math.max(9, nHoyos * (cols * c + 2.4) / (2 * Math.PI));
  for (let k = 0; k < nHoyos; k++) {
    const az = azar.hijo(100 + k);
    const phi = k / nHoyos * Math.PI * 2;
    const centro = { x: Math.sin(phi) * radio, z: -Math.cos(phi) * radio };
    const rej = rejillaParque(az, { cols, filas, celda: c, centro, yaw: phi, base: dims.base, dificultad });
    regiones.push({ rej, centro, yaw: phi });
    let def = null;
    for (let intento = 0; intento < 4 && !def; intento++) def = generarHoyo(rej, az, confGenerador({ modo, dificultad, libres: cols * filas, indice: k, total: nHoyos, estrella: estrellas[k % estrellas.length] }));
    if (!def) continue;
    hoyos.push({ def, rej, dims, traz: trazar(def, rej, dims) });
  }
  return { semilla, modo, dificultad, hoyos, regiones, radio };
}
