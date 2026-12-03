// ============================================================
// gl-util.js — utilidades mínimas de WebGL2 (sin librerías)
// Compilar shaders, enlazar programas, crear buffers y VAOs,
// con mensajes de error legibles para depurar en la exposición.
// ============================================================

/** Obtiene un contexto WebGL2 o lanza un error claro. */
export function crearContexto(canvas, opciones = {}) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, ...opciones });
  if (!gl) throw new Error('Este navegador no soporta WebGL2.');
  return gl;
}

/** Añade números de línea al código fuente para localizar errores del compilador GLSL. */
function numerarLineas(fuente) {
  return fuente.split('\n').map((l, i) => String(i + 1).padStart(3, ' ') + ' | ' + l).join('\n');
}

/**
 * Compila un shader (VERTEX_SHADER o FRAGMENT_SHADER).
 * Si falla, lanza un Error con el log del driver y el código numerado.
 */
export function compilarShader(gl, tipo, fuente) {
  const sh = gl.createShader(tipo);
  gl.shaderSource(sh, fuente.trim()); // "#version 300 es" debe ser la 1.ª línea
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    const nombre = tipo === gl.VERTEX_SHADER ? 'vertex' : 'fragment';
    throw new Error(`Error compilando el ${nombre} shader:\n${log}\n${numerarLineas(fuente.trim())}`);
  }
  return sh;
}

/** Enlaza un vertex + fragment shader en un programa. Lanza Error si falla. */
export function crearPrograma(gl, fuenteVS, fuenteFS) {
  const vs = compilarShader(gl, gl.VERTEX_SHADER, fuenteVS);
  const fs = compilarShader(gl, gl.FRAGMENT_SHADER, fuenteFS);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs); // ya están dentro del programa
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error('Error enlazando el programa:\n' + log);
  }
  return prog;
}

/** Devuelve un objeto {nombre: WebGLUniformLocation} para los uniforms pedidos. */
export function ubicaciones(gl, prog, nombres) {
  const r = {};
  for (const n of nombres) r[n] = gl.getUniformLocation(prog, n);
  return r;
}

/** Crea un buffer con datos (Float32Array / Uint16Array...). */
export function crearBuffer(gl, datos, destino = gl.ARRAY_BUFFER, uso = gl.STATIC_DRAW) {
  const b = gl.createBuffer();
  gl.bindBuffer(destino, b);
  gl.bufferData(destino, datos, uso);
  return b;
}

/**
 * Crea un VAO con atributos float. `atributos` es una lista de
 * { buffer, nombre, tam, stride (bytes), offset (bytes) }.
 * Si se pasa `indices` (Uint16Array) se asocia un ELEMENT_ARRAY_BUFFER.
 */
export function crearVAO(gl, prog, atributos, indices = null) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  for (const a of atributos) {
    const loc = gl.getAttribLocation(prog, a.nombre);
    if (loc < 0) throw new Error(`Atributo "${a.nombre}" no existe (o fue optimizado) en el shader.`);
    gl.bindBuffer(gl.ARRAY_BUFFER, a.buffer);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, a.tam, gl.FLOAT, false, a.stride || 0, a.offset || 0);
  }
  let bufIdx = null;
  if (indices) bufIdx = crearBuffer(gl, indices, gl.ELEMENT_ARRAY_BUFFER);
  gl.bindVertexArray(null);
  return { vao, bufIdx };
}

/** Muestra un error en un contenedor del DOM (y en consola). */
export function mostrarError(contenedor, e) {
  console.error(e);
  const pre = document.createElement('pre');
  pre.className = 'error';
  pre.textContent = '[ERROR] ' + (e && e.message ? e.message : e);
  contenedor.prepend(pre);
}
