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
    this.watch(); this.economy(); this.placeReady(); this.recruit(); this.defend(); this.attack(); this.upkeep();
  }

  /* remember what the opponent fields, to pick counters */
  watch() {
    const m = this.foeMix;
    for (const k in m) m[k] *= .97;
    for (const u of W.units) if (u.team !== this.team && canSee(this.team, u)) m[u.def.armor] += u.def.cost / 8000;
  }

  /* what to build next */
  wants() {
    const c = k => countB(this.team, k), T_ = W.time, L = this.L;
    if (!c('hq')) return 'hq';
    if (!c('refinery')) return 'refinery';
    if (!c('barracks')) return 'barracks';
    if (!c('factory')) return 'factory';
    const guns = c('gatling') + c('bombard'), due = Math.min(L.turrets, Math.floor(T_ / 75));
    if (guns < Math.min(due, 2)) return c('gatling') <= c('bombard') ? 'gatling' : 'bombard';
    if (c('refinery') < 2 && T_ > 150 / L.build) return 'refinery';
    if (c('refinery') < 4 && T_ > 200 && this.dry()) return 'refinery';
    if (guns < due) return c('gatling') <= c('bombard') ? 'gatling' : 'bombard';
    if (this.tm.credits > 3500 && c('factory') < 2 && L.build >= 1) return 'factory';
    if (this.tm.credits > 3500 && c('barracks') < 2) return 'barracks';
    if (this.tm.credits > 6000 && c('refinery') < 3) return 'refinery';
    if (this.tm.credits > 7000 && guns < L.turrets + 4) return 'bombard';
    if (this.tm.credits > 9000 && c('factory') < 4) return 'factory';
    return null;
  }
  economy() {
    if (!this.tm.ready && !this.tm.q.works.length) { const k = this.wants(); if (k) enqueue(this.team, k); }
    const col = W.units.filter(u => u.team === this.team && u.def.harvest && !u.dead).length;
    const queued = this.tm.q.vehicles.filter(i => i.type === 'collector').length;
    const goal = Math.min(this.L.collectors, countB(this.team, 'refinery') * 2 + 1);
    if (col + queued < goal && !queued && owns(this.team, 'factory')) {
      if (enqueue(this.team, 'collector') === 'ok') { const q = this.tm.q.vehicles; if (q.length > 1 && q[0].done < .5) q.unshift(q.pop()); }
    }
  }
  placeReady() {
    const k = this.tm.ready; if (!k) return;
    const s = this.spot(k);
    if (s) placeBuilding(this.team, k, s.x, s.y); else if ((this.misplaced = (this.misplaced || 0) + 1) > 12) { this.misplaced = 0; cancel(this.team, k); }
  }
  /* score every legal position near the base for the job at hand */
  spot(type) {
    const d = BUILDINGS[type], N = W.N, h = this.home, list = [], dock = type === 'refinery'; let left = 40;
    const coal = type === 'refinery' ? this.coalTarget() : null, guns = this.mine().filter(b => b.def.turretB);
    const R = type === 'refinery' ? 24 : 17;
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
    let best = null, bs = 1e9; const refs = this.mine().filter(b => b.type === 'refinery');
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
  dry() { const refs = this.mine().filter(b => b.type === 'refinery'); return !W.map.fields.some(f => refs.some(r => hyp(r.x - f.x, r.z - f.y) < 11) && this.coalLeft(f) > 2500); }

  recruit() {
    const q = this.tm.q, m = this.foeMix, saving = this.wants() && ['refinery', 'factory', 'barracks', 'hq'].includes(this.wants()) && this.tm.credits < 900;
    if (saving && this.army().length > 4) return;
    if (owns(this.team, 'barracks') && q.infantry.length < 2 && this.tm.credits > 300) {
      const w = { swordsman: 1.2 + m.flesh * .5, rifleman: 1.5 + m.flesh * .8, trooper: owns(this.team, 'factory') ? 1 + m.heavy * 2.2 + m.light * .8 : 0 };
      enqueue(this.team, this.draw(w));
    }
    if (owns(this.team, 'factory') && q.vehicles.length < 2 && this.tm.credits > 500) {
      const late = W.time > 260 || this.tm.credits > 3500;
      enqueue(this.team, this.draw({ bike: 1 + m.flesh * .7, tank: 2 + m.light + m.heavy * .8, mech: late ? 1.1 + m.flesh * .3 : 0 }));
    }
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
      const s = hyp(b.x - from.x, b.z - from.z) + (b.def.turretB ? 6 : 0) - (b.type === 'refinery' ? 5 : 0) + (b.team === this.foe.id ? 0 : 30);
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
      const bikes = reserve.filter(u => u.type === 'bike');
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
    for (const b of this.mine()) if (b.def.makes && !b.rally) b.rally = { x: this.rally.x, z: this.rally.z };
  }
}
