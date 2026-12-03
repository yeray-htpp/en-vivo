// ============================================================
// raster.js — Demo de RASTERIZADO (semana 14)
// Líneas con DDA y Bresenham, círculo de punto medio.
// Los algoritmos escriben a mano en un Uint8Array (RGBA) que se sube
// como textura (NEAREST) y se dibuja en un quad. Encima se dibuja la
// misma figura con gl.LINES / gl.LINE_LOOP nativos para comparar.
// ============================================================
import { crearContexto, crearPrograma, ubicaciones, crearBuffer, crearVAO, mostrarError } from './gl-util.js';
import { el } from './ui.js';

const W = 64, H = 48;          // resolución de la rejilla (píxeles "grandes")
const CELDA = 10;              // tamaño en pantalla de cada píxel -> canvas 640×480
const SEGMENTOS = 64;          // segmentos del círculo nativo (LINE_LOOP)

const ROJO = [224, 27, 36], HUESO = [236, 228, 208], AMBAR = [255, 190, 40], CIAN = [39, 224, 255];

// ------------------------------------------------------------
// Pseudocódigo de cada algoritmo (la línea en curso se resalta)
// ------------------------------------------------------------
const PSEUDO = {
  dda: [
    'dx = x1 - x0;  dy = y1 - y0',
    'pasos = max(|dx|, |dy|)',
    'xInc = dx / pasos;  yInc = dy / pasos',
    'x = x0;  y = y0',
    'repetir (pasos + 1) veces:',
    '    pintar( round(x), round(y) )',
    '    x = x + xInc;  y = y + yInc',
  ],
  bresenham: [
    'dx = |x1 - x0|;  sx = signo(x1 - x0)',
    'dy = -|y1 - y0|; sy = signo(y1 - y0)',
    'err = dx + dy',
    'repetir:',
    '    pintar(x, y)',
    '    si x == x1 y y == y1: terminar',
    '    e2 = 2 * err',
    '    si e2 >= dy: err += dy; x += sx',
    '    si e2 <= dx: err += dx; y += sy',
  ],
  circulo: [
    'x = 0;  y = r;  d = 1 - r',
    'mientras x <= y:',
    '    pintar los 8 simétricos de (x, y)',
    '    si d < 0:   d += 2x + 3',
    '    si no:      d += 2(x - y) + 5;  y -= 1',
    '    x += 1',
  ],
};

// Índices de las líneas del pseudocódigo que resaltamos en cada fase
const L = { dda: { bucle: 4, pintar: 5 }, bres: { pintar: 4, mueveX: 7, mueveY: 8, ini: 3 }, cir: { pintar: 2, dneg: 3, dpos: 4, ini: 1 } };

// ------------------------------------------------------------
// Utilidades de píxel
// ------------------------------------------------------------
/** Escribe un píxel RGBA en el buffer (con recorte a la rejilla). */
function pintar(buf, x, y, c) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255;
}
/** Registra un píxel en la traza (para el modo paso a paso). a = línea previa, b = línea de pintado. */
function anotar(tr, x, y, a, b) { tr.x.push(x); tr.y.push(y); tr.a.push(a); tr.b.push(b); }

// ------------------------------------------------------------
// ALGORITMOS. `ops` (o null) cuenta operaciones; `tr` (o null) guarda la traza.
// Se pasan en null para medir el tiempo sin sobrecarga.
// ------------------------------------------------------------

/** DDA: avanza con incrementos en coma flotante y redondea cada paso. */
export function dda(x0, y0, x1, y1, buf, col, ops, tr) {
  const dx = x1 - x0, dy = y1 - y0;
  const pasos = Math.max(Math.abs(dx), Math.abs(dy));
  if (ops) ops.sumas += 2;
  if (pasos === 0) { pintar(buf, x0, y0, col); if (tr) anotar(tr, x0, y0, L.dda.bucle, L.dda.pintar); return; }
  const xInc = dx / pasos, yInc = dy / pasos;      // 2 divisiones (las contamos como mult/div)
  if (ops) ops.mult += 2;
  let x = x0, y = y0;
  for (let i = 0; i <= pasos; i++) {
    const rx = Math.round(x), ry = Math.round(y);  // 2 redondeos por píxel
    pintar(buf, rx, ry, col);
    if (tr) anotar(tr, rx, ry, L.dda.bucle, L.dda.pintar);
    x += xInc; y += yInc;                          // 2 sumas en flotante por píxel
    if (ops) { ops.redondeos += 2; ops.sumas += 2; }
  }
}

/** Bresenham: solo enteros (sumas, comparaciones y un doble). */
export function bresenham(x0, y0, x1, y1, buf, col, ops, tr) {
  const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  if (ops) ops.sumas += 3;
  let x = x0, y = y0, previa = L.bres.ini;
  for (;;) {
    pintar(buf, x, y, col);
    if (tr) anotar(tr, x, y, previa, L.bres.pintar);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;                            // 1 multiplicación (en hardware sería un shift)
    if (ops) ops.mult += 1;
    previa = L.bres.mueveX;
    if (e2 >= dy) { err += dy; x += sx; if (ops) ops.sumas += 2; }
    if (e2 <= dx) { err += dx; y += sy; if (ops) ops.sumas += 2; previa = L.bres.mueveY; }
  }
}

/** Círculo de punto medio: calcula un octante y reflejamos en las 8 simetrías. */
export function circuloPuntoMedio(cx, cy, r, buf, col, ops, tr) {
  let x = 0, y = r, d = 1 - r;
  if (ops) ops.sumas += 1;
  let previa = L.cir.ini;
  while (x <= y) {
    // 8 simetrías
    const pts = [[x, y], [y, x], [-x, y], [-y, x], [x, -y], [y, -x], [-x, -y], [-y, -x]];
    for (const [px, py] of pts) {
      pintar(buf, cx + px, cy + py, col);
      if (tr) anotar(tr, cx + px, cy + py, previa, L.cir.pintar);
    }
    if (ops) ops.sumas += 16;                      // cx±.., cy±.. (2 sumas por píxel × 8)
    if (d < 0) {
      d += 2 * x + 3;
      if (ops) { ops.mult += 1; ops.sumas += 2; }
      previa = L.cir.dneg;
    } else {
      d += 2 * (x - y) + 5; y--;
      if (ops) { ops.mult += 1; ops.sumas += 4; }
      previa = L.cir.dpos;
    }
    x++;
    if (ops) ops.sumas += 1;
  }
}

// ------------------------------------------------------------
// Medición: 1000 repeticiones con performance.now()
// ------------------------------------------------------------
const scratch = new Uint8Array(W * H * 4);
function medirUs(fn) {
  fn(); // calentamiento
  const REP = 1000;
  const t0 = performance.now();
  for (let i = 0; i < REP; i++) fn();
  const ms = performance.now() - t0;
  return (ms / REP) * 1000;       // µs por ejecución
}

/** Ejecuta un algoritmo completo: devuelve píxeles, operaciones, tiempo y traza. */
function ejecutar(nombre, fn, args, color) {
  const buf = new Uint8Array(W * H * 4);
  const ops = { sumas: 0, mult: 0, redondeos: 0 };
  const tr = { x: [], y: [], a: [], b: [] };
  fn(...args, buf, color, ops, tr);
  let pix = 0;
  for (let i = 3; i < buf.length; i += 4) if (buf[i]) pix++;   // píxeles distintos pintados
  const us = medirUs(() => fn(...args, scratch, color, null, null));
  return { nombre, pix, ops, us, tr, color };
}

// ------------------------------------------------------------
// Shaders
// ------------------------------------------------------------
// Quad con la textura de píxeles. La rejilla se dibuja en el fragment shader.
const VS_QUAD = `#version 300 es
in vec2 aPos;
in vec2 aUv;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;
const FS_QUAD = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uGrid;
out vec4 outColor;
void main() {
  vec4 t = texture(uTex, vUv);
  vec2 f = fract(vUv * uGrid);
  float l = (f.x < 0.06 || f.y < 0.06) ? 1.0 : 0.0;   // borde de celda
  vec3 col = t.a > 0.5 ? t.rgb * (1.0 - 0.45 * l) : vec3(0.035) + vec3(0.07 * l);
  outColor = vec4(col, 1.0);
}`;
// Primitivas nativas (gl.LINES / gl.LINE_LOOP) en coordenadas de clip
const VS_LIN = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;
const FS_LIN = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main() { outColor = uColor; }`;

// ------------------------------------------------------------
// Componente de la pestaña
// ------------------------------------------------------------
export function crear(raiz) {
  raiz.innerHTML = '';
  const ui = el(`
  <div class="demo">
    <div class="col-lienzo">
      <div class="barra-modo">
        <label><input type="radio" name="rs-modo" value="linea" checked> Línea</label>
        <label><input type="radio" name="rs-modo" value="circulo"> Círculo</label>
        <span class="sep"></span>
        <label class="grp-alg"><input type="radio" name="rs-alg" value="dda"> DDA</label>
        <label class="grp-alg"><input type="radio" name="rs-alg" value="bresenham" checked> Bresenham</label>
        <label class="grp-alg"><input type="radio" name="rs-alg" value="ambos"> Ambos</label>
        <button class="btn" id="rs-limpiar">Limpiar</button>
      </div>
      <canvas id="rs-canvas" width="${W * CELDA}" height="${H * CELDA}"></canvas>
      <div class="estado" id="rs-estado">Haz clic en el punto inicial.</div>
      <div class="barra-modo">
        <button class="btn rojo" id="rs-paso">▶ Paso a paso</button>
        <button class="btn" id="rs-sig">Siguiente ▸|</button>
        <label class="ds ds-mini"><span class="et">Velocidad</span><input type="range" id="rs-vel" min="40" max="700" step="10" value="220"><output id="rs-vel-o"></output></label>
        <label><input type="checkbox" id="rs-nativo" checked> gl.LINES nativo</label>
        <label class="ds ds-mini"><span class="et">Opacidad</span><input type="range" id="rs-op" min="0.1" max="1" step="0.05" value="0.6"></label>
      </div>
      <p class="nota">Rojo = DDA · Hueso = Bresenham / punto medio · Ámbar = coinciden · Cian = <code>gl.LINES</code> nativo (opacidad ajustable).</p>
    </div>
    <aside class="col-panel">
      <h3>Resultado</h3>
      <table class="tabla" id="rs-info"></table>
      <h3>Comparativa</h3>
      <table class="tabla" id="rs-comp"></table>
      <h3>Pseudocódigo <span id="rs-pseudo-t"></span></h3>
      <pre class="pseudo" id="rs-pseudo"></pre>
    </aside>
  </div>`);
  raiz.appendChild(ui);

  const $ = (s) => ui.querySelector(s);
  const canvas = $('#rs-canvas');
  let gl;
  try { gl = crearContexto(canvas); } catch (e) { mostrarError(ui, e); return { mostrar() {}, ocultar() {} }; }

  // ---------- estado ----------
  const S = {
    modo: 'linea', alg: 'bresenham',
    p0: null, p1: null,          // línea: extremos; círculo: p0 = centro, p1 = punto del borde
    res: {},                     // resultados por algoritmo
    k: 0, total: 0,              // progreso del pintado (píxeles visibles)
    anim: { activo: false, fase: 0, t: 0 },
    lineaActiva: -1,
    dirty: true,
  };
  const tex = new Uint8Array(W * H * 4);

  // ---------- recursos GL ----------
  let progQuad, progLin, uQuad, uLin, vaoQuad, vaoLin, bufLin, textura;
  try {
    progQuad = crearPrograma(gl, VS_QUAD, FS_QUAD);
    progLin = crearPrograma(gl, VS_LIN, FS_LIN);
    uQuad = ubicaciones(gl, progQuad, ['uTex', 'uGrid']);
    uLin = ubicaciones(gl, progLin, ['uColor']);
    // quad: x,y,u,v  (v=0 arriba para que la fila 0 de la textura quede arriba)
    const quad = new Float32Array([-1, -1, 0, 1,  1, -1, 1, 1,  -1, 1, 0, 0,  1, 1, 1, 0]);
    const bq = crearBuffer(gl, quad);
    vaoQuad = crearVAO(gl, progQuad, [
      { buffer: bq, nombre: 'aPos', tam: 2, stride: 16, offset: 0 },
      { buffer: bq, nombre: 'aUv', tam: 2, stride: 16, offset: 8 },
    ]).vao;
    bufLin = crearBuffer(gl, new Float32Array(SEGMENTOS * 2), gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
    vaoLin = crearVAO(gl, progLin, [{ buffer: bufLin, nombre: 'aPos', tam: 2 }]).vao;
    textura = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, textura);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);   // sin suavizado: se ven los píxeles
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, tex);
  } catch (e) { mostrarError(ui, e); return { mostrar() {}, ocultar() {} }; }

  // celda -> coordenada de clip (centro de la celda)
  const cx = (x) => ((x + 0.5) / W) * 2 - 1;
  const cy = (y) => 1 - ((y + 0.5) / H) * 2;

  // ---------- cálculo ----------
  function radio() { return Math.max(0, Math.round(Math.hypot(S.p1[0] - S.p0[0], S.p1[1] - S.p0[1]))); }

  function recalcular() {
    S.res = {};
    S.k = 0; S.total = 0;
    if (S.p0 && S.p1) {
      if (S.modo === 'linea') {
        const a = [S.p0[0], S.p0[1], S.p1[0], S.p1[1]];
        S.res.dda = ejecutar('DDA', dda, a, ROJO);
        S.res.bresenham = ejecutar('Bresenham', bresenham, a, HUESO);
      } else {
        S.res.circulo = ejecutar('Punto medio', circuloPuntoMedio, [S.p0[0], S.p0[1], radio()], HUESO);
      }
    }
    S.total = capasActivas().reduce((m, c) => Math.max(m, c.tr.x.length), 0);
    S.k = S.total;                 // por defecto se ve todo pintado
    S.anim.activo = false;
    S.lineaActiva = -1;
    S.dirty = true;
    actualizarPanel();
    pedir();
  }

  /** Resultados que se están mostrando según el selector de algoritmo. */
  function capasActivas() {
    if (S.modo === 'circulo') return S.res.circulo ? [S.res.circulo] : [];
    if (S.alg === 'ambos') return [S.res.dda, S.res.bresenham].filter(Boolean);
    return S.res[S.alg] ? [S.res[S.alg]] : [];
  }
  function claveAlgActivo() { return S.modo === 'circulo' ? 'circulo' : (S.alg === 'ambos' ? 'bresenham' : S.alg); }

  // ---------- composición de la textura ----------
  function componerTextura() {
    tex.fill(0);
    // marcadores de los puntos elegidos (antes de pintar la figura)
    if (S.p0) pintar(tex, S.p0[0], S.p0[1], AMBAR);
    if (S.p1 && S.modo === 'linea') pintar(tex, S.p1[0], S.p1[1], AMBAR);
    const capas = capasActivas();
    if (capas.length === 2) {
      // modo "ambos": DDA-only rojo, Bresenham-only hueso, coincidencia ámbar
      const marca = new Uint8Array(W * H);
      const [A, B] = capas;
      for (let i = 0; i < Math.min(S.k, A.tr.x.length); i++) {
        pintar(tex, A.tr.x[i], A.tr.y[i], A.color);
        if (A.tr.x[i] >= 0 && A.tr.x[i] < W && A.tr.y[i] >= 0 && A.tr.y[i] < H) marca[A.tr.y[i] * W + A.tr.x[i]] = 1;
      }
      for (let i = 0; i < Math.min(S.k, B.tr.x.length); i++) {
        const x = B.tr.x[i], y = B.tr.y[i];
        const coincide = x >= 0 && x < W && y >= 0 && y < H && marca[y * W + x];
        pintar(tex, x, y, coincide ? AMBAR : B.color);
      }
    } else if (capas.length === 1) {
      const A = capas[0];
      for (let i = 0; i < Math.min(S.k, A.tr.x.length); i++) pintar(tex, A.tr.x[i], A.tr.y[i], A.color);
    }
  }

  // ---------- dibujo ----------
  let pendiente = false;
  function pedir() { if (!pendiente && activo) { pendiente = true; requestAnimationFrame(dibujar); } }

  function dibujar() {
    pendiente = false;
    if (!activo) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);

    if (S.dirty) {
      componerTextura();
      gl.bindTexture(gl.TEXTURE_2D, textura);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, tex);
      S.dirty = false;
    }
    // 1) quad con la textura
    gl.useProgram(progQuad);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, textura);
    gl.uniform1i(uQuad.uTex, 0);
    gl.uniform2f(uQuad.uGrid, W, H);
    gl.bindVertexArray(vaoQuad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2) primitiva nativa encima, con transparencia
    if ($('#rs-nativo').checked && S.p0 && S.p1) {
      const op = Number($('#rs-op').value);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(progLin);
      gl.uniform4f(uLin.uColor, CIAN[0] / 255, CIAN[1] / 255, CIAN[2] / 255, op);
      gl.bindVertexArray(vaoLin);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufLin);
      if (S.modo === 'linea') {
        const v = new Float32Array([cx(S.p0[0]), cy(S.p0[1]), cx(S.p1[0]), cy(S.p1[1])]);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, v);
        gl.drawArrays(gl.LINES, 0, 2);                       // gl.LINES: lo rasteriza la GPU
      } else {
        const r = radio();
        const v = new Float32Array(SEGMENTOS * 2);
        for (let i = 0; i < SEGMENTOS; i++) {
          const a = (i / SEGMENTOS) * Math.PI * 2;
          v[i * 2] = ((S.p0[0] + 0.5 + r * Math.cos(a)) / W) * 2 - 1;
          v[i * 2 + 1] = 1 - ((S.p0[1] + 0.5 + r * Math.sin(a)) / H) * 2;
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, v);
        gl.drawArrays(gl.LINE_LOOP, 0, SEGMENTOS);           // polígono de 64 lados
      }
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }

  // ---------- panel ----------
  function resaltar(i) {
    S.lineaActiva = i;
    ui.querySelectorAll('#rs-pseudo .ln').forEach((n, j) => n.classList.toggle('on', j === i));
  }
  function pintarPseudo() {
    const clave = claveAlgActivo();
    const lineas = PSEUDO[clave];
    $('#rs-pseudo-t').textContent = '— ' + (clave === 'dda' ? 'DDA' : clave === 'bresenham' ? 'Bresenham' : 'Punto medio');
    const pre = $('#rs-pseudo');
    pre.innerHTML = '';
    lineas.forEach((t, i) => {
      const s = document.createElement('span');
      s.className = 'ln';
      s.textContent = t;
      pre.appendChild(s);
    });
    resaltar(S.lineaActiva >= 0 && S.lineaActiva < lineas.length ? S.lineaActiva : -1);
  }

  function actualizarPanel() {
    pintarPseudo();
    const info = $('#rs-info');
    const comp = $('#rs-comp');
    const fila = (a, b) => `<tr><th>${a}</th><td>${b}</td></tr>`;
    const nombreAlg = S.modo === 'circulo' ? 'Círculo de punto medio' : S.alg === 'ambos' ? 'DDA + Bresenham' : S.alg === 'dda' ? 'DDA' : 'Bresenham';
    const R = S.res[claveAlgActivo()];
    if (!R) {
      info.innerHTML = fila('Algoritmo', nombreAlg) + fila('Estado', 'esperando puntos…');
      comp.innerHTML = '';
      return;
    }
    const o = R.ops;
    info.innerHTML =
      fila('Algoritmo', nombreAlg) +
      fila('Píxeles pintados', `${Math.min(S.k, R.tr.x.length) === R.tr.x.length ? R.pix : '…'} <small>(visibles ${Math.min(S.k, R.tr.x.length)}/${R.tr.x.length})</small>`) +
      fila('Sumas', o.sumas) + fila('Mult./div.', o.mult) + fila('Redondeos', o.redondeos) +
      fila('Tiempo (media de 1000)', R.us.toFixed(2) + ' µs');
    if (S.modo === 'linea') {
      const d = S.res.dda, b = S.res.bresenham;
      const cmp = (n, r) => `<tr><th>${n}</th><td>${r.pix}</td><td>${r.ops.sumas}</td><td>${r.ops.mult}</td><td>${r.ops.redondeos}</td><td>${r.us.toFixed(2)}</td></tr>`;
      comp.innerHTML = '<tr><th></th><td>píx.</td><td>sumas</td><td>mult/div</td><td>redond.</td><td>µs</td></tr>' + cmp('DDA', d) + cmp('Bresenham', b) +
        `<tr><td colspan="6" class="peq">DDA usa flotantes y redondeo por píxel; Bresenham solo enteros. ${d.pix === b.pix ? 'Mismos píxeles.' : 'Difieren en ' + Math.abs(d.pix - b.pix) + ' píx. de cuenta.'}</td></tr>`;
    } else {
      comp.innerHTML = `<tr><th>Punto medio</th><td>${R.pix} píx.</td><td>${R.us.toFixed(2)} µs</td></tr>
        <tr><th>gl.LINE_LOOP</th><td>${SEGMENTOS} vértices</td><td>polígono, la GPU rasteriza</td></tr>
        <tr><td colspan="3" class="peq">El polígono de 64 lados se aproxima al círculo; el punto medio decide pixel a pixel con enteros.</td></tr>`;
    }
  }

  function estado(t) { $('#rs-estado').textContent = t; }

  // ---------- paso a paso ----------
  const trazaPrimaria = () => {
    const c = capasActivas();
    return c.reduce((m, x) => (!m || x.tr.x.length > m.tr.x.length ? x : m), null);
  };
  function avanzar() {
    // Cada pixel se anima en 2 fases: (0) resalta la línea que decide, (1) pinta el píxel
    const R = trazaPrimaria();
    if (!R) return false;
    if (S.k >= S.total) return false;
    if (S.anim.fase === 0) {
      resaltar(R.tr.a[Math.min(S.k, R.tr.a.length - 1)]);
      S.anim.fase = 1;
    } else {
      resaltar(R.tr.b[Math.min(S.k, R.tr.b.length - 1)]);
      S.k++;
      S.anim.fase = 0;
      S.dirty = true;
      actualizarPanel();
      resaltar(R.tr.b[Math.min(S.k - 1, R.tr.b.length - 1)]);
    }
    pedir();
    return S.k < S.total;
  }
  function bucle(ts) {
    if (!S.anim.activo) return;
    const intervalo = Number($('#rs-vel').value);
    if (ts - S.anim.t >= intervalo) {
      S.anim.t = ts;
      if (!avanzar()) { S.anim.activo = false; $('#rs-paso').textContent = '▶ Paso a paso'; return; }
    }
    requestAnimationFrame(bucle);
  }
  function iniciarPaso() {
    if (!capasActivas().length) { estado('Primero define la figura con dos clics.'); return; }
    if (S.anim.activo) { S.anim.activo = false; $('#rs-paso').textContent = '▶ Paso a paso'; return; }
    if (S.k >= S.total) { S.k = 0; S.anim.fase = 0; S.dirty = true; actualizarPanel(); }
    S.anim.activo = true; S.anim.t = 0;
    $('#rs-paso').textContent = '⏸ Pausar';
    requestAnimationFrame(bucle);
  }

  // ---------- eventos ----------
  function celdaDe(e) {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * W);
    const y = Math.floor(((e.clientY - r.top) / r.height) * H);
    return [Math.max(0, Math.min(W - 1, x)), Math.max(0, Math.min(H - 1, y))];
  }
  canvas.addEventListener('click', (e) => {
    const c = celdaDe(e);
    S.anim.activo = false; $('#rs-paso').textContent = '▶ Paso a paso';
    if (!S.p0 || S.p1) {            // primer clic: reinicia
      S.p0 = c; S.p1 = null;
      estado(S.modo === 'linea' ? `Inicio (${c[0]}, ${c[1]}). Clic en el punto final.` : `Centro (${c[0]}, ${c[1]}). Clic en el borde para fijar el radio.`);
      recalcular();
    } else {
      S.p1 = c;
      estado(S.modo === 'linea'
        ? `Línea (${S.p0[0]},${S.p0[1]}) → (${c[0]},${c[1]})`
        : `Círculo centro (${S.p0[0]},${S.p0[1]}) radio ${radio()}`);
      recalcular();
    }
  });
  canvas.addEventListener('mousemove', (e) => {
    const c = celdaDe(e);
    canvas.title = `celda (${c[0]}, ${c[1]})`;
  });
  ui.querySelectorAll('input[name=rs-modo]').forEach((r) => r.addEventListener('change', () => {
    S.modo = r.value;
    ui.querySelectorAll('.grp-alg').forEach((g) => { g.style.display = S.modo === 'linea' ? '' : 'none'; });
    S.p0 = S.p1 = null;
    estado(S.modo === 'linea' ? 'Haz clic en el punto inicial.' : 'Haz clic en el centro.');
    recalcular();
  }));
  ui.querySelectorAll('input[name=rs-alg]').forEach((r) => r.addEventListener('change', () => {
    S.alg = r.value;
    S.total = capasActivas().reduce((m, c) => Math.max(m, c.tr.x.length), 0);
    S.k = S.total; S.anim.activo = false; S.lineaActiva = -1; S.dirty = true;
    actualizarPanel(); pedir();
  }));
  $('#rs-limpiar').addEventListener('click', () => {
    S.p0 = S.p1 = null; estado('Haz clic en el punto inicial / centro.'); recalcular();
  });
  $('#rs-paso').addEventListener('click', iniciarPaso);
  $('#rs-sig').addEventListener('click', () => {
    if (!capasActivas().length) return;
    S.anim.activo = false; $('#rs-paso').textContent = '▶ Paso a paso';
    if (S.k >= S.total) { S.k = 0; S.anim.fase = 0; S.dirty = true; }
    avanzar();
  });
  const velO = $('#rs-vel-o');
  const velTxt = () => { velO.textContent = $('#rs-vel').value + ' ms'; };
  $('#rs-vel').addEventListener('input', velTxt); velTxt();
  $('#rs-nativo').addEventListener('change', pedir);
  $('#rs-op').addEventListener('input', pedir);
  ui.querySelectorAll('.grp-alg').forEach((g) => { g.style.display = ''; });

  // ---------- ciclo de vida de la pestaña ----------
  let activo = false;
  actualizarPanel();
  return {
    mostrar() { activo = true; S.dirty = true; pedir(); },
    ocultar() { activo = false; S.anim.activo = false; $('#rs-paso').textContent = '▶ Paso a paso'; },
  };
}
