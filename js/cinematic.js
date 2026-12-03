// =====================================================================
//  cinematic.js  -  Cinemática de apertura "EN VIVO"
//
//  Línea de tiempo con fotogramas clave de cámara (posición, punto de
//  mira y FOV) interpolados con suavizado, más eventos con tiempo
//  (subtítulos, sonidos, cambios de estado del mundo). Se salta con ESPACIO.
//  Causa → efecto narrativo: todos los que miraban la pantalla cuando
//  apareció la cara quedaron MARCADOS. Kaede estaba agachada: se salvó.
// =====================================================================
import * as THREE from 'three';
import { sfx, setAmbience } from './audio.js';
import { cineSub, fade, letterbox } from './hud.js';
import { addMark } from './characters.js';
import { LIGHT_GAIN } from './mall.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const smooth = t => t * t * (3 - 2 * t);

export class OpeningCinematic {
  constructor(game) {
    this.g = game;
    this.t = 0;
    this.done = false;
    const W = game.world, MY = 3.2;
    const eye = MY + 1.6;
    const scr = V(-11.6, 5.2, -10);            // pantalla gigante
    // fotogramas clave: [tiempo, posición, mira, fov]
    this.keys = [
      [0, V(-3.6, eye, 8.4), V(-3.4, MY + 0.9, 7.4), 60],     // mira la caja registradora
      [6, V(-3.6, eye, 8.4), V(-3.5, MY + 1.0, 7.5), 60],
      [9, V(-3.5, eye, 8.2), scr, 52],                        // se gira hacia la pantalla
      [26, V(-3.6, eye, 7.6), scr, 30],                       // zoom lento a la pantalla
      [29, V(-3.6, eye, 7.6), V(-6, 9, -6), 45],              // las luces bajan: mira al techo
      [31.5, V(-3.6, eye, 7.6), scr, 34],
      [41, V(-3.6, eye - 0.1, 7.6), scr, 26],                 // la niña en la imagen
      [42.0, V(-3.6, eye - 0.5, 7.9), V(-3.5, MY + 0.7, 7.4), 55], // se agacha: se le caen las monedas
      [43.0, V(-3.6, eye - 0.55, 7.9), V(-3.45, MY + 0.6, 7.35), 55],
      [43.05, V(-3.2, 2.2, -9.2), V(-11.7, 5.0, -10), 46],    // CORTE: lo que ve la gente de la plaza
      [46.6, V(-4.6, 2.6, -9.6), V(-11.7, 5.1, -10), 40],
      [46.65, V(-3.6, eye - 0.55, 7.9), V(-3.4, MY + 0.5, 7.3), 55], // vuelta a Kaede, agachada: no lo vio
      [48.2, V(-3.6, eye - 0.55, 7.9), V(-3.4, MY + 0.5, 7.3), 55],
      [49, V(-3.6, eye, 7.7), V(0, 1.4, -10), 60],            // se levanta: todos miran la pantalla
      [55, V(-2.6, eye, 6.4), V(2, 1.0, -8), 62],
      [58, V(0.5, eye, 5.6), V(4.2, MY, 3), 70],              // corre hacia la escalera
      [60.2, V(3.6, eye, 4.6), V(4.2, 0.5, -4), 75],
      [61.4, V(4.0, 2.4, 0.5), V(4.6, -1, -6), 80],           // cae por la escalera
      [62.2, V(4.3, 0.9, -3.5), V(6, 3, -5), 85],
      [63, V(3.0, 0.35, -5.4), V(3, 0.3, -9), 80],
    ];
    this.events = [
      [0.2, () => { setAmbience('mall'); fade(false, 2500); letterbox(true); }],
      [1.5, () => { sfx.chime(); this.say('pa1', '<b>Megafonía:</b> «Hoshimi Chikagai cerrará en quince minutos. Gracias por su visita.»', 'pa', 5); }],
      [7.5, () => { this.g.broadcast.mode = 'live'; this.g.broadcast.t = 0; }],
      [9.5, () => this.say('mio1', '<b>Mio (TV):</b> Buenas noches. Estamos en directo desde el centro comercial Hoshimi.', 'mio', 4.5)],
      [14.5, () => this.say('mio2', '<b>Mio:</b> Según los planos, este edificio tiene tres sótanos. Pero los vecinos llevan años oyendo algo… debajo del tercero.', 'mio', 6)],
      [21, () => this.say('mio3', '<b>Mio:</b> Esta es la puerta. Sellos de papel. Ofuda. Vamos a ver qué hay detrás… en directo.', 'mio', 5)],
      [25.5, () => { this.ofudaFall = true; sfx.paper(); }],
      [27.5, () => { this.g.world.powerScale = 0.15; sfx.rumble(); this.dim = true; }],
      [28.2, () => this.say('k1', '<b>Kaede:</b> …¿Mio?', 'kaede', 2)],
      [30.5, () => { this.dim = false; }],
      [33, () => this.say('goto1', '<b>Goto (cámara):</b> Mio… Mio, hay alguien detrás de ti.', 'goto', 3.5)],
      [34, () => { this.girlIn = true; sfx.giggle(); }],
      [37.5, () => this.say('mio4', '<b>Mio:</b> ¿Qué dices? Aquí no hay… ', 'mio', 3)],
      [41.6, () => { sfx.staticBurst(0.5); this.say('k2', '<b>Kaede:</b> ¡Ah…! Las monedas…', 'kaede', 2.5); this.coins(); }],
      [43.1, () => { this.morphing = true; this.say('mio5', '<b>Mio:</b> Ka… e… de… no… mi… res…', 'ente', 2.6); sfx.scream(); sfx.staticBurst(1.6); this.g.player.shake = 0.3; }],
      [44.5, () => { this.markCrowd(); }],
      [45.7, () => { this.g.broadcast.camFallOn = true; sfx.fall(); }],
      [48, () => { this.g.broadcast.mode = 'static'; this.say('k3', '<b>Kaede:</b> ¿Qué…? ¿Por qué no se mueve nadie?', 'kaede', 3.5); }],
      [52.5, () => { setAmbience('silence'); this.g.world.powerScale = 0; this.blackout = true; sfx.staticBurst(0.4); }],
      [53.5, () => { this.say('crowd', '<b>Todos (a la vez):</b> «¿Cuántos son?»', 'ente', 2.8); }],
      [55.8, () => { sfx.explosion(); sfx.glass(); this.g.renderer.u.uFlash.value = 1; this.g.player.shake = 1.2; this.g.world.panic(); this.debris(); sfx.crowdScream(); }],
      [58, () => this.say('k4', '<b>Kaede:</b> ¡Mio!', 'kaede', 1.5)],
      [61.2, () => { sfx.fall(); this.g.player.shake = 1.2; }],
      [62.9, () => { fade(true, 150); sfx.ringing(5); }],
    ];
    this.duration = 64;
    this.debrisList = [];
  }

  say(id, html, who, secs) {
    cineSub(html);
    clearTimeout(this.subTimer);
    this.subTimer = setTimeout(() => cineSub(null), secs * 1000);
  }

  start() {
    const g = this.g;
    g.world.setState('before');
    g.broadcast.mode = 'test';
    g.broadcast.morph = 0; g.broadcast.camFall = 0; g.broadcast.girl = 0;
    g.player.frozen = true;
    g.hud.show(false);
    document.getElementById('skip-hint').classList.remove('hidden');
    g.renderer.u.uBlack.value = 0;
    this.ei = 0;
  }

  coins() {
    for (let i = 0; i < 8; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.003, 10), new THREE.MeshStandardMaterial({ color: 0xc8a050, metalness: 0.9, roughness: 0.3 }));
      c.position.set(-3.5 + (Math.random() - 0.5) * 0.3, 3.2 + 1.05, 7.6);
      c.userData.v = V((Math.random() - 0.5) * 0.6, 0.6 + Math.random() * 0.5, (Math.random() - 0.5) * 0.4 + 0.2);
      this.g.scene.add(c); this.debrisList.push(c);
    }
  }

  debris() {
    const m = new THREE.MeshStandardMaterial({ color: 0x9a968c, roughness: 0.9 });
    for (let i = 0; i < 24; i++) {
      const s = 0.2 + Math.random() * 0.6;
      const d = new THREE.Mesh(new THREE.BoxGeometry(s * 1.6, 0.06, s), m);
      d.position.set((Math.random() - 0.5) * 18, 7.5 + Math.random(), -2 - Math.random() * 18);
      d.userData.v = V(0, -Math.random() * 2, 0); d.userData.spin = V(Math.random() * 4, Math.random() * 4, 0);
      this.g.scene.add(d); this.debrisList.push(d);
    }
  }

  markCrowd() {
    for (const c of this.g.world.crowd) {
      c.mode = 'idle';
      addMark(c.rig);
      // todos giran la cabeza hacia la pantalla gigante
      c.rig.root.rotation.y = Math.atan2(-11.6 - c.rig.root.position.x, -10 - c.rig.root.position.z);
    }
    sfx.staticBurst(0.6);
  }

  skip() { if (!this.done) this.finish(); }

  finish() {
    this.done = true;
    cineSub(null); clearTimeout(this.subTimer);
    letterbox(false);
    document.getElementById('skip-hint').classList.add('hidden');
    for (const d of this.debrisList) this.g.scene.remove(d);
    this.g.world.powerScale = 1;
    this.g.renderer.u.uFlash.value = 0;
    this.g.broadcast.mode = 'static'; this.g.broadcast.morph = 0; this.g.broadcast.camFall = 0; this.g.broadcast.girl = 0;
    this.g.onCinematicEnd();
  }

  update(dt) {
    if (this.done) return;
    const g = this.g;
    this.t += dt;
    const t = this.t;
    while (this.ei < this.events.length && this.events[this.ei][0] <= t) { this.events[this.ei][1](); this.ei++; }

    // interpolación de la cámara entre fotogramas clave
    const K = this.keys;
    let i = 0; while (i < K.length - 2 && K[i + 1][0] < t) i++;
    const a = K[i], b = K[i + 1];
    const k = smooth(THREE.MathUtils.clamp((t - a[0]) / (b[0] - a[0]), 0, 1));
    const cam = g.camera;
    cam.position.lerpVectors(a[1], b[1], k);
    const look = new THREE.Vector3().lerpVectors(a[2], b[2], k);
    cam.lookAt(look);
    cam.fov = THREE.MathUtils.lerp(a[3], b[3], k); cam.updateProjectionMatrix();
    // cámara en mano (respiración) y caída rodando
    cam.rotation.z += Math.sin(t * 0.9) * 0.004;
    if (t > 60.5 && t < 63) cam.rotation.z += (t - 60.5) * 1.6;
    // temblor
    if (g.player.shake > 0) { cam.position.x += (Math.random() - 0.5) * g.player.shake * 0.08; cam.position.y += (Math.random() - 0.5) * g.player.shake * 0.08; g.player.shake = Math.max(0, g.player.shake - dt * 0.8); }

    const B = g.broadcast;
    if (this.ofudaFall) B.ofudas.forEach((o, j) => { if (j < 3) { o.position.y = Math.max(0.02, o.position.y - dt * 0.8); o.rotation.z += dt * 2; } });
    if (this.girlIn) B.girl = Math.min(1, B.girl + dt);
    if (this.morphing) B.morph = Math.min(1, B.morph + dt * 0.55);
    if (B.camFallOn) B.camFall = Math.min(1, B.camFall + dt * 2.5);
    g.world.powerScale = this.blackout ? 0.0 : (this.dim ? 0.15 + Math.random() * 0.2 : 1);
    if (this.blackout) {
      g.world.plazaLights.forEach(l => (l.intensity = 0.05));
      g.world.konbiniLight.intensity = 0.3;
      g.world.hemi.intensity = 0.04;
      g.world.screens.forEach(s => (s.glow.intensity = 0.3));
    } else if (this.dim) {
      g.world.plazaLights.forEach(l => (l.intensity = (1 + Math.random()) * LIGHT_GAIN));
    } else if (t < 52) {
      g.world.plazaLights.forEach(l => (l.intensity = 6 * LIGHT_GAIN));
    }
    g.renderer.u.uFlash.value = Math.max(0, g.renderer.u.uFlash.value - dt * 1.2);
    g.renderer.u.uFear.value = this.morphing && t < 48 ? 0.22 : (t > 55.8 ? Math.max(0, 0.6 - (t - 55.8) * 0.2) : 0.05);
    for (const d of this.debrisList) {
      d.userData.v.y -= 9.8 * dt;
      d.position.addScaledVector(d.userData.v, dt);
      if (d.userData.spin) { d.rotation.x += d.userData.spin.x * dt; d.rotation.y += d.userData.spin.y * dt; }
      const floorY = d.position.z > 4 ? 3.2 : 0;
      if (d.position.y < floorY + 0.03) { d.position.y = floorY + 0.03; d.userData.v.set(0, 0, 0); d.userData.spin = null; }
    }
    if (t >= this.duration) this.finish();
  }
}

// Despertar después de la caída (parpadeos, se incorpora, coge la pistola)
export class WakeUp {
  constructor(game) { this.g = game; this.t = 0; this.done = false; }
  start() {
    const g = this.g;
    g.world.setState('after');
    setAmbience('ruin');
    g.player.spawn(3.0, -6.2, Math.PI * 0.95);
    g.player.frozen = true;
    fade(true, 10);
    this.base = g.camera.quaternion.clone();
  }
  update(dt) {
    if (this.done) return;
    const g = this.g; this.t += dt; const t = this.t;
    const cam = g.camera;
    // tumbada → incorporarse
    const k = smooth(THREE.MathUtils.clamp((t - 3.5) / 2.5, 0, 1));
    cam.position.y = THREE.MathUtils.lerp(0.35, 1.62, k);
    cam.rotation.set(THREE.MathUtils.lerp(0.9, -0.05, smooth(THREE.MathUtils.clamp((t - 1) / 4, 0, 1))), Math.PI * 0.95, THREE.MathUtils.lerp(0.9, 0, k), 'YXZ');
    // parpadeos
    const blinks = [[0.6, 1.2], [1.6, 2.1], [2.6, 3.4]];
    let black = 1;
    for (const [a, b] of blinks) if (t > a && t < b) black = Math.abs(Math.sin((t - a) / (b - a) * Math.PI)) < 0.6 ? 0 : 0.6;
    if (t > 3.4) black = 0;
    g.renderer.u.uBlack.value = black;
    if (t > 0.5 && !this.f1) { this.f1 = true; fade(false, 10); cineSub('<b>Kaede:</b> …Agua. Fuego. Mi cabeza…'); }
    if (t > 4 && !this.f2) { this.f2 = true; cineSub('<b>Kaede:</b> El guardia… su pistola.'); }
    if (t > 6.5) {
      this.done = true; cineSub(null);
      g.renderer.u.uBlack.value = 0;
      g.hud.toast('PISTOLA del guardia — clic para disparar, R para recargar', 4);
      g.onWakeEnd();
    }
  }
}
