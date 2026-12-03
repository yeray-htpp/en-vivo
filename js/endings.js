// =====================================================================
//  endings.js  -  Cinemáticas de los tres finales
//
//  Mismo sistema que la cinemática de apertura: fotogramas clave de
//  cámara [tiempo, posición, punto de mira, FOV] interpolados con
//  suavizado (smoothstep) y una lista de eventos con tiempo. Cada final
//  reutiliza lo que ya hay en la escena (Mio, la máscara con morph
//  targets, el sello rasterizado, las raíces L-System, el centro
//  comercial) y añade solo lo necesario (Kaede, Tsuyu, máscara partida).
//  Se salta con ESPACIO.
//
//    mask  → PASAJERA   (Kaede se pone la máscara)
//    break → CORTE      (la máscara se rompe de un disparo)
//    name  → EN EL AIRE (decir su nombre: Tsuyu Hoshimi — final bueno)
// =====================================================================
import * as THREE from 'three';
import { sfx, setAmbience } from './audio.js';
import { cineSub, fade, letterbox } from './hud.js';
import { buildHuman, animate } from './characters.js';
import { otafukuTex } from './broadcast.js';
import { B4_Z } from './boss.js';
import { FILTER } from './render.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const smooth = t => t * t * (3 - 2 * t);
const clamp01 = x => Math.min(1, Math.max(0, x));
const Z = B4_Z;

// Kaede (la jugadora) y Tsuyu (la niña de 1954) solo existen como personajes en las cinemáticas
const KAEDE = { female: true, top: 0x3d4148, bottom: 0x23232a, hairLong: false, collar: true };
const TSUYU = { female: true, hairLong: true, top: 0xf2efe8, bottom: 0xb3202a, skin: 0xe6d6ca, scale: 0.72 };

// Pasillo de servicio con la puerta abierta (lo que muestran las pantallas en el final bueno)
function doorTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 288;
  const g = c.getContext('2d'), W = 512, H = 288, vx = W / 2, vy = H * 0.46;
  g.fillStyle = '#1a1714'; g.fillRect(0, 0, W, H);
  // paredes, techo y suelo en perspectiva (punto de fuga central)
  const quad = (pts, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(...pts[0]); pts.slice(1).forEach(p => g.lineTo(...p)); g.fill(); };
  const dx = 46, dy = 62;
  quad([[0, 0], [vx - dx, vy - dy], [vx - dx, vy + dy], [0, H]], '#4a443c');
  quad([[W, 0], [vx + dx, vy - dy], [vx + dx, vy + dy], [W, H]], '#3e3932');
  quad([[0, 0], [W, 0], [vx + dx, vy - dy], [vx - dx, vy - dy]], '#2b2723');
  quad([[0, H], [W, H], [vx + dx, vy + dy], [vx - dx, vy + dy]], '#5a5247');
  // la puerta del fondo, abierta: luz de amanecer
  const grd = g.createRadialGradient(vx, vy, 4, vx, vy, 120);
  grd.addColorStop(0, 'rgba(255,236,200,1)'); grd.addColorStop(0.4, 'rgba(255,200,140,0.55)'); grd.addColorStop(1, 'rgba(255,180,120,0)');
  g.fillStyle = '#fff3dc'; g.fillRect(vx - 22, vy - 44, 44, 88);
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.fillStyle = '#2a2420'; g.fillRect(vx + 22, vy - 44, 10, 88);                   // la hoja de la puerta, abierta hacia fuera
  // fluorescentes del techo
  g.fillStyle = 'rgba(255,255,240,0.8)';
  for (const k of [0.25, 0.5, 0.72]) { const w = 90 * (1 - k), y = vy - dy - (vy - dy) * (1 - k); g.fillRect(vx - w / 2, y, w, 4 * (1 - k) + 1); }
  // rótulo de la emisión
  g.fillStyle = '#d01020'; g.fillRect(14, 14, 96, 26);
  g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif'; g.fillText('● 生放送', 22, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Divide la máscara en dos mitades (triángulos a cada lado del eje X de la cara)
function splitMask(mask) {
  const src = mask.geometry.toNonIndexed(), P = src.attributes.position, U = src.attributes.uv;
  const halves = [{ p: [], u: [] }, { p: [], u: [] }];
  for (let i = 0; i < P.count; i += 3) {
    const h = halves[(P.getX(i) + P.getX(i + 1) + P.getX(i + 2)) < 0 ? 0 : 1];
    for (let j = 0; j < 3; j++) { h.p.push(P.getX(i + j), P.getY(i + j), P.getZ(i + j)); h.u.push(U.getX(i + j), U.getY(i + j)); }
  }
  const wp = mask.getWorldPosition(new THREE.Vector3()), wq = mask.getWorldQuaternion(new THREE.Quaternion()), ws = mask.getWorldScale(new THREE.Vector3());
  return halves.map((h, i) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(h.p, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(h.u, 2));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mask.material);
    m.position.copy(wp); m.quaternion.copy(wq); m.scale.copy(ws); m.castShadow = true;
    m.userData.v = V(i ? 1.6 : -1.6, 1.4, 1.2); m.userData.spin = V(Math.random() * 6 - 3, i ? 5 : -5, i ? -4 : 4);
    return m;
  });
}

// Vista a través de los ojos de la máscara: todo negro salvo dos aberturas
function eyeHoles() {
  const c = document.createElement('canvas');
  c.width = innerWidth; c.height = innerHeight;
  Object.assign(c.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: 40, opacity: 0, transition: 'opacity 0.6s' });
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-out';
  for (const sx of [-1, 1]) {
    const x = c.width / 2 + sx * c.width * 0.11, y = c.height * 0.46, r = c.height * 0.16;
    const grd = g.createRadialGradient(x, y, r * 0.35, x, y, r);
    grd.addColorStop(0, 'rgba(0,0,0,1)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.save(); g.translate(x, y); g.scale(1.25, 0.8); g.translate(-x, -y);
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.restore();
  }
  document.body.appendChild(c);
  return c;
}

export class EndingCinematic {
  constructor(game, id) {
    this.g = game; this.id = id;
    this.t = 0; this.ei = 0; this.done = false;
    this.extra = [];          // objetos añadidos (se quitan al terminar)
    this.showGun = false;
  }

  // ---------------------------------------------------------------- utilidades
  rig(opts, x, z, ry = 0) {
    const r = buildHuman(opts);
    r.root.position.set(x, 0, z); r.root.rotation.y = ry;
    this.g.scene.add(r.root); this.extra.push(r.root);
    return r;
  }
  sub(html) { cineSub(html); }
  faceTo(r, x, z) { r.root.rotation.y = Math.atan2(x - r.root.position.x, z - r.root.position.z); }
  mallOn() {                    // pasar de la caverna B4 al centro comercial
    const g = this.g, W = g.world;
    if (g.b4) g.b4.group.visible = false;
    W.root.visible = true; W.after.visible = true;
    const mio = g.b4.mio.root; g.scene.attach(mio);           // Mio pasa a la escena (el grupo de B4 está oculto)
  }
  caveOn() {
    const g = this.g, W = g.world;
    if (g.b4) g.b4.group.visible = true;
    W.root.visible = false; W.after.visible = false;
  }

  start() {
    const g = this.g, b = g.b4;
    letterbox(true);
    document.getElementById('skip-hint').classList.remove('hidden');
    g.hud.show(false);
    g.renderer.u.uFear.value = 0; g.renderer.u.uDamage.value = 0; g.renderer.u.uSlow.value = 0;
    g.player.flash.intensity = 8;                                    // la linterna, suave
    g.enemies.list.forEach(e => { if (e.alive) g.enemies.kill(e); });
    // Mio arrodillada en el centro del sello, con la máscara Otafuku (sin el morph a Hannya)
    this.mio = b.mio; this.mask = b.mask;
    b.mio.root.position.set(0, 0, Z - 2); b.mio.root.rotation.set(0, 0, 0);
    if (this.mask.morphTargetInfluences) this.mask.morphTargetInfluences[0] = 0;
    b.maskMat.map = otafukuTex(); b.maskMat.emissive.setHex(0); b.maskMat.needsUpdate = true;
    b.aura.intensity = 2;
    this.mioPose = 'kneel'; this.mioT0 = 0;
    ({ mask: () => this.buildMask(), break: () => this.buildBreak(), name: () => this.buildName() })[this.id]();
  }

  // ================================================================ 1 · PASAJERA
  buildMask() {
    const g = this.g, W = g.world;
    const head = V(0, 1.2, Z - 2);
    this.keys = [
      [0, V(0, 1.6, Z + 4), head, 50],
      [4, V(0, 1.5, Z + 1.4), head, 44],                           // Kaede se acerca
      [10, V(0, 1.5, Z + 1.4), V(0, 1.45, Z), 44],                 // la máscara llega a su cara
      [14, V(0, 1.0, Z + 1.0), V(0, 0.6, Z - 2), 50],              // se arrodilla: a través de la máscara
      [17.5, V(0, 1.0, Z + 1.0), V(0, 0.4, Z - 2), 50],
      // ascensor del centro comercial (B1)
      [18.5, V(0, 1.5, -93.2), V(0, 1.0, -97), 50],
      [27, V(0.3, 1.45, -93.8), V(0, 1.2, -97), 44],
      // la última cinta: santuario vacío, cámara fija
      [28.5, V(3, 2.2, Z - 1), V(0, 1.0, Z - 9), 34],
      [40, V(2.8, 2.15, Z - 1.6), V(0, 0.9, Z - 9), 30],
    ];
    let holes = null;
    this.events = [
      [0.4, () => { this.sub('<b>Tsuyu (la máscara):</b> Alguien tiene que sonreír por todos. Si no es ella… ¿quién?'); sfx.maskMorph(); }],
      [3, () => {                                                  // la máscara se suelta de la cara de Mio
        g.scene.attach(this.mask);
        this.maskFrom = this.mask.position.clone(); this.maskQ = this.mask.quaternion.clone(); this.maskFly = 3;
      }],
      [4.5, () => this.sub('<b>Kaede:</b> Suéltala. Me quedo yo.')],
      [7.5, () => this.sub(null)],
      [9.6, () => { holes = eyeHoles(); this.extra.push(holes); requestAnimationFrame(() => (holes.style.opacity = 1)); this.mask.visible = false; sfx.bell(); }],
      [10, () => { this.sub('<b>Tsuyu:</b> …Gracias.'); this.mioPose = 'downed'; this.mioT0 = this.t; g.b4.aura.intensity = 0; }],
      [13, () => this.sub('<b>Kaede</b> <i>(sonriendo)</i><b>:</b> Uno… dos…')],
      [16.5, () => { this.sub(null); fade(true, 1200); }],
      [18.3, () => {                                               // B1: el ascensor llega a la planta 1F
        holes.style.opacity = 0;
        this.mallOn();
        W.elevDoorL.position.x = -1.55; W.elevDoorR.position.x = 1.55;
        W.setElevatorText('▲ 1F', '#ffcc66');
        this.mio.root.position.set(0, 0, -97.1); this.mio.root.rotation.set(0, 0, 0);
        this.mioPose = 'kneel';
        g.scene.fog.density = 0.035; setAmbience('ruin');
        sfx.elevator(); fade(false, 1500);
      }],
      [20, () => this.sub('<b>Mio:</b> …¿Hola? ¿Goto? ¿Por qué estoy aquí… sola?')],
      [22.5, () => { this.mioPose = 'scan'; }],
      [24, () => this.sub('<b>Mio:</b> Tenía la sensación de que alguien me estaba esperando.')],
      [26.5, () => { this.sub(null); fade(true, 1200); }],
      [28.3, () => {                                               // "última cinta" en VHS
        this.caveOn();
        g.scene.fog.density = 0.03;
        g.renderer.setMode(FILTER.VHS);
        this.mio.root.visible = false;
        const k = this.rig(KAEDE, 0, Z - 9, 0); this.kaede = k; this.kaedePose = 'kneel';
        k.joints.head.add(this.mask); this.mask.visible = true;
        this.mask.position.set(0, 0.11, 0.05); this.mask.rotation.set(0, 0, 0); this.mask.scale.setScalar(0.85);
        g.b4.aura.intensity = 2; g.b4.aura.parent.remove(g.b4.aura); k.root.add(g.b4.aura);
        this.sub('<span style="font-family:monospace">[ CINTA SIN ETIQUETA · 00:00:13 ]</span>');
        sfx.staticBurst(0.5); fade(false, 800);
      }],
      [31.5, () => this.sub('<b>¿?:</b> …Uno. Dos. ¿Cuántos son?')],
      [35.5, () => { this.sub(null); sfx.staticBurst(1.5); }],
      [37.5, () => fade(true, 2000)],
    ];
    this.duration = 40;
    this.tick = (dt, t) => {
      if (this.maskFly) {                                          // la máscara flota hasta tapar la cámara
        const k = smooth(clamp01((t - 3) / 6.5));
        const cam = g.camera, fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
        const target = cam.position.clone().addScaledVector(fwd, 0.3);
        this.mask.position.lerpVectors(this.maskFrom, target, k);
        const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(target, cam.position.clone().addScaledVector(fwd, 2), V(0, 1, 0)));
        this.mask.quaternion.slerpQuaternions(this.maskQ, q, k);
        this.mask.rotation.z += Math.sin(t * 2) * 0.05 * (1 - k);
        if (k >= 1) this.maskFly = 0;
      }
      if (this.kaede) animate(this.kaede, this.kaedePose, t, 0.2);
      g.renderer.u.uFear.value = t > 10 && t < 17 ? 0.3 : 0.05;
    };
  }

  // ================================================================ 2 · CORTE
  buildBreak() {
    const g = this.g;
    const head = V(0, 1.75, Z - 3);
    this.mioPose = 'idle';
    this.mio.root.position.set(0, 0, Z - 3);
    this.keys = [
      [0, V(0.15, 1.6, Z + 3), head, 50],
      [3.4, V(0.15, 1.6, Z + 3), head, 28],                        // apuntar: zoom a la máscara
      [6, V(0.15, 1.6, Z + 3), V(0, 1.2, Z - 3), 40],
      [7, V(2.8, 1.3, Z - 0.8), V(-0.3, 0.4, Z - 3.0), 46],        // corte: tercera persona
      [13, V(2.4, 1.1, Z - 1.3), V(-0.4, 0.5, Z - 3.0), 40],
      [21, V(2.0, 1.0, Z - 1.8), V(-0.4, 0.7, Z - 3.0), 36],
      [22, V(2.0, 1.0, Z - 1.8), V(-0.4, 0.7, Z - 3.0), 36],
      [30, V(0, 7, Z + 7), V(0, 0, Z - 3), 50],                    // la cámara se aleja hacia arriba
    ];
    this.halves = [];
    this.events = [
      [0, () => { this.showGun = true; g.weapons.select('pistol'); }],
      [0.3, () => this.sub('<b>Tsuyu:</b> Si la rompes, nadie recordará que existí.')],
      [2.3, () => this.sub('<b>Kaede:</b> Lo sé.')],
      [3.6, () => {                                                // disparo: la máscara se parte en dos
        this.sub(null);
        sfx.pistol(); g.renderer.u.uFlash.value = 1; g.weapons.flashLight.intensity = 9;
        this.halves = splitMask(this.mask); this.halves.forEach(h => { g.scene.add(h); this.extra.push(h); });
        this.mask.visible = false;
        sfx.scream(); g.player.shake = 0.9; this.screamT = 3;
      }],
      [3.7, () => { g.weapons.flashLight.intensity = 0; }],
      [5, () => { this.showGun = false; }],
      [6.4, () => { this.screamT = 0; g.b4.aura.intensity = 0; this.mioPose = 'downed'; this.mioT0 = this.t; sfx.fall(); }],
      [7, () => {
        const k = this.rig(KAEDE, -0.8, Z - 2.7, 0); this.kaede = k; this.faceTo(k, 0, Z - 3.3); this.kaedePose = 'kneelHold';
      }],
      [9, () => this.sub('<b>Kaede:</b> ¿Mio? ¡Mio! Despierta…')],
      [12.5, () => { this.sub(null); this.mioPose = 'kneel'; this.faceTo(this.mio, -0.8, Z - 2.7); }],
      [14, () => this.sub('<b>Mio:</b> …¿Quién eres? ¿Dónde está mi cámara?')],
      [17.5, () => this.sub('<b>Kaede:</b> …Nadie. Una compañera del canal. Vámonos de aquí.')],
      [21, () => this.sub(null)],
      [23, () => { this.sub('<i>Nadie sabrá nunca quién era la niña.</i>'); g.renderer.setMode(FILTER.VHS); sfx.staticBurst(2); }],
      [27, () => { this.sub(null); fade(true, 2500); sfx.staticBurst(3); }],
    ];
    this.duration = 31;
    this.tick = (dt, t) => {
      for (const h of this.halves) {                               // las mitades caen con gravedad y rebotan
        const v = h.userData.v; v.y -= 9.8 * dt;
        h.position.addScaledVector(v, dt);
        h.rotation.x += h.userData.spin.x * dt; h.rotation.y += h.userData.spin.y * dt; h.rotation.z += h.userData.spin.z * dt;
        if (h.position.y < 0.05) { h.position.y = 0.05; v.set(v.x * 0.3, Math.abs(v.y) * 0.25, v.z * 0.3); h.userData.spin.multiplyScalar(0.5); }
      }
      if (this.screamT > 0) {                                      // el grito: todo tiembla y parpadea
        g.renderer.u.uFear.value = 0.85; g.player.shake = 0.8;
        g.b4.aura.intensity = Math.random() * 6;
      } else g.renderer.u.uFear.value = Math.max(0, g.renderer.u.uFear.value - dt * 0.6);
      if (t > 23) g.renderer.u.uBlack.value = clamp01((t - 25) / 5) * 0.6;
      if (this.kaede) animate(this.kaede, this.kaedePose, t, 0.2);
    };
  }

  // ================================================================ 3 · EN EL AIRE
  buildName() {
    const g = this.g, W = g.world, b = g.b4;
    const head = V(0, 1.1, Z - 2);
    this.keys = [
      [0, V(0, 1.6, Z + 5), head, 50],
      [6, V(0, 1.5, Z + 1.6), head, 42],                           // Kaede se acerca despacio
      [9, V(1.9, 1.35, Z + 0.6), V(0.5, 1.1, Z - 2.4), 40],        // aparece Tsuyu
      [16, V(1.6, 1.3, Z + 0.2), V(0.4, 1.0, Z - 2.6), 38],
      [21, V(0.6, 1.6, Z + 3), V(0, 1.0, Z - 7), 44],              // Tsuyu se aleja hacia el santuario
      [21.6, V(-1.9, 1.15, Z - 1.0), V(0.3, 0.5, Z - 2.9), 40],    // Kaede abraza a Mio
      [28, V(-1.6, 1.05, Z - 1.4), V(0.3, 0.55, Z - 2.9), 34],
      // amanecer en la plaza del centro comercial
      [29.6, V(2.2, 1.7, -30), V(1.8, 1.3, -14), 52],
      [36, V(2.0, 1.8, -27.5), V(1.5, 1.5, -10), 50],
      [40, V(1.5, 2.2, -24), V(-11.6, 5.2, -10), 38],              // las pantallas
      [46, V(1.2, 2.2, -23), V(-11.6, 5.2, -10), 30],
    ];
    const gold = () => {                                           // el sello se vuelve dorado
      const d = b.sealData;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { d[i] = 255; d[i + 1] = 214; d[i + 2] = 120; }
      b.sealTex.needsUpdate = true;
      b.stakes.forEach(s => (s.light.intensity = 3));
    };
    const roots = [...b.trees, b.handTree].map(m => ({ m, n: m.count }));
    this.events = [
      [0.5, () => this.sub('<b>Kaede:</b> Tsuyu.')],
      [2.4, () => this.sub('<b>Kaede:</b> Tsuyu Hoshimi. Ese es tu nombre.')],
      [4.2, () => { gold(); sfx.bell(); b.aura.color.setHex(0xffd090); }],
      [5.5, () => this.sub('<b>Tsuyu:</b> …Hace setenta años que nadie lo decía en voz alta.')],
      [8, () => {                                                  // la máscara se levanta del rostro de Mio
        g.scene.attach(this.mask);
        this.maskFrom = this.mask.position.clone(); this.maskQ = this.mask.quaternion.clone(); this.maskLift = true;
        const ts = this.rig(TSUYU, 0.95, Z - 2.7, 0); this.tsuyu = ts; this.faceTo(ts, 0, Z + 3);
        ts.root.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0; o.material.depthWrite = false; } });
        this.tsuyuPose = 'idle';
      }],
      [9, () => this.sub(null)],
      [11.5, () => this.sub('<b>Tsuyu:</b> Ya no tengo que sonreír por nadie.')],
      [13, () => { this.tsuyuPose = 'bow'; this.tsuyuT0 = this.t; }],
      [15, () => { this.maskLift = false; this.maskDrop = { v: 0 }; this.tsuyuPose = 'idle'; }],
      [16, () => { this.tsuyuLeave = this.t; this.tsuyuPose = 'walk'; this.faceTo(this.tsuyu, 0, Z - 9); }],
      [17.5, () => this.sub('<b>Tsuyu:</b> Gracias, Kaede. Cuida de tu hermana.')],
      [21, () => { this.sub(null); this.mioPose = 'downed'; this.mioT0 = this.t - 0.6; }],
      [21.6, () => {
        const k = this.rig(KAEDE, 0.6, Z - 2.9, 0); this.kaede = k; this.faceTo(k, 0, Z - 2.9); this.kaedePose = 'kneelHold';
      }],
      [23, () => this.sub('<b>Mio:</b> …¿Kaede? Te vi en la pantalla. Estabas… contando.')],
      [26, () => this.sub('<b>Kaede:</b> Ya terminó. Nos vamos a casa.')],
      [28, () => { this.sub(null); fade(true, 1300); }],
      [29.5, () => {                                               // amanecer: el centro comercial vacío
        this.mallOn();
        if (this.kaede) this.kaede.root.visible = false; if (this.tsuyu) this.tsuyu.root.visible = false;
        this.mask.visible = false;
        g.scene.fog.density = 0.022;
        g.scene.fog.color.setHex(0x8a7868); if (g.scene.background && g.scene.background.isColor) g.scene.background.setHex(0x8a7868);
        W.hemi.color.setHex(0xffc89a); W.hemi.groundColor.setHex(0x6a5040); W.hemi.intensity = 1.1;
        // Mio y Kaede caminan juntas hacia la salida
        this.mio.root.position.set(1.3, 0, -26); this.mio.root.rotation.set(0, 0, 0); this.mioPose = 'walk';
        this.walker = this.rig(KAEDE, 2.1, -26, 0);
        // todas las pantallas: el pasillo de servicio, con la puerta abierta
        const tex = doorTex(), mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
        W.screens.forEach(s => { s.mesh.material = mat; });
        setAmbience('silence'); sfx.chime(); fade(false, 2000);
      }],
      [32, () => this.sub('<i>Amanece sobre el centro comercial vacío.</i>')],
      [36.5, () => this.sub('<i>En todas las pantallas, la misma imagen: un pasillo de servicio. Y una puerta, por fin, abierta.</i>')],
      [42.5, () => { this.sub(null); fade(true, 2500); }],
    ];
    this.duration = 46;
    this.tick = (dt, t) => {
      if (this.maskLift) {                                         // la máscara sube y queda en manos de Tsuyu
        const k = smooth(clamp01((t - 8) / 5));
        const target = V(0.75, 1.15, Z - 2.35);
        this.mask.position.lerpVectors(this.maskFrom, target, k);
        this.mask.position.y += Math.sin(k * Math.PI) * 0.35;
      }
      if (this.maskDrop) {                                         // la suelta: cae boca abajo al suelo
        const d = this.maskDrop; d.v -= 9.8 * dt;
        this.mask.position.y = Math.max(0.04, this.mask.position.y + d.v * dt);
        this.mask.rotation.x = THREE.MathUtils.lerp(this.mask.rotation.x, -Math.PI / 2, dt * 6);
      }
      if (this.tsuyu) {
        let op = clamp01((t - 8.5) / 2);
        if (this.tsuyuLeave) {
          op *= 1 - clamp01((t - this.tsuyuLeave) / 4.5);
          this.tsuyu.root.position.z -= dt * 0.9;
        }
        this.tsuyu.root.traverse(o => { if (o.isMesh) o.material.opacity = op * 0.8; });
        animate(this.tsuyu, this.tsuyuPose, this.tsuyuPose === 'bow' ? t - this.tsuyuT0 : t * (this.tsuyuPose === 'walk' ? 5 : 1), 0.15);
      }
      if (t > 16 && t < 22) {                                      // las raíces del L-System se retiran
        const k = 1 - clamp01((t - 16) / 5);
        for (const r of roots) r.m.count = Math.floor(r.n * k);
      }
      if (this.kaede && this.kaede.root.visible) animate(this.kaede, this.kaedePose, t, 0.2);
      if (this.walker) {                                           // caminando hacia la salida
        this.mio.root.position.z += dt * 0.85; this.walker.root.position.z += dt * 0.85;
        animate(this.walker, 'walk', t * 5.5, 0.25);
      }
    };
  }

  // ---------------------------------------------------------------- bucle
  skip() { if (!this.done) this.finish(); }

  finish() {
    if (this.done) return;
    this.done = true;
    const g = this.g;
    cineSub(null); letterbox(false);
    document.getElementById('skip-hint').classList.add('hidden');
    for (const o of this.extra) { if (o.parentNode) o.remove(); else if (o.parent) o.parent.remove(o); }
    g.renderer.u.uBlack.value = 0; g.renderer.u.uFlash.value = 0; g.renderer.u.uFear.value = 0;
    fade(false, 400);
    g.ending(this.id);
  }

  update(dt) {
    if (this.done) return;
    const g = this.g;
    this.t += dt;
    const t = this.t;
    while (this.ei < this.events.length && this.events[this.ei][0] <= t) { this.events[this.ei][1](); this.ei++; }
    // cámara: interpolación suavizada entre fotogramas clave (un salto de tiempo muy corto = corte de plano)
    const K = this.keys;
    let i = 0; while (i < K.length - 2 && K[i + 1][0] < t) i++;
    const a = K[i], b = K[i + 1];
    const k = smooth(clamp01((t - a[0]) / (b[0] - a[0])));
    const cam = g.camera;
    cam.position.lerpVectors(a[1], b[1], k);
    cam.lookAt(new THREE.Vector3().lerpVectors(a[2], b[2], k));
    cam.fov = THREE.MathUtils.lerp(a[3], b[3], k); cam.updateProjectionMatrix();
    cam.rotation.z += Math.sin(t * 0.9) * 0.004;                   // cámara en mano
    if (g.player.shake > 0) {
      cam.position.x += (Math.random() - 0.5) * g.player.shake * 0.08; cam.position.y += (Math.random() - 0.5) * g.player.shake * 0.08;
      g.player.shake = Math.max(0, g.player.shake - dt * 0.8);
    }
    // Mio: pose actual ('downed' usa los segundos desde que cayó)
    animate(this.mio, this.mioPose, this.mioPose === 'downed' ? t - this.mioT0 : t * (this.mioPose === 'walk' ? 5.5 : 1), this.mioPose === 'downed' ? 0.3 : 0.15);
    this.tick(dt, t);
    g.renderer.u.uFlash.value = Math.max(0, g.renderer.u.uFlash.value - dt * 2);
    if (t >= this.duration) this.finish();
  }
}
