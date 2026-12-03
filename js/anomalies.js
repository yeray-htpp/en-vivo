// =====================================================================
//  anomalies.js  -  Las anomalías de la planta B1 (10 de las 12)
//
//  Cada anomalía demuestra una técnica del sílabo. Se activa cuando la
//  jugadora llega a su zona y se resuelve CAPTURÁNDOLA con la videocámara.
//    Causa → efecto:
//    - Capturar una anomalía activa      → "Anomalía registrada" + recompensa
//    - Capturar un objeto normal vigilado → error: el ente te ve (+ marca)
//    - 6 anomalías registradas            → el ascensor despierta (B4)
//  (Las anomalías 9 L-System y 12 rasterizado están en B4: boss.js)
// =====================================================================
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { otafukuTex } from './broadcast.js';
import { buildHuman, animate } from './characters.js';
import { sfx } from './audio.js';
import { tex } from './assets.js';

const _v = new THREE.Vector3();

export class Anomalies {
  constructor(scene, world, player, renderer, hud) {
    this.scene = scene; this.world = world; this.player = player; this.renderer = renderer; this.hud = hud;
    this.list = [];
    this.captured = 0;
    this.errors = 0;
    this.onCaptured = () => {};
    this.onError = () => {};
    this.t = 0;
  }

  async build() {
    const W = this.world, A = W.anchors;
    const add = (def) => { const a = { active: false, done: false, targets: [], ...def }; this.list.push(a); return a; };

    // 1 · TRASLACIÓN — un maniquí aparece fuera de la tienda, en el pasillo
    const man = A.mannequins[2];
    const manHome = man.root.position.clone(), manRot = man.root.rotation.y;
    add({ id: 1, name: 'El maniquí que salió del escaparate', tech: 'Traslación (matriz de modelo)', z: -27, targets: [man.root],
      activate() { man.root.position.set(2.6, 0, -40); man.root.rotation.y = 0; },
      update(dt, p) { man.root.rotation.y = Math.atan2(p.x - 2.6, p.z + 40); },
      resolve() { man.root.position.copy(manHome); man.root.rotation.y = manRot; } });
    W.bodies = W.bodies.filter(b => b.rig !== man);      // este maniquí no se puede poseer

    // 2 · ROTACIÓN — los gatos de la fuente giran la cabeza para mirarte
    const cats = A.catStatues;
    const catRot = cats.map(c => c.rotation.y);
    add({ id: 2, name: 'Los gatos que te miran', tech: 'Rotación (eje Y, atan2)', z: -2, targets: cats,
      update(dt, p) { cats.forEach(c => { const target = Math.atan2(p.x - c.position.x, p.z - c.position.z); c.rotation.y += (target - c.rotation.y) * Math.min(1, dt * 2); }); },
      resolve() { cats.forEach((c, i) => (c.rotation.y = catRot[i])); } });

    // 3 · ESCALA — una máquina expendedora crece poco a poco (escala no uniforme)
    const vm = A.vending;
    add({ id: 3, name: 'La máquina que crece', tech: 'Escala no uniforme', z: -80, targets: [vm],
      update(dt) { vm.scale.y = Math.min(1.7, vm.scale.y + dt * 0.03); vm.scale.x = vm.scale.z = 1 + (vm.scale.y - 1) * 0.3; },
      resolve() { vm.scale.set(1, 1, 1); } });

    // 4 · PROYECCIÓN — el pasillo se estira (efecto vértigo: FOV + avance)
    const self4 = add({ id: 4, name: 'El pasillo que se estira', tech: 'Transformación de proyección (FOV)', z: -55, zone: [-66, -54], targets: [],
      update(dt, p, game) {
        const inZone = p.z < -54 && p.z > -66;
        self4.k = (self4.k || 0) + ((inZone ? 1 : 0) - (self4.k || 0)) * Math.min(1, dt * 1.5);
        game.weapons.fovMul = 1 + self4.k * 0.65 * (0.5 + 0.5 * Math.sin(this.t * 0.8));
      },
      resolve(game) { game.weapons.fovMul = 1; } });

    // 5 · VIEWPORT — 4 cámaras de seguridad en una sola textura dividida en 4 viewports;
    //     el monitor 4 muestra a Kaede de espaldas… desde una cámara que no existe
    this.buildCCTV();
    const cc = this.cctv;
    add({ id: 5, name: 'La cámara que no existe', tech: 'Viewport y scissor (4 vistas en 1 textura)', z: -42, targets: [cc.screen],
      activate() { cc.ghostCam = true; }, resolve() { cc.ghostCam = false; } });

    // 6 · LUZ Y SOMBRA — una sombra de persona donde no hay nadie
    const shadowMan = buildHuman({ top: 0, bottom: 0 });
    shadowMan.root.traverse(o => { if (o.isMesh) { o.material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); o.castShadow = true; } });
    animate(shadowMan, 'sway', 0, 1);
    const ramenSpot = new THREE.SpotLight(0xffd8a0, 20, 12, 0.6, 0.4, 1.4);
    ramenSpot.castShadow = true; ramenSpot.shadow.mapSize.set(512, 512);
    ramenSpot.position.set(-9.5, 3.8, -36); ramenSpot.target.position.set(-5.5, 0, -40);
    this.scene.add(ramenSpot, ramenSpot.target);
    // La luz siempre existe (apagada con intensidad 0 y sin actualizar su sombra): si se encendiera con
    // .visible, cambiaría el número de luces y Three.js recompilaría TODOS los shaders (congelón de segundos).
    ramenSpot.intensity = 0; ramenSpot.shadow.autoUpdate = false; ramenSpot.shadow.needsUpdate = true;
    shadowMan.root.position.set(-7.4, 0, -37.6); shadowMan.root.visible = false;
    this.scene.add(shadowMan.root);
    const shadowHit = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.2, 2.5), new THREE.MeshBasicMaterial({ visible: false }));
    shadowHit.position.set(-6.3, 0.1, -39.4); this.scene.add(shadowHit);
    add({ id: 6, name: 'La sombra sin dueño', tech: 'Luz focal + shadow map', z: -33, targets: [shadowHit, shadowMan.root],
      activate() { ramenSpot.intensity = 20; ramenSpot.shadow.autoUpdate = true; shadowMan.root.visible = true; },
      update() { shadowMan.root.rotation.y = Math.sin(this.t * 0.7) * 0.4; },
      resolve() { ramenSpot.intensity = 0; ramenSpot.shadow.autoUpdate = false; shadowMan.root.visible = false; } });

    // 7 · TEXTURA — el póster de la tienda de ropa cambia de cara
    const poster = W.poster, oldMap = poster.material.map;
    add({ id: 7, name: 'El póster que cambió', tech: 'Cambio dinámico de textura (map)', z: -30, targets: [poster],
      activate() { poster.material.map = W.posterAlt; poster.material.needsUpdate = true; },
      resolve() { poster.material.map = oldMap; poster.material.needsUpdate = true; } });

    // 8 · MODELO OBJ — una máscara de Otafuku aparece sobre el banco (OBJLoader)
    const obj = await new Promise(res => new OBJLoader().load('assets/models/otafuku.obj', res, undefined, () => res(null)));
    const mask = obj || new THREE.Group();
    mask.traverse(o => { if (o.isMesh) { o.material = new THREE.MeshStandardMaterial({ map: otafukuTex(), color: 0x8a847a, roughness: 0.75, side: THREE.DoubleSide }); o.castShadow = true; } });
    mask.scale.setScalar(1.6); mask.position.set(-2.6, 0.75, -79); mask.rotation.set(-0.3, Math.PI / 2, 0);
    mask.visible = false; this.scene.add(mask);
    add({ id: 8, name: 'La máscara del banco', tech: 'Carga de modelo .OBJ (OBJLoader)', z: -72, targets: [mask],
      activate() { mask.visible = true; }, update(dt, p) { mask.lookAt(p.x, 0.9, p.z); }, resolve() { mask.visible = false; } });

    // 10 · VERTEX SHADER — un muro de azulejos que respira
    const breath = { value: 0 };
    const geo = new THREE.PlaneGeometry(6, 3.6, 40, 24);
    const bm = new THREE.MeshStandardMaterial({ color: 0xc8c6bc, roughness: 0.6 });
    bm.onBeforeCompile = sh => {
      sh.uniforms.uBreath = breath;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uBreath;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float d = length(position.xy * vec2(0.35, 0.55));
          transformed.z += uBreath * (0.35 * (1.0 - smoothstep(0.0, 1.0, d))) * (0.6 + 0.4 * sin(position.y * 3.0));`);
    };
    // los azulejos del muro se dibujan con una textura propia para que se note la deformación
    // (asignada al crear el material: si llegara después, el shader se recompilaría en pleno juego)
    if (tex.walltile && tex.walltile.col) { const m = tex.walltile.col.clone(); m.repeat.set(4, 2.4); m.needsUpdate = true; bm.map = m; }
    const wall = new THREE.Mesh(geo, bm);
    wall.position.set(-3.98, 1.8, -60); wall.rotation.y = Math.PI / 2; this.scene.add(wall);
    add({ id: 10, name: 'El muro que respira', tech: 'Vertex shader (desplazamiento de vértices)', z: -52, targets: [wall],
      update() { breath.value = 0.5 + 0.5 * Math.sin(this.t * 1.6); }, resolve() { breath.value = 0; } });

    // 11 · FRAGMENT SHADER — en la tienda de electrónica, los ojos de Mio te siguen
    const eyeUniforms = { uTime: { value: 0 }, uLook: { value: new THREE.Vector2() } };
    const eyeMat = new THREE.ShaderMaterial({
      uniforms: eyeUniforms,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform vec2 uLook; varying vec2 vUv;
        float r(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
        float eye(vec2 p, vec2 c, vec2 look){
          vec2 q = (p - c) * vec2(1.0, 2.2);
          float white = smoothstep(0.17, 0.15, length(q));
          float iris = smoothstep(0.075, 0.06, length(q - look * 0.06));
          float pupil = smoothstep(0.03, 0.02, length(q - look * 0.065));
          return white * (1.0 - iris * 0.75) - pupil * 0.3;
        }
        void main(){
          vec2 p = vUv;
          float skin = 0.55 + 0.05 * r(floor(p * 60.0));
          vec3 col = vec3(skin, skin * 0.82, skin * 0.72);
          float e = eye(p, vec2(0.3, 0.55), uLook) + eye(p, vec2(0.7, 0.55), uLook);
          col = mix(col, vec3(0.9), clamp(e, 0.0, 1.0));
          col = mix(col, vec3(0.05), step(e, -0.1));
          float blink = step(0.97, fract(uTime * 0.23));
          col = mix(col, vec3(skin * 0.7, skin * 0.55, skin * 0.45), blink * step(0.4, p.y) * step(p.y, 0.7));
          col *= 0.85 + 0.15 * sin(p.y * 300.0 + uTime * 10.0);
          col += (r(p * 200.0 + uTime) - 0.5) * 0.12;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const tvScreens = W.screens.filter(s => !s.big && A.tvShop && s.mesh.position.distanceTo(A.tvShop) < 6);
    const tvOld = tvScreens.map(s => s.mesh.material);
    add({ id: 11, name: 'Los ojos de las pantallas', tech: 'Fragment shader (ojos procedurales)', z: -23, targets: tvScreens.map(s => s.mesh),
      activate() { tvScreens.forEach(s => (s.mesh.material = eyeMat)); },
      update(dt, p) {
        eyeUniforms.uTime.value = this.t;
        if (A.tvShop) { const dx = p.x - A.tvShop.x, dz = p.z - A.tvShop.z; eyeUniforms.uLook.value.set(THREE.MathUtils.clamp(-dz * 0.25, -1, 1), THREE.MathUtils.clamp((p.y - 1.6) * 0.5, -1, 1)); }
      },
      resolve() { tvScreens.forEach((s, i) => (s.mesh.material = tvOld[i])); } });

    // objetos vigilados: si los capturas sin anomalía, es un error
    this.decoys = [...A.mannequins.filter(m => m !== man).map(m => m.root), ...A.souvenirCats, W.anchors.vending].filter(Boolean);
  }

  // ---------------------------------------------------------------- CCTV (4 viewports en 1 textura)
  buildCCTV() {
    const W = this.world, a = W.anchors.cctv;
    const rt = new THREE.WebGLRenderTarget(640, 360);
    const cams = [
      [new THREE.Vector3(10, 7, 2), new THREE.Vector3(0, 0, -12)],      // plaza
      [new THREE.Vector3(3.5, 3.6, -26), new THREE.Vector3(0, 0, -45)], // pasillo norte
      [new THREE.Vector3(-3.5, 3.6, -88), new THREE.Vector3(0, 0, -60)],// pasillo sur / ascensor
      null,                                                              // cámara 4: la que no existe
    ].map(c => { const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 80); if (c) { cam.position.copy(c[0]); cam.lookAt(c[1]); } return cam; });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.07), new THREE.MeshBasicMaterial({ map: rt.texture, toneMapped: false }));
    screen.position.set(a.x, a.y, a.z); screen.rotation.y = a.ry; screen.rotation.x = -0.15;
    this.scene.add(screen);
    // la niña solo es visible para la cámara 4 (capa 2)
    const girl = buildHuman({ top: 0xb02a3a, bottom: 0xb02a3a, female: true, hairLong: true, skirt: true, scale: 0.62, noFace: true });
    const mk = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12, -Math.PI / 2.4, Math.PI / 1.2, 0.2, Math.PI * 0.75), new THREE.MeshStandardMaterial({ map: otafukuTex(), side: THREE.DoubleSide }));
    mk.position.set(0, 0.11, 0.025); girl.joints.head.add(mk);
    girl.root.traverse(o => o.layers.set(2));
    this.scene.add(girl.root);
    const label = document.createElement('canvas'); label.width = 640; label.height = 360;
    this.cctv = { rt, cams, screen, girl, ghostCam: false, t: 0 };
  }

  renderCCTV(r) {
    const c = this.cctv; if (!c) return;
    const p = this.player.pos;
    const a = this.world.anchors.cctv;
    if (Math.hypot(p.x - a.x, p.z - a.z) > 16) return;   // solo si estás cerca (rendimiento)
    c.t++; if (c.t % 2) return;                           // a 30 fps
    // cámara 4: detrás de Kaede (o en una esquina si no hay anomalía)
    const cam4 = c.cams[3];
    if (c.ghostCam) {
      const back = new THREE.Vector3(0, 0, 1).applyQuaternion(this.player.camera.quaternion).setY(0).normalize();
      cam4.position.copy(p).addScaledVector(back, 3.2).setY(2.6);
      cam4.lookAt(p.x, 1.2, p.z);
      c.girl.root.visible = true;
      c.girl.root.position.copy(p).addScaledVector(back, 1.1).setY(0);
      c.girl.root.rotation.y = Math.atan2(-back.x, -back.z);
      cam4.layers.enable(2);
    } else {
      cam4.position.set(-9, 3.6, -45); cam4.lookAt(-6, 0, -50);
      c.girl.root.visible = false;
    }
    const W2 = 320, H2 = 180;
    // viewport y scissor POR render target (sem. 5): cuatro cámaras en una textura
    c.screen.visible = false;                              // evita el bucle de realimentación
    const prev = r.getRenderTarget();
    c.rt.scissorTest = true;
    c.cams.forEach((cam, i) => {
      const x = (i % 2) * W2, y = (i < 2 ? 1 : 0) * H2;
      c.rt.viewport.set(x, y, W2, H2); c.rt.scissor.set(x, y, W2, H2);
      r.setRenderTarget(c.rt);
      r.clear();
      r.render(this.scene, cam);
    });
    c.rt.scissorTest = false;
    c.rt.viewport.set(0, 0, c.rt.width, c.rt.height); c.rt.scissor.set(0, 0, c.rt.width, c.rt.height);
    c.screen.visible = true;
    r.setRenderTarget(prev);
  }

  // ---------------------------------------------------------------- lógica
  update(dt, game) {
    this.t += dt;
    const p = this.player.pos;
    for (const a of this.list) {
      if (a.done) continue;
      if (!a.active && p.z < a.z) { a.active = true; a.activate && a.activate.call(this, game); }
      if (a.active && a.update) a.update.call(this, dt, p, game);
    }
  }

  // Devuelve 'anomaly' | 'error' | 'none'
  tryCapture(origin, dir, wallDist) {
    const ray = new THREE.Raycaster(origin, dir, 0, Math.min(40, wallDist + 0.6));
    // anomalías de zona (no tienen objeto): basta con grabar mientras ocurren
    for (const a of this.list) {
      if (a.active && !a.done && a.zone && this.player.pos.z < a.zone[1] && this.player.pos.z > a.zone[0]) return this.resolve(a);
    }
    let best = null, bd = Infinity;
    for (const a of this.list) {
      if (!a.active || a.done || !a.targets.length) continue;
      const hits = ray.intersectObjects(a.targets, true);
      if (hits.length && hits[0].distance < bd) { bd = hits[0].distance; best = a; }
    }
    if (best) return this.resolve(best);
    const dh = ray.intersectObjects(this.decoys, true);
    if (dh.length) { this.errors++; this.onError(); return 'error'; }
    return 'none';
  }

  resolve(a, game) {
    a.done = true; a.active = false;
    a.resolve && a.resolve.call(this, this.game);
    this.captured++;
    sfx.correct();
    this.onCaptured(a);
    return 'anomaly';
  }
}
