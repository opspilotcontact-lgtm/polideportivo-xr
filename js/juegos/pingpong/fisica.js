// Física propia de la pelota de ping pong (sin Rapier): integrador con subpasos, arrastre cuadrático,
// efecto Magnus (coeficiente de sustentación de Sawicki), amortiguación del giro, rebote en la mesa con
// fricción de Coulomb que convierte giro en velocidad (y al revés), red (cuerpo y cinta) y suelo.
// Todo en el MARCO DE LA MESA: origen en el suelo bajo el centro de la mesa, +Y arriba, el jugador en +Z
// y el rival en −Z. Sin dependencias (se puede probar en Node).
//
// Convenciones de giro: ω en rad/s (vector). Para una bola que viaja en la dirección horizontal d,
// liftado = s·(ŷ × d) con s > 0; cortado con s < 0; efecto lateral = ω a lo largo de ±ŷ.

export const R = 0.02;                       // radio (40 mm)
export const M = 0.0027;                     // masa (2,7 g)
export const I = (2 / 3) * M * R * R;        // esfera hueca de pared fina
export const G = 9.81;
export const MESA = { alto: 0.76, mx: 0.7625, mz: 1.37, grosor: 0.025 };
export const RED = { alto: 0.1525, mx: 0.915 };
export const TY = MESA.alto;                 // cota de la superficie de juego
export const H = 1 / 480;                    // subpaso de juego (480 Hz)

const RHO = 1.2, AREA = Math.PI * R * R, CD = 0.45;
const KD = 0.5 * RHO * CD * AREA / M;        // arrastre: a = −KD·|v|·v   (≈0,126 1/m)
const K0 = 0.5 * RHO * AREA / M;             // sustentación: a = K0·CL·|v|²·(ω̂ × v̂)
const AMORT_GIRO = 0.25;                     // 1/s: el giro cae ~22 % por segundo
const ROD = (1 + M * R * R / I);             // factor de rodadura (2,5 para esfera hueca)

// Materiales: restitución normal (depende de la velocidad normal), fricción y restitución tangencial.
export const MAT = {
  mesa: { e: vn => clamp(0.94 - 0.012 * vn, 0.78, 0.94), mu: 0.3, et: 0.0 },
  suelo: { e: vn => clamp(0.82 - 0.03 * vn, 0.55, 0.82), mu: 0.45, et: 0.0 },
  pala: { e: vn => clamp(0.9 - 0.008 * vn, 0.72, 0.9), mu: 1.0, et: 0.25 },   // goma lisa con esponja: agarra mucho
};

export function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }

export class Bola {
  constructor() {
    this.p = [0, 1, 0]; this.v = [0, 0, 0]; this.w = [0, 0, 0];
    this.p0 = [0, 1, 0];
    this.quieta = false;
  }
  fijar(p, v = [0, 0, 0], w = [0, 0, 0]) {
    for (let i = 0; i < 3; i++) { this.p[i] = p[i]; this.p0[i] = p[i]; this.v[i] = v[i]; this.w[i] = w[i]; }
    this.quieta = false; return this;
  }
  copiar(o) { return this.fijar(o.p, o.v, o.w); }
  get rapidez() { return Math.hypot(this.v[0], this.v[1], this.v[2]); }
  get rps() { return Math.hypot(this.w[0], this.w[1], this.w[2]) / (2 * Math.PI); }
}

/** Integra fuerzas aerodinámicas y gravedad un subpaso h (Euler semiimplícito). */
export function integrar(b, h) {
  const v = b.v, w = b.w, p = b.p;
  b.p0[0] = p[0]; b.p0[1] = p[1]; b.p0[2] = p[2];
  if (b.quieta) return;
  const s = Math.hypot(v[0], v[1], v[2]);
  let ax = -KD * s * v[0], ay = -G - KD * s * v[1], az = -KD * s * v[2];
  const wm = Math.hypot(w[0], w[1], w[2]);
  if (wm > 1e-2 && s > 0.05) {
    const S = R * wm / s, cl = S / (2 * S + 1);
    const f = K0 * cl * s / wm;   // K0·CL·|v|²·(ω̂×v̂) = K0·CL·|v|/|ω| · (ω×v)
    ax += f * (w[1] * v[2] - w[2] * v[1]);
    ay += f * (w[2] * v[0] - w[0] * v[2]);
    az += f * (w[0] * v[1] - w[1] * v[0]);
  }
  v[0] += ax * h; v[1] += ay * h; v[2] += az * h;
  p[0] += v[0] * h; p[1] += v[1] * h; p[2] += v[2] * h;
  const k = Math.exp(-AMORT_GIRO * h);
  w[0] *= k; w[1] *= k; w[2] *= k;
}

/**
 * Impacto contra una superficie de normal n (unitaria, hacia la bola) cuyo punto de contacto se mueve a vSup.
 * Impulso normal con restitución + impulso tangencial de Coulomb limitado a la rodadura (con rebote
 * tangencial et para gomas). Cambia v y ω de la bola. Devuelve { jn, jt, vn } (impulsos en N·s).
 */
export function impacto(b, n, vSup, mat) {
  const v = b.v, w = b.w;
  const rx = v[0] - vSup[0], ry = v[1] - vSup[1], rz = v[2] - vSup[2];
  const vn = rx * n[0] + ry * n[1] + rz * n[2];
  if (vn >= 0) return null;
  const e = mat.e(-vn);
  const jn = -(1 + e) * M * vn;
  // velocidad del punto de contacto (r = −R·n) respecto a la superficie, parte tangencial
  const cx = -R * (w[1] * n[2] - w[2] * n[1]), cy = -R * (w[2] * n[0] - w[0] * n[2]), cz = -R * (w[0] * n[1] - w[1] * n[0]);
  const ux = rx - vn * n[0] + cx, uy = ry - vn * n[1] + cy, uz = rz - vn * n[2] + cz;
  const um = Math.hypot(ux, uy, uz);
  let jt = 0;
  if (um > 1e-6) {
    jt = Math.min(mat.mu * jn, (1 + mat.et) * M * um / ROD);
    const tx = ux / um, ty = uy / um, tz = uz / um;
    v[0] += (n[0] * jn - tx * jt) / M; v[1] += (n[1] * jn - ty * jt) / M; v[2] += (n[2] * jn - tz * jt) / M;
    // Δω = (r × J)/I con r = −R n, J tangencial = −t·jt  →  (R·jt/I)·(n × t)
    const k = R * jt / I;
    w[0] += k * (n[1] * tz - n[2] * ty); w[1] += k * (n[2] * tx - n[0] * tz); w[2] += k * (n[0] * ty - n[1] * tx);
  } else {
    v[0] += n[0] * jn / M; v[1] += n[1] * jn / M; v[2] += n[2] * jn / M;
  }
  return { jn, jt, vn: -vn };
}

const ARRIBA = [0, 1, 0], CERO = [0, 0, 0];

/**
 * Un subpaso completo contra el mundo fijo (mesa, red, suelo). Empuja eventos a `ev`:
 * { tipo: 'mesa', lado: 'J'|'R', x, z, vn } · { tipo: 'red', cinta: bool, vn } · { tipo: 'suelo', vn } · { tipo: 'fuera' }
 * ySuelo: altura del suelo en el marco de la mesa (0).
 */
export function paso(b, h, ev = null, t = 0) {
  if (b.quieta) return;
  integrar(b, h);
  const p = b.p, p0 = b.p0, v = b.v;
  const sup = TY + R;
  // --- mesa: cara superior ---
  if (v[1] < 0 && p0[1] >= sup - 1e-4 && p[1] < sup) {
    const f = (p0[1] - sup) / Math.max(1e-9, p0[1] - p[1]);
    const x = p0[0] + (p[0] - p0[0]) * f, z = p0[2] + (p[2] - p0[2]) * f;
    if (Math.abs(x) <= MESA.mx && Math.abs(z) <= MESA.mz) {
      p[1] = sup + (sup - p[1]) * 0.0;
      const r = impacto(b, ARRIBA, CERO, MAT.mesa);
      if (ev && r) ev.push({ tipo: 'mesa', lado: z > 0 ? 'J' : 'R', x, z, vn: r.vn, t });
    }
  }
  // --- mesa: el tablero es una caja; si la bola se mete dentro (cantos, por debajo), sale por la cara más cercana ---
  const bajo = TY - MESA.grosor;
  if (p[1] < sup && p[1] > bajo - R && Math.abs(p[0]) < MESA.mx + R && Math.abs(p[2]) < MESA.mz + R) {
    const pt = sup - p[1], pb = p[1] - (bajo - R), px = MESA.mx + R - Math.abs(p[0]), pz = MESA.mz + R - Math.abs(p[2]);
    const m = Math.min(pt, pb, px, pz);
    if (m === pt) {
      // canto superior: cuenta como bote (bola de canto)
      p[1] = sup;
      const r = impacto(b, ARRIBA, CERO, MAT.mesa);
      if (ev && r) ev.push({ tipo: 'mesa', lado: p[2] > 0 ? 'J' : 'R', x: p[0], z: p[2], vn: r.vn, t, canto: true });
    } else if (m === pb) { p[1] = bajo - R; if (v[1] > 0) v[1] *= -0.4; if (ev) ev.push({ tipo: 'canto', vn: Math.abs(v[1]), t }); }
    else if (m === px) { p[0] = Math.sign(p[0]) * (MESA.mx + R); if (v[0] * p[0] < 0) v[0] *= -0.5; if (ev) ev.push({ tipo: 'canto', vn: Math.abs(v[0]), t }); }
    else { p[2] = Math.sign(p[2]) * (MESA.mz + R); if (v[2] * p[2] < 0) v[2] *= -0.5; if (ev) ev.push({ tipo: 'canto', vn: Math.abs(v[2]), t }); }
  }
  // --- red ---
  if (Math.abs(p[0]) < RED.mx && p[1] > TY && p[1] < TY + RED.alto + R) {
    const tope = TY + RED.alto;
    const s = Math.sign(p0[2]) || 1;
    if (p[1] < tope - R * 0.3 && s * p0[2] >= R - 1e-4 && s * p[2] < R) {
      // cuerpo de la red: blanda, se traga casi toda la velocidad
      const vn = Math.abs(v[2]);
      p[2] = s * R; v[2] = -s * Math.abs(v[2]) * 0.12; v[0] *= 0.45; v[1] *= 0.45;
      b.w[0] *= 0.4; b.w[1] *= 0.4; b.w[2] *= 0.4;
      if (ev) ev.push({ tipo: 'red', cinta: false, vn, t });
    } else if (p[1] >= tope - R * 0.3 && p0[2] * p[2] <= 0 && p0[2] !== 0) {
      // roza la cinta: pierde velocidad y salta un poco; sigue o se vuelve según lo que le quede
      const vn = Math.abs(v[2]);
      v[2] *= 0.55; v[1] = Math.max(v[1] * 0.4, 0) + 0.15 * vn; v[0] *= 0.8;
      if (ev) ev.push({ tipo: 'red', cinta: true, vn, t });
    }
  }
  // --- suelo ---
  if (p[1] < R) {
    p[1] = R;
    if (v[1] < -0.25) {
      const r = impacto(b, ARRIBA, CERO, MAT.suelo);
      if (ev && r) ev.push({ tipo: 'suelo', vn: r.vn, t });
    } else {
      v[1] = 0;
      const k = Math.max(0, 1 - 1.5 * h); v[0] *= k; v[2] *= k;   // rodando
      if (Math.hypot(v[0], v[2]) < 0.02) { b.quieta = true; v[0] = v[2] = 0; }
    }
  }
  if (Math.abs(p[0]) > 12 || Math.abs(p[2]) > 14 || p[1] > 12) { b.quieta = true; if (ev) ev.push({ tipo: 'fuera', t }); }
}

const tmp = new Bola();

/**
 * Simula un vuelo libre desde (p, v, w) a 240 Hz. Para al llegar a `maxMesa` botes en la mesa,
 * al chocar con el cuerpo de la red, al caer por debajo de la mesa o a tMax.
 * Devuelve { eventos: [...], fin: 'mesa'|'red'|'bajo'|'tiempo', p: [..] (final), muestras? }.
 */
export function vuelo(p, v, w, { maxMesa = 1, tMax = 3, h = 1 / 240, muestras = null, cada = 1 } = {}) {
  const b = tmp.fijar(p, v, w), ev = [], eventos = [];
  let t = 0, nm = 0, k = 0;
  const fin = f => ({ eventos, fin: f, p: [...b.p], v: [...b.v], w: [...b.w], t });
  while (t < tMax) {
    t += h; ev.length = 0;
    paso(b, h, ev, t);
    if (muestras && (k++ % cada === 0)) muestras.push({ t, x: b.p[0], y: b.p[1], z: b.p[2], vx: b.v[0], vy: b.v[1], vz: b.v[2] });
    for (const e of ev) {
      if (e.tipo === 'mesa') { eventos.push(e); if (++nm >= maxMesa) return fin('mesa'); }
      else if (e.tipo === 'red') { eventos.push(e); if (!e.cinta) return fin('red'); }
    }
    if (b.p[1] < TY - 0.05) return fin('bajo');
    if (b.quieta) return fin('bajo');
  }
  return fin('tiempo');
}

/** Predicción larga (para la IA y la ayuda de trayectoria): muestras + eventos hasta tMax o 2 botes. */
export function predecir(bola, { tMax = 2.5, maxMesa = 3, h = 1 / 240 } = {}) {
  const muestras = [];
  const r = vuelo(bola.p, bola.v, bola.w, { maxMesa, tMax, h, muestras });
  // continúa tras chocar con la red o caer: la ayuda quiere ver la caída
  return { muestras, eventos: r.eventos, fin: r.fin };
}

/**
 * Busca la velocidad inicial para que una bola lanzada desde p con giro w bote en `obj` (x, z) del otro
 * campo con velocidad horizontal ≈ vh. Bisección sobre la componente vertical + corrección lateral
 * (deriva por efecto lateral y Magnus). Devuelve [vx, vy, vz] o null si no hay solución con esa vh.
 */
export function apuntar(p, w, obj, vh, { pasarRed = true } = {}) {
  const lado0 = Math.sign(p[2]) || 1;
  let ang = Math.atan2(obj.x - p[0], obj.z - p[2]);
  let mejor = null;
  for (let it = 0; it < 3; it++) {
    const dx = Math.sin(ang), dz = Math.cos(ang);
    const dist = Math.hypot(obj.x - p[0], obj.z - p[2]);
    const alcance = vy => {
      const r = vuelo(p, [dx * vh, vy, dz * vh], w, { maxMesa: 1, tMax: 2.5 });
      if (r.fin === 'red') return { d: -1e3 };
      if (r.fin === 'mesa') {
        const e = r.eventos[r.eventos.length - 1];
        if (pasarRed && Math.sign(e.z) === lado0) return { d: -1e3 };
        return { d: (e.x - p[0]) * dx + (e.z - p[2]) * dz, e };
      }
      const d = (r.p[0] - p[0]) * dx + (r.p[2] - p[2]) * dz;
      return { d: d > dist ? 1e3 : -1e3 };
    };
    let lo = -6, hi = 7;
    if (alcance(hi).d < dist) return mejor;          // ni con globo llega
    if (alcance(lo).d > dist) return mejor;          // demasiado rápida: se va larga
    let r = null;
    for (let k = 0; k < 22; k++) {
      const m = (lo + hi) / 2; r = alcance(m);
      if (r.d < dist) lo = m; else hi = m;
    }
    const vy = (lo + hi) / 2; r = alcance(vy);
    mejor = [dx * vh, vy, dz * vh];
    if (!r.e) break;
    const angCaida = Math.atan2(r.e.x - p[0], r.e.z - p[2]);
    const err = Math.atan2(obj.x - p[0], obj.z - p[2]) - angCaida;
    if (Math.abs(err) < 0.002) break;
    ang += err;
  }
  return mejor;
}

/** Igual que apuntar, probando velocidades horizontales decrecientes hasta encontrar solución. */
export function apuntarFlexible(p, w, obj, vh) {
  for (let k = 0; k < 8; k++) {
    const v = apuntar(p, w, obj, vh);
    if (v) return v;
    vh *= 0.85;
  }
  return null;
}

/**
 * Saque: primer bote en el campo propio y segundo en el contrario, lo más cerca posible de obj2.
 * Barrido grueso de (vh, vy) y refinado local alrededor del mejor. Devuelve [vx, vy, vz] o null.
 */
export function apuntarSaque(p, w, obj2) {
  const lado0 = Math.sign(p[2]) || 1;
  const ang = Math.atan2(obj2.x - p[0], obj2.z - p[2]);
  const dx = Math.sin(ang), dz = Math.cos(ang);
  const error = (vh, vy) => {
    const r = vuelo(p, [dx * vh, vy, dz * vh], w, { maxMesa: 2, tMax: 2 });
    const me = r.eventos.filter(e => e.tipo === 'mesa');
    if (me.length < 2 || Math.sign(me[0].z) !== lado0 || Math.sign(me[1].z) === lado0) return Infinity;
    if (r.eventos.some(e => e.tipo === 'red')) return Infinity;
    // márgenes: que pase la red con algo de holgura no se comprueba aquí; preferimos botes bajos
    return Math.abs(me[1].z - obj2.z) + Math.abs(me[1].x - obj2.x) * 0.5;
  };
  let mejor = null, mejorErr = Infinity;
  for (let vh = 2.4; vh <= 9; vh += 0.4) for (let vy = -6; vy <= 1.5; vy += 0.25) {
    const e = error(vh, vy);
    if (e < mejorErr) { mejorErr = e; mejor = [vh, vy]; }
  }
  if (!mejor) return null;
  let [vh, vy] = mejor, paso = 0.12;
  for (let k = 0; k < 4; k++, paso *= 0.5) {
    for (const [a, b] of [[paso, 0], [-paso, 0], [0, paso], [0, -paso]]) {
      const e = error(vh + a, vy + b);
      if (e < mejorErr) { mejorErr = e; vh += a; vy += b; }
    }
  }
  return [dx * vh, vy, dz * vh];
}

/** Vector de giro para una dirección horizontal (dx, dz): liftado (s>0) o cortado (s<0) + lateral (ly). */
export function giro(dx, dz, s, ly = 0) {
  const n = Math.hypot(dx, dz) || 1;
  // ŷ × d = (dz, 0, −dx)
  return [s * dz / n, ly, -s * dx / n];
}
