// =====================================================================
//  lightpool.js  -  Gestor de luces: muchas luces "virtuales", pocas reales
//
//  Three.js recorre TODAS las luces puntuales en el fragment shader de cada
//  material, y si cambia el número de luces recompila todos los shaders.
//  El centro comercial tiene ~70 luces (tiendas, pantallas, fuego, objetos)
//  y aparecen luces nuevas al jugar (humo, cintas…), lo que congelaba el juego.
//
//  Solución: todas las PointLight de la escena pasan a ser virtuales
//  (invisibles para el renderer: solo guardan posición, color e intensidad)
//  y un grupo FIJO de N luces reales copia cada frame las N virtuales que más
//  aportan cerca de la cámara. El número de luces no cambia nunca → los
//  shaders se compilan una sola vez y el coste por píxel es constante.
// =====================================================================
import * as THREE from 'three';

const _p = new THREE.Vector3();

export class LightPool {
  constructor(scene, size = 10) {
    this.scene = scene;
    this.size = size;
    this.real = [];
    for (let i = 0; i < size; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 1, 1.6);
      l.userData.pool = true;
      l.layers.enableAll();
      scene.add(l);
      this.real.push(l);
    }
    this.virtual = new Set();
    this.cands = [];
  }

  // recoge luces nuevas (se llama cada frame: recorrer ~1100 objetos es barato)
  scan() {
    this.scene.traverse(o => {
      if (!o.isPointLight || o.userData.pool || o.userData.keep || o.userData.virtual) return;
      o.userData.virtual = true;
      o.userData.on = o.visible;
      // el renderer siempre la ve invisible; el código del juego sigue
      // pudiendo encenderla/apagarla con .visible (se guarda en userData.on)
      Object.defineProperty(o, 'visible', { get: () => false, set: v => { o.userData.on = v; }, configurable: true });
      this.virtual.add(o);
    });
  }

  effectiveVisible(o) {
    if (!o.userData.on) return false;
    for (let p = o.parent; p; p = p.parent) { if (!p.visible) return false; if (p === this.scene) return true; }
    return false;                      // quitada de la escena
  }

  update(camera) {
    this.scan();
    const cp = camera.getWorldPosition(_p).clone();
    const c = this.cands; c.length = 0;
    for (const v of this.virtual) {
      if (!v.parent) { this.virtual.delete(v); continue; }
      if (v.intensity <= 0.001 || !this.effectiveVisible(v)) continue;
      v.getWorldPosition(_p);
      const d = _p.distanceTo(cp);
      const reach = (v.distance || 20) + 6;
      if (d > reach) continue;
      c.push({ v, score: v.intensity * (1 - d / reach) * (1 - d / reach), pos: _p.clone() });
    }
    c.sort((a, b) => b.score - a.score);
    for (let i = 0; i < this.size; i++) {
      const l = this.real[i], s = c[i];
      if (!s) { l.intensity = 0; continue; }
      l.position.copy(s.pos);
      l.color.copy(s.v.color);
      l.intensity = s.v.intensity;
      l.distance = s.v.distance;
      l.decay = s.v.decay;
    }
  }
}

// las luces que deben seguir siendo reales (fogonazo del arma) se marcan así
export function keepReal(light) { light.userData.keep = true; return light; }
