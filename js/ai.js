'use strict';
/* The rival commander. It plays through the same functions as the player (enqueue, place, order),
   sees only what its own units see, and earns its own coal. Difficulty changes pace, not rules,
   except the income multiplier listed in LEVELS. */

class Commander {
  constructor(team, levelKey) {
    this.team = team; this.L = LEVELS[levelKey]; this.tm = W.teams[team];
    this.tm.income = this.L.income; this.tm.buildRate = this.L.build;
    this.t = 1 + team * .2; this.wave = 0; this.nextWave = this.L.firstAttack; this.squad = new Set(); this.raiders = new Set();
    const at = i => ({ x: W.map.starts[i].x, z: W.map.starts[i].y, id: i });
    this.home = at(team); this.rivals = W.teams.filter(q => q.id !== team).map(q => at(q.id)); this.foe = this.rivals[0];
    const a = Exact.atan2(W.N / 2 - this.home.x, W.N / 2 - this.home.z); this.dir = a;
    this.rally = nearestPass(this.home.x + Exact.sin(a) * 9, this.home.z + Exact.cos(a) * 9, 7) || this.home;
    this.scouted = 0; this.lastDefence = -99; this.raidAt = this.L.firstAttack * .75; this.foeMix = { flesh: 1, plate: 0, light: 0, heavy: 0 };
  }
  /* pick the next victim: mostly by distance, partly by weakness, partly by grudge and luck */
  chooseFoe() {
    const live = this.rivals.filter(r => !W.teams[r.id].out); if (!live.length) return;
    const near = Math.min(...live.map(r => hyp(r.x - this.home.x, r.z - this.home.z)));
    let best = null, bs = 1e9;
    for (const r of live) {
      const known = W.blds.filter(b => b.team === r.id && b.known[this.team] && !b.dead), guns = known.filter(b => b.def.turretB).length;
      const h = this.tm.lastHit, grudge = h && h.by.team === r.id && W.time - h.time < 90 ? 10 : 0, dying = !countB(r.id, 'factory') && !countB(r.id, 'barracks') && W.time > 240 ? 30 : 0; // finish off a broken rival
      const s = (hyp(r.x - this.home.x, r.z - this.home.z) - near) * .5 + guns * 2 - grudge - dying + W.rng.next() * 26; if (s < bs) { bs = s; best = r; }
    }
    this.foe = best;
  }
  mine() { return W.blds.filter(b => b.team === this.team && !b.dead); }
  army() { return W.units.filter(u => u.team === this.team && !u.dead && u.def.weapons.length); }

  step(dt) {
    if (this.tm.out || W.over) return;
    this.t -= dt; if (this.t > 0) return;
    this.t = this.L.think * W.rng.range(.85, 1.15);
    this.watch(); this.economy(); this.placeReady(); this.recruit(); this.defend(); this.attack(); this.dodge(); this.powers(); this.upkeep();
  }

  /* remember what the opponent fields, to pick counters */
  watch() {
    const m = this.foeMix;
    for (const k in m) m[k] *= .97;
    for (const u of W.units) if (u.team !== this.team && canSee(this.team, u)) m[u.def.armor] += u.def.cost / 8000;
  }

  /* what to build next */
  wants() {
    const c = k => countB(this.team, k) + pendingB(this.team, k), T_ = W.time, L = this.L;
    if (!c('hq')) return 'hq';
    if (!c('refinery')) return 'refinery';
    if (!c('barracks')) return 'barracks';
    if (!c('factory')) return 'factory';
    const guns = c('gatling') + c('bombard'), due = Math.min(L.turrets, Math.floor(T_ / 75));
    if (guns < Math.min(due, 2)) return c('gatling') <= c('bombard') ? 'gatling' : 'bombard';
    if (c('refinery') < 2 && T_ > 150 / L.build) return 'refinery';
    if (c('refinery') < 4 && T_ > 200 && this.dry()) return 'refinery';
    // more yards once the coal is coming in: each one is another queue
    if (L.grow && c('refinery') > 1 && this.haulers() > 2) {
      const full = tab => makers(this.team, tab).every(m => m.q.length), at = (n, t) => T_ * L.grow > t + n * 210, purse = this.tm.credits > L.purse; // coal, not queues, is the usual limit: grow only when money piles up
      if (purse && full('infantry') && c('barracks') < L.yards && at(c('barracks') - 1, 250)) return 'barracks';
      if (purse && full('vehicles') && c('factory') < L.yards && at(c('factory') - 1, 340)) return 'factory';
      if (purse && c('crane') < L.cranes && at(c('crane'), 420)) return 'crane';
    }
    if (guns < due) return c('gatling') <= c('bombard') ? 'gatling' : 'bombard';
    if (this.tm.credits > 3500 && c('factory') < 2 && L.build >= 1) return 'factory';
    if (this.tm.credits > 3500 && c('barracks') < 2) return 'barracks';
    if (this.tm.credits > 6000 && c('refinery') < 3) return 'refinery';
    if (this.tm.credits > 7000 && guns < L.turrets + 4) return 'bombard';
    if (this.tm.credits > 9000 && c('factory') < 4) return 'factory';
    return null;
  }
  haulers() { return W.units.filter(u => u.team === this.team && u.def.harvest && !u.dead).length; }
  economy() {
    const crews = makers(this.team, 'works'); let busy = crews.filter(m => m.ready || m.q.length).length;
    for (const m of crews) if (!m.ready && !m.q.length && (!busy || this.tm.credits > 1200)) { const k = this.wants(); if (!k || enqueue(this.team, kindOf(this.team, k), m) !== 'ok') break; busy++; } // a second site only when there is money for it
    const col = W.units.filter(u => u.team === this.team && u.def.harvest && !u.dead).length, pits = makers(this.team, 'coal'), queued = pits.reduce((n, m) => n + m.q.length, 0);
    const goal = Math.min(this.L.collectors, countB(this.team, 'refinery') * 2 + 1);
    if (col + queued < goal && !queued && pits.length && (col < 2 || owns(this.team, 'factory') || W.time > 120)) enqueue(this.team, kindOf(this.team, 'collector'), pits[W.rng.next() * pits.length | 0]);
  }
  placeReady() {
    for (const m of makers(this.team, 'works')) {
      const k = m.ready; if (!k) continue; const s = this.spot(k);
      if (s) placeBuilding(this.team, k, s.x, s.y, m); else if ((this.misplaced = (this.misplaced || 0) + 1) > 12) { this.misplaced = 0; cancel(this.team, k, m); }
      return; // one spot per thought: looking for it is the costly part
    }
  }
  /* score every legal position near the base for the job at hand */
  spot(type) {
    const d = BUILDINGS[type], N = W.N, h = this.home, list = [], dock = d.role === 'refinery'; let left = 40;
    const coal = dock ? this.coalTarget() : null, guns = this.mine().filter(b => b.def.turretB);
    const R = dock ? 24 : 17;
    for (let y = Math.max(2, Math.floor(h.z - R)); y < Math.min(N - 2, h.z + R); y++) for (let x = Math.max(2, Math.floor(h.x - R)); x < Math.min(N - 2, h.x + R); x++) {
      const i = y * N + x; if (W.map.t[i] !== T.GROUND || W.occ[i]) continue;
      const cx = x + d.w / 2, cz = y + d.h / 2; let s;
      if (coal) s = hyp(cx - coal.x, cz - coal.z) * 1.1 + hyp(cx - h.x, cz - h.z) * .15;
      else if (d.turretB) {
        const px = h.x + Exact.sin(this.dir) * 8.5, pz = h.z + Exact.cos(this.dir) * 8.5;
        s = hyp(cx - px, cz - pz); for (const g of guns) s += Math.max(0, 6 - hyp(g.x - cx, g.z - cz)) * 2.2;
      } else s = hyp(cx - h.x, cz - h.z) + 2.5 * Exact.cos(angDiff(this.dir, Exact.atan2(cx - h.x, cz - h.z)));
      list.push({ x, y, s: s + W.rng.next() * .8 });
    }
    // best first, so the costly questions are only asked about spots that could win
    list.sort((a, b) => a.s - b.s);
    for (const { x, y } of list) {
      if (!placeCheck(this.team, type, x, y).ok || (dock && !this.roomy(x, y, d, 0, true))) continue; if (dock && --left < 0) break;
      if (this.roomy(x, y, d, dock ? faceCoal(x, y, d.w, d.h) : 0)) return { x, y };
    }
    return null;
  }
  /* leave a lane around everything, and a deeper apron in front of doors and docks */
  roomy(x, y, d, face, rough) {
    const N = W.N, fx = FACE_X[face], fz = FACE_Z[face], more = d.turretB || rough ? 0 : 2;
    for (let b = y - 1 + Math.min(0, fz) * more; b <= y + d.h + Math.max(0, fz) * more; b++) for (let a = x - 1 + Math.min(0, fx) * more; a <= x + d.w + Math.max(0, fx) * more; a++) {
      if (a < 1 || b < 1 || a >= N - 1 || b >= N - 1) return false;
      const i = b * N + a; if (W.occ[i]) return false;
      if (!rough && !d.turretB && !(W.pass[i] & 2) && (fz > 0 ? b >= y + d.h : fz < 0 ? b < y : fx > 0 ? a >= x + d.w : a < x)) return false;
    }
    for (const o of W.blds) if (o.team === this.team && (d.turretB || !o.def.turretB)) { // three tiles in front of the others stay open
      const X = FACE_X[o.face], Z = FACE_Z[o.face], x0 = X > 0 ? o.ix + o.w : X < 0 ? o.ix - 3 : o.ix, z0 = Z > 0 ? o.iz + o.d : Z < 0 ? o.iz - 3 : o.iz;
      if (x < x0 + (X ? 3 : o.w) && x + d.w > x0 && y < z0 + (Z ? 3 : o.d) && y + d.h > z0) return false;
    }
    return true;
  }
  coalTarget() {
    let best = null, bs = 1e9; const refs = this.mine().filter(b => b.def.role === 'refinery');
    for (const f of W.map.fields) {
      const x = f.x + .5, z = f.y + .5; let s = hyp(x - this.home.x, z - this.home.z);
      for (const r of refs) if (hyp(r.x - x, r.z - z) < 9) s += 14;
      if (this.coalLeft(f) < 2500) s += 40;
      if (s < bs) { bs = s; best = { x, z }; }
    }
    return best;
  }

  coalLeft(f) { const N = W.N; let s = 0; for (let y = Math.max(0, f.y - 6); y <= Math.min(N - 1, f.y + 6); y++) for (let x = Math.max(0, f.x - 6); x <= Math.min(N - 1, f.x + 6); x++) s += W.map.coal[y * N + x]; return s; }
  /* true when no refinery stands near coal worth digging */
  dry() { const refs = this.mine().filter(b => b.def.role === 'refinery'); return !W.map.fields.some(f => refs.some(r => hyp(r.x - f.x, r.z - f.y) < 11) && this.coalLeft(f) > 2500); }

  recruit() {
    const m = this.foeMix, need = this.wants(), saving = need && ['refinery', 'factory', 'barracks', 'hq'].includes(need) && this.tm.credits < 900;
    if (saving && this.army().length > 4 || W.time > 120 && !this.haulers() && this.tm.credits < 2500 && this.army().length > 2) return; /* without collectors every coin goes into getting one */ const make = (b, w) => enqueue(this.team, kindOf(this.team, this.draw(w)), b), rot = this.tm.fac === 'rot';
    for (const b of makers(this.team, 'infantry')) if (b.q.length < 2 && this.tm.credits > 300 + b.q.length * 300)
      make(b, rot ? { swordsman: 1.5 + m.flesh * .6 + m.plate * .3, rifleman: 1.3 + m.flesh * .6 + m.plate * .4, trooper: owns(this.team, 'factory') ? 1 + m.heavy * 1.3 + m.light : 0 } : { swordsman: 1.4 + m.flesh * .5, rifleman: 1.5 + m.flesh * .8, trooper: owns(this.team, 'factory') ? 1 + m.heavy * 2.2 + m.light * .8 : 0 });
    const late = W.time > 260 || this.tm.credits > 3500;
    for (const b of makers(this.team, 'vehicles')) if (b.q.length < 2 && this.tm.credits > 500 + b.q.length * 500)
      make(b, rot ? { bike: 1.4 + m.flesh * .6 + m.light * .4, tank: 1.5 + m.light * .5 + m.heavy * 2.2, mech: late ? .8 + m.flesh * 1.3 + m.plate * .8 : 0 } : { bike: 1.2 + m.flesh * .7, tank: 2 + m.light + m.heavy * .8, mech: late ? 1.1 + m.flesh * .3 : 0 });
  }
  /* step out of bombs and smog, if this commander is quick enough to notice */
  dodge() {
    for (const c of W.calls) {
      if (c.team === this.team || c.def.crew || this.seenCall === c.id) continue; this.seenCall = c.id; if (W.rng.next() > this.L.nerve) continue;
      for (const u of this.army()) if (hyp(u.x - c.x, u.z - c.z) < c.def.r + .6 && !u.leap) { const a = Exact.atan2(u.x - c.x, u.z - c.z + .01), p = nearestPass(c.x + Exact.sin(a) * (c.def.r + 1.6), c.z + Exact.cos(a) * (c.def.r + 1.6), PASS[u.def.cls], 3); if (p) setOrder(u, { type: 'move', x: p.x, z: p.z }); }
    }
  }
  /* stratagems: bombs on a crowd worth hitting, soldiers where a fight is going on */
  powers() {
    const tm = this.tm; if (tm.cp < 1 || W.time < (this.nextCall || 0)) return; const calls = FACTIONS[tm.fac].calls.map(k => STRATS[k]), key = i => FACTIONS[tm.fac].calls[i], big = calls[1], small = calls[0];
    this.nextCall = W.time + 3 / this.L.nerve;
    if (tm.cp >= big.cost) {
      let best = null, bs = 1500; const seen = W.units.filter(u => u.team !== this.team && canSee(this.team, u)), walls = W.blds.filter(b => b.team !== this.team && canSee(this.team, b));
      for (const c of [...seen, ...walls].slice(0, 60)) { let s = 0; for (const u of seen) if (hyp(u.x - c.x, u.z - c.z) < big.r) s += u.def.cost * Math.min(1, u.hp / u.maxHp + .3) * (u.sp > .5 ? .6 : 1); for (const b of walls) if (hyp(b.x - c.x, b.z - c.z) < big.r + .8) s += b.def.cost * .45; if (s > bs) { bs = s; best = c; } }
      if (best && W.rng.next() < this.L.nerve) { callIn(this.team, key(1), best.x, best.z); return; }
    }
    const spare = tm.cp >= big.cost + small.cost || W.rng.next() < .25 * this.L.nerve; if (!spare) return; // mostly saves up for the big one
    const men = this.army().filter(u => u.tgt), h = tm.lastHit, home = h && W.time - h.time < 4 && this.mine().some(b => hyp(b.x - h.x, b.z - h.z) < 11) ? h : null, p = home || men[0];
    if (p) callIn(this.team, key(0), p.x, p.z);
  }
  draw(w) { let s = 0; for (const k in w) s += w[k]; let r = W.rng.next() * s; for (const k in w) { r -= w[k]; if (r <= 0) return k; } return Object.keys(w)[0]; }

  defend() {
    const h = this.tm.lastHit; if (!h || W.time - h.time > 3 || W.time - this.lastDefence < 2.5) return;
    const near = this.mine().some(b => hyp(b.x - h.x, b.z - h.z) < 13); if (!near) return;
    this.lastDefence = W.time;
    const by = h.by, x = by && !by.dead ? by.x : h.x, z = by && !by.dead ? by.z : h.z;
    const men = this.army().filter(u => !u.tgt && !this.raiders.has(u.id) && (!this.squad.has(u.id) || hyp(u.x - this.home.x, u.z - this.home.z) < 26));
    if (men.length) orderMove(men, x, z, 'amove');
  }

  knownTarget(from) {
    let best = null, bs = 1e9;
    for (const b of W.blds) if (b.team !== this.team && b.known[this.team] && !b.dead) {
      const s = hyp(b.x - from.x, b.z - from.z) + (b.def.turretB ? 6 : 0) - (b.def.role === 'refinery' ? 5 : 0) + (b.team === this.foe.id ? 0 : 30);
      if (s < bs) { bs = s; best = b; }
    }
    return best;
  }
  attack() {
    const army = this.army(), L = this.L;
    const alive = new Set(army.map(u => u.id));
    for (const s of [this.squad, this.raiders]) for (const id of s) if (!alive.has(id)) s.delete(id);
    const reserve = army.filter(u => !this.squad.has(u.id) && !this.raiders.has(u.id));

    // reserves gather in front of the base
    const loose = reserve.filter(u => u.order.type === 'idle' && !u.tgt && hyp(u.x - this.rally.x, u.z - this.rally.z) > 6);
    if (loose.length) orderMove(loose, this.rally.x, this.rally.z, 'amove');

    // fast raids on collectors
    if (L.harass && W.time > this.raidAt) {
      const bikes = reserve.filter(u => u.def.role === 'bike');
      if (bikes.length >= 2) {
        if (!this.squad.size) this.chooseFoe();
        const f = W.map.fields.filter(f => hyp(f.x - this.foe.x, f.y - this.foe.z) < 32), p = f[Math.floor(W.rng.next() * f.length)] || { x: this.foe.x, y: this.foe.z };
        bikes.forEach(b => this.raiders.add(b.id)); orderMove(bikes, p.x + .5, p.y + .5, 'amove'); this.raidAt = W.time + L.gap * 1.2;
      }
    }
    for (const u of army) if (this.raiders.has(u.id) && u.order.type === 'idle' && !u.tgt) {
      const prey = W.units.find(v => v.team !== this.team && v.def.harvest && canSee(this.team, v));
      if (prey) orderAttack([u], prey); else { this.raiders.delete(u.id); }
    }

    // the main assault
    const strength = reserve.reduce((s, u) => s + u.def.cost / 400, 0), need = L.wave + this.wave * L.waveGrow;
    if (!this.squad.size && W.time > this.nextWave && (strength >= need || W.time > this.nextWave + L.gap * 1.5 && reserve.length > 3)) {
      this.chooseFoe(); reserve.forEach(u => this.squad.add(u.id)); this.wave++; this.regroup = 0; this.start = this.value(reserve);
      const t = this.knownTarget(this.home) || { x: this.foe.x, z: this.foe.z };
      this.march(reserve, t);
    }
    if (this.squad.size) {
      if (W.teams[this.foe.id].out) this.chooseFoe();
      const men = army.filter(u => this.squad.has(u.id));
      if (!men.length || this.value(men) < this.start * .22) {
        this.nextWave = W.time + L.gap; if (men.length) orderMove(men, this.rally.x, this.rally.z, 'move'); this.squad.clear(); return;
      }
      const idle = men.filter(u => u.order.type === 'idle' && !u.tgt);
      if (idle.length > men.length * .5) {
        const c = men[0], t = this.knownTarget(c);
        if (t) this.march(men, t);
        else { // nothing known: sweep the enemy start, then every coal field
          const spots = [this.foe, ...this.rivals.filter(r => !W.teams[r.id].out), ...W.map.fields.map(f => ({ x: f.x, z: f.y }))], s = spots[this.regroup++ % spots.length]; this.march(men, s);
        }
      }
    }
  }
  value(list) { return list.reduce((s, u) => s + u.def.cost * u.hp / u.maxHp, 0); }
  march(men, t) {
    const p = nearestPass(t.x, t.z, 2, 8) || t, slow = Math.min(...men.map(u => u.def.speed));
    orderMove(men, p.x, p.z, 'amove', false, slow * 1.2);
  }

  upkeep() {
    for (const b of this.mine()) if (!b.repair && b.hp < b.maxHp * .75 && b.hitT < W.time - 2 && this.tm.credits > 400) b.repair = true;
    for (const b of this.mine()) if (rallies(b) && !b.rally) b.rally = { x: this.rally.x, z: this.rally.z };
  }
}
