// =====================================================================
//  main.js  -  EN VIVO: arranque, estados del juego y bucle principal
//
//  Estados: loading → landing → message → cinematic → wake → play
//           → (pause | dead | choice | ending)
//  Cada frame: entrada → lógica (jugador, armas, enemigos, anomalías,
//  capítulo) → render a texturas (TV, CCTV) → render del mundo → postFX.
// =====================================================================
import * as THREE from 'three';
import { Renderer, FILTER, applyPS1ToScene } from './render.js';
import { loadAll } from './assets.js';
import { initAudio, setAmbience, setVolume, sfx } from './audio.js';
import { Mall, collides } from './mall.js';
import { Broadcast } from './broadcast.js';
import { Player } from './player.js';
import { Weapons } from './weapons.js';
import { Enemies } from './enemies.js';
import { Anomalies } from './anomalies.js';
import { ChapterB1 } from './story.js';
import { ChapterB4 } from './boss.js';
import { HUD, fade, letterbox, cineSub } from './hud.js';
import { OpeningCinematic, WakeUp } from './cinematic.js';
import { markUniforms } from './characters.js';
import { CREDITS_HTML } from './credits.js';
import { EndingCinematic } from './endings.js';
import { LightPool, keepReal } from './lightpool.js';

const $ = id => document.getElementById(id);
const SAVE_KEY = 'envivo_save_v1';
const OPTS_KEY = 'envivo_opts_v1';
const OPT_IDS = ['opt-filter', 'opt-quality', 'opt-sens', 'opt-vol', 'opt-autoreload'];

class Game {
  constructor() {
    this.renderer = new Renderer($('game'));
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x07080a, 0.045);
    this.scene.background = new THREE.Color(0x020203);
    this.camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 55);   // far 55 m: la niebla (exp2 0.045) ya oculta todo antes; así no se dibuja lo invisible
    this.scene.add(this.camera);
    this.hud = new HUD();
    this.state = 'loading';
    this.clock = new THREE.Clock();
    this.time = 0;
    this.mark = 0; this.ofuda = 0; this.tapes = 0; this.tapeFlags = {};
    this.anomalyTotal = 0; this.slowUnlocked = false; this.slowMeter = 0; this.slowOn = false;
    this.mouseDX = 0; this.mouseDY = 0;
    this.saveData = this.load();
    this.debug = false;
  }

  // ------------------------------------------------------------------ arranque
  async init() {
    await loadAll(k => { $('load-fill').style.width = `${Math.round(k * 100)}%`; });
    $('load-text').textContent = 'Preparando el centro comercial…';
    this.broadcast = new Broadcast(this.renderer.gl);
    this.world = new Mall(this.scene, this.broadcast.texture);
    this.world.scene = this.scene;
    this.player = new Player(this.camera, document.body, this.world);
    this.weapons = new Weapons(this.camera, this.world, this.hud);
    this.enemies = new Enemies(this.scene, this.world, this.player, this.hud);
    this.anomalies = new Anomalies(this.scene, this.world, this.player, this.renderer.gl, this.hud);
    this.anomalies.game = this;
    await this.anomalies.build();
    keepReal(this.weapons.flashLight);
    this.lightPool = new LightPool(this.scene, 8);
    this.lightPool.update(this.camera);
    this.wire();
    this.bindUI();
    this.bindInput();
    this.loadOptions();
    this.applyOptions();
    // compilar shaders con una pasada inicial (evita tirones al empezar)
    this.player.spawn(0, -6, Math.PI);
    this.warmShaders();
    this.show('landing');
    this.refreshLanding();
    this.loop();
  }

  // Precompila TODOS los shaders que el juego puede llegar a usar: también los de objetos ocultos y los
  // de enemigos que todavía no existen. Three.js compila un shader la primera vez que ve un material
  // nuevo, y eso congelaba el juego entre 0,5 y 6 s (p. ej. al aparecer el primer grupo de enemigos).
  // Se compila contra el render target del juego: el shader de pantalla y el de textura son distintos.
  warmShaders() {
    const r = this.renderer.gl, E = this.enemies;
    // los temporales van delante de la cámara, dentro del cono de la linterna (así también se compila su sombra)
    const cam = this.camera; cam.updateMatrixWorld();
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
    const cp = cam.getWorldPosition(new THREE.Vector3()), at = (d, s = 0) => [cp.x + f.x * d - f.z * s, cp.z + f.z * d + f.x * s];
    const tmp = [E.spawnMarcado(...at(3, -0.6), {}), E.spawnMarcado(...at(3, 0.6), {}), E.spawnSwarm(...at(4), 2)];
    const smoke = new THREE.Sprite(new THREE.SpriteMaterial({ map: E.smokeTex, transparent: true, depthWrite: false }));
    smoke.position.set(...at(2.5)).setY(1); smoke.position.set(smoke.position.x, 1, smoke.position.y); this.scene.add(smoke);
    const shown = [];
    this.scene.traverse(o => { if (!o.isLight && o.visible === false && !(o.material && o.material.visible === false)) { o.visible = true; shown.push(o); } });
    r.setRenderTarget(this.renderer.target);
    r.compile(this.scene, this.camera);
    r.render(this.scene, this.camera);      // un fotograma fuera de pantalla: compila también los shaders de sombra
    r.setRenderTarget(null);
    for (const o of shown) o.visible = false;
    this.scene.remove(smoke); smoke.material.dispose();
    for (const e of tmp) { e.alive = false; E.removeHitboxes(e); this.scene.remove(e.root); E.list.splice(E.list.indexOf(e), 1); }
  }

  wire() {
    const W = this.weapons, E = this.enemies, A = this.anomalies;
    W.getTargets = () => {
      const t = [...E.hitboxes];
      for (const s of this.world.screens) if (s.on) t.push(s.mesh);
      if (this.b4 && this.b4.boss) t.push(this.b4.boss.hb);
      return t;
    };
    W.onHit = (obj, point, dmg) => {
      if (obj.userData.enemy) E.damage(obj.userData.enemy, dmg, obj.userData.part);
      else if (obj.userData.screen) this.hitScreen(obj.userData.screen);
      else if (obj.userData.boss) this.b4.hitBoss(dmg * 2);
    };
    W.onNoise = (pos, r) => E.alert(pos, r);
    W.onCapture = (origin, dir, wallDist) => {
      // 1) humo del ente → sellar
      const ray = new THREE.Raycaster(origin, dir, 0, Math.min(30, wallDist + 1));
      const smokes = E.smokes.map(s => s.hb);
      const hs = ray.intersectObjects(smokes, false);
      if (hs.length) { E.seal(hs[0].object.userData.smoke); this.hud.toast('¡Ente sellado! La persona queda libre', 2.5); return; }
      // 2) anomalías (B4: la raíz)
      if (this.b4) {
        const r = this.b4.tryCapture(origin, dir);
        if (r === 'anomaly9') { this.anomalyTotal++; sfx.correct(); this.hud.toast('Anomalía 9 registrada: la raíz que crece (L-System)', 3); this.anomalyBonus(); }
        else this.hud.toast('Nada fuera de lo normal…', 1.2);
        return;
      }
      const res = A.tryCapture(origin, dir, wallDist);
      if (res === 'none') this.hud.toast('Nada fuera de lo normal…', 1.2);
    };
    A.onCaptured = a => {
      this.anomalyTotal++;
      this.hud.toast(`Anomalía ${a.id} registrada: ${a.name}`, 3);
      this.hud.subtitle(`<b>Técnica:</b> ${a.tech}`, 3.5);
      this.anomalyBonus();
      if (this.anomalyTotal === 3 && !this.slowUnlocked) {
        this.slowUnlocked = true; this.slowMeter = 1;
        setTimeout(() => this.hud.toast('La cámara desbloquea SLOW — pulsa Q para cámara lenta', 4), 1800);
      }
      this.save();
    };
    A.onError = () => {
      sfx.wrong();
      this.mark = Math.min(1, this.mark + 0.35);
      this.hud.toast('Eso era normal… y el ente te ha visto grabarlo', 2.5);
    };
    E.onKill = e => {
      this.slowMeter = Math.min(1, this.slowMeter + 0.12);
      this.weapons.addAmmoAll(0.35);            // cada enemigo abatido deja un poco de munición
    };
    E.onSeal = sm => {
      this.slowMeter = Math.min(1, this.slowMeter + 0.25);
      // recompensa: munición u ofuda
      if (Math.random() < 0.35) { this.ofuda++; this.hud.toast('+1 OFUDA', 1.5); }
      else { this.weapons.addAmmoAll(0.5); this.hud.toast('+ munición', 1.5); }
    };
    E.onFusion = () => { this.renderer.u.uFear.value = 0.9; this.player.shake = 0.6; };
  }

  anomalyBonus() {
    if (this.anomalyTotal % 2 === 0) { this.ofuda++; this.hud.toast('+1 OFUDA (recompensa)', 2); }
    else this.weapons.addAmmoAll(0.6);
    this.mark = Math.max(0, this.mark - 0.3);
  }

  hitScreen(s) {
    s.hp--;
    sfx.glass();
    if (s.hp <= 0) {
      s.on = false; s.mesh.material = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.2 });
      s.glow.intensity = 0;
      this.mark = Math.max(0, this.mark - 0.25);
      this.hud.toast('Pantalla apagada: el ente ve menos', 1.5);
    }
  }

  // ------------------------------------------------------------------ interfaz
  show(name) {
    for (const s of document.querySelectorAll('.screen')) s.classList.add('hidden');
    if (name) $(`screen-${name}`).classList.remove('hidden');
    this.screen = name;
  }

  refreshLanding() {
    const t2 = document.querySelector('.tape[data-tape="2"]');
    t2.classList.toggle('locked', !this.saveData.b1Done);
  }

  bindUI() {
    for (const b of document.querySelectorAll('.tape[data-tape]')) {
      b.addEventListener('click', () => {
        initAudio();
        const tape = b.dataset.tape;
        if (b.classList.contains('locked')) { sfx.wrong(); return; }
        if (tape === '1') this.startB1(false);
        else if (tape === 'demo') this.startB1(true);
        else if (tape === '2') this.startB4();
      });
    }
    $('btn-options').onclick = () => this.openSub('options', 'landing');
    $('btn-controls').onclick = () => this.openSub('controls', 'landing');
    $('btn-credits').onclick = () => { $('credits-text').innerHTML = CREDITS_HTML; this.openSub('credits', 'landing'); };
    $('btn-finales').onclick = () => this.openSub('finales', 'landing');
    for (const b of document.querySelectorAll('[data-final]')) b.onclick = () => { initAudio(); this.watchEnding(b.dataset.final); };
    $('btn-pause-options').onclick = () => this.openSub('options', 'pause');
    $('btn-pause-controls').onclick = () => this.openSub('controls', 'pause');
    $('btn-options-back').onclick = () => { this.applyOptions(); this.show(this.subReturn); };
    for (const b of document.querySelectorAll('.screen .back')) b.onclick = () => this.show(this.subReturn);
    $('btn-resume').onclick = () => this.resume();
    $('btn-quit').onclick = () => this.quitToLanding();
    $('btn-retry').onclick = () => this.respawn();
    $('btn-dead-quit').onclick = () => this.quitToLanding();
    $('btn-end').onclick = () => this.quitToLanding();
    $('screen-message').addEventListener('click', () => { if (this.state === 'message') this.beginCinematic(); });
    for (const id of OPT_IDS) $(id).addEventListener('change', () => this.applyOptions());
  }
  openSub(name, ret) { this.subReturn = ret; this.show(name); }

  // Las opciones se guardan aparte del progreso (filtro, calidad, mouse, volumen)
  loadOptions() {
    try {
      const o = JSON.parse(localStorage.getItem(OPTS_KEY)) || {};
      for (const [id, v] of Object.entries(o)) { const el = $(id); if (!el) continue; if (el.type === 'checkbox') el.checked = v; else el.value = v; }
    } catch {}
  }

  applyOptions() {
    try {
      const o = {}; for (const id of OPT_IDS) { const el = $(id); o[id] = el.type === 'checkbox' ? el.checked : el.value; }
      localStorage.setItem(OPTS_KEY, JSON.stringify(o));
    } catch {}
    const f = parseInt($('opt-filter').value, 10);
    if (this.renderer.mode !== f) {
      this.renderer.setMode(f);
      if (f === FILTER.PS1 && this.scene) applyPS1ToScene(this.scene);
    }
    if (this.player) this.player.controls.pointerSpeed = parseFloat($('opt-sens').value);
    setVolume(parseFloat($('opt-vol').value));
    this.renderer.setQuality(parseInt($('opt-quality').value, 10));
    if (this.weapons) this.weapons.autoReload = $('opt-autoreload').checked;
  }

  bindInput() {
    const lockable = () => ['play'].includes(this.state);
    document.addEventListener('mousedown', e => {
      if (this.state === 'cinematic' || this.state === 'wake') return;
      if (!lockable()) return;
      if (!this.player.controls.isLocked) { this.player.controls.lock(); return; }
      if (this.hud.noteOpen) return;                 // leyendo una cinta: el clic no la cierra ni dispara
      if (e.button === 0) { this.weapons.trigger = true; this.weapons.tryFire(); }
      if (e.button === 2) this.weapons.toggleCamera(true);
    });
    document.addEventListener('mouseup', e => {
      if (e.button === 0) this.weapons.trigger = false;
      if (e.button === 2 && this.weapons.camMode && this.camHold) this.weapons.toggleCamera(false);
    });
    document.addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('mousemove', e => { if (this.player && this.player.controls.isLocked) { this.mouseDX += e.movementX; this.mouseDY += e.movementY; } });
    this.player.controls.addEventListener('unlock', () => {
      if (this.state === 'play' && !this.ignoreUnlock) this.pause();
      this.ignoreUnlock = false;
    });
    addEventListener('keydown', e => {
      if (e.code === 'Space' && this.state === 'cinematic') { this.cine.skip(); return; }
      if (e.code === 'Space' && this.state === 'endcine') { this.endCine.skip(); return; }
      if (e.code === 'Space' && this.state === 'wake' && this.wake && this.wake.t < 6.4) { this.wake.t = 6.4; return; }   // saltar el despertar
      if (this.state === 'dead' && e.code === 'KeyR') { this.respawn(); return; }
      if (this.state !== 'play') return;
      const W = this.weapons;
      switch (e.code) {
        case 'Digit1': W.select('pistol'); break;
        case 'Digit2': W.select('smg'); if (!W.state.smg.unlocked) this.hud.toast('Aún no tienes el subfusil'); break;
        case 'Digit3': W.select('shotgun'); if (!W.state.shotgun.unlocked) this.hud.toast('Aún no tienes la escopeta'); break;
        case 'KeyR': W.reload(); break;
        case 'KeyC': W.toggleCamera(); break;
        case 'KeyF': this.throwOfuda(); break;
        case 'KeyQ': this.toggleSlow(); break;
        case 'KeyL': this.player.flashOn = !this.player.flashOn; this.player.flash.intensity = this.player.flashOn ? 26 : 0; break;   // intensidad, no visible: no cambia el nº de luces → sin recompilar shaders
        case 'KeyE': if (!e.repeat) this.interact(); break;
        case 'F3': e.preventDefault(); this.debug = !this.debug; if (!this.debug) this.hud.debug(null); break;
        case 'KeyG': if (this.debug) { this.player.godMode = !this.player.godMode; this.hud.toast(`Modo dios: ${this.player.godMode}`); } break;
        case 'KeyN': if (this.debug && this.chapter) { this.anomalyTotal = Math.max(this.anomalyTotal, 6); this.hud.toast('[debug] 6 anomalías'); } break;
      }
    });
  }

  interact() {
    if (this.b4 && this.b4.onInteract()) return;
    if (this.chapter && this.chapter.onInteract()) return;
    // recoger objetos cercanos
    const p = this.player.pos;
    for (const pk of this.world.pickups) {
      if (pk.taken) continue;
      if (Math.hypot(p.x - pk.obj.position.x, p.z - pk.obj.position.z) < 1.6) { this.take(pk); return; }
    }
  }

  take(pk) {
    const W = this.weapons;
    if (pk.kind === 'medkit') { if (this.player.health >= this.player.maxHealth) { this.hud.toast('Salud completa'); return; } this.player.heal(pk.amount); this.hud.toast(`+${pk.amount} salud`); }
    else if (pk.kind === 'ammo') { W.addAmmoAll(pk.amount); this.hud.toast('+ munición'); }
    else if (pk.kind === 'smg') { W.unlock('smg', 30); this.hud.toast('SUBFUSIL — mantén el clic para disparar en ráfaga (2)', 3.5); }
    else if (pk.kind === 'shotgun') { W.unlock('shotgun', 6); this.hud.toast('ESCOPETA — 8 perdigones por disparo (3)', 3.5); }
    else if (pk.kind === 'ofuda') { this.ofuda += pk.amount; this.hud.toast('+1 OFUDA — F para lanzarlo'); }
    pk.taken = true; pk.obj.visible = false; pk.glow.visible = false;
    sfx.pickup();
    if (pk.onTake) pk.onTake();
  }

  // pickups automáticos al pasar por encima (munición/salud) — además de E
  autoPickups() {
    const p = this.player.pos;
    for (const pk of this.world.pickups) {
      if (pk.taken || (pk.kind !== 'ammo' && pk.kind !== 'ofuda')) continue;
      if (Math.hypot(p.x - pk.obj.position.x, p.z - pk.obj.position.z) < 0.9) this.take(pk);
    }
  }

  throwOfuda() {
    if (this.ofuda <= 0) { this.hud.toast('No tienes ofuda'); return; }
    // sella el humo más cercano delante de ti, o aturde al enemigo más cercano
    const p = this.player.pos;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).setY(0).normalize();
    let best = null, bd = 9;
    for (const s of this.enemies.smokes) { const d = s.g.position.distanceTo(p); if (d < bd) { bd = d; best = { smoke: s }; } }
    if (!best) for (const e of this.enemies.list) {
      if (!e.alive || e.state === 'downed') continue;
      const v = e.root.position.clone().sub(p); const d = v.length();
      if (d < bd && v.setY(0).normalize().dot(fwd) > 0.5) { bd = d; best = { enemy: e }; }
    }
    if (!best) { this.hud.toast('No hay nada que sellar cerca'); return; }
    this.ofuda--;
    sfx.paper();
    if (best.smoke) { this.enemies.seal(best.smoke); this.hud.toast('¡Ofuda! Ente sellado', 2); }
    else { best.enemy.stagger = 3; this.enemies.damage(best.enemy, 2, 'body'); this.hud.toast('¡Ofuda! Enemigo aturdido', 2); }
  }

  toggleSlow() {
    if (!this.slowUnlocked) { this.hud.toast('Aún no tienes SLOW'); return; }
    if (!this.slowOn && this.slowMeter < 0.15) { this.hud.toast('Medidor SLOW vacío'); return; }
    this.slowOn = !this.slowOn;
    sfx.rew();
  }

  // ------------------------------------------------------------------ capítulos
  resetRun() {
    this.enemies.clear();
    this.mark = 0; this.ofuda = 1; this.tapes = 0; this.tapeFlags = {};
    this.anomalyTotal = 0; this.slowOn = false; this.slowUnlocked = false; this.slowMeter = 0;
    this.player.dead = false; this.player.health = this.player.maxHealth;
    this.hud.recT = 0;
  }

  startB1(demo) {
    this.resetRun();
    this.chapterName = 'b1';
    this.demo = demo;
    if (demo) { this.onCinematicEnd(true); return; }
    this.state = 'message';
    this.show('message');
  }

  beginCinematic() {
    this.show(null);
    this.state = 'cinematic';
    this.cine = new OpeningCinematic(this);
    this.cine.start();
  }

  onCinematicEnd(direct = false) {
    this.state = 'wake';
    this.show(null);
    this.wake = new WakeUp(this);
    this.wake.start();
    // precompilar con la pantalla en negro (Kaede inconsciente), no al terminar el despertar: antes el
    // jugador quedaba ~4 s congelado justo cuando debía poder moverse
    if (!direct) setTimeout(() => { if (this.state === 'wake') this.warmShaders(); }, 60);
    if (direct) { this.wake.t = 3.5; this.wake.f1 = true; fade(false, 300); }
  }

  onWakeEnd() {
    this.state = 'play';
    this.player.frozen = false;
    this.hud.show(true);
    this.chapter = new ChapterB1(this);
    this.chapter.start();
    if (this.demo) this.warmShaders();     // la cinta ACCIÓN no pasa por la pantalla negra
    setTimeout(() => { if (this.state === 'play') this.warmShaders(); }, 600);   // texturas que llegan un instante después
    this.checkpoint = null; this.setCheckpoint(3.0, -6.2, Math.PI * 0.95, false);
    if (this.demo) {
      // demo: videocámara y subfusil desde el principio para enseñarlo todo rápido
      this.weapons.hasCamera = true;
      this.weapons.unlock('smg', 60);
      this.ofuda = 3;
      this.hud.toast('DEMO: pistola, subfusil y videocámara listos', 3);
    }
    this.ignoreUnlock = true;
    this.player.controls.lock();
  }

  startB4() {
    this.resetRun();
    this.ofuda = 3;
    this.weapons.hasCamera = true;
    this.weapons.unlock('smg', 180); this.weapons.unlock('shotgun', 30);
    this.tapeFlags = { ...(this.saveData.tapeFlags || {}) };
    this.tapes = Object.keys(this.tapeFlags).length;
    this.anomalyTotal = this.saveData.anomalies || 6;
    this.chapterName = 'b4';
    this.chapter = null;
    this.world.setState('after');
    this.b4 = new ChapterB4(this);
    this.b4.start();
    this.warmShaders();
    this.state = 'play';
    this.show(null);
    this.hud.show(true);
    fade(false, 800);
    this.ignoreUnlock = true;
    this.player.controls.lock();
  }

  endChapter(which) {
    if (which === 'b1') {
      this.saveData.b1Done = true;
      this.saveData.tapeFlags = { ...this.tapeFlags };
      this.saveData.anomalies = this.anomalyTotal;
      this.persist();
      this.state = 'transition';
      fade(true, 1500);
      sfx.elevator();
      cineSub('<b>Ascensor:</b> «Bajando… B2… B3… B4.»');
      setTimeout(() => {
        cineSub(null);
        // conservar lo conseguido al pasar a B4
        const keep = { ofuda: this.ofuda, anomalies: this.anomalyTotal, tapes: this.tapes, tapeFlags: { ...this.tapeFlags }, weapons: JSON.parse(JSON.stringify(this.weapons.state)) };
        this.chapter = null;
        this.enemies.clear();
        this.b4 = new ChapterB4(this);
        this.b4.start();
        this.warmShaders();
        this.ofuda = Math.max(2, keep.ofuda); this.anomalyTotal = keep.anomalies; this.tapes = keep.tapes; this.tapeFlags = keep.tapeFlags;
        this.weapons.state = keep.weapons;
        if (!this.weapons.state.shotgun.unlocked) this.weapons.unlock('shotgun', 6);
        this.state = 'play';
        fade(false, 1200);
      }, 4200);
    }
  }

  showChoice() {
    this.state = 'choice';
    this.ignoreUnlock = true;
    this.player.controls.unlock();
    this.show('choice');
    const has6 = !!this.tapeFlags[5];
    const c = $('choices');
    c.innerHTML = '';
    const opts = [
      ['1 · Ponerme la máscara', 'mask'],
      ['2 · Romper la máscara de un disparo', 'break'],
      [has6 ? '3 · Decir su nombre: «Tsuyu Hoshimi»' : '3 · Decir su nombre… (no lo sabes — falta la cinta n.º 6)', 'name', !has6],
    ];
    for (const [label, id, dis] of opts) {
      const b = document.createElement('button'); b.textContent = label; b.disabled = !!dis;
      b.onclick = () => this.playEnding(id); c.appendChild(b);
    }
  }

  // galería: ver la cinemática de un final desde el menú, sin guardar progreso
  watchEnding(id) {
    this.gallery = true;
    this.startB4();
    this.hud.show(false);
    setTimeout(() => this.playEnding(id), 250);
  }

  // cinemática propia de cada final (endings.js); al terminar muestra la pantalla del final
  playEnding(id) {
    this.show(null);
    this.state = 'endcine';
    this.endCine = new EndingCinematic(this, id);
    this.endCine.start();
  }

  ending(id) {
    const E = {
      mask: ['PASAJERA', 'Kaede se pone la máscara. Sonríe. Por todos.\n\nMio despierta en el ascensor, sola, y no recuerda haber tenido una hermana.\n\nEn la última cinta se ve el santuario vacío… y una niña nueva, con una máscara blanca, que cuenta en voz baja.'],
      break: ['CORTE', 'El disparo parte la máscara en dos. El grito se apaga en todas las pantallas a la vez.\n\nMio vuelve. No recuerda su nombre, ni el de Kaede, ni la transmisión.\n\nLa señal termina en estática. Nadie sabrá nunca quién era la niña.'],
      name: ['EN EL AIRE', '—Tsuyu. Tsuyu Hoshimi.\n\nPor primera vez en setenta años alguien dice su nombre. La niña se quita la máscara. Debajo hay una cara normal, cansada, que asiente.\n\nAmanece sobre el centro comercial vacío. Mio y Kaede salen juntas.\nEn todas las pantallas, la misma imagen: un pasillo de servicio. Y una puerta, por fin, abierta.'],
    }[id];
    if (!this.gallery) {
      this.saveData.endings = { ...(this.saveData.endings || {}), [id]: true };
      this.persist();
    }
    sfx[id === 'name' ? 'bell' : 'gameover']();
    $('end-title').textContent = E[0];
    $('end-text').textContent = E[1];
    this.state = 'ending';
    this.show('ending');
    this.hud.show(false);
  }

  setCheckpoint(x, z, yaw, announce = true) {
    const old = this.checkpoint;
    this.checkpoint = { x, z, yaw };
    if (announce && old && this.state === 'play' && Math.hypot(old.x - x, old.z - z) > 2) this.hud.toast('▶ Punto de control', 2);
  }

  respawn() {
    const c = this.checkpoint || { x: 0, z: -6, yaw: Math.PI };
    this.player.dead = false; this.player.health = this.player.maxHealth;
    this.player.spawn(c.x, c.z, c.yaw);
    this.player.invulnT = 2.5;
    this.mark = 0;
    // los enemigos que te perseguían vuelven a su sitio (como si la cinta se rebobinara)
    for (const e of this.enemies.list) {
      if (!e.alive || e.kind === 'maniqui' || !e.home) continue;
      const near = Math.hypot(e.root.position.x - c.x, e.root.position.z - c.z) < 12;
      if (e.state !== 'chase' && !near) continue;
      let hx = e.home.x, hz = e.home.z;
      if (Math.hypot(hx - c.x, hz - c.z) < 14) hz = c.z - 15;          // nunca encima del punto de control
      if (collides(this.world.colliders, hx, hz, 0.3)) { hx = 0; }
      e.root.position.set(hx, 0, hz);
      e.state = 'idle'; e.attackCD = 1.5; e.calmT = 4;
    }
    this.state = 'play';
    this.show(null);
    this.hud.show(true);
    sfx.rew();
    this.ignoreUnlock = true;
    this.player.controls.lock();
  }

  pause() { this.state = 'pause'; this.show('pause'); this.weapons.trigger = false; }
  resume() { this.show(null); this.state = 'play'; this.ignoreUnlock = true; this.player.controls.lock(); }

  quitToLanding() {
    this.state = 'landing';
    this.enemies.clear();
    if (this.b4) { this.scene.remove(this.b4.group); this.world.colliders = this.world.colliders.filter(c => !c.b4); this.b4 = null; }
    this.chapter = null;
    this.world.root.visible = true;
    this.world.setState('after');
    this.hud.show(false);
    setAmbience('silence');
    letterbox(false); cineSub(null); fade(false, 200);
    this.ignoreUnlock = true;
    this.player.controls.unlock();
    this.show('landing');
    this.refreshLanding();
    // recargar para dejar el mundo limpio (anomalías, pickups, puertas)
    setTimeout(() => location.reload(), 50);
  }

  // ------------------------------------------------------------------ guardado
  load() { try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; } catch { return {}; } }
  persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.saveData)); } catch {} }
  save() { this.saveData.tapeFlags = { ...(this.saveData.tapeFlags || {}), ...this.tapeFlags }; this.persist(); }

  // ------------------------------------------------------------------ bucle
  // Calidad automática: si en 5 s de juego la media baja de ~50 FPS, baja un nivel
  autoQuality(raw) {
    const a = this.aq || (this.aq = { t: 0, n: 0, sum: 0 });
    if (raw > 0.5) return;                       // pestaña en segundo plano o carga
    a.t += raw; a.sum += raw; a.n++;
    if (a.t < 5) return;
    const avg = a.sum / a.n; a.t = a.sum = a.n = 0;
    const sel = $('opt-quality'), q = parseInt(sel.value, 10);
    if (avg > 1 / 50 && q < 2) {
      sel.value = String(q + 1); this.applyOptions();
      this.hud.toast(`Calidad bajada automáticamente (${Math.round(1 / avg)} FPS)`, 2.5);
    }
  }

  loop() {
    requestAnimationFrame(() => this.loop());
    const raw = this.clock.getDelta();
    let dt = Math.min(0.05, raw);
    this.fpsSm = (this.fpsSm || 0.016) * 0.92 + Math.min(raw, 1) * 0.08;   // media móvil del tiempo real por fotograma
    this.time += dt;
    const t = this.time;
    markUniforms.uTime.value = t;

    if (this.state === 'cinematic') { this.cine.update(dt); this.world.update(dt, t); }
    else if (this.state === 'endcine') this.endCine.update(dt);
    else if (this.state === 'wake') { this.wake.update(dt); this.world.update(dt, t); }
    else if (this.state === 'play') { if (!this.hud.noteOpen) { this.updatePlay(dt, t); this.autoQuality(raw); } }   // leyendo una cinta → pausa
    else if (this.state === 'landing' || this.state === 'message') {
      // cámara lenta recorriendo el centro comercial destruido detrás del menú
      this.camera.position.set(Math.sin(t * 0.05) * 3, 2.2, -14 + Math.cos(t * 0.05) * 6);
      this.camera.lookAt(0, 1.8, -40);
      this.world.update(dt, t);
    }

    // render a texturas: la transmisión (30 fps) y el CCTV
    if (this.broadcast && (this.state !== 'pause')) {
      this.bcFrame = (this.bcFrame || 0) + 1;
      if (this.bcFrame % 2 === 0) this.broadcast.update(dt * 2, this.player ? this.player.camera.rotation : null);
    }
    if (this.weapons) this.weapons.holder.visible = this.state !== 'cinematic' && this.state !== 'wake' && this.state !== 'landing' && this.state !== 'message' && !(this.state === 'endcine' && !this.endCine.showGun);
    if (this.state !== 'loading') {
      const u = this.renderer.u;
      if (this.state === 'play') {
        u.uDamage.value = this.player.hurtT * 0.8 + (this.player.health < 30 ? 0.25 + 0.1 * Math.sin(t * 5) : 0);
        u.uMark.value = this.mark;
        u.uSlow.value += ((this.slowOn ? 1 : 0) - u.uSlow.value) * Math.min(1, dt * 6);
        const near = this.enemies.nearest ?? 99;
        const fear = THREE.MathUtils.clamp(1 - (near - 1.5) / 8, 0, 1) * 0.45;
        u.uFear.value += (fear - u.uFear.value) * Math.min(1, dt * 3);
        this.player.applyShake();
      }
      this.lightPool.update(this.camera);
      this.renderer.render(this.scene, this.camera, t, r => { if (this.state === 'play' && this.anomalies) this.anomalies.renderCCTV(r); });
      if (this.state === 'play') this.player.removeShake();
    }
    this.mouseDX = 0; this.mouseDY = 0;
  }

  updatePlay(dt, t) {
    const P = this.player;
    // cámara lenta: medidor
    if (this.slowOn) { this.slowMeter = Math.max(0, this.slowMeter - dt * 0.18); if (this.slowMeter <= 0) this.slowOn = false; }
    this.enemies.timeScale = this.slowOn ? 0.3 : 1;
    P.update(dt);
    this.weapons.update(dt, this.mouseDX, this.mouseDY);
    this.enemies.update(dt, this.camera, t);
    if (this.chapter) { this.chapter.update(dt); this.anomalies.update(dt, this); }
    if (this.b4) this.b4.update(dt);
    this.world.update(dt, t);
    this.autoPickups();
    this.updateMark(dt);
    // reloj del HUD (avanza con el tiempo de juego)
    const mins = 13 + Math.floor(this.hud.recT / 60);
    this.clockText = `00:${String(mins % 60).padStart(2, '0')}`;
    this.hud.update(dt, this);
    // latido con poca vida
    this.beatT = (this.beatT || 0) - dt;
    if (P.health < 35 && this.beatT <= 0) { sfx.heartbeat(); this.beatT = 0.9; }
    if (P.dead) this.die();
    if (this.debug) this.hud.debug(`pos ${P.pos.x.toFixed(1)}, ${P.pos.z.toFixed(1)}\nenemigos vivos ${this.enemies.aliveCount}\nhumos ${this.enemies.smokes.length}\nanomalías ${this.anomalyTotal}  errores ${this.anomalies.errors}\nmarca ${this.mark.toFixed(2)}  slow ${this.slowMeter.toFixed(2)}\nfiltro ${this.renderer.mode}  calidad ${this.renderer.scale * 100}%  ${this.renderer.target.width}x${this.renderer.target.height}
FPS ${Math.round(1 / this.fpsSm)}  llamadas ${this.renderer.gl.info.render.calls}\n[G] modo dios  [N] 6 anomalías`);
  }

  // "Lo que miras, te mira": mirar una pantalla encendida sube la marca
  updateMark(dt) {
    const cam = this.camera;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    let looking = false;
    for (const s of this.world.screens) {
      if (!s.on || !this.world.root.visible) continue;
      const to = s.mesh.getWorldPosition(new THREE.Vector3()).sub(cam.position);
      const d = to.length();
      if (d < (s.big ? 22 : 9) && to.normalize().dot(fwd) > (s.big ? 0.93 : 0.96)) { looking = true; break; }
    }
    if (looking && this.broadcast.mode !== 'off') this.mark = Math.min(1, this.mark + dt * 0.22);
    else this.mark = Math.max(0, this.mark - dt * 0.06);
    if (looking && !this.lookWarned) { this.lookWarned = true; this.hud.toast('No mires las pantallas…', 2); }
    if (this.mark >= 1 && this.chapter) {
      // el ente te encuentra: aparecen marcados detrás de ti
      this.mark = 0.45;
      const back = new THREE.Vector3(0, 0, 1).applyQuaternion(cam.quaternion).setY(0).normalize();
      for (let i = 0; i < 2; i++) {
        const p = this.player.pos.clone().addScaledVector(back, 6 + i * 2).add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, 0));
        this.enemies.spawnMarcado(THREE.MathUtils.clamp(p.x, -3.5, 3.5), p.z, { state: 'chase' });
      }
      sfx.shriek(); sfx.staticBurst(1);
      this.hud.subtitle('<b>Todas las pantallas:</b> «TE VEO, KAEDE.»', 3);
    }
  }

  die() {
    this.state = 'dead';
    this.weapons.trigger = false;
    this.ignoreUnlock = true;
    this.player.controls.unlock();
    sfx.gameover();
    const causes = ['Te alcanzaron los marcados.', 'El ente encontró un cuerpo nuevo.', 'La señal se cortó.'];
    $('dead-cause').textContent = causes[Math.floor(Math.random() * causes.length)] + '  Rebobina hasta el último punto de control.';
    this.show('dead');
    this.hud.show(false);
  }
}

const game = new Game();
window.__game = game;     // para depurar desde la consola
game.init().catch(err => { console.error(err); $('load-text').textContent = 'Error al cargar: ' + err.message; });
