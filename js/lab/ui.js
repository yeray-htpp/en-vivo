// ============================================================
// ui.js — ayudas pequeñas para construir el DOM de cada demo
// ============================================================

/** Crea un elemento a partir de un string HTML. */
export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/**
 * Crea un deslizador con etiqueta y valor numérico visible.
 * Devuelve { input, get valor, set valor }.
 */
export function deslizador(padre, { etiqueta, min, max, paso = 0.01, valor, decimales = 2, unidad = '', alCambiar }) {
  const f = el(`<label class="ds"><span class="et"></span><input type="range"><output></output></label>`);
  f.querySelector('.et').textContent = etiqueta;
  const inp = f.querySelector('input');
  const out = f.querySelector('output');
  inp.min = min; inp.max = max; inp.step = paso; inp.value = valor;
  const pintar = () => { out.textContent = Number(inp.value).toFixed(decimales) + unidad; };
  inp.addEventListener('input', () => { pintar(); if (alCambiar) alCambiar(Number(inp.value)); });
  pintar();
  padre.appendChild(f);
  return {
    input: inp,
    get valor() { return Number(inp.value); },
    set valor(v) { inp.value = v; pintar(); },
  };
}
