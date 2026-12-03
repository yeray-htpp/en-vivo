// =====================================================================
//  enemies.js  -  El ente y sus enemigos
//
//  MARCADO  : persona poseída. Repite su rutina hasta que te ve; luego
//             te persigue a espasmos. Con suficiente daño cae DERRIBADO
//             y el ente sale de su cuerpo como humo negro.
//  HUMO     : tienes 3 s para grabarlo con la videocámara (sellarlo) o
//             lanzarle un ofuda. Si no, busca otro cuerpo:
//               - un cuerpo derribado o un maniquí → se levanta otro enemigo
//               - un MARCADO vivo → los dos cuerpos se FUSIONAN
//  MANIQUÍ  : tsukumogami. Solo se mueve cuando NO está en el campo de
//             visión de la cámara (prueba de frustum).
//  SHIKIGAMI: muñecos de papel en enjambre (instanced mesh).
//  FUSIONADO: dos cuerpos unidos; más grande, más lento, mucha vida.
//
//  Máquina de estados: idle → chase → attack → downed → (sealed | possessed)
// =====================================================================
import * as THREE from 'three';
import { buildHuman, animate, flinch, OUTFITS } from './characters.js';
import { collides } from './mall.js';
import { sfx } from './audio.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const _frustum = new THREE.Frustum(), _pm = new THREE.Matrix4();
const ROUTINES = ['bow', 'scan', 'phone', 'sway'];

// ---------------------------------------------------------------------
//  Movimiento con rodeo: si el camino directo está bloqueado (puestos,
//  mostradores, columnas) prueba direcciones girando hacia un lado y
//  mantiene ese lado un rato para no quedarse temblando contra el obstáculo.
// ---------------------------------------------------------------------
const DETOUR = [0, 0.5, 1.0, 1.5, 2.0, 2.6];
function steer(e, cols, ux, uz, step, rad, dt) {
  const p = e.root.position;
  if (collides(cols, p.x, p.z, rad)) { p.x += ux * step; p.z += uz * step; return; }   // nació dentro de algo: que salga
  e.detourT = Math.max(0, e.detourT - dt);
  for (const a of DETOUR) {
    for (const side of a === 0 ? [1] : [e.detour, -e.detour]) {
      const c = Math.cos(a * side), s = Math.sin(a * side);
      const vx = ux * c - uz * s, vz = ux * s + uz * c;
      if (!collides(cols, p.x + vx * step, p.z + vz * step, rad)) {
        p.x += vx * step; p.z += vz * step;
        if (a > 0) { e.detour = side; e.detourT = 0.8; }
        else if (e.detourT <= 0) e.detour = Math.random() < 0.5 ? 1 : -1;
        return;
      }
    }
  }
}

// ---------------------------------------------------------------------
//  Campo de flujo (flow field) para que los enemigos no se atasquen
//  El suelo se divide en celdas de 0,5 m; las que chocan con algún
//  colisionador quedan bloqueadas. Cada 0,3 s un BFS (búsqueda en anchura)
//  parte de la celda de la jugadora y guarda en cada celda su distancia
//  en pasos. Un enemigo solo tiene que moverse hacia la celda vecina con
//  menor distancia: así rodea puestos, escaparates y muebles y encuentra
//  la puerta de las tiendas. ~10 000 celdas → menos de 1 ms por BFS.
// ---------------------------------------------------------------------
const NAV = { x0: -12.5, z0: -100, cs: 0.5, nx: 50, nz: 212 };
const NB8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
class FlowField {
  constructor() {
    const n = NAV.nx * NAV.nz;
    this.blocked = new Uint8Array(n); this.dist = new Uint16Array(n); this.queue = new Int32Array(n);
    this.sig = ''; this.t = 0; this.ok = false;
  }
  cell(x, z) {
    const i = Math.floor((x - NAV.x0) / NAV.cs), k = Math.floor((z - NAV.z0) / NAV.cs);
    return (i < 0 || k < 0 || i >= NAV.nx || k >= NAV.nz) ? -1 : k * NAV.nx + i;
  }
  rebuild(cols) {
    for (let k = 0; k < NAV.nz; k++) for (let i = 0; i < NAV.nx; i++)
      this.blocked[k * NAV.nx + i] = collides(cols, NAV.x0 + (i + 0.5) * NAV.cs, NAV.z0 + (k + 0.5) * NAV.cs, 0.32) ? 1 : 0;
  }
  update(dt, cols, px, pz) {
    let dead = 0; for (const c of cols) if (c.dead) dead++;
    const sig = cols.length + ':' + dead;
    if (sig !== this.sig) { this.sig = sig; this.rebuild(cols); this.t = 0; }
    this.t -= dt; if (this.t > 0) return; this.t = 0.3;
    // BFS desde la celda de la jugadora (si está "dentro" de algo, desde una vecina libre)
    let start = this.cell(px, pz);
    this.ok = false; if (start < 0) return;
    if (this.blocked[start]) {
      const si = start % NAV.nx, sk = (start / NAV.nx) | 0; start = -1;
      for (const [a, b] of NB8) {
        const i = si + a, k = sk + b, j = k * NAV.nx + i;
        if (i >= 0 && i < NAV.nx && k >= 0 && k < NAV.nz && !this.blocked[j]) { start = j; break; }
      }
      if (start < 0) return;
    }
    const D = this.dist, Q = this.queue, B = this.blocked, W = NAV.nx; D.fill(65535);
    let h = 0, t = 0; D[start] = 0; Q[t++] = start;
    while (h < t) {
      const c = Q[h++], ci = c % W, ck = (c / W) | 0, nd = D[c] + 1;
      if (ci > 0 && !B[c - 1] && D[c - 1] > nd) { D[c - 1] = nd; Q[t++] = c - 1; }
      if (ci < W - 1 && !B[c + 1] && D[c + 1] > nd) { D[c + 1] = nd; Q[t++] = c + 1; }
      if (ck > 0 && !B[c - W] && D[c - W] > nd) { D[c - W] = nd; Q[t++] = c - W; }
      if (ck < NAV.nz - 1 && !B[c + W] && D[c + W] > nd) { D[c + W] = nd; Q[t++] = c + W; }
    }
    this.ok = true;
  }
  // dirección hacia la celda vecina más cercana a la jugadora (null → ir en línea recta)
  dir(x, z, out) {
    if (!this.ok) return null;
    const c = this.cell(x, z); if (c < 0) return null;
    const ci = c % NAV.nx, ck = (c / NAV.nx) | 0;
    let best = this.blocked[c] ? 65535 : this.dist[c], bi = -1, bk = -1;
    for (const [a, b] of NB8) {
      const i = ci + a, k = ck + b;
      if (i < 0 || k < 0 || i >= NAV.nx || k >= NAV.nz) continue;
      const j = k * NAV.nx + i;
      if (this.blocked[j]) continue;
      if (a && b && (this.blocked[ck * NAV.nx + i] || this.blocked[k * NAV.nx + ci])) continue;   // no cortar esquinas
      if (this.dist[j] < best) { best = this.dist[j]; bi = i; bk = k; }
    }
    if (bi < 0) return null;
    const tx = NAV.x0 + (bi + 0.5) * NAV.cs - x, tz = NAV.z0 + (bk + 0.5) * NAV.cs - z, d = Math.hypot(tx, tz) || 1;
    out.x = tx / d; out.z = tz / d; return out;
  }
}
const _nav = { x: 0, z: 0 };

export class Enemies {
  constructor(scene, world, player, hud) {
    this.scene = scene; this.world = world; this.player = player; this.hud = hud;
    this.list = [];
    this.smokes = [];
    this.hitboxes = [];
    this.timeScale = 1;          // cámara lenta
    this.onKill = () => {};
    this.onSeal = () => {};
    this.onFusion = () => {};
    // DoubleSide: si el enemigo está encima de la jugadora, la cámara queda DENTRO de la caja de impacto;
    // con una sola cara el rayo del disparo no la tocaba y era imposible matar al enjambre de cerca.
    this.boxMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
    this.flow = new FlowField();
    this.smokeTex = this.makeSmokeTex();
    this.paper = this.makePaperSwarmAssets();
  }

  makeSmokeTex() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grd.addColorStop(0, 'rgba(0,0,0,1)'); grd.addColorStop(0.5, 'rgba(10,0,0,0.6)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  // ---------------------------------------------------------------- creación
  hitbox(e, w, h, d, y, part = 'body') {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.boxMat);
    b.position.y = y; b.userData.enemy = e; b.userData.part = part;
    e.root.add(b); this.hitboxes.push(b);
    return b;
  }

  spawnMarcado(x, z, opts = {}) {
    const outfit = opts.outfit || OUTFITS[Math.floor(Math.random() * OUTFITS.length)];
    const rig = opts.rig || buildHuman({ ...outfit, mark: true, scale: 0.95 + Math.random() * 0.1 });
    const e = this.base('marcado', rig, x, z, {
      hp: opts.hp ?? 4, speed: opts.speed ?? (3.0 + Math.random() * 0.8), dmg: 14, range: opts.range ?? 13,
      routine: opts.routine || ROUTINES[Math.floor(Math.random() * ROUTINES.length)],
      state: opts.state || 'idle', outfit,
    });
    this.hitbox(e, 0.55, 1.2, 0.45, 0.85);
    this.hitbox(e, 0.3, 0.3, 0.3, 1.62, 'head');
    return e;
  }

  spawnManiqui(rig) {
    const p = rig.root.position;
    const e = this.base('maniqui', rig, p.x, p.z, { hp: 5, speed: 6.5, dmg: 18, range: 14, state: 'frozen' });
    e.yaw = rig.root.rotation.y;
    this.hitbox(e, 0.5, 1.2, 0.4, 0.85);
    this.hitbox(e, 0.3, 0.3, 0.3, 1.62, 'head');
    return e;
  }

  spawnFusion(x, z, rigA, rigB) {
    // Fusión: el cuerpo A se agranda y el B queda unido a su espalda, girado
    const root = new THREE.Group();
    rigA.root.position.set(0, 0, 0); rigA.root.rotation.set(0, 0, 0);
    rigB.root.position.set(0, 0.55, -0.25); rigB.root.rotation.set(0.5, Math.PI, 0.2);
    rigA.root.scale.setScalar(1.25); rigB.root.scale.setScalar(1.05);
    root.add(rigA.root); root.add(rigB.root);
    const rig = { root, joints: rigA.joints, cur: rigA.cur, phase: 0, skull: rigA.skull, partner: rigB };
    const e = this.base('fusion', rig, x, z, { hp: 14, speed: 2.3, dmg: 30, range: 30, state: 'chase' });
    this.hitbox(e, 0.8, 1.7, 0.8, 1.05);
    this.hitbox(e, 0.4, 0.4, 0.4, 2.05, 'head');
    sfx.fusion(this.rel(root.position));
    this.onFusion(e);
    return e;
  }

  spawnSwarm(x, z, n = 10) {
    const e = this.base('shikigami', { root: new THREE.Group(), joints: {}, cur: {} }, x, z, { hp: n, speed: 3.0, dmg: 5, range: 16, state: 'chase' });
    const mesh = new THREE.InstancedMesh(this.paper.geo, this.paper.mat, n);
    mesh.frustumCulled = false;
    e.root.add(mesh); e.inst = mesh; e.count = n;
    e.dolls = Array.from({ length: n }, () => ({ o: new THREE.Vector3((Math.random() - 0.5) * 2, 1 + Math.random() * 1.2, (Math.random() - 0.5) * 2), ph: Math.random() * 6, alive: true }));
    this.hitbox(e, 1.6, 1.4, 1.6, 1.4);
    return e;
  }

  makePaperSwarmAssets() {
    // muñeco de papel katashiro: silueta plana
    const s = new THREE.Shape();
    s.moveTo(0, 0.18); s.lineTo(0.05, 0.12); s.lineTo(0.12, 0.08); s.lineTo(0.06, 0.04); s.lineTo(0.07, -0.16);
    s.lineTo(0, -0.1); s.lineTo(-0.07, -0.16); s.lineTo(-0.06, 0.04); s.lineTo(-0.12, 0.08); s.lineTo(-0.05, 0.12); s.lineTo(0, 0.18);
    const geo = new THREE.ShapeGeometry(s);
    const mat = new THREE.MeshStandardMaterial({ color: 0xf0ead8, side: THREE.DoubleSide, roughness: 0.9, emissive: 0x221100, emissiveIntensity: 0.3 });
    return { geo, mat };
  }

  base(kind, rig, x, z, o) {
    const e = {
      kind, rig, root: rig.root, hp: o.hp, maxHp: o.hp, speed: o.speed, dmg: o.dmg, range: o.range,
      state: o.state, routine: o.routine, outfit: o.outfit, t: Math.random() * 10, attackCD: 0, hitFlash: 0,
      yaw: Math.random() * Math.PI * 2, alive: true, downedT: 0, twitch: 0.3,
      home: { x, z }, detour: Math.random() < 0.5 ? 1 : -1, detourT: 0,
    };
    rig.root.position.set(x, 0, z);
    if (!rig.root.parent) this.scene.add(rig.root);
    this.list.push(e);
    return e;
  }

  // hacia dónde caminar: cerca → directo; si no, siguiendo el campo de flujo
  navDir(p, dx, dz, dist) {
    if (dist > 2.2) { const f = this.flow.dir(p.x, p.z, _nav); if (f) return f; }
    _nav.x = dx / (dist || 1); _nav.z = dz / (dist || 1); return _nav;
  }

  rel(p) { // posición relativa al oyente para el sonido 3D
    const cam = this.player.camera;
    _v.copy(p).sub(cam.position).applyQuaternion(cam.quaternion.clone().invert());
    return { x: _v.x, y: _v.y, z: _v.z };
  }

  alert(pos, radius) {
    for (const e of this.list) {
      if (!e.alive || e.state !== 'idle') continue;
      if (e.root.position.distanceTo(pos) < radius) { e.state = 'chase'; sfx.shriek(this.rel(e.root.position)); }
    }
  }

  // ---------------------------------------------------------------- daño
  damage(e, dmg, part) {
    if (!e.alive || e.state === 'downed') return;
    const mult = part === 'head' ? 2 : 1;
    if (e.kind === 'shikigami') {
      // cada impacto destruye 1–2 muñecos
      let kill = Math.max(1, Math.round(dmg * 2));
      for (const d of e.dolls) if (d.alive && kill > 0) { d.alive = false; kill--; e.count--; }
      sfx.paper(this.rel(e.root.position));
      if (e.count <= 0) this.kill(e);
      return;
    }
    e.hp -= dmg * mult;
    e.hitFlash = 0.15;
    e.stagger = 0.18;
    if (e.state === 'idle' || e.state === 'frozen') e.state = 'chase';
    sfx.hitFlesh(this.rel(e.root.position));
    if (e.hp <= 0) {
      if (e.kind === 'marcado' || e.kind === 'fusion') this.down(e);
      else this.kill(e);
    }
  }

  down(e) {
    e.state = 'downed'; e.downedT = 0;
    sfx.growl(this.rel(e.root.position));
    // el ente sale del cuerpo
    const p = e.root.position.clone();
    this.spawnSmoke(p, e);
  }

  kill(e) {
    e.alive = false; e.state = 'dead';
    if (e.kind === 'maniqui') {
      // el maniquí se desarma
      e.root.rotation.x = -Math.PI / 2; e.root.position.y = 0.15;
      sfx.creak(this.rel(e.root.position));
    } else this.scene.remove(e.root);
    this.removeHitboxes(e);
    this.onKill(e);
  }

  removeHitboxes(e) {
    this.hitboxes = this.hitboxes.filter(b => b.userData.enemy !== e);
  }

  // ---------------------------------------------------------------- humo / exorcismo
  spawnSmoke(pos, fromBody) {
    const g = new THREE.Group();
    g.position.copy(pos).setY(0.6);
    const mat = new THREE.SpriteMaterial({ map: this.smokeTex, transparent: true, depthWrite: false, opacity: 0.9 });
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Sprite(mat);
      s.scale.setScalar(0.6 + Math.random() * 0.6);
      s.position.set((Math.random() - 0.5) * 0.5, Math.random() * 1.2, (Math.random() - 0.5) * 0.5);
      s.userData.ph = Math.random() * 6;
      g.add(s);
    }
    const eyes = new THREE.PointLight(0xff1010, 1.5, 3, 2); eyes.position.y = 1; g.add(eyes);
    // hitbox para capturar con la cámara / ofuda
    const hb = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.8, 1.0), this.boxMat);
    hb.position.y = 0.6; g.add(hb);
    this.scene.add(g);
    const sm = { g, hb, from: fromBody, t: 0, life: 3.0, state: 'rising', target: null, mat };
    hb.userData.smoke = sm;
    this.smokes.push(sm);
    sfx.smoke(this.rel(g.position));
    this.hud.smokeWarning(true);
    return sm;
  }

  seal(sm) {
    if (sm.state === 'gone') return;
    sm.state = 'gone';
    sfx.seal(this.rel(sm.g.position));
    this.scene.remove(sm.g);
    this.smokes = this.smokes.filter(s => s !== sm);
    // la persona queda libre (inconsciente): ya no es enemigo
    if (sm.from) { sm.from.alive = false; sm.from.state = 'freed'; this.removeHitboxes(sm.from); }
    this.onSeal(sm);
    if (!this.smokes.length) this.hud.smokeWarning(false);
  }

  findHost(sm) {
    const p = sm.g.position;
    let best = null, bd = 18;
    // 1) un marcado vivo → fusión
    for (const e of this.list) {
      if (!e.alive || e === sm.from || e.kind !== 'marcado' || e.state === 'downed') continue;
      const d = e.root.position.distanceTo(p);
      if (d < bd) { bd = d; best = { type: 'fuse', e }; }
    }
    if (best) return best;            // la fusión tiene prioridad (regla del juego)
    // 2) cuerpos libres y maniquíes cercanos
    for (const b of this.world.bodies) {
      if (!b.alive) continue;
      const d = b.rig.root.position.distanceTo(p);
      if (d < bd) { bd = d; best = { type: 'body', b }; }
    }
    for (const e of this.list) {
      if (e.state !== 'freed' || e === sm.from) continue;
      const d = e.root.position.distanceTo(p);
      if (d < bd) { bd = d; best = { type: 'freed', e }; }
    }
    // 3) si no hay nada, vuelve a su propio cuerpo
    if (!best && sm.from) best = { type: 'self', e: sm.from };
    return best;
  }

  possess(sm, host) {
    this.scene.remove(sm.g);
    this.smokes = this.smokes.filter(s => s !== sm);
    if (!this.smokes.length) this.hud.smokeWarning(false);
    const from = sm.from;
    if (from && from.state === 'downed') { from.alive = false; from.state = 'husk'; this.removeHitboxes(from); this.scene.remove(from.root); }
    if (!host) return;
    sfx.possess(this.rel(sm.g.position));
    if (host.type === 'fuse') {
      const e = host.e; const pos = e.root.position.clone();
      e.alive = false; this.removeHitboxes(e);
      this.scene.remove(e.root);
      const rigB = from ? from.rig : buildHuman({ ...OUTFITS[0], mark: true });
      this.spawnFusion(pos.x, pos.z, e.rig, rigB);
      this.hud.toast('¡Se FUSIONARON dos cuerpos!', 2.5);
    } else if (host.type === 'body') {
      host.b.alive = false;
      if (host.b.kind === 'maniqui') { const m = this.spawnManiqui(host.b.rig); m.state = 'chase'; }
      else this.spawnMarcado(host.b.rig.root.position.x, host.b.rig.root.position.z, { rig: host.b.rig, state: 'chase' });
      this.hud.toast('El ente poseyó otro cuerpo', 2);
    } else if (host.type === 'freed' || host.type === 'self') {
      const e = host.e; const p = e.root.position;
      this.scene.remove(e.root);
      const n = this.spawnMarcado(p.x, p.z, { outfit: e.outfit, state: 'chase', hp: 5 });
      n.root.rotation.y = e.root.rotation.y;
    }
  }

  // ---------------------------------------------------------------- actualización
  update(dt, camera, t) {
    const sdt = dt * this.timeScale;
    const ppos = this.player.pos;
    camera.updateMatrixWorld();
    _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pm);
    let nearest = 99;
    const cols = this.world.activeColliders();
    this.flow.update(dt, cols, ppos.x, ppos.z);

    for (const e of this.list) {
      if (!e.alive && e.state !== 'downed') continue;
      e.t += sdt;
      e.attackCD = Math.max(0, e.attackCD - sdt);
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.stagger = Math.max(0, (e.stagger || 0) - sdt);
      const p = e.root.position;
      const dx = ppos.x - p.x, dz = ppos.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (e.state !== 'downed' && e.state !== 'freed') nearest = Math.min(nearest, dist);

      switch (e.kind) {
        case 'marcado': case 'fusion': this.updateHumanoid(e, sdt, dist, dx, dz, cols); break;
        case 'maniqui': this.updateManiqui(e, sdt, dist, dx, dz, cols); break;
        case 'shikigami': this.updateSwarm(e, sdt, dist, dx, dz, t); break;
      }
      // retroceso al recibir el disparo, sumado a la pose de este frame
      if (e.hitFlash > 0 && e.rig.joints && e.state !== 'downed' && e.state !== 'freed') flinch(e.rig, e.hitFlash / 0.15);
    }

    // humo: se eleva, cuenta atrás de 3 s, luego busca huésped y vuela hacia él
    for (const sm of [...this.smokes]) {
      sm.t += sdt;
      sm.g.children.forEach(s => { if (s.isSprite) { s.userData.ph += sdt * 2; s.position.y += Math.sin(s.userData.ph) * 0.01; s.material.rotation += sdt; } });
      if (sm.state === 'rising') {
        sm.g.position.y = Math.min(1.2, sm.g.position.y + sdt * 0.4);
        this.hud.smokeTimer(Math.max(0, sm.life - sm.t) / sm.life);
        if (sm.t >= sm.life) { sm.state = 'seeking'; sm.target = this.findHost(sm); if (!sm.target) this.possess(sm, null); }
      } else if (sm.state === 'seeking') {
        const tp = sm.target.e ? sm.target.e.root.position : sm.target.b.rig.root.position;
        _v2.copy(tp).setY(1); _v.copy(_v2).sub(sm.g.position);
        const d = _v.length();
        if (d < 0.5) this.possess(sm, sm.target);
        else sm.g.position.addScaledVector(_v.normalize(), Math.min(d, sdt * 6));
      }
    }
    this.nearest = nearest;
    return nearest;
  }

  updateHumanoid(e, dt, dist, dx, dz, cols) {
    const r = e.rig, p = e.root.position;
    if (e.state === 'downed') {
      e.downedT += dt;
      animate(r, 'downed', e.downedT, 0.3);              // caída con gravedad (t = segundos en el suelo)
      if (r.partner) animate(r.partner, 'downed', e.downedT, 0.3);
      return;
    }
    if (e.state === 'freed') { animate(r, 'downed', 9, 0.1); return; }
    if (e.state === 'idle') {
      animate(r, e.routine, e.t * 2, 0.12, 0.15);
      if (Math.random() < dt * 0.15) sfx.mutter(this.rel(p));
      // te detecta si estás cerca y a la vista (o si corres muy cerca)
      if (e.calmT > 0) { e.calmT -= dt; return; }           // recién reaparecida la jugadora: no la ven
      if (dist < e.range && (this.canSee(e, dist) || (dist < 4 && this.player.running))) { e.state = 'chase'; sfx.shriek(this.rel(p)); }
      return;
    }
    // persecución con espasmos
    const nv = this.navDir(p, dx, dz, dist);           // hacia la jugadora, o hacia la puerta de la tienda
    const yawT = dist > 1.25 ? Math.atan2(nv.x, nv.z) : Math.atan2(dx, dz);
    e.yaw = lerpAngle(e.yaw, yawT, Math.min(1, dt * 6));
    e.root.rotation.y = e.yaw;
    const stag = e.stagger > 0 ? 0.1 : 1;
    if (dist > 1.25) {
      const jerk = 0.65 + 0.7 * Math.max(0, Math.sin(e.t * 9 + e.t * 3.7));
      const sp = e.speed * jerk * stag;
      steer(e, cols, nv.x, nv.z, sp * dt, e.kind === 'fusion' ? 0.55 : 0.3, dt);
      animate(r, e.crawl ? 'crawl' : 'lurch', e.t * (e.kind === 'fusion' ? 5 : 8), 0.3, 0.6);
      if (r.partner) animate(r.partner, 'attack', e.t * 4, 0.2, 0.8);
      if (Math.random() < dt * 0.4) sfx.growl(this.rel(p));
    } else {
      animate(r, e.crawl ? 'crawl' : 'attack', e.t * (e.crawl ? 8 : 1), 0.3, 0.4);
      if (r.partner) animate(r.partner, 'attack', e.t * 1.3, 0.3, 0.8);
      if (e.attackCD <= 0) { e.attackCD = e.kind === 'fusion' ? 1.4 : 1.0; this.player.damage(e.dmg, e); }
    }
  }

  updateManiqui(e, dt, dist, dx, dz, cols) {
    if (e.state === 'frozen' || e.state === 'dead') return;
    // ¿la cámara lo está viendo? (frustum + un poco de margen)
    const seen = _frustum.intersectsObject(e.rig.skull) && this.lineOfSight(e.root.position, 0.3);
    const p = e.root.position;
    if (!seen && dist > 1.2) {
      const nv = this.navDir(p, dx, dz, dist);
      steer(e, cols, nv.x, nv.z, e.speed * dt, 0.3, dt);
      e.root.rotation.y = Math.atan2(nv.x, nv.z);
      e.movedUnseen = true;
      // pose distinta cada vez que "se congela"
      animate(e.rig, Math.floor(e.t * 3) % 2 ? 'attack' : 'lurch', e.t * 6, 1);
    } else if (seen && e.movedUnseen) {
      e.movedUnseen = false;
      if (Math.random() < 0.5) sfx.creak(this.rel(p));
    }
    if (dist < 1.3 && !seen && e.attackCD <= 0) { e.attackCD = 1.1; this.player.damage(e.dmg, e); }
  }

  updateSwarm(e, dt, dist, dx, dz, t) {
    const p = e.root.position;
    // se queda revoloteando delante (a ~1,4 m), no encima: así se ve y se le puede disparar
    if (dist > 1.4) { p.x += dx / dist * e.speed * dt; p.z += dz / dist * e.speed * dt; }
    if (dist < 1.9 && e.attackCD <= 0) { e.attackCD = 0.9; this.player.damage(e.dmg, e); sfx.paper(this.rel(p)); }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
    let i = 0;
    for (const d of e.dolls) {
      d.ph += dt * 4;
      const pos = new THREE.Vector3(d.o.x + Math.sin(d.ph) * 0.6, d.o.y + Math.sin(d.ph * 1.7) * 0.3, d.o.z + Math.cos(d.ph * 1.2) * 0.6);
      q.setFromEuler(new THREE.Euler(Math.sin(d.ph * 3) * 0.6, d.ph, 0));
      s.setScalar(d.alive ? 1.6 : 0);
      m.compose(pos, q, s);
      e.inst.setMatrixAt(i++, m);
    }
    e.inst.instanceMatrix.needsUpdate = true;
    if (Math.random() < dt * 2) sfx.paper(this.rel(p));
  }

  canSee(e, dist) {
    const cam = this.player.camera;
    _v.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
    _v2.set(cam.position.x - e.root.position.x, 0, cam.position.z - e.root.position.z).normalize();
    return _v.dot(_v2) > 0.2 && this.lineOfSight(e.root.position, 0);
  }

  lineOfSight(from, pad) {
    const to = this.player.pos;
    const steps = Math.ceil(from.distanceTo(to) / 0.8);
    const cols = this.world.activeColliders();
    for (let i = 1; i < steps; i++) {
      const k = i / steps;
      const x = from.x + (to.x - from.x) * k, z = from.z + (to.z - from.z) * k;
      for (const c of cols) if (!c.low && !c.fire && x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad) return false;
    }
    return true;
  }

  clear() {
    for (const e of this.list) { e.alive = false; this.scene.remove(e.root); }
    for (const s of this.smokes) this.scene.remove(s.g);
    this.list = []; this.smokes = []; this.hitboxes = [];
  }
  get aliveCount() { return this.list.filter(e => e.alive && e.state !== 'downed').length; }
}

export function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
