'use strict';
/* Procedural battlefields for 2, 3 or 4 players. A map is one sector rotated around the centre once
   per player, so every side gets the same ground, coal and distances; the seed decides the rest.
   Two- and four-player maps are tile-exact copies. Three-player maps are round and match to within
   a tile, because 120 degrees does not fit a square grid. */

const T = { GROUND: 0, FOREST: 1, ROCK: 2, WATER: 3, BRIDGE: 4 };
const SIZES = {
  small:  { name: 'Small',  n: { 2: 80,  3: 94,  4: 96 } },
  medium: { name: 'Medium', n: { 2: 100, 3: 114, 4: 116 } },
  large:  { name: 'Large',  n: { 2: 124, 3: 136, 4: 140 } },
};
const LANDS = {
  river: { name: 'River line', note: 'Rivers divide the field. Hold the bridges.' },
  pass:  { name: 'Mountain pass', note: 'High ridges, broken by narrow gaps.' },
  twin:  { name: 'Moated middle', note: 'Rivers guard a coal-rich centre.' },
  crags: { name: 'Broken crags', note: 'Scattered peaks and winding lanes.' },
  wood:  { name: 'Blackwood', note: 'Dense forest with clearings and trails.' },
};
const CLIMES = { moor: 'Green moor', ash: 'Burning ash', frost: 'Snow', blight: 'Dead forest' };

function generateMap(seedText, sizeKey = 'medium', landKey = 'random', players = 2, climeKey = 'random') {
  for (let attempt = 0; attempt < 40; attempt++) {
    const m = tryMap(seedText, sizeKey, landKey, players, attempt, climeKey);
    if (m) { m.attempt = attempt; return m; }
  }
  throw new Error('Could not generate a battlefield for seed ' + seedText);
}

function tryMap(seedText, sizeKey, landKey, K, attempt, climeKey) {
  const rng = new RNG(hashSeed([seedText, sizeKey, K, attempt].join('|')));
  const N = SIZES[sizeKey].n[K], C = N / 2;
  const land = landKey === 'random' ? new RNG(seedText + 'land').pick(Object.keys(LANDS)) : landKey;
  const clime = has(CLIMES, climeKey) ? climeKey : new RNG(seedText + 'blight').chance(.27) ? 'blight' : new RNG(seedText + 'clime').pick(['moor', 'ash', 'frost']); // looks only; the ground is the same in every scenery
  const noise = new Noise(rng);
  const t = new Uint8Array(N * N), coal = new Float32Array(N * N);
  const I = (x, y) => y * N + x, inb = (x, y) => x >= 0 && y >= 0 && x < N && y < N;

  // --- rotation about the centre; exact cosines for 2 and 4 players
  const COS = [], SIN = [];
  for (let j = 0; j < K; j++) { let c = Exact.cos(j * TAU / K), s = Exact.sin(j * TAU / K); if (K !== 3) { c = Math.round(c); s = Math.round(s); } COS.push(c); SIN.push(s); }
  const rot = (j, x, y) => { const a = x - C, b = y - C; return [C + a * COS[j] - b * SIN[j], C + a * SIN[j] + b * COS[j]]; };
  const unrot = (j, x, y) => { const a = x - C, b = y - C; return [C + a * COS[j] + b * SIN[j], C - a * SIN[j] + b * COS[j]]; };
  /* visit every tile of a disc in all sectors; f also gets the tile's place in the first sector */
  const disc = (cx, cy, r, f) => {
    for (let j = 0; j < K; j++) {
      const [px, py] = rot(j, cx, cy);
      for (let y = Math.floor(py - r); y <= py + r; y++) for (let x = Math.floor(px - r); x <= px + r; x++)
        if (inb(x, y) && hyp(x + .5 - px, y + .5 - py) <= r + 1e-6) { const [u, v] = unrot(j, x + .5, y + .5); f(I(x, y), u, v, j); }
    }
  };
  const count = (cx, cy, r, f) => { let n = 0; for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if (hyp(x + .5 - cx, y + .5 - cy) <= r && (!inb(x, y) || f(t[I(x, y)]))) n++; return n; };
  const clear = i => { if (t[i] === T.ROCK || t[i] === T.FOREST) t[i] = T.GROUND; };
  /* copy each orbit from its first tile, removing rounding differences between sectors */
  const exact = () => { if (K !== 3) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = I(x, y); for (let j = 1; j < K; j++) { const [a, b] = rot(j, x + .5, y + .5), q = I(Math.floor(a), Math.floor(b)); if (q > i) { t[q] = t[i]; coal[q] = coal[i]; } } } };

  // --- starting positions
  const th = rng.range(0, TAU), ax = Exact.cos(th), ay = Exact.sin(th), round = K === 3;
  const reach = round ? C - 14 : (C - 13.5) / Math.max(Math.abs(ax), Math.abs(ay));
  const s0 = [Math.round(C + ax * reach), Math.round(C + ay * reach)], starts = [];
  for (let j = 0; j < K; j++) { const [x, y] = rot(j, ...s0); starts.push({ x: Math.round(x), y: Math.round(y) }); }
  const toStart = (x, y) => { let d = 1e9; for (const s of starts) d = Math.min(d, hyp(x - s.x, y - s.y)); return d; };

  // --- cover: symmetric noise, thresholded by quantile so density follows cfg
  const sym = (f, x, y) => { let lo = 9, hi = -9, m = 0; for (let j = 0; j < K; j++) { const [a, b] = rot(j, x, y), v = f(a, b); m += v; lo = Math.min(lo, v); hi = Math.max(hi, v); } return m / K + (hi - lo) * .28; };
  const oct = rng.range(.055, .075), foct = rng.range(.07, .1);
  const cfg = { river: { rock: .2, wood: .24 }, pass: { rock: .1, wood: .22 }, twin: { rock: .13, wood: .2 }, crags: { rock: .34, wood: .17 }, wood: { rock: .12, wood: .44 } }[land];
  const R = new Float32Array(N * N), F = new Float32Array(N * N), rv = [], wv = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = I(x, y);
    R[i] = sym((a, b) => noise.ridge(a * oct + 40, b * oct + 7, 3), x + .5, y + .5); F[i] = sym((a, b) => noise.fbm(a * foct + 130, b * foct + 60, 3), x + .5, y + .5);
    if (!round || hyp(x + .5 - C, y + .5 - C) < C) { rv.push(R[i]); wv.push(F[i]); }
  }
  rv.sort((a, b) => b - a); wv.sort((a, b) => b - a);
  const rT = rv[Math.floor(rv.length * cfg.rock)], wT = wv[Math.floor(wv.length * cfg.wood)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = I(x, y), ds = toStart(x + .5, y + .5);
    if (R[i] - (1 - smooth(12, 19, ds)) * .6 > rT) t[i] = T.ROCK;
    else if (F[i] - (1 - smooth(10.5, 15, ds)) * .6 > wT) t[i] = T.FOREST;
    const edge = round ? C - hyp(x + .5 - C, y + .5 - C) : Math.min(x, y, N - 1 - x, N - 1 - y);
    if (edge < 1.2 + 2.2 * sym((a, b) => noise.at(a * .16 + 9, b * .16 + 90), x + .5, y + .5)) t[i] = T.ROCK;
  }

  // --- barriers: a meandering line from the centre to the rim, between each pair of neighbours
  const bridges = [], gaps = [], split = th + PI / K;
  const walk = (ox, oy, ang, wob, freq, off) => {
    const pts = []; let x = ox, y = oy, s = 0;
    while (x > -3 && y > -3 && x < N + 3 && y < N + 3 && pts.length < 600) {
      const a = ang + (noise.at(s * freq + off, 3.3) - .5) * 2 * wob * smooth(0, 14, s);
      pts.push({ x, y, a }); x += Exact.cos(a) * .5; y += Exact.sin(a) * .5; s += .5;
    }
    return pts;
  };
  const clearOfBases = (pts, d) => pts.every(p => toStart(p.x, p.y) > d);
  const inside = p => (round ? C - hyp(p.x - C, p.y - C) : Math.min(p.x, p.y, N - p.x, N - p.y)) > 7;
  const findWalk = (jit, wmin, wmax, freq, d) => {
    for (let k = 0; k < 24; k++) { const c = walk(C, C, split + rng.range(-jit, jit), rng.range(wmin, wmax), freq, rng.range(0, 200)); if (c.length > 40 && clearOfBases(c, d)) return c; }
    return null;
  };
  const river = (pts, w) => pts.forEach((p, k) => {
    const ww = w * (.8 + .5 * noise.at(k * .04 + 5, 77));
    disc(p.x, p.y, ww, i => { t[i] = T.WATER; });
    disc(p.x, p.y, ww + 1.6, (i, u, v) => { if (t[i] === T.ROCK && noise.at(u * .3, v * .3) > .35) t[i] = T.GROUND; });
  });
  const spans = [];                                        // bridges are laid after all the water is down
  const bridge = (p, w) => spans.push([p, w]);
  const layBridges = () => {
    for (const [p, w] of spans) {
      const nx = -Exact.sin(p.a), ny = Exact.cos(p.a), L = w * 2.6 + 3.4, wd = 4.4, lone = K === 2 && hyp(p.x - C, p.y - C) < 1;
      for (let j = 0; j < K; j++) {
        const [px, py] = rot(j, p.x, p.y), vx = nx * COS[j] - ny * SIN[j], vy = nx * SIN[j] + ny * COS[j];
        for (let s = -L / 2; s <= L / 2; s += .25) for (let q = -wd / 2 + .3; q <= wd / 2 - .3; q += .25) {
          const x = Math.floor(px + vx * s + vy * q), y = Math.floor(py + vy * s - vx * q);
          if (inb(x, y) && t[I(x, y)] === T.WATER) t[I(x, y)] = T.BRIDGE;
        }
        if (!lone || !j) bridges.push({ x: px, y: py, ang: Exact.atan2(vx, vy), len: L, wid: wd });
      }
      for (const e of [-1, 1]) disc(p.x + nx * e * (L / 2 + 1.5), p.y + ny * e * (L / 2 + 1.5), 3.4, clear);
    }
  };

  if (land === 'river' || land === 'wood' && new RNG(seedText + 'brook').chance(.5)) {
    const pts = findWalk(.9 / K, .4, 1, .045, 16.5); if (!pts) return null;
    const w = rng.range(1.6, 2.3), n = pts.filter(inside).length, mid = K === 2 && rng.chance(.55);
    river(pts, w);
    if (mid) bridge(pts[0], w);
    bridge(pts[Math.floor(n * rng.range(mid ? .5 : .28, mid ? .68 : .42))], w);
    if (!mid || N > 100) bridge(pts[Math.floor(n * rng.range(.8, .93))], w);
  }
  if (land === 'twin' && K === 2) {                         // two rivers with the prize between them
    let pts = null; const off = reach * rng.range(.24, .32);
    for (let k = 0; k < 30 && !pts; k++) {
      const a0 = split + rng.range(-.25, .25), o = rng.range(0, 200), wob = rng.range(.3, .7), ox = C + ax * off, oy = C + ay * off;
      const a = walk(ox, oy, a0, wob, .045, o), b = walk(ox, oy, a0 + PI, wob, .045, o + 50);
      if (a.concat(b).every(p => (p.x - C) * ax + (p.y - C) * ay > 5.5) && clearOfBases(a, 16.5) && clearOfBases(b, 16.5)) pts = [a, b];
    }
    if (!pts) return null;
    const w = rng.range(1.4, 1.9);
    for (const q of pts) { river(q, w); bridge(q[Math.floor(q.filter(inside).length * rng.range(.35, .7))], w); }
  } else if (land === 'twin') {                             // a ring of water around a central island
    const rad = Math.min(reach, C) * rng.range(.34, .4), ph = rng.range(0, TAU), amp = rng.range(.08, .16), w = rng.range(1.3, 1.7), pts = [];
    const at = a => { const r = rad * (1 + amp * Exact.sin(K * a + ph)), dr = rad * amp * K * Exact.cos(K * a + ph); return { x: C + Exact.cos(a) * r, y: C + Exact.sin(a) * r, a: Exact.atan2(Exact.sin(a) * dr + Exact.cos(a) * r, Exact.cos(a) * dr - Exact.sin(a) * r) }; };
    for (let a = 0; a < TAU / K; a += .5 / rad) pts.push(at(a));
    if (!clearOfBases(pts, 14)) return null;
    river(pts, w); bridge(at(th + rng.range(-.3, .3)), w);
    if (rad > 15 && rng.chance(.5)) bridge(at(split + rng.range(-.15, .15)), w);
  }
  if (land === 'pass') {
    const pts = findWalk(.8 / K, .4, .9, .05, 18); if (!pts) return null;
    const n = pts.filter(inside).length, mid = rng.chance(.5), at = mid ? [0, .62] : [.28, .8];
    if (N > 100 && mid) at.push(.9);
    pts.forEach((p, k) => disc(p.x, p.y, (2.6 + 3 * noise.at(k * .05 + 11, 31)) * (K > 2 ? .85 : 1), i => { t[i] = T.ROCK; }));
    for (const f of at) {
      const h = pts[Math.floor(n * clamp(f + (f ? rng.range(-.06, .06) : 0), 0, .95))], nx = -Exact.sin(h.a), ny = Exact.cos(h.a), gw = rng.range(2.3, 3.1);
      if (!f && K > 2) disc(C, C, 6.5, clear);              // ridges meet: open an arena in the middle
      else for (let s = -9; s <= 9; s += .5) disc(h.x + nx * s, h.y + ny * s, gw, clear);
      gaps.push({ x: h.x, y: h.y });
    }
  }
  layBridges();
  disc(...s0, 10.5, i => { if (t[i] !== T.WATER && t[i] !== T.BRIDGE) t[i] = T.GROUND; });
  exact();

  // --- coal: a home field and expansions per player, then contested seams
  const fields = [];
  const field = (cx, cy, r, rich, tag) => {
    const central = hyp(cx - C, cy - C) < 1, sum = new Float32Array(K);
    disc(cx, cy, r + 1.8, clear);
    disc(cx, cy, r + .8, (i, u, v, j) => {
      const d = hyp(u - cx, v - cy);
      if (d <= r * (.75 + .5 * (central ? sym((a, b) => noise.at(a * .5 + 3, b * .5 + 71), u, v) : noise.at(u * .5 + 3, v * .5 + 71))) && t[i] === T.GROUND && !(central && j)) { coal[i] = RULES.coalPerTile * rich * (1.15 - .4 * d / r); sum[j] += coal[i]; }
    });
    for (let j = 0; j < (central ? 1 : K); j++) {
      const [x, y] = rot(j, cx, cy);
      if (j && sum[j]) for (let b = Math.floor(y - r - 1); b <= y + r + 1; b++) for (let a = Math.floor(x - r - 1); a <= x + r + 1; a++) if (inb(a, b) && hyp(a + .5 - x, b + .5 - y) <= r + .81) coal[I(a, b)] *= sum[0] / sum[j];
      fields.push({ x: Math.floor(x), y: Math.floor(y), tag, side: j });
    }
  };
  const okField = (x, y, r) => {
    if (!inside({ x, y }) || x < r + 4 || y < r + 4 || x > N - r - 4 || y > N - r - 4) return false;
    const [a, b] = rot(1, x, y), gap = r * 2 + 4;
    return count(x, y, r + 1, v => v === T.WATER || v === T.BRIDGE) === 0 && fields.every(f => hyp(f.x + .5 - x, f.y + .5 - y) > gap) && hyp(x - a, y - b) > gap;
  };
  const seek = (tries, f) => { for (let k = 0; k < tries; k++) { const r = f(k); if (r) return r; } return null; };
  const inward = Exact.atan2(C - s0[1], C - s0[0]);
  const near = (x, y) => starts.map(s => hyp(x - s.x, y - s.y));
  const home = seek(90, k => {
    const a = inward + rng.pick([-1, 1]) * rng.range(.9, 2.4), d = rng.range(9, 10.5) + k * .02, x = s0[0] + Exact.cos(a) * d, y = s0[1] + Exact.sin(a) * d;
    return okField(x, y, 3) && { x, y };
  });
  if (!home) return null;
  field(home.x, home.y, 3.1, 1.1, 'home');
  for (let e = 0; e < (SIZES[sizeKey].n[2] > 90 ? 2 : 1); e++) {
    const p = seek(160, k => {
      const a = inward + rng.range(-1.7, 1.7), d = rng.range(18, 25) + e * 6 + k * .04, x = s0[0] + Exact.cos(a) * d, y = s0[1] + Exact.sin(a) * d, D = near(x, y);
      return D.slice(1).every(v => D[0] < v * .78) && okField(x, y, 2.8) && { x, y };
    });
    if (p) field(p.x, p.y, 2.8, 1, 'claim'); else if (!e) return null;
  }
  const dry = count(C, C, 5, v => v === T.WATER || v === T.BRIDGE) === 0 && fields.every(f => hyp(f.x - C, f.y - C) > 11);
  if (K > 2 && dry && (land === 'twin' || rng.chance(.5))) field(C, C, 4, 1.7, 'contested');
  else {
    const p = seek(180, () => {
      const a = rng.range(0, TAU), d = rng.range(K > 2 ? 9 : 5, C - 8) * (land === 'twin' && K === 2 ? .55 : 1), x = C + Exact.cos(a) * d, y = C + Exact.sin(a) * d, D = near(x, y).sort((p, q) => p - q);
      return D[1] - D[0] < 12 && okField(x, y, 2.8) && { x, y };
    });
    if (p) field(p.x, p.y, 2.9, 1.5, 'contested');
  }
  exact();

  // --- everything must be reachable by wheels: carve the cheapest route wherever it is not
  const wheel = v => v === T.GROUND || v === T.BRIDGE, mark = new Uint8Array(N * N), S0 = I(starts[0].x, starts[0].y), DIR = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const flood = () => {
    mark.fill(0); const q = [S0]; mark[S0] = 1;
    while (q.length) { const i = q.pop(), x = i % N, y = (i / N) | 0; for (const [dx, dy] of DIR) { const a = x + dx, b = y + dy; if (!inb(a, b)) continue; const j = I(a, b); if (!mark[j] && wheel(t[j])) { mark[j] = 1; q.push(j); } } }
  };
  const carve = goal => {
    const g = new Float32Array(N * N).fill(1e9), from = new Int32Array(N * N).fill(-1), hp = new Heap(N * N * 6);
    g[S0] = 0; hp.push(0, S0);
    while (hp.n) {
      const i = hp.pop(); if (i === goal) break;
      const x = i % N, y = (i / N) | 0;
      for (const [dx, dy] of DIR) {
        const a = x + dx, b = y + dy; if (a < 3 || b < 3 || a > N - 4 || b > N - 4) continue;
        const j = I(a, b), v = t[j]; if (v === T.WATER) continue;
        const c = g[i] + (v === T.ROCK ? 7 : v === T.FOREST ? 3 : 1); if (c < g[j]) { g[j] = c; from[j] = i; hp.push(c, j); }
      }
    }
    if (g[goal] > 1e8) return false;
    for (let i = goal; i >= 0; i = from[i]) disc(i % N + .5, ((i / N) | 0) + .5, 1.8, clear);
    return true;
  };
  /* three-player sectors can differ by a tile at the edges; reject maps where that changes a route */
  const evenDrive = () => {
    const D8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]], cost = [];
    for (const s of starts) {
      const g = new Float32Array(N * N).fill(1e9), hp = new Heap(N * N * 8), i0 = I(s.x, s.y); g[i0] = 0; hp.push(0, i0);
      while (hp.n) {
        const i = hp.pop(), x = i % N, y = (i / N) | 0;
        for (const [dx, dy, c] of D8) { const j = I(x + dx, y + dy); if (!inb(x + dx, y + dy) || !wheel(t[j]) || dx && dy && (!wheel(t[I(x + dx, y)]) || !wheel(t[I(x, y + dy)]))) continue; if (g[i] + c < g[j] - 1e-4) { g[j] = g[i] + c; hp.push(g[j], j); } }
      }
      cost.push(g);
    }
    const same = list => list.every(v => Math.abs(v - list[0]) < 3 + list[0] * .05);
    for (let i = 0; i < fields.length; i += K) {
      if (fields[i].tag === 'contested' && fields.length - i === 1) { if (!same(starts.map((_, j) => cost[j][I(fields[i].x, fields[i].y)]))) return false; break; }
      for (let r = 0; r < K; r++) if (!same(starts.map((_, j) => { const f = fields[i + (j + r) % K]; return cost[j][I(f.x, f.y)]; }))) return false;
    }
    return same(starts.map((_, j) => { const s = starts[(j + 1) % K]; return cost[j][I(s.x, s.y)]; }));
  };
  flood();
  for (const g of [...starts.slice(1), ...fields]) if (!mark[I(g.x, g.y)]) { if (!carve(I(g.x, g.y))) return null; flood(); }
  for (const b of bridges) for (const e of [-1, 1]) {
    const x = Math.floor(clamp(b.x + Exact.sin(b.ang) * e * (b.len / 2 + 1), 4, N - 5)), y = Math.floor(clamp(b.y + Exact.cos(b.ang) * e * (b.len / 2 + 1), 4, N - 5));
    if (!mark[I(x, y)] && carve(I(x, y))) flood();
  }
  exact(); flood();
  for (const g of [...starts, ...fields]) if (!mark[I(g.x, g.y)]) return null;
  if (K === 3 && !evenDrive()) return null;
  // seal pockets nothing can reach, so units are never ordered into them
  const seal = [];
  for (let i = 0; i < N * N; i++) if (!mark[i] && t[i] === T.GROUND) {
    const x = i % N, y = (i / N) | 0; let woods = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (inb(x + a, y + b) && t[I(x + a, y + b)] === T.FOREST) woods++;
    seal.push(i, woods > 1 ? T.FOREST : T.ROCK);
  }
  for (let k = 0; k < seal.length; k += 2) t[seal[k]] = seal[k + 1];
  let open = 0; for (let i = 0; i < N * N; i++) { if (t[i] !== T.GROUND) coal[i] = 0; if (wheel(t[i])) open++; }
  if (open < N * N * (round ? .25 : .3)) return null;
  return { N, players: K, round, t, coal, coal0: coal.slice(), starts, fields, heads: fields.map(f => ({ x: f.x, y: f.y, tag: f.tag })), bridges, gaps, land, clime, seed: seedText, sizeKey, noise, open: open / (N * N) };
}

/* Survey sketch used for the menu preview and as the base layer of the minimap. */
const CLIME_MAP = { // the same inks as the battlefield
  moor:  { ground: [70, 98, 76], forest: [28, 74, 66], rock: [116, 132, 142], water: [30, 138, 146] },
  ash:   { ground: [98, 70, 62], forest: [158, 70, 38], rock: [74, 64, 76], water: [242, 98, 26] },
  frost: { ground: [198, 210, 218], forest: [74, 122, 128], rock: [104, 126, 146], water: [34, 96, 148] },
  blight: { ground: [96, 88, 80], forest: [54, 42, 44], rock: [124, 118, 116], water: [70, 92, 30] },
};
function paintMap(map, img) {
  const { N, t } = map, pal = CLIME_MAP[map.clime], d = img.data;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, v = t[i];
    let c = v === T.GROUND ? pal.ground : v === T.FOREST ? pal.forest : v === T.ROCK ? pal.rock : v === T.WATER ? pal.water : [158, 112, 58];
    let s = .88 + .24 * map.noise.at(x * .4, y * .4);
    if (v === T.ROCK && y > 0 && t[i - N] !== T.ROCK) s *= 1.35;
    if (v === T.ROCK && y < N - 1 && t[i + N] !== T.ROCK) s *= .68;
    if (map.coal[i] > 0) { c = [30, 25, 30]; s = (x + y) % 2 ? 1 : 1.9; }
    d[i * 4] = c[0] * s; d[i * 4 + 1] = c[1] * s; d[i * 4 + 2] = c[2] * s; d[i * 4 + 3] = 255;
  }
}
