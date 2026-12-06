// Personalización guardada por juego en localStorage ('poli.<id>'), validada contra el esquema del juego.
export function valoresPorDefecto(esquema) {
  return Object.fromEntries(esquema.map(o => [o.id, o.def]));
}
export function cargar(id, esquema) {
  const def = valoresPorDefecto(esquema);
  try {
    const g = JSON.parse(localStorage.getItem('poli.' + id)) || {};
    for (const o of esquema) {
      const v = g[o.id];
      if (v === undefined) continue;
      if (o.tipo === 'opcion' && !o.opciones.some(op => op.v === v)) continue;
      if (o.tipo === 'color' && !o.opciones.includes(v)) continue;
      if (o.tipo === 'numero' && (typeof v !== 'number' || v < o.min || v > o.max)) continue;
      if (o.tipo === 'si' && typeof v !== 'boolean') continue;
      def[o.id] = v;
    }
  } catch { /* valores por defecto */ }
  return def;
}
export function guardar(id, valores) { localStorage.setItem('poli.' + id, JSON.stringify(valores)); }

/** Récords y estadísticas por juego ('poli.<id>.datos'). */
export function datos(id) { try { return JSON.parse(localStorage.getItem('poli.' + id + '.datos')) || {}; } catch { return {}; } }
export function guardarDatos(id, d) { localStorage.setItem('poli.' + id + '.datos', JSON.stringify(d)); }
