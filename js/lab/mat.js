// ============================================================
// mat.js — álgebra de matrices escrita a mano (sin gl-matrix)
// Convención de WebGL: matrices en ORDEN POR COLUMNAS (column-major).
//   elemento (fila r, columna c) de una mat4  ->  m[c*4 + r]
//   elemento (fila r, columna c) de una mat3  ->  m[c*3 + r]
// Los vectores son columnas:  v' = M · v
// ============================================================

// ---------- 4×4 ----------
export function identidad4() {
  return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
}

/** Producto a·b (se aplica primero b, luego a). */
export function multiplicar4(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  }
  return o;
}

export function trasladar4(x, y, z) {
  const m = identidad4();
  m[12] = x; m[13] = y; m[14] = z; // última columna
  return m;
}

export function escalar4(x, y, z) {
  const m = identidad4();
  m[0] = x; m[5] = y; m[10] = z;
  return m;
}

export function rotarX4(rad) {
  const c = Math.cos(rad), s = Math.sin(rad);
  return new Float32Array([1,0,0,0,  0,c,s,0,  0,-s,c,0,  0,0,0,1]);
}
export function rotarY4(rad) {
  const c = Math.cos(rad), s = Math.sin(rad);
  return new Float32Array([c,0,-s,0,  0,1,0,0,  s,0,c,0,  0,0,0,1]);
}
export function rotarZ4(rad) {
  const c = Math.cos(rad), s = Math.sin(rad);
  return new Float32Array([c,s,0,0,  -s,c,0,0,  0,0,1,0,  0,0,0,1]);
}

/** Proyección en perspectiva (frustum simétrico). fovy en radianes. Z de clip en [-1,1]. */
export function perspectiva4(fovy, aspecto, cerca, lejos) {
  const f = 1 / Math.tan(fovy / 2);
  const m = new Float32Array(16);
  m[0] = f / aspecto;
  m[5] = f;
  m[10] = (lejos + cerca) / (cerca - lejos);
  m[11] = -1;                                   // w_clip = -z_vista  (división de perspectiva)
  m[14] = (2 * lejos * cerca) / (cerca - lejos);
  return m;
}

/** Proyección ortográfica (caja). */
export function ortografica4(izq, der, abajo, arriba, cerca, lejos) {
  const m = identidad4();
  m[0] = 2 / (der - izq);
  m[5] = 2 / (arriba - abajo);
  m[10] = -2 / (lejos - cerca);
  m[12] = -(der + izq) / (der - izq);
  m[13] = -(arriba + abajo) / (arriba - abajo);
  m[14] = -(lejos + cerca) / (lejos - cerca);
  return m;
}

// utilidades de vectores 3D
const restar = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const cruz = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const punto = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const normalizar = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };

/**
 * Matriz de vista: cámara en `ojo` mirando a `centro`, con `arriba` como vertical.
 * Construye la base ortonormal (x,y,z) de la cámara y la traslación inversa.
 */
export function mirarA4(ojo, centro, arriba) {
  const z = normalizar(restar(ojo, centro)); // la cámara mira hacia -z
  const x = normalizar(cruz(arriba, z));
  const y = cruz(z, x);
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -punto(x, ojo), -punto(y, ojo), -punto(z, ojo), 1,
  ]);
}

/** Multiplica mat4 por vector [x,y,z,w]. */
export function mulVec4(m, v) {
  const o = [0, 0, 0, 0];
  for (let r = 0; r < 4; r++) {
    o[r] = m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * v[3];
  }
  return o;
}

// ---------- 3×3 (transformaciones 2D en coordenadas homogéneas) ----------
export function identidad3() { return new Float32Array([1,0,0, 0,1,0, 0,0,1]); }

export function multiplicar3(a, b) {
  const o = new Float32Array(9);
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[k * 3 + r] * b[c * 3 + k];
      o[c * 3 + r] = s;
    }
  }
  return o;
}
export function trasladar3(x, y) { return new Float32Array([1,0,0, 0,1,0, x,y,1]); }
export function escalar3(x, y)   { return new Float32Array([x,0,0, 0,y,0, 0,0,1]); }
export function rotar3(rad) {
  const c = Math.cos(rad), s = Math.sin(rad);
  return new Float32Array([c,s,0, -s,c,0, 0,0,1]);
}
export function mulVec3(m, v) {
  const o = [0, 0, 0];
  for (let r = 0; r < 3; r++) o[r] = m[r] * v[0] + m[3 + r] * v[1] + m[6 + r] * v[2];
  return o;
}

// ---------- formato ----------
/** Número con 2 decimales, sin "-0.00". */
export function fmt(n, d = 2) {
  const v = Math.abs(n) < 0.5 * Math.pow(10, -d) ? 0 : n;
  return v.toFixed(d);
}
