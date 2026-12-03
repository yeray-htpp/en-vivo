// =====================================================================
//  weapons.js  -  Armas, munición, recarga y videocámara
//
//  Causa → efecto (requerimientos funcionales):
//   - Clic con cargador > 0  → disparo (raycast), cargador − 1, retroceso.
//   - Clic con cargador = 0  → "clic" vacío + aviso "R para recargar".
//   - R con cargador incompleto y reserva > 0 → recarga (tiempo por arma).
//   - R con reserva = 0      → aviso "Sin munición".
//   - Cambiar de arma (1/2/3) cancela la recarga en curso.
//   - Subfusil: disparo AUTOMÁTICO mientras se mantiene el clic.
//   - Escopeta: 8 perdigones por disparo con dispersión.
//   - C / clic derecho: videocámara (zoom = cambio de proyección/FOV);
//     clic con la cámara = capturar (anomalías y humo del ente).
// =====================================================================
import * as THREE from 'three';
import { instance } from './assets.js';
import { sfx } from './audio.js';

export const DEFS = {
  pistol:  { name: 'PISTOLA', slot: 1, mag: 8,  reserve: 48, max: 96,  rate: 0.18, auto: false, dmg: 1.0, pellets: 1, spread: 0.004, reload: 1.3, recoil: 0.06, sound: 'pistol', pos: [0.2, -0.2, -0.42], len: 0.24 },
  smg:     { name: 'SUBFUSIL', slot: 2, mag: 30, reserve: 120, max: 240, rate: 0.085, auto: true, dmg: 0.55, pellets: 1, spread: 0.02, reload: 1.9, recoil: 0.025, sound: 'smg', pos: [0.18, -0.2, -0.45], len: 0.5 },
  shotgun: { name: 'ESCOPETA', slot: 3, mag: 6,  reserve: 24, max: 48,  rate: 0.85, auto: false, dmg: 0.6, pellets: 8, spread: 0.07, reload: 2.4, recoil: 0.14, sound: 'shotgun', pos: [0.22, -0.24, -0.6], len: 0.85 },
};

function fitModel(src, length, extraRotY = 0) {
  const wrap = new THREE.Group();
  const model = src;
  wrap.add(model);
  let box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  if (size.x > size.z) model.rotation.y = Math.PI / 2;
  model.rotation.y += extraRotY;
  model.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(model);
  const s = length / Math.max(...box.getSize(new THREE.Vector3()).toArray());
  model.scale.multiplyScalar(s);
  model.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(model);
  model.position.sub(box.getCenter(new THREE.Vector3()));
  return wrap;
}

export class Weapons {
  constructor(camera, world, hud) {
    this.camera = camera; this.world = world; this.hud = hud;
    this.ray = new THREE.Raycaster();
    this.state = {};
    for (const [k, d] of Object.entries(DEFS)) this.state[k] = { mag: d.mag, reserve: d.reserve, unlocked: k === 'pistol' };
    this.current = 'pistol';
    this.cooldown = 0; this.reloading = 0; this.recoil = 0; this.switchT = 0;
    this.trigger = false; this.camMode = false; this.camT = 0;
    this.swayX = 0; this.swayY = 0; this.bob = 0;
    this.holder = new THREE.Group(); camera.add(this.holder);
    this.items = {};
    // pistola (Poly Haven, CC0): el cañón del modelo apunta a -X → giro
    const pistol = fitModel(instance('pistol'), DEFS.pistol.len, Math.PI);
    const smg = fitModel(world.makeSmgModel(0.5), DEFS.smg.len);
    const shotgun = fitModel(instance('shotgun'), DEFS.shotgun.len, Math.PI);
    for (const [k, obj] of Object.entries({ pistol, smg, shotgun })) {
      obj.position.set(...DEFS[k].pos);
      obj.traverse(o => { o.layers.set(1); if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; } });
      obj.visible = k === this.current;
      this.holder.add(obj); this.items[k] = obj;
    }
    // brazo/mano simple sujetando el arma
    const skin = new THREE.MeshStandardMaterial({ color: 0xd9b59c, roughness: 0.7 });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x2f4e8a, roughness: 0.9 });
    this.hand = new THREE.Group();
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.32, 4, 8), sleeve); fore.rotation.x = Math.PI / 2.3; fore.position.set(0.03, -0.09, 0.2);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), skin); palm.scale.set(0.9, 1.1, 1.2); palm.position.set(0, -0.05, 0.03);
    this.hand.add(fore, palm);
    this.hand.traverse(o => { o.layers.set(1); if (o.isMesh) o.frustumCulled = false; });
    this.holder.add(this.hand);

    // videocámara de Goto (Poly Haven, CC0)
    this.cam = fitModel(instance('camcorder'), 0.32, Math.PI / 2);
    this.cam.position.set(0.22, -0.32, -0.5);
    this.cam.traverse(o => { o.layers.set(1); if (o.isMesh) o.frustumCulled = false; });
    this.cam.visible = false;
    this.holder.add(this.cam);
    this.hasCamera = false;

    // fogonazo
    this.flashLight = new THREE.PointLight(0xffc070, 0, 9, 1.6);
    this.flashLight.layers.enableAll();
    this.flashLight.position.set(0.2, -0.1, -0.9);
    camera.add(this.flashLight);
    this.flashSprite = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22),
      new THREE.MeshBasicMaterial({ color: 0xffd28a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.flashSprite.layers.set(1); this.flashSprite.visible = false; camera.add(this.flashSprite);
    this.flashT = 0;
    this.sparks = [];
    this.sparkGeo = new THREE.SphereGeometry(0.03, 4, 3);
    this.sparkMat = new THREE.MeshBasicMaterial({ color: 0xffbb66 });
    this.bloodMat = new THREE.MeshBasicMaterial({ color: 0x1a0505 });
    this.baseFov = camera.fov;

    // callbacks que conecta main.js
    this.getTargets = () => [];     // mallas golpeables (hitboxes de enemigos, pantallas)
    this.onHit = () => {};          // (target, point, dmg)
    this.onCapture = () => {};      // (ray) → resultado
    this.onNoise = () => {};        // un disparo alerta a los enemigos cercanos
  }

  get def() { return DEFS[this.current]; }
  get st() { return this.state[this.current]; }

  unlock(kind, ammo = 0) {
    const s = this.state[kind];
    const first = !s.unlocked;
    s.unlocked = true;
    s.reserve = Math.min(DEFS[kind].max, s.reserve + ammo);
    if (first) this.select(kind);
    return first;
  }

  addAmmoAll(fraction = 0.5) {
    for (const [k, s] of Object.entries(this.state)) if (s.unlocked) s.reserve = Math.min(DEFS[k].max, s.reserve + Math.ceil(DEFS[k].mag * fraction));
  }

  select(kind) {
    if (!this.state[kind].unlocked || kind === this.current) return;
    if (this.camMode) this.toggleCamera(false);
    this.items[this.current].visible = false;
    this.current = kind;
    this.items[kind].visible = true;
    this.reloading = 0;               // causa → efecto: cambiar cancela la recarga
    this.switchT = 1;
    sfx.swap();
  }

  toggleCamera(on = !this.camMode) {
    if (!this.hasCamera) { this.hud.toast('Aún no tienes la videocámara'); return; }
    this.camMode = on;
    this.reloading = 0;
    on ? sfx.camOn() : sfx.camOff();
    this.hud.setViewfinder(on);
  }

  reload() {
    if (this.camMode) return;
    const d = this.def, s = this.st;
    if (this.reloading > 0) return;
    if (s.mag >= d.mag) { this.hud.toast('Cargador lleno'); return; }
    if (s.reserve <= 0) { this.hud.toast('Sin munición de reserva'); sfx.empty(); return; }
    this.reloading = d.reload;
    sfx.reloadOut();
  }

  finishReload() {
    const d = this.def, s = this.st;
    const need = d.mag - s.mag;
    const take = Math.min(need, s.reserve);
    s.mag += take; s.reserve -= take;
    this.current === 'shotgun' ? sfx.pump() : sfx.reloadIn();
  }

  // ---- disparo ------------------------------------------------------
  tryFire() {
    if (this.camMode) { this.capture(); return; }
    if (this.cooldown > 0 || this.reloading > 0 || this.switchT > 0.5) return;
    const d = this.def, s = this.st;
    if (s.mag <= 0) {
      sfx.empty();
      this.hud.toast(s.reserve > 0 ? 'Cargador vacío — pulsa R' : 'Sin munición');
      this.cooldown = 0.25;
      if (s.reserve > 0 && this.autoReload) this.reload();
      return;
    }
    s.mag--;
    this.cooldown = d.rate;
    this.recoil = Math.min(1.2, this.recoil + d.recoil * 8);
    this.flashT = 0.06;
    sfx[d.sound]();
    this.onNoise(this.camera.position, 22);
    for (let i = 0; i < d.pellets; i++) this.castShot(d);
    if (s.mag === 0 && s.reserve > 0) this.hud.toast('R para recargar');
  }

  castShot(d) {
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    dir.x += (Math.random() - 0.5) * d.spread * 2 * (1 + this.recoil * 0.5);
    dir.y += (Math.random() - 0.5) * d.spread * 2 * (1 + this.recoil * 0.5);
    dir.z += (Math.random() - 0.5) * d.spread * 2;
    dir.normalize();
    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    this.ray.set(origin, dir);
    this.ray.far = 60;
    // pared más cercana (intersección rayo-AABB contra los colisionadores)
    const wallDist = this.rayWalls(origin, dir);
    const hits = this.ray.intersectObjects(this.getTargets(), false);
    const hit = hits.find(h => h.distance < wallDist);
    if (hit) {
      this.onHit(hit.object, hit.point, d.dmg);
      this.spawnSpark(hit.point, true);
    } else if (wallDist < 60) {
      const p = origin.clone().addScaledVector(dir, wallDist - 0.02);
      this.spawnSpark(p, false);
      sfx.hitWall();
    }
  }

  rayWalls(o, d) {
    let best = 60;
    // suelo (y = 0) y techo (y = 4 en el pasillo)
    if (d.y < 0) best = Math.min(best, -o.y / d.y);
    if (d.y > 0) best = Math.min(best, (4 - o.y) / d.y);
    for (const c of this.world.activeColliders()) {
      if (c.dead || c.low) continue;
      const inv = [1 / d.x, 1 / d.z];
      let t1 = (c.minX - o.x) * inv[0], t2 = (c.maxX - o.x) * inv[0];
      let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
      t1 = (c.minZ - o.z) * inv[1]; t2 = (c.maxZ - o.z) * inv[1];
      tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
      if (tmax >= Math.max(tmin, 0) && tmin < best && tmin > 0) {
        const y = o.y + d.y * tmin;
        if (y < 4.2) best = tmin;
      }
    }
    return best;
  }

  spawnSpark(p, flesh) {
    const m = new THREE.Mesh(this.sparkGeo, flesh ? this.bloodMat : this.sparkMat);
    m.position.copy(p); this.world.scene.add(m);
    this.sparks.push({ m, t: flesh ? 0.25 : 0.12 });
  }

  // ---- videocámara: captura ------------------------------------------
  capture() {
    if (this.cooldown > 0) return;
    this.cooldown = 0.6;
    sfx.shutter();
    this.hud.flashCapture();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    this.onCapture(origin, dir, this.rayWalls(origin, dir));
  }

  update(dt, mouseDX = 0, mouseDY = 0) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.switchT = Math.max(0, this.switchT - dt * 3);
    this.recoil = Math.max(0, this.recoil - dt * 5);
    if (this.reloading > 0) { this.reloading -= dt; if (this.reloading <= 0) { this.reloading = 0; this.finishReload(); } }
    if (this.trigger && this.def.auto && !this.camMode) this.tryFire();

    // animaciones del arma (retroceso, recarga, cambio, balanceo)
    this.swayX += (-mouseDX * 0.0006 - this.swayX) * Math.min(1, dt * 8);
    this.swayY += (mouseDY * 0.0006 - this.swayY) * Math.min(1, dt * 8);
    const obj = this.items[this.current];
    const d = this.def;
    const rl = this.reloading > 0 ? Math.sin(Math.min(1, (d.reload - this.reloading) / d.reload) * Math.PI) : 0;
    const camK = this.camT;
    obj.position.set(d.pos[0] + this.swayX, d.pos[1] + this.swayY - this.switchT * 0.3 - rl * 0.18 - camK * 0.5 + Math.sin(this.bob * 2) * 0.008, d.pos[2] + this.recoil * 0.05);
    obj.rotation.set(this.recoil * 0.35 + rl * 0.9, rl * 0.5, -rl * 0.6);
    this.hand.position.copy(obj.position).add(new THREE.Vector3(0, -0.02, 0.06));
    this.hand.visible = !this.camMode || camK < 0.5;
    // videocámara: sube al centro y cierra el FOV (zoom)
    this.camT += ((this.camMode ? 1 : 0) - this.camT) * Math.min(1, dt * 7);
    this.cam.visible = this.camT > 0.05;
    this.cam.position.set(0.22 - this.camT * 0.22, -0.55 + this.camT * 0.27, -0.5 + this.camT * 0.18);
    const targetFov = this.baseFov * (1 - this.camT * 0.35) * (this.fovMul || 1);
    if (Math.abs(this.camera.fov - targetFov) > 0.01) { this.camera.fov = targetFov; this.camera.updateProjectionMatrix(); }

    this.flashT -= dt;
    const fl = this.flashT > 0;
    this.flashLight.intensity = fl ? 9 : 0;
    this.flashSprite.visible = fl;
    if (fl) {
      const tip = new THREE.Vector3(d.pos[0], d.pos[1] + 0.03, d.pos[2] - d.len * 0.6);
      this.flashSprite.position.copy(tip); this.flashSprite.rotation.z = Math.random() * 6;
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]; s.t -= dt;
      if (s.t <= 0) { this.world.scene.remove(s.m); this.sparks.splice(i, 1); }
    }
  }
}
