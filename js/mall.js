// =====================================================================
//  mall.js  -  Centro comercial subterráneo Hoshimi, planta B1
//
//  Escenario construido por código (geometría + texturas PBR de
//  ambientCG + modelos glTF de Poly Haven + carteles en canvas).
//  Tiene dos estados: ANTES (cinemática: luces, música, gente) y
//  DESPUÉS (juego: destruido, inundado, fuego, luces que fallan).
//
//  Ejes: el pasillo principal avanza hacia -Z. Suelo en y = 0.
//  Colisiones: lista de cajas AABB en el plano XZ.
// =====================================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// r160 usa luces físicas (candelas): las intensidades se escalan con este factor
export const LIGHT_GAIN = 2.4;
import { pbr, instance, signTex, posterTex, lipstickTex, canvasTex } from './assets.js';
import { buildHuman, animate, OUTFITS } from './characters.js';

export const MALL = {
  corridorHalf: 4, shopDepth: 7, plazaHalf: 12,
  plazaZ: [-24, 4], corridorZ: [-96, -24], mezzY: 3.2,
};

export class Mall {
  constructor(scene, screenTex) {
    this.scene = scene;
    this.root = new THREE.Group(); scene.add(this.root);
    this.before = new THREE.Group(); this.root.add(this.before);   // solo en la cinemática
    this.after = new THREE.Group(); this.root.add(this.after);     // solo en el juego
    this.colliders = [];
    this.screens = [];        // pantallas que muestran la transmisión (el ente mira por ellas)
    this.flicker = [];        // luces que parpadean
    this.fires = [];
    this.bodies = [];         // cuerpos que el ente puede poseer (maniquíes, cuerpos)
    this.crowd = [];          // gente de la cinemática
    this.pickups = [];        // {obj, kind, amount}
    this.notes = [];
    this.anchors = {};        // puntos con nombre (spawns, anomalías, pistas)
    this.screenTex = screenTex;
    this.waterMats = [];
    this.time = 0;
    this.build();
    this.finishShards();
    this.setState('after');
    this.bakeChunks();
  }

  // ---------------------------------------------------------------- chunks
  // Como los chunks de Minecraft: el centro comercial se divide en tramos de
  // CHUNK metros a lo largo del pasillo y, dentro de cada tramo, todas las
  // piezas fijas que comparten material se funden en UNA sola malla.
  // Así pasamos de cientos de llamadas de dibujo a unas pocas por tramo, y los
  // tramos lejanos quedan fuera del plano lejano de la cámara (detrás de la
  // niebla), por lo que el jugador sigue viendo el mismo horizonte.
  bakeChunks(CHUNK = 24) {
    const protectedSet = new Set();
    const protect = o => { if (o && o.isObject3D) o.traverse(c => protectedSet.add(c)); };
    for (const v of Object.values(this.anchors)) [].concat(v).forEach(x => protect(x && (x.root || x)));
    (this.plazaPanels || []).forEach(protect);
    [this.elevDoorL, this.elevDoorR, this.elevPanel, this.poster].forEach(protect);
    this.screens.forEach(sc => { protect(sc.mesh || sc); protect(sc.frame); });
    this.pickups.forEach(pk => { protect(pk.obj); protect(pk.glow); });
    const tops = new Set([this.root, this.before, this.after]);
    const buckets = new Map();
    this.root.updateMatrixWorld(true);
    this.root.traverse(o => {
      if (!o.isMesh || !o.userData.static || protectedSet.has(o)) return;
      const m = o.material;
      if (Array.isArray(m) || m.transparent || !o.visible || o.isSkinnedMesh || o.isInstancedMesh) return;
      const g0 = o.geometry;
      if (!g0.attributes.normal || !g0.attributes.uv || g0.morphAttributes.position) return;
      let top = o.parent, ok = true;
      while (top && !tops.has(top)) { if (protectedSet.has(top) || !top.visible) { ok = false; break; } top = top.parent; }
      if (!ok || !top) return;
      const wp = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
      // materiales de un solo color (sin texturas): se agrupan por rugosidad/metal y el color va en los vértices
      const simple = m.isMeshStandardMaterial && !m.map && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.aoMap &&
        !m.emissiveMap && !m.alphaMap && m.emissive.getHex() === 0 && !m.vertexColors && m.side === THREE.FrontSide;
      const mk = simple ? `vc|${m.roughness.toFixed(1)}|${m.metalness.toFixed(1)}` : m.uuid;
      const key = `${top.uuid}|${Math.floor(wp.z / CHUNK)}|${mk}|${o.castShadow}|${o.receiveShadow}|${!!g0.index}`;
      if (!buckets.has(key)) buckets.set(key, { top, m, simple, cast: o.castShadow, recv: o.receiveShadow, list: [] });
      buckets.get(key).list.push(o);
    });
    let before = 0, after = 0;
    for (const b of buckets.values()) {
      if (b.list.length < 2) continue;
      const inv = new THREE.Matrix4().copy(b.top.matrixWorld).invert();
      const geos = b.list.map(o => {
        const g = o.geometry.clone();
        for (const k of Object.keys(g.attributes)) if (g.attributes[k].isInterleavedBufferAttribute) g.setAttribute(k, g.attributes[k].clone());
        const mt = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
        g.applyMatrix4(mt);
        if (mt.determinant() < 0 && g.index) {                      // espejado: invertir el orden de los triángulos
          const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
        }
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
        if (b.simple) {
          const n = g.attributes.position.count, col = new Float32Array(n * 3), c = o.material.color;
          for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
          g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        return g;
      });
      const merged = mergeGeometries(geos, false);
      if (!merged) { geos.forEach(g => g.dispose()); continue; }
      let mat = b.m;
      if (b.simple) {
        const vk = `${b.m.roughness.toFixed(1)}|${b.m.metalness.toFixed(1)}`;
        this._vcMats = this._vcMats || {};
        mat = this._vcMats[vk] || (this._vcMats[vk] = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: b.m.roughness, metalness: b.m.metalness }));
      }
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = b.cast; mesh.receiveShadow = b.recv; mesh.userData.chunk = true;
      b.top.add(mesh);
      for (const o of b.list) { o.parent.remove(o); o.geometry.dispose(); }
      geos.forEach(g => g.dispose());
      before += b.list.length; after++;
    }
    this.chunkStats = { before, after };
  }

  // ---------------------------------------------------------------- utilidades
  box(x, y, z, w, h, d, material, { collide = false, parent = this.root, shadow = true } = {}) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    m.castShadow = shadow; m.receiveShadow = true; m.userData.static = true;
    parent.add(m);
    if (collide) this.colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, obj: m });
    return m;
  }
  wallCollider(minX, maxX, minZ, maxZ) { this.colliders.push({ minX, maxX, minZ, maxZ }); }
  // restos de vidrio en un marco vertical (x fijo, de za a zb): dientes de sierra abajo y arriba.
  // Se acumulan y al final se dibujan todos en UNA sola malla (una llamada de dibujo).
  shards(x, za, zb) {
    const P = this._shardPos || (this._shardPos = []);
    const tri = (z1, y1, z2, y2, z3, y3) => P.push(x, y1, z1, x, y2, z2, x, y3, z3);
    const n = Math.max(3, Math.round(Math.abs(zb - za) / 0.35));
    for (let i = 0; i < n; i++) {
      const z1 = za + (zb - za) * i / n, z2 = za + (zb - za) * (i + 1) / n, zm = z1 + (z2 - z1) * (0.3 + Math.random() * 0.4);
      tri(z1, 0.6, z2, 0.6, zm, 0.75 + Math.random() * (i === 0 || i === n - 1 ? 1.6 : 0.6));   // desde el zócalo hacia arriba
      tri(z1, 3.1, zm, 3.1 - 0.15 - Math.random() * 0.8, z2, 3.1);                               // colgando del carril
    }
  }
  finishShards() {
    if (!this._shardPos) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this._shardPos, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xbfe0ee, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.3, side: THREE.DoubleSide, depthWrite: false }));
    this.after.add(m);
  }
  plane(x, y, z, w, h, material, rx = 0, ry = 0, parent = this.root) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0); m.receiveShadow = true; m.userData.static = true;
    parent.add(m); return m;
  }
  place(name, x, y, z, ry = 0, opts = {}, parent = this.root) {
    const o = instance(name, opts);
    o.position.set(x, y, z); o.rotation.y = ry; parent.add(o);
    o.traverse(c => { if (c.isMesh) c.userData.static = true; });
    if (opts.collide) {
      const b = new THREE.Box3().setFromObject(o);
      this.colliders.push({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, obj: o });
    }
    return o;
  }
  light(x, y, z, color, intensity, dist, { flicker = 0, parent = this.root } = {}) {
    const l = new THREE.PointLight(color, intensity * LIGHT_GAIN, dist, 1.6);
    l.position.set(x, y, z); parent.add(l);
    if (flicker) this.flicker.push({ l, base: intensity * LIGHT_GAIN, mode: flicker, seed: Math.random() * 100 });
    return l;
  }
  sign(x, y, z, ry, jp, sub, style, w = 3, h = 0.75, parent = this.root) {
    const t = signTex(jp, sub, style);
    const m = new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: style && style.glow ? 1.6 : 0.6, roughness: 0.6 });
    const p = this.plane(x, y, z, w, h, m, 0, ry, parent);
    return p;
  }

  // ---------------------------------------------------------------- construcción
  build() {
    const C = MALL.corridorHalf, D = MALL.shopDepth;
    const floorMat = pbr('floor', 1, 1, { roughness: 0.55 });
    const wallMat = pbr('walltile', 2, 1);
    const ceilMat = pbr('ceiling', 1, 1);
    const concrete = pbr('concrete', 1, 1);
    const metal = pbr('metal', 1, 1, { metalness: 0.6 });

    // Materiales con repetición por superficie: se crean a medida
    const floorFor = (w, d) => pbr('floor', w / 2, d / 2, { roughness: 0.5 });
    const wallFor = (len, h) => pbr('walltile', len / 1.5, h / 1.5);
    const ceilFor = (w, d) => pbr('ceiling', w / 1.2, d / 1.2);
    const concFor = (w, h) => pbr('concrete', w / 3, h / 3);

    // ---- PLAZA (doble altura) -------------------------------------
    const PZ0 = MALL.plazaZ[0], PZ1 = MALL.plazaZ[1], PH = MALL.plazaHalf;
    const plazaD = PZ1 - PZ0;
    this.plane(0, 0, (PZ0 + PZ1) / 2, PH * 2, plazaD, floorFor(PH * 2, plazaD), -Math.PI / 2);
    this.plane(0, 8, (PZ0 + PZ1) / 2, PH * 2, plazaD, ceilFor(PH * 2, plazaD), Math.PI / 2);
    // paredes laterales de la plaza
    this.box(-PH - 0.2, 4, (PZ0 + PZ1) / 2, 0.4, 8, plazaD, wallFor(plazaD, 8), { collide: true });
    this.box(PH + 0.2, 4, (PZ0 + PZ1) / 2, 0.4, 8, plazaD, wallFor(plazaD, 8), { collide: true });
    // pared del fondo de la plaza con la boca del pasillo
    const sideW = PH - C;
    this.box(-C - sideW / 2, 4, PZ0, sideW, 8, 0.4, wallFor(sideW, 8), { collide: true });
    this.box(C + sideW / 2, 4, PZ0, sideW, 8, 0.4, wallFor(sideW, 8), { collide: true });
    this.box(0, 6, PZ0, C * 2, 4, 0.4, wallFor(C * 2, 4));
    // entreplanta (konbini) sobre z > 4
    const MY = MALL.mezzY;
    this.box(0, MY - 0.15, 10, PH * 2, 0.3, 12, concFor(PH * 2, 12));
    this.plane(0, MY + 0.001, 10, PH * 2, 12, floorFor(PH * 2, 12), -Math.PI / 2);
    this.box(0, MY / 2, 4.1, PH * 2, MY, 0.3, concFor(PH * 2, MY), { collide: true });  // frente de la entreplanta
    this.box(0, MY + 4.4, 16, PH * 2, 8.8, 0.4, wallFor(PH * 2, 8.8));
    // barandilla de cristal
    const glass = new THREE.MeshStandardMaterial({ color: 0x88aabb, transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.2 });
    this.box(0, MY + 0.55, 4.05, PH * 2 - 6, 1.1, 0.04, glass, { parent: this.before });
    this.box(0, MY + 1.1, 4.05, PH * 2 - 6, 0.06, 0.08, metal);
    // escalera mecánica (de la entreplanta a la plaza), x en [3.2, 5.2]
    this.buildEscalator(4.2, MY, 4.0, -4.5);

    // konbini en la entreplanta
    this.buildKonbini(-6, MY, 10);

    // pantalla gigante de la plaza (pared izquierda) + otras pantallas
    this.addScreen(-PH + 0.25, 5.2, -10, Math.PI / 2, 9, 5.06, true);
    this.addScreen(PH - 0.25, 5.2, -14, -Math.PI / 2, 6, 3.4, true);

    // columnas de la plaza
    for (const [x, z] of [[-6, -6], [6, -6], [-6, -18], [6, -18]]) {
      this.box(x, 4, z, 0.9, 8, 0.9, concFor(0.9, 8), { collide: true });
    }
    // fuente seca en el centro de la plaza
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.6, 0.6, 24, 1, true), concrete);
    ring.position.set(0, 0.3, -13); this.root.add(ring);
    this.colliders.push({ minX: -2.4, maxX: 2.4, minZ: -15.4, maxZ: -10.6, round: true });
    this.plane(0, 0.25, -13, 4.6, 4.6, new THREE.MeshStandardMaterial({ color: 0x0b1416, roughness: 0.1, metalness: 0.5 }), -Math.PI / 2);
    // estatua de gato (anomalía de rotación) en el borde de la fuente
    this.anchors.catStatues = [];
    for (const a of [0.6, 2.2, 3.8, 5.4]) {
      const cat = this.place('catStatue', Math.cos(a) * 2.5, 0.6, -13 + Math.sin(a) * 2.5, -a + Math.PI / 2, { height: 0.55 });
      this.anchors.catStatues.push(cat);
    }

    // ---- PASILLO PRINCIPAL ----------------------------------------
    const Z0 = MALL.corridorZ[0], Z1 = MALL.corridorZ[1];
    const len = Z1 - Z0, zc = (Z0 + Z1) / 2;
    this.plane(0, 0, zc, C * 2, len, floorFor(C * 2, len), -Math.PI / 2);
    this.plane(0, 4, zc, C * 2, len, ceilFor(C * 2, len), Math.PI / 2);
    // pared final con el ascensor
    // dos tramos laterales + dintel: detrás de las puertas queda un hueco real hacia la cabina.
    // El hueco tiene su propio colisionador, que story.js quita cuando se abren las puertas.
    const ewW = C - 1;
    for (const s of [-1, 1]) this.box(s * (1 + ewW / 2), 2, Z0 - 0.2, ewW, 4, 0.4, wallFor(ewW, 4), { collide: true });
    this.box(0, 3.3, Z0 - 0.2, 2, 1.4, 0.4, wallFor(2, 1.4));
    this.wallCollider(-1, 1, Z0 - 0.4, Z0);
    // tramos entre la última tienda (z −94) y el fondo (z −96): antes eran dos huecos al vacío
    for (const s of [-1, 1]) this.box(s * (C + 0.2), 2, Z0 + 0.8, 0.4, 4, 2.4, wallFor(2.4, 4), { collide: true });
    this.buildElevator(0, Z0 + 0.05);

    // tiendas: [zInicio, lado(-1 izq / 1 der), tipo]
    const shops = [
      [-24, -1, 'electronica'], [-24, 1, 'ropa'],
      [-34, -1, 'ramen'], [-34, 1, 'farmacia'],
      [-44, -1, 'purikura'], [-44, 1, 'seguridad'],
      [-54, -1, 'cerrada'], [-54, 1, 'cerrada'],
      [-64, -1, 'cerrada'], [-64, 1, 'libreria'],
      [-74, -1, 'karaoke'], [-74, 1, 'recuerdos'],
      [-84, -1, 'cerrada'], [-84, 1, 'maquinas'],
    ];
    for (const [z, side, kind] of shops) this.buildShop(z, side, kind);

    // luces del pasillo: paneles emisivos + puntos de luz (algunos fallan)
    const panelMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdfeeff, emissiveIntensity: 1.4 });
    for (let z = -28; z > Z0; z -= 8) {
      this.box(0, 3.96, z, 1.4, 0.05, 0.5, panelMat, { shadow: false });
      const fl = (z === -60 || z === -76) ? 0 : (z % 16 === 0 ? 2 : 1);
      if (z > -60 || z < -70) this.light(0, 3.5, z, 0xdde8ff, 3.5, 13, { flicker: fl });
    }
    for (const z of [-30, -50, -70, -90]) this.place('fluo', -2.2, 3.98, z, 0, { width: 1.3 });
    // cámaras de seguridad en el techo
    for (const z of [-26, -58, -88]) this.place('secCam', 3.6, 3.7, z, -Math.PI / 2, { height: 0.35 });
    // reloj y teléfono público
    this.place('clock', 0, 3.2, Z1 + 0.25, 0, { height: 0.6 });
    this.place('payphone', 3.5, 0, -92, -Math.PI / 2, { height: 1.9, collide: true });
    this.place('trashCan', -3.5, 0, -31, 0, { height: 0.9, collide: true });
    this.place('trashCan', 3.5, 0, -67, 0, { height: 0.9, collide: true });
    // bancos en el pasillo
    for (const z of [-39, -79]) {
      this.box(-2.6, 0.45, z, 0.6, 0.08, 2.2, pbr('metal', 1, 2, { metalness: 0.4 }), { collide: true });
      this.box(-2.6, 0.22, z - 0.9, 0.5, 0.44, 0.08, metal); this.box(-2.6, 0.22, z + 0.9, 0.5, 0.44, 0.08, metal);
    }

    // ---- ZONA INUNDADA ---------------------------------------------
    this.buildWater(0, -64, C * 2 - 0.05, 26);
    this.buildWater(0, -10, PH * 2 - 0.2, 26, 0.05);

    // ---- LUZ GENERAL ----------------------------------------------
    this.hemi = new THREE.HemisphereLight(0x8090a8, 0x201814, 0.25);
    this.root.add(this.hemi);
    // luz de la plaza (fuerte antes, rota después)
    this.plazaLights = [];
    for (const [x, z] of [[-6, -2], [6, -2], [-6, -20], [6, -20], [0, -11]]) {
      this.plazaLights.push(this.light(x, 7.3, z, 0xfff1dd, 6, 22, { flicker: 0 }));
    }
    // panel emisivo grande de la plaza
    this.plazaPanels = [];
    for (const [x, z] of [[-6, -2], [6, -2], [-6, -20], [6, -20]]) {
      this.plazaPanels.push(this.box(x, 7.95, z, 3, 0.05, 1.2, panelMat.clone(), { shadow: false }));
    }
    // luz de la entreplanta / konbini
    this.konbiniLight = this.light(-6, MY + 2.6, 10, 0xf4fbff, 7, 14);

    this.buildRuins();
    this.buildCrowd();
  }

  buildEscalator(x, topY, zTop, zBot) {
    const steps = 18;
    const metal = pbr('metal', 1, 1, { metalness: 0.7, roughness: 0.35 });
    const dz = (zTop - zBot) / steps, dy = topY / steps;
    for (let i = 0; i < steps; i++) {
      this.box(x, dy * i + dy / 2, zBot + dz * i + dz / 2, 1.6, dy, dz, metal, { parent: this.before });
    }
    // laterales
    const L = Math.hypot(zTop - zBot, topY);
    for (const sx of [-1, 1]) {
      const side = this.box(x + sx * 0.95, topY / 2 + 0.5, (zTop + zBot) / 2, 0.15, 1.0, L, pbr('metal', 4, 1, { metalness: 0.5 }));
      side.rotation.x = Math.atan2(topY, zTop - zBot);
    }
    // en el estado "después" la escalera está hundida y bloqueada
    const broken = new THREE.Group(); this.after.add(broken);
    for (let i = 0; i < 9; i++) {
      const b = this.box(x + (Math.random() - 0.5) * 0.6, 0.2 + Math.random() * 0.6, zBot + 1 + i * 0.9, 1.4, 0.2, 0.8, metal, { parent: broken });
      b.rotation.set(Math.random() * 0.8, Math.random(), Math.random() * 0.6);
    }
    this.colliders.push({ minX: x - 1.1, maxX: x + 1.1, minZ: zBot, maxZ: zTop });
    this.anchors.escalatorBottom = new THREE.Vector3(x - 1.8, 0, zBot - 0.6);
  }

  buildKonbini(x, y, z) {
    const W = 10, Dp = 9;
    const g = new THREE.Group(); g.position.set(x, y, z); this.root.add(g);
    // mostrador
    this.box(2.4, 0.5, -2.4, 3.2, 1.0, 0.7, pbr('metal', 2, 1, { color: 0xdddddd, metalness: 0.2 }), { parent: g });
    this.box(2.4, 1.02, -2.4, 3.3, 0.04, 0.8, new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.3 }), { parent: g });
    // caja registradora
    this.box(2.0, 1.15, -2.4, 0.4, 0.25, 0.35, new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.4 }), { parent: g });
    // estanterías con productos de colores
    for (let i = 0; i < 3; i++) {
      const sh = instance('shelves', { height: 1.9 });
      sh.position.set(-3 + i * 2.2, 0, 1.0); g.add(sh);
      for (let k = 0; k < 18; k++) {
        const c = new THREE.Color().setHSL(Math.random(), 0.6, 0.5);
        const p = this.box(-3.6 + i * 2.2 + Math.random() * 1.2, 0.35 + Math.floor(Math.random() * 4) * 0.42, 1.0 + (Math.random() - 0.5) * 0.3,
          0.12, 0.2, 0.12, new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }), { parent: g, shadow: false });
        p.userData.goods = true;
      }
    }
    // neveras de bebidas al fondo (emisivas)
    const fridge = new THREE.MeshStandardMaterial({ color: 0xcfe6ff, emissive: 0x9ec8ff, emissiveIntensity: 0.6, roughness: 0.2 });
    for (let i = 0; i < 3; i++) this.box(-3.5 + i * 1.6, 1.0, 3.9, 1.4, 2.0, 0.6, fridge, { parent: g });
    // cartel de la tienda
    this.sign(x, y + 2.7, z - 4.4, 0, 'ホシミマート', 'HOSHIMI MART  24H', { bg: '#1f6b3a', fg: '#ffffff', glow: true }, 4, 0.8);
    // revista "EN VIVO" y caja de billetes (cinemática)
    this.anchors.konbiniCounter = new THREE.Vector3(x + 2.4, y, z - 1.7);
  }

  addScreen(x, y, z, ry, w, h, big = false, parent = this.root) {
    const frame = this.box(x, y, z, 0.25, h + 0.25, w + 0.25, new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.4 }), { parent });
    frame.rotation.y = ry - Math.PI / 2;
    frame.position.set(x, y, z);
    const mat = new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false });
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    scr.position.set(x + Math.sin(ry) * 0.14, y, z + Math.cos(ry) * 0.14);
    scr.rotation.y = ry;
    parent.add(scr);
    const glow = new THREE.PointLight(0x9fb6ff, big ? 2.5 : 1.2, big ? 14 : 6, 1.6);
    glow.position.set(x + Math.sin(ry) * 1.2, y, z + Math.cos(ry) * 1.2);
    parent.add(glow);
    const s = { mesh: scr, frame, glow, on: true, big, hp: big ? 6 : 1, baseGlow: glow.intensity };
    this.screens.push(s);
    scr.userData.screen = s;
    return s;
  }

  buildShop(z0, side, kind) {
    const C = MALL.corridorHalf, D = MALL.shopDepth, W = 10;
    const xIn = side * C, xOut = side * (C + D), xc = side * (C + D / 2), zc = z0 - W / 2;
    const wall = pbr('walltile', D / 1.5, 4 / 1.5);
    // suelo y techo de la tienda
    this.plane(xc, 0.002, zc, D, W, pbr('floor', D / 2, W / 2, { roughness: 0.5 }), -Math.PI / 2);
    this.plane(xc, 4, zc, D, W, pbr('ceiling', D / 1.2, W / 1.2), Math.PI / 2);
    // paredes: fondo y separadores
    this.box(xOut + side * 0.2, 2, zc, 0.4, 4, W, pbr('walltile', W / 1.5, 4 / 1.5), { collide: true });
    this.box(xc, 2, z0, D, 4, 0.3, wall, { collide: true });
    this.box(xc, 2, z0 - W, D, 4, 0.3, wall, { collide: true });
    // dintel sobre la entrada
    this.box(xIn, 3.6, zc, 0.3, 0.8, W, pbr('concrete', W / 3, 0.3));

    const ry = side < 0 ? Math.PI / 2 : -Math.PI / 2;   // hacia el pasillo
    const shopLight = (color, i = 3) => this.light(xc, 3.4, zc, color, i, 10, { flicker: Math.random() < 0.5 ? 1 : 0 });

    if (kind === 'cerrada') {
      // persiana metálica bajada
      const sh = this.box(xIn, 1.8, zc, 0.12, 3.6, W - 0.4, pbr('shutter', W / 2, 2, { metalness: 0.5 }), { collide: true });
      if (Math.random() < 0.5) { sh.scale.y = 0.55; sh.position.y = 2.8; this.colliders.pop(); this.colliders.push({ minX: Math.min(xIn - 0.06, xIn + 0.06), maxX: Math.max(xIn - 0.06, xIn + 0.06), minZ: zc - W / 2, maxZ: zc + W / 2, low: true }); }
      return;
    }
    // escaparate (cristal roto en el estado "después")
    const glassM = new THREE.MeshStandardMaterial({ color: 0x9fc3d6, transparent: true, opacity: 0.16, roughness: 0.05 });
    this.box(xIn, 1.5, z0 - 1.2, 0.05, 3, 2.2, glassM, { parent: this.before });
    this.box(xIn, 1.5, z0 - W + 1.2, 0.05, 3, 2.2, glassM, { parent: this.before });
    this.wallCollider(Math.min(xIn, xIn + side * 0.1) - 0.05, Math.max(xIn, xIn + side * 0.1) + 0.05, z0 - 2.3, z0);
    this.wallCollider(Math.min(xIn, xIn + side * 0.1) - 0.05, Math.max(xIn, xIn + side * 0.1) + 0.05, z0 - W, z0 - W + 2.3);
    // en el juego el cristal está roto, pero el marco sigue: zócalo, montantes y restos de vidrio
    // (así se ve dónde está la entrada y por qué no se puede pasar por los lados)
    const frameM = this._frameM || (this._frameM = new THREE.MeshStandardMaterial({ color: 0x3a3d40, metalness: 0.6, roughness: 0.45 }));
    for (const [za, zb] of [[z0 - 0.15, z0 - 2.3], [z0 - W + 2.3, z0 - W + 0.15]]) {
      const zm = (za + zb) / 2, len = Math.abs(za - zb);
      this.box(xIn, 0.3, zm, 0.14, 0.6, len, frameM, { parent: this.after });                 // zócalo
      this.box(xIn, 3.15, zm, 0.1, 0.1, len, frameM, { parent: this.after, shadow: false });  // carril superior
      const edge = Math.abs(za - (z0 - 2.3)) < 0.01 || Math.abs(zb - (z0 - 2.3)) < 0.01 ? z0 - 2.3 : z0 - W + 2.3;
      this.box(xIn, 1.6, edge, 0.12, 3.2, 0.12, frameM, { parent: this.after });              // montante junto a la entrada
      this.shards(xIn, za, zb);
    }

    const names = {
      electronica: ['電気', 'DENKI  ELECTRONICS', '#0b2a6b', '#ffe14a'], ropa: ['ファッション', 'MODA  HOSHIMI', '#111', '#f2f2f2'],
      ramen: ['ラーメン', 'RAMEN  TSUKI', '#7a0c0c', '#ffe9c2'], farmacia: ['薬局', 'FARMACIA', '#0f6b4a', '#ffffff'],
      purikura: ['プリクラ', 'PURIKURA  GAME', '#d4237a', '#fff3a0'], seguridad: ['警備室', 'SEGURIDAD  SOLO PERSONAL', '#333', '#ffcc00'],
      libreria: ['本屋', 'LIBRERIA', '#3a2a18', '#f5e6c8'], karaoke: ['カラオケ', 'KARAOKE  STAR', '#3a0e6b', '#7affea'],
      recuerdos: ['お土産', 'RECUERDOS', '#b8860b', '#1a0f00'], maquinas: ['自販機', 'MAQUINAS', '#c0161e', '#ffffff'],
    }[kind];
    const signX = xIn + side * 0.17;
    this.sign(signX, 3.6, zc, side < 0 ? Math.PI / 2 : -Math.PI / 2, names[0], names[1], { bg: names[2], fg: names[3], glow: true }, 4.2, 0.75);

    const P = (lx, lz) => [xc + side * lx, zc + lz];   // coords locales: lx>0 hacia el fondo
    switch (kind) {
      case 'electronica': {
        shopLight(0x9fb6ff, 2);
        // muro de televisores encendidos (pantallas del ente)
        for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
          const [x, zz] = P(D / 2 - 0.4, -3 + i * 3);
          this.addScreen(x, 1.1 + j * 1.3, zz, ry, 1.6, 0.95);
        }
        const [sx, sz] = P(0, 0);
        this.box(sx, 0.45, sz, 1.2, 0.9, 5, pbr('metal', 2, 1, { color: 0x666666 }), { collide: true });
        this.anchors.tvShop = new THREE.Vector3(sx, 0, sz);
        break;
      }
      case 'ropa': {
        shopLight(0xfff0e0, 3);
        this.anchors.mannequins = this.anchors.mannequins || [];
        const spots = [[-1.5, -3], [-1.5, 0], [-1.5, 3], [1.2, -2], [1.2, 2], [2.6, 0]];
        spots.forEach(([lx, lz], i) => {
          const [x, zz] = P(lx, lz);
          const m = buildHuman({ mannequin: true, female: i % 2 === 0 });
          m.root.position.set(x, 0, zz); m.root.rotation.y = ry + (Math.random() - 0.5) * 0.6;
          animate(m, 'model', 0, 1);
          this.root.add(m.root);
          this.bodies.push({ kind: 'maniqui', rig: m, alive: true });
          this.anchors.mannequins.push(m);
        });
        // póster de la tienda (anomalía de textura alternativa)
        const [px, pz] = P(D / 2 - 0.05, 0);
        this.poster = this.plane(px - side * 0.15, 2, pz, 1.2, 1.8, new THREE.MeshStandardMaterial({ map: posterTex('冬コレ', '#4a1830') }), 0, ry);
        this.posterAlt = posterTex('冬コレ', '#4a1830', 1);
        break;
      }
      case 'ramen': {
        shopLight(0xffb070, 3);
        const [cx, cz] = P(1.5, 0);
        this.box(cx, 0.55, cz, 1.0, 1.1, 7, pbr('metal', 1, 4, { color: 0x6b4423, metalness: 0 }), { collide: true });
        for (let i = 0; i < 5; i++) { const [x, zz] = P(0.4, -3 + i * 1.5); this.box(x, 0.4, zz, 0.4, 0.8, 0.4, new THREE.MeshStandardMaterial({ color: 0x8a1c1c }), { collide: true }); }
        // farolillos rojos (chōchin) en la entrada
        for (const lz of [-4, 4]) {
          const [x, zz] = P(-D / 2 + 0.4, lz);
          const ch = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), new THREE.MeshStandardMaterial({ color: 0xff3020, emissive: 0xff2010, emissiveIntensity: 1.2 }));
          ch.scale.y = 1.35; ch.position.set(x, 3.0, zz); this.root.add(ch);
          this.light(x, 2.8, zz, 0xff5030, 1.2, 5, { flicker: 1 });
        }
        break;
      }
      case 'farmacia': {
        shopLight(0xe8fff4, 3);
        for (let i = 0; i < 2; i++) { const sh = instance('shelves', { height: 1.9 }); const [x, zz] = P(0.5 + i * 1.8, -1.5); sh.position.set(x, 0, zz); sh.rotation.y = ry; this.root.add(sh); }
        const [mx, mz] = P(2.8, 3);
        this.addPickup('medkit', mx, 0.9, mz, 40);
        this.box(mx, 0.45, mz, 1.0, 0.9, 1.4, pbr('metal', 1, 1, { color: 0xdddddd }), { collide: true });
        break;
      }
      case 'purikura': {
        shopLight(0xff70c0, 3);
        // cabina de fotomatón: las fotos de la pared son la anomalía de textura
        const [bx, bz] = P(1.5, -2);
        this.box(bx, 1.2, bz, 2.2, 2.4, 2.2, new THREE.MeshStandardMaterial({ color: 0xffb6dd, emissive: 0x551133, emissiveIntensity: 0.5 }), { collide: true });
        const [fx, fz] = P(-0.2, 1.5);
        this.anchors.purikuraWall = { x: bx - side * 1.12, y: 1.5, z: bz, ry };
        const [gx, gz] = P(1.5, 2.5);
        this.box(gx, 0.9, gz, 1.2, 1.8, 0.9, new THREE.MeshStandardMaterial({ color: 0x2244aa, emissive: 0x112266, emissiveIntensity: 0.8 }), { collide: true });
        break;
      }
      case 'seguridad': {
        shopLight(0xc8d8ff, 2);
        // consola con 4 monitores (anomalía de viewport) y taquilla con el subfusil
        const [cx, cz] = P(2.4, 0);
        this.box(cx, 0.45, cz, 1.0, 0.9, 4, pbr('metal', 1, 2, { color: 0x444444 }), { collide: true });
        this.anchors.cctv = { x: cx - side * 0.1, y: 1.55, z: cz, ry };
        const [lx, lz] = P(2.8, 3.8);
        this.addPickup('smg', lx, 1.0, lz, 30);
        this.box(lx, 0.5, lz, 0.6, 1.0, 0.6, pbr('metal', 1, 1, { color: 0x2a3a2a }), { collide: true });
        break;
      }
      case 'libreria': {
        shopLight(0xffe8c0, 2);
        for (let i = 0; i < 3; i++) { const sh = instance('shelves', { height: 2.0 }); const [x, zz] = P(-0.5 + i * 1.6, 0); sh.position.set(x, 0, zz); sh.rotation.y = ry; this.root.add(sh); this.wallCollider(x - 0.3, x + 0.3, zz - 1, zz + 1); }
        break;
      }
      case 'karaoke': {
        shopLight(0x9a4dff, 3);
        const [x, zz] = P(1.5, 0);
        this.addScreen(x + side * 1.6, 2.0, zz, ry, 2.4, 1.35);
        this.box(x, 0.35, zz, 1.0, 0.7, 4, new THREE.MeshStandardMaterial({ color: 0x3a1050, roughness: 0.6 }), { collide: true });
        break;
      }
      case 'recuerdos': {
        shopLight(0xffd080, 3);
        const [x, zz] = P(1.0, 0);
        this.box(x, 0.5, zz, 1.4, 1.0, 5, pbr('metal', 1, 3, { color: 0x6a4a2a, metalness: 0 }), { collide: true });
        this.anchors.souvenirCats = [];
        for (let i = 0; i < 5; i++) {
          const cat = this.place('catStatue', x, 1.0, zz - 2 + i, ry, { height: 0.35 });
          this.anchors.souvenirCats.push(cat);
        }
        break;
      }
      case 'maquinas': {
        shopLight(0xffffff, 2);
        for (let i = 0; i < 3; i++) {
          const [x, zz] = P(D / 2 - 0.6, -3 + i * 2.6);
          const vm = this.buildVendingMachine(x, zz, ry, i);
          if (i === 1) this.anchors.vending = vm;
        }
        break;
      }
    }
  }

  buildVendingMachine(x, z, ry, i) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; this.root.add(g);
    const colors = [0xc0161e, 0x1c55b8, 0xe8e8e8];
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.85, 0.8), new THREE.MeshStandardMaterial({ color: colors[i % 3], roughness: 0.4, metalness: 0.2 }));
    body.position.y = 0.925; body.castShadow = true; g.add(body);
    const front = canvasTex(256, 480, (c, W, H) => {
      c.fillStyle = '#e9f3ff'; c.fillRect(0, 0, W, H * 0.62);
      for (let r = 0; r < 4; r++) for (let k = 0; k < 5; k++) {
        c.fillStyle = `hsl(${Math.random() * 360},70%,55%)`;
        c.fillRect(14 + k * 47, 18 + r * 70, 34, 52);
        c.fillStyle = '#c00'; c.fillRect(16 + k * 47, 74 + r * 70, 30, 8);
      }
      c.fillStyle = '#111'; c.fillRect(30, H * 0.72, W - 60, 60);
      c.fillStyle = '#fff'; c.font = 'bold 26px sans-serif'; c.textAlign = 'center'; c.fillText('つめた〜い', W / 2, H * 0.68);
    });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.7), new THREE.MeshStandardMaterial({ map: front, emissive: 0xffffff, emissiveMap: front, emissiveIntensity: 0.7 }));
    face.position.set(0, 0.95, 0.401); g.add(face);
    const l = new THREE.PointLight(0xcfe4ff, 1.2, 4, 1.6); l.position.set(0, 1.2, 0.8); g.add(l);
    const bb = new THREE.Box3().setFromObject(g);
    this.colliders.push({ minX: bb.min.x, maxX: bb.max.x, minZ: bb.min.z, maxZ: bb.max.z, obj: g });
    return g;
  }

  buildElevator(x, z) {
    const steel = pbr('metal', 1, 2, { metalness: 0.85, roughness: 0.25, color: 0xbfc4c8 });
    this.elevDoorL = this.box(x - 0.55, 1.2, z + 0.06, 1.1, 2.4, 0.08, steel);
    this.elevDoorR = this.box(x + 0.55, 1.2, z + 0.06, 1.1, 2.4, 0.08, steel);
    this.box(x, 2.55, z + 0.08, 2.6, 0.3, 0.1, new THREE.MeshStandardMaterial({ color: 0x111111 }));
    // indicador de planta: B1 ... y el B4 que no debería existir
    this.elevTex = canvasTex(256, 64, (g, W, H) => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.fillStyle = '#ff5522'; g.font = 'bold 44px monospace'; g.textAlign = 'center'; g.fillText('▼ B1', W / 2, 48); });
    this.elevPanel = this.plane(x, 2.55, z + 0.14, 0.9, 0.22, new THREE.MeshBasicMaterial({ map: this.elevTex, toneMapped: false }));
    this.elevLight = this.light(x, 2.9, z + 1.2, 0xffe2b0, 1.5, 6);
    this.anchors.elevator = new THREE.Vector3(x, 0, z + 1.5);
    // círculo rojo en el suelo: "párate aquí para llamar al ascensor" (lo enciende story.js)
    this.elevMarker = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.25, 40), new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false }));
    this.elevMarker.rotation.x = -Math.PI / 2; this.elevMarker.position.set(x, 0.02, z + 2.6); this.elevMarker.visible = false;
    this.root.add(this.elevMarker);
    // cabina del ascensor (detrás de las puertas)
    const cab = pbr('metal', 1, 1, { metalness: 0.8, roughness: 0.3, color: 0x9a9fa4 });
    this.box(x, 0.01, z - 0.95, 1.9, 0.02, 1.7, cab);
    this.box(x, 2.6, z - 0.95, 1.9, 0.05, 1.7, cab);
    this.box(x - 0.98, 1.3, z - 0.95, 0.05, 2.6, 1.7, cab);
    this.box(x + 0.98, 1.3, z - 0.95, 0.05, 2.6, 1.7, cab);
    this.box(x, 1.3, z - 1.82, 1.9, 2.6, 0.05, cab);
    const cabLight = new THREE.PointLight(0xffe8c0, 1.2, 4, 1.6); cabLight.position.set(x, 2.3, z - 0.95); this.root.add(cabLight);
    this.sign(x, 3.3, z + 0.2, 0, 'エレベーター', 'ASCENSOR  B1 ⇄ 1F', { bg: '#222', fg: '#e8e8e8' }, 2.6, 0.5);
  }
  setElevatorText(txt, color = '#ff5522') {
    const c = this.elevTex.image, g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = color; g.font = 'bold 44px monospace'; g.textAlign = 'center'; g.fillText(txt, c.width / 2, 48);
    this.elevTex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- agua (vertex shader + normal animado)
  buildWater(x, z, w, d, y = 0.12) {
    const nrm = canvasTex(256, 256, (g, W, H) => {
      const img = g.createImageData(W, H);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const a = Math.sin(i * 0.15 + Math.sin(j * 0.07) * 2) + Math.sin(j * 0.11 + i * 0.03) * 0.8;
        const b = Math.cos(j * 0.13 + Math.sin(i * 0.05) * 2) + Math.cos(i * 0.09 - j * 0.04) * 0.8;
        const k = (j * W + i) * 4;
        img.data[k] = 128 + a * 30; img.data[k + 1] = 128 + b * 30; img.data[k + 2] = 255; img.data[k + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    });
    nrm.colorSpace = THREE.NoColorSpace; nrm.wrapS = nrm.wrapT = THREE.RepeatWrapping; nrm.repeat.set(w / 4, d / 4);
    const m = new THREE.MeshStandardMaterial({ color: 0x0a1418, roughness: 0.08, metalness: 0.6, normalMap: nrm, normalScale: new THREE.Vector2(0.6, 0.6), transparent: true, opacity: 0.82 });
    const uTime = { value: 0 };
    m.onBeforeCompile = sh => {
      sh.uniforms.uWaveTime = uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWaveTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed.z += sin(position.x * 1.7 + uWaveTime * 1.3) * 0.015 + cos(position.y * 2.1 + uWaveTime) * 0.012;`);
    };
    const geo = new THREE.PlaneGeometry(w, d, Math.ceil(w * 2), Math.ceil(d * 2));
    const water = new THREE.Mesh(geo, m);
    water.rotation.x = -Math.PI / 2; water.position.set(x, y, z); water.receiveShadow = true;
    this.after.add(water);
    this.waterMats.push({ m, uTime, nrm });
    this.waterZones = this.waterZones || [];
    this.waterZones.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  }
  isWet(x, z) { return (this.waterZones || []).some(r => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ); }

  // ---------------------------------------------------------------- ruinas (estado "después")
  buildRuins() {
    const A = this.after;
    const ceil = pbr('ceiling', 1, 1);
    const conc = pbr('concrete', 1, 1);
    const rnd = (a, b) => a + Math.random() * (b - a);
    // paneles del techo caídos y escombros
    for (let i = 0; i < 40; i++) {
      const inPlaza = i < 16;
      const x = inPlaza ? rnd(-10, 10) : rnd(-3.4, 3.4);
      const z = inPlaza ? rnd(-22, 2) : rnd(-94, -26);
      if (inPlaza && Math.hypot(x, z + 13) < 3.2) continue;
      const p = this.box(x, 0.05, z, rnd(0.6, 1.2), 0.04, rnd(0.6, 1.2), ceil, { parent: A });
      p.rotation.set(rnd(-0.3, 0.3), rnd(0, 3), rnd(-0.3, 0.3));
    }
    for (let i = 0; i < 26; i++) {
      const inPlaza = i < 12;
      const x = inPlaza ? rnd(-10, 10) : (Math.random() < 0.5 ? rnd(-3.6, -2.4) : rnd(2.4, 3.6));
      const z = inPlaza ? rnd(-22, 1) : rnd(-94, -26);
      if (inPlaza && Math.hypot(x, z + 13) < 3.2) continue;
      const s = rnd(0.2, 0.6);
      const r = this.box(x, s / 2, z, s, s, s * rnd(0.8, 1.6), conc, { parent: A });
      r.rotation.set(rnd(0, 1), rnd(0, 3), rnd(0, 1));
    }
    // un trozo grande de techo bloqueando parte del pasillo (te obliga a rodear)
    const slab = this.box(-1.6, 0.9, -48, 4.2, 0.35, 3.0, conc, { parent: A });
    slab.rotation.set(0.3, 0.2, 0.35);
    this.colliders.push({ minX: -3.8, maxX: 0.6, minZ: -49.6, maxZ: -46.4, afterOnly: true });
    // cajas, bolsas, carritos volcados
    const props = ['box', 'crate', 'trashbag', 'box', 'trashbag', 'wheelchair'];
    for (let i = 0; i < 22; i++) {
      const name = props[i % props.length];
      const x = Math.random() < 0.5 ? rnd(-3.6, -2.6) : rnd(2.6, 3.6);
      const z = rnd(-92, -26);
      const o = this.place(name, x, 0, z, rnd(0, 6), { height: name === 'wheelchair' ? 0.95 : rnd(0.35, 0.6) }, A);
      if (name !== 'trashbag') o.rotation.z = Math.random() < 0.3 ? rnd(-1.4, 1.4) : 0;
    }
    // cristales rotos en el suelo
    const shardM = new THREE.MeshStandardMaterial({ color: 0xbfe0ee, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.5 });
    for (let i = 0; i < 60; i++) {
      const sh = new THREE.Mesh(new THREE.CircleGeometry(rnd(0.04, 0.14), 3), shardM);
      sh.rotation.set(-Math.PI / 2, 0, rnd(0, 6));
      const side = Math.random() < 0.5 ? -1 : 1;
      sh.position.set(side * rnd(3.2, 4.4), 0.01, rnd(-94, -24));
      A.add(sh);
    }
    // cables colgando del techo roto
    const cableM = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
    for (let i = 0; i < 14; i++) {
      const L = rnd(0.8, 2.2);
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, L, 4), cableM);
      c.position.set(rnd(-3, 3), 4 - L / 2, rnd(-94, -26)); c.rotation.z = rnd(-0.2, 0.2);
      A.add(c);
    }
    // fuegos
    for (const [x, z] of [[-8, -4], [9, -19], [-2.8, -57], [3.2, -71], [-3, -86]]) this.addFire(x, z);
    // marcas de quemadura (sello negro) en el suelo y paredes: la firma del ente
    const burn = canvasTex(256, 256, (g, W, H) => {
      const grd = g.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, W / 2);
      grd.addColorStop(0, 'rgba(0,0,0,0.95)'); grd.addColorStop(0.6, 'rgba(0,0,0,0.6)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd; g.beginPath();
      for (let a = 0; a < Math.PI * 2; a += 0.2) { const r = W * (0.32 + Math.random() * 0.15); g.lineTo(W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r); }
      g.fill();
    });
    const burnM = new THREE.MeshBasicMaterial({ map: burn, transparent: true, depthWrite: false });
    for (let i = 0; i < 10; i++) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), burnM);
      d.rotation.x = -Math.PI / 2; d.position.set(rnd(-3, 3), 0.015, rnd(-90, -28));
      A.add(d);
    }
    // bolsos y zapatos abandonados (la gente huyó)
    for (let i = 0; i < 18; i++) {
      const b = this.box(rnd(-9, 9), 0.08, rnd(-22, 2), 0.3, 0.16, 0.2, new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(Math.random(), 0.4, 0.3) }), { parent: A });
      b.rotation.y = rnd(0, 6);
    }
  }

  addFire(x, z) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uTime; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec2 uv = vUv;
          float q = n(vec2(uv.x * 4.0, uv.y * 3.0 - uTime * 2.5)) * 0.6 + n(vec2(uv.x * 9.0, uv.y * 6.0 - uTime * 4.0)) * 0.4;
          float shape = smoothstep(0.5, 0.0, abs(uv.x - 0.5) * (1.4 - uv.y)) * (1.0 - uv.y);
          float f = clamp(shape * 1.8 * q - uv.y * 0.35, 0.0, 1.0);
          vec3 col = mix(vec3(0.9, 0.15, 0.02), vec3(1.0, 0.85, 0.4), f);
          gl_FragColor = vec4(col * f * 1.6, f);
        }`,
    });
    const g = new THREE.Group(); g.position.set(x, 0, z); this.after.add(g);
    for (let i = 0; i < 2; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.9), mat);
      p.position.y = 0.95; p.rotation.y = i * Math.PI / 2; g.add(p);
    }
    const l = new THREE.PointLight(0xff7a30, 4, 9, 1.6); l.position.set(0, 1.2, 0); g.add(l);
    this.fires.push({ mat, light: l, seed: Math.random() * 10 });
    this.colliders.push({ minX: x - 0.5, maxX: x + 0.5, minZ: z - 0.5, maxZ: z + 0.5, afterOnly: true, fire: true });
  }

  addPickup(kind, x, y, z, amount) {
    let obj;
    if (kind === 'medkit') obj = instance('medkit', { height: 0.25 });
    else if (kind === 'ammo') obj = instance('ammoBox', { height: 0.22 });
    else if (kind === 'smg') obj = this.makeSmgModel(0.55);
    else if (kind === 'shotgun') obj = instance('shotgun', { width: 0.85 });
    else if (kind === 'ofuda') obj = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.34), new THREE.MeshStandardMaterial({ map: ofudaTex(), side: THREE.DoubleSide, emissive: 0x332200, emissiveIntensity: 0.4 }));
    else obj = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshStandardMaterial({ color: 0xffcc00 }));
    obj.position.set(x, y, z);
    this.root.add(obj);
    const glow = new THREE.PointLight(kind === 'medkit' ? 0x66ff99 : 0xffcc66, 0.6, 2.2, 2);
    glow.position.set(x, y + 0.3, z); this.root.add(glow);
    const p = { obj, glow, kind, amount, taken: false, baseY: y };
    this.pickups.push(p);
    return p;
  }

  makeSmgModel(len = 0.5) {
    const g = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.45, metalness: 0.6 });
    const poly = new THREE.MeshStandardMaterial({ color: 0x2a2b2d, roughness: 0.8 });
    const add = (geo, m, x, y, z, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; g.add(o); return o; };
    add(new THREE.BoxGeometry(0.06, 0.09, 0.34), dark, 0, 0, 0);
    add(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 8), dark, 0, 0.015, -0.24, Math.PI / 2);
    add(new THREE.BoxGeometry(0.035, 0.16, 0.05), dark, 0, -0.11, -0.04, 0.15);       // cargador
    add(new THREE.BoxGeometry(0.045, 0.11, 0.06), poly, 0, -0.08, 0.1, -0.35);        // empuñadura
    add(new THREE.BoxGeometry(0.03, 0.05, 0.18), poly, 0, -0.01, 0.24);               // culata
    add(new THREE.BoxGeometry(0.02, 0.03, 0.04), dark, 0, 0.06, -0.08);               // mira
    g.scale.setScalar(len / 0.5);
    return g;
  }

  // ---------------------------------------------------------------- gente de la cinemática
  buildCrowd() {
    const rnd = (a, b) => a + Math.random() * (b - a);
    for (let i = 0; i < 14; i++) {
      const o = OUTFITS[i % OUTFITS.length];
      const r = buildHuman({ ...o, scale: rnd(0.93, 1.05) });
      const x = rnd(-9, 9), z = rnd(-21, 0);
      if (Math.hypot(x, z + 13) < 3.2) continue;
      r.root.position.set(x, 0, z);
      r.root.rotation.y = rnd(0, Math.PI * 2);
      this.before.add(r.root);
      this.crowd.push({ rig: r, mode: Math.random() < 0.5 ? 'walk' : 'idle', dir: r.root.rotation.y, speed: rnd(0.8, 1.3) });
    }
  }

  // ---------------------------------------------------------------- estados
  setState(s) {
    this.state = s;
    this.before.visible = s === 'before';
    this.after.visible = s === 'after';
    const bright = s === 'before';
    this.plazaLights.forEach((l, i) => { l.intensity = (bright ? 6 : (i === 4 ? 0 : 1.2)) * LIGHT_GAIN; });
    this.plazaPanels.forEach((p, i) => { p.material.emissiveIntensity = bright ? 1.6 : (i === 1 ? 0.6 : 0); });
    this.hemi.intensity = bright ? 0.9 : 0.3;
    this.konbiniLight.intensity = (bright ? 7 : 1.2) * LIGHT_GAIN;
    this.flicker.forEach(f => { f.on = true; });
  }
  activeColliders() { return this.state === 'after' ? this.colliders : this.colliders.filter(c => !c.afterOnly); }

  update(dt, t) {
    this.time = t;
    for (const f of this.flicker) {
      if (this.state === 'before') { f.l.intensity = f.base; continue; }
      let k = 1;
      if (f.mode === 1) k = Math.sin(t * 13 + f.seed) > 0.85 ? 0.2 : (Math.random() < 0.02 ? 0 : 1);
      else if (f.mode === 2) k = (Math.sin(t * 2 + f.seed) > 0.3 && Math.random() > 0.15) ? 0.9 : 0.05;
      f.l.intensity = f.base * k * (this.powerScale ?? 1);
    }
    for (const fi of this.fires) {
      fi.mat.uniforms.uTime.value = t + fi.seed;
      fi.light.intensity = LIGHT_GAIN * 3.2 + Math.sin(t * 17 + fi.seed) * 0.6 + Math.random() * 0.8;
    }
    for (const w of this.waterMats) { w.uTime.value = t; w.nrm.offset.set(t * 0.02, t * 0.013); }
    for (const p of this.pickups) {
      if (p.taken) continue;
      p.obj.rotation.y += dt * 1.2;
      p.obj.position.y = p.baseY + Math.sin(t * 2 + p.baseY * 10) * 0.04;
    }
    if (this.state === 'before') {
      for (const c of this.crowd) {
        if (c.mode === 'walk') {
          c.rig.root.position.x += Math.sin(c.dir) * c.speed * dt;
          c.rig.root.position.z += Math.cos(c.dir) * c.speed * dt;
          const p = c.rig.root.position;
          if (Math.abs(p.x) > 10 || p.z > 2 || p.z < -22 || Math.hypot(p.x, p.z + 13) < 3) { c.dir += Math.PI * (0.7 + Math.random() * 0.6); }
          c.rig.root.rotation.y = c.dir;
        }
        animate(c.rig, c.mode === 'flee' ? 'run' : c.mode, t * (c.mode === 'flee' ? 9 : 6) + c.rig.phase, 0.25);
        if (c.mode === 'flee') {
          c.rig.root.position.x += Math.sin(c.dir) * 4.5 * dt;
          c.rig.root.position.z += Math.cos(c.dir) * 4.5 * dt;
          c.rig.root.rotation.y = c.dir;
        }
      }
    }
  }

  panic() {
    for (const c of this.crowd) { c.mode = 'flee'; c.dir = Math.random() < 0.5 ? Math.PI + (Math.random() - 0.5) : (Math.random() - 0.5) * 2; }
  }
}

export function ofudaTex() {
  return canvasTex(64, 192, (g, W, H) => {
    g.fillStyle = '#efe4c4'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#a3141c'; g.lineWidth = 3; g.strokeRect(4, 4, W - 8, H - 8);
    g.fillStyle = '#a3141c'; g.font = 'bold 30px serif'; g.textAlign = 'center';
    ['封', '魔', '退', '散'].forEach((k, i) => g.fillText(k, W / 2, 40 + i * 40));
  });
}

// Colisión círculo (jugador / enemigo) contra cajas AABB del plano XZ
export function collides(colliders, x, z, r) {
  for (const c of colliders) {
    if (c.dead) continue;
    const cx = Math.max(c.minX, Math.min(x, c.maxX));
    const cz = Math.max(c.minZ, Math.min(z, c.maxZ));
    if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true;
  }
  return false;
}
