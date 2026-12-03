// =====================================================================
//  assets.js  -  Carga de texturas PBR, modelos glTF/GLB y texturas
//  generadas en canvas (carteles japoneses, pósters, pantallas).
//
//  Sílabo: texturizado (sem. 7) y carga de modelos glTF (sem. 8).
// =====================================================================
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const texLoader = new THREE.TextureLoader();
const gltfLoader = new GLTFLoader();
export const models = {};
export const tex = {};

// Juegos de texturas PBR (ambientCG, CC0): color + normal + rugosidad
const PBR_SETS = ['floor', 'walltile', 'ceiling', 'concrete', 'shutter', 'metal'];

const MODEL_LIST = {
  pistol: 'assets/models/service_pistol/service_pistol_1k.gltf',
  camcorder: 'assets/models/vintage_video_camera/vintage_video_camera_1k.gltf',
  tv: 'assets/models/television_02/television_02_1k.gltf',
  shelves: 'assets/models/steel_frame_shelves_01/steel_frame_shelves_01_1k.gltf',
  shutterDoor: 'assets/models/rollershutter_door/rollershutter_door_1k.gltf',
  fluo: 'assets/models/mounted_fluorescent_lights/mounted_fluorescent_lights_1k.gltf',
  secCam: 'assets/models/security_camera_01/security_camera_01_1k.gltf',
  medkit: 'assets/models/medical_box/medical_box_1k.gltf',
  ammoBox: 'assets/models/ammo_box/ammo_box_1k.gltf',
  trashCan: 'assets/models/metal_trash_can/metal_trash_can_1k.gltf',
  box: 'assets/models/cardboard_box_01/cardboard_box_01_1k.gltf',
  crate: 'assets/models/plastic_crate_01/plastic_crate_01_1k.gltf',
  trashbag: 'assets/models/trashbag/trashbag_1k.gltf',
  catStatue: 'assets/models/concrete_cat_statue/concrete_cat_statue_1k.gltf',
  wheelchair: 'assets/models/wheelchair_01/wheelchair_01_1k.gltf',
  roots: 'assets/models/root_cluster_01/root_cluster_01_1k.gltf',
  payphone: 'assets/models/korean_public_payphone_01/korean_public_payphone_01_1k.gltf',
  clock: 'assets/models/wall_clock/wall_clock_1k.gltf',
  shotgun: 'assets/models/shotgun.glb',
};

function loadTex(url, srgb) {
  return new Promise(res => texLoader.load(url, t => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    res(t);
  }, undefined, () => res(null)));
}

export async function loadAll(onProgress) {
  const jobs = [];
  let done = 0;
  const total = PBR_SETS.length * 3 + Object.keys(MODEL_LIST).length;
  const tick = () => onProgress && onProgress(++done / total);
  for (const s of PBR_SETS) {
    tex[s] = {};
    for (const [k, srgb] of [['col', true], ['nrm', false], ['rgh', false]]) {
      jobs.push(loadTex(`assets/tex/${s}_${k}.jpg`, srgb).then(t => { tex[s][k] = t; tick(); }));
    }
  }
  for (const [name, url] of Object.entries(MODEL_LIST)) {
    jobs.push(new Promise(res => gltfLoader.load(url, g => {
      g.scene.traverse(o => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = true;
        // Vidrio con "transmission" (el reloj de pared): obliga a Three.js a dibujar la escena entera otra vez
        // en una textura cada fotograma (~30 ms en GPU integrada). Se sustituye por vidrio semitransparente simple.
        const m = o.material;
        if (m && m.isMeshPhysicalMaterial && (m.transmission > 0 || m.thickness > 0)) {
          o.material = new THREE.MeshStandardMaterial({ color: m.color, roughness: Math.min(m.roughness, 0.2), metalness: 0, transparent: true, opacity: 0.25, depthWrite: false });
          m.dispose();
        }
      });
      models[name] = g.scene; tick(); res();
    }, undefined, err => { console.warn('No se pudo cargar', url, err); tick(); res(); })));
  }
  await Promise.all(jobs);
}

// Material PBR con repetición de textura (u, v metros por baldosa)
const matCache = {};
export function pbr(set, repeatU = 1, repeatV = 1, extra = {}) {
  const key = `${set}|${repeatU}|${repeatV}|${JSON.stringify(extra)}`;
  if (matCache[key]) return matCache[key];
  const t = tex[set] || {};
  const clone = x => { if (!x) return null; const c = x.clone(); c.repeat.set(repeatU, repeatV); c.needsUpdate = true; return c; };
  const m = new THREE.MeshStandardMaterial({
    map: clone(t.col), normalMap: clone(t.nrm), roughnessMap: clone(t.rgh),
    roughness: 1, metalness: 0, ...extra,
  });
  matCache[key] = m;
  return m;
}

// Copia de un modelo cargado, escalado para que su lado más alto mida `height`
export function instance(name, { height = null, width = null } = {}) {
  const src = models[name];
  if (!src) {
    const ph = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0x555555 }));
    return ph;
  }
  const o = src.clone(true);
  if (height || width) {
    const box = new THREE.Box3().setFromObject(o);
    const size = box.getSize(new THREE.Vector3());
    const s = height ? height / size.y : width / Math.max(size.x, size.z);
    o.scale.multiplyScalar(s);
  }
  return o;
}

// ---------------------------------------------------------------------
//  Texturas de canvas (texto japonés, neones, pósters)
// ---------------------------------------------------------------------
export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function signTex(jp, sub, { bg = '#f2efe6', fg = '#c0161e', w = 512, h = 128, glow = false } = {}) {
  return canvasTex(w, h, (g, W, H) => {
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.fillStyle = fg;
    if (glow) { g.shadowColor = fg; g.shadowBlur = 18; }
    g.font = `bold ${Math.round(H * 0.5)}px "Noto Sans JP", "Yu Gothic", "Meiryo", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(jp, W / 2, H * (sub ? 0.42 : 0.52));
    if (sub) {
      g.shadowBlur = 0;
      g.font = `${Math.round(H * 0.17)}px "Courier New", monospace`;
      g.fillText(sub, W / 2, H * 0.82);
    }
  });
}

// Texto rojo de pintalabios (pistas verdaderas de Mio)
export function lipstickTex(text, w = 512, h = 256) {
  return canvasTex(w, h, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    g.strokeStyle = '#b5121b'; g.fillStyle = '#b5121b';
    g.lineWidth = 9; g.lineCap = 'round'; g.lineJoin = 'round';
    g.font = `bold ${Math.round(H * 0.32)}px "Segoe Print", "Comic Sans MS", cursive`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const lines = text.split('\n');
    lines.forEach((l, i) => {
      const y = H / 2 + (i - (lines.length - 1) / 2) * H * 0.36;
      g.save(); g.translate(W / 2, y); g.rotate((Math.random() - 0.5) * 0.08);
      g.fillText(l, 0, 0); g.restore();
    });
  });
}

// Póster publicitario con una "cara" simple (se usa en la anomalía de textura)
export function posterTex(title, color, variant = 0) {
  return canvasTex(256, 384, (g, W, H) => {
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, color); grd.addColorStop(1, '#111');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    // silueta de modelo
    g.fillStyle = variant ? '#0a0a0a' : '#f1d9c4';
    g.beginPath(); g.ellipse(W / 2, H * 0.36, 52, 66, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = variant ? '#000' : '#222';
    g.beginPath(); g.ellipse(W / 2, H * 0.28, 60, 50, 0, Math.PI, Math.PI * 2); g.fill();
    if (variant) { // ojos blancos y boca abierta: la versión "anómala"
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(W / 2 - 20, H * 0.36, 7, 0, 7); g.arc(W / 2 + 20, H * 0.36, 7, 0, 7); g.fill();
      g.fillStyle = '#5a0000'; g.beginPath(); g.ellipse(W / 2, H * 0.45, 12, 22, 0, 0, 7); g.fill();
    } else {
      g.fillStyle = '#222'; g.fillRect(W / 2 - 26, H * 0.35, 14, 4); g.fillRect(W / 2 + 12, H * 0.35, 14, 4);
      g.fillStyle = '#b33'; g.fillRect(W / 2 - 10, H * 0.45, 20, 4);
    }
    g.fillStyle = '#fff';
    g.font = 'bold 34px "Yu Gothic", "Meiryo", sans-serif'; g.textAlign = 'center';
    g.fillText(title, W / 2, H * 0.78);
    g.font = '16px monospace'; g.fillText('NEW SEASON  2026', W / 2, H * 0.88);
  });
}
