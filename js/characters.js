// =====================================================================
//  characters.js  -  Personajes construidos por código
//
//  Cada personaje es un ESQUELETO de huesos (THREE.Bone):
//      root → hips → spine → chest → neck → head
//                         chest → shoulderL → elbowL → handL   (y R)
//             hips → legL → kneeL → footL                     (y R)
//  El cuerpo es UNA sola malla con piel (SkinnedMesh): cada pieza (torso,
//  muslos, brazos, pelo, ropa) se modela con LatheGeometry o primitivas, se
//  pinta con colores por vértice y se une al resto. Cerca de cada
//  articulación los vértices se reparten entre dos huesos (pesos de piel),
//  así codos y rodillas se doblan sin cortes. Resultado: 2-3 llamadas de
//  dibujo por personaje en lugar de ~20.
//  La cabeza es una malla aparte con la cara pintada en una textura
//  (CanvasTexture); la transmisión de TV le aplica el morphing a Mio.
//  Animación procedural: cada frame se calcula una pose objetivo
//  (rotaciones por hueso) y se interpola suavemente hacia ella.
//  Sílabo: transformaciones jerárquicas (sem. 3-4), texturas (sem. 7),
//  animación y morphing (sem. 15).
// =====================================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const S = Math.sin;
const clamp01 = v => Math.max(0, Math.min(1, v));

// ---------------------------------------------------------------------
//  Cara de "marcado": shader con la quemadura negra y estática en los ojos
// ---------------------------------------------------------------------
export const markUniforms = { uTime: { value: 0 } };
const markFaceMat = new THREE.ShaderMaterial({
  uniforms: markUniforms,
  transparent: true,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform float uTime; varying vec2 vUv;
    float r(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 p = vUv - 0.5;
      // mancha negra irregular en forma de sello quemado
      float ang = atan(p.y, p.x);
      float rad = 0.36 + 0.06 * sin(ang * 5.0 + 1.3) + 0.04 * sin(ang * 11.0);
      float burn = smoothstep(rad, rad - 0.05, length(p * vec2(1.0, 0.85)));
      // ojos: dos franjas de estática
      float eyes = step(abs(p.y - 0.06), 0.035) * step(0.06, abs(p.x)) * step(abs(p.x), 0.2);
      float st = r(floor(vUv * 40.0) + floor(uTime * 20.0));
      vec3 col = mix(vec3(0.02), vec3(st), eyes);
      float a = max(burn, eyes);
      if (a < 0.02) discard;
      gl_FragColor = vec4(col, a);
    }`,
});

// plano levemente curvado para que la quemadura se pegue a la cara
function facePlane() {
  const g = new THREE.PlaneGeometry(0.2, 0.2, 6, 6);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, -(x * x) * 2.2 - (y * y) * 1.2); }
  g.computeVertexNormals();
  return g;
}

export function addMark(rig) {
  if (rig.markFace) return;
  const m = new THREE.Mesh(facePlane(), markFaceMat);
  m.position.set(0, 0.11, 0.106);
  rig.joints.head.add(m); rig.markFace = m;
}

// ---------------------------------------------------------------------
//  Materiales compartidos (todos los personajes usan los mismos: así
//  el renderer no cambia de programa ni de estado entre uno y otro)
// ---------------------------------------------------------------------
const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
const mannequinMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0 });
const hairMats = new Map();
const hairMat = hex => { if (!hairMats.has(hex)) hairMats.set(hex, new THREE.MeshStandardMaterial({ color: hex, roughness: 0.55 })); return hairMats.get(hex); };

// Cara pintada (estilo terror japonés indie: rasgos simples, mirada vacía).
// La textura es equirectangular sobre la esfera: el frente (+Z) cae en u = 0.25.
const faceCache = new Map();
function faceTexture(skinHex, female, blank) {
  const key = `${skinHex}|${female}|${blank}`;
  if (faceCache.has(key)) return faceCache.get(key);
  const W = 256, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const skin = new THREE.Color(skinHex);
  x.fillStyle = `#${skin.getHexString()}`; x.fillRect(0, 0, W, H);
  if (!blank) {
    const cx = 64, ey = 60;
    // sombra suave de cuencas y nariz
    const g = x.createRadialGradient(cx, ey + 2, 2, cx, ey + 2, 26);
    g.addColorStop(0, 'rgba(60,30,20,0.18)'); g.addColorStop(1, 'rgba(60,30,20,0)');
    x.fillStyle = g; x.fillRect(cx - 30, ey - 26, 60, 52);
    for (const s of [-1, 1]) {
      const ex = cx + s * 12.5;
      // ceja
      x.strokeStyle = 'rgba(30,20,18,0.85)'; x.lineWidth = female ? 1.6 : 2.4;
      x.beginPath(); x.moveTo(ex - 5 * s, ey - 9 + (female ? 0 : 1)); x.quadraticCurveTo(ex, ey - 12, ex + 5 * s, ey - 9); x.stroke();
      // ojo almendrado: blanco apagado, iris grande oscuro y párpado superior marcado
      x.fillStyle = '#d9d2c8';
      x.beginPath(); x.ellipse(ex, ey, 5.2, 2.4, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#16100e'; x.beginPath(); x.arc(ex + s * 0.3, ey + 0.2, 2.2, 0, Math.PI * 2); x.fill();
      x.strokeStyle = '#1a1210'; x.lineWidth = female ? 1.6 : 1.2;
      x.beginPath(); x.ellipse(ex, ey + 0.4, 5.6, 2.9, 0, Math.PI * 1.08, Math.PI * 1.92); x.stroke();
      if (female) { x.fillStyle = 'rgba(200,90,90,0.13)'; x.beginPath(); x.arc(ex + s * 2, ey + 9, 5, 0, Math.PI * 2); x.fill(); }
    }
    // nariz: solo una sombra
    x.strokeStyle = 'rgba(80,45,35,0.45)'; x.lineWidth = 1.2;
    x.beginPath(); x.moveTo(cx + 1, ey + 4); x.lineTo(cx + 2, ey + 11); x.lineTo(cx - 1, ey + 12); x.stroke();
    // boca: línea fina, sin sonrisa
    x.strokeStyle = female ? 'rgba(150,60,60,0.85)' : 'rgba(90,45,40,0.75)'; x.lineWidth = female ? 2 : 1.4;
    x.beginPath(); x.moveTo(cx - 5, ey + 19); x.quadraticCurveTo(cx, ey + 19.6, cx + 5, ey + 19); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 });
  faceCache.set(key, m);
  return m;
}

// ---------------------------------------------------------------------
//  Formas
// ---------------------------------------------------------------------
// Perfil de torno (LatheGeometry) con tapas redondeadas: r(t) de abajo (t=0) a arriba (t=1)
function lathe(len, rFn, seg = 10, rings = 9) {
  const pts = [];
  const r0 = rFn(0), r1 = rFn(1);
  for (let i = 0; i <= 3; i++) { const a = (i / 3) * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(0.001, r0 * Math.sin(a)), -r0 * 0.5 * Math.cos(a))); }
  for (let i = 1; i < rings; i++) { const t = i / rings; pts.push(new THREE.Vector2(rFn(t), t * len)); }
  for (let i = 3; i >= 0; i--) { const a = (i / 3) * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(0.001, r1 * Math.sin(a)), len + r1 * 0.5 * Math.cos(a))); }
  return new THREE.LatheGeometry(pts, seg);
}
// Extremidad que cuelga del hueso: de y = 0 (articulación) a y = -len
function limb(len, rTop, rBot, bulge = 0, seg = 9) {
  const g = lathe(len, t => rBot + (rTop - rBot) * t + bulge * Math.sin(Math.PI * t) * (t < 0.8 ? 1 : 0.5), seg, 7);
  g.translate(0, -len, 0);
  return g;
}
function roundBox(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d, 2, 2, 2);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.75 + 0.25 * (1 - Math.max(Math.abs(v.x) / (w / 2), Math.abs(v.y) / (h / 2), Math.abs(v.z) / (d / 2)) ** 2);
    p.setXYZ(i, v.x * (0.88 + 0.12 * k), v.y * (0.88 + 0.12 * k), v.z * (0.88 + 0.12 * k));
  }
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------
//  Construcción del humanoide
// ---------------------------------------------------------------------
export function buildHuman(opts = {}) {
  const o = {
    top: 0x2b2f3a, bottom: 0x1d1f26, skin: 0xd9b8a0, hair: 0x0b0b0c, shoes: 0x111111,
    female: false, hairLong: false, mannequin: false, mark: false, scale: 1, ...opts,
  };
  const mq = o.mannequin;
  const C = mq
    ? { top: 0xe8e4dc, bottom: 0xe8e4dc, skin: 0xe8e4dc, hair: 0xe8e4dc, shoes: 0xd8d4cc, shirt: 0xe8e4dc }
    : { top: o.top, bottom: o.bottom, skin: o.skin, hair: o.hair, shoes: o.shoes, shirt: 0xe9e6df };

  const root = new THREE.Group();
  const r = { root, opts: o, joints: {}, bones: [] };
  const J = (parent, name, x, y, z) => {
    const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); parent.add(b);
    r.joints[name] = b; r.bones.push(b); return b;
  };
  const w = o.female ? 0.88 : 1;

  const hips = J(root, 'hips', 0, 0.95, 0);
  const spine = J(hips, 'spine', 0, 0.08, 0);
  const chest = J(spine, 'chest', 0, 0.26, 0);
  const neck = J(chest, 'neck', 0, 0.24, 0);
  const head = J(neck, 'head', 0, 0.08, 0);
  for (const side of ['L', 'R']) {
    const sx = side === 'L' ? 1 : -1;
    const sh = J(chest, 'shoulder' + side, 0.19 * w * sx, 0.15, 0);
    const el = J(sh, 'elbow' + side, 0, -0.28, 0);
    J(el, 'hand' + side, 0, -0.25, 0);
  }
  for (const side of ['L', 'R']) {
    const sx = side === 'L' ? 1 : -1;
    const lg = J(hips, 'leg' + side, (o.female ? 0.085 : 0.09) * sx, -0.05, 0);
    const kn = J(lg, 'knee' + side, 0, -0.43, 0);
    J(kn, 'foot' + side, 0, -0.42, 0);
  }
  root.updateMatrixWorld(true);

  // ---- piezas: geometría en el espacio del hueso + color + reparto de peso con el hueso padre
  const parts = [];
  // blend: distancia (en el eje Y del hueso) en la que el peso pasa del padre al hueso propio.
  // dir: +1 si la pieza crece hacia arriba desde la articulación (torso), -1 si cuelga (brazos, piernas).
  const P = (bone, geo, color, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, blend = 0, dir = -1 } = {}) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    geo.applyMatrix4(m);
    parts.push({ bone, geo, color, blend, dir });
  };

  // torso: pelvis, abdomen y pecho (tornos de sección elíptica)
  P(hips, lathe(0.2, t => (0.13 + 0.05 * Math.sin(Math.PI * (0.25 + 0.6 * t))) * (o.female ? 1.04 : 1)), C.bottom, { y: -0.11, sz: 0.72 });
  P(spine, lathe(0.27, t => (o.female ? 0.122 : 0.142) + 0.03 * t * t), C.top, { y: 0.0, sz: 0.68, blend: 0.07, dir: 1 });
  P(chest, lathe(0.22, t => {
    const base = 0.165 + 0.035 * Math.sin(Math.PI * clamp01(t * 1.15)) * w;
    return t > 0.82 ? base * (1 - (t - 0.82) / 0.18 * 0.55) : base;
  }), C.top, { y: -0.02, sz: o.female ? 0.66 : 0.62, sx: w * 1.06, blend: 0.07, dir: 1 });
  if (o.female && !mq) P(chest, new THREE.SphereGeometry(0.075, 8, 6), C.top, { y: 0.07, z: 0.065, sx: 1.9, sy: 0.85, sz: 0.65 });
  // cuello
  P(neck, limb(0.1, 0.048, 0.052), C.skin, { y: 0.1, blend: 0.04 });
  // pelo (en la malla del cuerpo, pegado al hueso de la cabeza)
  if (!mq && !o.bald) {
    P(head, new THREE.SphereGeometry(0.118, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), C.hair, { y: 0.125, z: -0.006, rx: -0.22, sx: 0.96, sy: 1.04, sz: 1.06 });
    if (o.hairLong) {
      P(head, lathe(0.34, t => 0.085 + 0.025 * Math.sin(Math.PI * (0.3 + 0.7 * t)), 10, 6), C.hair, { y: -0.2, z: -0.045, sz: 0.55, rx: 0.08 });
      // flequillo recto: franja de esfera sobre la frente
      P(head, new THREE.SphereGeometry(0.123, 16, 4, Math.PI / 2 - 0.95, 1.9, Math.PI * 0.28, Math.PI * 0.17), C.hair, { y: 0.11, z: 0.012, sx: 0.95, sy: 1.08 });
      for (const s of [-1, 1]) P(head, roundBox(0.022, 0.22, 0.045), C.hair, { x: s * 0.104, y: 0.05, z: 0.025 });  // mechones laterales
    } else {
      P(head, new THREE.SphereGeometry(0.121, 14, 4, Math.PI / 2 - 0.9, 1.8, Math.PI * 0.3, Math.PI * 0.1), C.hair, { y: 0.11, z: 0.01, sx: 0.95, sy: 1.08 });   // nacimiento del pelo
      P(head, new THREE.SphereGeometry(0.112, 12, 6, 0, Math.PI * 2, Math.PI * 0.4, Math.PI * 0.3), C.hair, { y: 0.1, z: -0.012, sz: 1.04 });               // nuca
    }
  }
  // brazos
  for (const side of ['L', 'R']) {
    const sx = side === 'L' ? 1 : -1;
    const sh = r.joints['shoulder' + side], el = r.joints['elbow' + side], ha = r.joints['hand' + side];
    P(sh, new THREE.SphereGeometry(0.062, 8, 6), C.top, { y: -0.01, blend: 0.05 });
    P(sh, limb(0.29, 0.058 * (o.female ? 0.9 : 1), 0.046, 0.006), C.top, { blend: 0.07 });
    P(el, limb(0.25, 0.046, 0.034, 0.008), o.shortSleeve ? C.skin : C.top, { blend: 0.07 });
    if (o.shortSleeve) P(el, limb(0.09, 0.05, 0.047), C.top, { blend: 0.05 });
    P(ha, roundBox(0.055, 0.1, 0.03), C.skin, { y: -0.045, x: 0.004 * sx, blend: 0.035 });
    P(ha, roundBox(0.022, 0.05, 0.022), C.skin, { y: -0.03, x: 0.03 * sx, z: 0.012, rz: 0.4 * sx });   // pulgar
  }
  // piernas
  for (const side of ['L', 'R']) {
    const lg = r.joints['leg' + side], kn = r.joints['knee' + side], ft = r.joints['foot' + side];
    const legC = o.skirt ? C.skin : C.bottom;
    P(lg, limb(0.44, 0.088 * (o.female ? 0.95 : 1), 0.058, 0.01), legC, { blend: 0.08 });
    P(kn, limb(0.42, 0.058, 0.038, 0.014), legC, { blend: 0.08 });
    if (o.skirt) P(kn, limb(0.16, 0.04, 0.042), C.shirt === 0xe8e4dc ? C.skin : 0xe5e2dc, { y: -0.27 });   // calcetines
    P(ft, roundBox(0.095, 0.075, 0.25), C.shoes, { y: -0.025, z: 0.055, blend: 0.04 });
  }
  // ropa
  if (o.skirt) {
    P(hips, lathe(0.4, t => 0.27 - 0.1 * t, 12, 4), C.bottom, { y: -0.43, sz: 0.85 });
  }
  if (!mq && (o.tie || o.collar)) {
    for (const s of [-1, 1]) P(chest, new THREE.BoxGeometry(0.032, 0.07, 0.01), C.shirt, { x: s * 0.022, y: 0.165, z: 0.108, rz: s * 0.55, rx: -0.3 });
  }
  if (!mq && o.tie) {
    P(chest, new THREE.BoxGeometry(0.035, 0.24, 0.012), o.tie, { y: 0.03, z: 0.125, rx: -0.12 });
    if (!o.female) for (const s of [-1, 1]) P(chest, new THREE.BoxGeometry(0.05, 0.2, 0.014), C.top === 0xf1f1f1 ? 0x1f2a48 : new THREE.Color(C.top).multiplyScalar(0.7).getHex(), { x: s * 0.07, y: 0.08, z: 0.118, rz: s * 0.3, rx: -0.15 });
  }
  if (!mq && o.apron) P(spine, roundBox(0.3, 0.5, 0.02), o.apron, { y: 0.08, z: 0.105 });
  if (o.mic) {
    P(r.joints.handR, new THREE.CylinderGeometry(0.018, 0.012, 0.18, 8), 0x111111, { y: -0.07, z: 0.06, rx: Math.PI / 2.4 });
    P(r.joints.handR, new THREE.SphereGeometry(0.03, 8, 6), 0x333333, { y: -0.03, z: 0.14 });
    P(r.joints.handR, new THREE.BoxGeometry(0.05, 0.05, 0.03), 0xd01020, { y: -0.07, z: 0.1 });
  }

  // ---- unir todas las piezas en una sola geometría con piel
  const boneIndex = new Map(r.bones.map((b, i) => [b, i]));
  const geos = parts.map(pt => {
    let g = pt.geo.index ? pt.geo : pt.geo;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const c = new THREE.Color(pt.color);
    const bi = boneIndex.get(pt.bone);
    const parent = pt.bone.parent && boneIndex.has(pt.bone.parent) ? boneIndex.get(pt.bone.parent) : bi;
    for (let i = 0; i < n; i++) {
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      let wp = 0;
      if (pt.blend > 0 && parent !== bi) wp = 0.5 * (1 - clamp01((pt.dir * g.attributes.position.getY(i)) / pt.blend));
      si[i * 4] = bi; si[i * 4 + 1] = parent; sw[i * 4] = 1 - wp; sw[i * 4 + 1] = wp;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.applyMatrix4(pt.bone.matrixWorld);         // del espacio del hueso al espacio del personaje (pose de reposo)
    return g;
  });
  const geo = mergeGeometries(geos, false);
  geos.forEach(g => g.dispose());
  const body = new THREE.SkinnedMesh(geo, mq ? mannequinMat : bodyMat);
  body.castShadow = true;
  // esfera de recorte fija que abarca cualquier pose (de pie, agachado o tirado en el suelo)
  body.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 1.45);
  root.add(body);
  body.bind(new THREE.Skeleton(r.bones));
  r.body = body;

  // ---- cabeza: malla aparte (la transmisión le aplica el morph a Mio)
  const skullGeo = new THREE.SphereGeometry(0.11, 20, 16);
  {
    const p = skullGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), z = p.getZ(i);
      if (y < 0) { const k = -y / 0.11; p.setX(i, p.getX(i) * (1 - 0.28 * k * k)); p.setZ(i, z * (1 - 0.1 * k) + (z > 0 ? 0.012 * k : 0)); }   // mandíbula y mentón
      if (z > 0.06 && y > 0.0 && y < 0.05) p.setZ(i, z - 0.006);                                                                                 // cuencas
    }
    skullGeo.computeVertexNormals();
  }
  const skullMat = mq ? new THREE.MeshStandardMaterial({ color: C.skin, roughness: 0.32 }) : faceTexture(C.skin, o.female, !!(o.noFace || o.mark));
  const skull = new THREE.Mesh(skullGeo, skullMat);
  skull.position.set(0, 0.11, 0.01); skull.scale.set(0.92, 1.08, 1);
  skull.castShadow = true;
  head.add(skull);
  r.skull = skull;
  if (!mq && o.hairLong) {
    r.hairFront = new THREE.Mesh(roundBox(0.2, 0.42, 0.025), hairMat(C.hair));
    r.hairFront.position.set(0, -0.02, 0.118);
    r.hairFront.visible = !!o.hairOverFace;
    head.add(r.hairFront);
  }
  if (o.mark) addMark(r);

  root.scale.setScalar(o.scale);
  root.traverse(m => { if (m.isMesh) m.userData.rig = r; });

  r.cur = {};        // rotaciones actuales (euler) por articulación
  r.phase = Math.random() * 10;
  return r;
}

// ---------------------------------------------------------------------
//  Poses procedurales.  Devuelven {hueso: [rx, ry, rz]}, 'hipsY' y 'hips'.
//  Detalles que las hacen menos rígidas: la cadera oscila y gira al
//  andar, los pies acompañan el paso, el pecho respira y la cabeza
//  compensa el movimiento del torso.
// ---------------------------------------------------------------------
const POSES = {
  idle: (t) => ({
    hips: [0, 0, 0.025 * S(t * 0.35)], spine: [0.03 + 0.012 * S(t * 1.7), 0, -0.02 * S(t * 0.35)], chest: [0.015 * S(t * 1.7), 0, 0],
    head: [0.05, 0.12 * S(t * 0.4), 0.03 * S(t * 0.23)],
    shoulderL: [0.03 * S(t * 1.7), 0, 0.09], shoulderR: [0.03 * S(t * 1.7), 0, -0.09], elbowL: [-0.12, 0, 0], elbowR: [-0.12, 0, 0],
    legL: [0, 0, 0.02 * S(t * 0.35)], legR: [0, 0, 0.02 * S(t * 0.35)], kneeL: [0.05, 0, 0], kneeR: [0.05 + 0.04 * S(t * 0.35), 0, 0],
  }),
  walk: (t) => ({
    hips: [0, 0.12 * S(t), 0.05 * S(t * 2)], spine: [0.06, -0.1 * S(t), -0.03 * S(t * 2)], chest: [0, -0.06 * S(t), 0], head: [0, 0.08 * S(t), 0.02 * S(t * 2)],
    legL: [0.55 * S(t), 0, 0], legR: [-0.55 * S(t), 0, 0],
    kneeL: [Math.max(0.05, -1.0 * S(t + 1.3)), 0, 0], kneeR: [Math.max(0.05, 1.0 * S(t + 1.3)), 0, 0],
    footL: [-0.25 * S(t + 0.6), 0, 0], footR: [0.25 * S(t + 0.6), 0, 0],
    shoulderL: [-0.4 * S(t), 0, 0.1], shoulderR: [0.4 * S(t), 0, -0.1], elbowL: [-0.3 - 0.15 * Math.max(0, -S(t)), 0, 0], elbowR: [-0.3 - 0.15 * Math.max(0, S(t)), 0, 0],
    hipsY: 0.025 * Math.abs(S(t)) - 0.01,
  }),
  // poseído corriendo: cojea (una pierna arrastra), torso inclinado, brazos colgando, cabeza ladeada
  lurch: (t) => ({
    hips: [0, 0.16 * S(t), 0.1 * S(t)], spine: [0.45, 0.15 * S(t), 0.1 * S(t * 0.5)], chest: [0.15, -0.1 * S(t), 0], head: [-0.35, 0.2 * S(t * 2.3), 0.5 + 0.1 * S(t * 1.1)],
    legL: [0.85 * S(t), 0, 0.05], legR: [-0.55 * S(t), 0, -0.08],
    kneeL: [Math.max(0.1, -1.35 * S(t + 1.2)), 0, 0], kneeR: [0.25 + Math.max(0, 0.6 * S(t + 1.2)), 0, 0],
    footL: [-0.3 * S(t + 0.6), 0, 0], footR: [0.35, 0, 0.1],
    shoulderL: [-1.1 + 0.3 * S(t), 0, 0.3], shoulderR: [-1.0 - 0.3 * S(t), 0, -0.3], elbowL: [-0.2, 0, 0], elbowR: [-0.35, 0, 0],
    handL: [0.3, 0, 0], handR: [0.4, 0, 0],
    hipsY: -0.07 + 0.045 * Math.abs(S(t)),
  }),
  // ataque: preparación (brazos atrás) y zarpazo rápido hacia delante, en un ciclo de 2π
  attack: (t) => {
    const ph = ((t % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI * 2);
    const wind = ph < 0.55 ? ph / 0.55 : 1 - (ph - 0.55) / 0.45;          // 0→1 preparando, 1→0 golpe
    const hit = ph >= 0.55 ? Math.sin((ph - 0.55) / 0.45 * Math.PI) : 0;
    return {
      hips: [0, 0.2 * wind, 0], spine: [0.3 - 0.25 * wind + 0.5 * hit, 0.3 * wind, 0], chest: [0.1 + 0.2 * hit, 0, 0], head: [-0.4 - 0.2 * hit, 0, 0.3],
      shoulderL: [-1.2 - 1.2 * wind + 0.4 * hit, 0, 0.3], shoulderR: [-1.0 + 0.8 * wind - 1.1 * hit, 0, -0.25], elbowL: [-0.6 * wind, 0, 0], elbowR: [-0.9 * wind, 0, 0],
      handL: [0.5, 0, 0], handR: [0.5, 0, 0],
      legL: [0.35, 0, 0.05], legR: [-0.35 + 0.2 * hit, 0, -0.05], kneeL: [0.45, 0, 0], kneeR: [0.3, 0, 0], footR: [0.2, 0, 0], hipsY: -0.08 - 0.04 * hit,
    };
  },
  // rutinas en bucle (los marcados repiten lo que hacían)
  bow: (t) => { const b = Math.max(0, S(t * 0.8)); return { spine: [1.0 * b, 0, 0], chest: [0.2 * b, 0, 0], head: [0.3 * b, 0, 0], shoulderL: [0.15 * b, 0, 0.05], shoulderR: [0.15 * b, 0, -0.05], kneeL: [0.06 * b, 0, 0], kneeR: [0.06 * b, 0, 0] }; },
  scan: (t) => ({ hips: [0, 0, 0.03 * S(t * 0.4)], spine: [0.15, 0, 0], head: [0.5, 0.1 * S(t * 0.5), 0], shoulderR: [-0.9, 0.3, 0], elbowR: [-0.9 + 0.5 * S(t * 3), 0, 0], shoulderL: [-0.6, -0.3, 0], elbowL: [-1.2, 0, 0], kneeL: [0.05, 0, 0] }),
  phone: (t) => ({ hips: [0, 0, 0.03 * S(t * 0.3)], head: [0.6, 0, 0.15 * S(t * 0.3)], shoulderR: [-0.7, 0, 0], elbowR: [-1.6, 0, 0], handR: [0.4, 0, 0], shoulderL: [-0.2, 0, 0.1], elbowL: [-0.8, 0, 0], kneeR: [0.12, 0, 0] }),
  sway: (t) => ({ hips: [0, 0.05 * S(t * 0.7), 0.05 * S(t * 0.7)], spine: [0.1, 0, 0.12 * S(t * 0.7)], head: [0.9, 0, 0.3 * S(t * 0.7)], shoulderL: [0, 0, 0.05 + 0.1 * S(t)], shoulderR: [0, 0, -0.05 - 0.1 * S(t)], elbowL: [-0.1, 0, 0], elbowR: [-0.1, 0, 0] }),
  // derribado: t = segundos desde que cayó. Caída con gravedad (aceleración) y un rebote.
  downed: (t) => {
    const f = clamp01(t / 0.55), fall = f * f;                      // aceleración tipo gravedad
    const bounce = t > 0.55 ? Math.exp(-(t - 0.55) * 9) * Math.sin((t - 0.55) * 22) * 0.06 : 0;
    const knees = clamp01(t / 0.3);
    return {
      snap: true,
      spine: [-0.2 * fall, 0, 0], head: [-0.3 * fall - bounce * 3, 0.6 * fall, 0],
      shoulderL: [-2.6 * fall, 0, 0.6 * fall], shoulderR: [-2.2 * fall, 0, -0.9 * fall], elbowL: [-0.3, 0, 0], elbowR: [-0.5 * fall, 0, 0],
      legL: [0.2 + 0.4 * knees * (1 - fall), 0, 0.1], legR: [-0.1, 0, -0.1], kneeL: [0.6 + 0.6 * knees * (1 - fall), 0, 0], kneeR: [0.2 + 0.9 * knees * (1 - fall), 0, 0],
      hipsY: -0.3 * knees * (1 - fall) - 0.82 * fall + bounce, rootX: -Math.PI / 2 * fall + bounce,
    };
  },
  // gatear (yūrei)
  crawl: (t) => ({
    hips: [0, 0.12 * S(t), 0.06 * S(t)], spine: [1.25, 0, 0.1 * S(t)], head: [-1.2, 0.25 * S(t * 2), 0.3],
    shoulderL: [-1.5 + 0.6 * S(t), 0, 0.2], shoulderR: [-1.5 - 0.6 * S(t), 0, -0.2], elbowL: [-0.4 - 0.3 * Math.max(0, S(t)), 0, 0], elbowR: [-0.4 - 0.3 * Math.max(0, -S(t)), 0, 0],
    handL: [0.9, 0, 0], handR: [0.9, 0, 0],
    legL: [1.5 + 0.3 * S(t), 0, 0.2], legR: [1.5 - 0.3 * S(t), 0, -0.2], kneeL: [-2.2, 0, 0], kneeR: [-2.2, 0, 0], hipsY: -0.55,
  }),
  // reportera al micrófono
  report: (t) => ({ hips: [0, 0, 0.02 * S(t * 0.3)], chest: [0.012 * S(t * 1.6), 0, 0], head: [0.02, 0.15 * S(t * 0.6), 0.04 * S(t)], shoulderR: [-0.9, 0.2, 0], elbowR: [-1.4, 0, 0], shoulderL: [-0.1 + 0.15 * S(t * 0.9), 0, 0.15], elbowL: [-0.5 - 0.2 * S(t * 0.9), 0, 0], kneeL: [0.06, 0, 0] }),
  tpose: () => ({}),
  // de rodillas (cinemáticas de los finales): muslos verticales, espinillas en el suelo hacia atrás
  kneel: (t) => ({ spine: [0.12, 0, 0], chest: [0.012 * S(t * 1.5), 0, 0], head: [0.35, 0, 0],
    shoulderL: [-0.2, 0, 0.12], shoulderR: [-0.2, 0, -0.12], elbowL: [-0.5, 0, 0], elbowR: [-0.5, 0, 0],
    legL: [0, 0, 0.06], legR: [0, 0, -0.06], kneeL: [1.57, 0, 0], kneeR: [1.57, 0, 0], footL: [0.7, 0, 0], footR: [0.7, 0, 0], hipsY: -0.42 }),
  // de rodillas sosteniendo a alguien (brazos al frente)
  kneelHold: (t) => ({ spine: [0.35, 0, 0], chest: [0.1 + 0.012 * S(t * 1.5), 0, 0], head: [0.45, 0, 0],
    shoulderL: [-1.0, 0, 0.25], shoulderR: [-1.0, 0, -0.25], elbowL: [-0.9, 0, 0], elbowR: [-0.9, 0, 0],
    legL: [0, 0, 0.06], legR: [0, 0, -0.06], kneeL: [1.57, 0, 0], kneeR: [1.57, 0, 0], footL: [0.7, 0, 0], footR: [0.7, 0, 0], hipsY: -0.42 }),
  // maniquí congelado en pose de escaparate
  model: () => ({ hips: [0, 0, 0.04], spine: [0, 0, 0.06], head: [0.05, 0.3, 0.08], shoulderL: [0, 0, 0.5], elbowL: [-0.6, 0, 0], shoulderR: [-0.2, 0, -0.2], legL: [0.1, 0, 0.06], legR: [-0.05, 0, -0.05], kneeR: [0.15, 0, 0] }),
  run: (t) => ({
    hips: [0, 0.15 * S(t), 0.04 * S(t * 2)], spine: [0.25, -0.12 * S(t), 0], head: [-0.1, 0.1 * S(t), 0],
    legL: [0.95 * S(t), 0, 0], legR: [-0.95 * S(t), 0, 0],
    kneeL: [Math.max(0.1, -1.5 * S(t + 1.2)), 0, 0], kneeR: [Math.max(0.1, 1.5 * S(t + 1.2)), 0, 0],
    footL: [-0.35 * S(t + 0.6), 0, 0], footR: [0.35 * S(t + 0.6), 0, 0],
    shoulderL: [-0.9 * S(t), 0, 0.15], shoulderR: [0.9 * S(t), 0, -0.15], elbowL: [-1.3, 0, 0], elbowR: [-1.3, 0, 0], hipsY: 0.05 * Math.abs(S(t)) - 0.02,
  }),
};

// Aplica la pose `name` con fase t; `k` = suavizado (0..1 por frame), twitch = espasmos
export function animate(r, name, t, k = 0.2, twitch = 0) {
  const pose = (POSES[name] || POSES.idle)(t);
  for (const [jn, jo] of Object.entries(r.joints)) {
    const tgt = pose[jn] || [0, 0, 0];
    const cur = r.cur[jn] || (r.cur[jn] = [0, 0, 0]);
    for (let i = 0; i < 3; i++) {
      let v = tgt[i];
      if (twitch && Math.random() < 0.04 * twitch) v += (Math.random() - 0.5) * 1.2 * twitch;
      cur[i] += (v - cur[i]) * k;
    }
    if (jn !== 'hips') jo.rotation.set(cur[0], cur[1], cur[2]);
  }
  // cadera: altura y caída hacia atrás (rootX); en 'snap' siguen la curva sin suavizar
  const kk = pose.snap ? 1 : k;
  const hy = pose.hipsY || 0;
  r.curHipsY = (r.curHipsY ?? 0) + (hy - (r.curHipsY ?? 0)) * kk;
  r.joints.hips.position.y = 0.95 + r.curHipsY;
  const rx = pose.rootX || 0;
  r.curRootX = (r.curRootX ?? 0) + (rx - (r.curRootX ?? 0)) * kk;
  const h = r.cur.hips || [0, 0, 0];
  r.joints.hips.rotation.set(r.curRootX + h[0], h[1], h[2]);
}

// Retroceso al recibir un disparo (se suma a la pose actual)
export function flinch(r, k) {
  if (k <= 0) return;
  r.joints.spine.rotation.x -= 0.45 * k;
  r.joints.chest.rotation.x -= 0.2 * k;
  r.joints.head.rotation.x -= 0.5 * k;
  r.joints.shoulderL.rotation.z += 0.4 * k;
  r.joints.shoulderR.rotation.z -= 0.4 * k;
}

// Atuendos predefinidos (gente del centro comercial)
export const OUTFITS = [
  { top: 0x23272f, bottom: 0x1b1d22, tie: 0x6a1010, name: 'oficinista' },
  { top: 0x2f4e8a, bottom: 0x23262c, apron: 0x2f6d3a, shortSleeve: true, name: 'cajero' },
  { top: 0xf1f1f1, bottom: 0x1f2a48, female: true, skirt: true, hairLong: true, tie: 0x1f2a48, name: 'estudiante' },
  { top: 0x37463c, bottom: 0x2b2b2b, female: true, hairLong: true, collar: true, name: 'clienta' },
  { top: 0x3b3b3b, bottom: 0x2a3550, name: 'guardia', tie: 0x111111 },
  { top: 0xbfa98e, bottom: 0x40372f, female: true, name: 'señora' },
  { top: 0x7a1d24, bottom: 0x1f1f1f, shortSleeve: true, name: 'cocinero', apron: 0xdddddd },
];
