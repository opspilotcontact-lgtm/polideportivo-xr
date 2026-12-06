// Medidas reglamentarias (USBC/WTBA) en metros. Sistema local de la pista:
// origen en el centro de la línea de falta, a ras de suelo; x lateral (+ derecha), y arriba,
// la pista avanza hacia −z (d = −z es la distancia recorrida desde la línea de falta).
const PULG = 0.0254;

export const M = {
  anchoPista: 41.5 * PULG,          // 1,054 m (39 tablas)
  tablas: 39,
  anchoCanaleta: 9.25 * PULG,       // 0,235 m
  profCanaleta: 0.095,
  focoAlBolo: 60 * 0.3048,          // 18,29 m de la línea de falta al bolo 1
  separacion: 12 * PULG,            // 30,48 cm entre centros de bolos
  filaBolos: 12 * PULG * Math.sin(Math.PI / 3),  // 26,4 cm entre filas
  boloAFoso: 0.868,                 // del bolo 1 al borde del foso (2 ft 10 3/16 in)
  altoBolo: 15 * PULG,              // 38,1 cm
  masaBolo: 1.53,                   // 3 lb 6 oz
  radioBola: 8.5 * PULG / 2,        // 10,8 cm
  aceiteReal: 12.2,                 // patrón de 40 ft
  muAceite: 0.04,
  muSeco: 0.2,
  entreCalles: 1.75,                // separación entre ejes de pistas vecinas (RV)
};
M.mitad = M.anchoPista / 2;
M.borde = M.mitad + M.anchoCanaleta;     // borde exterior de la canaleta

/** Perfil del bolo (radio, altura) en pulgadas, de la especificación; se convierte a metros. */
const PERFIL_PULG = [
  [0, 0], [1.015, 0], [1.2, 0.18], [1.414, 0.75], [1.70, 1.5], [1.953, 2.25], [2.13, 3.0], [2.255, 3.75],
  [2.383, 4.5], [2.37, 5.2], [2.35, 5.875], [2.24, 6.6], [2.085, 7.25], [1.85, 7.95], [1.605, 8.625],
  [1.315, 9.375], [1.06, 9.9], [0.9, 10.3], [0.92, 10.875], [1.03, 11.4], [1.15, 11.9], [1.215, 12.5],
  [1.273, 13.2], [1.27, 13.73], [1.2, 14.2], [1.04, 14.6], [0.80, 14.85], [0.45, 14.98], [0, 15],
];
export const PERFIL_BOLO = PERFIL_PULG.map(([r, y]) => [r * PULG, y * PULG]);

/** Posiciones de los 10 bolos (numeración oficial: 1 delante, 7 izquierda atrás, 10 derecha atrás). */
export function posicionesBolos(L) {
  const p = [];
  for (let fila = 0; fila < 4; fila++) {
    for (let j = 0; j <= fila; j++) p.push({ x: (j - fila / 2) * M.separacion, z: -(L + fila * M.filaBolos) });
  }
  return p;
}

/** Fricción de la pista a una distancia d (m) de la línea de falta con un patrón de aceite de longitud a. */
export function friccionPista(d, a) {
  const ini = a - 1.8, fin = a + 0.8;
  if (d <= ini) return M.muAceite;
  if (d >= fin) return M.muSeco;
  const t = (d - ini) / (fin - ini), s = t * t * (3 - 2 * t);
  return M.muAceite + (M.muSeco - M.muAceite) * s;
}
