// =====================================================================
//  hud.js  -  Interfaz: visor de videocámara, contadores, subtítulos
// =====================================================================
import { DEFS } from './weapons.js';

const $ = id => document.getElementById(id);

export class HUD {
  constructor() {
    this.el = $('hud');
    this.toastT = 0; this.subT = 0; this.recT = 0;
    this.slotsEl = $('slots');
  }
  show(on) { this.el.classList.toggle('hidden', !on); }

  update(dt, game) {
    const w = game.weapons, p = game.player;
    this.recT += dt;
    const s = Math.floor(this.recT);
    $('rec-time').textContent = `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    $('clock').textContent = `${game.clockText || '00:13'}`;
    $('health-fill').style.width = `${(p.health / p.maxHealth) * 100}%`;
    $('health-fill').style.background = p.health < 30 ? '#e01b24' : '#e9e4d8';
    $('mark-fill').style.width = `${(game.mark || 0) * 100}%`;
    $('slowbar').classList.toggle('hidden', !game.slowUnlocked);
    $('slow-fill').style.width = `${(game.slowMeter || 0) * 100}%`;
    const st = w.st, d = w.def;
    $('ammo-mag').textContent = w.camMode ? '●' : st.mag;
    $('ammo-res').textContent = w.camMode ? 'REC' : st.reserve;
    $('ammo-name').textContent = w.camMode ? 'VIDEOCÁMARA' : (w.reloading > 0 ? 'RECARGANDO…' : d.name);
    $('ammo-mag').style.color = !w.camMode && st.mag === 0 ? '#e01b24' : '';
    let html = '';
    for (const [k, def] of Object.entries(DEFS)) {
      const ss = w.state[k];
      html += `<div class="${!ss.unlocked ? 'locked' : (k === w.current && !w.camMode ? 'on' : '')}">${def.slot} ${def.name}</div>`;
    }
    html += `<div class="${!w.hasCamera ? 'locked' : (w.camMode ? 'on' : '')}">C CÁMARA</div>`;
    if (html !== this.lastSlots) { this.slotsEl.innerHTML = html; this.lastSlots = html; }
    $('anom-count').textContent = game.anomalyTotal;
    $('tape-count').textContent = game.tapes;
    $('ofuda-count').textContent = game.ofuda;
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) $('toast').style.opacity = 0; }
    if (this.subT > 0) { this.subT -= dt; if (this.subT <= 0) $('subtitle').style.display = 'none'; }
  }

  objective(t) { $('objective').textContent = t ? `▸ ${t}` : ''; }
  toast(text, secs = 1.6) { const e = $('toast'); e.textContent = text; e.style.opacity = 1; this.toastT = secs; }
  subtitle(html, secs = 4) { const e = $('subtitle'); e.innerHTML = html; e.style.display = 'block'; this.subT = secs; }
  prompt(text) { const e = $('prompt'); if (text) { e.textContent = text; e.style.display = 'block'; } else e.style.display = 'none'; }
  setViewfinder(on) { $('viewfinder').classList.toggle('hidden', !on); $('crosshair').classList.toggle('hidden', on); }
  flashCapture() { const f = $('capture-flash'); f.style.transition = 'none'; f.style.opacity = 0.7; requestAnimationFrame(() => { f.style.transition = 'opacity 0.35s'; f.style.opacity = 0; }); }
  smokeWarning(on) { $('smoke-timer').classList.toggle('hidden', !on); }
  smokeTimer(k) { $('smoke-fill').style.width = `${k * 100}%`; }
  // nota de cinta: el juego se pausa mientras está abierta; solo se cierra con E pasados 0,8 s (para no cerrarla sin querer)
  note(title, text) { $('note-title').textContent = title; $('note-text').textContent = text; $('note-card').classList.remove('hidden'); this.noteAt = performance.now(); }
  get noteCanClose() { return performance.now() - (this.noteAt || 0) > 800; }
  closeNote() { $('note-card').classList.add('hidden'); }
  get noteOpen() { return !$('note-card').classList.contains('hidden'); }
  debug(text) { const d = $('debug'); if (text == null) d.classList.add('hidden'); else { d.classList.remove('hidden'); d.textContent = text; } }
}

// Subtítulos de cinemática
export function cineSub(html) { const e = $('cine-sub'); if (html) { e.innerHTML = html; e.style.display = 'block'; } else e.style.display = 'none'; }
export function fade(on, ms = 600) { const f = $('fade'); f.style.transition = `opacity ${ms}ms`; f.style.opacity = on ? 1 : 0; }
export function letterbox(on) { $('letterbox').classList.toggle('on', on); }
