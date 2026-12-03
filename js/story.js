// =====================================================================
//  story.js  -  Capítulo B1: encuentros, pistas de Mio, cintas, teléfono
//
//  Pistas VERDADERAS: mensajes con el pintalabios rojo de Mio.
//  Pistas FALSAS: el ente imita a Mio en las pantallas ("mírame").
//  Regla del juego: el pintalabios dice la verdad; las pantallas mienten.
// =====================================================================
import * as THREE from 'three';
import { lipstickTex, canvasTex } from './assets.js';
import { buildHuman, animate, OUTFITS } from './characters.js';
import { sfx } from './audio.js';

export const TAPES = [
  { id: 'cinta1', title: 'Cinta de Goto n.º 1 — "Prueba de cámara"', who: 'goto',
    text: 'Goto: Prueba, prueba. 22:40. Mio quiere entrar por el pasillo de servicio a las 23:50, en directo.\nGoto: Le he dicho que el plano de 1987 tiene una hoja arrancada. Se ha reído.\nMio: "Si no existe, no pasa nada. Y si existe, es la noticia del año."' },
  { id: 'cinta2', title: 'Cinta de Goto n.º 2 — "El guardia"', who: 'goto',
    text: 'Guardia: ¿B4? Aquí no hay B4. El ascensor llega a B1 y punto.\nGoto: ¿Y ese botón tapado con cinta?\nGuardia: …Eso lo pusieron antes de que yo entrara. Dicen que si lo presionas, el ascensor te pregunta cuántos son.' },
  { id: 'cinta3', title: 'Cinta de Goto n.º 3 — "Ofuda"', who: 'goto',
    text: 'Goto: Hay papeles pegados en la puerta. Sellos. Seis.\nMio (bajito): "No los toques con la mano. Mi abuela decía que un ofuda no se arranca: se quema."\nMio: "…Pero no tenemos fuego. Y en antena quedan cuatro minutos."' },
  { id: 'cinta4', title: 'Cinta de Goto n.º 4 — "1954"', who: 'goto',
    text: 'Goto (leyendo un archivo): "Aldea de Hoshimi, luna roja de 1954. Se elige a una niña. Se le pone la máscara de Otafuku para que sonría por todos. Se la baja al pozo con las desgracias del año."\nGoto: El nombre está tachado. Solo se lee la primera sílaba: "Tsu…"' },
  { id: 'cinta5', title: 'Cinta de Goto n.º 5 — "La pantalla"', who: 'goto',
    text: 'Goto: Cuando Mio arrancó el sello, la vi en el visor. Una niña. Detrás de ella.\nGoto: No estaba en el pasillo. Estaba en la imagen.\nGoto: Creo que no viene por las puertas. Viene por las pantallas. Por lo que la gente mira.' },
  { id: 'cinta6', title: 'Cinta de Goto n.º 6 — (sin etiqueta)', who: 'mio', secret: true,
    text: 'Mio (susurrando, muy cerca del micrófono): "Kaede. Si encuentras esto, no le hagas daño. No es mala. Nunca la contaron."\nMio: "Se llama Tsuyu. Tsuyu Hoshimi. Dilo en voz alta. Nadie lo ha dicho en setenta años."' },
];

export class ChapterB1 {
  constructor(game) {
    this.g = game;
    this.events = [];
    this.flags = {};
    this.interact = [];       // {pos, radius, text, action, once}
    this.t = 0;
    this.fakeT = 25;
  }

  start(skipIntro) {
    const g = this.g, W = g.world, E = g.enemies;
    g.hud.objective('Toma la videocámara del maletín TV HOSHIMI (plaza, adelante a la izquierda, antes del pasillo). Tecla E.');
    // --- cuerpo del guardia con la pistola (ya recogida en la cinemática)
    const guard = buildHuman({ ...OUTFITS[4] });
    guard.root.position.set(1.5, 0, -6.5); guard.root.rotation.y = 0.6;
    animate(guard, 'downed', 9, 1); g.scene.add(guard.root);

    // --- maletín del equipo de TV con la videocámara de repuesto de Goto (+ cinta 1)
    const caseObj = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.35, 0.45), new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.5 }));
    caseObj.position.set(-7.6, 0.18, -21); caseObj.rotation.y = 0.4; g.scene.add(caseObj);
    const tvTag = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.12), new THREE.MeshBasicMaterial({ map: canvasTex(256, 64, (c, w, h) => { c.fillStyle = '#d01020'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 34px sans-serif'; c.fillText('TV HOSHIMI', 20, 44); }) }));
    tvTag.position.set(-7.6, 0.36, -21); tvTag.rotation.set(-Math.PI / 2, 0, 0.4); g.scene.add(tvTag);
    this.addInteract(new THREE.Vector3(-7.6, 0, -21), 1.8, 'E — Tomar la videocámara de Goto', () => {
      g.weapons.hasCamera = true;
      sfx.pickup();
      g.hud.toast('VIDEOCÁMARA obtenida — C o clic derecho', 3);
      g.hud.subtitle('Graba lo que no esté bien. Y si algo sale de un cuerpo… <b>grábalo antes de que escape</b>.', 6);
      this.objKey = null;      // el objetivo con contador lo escribe update()
      this.giveTape(0);
      caseObj.material.color.set(0x333333);
    });

    // --- pistas de Mio (pintalabios) — verdaderas
    this.lipstick(-11.75, 1.8, -3, Math.PI / 2, 'KAEDE\nNO MIRES LAS\nPANTALLAS');
    this.lipstick(-3.98, 1.7, -27.5, Math.PI / 2, 'LA CÁMARA\nLOS SELLA');
    this.lipstick(3.98, 1.7, -51, -Math.PI / 2, 'EL ASCENSOR\nDESPIERTA SI\nVES 6 COSAS');
    this.lipstick(-3.98, 1.7, -70, Math.PI / 2, 'LA DE LA TELE\nNO SOY YO');
    this.lipstick(-2.5, 1.7, -95.75, 0, 'B4');

    // --- cintas de Goto
    const tapeSpots = [null, [-8.2, 0.95, -37], [9.6, 0.95, -48.4], [-9.4, 0.4, -79], [3.2, 0.2, -61], [10.2, 0.3, -68.8]];
    tapeSpots.forEach((sp, i) => { if (sp) this.addTape(i, new THREE.Vector3(...sp)); });

    // --- objetos
    // munición: cada caja da ~2 cargadores de cada arma desbloqueada
    W.addPickup('ammo', -3.2, 0.25, -12, 2);
    W.addPickup('ammo', 6.0, 0.25, -20, 2);
    W.addPickup('ammo', 9.0, 0.95, -38.8, 2);
    W.addPickup('ammo', -3.0, 0.25, -47, 2);
    W.addPickup('ammo', -2.8, 0.25, -58, 2);
    W.addPickup('ammo', 3.0, 0.25, -69, 2);
    W.addPickup('ammo', 2.9, 0.25, -83, 2);
    W.addPickup('ammo', -2.0, 0.25, -91, 2);
    W.addPickup('medkit', 8.5, 0.3, -2, 35);
    W.addPickup('medkit', -8.6, 0.95, -75.5, 40);
    W.addPickup('ofuda', 6.5, 1.2, -16, 1);
    W.addPickup('ofuda', -6.5, 1.0, -46.5, 1);
    W.addPickup('ofuda', 2.5, 1.0, -66, 1);
    W.addPickup('ofuda', -2.6, 0.9, -88, 1);
    W.addPickup('shotgun', -8.5, 0.9, -81.5, 6);

    // --- encuentros (por posición de la jugadora)
    this.trigger(-4.0, () => {
      // nada más despertar: algo se arrastra fuera del agua
      const e = E.spawnMarcado(-4, -15, { outfit: OUTFITS[3], state: 'chase', speed: 2.2, hp: 3 });
      e.rig.joints.hips.position.y = 0.3;
      g.hud.subtitle('<b>Kaede:</b> ¿Señora…? ¿Está bien…?', 3);
      sfx.growl(E.rel(e.root.position));
    }, true);
    this.trigger(-8, () => {
      E.spawnMarcado(4.5, -17.5, { outfit: OUTFITS[0], routine: 'bow' });
      E.spawnMarcado(-9, -11, { outfit: OUTFITS[5], routine: 'phone' });
      E.spawnMarcado(8, -21, { outfit: OUTFITS[1], routine: 'sway' });
    });
    this.trigger(-26, () => {
      g.setCheckpoint(0, -24, Math.PI);
      E.spawnMarcado(-7.5, -38, { outfit: OUTFITS[6], routine: 'scan' });
      E.spawnMarcado(1.5, -37, { outfit: OUTFITS[2], routine: 'sway' });
      E.spawnMarcado(-1.5, -44, { outfit: OUTFITS[0], routine: 'bow' });
    });
    this.trigger(-31, () => {
      // un maniquí de la tienda de ropa despierta (tsukumogami)
      const b = W.bodies.find(x => x.kind === 'maniqui' && x.alive);
      if (b) { b.alive = false; const m = E.spawnManiqui(b.rig); m.state = 'chase'; g.hud.subtitle('<b>Kaede:</b> …Ese maniquí estaba de espaldas.', 3.5); sfx.creak(E.rel(b.rig.root.position)); }
    });
    this.trigger(-53, () => {
      // zona inundada: una yūrei se arrastra bajo el agua y dos marcados
      const y = E.spawnMarcado(-1, -66, { outfit: { top: 0xe8e4dc, bottom: 0xe8e4dc, female: true, hairLong: true, hairOverFace: true, skin: 0xcfcfcf }, state: 'chase', speed: 4.2, hp: 4 });
      y.crawl = true;
      E.spawnMarcado(2.5, -70, { outfit: OUTFITS[4], routine: 'sway' });
      E.spawnMarcado(-2.5, -73, { outfit: OUTFITS[3], routine: 'phone' });
      g.player.shake = 0.4; sfx.rumble();
      g.setCheckpoint(0, -52, Math.PI);
    });
    this.trigger(-74, () => {
      g.setCheckpoint(0, -72, Math.PI);
      E.spawnMarcado(-8, -80, { outfit: OUTFITS[2], routine: 'sway' });
      E.spawnMarcado(8.5, -85, { outfit: OUTFITS[1], routine: 'scan' });
      E.spawnSwarm(0, -92, 9);
    });
    // teléfono público: llama Mio (la de verdad)
    this.trigger(-86, () => {
      sfx.phone(E.rel(new THREE.Vector3(3.5, 1.4, -92)));
      setTimeout(() => sfx.phone(E.rel(new THREE.Vector3(3.5, 1.4, -92))), 2600);
      this.addInteract(new THREE.Vector3(3.2, 0, -92), 1.8, 'E — Contestar el teléfono', () => {
        this.say('tel_mio1', '<b>Mio (teléfono):</b> ¿Kaede? Kaede, soy yo. No la de las pantallas: <b>yo</b>.', 'mio', 5);
        setTimeout(() => this.say('tel_mio2', '<b>Mio:</b> Estoy abajo. En el piso que no existe. Graba seis cosas que estén mal y el ascensor bajará.', 'mio', 6), 5200);
        setTimeout(() => this.say('tel_mio3', '<b>Mio:</b> Y… si sale algo de un cuerpo, no dejes que toque a otro. Se juntan.', 'mio', 5), 11500);
      });
    });

    // seguridad: al tomar el subfusil suena la alarma y entra un enjambre
    const smgP = W.pickups.find(p => p.kind === 'smg');
    if (smgP) smgP.onTake = () => {
      g.hud.subtitle('<b>Megafonía:</b> «Atención. Se ruega a los clientes que miren las pantallas.»', 4);
      g.setCheckpoint(6, -48, Math.PI / 2);
      setTimeout(() => { if (g.chapter !== this) return; E.spawnSwarm(0, -30, 10); E.spawnMarcado(0, -58, { outfit: OUTFITS[4], state: 'chase' }); }, 2500);
    };
    this.g.world.setElevatorText('▼ B1');
  }

  // ------------------------------------------------------------ helpers
  trigger(z, fn, immediate = false) { this.events.push({ z, fn, done: false, immediate }); }
  addInteract(pos, radius, text, action, once = true) { const it = { pos, radius, text, action, once, used: false }; this.interact.push(it); return it; }
  lipstick(x, y, z, ry, text) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshStandardMaterial({ map: lipstickTex(text), transparent: true, depthWrite: false, roughness: 0.4 }));
    m.position.set(x + Math.sin(ry) * 0.03, y, z + Math.cos(ry) * 0.03); m.rotation.y = ry;
    this.g.scene.add(m);
  }
  addTape(i, pos) {
    const tape = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.025, 0.105), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 }));
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.05), new THREE.MeshStandardMaterial({ color: TAPES[i].secret ? 0xcc2222 : 0xefe8d6, emissive: 0x332211, emissiveIntensity: 0.4 }));
    lab.rotation.x = -Math.PI / 2; lab.position.y = 0.013;
    tape.add(body, lab); tape.position.copy(pos); tape.scale.setScalar(1.6);
    this.g.scene.add(tape);
    const glow = new THREE.PointLight(0xffe0a0, 0.5, 1.6, 2); glow.position.copy(pos).add(new THREE.Vector3(0, 0.3, 0)); this.g.scene.add(glow);
    this.addInteract(pos, 1.6, `E — Recoger la cinta n.º ${i + 1}`, () => { this.g.scene.remove(tape); this.g.scene.remove(glow); this.giveTape(i); });
  }
  giveTape(i) {
    const g = this.g, T = TAPES[i];
    g.tapes++; g.tapeFlags[i] = true;
    sfx.note();
    g.hud.note(T.title, T.text);
    g.save();
  }
  say(id, html, who, secs) {
    this.g.hud.subtitle(html, secs);
  }

  // ------------------------------------------------------------ bucle
  update(dt) {
    const g = this.g, p = g.player.pos;
    this.t += dt;
    for (const ev of this.events) if (!ev.done && (p.z < ev.z || (ev.immediate && this.t > 5))) { ev.done = true; ev.fn(); }
    // interacción con E
    let near = null;
    for (const it of this.interact) {
      if (it.used) continue;
      if (Math.hypot(p.x - it.pos.x, p.z - it.pos.z) < it.radius) { near = it; break; }
    }
    this.near = near;
    g.hud.prompt(near && !g.hud.noteOpen ? near.text : null);

    // el ente imita a Mio en las pantallas (pista falsa)
    this.fakeT -= dt;
    if (this.fakeT <= 0 && g.broadcast.mode === 'static') {
      this.fakeT = 28 + Math.random() * 20;
      const lines = [
        ['fake1', 'Kaede… mírame. Estoy en la pantalla grande.'],
        ['fake2', 'Hermanita, ven a la tienda de electrónica. Aquí estoy a salvo.'],
        ['fake3', 'No hagas caso al pintalabios. Esa no soy yo.'],
        ['fake4', '¿Cuántos son? Cuéntenlos. Cuéntenlos en voz alta.'],
      ];
      const [id, line] = lines[Math.floor(Math.random() * lines.length)];
      g.broadcast.mode = 'fake'; g.broadcast.fakeText = line;
      g.hud.subtitle(`<b>¿Mio? (pantallas):</b> ${line}`, 5);
      setTimeout(() => { if (g.broadcast.mode === 'fake') g.broadcast.mode = 'static'; }, 6000);
    }

    // objetivo con contador mientras se buscan anomalías (antes de despertar el ascensor)
    if (g.weapons.hasCamera && !this.flags.elevator) {
      const n = Math.min(6, g.anomalyTotal), key = 'anom' + n;
      if (this.objKey !== key) { this.objKey = key; g.hud.objective(`Graba anomalías con la videocámara (C o clic derecho para sacarla; apunta a lo que no esté bien): ${n}/6. Con 6, despierta el ascensor del fondo del pasillo.`); }
    }
    // círculo rojo frente al ascensor mientras espera que te pares encima
    const mk = g.world.elevMarker;
    if (mk) { mk.visible = !!this.flags.elevator && !this.flags.elevatorCalled; if (mk.visible) mk.material.opacity = 0.45 + 0.3 * Math.sin(this.t * 5); }
    // ascensor: 6 anomalías → baja; hay que aguantar hasta que llegue
    if (!this.flags.elevator && g.anomalyTotal >= 6) {
      this.flags.elevator = true;
      g.world.setElevatorText('▼ B4', '#ff2020');
      sfx.elevator();
      g.hud.toast('El ascensor ha despertado. Indica B4.', 4);
      g.hud.objective('Ve al ascensor del fondo del pasillo y párate en el círculo rojo frente a sus puertas.');
    }
    if (this.flags.elevator && !this.flags.elevatorCalled && p.z < -91 && Math.abs(p.x) < 2) {
      this.flags.elevatorCalled = true;
      this.elevT = 20;
      g.hud.objective('Aguanta frente al ascensor hasta que llegue (cuenta atrás en el panel de arriba).');
      g.hud.subtitle('<b>Ascensor:</b> «¿Cuántos son?»', 4);
      g.player.shake = 0.5; sfx.rumble();
      // oleada final con fusión
      const a = g.enemies.spawnMarcado(-2, -80, { state: 'chase' });
      const b = g.enemies.spawnMarcado(2, -79, { state: 'chase' });
      g.enemies.spawnSwarm(0, -76, 10);
      setTimeout(() => { if (g.chapter === this && a.alive && b.alive) { a.alive = false; g.enemies.removeHitboxes(a); g.scene.remove(a.root); b.alive = false; g.enemies.removeHitboxes(b); g.scene.remove(b.root); g.enemies.spawnFusion(0, -80, a.rig, b.rig); g.hud.toast('¡Se FUSIONARON dos cuerpos!', 2.5); } }, 5000);
    }
    if (this.flags.elevatorCalled && !this.flags.elevatorOpen) {
      this.elevT -= dt;
      g.world.setElevatorText(`▼ B4  ${Math.max(0, Math.ceil(this.elevT))}`, '#ff2020');
      if (this.elevT <= 0) {
        this.flags.elevatorOpen = true;
        sfx.elevator();
        g.hud.objective('¡Las puertas están abiertas! Entra en el ascensor.');
        this.openT = 0;
      }
    }
    if (this.flags.elevatorOpen) {
      this.openT = Math.min(1, this.openT + dt * 0.8);
      g.world.elevDoorL.position.x = -0.55 - this.openT * 1.0;
      g.world.elevDoorR.position.x = 0.55 + this.openT * 1.0;
      if (this.openT >= 1 && !this.flags.end) {
        // la pared del fondo deja pasar: al cruzar el umbral, fin del capítulo
        if (p.z < -96.4 && Math.abs(p.x) < 1.2) { this.flags.end = true; g.endChapter('b1'); }
      }
    }
    if (this.flags.elevatorOpen && !this.flags.colliderOpened) {
      this.flags.colliderOpened = true;
      // abrir hueco en la pared del ascensor
      g.world.colliders = g.world.colliders.filter(c => !(c.minZ < -96 && c.maxZ > -96.5 && c.minX < 0 && c.maxX > 0));
      g.world.colliders.push({ minX: -4, maxX: -0.9, minZ: -96.6, maxZ: -95.9 }, { minX: 0.9, maxX: 4, minZ: -96.6, maxZ: -95.9 }, { minX: -4, maxX: 4, minZ: -98.2, maxZ: -97.6 });
    }
  }

  onInteract() {
    if (this.g.hud.noteOpen) { if (this.g.hud.noteCanClose) this.g.hud.closeNote(); return true; }
    const it = this.near;
    if (!it) return false;
    if (it.once) it.used = true;
    it.action();
    return true;
  }
}
