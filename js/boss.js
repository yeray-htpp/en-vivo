// =====================================================================
//  boss.js  -  Capítulo B4: el santuario bajo el hormigón
//
//  Anomalía 9  (L-System): raíces que crecen por reglas de reescritura;
//               una de ellas crece con forma de mano hacia ti.
//  Anomalía 12 (rasterizado): el sello ritual se dibuja píxel a píxel en
//               el suelo con Bresenham (líneas) y punto medio (círculo),
//               escribiendo en una DataTexture.
//  Jefe: Mio con la máscara. Morphing Otafuku → Hannya según su vida.
//  Final: elección con tres desenlaces (causa → efecto).
// =====================================================================
import * as THREE from 'three';
import { maskData } from './mask.js';
import { otafukuTex } from './broadcast.js';
import { buildHuman, animate } from './characters.js';
import { pbr, instance } from './assets.js';
import { sfx, setAmbience } from './audio.js';
import { LIGHT_GAIN } from './mall.js';

export const B4_Z = -300;          // el santuario está lejos del centro comercial
const R = 17;                      // radio de la caverna

// ---------------------------------------------------------------- L-System
// Axioma "X"; reglas: X → F[+X][-X]FX ,  F → FF  (rama 3D con giros aleatorios)
export function lsystem(axiom, rules, iterations) {
  let s = axiom;
  for (let i = 0; i < iterations; i++) s = [...s].map(c => rules[c] ?? c).join('');
  return s;
}
// Interpreta la cadena con una "tortuga" 3D y devuelve segmentos [a, b, profundidad]
export function turtle(str, { len = 0.35, angle = 25, start = new THREE.Vector3(), dir = new THREE.Vector3(0, -1, 0), towards = null }) {
  const segs = [];
  const stack = [];
  let pos = start.clone(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  let depth = 0;
  const rot = (axis, deg) => q.multiply(new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg)));
  for (const c of str) {
    if (c === 'F') {
      const d = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      if (towards) d.lerp(towards.clone().sub(pos).normalize(), 0.08).normalize();   // tropismo hacia la jugadora
      const np = pos.clone().addScaledVector(d, len * Math.pow(0.93, depth));
      segs.push([pos.clone(), np.clone(), depth]);
      pos = np;
    } else if (c === '+') rot(new THREE.Vector3(0, 0, 1), angle + Math.random() * 10);
    else if (c === '-') rot(new THREE.Vector3(0, 0, 1), -angle - Math.random() * 10);
    else if (c === '&') rot(new THREE.Vector3(1, 0, 0), angle);
    else if (c === '^') rot(new THREE.Vector3(1, 0, 0), -angle);
    else if (c === '/') rot(new THREE.Vector3(0, 1, 0), 120);
    else if (c === '[') { stack.push([pos.clone(), q.clone(), depth]); depth++; }
    else if (c === ']') { [pos, q, depth] = stack.pop(); }
  }
  return segs;
}

// ---------------------------------------------------------------- rasterizado propio
export function bresenham(x0, y0, x1, y1, plot) {
  let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    plot(x0, y0);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
export function midpointCircle(cx, cy, r, plot) {
  let x = r, y = 0, p = 1 - r;
  while (x >= y) {
    for (const [a, b] of [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]]) plot(cx + a, cy + b);
    y++;
    if (p <= 0) p += 2 * y + 1;
    else { x--; p += 2 * (y - x) + 1; }
  }
}

export class ChapterB4 {
  constructor(game) {
    this.g = game; this.t = 0; this.flags = {};
    this.group = new THREE.Group();
    this.queue = [];             // píxeles pendientes de pintar (animación píxel a píxel)
  }

  build() {
    const g = this.g, G = this.group, Z = B4_Z;
    g.scene.add(G);
    const W = g.world;
    // caverna: cilindro invertido de hormigón, techo y suelo
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 11, 48, 1, true), pbr('concrete', 12, 3, { side: THREE.BackSide, color: 0x6b6660 }));
    wall.position.set(0, 5.5, Z); G.add(wall);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R, 48), pbr('concrete', 8, 8, { color: 0x4a4640 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, Z); floor.receiveShadow = true; G.add(floor);
    const ceil = new THREE.Mesh(new THREE.CircleGeometry(R, 48), pbr('concrete', 8, 8, { color: 0x302c28 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 11, Z); G.add(ceil);
    // cajas de munición repartidas por la caverna (cada una ~2 cargadores por arma)
    for (let i = 0; i < 6; i++) { const ang = i / 6 * Math.PI * 2 + 0.3; W.addPickup('ammo', Math.cos(ang) * 11, 0.25, Z + Math.sin(ang) * 11, 2); }
    // colisión circular aproximada con cajas en el borde
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 24) {
      const x = Math.cos(a) * (R + 0.5), z = Z + Math.sin(a) * (R + 0.5);
      W.colliders.push({ minX: x - 1.6, maxX: x + 1.6, minZ: z - 1.6, maxZ: z + 1.6, b4: true });
    }
    // agua negra poco profunda
    W.buildWater(0, Z, R * 2, R * 2, 0.06);
    W.after.remove(W.after.children[W.after.children.length - 1]);   // la mueve a este grupo
    const water = W.waterMats[W.waterMats.length - 1];
    const wmesh = new THREE.Mesh(new THREE.CircleGeometry(R, 48, 0, Math.PI * 2), water.m); wmesh.rotation.x = -Math.PI / 2; wmesh.position.set(0, 0.06, Z); G.add(wmesh);
    // torii rojo y santuario
    const red = new THREE.MeshStandardMaterial({ color: 0x9b1b16, roughness: 0.6 });
    const blk = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
    const tz = Z - 11;
    for (const sx of [-2.2, 2.2]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 5.2, 12), red); p.position.set(sx, 2.6, tz); G.add(p); W.colliders.push({ minX: sx - 0.3, maxX: sx + 0.3, minZ: tz - 0.3, maxZ: tz + 0.3, b4: true }); }
    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.35, 0.5), blk); kasagi.position.set(0, 5.3, tz); G.add(kasagi);
    const nuki = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.25, 0.3), red); nuki.position.set(0, 4.4, tz); G.add(nuki);
    const shrine = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 3.5), new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.8 }));
    shrine.position.set(0, 1.5, Z - 15); G.add(shrine);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(4.2, 1.6, 4), blk); roof.position.set(0, 3.8, Z - 15); roof.rotation.y = Math.PI / 4; G.add(roof);
    W.colliders.push({ minX: -2.6, maxX: 2.6, minZ: Z - 16.8, maxZ: Z - 13.2, b4: true });
    // velas y luces rojas
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * 0.15 + i * Math.PI * 0.14;
      const x = Math.cos(a + Math.PI) * 6, z = Z - 6 + Math.sin(a + Math.PI) * 6;
      const l = new THREE.PointLight(0xff4a20, 2.5 * LIGHT_GAIN, 9, 1.6); l.position.set(x, 0.8, z); G.add(l);
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffaa66, emissiveIntensity: 1 })); c.position.set(x, 0.2, z); G.add(c);
      this.candles = this.candles || []; this.candles.push(l);
    }
    const amb = new THREE.HemisphereLight(0x604040, 0x181010, 0.6);
    const shrineSpot = new THREE.SpotLight(0xff3020, 30, 30, 0.5, 0.6, 1.4); shrineSpot.position.set(0, 10, Z - 4); shrineSpot.target.position.set(0, 0, Z - 10); G.add(shrineSpot, shrineSpot.target); amb.position.set(0, 10, Z); G.add(amb);
    // raíces de Poly Haven colgando del techo
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      const r = instance('roots', { height: 3 });
      r.position.set(Math.cos(a) * 12, 8, Z + Math.sin(a) * 12); r.rotation.set(Math.PI, a, 0); G.add(r);
    }
    // ascensor por el que llegas
    const elev = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.8, 0.2), pbr('metal', 1, 1, { metalness: 0.8, color: 0x9a9fa4 })); elev.position.set(0, 1.4, Z + R - 0.3); G.add(elev);

    this.buildRoots();
    this.buildSeal();
    this.buildBoss();
  }

  // ---------------------------------------------------------------- anomalía 9: L-System
  buildRoots() {
    const g = this.g, Z = B4_Z;
    const rootM = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.9 });
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 6, 1); cyl.translate(0, 0.5, 0);
    const makeTree = (start, towards, iters, len) => {
      const str = lsystem('X', { X: 'F[+X][-X]&F[^X]/FX', F: 'FF' }, iters);
      const segs = turtle(str, { len, angle: 24, start, dir: new THREE.Vector3(0, -1, 0), towards });
      const mesh = new THREE.InstancedMesh(cyl, rootM, segs.length);
      const m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0);
      segs.forEach(([a, b, d], i) => {
        const dir = b.clone().sub(a); const L = dir.length();
        const q = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
        const r = Math.max(0.02, 0.14 * Math.pow(0.7, d));
        m.compose(a, q, new THREE.Vector3(r, L, r));
        mesh.setMatrixAt(i, m);
      });
      mesh.count = 0;                 // crecen con el tiempo
      mesh.castShadow = true;
      mesh.userData.total = segs.length;
      this.group.add(mesh);
      return mesh;
    };
    this.trees = [];
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * 0.6 + i * 0.35;
      this.trees.push(makeTree(new THREE.Vector3(Math.cos(a) * 9, 11, Z + Math.sin(a) * 9 - 2), null, 4, 0.32));
    }
    // la raíz anómala crece hacia la jugadora (tropismo) con forma de mano
    this.handTree = makeTree(new THREE.Vector3(-6, 11, Z + 4), new THREE.Vector3(0, 1.4, Z + 10), 5, 0.24);
    this.handTree.userData.anomaly = true;
  }

  // ---------------------------------------------------------------- anomalía 12: sello rasterizado
  buildSeal() {
    const N = 96;                     // rejilla de 96×96 "píxeles" sobre 9×9 m
    this.N = N;
    this.sealData = new Uint8Array(N * N * 4);
    this.sealTex = new THREE.DataTexture(this.sealData, N, N);
    this.sealTex.magFilter = THREE.NearestFilter; this.sealTex.minFilter = THREE.NearestFilter;
    this.sealTex.needsUpdate = true;
    const m = new THREE.MeshBasicMaterial({ map: this.sealTex, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), m);
    p.rotation.x = -Math.PI / 2; p.position.set(0, 0.09, B4_Z - 2); this.group.add(p);
    // cuatro estacas con ofuda: al activarlas se traza el sello entre ellas
    this.sealPts = [[48, 86], [86, 34], [10, 34]];
    this.stakes = this.sealPts.map(([px, py], i) => {
      const w = this.gridToWorld(px, py);
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.3, 6), new THREE.MeshStandardMaterial({ color: 0x5a3a20 }));
      s.position.set(w.x, 0.65, w.z); this.group.add(s);
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.4), new THREE.MeshStandardMaterial({ color: 0xefe4c4, emissive: 0x442200, emissiveIntensity: 0.5, side: THREE.DoubleSide }));
      tag.position.set(w.x, 1.1, w.z + 0.07); this.group.add(tag);
      const l = new THREE.PointLight(0xffd080, 0, 3, 2); l.position.set(w.x, 1.3, w.z); this.group.add(l);
      return { mesh: s, light: l, pos: w, active: false, i };
    });
  }
  gridToWorld(px, py) { return new THREE.Vector3((px / this.N - 0.5) * 9, 0, B4_Z - 2 + (0.5 - py / this.N) * 9); }
  plot(x, y, color = [255, 40, 30]) {
    if (x < 0 || y < 0 || x >= this.N || y >= this.N) return;
    this.queue.push([x, y, color]);
  }
  rasterStep(n) {
    for (let k = 0; k < n && this.queue.length; k++) {
      const [x, y, c] = this.queue.shift();
      const i = (y * this.N + x) * 4;
      this.sealData[i] = c[0]; this.sealData[i + 1] = c[1]; this.sealData[i + 2] = c[2]; this.sealData[i + 3] = 255;
    }
    this.sealTex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- jefe: Mio con la máscara (morphing)
  buildBoss() {
    const Z = B4_Z;
    const mio = buildHuman({ top: 0x1f2c44, bottom: 0x1a1a1f, female: true, hairLong: true, skin: 0xd0b8a8, tie: 0xd01020, scale: 1.08, hairOverFace: false });
    // máscara: geometría base Otafuku + morph target Hannya (misma topología)
    const A = maskData('otafuku'), B = maskData('hannya');
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(A.positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(A.uvs, 2));
    geo.setIndex(A.indices);
    geo.morphAttributes.position = [new THREE.Float32BufferAttribute(B.positions, 3)];
    geo.computeVertexNormals();
    const maskMat = new THREE.MeshStandardMaterial({ map: otafukuTex(), color: 0x8a847a, roughness: 0.75, side: THREE.DoubleSide, emissive: 0x000000 });
    const mask = new THREE.Mesh(geo, maskMat);
    mask.scale.setScalar(0.85); mask.position.set(0, 0.11, 0.05);
    mio.joints.head.add(mask);
    mask.updateMorphTargets();
    this.mask = mask; this.maskMat = maskMat;
    this.hannyaTex = otafukuTex(1);
    mio.root.position.set(0, 0, Z - 9);
    this.group.add(mio.root);
    this.mio = mio;
    const hb = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.9, 0.6), new THREE.MeshBasicMaterial({ visible: false }));
    hb.position.y = 1.0; mio.root.add(hb);
    this.boss = { hp: 60, max: 60, hb, state: 'intro', t: 0, cd: 2, yaw: 0, invuln: false, teleT: 6 };
    hb.userData.boss = this.boss;
    const aura = new THREE.PointLight(0xff2020, 2, 6, 2); aura.position.set(0, 0.3, -0.8); mio.root.add(aura); this.aura = aura;
  }

  start() {
    const g = this.g;
    this.build();
    g.world.root.visible = false;            // ocultar el centro comercial (rendimiento)
    g.world.after.visible = false;
    g.enemies.clear();
    g.player.spawn(0, B4_Z + R - 2, 0);
    g.setCheckpoint(0, B4_Z + R - 2, 0);
    setAmbience('b4');
    g.scene.fog.density = 0.03;
    g.hud.objective('El santuario. Encuentra a Mio.');
    g.anomalies.list.forEach(a => { a.done = true; a.active = false; });   // las de B1 ya no cuentan aquí
    sfx.bell();
    this.say('tsuyu1', '<b>¿?:</b> …Uno. Dos. ¿Cuántos son?', 'tsuyu', 4);
  }

  say(id, html, who, secs) { this.g.hud.subtitle(html, secs); }

  // impactos de bala sobre el jefe
  hitBoss(dmg) {
    const b = this.boss;
    if (b.state === 'down' || b.state === 'intro') return;
    if (b.invuln) { this.g.hud.toast('La máscara absorbe las balas — ¡activa las 3 estacas del sello (E)!', 2.5); sfx.hitWall(); return; }
    b.hp -= dmg; sfx.hitFlesh(); this.hitFlash = 0.12;
    if (b.hp <= b.max * 0.25 && !b.invuln && !this.flags.sealPhase) {
      this.flags.sealPhase = true; b.invuln = true;
      sfx.maskMorph(); sfx.shriek();
      this.say('mio_h', '<b>Mio (con otra voz):</b> NADIE ME CONTÓ. NADIE DIJO MI NOMBRE.', 'ente', 4);
      this.g.hud.objective('Activa las 3 estacas del sello (E) para atarla.');
      this.stakes.forEach(s => (s.light.intensity = 1.2));
    }
  }

  // la cámara también sirve aquí: la raíz anómala (anomalía 9)
  tryCapture(origin, dir) {
    if (this.flags.rootDone) return 'none';
    const ray = new THREE.Raycaster(origin, dir, 0, 40);
    if (ray.intersectObject(this.handTree, false).length) {
      this.flags.rootDone = true;
      this.handTree.material = this.handTree.material.clone(); this.handTree.material.color.set(0x111111);
      return 'anomaly9';
    }
    return 'none';
  }

  update(dt) {
    const g = this.g, p = g.player.pos, b = this.boss, Z = B4_Z;
    this.t += dt;
    // raíces creciendo (L-System animado)
    for (const tr of [...this.trees, this.handTree]) {
      const speed = tr === this.handTree ? 60 : 40;
      if (tr.count < tr.userData.total) tr.count = Math.min(tr.userData.total, tr.count + Math.ceil(dt * speed));
    }
    if (this.handTree.count > 30 && !this.flags.handHint) { this.flags.handHint = true; g.hud.subtitle('<b>Kaede:</b> Esa raíz… está creciendo hacia mí. Como una mano.', 4); }
    // pintar el sello píxel a píxel
    this.rasterStep(Math.ceil(dt * 260));
    this.candles.forEach((c, i) => (c.intensity = LIGHT_GAIN * (2.2 + Math.sin(this.t * 9 + i) * 0.4 + Math.random() * 0.3)));

    // ---- jefe
    const mio = this.mio, mp = mio.root.position;
    const dx = p.x - mp.x, dz = p.z - mp.z, dist = Math.hypot(dx, dz);
    b.t += dt * g.enemies.timeScale;
    const sdt = dt * g.enemies.timeScale;
    // morphing de la máscara según la vida (y pulso en la fase final)
    const lifeK = 1 - Math.max(0, b.hp) / b.max;
    const target = b.state === 'down' ? 1 : Math.min(1, lifeK * 1.35 + (b.invuln ? 0.1 * Math.sin(this.t * 6) : 0));
    this.mask.morphTargetInfluences[0] += (target - this.mask.morphTargetInfluences[0]) * Math.min(1, dt * 2);
    const mk = this.mask.morphTargetInfluences[0];
    if (mk > 0.5 && this.maskMat.map !== this.hannyaTex) { this.maskMat.map = this.hannyaTex; this.maskMat.needsUpdate = true; }
    this.maskMat.emissive.setRGB(mk * 0.35, 0, 0);
    this.aura.intensity = 1.2 + mk * 2 + Math.sin(this.t * 5) * 0.5;

    if (b.state === 'intro') {
      animate(mio, 'sway', b.t, 0.1);
      mio.root.rotation.y = Math.atan2(dx, dz);
      if (dist < 13) {
        b.state = 'fight';
        this.say('mio_b1', '<b>Mio:</b> Kaede… vete. No puedo… sujetarla mucho más.', 'mio', 4);
        g.hud.objective('Derrota a lo que lleva puesta la máscara.');
        setTimeout(() => { g.enemies.spawnMarcado(-6, Z + 2, { state: 'chase' }); g.enemies.spawnMarcado(6, Z + 2, { state: 'chase' }); }, 3000);
      }
    } else if (b.state === 'fight') {
      b.yaw = Math.atan2(dx, dz); mio.root.rotation.y = b.yaw;
      const sp = (1.6 + mk * 2.2) * sdt;
      if (dist > 1.5) {
        const nx = mp.x + dx / dist * sp, nz = mp.z + dz / dist * sp;
        if (Math.hypot(nx, nz - Z) < R - 1.5) { mp.x = nx; mp.z = nz; }
        animate(mio, 'lurch', b.t * 6, 0.25, mk);
      } else {
        animate(mio, 'attack', b.t, 0.3, 0.4);
        b.cd -= sdt;
        if (b.cd <= 0) { b.cd = 1.1 - mk * 0.4; g.player.damage(16 + mk * 10); }
      }
      // teletransporte detrás de la jugadora
      b.teleT -= sdt;
      if (b.teleT <= 0 && mk > 0.3) {
        b.teleT = 7 - mk * 3;
        const back = new THREE.Vector3(0, 0, 1).applyQuaternion(g.camera.quaternion).setY(0).normalize();
        const np = p.clone().addScaledVector(back, 3.5);
        if (Math.hypot(np.x, np.z - Z) < R - 2) { mp.set(np.x, 0, np.z); sfx.staticBurst(0.4); g.renderer.u.uFear.value = 0.8; this.say('mio_t', '<b>Mio:</b> Detrás.', 'ente', 1.5); }
      }
      // invoca enemigos de vez en cuando
      this.spawnT = (this.spawnT ?? 9) - sdt;
      if (this.spawnT <= 0) {
        this.spawnT = 14 - mk * 5;
        const a = Math.random() * Math.PI * 2;
        if (Math.random() < 0.5) g.enemies.spawnSwarm(Math.cos(a) * 10, Z + Math.sin(a) * 10, 8);
        else g.enemies.spawnMarcado(Math.cos(a) * 11, Z + Math.sin(a) * 11, { state: 'chase' });
      }
      // estacas del sello (solo en la fase final)
      if (b.invuln) {
        let near = null;
        for (const s of this.stakes) if (!s.active && Math.hypot(p.x - s.pos.x, p.z - s.pos.z) < 1.6) near = s;
        this.nearStake = near;
        g.hud.prompt(near ? 'E — Activar la estaca del sello' : null);
      }
    } else if (b.state === 'down') {
      animate(mio, 'downed', b.t, 0.08);
    }
    if (this.hitFlash > 0) this.hitFlash -= dt;
  }

  onInteract() {
    const s = this.nearStake;
    if (!s || s.active) return false;
    s.active = true; s.light.intensity = 3; sfx.seal();
    const done = this.stakes.filter(x => x.active);
    // cada estaca nueva traza una línea Bresenham desde la anterior
    if (done.length >= 2) {
      const a = this.sealPts[done[done.length - 2].i], c = this.sealPts[s.i];
      bresenham(a[0], a[1], c[0], c[1], (x, y) => { this.plot(x, y); this.plot(x + 1, y); });
    }
    this.g.hud.toast(`Sello ${done.length}/3 — líneas trazadas con Bresenham`, 2.5);
    if (done.length === 3) {
      const a = this.sealPts[done[2].i], c = this.sealPts[done[0].i];
      bresenham(a[0], a[1], c[0], c[1], (x, y) => { this.plot(x, y); this.plot(x + 1, y); });
      // círculo exterior con el algoritmo de punto medio
      midpointCircle(48, 52, 40, (x, y) => this.plot(x, y, [255, 200, 60]));
      midpointCircle(48, 52, 44, (x, y) => this.plot(x, y, [255, 120, 40]));
      setTimeout(() => this.bossDown(), 3500);
      this.g.hud.subtitle('El sello se dibuja píxel a píxel: <b>Bresenham</b> para las líneas, <b>punto medio</b> para el círculo.', 5);
    }
    this.g.hud.prompt(null);
    return true;
  }

  bossDown() {
    const b = this.boss, g = this.g;
    b.state = 'down'; b.invuln = false;
    sfx.maskMorph(); sfx.bell();
    g.enemies.list.forEach(e => { if (e.alive) g.enemies.kill(e); });
    g.anomalyTotal = Math.min(12, g.anomalyTotal + 1);   // anomalía 12: el sello
    g.hud.toast('Anomalía 12 registrada: el sello rasterizado', 3);
    this.say('tsuyu2', '<b>Tsuyu:</b> …¿Me vas a contar a mí también?', 'tsuyu', 4);
    setTimeout(() => g.showChoice(), 4500);
  }
}
