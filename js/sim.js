'use strict';
/* The simulation: no drawing, no DOM. The renderer reads W and listens through FX hooks,
   so the whole match can also run headless (that is how the automated matches are tested). */

let W = null;                                             // current world
const NOFX = new Proxy({}, { get: () => () => {} });
let FX = NOFX;                                            // visual/audio hooks, replaced by the renderer

const PASS = { foot: 1, wheel: 2, mech: 4 };
const CAMP = { makes: 'works' };                          // a side that has lost every builder can still raise a new headquarters
const COS30 = Exact.cos(.55), SIN30 = Exact.sin(.55);

function newWorld(map, opts = {}) {
  const N = map.N, NN = N * N;
  W = {
    map, N, time: 0, tick: 0, nextId: 1, byId: new Map(), units: [], blds: [], shots: [], corpses: [],
    occ: new Int32Array(NN), pass: new Uint8Array(NN), tight: new Uint8Array(NN), claims: new Int16Array(NN),
    teams: map.starts.map((_, i) => ({
      id: i, fac: opts.facs && FACTIONS[opts.facs[i]] ? opts.facs[i] : 'iron', credits: opts.credits ?? RULES.credits, income: 1, seen: new Uint8Array(NN), vis: new Uint8Array(NN), ghosts: [],
      cp: opts.cp || 0, camp: { id: 0, camp: true, team: i, def: CAMP, q: [], ready: null }, out: false,
      stats: { built: 0, lost: 0, kills: 0, coal: 0, razed: 0, called: 0 }, lastHit: null, broke: -99, poor: 0,
    })),
    pathQ: [], calls: [], over: null, coalList: [], coalDirty: true, terrainDirty: [], ais: [], demo: !!opts.demo, reveal: !!opts.demo,
    cell: 4, gridW: Math.ceil(N / 4), rng: new RNG(map.seed + 'sim'),
  };
  W.head = new Int32Array(W.gridW * W.gridW); W.link = [];
  PF.init(N);
  for (const h of map.heads) W.occ[h.y * N + h.x] = -1;
  for (let i = 0; i < NN; i++) if (map.coal0[i] > 0) W.coalList.push(i);
  map.coal.set(map.coal0);
  refreshPass(0, 0, N - 1, N - 1);
  return W;
}

/* ---------- terrain queries ---------- */
function refreshPass(x0, y0, x1, y1) {
  const { N, occ, pass, tight } = W, t = W.map.t;
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(N - 1, x1); y1 = Math.min(N - 1, y1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * N + x, v = t[i];
    let p = 0;
    if (!occ[i] && x > 0 && y > 0 && x < N - 1 && y < N - 1) {
      if (v === T.GROUND || v === T.BRIDGE) p = 7; else if (v === T.FOREST) p = 5;
    }
    pass[i] = p;
  }
  for (let y = Math.max(1, y0 - 1); y <= Math.min(N - 2, y1 + 1); y++) for (let x = Math.max(1, x0 - 1); x <= Math.min(N - 2, x1 + 1); x++) {
    const i = y * N + x; let c = 0;
    for (const o of [1, -1, N, -N, N + 1, N - 1, -N + 1, -N - 1]) if (!(pass[i + o] & 2)) c++;
    tight[i] = c;
  }
}
const cellOf = (x, z) => clamp(z | 0, 0, W.N - 1) * W.N + clamp(x | 0, 0, W.N - 1);
const passable = (x, z, bit) => x >= 0 && z >= 0 && x < W.N && z < W.N && (W.pass[(z | 0) * W.N + (x | 0)] & bit) !== 0;

function nearestPass(x, z, bit, max = 14) {
  if (passable(x, z, bit)) return { x, z };
  const cx = x | 0, cz = z | 0; let best = null, bd = 1e9;
  for (let r = 1; r <= max; r++) {
    for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) {
      if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
      const px = cx + a + .5, pz = cz + b + .5;
      if (!passable(px, pz, bit)) continue;
      const d = hyp(px - x, pz - z); if (d < bd) { bd = d; best = { x: px, z: pz }; }
    }
    if (best && bd <= r) return best;
  }
  return best;
}

/* Is the straight strip between two points walkable for a body of radius r? */
function clearLine(x0, z0, x1, z1, bit, r) {
  const dx = x1 - x0, dz = z1 - z0, d = hyp(dx, dz);
  if (d < .01) return true;
  const n = Math.ceil(d / .3), nx = -dz / d * r, nz = dx / d * r;
  for (let i = 0; i <= n; i++) {
    const x = x0 + dx * i / n, z = z0 + dz * i / n;
    if (!passable(x, z, bit) || !passable(x + nx, z + nz, bit) || !passable(x - nx, z - nz, bit)) return false;
  }
  return true;
}

/* ---------- A* over the tile grid ---------- */
const PF = {
  init(N) {
    const NN = N * N;
    if (this.N !== N) {
      this.N = N; this.g = new Float32Array(NN); this.from = new Int32Array(NN); this.stamp = new Int32Array(NN); this.done = new Int32Array(NN);
      this.heap = new Heap(NN * 8);
    }
    this.stamp.fill(0); this.done.fill(0); this.id = 0;
  },
  find(sx, sz, gx, gz, cls, r) {
    const N = this.N, bit = PASS[cls], { pass, tight } = W, t = W.map.t, { g, from, stamp, done, heap } = this, id = ++this.id;
    const s0 = nearestPass(sx, sz, bit), g0 = nearestPass(gx, gz, bit);
    this.count = 0;
    if (!s0 || !g0) return null;
    const S = cellOf(s0.x, s0.z), G = cellOf(g0.x, g0.z), tx = G % N, tz = (G / N) | 0;
    const veh = cls !== 'foot';
    const hx = i => { const a = Math.abs(i % N - tx), b = Math.abs(((i / N) | 0) - tz); return a > b ? a + .414 * b : b + .414 * a; };
    heap.clear(); g[S] = 0; from[S] = -1; stamp[S] = id; heap.push(hx(S), S);
    let best = S, bh = hx(S), count = 0;
    while (heap.n) {
      const i = heap.pop();
      if (done[i] === id) continue;
      done[i] = id; count++;
      if (i === G) { best = i; break; }
      const h0 = hx(i); if (h0 < bh) { bh = h0; best = i; }
      const gi = g[i];
      for (let k = 0; k < 8; k++) {
        const o = k === 0 ? 1 : k === 1 ? -1 : k === 2 ? N : k === 3 ? -N : k === 4 ? N + 1 : k === 5 ? N - 1 : k === 6 ? -N + 1 : -N - 1;
        const j = i + o;
        if (!(pass[j] & bit) || done[j] === id) continue;
        let c = 1;
        if (k > 3) {
          const ox = (k === 4 || k === 6) ? 1 : -1, oz = k < 6 ? N : -N;
          if (!(pass[i + ox] & bit) || !(pass[i + oz] & bit)) continue;
          c = 1.4142;
        }
        if (t[j] === T.FOREST) c *= cls === 'mech' ? 1.25 : 1.5;
        if (veh && tight[j]) c += .25 * Math.min(tight[j], 4);
        const ng = gi + c;
        if (stamp[j] !== id || ng < g[j]) { stamp[j] = id; g[j] = ng; from[j] = i; heap.push(ng + hx(j), j); }
      }
    }
    this.count = count; this.cost = g[best];
    const cells = []; for (let i = best; i >= 0; i = from[i]) cells.push(i);
    cells.reverse();
    const reached = best === G, P = [];
    for (const c of cells) P.push(c % N + .5, ((c / N) | 0) + .5);
    if (reached) { P[P.length - 2] = g0.x; P[P.length - 1] = g0.z; }
    // string-pull: keep only the corners that matter
    const out = [], rr = Math.min(r * .8, .45); let ax = s0.x, az = s0.z, k = 0;
    const n = P.length / 2;
    while (k < n) {
      let far = k;
      for (let j = k + 1, miss = 0; j < n && miss < 4; j++) if (clearLine(ax, az, P[j * 2], P[j * 2 + 1], bit, rr)) { far = j; miss = 0; } else miss++;
      ax = P[far * 2]; az = P[far * 2 + 1]; out.push(ax, az); k = far + 1;
    }
    return { pts: out, reached };
  },
};

/* ---------- spatial hash ---------- */
function rehash() {
  const { head, link, gridW, units } = W;
  head.fill(-1);
  for (let i = 0; i < units.length; i++) {
    const u = units[i], c = clamp(u.z / 4 | 0, 0, gridW - 1) * gridW + clamp(u.x / 4 | 0, 0, gridW - 1);
    link[i] = head[c]; head[c] = i;
  }
}
const NEAR = [];
function unitsNear(x, z, r) {
  const { head, link, gridW, units } = W; let n = 0;
  const x0 = clamp((x - r) / 4 | 0, 0, gridW - 1), x1 = clamp((x + r) / 4 | 0, 0, gridW - 1), z0 = clamp((z - r) / 4 | 0, 0, gridW - 1), z1 = clamp((z + r) / 4 | 0, 0, gridW - 1);
  for (let b = z0; b <= z1; b++) for (let a = x0; a <= x1; a++)
    for (let i = head[b * gridW + a]; i >= 0; i = link[i]) {
      const u = units[i]; if (!u || u.dead) continue;
      const dx = u.x - x, dz = u.z - z; if (dx * dx + dz * dz <= r * r) NEAR[n++] = u;
    }
  NEAR.length = n;
  return NEAR;
}

/* ---------- entities ---------- */
function spawnUnit(team, type, x, z, h = 0) {
  const d = UNITS[type], p = nearestPass(x, z, PASS[d.cls]) || { x, z };
  const u = {
    id: W.nextId++, unit: true, type, def: d, team, x: p.x, z: p.z, px: p.x, pz: p.z, h, ph: h, th: h, pth: h, r: d.r,
    hp: d.hp, maxHp: d.hp, sp: 0, order: { type: 'idle' }, queue: [], home: { x: p.x, z: p.z }, goal: null, path: null, pi: 0, waiting: false,
    tgt: null, cd: d.weapons.map(() => 0), think: W.rng.next() * .3, stuck: 0, stuckT: 0, lx: p.x, lz: p.z, hitT: -99, side: W.rng.next() < .5 ? 1 : -1,
    walk: W.rng.next() * 6, recoil: 0, spin: 0, shotN: 0, cargo: 0, hs: 'seek', idleT: 0, tile: -1, born: W.time,
    tarT: -99, venom: null, leap: null, leapT: 0, leapt: -99, air: 0, rushT: -99, rushCd: 0,
  };
  W.units.push(u); W.byId.set(u.id, u);
  return u;
}
/* A refinery turns its dock to one of four sides: 0 towards +z (down the screen), then +x, -z, -x. */
const FACE_X = [0, 1, 0, -1], FACE_Z = [1, 0, -1, 0], FACE_H = [0, PI / 2, PI, -PI / 2];
/* The side with the shortest drive from the dock to coal worth digging, going round whatever is in the way.
   The placement preview asks the same question, so what the player sees is what gets built. */
function faceCoal(ix, iz, w, h) {
  const N = W.N, { pass, map } = W, { g, stamp, done, heap } = PF, bit = PASS.wheel, coal = map.coal; let floor = 120, best = 0, bs = 1e9;
  if (!W.coalList.some(i => coal[i] >= floor && pass[i] & bit)) floor = 20;
  const free = (x, z) => x > 0 && z > 0 && x < N - 1 && z < N - 1 && !(x >= ix && x < ix + w && z >= iz && z < iz + h) && (pass[z * N + x] & bit) !== 0;
  for (let f = 0; f < 4; f++) {
    const sx = Math.floor(ix + w / 2 + FACE_X[f] * (w / 2 + .85)), sz = Math.floor(iz + h / 2 + FACE_Z[f] * (h / 2 + .85)); if (!free(sx, sz)) continue;
    let base = 0; for (let a = 0; a < 3; a++) for (let b = -1; b < 2; b++) if (!free(sx + FACE_X[f] * a + FACE_Z[f] * b, sz + FACE_Z[f] * a + FACE_X[f] * b)) base += .7; // room to turn and queue
    const id = ++PF.id, S = sz * N + sx; heap.clear(); g[S] = base; stamp[S] = id; heap.push(base, S);
    while (heap.n) {
      const i = heap.pop(); if (done[i] === id) continue; done[i] = id; if (g[i] >= bs) break; if (coal[i] >= floor) { bs = g[i]; best = f; break; }
      const x = i % N, z = i / N | 0;
      for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) {
        if (!a && !b || !free(x + a, z + b) || (a && b && (!free(x + a, z) || !free(x, z + b)))) continue;
        const j = i + b * N + a, c = g[i] + (a && b ? 1.4142 : 1); if (done[j] !== id && (stamp[j] !== id || c < g[j])) { stamp[j] = id; g[j] = c; heap.push(c, j); }
      }
    }
  }
  return best;
}
function spawnBuilding(team, type, ix, iz, instant) {
  const d = BUILDINGS[type], N = W.N, face = d.role === 'refinery' ? faceCoal(ix, iz, d.w, d.h) : 0;
  const b = {
    id: W.nextId++, bld: true, type, def: d, team, face, ix, iz, w: d.w, d: d.h, x: ix + d.w / 2, z: iz + d.h / 2, r: Math.max(d.w, d.h) / 2,
    hp: instant ? d.hp : d.hp * .35, maxHp: d.hp, prog: instant ? 1 : 0, h: 0, th: 0, pth: 0, tgt: null, cd: d.weapons.map(() => 0), think: 0,
    recoil: 0, spin: 0, shotN: 0, rally: null, known: W.teams.map(q => q.id === team), hitT: -99, repair: false, work: 0, dock: 0, born: W.time, q: [], ready: null,
  };
  for (let y = iz; y < iz + d.h; y++) for (let x = ix; x < ix + d.w; x++) W.occ[y * N + x] = b.id;
  W.blds.push(b); W.byId.set(b.id, b);
  refreshPass(ix - 1, iz - 1, ix + d.w, iz + d.h);
  return b;
}
function finishBuilding(b) {
  W.teams[b.team].cp += b.def.cost * RULES.cpMake;
  if (b.def.role === 'refinery') {
    const p = dockPoint(b, .8), u = spawnUnit(b.team, kindOf(b.team, 'collector'), p.x, p.z, FACE_H[b.face]);
    FX.ready(u);
  }
}
/* where a collector stands to unload; out and side move that point away from the dock and along it */
const dockPoint = (b, out = 0, side = 0) => { const f = b.face, k = (f & 1 ? b.w : b.d) / 2 + .85 + out; return { x: b.x + FACE_X[f] * k + FACE_Z[f] * side, z: b.z + FACE_Z[f] * k - FACE_X[f] * side }; };

/* Edge-to-edge gap between an attacker and its target. */
function gapTo(u, t) {
  const ur = u.unit ? u.r : .8;
  if (t.bld) { const dx = Math.max(Math.abs(u.x - t.x) - t.w / 2, 0), dz = Math.max(Math.abs(u.z - t.z) - t.d / 2, 0); return hyp(dx, dz) - ur; }
  return hyp(u.x - t.x, u.z - t.z) - ur - t.r;
}
function canSee(team, e) {
  if (e.team === team || W.demo) return true; // W.reveal only changes what this screen shows, never what the sides know
  const v = W.teams[team].vis, N = W.N;
  if (e.unit) return v[cellOf(e.x, e.z)] === 1;
  for (let y = e.iz; y < e.iz + e.d; y++) for (let x = e.ix; x < e.ix + e.w; x++) if (v[y * N + x]) return true;
  return false;
}

/* ---------- orders ---------- */
function setOrder(u, o, queued) {
  if (queued && u.order.type !== 'idle') { u.queue.push(o); return; }
  if (!queued) u.queue.length = 0;
  releaseTile(u);
  u.order = o; u.tgt = null; u.goal = null; u.path = null; u.stuck = 0; u.idleT = 0; u.waiting = false;
  if (o.type === 'move' || o.type === 'amove') goTo(u, o.x, o.z);
  else if (o.type === 'harvest') { u.hs = u.cargo >= u.def.harvest.load ? 'home' : 'seek'; u.tile = o.tile ?? -1; if (u.tile >= 0 && u.hs === 'seek') { W.claims[u.tile]++; u.hs = 'go'; goTo(u, u.tile % W.N + .5, (u.tile / W.N | 0) + .5); } }
  else if (o.type === 'return') u.hs = 'home';
  else if (o.type === 'idle') u.home = { x: u.x, z: u.z };
}
function nextOrder(u) {
  if (u.queue.length) { const o = u.queue.shift(), rest = u.queue.slice(); setOrder(u, o); u.queue = rest; }
  else { setOrder(u, { type: 'idle' }); }
}
function releaseTile(u) { if (u.tile >= 0) { W.claims[u.tile] = Math.max(0, W.claims[u.tile] - 1); u.tile = -1; } }

function goTo(u, x, z) {
  u.goal = { x, z }; u.path = null; u.stuck = 0; u.stuckT = 0;
  const bit = PASS[u.def.cls];
  if (hyp(x - u.x, z - u.z) < 14 && passable(x, z, bit) && clearLine(u.x, u.z, x, z, bit, Math.min(u.r * .8, .45))) { u.path = [x, z]; u.pi = 0; u.waiting = false; }
  else if (!u.waiting) { u.waiting = true; W.pathQ.push(u); }
}
function halt(u) { u.goal = null; u.path = null; }

/* Spread a group around a point so everybody ends up with their own spot. */
function formation(units, x, z) {
  const out = new Map(), taken = [];
  const groups = units.slice().sort((a, b) => b.r - a.r);
  const cx = units.reduce((s, u) => s + u.x, 0) / units.length, cz = units.reduce((s, u) => s + u.z, 0) / units.length;
  const dir = Exact.atan2(x - cx, z - cz), fx = Exact.sin(dir), fz = Exact.cos(dir);
  // front line: short range first; candidates are visited in rings around the click
  for (const u of groups) {
    const bit = PASS[u.def.cls]; let spot = null, bs = 1e9;
    const ux = u.x - cx, uz = u.z - cz, len = Math.max(1, hyp(ux, uz)), range = u.def.weapons[0] ? u.def.weapons[0].range : 9;
    for (let ring = 0; ring < 14; ring++) {
      const R = ring * .55, n = Math.max(1, ring * 6);
      for (let k = 0; k < n; k++) {
        const a = k / n * TAU, px = x + Exact.cos(a) * R, pz = z + Exact.sin(a) * R;
        if (!passable(px, pz, bit)) continue;
        if (R > 1.5 && !clearLine(x, z, px, pz, 5, 0) && !clearLine(x, z, px, pz, bit, 0)) continue;
        if (taken.some(q => hyp(q.x - px, q.z - pz) < (q.r + u.r) * 1.2)) continue;
        const front = (px - x) * fx + (pz - z) * fz;
        const s = R * 1.2 + (range - 4) * .25 * front - ((px - x) * ux + (pz - z) * uz) / len * .4;
        if (s < bs) { bs = s; spot = { x: px, z: pz }; }
      }
      if (spot && R > bs / 1.2 + 1.4) break;
    }
    spot = spot || nearestPass(x, z, bit) || { x: u.x, z: u.z };
    taken.push({ ...spot, r: u.r }); out.set(u, spot);
  }
  return out;
}
function orderMove(units, x, z, type = 'move', queued = false, pace = 0) {
  if (!units.length) return;
  const f = formation(units, x, z);
  for (const u of units) { const s = f.get(u); setOrder(u, { type: u.def.weapons.length ? type : 'move', x: s.x, z: s.z, pace }, queued); }
}
function orderAttack(units, target, queued = false) {
  for (const u of units) if (u.def.weapons.length) setOrder(u, { type: 'attack', target }, queued);
}

/* A pack of enemies marked together. Every unit takes the one it can kill soonest: the shots it needs against
   that armour, plus the drive into range. Driving counts tenfold, because a unit on the move is shot at without shooting back. Company makes a target a little better until there is enough of it,
   and worse after that, so fire gathers but spreads to the next best instead of being wasted. */
const hitOn = (u, t) => { const w = u.def.weapons[0]; return w.dmg * w.mult[t.def.armor] * (t.unit && t.def.cls === 'foot' && !CLOSE[w.kind] && W.map.t[cellOf(t.x, t.z)] === T.FOREST ? .65 : 1) + (w.venom && t.unit ? w.venom.dps * w.venom.time * .8 * w.mult[t.def.armor] : 0); };
const addLoad = (load, u, t) => { load.set(t, (load.get(t) || 0) + hitOn(u, t) / u.def.weapons[0].cd * 3); };
function killTime(u, t, load, walls) {
  const w = u.def.weapons[0], far = Math.max(0, gapTo(u, t) - w.range), crowd = (load.get(t) || 0) / t.hp;
  const drive = far / u.def.speed * 10 * (walls && far > 2 && !clearLine(u.x, u.z, t.x, t.z, PASS[u.def.cls], 0) ? 1.7 : 1);
  return drive + Math.ceil(t.hp / hitOn(u, t)) * w.cd * (crowd < 1 ? 1 - crowd * .3 : .7 + (crowd - 1) * 1.2);
}
function quarry(u, pack, load) {
  const top = []; let best = null, bs = 1e9;
  for (const t of pack) { if (t.dead || !canSee(u.team, t)) continue; const s = killTime(u, t, load); if (top.length > 3 && s >= top[3].s) continue; let k = top.length; while (k && top[k - 1].s > s) k--; top.splice(k, 0, { t, s }); if (top.length > 4) top.pop(); }
  for (const { t } of top) { const s = killTime(u, t, load, true); if (s < bs) { bs = s; best = t; } }
  return best;
}
function orderHunt(units, pack, queued = false) {
  const load = new Map();
  for (const u of units) if (u.def.weapons.length) { const target = quarry(u, pack, load); if (!target) return; addLoad(load, u, target); setOrder(u, { type: 'attack', target, pack, re: W.time + .3 + u.id % 8 * .05 }, queued); }
}
/* the target fell, hid or keeps running: take the next best of the pack */
function rehunt(u, o) {
  const load = new Map(); o.re = W.time + .4; for (const e of W.units) if (e !== u && e.team === u.team && e.order.type === 'attack' && !e.order.target.dead) addLoad(load, e, e.order.target);
  const n = quarry(u, o.pack, load); if (!n || n === o.target) return;
  if (o.target.dead || !canSee(u.team, o.target) || killTime(u, n, load, true) < killTime(u, o.target, load, true) * .7) { o.target = n; o.lx = undefined; }
}

/* ---------- fighting ---------- */
function threat(u, t, gap) {
  const w = u.def.weapons[0], m = w.mult[t.def.armor];
  let s = gap - m * 3;
  if (t.def.weapons.length === 0) s += t.bld ? 5 : 1.5;
  if (t === u.tgt) s -= 1.2;
  if (t.tgt === u) s -= .8;
  return s;
}
function acquire(u, radius) {
  let best = null, bs = 1e9;
  const list = unitsNear(u.x, u.z, radius + 1.8);
  for (let i = 0; i < list.length; i++) {
    const t = list[i]; if (t.team === u.team) continue;
    const g = gapTo(u, t); if (g > radius || !canSee(u.team, t)) continue;
    const s = threat(u, t, g); if (s < bs) { bs = s; best = t; }
  }
  for (const t of W.blds) {
    if (t.team === u.team || t.dead) continue;
    const g = gapTo(u, t); if (g > radius || !canSee(u.team, t)) continue;
    const s = threat(u, t, g); if (s < bs) { bs = s; best = t; }
  }
  return best;
}

function hurt(t, dmg, from, weapon) {
  if (t.dead) return;
  let m = weapon ? weapon.mult[t.def.armor] : 1;
  if (t.unit && t.def.cls === 'foot' && weapon && !CLOSE[weapon.kind] && W.map.t[cellOf(t.x, t.z)] === T.FOREST) m *= .65;
  if (weapon && weapon.kind === 'flame' && t.tarT > W.time) m *= 1.6; // tar burns
  if (weapon && weapon.tar) t.tarT = W.time + weapon.tar;
  const team = W.teams[t.team];
  if (from && from.team !== t.team) W.teams[from.team].cp += Math.max(0, Math.min(t.hp, dmg * m)) / t.maxHp * t.def.cost * RULES.cpHit;
  t.hp -= dmg * m; t.hitT = W.time;
  if (from && from.team !== t.team) {
    team.lastHit = { x: t.x, z: t.z, time: W.time, by: from, what: t };
    if (t.team !== undefined) FX.underAttack(t, from);
    if (t.unit && !t.tgt && t.order.type === 'idle' && t.def.weapons.length && canSee(t.team, from) && !from.dead) { t.tgt = from; t.provoked = W.time; }
  }
  if (t.hp <= 0) kill(t, from);
}
function kill(t, from) {
  if (t.dead) return;
  t.dead = true; t.hp = 0;
  const mine = W.teams[t.team], foe = from && from.team !== t.team ? W.teams[from.team] : null;
  W.byId.delete(t.id); if (foe) foe.cp += t.def.cost * RULES.cpKill;
  if (t.unit) { mine.stats.lost++; if (foe) foe.stats.kills++; releaseTile(t); FX.unitDies(t); }
  else {
    if (foe) foe.stats.razed++;
    clearFootprint(t); dropWork(t);
    for (let k = 0; k < W.teams.length; k++) if (k !== t.team && t.known[k] && !canSee(k, t)) W.teams[k].ghosts.push({ type: t.type, def: t.def, team: t.team, face: t.face, x: t.x, z: t.z, ix: t.ix, iz: t.iz, w: t.w, d: t.d });
    FX.buildingDies(t);
  }
}
function clearFootprint(b) {
  for (let y = b.iz; y < b.iz + b.d; y++) for (let x = b.ix; x < b.ix + b.w; x++) if (W.occ[y * W.N + x] === b.id) W.occ[y * W.N + x] = 0;
  refreshPass(b.ix - 1, b.iz - 1, b.ix + b.w, b.iz + b.d);
}
function splash(x, z, team, w, from, main) {
  if (main && !main.dead && gapTo({ unit: true, r: 0, x, z }, main) < w.splash + .3) hurt(main, w.dmg, from, w); else main = null;
  const list = unitsNear(x, z, w.splash + .8).slice();
  for (const t of list) if (t !== main && t.team !== team) {
    const g = Math.max(0, hyp(t.x - x, t.z - z) - t.r);
    if (g < w.splash) hurt(t, w.dmg * (main ? .5 : .8) * (1 - g / w.splash * .6), from, w);
  }
  if (w.walls) for (const b of W.blds.slice()) if (b.team !== team && !b.dead) { const g = Math.max(0, gapTo({ unit: true, r: 0, x, z }, b)); if (g < w.splash) hurt(b, w.dmg * .8 * (1 - g / w.splash * .6), from, w); }
}
function fire(u, wi, t) {
  const w = u.def.weapons[wi];
  u.cd[wi] = w.cd * (.94 + W.rng.next() * .12); u.shotN++; if (wi === 0) u.recoil = 1;
  if (w.kind === 'melee' || w.kind === 'ram') {
    let k = 1; const d = u.def, rush = d.rush && u.rushT > W.time;
    if (w.pack) { let n = 0; for (const e of unitsNear(u.x, u.z, 3.6)) if (e !== u && e.team === u.team && e.type === u.type && hyp(e.x - u.x, e.z - u.z) < 3.6) n++; k += Math.min(5, n) * w.pack; }
    if (rush) { k = d.rush.hit; u.rushT = -99; } else if (d.leap && u.leapt > W.time - 1) { k = d.leap.hit; u.leapt = -99; }
    FX.swing(u, t, rush); hurt(t, w.dmg * k, u, w);
  }
  else if (w.kind === 'bullet' || w.kind === 'gat' || w.kind === 'needle') { FX.shoot(u, wi, t); hurt(t, w.dmg, u, w); }
  else if (w.kind === 'spine') {
    FX.shoot(u, wi, t); hurt(t, w.dmg, u, w);
    if (t.unit && !t.dead) { const p = w.venom.dps * w.mult[t.def.armor], had = t.venom && t.venom.t > W.time ? t.venom.dps : 0; t.venom = { t: W.time + w.venom.time, dps: Math.min(had + p, p * 3), by: u }; } // up to three doses at once
  }
  else if (w.kind === 'flame') { // a jet that swings from side to side and burns everything it crosses
    const a = u.th + Exact.sin(W.time * w.swing + u.id) * w.sweep; FX.flame(u, a, t); if (t.bld) hurt(t, w.dmg, u, w);
    for (const e of unitsNear(u.x, u.z, w.range + u.r + .8).slice()) if (e.team !== u.team && !e.dead && gapTo(u, e) < w.range && Math.abs(angDiff(a, Exact.atan2(e.x - u.x, e.z - u.z))) < w.cone + e.r / Math.max(.6, hyp(e.x - u.x, e.z - u.z))) hurt(e, w.dmg, u, w);
  }
  else if (w.kind === 'steam') {
    FX.steam(u, t);
    for (const e of unitsNear(u.x, u.z, w.range + u.r + .5).slice()) if (e.team !== u.team && gapTo(u, e) < w.range) hurt(e, w.dmg, u, w);
  } else {
    FX.shoot(u, wi, t);
    // the flight time comes from the simulation alone; where the shot is drawn from is up to the renderer
    const o = { x: u.x + Exact.sin(u.th) * .9, y: .7, z: u.z + Exact.cos(u.th) * .9 }, d = hyp(t.x - o.x, t.z - o.z), m = FX.muzzle(u, wi) || o;
    W.shots.push({ kind: w.kind, w, from: u, team: u.team, t, x: m.x, y: m.y, z: m.z, sx: m.x, sy: m.y, sz: m.z, tx: t.x, tz: t.z, k: 0, dur: Math.max(.08, d / w.speed), seed: W.rng.next() });
  }
}
function engage(u, t, dt) {
  const d = u.def, dir = Exact.atan2(t.x - u.x, t.z - u.z);
  if (d.turret) u.th = turnTo(u.th, dir, d.turret * dt);
  else if (!u.goal) { u.h = turnTo(u.h, dir, (d.veh ? d.turn : 12) * dt); u.th = u.h; }
  const w = d.weapons[0], gap = gapTo(u, t);
  if (u.cd[0] <= 0 && gap <= w.range && Math.abs(angDiff(u.th, dir)) < w.arc) fire(u, 0, t);
}

/* What creatures do to close the last stretch: Thornlings leap, Tar Boars lower their heads and run. */
function closeIn(u, t, gap) {
  const d = u.def, bit = PASS[d.cls], q = d.leap, r = d.rush;
  if (q && t.unit && gap > q.min && gap < q.max && u.leapT < W.time) {
    const a = Exact.atan2(t.x - u.x, t.z - u.z), L = hyp(t.x - u.x, t.z - u.z) - t.r - u.r - .1, x = u.x + Exact.sin(a) * L, z = u.z + Exact.cos(a) * L;
    if (passable(x, z, bit) && clearLine(u.x, u.z, x, z, bit, 0)) { u.leap = { k: 0, dur: .24 + L * .06, x0: u.x, z0: u.z, x1: x, z1: z }; u.leapT = W.time + q.wait; halt(u); u.h = u.th = a; FX.leap(u); return true; }
    u.leapT = W.time + .5;
  }
  if (r && gap > r.min && gap < r.max && u.rushCd < W.time && (t.bld || clearLine(u.x, u.z, t.x, t.z, bit, 0))) { u.rushT = W.time + r.time; u.rushCd = W.time + r.wait; FX.rush(u); }
  return false;
}
/* ---------- unit brain ---------- */
function stepFighter(u, dt) {
  if (u.leap) return;
  const d = u.def, o = u.order; let t = u.tgt;
  if (t && (t.dead || !canSee(u.team, t))) t = u.tgt = null;
  u.think -= dt;
  const w = d.weapons[0];
  if (o.type === 'attack') {
    if (o.pack && (o.target.dead || (o.re < W.time && (!canSee(u.team, o.target) || gapTo(u, o.target) > w.range)))) rehunt(u, o);
    if (o.target.dead) { nextOrder(u); return; }
    if (canSee(u.team, o.target)) { t = u.tgt = o.target; o.lx = t.x; o.lz = t.z; }
    else if (o.target.bld) t = u.tgt = o.target;
    else if (o.lx === undefined) { nextOrder(u); return; }
    else { if (!u.goal) { if (hyp(u.x - o.lx, u.z - o.lz) < 1.5) { nextOrder(u); return; } goTo(u, o.lx, o.lz); } u.tgt = t = null; }
  } else if (u.think <= 0) {
    u.think = .28 + W.rng.next() * .1;
    if (o.type === 'idle') {
      const far = hyp(u.x - u.home.x, u.z - u.home.z);
      if (far > 9 && !(u.provoked > W.time - 4)) u.tgt = null;
      else { const n = acquire(u, Math.min(d.sight, w.range + 2.6)); if (n) u.tgt = n; else if (t && gapTo(u, t) > d.sight + 2) u.tgt = null; }
    } else if (o.type === 'amove') u.tgt = acquire(u, d.sight);
    else if (o.type === 'move') u.tgt = d.mobile ? acquire(u, w.range) : null;
    t = u.tgt;
  }
  if (t) {
    const gap = gapTo(u, t), passing = o.type === 'move';
    if (gap <= w.range * (u.goal && !passing ? .96 : 1)) { if (!passing) { if (u.goal) halt(u); } if (d.mobile || !passing) engage(u, t, dt); }
    else if (!passing) {
      if ((d.leap || d.rush) && closeIn(u, t, gap)) return;
      if (d.turret) u.th = turnTo(u.th, Exact.atan2(t.x - u.x, t.z - u.z), d.turret * dt);
      if (!u.goal || u.chase !== t || (hyp(u.cx - t.x, u.cz - t.z) > 1.3 && u.chT < W.time)) {
        u.chase = t; u.cx = t.x; u.cz = t.z; u.chT = W.time + .5;
        const p = t.bld ? siegeSpot(u, t) : t; goTo(u, p.x, p.z);
      }
    }
  } else {
    u.chase = null;
    if (d.turret) u.th = turnTo(u.th, u.h, d.turret * .6 * dt); else u.th = u.h;
    if (o.type === 'amove' && !u.goal) { if (hyp(u.x - o.x, u.z - o.z) < 1.4 || u.gaveUp) { u.gaveUp = false; nextOrder(u); } else goTo(u, o.x, o.z); }
    else if (o.type === 'idle' && !u.goal && hyp(u.x - u.home.x, u.z - u.home.z) > 2.5) goTo(u, u.home.x, u.home.z);
  }
  // secondary weapons pick their own victims
  for (let k = 1; k < d.weapons.length; k++) if (u.cd[k] <= 0) {
    const v = d.weapons[k]; let n = null, bg = v.range;
    for (const e of unitsNear(u.x, u.z, v.range + u.r + .6)) if (e.team !== u.team) { const g = gapTo(u, e); if (g < bg) { bg = g; n = e; } }
    if (n) fire(u, k, n); else u.cd[k] = .2;
  }
}
/* Pick a free tile on a building's perimeter, preferring near and uncrowded ones. */
function siegeSpot(u, b) {
  const N = W.N, bit = PASS[u.def.cls], want = Math.max(0, Math.min(3, Math.floor(u.def.weapons[0].range * .6)));
  let best = null, bs = 1e9;
  const pad = 1 + (u.def.weapons[0].range > 1 ? want : 0);
  for (let y = b.iz - pad; y < b.iz + b.d + pad; y++) for (let x = b.ix - pad; x < b.ix + b.w + pad; x++) {
    if (x > b.ix - pad && x < b.ix + b.w + pad - 1 && y > b.iz - pad && y < b.iz + b.d + pad - 1) continue;
    if (x < 1 || y < 1 || x >= N - 1 || y >= N - 1 || !(W.pass[y * N + x] & bit)) continue;
    let crowd = 0; for (const e of unitsNear(x + .5, y + .5, .8)) if (e !== u) crowd++;
    const s = hyp(x + .5 - u.x, y + .5 - u.z) + crowd * 1.6; if (s < bs) { bs = s; best = { x: x + .5, z: y + .5 }; }
  }
  return best || { x: b.x, z: b.z };
}

/* ---------- coal collectors ---------- */
/* The best tile is the one that earns most per second: driving, digging and hopping between scraps all
   cost time. Judging by distance alone keeps collectors picking crumbs off a field that is mined out. */
function findCoal(u) {
  const N = W.N, coal = W.map.coal, ref = nearestRefinery(u), home = ref && dockPoint(ref), H = u.def.harvest, bit = PASS[u.def.cls], need = Math.max(20, H.load - u.cargo); let best = -1, bs = 1e9;
  for (const i of W.coalList) {
    if (coal[i] < 20 || !(W.pass[i] & bit)) continue; // coal under the pithead or a building cannot be reached
    const tx = i % N, tz = i / N | 0, x = tx + .5, z = tz + .5;
    const drive = (hyp(x - u.x, z - u.z) + (home ? hyp(x - home.x, z - home.z) : 0)) / u.def.speed;
    const least = (drive + need / H.mine) / need; if (least >= bs) continue; // cannot beat the best so far
    let rich = 0; for (let b = Math.max(0, tz - 2); b <= Math.min(N - 1, tz + 2); b++) for (let a = Math.max(0, tx - 2); a <= Math.min(N - 1, tx + 2); a++) { const j = b * N + a; if (W.pass[j] & bit) rich += coal[j] - W.claims[j] * 150; }
    const s = (drive + need / H.mine + need / Math.min(coal[i], need) * 1.2 + W.claims[i] * 5) / clamp(rich, 20, need);
    if (s < bs) { bs = s; best = i; }
  }
  return best;
}
function nearestRefinery(u) {
  let best = null, bs = 1e9;
  for (const b of W.blds) if (b.def.role === 'refinery' && b.team === u.team && b.prog >= 1 && !b.dead) {
    const p = dockPoint(b), s = hyp(p.x - u.x, p.z - u.z) + (b.dock && b.dock !== u.id ? 4 : 0); if (s < bs) { bs = s; best = b; }
  }
  return best;
}
function stepCollector(u, dt) {
  const H = u.def.harvest, N = W.N, coal = W.map.coal, o = u.order;
  u.th = u.h;
  if (o.type === 'idle') { u.idleT += dt; if (u.idleT > 3 && nearestRefinery(u)) setOrder(u, { type: 'harvest' }); return; }
  if (o.type !== 'harvest' && o.type !== 'return') return;
  switch (u.hs) {
    case 'seek': {
      if (u.idleT > 0) { u.idleT -= dt; break; }
      releaseTile(u);
      if (u.cargo >= H.load - 1) { u.hs = 'home'; break; }
      const i = findCoal(u);
      if (i < 0) { if (u.cargo > 0) u.hs = 'home'; else u.idleT = 3; break; }
      if (u.cargo > H.load * .4 && hyp(i % N + .5 - u.x, (i / N | 0) + .5 - u.z) > 6) { u.hs = 'home'; break; } // sell this load before a long drive
      u.tile = i; W.claims[i]++; u.hs = 'go'; goTo(u, i % N + .5, (i / N | 0) + .5); break;
    }
    case 'go':
      if (u.tile < 0 || coal[u.tile] < 5) { u.hs = 'seek'; break; }
      if (hyp(u.x - (u.tile % N + .5), u.z - ((u.tile / N | 0) + .5)) < .7) { halt(u); u.hs = 'dig'; }
      else if (!u.goal) { u.hs = 'seek'; u.idleT = .5; }
      break;
    case 'dig': {
      const take = Math.min(H.mine * dt, coal[u.tile], H.load - u.cargo);
      coal[u.tile] -= take; u.cargo += take; W.coalDirty = true; u.spin += dt * 9; FX.dig(u);
      if (u.cargo >= H.load - .5) { releaseTile(u); u.hs = 'home'; }
      else if (coal[u.tile] < 2) { u.hs = 'seek'; }
      break;
    }
    case 'home': {
      releaseTile(u);
      const r = nearestRefinery(u); if (!r) { u.idleT += dt; if (u.idleT > 4) u.idleT = 0; halt(u); break; }
      u.ref = r; const p = dockPoint(r);
      if (r.dock && r.dock !== u.id && !W.byId.has(r.dock)) r.dock = 0;
      const near = hyp(u.x - p.x, u.z - p.z);
      if (near < 5 && (!r.dock || r.dock === u.id)) { r.dock = u.id; u.hs = 'dock'; goTo(u, p.x, p.z); break; }
      const q = dockPoint(r, 2, u.id % 2 ? 1.7 : -1.7), e = dockPoint(r, 1.4);
      if (r.dock && near < 5) { if (!u.goal && hyp(u.x - q.x, u.z - q.z) > 1) goTo(u, q.x, q.z); }
      else if (!u.goal) goTo(u, e.x, e.z);
      break;
    }
    case 'dock': {
      const r = u.ref; if (!r || r.dead) { u.hs = 'home'; break; }
      const p = dockPoint(r);
      if (hyp(u.x - p.x, u.z - p.z) < .4) {
        halt(u); u.h = turnTo(u.h, FACE_H[r.face], u.def.turn * dt);
        if (Math.abs(angDiff(u.h, FACE_H[r.face])) < .15) { u.hs = 'unload'; }
      } else if (!u.goal) goTo(u, p.x, p.z);
      break;
    }
    case 'unload': {
      const r = u.ref; if (!r || r.dead) { u.hs = 'home'; break; }
      const q = Math.min(H.unload * dt, u.cargo), tm = W.teams[u.team]; u.cargo -= q; tm.credits += q * tm.income; tm.stats.coal += q * tm.income; r.work = W.time; FX.unload(u, r);
      if (u.cargo <= .01) { u.cargo = 0; r.dock = 0; if (o.type === 'return') u.order = { type: 'harvest' }; u.hs = 'seek'; u.idleT = 0; }
      break;
    }
  }
}

/* ---------- locomotion ---------- */
function moveUnit(u, dt) {
  const d = u.def, bit = PASS[d.cls]; let mx = 0, mz = 0, moving = false;
  if (u.leap) { const L = u.leap; L.k = Math.min(1, L.k + dt / L.dur); u.x = lerp(L.x0, L.x1, L.k); u.z = lerp(L.z0, L.z1, L.k); u.air = Exact.sin(L.k * PI) * .85; u.sp = 0; if (L.k >= 1) { u.leap = null; u.air = 0; u.cd[0] = 0; u.leapt = W.time; } return; }
  const rush = u.rushT > W.time;
  if (u.goal && u.path) {
    const P = u.path, last = u.pi >= P.length - 2;
    let dx = P[u.pi] - u.x, dz = P[u.pi + 1] - u.z, dist = hyp(dx, dz);
    if (dist < (last ? .14 : d.veh ? .6 : .35)) {
      if (last) { arrive(u); } else { u.pi += 2; dx = P[u.pi] - u.x; dz = P[u.pi + 1] - u.z; dist = hyp(dx, dz); }
    }
    if (u.goal) {
      moving = true;
      const want = Exact.atan2(dx, dz); let top = d.speed;
      if (u.order.pace) top = Math.min(top, u.order.pace);
      if (u.cargo > 0) top *= .85;
      if (d.charge && u.tgt && gapTo(u, u.tgt) < 4.5) { top *= d.charge; u.charging = W.time; }
      if (d.cls === 'foot' && W.map.t[cellOf(u.x, u.z)] === T.FOREST) top *= d.veh ? .9 : .75;
      if (rush) top *= d.rush.speed; if (u.tarT > W.time) top *= .55;
      if (d.veh) {
        u.h = turnTo(u.h, want, d.turn * dt);
        const al = Math.max(0, Exact.cos(angDiff(u.h, want))); top *= al * al * al;
        if (last) top = Math.min(top, Math.max(.5, dist * 3));
        u.sp += clamp(top - u.sp, -d.acc * 2 * dt, d.acc * (rush ? 3 : 1) * dt);
        mx = Exact.sin(u.h) * u.sp * dt; mz = Exact.cos(u.h) * u.sp * dt;
      } else {
        u.h = turnTo(u.h, want, 11 * dt); u.sp += clamp(top - u.sp, -20 * dt, 12 * dt);
        const s = Math.min(u.sp * dt, dist); mx = dx / (dist || 1) * s; mz = dz / (dist || 1) * s;
      }
    }
  }
  if (!moving) { u.sp = Math.max(0, u.sp - (d.acc || 14) * 2 * dt); if (d.veh && u.sp > .05) { mx = Exact.sin(u.h) * u.sp * dt; mz = Exact.cos(u.h) * u.sp * dt; } }
  u.walk += hyp(mx, mz);

  // shoulder past neighbours: overlap pushes apart, with a sideways bias so files can pass through each other
  const list = unitsNear(u.x, u.z, u.r + .8);
  for (let i = 0; i < list.length; i++) {
    const o = list[i]; if (o === u) continue;
    if (d.harvest && o.def.harvest && o.team === u.team) continue;
    let dx = u.x - o.x, dz = u.z - o.z, dist = hyp(dx, dz); const lap = u.r + o.r - dist;
    if (lap <= 0) continue;
    if (dist < .01) { dx = Exact.sin(u.id * 2.4); dz = Exact.cos(u.id * 2.4); dist = 1; }
    dx /= dist; dz /= dist;
    if (d.crush && o.team !== u.team && o.def.armor === 'flesh' && u.sp > .7 && lap > .22) { if (!(o.crushT > W.time - RULES.crushGap)) { o.crushT = W.time; hurt(o, o.maxHp * RULES.crush, u, null); if (o.dead) continue; } }
    let k = o.team !== u.team ? .5 : moving && !o.goal ? .22 : !moving && o.goal ? .75 : .5;
    if (u.r > o.r * 1.5) k *= .25; else if (o.r > u.r * 1.5) k = Math.min(1, k * 1.6);
    if (!moving && (u.hs === 'dig' || u.hs === 'unload')) k = 0;
    let px = dx, pz = dz;
    if (moving && o.team === u.team) { px = dx * COS30 - dz * SIN30; pz = dx * SIN30 + dz * COS30; }
    const s = Math.min(lap * k, 4 * dt); mx += px * s; mz += pz * s;
  }
  // keep hulls off walls and water edges
  const here = passable(u.x, u.z, bit);
  if (here) {
    const rr = Math.min(u.r * .8, .46), cx = u.x | 0, cz = u.z | 0, fx = u.x - cx, fz = u.z - cz, s = 2.5 * dt;
    if (fx < rr && !passable(cx - .5, u.z, bit)) mx += Math.min(rr - fx, s); else if (1 - fx < rr && !passable(cx + 1.5, u.z, bit)) mx -= Math.min(rr - 1 + fx, s);
    if (fz < rr && !passable(u.x, cz - .5, bit)) mz += Math.min(rr - fz, s); else if (1 - fz < rr && !passable(u.x, cz + 1.5, bit)) mz -= Math.min(rr - 1 + fz, s);
    if (passable(u.x + mx, u.z + mz, bit)) { u.x += mx; u.z += mz; }
    else if (passable(u.x + mx, u.z, bit)) u.x += mx;
    else if (passable(u.x, u.z + mz, bit)) u.z += mz;
  } else {
    const p = nearestPass(u.x, u.z, bit); // a building went up on top of us: walk out
    if (p) { const dx = p.x - u.x, dz = p.z - u.z, q = hyp(dx, dz) || 1, s = Math.min(q, 3 * dt); u.x += dx / q * s; u.z += dz / q * s; }
  }

  if (d.cls === 'mech') { const c = cellOf(u.x, u.z); if (W.map.t[c] === T.FOREST) fellTree(c); }

  if (moving) {
    u.stuckT += dt;
    if (u.stuckT > .6) {
      const made = hyp(u.x - u.lx, u.z - u.lz); u.lx = u.x; u.lz = u.z; u.stuckT = 0;
      if (made < d.speed * .1) {
        u.stuck++;
        const left = hyp(u.goal.x - u.x, u.goal.z - u.z);
        if (u.stuck >= 2 && left < 1.6 + u.r && u.order.type !== 'harvest' && u.order.type !== 'return') arrive(u);
        else if (u.stuck === 3 || u.stuck === 6) { const s = u.stuck; const g = u.goal; goTo(u, g.x, g.z); u.stuck = s; }
        else if (u.stuck > 8) { u.gaveUp = true; arrive(u); }
      } else u.stuck = Math.max(0, u.stuck - 1);
    }
  }
}
function arrive(u) {
  halt(u); u.stuck = 0;
  if (u.order.type === 'move') nextOrder(u);
  else if (u.order.type === 'amove' && !u.tgt) nextOrder(u);
}
function fellTree(c) {
  W.map.t[c] = T.GROUND; const x = c % W.N, y = c / W.N | 0;
  refreshPass(x - 1, y - 1, x + 1, y + 1); W.terrainDirty.push(c); FX.fell(x + .5, y + .5);
}

/* ---------- construction and production ---------- */
/* A "maker" is anything with a queue of its own: headquarters and cranes make buildings, barracks infantry,
   factories vehicles, refineries collectors. They all work at the same time. */
const kindOf = (team, role) => FACTIONS[W.teams[team].fac].kind[role];
const owns = (team, role) => W.blds.some(b => b.team === team && b.def.role === role && b.prog >= 1 && !b.dead);
const countB = (team, role) => W.blds.reduce((n, b) => n + (b.team === team && b.def.role === role && !b.dead), 0);
function missing(team, type) { return DEFS[type].req.filter(r => !owns(team, r)); }
function popOf(team) { let n = 0; for (const u of W.units) if (u.team === team && !u.dead) n++; return n; }
function makers(team, tab) {
  const L = W.blds.filter(b => b.team === team && b.def.makes === tab && b.prog >= 1 && !b.dead), c = W.teams[team].camp;
  if (tab === 'works' && (!L.length || c.q.length || c.ready)) L.push(c); return L;
}
/* buildings of a role that are ordered or waiting to be placed */
const pendingB = (team, role) => makers(team, 'works').reduce((n, m) => n + (m.ready && DEFS[m.ready].role === role) + m.q.filter(i => DEFS[i.type].role === role).length, 0);

function canEnqueue(team, type, m) {
  const d = DEFS[type]; if (missing(team, type).length) return 'locked'; if (!m || m.def.makes !== d.tab || (m.camp && d.role !== 'hq')) return 'none';
  if (d.bld) {
    if (m.ready || m.q.length) return 'busy';
    if (d.max && countB(team, d.role) + pendingB(team, d.role) >= d.max) return 'max';
  } else if (m.q.length >= RULES.queueMax) return 'full';
  return 'ok';
}
function enqueue(team, type, m) { const r = canEnqueue(team, type, m); if (r === 'ok') m.q.push({ type, done: 0, paid: 0 }); return r; }
function cancel(team, type, m) {
  const d = DEFS[type], tm = W.teams[team], q = m.q;
  if (d.bld && m.ready === type) { m.ready = null; tm.credits += d.cost; return true; }
  for (let i = q.length - 1; i >= 0; i--) if (q[i].type === type) { tm.credits += q[i].paid; q.splice(i, 1); return true; }
  return false;
}
/* a maker that falls or is sold gives back what was paid into its queue */
function dropWork(m) { const tm = W.teams[m.team]; for (const i of m.q) tm.credits += i.paid; if (m.ready) tm.credits += DEFS[m.ready].cost; m.q = []; m.ready = null; }
function stepMaker(m, dt) {
  const tm = W.teams[m.team], q = m.q, it = q[0], d = DEFS[it.type];
  if (missing(tm.id, it.type).length) { tm.credits += it.paid; q.shift(); return; }
  const step = Math.min(dt * (tm.buildRate || 1) / d.time, 1 - it.done), pay = Math.min(step * d.cost, d.cost - it.paid);
  if (tm.credits < pay) { tm.broke = W.time; return; }
  tm.credits -= pay; it.paid += pay; it.done += step; if (it.done < .9999) return;
  q.shift(); if (d.bld) { m.ready = it.type; FX.structureReady(tm.id, it.type, m); return; }
  const dock = m.def.role === 'refinery', e = exitPoint(m, d), u = spawnUnit(tm.id, it.type, e.x, e.z, dock ? FACE_H[m.face] : 0);
  tm.stats.built++; tm.cp += d.cost * RULES.cpMake; m.work = W.time; m.opened = W.time;
  if (d.harvest) setOrder(u, { type: 'harvest' });
  else if (m.rally) { const s = formation([u], m.rally.x, m.rally.z).get(u); setOrder(u, { type: 'move', x: s.x + W.rng.range(-.6, .6), z: s.z + W.rng.range(-.6, .6) }); }
  else { const s = nearestPass(e.x + W.rng.range(-1.8, 1.8), e.z + W.rng.range(1.2, 2.6), PASS[d.cls]) || e; setOrder(u, { type: 'move', x: s.x, z: s.z }); }
  FX.ready(u);
}
function exitPoint(b, d) {
  const p = b.def.role === 'refinery' ? dockPoint(b, .8) : { x: b.x, z: b.iz + b.d + .5 };
  return nearestPass(p.x, p.z, PASS[d.cls]) || p;
}

/* ---------- stratagems ----------
   Command points come from damage and kills, and a little from building. A call shows up on the field
   first and lands a moment later, so the other side can still step out of the way. */
function canCall(team, k, x, z) {
  const tm = W.teams[team], s = STRATS[k]; if (!s || !FACTIONS[tm.fac].calls.includes(k)) return 'none'; if (tm.cp < s.cost) return 'points';
  if (!tm.vis[cellOf(x, z)]) return 'dark'; if (s.crew && !nearestPass(x, z, PASS.foot, 3)) return 'ground'; return 'ok';
}
function callIn(team, k, x, z) {
  if (canCall(team, k, x, z) !== 'ok') return false; const tm = W.teams[team], s = STRATS[k], h = W.map.starts[team]; tm.cp -= s.cost; tm.stats.called++;
  const far = hyp(x - h.x, z - h.y) > 6, c = { id: W.nextId++, k, def: s, team, x, z, h: far ? Exact.atan2(x - h.x, z - h.y) : PI / 2, t: 0, n: 0 }; W.calls.push(c); FX.called(c); return true;
}
function stepCall(c, dt) {
  c.t += dt; const s = c.def; if (c.t < s.time) return;
  if (s.crew) {
    s.crew.forEach((role, i) => { const a = c.h + PI / 4 + i * PI / 2, p = nearestPass(c.x + Exact.sin(a) * .6, c.z + Exact.cos(a) * .6, PASS.foot, 5) || c; const u = spawnUnit(c.team, kindOf(c.team, role), p.x, p.z, c.h); FX.landed(u, c); });
    c.dead = true; return;
  }
  if (s.dur) { // a cloud that stays: twice a second it eats at everything inside
    const nobody = { team: c.team, unit: true, dead: true, x: c.x, z: c.z };
    while (c.n < s.dur * 2 && c.t >= s.time + c.n * .5) {
      c.n++; for (const u of unitsNear(c.x, c.z, s.r + 1).slice()) if (u.team !== c.team && !u.dead && hyp(u.x - c.x, u.z - c.z) < s.r + u.r) hurt(u, s.weapon.dmg, nobody, s.weapon);
      for (const b of W.blds) if (b.team !== c.team && !b.dead && gapTo({ unit: true, r: 0, x: c.x, z: c.z }, b) < s.r) hurt(b, s.weapon.dmg, nobody, s.weapon);
    }
    if (c.n >= s.dur * 2) c.dead = true; return;
  }
  // bombs walk across the area along the flight path; from is nobody in particular, so nothing chases it
  while (c.n < s.bombs && c.t >= s.time + c.n * .12) {
    const k = c.n++, along = (k / (s.bombs - 1) - .5) * s.r * 1.7, side = (k % 2 ? 1 : -1) * W.rng.range(.3, 1.5), sn = Exact.sin(c.h), cs = Exact.cos(c.h), x = c.x + sn * along + cs * side, z = c.z + cs * along - sn * side;
    FX.bomb(x, z, c); splash(x, z, c.team, s.weapon, { team: c.team, unit: true, dead: true, x, z }, null);
  }
  if (c.n >= s.bombs) c.dead = true;
}

function placeCheck(team, type, ix, iz) {
  const d = BUILDINGS[type], N = W.N, tm = W.teams[team], cells = []; let ok = true;
  for (let y = iz; y < iz + d.h; y++) for (let x = ix; x < ix + d.w; x++) {
    let good = x > 1 && y > 1 && x < N - 2 && y < N - 2;
    if (good) { const i = y * N + x; good = W.map.t[i] === T.GROUND && !W.occ[i] && W.map.coal0[i] <= 0 && tm.seen[i] === 1; }
    cells.push(good); if (!good) ok = false;
  }
  const reach = inReach(team, ix, iz, d.w, d.h) || (d.role === 'hq' && countB(team, 'hq') === 0);
  if (ok) for (const u of unitsNear(ix + d.w / 2, iz + d.h / 2, 4)) if (u.team !== team && u.x > ix - .3 && u.x < ix + d.w + .3 && u.z > iz - .3 && u.z < iz + d.h + .3) ok = false;
  return { ok: ok && reach, cells, reach };
}
function inReach(team, ix, iz, w, h) {
  for (const b of W.blds) if (b.team === team && !b.dead && b.prog >= 1) {
    const dx = Math.max(b.ix - (ix + w), ix - (b.ix + b.w), 0), dz = Math.max(b.iz - (iz + h), iz - (b.iz + b.d), 0);
    if (hyp(dx, dz) <= b.def.reach) return true;
  }
  return false;
}
function placeBuilding(team, type, ix, iz, m) {
  if (!m || m.ready !== type || !placeCheck(team, type, ix, iz).ok) return null;
  m.ready = null; W.teams[team].stats.built++;
  const b = spawnBuilding(team, type, ix, iz, false);
  FX.placed(b);
  return b;
}
function sell(b) {
  if (b.dead) return;
  const back = Math.round(b.def.cost * RULES.sellBack * b.hp / b.maxHp);
  dropWork(b); W.teams[b.team].credits += back; b.dead = true; b.sold = true; W.byId.delete(b.id); clearFootprint(b); FX.sold(b, back);
}

function stepBuilding(b, dt) {
  b.pth = b.th;
  for (let k = 0; k < b.cd.length; k++) b.cd[k] -= dt;
  b.recoil = Math.max(0, b.recoil - dt * 3.5);
  if (b.prog < 1) {
    b.prog = Math.min(1, b.prog + dt / 3.2); b.hp = Math.min(b.maxHp, b.hp + b.maxHp * .65 * dt / 3.2);
    if (b.prog >= 1) { finishBuilding(b); FX.raised(b); }
    return;
  }
  if (b.repair) {
    const tm = W.teams[b.team], amt = Math.min(b.maxHp * RULES.repairRate * dt, b.maxHp - b.hp), cost = amt / b.maxHp * b.def.cost * RULES.repairCost;
    if (tm.credits >= cost) { tm.credits -= cost; b.hp += amt; }
    if (b.hp >= b.maxHp - .5) { b.hp = b.maxHp; b.repair = false; }
  }
  if (b.def.weapons.length) {
    b.think -= dt; let t = b.tgt; const w = b.def.weapons[0];
    if (t && (t.dead || gapTo(b, t) > w.range || !canSee(b.team, t))) t = b.tgt = null;
    if (b.think <= 0) { b.think = .3; const n = acquire(b, w.range); if (n) t = b.tgt = n; }
    if (t) engage(b, t, dt); else b.th += Exact.sin(W.time * .3 + b.id) * .12 * dt;
  }
  if (b.def.heals && W.tick % 15 === b.id % 15) {
    for (const u of unitsNear(b.x, b.z, RULES.healRange)) if (u.team === b.team && u.hp < u.maxHp && u.hitT < W.time - 5 && (b.def.heals === 'foot') === (u.def.cls === 'foot'))
      u.hp = Math.min(u.maxHp, u.hp + u.maxHp * RULES.healRate * .5);
  }
}

/* ---------- fog of war ---------- */
const DISCS = {};
function discRows(r) {
  const k = Math.round(r * 2);
  if (!DISCS[k]) { const a = [], R = k / 2; for (let y = -Math.ceil(R); y <= R; y++) { const h = Math.floor(Math.sqrt(Math.max(0, R * R - y * y))); if (Math.abs(y) <= R) a.push(y, h); } DISCS[k] = a; }
  return DISCS[k];
}
function stepSight() {
  const N = W.N;
  for (const tm of W.teams) tm.vis.fill(0);
  const stamp = (team, x, z, r) => {
    const { vis, seen } = W.teams[team], rows = discRows(r), cx = x | 0, cz = z | 0;
    for (let k = 0; k < rows.length; k += 2) {
      const y = cz + rows[k]; if (y < 0 || y >= N) continue;
      const a = Math.max(0, cx - rows[k + 1]), b = Math.min(N - 1, cx + rows[k + 1]);
      for (let i = y * N + a, e = y * N + b; i <= e; i++) { vis[i] = 1; seen[i] = 1; }
    }
  };
  for (const u of W.units) stamp(u.team, u.x, u.z, u.def.sight);
  for (const b of W.blds) stamp(b.team, b.x, b.z, b.prog >= 1 ? b.def.sight : 3);
  for (const b of W.blds) for (let k = 0; k < b.known.length; k++) if (!b.known[k] && canSee(k, b)) b.known[k] = true;
  for (const tm of W.teams) if (tm.ghosts.length) tm.ghosts = tm.ghosts.filter(g => {
    for (let y = g.iz; y < g.iz + g.d; y++) for (let x = g.ix; x < g.ix + g.w; x++) if (tm.vis[y * N + x]) return false;
    return true;
  });
}

/* ---------- one fixed step ---------- */
function step(dt = RULES.dt) {
  W.time += dt; W.tick++;
  rehash();
  if (W.tick % 6 === 1) stepSight();
  for (let budget = 14000, n = 0; W.pathQ.length && budget > 0 && n < 14; n++) {
    const u = W.pathQ.shift(); u.waiting = false;
    if (u.dead || !u.goal) continue;
    const p = PF.find(u.x, u.z, u.goal.x, u.goal.z, u.def.cls, u.r); budget -= PF.count + 50;
    if (!p || !p.pts.length) { u.gaveUp = true; arrive(u); continue; }
    u.path = p.pts; u.pi = 0; if (!p.reached) { u.goal = { x: p.pts[p.pts.length - 2], z: p.pts[p.pts.length - 1] }; u.short = true; }
  }
  for (const u of W.units) {
    if (u.dead) continue;
    u.px = u.x; u.pz = u.z; u.ph = u.h; u.pth = u.th;
    for (let k = 0; k < u.cd.length; k++) u.cd[k] -= dt;
    u.recoil = Math.max(0, u.recoil - dt * 3.5);
    if (u.venom) { if (u.venom.t < W.time) u.venom = null; else if ((W.tick + u.id) % 10 === 0) { hurt(u, u.venom.dps / 3, u.venom.by, null); if (u.dead) continue; } }
    if (u.def.regen && u.hp < u.maxHp && u.hitT < W.time - 8) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * u.def.regen * dt);
    if (u.def.harvest) stepCollector(u, dt); else stepFighter(u, dt);
    if (!u.dead) moveUnit(u, dt);
  }
  for (const b of W.blds) if (!b.dead) stepBuilding(b, dt);
  for (const s of W.shots) {
    if (s.t && !s.t.dead) { s.tx = s.t.x; s.tz = s.t.z; }
    s.k += dt / s.dur; const k = Math.min(1, s.k), arc = s.kind === 'shell' ? .35 + s.dur * .9 : s.kind === 'tar' ? .5 + s.dur * 1.5 : .25;
    s.px = s.x; s.py = s.y; s.pz = s.z;
    s.x = lerp(s.sx, s.tx, k); s.z = lerp(s.sz, s.tz, k); s.y = lerp(s.sy, s.t && s.t.bld ? 1 : .35, k) + Exact.sin(k * PI) * arc;
    if (s.kind === 'rocket') { const wob = Exact.sin(k * 14 + s.seed * 9) * .12 * (1 - k); s.x += wob; s.y += wob * .6; }
    FX.shotFlies(s, dt);
    if (s.k >= 1) { s.dead = true; FX.impact(s); splash(s.tx, s.tz, s.team, s.w, s.from, s.t); }
  }
  if (W.tick % 30 === 0) {
    // nobody is stuck for good: a base without collectors finds a little money to start again
    for (const t of W.teams) if (!t.out) { if (t.credits < RULES.reliefTo && !W.units.some(u => u.team === t.id && u.def.harvest && !u.dead)) { if (++t.poor > RULES.reliefWait) t.credits += RULES.relief; } else t.poor = 0; }
    const { coal, coal0 } = W.map;
    for (const i of W.coalList) if (coal[i] < coal0[i]) { coal[i] = Math.min(coal0[i], coal[i] + RULES.coalRegen); }
    W.coalDirty = true;
  }
  for (const tm of W.teams) if (tm.camp.q.length && !tm.out) stepMaker(tm.camp, dt);
  for (const b of W.blds) if (b.q.length && b.prog >= 1 && !b.dead) stepMaker(b, dt);
  if (W.calls.length) { for (const c of W.calls) stepCall(c, dt); sweep(W.calls); }
  for (const a of W.ais) a.step(dt);
  sweep(W.units); sweep(W.blds); sweep(W.shots);
  if (!W.demo && W.tick % 15 === 0 && !W.over) {
    for (const tm of W.teams) if (!tm.out && !W.blds.some(b => b.team === tm.id && !b.def.turretB)) eliminate(tm);
  }
}
/* A side with no buildings left is finished: its last units and turrets go with it. */
function eliminate(tm) {
  tm.out = true; tm.outAt = W.time; tm.camp.q = []; tm.camp.ready = null; for (const c of W.calls) if (c.team === tm.id) c.dead = true;
  for (const e of [...W.units, ...W.blds]) if (e.team === tm.id && !e.dead) kill(e, null);
  FX.eliminated(tm.id);
  const alive = W.teams.filter(q => !q.out);
  if (alive.length <= 1) { W.over = { winner: alive.length === 1 ? alive[0].id : -1, time: W.time }; FX.over(W.over); }
}
function sweep(a) { let n = 0; for (let i = 0; i < a.length; i++) if (!a[i].dead) a[n++] = a[i]; a.length = n; }

/* ---------- player orders ----------
   Everything a player can do is one of these small lists, applied here and nowhere else. Offline they
   are applied at once; online they travel to every computer and are applied on the same step.
   They may come from another person's page, so nothing in them is trusted. */
function obey(team, c) {
  const tm = W.teams[team]; if (!tm || tm.out || W.over || !Array.isArray(c)) return;
  const [op, a, b, d, e, g] = c, num = v => typeof v === 'number' && isFinite(v), at = v => clamp(num(v) ? v : 0, 1, W.N - 1);
  const men = () => Array.isArray(a) ? a.map(id => W.byId.get(id)).filter(u => u && u.unit && u.team === team && !u.dead) : [];
  const own = () => { const o = W.byId.get(a); return o && o.bld && o.team === team && !o.dead ? o : null; };
  const known = t => typeof t === 'string' && Object.prototype.hasOwnProperty.call(DEFS, t) && DEFS[t].fac === tm.fac, crew = id => makers(team, DEFS[a].tab).filter(m => id === -1 || m.id === id); // -1 is every building of that sort
  switch (op) {
    case 'move': orderMove(men(), at(b), at(d), e ? 'amove' : 'move', !!g); break;
    case 'hit': { const t = W.byId.get(b); if (t && !t.dead && t.team !== team) orderAttack(men(), t, !!d); break; }
    case 'hunt': { const pack = Array.isArray(b) ? [...new Set(b)].map(id => W.byId.get(id)).filter(t => t && !t.dead && t.team !== team && canSee(team, t)) : []; if (pack.length) orderHunt(men(), pack, !!d); break; }
    case 'dig': men().filter(u => u.def.harvest).forEach((u, k) => setOrder(u, { type: 'harvest', tile: !k && Number.isInteger(b) && b >= 0 && b < W.N * W.N ? b : -1 })); break;
    case 'back': men().filter(u => u.def.harvest).forEach(u => setOrder(u, { type: 'return' })); break;
    case 'stop': men().forEach(u => setOrder(u, { type: 'idle' })); break;
    case 'rally': { const o = own(); if (o && rallies(o)) o.rally = { x: at(b), z: at(d) }; break; }
    case 'fix': { const o = own(); if (o) o.repair = !!b; break; }
    case 'sell': { const o = own(); if (o) sell(o); break; }
    case 'make': if (known(a)) for (const m of crew(d)) for (let n = DEFS[a].bld ? 1 : clamp(b | 0, 1, 5); n > 0 && enqueue(team, a, m) === 'ok'; n--); break;
    case 'drop': if (known(a)) for (const m of crew(b)) cancel(team, a, m); break;
    case 'build': if (known(a) && DEFS[a].bld && Number.isInteger(b) && Number.isInteger(d)) placeBuilding(team, a, b, d, crew(e)[0]); break;
    case 'call': if (typeof a === 'string' && Object.prototype.hasOwnProperty.call(STRATS, a)) callIn(team, a, at(b), at(d)); break;
  }
}
/* buildings whose troops can be sent to a gathering point */
const rallies = b => b.def.makes === 'infantry' || b.def.makes === 'vehicles';
/* A fingerprint of the match: two computers in step always get the same number. */
function checksum() {
  let h = 2166136261 ^ W.tick; const mix = v => { h = Math.imul(h ^ (v | 0), 16777619); h ^= h >>> 13; };
  mix(W.rng.s); mix(W.nextId); mix(W.units.length); mix(W.shots.length);
  for (const u of W.units) { mix(u.id); mix(u.x * 65536); mix(u.z * 65536); mix(u.h * 65536); mix(u.hp * 256); mix(u.cargo * 64); mix((u.tarT + u.rushT + u.leapT + (u.venom ? u.venom.t * 3 + u.venom.dps : 0)) * 1024); }
  for (const b of W.blds) { mix(b.id * 4 + b.face); mix(b.hp * 256); mix(b.th * 65536); mix(b.prog * 65536); if (b.q.length) mix(b.q.length * 65536 + b.q[0].done * 65535); }
  for (const t of W.teams) { mix(t.credits * 256); mix(t.cp * 4096); } for (const c of W.calls) mix(c.t * 65536);
  return h >>> 0;
}

/* ---------- opening position ---------- */
function setupMatch(map, opts = {}) {
  newWorld(map, opts);
  map.starts.forEach((s, team) => {
    spawnBuilding(team, kindOf(team, 'hq'), s.x - 2, s.y - 2, true);
    const a = Exact.atan2(map.N / 2 - s.x, map.N / 2 - s.y);   // everybody faces the middle
    ['rifleman', 'rifleman', 'swordsman', 'swordsman'].forEach((k, i) => {
      const u = spawnUnit(team, kindOf(team, k), s.x + Exact.sin(a) * 4 + Exact.cos(a) * (i - 1.5) * 1.1, s.y + Exact.cos(a) * 4 - Exact.sin(a) * (i - 1.5) * 1.1, a);
      u.home = { x: u.x, z: u.z };
    });
  });
  rehash(); stepSight();
  return W;
}
