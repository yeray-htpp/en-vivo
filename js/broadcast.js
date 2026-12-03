// =====================================================================
//  broadcast.js  -  La transmisión "EN VIVO" que se ve en las pantallas
//
//  Una segunda escena 3D (el pasillo de servicio por donde camina Mio)
//  se renderiza a una textura (render to texture) y se compone con un
//  rótulo de noticiero dibujado en canvas. Esa textura final se usa en
//  TODAS las pantallas del centro comercial.
//  La cara de Mio tiene un "morph target": el vertex shader interpola
//  entre la cara normal y la deformada (morphing, sem. 15).
// =====================================================================
import * as THREE from 'three';
import { buildHuman, animate } from './characters.js';
import { canvasTex } from './assets.js';

const RT_W = 512, RT_H = 288;

export function otafukuTex(hannya = 0) {
  return canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = hannya ? '#d8cfc0' : '#f6efe6'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#e8a0a0';
    g.beginPath(); g.ellipse(W * 0.28, H * 0.62, 26, 16, 0, 0, 7); g.ellipse(W * 0.72, H * 0.62, 26, 16, 0, 0, 7); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath(); g.arc(W * 0.34, H * 0.48, 16, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
    g.beginPath(); g.arc(W * 0.66, H * 0.48, 16, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
    g.fillStyle = '#111';
    g.beginPath(); g.ellipse(W * 0.38, H * 0.27, 14, 7, 0, 0, 7); g.ellipse(W * 0.62, H * 0.27, 14, 7, 0, 0, 7); g.fill();
    g.fillStyle = '#b3121b'; g.beginPath(); g.ellipse(W / 2, H * 0.75, 12, 7, 0, 0, 7); g.fill();
  });
}

export class Broadcast {
  constructor(renderer) {
    this.renderer = renderer;
    this.rtScene = new THREE.WebGLRenderTarget(RT_W, RT_H);
    this.rtFinal = new THREE.WebGLRenderTarget(RT_W, RT_H);
    this.rtFinal.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture = this.rtFinal.texture;
    this.mode = 'live';           // live | static | eyes | off | fake | test
    this.t = 0;
    this.morph = 0;               // 0..1 cara deformada
    this.camFall = 0;             // la cámara de Goto cae
    this.girl = 0;                // 0..1 aparece la niña al fondo
    this.ticker = 'ÚLTIMA HORA: Vecinos denuncian ruidos bajo el centro comercial Hoshimi · Los planos oficiales muestran solo 3 sótanos · ';
    this.buildScene();
    this.buildComposite();
  }

  buildScene() {
    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color(0x050608);
    s.fog = new THREE.FogExp2(0x050608, 0.09);
    this.cam = new THREE.PerspectiveCamera(50, RT_W / RT_H, 0.05, 60);
    // pasillo de servicio: hormigón, tuberías, luz de emergencia
    const conc = new THREE.MeshStandardMaterial({ color: 0x5a5852, roughness: 0.95 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(3, 30), conc); floor.rotation.x = -Math.PI / 2; s.add(floor);
    const ceil = floor.clone(); ceil.rotation.x = Math.PI / 2; ceil.position.y = 2.6; s.add(ceil);
    for (const sx of [-1.5, 1.5]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(30, 2.6), conc); w.position.set(sx, 1.3, 0); w.rotation.y = -Math.sign(sx) * Math.PI / 2; s.add(w); }
    const pipeM = new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.5, metalness: 0.6 });
    for (let i = 0; i < 3; i++) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 30, 8), pipeM); p.rotation.x = Math.PI / 2; p.position.set(1.3, 2.3 - i * 0.18, 0); s.add(p); }
    // puerta sellada con ofuda al fondo
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.1), new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.7, metalness: 0.3 }));
    door.position.set(0, 1.1, -9); s.add(door);
    this.ofudas = [];
    const ofM = new THREE.MeshStandardMaterial({ color: 0xefe4c4, roughness: 0.9 });
    for (let i = 0; i < 6; i++) { const o = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.42), ofM); o.position.set(-0.45 + (i % 3) * 0.45, 0.8 + Math.floor(i / 3) * 0.7, -8.94); o.rotation.z = (Math.random() - 0.5) * 0.3; s.add(o); this.ofudas.push(o); }
    // luces
    s.add(new THREE.HemisphereLight(0x8a94a8, 0x1a1410, 0.4));
    this.lamp = new THREE.SpotLight(0xfff2dd, 30, 20, 0.5, 0.6, 1.4);   // linterna de la cámara de Goto
    this.cam.add(this.lamp); this.cam.add(this.lamp.target); this.lamp.target.position.set(0, 0, -1);
    s.add(this.cam);
    const red = new THREE.PointLight(0xff2010, 3, 8, 1.6); red.position.set(0, 2.3, -7.5); s.add(red); this.red = red;

    // Mio (reportera) con micrófono, cara con morph target
    this.mio = buildHuman({ top: 0x1f2c44, bottom: 0x1a1a1f, female: true, hairLong: true, mic: true, skin: 0xe2c2aa, tie: 0xd01020, scale: 1 });
    this.mio.root.position.set(0, 0, -2.4);
    s.add(this.mio.root);
    this.addFaceMorph(this.mio);

    // Tsuyu (niña con máscara de Otafuku)
    this.tsuyu = buildHuman({ top: 0xb02a3a, bottom: 0xb02a3a, female: true, hairLong: true, skirt: true, skin: 0xe8d0c0, scale: 0.62, noFace: true });
    const mask = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12, -Math.PI / 2.4, Math.PI / 1.2, 0.2, Math.PI * 0.75), new THREE.MeshStandardMaterial({ map: otafukuTex(), roughness: 0.5, side: THREE.DoubleSide }));
    mask.position.set(0, 0.11, 0.025); this.tsuyu.joints.head.add(mask);
    this.tsuyu.root.position.set(0.3, 0, -7.4);
    this.tsuyu.root.visible = false;
    s.add(this.tsuyu.root);
  }

  // Cara: la esfera del cráneo recibe un morph target (mandíbula estirada, ojos hundidos)
  addFaceMorph(rig) {
    const g = new THREE.SphereGeometry(0.11, 24, 18);
    const pos = g.attributes.position;
    const tgt = new Float32Array(pos.array.length);
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (y < 0) { y *= 2.2; x *= 0.75; }                              // mandíbula que se descuelga
      if (z > 0.06 && y > 0.0 && y < 0.06) z -= 0.05;                   // cuencas hundidas
      if (z > 0.07 && y < -0.02) { z += 0.03; y -= 0.03; }              // boca que se abre
      x += Math.sin(y * 60) * 0.008;                                    // deformación irregular
      tgt[i * 3] = x; tgt[i * 3 + 1] = y; tgt[i * 3 + 2] = z;
    }
    g.morphAttributes.position = [new THREE.BufferAttribute(tgt, 3)];
    rig.skull.geometry.dispose();
    rig.skull.geometry = g;
    rig.skull.updateMorphTargets();
    rig.skull.morphTargetInfluences[0] = 0;
    // ojos negros que aparecen con el morph
    const eyeM = new THREE.MeshBasicMaterial({ color: 0x000000 });
    rig.voidEyes = [];
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), eyeM); e.position.set(sx * 0.038, 0.12, 0.085); e.scale.set(1, 1.6, 0.5); e.visible = false; rig.joints.head.add(e); rig.voidEyes.push(e); }
  }

  buildComposite() {
    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.width = RT_W; this.overlayCanvas.height = RT_H;
    this.overlayTex = new THREE.CanvasTexture(this.overlayCanvas);
    this.compMat = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: this.rtScene.texture }, tOver: { value: this.overlayTex }, uTime: { value: 0 }, uStatic: { value: 0 }, uMode: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tScene, tOver; uniform float uTime, uStatic; uniform int uMode; varying vec2 vUv;
        float r(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
        void main(){
          vec2 uv = vUv;
          uv.x += (r(vec2(floor(uv.y * 90.0), floor(uTime * 20.0))) - 0.5) * 0.02 * uStatic;
          vec3 c = texture2D(tScene, uv).rgb;
          c = pow(c, vec3(1.0/2.2));
          vec4 o = texture2D(tOver, vUv);
          c = mix(c, o.rgb, o.a);
          float st = r(floor(vUv * vec2(240.0, 135.0)) + floor(uTime * 30.0));
          c = mix(c, vec3(st), uStatic);
          c *= 0.92 + 0.08 * sin(vUv.y * 600.0);
          if (uMode == 1) c = vec3(0.0);
          gl_FragColor = vec4(c, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.compScene = new THREE.Scene();
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.compMat); q.frustumCulled = false;
    this.compScene.add(q);
    this.compCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.lastOverlay = -1;
  }

  drawOverlay() {
    const g = this.overlayCanvas.getContext('2d'), W = RT_W, H = RT_H;
    g.clearRect(0, 0, W, H);
    if (this.mode === 'static' || this.mode === 'off') return;
    if (this.mode === 'fake' || this.mode === 'eyes') {
      g.fillStyle = 'rgba(180,0,0,0.85)'; g.fillRect(14, 14, 74, 22);
      g.fillStyle = '#fff'; g.font = 'bold 15px sans-serif'; g.fillText('● 生放送', 20, 31);
      if (this.fakeText) {
        g.fillStyle = 'rgba(0,0,0,0.7)'; g.fillRect(0, H - 56, W, 56);
        g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif'; g.textAlign = 'center';
        g.fillText(this.fakeText, W / 2, H - 22); g.textAlign = 'left';
      }
      return;
    }
    // rótulo de noticiero
    g.fillStyle = 'rgba(200,10,20,0.92)'; g.fillRect(14, 14, 92, 24);
    g.fillStyle = '#fff'; g.font = 'bold 16px sans-serif'; g.fillText('● EN VIVO', 21, 32);
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(W - 120, 14, 106, 24);
    const d = new Date(); g.fillStyle = '#fff'; g.font = '15px monospace';
    g.fillText(`23:5${7 + Math.floor(this.t / 60) % 3}:${String(Math.floor(this.t) % 60).padStart(2, '0')}`, W - 110, 32);
    // tercio inferior
    g.fillStyle = 'rgba(10,20,60,0.9)'; g.fillRect(0, H - 78, W, 50);
    g.fillStyle = '#d01020'; g.fillRect(0, H - 78, 8, 50);
    g.fillStyle = '#fff'; g.font = 'bold 20px sans-serif'; g.fillText('EL SÓTANO QUE NO EXISTE', 18, H - 52);
    g.font = '14px sans-serif'; g.fillStyle = '#c8d4ff'; g.fillText('Mio Arakawa · Hoshimi Chikagai, en directo', 18, H - 34);
    g.fillStyle = '#ffd400'; g.fillRect(0, H - 28, W, 28);
    g.fillStyle = '#111'; g.font = 'bold 14px sans-serif';
    const off = (this.t * 60) % (g.measureText(this.ticker).width + W);
    g.fillText(this.ticker + this.ticker, W - off, H - 9);
    g.fillStyle = '#fff'; g.font = 'bold 12px sans-serif'; g.fillText('TV HOSHIMI', W - 86, H - 90);
  }

  update(dt, playerLook) {
    this.t += dt;
    const t = this.t;
    if (Math.floor(t * 10) !== this.lastOverlay) { this.lastOverlay = Math.floor(t * 10); this.drawOverlay(); this.overlayTex.needsUpdate = true; }
    this.compMat.uniforms.uTime.value = t;
    const statics = { live: 0.04, static: 1, eyes: 0.15, off: 0, fake: 0.12, test: 0.0 };
    const stTarget = (statics[this.mode] ?? 0) + this.glitch;
    this.compMat.uniforms.uStatic.value += (Math.min(1, stTarget) - this.compMat.uniforms.uStatic.value) * Math.min(1, dt * 8);
    this.compMat.uniforms.uMode.value = this.mode === 'off' ? 1 : 0;

    // animación de la escena interna
    const m = this.mio;
    const talking = this.mode === 'live' || this.mode === 'fake' || this.mode === 'eyes';
    animate(m, 'report', t * 2.2, 0.15, this.morph * 0.6);
    m.skull.morphTargetInfluences[0] = this.morph;
    m.voidEyes.forEach(e => (e.visible = this.morph > 0.35));
    if (m.hairFront) m.hairFront.visible = this.morph > 0.6;
    // cámara en mano de Goto: retrocede delante de Mio
    const shake = 0.012 + this.morph * 0.03;
    if (this.mode === 'eyes') {
      this.cam.position.set(0 + Math.sin(t * 1.3) * 0.01, 1.63, -2.05);
      this.cam.lookAt(0, 1.62 + (playerLook ? playerLook.y * 0.02 : 0), -2.4);
      this.cam.fov = 18; this.morph = Math.min(1, this.morph);
    } else {
      this.cam.position.set(Math.sin(t * 1.7) * shake * 4, 1.55 + Math.sin(t * 2.3) * shake * 2 - this.camFall * 1.35, -0.6 - this.morph * 1.2);
      const look = new THREE.Vector3(Math.sin(t * 0.9) * 0.1, 1.45 - this.camFall * 1.4, -4);
      this.cam.lookAt(look);
      this.cam.rotation.z += Math.sin(t * 1.1) * 0.02 + this.camFall * 1.3;
      this.cam.fov = 50 - this.morph * 22;
    }
    this.cam.updateProjectionMatrix();
    this.tsuyu.root.visible = this.girl > 0.01;
    animate(this.tsuyu, 'idle', t, 0.1);
    this.red.intensity = 2 + Math.sin(t * 3) * 1.5;

    // render a textura: escena → rtScene → composición → rtFinal
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    r.setRenderTarget(this.rtScene); r.clear(); r.render(this.scene, this.cam);
    r.setRenderTarget(this.rtFinal); r.clear(); r.render(this.compScene, this.compCam);
    r.setRenderTarget(prevTarget);
  }
  get glitch() { return this._glitch || 0; }
  set glitch(v) { this._glitch = v; }
}
