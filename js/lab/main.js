// ============================================================
// main.js — arranque del LABORATORIO: pestañas y carga perezosa de cada demo
// Cada demo exporta crear(contenedor) -> { mostrar(), ocultar() }
// ============================================================
import { crear as crearRaster } from './raster.js';
import { crear as crearMorph } from './morph.js';
import { crear as crearPipeline } from './pipeline.js';
import { mostrarError } from './gl-util.js';

const DEMOS = {
  raster:   { crear: crearRaster },
  morph:    { crear: crearMorph },
  pipeline: { crear: crearPipeline },
};

let actual = null;

function abrir(id) {
  if (!DEMOS[id]) id = 'raster';
  // Oculta la demo anterior (detiene su bucle de dibujo)
  if (actual && DEMOS[actual].inst) DEMOS[actual].inst.ocultar();
  document.querySelectorAll('.pestana').forEach((b) => b.classList.toggle('activa', b.dataset.demo === id));
  document.querySelectorAll('.vista').forEach((v) => { v.hidden = v.id !== 'vista-' + id; });
  const d = DEMOS[id];
  const cont = document.getElementById('vista-' + id);
  if (!d.inst) {
    try { d.inst = d.crear(cont); } // se crea solo la primera vez
    catch (e) { mostrarError(cont, e); d.inst = { mostrar() {}, ocultar() {} }; }
  }
  d.inst.mostrar();
  actual = id;
  history.replaceState(null, '', '#' + id);
}

document.querySelectorAll('.pestana').forEach((b) => b.addEventListener('click', () => abrir(b.dataset.demo)));
window.addEventListener('keydown', (e) => {
  const ids = Object.keys(DEMOS);
  if (e.key >= '1' && e.key <= String(ids.length) && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) abrir(ids[Number(e.key) - 1]);
});
abrir(location.hash.slice(1) || 'raster');
