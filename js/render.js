// =====================================================================
//  render.js  -  Renderer, postproceso propio (GLSL) y "look PS1"
//
//  Modos de imagen (Ajustes → Filtro):
//    0 LIMPIO : imagen nítida, solo gamma, viñeta y un poco de grano
//    1 VHS    : cámara de video barata (aberración cromática leve, ruido de
//               cinta, tracking, entrelazado, brillo de luces)
//  La resolución interna sale de Ajustes → Calidad (100 / 75 / 50 %),
//  así el juego corre en GPU integradas.
//    2 PS1    : 240 líneas sin filtrar, posterización con tramado y
//               vértices "temblorosos" (vertex snapping en el vertex shader)
//
//  Técnicas del sílabo: render a textura (WebGLRenderTarget), shaders
//  GLSL propios (vertex + fragment), viewport, modificación de los
//  shaders internos de Three.js con onBeforeCompile.
// =====================================================================
import * as THREE from 'three';

export const FILTER = { CLEAN: 0, VHS: 1, PS1: 2 };
export const QUALITY = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const SCALE = { 0: 1.0, 1: 0.75, 2: 0.5 };   // resolución interna según la calidad (PS1 siempre 240 líneas)

// ---------------------------------------------------------------------
//  PS1: uniform compartido por TODOS los materiales del juego.
//  uSnap = resolución de la rejilla a la que se redondean los vértices
//  en coordenadas de pantalla (0 = desactivado).
// ---------------------------------------------------------------------
export const ps1Uniform = { value: 0 };

export function applyPS1(material) {
  if (material.userData.ps1) return;
  material.userData.ps1 = true;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    shader.uniforms.uSnap = ps1Uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSnap;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        if (uSnap > 0.0) {
          // Redondeo de la posición proyectada a una rejilla de baja resolución
          vec4 sp = gl_Position;
          sp.xy = floor(sp.xy / sp.w * uSnap * 0.5 + 0.5) / (uSnap * 0.5) * sp.w;
          gl_Position = sp;
        }`);
  };
  material.needsUpdate = true;
}

export function applyPS1ToScene(root) {
  root.traverse(o => {
    if (!o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach(m => { if (!m.isShaderMaterial) applyPS1(m); });
  });
}

// ---------------------------------------------------------------------
//  Shader de postproceso (pantalla completa)
// ---------------------------------------------------------------------
const vert = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const frag = /* glsl */`
  uniform sampler2D tScene;
  uniform vec2  uRes;       // resolución del render target
  uniform float uTime;
  uniform int   uMode;      // 0 limpio, 1 VHS, 2 PS1
  uniform float uFear;      // 0..1 glitch (enemigos cerca, pantallas, sustos)
  uniform float uDamage;    // 0..1 tinte rojo al recibir daño
  uniform float uMark;      // 0..1 medidor de marca (el ente te ve)
  uniform float uSlow;      // 0..1 cámara lenta (desatura y azulea)
  uniform float uBlack;     // 0..1 fundido a negro
  uniform float uFlash;     // 0..1 destello blanco (explosiones)
  varying vec2 vUv;

  float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }

  vec3 sampleRGB(vec2 uv, float ab) {
    return vec3(texture2D(tScene, uv + vec2(ab, 0.0)).r,
                texture2D(tScene, uv).g,
                texture2D(tScene, uv - vec2(ab, 0.0)).b);
  }

  void main() {
    vec2 uv = vUv;
    float t = uTime;
    float glitch = clamp(uFear + uMark * 0.8, 0.0, 1.0);

    // --- Tracking VHS: filas desplazadas y una banda que recorre la imagen
    if (uMode == 1 || glitch > 0.01) {
      float row = floor(uv.y * uRes.y / 2.0);
      float jitter = (rand(vec2(row, floor(t * 24.0))) - 0.5) * (0.0015 + 0.03 * glitch);
      float bandY = fract(t * 0.07);
      float band = smoothstep(0.03, 0.0, abs(uv.y - bandY)) * (uMode == 1 ? 1.0 : 0.0);
      uv.x += jitter + band * 0.006 + step(0.992 - glitch * 0.06, rand(vec2(floor(t * 9.0), row * 0.13))) * 0.04 * glitch;
    }

    float ab = (uMode == 1 ? 0.0010 : 0.0) + 0.006 * glitch;
    vec3 c = sampleRGB(uv, ab);

    if (uMode == 1) {
      // Sangrado de color horizontal (el croma del VHS tiene poca resolución)
      vec3 bleed = texture2D(tScene, uv - vec2(1.5 / uRes.x, 0.0)).rgb;
      float luma = dot(c, vec3(0.299, 0.587, 0.114));
      vec3 chroma = bleed - dot(bleed, vec3(0.299, 0.587, 0.114));
      c = luma + chroma * 0.9;
      // Brillo difuso de las luces (bloom barato con 4 muestras en diagonal)
      vec3 glow = vec3(0.0);
      for (int i = 0; i < 4; i++) {
        float a = float(i) * 1.5708 + 0.785;
        vec3 s = texture2D(tScene, uv + vec2(cos(a), sin(a)) * 0.011).rgb;
        glow += max(s - 0.75, 0.0);
      }
      c += glow * 0.5;
    }

    // Gamma (la escena está en espacio lineal)
    c = pow(max(c, 0.0), vec3(1.0 / 2.2));

    if (uMode == 2) {
      // PS1: posterización a 5 bits por canal con tramado ordenado 4x4
      vec2 p = floor(vUv * uRes);
      int x = int(mod(p.x, 4.0)), y = int(mod(p.y, 4.0));
      float bayer[16];
      bayer[0]=0.0; bayer[1]=8.0; bayer[2]=2.0; bayer[3]=10.0; bayer[4]=12.0; bayer[5]=4.0; bayer[6]=14.0; bayer[7]=6.0;
      bayer[8]=3.0; bayer[9]=11.0; bayer[10]=1.0; bayer[11]=9.0; bayer[12]=15.0; bayer[13]=7.0; bayer[14]=13.0; bayer[15]=5.0;
      float d = 0.0;
      for (int i = 0; i < 16; i++) if (i == y * 4 + x) d = bayer[i];
      c = floor(c * 31.0 + (d / 16.0 - 0.5)) / 31.0;
    }

    if (uMode == 1) {
      // Entrelazado y ruido de cinta
      c *= 0.94 + 0.06 * step(0.5, mod(gl_FragCoord.y, 2.0));
      c += (rand(vUv * uRes + fract(t)) - 0.5) * 0.06;
      // Curva de color de cámara barata: negros levantados, verdes fríos
      c = c * vec3(0.95, 1.0, 0.97) + vec3(0.025, 0.03, 0.04);
    } else {
      c += (rand(vUv * uRes + fract(t)) - 0.5) * 0.02;
    }

    // Estática cuando el ente te mira o hay enemigos cerca
    float st = rand(vUv * uRes * 0.5 + t);
    c = mix(c, vec3(st), glitch * 0.18);

    // Viñeta
    float vig = smoothstep(0.95, 0.35, distance(vUv, vec2(0.5)));
    c *= mix(1.0, vig, uMode == 0 ? 0.55 : 0.85);

    // Cámara lenta: desaturar y enfriar
    float g = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(c, vec3(g * 0.8, g * 0.95, g * 1.15), uSlow * 0.75);

    // Daño (rojo en los bordes) y marca (borde negro que palpita)
    float edge = smoothstep(0.25, 0.75, distance(vUv, vec2(0.5)));
    c = mix(c, vec3(0.55, 0.0, 0.0), uDamage * edge);
    c *= 1.0 - uMark * edge * (0.6 + 0.4 * sin(t * 6.0));

    c = mix(c, vec3(1.0), uFlash);
    c *= 1.0 - uBlack;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  }
`;

export class Renderer {
  constructor(canvas) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(1);
    this.gl.info.autoReset = false;            // contamos las llamadas de dibujo de todo el fotograma (F3)
    this.gl.setSize(innerWidth, innerHeight);
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;   // la gamma la aplica nuestro shader
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;

    this.target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType });
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.target.texture },
        uRes: { value: new THREE.Vector2(2, 2) },
        uTime: { value: 0 }, uMode: { value: 1 },
        uFear: { value: 0 }, uDamage: { value: 0 }, uMark: { value: 0 },
        uSlow: { value: 0 }, uBlack: { value: 0 }, uFlash: { value: 0 },
      },
      vertexShader: vert, fragmentShader: frag, depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.scale = SCALE[QUALITY.MEDIUM];
    this.setMode(FILTER.CLEAN);
    addEventListener('resize', () => this.resize());
  }

  get u() { return this.mat.uniforms; }

  setMode(mode) {
    this.mode = mode;
    this.u.uMode.value = mode;
    ps1Uniform.value = mode === FILTER.PS1 ? 180 : 0;
    const nearest = mode === FILTER.PS1;   // PS1: píxeles grandes y nítidos
    this.target.texture.minFilter = this.target.texture.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter;
    this.target.texture.needsUpdate = true;
    this.resize();
  }

  setQuality(q) { this.scale = SCALE[q] ?? SCALE[QUALITY.MEDIUM]; this.resize(); }

  resize() {
    this.gl.setSize(innerWidth, innerHeight);
    const aspect = innerWidth / innerHeight;
    const h = this.mode === FILTER.PS1 ? Math.min(240, innerHeight) : Math.max(240, Math.round(innerHeight * this.scale));
    const w = Math.round(h * aspect);
    this.target.setSize(w, h);
    this.u.uRes.value.set(w, h);
    if (this.camera) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
  }

  // Pasada 1: mundo (capa 0). Pasada 2: armas/manos (capa 1) sin profundidad
  // del mundo, para que nunca atraviesen paredes. Pasada 3: postproceso.
  render(scene, camera, time, extra) {
    this.camera = camera;
    const r = this.gl;
    this.u.uTime.value = time;
    r.info.reset();
    if (extra) extra(r);                 // render a textura previo (monitores, espejo, TV)
    r.autoClear = false;
    r.setRenderTarget(this.target);
    r.clear();
    camera.layers.set(0);
    r.render(scene, camera);
    r.clearDepth();
    // un fondo de color hace que Three.js limpie el color en cada render():
    // se quita durante la pasada de las armas para no borrar el mundo
    const bg = scene.background; scene.background = null;
    camera.layers.set(1);
    r.render(scene, camera);
    scene.background = bg;
    camera.layers.set(0);
    r.setRenderTarget(null);
    r.clear();
    r.render(this.quadScene, this.quadCam);
  }
}
