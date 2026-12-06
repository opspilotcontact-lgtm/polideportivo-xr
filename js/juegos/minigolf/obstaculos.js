// Obstáculos de los hoyos. Cada uno se describe en el marco local de su celda:
//   x = lateral (izquierda +), y = arriba, z = hacia delante (sentido de juego).
// Devuelven geometría estática (se fusiona en lotes), colisores estáticos (cajas/cilindros), partes
// móviles (cuerpos cinemáticos con pose(t)) y zonas (arena). La misma descripción sirve al juego y al
// comprobador de hoyos (que simula golpes sin gráficos).
import * as THREE from 'three';

const Q = new THREE.Quaternion(), EJE_Z = new THREE.Vector3(0, 0, 1);
const mat4 = (x = 0, y = 0, z = 0, q = null, s = null) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q || new THREE.Quaternion(), s || new THREE.Vector3(1, 1, 1));

/** marco: { M: Matrix4 local→recorrido, q: Quaternion }, dims: { w, t, hb, e, c }, dif 0..2, tema */
export function crearObstaculo(id, marco, dims, dif, M, azar) {
  const { w, t, e, c } = dims;
  const o = { estatico: [], cajas: [], cilindros: [], moviles: [], zonas: [] };
  const est = (geom, mat, m) => o.estatico.push({ geom, mat, m: marco.M.clone().multiply(m) });
  const caja = (x, y, z, hx, hy, hz, rebote = 0.55) => o.cajas.push({ m: marco.M.clone().multiply(mat4(x, y, z)), medio: [hx, hy, hz], rebote });

  if (id === 'molino') {
    const Wh = w + 2 * t + 0.03 * e, Dh = 0.34 * e, Hh = Math.max(0.24, 0.48 * e);
    const wo = Math.max(0.085, 0.3 * w), ho = Math.max(0.058, 0.1 * e);
    const lado = (Wh / 2 - wo / 2);
    for (const sg of [-1, 1]) {
      est(new THREE.BoxGeometry(lado, Hh, Dh), 'enlucido', mat4(sg * (wo / 2 + lado / 2), Hh / 2, 0));
      caja(sg * (wo / 2 + lado / 2), Hh / 2, 0, lado / 2, Hh / 2, Dh / 2, 0.45);
    }
    est(new THREE.BoxGeometry(wo, Hh - ho, Dh), 'enlucido', mat4(0, ho + (Hh - ho) / 2, 0));
    est(new THREE.BoxGeometry(wo + 0.02 * e, ho * 0.18, Dh + 0.004), 'madera', mat4(0, ho + ho * 0.09, 0));
    // tejado a cuatro aguas y una ventana
    const tej = new THREE.ConeGeometry(Wh * 0.78, 0.3 * e, 4, 1); tej.rotateY(Math.PI / 4);
    est(tej, 'tejado', mat4(0, Hh + 0.15 * e, 0, null, new THREE.Vector3(1, 1, Dh / Wh * 1.25)));
    est(new THREE.BoxGeometry(0.07 * e, 0.07 * e, 0.01), 'oscuro', mat4(0, Hh * 0.72, -Dh / 2 - 0.001));
    est(new THREE.BoxGeometry(0.09 * e, 0.012 * e, 0.012), 'madera', mat4(0, Hh * 0.72 - 0.04 * e, -Dh / 2 - 0.004));
    // aspas
    const yh = Hh * 0.56, Lb = yh - 0.004, grosor = Math.max(0.008, 0.012 * e);
    // ancho de lama: tapa la boca cuando baja, pero entre dos lamas siempre queda un hueco de ~2,5 bolas
    // a la altura de la bola (arco a radio yh - R_BOLA entre lamas a 90°)
    const huecoMin = 0.107, bwMax = (yh - 0.0215) * Math.PI / 2 - huecoMin;
    const bw = Math.min(Math.max(wo * 1.2, 0.11 * e), Math.max(wo * 1.02, bwMax));
    const zA = -Dh / 2 - grosor / 2 - 0.012 * e;
    const partes = [], colisores = [];
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
      const qa = new THREE.Quaternion().setFromAxisAngle(EJE_Z, a);
      // lama: armazón + tablillas
      partes.push({ geom: new THREE.BoxGeometry(bw, Lb * 0.82, grosor), mat: 'madera', m: mat4(-sa * Lb * 0.55, -ca * Lb * 0.55, 0, qa) });
      partes.push({ geom: new THREE.BoxGeometry(0.012 * e + 0.004, Lb, grosor * 1.6), mat: 'oscuro', m: mat4(-sa * Lb / 2, -ca * Lb / 2, -grosor * 0.2, qa) });
      colisores.push({ tipo: 'caja', pos: [-sa * Lb * 0.55, -ca * Lb * 0.55, 0], q: [qa.x, qa.y, qa.z, qa.w], medio: [bw / 2, Lb * 0.41, grosor / 2 + 0.002] });
    }
    partes.push({ geom: new THREE.CylinderGeometry(0.025 * e, 0.025 * e, 0.04 * e, 16).rotateX(Math.PI / 2), mat: 'metal', m: mat4(0, 0, 0.01 * e) });
    const w0 = (0.85 + 0.45 * dif) * (azar.prob(0.5) ? 1 : -1), fase = azar.r() * 6.28;
    const ancla = new THREE.Vector3(0, yh, zA);
    o.moviles.push(movil(marco, ancla, partes, colisores, (tt, q) => q.setFromAxisAngle(EJE_Z, fase + w0 * tt)));
  }

  else if (id === 'pendulo') {
    const Hp = Math.max(0.3, 0.62 * e), rb = Math.max(0.034, 0.055 * e), xP = w / 2 + t + 0.025 * e;
    const poste = new THREE.CylinderGeometry(0.014 * e + 0.004, 0.018 * e + 0.004, Hp, 12);
    for (const sg of [-1, 1]) est(poste.clone(), 'metal', mat4(sg * xP, Hp / 2, 0));
    est(new THREE.BoxGeometry(2 * xP + 0.04 * e, 0.03 * e + 0.006, 0.03 * e + 0.006), 'acento', mat4(0, Hp, 0));
    const Lp = Hp - rb - 0.005;
    const partes = [
      { geom: new THREE.CylinderGeometry(0.004 + 0.003 * e, 0.004 + 0.003 * e, Lp, 8), mat: 'metal', m: mat4(0, -Lp / 2, 0) },
      { geom: new THREE.SphereGeometry(rb, 24, 16), mat: 'acento', m: mat4(0, -Lp, 0) },
      { geom: new THREE.TorusGeometry(rb * 1.002, rb * 0.12, 8, 24), mat: 'metal', m: mat4(0, -Lp, 0) },
    ];
    const colisores = [{ tipo: 'bola', pos: [0, -Lp, 0], q: [0, 0, 0, 1], radio: rb }];
    const th = 0.85, om = Math.sqrt(9.81 / Lp) * (0.75 + 0.12 * dif), fase = azar.r() * 6.28;
    o.moviles.push(movil(marco, new THREE.Vector3(0, Hp, 0), partes, colisores, (tt, q) => q.setFromAxisAngle(EJE_Z, th * Math.sin(fase + om * tt))));
  }

  else if (id === 'puertas') {
    const Hg = Math.max(0.2, 0.34 * e), hg = Math.max(0.06, 0.1 * e), gro = Math.max(0.014, 0.02 * e), sube = 0.068;
    const xP = w / 2 + t / 2;
    for (const sg of [-1, 1]) est(new THREE.BoxGeometry(t * 0.9, Hg, gro * 2.2), 'banda', mat4(sg * xP, Hg / 2, 0));
    est(new THREE.BoxGeometry(2 * xP + t, 0.035 * e + 0.01, gro * 2.2), 'acento', mat4(0, Hg, 0));
    est(new THREE.BoxGeometry(0.004, Hg - 0.02, 0.006), 'metal', mat4(0, Hg / 2, -gro * 1.2));
    const periodo = 3.4 - 0.6 * dif, fase = azar.r() * periodo;
    for (const sg of [-1, 1]) {
      const ancho = w / 2 - 0.006;
      const partes = [{ geom: new THREE.BoxGeometry(ancho, hg, gro), mat: sg > 0 ? 'acento' : 'blanco', m: mat4() }];
      const colisores = [{ tipo: 'caja', pos: [0, 0, 0], q: [0, 0, 0, 1], medio: [ancho / 2, hg / 2, gro / 2] }];
      const desf = sg > 0 ? 0 : periodo / 2;
      const ancla = new THREE.Vector3(sg * (w / 4 + 0.0015), hg / 2 + 0.002, 0);
      o.moviles.push(movil(marco, ancla, partes, colisores, (tt, q, d) => {
        q.identity();
        const x = Math.sin(2 * Math.PI * (tt + fase + desf) / periodo);
        const a = Math.max(0, Math.min(1, 0.5 + 1.4 * x));
        d.set(0, sube * a * a * (3 - 2 * a), 0);
      }));
    }
  }

  else if (id === 'postes') {
    const rp = Math.max(0.017, 0.026 * e), hp = Math.max(0.06, 0.09 * e);
    const disp = azar.elegir([[[-0.25, -0.22], [0.25, -0.22], [0, 0.18]], [[0, -0.2], [-0.3, 0.2], [0.3, 0.2]], [[-0.18, -0.25], [0.2, 0], [-0.15, 0.25]]]);
    for (const [fx, fz] of disp) {
      const x = fx * w, z = fz * c;
      est(new THREE.CylinderGeometry(rp, rp, hp, 20), 'metal', mat4(x, hp / 2, z));
      est(new THREE.CylinderGeometry(rp * 1.25, rp * 1.25, 0.012, 20), M.neon ? 'neon0' : 'acento', mat4(x, hp, z));
      est(new THREE.TorusGeometry(rp * 1.02, rp * 0.18, 8, 20).rotateX(Math.PI / 2), M.neon ? 'neon1' : 'oscuro', mat4(x, 0.01, z));
      o.cilindros.push({ m: marco.M.clone().multiply(mat4(x, hp / 2, z)), radio: rp, medioAlto: hp / 2, rebote: 0.72 });
    }
  }

  else if (id === 'arena') {
    const rx = 0.34 * c, ry = Math.min(0.36 * w, w / 2 - 0.02);
    const g = new THREE.CircleGeometry(1, 48); g.rotateX(-Math.PI / 2);
    // contorno irregular
    const p = g.attributes.position, sem = azar.r() * 10;
    for (let i = 1; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), k = 1 + 0.12 * Math.sin(3 * a + sem) + 0.06 * Math.sin(5 * a + sem * 2); p.setXYZ(i, x * k, 0, z * k); }
    est(g, 'arena', mat4(0, 0.0018, 0, null, new THREE.Vector3(ry, 1, rx)));
    o.zonas.push({ tipo: 'arena', m: marco.M.clone(), rx: rx * 0.95, ry: ry * 0.95 });
  }

  else if (id === 'tunel') {
    const Ri = w / 2 + t + 0.004, Ro = Ri + Math.max(0.022, 0.045 * e), Lt = 0.72 * c;
    const forma = new THREE.Shape();
    forma.absarc(0, 0, Ro, 0, Math.PI, false);
    forma.lineTo(-Ri, 0);
    forma.absarc(0, 0, Ri, Math.PI, 0, true);
    forma.lineTo(Ro, 0);
    const g = new THREE.ExtrudeGeometry(forma, { depth: Lt, bevelEnabled: false, curveSegments: 24 });
    g.translate(0, 0, -Lt / 2);
    // UV de la extrusión en metros aproximados
    est(g, 'piedra', mat4());
    if (M.neon) for (const z of [-Lt / 2 - 0.003, Lt / 2 + 0.003]) est(new THREE.TorusGeometry((Ri + Ro) / 2, 0.006, 6, 32, Math.PI), 'neon2', mat4(0, 0, z));
    else for (const z of [-Lt / 2, Lt / 2]) est(new THREE.TorusGeometry(Ro, 0.008 * e + 0.003, 6, 32, Math.PI), 'zocalo', mat4(0, 0, z));
  }
  return o;
}

/** Parte móvil: ancla (pivote local), partes visuales relativas al pivote, colisores, giro(t, q, desplazamiento). */
function movil(marco, ancla, partes, colisores, giro) {
  const qLoc = new THREE.Quaternion(), d = new THREE.Vector3(), mLoc = new THREE.Matrix4(), mW = new THREE.Matrix4(), s1 = new THREE.Vector3(1, 1, 1);
  return {
    partes, colisores,
    /** Pose del pivote en coordenadas del recorrido. */
    pose(t, pos, quat) {
      d.set(0, 0, 0); giro(t, qLoc, d);
      mLoc.compose(d.add(ancla), qLoc, s1);
      mW.multiplyMatrices(marco.M, mLoc);
      mW.decompose(pos, quat, d);
    },
  };
}
void Q;
