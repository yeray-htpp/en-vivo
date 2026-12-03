// =====================================================================
//  player.js  -  Kaede: cámara en primera persona, movimiento, salud
//
//  Mouse → orientación (PointerLockControls). WASD → movimiento con
//  colisión por eje contra cajas AABB. Shift → correr (estamina).
//  Linterna (SpotLight con sombra) unida a la cámara.
//  Causa → efecto: daño → baja la salud y la imagen se tiñe; salud 0 →
//  "SEÑAL PERDIDA".
// =====================================================================
import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { collides } from './mall.js';
import { sfx } from './audio.js';

export const EYE = 1.62;
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

export class Player {
  constructor(camera, dom, world) {
    this.camera = camera;
    this.world = world;
    this.controls = new PointerLockControls(camera, dom);
    this.controls.pointerSpeed = 0.9;
    this.keys = {};
    this.speed = 4.2;
    this.radius = 0.32;
    this.maxHealth = 100;
    this.health = 100;
    this.stamina = 1;
    this.exhausted = false;
    this.bobT = 0; this.stepT = 0;
    this.shake = 0;          // temblor de cámara (golpes, explosiones)
    this.hurtT = 0;
    this.frozen = false;     // cinemáticas
    this.vel = new THREE.Vector3();
    addEventListener('keydown', e => { this.keys[e.code] = true; });
    addEventListener('keyup', e => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; });

    // Linterna: SpotLight con sombra (la luz principal del juego)
    this.flash = new THREE.SpotLight(0xfff4e0, 26, 30, 0.48, 0.55, 1.5);
    this.flash.castShadow = true;
    this.flash.shadow.mapSize.set(512, 512);
    this.flash.shadow.camera.near = 0.2; this.flash.shadow.camera.far = 14;   // sombras solo cerca (rendimiento)
    this.flash.shadow.bias = -0.0005;
    this.flash.position.set(0.25, -0.15, 0.1);
    this.flash.target.position.set(0, -0.2, -3);
    camera.add(this.flash); camera.add(this.flash.target);
    this.flashOn = true;
    // luz de relleno muy suave para que las manos/armas se vean (capa 1)
    const fill = new THREE.PointLight(0xfff0dd, 1.0, 2.5, 1.5);
    fill.position.set(0.3, 0.2, 0.3); fill.layers.set(1); camera.add(fill);
  }

  get pos() { return this.camera.position; }

  spawn(x, z, yaw = 0) {
    this.camera.position.set(x, EYE, z);
    this.camera.rotation.set(0, yaw, 0, 'YXZ');
    this.health = this.maxHealth;
  }

  damage(n, from) {
    if (this.dead || this.godMode || this.invulnT > 0) return;
    this.health = Math.max(0, this.health - n);
    this.hurtT = 1;
    this.shake = Math.max(this.shake, 0.35);
    sfx.hurt();
    if (this.health <= 0) this.dead = true;
  }

  heal(n) { this.health = Math.min(this.maxHealth, this.health + n); }

  update(dt, slowFactor = 1) {
    if (this.hurtT > 0) this.hurtT = Math.max(0, this.hurtT - dt * 1.4);
    if (this.invulnT > 0) this.invulnT -= dt;
    this.shake = Math.max(0, this.shake - dt * 1.5);
    if (this.frozen || this.dead) return;
    const k = this.keys;
    let f = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0);
    let s = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0);
    const len = Math.hypot(f, s);
    const moving = len > 0;
    const wantRun = (k.ShiftLeft || k.ShiftRight) && f > 0 && !this.exhausted;
    const running = wantRun && moving;
    if (running) { this.stamina = Math.max(0, this.stamina - dt * 0.25); if (this.stamina === 0) this.exhausted = true; }
    else { this.stamina = Math.min(1, this.stamina + dt * 0.2); if (this.exhausted && this.stamina > 0.35) this.exhausted = false; }
    const wet = this.world.isWet(this.pos.x, this.pos.z);
    const speed = this.speed * (running ? 1.6 : 1) * (wet ? 0.8 : 1) * (this.slowMove || 1);
    this.running = running;

    if (moving) {
      f /= len; s /= len;
      this.camera.getWorldDirection(_f); _f.y = 0; _f.normalize();
      _r.crossVectors(_f, _up).normalize();
      const dx = (_f.x * f + _r.x * s) * speed * dt;
      const dz = (_f.z * f + _r.z * s) * speed * dt;
      const cols = this.world.activeColliders();
      const p = this.pos;
      if (!collides(cols, p.x + dx, p.z, this.radius)) p.x += dx;
      if (!collides(cols, p.x, p.z + dz, this.radius)) p.z += dz;
      this.bobT += dt * speed * 2.1;
      this.stepT -= dt * speed;
      if (this.stepT <= 0) { this.stepT = 1.6; sfx.step(0, wet); }
    }
    // balanceo de cabeza + temblor
    const sh = this.shake * this.shake;
    this.camera.position.y = EYE + Math.sin(this.bobT) * (running ? 0.06 : 0.035) + (Math.random() - 0.5) * sh * 0.2;
    this.moving = moving;
  }

  // Aplica el temblor rotacional después de que PointerLock fije la rotación
  applyShake(extraX = 0) {
    const sh = this.shake * this.shake;
    this._sx = (Math.random() - 0.5) * sh * 0.08 + extraX;
    this._sy = (Math.random() - 0.5) * sh * 0.08;
    this.camera.rotation.x += this._sx;
    this.camera.rotation.y += this._sy;
  }
  removeShake() {
    this.camera.rotation.x -= this._sx || 0;
    this.camera.rotation.y -= this._sy || 0;
    this._sx = this._sy = 0;
  }
}
