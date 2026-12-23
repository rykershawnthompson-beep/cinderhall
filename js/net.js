'use strict';
/* Online battles for two to four people.

   Every computer runs the whole battle itself; only the players' orders travel. The battle is cut into
   turns of a tenth of a second. An order given now is stamped for a turn slightly ahead, and nobody plays
   a turn until they hold everyone's orders for it, so all the battles stay identical (see obey and
   checksum in sim.js). Traffic depends on how much people click, never on how many units they own.

   The channel is a "room", from claude.ai or, on an ordinary website, from open.js: each player keeps one small object that everybody else can see. It
   always holds every order that somebody has not confirmed yet, so a lost message repairs itself with
   the next one. What arrives comes from another person's browser and is checked before use. */

const NETV = 4, TURN = 3, WINDOW = 900, LOST = 10000;                  // the room carries at most 4 KiB per player, and up to three windows can be in it at once
const SQUAD = new Set(['move', 'hit', 'hunt', 'dig', 'back', 'stop']);  // orders that start with a list of units
const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const cleanName = s => String(typeof s === 'string' ? s : '').replace(/[^\p{L}\p{N} '_.-]/gu, '').trim().slice(0, 16) || 'Player';

/* Unit lists are sent as gaps between sorted ids, in pieces small enough for any army; '=' is the same units as last time.
   A hunt has a second list, the enemies in the red box, which goes ahead in '@' pieces. */
function idPieces(list) {
  const out = []; let last = 0, s = ''; for (const i of list.slice().sort((a, b) => a - b)) { const p = (i - last).toString(36); last = i; if (s.length + p.length > 600) { out.push(s); s = ''; } s += (s ? '.' : '') + p; }
  out.push(s); return out;
}
function packOrder(c, again) {
  if (!SQUAD.has(c[0])) return [c]; const hunt = c[0] === 'hunt', out = hunt ? idPieces(c[2]).map(s => ['@', s]) : [], rest = c.slice(hunt ? 3 : 2);
  if (again) { out.push([c[0], '=', ...rest]); return out; } const own = idPieces(c[1]), end = own.pop(); for (const s of own) out.push(['+', s]); out.push([c[0], end, ...rest]); return out;
}
/* The other direction; returns null while more pieces are due. */
function unpackOrder(c, buf) {
  if (!Array.isArray(c)) return null; if (c[0] !== '+' && c[0] !== '@' && !SQUAD.has(c[0])) return c; if (typeof c[1] !== 'string') return null;
  const read = (s, to) => { for (const p of s.split('.')) { const n = parseInt(p, 36); if (n >= 0 && to.ids.length < 20000) to.ids.push(to.last += n); } };
  if (c[0] === '@') { read(c[1], buf.foes); return null; }
  if (c[1] !== '=') { read(c[1], buf); if (c[0] === '+') return null; buf.prev = buf.ids; buf.ids = []; buf.last = 0; }
  const rest = c.slice(2); if (c[0] === 'hunt') { rest.unshift(buf.foes.ids); buf.foes = { ids: [], last: 0 }; } return [c[0], buf.prev.slice(), ...rest];
}

/* ---------- one battle in progress ---------- */
class Match {
  constructor(room, id, seats, me) {
    const now = performance.now(); this.w = W; /* the menu replaces W while the last goodbye is still on its way */ this.room = room; this.id = id; this.me = me; this.turn = 0; this.sub = 0; this.acc = 0; this.delay = 3; this.issued = 2; this.base = 0; this.beat = 0;
    this.todo = []; this.out = []; this.squad = ''; this.win = []; this.sums = new Map(); this.sum = null; this.k = []; this.x = null; this.dead = ''; this.last = now; this.down = -1e9; this.sent = 0; this.stallAt = 0; this.slack = 9; this.slackAt = now; this.tight = 0; this.grownAt = 0;
    this.seats = seats.map((s, i) => ({ i, peer: s.peer || null, name: s.name, human: !!s.peer, have: 2, cmds: new Map(), buf: { ids: [], last: 0, prev: [], foes: { ids: [], last: 0 } }, news: now + 15000, here: now + 15000, ref: null, says: null, sums: new Map(), cut: Infinity, lost: false, accused: 0 }));
    this.publish(now);
  }
  others() { return this.seats.filter(s => s.human && s.i !== this.me && s.cut === Infinity); }
  fresh(now) { return this.others().filter(s => !s.lost && now - s.news < 8000); }
  /* everyone whose confirmation I still wait for before forgetting an order */
  holding(now) { return this.others().filter(s => !s.lost && now - s.news < (this.w.teams[s.i].out ? 8000 : LOST + 2000)); }
  needed(s) { return s.human && this.turn <= s.cut && !this.w.over && !this.w.teams[s.i].out; }
  waitingFor() { return this.seats.filter(s => this.needed(s) && s.have < this.turn); }

  /* a new order replaces any that the same units have not been sent yet, so fast clicking never builds a backlog */
  send(c) {
    const key = SQUAD.has(c[0]) ? c[1].slice().sort((a, b) => a - b).join() : '', adds = c[0] === 'move' ? c[5] : c[0] === 'hit' || c[0] === 'hunt' ? c[3] : 0;
    if (key && !adds) this.todo = this.todo.filter(o => o.key !== key); this.todo.push({ c, key });
  }

  /* stamp waiting orders for the turns ahead */
  issue() {
    const mine = this.seats[this.me];
    while (this.issued < this.turn - 1 + this.delay) {
      this.issued++; const list = []; let left = WINDOW - JSON.stringify(this.win).length;
      for (;;) {
        if (!this.out.length) { const o = this.todo.shift(); if (!o) break; this.out = packOrder(o.c, o.key && o.key === this.squad); if (o.key) this.squad = o.key; }
        const n = JSON.stringify(this.out[0]).length + 12; if (n > left) break; left -= n; list.push(this.out.shift());
      }
      if (list.length) { mine.cmds.set(this.issued, list); this.win.push([this.issued, list]); }
    }
    mine.have = this.issued;
  }
  publish(now) {
    let lo = this.issued; for (const s of this.holding(now)) lo = Math.min(lo, s.says ? s.says.r[this.me] : 2);
    if (lo >= this.base) { this.base = lo + 1; this.win = this.win.filter(e => e[0] > lo); }
    this.sent = now; const M = { i: this.id, n: ++this.beat, t: this.turn, e: this.issued, b: this.base, w: this.win, r: this.seats.map(s => Math.min(s.have, 1e9)) };
    if (this.sum) M.h = this.sum; if (this.x) M.x = this.x; if (this.k.length) M.k = this.k.map(q => q.d);
    this.room.presence({ M }).catch(e => { if (e && e.code === 'invalid_argument') console.error('presence refused', e.message); });
  }

  receive(now) {
    for (const p of this.room.peers()) {
      const s = this.seats.find(q => q.human && q.peer === p.peer && q.i !== this.me); if (!s) continue; s.here = Math.max(now, s.here > now + 1 && !s.says ? s.here : now);
      const m = p.presence && p.presence.M; if (!m || m === s.ref || m.i !== this.id) continue; s.ref = m;
      if (!int(m.t, 0, 1e8) || !int(m.e, 0, this.turn + 400) || !int(m.b, 0, 1e8) || !Array.isArray(m.w) || !Array.isArray(m.r) || m.r.length !== this.seats.length || !m.r.every(v => int(v, 0, 1e9))) continue;
      s.says = m; s.news = s.here = now;
      if (!s.lost && s.cut === Infinity) {
        if (m.b > s.have + 1 && this.needed(s)) { this.fail('gone'); return; }
        for (const e of m.w) if (Array.isArray(e) && int(e[0], s.have + 1, m.e) && Array.isArray(e[1])) s.cmds.set(e[0], e[1]);
        s.have = Math.max(s.have, m.e);
      }
      if (Array.isArray(m.h) && int(m.h[0], 0, 1e8)) { s.sums.set(m.h[0], m.h[1]); if (s.sums.size > 12) s.sums.delete(s.sums.keys().next().value); }
      // how many of my turns did they still have in hand? Too few and they will soon wait for me
      if (!this.w.teams[s.i].out) { const q = m.r[this.me] - m.t + 1; this.slack = Math.min(this.slack, q); if (q <= 0) this.tight++; }
    }
    for (const s of this.others()) for (const [t, h] of s.sums) if (this.sums.has(t)) { if (this.sums.get(t) !== h && !this.w.over) { this.fail('drift'); return; } s.sums.delete(t); }
    if (this.tight >= 2 && now - this.grownAt > 700) { this.delay = Math.min(12, this.delay + 1); this.grownAt = now; this.tight = 0; this.slack = 9; this.slackAt = now; }
    else if (now - this.slackAt > 8000) { if (this.slack >= 2 && this.slack < 9 && !this.tight) this.delay = Math.max(2, this.delay - 1); this.slack = 9; this.slackAt = now; this.tight = 0; }
  }

  /* Someone vanished. Everyone may hold a different last turn of theirs, so the players left first pool
     what they have; the one in the lowest seat then names the last turn that counts. */
  tend(now) {
    if (!this.room.connected()) { this.down = now; if (!this.offAt) this.offAt = now; if (now - this.offAt > 30000) this.fail('gone'); return; } this.offAt = 0;
    for (const o of this.others()) for (const d of (o.says && Array.isArray(o.says.k) ? o.says.k : [])) {
      if (!Array.isArray(d) || !int(d[0], 0, this.seats.length - 1) || !int(d[1], 0, 1e8)) continue; const s = this.seats[d[0]]; if (s.cut !== Infinity || !s.human) continue;
      if (d[0] === this.me) { this.fail('replaced'); return; } this.settle(s, d[1], d[2], now);
    }
    if (now - this.down < 5000) return;
    const live = this.fresh(now); let gone = null;
    for (const s of this.others()) {
      if (this.w.teams[s.i].out || this.w.over) continue;
      if (live.some(o => o !== s && o.says && Array.isArray(o.says.x) && o.says.x[0] === s.i)) { s.accused = s.accused || now; } else s.accused = 0;
      if (now - s.news > LOST || now - s.here > 6000 || (s.accused && now - s.accused > 2500)) s.lost = true; if (s.lost && !gone) gone = s;
    }
    if (!gone) { this.x = null; return; }
    const team = this.fresh(now), low = Math.min(gone.have, ...team.map(o => o.says ? o.says.r[gone.i] : gone.have)), held = () => JSON.stringify([...gone.cmds].filter(e => e[0] > low));
    this.x = [gone.i, gone.have, held()];
    if (Math.min(this.me, ...team.map(o => o.i)) !== this.me || !team.every(o => o.says && Array.isArray(o.says.x) && o.says.x[0] === gone.i && int(o.says.x[1], 0, 1e8))) return;
    let T_ = gone.have; for (const o of team) { T_ = Math.max(T_, o.says.x[1]); this.merge(gone, o.says.x[2]); }
    this.settle(gone, T_, held(), now);
  }
  merge(s, text) { let list = null; try { list = typeof text === 'string' && text.length < 8000 ? JSON.parse(text) : null; } catch (e) { } if (Array.isArray(list)) for (const e of list) if (Array.isArray(e) && int(e[0], 0, 1e8) && Array.isArray(e[1]) && !s.cmds.has(e[0])) s.cmds.set(e[0], e[1]); }
  settle(s, t, list, now) { this.merge(s, list); s.have = t; s.cut = t; this.x = null; this.k.push({ at: now, d: [s.i, t, typeof list === 'string' ? list : '[]'] }); }

  beginTurn() {
    const T_ = this.turn;
    if (T_ % 20 === 0) { const h = checksum(); this.sums.set(T_, h); this.sum = [T_, h]; if (this.sums.size > 40) this.sums.delete(this.sums.keys().next().value); }
    for (const s of this.seats) {
      if (!s.human) continue;
      if (T_ > s.cut) { s.human = false; if (!this.w.teams[s.i].out && !this.w.over) { this.w.ais.push(new Commander(s.i, 'foreman')); Net.left(s); } continue; }
      for (const raw of s.cmds.get(T_) || []) { const c = unpackOrder(raw, s.buf); if (!c) continue; if (c[0] === 'quit') { s.cut = T_; break; } obey(s.i, c); }
      s.cmds.delete(T_ - 80);
    }
    this.turn++; this.issue();
  }

  /* advance to now; called every frame, and by a timer while the page is hidden */
  run() {
    if (this.dead) return; const now = performance.now(), gap = now - this.last; this.last = now; if (gap > 1500) this.down = now; // waking up: let the news arrive before judging anyone
    this.receive(now); if (!this.dead) this.tend(now); if (this.dead) return; for (const q of this.k) if (now - q.at > 12000) q.d[2] = '[]';
    const lead = Math.max(0, ...this.fresh(now).filter(s => !this.w.teams[s.i].out && s.says).map(s => s.says.t - this.turn));
    this.acc += Math.min(gap / 1000, .5) * (lead >= 2 ? Math.min(4, 1 + lead * .3) : 1); let played = false;
    while (this.acc >= RULES.dt) {
      if (!this.sub) { if (this.waitingFor().length) { this.stallAt = this.stallAt || now; this.acc = RULES.dt; break; } this.stallAt = 0; this.beginTurn(); played = true; }
      step(); this.sub = (this.sub + 1) % TURN; this.acc -= RULES.dt; if (performance.now() - now > 32) { this.acc = Math.min(this.acc, RULES.dt); break; }
    }
    if (played || now - this.sent > 200) this.publish(now);
  }
  /* what to tell the player while the battle stands still */
  notice() {
    const now = performance.now(); if (this.offAt && now - this.offAt > 1500) return 'Connection lost. Trying again'; if (!this.stallAt || now - this.stallAt < 1200) return '';
    const w = this.waitingFor(), left = Math.ceil((LOST - (now - Math.min(...w.map(s => s.news)))) / 1000); return w.length ? `Waiting for ${w.map(s => s.name).join(' and ')}` + (left < 7 && left > 0 ? `. The computer takes over in ${left}` : '') : '';
  }
  fail(why) { if (this.dead) return; this.dead = why; Net.failed(why); }

  /* leave on purpose: my last turn says so, and the page stays until everyone has it */
  quit() {
    if (this.dead) return Promise.resolve(); this.dead = 'quit'; const mine = this.seats[this.me], t = ++this.issued; this.win.push([t, [['quit']]]); mine.have = t; const t0 = performance.now();
    if (this.w.over || this.w.teams[this.me].out) return Promise.resolve();
    return new Promise(done => { const tick = () => { const now = performance.now(); this.receive(now); this.publish(now); const f = this.fresh(now); if (now - t0 > 4000 || f.every(s => s.says && s.says.r[this.me] >= t)) done(); else setTimeout(tick, 100); }; tick(); });
  }
}

/* ---------- finding each other ---------- */
const Net = {
  hall: null, room: null, match: null, L: null, host: '', code: '', state: 'idle', note: '', name: '', went: '', since: 0, listed: true,
  get site() { return !window.claude; }, // on an ordinary website anyone can join, by link, by code or from the list

  /* the hall is everyone who has the page open right now */
  async connect() {
    if (this.hall || this.state === 'wait') return; this.state = 'wait'; this.note = ''; Game.lobby(); let r = null;
    try { r = window.claude && window.claude.use ? await window.claude.use('room') : window.localRoom ? window.localRoom() : typeof Open === 'object' ? await Open.start() : null; } catch (e) { console.error(e); }
    if (!r) { this.state = 'none'; Game.lobby(); return; }
    this.hall = r; this.state = 'ready'; r.onPeers(() => { if (!this.room) Game.lobby(); }, e => { this.hall = null; this.state = 'none'; if (this.room && !this.match) this.drop('The connection to the other players was lost.'); Game.lobby(); }); this.clock(); Game.lobby();
  },
  clock() {
    if (this.ticking) return; this.ticking = true; const f = () => this.pulse();
    try { this.worker = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),50)'], { type: 'text/javascript' }))); this.worker.onmessage = f; this.worker.onerror = () => { this.worker = null; setInterval(f, 100); }; } catch (e) { setInterval(f, 100); }
  },
  /* browsers stop drawing hidden pages, but the others still need this player's turns */
  pulse() { const now = performance.now(); if (this.match && !this.match.dead && now - this.match.last > 150) this.match.run(); if (this.room && !this.match && now - this.since > 300) { this.since = now; this.tendLobby(); } },
  self() { const p = this.hall && this.hall.peers().find(q => q.sameTab); return p ? p.peer : ''; },
  mine() { return !!this.room && !!this.host && this.host === this.self(); },
  seeking() { return !!this.room && !this.L; },

  games() {
    if (!this.hall) return []; const out = [];
    for (const p of this.hall.peers()) { const g = p.presence && p.presence.G; if (!g || p.sameTab || p.kind === 'agent' || typeof g.c !== 'string' || !/^[a-z0-9]{8}$/.test(g.c)) continue; out.push({ peer: p.peer, code: g.c, name: cleanName(g.n), have: int(g.p, 1, 4) ? g.p : 1, open: int(g.o, 0, 3) ? g.o : 0, busy: !!g.b, old: g.v !== NETV }); }
    return out;
  },
  async enter(code, host) {
    if (this.joining) return; this.joining = true; this.note = ''; Game.lobby();
    try { this.room = await this.hall.join('g-' + code); } catch (e) { this.joining = false; this.note = 'That game could not be joined. Try again in a moment.'; Game.lobby(); return false; }
    this.joining = false; this.code = code; this.host = host; this.went = ''; this.L = null; this.gone = {}; this.came = performance.now(); this.lkey = ''; this.missed = this.full = 0;
    const r = this.room; this.asks = 0; r.presence({ name: this.name, v: NETV, c: [Game.set.cols[0], 0], f: [Game.set.facs[0], 0], at: 'lobby', M: null, L: null }).catch(() => { }); r.onPeers(() => { if (this.room === r && !this.match) this.tendLobby(); }, () => { if (this.room !== r) return; if (this.match) this.match.fail('gone'); else this.drop('The connection to that game was lost.'); }); return true;
  },
  async open() {
    const me = this.self(); if (!me) { this.note = 'Still connecting. Try again in a moment.'; Game.lobby(); return; }
    const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), v => 'abcdefghjkmnpqrstuvwxyz23456789'[v % 31]).join(''); if (!await this.enter(code, me)) return;
    this.L = { v: NETV, seats: [{ k: 'p', p: me, n: this.name }, { k: 'open' }, { k: 'open' }, { k: 'open' }], cols: Game.set.cols.slice(), facs: Game.set.facs.slice(), size: Game.set.size, land: Game.set.land, clime: Game.set.clime, seed: Game.set.seed, go: '' }; this.share(); Game.lobby();
  },
  async join(g) { if (await this.enter(g.code, g.peer)) Game.lobby(); },
  /* by code or by link: whoever is in there tells which of them is the host */
  codeIn(text) { const m = String(text).toLowerCase().replace(/^.*join-/, '').replace(/[\s-]/g, ''); return /^[a-z0-9]{8}$/.test(m) ? m : ''; },
  async joinCode(text) {
    const code = this.codeIn(text); if (!code) { this.note = 'A game code has eight letters and numbers, like abcd-2345.'; Game.lobby(); return; }
    if (this.room || this.joining) return; if (!this.hall) await this.connect(); if (this.hall && await this.enter(code, '')) Game.lobby();
  },
  spell(code) { return code.slice(0, 4) + '-' + code.slice(4); },
  link() { return this.site && /^http/.test(location.protocol) && window.top === window ? location.origin + location.pathname + '#join-' + this.code : ''; },
  list(on) { this.listed = !!on; if (this.mine()) this.share(); },

  /* host only: tell the room about the seats, and the hall that there is a game */
  share() {
    const L = this.L; this.room.presence({ L: JSON.parse(JSON.stringify(L)) }).catch(() => { }); const c = k => L.seats.filter(s => s.k === k).length;
    this.hall.presence({ G: this.site && !this.listed ? null : { v: NETV, c: this.code, n: this.name, p: c('p'), o: c('open'), b: !!L.go } }).catch(() => { });
  },
  setSeat(i, v) { const L = this.L; if (!this.mine() || !i) return; if (L.seats[i].k === 'p') this.gone[L.seats[i].p] = true; L.seats[i] = LEVELS[v] ? { k: 'ai', l: v } : { k: v === 'open' ? 'open' : 'shut' }; this.share(); Game.lobby(); },
  /* colours: the host decides, the others ask */
  setCol(i, c) { if (!this.room || !this.L) return; if (this.mine()) this.paint(i, c); else this.room.presence({ c: [c, ++this.asks] }).catch(() => { }); Game.lobby(); },
  setFac(i, v) { if (!this.room || !this.L || !has(SIDES_, v)) return; if (this.mine()) { this.L.facs[i] = v; this.share(); } else this.room.presence({ f: [v, ++this.asks] }).catch(() => { }); Game.lobby(); },
  paint(i, c) {
    const L = this.L, j = L.cols.indexOf(c); if (!int(c, 0, PALETTE.length - 1) || j === i || (j >= 0 && L.seats[j].k === 'p')) return; if (j >= 0) L.cols[j] = L.cols[i]; L.cols[i] = c; this.share(); Game.lobby();
  },
  setMap(q) { if (!this.mine()) return; Object.assign(this.L, q); this.share(); Game.lobby(); },
  rename(n) { this.name = cleanName(n); if (this.room) { this.room.presence({ name: this.name }).catch(() => { }); if (this.mine() && this.L) { this.L.seats[0].n = this.name; this.share(); } } },

  readL(L) {
    if (!L || L.v !== NETV || !Array.isArray(L.seats) || L.seats.length !== 4 || !has(SIZES, L.size) || !(L.land === 'random' || has(LANDS, L.land)) || !(L.clime === 'random' || has(CLIMES, L.clime)) || !goodCols(L.cols) || !goodFacs(L.facs) || typeof L.seed !== 'string' || !L.seed || L.seed.length > 24 || typeof L.go !== 'string') return null;
    const seats = L.seats.map(s => s && s.k === 'p' && typeof s.p === 'string' ? { k: 'p', p: s.p, n: cleanName(s.n), away: !!s.away } : s && s.k === 'ai' && has(LEVELS, s.l) ? { k: 'ai', l: s.l } : { k: s && s.k === 'open' ? 'open' : 'shut' }); return { v: NETV, seats, cols: L.cols.slice(), facs: L.facs.slice(), size: L.size, land: L.land, clime: L.clime, seed: L.seed, go: L.go };
  },
  tendLobby() {
    if (!this.room || this.match) return; const now = performance.now(), peers = this.room.peers(), me = this.self();
    if (this.mine()) {
      const L = this.L; if (!L) return; let changed = false; const by = new Map(peers.map(p => [p.peer, p]));
      L.seats.forEach((s, i) => {
        if (!i || s.k !== 'p') return; const p = by.get(s.p); if (!p) { if (!s.miss) { s.miss = now; changed = true; } if (now - s.miss > 4000) { L.seats[i] = { k: 'open' }; changed = true; } return; } if (s.miss) { s.miss = 0; changed = true; }
        const n = cleanName(p.presence.name), away = p.presence.at !== 'lobby'; if (n !== s.n || away !== !!s.away) { s.n = n; s.away = away; changed = true; }
        const c = p.presence.c; if (Array.isArray(c) && int(c[1], 0, 1e6) && s.ask !== c[1]) { s.ask = c[1]; this.paint(i, c[0]); }
        const f = p.presence.f; if (Array.isArray(f) && int(f[1], 0, 1e6) && s.askF !== f[1]) { s.askF = f[1]; if (typeof f[0] === 'string' && has(SIDES_, f[0])) { L.facs[i] = f[0]; changed = true; } }
      });
      for (const p of peers) { if (p.peer === me || p.kind === 'agent' || this.gone[p.peer] || p.presence.v !== NETV || L.seats.some(s => s.p === p.peer)) continue; const i = L.seats.findIndex(s => s.k === 'open'); if (i > 0) { L.seats[i] = { k: 'p', p: p.peer, n: cleanName(p.presence.name) }; changed = true; Sound.ui('ready', .6); } }
      if (changed) { this.share(); Game.lobby(); } return;
    }
    if (!this.host) {
      const q = peers.find(p => { const s = p.peer !== me && p.presence.L && p.presence.L.seats; return Array.isArray(s) && s[0] && s[0].p === p.peer; });
      if (q) { this.host = q.peer; this.came = now; } else { if (now - this.came > 9000) this.drop('No open game has that code. Check it, or ask for a new link. If the game was updated, both of you need to reload the page.'); return; }
    }
    const h = peers.find(p => p.peer === this.host); if (!h) { if (now - this.came > 6000) { this.missed = this.missed || now; if (now - this.missed > 4000) this.drop('The host closed that game.'); } return; } this.missed = 0;
    const L = this.readL(h.presence.L); if (!L) return; const seated = L.seats.some(s => s.p === me);
    if (!seated && !this.L) { if (L.go) { this.drop('That battle has already started. Join again when it is over.'); return; } if (!L.seats.some(s => s.k === 'open')) { this.full = this.full || now; if (now - this.full > 3000) this.drop('That game is full.'); return; } } this.full = 0;
    if (this.L && this.L.seats.some(s => s.p === me) && !seated) { this.drop('The host gave your seat away.'); return; }
    const key = JSON.stringify(L); if (key !== this.lkey) { this.lkey = key; this.L = L; Game.lobby(); } if (L.go && L.go !== this.went && seated) this.begin();
  },
  ready() { const p = this.L ? this.L.seats.filter(s => s.k === 'p') : []; return p.length >= 2 && !p.some(s => s.away || s.miss); },
  launch() { if (!this.mine() || !this.ready()) return; this.L.go = this.code + '-' + Math.random().toString(36).slice(2, 8); this.share(); this.begin(); },
  begin() {
    const L = this.L, me = this.self(), seats = L.seats.map((s, row) => ({ col: L.cols[row], fac: L.facs[row], peer: s.k === 'p' ? s.p : null, name: s.n, ai: s.k === 'ai' ? s.l : null })).filter(s => s.peer || s.ai); this.went = L.go; this.room.presence({ at: 'battle' }).catch(() => { });
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
    Game.start({ me: seats.findIndex(s => s.peer === me), seats, seed: L.seed, size: L.size, land: L.land, clime: L.clime, net: true }); this.match = new Match(this.room, L.go, seats, ME);
  },
  left(s) { UI.say(`${s.name} left. The computer commands their side now`, 'bad'); Sound.ui('telegraph', 1); },
  failed(why) { Game.broken(why); },

  /* after a battle: back to the same table, or out of the game altogether */
  rest() {
    this.match = null; if (!this.room) return; this.room.presence({ at: 'lobby' }).catch(() => { }); this.came = performance.now() - 5000;
    if (this.mine()) { this.L.go = ''; this.L.seed = newName(); this.share(); } else { this.lkey = ''; } this.tendLobby();
  },
  async leave() {
    const room = this.room, m = this.match; this.room = null; this.match = null; this.L = null; if (this.hall) this.hall.presence({ G: null }).catch(() => { }); if (m) await m.quit(); if (room) { if (this.room === room) return; room.leave().catch(() => { }); }
  },
  drop(text) { this.leave(); this.note = text; Game.lobby(); },
};
