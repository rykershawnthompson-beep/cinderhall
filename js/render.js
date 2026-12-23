'use strict';
/* The battlefield, in pure 2D: painted ground, inked sprites, drawn smoke and fire, fog of war.
   Reads the simulation world W, never changes it. World x runs right and z runs down the screen;
   heights lift things up the screen. Everything is sorted by z and painted back to front. */

const HEX = h => [(parseInt(h.slice(1), 16) >> 16) / 255, (parseInt(h.slice(1), 16) >> 8 & 255) / 255, (parseInt(h.slice(1), 16) & 255) / 255];
const TEAM_RGB = TEAMS.map(t => HEX(t.color));
const dirOf = (h, n) => ((Math.round(h / TAU * n) % n) + n) % n;
const loopAt = (v, len, n) => Math.min(n - 1, Math.floor((v / len - Math.floor(v / len)) * n));

/* ---------- hand-drawn textures ---------- */
function noiseTexture() {
  const S = 256, d = new Uint8Array(S * S * 4), rng = new RNG(77), lat = [];
  const layer = L => { const a = new Float32Array(L * L); for (let i = 0; i < a.length; i++) a[i] = rng.next(); return a; };
  for (const L of [4, 8, 16, 32, 64, 128]) lat[L] = [layer(L), layer(L), layer(L)];
  const at = (L, k, x, y) => { // tileable value noise
    const a = lat[L][k], u = x / S * L, v = y / S * L, x0 = u | 0, y0 = v | 0; let fx = u - x0, fy = v - y0; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const x1 = (x0 + 1) % L, y1 = (y0 + 1) % L; return lerp(lerp(a[y0 * L + x0], a[y0 * L + x1], fx), lerp(a[y1 * L + x0], a[y1 * L + x1], fx), fy);
  };
  const pts = []; for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) pts.push([(x + rng.next()) / 20 * S, (y + rng.next()) / 20 * S]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4, cx = x / S * 20 | 0, cy = y / S * 20 | 0; let d1 = 1e9, d2 = 1e9;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const p = pts[((cy + b + 20) % 20) * 20 + (cx + a + 20) % 20]; let dx = Math.abs(p[0] - x), dy = Math.abs(p[1] - y); dx = Math.min(dx, S - dx); dy = Math.min(dy, S - dy);
      const q = hyp(dx, dy); if (q < d1) { d2 = d1; d1 = q; } else if (q < d2) d2 = q;
    }
    d[i] = 255 * clamp((at(4, 0, x, y) * .5 + at(8, 0, x, y) * .28 + at(16, 0, x, y) * .14 + at(32, 0, x, y) * .08 - .5) * 1.6 + .5, 0, 1);
    d[i + 1] = 255 * clamp((at(16, 1, x, y) * .42 + at(32, 1, x, y) * .3 + at(64, 1, x, y) * .18 + at(128, 1, x, y) * .1 - .5) * 1.7 + .5, 0, 1);
    d[i + 2] = 255 * clamp((d2 - d1) / 9, 0, 1);
    d[i + 3] = 255 * clamp((at(8, 2, x, y) * .45 + at(16, 2, x, y) * .3 + at(32, 2, x, y) * .25 - .5) * 1.7 + .5, 0, 1);
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 1; t.needsUpdate = true;
  return t;
}
const canvas2 = (w, h, bg) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); } return g; };
const mix4 = (w, h, chans) => { // pack grey canvases into the channels of one texture
  const d = new Uint8Array(w * h * 4), P = chans.map(g => g && g.getImageData(0, 0, w, h).data); for (let i = 0; i < w * h; i++) for (let c = 0; c < 4; c++) d[i * 4 + c] = P[c] ? P[c][i * 4] : 255;
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
};
/* a tapered pen stroke through points */
function pen(g, pts, w0, w1 = 0) { if (pts.length < 2) return; const L = [], R_ = [], n = pts.length; for (let i = 0; i < n; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], q = Math.hypot(dx, dy) || 1, k = i / (n - 1), w = lerp(w0, w1, k) * .5; L.push([pts[i][0] - dy / q * w, pts[i][1] + dx / q * w]); R_.unshift([pts[i][0] + dy / q * w, pts[i][1] - dx / q * w]); } g.beginPath(); [...L, ...R_].forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0], p[1])); g.closePath(); g.fill(); }
/* ground plate: R ink, G light edges, B brushwork, A embers. Repeats every 1024 px */
function groundPlate(seed) {
  const S = 1024, rng = new RNG('plate' + seed), I = canvas2(S, S, '#000'), H = canvas2(S, S, '#000'), B = canvas2(S, S, '#808080'), E = canvas2(S, S, '#000');
  const wrap = (x, y, r, f) => { for (const a of [-S, 0, S]) for (const b of [-S, 0, S]) if (x + a + r > 0 && x + a - r < S && y + b + r > 0 && y + b - r < S) for (const g of [I, H, B, E]) { g.save(); g.translate(x + a, y + b); f(g); g.restore(); } };
  for (let i = 0; i < 1500; i++) { const x = rng.range(0, S), y = rng.range(0, S), L = rng.range(18, 90), a = rng.range(-.5, .15), w = rng.range(5, 20), v = rng.chance(.5) ? 255 : 0, al = rng.range(.06, .24), k = Array.from({ length: 5 }, (_, j) => [(j / 4 - .5) * L, rng.range(-3, 3)]); wrap(x, y, L, g => { if (g !== B) return; g.rotate(a); g.fillStyle = `rgba(${v},${v},${v},${al})`; for (let q = 0; q < 4; q++) pen(g, k.map(p => [p[0] + q * 3, p[1] + (q - 1.5) * w * .3]), w * .34, w * .1); }); }
  const crack = (x, y, a, len, w, d) => { const P = [[0, 0]]; let X = 0, Y = 0; for (let i = 0; i < len; i++) { a += rng.range(-.75, .75); const s = rng.range(12, 30); X += Math.cos(a) * s; Y += Math.sin(a) * s * .8; P.push([X, Y]); if (d && rng.chance(.3)) crack(x + X, y + Y, a + (rng.chance(.5) ? 1 : -1) * rng.range(.6, 1.3), len * .5 | 0, w * .6, d - 1); } const hot = rng.chance(.5); wrap(x, y, 420, g => { g.fillStyle = '#fff'; if (g === I) pen(g, P, w, .6); if (g === H) { g.globalAlpha = .6; pen(g, P.map(p => [p[0] + w * .55, p[1] + w * .7]), w * .55, .3); } if (g === E && hot && w > 3) { g.globalAlpha = .9; pen(g, P.slice(0, -1), w * .55, .4); } }); };
  for (let i = 0; i < 20; i++) crack(rng.range(0, S), rng.range(0, S), rng.range(0, TAU), rng.int(5, 13), rng.range(3, 7.5), 2);
  const stone = (x, y, r) => { const n = rng.int(6, 9), P = Array.from({ length: n }, (_, i) => { const a = i / n * TAU, q = r * rng.range(.78, 1.1); return [Math.cos(a) * q, Math.sin(a) * q * .8]; }), v = rng.range(70, 200) | 0, path = (g, k = 1, ox = 0, oy = 0) => { g.beginPath(); P.forEach((p, i) => { const q = P[(i + 1) % n], mx = (p[0] + q[0]) / 2 * k + ox, my = (p[1] + q[1]) / 2 * k + oy; i ? g.quadraticCurveTo(p[0] * k + ox, p[1] * k + oy, mx, my) : g.moveTo(mx, my); }); const p = P[0], q = P[1]; g.quadraticCurveTo(p[0] * k + ox, p[1] * k + oy, (p[0] + q[0]) / 2 * k + ox, (p[1] + q[1]) / 2 * k + oy); }; const ow = clamp(r * .16, 1.5, 6);
    wrap(x, y, r * 1.6, g => { if (g === I) { g.fillStyle = '#fff'; path(g, 1, ow * .5, ow * .8); g.fill(); g.fillStyle = '#000'; path(g, .93, -ow * .15, -ow * .3); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = ow * .6; path(g); g.stroke(); } if (g === H) { g.fillStyle = '#000'; path(g); g.fill(); g.fillStyle = '#bbb'; path(g, .86, -ow * .1, -ow * .2); g.fill(); g.fillStyle = '#000'; path(g, .82, ow * .55, ow * .7); g.fill(); } if (g === B) { g.fillStyle = `rgb(${v},${v},${v})`; path(g); g.fill(); } if (g === E) { g.fillStyle = '#000'; path(g); g.fill(); } }); };
  for (let i = 0; i < 13; i++) { const cx = rng.range(0, S), cy = rng.range(0, S), n = rng.int(3, 12); for (let k = 0; k < n; k++) stone(cx + rng.range(-95, 95), cy + rng.range(-65, 65), rng.range(9, 30)); } for (let i = 0; i < 150; i++) stone(rng.range(0, S), rng.range(0, S), rng.range(2.5, 7));
  for (let i = 0; i < 90; i++) { const x = rng.range(0, S), y = rng.range(0, S), n = rng.int(4, 8), T_ = Array.from({ length: n }, (_, k) => { const a = -PI / 2 + (k - n / 2) * .24 + rng.range(-.1, .1), L = rng.range(10, 25), b = rng.range(-5, 5); return [[(k - n / 2) * 2.4, 0], [(k - n / 2) * 2.4 + Math.cos(a) * L * .5, Math.sin(a) * L * .5], [Math.cos(a) * L + b, Math.sin(a) * L * .9]]; }); wrap(x, y, 40, g => { g.fillStyle = '#fff'; if (g === I) for (const t of T_) pen(g, t, 5, 1.2); if (g === H) { g.globalAlpha = .9; for (const t of T_) pen(g, t.map(p => [p[0] - .7, p[1] - .5]), 2.4, .4); } }); }
  const t = mix4(S, S, [I, H, B, E]); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 2; return t;
}
/* what each headquarters stands on: a paved court, or a tangle of roots */
function courtPlate() {
  const S = 1024, g = canvas2(S * 2, S), rng = new RNG('court'), C = S / 2, ink = '#080b10'; g.clearRect(0, 0, S * 2, S); g.save(); g.translate(C, C);
  const ring = (r0, r1, n, cols, off = 0, miss = 0) => { for (let i = 0; i < n; i++) { if (rng.chance(miss)) continue; const a0 = (i + off) / n * TAU + .5 / r1, a1 = (i + 1 + off) / n * TAU - .5 / r1, j = rng.range(-3, 3), v = rng.range(.78, 1.1), c = cols[rng.int(0, cols.length - 1)], p = () => { g.beginPath(); g.arc(j, j * .5, r1 - 3, a0, a1); g.arc(j, j * .5, r0 + 3, a1, a0, true); g.closePath(); }; p(); g.fillStyle = `rgb(${c.map(q => q * v | 0)})`; g.fill(); g.save(); p(); g.clip(); g.lineWidth = 7; g.strokeStyle = 'rgba(255,236,190,.34)'; g.translate(3, 4); p(); g.stroke(); g.translate(-7, -9); g.strokeStyle = 'rgba(6,9,16,.5)'; g.lineWidth = 9; p(); g.stroke(); g.restore(); g.lineWidth = rng.range(4.5, 8); g.strokeStyle = ink; p(); g.stroke(); if (rng.chance(.4)) { const a = (a0 + a1) / 2, P = [[Math.cos(a0) * r1, Math.sin(a0) * r1], [Math.cos(a) * (r0 + r1) / 2 + rng.range(-12, 12), Math.sin(a) * (r0 + r1) / 2 + rng.range(-12, 12)], [Math.cos(a1) * r0, Math.sin(a1) * r0]]; g.fillStyle = ink; pen(g, P, 5, 1); } } };
  g.fillStyle = 'rgba(6,9,14,.62)'; g.beginPath(); for (let i = 0; i <= 60; i++) { const a = i / 60 * TAU, r = 486 + rng.range(-22, 14); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill();
  const st = [[112, 116, 112], [96, 102, 104], [124, 118, 104]], br = [[196, 132, 44], [172, 108, 36]]; ring(398, 474, 30, st, .3, .2); ring(330, 398, 24, st, 0, .05); ring(300, 330, 48, br); ring(214, 300, 18, st, .5); ring(120, 214, 12, [[74, 86, 92], [84, 92, 94]], 0); ring(92, 120, 24, br); ring(0, 92, 6, [[70, 80, 88]]);
  g.fillStyle = `rgb(${br[0]})`; g.strokeStyle = ink; g.lineWidth = 7; for (let i = 0; i < 24; i++) { g.save(); g.rotate(i / 24 * TAU); g.beginPath(); g.rect(-15, -352, 30, 30); g.fill(); g.stroke(); g.restore(); } for (let i = 0; i < 6; i++) { g.save(); g.rotate(i / 6 * TAU); g.beginPath(); g.moveTo(-8, -124); g.lineTo(0, -206); g.lineTo(8, -124); g.closePath(); g.fill(); g.stroke(); g.restore(); }
  g.restore(); g.save(); g.translate(S + C, C); rootPlate(g, S); g.restore();
  const t = new THREE.CanvasTexture(g.canvas); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
/* 4x4 cells of 128: 0-3 smoke puffs, 4 glow, 5 flash star, 6 shock ring, 7 spark, 8-9 flames, 10 blade arc, 11-12 fireballs, 13 dust curl
   R shade (0 ink, 1 paint), G order of vanishing, B heat, A cover */
function effectPlate() {
  const S = 512, sh = canvas2(S, S, '#000'), er = canvas2(S, S, '#000'), hot = canvas2(S, S, '#000'), al = canvas2(S, S, '#000'), rng = new RNG('fx3');
  const cell = (i, f) => { const x = (i % 4) * 128 + 64, y = (i >> 2) * 128 + 64; for (const g of [sh, er, hot, al]) { g.save(); g.beginPath(); g.rect(x - 64, y - 64, 128, 128); g.clip(); g.translate(x, y); } f(); for (const g of [sh, er, hot, al]) g.restore(); };
  const C = (g, c, x, y, r) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
  const erode = () => { C(er, '#fff', 0, 0, 90); for (let i = 0; i < 70; i++) { const v = rng.range(0, 255) | 0; er.globalAlpha = .55; C(er, `rgb(${v},${v},${v})`, rng.range(-60, 60), rng.range(-60, 60), rng.range(5, 17)); } er.globalAlpha = 1; };
  for (let v = 0; v < 4; v++) cell(v, () => { const n = 7 + v, L = Array.from({ length: n }, (_, i) => { const a = i / n * TAU + rng.range(-.25, .25), d = i ? rng.range(18, 32) : 0; return [Math.cos(a) * d, Math.sin(a) * d * .86, i ? rng.range(15, 25) : 28]; }); erode(); for (const [x, y, r] of L) C(al, '#fff', x, y, r + 4.5); for (const [x, y, r] of L) C(sh, '#6a6a6a', x, y, r); for (const [x, y, r] of L) { C(sh, '#b4b4b4', x - r * .14, y - r * .18, r * .84); } for (const [x, y, r] of L) C(sh, '#fff', x - r * .3, y - r * .38, r * .52); sh.strokeStyle = '#111'; sh.lineWidth = 2.6; for (const [x, y, r] of L.slice(1, 5)) { const a = rng.range(.2, 1.3); sh.beginPath(); sh.arc(x, y, r * .8, a, a + 1.5); sh.stroke(); } });
  cell(4, () => { C(sh, '#fff', 0, 0, 90); C(er, '#fff', 0, 0, 90); const q = al.createRadialGradient(0, 0, 0, 0, 0, 62); q.addColorStop(0, '#fff'); q.addColorStop(.3, '#9a9a9a'); q.addColorStop(.65, '#262626'); q.addColorStop(1, '#000'); al.fillStyle = q; al.fillRect(-64, -64, 128, 128); });
  const star = (g, c, n, r0, r1, j = 0) => { const s = new RNG('st' + n); g.fillStyle = c; g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = i / n / 2 * TAU + j, r = i % 2 ? r0 : r1 * s.range(.6, 1); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill(); };
  cell(5, () => { C(er, '#fff', 0, 0, 90); star(al, '#fff', 9, 19, 62); star(sh, '#fff', 9, 16, 57); star(hot, '#fff', 9, 9, 40); });
  cell(6, () => { erode(); al.strokeStyle = '#fff'; al.lineWidth = 11; al.beginPath(); al.arc(0, 0, 52, 0, TAU); al.stroke(); sh.strokeStyle = '#fff'; sh.lineWidth = 5; sh.beginPath(); sh.arc(0, 0, 52, 0, TAU); sh.stroke(); });
  cell(7, () => { C(er, '#fff', 0, 0, 90); al.fillStyle = sh.fillStyle = '#fff'; hot.fillStyle = '#fff'; pen(al, [[-58, 0], [0, 0], [56, 0]], 2, 26); C(al, '#fff', 46, 0, 13); C(sh, '#fff', 0, 0, 90); pen(hot, [[-20, 0], [50, 0]], 2, 15); });
  const flame = (g, c, k, v) => { g.fillStyle = c; const s = v ? 1 : -1; g.beginPath(); g.moveTo(0, 54 * k); g.bezierCurveTo(-44 * k, 50 * k, -40 * k, 4 * k, -14 * k * s, -14 * k); g.bezierCurveTo(-10 * s * k, -32 * k, 4 * s * k, -40 * k, 6 * s * k, -58 * k); g.bezierCurveTo(26 * s * k, -34 * k, 16 * s * k, -20 * k, 26 * k, -8 * k); g.bezierCurveTo(46 * k, 10 * k, 38 * k, 52 * k, 0, 54 * k); g.fill(); };
  for (let v = 0; v < 2; v++) cell(8 + v, () => { erode(); flame(al, '#fff', 1, v); flame(sh, '#fff', .9, v); for (const g of [hot]) { g.save(); g.translate(0, 9); flame(g, '#777', .68, v); g.translate(0, 9); flame(g, '#fff', .42, v); g.restore(); } });
  cell(10, () => { C(er, '#fff', 0, 0, 90); const arc = (g, c, o, w) => { g.fillStyle = c; g.beginPath(); g.arc(0, 0, 56 - o, -1.35, 1.35); g.arc(-w, 0, 56 - o - w * .4, 1.2, -1.2, true); g.closePath(); g.fill(); }; arc(al, '#fff', 0, 30); arc(sh, '#fff', 3, 23); arc(hot, '#fff', 6, 13); });
  for (let v = 0; v < 2; v++) cell(11 + v, () => { erode(); const L = Array.from({ length: 10 }, (_, i) => { const a = i / 9 * TAU + v, d = i ? rng.range(22, 34) : 0; return [Math.cos(a) * d, Math.sin(a) * d, i ? rng.range(14, 24) : 32]; }); for (const [x, y, r] of L) C(al, '#fff', x, y, r + 4); for (const [x, y, r] of L) C(sh, '#7c7c7c', x, y, r); for (const [x, y, r] of L) C(sh, '#fff', x * .9, y * .9 - 2, r * .8); for (const [x, y, r] of L) C(hot, '#7a7a7a', x * .74, y * .74, r * .68); for (const [x, y, r] of L) C(hot, '#fff', x * .5, y * .5, r * .5); });
  cell(13, () => { erode(); const L = [[-34, 12, 12], [-16, 4, 17], [6, 0, 20], [28, 8, 15]]; for (const [x, y, r] of L) C(al, '#fff', x, y, r + 4); for (const [x, y, r] of L) C(sh, '#8c8c8c', x, y, r); for (const [x, y, r] of L) C(sh, '#fff', x - 3, y - 5, r * .66); });
  return mix4(S, S, [sh, er, hot, al]);
}
/* 0 scorch, 1 gear ring, 2 tile, 3 blot, 4 arrows, 5 tread, 6 range ring, 7 crosshair, 8 cracked ground, 9 paw */
function flatPlate() {
  const g = canvas2(1280, 128), rng = new RNG(9), cell = (i, f) => { g.save(); g.beginPath(); g.rect(i * 128, 0, 128, 128); g.clip(); g.translate(i * 128 + 64, 64); g.fillStyle = g.strokeStyle = '#fff'; f(); g.restore(); };
  cell(0, () => { g.beginPath(); for (let i = 0; i < 44; i++) { const a = i / 44 * TAU, r = i % 2 ? rng.range(22, 34) : rng.range(34, 60); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); for (let i = 0; i < 16; i++) { const a = rng.range(0, TAU), d = rng.range(38, 58); g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, rng.range(1, 4), 0, TAU); g.fill(); } });
  cell(1, () => { g.lineWidth = 6; g.beginPath(); g.arc(0, 0, 46, 0, TAU); g.stroke(); for (let i = 0; i < 12; i++) { g.rotate(TAU / 12); g.beginPath(); g.moveTo(-7, -47); g.lineTo(-4, -61); g.lineTo(4, -61); g.lineTo(7, -47); g.fill(); } });
  cell(2, () => { g.globalAlpha = .34; g.fillRect(-58, -58, 116, 116); g.globalAlpha = 1; g.lineWidth = 7; for (let i = 0; i < 4; i++) { g.rotate(PI / 2); g.beginPath(); g.moveTo(-56, -22); g.lineTo(-56, -56); g.lineTo(-22, -56); g.stroke(); } });
  cell(3, () => { g.beginPath(); for (let i = 0; i < 26; i++) { const a = i / 26 * TAU, r = rng.range(44, 58); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); });
  cell(4, () => { for (let i = 0; i < 4; i++) { g.rotate(PI / 2); g.beginPath(); g.moveTo(0, -14); g.lineTo(18, -50); g.lineTo(0, -40); g.lineTo(-18, -50); g.fill(); } });
  cell(5, () => { for (let i = -3; i <= 3; i++) { g.fillRect(-46, i * 18 - 5, 26, 9); g.fillRect(20, i * 18 - 5, 26, 9); } });
  cell(6, () => { g.lineWidth = 3; g.setLineDash([12, 6]); g.beginPath(); g.arc(0, 0, 58, 0, TAU); g.stroke(); }); cell(7, () => { g.lineWidth = 8; g.beginPath(); g.arc(0, 0, 33, 0, TAU); g.stroke(); for (let i = 0; i < 4; i++) { g.rotate(PI / 2); pen(g, [[0, -20], [0, -60]], 12, 3); } });
  cell(8, () => { for (let i = 0; i < 9; i++) { let a = i / 9 * TAU, x = 0, y = 0; const P = [[0, 0]]; for (let k = 0; k < 5; k++) { a += rng.range(-.5, .5); x += Math.cos(a) * 12; y += Math.sin(a) * 12; P.push([x, y]); if (k === 2) pen(g, [[x, y], [x + Math.cos(a + .9) * 11, y + Math.sin(a + .9) * 11], [x + Math.cos(a + .6) * 22, y + Math.sin(a + .6) * 22]], 4, 1); } pen(g, P, 9, 1); } });
  cell(9, () => { g.beginPath(); g.ellipse(0, 14, 24, 20, 0, 0, TAU); g.fill(); for (let i = -1; i < 2; i++) { g.beginPath(); g.ellipse(i * 21, -18 - (i ? 0 : 8), 9, 17, i * .35, 0, TAU); g.fill(); } });
  const t = new THREE.CanvasTexture(g.canvas); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}

/* ---------- shaders ---------- */
const U = { uCam: { value: new THREE.Vector4() }, uFowT: { value: null }, uNoise: { value: null }, uMask: { value: null }, uPlate: { value: null }, uPlate2: { value: null }, uN: { value: 100 }, uE: { value: new THREE.Vector2(14, 128) }, uTime: { value: 0 }, uFowOn: { value: 1 } };
for (const k of ['g0', 'g1', 'g2', 'dirt', 'floor', 'stone', 'w0', 'w1', 'w2', 'coolL', 'warmL']) U['c_' + k] = { value: new THREE.Vector3() }; U.uHot = { value: 0 }; U.uOil = { value: 0 };
const PROJ = `const float S = ${VIEW.S.toFixed(5)}, C = ${VIEW.C.toFixed(5)}; uniform vec4 uCam; vec4 toClip(vec2 p){ return vec4((p.x - uCam.x) / uCam.z, -(p.y - uCam.y) / uCam.w, 0., 1.); }`;
const FULL_V = `precision highp float; in vec3 position; out vec2 vW; ${PROJ} void main(){ vW = vec2(uCam.x + position.x * uCam.z, (uCam.y - position.y * uCam.w) / S); gl_Position = vec4(position.xy, 0., 1.); }`;
const GROUND_F = `precision highp float; in vec2 vW; out vec4 frag; uniform sampler2D uNoise, uMask, uPlate, uPlate2; uniform vec2 uE; uniform float uTime, uHot, uOil; uniform vec3 c_g0, c_g1, c_g2, c_dirt, c_floor, c_stone, c_w0, c_w1, c_w2, c_coolL, c_warmL;
  const vec3 INK = vec3(.024, .032, .05);
  vec4 mask(vec2 w){ return texture(uMask, (w + uE.x) / uE.y); }
  float wet(vec2 w){ return mask(w).r + (texture(uNoise, w * .055).g - .5) * .34; }
  float cut(float e, float v, float k){ float a = fwidth(v) * k + .003; return smoothstep(e - a, e + a, v); }
  void main(){ vec2 w = vW; vec4 n1 = texture(uNoise, w * .021), n2 = texture(uNoise, w * .083 + .3), p1 = texture(uPlate, w * .1), p2 = texture(uPlate2, vec2(w.y, -w.x) * .083 + .37);
    float which = smoothstep(.46, .54, n2.a + (p1.b - .5) * .2); vec4 p = mix(p1, p2, which); float br = p.b - .5, ink = p.r; vec4 m = mask(w); float we = wet(w);
    float t = n1.r * .62 + n2.g * .38 + br * .2; vec3 c = mix(c_g0, c_g1, cut(.43, t, 1.)); c = mix(c, c_g2, cut(.57, t, 1.));
    float d = n1.a * .6 + n2.r * .4 + br * .16; c = mix(c, c_dirt * (.82 + .5 * step(.5, p.b)), cut(.585, d, 1.)); c = mix(c, INK, .55 * smoothstep(.018, .004, abs(d - .585)));
    if (uOil > .5 && d > .585) { float f = texture(uNoise, w * .06 + vec2(uTime * .003, 0.)).r * 9. + d * 12., b = smoothstep(.5, .86, sin(f)) * smoothstep(.6, .64, d); c = mix(c, .5 + .5 * cos(f * .7 + vec3(0., 2.1, 4.2)), b * .16); c += vec3(.5, .48, .4) * step(.93, sin(f + .9)) * smoothstep(.62, .66, d) * .32; }
    float wd = m.b + br * .3; c = mix(c, c_floor, cut(.42, wd, 1.) * .85); float rk = m.g + br * .24; c = mix(c, c_stone * (.5 + .5 * step(.02, br)), cut(.42, rk, 1.)); c = mix(c, c_stone * .3, cut(.8, rk, 1.));
    float so = m.a + br * .4 + (n2.b - .5) * .1; c = mix(c, vec3(.052, .058, .078), cut(.4, so, 1.) * .9);
    c *= .9 + .24 * step(.12, br) - .14 * step(br, -.16);
    c += (c * .7 + .03) * p.g * .6; c = mix(c, INK, ink * .8);
    float em = p.a * max(uHot * smoothstep(.5, .72, n1.g + .1), cut(.4, so, 1.) * .8); c = mix(c, vec3(1., .42, .08) * (.75 + .25 * sin(uTime * 1.7 + w.x)), em * .9);
    float pool = smoothstep(.36, .64, n1.g * .7 + n1.b * .0 + n2.a * .3); c *= mix(c_coolL, c_warmL, pool);
    if (we > .34) {
      float a = fwidth(we) + .002; vec3 lip = c * 1.55 + .03; c = mix(c, lip, smoothstep(.40 - a, .40 + a, we) * .8); c = mix(c, INK, smoothstep(.462 - a, .462 + a, we));
      if (we > .5) {
        float D = 9.; for (int i = 1; i <= 8; i++) { float q = float(i) * .085; if (wet(w - vec2(0., q)) < .5) { D = q / .68; break; } }
        vec2 f1 = vec2(uTime * .009, uTime * .005), f2 = vec2(-uTime * .006, uTime * .010); float a1 = texture(uNoise, w * vec2(.05, .07) + f1).g, a2 = texture(uNoise, w * vec2(.12, .17) + f2).a, v = a1 * .62 + a2 * .38;
        vec3 q = mix(c_w0, c_w1, cut(.5, v, 1.)); float ln = abs(fract(v * 5. + uTime * .06) - .5) * 2., br2 = smoothstep(.5, .6, texture(uNoise, w * .13 - f1 * 2.).g); q = mix(q, c_w2, (1. - smoothstep(.07, .07 + fwidth(v) * 14., ln)) * br2 * .9); q = mix(q, mix(c_w1, c_w2, .45), cut(.66, v, 1.));
        float sh = 1. - smoothstep(.5, .66, we); q = mix(q, c_w2, sh * step(.45, fract(we * 13. - uTime * .22)) * .55);
        if (D < 1.05) { float s = texture(uPlate, vec2(w.x * .12, w.y * .02 + D * .05)).b, k = texture(uPlate2, vec2(w.x * .16, .3 + D * .03)).r; vec3 wall = mix(c_stone * .95, c_stone * .28, step(.36 + (s - .5) * .5, D)); wall = mix(wall, INK, max(k, step(.93, D))); wall = mix(wall, c_w1 * 1.2, smoothstep(.45, .92, D) * (.28 + .5 * uHot) * step(D, .93)); wall += vec3(.16) * step(D, .11); q = wall; }
        c = mix(INK, q, smoothstep(.5, .5 + a * 1.5, we));
      } }
    frag = vec4(c, 1.); }`;
const FOG_F = `precision highp float; in vec2 vW; out vec4 frag; uniform sampler2D uFowT, uNoise; uniform float uN, uFowOn, uTime;
  void main(){ if (uFowOn < .5) discard; vec2 w = vW; vec2 o = max(-w, w - uN); float out_ = smoothstep(1.2, 5., max(o.x, o.y)), f = texture(uFowT, w / uN).r * (1. - out_);
    vec2 t = vec2(uTime * .004, -uTime * .0026); float n = texture(uNoise, w * .03 + t).r * .5 + texture(uNoise, w * .075 - t * 1.7).a * .32 + texture(uNoise, w * .17 + t).g * .18, e = smoothstep(.06, .46, f) + (n - .5) * .85;
    float a = fwidth(e) + .004, un = 1. - smoothstep(.5 - a, .5 + a, e), edge = smoothstep(.36 - a, .36 + a, e), mid = smoothstep(.16 - a, .16 + a, e + (n - .5) * .6);
    vec3 deep = mix(vec3(.030, .036, .056), vec3(.046, .062, .088), step(.5, n)); float cl = abs(fract(n * 7.) - .5) * 2.; deep = mix(deep, vec3(.018, .022, .036), 1. - smoothstep(.1, .1 + fwidth(n) * 20., cl));
    vec3 c = mix(deep, vec3(.075, .112, .142), mid * .8); c = mix(c, vec3(.15, .24, .27), edge); c = mix(c, vec3(.012, .016, .026), smoothstep(.45 - a, .45 + a, e));
    float vis = smoothstep(.6, .9, f + (n - .5) * .3), hat = step(.62, abs(fract((w.x + w.y * .8) * 2.2) - .5) * 2.) * .16, dim = (1. - vis) * (.5 + hat); vec3 dc = vec3(.02, .036, .066);
    float al = max(un, dim); frag = vec4(mix(dc, c, un) * al, al); }`;
const SPRITE_V = `precision highp float; precision highp sampler2DArray; in vec3 position; in vec4 iPos, iBox, iUV, iCol, iFx; out vec3 vT; out vec4 vC; out vec3 vF; ${PROJ}
  void main(){ vec2 q = position.xy * .5 + .5, p = (iBox.xy + q * iBox.zw) * iPos.zw; float s = sin(iFx.w), c = cos(iFx.w); p = vec2(p.x * c - p.y * s, p.x * s + p.y * c); vT = vec3(mix(iUV.x, iUV.z, q.x), mix(iUV.w, iUV.y, q.y), iFx.x); vC = iCol; vF = vec3(iFx.y, iFx.z, 1. - q.y); gl_Position = toClip(iPos.xy + p); }`;
const SPRITE_F = `precision highp float; precision highp sampler2DArray; uniform sampler2DArray uSheet; uniform sampler2D uNoise; in vec3 vT; in vec4 vC; in vec3 vF; out vec4 frag;
  void main(){ vec4 t = texture(uSheet, vT); if (t.a < .004) discard; float k = max(0., min(t.r, t.b) - t.g); vec3 c = t.rgb - vec3(k, 0., k) + k * vC.rgb; float a = vC.a, l = dot(c, vec3(.3, .6, .1));
    if (vF.x > 1.5) { c = mix(c, vC.rgb * (t.a * .2 + l * 1.5), .72); a *= .82; } else if (vF.x > 0.) c = mix(c, vec3(1., .86, .62) * t.a, vF.x); else c = mix(c, vec3(.05, .045, .055) * t.a + c * .16, -vF.x);
    if (vF.y < .999) { float e = vF.y + (texture(uNoise, vT.xy * 9.).g - .5) * .06, d = vF.z - e; if (d > 0.) { float line = smoothstep(.16, .05, l / max(t.a, .01)) * t.a; c = vec3(.35, 1., .86) * line * .8; t.a = line * .55; } else c = mix(c, vec3(1., .66, .2) * t.a, smoothstep(-.035, 0., d)); }
    frag = vec4(c, t.a) * a; }`;
const quadGeo = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0; return g; };
const raw = (vs, fs, uniforms, add) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms: { ...U, ...uniforms }, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: add ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor });

/* one instanced draw per layer; attributes are interleaved by hand and grow when needed */
class Layer {
  constructor(names, mat, order, cap = 256) { this.names = names; this.mat = mat; this.cap = cap; this.n = 0; this.mesh = new THREE.Mesh(quadGeo(), mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.alloc(); }
  alloc() { const g = quadGeo(); this.a = this.names.map(k => { const b = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 4), 4); b.usage = THREE.DynamicDrawUsage; g.setAttribute(k, b); return b; }); this.mesh.geometry.dispose(); this.mesh.geometry = g; this.d = this.a.map(b => b.array); }
  room(n) { if (n <= this.cap) return; const old = this.d; while (this.cap < n) this.cap *= 2; this.alloc(); old.forEach((o, i) => this.d[i].set(o)); }
  flush(keep) { this.mesh.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) for (const b of this.a) { b.updateRange.count = this.n * 4; b.needsUpdate = true; } if (!keep) this.n = 0; }
}
/* sprites, sorted back to front before drawing */
class Sprites extends Layer {
  constructor(mat, order, sorted) { super(['iPos', 'iBox', 'iUV', 'iCol', 'iFx'], mat, order, 512); this.pool = []; this.m = 0; this.sorted = sorted; }
  add(c, key, x, y, z, col, a = 1, flash = 0, reveal = 1, rot = 0, sx = 1, sy = sx) { if (!c) { if (!this.warned) { this.warned = 1; console.error('missing sprite', new Error().stack); } return; } const p = this.pool[this.m] || (this.pool[this.m] = {}); this.m++; p.c = c; p.key = key; p.x = x; p.y = z * VIEW.S - y * VIEW.C; p.r = col[0]; p.g = col[1]; p.b = col[2]; p.a = a; p.f = flash; p.v = reveal; p.o = rot; p.sx = sx; p.sy = sy; }
  flush() {
    const L = this.pool, m = this.m; let ord = L; if (this.sorted) { ord = this.ord || []; ord.length = m; for (let i = 0; i < m; i++) ord[i] = L[i]; ord.sort((a, b) => a.key - b.key); this.ord = ord; } this.room(m); const [P, B, V, C, F] = this.d;
    for (let i = 0, j = 0; i < m; i++, j += 4) { const p = ord[i], c = p.c; P[j] = p.x; P[j + 1] = p.y; P[j + 2] = p.sx; P[j + 3] = p.sy; B[j] = c.ox; B[j + 1] = c.oy; B[j + 2] = c.w; B[j + 3] = c.h; V[j] = c.u0; V[j + 1] = c.v0; V[j + 2] = c.u1; V[j + 3] = c.v1; C[j] = p.r; C[j + 1] = p.g; C[j + 2] = p.b; C[j + 3] = p.a; F[j] = c.l; F[j + 1] = p.f; F[j + 2] = p.v; F[j + 3] = p.o; }
    this.n = m; this.m = 0; super.flush();
  }
}
/* flat drawings on the ground: scorch marks, rings, light pools */
class Flats extends Layer {
  constructor(cap, tex, order, o = {}) {
    super(['iPos', 'iCol', 'iMis'], raw(`precision highp float; in vec3 position; in vec4 iPos, iCol, iMis; out vec2 vUv; out vec4 vC; ${PROJ} void main(){ float s = sin(iMis.x), c = cos(iMis.x); vec2 p = position.xy * iMis.zw, w = iPos.xz + vec2(p.x*c + p.y*s, -p.x*s + p.y*c); vC = iCol; vUv = vec2((iMis.y + .5 + position.x * .49) * ${(1 / (o.cols || 8)).toFixed(4)}, .5 + position.y * .49); gl_Position = toClip(vec2(w.x, w.y * S - iPos.y * C)); }`,
      `precision highp float; uniform sampler2D tex; in vec2 vUv; in vec4 vC; out vec4 frag; void main(){ vec4 t = texture(tex, vUv); ${o.glow ? 'float a = t.a * t.r * vC.a; frag = vec4(vC.rgb * a, 0.);' : o.painted ? 'frag = vec4(t.rgb * vC.rgb, t.a) * vC.a;' : 'float a = t.a * vC.a; frag = vec4(vC.rgb * a, a);'} }`, { tex: { value: tex } }, o.glow), order, cap); this.head = 0; this.lim = cap;
  }
  put(i, tile, x, y, z, sx, sz, rot, r, g, b, a) { const [A, B, C] = this.d; i *= 4; A[i] = x; A[i + 1] = y; A[i + 2] = z; B[i] = r; B[i + 1] = g; B[i + 2] = b; B[i + 3] = a; C[i] = rot; C[i + 1] = tile; C[i + 2] = sx; C[i + 3] = sz; }
  add(...q) { this.room(this.n + 1); this.put(this.n++, ...q); }
  stamp(...q) { this.put(this.head, ...q); this.head = (this.head + 1) % this.lim; this.n = Math.min(this.lim, this.n + 1); this.dirty = true; }
}
/* smoke, fire, sparks. Painted puffs do not fade: they break up into wisps */
const FX_TILE = { puff: 0, glow: 4, star: 5, ring: 6, spark: 7, flame: 8, slash: 10, ball: 11, dust: 13 };
class Particles extends Layer {
  constructor(cap, tex, order) {
    super(['iPos', 'iCol', 'iMis', 'iBox'], raw(`precision highp float; in vec3 position; in vec4 iPos, iCol, iMis, iBox; out vec2 vUv; out vec4 vC; out vec3 vM; ${PROJ} void main(){ float s = sin(iMis.x), c = cos(iMis.x); vec2 q = position.xy * iBox.xy; q = vec2(q.x*c - q.y*s, (q.x*s + q.y*c) * iBox.z); float t = iMis.y; vUv = (vec2(mod(t, 4.), floor(t / 4.)) + .5 + position.xy * .485) * .25; vC = iCol; vM = vec3(iMis.zw, iBox.w); gl_Position = toClip(vec2(iPos.x, iPos.z * S - iPos.y * C) + q); }`,
      `precision highp float; uniform sampler2D tex; in vec2 vUv; in vec4 vC; in vec3 vM; out vec4 frag; void main(){ vec4 t = texture(tex, vUv); float a = smoothstep(.35, .65, t.a), add = vM.x; if (add > .5) { a = t.a * vC.a; frag = vec4(vC.rgb * a, 0.); return; }
        a *= smoothstep(vM.y - .03, vM.y + .05, t.g + .02) * vC.a; float s = t.r; vec3 c = vC.rgb * (s > .85 ? 1.28 : s > .55 ? .86 : .52); c = mix(vec3(.026, .032, .048), c, smoothstep(.12, .3, s)); if (vM.z > .01) { vec3 h = mix(vC.rgb, vec3(1., .74, .22), smoothstep(.2, .45, t.b)); h = mix(h, vec3(1., .97, .8), smoothstep(.6, .85, t.b)); c = mix(c, h * smoothstep(.12, .3, s), vM.z); } frag = vec4(c * a, a); }`, { tex: { value: tex } }), order, cap);
    this.lim = cap; this.k = 0; this.P = Array.from({ length: cap }, () => ({}));
  }
  /* tile name, place, speed, life, size from-to, colour, options */
  add(tile, x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, o = {}) {
    if (this.k >= this.lim) return null; const p = this.P[this.k++], T_ = FX_TILE[tile]; p.tile = tile === 'puff' ? Math.random() * 4 | 0 : tile === 'flame' || tile === 'ball' ? T_ + (Math.random() * 2 | 0) : T_; p.kind = tile;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.t = -(o.delay || 0); p.life = life; p.s0 = s0; p.s1 = s1; p.r = r; p.g = g; p.b = b; p.a = a; p.drag = o.drag ?? .8; p.grav = o.grav || 0; p.add = o.add || 0; p.heat = o.heat || 0; p.cool = o.cool || 0; p.flat = o.flat || 1; p.rot = o.rot ?? (tile === 'flame' ? (Math.random() - .5) * .5 : tile === 'puff' ? (Math.random() - .5) * .9 : Math.random() * TAU); p.vr = o.vr ?? (tile === 'puff' ? (Math.random() - .5) * .7 : 0); p.wind = tile === 'puff' ? .22 : 0; return p;
  }
  update(dt) {
    const P = this.P; this.room(this.k); const [A, B, C, D] = this.d; let n = 0;
    for (let i = 0; i < this.k;) {
      const p = P[i]; p.t += dt; if (p.t >= p.life) { const l = P[--this.k]; P[this.k] = p; P[i] = l; continue; } i++; if (p.t < 0) continue;
      const d = Math.exp(-p.drag * dt); p.vx = p.vx * d + p.wind * dt; p.vz *= d; p.vy = p.vy * d - p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt; if (p.grav && p.y < .05) { p.y = .05; p.vy *= -.3; p.vx *= .6; p.vz *= .6; }
      const q = p.t / p.life, j = n++ * 4, sz = lerp(p.s0, p.s1, Math.sqrt(q)), painted = !p.add && p.kind !== 'spark' && p.kind !== 'star' && p.kind !== 'slash'; let w = sz, h = sz, rot = p.rot;
      if (p.kind === 'spark') { const X = p.vx, Y = p.vz * VIEW.S - p.vy * VIEW.C, v = Math.hypot(X, Y); rot = Math.atan2(Y, X); w = sz * (1.2 + Math.min(3.5, v * .35)); h = sz * .55; }
      A[j] = p.x; A[j + 1] = p.y; A[j + 2] = p.z; const heat = p.heat * (p.cool ? Math.max(0, 1 - q / p.cool) : 1); B[j] = p.r; B[j + 1] = p.g; B[j + 2] = p.b; B[j + 3] = p.a * (painted ? 1 : p.add ? 1 - q * q : 1 - q * q * q); C[j] = rot; C[j + 1] = p.tile; C[j + 2] = p.add; C[j + 3] = painted ? Math.max(0, q * 1.35 - .32) : -1; D[j] = w; D[j + 1] = h; D[j + 2] = p.flat; D[j + 3] = heat;
    }
    this.n = n; this.flush();
  }
}
class Beams extends Layer {
  constructor(order) { super(['iA', 'iB', 'iCol'], raw(`precision highp float; in vec3 position; in vec4 iA, iB, iCol; out vec4 vC; out vec2 q; ${PROJ} void main(){ vec2 a = vec2(iA.x, iA.z * S - iA.y * C), b = vec2(iB.x, iB.z * S - iB.y * C), d = normalize(b - a + 1e-5); q = vec2(position.x * .5 + .5, position.y); vC = iCol; gl_Position = toClip(mix(a, b, q.x) + vec2(-d.y, d.x) * q.y * iA.w); }`, 'precision highp float; in vec4 vC; in vec2 q; out vec4 frag; void main(){ float w = abs(q.y) / max(q.x, .05); if (w > 1.) discard; vec3 c = w < .42 ? vec3(1., .97, .82) : vC.rgb; frag = vec4(c, 1.) * vC.a; }'), order, 256); this.L = []; }
  add(x0, y0, z0, x1, y1, z1, w, r, g, b, life) { if (this.L.length < 1500) this.L.push([x0, y0, z0, x1, y1, z1, w, r, g, b, life, life]); }
  update(dt) { this.L = this.L.filter(l => (l[10] -= dt) > 0); this.room(this.L.length); const [A, B, C] = this.d; let n = 0; for (const l of this.L) { const j = n++ * 4, k = l[10] / l[11], h = 1 - k * .75, s = Math.max(0, h - .45); A[j] = lerp(l[0], l[3], s); A[j + 1] = lerp(l[1], l[4], s); A[j + 2] = lerp(l[2], l[5], s); A[j + 3] = l[6]; B[j] = lerp(l[0], l[3], h); B[j + 1] = lerp(l[1], l[4], h); B[j + 2] = lerp(l[2], l[5], h); C[j] = l[7]; C[j + 1] = l[8]; C[j + 2] = l[9]; C[j + 3] = Math.min(1, k * 1.8); } this.n = n; this.flush(); }
}

const CLIME_ART = {
  moor:  { g0: '#1d2f2c', g1: '#2b433a', g2: '#3f5a45', dirt: '#5b4433', floor: '#16262a', stone: '#42535a', w0: '#0a3440', w1: '#0f525e', w2: '#52cdbb', cool: [.74, .92, 1.12], warm: [1.3, 1.08, .84], rock: ['#5f7a83', '#54707c', '#6d8284'], trees: ['#2b7f78', '#2f8a5c', '#6f8a3a', '#d0882c', '#b8472f'], kinds: [.5, .42], hot: 0 },
  ash:   { g0: '#2b2529', g1: '#3b3136', g2: '#50403f', dirt: '#6a3f2c', floor: '#241a20', stone: '#55444a', w0: '#8c1d0c', w1: '#e04a12', w2: '#ffd65c', cool: [.82, .84, 1.06], warm: [1.36, 1.02, .78], rock: ['#6e5c66', '#5f5461', '#7d6460'], trees: ['#c4532a', '#d9822e', '#7a4a4c', '#a33a30'], kinds: [.2, .28], hot: 1 },
  frost: { g0: '#8aa3b4', g1: '#aec3cf', g2: '#d3e1e8', dirt: '#eef5f8', floor: '#7d97a8', stone: '#6c8799', w0: '#0f3558', w1: '#1c6390', w2: '#a8f0ff', cool: [.82, .92, 1.04], warm: [1.02, 1.0, .98], rock: ['#7595a8', '#86a6b4', '#658599'], trees: ['#3f8a7e', '#4f9b8e', '#2f7078', '#5c9c86'], mix: [['snowfir', .88], ['snowsnag', .12]], crag: 'snowcrag', stoneK: 'snowstone', hot: 0 },
  blight: { g0: '#36343a', g1: '#47444a', g2: '#5f5a59', dirt: '#17141c', floor: '#252228', stone: '#4c474b', w0: '#10150c', w1: '#263014', w2: '#a2b33a', cool: [.86, .9, 1.02], warm: [1.24, 1.06, .88], rock: ['#6b6468', '#5c565c', '#7a706c'], trees: ['#5c5650'], mix: [['char', .62], ['stump', .2], ['snag', .1], ['log', .08]], litter: ['ruin', .017], hot: .35, oil: 1 },
};

/* ================= renderer ================= */
const WHITE = [1, 1, 1], BLACK = [0, 0, 0], LAMP = [1, .5, .16];
const R = {
  cam: { x: 50, z: 50, dist: 30, tx: 50, tz: 50, td: 30 }, shake: 0, human: 0, corpses: [], debris: [], blasts: [], falls: [], wilts: [], quality: 1, view: { x0: 0, x1: 0, z0: 0, z1: 0 }, scenery: [],

  init(canvas) {
    this.canvas = canvas; const r = this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); if (!r.capabilities.isWebGL2) throw new Error('WebGL 2 is not available');
    r.outputEncoding = THREE.LinearEncoding; r.toneMapping = THREE.NoToneMapping; r.sortObjects = true; this.scene = new THREE.Scene(); this.eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    U.uNoise.value = noiseTexture(); U.uPlate.value = groundPlate(1); U.uPlate2.value = groundPlate(2);
    const full = (fs, order) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); const m = new THREE.Mesh(g, raw(FULL_V, fs, {})); m.frustumCulled = false; m.renderOrder = order; this.scene.add(m); return m; };
    this.ground_ = full(GROUND_F, 0); this.fog = full(FOG_F, 20); Ink.init(r); return this;
  },
  async prepare(progress) {
    await Ink.bake(progress); const fp = flatPlate(), ep = effectPlate(), mat = raw(SPRITE_V, SPRITE_F, { uSheet: { value: Ink.sheet.texture } });
    this.court = new Flats(8, courtPlate(), 1, { cols: 2, painted: 1 }); this.decals = new Flats(500, fp, 2, { cols: 10 }); this.under = new Sprites(mat, 3); this.shade = new Sprites(mat, 4); this.pools = new Flats(200, ep, 5, { cols: 4, glow: 1 }); this.marks = new Flats(600, fp, 6, { cols: 10 }); this.sprites = new Sprites(mat, 7, true);
    this.fx = new Particles(6000, ep, 9); this.beams = new Beams(8); this.top = new Flats(64, fp, 21, { cols: 10 }); this.over = new Sprites(mat, 22);
    for (const l of [this.court, this.decals, this.under, this.shade, this.pools, this.marks, this.sprites, this.fx, this.beams, this.top, this.over]) this.scene.add(l.mesh);
  },
  portraits() { return Ink.portraits(TEAM_RGB[Math.max(0, this.human)]); },
  resize() {
    const c = this.canvas, w = Math.max(2, c.clientWidth), h = Math.max(2, c.clientHeight); if (w === this.w && h === this.h && this.pr === this.quality) return;
    this.w = w; this.h = h; this.pr = this.quality; this.gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2) * this.quality); this.gl.setSize(w, h, false);
  },

  /* ---------- battlefield ---------- */
  loadMap(map) {
    this.map = map; this.corpses.length = this.debris.length = this.blasts.length = this.falls.length = this.wilts.length = 0; this.fx.k = 0; this.beams.L.length = 0; this.decals.n = this.decals.head = 0; this.decals.dirty = true;
    const N = map.N, M = 14, E = N + 2 * M, pal = CLIME_ART[map.clime], rng = new RNG(map.seed + 'scene'); this.pal = pal; U.uN.value = N; U.uE.value.set(M, E); U.uHot.value = pal.hot; U.uOil.value = pal.oil || 0; this.flights = [];
    for (const k of ['g0', 'g1', 'g2', 'dirt', 'floor', 'stone', 'w0', 'w1', 'w2']) U['c_' + k].value.set(...HEX(pal[k])); U.c_coolL.value.set(...pal.cool); U.c_warmL.value.set(...pal.warm);
    const type = (x, y) => { const cx = clamp(x, 0, N - 1), cy = clamp(y, 0, N - 1), v = map.t[cy * N + cx]; return cx === x && cy === y ? v : v === T.WATER ? T.WATER : T.ROCK; };
    const F = { wet: new Float32Array(E * E), rock: new Float32Array(E * E), wood: new Float32Array(E * E), coal: new Float32Array(E * E) }, depth = new Float32Array(E * E);
    for (let y = 0; y < E; y++) for (let x = 0; x < E; x++) { const v = type(x - M, y - M), i = y * E + x; F.wet[i] = v === T.WATER || v === T.BRIDGE ? 1 : 0; F.rock[i] = v === T.ROCK ? 1 : 0; F.wood[i] = v === T.FOREST ? 1 : 0; depth[i] = v === T.ROCK ? 9 : 0; const a = x - M, b = y - M; if (a >= 0 && b >= 0 && a < N && b < N && map.coal0[b * N + a] > 0) F.coal[i] = 1; }
    for (let y = 1; y < E; y++) for (let x = 1; x < E - 1; x++) { const i = y * E + x; if (depth[i]) depth[i] = Math.min(depth[i], depth[i - 1] + 1, depth[i - E] + 1, depth[i - E - 1] + 1.4, depth[i - E + 1] + 1.4); }
    for (let y = E - 2; y >= 0; y--) for (let x = E - 2; x > 0; x--) { const i = y * E + x; if (depth[i]) depth[i] = Math.min(depth[i], depth[i + 1] + 1, depth[i + E] + 1, depth[i + E + 1] + 1.4, depth[i + E - 1] + 1.4); }
    const blur = s => { const o = new Float32Array(E * E); for (let y = 0; y < E; y++) for (let x = 0; x < E; x++) { let t = 0, n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const w = a || b ? 1 : 2.5; t += s[clamp(y + b, 0, E - 1) * E + clamp(x + a, 0, E - 1)] * w; n += w; } o[y * E + x] = t / n; } return o; };
    const chans = [F.wet, F.rock, F.wood, F.coal].map(blur), md = new Uint8Array(E * E * 4); for (let i = 0; i < E * E; i++) for (let c = 0; c < 4; c++) md[i * 4 + c] = chans[c][i] * 255;
    if (U.uMask.value) U.uMask.value.dispose(); const mt = U.uMask.value = new THREE.DataTexture(md, E, E, THREE.RGBAFormat); mt.magFilter = mt.minFilter = THREE.LinearFilter; mt.needsUpdate = true;

    // scenery, sorted by depth into the picture
    const S = this.scenery = [], put = (kind, i, x, z, s, tint, tile = -1) => { const v = SPR[kind][i % SPR[kind].length]; S.push({ kind, c: v.c, sh: v.sh, x, z, s, tint, tile, ph: rng.next() * 6, tree: tile >= 0 }); }, shadeOf = (h, k) => HEX(h).map(v => v * k), tones = pal.rock.map(h => [.78, .9, 1].map(k => shadeOf(h, k))).flat(), leafOf = (x, z) => { const k = clamp((map.noise.fbm(x * .055 + 40, z * .055 + 11, 2) - .3) / .4, 0, .999) * pal.trees.length + rng.range(-.45, .45); return shadeOf(pal.trees[clamp(Math.floor(k), 0, pal.trees.length - 1)], rng.range(.62, .92)); }, north = (x, y) => { let n = 0; while (n < 6 && type(x, y - n - 1) === T.ROCK) n++; return n; }, span = (x, z) => map.bridges.some(b => { const dx = x - b.x, dz = z - b.y; return Math.abs(dx * Math.sin(b.ang) + dz * Math.cos(b.ang)) < b.len / 2 + 1.3 && Math.abs(dx * Math.cos(b.ang) - dz * Math.sin(b.ang)) < b.wid / 2 + .8; }); this.treeAt = new Map();
    const CR = pal.crag || 'crag', ST = pal.stoneK || 'stone', LT = pal.litter || ['junk', .008], grow = r => { if (!pal.mix) return r < pal.kinds[0] ? 'conifer' : r < pal.kinds[0] + pal.kinds[1] ? 'oak' : 'snag'; for (const [k, p] of pal.mix) if ((r -= p) < 0) return k; return pal.mix[0][0]; };
    for (let y = M - 5; y < E - M + 6; y++) for (let x = M - 6; x < E - M + 6; x++) {
      const i = y * E + x, X = x - M, Z = y - M, v = type(X, Z), d = depth[i];
      if (v === T.ROCK) { if (d >= 1.9 && rng.chance(.4)) put(CR, rng.int(0, 5), X + rng.range(.25, .75), Z + rng.range(.4, .8), Math.min(clamp(.62 + d * .13, .7, 1.35) * rng.range(.85, 1.15), .55 + north(X, Z) * .42), rng.pick(tones)); else if (rng.chance(d < 1.9 ? .8 : .3)) put(d < 1.5 || rng.chance(.6) ? ST : CR, rng.int(0, 5), X + rng.range(.3, .7), Z + rng.range(.4, .7), d < 1.5 ? rng.range(1, 1.5) : rng.range(.55, .8), rng.pick(tones)); }
      else if (v === T.FOREST) { for (let k = rng.chance(.5) ? 2 : 1; k--;) { const kind = grow(rng.next()); put(kind, rng.int(0, 11), X + rng.range(.12, .88), Z + rng.range(.15, .9), rng.range(.85, 1.3), leafOf(X, Z), Z * N + X); } }
      else if (v === T.GROUND && X >= 0 && Z >= 0 && X < N && Z < N && !map.coal0[Z * N + X] && !span(X + .5, Z + .5) && !map.starts.some(s => hyp(s.x - X, s.y - Z) < 8)) { if (rng.chance(.028)) put(ST, rng.int(0, 3), X + .5, Z + .5, rng.range(.35, .7), rng.pick(tones)); else if (rng.chance(LT[1])) put(LT[0], rng.int(0, 11), X + .5, Z + .5, rng.range(.8, 1.15), WHITE); }
    }
    S.sort((a, b) => a.z - b.z); for (const s of S) if (s.tree) { if (!this.treeAt.has(s.tile)) this.treeAt.set(s.tile, []); this.treeAt.get(s.tile).push(s); }
    this.spans = Ink.bridges(map.bridges).map((c, i) => ({ c, x: map.bridges[i].x, z: map.bridges[i].y }));
    this.court.n = 0; map.starts.forEach((s, i) => this.court.add(W.teams[i] && W.teams[i].fac === 'rot' ? 1 : 0, s.x, 0, s.y, 6.4, 6.4, rng.range(0, 6), ...(map.clime === 'ash' ? [.92, .84, .86] : map.clime === 'frost' ? [1.05, 1.16, 1.24] : map.clime === 'blight' ? [.86, .82, .82] : [.9, .98, .95]), 1)); this.court.flush(true);
    this.fow = new Uint8Array(N * N); this.fowF = new Float32Array(N * N); if (U.uFowT.value) U.uFowT.value.dispose(); const ft = U.uFowT.value = new THREE.DataTexture(this.fow, N, N, THREE.RedFormat); ft.magFilter = ft.minFilter = THREE.LinearFilter; ft.unpackAlignment = 1; ft.needsUpdate = true;
  },
  dropTree(tile) { const L = this.treeAt.get(tile); if (!L) return; for (const s of L) { s.gone = true; if (this.sees(s.x, s.z)) this.falls.push({ s, t: 0, d: Math.random() < .5 ? -1 : 1 }); } this.treeAt.delete(tile); },
  groundY() { return 0; },

  /* ---------- camera: k is pixels per tile ---------- */
  aim(dt) {
    const c = this.cam, N = this.map ? this.map.N : 100; c.tx = clamp(c.tx, 3, N - 3); c.tz = clamp(c.tz, 4, N - 2); c.td = clamp(c.td, 15, 50); const k = 1 - Math.exp(-dt * 14); c.x = lerp(c.x, c.tx, k); c.z = lerp(c.z, c.tz, k); c.dist = lerp(c.dist, c.td, 1 - Math.exp(-dt * 9));
    this.shake = Math.max(0, this.shake - dt * 1.7); const s = this.shake * this.shake * .34, t = performance.now() * .05; this.k = this.h / (.5735 * c.dist); this.cx = c.x + Math.sin(t * 1.3) * s; this.cy = c.z * VIEW.S + Math.sin(t * 1.7) * s; U.uCam.value.set(this.cx, this.cy, this.w / 2 / this.k, this.h / 2 / this.k);
    this.corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(q => this.ground(q[0], q[1])); const a = this.corners[3], b = this.corners[1]; this.view = { x0: a.x - 2.5, x1: b.x + 2.5, z0: a.z - 2, z1: b.z + 4.5 };
  },
  ground(nx, ny) { return { x: this.cx + nx * this.w / 2 / this.k, z: (this.cy - ny * this.h / 2 / this.k) / VIEW.S }; },
  ray(nx, ny) { const g = this.ground(nx, ny), L = 60; return { o: { x: g.x, y: VIEW.S * L, z: g.z + VIEW.C * L }, d: { x: 1e-6, y: -VIEW.S, z: -VIEW.C } }; },
  screen(x, y, z) { return { x: (x - this.cx) * this.k + this.w / 2, y: (z * VIEW.S - y * VIEW.C - this.cy) * this.k + this.h / 2, ok: true }; },
  shows(x, z) { const v = this.view; return x > v.x0 && x < v.x1 && z > v.z0 && z < v.z1; },
  lit(x, z) { return W.reveal || this.human < 0 || W.teams[this.human].vis[cellOf(x, z)] === 1; },
  sees(x, z) { return this.shows(x, z) && this.lit(x, z); },

  /* ---------- one frame ---------- */
  frame(dt, alpha, ui) {
    this.resize(); this.aim(dt); const t = W.time + alpha * RULES.dt, now = this.now = (this.now || 0) + dt; this.t = t; U.uTime.value = now; U.uFowOn.value = W.reveal || this.human < 0 ? 0 : 1; this.syncFog(dt); while (W.terrainDirty.length) this.dropTree(W.terrainDirty.pop());
    this.setDressing(now, dt); for (const s of this.spans) if (this.shows(s.x, s.z) || hyp(s.x - this.cam.x, s.z - this.cam.z) < 30) this.under.add(s.c, 0, s.x, 0, s.z, WHITE);
    for (const b of W.blds) if (this.shows(b.x, b.z) && (b.team === this.human || W.reveal || b.known[Math.max(0, this.human)])) this.building(b, t, dt, alpha);
    if (this.human >= 0) for (const g of W.teams[this.human].ghosts) if (this.shows(g.x, g.z)) { g._th = 0; g.recoil = 0; this.paintBuilding(g, 0, TEAM_RGB[g.team], 0, 1); }
    for (const h of W.map.heads) if (this.shows(h.x, h.y)) { const s = SPR.pithead; this.shade.add(s.sh[0], 0, h.x + .5, 0, h.y + .5, BLACK, .5); this.sprites.add(s.base[0][Math.floor(Math.max(0, now) * 5) % s.loop], h.y + .7, h.x + .5, 0, h.y + .5, WHITE); this.lamp(h.x + .5, h.y + .8, 1.6, .5, h.x); }
    for (const u of W.units) this.unit(u, t, dt, alpha);
    this.air(dt, t);
    for (const s of W.shots) if (this.sees(s.x, s.z)) { const px = s.px ?? s.sx, py = s.py ?? s.sy, pz = s.pz ?? s.sz, dx = s.x - px, dz = s.z - pz, x = lerp(px, s.x, alpha), y = lerp(py, s.y, alpha), z = lerp(pz, s.z, alpha); if (s.kind === 'tar') { this.sprites.add(SPR.glob[0].c, z + .4, x, y, z, WHITE, 1, 0, 1, now * 7, s.w.dmg > 90 ? 1.35 : 1); this.shade.add(SPR.glob[0].sh, 0, x, 0, z, BLACK, .5); continue; } this.sprites.add(SPR.shell.base[dirOf(Math.atan2(dx, dz), 16)][0], z + .4, x, y, z, WHITE, 1, .1, 1, 0, s.kind === 'rocket' ? 1.1 : 1); this.decals; }
    this.dead(dt, t); if (ui) ui.marks(this.marks, now);
    if (this.decals.dirty) { this.decals.dirty = false; this.decals.flush(true); } this.under.flush(); this.shade.flush(); this.pools.flush(); this.marks.flush(); this.sprites.flush(); this.over.flush(); this.top.flush(); this.fx.update(dt); this.beams.update(dt); this.gl.render(this.scene, this.eye);
  },
  lamp(x, z, r, a, ph = 0) { this.pools.add(4, x, 0, z, r, r, 0, ...LAMP, a * (.82 + .18 * Math.sin(this.now * 7 + ph * 5) * Math.sin(this.now * 3.1 + ph))); },
  setDressing(now, dt) {
    const S = this.scenery, v = this.view, n = S.length; let lo = 0, hi = n; while (lo < hi) { const m = lo + hi >> 1; S[m].z < v.z0 ? lo = m + 1 : hi = m; }
    for (let i = lo; i < n && S[i].z < v.z1; i++) { const s = S[i]; if (s.gone || s.x < v.x0 || s.x > v.x1) continue; this.shade.add(s.sh, 0, s.x, 0, s.z, BLACK, .5, 0, 1, 0, s.s); this.sprites.add(s.c, s.z, s.x, 0, s.z, s.tint, s.thin > now ? .42 : 1, 0, 1, s.tree ? Math.sin(now * 1.1 + s.ph) * .018 : 0, s.s); }
    this.falls = this.falls.filter(f => (f.t += dt) < 1.5); for (const { s, t, d } of this.falls) this.sprites.add(s.c, s.z - .3, s.x, 0, s.z, s.tint, 1 - smooth(1.1, 1.5, t), 0, 1, d * 1.5 * smooth(0, .7, t) ** 2, s.s);
    const { coal, coal0 } = W.map, N = W.N; for (const i of W.coalList) { const x = i % N, z = i / N | 0, k = coal[i] / coal0[i]; if (k < .03 || x < v.x0 || x > v.x1 || z < v.z0 || z > v.z1) continue; const s = .55 + .62 * Math.sqrt(k), q = SPR.coal[i % 3], X = x + .5 + Math.sin(i * 2.4) * .14, Z = z + .5 + Math.cos(i * 1.7) * .14; this.shade.add(q.sh, 0, X, 0, Z, BLACK, .55, 0, 1, 0, s); this.sprites.add(q.c, Z - .25, X, 0, Z, WHITE, 1, 0, 1, 0, s); if (i % 5 === 0) this.lamp(X, Z, 1.5, .22, i); }
    const air = this.map.clime, somewhere = () => { const x = lerp(v.x0, v.x1, Math.random()), z = lerp(v.z0, v.z1, Math.random()); return this.lit(clamp(x, 0, N - 1), clamp(z, 0, N - 1)) ? [x, z] : null; };
    if (air === 'frost') for (let k = dt * (v.x1 - v.x0) * (v.z1 - v.z0) * .075; k > 0; k--) { const p = Math.random() < k && somewhere(); if (p) this.fx.add('glow', p[0], 4 + Math.random() * 3, p[1], .35 + Math.random() * .4, -1.05 - Math.random() * .5, .1, 3 + Math.random() * 1.6, .06 + Math.random() * .06, .05, .9, .93, .97, .95, { drag: 0 }); }
    if (air === 'blight') { let p = Math.random() < dt * 14 && somewhere(); if (p) this.fx.add('glow', p[0], 2 + Math.random() * 3, p[1], .5 + Math.random() * .5, -.35 - Math.random() * .3, .1, 4 + Math.random() * 2, .05, .035, .5, .47, .45, .9, { drag: 0 }); p = Math.random() < dt * 1.6 && somewhere(); if (p) this.fx.add('glow', p[0], .6, p[1], .5, .02, .05, 6, 2.2, 5.5, .62, .46, .28, .075, { add: 1, drag: 0, flat: .6 }); }
    if (Math.random() < dt * (air === 'frost' ? 1 : air === 'blight' ? 5 : 9)) { const x = lerp(v.x0, v.x1, Math.random()), z = lerp(v.z0, v.z1, Math.random()); if (this.lit(clamp(x, 0, N - 1), clamp(z, 0, N - 1))) this.fx.add('glow', x, .2, z, .3 + Math.random() * .5, .35 + Math.random() * .4, 0, 3 + Math.random() * 2, .1, .05, ...(this.map.clime === 'frost' ? [.7, .9, 1] : [1, .5, .15]), .95, { add: 1, drag: 0 }); }
  },
  /* a building is one looping sprite, plus a turning head on turrets */
  paintBuilding(b, t, col, flash, reveal, a = 1, layer = this.sprites) {
    const S = SPR[b.type], key = b.z + b.d * .28; let f = 0; if (S.grow && reveal < 1) { RotFX.grow(S, b, reveal, col, a, flash, layer, key); return; } if (S.loop) { const role = DEFS[b.type].role, sp = b.type === 'heart' ? 7 : role === 'refinery' && b.work > W.time - 1.5 ? 13 : role === 'crane' ? b.q && b.q.length ? 5 : 1.6 : role === 'hq' ? 6 : 7; f = Math.floor(t * sp + (b.id || 0)) % S.loop; if (S.doors) { const o = b.opened ? W.time - b.opened : 9, k = o < .2 ? 1 : o < 1.9 ? 2 : o < 2.4 ? 1 : 0; f = k * S.loop + Math.floor(t * 3) % S.loop; } }
    const jolt = b._shake ? Math.max(0, 1 - (this.now - b._shake) / .7) : 0, wob = Math.sin(this.now * 46) * jolt; // a grown building shudders awake
    if (layer === this.sprites) this.shade.add(S.sh[b.face || 0], 0, b.x, 0, b.z, BLACK, .55 * reveal); layer.add(S.base[b.face || 0][f], key, b.x, 0, b.z, col, a, flash + jolt * .3, reveal, wob * .03, 1 - wob * .03, 1 + wob * .045);
    if (S.top && reveal > .6) { const k = (b.recoil || 0) ** 2, g = DEFS[b.type].role === 'bombard' ? (k > .3 ? 1 : 0) : (b.spin || 0) * 1.6 % 1 > .5 ? 1 : 0; layer.add(S.top[dirOf(b._th, S.topDirs)][g], key + .02, b.x - Math.sin(b._th) * k * .08, S.pivot[1], b.z - Math.cos(b._th) * k * .08, col, a, flash, 1); }
  },
  building(b, t, dt, alpha) {
    b._th = lerpAng(b.pth, b.th, alpha); const m = MODELS[b.type], dmg = 1 - b.hp / b.maxHp; if (b.spinV) { b.spin += b.spinV * dt; b.spinV = Math.max(0, b.spinV - dt * 26); }
    this.paintBuilding(b, t, TEAM_RGB[b.team], b.hitT > W.time - .07 ? .3 : -Math.max(0, dmg - .4) * .5, b.prog); if (!(this.lit(b.x, b.z) || canSee(this.human, b))) return;
    if (isRot(b)) { if (b.prog < 1) RotFX.sprouting(b, dt, m); else RotFX.standing(b, dt, m, dmg); }
    else if (b.prog >= 1) {
      if (b.w > 2) { { const p = dockPoint(b, -.75); this.lamp(p.x, p.z, b.w * .85, .42, b.id); } if (b.def.role === 'refinery') this.lamp(b.x, b.z, 2.2, .3, b.id + 1); } else this.lamp(b.x, b.z + .4, 1.5, .25, b.id);
      this.chimneys(b, m, 0, dt, dmg > .75 ? 1.5 : 1); if (dmg > .45 && Math.random() < dt * 12 * dmg) this.burn(b.x + (Math.random() - .5) * b.w * .7, m.h * .35, b.z + (Math.random() - .5) * b.d * .5, .4 + dmg * .34); if (m.fires) for (const f of m.fires) if (Math.random() < dt * 9) this.fx.add('flame', b.x + f[0] * FACE_Z[b.face] + f[2] * FACE_X[b.face] + (Math.random() - .5) * .12, f[1] + .1, b.z - f[0] * FACE_X[b.face] + f[2] * FACE_Z[b.face], 0, .7, 0, .34, .24, .3, 1, .4, .08, 1, { heat: 1 });
    } else if (Math.random() < dt * 42) { const a = Math.random() * 4 | 0, k = Math.random() - .5, px = a < 2 ? k * b.w : (a - 2.5) * b.w, pz = a < 2 ? (a - .5) * b.d : k * b.d; this.dust(b.x + px, b.z + pz, .5); if (Math.random() < .5) this.sparks(b.x + px * .8, .3 + b.prog * m.h * .6, b.z + pz * .6, 2, 2); }
  },
  unit(u, t, dt, alpha) {
    const x = u._x = lerp(u.px, u.x, alpha), z = u._z = lerp(u.pz, u.z, alpha); u._y = 0; u.shown = this.shows(x, z) && (u.team === this.human || this.lit(u.x, u.z)); if (!u.shown) return;
    const h = u._h = lerpAng(u.ph, u.h, alpha); u._th = lerpAng(u.pth, u.th, alpha); if (u.spinV) { u.spin += u.spinV * dt; u.spinV = Math.max(0, u.spinV - dt * 26); }
    const m = MODELS[u.type], veh = u.def.veh, hurt = u.hp / u.maxHp; u._y = u.leap ? Math.sin(Math.min(1, u.leap.k + alpha * RULES.dt / u.leap.dur) * PI) * .85 : 0; this.paintUnit(u, x, z, h, t, u.hitT > W.time - .06 ? .55 : u.tarT > W.time ? -.42 : veh ? -Math.max(0, .5 - hurt) * .7 : 0); this.chimneys(u, m, 0, dt, u.sp > .3 ? 1.5 : .45);
    if (u.tarT > W.time || u.venom) RotFX.ailing(u, x, z, dt); if (isRot(u)) { RotFX.unit(u, x, z, dt); return; }
    if (veh && hurt < .4 && Math.random() < dt * 5) this.burn(x + (Math.random() - .5) * .4, .55, z, .26);
    if (veh && u.sp > .6) { u._trk = (u._trk || 0) + u.sp * dt; if (u._trk > (u.type === 'mech' ? .8 : .42)) { u._trk = 0; const w = u.r; if (u.type === 'mech') { const s = u._foot = -(u._foot || 1), fx = x + Math.cos(h) * s * .28, fz = z - Math.sin(h) * s * .28; this.decals.stamp(3, fx, 0, fz, .26, .3, h, .02, .03, .045, .5); Sound.at('stomp', x, z, .5); this.dust(fx, fz, .42); this.fx.add('ring', fx, .02, fz, 0, 0, 0, .3, .2, .62, .7, .62, .5, .8, { flat: .76 }); } else this.decals.stamp(5, x, 0, z, w * .72, .23, h, .02, .028, .04, .42); if (Math.random() < .35) this.dust(x - Math.sin(h) * w, z - Math.cos(h) * w, .3); } }
  },
  paintUnit(u, x, z, h, t, flash, a = 1) {
    if (a === 1 && W.map.t[cellOf(x, z)] === T.FOREST) for (let q = 0; q < 3; q++) for (let e = -1; e < 2; e++) { const L_ = this.treeAt.get(((z | 0) + q) * W.N + (x | 0) + e); if (L_) for (const s of L_) if (s.z > z - .1) s.thin = this.now + .15; }
    const S = SPR[u.type], col = TEAM_RGB[u.team], mv = u.sp > .3, r = u.recoil, k = S.scale, L = this.sprites, up = u._y || 0, mech = u.def.role === 'mech'; let f = 0, br = 1;
    if (isRot(u)) { f = RotFX.pick(u, mv, r); if (!mv) br = 1 + Math.sin(t * 2.2 + u.id) * .018; }
    else if (S.dead) {
      const walk = loopAt(u.walk, WALK.infantry, 8); br = mv ? 1 : 1 + Math.sin(t * 2.6 + u.id) * .014;
      if (u.type === 'swordsman') f = r > 0 ? (r > .82 ? 9 : r > .54 ? 10 : r > .26 ? 11 : 12) : u.charging > W.time - .2 ? (mv && walk % 4 > 1 ? 13 : walk) : mv ? walk : 8; else f = u.tgt && !mv ? (r > .66 ? 10 : r > .15 ? 11 : 9) : mv ? walk : 8;
    } else if (u.type === 'bike') f = Math.floor(u.walk * 5) % 2; else if (u.type === 'tank') f = Math.floor(u.walk * 6) % 2; else if (u.type === 'mech') f = mv ? loopAt(u.walk, WALK.mech, 8) : 8; else if (u.type === 'collector') f = u.cargo < 40 ? 0 : u.cargo < 300 ? 1 : 2;
    const d = dirOf(h, S.dirs), jig = u.type === 'collector' && u.hs === 'dig' ? Math.sin(t * 46) * .012 : 0; this.shade.add(S.sh[d], 0, x, 0, z, BLACK, .55 * a); L.add(S.base[d][Math.abs(f)], z, x + jig, up, z, col, a, flash, 1, 0, 1, br);
    if (S.top) { const p = S.pivot, th = u._th, w = u.walk * 2.5, y = p[1] * k + (mech && mv ? Math.abs(Math.sin(w)) * .06 - .03 : 0), q = r * r, b = u.type === 'tank' ? q * .1 : q * .03, g = u.type === 'giant' ? r > 0 ? 1 + u.shotN % 2 : 0 : mech && r > .4 ? (u.shotN % 2 ? 1 : 2) : 0; L.add(S.top[dirOf(th, S.topDirs)][g], z + .015, x + Math.sin(h) * p[2] * k - Math.sin(th) * b, y, z + Math.cos(h) * p[2] * k - Math.cos(th) * b, col, a, flash); }
  },
  /* stratagems: the marked spot, the airship passing over, and whoever is coming down */
  air(dt, t) {
    for (const c of W.calls) { if (c.team !== this.human && !this.sees(c.x, c.z)) continue; const s = c.def, k = clamp((c.t + 0) / s.time, 0, 1), col = TEAM_RGB[c.team], blink = .6 + .4 * Math.sin(t * (6 + k * 10)); this.marks.add(6, c.x, 0, c.z, s.r * 1.1, s.r * 1.1, t * .5, ...(s.crew ? col : [1, .32, .14]), .95 * blink); if (k < 1) this.marks.add(6, c.x, 0, c.z, s.r * (2.4 - 1.3 * k), s.r * (2.4 - 1.3 * k), -t, ...col, .7); this.marks.add(7, c.x, 0, c.z, .55, .55, t, ...col, .9); }
    for (const c of W.calls) if (c.team === this.human || this.sees(c.x, c.z)) { if (c.def.dig) RotFX.digging(c, dt); else if (c.def.dur) RotFX.smog(c, dt); }
    this.flights = this.flights.filter(f => (f.t = W.time - f.at + (t - W.time)) < f.s.time + 3.4 && f.t > -1);
    for (const f of this.flights) {
      const s = f.s, V = 6.4, H = 5.6, rel = s.crew ? s.time - 1.25 : s.time + .4, d = (f.t - rel) * V, sn = Math.sin(f.h), cs = Math.cos(f.h), x = f.x + sn * d, z = f.z + cs * d, S = SPR.airship, dir = dirOf(f.h, S.dirs), col = TEAM_RGB[f.team];
      if (this.shows(x, z - 4) || this.shows(x, z)) { this.shade.add(S.sh[dir], 0, x + 1.4, 0, z, BLACK, .34); this.sprites.add(S.base[dir][0], z + 60, x, H + Math.sin(t * 2.2) * .08, z, col); if (Math.random() < dt * 14) this.smoke(x - sn * 1.2, H - .5, z - cs * 1.2, .3, .9, .1); }
      if (s.crew && f.t > rel && f.t < s.time) s.crew.forEach((role, i) => { const a = f.h + PI / 4 + i * PI / 2, k = clamp((f.t - rel - i * .06) / (s.time - rel - i * .06), 0, 1), y = (H - .6) * (1 - k), X = f.x + Math.sin(a) * .6, Z = f.z + Math.cos(a) * .6, U_ = SPR[kindOf(f.team, role)], q = dirOf(f.h, U_.dirs), sw = Math.sin(t * 3 + i * 2) * .1; if (!this.sees(X, Z)) return; this.shade.add(U_.sh[q], 0, X, 0, Z, BLACK, .5 * k); this.sprites.add(U_.base[q][8], Z + 30, X, y, Z, col, 1, 0, 1, sw); this.sprites.add(SPR.chute[0].c, Z + 30.01, X + sw * .4, y + .62, Z, col, 1, 0, 1, sw, .5 + Math.min(.5, k * 3)); });
    }
  },
  dead(dt, t) {
    if (this.wilts.length) RotFX.wilting(dt);
    this.corpses = this.corpses.filter(c => (c.t += dt) < c.life);
    for (const c of this.corpses) if (this.sees(c.x, c.z)) { const a = 1 - smooth(c.life - 1.2, c.life, c.t), S = SPR[c.type], col = TEAM_RGB[c.team];
      if (c.veh) { c.ent._th = c.ent.th + c.roll; this.paintUnit(c.ent, c.x, c.z, c.h, 0, -1, a); if (Math.random() < dt * 8 * a) this.burn(c.x + (Math.random() - .5) * .5, .3, c.z, .4); }
      else { const d = dirOf(c.h, S.dirs), q = c.t / .16; if (q < 1 && !S.top) this.sprites.add(S.base[d][Math.min(8, S.base[d].length - 1)], c.z, c.x, 0, c.z, col, 1, .5 * (1 - q), 1, (Math.sin(c.h) > 0 ? -1 : 1) * q * .9); else this.under.add(S.dead[d], 0, c.x, 0, c.z, col, a, -.4); } }
    this.debris = this.debris.filter(d => (d.t += dt) < d.life); for (const d of this.debris) { d.vy -= 9 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; if (d.y < .06) { d.y = .06; d.vy *= -.35; d.vx *= .5; d.vz *= .5; d.w *= .5; } d.a += d.w * dt; if (d.fire && d.y > .1 && Math.random() < dt * 20) this.smoke(d.x, d.y, d.z, .16, .5); this.sprites.add(d.husk >= 0 ? SPR.husk[d.husk].c : SPR.chunk.base[dirOf(d.a, 8)][0], d.z, d.x, d.y, d.z, WHITE, 1 - smooth(d.life - .5, d.life, d.t), -.4, 1, d.a * .7, d.s); }
    this.blasts = this.blasts.filter(b => { b.t -= dt; if (b.t > 0) return true; b.f(); return false; });
  },
  ghost(type, x, z, ok, face) { const d = BUILDINGS[type]; this.paintBuilding({ type, face, x, z, d: d.h, _th: 0, id: 0 }, 0, ok ? [.3, 1, .72] : [1, .24, .18], 2, 1, .92, this.over); },
  syncFog(dt) {
    const N = W.N, n = N * N, F = this.fowF, out = this.fow; if (W.reveal || this.human < 0) return;
    const { vis, seen } = W.teams[this.human], k = Math.min(1, dt * 5); let ch = false; for (let i = 0; i < n; i++) { const g = vis[i] ? 255 : seen[i] ? 128 : 0, v = F[i]; if (v !== g) { const w = Math.abs(g - v) < 1 ? g : v + (g - v) * k; F[i] = w; out[i] = w; ch = true; } } if (ch) U.uFowT.value.needsUpdate = true;
  },

  /* ---------- effects ---------- */
  smoke(x, y, z, s, life = 1.3, vy = .7) { const v = .2 + Math.random() * .09; this.fx.add('puff', x, y, z, (Math.random() - .5) * .3, vy * (.7 + Math.random() * .6), (Math.random() - .5) * .3, life * (.8 + Math.random() * .5), s * .55, s * 1.5, v, v * 1.12, v * 1.36, 1, { drag: .7 }); },
  steam(x, y, z, s, life = .8) { this.fx.add('puff', x, y, z, (Math.random() - .5) * .5, .9 + Math.random() * .5, (Math.random() - .5) * .4, life * (.8 + Math.random() * .4), s * .5, s * 1.5, .78, .86, .88, .92, { drag: 1 }); },
  dust(x, z, s) { const c = this.map.clime === 'frost' ? [.66, .74, .8] : this.map.clime === 'ash' ? [.46, .36, .35] : this.map.clime === 'blight' ? [.42, .4, .39] : [.5, .43, .33]; this.fx.add('dust', x, .12, z, (Math.random() - .5) * .8, .25, (Math.random() - .5) * .3, .45 + Math.random() * .25, s * .5, s * 1.2, ...c, .9, { rot: (Math.random() - .5) * .3 }); },
  sparks(x, y, z, n, v, s = .09) { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, q = v * (.4 + Math.random()); this.fx.add('spark', x, y, z, Math.sin(a) * q, 1 + Math.random() * v * .7, Math.cos(a) * q, .22 + Math.random() * .25, s, s * .5, 1, .6, .16, 1, { heat: 1, drag: 1, grav: 7 }); } },
  burn(x, y, z, s) { this.fx.add('flame', x, y, z, (Math.random() - .5) * .2, .55, 0, .36 + Math.random() * .16, s * .75, s, 1, .36, .06, 1, { heat: 1 }); if (Math.random() < .6) this.smoke(x, y + s, z, s * 1.05, 1.4, .95); },
  chimneys(e, m, y, dt, rate) {
    if (!m.stacks) return; const h = e.unit ? e._h : FACE_H[e.face], sn = Math.sin(h), cs = Math.cos(h), k = SPR[e.type].scale, X = e.unit ? e._x : e.x, Z = e.unit ? e._z : e.z, big = !e.unit;
    for (const s of m.stacks) if (Math.random() < dt * s[3] * rate * (big ? 1.25 : 1.5)) { const w = Math.random() < (big ? .2 : .3), v = w ? (big ? .74 : .58) : .19 + Math.random() * .1; this.fx.add('puff', X + (s[0] * cs + s[2] * sn) * k, y + s[1] * k, Z + (-s[0] * sn + s[2] * cs) * k, .14 + Math.random() * .16, (big ? .85 : .62) + Math.random() * .25, 0, big ? 2.6 : 1, s[4] * .62, s[4] * (big ? 2.1 : 1.7), v, v * 1.1, v * (w ? 1.12 : 1.34), .95, { drag: .3 }); }
  },
  flashLight(x, y, z, power) { this.fx.add('glow', x, .1, z, 0, 0, 0, .16, 1 + power * .4, .8 + power * .25, 1, .52, .18, Math.min(.6, .18 + power * .08), { add: 1, flat: .76 }); },
  boom(x, y, z, s, quiet) {
    if (!this.sees(x, z)) return; const F = this.fx, r = () => Math.random() - .5;
    F.add('glow', x, y, z, 0, 0, 0, .3, s * 2.4, s * 1.7, 1, .5, .16, .85, { add: 1 }); F.add('star', x, y + .15, z, 0, 0, 0, .1, s * .9, s * 1.7, 1, .8, .3, 1, { heat: 1 });
    for (let i = 0; i < 2 + s * 3; i++) F.add('ball', x + r() * s * .75, y + .1 + Math.random() * s * .6, z + r() * s * .5, r() * 1.6 * s, .8 + Math.random() * s, r() * s, .36 + Math.random() * .3, s * .42, s * (.62 + Math.random() * .3), 1, .34, .05, 1, { heat: 1, drag: 2, delay: i * .025, vr: r() });
    for (let i = 0; i < 3 + s * 4; i++) { const v = .13 + Math.random() * .08; F.add('puff', x + r() * s, y + .3 + Math.random() * s * .6, z + r() * s * .7, r() * .9, .8 + s * .4 + Math.random() * .5, r() * .5, 1.1 + s * .6 + Math.random() * .5, s * .4, s * (.8 + Math.random() * .4), v, v * 1.1, v * 1.35, 1, { delay: .08 + Math.random() * .2 }); }
    if (s > .7) F.add('ring', x, .05, z, 0, 0, 0, .34, s * .5, s * 2.1, 1, .7, .36, .95, { flat: .76 }); this.sparks(x, y + .2, z, 4 + s * 8 | 0, 5 * s, .1); this.decals.stamp(0, x, 0, z, s * 1.05, s * 1.05, Math.random() * 6, .018, .022, .034, .82);
    const c = this.cam, d = hyp(c.x - x, c.z - z); this.shake = Math.min(1, this.shake + s * .28 * clamp(1 - d / 30, 0, 1)); if (!quiet) Sound.at(s > .9 ? 'boom' : 'hit', x, z, clamp(s * .6, .25, 1));
  },
  scrap(x, y, z, n, v) { for (let i = 0; i < n && this.debris.length < 160; i++) { const a = Math.random() * TAU, s = v * (.4 + Math.random()); this.debris.push({ x, y, z, vx: Math.sin(a) * s, vz: Math.cos(a) * s, vy: 2 + Math.random() * v * 1.3, a: 0, w: 4 + Math.random() * 9, s: .6 + Math.random() * 1.1, t: 0, life: 2.5 + Math.random() * 2, fire: Math.random() < .4 }); } },
  muzzle(u) {
    const m = MODELS[u.type].muz; if (!m || !m.length) return null; const q = m[u.shotN % m.length], h = u.th, sn = Math.sin(h), cs = Math.cos(h), k = SPR[u.type] ? SPR[u.type].scale : 1, x = u.unit ? (u._x ?? u.x) : u.x, z = u.unit ? (u._z ?? u.z) : u.z;
    return { x: x + (sn * q[0] + cs * q[2]) * k, y: q[1] * k, z: z + (cs * q[0] - sn * q[2]) * k };
  },
};

/* ================= simulation hooks ================= */
const GameFX = {
  muzzle: u => R.muzzle(u),
  shoot(u, wi, t) {
    if (!R.sees(u.x, u.z) && !R.sees(t.x, t.z)) return; const w = u.def.weapons[wi], m = R.muzzle(u), F = R.fx; if (!m) return; if (isRot(u)) { RotFX.shoot(u, w, t); return; } const s = Math.sin(u.th), c = Math.cos(u.th), rnd = () => Math.random() - .5, rot = Math.atan2(c * VIEW.S, s);
    const flash = (z, n) => { F.add('spark', m.x + s * z * .7, m.y, m.z + c * z * .7, s * n, 0, c * n, .08, z, z * .6, 1, .55, .1, 1, { heat: 1, drag: 0 }); F.add('star', m.x + s * z * .3, m.y, m.z + c * z * .3, 0, 0, 0, .07, z * .8, z * .5, 1, .7, .2, 1, { heat: 1 }); };
    if (w.kind === 'gat' || w.kind === 'bullet') {
      const ty = t.bld ? .8 + rnd() * .8 : .45 + rnd() * .3, tx = t.x + rnd() * t.r, tz = t.z + rnd() * t.r, fl = w.kind === 'bullet'; R.beams.add(m.x, m.y, m.z, tx, ty, tz, fl ? .06 : .045, 1, .6, .14, fl ? .14 : .1); flash(fl ? .3 : .22, 9); u.spinV = 24;
      if (fl) { for (let i = 0; i < 3; i++) F.add('puff', m.x + s * i * .1, m.y, m.z + c * i * .1, s * (1.5 - i * .3) + rnd() * .3, .35, c * (1.5 - i * .3) + rnd() * .3, .7 + Math.random() * .4, .1, .3, .72, .76, .76, .95, { drag: 2.4 }); Sound.at('rifle', u.x, u.z, .5); } else { if (Math.random() < .22) R.steam(m.x, m.y, m.z, .14, .5); Sound.at('gat', u.x, u.z, .34); }
      R.sparks(tx, ty, tz, fl ? 3 : 1, 2.4, .07); if (Math.random() < .4) R.dust(tx, tz, .22); if (Math.random() < .3) R.flashLight(m.x, m.y, m.z, 1);
    } else {
      const big = w.kind === 'shell' ? 1 : .62; flash(.62 * big, 12); R.flashLight(m.x, m.y, m.z, 3.4 * big); F.add('ball', m.x + s * .15, m.y, m.z + c * .15, s * 2, .2, c * 2, .16, .2 * big, .34 * big, 1, .4, .06, 1, { heat: 1 });
      for (let i = 0; i < 6; i++) F.add('puff', m.x + s * i * .09, m.y, m.z + c * i * .09, s * (3.2 - i * .4) * big + rnd() * .6, .35 + rnd() * .3, c * (3.2 - i * .4) * big + rnd() * .6, .8 + Math.random() * .5, .13 * big, .42 * big, .56, .56, .6, 1, { drag: 2.8 });
      if (w.kind === 'rocket') for (let i = 0; i < 3; i++) R.steam(u.x - s * .4, m.y, u.z - c * .4, .26); Sound.at(w.kind === 'rocket' ? 'rocket' : 'cannon', u.x, u.z, u.bld ? .95 : .8);
    }
  },
  swing(u, t, rush) { if (!R.sees(u.x, u.z)) return; if (isRot(u)) { RotFX.swing(u, t, rush); return; } const a = Math.atan2(t.z - u.z, t.x - u.x), x = lerp(u.x, t.x, .5), z = lerp(u.z, t.z, .5); R.fx.add('slash', x, .5, z, Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2, .16, .46, .72, 1, .5, .14, 1, { heat: 1, rot: a, flat: .8 }); R.sparks(lerp(u.x, t.x, .8), .55, lerp(u.z, t.z, .8), t.def.armor === 'flesh' ? 2 : 6, 3, .08); if (Math.random() < .5) R.steam(u.x, .9, u.z, .15, .4); Sound.at('sword', u.x, u.z, .42); },
  steam(u) { if (!R.sees(u.x, u.z)) return; for (let i = 0; i < 3; i++) { const a = Math.random() * TAU; R.fx.add('puff', u.x + Math.sin(a) * .4, .6, u.z + Math.cos(a) * .4, Math.sin(a) * 4.6, .2, Math.cos(a) * 4.6, .5, .16, .55, .85, .92, .94, .95, { drag: 2.2 }); } Sound.at('steam', u.x, u.z, .3); },
  flame(u, a) { RotFX.flame(u, a); }, leap(u) { RotFX.leap(u); }, rush(u) { RotFX.rush(u); },
  shotFlies(s) { if (!R.sees(s.x, s.z)) return; if (s.kind === 'tar') RotFX.tarFlies(s); else if (s.kind === 'rocket') { R.smoke(s.x, s.y, s.z, .2, .5, .1); R.fx.add('flame', s.x, s.y, s.z, 0, 0, 0, .1, .16, .1, 1, .4, .06, 1, { heat: 1 }); } else if (Math.random() < .5) R.steam(s.x, s.y, s.z, .1, .3); },
  impact(s) { if (s.kind === 'tar') RotFX.splat(s); else R.boom(s.tx, s.t && s.t.bld ? .9 : .15, s.tz, s.kind === 'rocket' ? .55 : s.w.dmg > 90 ? .74 : .62); },
  dig(u) { if (Math.random() < .3 && R.sees(u.x, u.z)) { const x = u.x + Math.sin(u.h) * 1.05, z = u.z + Math.cos(u.h) * 1.05; R.smoke(x, .15, z, .22, .6, .5); if (Math.random() < .5) R.sparks(x, .3, z, 3, 2.4, .07); if (Math.random() < .12) Sound.at('dig', x, z, .22); } },
  unload(u, r) { if (Math.random() < .3 && R.sees(u.x, u.z)) { const p = dockPoint(r, -1.35, (Math.random() - .5) * .8); R.smoke(p.x, 1.15, p.z, .24, .7); } if (u.team === R.human && Math.random() < .06) Sound.at('coin', u.x, u.z, .16); },
  fell(x, z) { if (R.sees(x, z)) { for (let i = 0; i < 3; i++) R.dust(x, z, .4); Sound.at('crack', x, z, .4); } },
  unitDies(u) {
    if (!R.sees(u.x, u.z)) return; if (isRot(u)) { RotFX.unitDies(u); return; }
    if (u.def.veh) { const s = u.type === 'mech' ? 1.5 : u.type === 'bike' ? .75 : 1; R.boom(u.x, .4, u.z, s); R.scrap(u.x, .6, u.z, 4 + s * 6, 3); u._th = u.th; u.sp = 0; u.recoil = 0; if (u.type === 'mech') R.blasts.push({ t: .35, f: () => R.boom(u.x + .5, 1.1, u.z, 1) }); R.corpses.push({ type: u.type, team: u.team, x: u.x, z: u.z, h: u.h, ent: u, t: 0, veh: true, life: 7, roll: (Math.random() - .5) * 1.4 }); }
    else { R.steam(u.x, .6, u.z, .4); if (u.type === 'trooper') { R.boom(u.x, .4, u.z, .45); R.scrap(u.x, .6, u.z, 3, 2); } else Sound.at('fall', u.x, u.z, .3); R.corpses.push({ type: u.type, team: u.team, x: u.x, z: u.z, h: u.h, t: 0, life: 7 }); }
  },
  buildingDies(b) {
    if (isRot(b)) { RotFX.wither(b); return; } if (!R.shows(b.x, b.z)) return; const n = 5 + b.w * 2, h = MODELS[b.type].h; R.boom(b.x, .8, b.z, 1.7); R.scrap(b.x, 1.2, b.z, 14, 4.6);
    for (let i = 0; i < n; i++) R.blasts.push({ t: i * .13 + Math.random() * .1, f: () => { const x = b.x + (Math.random() - .5) * b.w, z = b.z + (Math.random() - .5) * b.d; R.boom(x, Math.random() * h * .4, z, .85 + Math.random() * .6, i % 2); R.scrap(x, 1, z, 3, 3.4); for (let k = 0; k < 3; k++) R.smoke(x, .3, z, .95, 2.4, .6); } });
    for (let i = 0; i < 5; i++) R.decals.stamp(0, b.x + (Math.random() - .5) * b.w * .7, 0, b.z + (Math.random() - .5) * b.d * .7, b.w * .42, b.d * .42, Math.random() * 6, .018, .022, .034, .85);
  },
  placed(b) { if (isRot(b)) R.decals.stamp(8, b.x, 0, b.z, b.w * .72, b.d * .72, b.id, .02, .02, .025, .9); for (let i = 0; i < 14; i++) R.dust(b.x + (Math.random() - .5) * b.w, b.z + (Math.random() - .5) * b.d, .7); Sound.at(isRot(b) ? 'creak' : 'place', b.x, b.z, .8); },
  called(c) { if (c.def.dig || c.def.dur) { if (R.sees(c.x, c.z)) { R.decals.stamp(8, c.x, 0, c.z, 1.5, 1.4, c.h, .02, .02, .025, .9); Sound.at(c.def.dig ? 'growl' : 'hiss', c.x, c.z, .8); } return; } R.flights.push({ x: c.x, z: c.z, h: c.h, team: c.team, s: c.def, at: W.time, t: 0 }); const w = W; R.blasts.push({ t: Math.max(0, c.def.time - 1.7), f: () => { if (W === w) Sound.at('engine', c.x, c.z, .7); } }); if (!c.def.crew) R.blasts.push({ t: c.def.time - .75, f: () => { if (W === w) Sound.at('whistle', c.x, c.z, .7); } }); },
  landed(u) { if (!R.sees(u.x, u.z)) return; if (isRot(u)) { RotFX.dirt(u.x, u.z, 3, .4); return; } for (let i = 0; i < 4; i++) R.dust(u.x, u.z, .45); R.steam(u.x, .5, u.z, .35, .6); Sound.at('fall', u.x, u.z, .5); },
  bomb(x, z) { if (!R.sees(x, z)) return; R.beams.add(x - .25, 5, z - .1, x, .1, z, .07, 1, .7, .3, .12); R.boom(x, .2, z, 1.05); R.scrap(x, .5, z, 2, 3); },
  raised(b) { if (isRot(b)) { RotFX.raised(b); return; } if (R.sees(b.x, b.z)) for (let i = 0; i < 8; i++) R.steam(b.x + (Math.random() - .5) * b.w, .3, b.z + (Math.random() - .5) * b.d, .5, 1); if (b.team === R.human) Sound.at('clank', b.x, b.z, .7); },
  sold(b) { if (isRot(b)) { RotFX.wither(b, true); return; } for (let i = 0; i < 14; i++) R.dust(b.x + (Math.random() - .5) * b.w, b.z + (Math.random() - .5) * b.d, .8); R.scrap(b.x, .8, b.z, 8, 2.6); Sound.at('clank', b.x, b.z, .9); },
  underAttack() {}, ready() {}, structureReady() {}, eliminated() {}, over() {},
};
