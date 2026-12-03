// =====================================================================
//  mask.js  -  Máscaras paramétricas: Otafuku (sonriente) y Hannya (demonio)
//
//  Las dos se generan con la MISMA rejilla de vértices (misma topología),
//  así que se puede hacer morphing entre ellas interpolando vértice a
//  vértice:  p(t) = (1 - t) · pOtafuku + t · pHannya   (sem. 15).
//  La Otafuku también se exporta como archivo .obj (tools/export-obj.mjs)
//  y el juego la carga con OBJLoader (sem. 8).
// =====================================================================

export const MASK_SEG_U = 40, MASK_SEG_V = 48;

// Devuelve {positions, uvs, indices} de la máscara (cara frontal, mira a +Z)
export function maskData(type = 'otafuku', segU = MASK_SEG_U, segV = MASK_SEG_V) {
  const P = [], UV = [], I = [];
  const hannya = type === 'hannya';
  for (let j = 0; j <= segV; j++) {
    const v = j / segV;                 // 0 abajo (barbilla) → 1 arriba (frente)
    for (let i = 0; i <= segU; i++) {
      const u = i / segU;               // 0 izquierda → 1 derecha
      const ax = (u - 0.5) * Math.PI * 0.95;      // ángulo horizontal
      const ay = (v - 0.5) * Math.PI * 0.9;       // ángulo vertical
      // base: medio elipsoide (ancho 0.16, alto 0.21, profundidad 0.11)
      let x = Math.sin(ax) * Math.cos(ay * 0.85) * 0.16;
      let y = Math.sin(ay) * 0.21;
      let z = Math.cos(ax) * Math.cos(ay) * 0.11;
      const cx = (u - 0.5) * 2, cy = (v - 0.5) * 2;     // coords centradas -1..1
      const bump = (px, py, r, h) => { const d = Math.hypot(cx - px, cy - py); return d < r ? h * (0.5 + 0.5 * Math.cos(Math.PI * d / r)) : 0; };
      if (!hannya) {
        // Otafuku: mejillas redondas y abultadas, frente amplia, barbilla pequeña
        z += bump(-0.45, -0.25, 0.45, 0.035) + bump(0.45, -0.25, 0.45, 0.035);
        z += bump(0, 0.55, 0.6, 0.015);
        z += bump(0, -0.02, 0.18, 0.018);                       // nariz pequeña
        z -= bump(-0.32, 0.18, 0.16, 0.012) + bump(0.32, 0.18, 0.16, 0.012); // ojos entornados
        x *= 1 + 0.12 * Math.max(0, -cy);                        // cara ancha abajo
      } else {
        // Hannya: cuernos, ceño, pómulos marcados, boca enorme abierta, barbilla larga
        z += bump(-0.32, 0.35, 0.25, 0.03) + bump(0.32, 0.35, 0.25, 0.03);   // ceño
        z -= bump(-0.32, 0.15, 0.14, 0.03) + bump(0.32, 0.15, 0.14, 0.03);   // ojos hundidos
        z += bump(0, 0.0, 0.2, 0.035);                                        // nariz ganchuda
        z -= bump(0, -0.5, 0.42, 0.05);                                       // boca abierta
        z += bump(-0.55, -0.15, 0.3, 0.02) + bump(0.55, -0.15, 0.3, 0.02);   // pómulos
        if (cy < -0.4) y -= (Math.abs(cy) - 0.4) * 0.06;                      // barbilla más larga
        // cuernos: los vértices de la parte superior exterior se estiran hacia arriba
        for (const hx of [-0.55, 0.55]) {
          const d = Math.hypot(cx - hx, cy - 0.85);
          if (d < 0.32) { const k = 1 - d / 0.32; y += k * k * 0.12; z += k * 0.02; x += Math.sign(hx) * k * k * 0.03; }
        }
        x *= 0.95;
      }
      P.push(x, y, z);
      UV.push(u, v);
    }
  }
  for (let j = 0; j < segV; j++) for (let i = 0; i < segU; i++) {
    const a = j * (segU + 1) + i, b = a + 1, c = a + segU + 1, d = c + 1;
    I.push(a, b, d, a, d, c);
  }
  return { positions: P, uvs: UV, indices: I };
}

// Escribe un .obj (texto) con posiciones, UVs y caras (índices desde 1)
export function toOBJ(data, name = 'otafuku') {
  const lines = [`# Máscara ${name} generada por código (EN VIVO)`, `o ${name}`];
  const { positions: P, uvs: UV, indices: I } = data;
  for (let i = 0; i < P.length; i += 3) lines.push(`v ${P[i].toFixed(5)} ${P[i + 1].toFixed(5)} ${P[i + 2].toFixed(5)}`);
  for (let i = 0; i < UV.length; i += 2) lines.push(`vt ${UV[i].toFixed(5)} ${UV[i + 1].toFixed(5)}`);
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i] + 1, b = I[i + 1] + 1, c = I[i + 2] + 1;
    lines.push(`f ${a}/${a} ${b}/${b} ${c}/${c}`);
  }
  return lines.join('\n') + '\n';
}
