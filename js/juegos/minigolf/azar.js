// Azar determinista por semilla (mulberry32): el mismo número da siempre el mismo recorrido.
export function mezclar(...ns) {
  let h = 2166136261 >>> 0;
  for (const n of ns) { h = Math.imul(h ^ (n >>> 0), 16777619); h ^= h >>> 13; }
  h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

export function crearAzar(semilla) {
  let a = (semilla >>> 0) || 1;
  const r = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const az = {
    r,
    rango: (x, y) => x + (y - x) * r(),
    entero: (x, y) => Math.floor(x + (y - x + 1) * r()),
    elegir: l => l[Math.floor(r() * l.length)],
    prob: p => r() < p,
    /** Elige por pesos: lista de {peso}. */
    pesado(l) {
      let s = 0; for (const e of l) s += e.peso;
      let x = r() * s;
      for (const e of l) { x -= e.peso; if (x <= 0) return e; }
      return l[l.length - 1];
    },
    barajar(l) { const c = [...l]; for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; } return c; },
    hijo: n => crearAzar(mezclar(semilla, n)),
  };
  return az;
}
