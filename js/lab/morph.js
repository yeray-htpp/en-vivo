// ============================================================
// morph.js — Demo de MORPHING (semana 15)
// Dos formas con el MISMO número de vértices (misma topología).
// Cada vértice tiene dos posiciones (aPosA, aPosB) y el vertex shader
// las interpola:  pos = mix(aPosA, aPosB, uT)   con uT entre 0 y 1.
// ============================================================
import { crearContexto, crearPrograma, ubicaciones, crearBuffer, crearVAO, mostrarError } from './gl-util.js';
import { el, deslizador } from './ui.js';
import { identidad4, multiplicar4, rotarX4, rotarY4, perspectiva4, ortografica4, mirarA4 } from './mat.js';

// ---------- Shaders (se muestran tal cual en pantalla) ----------
export const VS_MORPH = `#version 300 es
// Cada vértice trae DOS posiciones: la forma A y la forma B
in vec3 aPosA;
in vec3 aPosB;

uniform float uT;          // 0 = forma A, 1 = forma B
uniform mat4 uModel;
uniform mat4 uViewProj;
uniform float uPointSize;

out float vShade;

void main() {
  // Morphing: interpolación lineal vértice a vértice
  vec3 pos = mix(aPosA, aPosB, uT);   // = aPosA*(1-uT) + aPosB*uT

  vec4 mundo = uModel * vec4(pos, 1.0);
  vShade = clamp(mundo.z * 0.5 + 0.6, 0.25, 1.0);  // más brillo si está cerca
  gl_Position = uViewProj * mundo;
  gl_PointSize = uPointSize;
}`;

const FS_MORPH = `#version 300 es
precision highp float;
in float vShade;
uniform vec4 uColor;
out vec4 outColor;
void main() {
  outColor = vec4(uColor.rgb * vShade, uColor.a);
}`;

// ---------- Geometrías (arrays de vértices propios) ----------
// Una "parte" = { A, B (Float32Array xyz), indices?, draws:[{modo, primero, cuenta, color, punto}] }

/** Esfera -> cubo: mismos vértices; B es la proyección radial de A sobre la superficie del cubo. */
function paresEsferaCubo() {
  const NLAT = 20, NLON = 32;
  const A = [], B = [];
  for (let i = 0; i <= NLAT; i++) {
    const th = (i / NLAT) * Math.PI;
    for (let j = 0; j <= NLON; j++) {
      const ph = (j / NLON) * Math.PI * 2;
      const d = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
      A.push(d[0] * 0.9, d[1] * 0.9, d[2] * 0.9);                // punto sobre la esfera
      const m = Math.max(Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2]));
      B.push((d[0] / m) * 0.75, (d[1] / m) * 0.75, (d[2] / m) * 0.75); // dividir por el máx. => cara del cubo
    }
  }
  const idx = [];
  for (let i = 0; i <= NLAT; i++) {
    for (let j = 0; j <= NLON; j++) {
      const v = i * (NLON + 1) + j;
      if (j < NLON) idx.push(v, v + 1);
      if (i < NLAT) idx.push(v, v + NLON + 1);
    }
  }
  const n = A.length / 3;
  return {
    nombre: 'Esfera → Cubo', es3D: true, vertices: n,
    partes: [{
      A: new Float32Array(A), B: new Float32Array(B), indices: new Uint16Array(idx),
      draws: [
        { modo: 'LINES', indexado: true, cuenta: idx.length, color: [0.93, 0.89, 0.8, 0.8] },
        { modo: 'POINTS', primero: 0, cuenta: n, color: [0.88, 0.11, 0.14, 1], punto: 3 },
      ],
    }],
  };
}

/** Máscara sonriente -> máscara hannya (2D). Mismo nº de vértices en contorno, ojos y boca. */
function paresMascara() {
  const NC = 96, NE = 24, NB = 25;

  // contorno: centro + NC puntos + cierre del abanico
  const cara = (hannya) => {
    const v = [0, hannya ? 0.05 : 0, 0];
    const pts = [];
    for (let i = 0; i < NC; i++) {
      const th = (i / NC) * Math.PI * 2;
      let x = 0.7 * Math.cos(th), y = 0.85 * Math.sin(th);
      if (hannya) {
        const s = Math.sin(th);
        if (s < 0) x *= 1 - 0.5 * Math.pow(-s, 1.5);              // mentón puntiagudo
        for (const h of [Math.PI * 0.36, Math.PI * 0.64]) {        // dos cuernos
          const g = Math.exp(-Math.pow((th - h) / 0.1, 2));
          x *= 1 + 0.6 * g; y *= 1 + 0.6 * g;
        }
      }
      pts.push(x, y, 0);
    }
    return v.concat(pts, pts.slice(0, 3));
  };
  const ojos = (hannya) => {
    const r = [];
    for (const lado of [-1, 1]) {
      for (let i = 0; i < NE; i++) {
        const f = (i / NE) * Math.PI * 2;
        let a = 0.09, b = 0.09, rot = 0;
        if (hannya) { a = 0.2; b = 0.06; rot = lado * 0.45; }       // ojos rasgados, inclinados
        const lx = a * Math.cos(f), ly = b * Math.sin(f);
        r.push(lado * 0.27 + lx * Math.cos(rot) - ly * Math.sin(rot),
               0.2 + lx * Math.sin(rot) + ly * Math.cos(rot), 0);
      }
    }
    return r;
  };
  const boca = (hannya) => {
    const r = [];
    for (let i = 0; i < NB; i++) {
      const u = (i / (NB - 1)) * 2 - 1;
      if (!hannya) r.push(0.38 * u, -0.28 - 0.16 * (1 - u * u), 0);                 // sonrisa
      else r.push(0.55 * u, -0.35 - 0.12 * u * u + (i % 2 ? -0.13 : 0.02), 0);      // dientes en zigzag
    }
    return r;
  };
  const f = (a) => new Float32Array(a);
  return {
    nombre: 'Máscara sonriente → Hannya (2D)', es3D: false, vertices: (NC + 2) + NE * 2 + NB,
    partes: [
      { A: f(cara(false)), B: f(cara(true)), draws: [
        { modo: 'TRIANGLE_FAN', primero: 0, cuenta: NC + 2, color: [0.45, 0.05, 0.08, 0.55] },
        { modo: 'LINE_LOOP', primero: 1, cuenta: NC, color: [0.93, 0.89, 0.8, 1] },
      ] },
      { A: f(ojos(false)), B: f(ojos(true)), draws: [
        { modo: 'LINE_LOOP', primero: 0, cuenta: NE, color: [0.88, 0.11, 0.14, 1] },
        { modo: 'LINE_LOOP', primero: NE, cuenta: NE, color: [0.88, 0.11, 0.14, 1] },
      ] },
      { A: f(boca(false)), B: f(boca(true)), draws: [
        { modo: 'LINE_STRIP', primero: 0, cuenta: NB, color: [0.93, 0.89, 0.8, 1] },
      ] },
    ],
  };
}

// ---------- Easing ----------
const EASING = {
  lineal: (u) => u,
  suave: (u) => u * u * (3 - 2 * u),                                   // smoothstep
  cubica: (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2), // easeInOutCubic
};

export function crear(raiz) {
  raiz.innerHTML = '';
  const ui = el(`
  <div class="demo">
    <div class="col-lienzo">
      <div class="barra-modo">
        <label>Par de formas:
          <select id="mp-par"><option value="0">Esfera → Cubo (3D)</option><option value="1">Máscara sonriente → Hannya (2D)</option></select>
        </label>
        <label>Easing:
          <select id="mp-ease"><option value="cubica">cúbica in-out</option><option value="suave">smoothstep</option><option value="lineal">lineal</option></select>
        </label>
      </div>
      <canvas id="mp-canvas" width="640" height="480"></canvas>
      <div class="ctrl" id="mp-ctrl"></div>
      <div class="barra-modo">
        <button class="btn rojo" id="mp-auto">▶ Animación automática</button>
        <label><input type="checkbox" id="mp-giro" checked> girar (solo 3D)</label>
        <span id="mp-info" class="peq"></span>
      </div>
    </div>
    <aside class="col-panel">
      <h3>Vertex shader (GLSL ES 3.00)</h3>
      <pre class="codigo" id="mp-vs"></pre>
      <p class="nota">Ambas formas comparten topología: el vértice <em>i</em> de A se mueve hacia el vértice <em>i</em> de B. Sin ese requisito no habría correspondencia.</p>
    </aside>
  </div>`);
  raiz.appendChild(ui);
  const $ = (s) => ui.querySelector(s);
  $('#mp-vs').textContent = VS_MORPH.trim();

  const canvas = $('#mp-canvas');
  let gl, prog, u;
  try {
    gl = crearContexto(canvas);
    prog = crearPrograma(gl, VS_MORPH, FS_MORPH);
    u = ubicaciones(gl, prog, ['uT', 'uModel', 'uViewProj', 'uPointSize', 'uColor']);
  } catch (e) { mostrarError(ui, e); return { mostrar() {}, ocultar() {} }; }

  // ---------- estado ----------
  const pares = [paresEsferaCubo(), paresMascara()];
  let par = null;           // par cargado con sus VAOs
  let t = 0, auto = false, tAuto0 = 0, giro = 0, activo = false, pend = false;

  const sl = deslizador($('#mp-ctrl'), {
    etiqueta: 't (0 = A, 1 = B)', min: 0, max: 1, paso: 0.005, valor: 0, decimales: 3,
    alCambiar: (v) => { t = v; pedir(); },
  });

  /** Crea los buffers/VAOs de un par (cada parte tiene su aPosA, aPosB). */
  function cargar(i) {
    const def = pares[i];
    par = {
      def,
      partes: def.partes.map((p) => {
        const bA = crearBuffer(gl, p.A), bB = crearBuffer(gl, p.B);
        const { vao } = crearVAO(gl, prog, [
          { buffer: bA, nombre: 'aPosA', tam: 3 },
          { buffer: bB, nombre: 'aPosB', tam: 3 },
        ], p.indices || null);
        return { vao, draws: p.draws };
      }),
    };
    $('#mp-info').textContent = `${def.nombre} · ${def.vertices} vértices en A y en B`;
    pedir();
  }

  function dibujar() {
    pend = false;
    if (!activo) return;
    const W = canvas.width, H = canvas.height, asp = W / H;
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(prog);

    let model, vp;
    if (par.def.es3D) {
      model = multiplicar4(rotarX4(0.35), rotarY4(giro));
      vp = multiplicar4(perspectiva4(Math.PI / 4, asp, 0.1, 20), mirarA4([0, 0, 3.2], [0, 0, 0], [0, 1, 0]));
    } else {
      model = identidad4();
      vp = ortografica4(-1.1 * asp, 1.1 * asp, -1.1, 1.1, -2, 2);
    }
    gl.uniform1f(u.uT, t);
    gl.uniformMatrix4fv(u.uModel, false, model);
    gl.uniformMatrix4fv(u.uViewProj, false, vp);

    for (const p of par.partes) {
      gl.bindVertexArray(p.vao);
      for (const d of p.draws) {
        gl.uniform4fv(u.uColor, d.color);
        gl.uniform1f(u.uPointSize, d.punto || 1);
        if (d.indexado) gl.drawElements(gl[d.modo], d.cuenta, gl.UNSIGNED_SHORT, 0);
        else gl.drawArrays(gl[d.modo], d.primero, d.cuenta);
      }
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  function pedir() { if (!pend && activo) { pend = true; requestAnimationFrame(cuadro); } }

  /** Bucle: solo se mantiene vivo mientras haya animación (auto o giro 3D). */
  function cuadro(ts) {
    if (auto) {
      // ida y vuelta: 2.5 s por tramo, con easing
      const ciclo = ((ts - tAuto0) / 2500) % 2;
      const u2 = ciclo <= 1 ? ciclo : 2 - ciclo;
      t = EASING[$('#mp-ease').value](u2);
      sl.valor = t;
    }
    if (par.def.es3D && $('#mp-giro').checked) giro += 0.012;
    dibujar();
    if (activo && (auto || (par.def.es3D && $('#mp-giro').checked))) { pend = true; requestAnimationFrame(cuadro); }
  }

  $('#mp-par').addEventListener('change', (e) => { cargar(Number(e.target.value)); });
  $('#mp-giro').addEventListener('change', pedir);
  $('#mp-ease').addEventListener('change', pedir);
  $('#mp-auto').addEventListener('click', () => {
    auto = !auto;
    $('#mp-auto').textContent = auto ? '⏸ Detener animación' : '▶ Animación automática';
    tAuto0 = performance.now();   // el ciclo arranca en t = 0
    pedir();
  });

  cargar(0);
  return {
    mostrar() { activo = true; pedir(); },
    ocultar() { activo = false; },
  };
}
