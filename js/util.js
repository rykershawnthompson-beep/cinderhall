'use strict';
/* Small shared helpers: maths, seeded randomness, noise, binary heap. */

const PI = Math.PI, TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const hyp = (x, y) => Math.sqrt(x * x + y * y);
const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); // for names that arrive from another player

/* Sine, cosine and arctangent built only from + - * /, which every browser rounds identically.
   Math.sin and friends may differ in the last digit between browsers, and in an online match one
   such digit grows into two different battles. Everything that decides a match uses these. */
const Exact = (() => {
  const H = 1.57079632673412561417, L = 6.07710050650619224932e-11; // pi/2 in two parts
  const ks = x => { const z = x * x; return x + x * z * (-1.66666666666666324348e-1 + z * (8.33333333332248946124e-3 + z * (-1.98412698298579493134e-4 + z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10))))); };
  const kc = x => { const z = x * x; return 1 - z * .5 + z * z * (4.16666666666666019037e-2 + z * (-1.38888888888741095749e-3 + z * (2.48015872894767294178e-5 + z * (-2.75573143513906633035e-7 + z * (2.08757232129817482790e-9 - z * 1.13596475577881948265e-11))))); };
  const turn = (x, q) => { const k = Math.round(x / (PI / 2)), r = x - k * H - k * L; switch ((((k + q) % 4) + 4) % 4) { case 0: return ks(r); case 1: return kc(r); case 2: return -ks(r); default: return -kc(r); } };
  const A = [3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.11111104054623557880e-1, 9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2, 4.97687799461593236017e-2, -3.65315727442169155270e-2, 1.62858201153657823623e-2];
  const at = x => { // x >= 0
    let b = 0; if (x >= 2.4375) { b = PI / 2; x = -1 / x; } else if (x >= 1.1875) { b = 9.82793723247329054082e-1; x = (x - 1.5) / (1 + 1.5 * x); } else if (x >= .6875) { b = PI / 4; x = (x - 1) / (x + 1); } else if (x >= .4375) { b = 4.63647609000806093515e-1; x = (2 * x - 1) / (2 + x); }
    const z = x * x; let s = 0; for (let i = 10; i >= 0; i--) s = A[i] + z * s; return b + (x - x * z * s);
  };
  return {
    sin: x => turn(x, 0), cos: x => turn(x, 1),
    atan2(y, x) { if (x === 0 && y === 0) return 0; const a = Math.abs(y), b = Math.abs(x), t = b >= a ? at(a / b) : PI / 2 - at(b / a), q = x < 0 ? PI - t : t; return y < 0 ? -q : q; },
  };
})();

/* Headings: 0 faces +z, direction vector is (sin h, cos h). */
function angDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > PI) d -= TAU; else if (d < -PI) d += TAU;
  return d;
}
function turnTo(a, b, max) {
  const d = angDiff(a, b);
  return Math.abs(d) <= max ? b : a + Math.sign(d) * max;
}
const lerpAng = (a, b, t) => a + angDiff(a, b) * t;

function hashSeed(s) {
  let h = 2166136261;
  for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

class RNG {
  constructor(seed) { this.s = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed); }
  next() {
    let t = this.s = (this.s + 0x6D2B79F5) | 0;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p) { return this.next() < p; }
}

/* Value noise in [0,1], smooth and cheap; fbm and ridged variants. */
class Noise {
  constructor(rng) {
    this.p = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) this.p[i] = rng.next();
  }
  at(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const p = this.p, x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
    const a = p[y0 | x0], b = p[y0 | x1], c = p[y1 | x0], d = p[y1 | x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  fbm(x, y, oct = 4) {
    let s = 0, a = .5, n = 0;
    for (let i = 0; i < oct; i++) { s += a * this.at(x, y); n += a; a *= .5; x = x * 2.03 + 17.1; y = y * 2.03 + 9.7; }
    return s / n;
  }
  ridge(x, y, oct = 4) {
    let s = 0, a = .5, n = 0;
    for (let i = 0; i < oct; i++) {
      const v = 1 - Math.abs(this.at(x, y) * 2 - 1);
      s += a * v * v; n += a; a *= .5; x = x * 2.03 + 31.7; y = y * 2.03 + 4.3;
    }
    return s / n;
  }
}

/* Binary min-heap of integer nodes keyed by float priority (typed arrays). */
class Heap {
  constructor(cap) { this.n = 0; this.k = new Float32Array(cap); this.v = new Int32Array(cap); this.cap = cap; }
  clear() { this.n = 0; }
  push(key, val) {
    if (this.n >= this.cap) return;
    let i = this.n++;
    const k = this.k, v = this.v;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], n = --this.n;
    if (n > 0) {
      const key = k[n], val = v[n];
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= key) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = key; v[i] = val;
    }
    return top;
  }
}

const fmtTime = s => { s = Math.floor(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
