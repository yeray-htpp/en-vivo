# EN VIVO — 生放送

FPS de terror japonés hecho con **Three.js r160 (WebGL2)** y un laboratorio en **WebGL2 puro**.
Proyecto final de Computación Gráfica y Visual (UPN, COMP1401A, 2026-2).

**▶ Jugar en línea:** https://yeray-htpp.github.io/en-vivo/ (Chrome, Edge o Firefox de escritorio)

> 23:52. Un programa en directo desde el centro comercial subterráneo Hoshimi.
> La reportera Mio abre una puerta sellada con ofuda… y su cara se deforma en todas las pantallas.
> Todos los que miraban quedaron **marcados**. Su hermana Kaede estaba de espaldas.

## Cómo ejecutarlo

Necesita Node.js (o cualquier servidor estático) y Chrome o Edge de escritorio.

```bash
cd en-vivo
npm start            # = node tools/servidor.mjs  (http://localhost:8000)
```

Abrir **http://localhost:8000**. Funciona sin internet: Three.js se sirve desde `node_modules/three`.

## Cintas (landing)

| Cinta | Contenido |
|---|---|
| EN VIVO | Mensaje de inicio → cinemática del reportaje (64 s, ESPACIO para saltarla) → capítulo B1 |
| B4 | Capítulo final: santuario, jefe y 3 finales (se desbloquea al terminar B1) |
| ACCIÓN | B1 sin cinemática, con todas las armas (para la demostración) |
| LABORATORIO | `lab.html`: rasterizado DDA/Bresenham/punto medio, morphing y pipeline en WebGL2 puro |

## Controles

| Tecla | Acción |
|---|---|
| WASD / Shift | Moverse / correr |
| Ratón, clic izquierdo | Apuntar y disparar (mantener el clic con el subfusil) |
| R | Recargar |
| 1 · 2 · 3 | Pistola · subfusil · escopeta |
| C o clic derecho | Videocámara (clic = capturar anomalía o humo) |
| F | Lanzar ofuda (sella el humo o aturde) |
| Q | Cámara lenta (se desbloquea con 3 anomalías) |
| E | Usar / recoger |
| L | Linterna |
| ESC | Pausa |
| F3 | Depuración (G = modo dios, N = 6 anomalías) |

## Reglas principales (causa → efecto)

- Mirar las pantallas sube la **marca**; al 100 % aparecen enemigos detrás de ti. Dispararlas las apaga.
- Un marcado abatido suelta **humo negro**: grábalo o lánzale un ofuda **en menos de 3 s**. Si no, posee otro cuerpo; si toca a otro marcado, los dos se **fusionan**.
- Los maniquíes solo se mueven cuando no los miras.
- Las pintadas rojas de pintalabios dicen la verdad; las pantallas mienten.
- Graba **6 anomalías** y el ascensor bajará a B4. Encuentra la **cinta n.º 6** para el final verdadero.

## Estructura

```
en-vivo/
├─ index.html, css/style.css     interfaz (landing, HUD de videocámara, menús)
├─ lab.html, js/lab/             laboratorio WebGL2 sin Three.js
├─ js/
│  ├─ main.js        estados del juego y bucle principal
│  ├─ render.js      2 pasadas + postproceso GLSL (VHS / PS1 / LIMPIO)
│  ├─ lightpool.js   gestor de luces (8 reales para ~75 virtuales)
│  ├─ mall.js        centro comercial, colisiones, agua, fuego, objetos
│  ├─ broadcast.js   transmisión de TV renderizada a textura
│  ├─ characters.js  humanoides articulados y poses procedurales
│  ├─ player.js · weapons.js · enemies.js
│  ├─ anomalies.js   10 anomalías de B1 + CCTV con 4 viewports
│  ├─ story.js       capítulo B1 (encuentros, cintas, pistas, ascensor)
│  ├─ boss.js        capítulo B4 (L-System, sello rasterizado, máscara con morphing)
│  ├─ cinematic.js   apertura "EN VIVO" y despertar
│  ├─ mask.js        máscaras Otafuku/Hannya (misma topología)
│  ├─ audio.js       sonido procedural Web Audio
│  ├─ endings.js     cinemáticas de los tres finales
│  └─ hud.js, assets.js, credits.js
├─ assets/tex        texturas PBR (ambientCG, CC0)
├─ assets/models     modelos glTF (Poly Haven, CC0), escopeta (Quaternius, CC0), otafuku.obj
└─ tools/            servidor.mjs, export-obj.mjs
```

## Créditos

Three.js (MIT) · ambientCG (CC0) · Poly Haven (CC0) · Quaternius (CC0).
Lista completa en el juego: landing → Créditos.
