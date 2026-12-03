// =====================================================================
//  audio.js  -  Sonido procedural (Web Audio API)
//
//  Todos los efectos se sintetizan con ruido filtrado y osciladores:
//  no hay archivos de sonido. Los diálogos se muestran como subtítulos.
// =====================================================================

let ctx = null, master = null, sfxBus = null, ambBus = null, noiseBuf = null;
let volume = 0.8;

export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = volume; master.connect(ctx.destination);
  // Compresor para que las explosiones no saturen
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.ratio.value = 6;
  sfxBus = ctx.createGain(); sfxBus.connect(comp);
  ambBus = ctx.createGain(); ambBus.gain.value = 0.9; ambBus.connect(comp);
  comp.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

export function setVolume(v) { volume = v; if (master) master.gain.value = v; }
export const audioTime = () => (ctx ? ctx.currentTime : 0);

// Panner 3D opcional: pos = {x,y,z} relativo al oyente ya orientado
function out(pan) {
  if (!pan) return sfxBus;
  const p = ctx.createPanner();
  p.panningModel = 'HRTF'; p.distanceModel = 'exponential';
  p.refDistance = 2; p.rolloffFactor = 1.2;
  p.positionX.value = pan.x; p.positionY.value = pan.y; p.positionZ.value = pan.z;
  p.connect(sfxBus);
  return p;
}

function noise(dur, { freq = 1000, q = 0.8, gain = 1, attack = 0.002, type = 'lowpass', delay = 0, pan = null, sweep = 0 } = {}) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(20, freq * sweep), t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(out(pan));
  src.start(t0); src.stop(t0 + dur + 0.05);
}

function tone(f0, f1, dur, { type = 'sine', gain = 0.3, delay = 0, pan = null, attack = 0.01 } = {}) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(attack, dur / 3));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(out(pan));
  o.start(t0); o.stop(t0 + dur + 0.05);
}

// ---------------------------------------------------------------------
//  Capas de ambiente (bucles con volumen controlable)
// ---------------------------------------------------------------------
const loops = {};
function loopNoise(name, { freq, type = 'lowpass', q = 0.7, gain }) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.value = 0;
  src.connect(f).connect(g).connect(ambBus); src.start();
  loops[name] = { g, target: gain };
}
function loopTone(name, freqs, gain, type = 'sawtooth') {
  const g = ctx.createGain(); g.gain.value = 0;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
  freqs.forEach(fr => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = fr; o.connect(lp); o.start(); });
  lp.connect(g).connect(ambBus);
  loops[name] = { g, target: gain };
}

// Música de tienda (arpegio simple en bucle mientras el centro comercial funciona)
let musicTimer = null;
function startMallMusic() {
  if (musicTimer) return;
  const notes = [523, 659, 784, 659, 587, 698, 880, 698, 523, 659, 784, 1046, 988, 784, 659, 587];
  let i = 0;
  musicTimer = setInterval(() => {
    tone(notes[i % notes.length], notes[i % notes.length], 0.32, { type: 'triangle', gain: 0.05 });
    if (i % 4 === 0) tone(notes[i % notes.length] / 4, notes[i % notes.length] / 4, 0.6, { type: 'sine', gain: 0.05 });
    i++;
  }, 260);
}
function stopMallMusic() { clearInterval(musicTimer); musicTimer = null; }

export function setAmbience(mode) {
  if (!ctx) return;
  if (!loops.hum) {
    loopTone('hum', [50, 100.5], 0.025);                                 // zumbido eléctrico
    loopNoise('buzz', { freq: 3200, type: 'bandpass', q: 9, gain: 0.012 }); // fluorescentes
    loopNoise('crowd', { freq: 900, type: 'bandpass', q: 0.6, gain: 0.05 }); // murmullo de gente
    loopNoise('rumble', { freq: 90, gain: 0.08 });                       // retumbar del edificio
    loopNoise('fire', { freq: 1800, type: 'highpass', gain: 0.02 });     // chisporroteo
    loopNoise('water', { freq: 600, type: 'bandpass', q: 0.4, gain: 0.03 });
    loopTone('drone', [55, 58.3, 82.4], 0.03, 'sine');                   // tensión
  }
  const levels = {
    mall:    { hum: 1, buzz: 1, crowd: 1, rumble: 0, fire: 0, water: 0, drone: 0 },
    silence: { hum: 0, buzz: 0, crowd: 0, rumble: 0, fire: 0, water: 0, drone: 0 },
    ruin:    { hum: 0.5, buzz: 0.6, crowd: 0, rumble: 0.5, fire: 1, water: 1, drone: 1 },
    b4:      { hum: 0, buzz: 0, crowd: 0, rumble: 0.8, fire: 0, water: 0.6, drone: 1.6 },
  }[mode];
  for (const [k, v] of Object.entries(levels)) {
    const L = loops[k];
    L.g.gain.setTargetAtTime(L.target * v, ctx.currentTime, 0.8);
  }
  if (mode === 'mall') startMallMusic(); else stopMallMusic();
}

// ---------------------------------------------------------------------
//  Catálogo de efectos
// ---------------------------------------------------------------------
export const sfx = {
  pistol(p) { noise(0.22, { freq: 2800, gain: 1.0, pan: p }); tone(160, 50, 0.14, { type: 'square', gain: 0.18, pan: p }); noise(0.6, { freq: 400, gain: 0.25, attack: 0.02, delay: 0.05 }); },
  smg(p) { noise(0.11, { freq: 3300, gain: 0.8, pan: p }); tone(220, 70, 0.07, { type: 'square', gain: 0.12, pan: p }); },
  shotgun(p) { noise(0.5, { freq: 1200, gain: 1.4, pan: p }); tone(110, 35, 0.3, { type: 'square', gain: 0.3 }); noise(0.9, { freq: 300, gain: 0.35, delay: 0.08 }); },
  empty() { tone(2000, 1700, 0.04, { type: 'square', gain: 0.12 }); },
  reloadOut() { noise(0.07, { freq: 2500, type: 'bandpass', q: 4, gain: 0.5 }); tone(700, 500, 0.05, { type: 'square', gain: 0.06, delay: 0.05 }); },
  reloadIn() { noise(0.06, { freq: 1800, type: 'bandpass', q: 5, gain: 0.6 }); noise(0.05, { freq: 3500, type: 'bandpass', q: 6, gain: 0.5, delay: 0.18 }); },
  pump() { noise(0.09, { freq: 1200, type: 'bandpass', q: 3, gain: 0.6 }); noise(0.09, { freq: 1600, type: 'bandpass', q: 3, gain: 0.6, delay: 0.16 }); },
  swap() { noise(0.08, { freq: 3000, type: 'bandpass', q: 3, gain: 0.3 }); noise(0.08, { freq: 2000, type: 'bandpass', q: 3, gain: 0.3, delay: 0.1 }); },
  hitFlesh(p) { noise(0.12, { freq: 500, gain: 0.8, pan: p }); tone(90, 60, 0.1, { gain: 0.2, pan: p }); },
  hitWall(p) { noise(0.06, { freq: 4000, type: 'highpass', gain: 0.35, pan: p }); },
  hurt() { noise(0.25, { freq: 300, gain: 0.9 }); tone(200, 90, 0.25, { type: 'sawtooth', gain: 0.15 }); },
  heartbeat() { tone(60, 40, 0.12, { gain: 0.5 }); tone(55, 38, 0.12, { gain: 0.4, delay: 0.22 }); },
  step(delay = 0, wet = false) { noise(0.09, { freq: wet ? 900 : 180, gain: wet ? 0.35 : 0.5, delay }); if (wet) noise(0.18, { freq: 2500, type: 'bandpass', q: 1, gain: 0.12, delay: delay + 0.02 }); },
  pickup() { tone(660, 660, 0.08, { gain: 0.22 }); tone(990, 990, 0.14, { gain: 0.22, delay: 0.08 }); },
  note() { tone(392, 392, 0.4, { type: 'triangle', gain: 0.22 }); tone(523, 523, 0.6, { type: 'triangle', gain: 0.18, delay: 0.15 }); },

  // Videocámara
  camOn() { tone(1800, 1800, 0.05, { type: 'square', gain: 0.06 }); tone(2400, 2400, 0.05, { type: 'square', gain: 0.06, delay: 0.07 }); },
  camOff() { tone(2400, 1200, 0.08, { type: 'square', gain: 0.05 }); },
  shutter() { noise(0.05, { freq: 5000, type: 'highpass', gain: 0.5 }); noise(0.08, { freq: 1500, type: 'bandpass', q: 2, gain: 0.4, delay: 0.06 }); tone(3000, 3000, 0.04, { type: 'square', gain: 0.05, delay: 0.1 }); },
  correct() { tone(880, 880, 0.12, { type: 'triangle', gain: 0.2 }); tone(1320, 1320, 0.25, { type: 'triangle', gain: 0.2, delay: 0.1 }); },
  wrong() { tone(160, 140, 0.4, { type: 'sawtooth', gain: 0.2 }); noise(0.4, { freq: 3500, type: 'highpass', gain: 0.25 }); },

  // Ente / enemigos
  smoke(p) { noise(1.4, { freq: 300, gain: 0.5, attack: 0.3, pan: p, sweep: 4 }); tone(70, 140, 1.3, { type: 'sawtooth', gain: 0.08, pan: p }); },
  seal(p) { noise(0.5, { freq: 6000, type: 'highpass', gain: 0.5, pan: p }); tone(1046, 523, 0.9, { type: 'triangle', gain: 0.2 }); tone(1568, 784, 0.9, { type: 'triangle', gain: 0.12 }); },
  possess(p) { tone(90, 400, 0.6, { type: 'sawtooth', gain: 0.25, pan: p }); noise(0.6, { freq: 800, type: 'bandpass', q: 3, gain: 0.5, pan: p, sweep: 3 }); },
  shriek(p) { tone(900, 1400, 0.5, { type: 'sawtooth', gain: 0.18, pan: p }); tone(950, 1350, 0.5, { type: 'sawtooth', gain: 0.18, pan: p }); noise(0.5, { freq: 3000, type: 'bandpass', q: 2, gain: 0.4, pan: p }); },
  growl(p) { tone(80, 55, 0.8, { type: 'sawtooth', gain: 0.18, pan: p }); noise(0.8, { freq: 250, type: 'bandpass', q: 4, gain: 0.4, pan: p }); },
  mutter(p) { for (let i = 0; i < 6; i++) tone(180 + Math.random() * 120, 150 + Math.random() * 80, 0.12, { type: 'sawtooth', gain: 0.05, delay: i * 0.14, pan: p }); },
  creak(p) { tone(300, 180, 0.35, { type: 'sawtooth', gain: 0.07, pan: p }); noise(0.3, { freq: 900, type: 'bandpass', q: 8, gain: 0.25, pan: p }); },
  paper(p) { noise(0.3, { freq: 3000, type: 'highpass', gain: 0.4, pan: p }); },
  giggle(p) { [0, 0.12, 0.24, 0.36, 0.5].forEach((d, i) => tone(950 - i * 60, 740 - i * 60, 0.1, { type: 'triangle', gain: 0.12, delay: d, pan: p })); },
  fusion(p) { tone(60, 30, 1.6, { type: 'sawtooth', gain: 0.35, pan: p }); noise(1.6, { freq: 200, gain: 0.9, pan: p }); noise(1.0, { freq: 2000, type: 'bandpass', q: 2, gain: 0.4, delay: 0.3, pan: p }); },

  // Mundo / cinemática
  chime() { [659, 523, 587, 392].forEach((f, i) => tone(f, f, 0.6, { type: 'sine', gain: 0.18, delay: i * 0.35 })); },
  staticBurst(dur = 0.8) { noise(dur, { freq: 4000, type: 'highpass', gain: 0.35, attack: 0.01 }); },
  explosion() { noise(3.5, { freq: 120, gain: 1.6, attack: 0.01 }); noise(1.2, { freq: 900, gain: 1.2, attack: 0.005 }); tone(50, 25, 2.5, { gain: 0.8 }); },
  glass() { for (let i = 0; i < 12; i++) tone(2500 + Math.random() * 3000, 2000 + Math.random() * 2000, 0.15 + Math.random() * 0.3, { type: 'triangle', gain: 0.06, delay: Math.random() * 0.5 }); noise(0.4, { freq: 6000, type: 'highpass', gain: 0.6 }); },
  scream() { tone(700, 1200, 0.9, { type: 'sawtooth', gain: 0.2 }); tone(730, 1180, 0.9, { type: 'sawtooth', gain: 0.2 }); noise(0.9, { freq: 2500, type: 'bandpass', q: 1.5, gain: 0.5 }); },
  crowdScream() { for (let i = 0; i < 6; i++) { const f = 500 + Math.random() * 600; tone(f, f * 1.4, 1.2, { type: 'sawtooth', gain: 0.06, delay: Math.random() * 0.6 }); } noise(2.5, { freq: 1200, type: 'bandpass', q: 0.8, gain: 0.5, attack: 0.1 }); },
  fall() { noise(0.25, { freq: 200, gain: 1.2 }); noise(0.25, { freq: 220, gain: 1.0, delay: 0.3 }); noise(0.4, { freq: 150, gain: 1.4, delay: 0.62 }); },
  ringing(dur = 4) { tone(4200, 4100, dur, { gain: 0.05, attack: 0.05 }); },
  phone(p) { for (let k = 0; k < 2; k++) for (let i = 0; i < 10; i++) tone(i % 2 ? 1300 : 1500, i % 2 ? 1300 : 1500, 0.05, { type: 'square', gain: 0.06, delay: k * 1.2 + i * 0.05, pan: p }); },
  elevator() { tone(880, 880, 0.3, { gain: 0.15 }); tone(660, 660, 0.5, { gain: 0.15, delay: 0.3 }); },
  rumble() { noise(2.5, { freq: 80, gain: 1.0, attack: 0.3 }); },
  taiko(delay = 0) { tone(90, 45, 0.5, { gain: 0.6, delay }); noise(0.12, { freq: 200, gain: 0.5, delay }); },
  bell() { [220, 552, 880, 1320].forEach((f, i) => tone(f, f * 0.995, 4 - i, { gain: 0.2 / (i + 1) })); },
  maskMorph() { tone(200, 60, 1.5, { type: 'sawtooth', gain: 0.2 }); noise(1.5, { freq: 500, type: 'bandpass', q: 5, gain: 0.5, sweep: 0.2 }); },
  gameover() { tone(220, 55, 2.0, { type: 'sawtooth', gain: 0.3 }); noise(2.5, { freq: 4000, type: 'highpass', gain: 0.4 }); },
  rew() { tone(400, 2400, 1.2, { type: 'square', gain: 0.06 }); noise(1.2, { freq: 3000, type: 'bandpass', q: 2, gain: 0.3 }); },
};

// Los diálogos se muestran solo como subtítulos (sin voces).
