// ============================================================
// pipeline.js — Demo de PIPELINE / TRANSFORMACIONES (semanas 3–5)
//   Modo 3D: cubo con  clip = P · V · M · v   (matrices escritas a mano en mat.js)
//   Modo 2D: triángulo con una matriz 3×3 homogénea  M = T · R · S
//   Recuadro: conversión NDC -> coordenadas de viewport (gl.viewport).
// ============================================================
import { crearContexto, crearPrograma, ubicaciones, crearBuffer, crearVAO, mostrarError } from './gl-util.js';
import { el, deslizador } from './ui.js';
import {
  identidad4, multiplicar4, trasladar4, escalar4, rotarX4, rotarY4, rotarZ4,
  perspectiva4, ortografica4, mirarA4, mulVec4,
  identidad3, multiplicar3, trasladar3, escalar3, rotar3, mulVec3, fmt,
} from './mat.js';

// ---------- Shaders ----------
const VS_3D = `#version 300 es
in vec3 aPos;
in vec3 aColor;
uniform mat4 uModel;   // objeto -> mundo
uniform mat4 uView;    // mundo -> cámara
uniform mat4 uProj;    // cámara -> clip
uniform float uPointSize;
out vec3 vColor;
void main() {
  vColor = aColor;
  gl_Position = uProj * uView * uModel * vec4(aPos, 1.0);
  gl_PointSize = uPointSize;
}`;
const FS_3D = `#version 300 es
precision highp float;
in vec3 vColor;
out vec4 outColor;
void main() { outColor = vec4(vColor, 1.0); }`;

const VS_2D = `#version 300 es
in vec2 aPos;
uniform mat3 uM;        // matriz 3x3 homogénea (T·R·S)
uniform float uAspect;  // corrige el ancho del canvas (640x480)
uniform float uPointSize;
void main() {
  vec3 p = uM * vec3(aPos, 1.0);
  gl_Position = vec4(p.x / uAspect, p.y, 0.0, 1.0);
  gl_PointSize = uPointSize;
}`;
const FS_2D = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main() { outColor = uColor; }`;

// ---------- Geometría del cubo ----------
const ESQ = [[-.5,-.5,-.5],[.5,-.5,-.5],[.5,.5,-.5],[-.5,.5,-.5],[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]];
const CARAS = [[4,5,6,7],[1,0,3,2],[5,1,2,6],[0,4,7,3],[7,6,2,3],[0,1,5,4]];
const COL_CARA = [[.88,.11,.14],[.45,.05,.08],[.9,.85,.75],[.55,.52,.46],[.7,.2,.2],[.3,.3,.34]];
const ARISTAS = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
const TRI2D = [[0, 0.5], [-0.43, -0.25], [0.43, -0.25]];

export function crear(raiz) {
  raiz.innerHTML = '';
  const ui = el(`
  <div class="demo">
    <div class="col-lienzo">
      <div class="barra-modo">
        <label><input type="radio" name="pl-modo" value="3d" checked> Cubo 3D (mat4)</label>
        <label><input type="radio" name="pl-modo" value="2d"> Triángulo 2D (mat3)</label>
        <span class="sep"></span>
        <label><input type="checkbox" id="pl-vp"> viewport reducido</label>
        <label><input type="checkbox" id="pl-giro"> girar solo</label>
      </div>
      <canvas id="pl-canvas" width="640" height="480"></canvas>
      <div class="mats" id="pl-mats"></div>
    </div>
    <aside class="col-panel">
      <div id="pl-c3d"><h3>Modelo (M = T·Rz·Ry·Rx·S)</h3><div id="pl-s-modelo"></div>
        <h3>Vista y proyección</h3><div id="pl-s-vista"></div></div>
      <div id="pl-c2d" hidden><h3>Triángulo 2D (M = T·R·S)</h3><div id="pl-s-2d"></div></div>
      <h3>NDC → viewport</h3>
      <label class="ds"><span class="et">Vértice</span><select id="pl-vert"></select></label>
      <pre class="codigo" id="pl-ndc"></pre>
    </aside>
  </div>`);
  raiz.appendChild(ui);
  const $ = (s) => ui.querySelector(s);
  const canvas = $('#pl-canvas');

  let gl, p3, p2, u3, u2;
  try {
    gl = crearContexto(canvas);
    p3 = crearPrograma(gl, VS_3D, FS_3D);
    p2 = crearPrograma(gl, VS_2D, FS_2D);
    u3 = ubicaciones(gl, p3, ['uModel', 'uView', 'uProj', 'uPointSize']);
    u2 = ubicaciones(gl, p2, ['uM', 'uAspect', 'uPointSize', 'uColor']);
  } catch (e) { mostrarError(ui, e); return { mostrar() {}, ocultar() {} }; }

  // ---------- buffers 3D: [pos(3) color(3)] intercalado ----------
  // 1) caras (24 vértices + 36 índices)
  const dCaras = [], idx = [];
  CARAS.forEach((q, f) => {
    const base = dCaras.length / 6;
    q.forEach((vi) => dCaras.push(...ESQ[vi], ...COL_CARA[f]));
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  const bCaras = crearBuffer(gl, new Float32Array(dCaras));
  const attr = (b) => [
    { buffer: b, nombre: 'aPos', tam: 3, stride: 24, offset: 0 },
    { buffer: b, nombre: 'aColor', tam: 3, stride: 24, offset: 12 },
  ];
  const vaoCaras = crearVAO(gl, p3, attr(bCaras), new Uint16Array(idx)).vao;
  // 2) aristas
  const dAr = [];
  ARISTAS.forEach(([a, b]) => { dAr.push(...ESQ[a], .93, .89, .8, ...ESQ[b], .93, .89, .8); });
  const vaoAristas = crearVAO(gl, p3, attr(crearBuffer(gl, new Float32Array(dAr)))).vao;
  // 3) ejes del mundo
  const vaoEjes = crearVAO(gl, p3, attr(crearBuffer(gl, new Float32Array([
    0,0,0, 1,.2,.2,  1.8,0,0, 1,.2,.2,
    0,0,0, .2,1,.2,  0,1.8,0, .2,1,.2,
    0,0,0, .3,.5,1,  0,0,1.8, .3,.5,1,
  ])))).vao;
  // 4) vértice seleccionado (un punto, se actualiza con bufferSubData)
  const bSel = crearBuffer(gl, new Float32Array(6), gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
  const vaoSel = crearVAO(gl, p3, attr(bSel)).vao;

  // ---------- buffers 2D ----------
  const flat = (a) => new Float32Array(a.flat());
  const vao2Tri = crearVAO(gl, p2, [{ buffer: crearBuffer(gl, flat(TRI2D)), nombre: 'aPos', tam: 2 }]).vao;
  const rej = [];
  for (let i = -4; i <= 4; i++) { rej.push(i * .5, -2, i * .5, 2, -2, i * .5, 2, i * .5); }
  const vao2Rej = crearVAO(gl, p2, [{ buffer: crearBuffer(gl, new Float32Array(rej)), nombre: 'aPos', tam: 2 }]).vao;
  const NREJ = rej.length / 2;
  const vao2Ejes = crearVAO(gl, p2, [{ buffer: crearBuffer(gl, new Float32Array([-2,0, 2,0, 0,-2, 0,2])), nombre: 'aPos', tam: 2 }]).vao;

  // ---------- estado ----------
  const E = { modo: '3d', activo: false, pend: false, ang: 0 };
  const P = {
    tx: 0, ty: 0, tz: 0, rx: 25, ry: 35, rz: 0, sx: 1, sy: 1, sz: 1,
    fov: 50, persp: true, dist: 5, alt: 1.5,
    t2x: 0.3, t2y: 0, r2: 20, s2x: 1, s2y: 1,
  };
  const pedir = () => { if (E.activo && !E.pend) { E.pend = true; requestAnimationFrame(dibujar); } };
  const mk = (padre, et, min, max, paso, clave, dec = 2, unidad = '') =>
    deslizador($(padre), { etiqueta: et, min, max, paso, valor: P[clave], decimales: dec, unidad, alCambiar: (v) => { P[clave] = v; pedir(); } });

  // Controles 3D
  const D = {};
  const c3 = $('#pl-s-modelo');
  mk('#pl-s-modelo', 'Traslación X', -3, 3, 0.05, 'tx'); mk('#pl-s-modelo', 'Traslación Y', -3, 3, 0.05, 'ty'); mk('#pl-s-modelo', 'Traslación Z', -4, 3, 0.05, 'tz');
  D.rx = mk('#pl-s-modelo', 'Rotación X', -180, 180, 1, 'rx', 0, '°'); D.ry = mk('#pl-s-modelo', 'Rotación Y', -180, 180, 1, 'ry', 0, '°'); mk('#pl-s-modelo', 'Rotación Z', -180, 180, 1, 'rz', 0, '°');
  mk('#pl-s-modelo', 'Escala X', 0.2, 3, 0.05, 'sx'); mk('#pl-s-modelo', 'Escala Y', 0.2, 3, 0.05, 'sy'); mk('#pl-s-modelo', 'Escala Z', 0.2, 3, 0.05, 'sz');
  const cv = $('#pl-s-vista');
  mk('#pl-s-vista', 'FOV', 20, 120, 1, 'fov', 0, '°');
  mk('#pl-s-vista', 'Cámara: distancia', 2.5, 12, 0.1, 'dist', 1);
  mk('#pl-s-vista', 'Cámara: altura', -4, 4, 0.1, 'alt', 1);
  const fPr = el(`<label class="ds"><span class="et">Proyección</span><select id="pl-proj"><option value="p">Perspectiva</option><option value="o">Ortográfica</option></select></label>`);
  cv.appendChild(fPr);
  fPr.querySelector('select').addEventListener('change', (e) => { P.persp = e.target.value === 'p'; pedir(); });
  // Controles 2D
  mk('#pl-s-2d', 'Traslación X', -1.2, 1.2, 0.02, 't2x'); mk('#pl-s-2d', 'Traslación Y', -1, 1, 0.02, 't2y');
  mk('#pl-s-2d', 'Rotación', -180, 180, 1, 'r2', 0, '°');
  mk('#pl-s-2d', 'Escala X', 0.2, 2.5, 0.05, 's2x'); mk('#pl-s-2d', 'Escala Y', 0.2, 2.5, 0.05, 's2y');

  const selV = $('#pl-vert');
  function llenarVertices() {
    selV.innerHTML = '';
    const n = E.modo === '3d' ? 8 : 3;
    for (let i = 0; i < n; i++) selV.add(new Option('v' + i, i));
  }
  llenarVertices();
  selV.addEventListener('change', pedir);

  // ---------- cálculo de matrices ----------
  const rad = (g) => (g * Math.PI) / 180;
  function matrices3D(asp) {
    // Modelo: primero escala, luego rotaciones, al final traslación
    let M = multiplicar4(rotarZ4(rad(P.rz)), multiplicar4(rotarY4(rad(P.ry)), multiplicar4(rotarX4(rad(P.rx)), escalar4(P.sx, P.sy, P.sz))));
    M = multiplicar4(trasladar4(P.tx, P.ty, P.tz), M);
    const V = mirarA4([0, P.alt, P.dist], [0, 0, 0], [0, 1, 0]);
    let Pr;
    if (P.persp) Pr = perspectiva4(rad(P.fov), asp, 0.1, 50);
    else {
      // misma altura visible a la distancia del origen que la perspectiva, para comparar
      const h = P.dist * Math.tan(rad(P.fov) / 2);
      Pr = ortografica4(-h * asp, h * asp, -h, h, 0.1, 50);
    }
    return { M, V, P: Pr };
  }
  function matriz2D() {
    // M = T · R · S  (se aplica primero la escala)
    return multiplicar3(trasladar3(P.t2x, P.t2y), multiplicar3(rotar3(rad(P.r2)), escalar3(P.s2x, P.s2y)));
  }

  // ---------- HTML de matrices ----------
  function tablaMat(nombre, m, n) {
    let h = `<div class="mat"><div class="mat-n">${nombre}</div><table>`;
    for (let r = 0; r < n; r++) {
      h += '<tr>';
      for (let c = 0; c < n; c++) h += `<td>${fmt(m[c * n + r])}</td>`;  // m es column-major
      h += '</tr>';
    }
    return h + '</table></div>';
  }

  // ---------- dibujo ----------
  function dibujar() {
    E.pend = false;
    if (!E.activo) return;
    if ($('#pl-giro').checked) {
      if (E.modo === '3d') { P.ry = ((P.ry + 0.8 + 180) % 360) - 180; D.ry.valor = P.ry; }
      else { P.r2 = ((P.r2 + 0.8 + 180) % 360) - 180; }
    }
    const W = canvas.width, H = canvas.height;
    const vpR = $('#pl-vp').checked;
    const vp = vpR ? { x: 80, y: 60, w: W - 160, h: H - 120 } : { x: 0, y: 0, w: W, h: H };

    // fondo: toda la pantalla negra y el área del viewport un poco más clara
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (vpR) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(vp.x, vp.y, vp.w, vp.h);
      gl.clearColor(0.07, 0.07, 0.07, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }
    gl.viewport(vp.x, vp.y, vp.w, vp.h);          // <- transformación de viewport
    const asp = vp.w / vp.h;
    const sel = Number(selV.value) || 0;
    let ndc, clip = null, local;

    if (E.modo === '3d') {
      const { M, V, P: Pr } = matrices3D(asp);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(p3);
      gl.uniformMatrix4fv(u3.uView, false, V);
      gl.uniformMatrix4fv(u3.uProj, false, Pr);
      gl.uniform1f(u3.uPointSize, 1);
      // ejes del mundo
      gl.uniformMatrix4fv(u3.uModel, false, identidad4());
      gl.bindVertexArray(vaoEjes); gl.drawArrays(gl.LINES, 0, 6);
      // caras (con polygon offset para que las aristas no parpadeen)
      gl.uniformMatrix4fv(u3.uModel, false, M);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
      gl.bindVertexArray(vaoCaras); gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.bindVertexArray(vaoAristas); gl.drawArrays(gl.LINES, 0, 24);
      // vértice seleccionado, siempre visible
      local = ESQ[sel];
      gl.bindBuffer(gl.ARRAY_BUFFER, bSel);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array([...local, 1, 0.9, 0.1]));
      gl.disable(gl.DEPTH_TEST);
      gl.uniform1f(u3.uPointSize, 11);
      gl.bindVertexArray(vaoSel); gl.drawArrays(gl.POINTS, 0, 1);
      gl.bindVertexArray(null);

      clip = mulVec4(multiplicar4(Pr, multiplicar4(V, M)), [local[0], local[1], local[2], 1]);
      ndc = [clip[0] / clip[3], clip[1] / clip[3], clip[2] / clip[3]];
      $('#pl-mats').innerHTML = tablaMat('Modelo M', M, 4) + tablaMat('Vista V', V, 4) + tablaMat('Proyección P', Pr, 4);
    } else {
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(p2);
      gl.uniform1f(u2.uAspect, asp);
      gl.uniform1f(u2.uPointSize, 1);
      const I = identidad3();
      gl.uniformMatrix3fv(u2.uM, false, I);
      gl.uniform4f(u2.uColor, .2, .2, .2, 1);
      gl.bindVertexArray(vao2Rej); gl.drawArrays(gl.LINES, 0, NREJ);
      gl.uniform4f(u2.uColor, .55, .55, .55, 1);
      gl.bindVertexArray(vao2Ejes); gl.drawArrays(gl.LINES, 0, 4);
      // triángulo original (fantasma)
      gl.uniform4f(u2.uColor, .93, .89, .8, .35);
      gl.bindVertexArray(vao2Tri); gl.drawArrays(gl.LINE_LOOP, 0, 3);
      // triángulo transformado
      const M2 = matriz2D();
      gl.uniformMatrix3fv(u2.uM, false, M2);
      gl.uniform4f(u2.uColor, .88, .11, .14, .55); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.uniform4f(u2.uColor, .93, .89, .8, 1); gl.drawArrays(gl.LINE_LOOP, 0, 3);
      gl.uniform1f(u2.uPointSize, 11); gl.uniform4f(u2.uColor, 1, .9, .1, 1);
      gl.drawArrays(gl.POINTS, Math.min(sel, 2), 1);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      local = [...TRI2D[Math.min(sel, 2)], 0];
      const r = mulVec3(M2, [local[0], local[1], 1]);
      ndc = [r[0] / asp, r[1], 0];
      $('#pl-mats').innerHTML = tablaMat('Matriz 2D  M = T·R·S', M2, 3);
    }
    gl.disable(gl.SCISSOR_TEST);

    // ---------- NDC -> viewport ----------
    const xv = ((ndc[0] + 1) / 2) * vp.w + vp.x;
    const yGL = ((ndc[1] + 1) / 2) * vp.h + vp.y;       // origen abajo-izquierda (GL)
    const yPant = H - yGL;                              // origen arriba-izquierda (pantalla/CSS)
    const zw = (ndc[2] + 1) / 2;                        // profundidad en [0,1]
    const fuera = Math.abs(ndc[0]) > 1 || Math.abs(ndc[1]) > 1 || Math.abs(ndc[2]) > 1 || (clip && clip[3] <= 0);
    const f3 = (a) => `(${a.map((n) => fmt(n)).join(', ')})`;
    $('#pl-ndc').textContent =
      `v${sel} local   = ${f3(local)}\n` +
      (clip ? `clip       = P·V·M·v = ${f3(clip)}   (x,y,z,w)\n` : `salida M·v  = (${fmt(ndc[0] * asp)}, ${fmt(ndc[1])})\n`) +
      `NDC        = clip.xyz / clip.w\n           = ${f3(ndc)}\n\n` +
      `gl.viewport(${vp.x}, ${vp.y}, ${vp.w}, ${vp.h})\n` +
      `x_vp = (ndc.x + 1)/2 · ${vp.w} + ${vp.x} = ${fmt(xv)}\n` +
      `y_vp = (ndc.y + 1)/2 · ${vp.h} + ${vp.y} = ${fmt(yGL)}  (abajo)\n` +
      `y pantalla = ${H} - y_vp = ${fmt(yPant)}  (arriba)\n` +
      `z_win = (ndc.z + 1)/2 = ${fmt(zw)}\n` +
      (fuera ? '\n>> FUERA del volumen de recorte (clipping)' : '\n>> dentro del volumen de recorte');

    if ($('#pl-giro').checked) pedir();
  }

  // ---------- eventos ----------
  ui.querySelectorAll('input[name=pl-modo]').forEach((r) => r.addEventListener('change', () => {
    E.modo = r.value;
    $('#pl-c3d').hidden = E.modo !== '3d';
    $('#pl-c2d').hidden = E.modo !== '2d';
    llenarVertices();
    pedir();
  }));
  $('#pl-vp').addEventListener('change', pedir);
  $('#pl-giro').addEventListener('change', pedir);

  return {
    mostrar() { E.activo = true; pedir(); },
    ocultar() { E.activo = false; },
  };
}
