'use strict';
/* Input, sidebar, minimap and overlays. Nothing here changes the battle directly: every order goes through issue(). */
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let ME = 0;                                               // which side this screen plays
const issue = c => Net.match ? Net.match.send(c) : obey(ME, c), idsOf = L => L.map(u => u.id), r2 = v => Math.round(v * 100) / 100;
const KEYS = [
  ['W A S D', 'Move the view. Arrow keys, the screen edge and middle drag work too. Mouse wheel zooms'],
  ['Left click', 'Select. Drag to box-select, double-click for all of one kind on screen'],
  ['Shift + click', 'Add to or remove from the selection'],
  ['Q', 'Select your whole army'],
  ['Right-click drag', 'Red box: your selected troops attack the enemies inside, each one taking the target it can kill fastest'],
  ['Right click', 'Move, attack, dig coal, or set a gathering point'],
  ['Shift + right click', 'Queue the order after the current one'],
  ['F, then click', 'Attack-move: advance and fight everything on the way'],
  ['G', 'Stop'],
  ['Alt or Ctrl + 1 to 9', 'Make a control group. Press the number to select it, twice to jump to it'],
  ['E, R, T', 'Works, Infantry and Vehicles tabs. Z X C V B N builds from the open tab'],
  ['Right click a card', 'Cancel that item for a refund. Shift + click queues five'],
  ['H, Space', 'Jump to headquarters, or to the last event'],
  ['Y, U', 'Repair or sell a building'],
  ['Touch', 'Drag to scroll, pinch to zoom, tap to select or order, hold then drag to box-select'],
];
const CURSORS = (() => {
  const svg = (b, x, y) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'>${b}</svg>`)}") ${x} ${y}, `;
  const ring = c => `<g fill='none' stroke='#14100a' stroke-width='5'><circle cx='16' cy='16' r='9'/><path d='M16 1v9M16 22v9M1 16h9M22 16h9'/></g><g fill='none' stroke='${c}' stroke-width='2.4'><circle cx='16' cy='16' r='9'/><path d='M16 2v8M16 22v8M2 16h8M22 16h8'/></g>`;
  return {
    base: svg(`<path d='M3 2l20 11-9 2.5L9.500 24z' fill='#e6bd6c' stroke='#1c140a' stroke-width='2' stroke-linejoin='round'/>`, 3, 2) + 'default',
    pick: svg(`<g fill='none' stroke='#14100a' stroke-width='5'><path d='M4 11V4h7M21 4h7v7M28 21v7h-7M11 28H4v-7'/></g><g fill='none' stroke='#8ff0d5' stroke-width='2.4'><path d='M4 11V4h7M21 4h7v7M28 21v7h-7M11 28H4v-7'/></g>`, 16, 16) + 'pointer',
    foe: svg(ring('#ff6a4d'), 16, 16) + 'crosshair', go: svg(`<g fill='#8ff0d5' stroke='#14100a' stroke-width='1.600'><path d='M16 13l-5-9h10zM16 19l5 9H11zM13 16l-9 5V11zM19 16l9-5v10z'/></g>`, 16, 16) + 'move',
    dig: svg(`<path d='M5 27L20 12M9 7c8-3 14 2 16 12' fill='none' stroke='#14100a' stroke-width='6' stroke-linecap='round'/><path d='M5 27L20 12M9 7c8-3 14 2 16 12' fill='none' stroke='#f3c873' stroke-width='3' stroke-linecap='round'/>`, 16, 16) + 'cell',
    fix: svg(`<path d='M6 26L18 14a6 6 0 117-7l-4 4 1 3 3 1' fill='none' stroke='#14100a' stroke-width='6'/><path d='M6 26L18 14a6 6 0 117-7' fill='none' stroke='#8ff0d5' stroke-width='3'/>`, 8, 24) + 'help', no: 'not-allowed',
  };
})();

const UI = {
  sel: [], groups: {}, tab: 'works', mode: null, placing: null, mouse: { x: 0, y: 0, in: false }, drag: null, keys: new Set(), pings: [], paused: true, speed: 1, shown: 0, hover: null, last: null, hud: 0, mapT: 0, baseT: 0, alarms: {}, art: {},

  init() {
    this.over = $('over'); this.g2 = this.over.getContext('2d'); this.mini = $('mini'); this.mg = this.mini.getContext('2d'); this.base = document.createElement('canvas'); this.fogC = document.createElement('canvas');
    $('odo').innerHTML = Array(6).fill(`<span><i>${[...'0123456789'].map(d => `<u>${d}</u>`).join('')}</i></span>`).join('');
    const keys = KEYS.map(k => `<b>${k[0]}</b><span>${k[1]}</span>`).join(''); $('keys').innerHTML = keys;
    this.bindField(); this.bindMini(); this.bindBar(); this.bindKeys(); this.buildCards();
  },
  reset() {
    this.sel = []; this.groups = {}; this.mode = this.placing = this.drag = null; this.pings = []; this.alarms = {}; this.last = null; this.shown = W.teams[ME].credits; $('wire').textContent = '';
    this.base.width = this.base.height = this.fogC.width = this.fogC.height = W.N; this.baseT = this.mapT = 0; this.setTab('works'); this.showSel(); this.setHint();
    $('roster').innerHTML = W.teams.map(t => `<li id="ro${t.id}" style="--c:${TEAMS[t.id].ui}">${t.id === ME ? 'You' : esc(Game.who(t.id, true))}</li>`).join('');
  },

  /* ---------- picking ---------- */
  nd(x, y) { return [x / R.w * 2 - 1, 1 - y / R.h * 2]; },
  ground(x, y) { return R.ground(...this.nd(x, y)); },
  pick(x, y) {
    const { o, d } = R.ray(...this.nd(x, y)); let best = null, bt = 1e9;
    for (const u of W.units) {
      if (!u.shown || u.dead) continue; const h = MODELS[u.type].h * .45, r = Math.max(u.r * 1.25, .5), X = u._x - o.x, Y = u._y + h - o.y, Z = u._z - o.z, t = X * d.x + Y * d.y + Z * d.z, dx = X - d.x * t, dy = Y - d.y * t, dz = Z - d.z * t, q = hyp(hyp(dx, dz), dy * .75);
      if (q < r && t - 3 + q < bt) { bt = t - 3 + q; best = u; }
    }
    for (const b of W.blds) {
      if (b.dead || !(b.team === ME || b.known[ME] || W.reveal)) continue; const H = MODELS[b.type].h * .72; let t0 = 0, t1 = 1e9;
      for (const [p, v, lo, hi] of [[o.x, d.x, b.ix, b.ix + b.w], [o.y, d.y, 0, H], [o.z, d.z, b.iz, b.iz + b.d]]) { const a = (lo - p) / v, c = (hi - p) / v; t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c)); }
      if (t0 < t1 && t0 < bt) { bt = t0; best = b; }
    }
    return best;
  },
  mine() { return this.sel.filter(e => e.team === ME && e.unit); },
  army() { return this.mine().filter(u => u.def.weapons.length); },
  bld() { return this.sel.length === 1 && this.sel[0].bld && this.sel[0].team === ME ? this.sel[0] : null; },
  select(list, add) {
    if (add) { const s = new Set(this.sel.filter(e => e.unit && e.team === ME)); const all = list.every(e => s.has(e)); for (const e of list) if (e.unit && e.team === ME) all ? s.delete(e) : s.add(e); this.sel = [...s]; } else this.sel = list;
    if (this.sel.length) Sound.ui('select'); this.showSel();
  },
  box(x0, y0, x1, y1, add) {
    const L = W.units.filter(u => { if (u.team !== ME || !u.shown) return false; const p = R.screen(u._x, u._y + .4, u._z); return p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1; });
    const f = L.filter(u => u.def.weapons.length); this.select(f.length ? f : L, add);
  },

  /* enemies in a box on the screen: troops and turrets, or plain buildings if there is nothing that fights */
  foesIn(x0, y0, x1, y1) {
    const inside = (x, z) => { const p = R.screen(x, .4, z); return p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1; }, B = W.blds.filter(b => b.team !== ME && !b.dead && canSee(ME, b) && inside(b.x, b.z));
    const L = [...W.units.filter(u => u.team !== ME && u.shown && !u.dead && inside(u._x, u._z)), ...B.filter(b => b.def.weapons.length)]; return L.length ? L : B;
  },
  /* the red box: everyone selected gets the target inside it that they can kill fastest (orderHunt in sim.js) */
  hunt(d, queued) {
    const x0 = Math.min(d.x, d.x1), x1 = Math.max(d.x, d.x1), y0 = Math.min(d.y, d.y1), y1 = Math.max(d.y, d.y1), L = this.foesIn(x0, y0, x1, y1), a = this.army();
    if (!L.length) { if (x1 - x0 < 40 && y1 - y0 < 40) this.command(d.x, d.y, queued); else { Sound.ui('deny'); this.say('No enemies in the red box', '', 1.5); } return; } // a hasty right click is still a click
    if (!a.length) { Sound.ui('deny'); this.say('Select your troops first. Q takes the whole army', 'bad', 1.5); return; }
    issue(['hunt', idsOf(a), idsOf(L), queued ? 1 : 0]); for (const e of L.slice(0, 40)) this.ping(e.x, e.z, [1, .35, .25], 7); Sound.ui('order');
  },

  /* ---------- orders ---------- */
  ping(x, z, c, tile = 4) { this.pings.push({ x, z, c, tile, t: 0 }); },
  command(x, y, queued) { const e = this.pick(x, y), g = this.ground(x, y); this.orderAt(e, g.x, g.z, queued); },
  orderAt(e, x, z, queued) {
    const units = this.mine(), army = units.filter(u => u.def.weapons.length), dig = units.filter(u => u.def.harvest), b = this.bld();
    const q = queued ? 1 : 0, go = L => issue(['move', idsOf(L), r2(x), r2(z), 0, q]);
    if (b && b.def.makes) { issue(['rally', b.id, r2(x), r2(z)]); this.ping(x, z, [.55, 1, .85]); Sound.ui('order'); return; }
    if (!units.length) return; x = clamp(x, 1, W.N - 1); z = clamp(z, 1, W.N - 1);
    if (e && e.team !== ME && army.length && !e.dead) { issue(['hit', idsOf(army), e.id, q]); this.ping(e.x, e.z, [1, .35, .25], 7); if (dig.length) go(dig); Sound.ui('order'); return; }
    if (dig.length) {
      const i = cellOf(x, z); let tile = -1; if (W.map.coal[i] > 5) tile = i; else for (const o of [1, -1, W.N, -W.N]) if (W.map.coal[i + o] > 5) tile = i + o;
      if (e && e.type === 'refinery' && e.team === ME) { issue(['back', idsOf(dig)]); { const p = dockPoint(e); this.ping(p.x, p.z, [1, .8, .4]); } if (!army.length) { Sound.ui('order'); return; } }
      else if (tile >= 0) { issue(['dig', idsOf(dig), tile]); this.ping(x, z, [1, .8, .4]); if (!army.length) { Sound.ui('order'); return; } }
      else if (!army.length) { go(dig); this.ping(x, z, [.55, 1, .85]); Sound.ui('order'); return; } else go(dig);
    }
    go(army); this.ping(x, z, [.55, 1, .85]); Sound.ui('order');
  },
  act(k) {
    if (k === 'amove') { if (this.army().length) this.setMode(this.mode === 'amove' ? null : 'amove'); }
    else if (k === 'stop') { if (this.mine().length) issue(['stop', idsOf(this.mine())]); Sound.ui('order'); }
    else if (k === 'primary') { const b = this.bld(); if (b) { issue(['main', b.id]); this.say(b.def.name + ' is now the main one', 'good'); this.showSel(); } }
    else if (k === 'repair') { const b = this.bld(); if (b) this.fix(b); } else if (k === 'sell') { const b = this.bld(); if (b) { issue(['sell', b.id]); this.select([]); } }
  },
  fix(b) { if (b.hp >= b.maxHp - 1) { this.say(b.def.name + ' is undamaged'); return; } const on = !b.repair; issue(['fix', b.id, on]); Sound.ui('click'); this.say(on ? 'Repairing ' + b.def.name : 'Repairs stopped'); this.showSel(); },
  setMode(m) { this.mode = m; this.placing = null; this.setHint(); },
  setHint() {
    const t = this.placing ? `Place the ${BUILDINGS[this.placing].name}. Right-click to put it off` : this.mode === 'amove' ? 'Attack-move: click where to advance' : this.mode === 'repair' ? 'Click a damaged building to repair it' : this.mode === 'sell' ? 'Click a building to sell it for half its cost' : '';
    $('hint').hidden = !t; $('hint').textContent = t; $('bRepair').setAttribute('aria-pressed', this.mode === 'repair'); $('bSell').setAttribute('aria-pressed', this.mode === 'sell');
  },

  /* ---------- battlefield input ---------- */
  bindField() {
    const o = this.over, at = e => { const r = o.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const touches = new Map(); let hold = 0, pinch = 0, lastTap = null;
    o.addEventListener('contextmenu', e => e.preventDefault());
    o.addEventListener('pointerdown', e => {
      if (this.paused || document.body.classList.contains('menu')) return; o.focus({ preventScroll: true }); try { o.setPointerCapture(e.pointerId); } catch (_) { } const [x, y] = at(e); this.mouse.x = x; this.mouse.y = y;
      if (e.pointerType === 'touch') {
        touches.set(e.pointerId, [x, y]); this.touch = { x, y, x0: x, y0: y, moved: false, box: false };
        if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = hyp(a[0] - b[0], a[1] - b[1]); clearTimeout(hold); this.drag = null; } else if (!this.placing) hold = setTimeout(() => { if (this.touch && !this.touch.moved) { this.touch.box = true; this.drag = { x, y, x1: x, y1: y }; } }, 330);
        return;
      }
      if (e.button === 1) { this.pan = { x, y }; e.preventDefault(); return; }
      if (e.button === 2) { if (this.placing || this.mode) { this.setMode(null); Sound.ui('click'); } else this.drag = { x, y, x1: x, y1: y, red: true }; return; }
      if (e.button) return;
      if (this.placing) { this.tryPlace(e.shiftKey); return; }
      if (this.mode) { this.useMode(x, y, e.shiftKey); return; }
      this.drag = { x, y, x1: x, y1: y };
    });
    o.addEventListener('pointermove', e => {
      const [x, y] = at(e); this.mouse.in = e.pointerType !== 'touch';
      if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
        const p = touches.get(e.pointerId), dx = x - p[0], dy = y - p[1]; touches.set(e.pointerId, [x, y]); const T_ = this.touch; if (!T_) return; if (hyp(x - T_.x0, y - T_.y0) > 9) T_.moved = true;
        if (touches.size === 2) { const [a, b] = [...touches.values()], d = hyp(a[0] - b[0], a[1] - b[1]); R.cam.td *= pinch / Math.max(20, d); pinch = d; } else if (T_.box) { this.drag.x1 = x; this.drag.y1 = y; } else if (this.placing) { this.mouse.x = x; this.mouse.y = y; } else if (T_.moved) { clearTimeout(hold); this.scrollBy(-dx, -dy); }
        return;
      }
      this.mouse.x = x; this.mouse.y = y; if (this.pan) { this.scrollBy(this.pan.x - x, this.pan.y - y); this.pan = { x, y }; } if (this.drag) { this.drag.x1 = x; this.drag.y1 = y; }
    });
    const up = e => {
      const [x, y] = at(e); if (e.button === 1) { this.pan = null; return; }
      if (e.pointerType === 'touch') {
        clearTimeout(hold); const T_ = this.touch, n = touches.size; touches.delete(e.pointerId); if (n > 1 || !T_) { this.touch = null; return; } this.touch = null;
        if (T_.box && this.drag) { this.endDrag(false); return; } if (this.placing) { this.mouse.x = x; this.mouse.y = y; this.tryPlace(false); return; } if (T_.moved || e.type === 'pointercancel') return;
        if (this.mode) { this.useMode(x, y); return; } const hit = this.pick(x, y), own = hit && hit.team === ME;
        if (own && !(hit.type === 'refinery' && this.mine().some(u => u.def.harvest))) { const now = performance.now(); if (lastTap && lastTap.e === hit && now - lastTap.t < 380) this.same(hit); else this.select([hit]); lastTap = { e: hit, t: now }; } else if (this.mine().length || this.bld()) this.command(x, y); else if (hit) this.select([hit]); return;
      }
      if (this.drag) this.endDrag(e.shiftKey);
    };
    o.addEventListener('pointerup', up); o.addEventListener('pointercancel', e => { this.pan = null; if (e.pointerType === 'touch') up(e); this.drag = null; });
    o.addEventListener('dblclick', e => { if (this.paused || this.placing || this.mode) return; const h = this.pick(...at(e)); if (h && h.unit && h.team === ME) this.same(h); });
    o.addEventListener('pointerleave', () => { this.mouse.in = false; });
    o.addEventListener('wheel', e => { e.preventDefault(); if (this.paused) return; const k = Math.exp(clamp(e.deltaY, -120, 120) * .0016), g = this.ground(...at(e)), c = R.cam, td = clamp(c.td * k, 15, 50), f = 1 - td / c.td; if (e.deltaY < 0) { c.tx += (g.x - c.tx) * f; c.tz += (g.z - c.tz) * f; } c.td = td; }, { passive: false });
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.in = false; });
  },
  endDrag(add) {
    const d = this.drag; this.drag = null; const x0 = Math.min(d.x, d.x1), x1 = Math.max(d.x, d.x1), y0 = Math.min(d.y, d.y1), y1 = Math.max(d.y, d.y1), big = x1 - x0 > 6 || y1 - y0 > 6;
    if (d.red) { if (big) this.hunt(d, add); else this.command(d.x1, d.y1, add); return; }
    if (big) this.box(x0, y0, x1, y1, add); else { const h = this.pick(d.x1, d.y1); this.select(h ? [h] : add ? [] : [], add); }
  },
  same(h) { this.select(W.units.filter(u => u.team === ME && u.type === h.type && u.shown && R.shows(u.x, u.z))); },
  scrollBy(dx, dy) { const k = 1 / R.k, q = k / VIEW.S; R.cam.tx += dx * k; R.cam.tz += dy * q; R.cam.x += dx * k; R.cam.z += dy * q; },
  useMode(x, y, keep) {
    const h = this.pick(x, y), g = this.ground(x, y);
    if (this.mode === 'amove') { const a = this.army(); if (h && h.team !== ME) { issue(['hit', idsOf(a), h.id, keep ? 1 : 0]); this.ping(h.x, h.z, [1, .35, .25], 7); } else { issue(['move', idsOf(a), r2(g.x), r2(g.z), 1, keep ? 1 : 0]); this.ping(g.x, g.z, [1, .45, .3]); } Sound.ui('order'); if (!keep) this.setMode(null); return; }
    if (!h || !h.bld || h.team !== ME) { Sound.ui('deny'); return; }
    if (this.mode === 'repair') this.fix(h); else { issue(['sell', h.id]); this.sel = this.sel.filter(e => e !== h); this.showSel(); } if (!keep) this.setMode(null);
  },
  spot() { const d = BUILDINGS[this.placing], g = this.ground(this.mouse.x, this.mouse.y); return { x: Math.round(g.x - d.w / 2), y: Math.round(g.z - d.h / 2) }; },
  /* which way a refinery put down here would turn; worked out again only when the mouse moves on or the coal has changed */
  facing(x, y, d) { const key = x + ',' + y + ',' + (W.time | 0); if (this.faceKey !== key) { this.faceKey = key; this.faceIs = faceCoal(x, y, d.w, d.h); } return this.faceIs; },
  tryPlace() {
    const s = this.spot(), t = this.placing; if (W.teams[ME].ready === t && placeCheck(ME, t, s.x, s.y).ok) { issue(['build', t, s.x, s.y]); this.placing = null; this.setHint(); this.syncBar(true); }
    else { Sound.ui('deny'); this.say(placeCheck(ME, t, s.x, s.y).reach ? 'The ground is not clear there' : 'Too far from your other buildings', 'bad', 1.5); }
  },

  /* ---------- keyboard ---------- */
  bindKeys() {
    window.addEventListener('keydown', e => {
      if (document.body.classList.contains('menu') || /INPUT|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]')) return; const c = e.code, k = e.key;
      if (c === 'KeyP' || (c === 'Escape' && !this.mode && !this.placing)) { e.preventDefault(); Game.pause(); return; } if (this.paused) return;
      if (/^Arrow|^Key[WASD]$/.test(c) && !e.metaKey && !e.altKey) { this.keys.add(c); e.preventDefault(); return; }
      if (/^Digit[1-9]$/.test(c)) {
        const n = c[5]; e.preventDefault(); if (e.ctrlKey || e.altKey || e.metaKey) { if (this.mine().length) { this.groups[n] = this.mine(); Sound.ui('click'); this.say(`Group ${n}: ${this.groups[n].length} units`); } return; }
        const g = (this.groups[n] || []).filter(u => !u.dead); if (!g.length) return; const now = performance.now(); if (this.lastG && this.lastG[0] === n && now - this.lastG[1] < 420) this.look(g[0].x, g[0].z); this.lastG = [n, now]; this.select(g, e.shiftKey); return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (c === 'Escape') { this.setMode(null); return; } if (c === 'Space') { e.preventDefault(); if (this.last) this.look(this.last.x, this.last.z); return; }
      if (c === 'KeyQ') { const L = W.units.filter(u => u.team === ME && !u.dead && u.def.weapons.length); if (L.length) this.select(L); else { Sound.ui('deny'); this.say('You have no troops yet', '', 1.5); } return; }
      const tab = { KeyE: 'works', KeyR: 'infantry', KeyT: 'vehicles' }[c]; if (tab) { this.setTab(tab); return; }
      if (c === 'KeyF') this.act('amove'); else if (c === 'KeyG') this.act('stop'); else if (c === 'KeyY') this.setMode(this.mode === 'repair' ? null : 'repair'); else if (c === 'KeyU') this.setMode(this.mode === 'sell' ? null : 'sell');
      else if (c === 'KeyH') { const h = W.blds.find(b => b.team === ME && b.type === 'hq') || W.blds.find(b => b.team === ME); if (h) { this.look(h.x, h.z); this.select([h]); } }
      else { const t = TABS[this.tab].find(q => 'Key' + DEFS[q].key === c); if (t) this.order(t, e.shiftKey ? 5 : 1); }
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
  },
  look(x, z) { R.cam.tx = x; R.cam.tz = z + 1; },
  scroll(dt) {
    const m = this.mouse, K = this.keys; const held = (a, b) => K.has(a) || K.has(b); let dx = held('ArrowRight', 'KeyD') - held('ArrowLeft', 'KeyA'), dy = held('ArrowDown', 'KeyS') - held('ArrowUp', 'KeyW');
    if (m.in && !this.drag && !this.pan) { const e = 14; if (m.x < e) dx--; else if (m.x > R.w - e) dx++; if (m.y < e) dy--; else if (m.y > R.h - e) dy++; }
    if (dx || dy) { const v = R.cam.dist * 1.05 * dt; R.cam.tx += clamp(dx, -1, 1) * v; R.cam.tz += clamp(dy, -1, 1) * v; }
  },

  /* ---------- minimap ---------- */
  bindMini() {
    const m = this.mini, at = e => { const r = m.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1) * W.N, clamp((e.clientY - r.top) / r.height, 0, 1) * W.N]; }; let down = false;
    m.addEventListener('contextmenu', e => e.preventDefault());
    m.addEventListener('pointerdown', e => { if (this.paused) return; const [x, z] = at(e); if (e.button === 2) { this.orderAt(null, x, z, e.shiftKey); return; } if (this.mode === 'amove') { issue(['move', idsOf(this.army()), r2(x), r2(z), 1, e.shiftKey ? 1 : 0]); this.setMode(null); Sound.ui('order'); return; } down = true; m.setPointerCapture(e.pointerId); this.look(x, z); });
    m.addEventListener('pointermove', e => { if (down) this.look(...at(e)); }); m.addEventListener('pointerup', () => { down = false; }); m.addEventListener('pointercancel', () => { down = false; });
  },
  drawMini(dt) {
    this.mapT -= dt; this.baseT -= dt; const N = W.N, g = this.mg, S = 256, k = S / N, tm = W.teams[ME];
    if (this.baseT <= 0) { this.baseT = 2.5; const b = this.base.getContext('2d'), im = b.createImageData(N, N); paintMap(W.map, im); b.putImageData(im, 0, 0); }
    if (this.mapT > 0) return; this.mapT = .12;
    g.imageSmoothingEnabled = true; g.drawImage(this.base, 0, 0, S, S);
    if (!W.reveal) { const f = this.fogC.getContext('2d'), im = this.fogI && this.fogI.width === N ? this.fogI : (this.fogI = f.createImageData(N, N)), d = im.data; for (let i = 0; i < N * N; i++) { d[i * 4] = 16; d[i * 4 + 1] = 14; d[i * 4 + 2] = 12; d[i * 4 + 3] = tm.vis[i] ? 0 : tm.seen[i] ? 120 : 250; } f.putImageData(im, 0, 0); g.drawImage(this.fogC, 0, 0, S, S); }
    for (const b of W.blds) if (b.team === ME || b.known[ME] || W.reveal) { g.fillStyle = '#0c0a08'; g.fillRect(b.ix * k - 1, b.iz * k - 1, b.w * k + 2, b.d * k + 2); g.fillStyle = b.team === ME && b.hitT > W.time - 1.2 && (W.time * 6 | 0) % 2 ? '#fff' : TEAMS[b.team].ui; g.fillRect(b.ix * k, b.iz * k, b.w * k, b.d * k); }
    for (const q of tm.ghosts) { g.fillStyle = TEAMS[q.team].ui; g.fillRect(q.ix * k, q.iz * k, q.w * k, q.d * k); }
    const on = new Set(this.sel); for (const u of W.units) if (u.team === ME || R.lit(u.x, u.z)) { const s = u.def.veh ? 4.4 : 3.4; g.fillStyle = on.has(u) ? '#fff' : TEAMS[u.team].ui; g.fillRect(u.x * k - s / 2, u.z * k - s / 2, s, s); }
    if (this.last && W.time - this.last.time < 5 && this.last.hot) { const q = (W.time - this.last.time) % 1; g.strokeStyle = `rgba(255,96,70,${1 - q})`; g.lineWidth = 2.5; g.beginPath(); g.arc(this.last.x * k, this.last.z * k, 4 + q * 22, 0, TAU); g.stroke(); }
    if (R.corners) { g.strokeStyle = '#fff4d8'; g.lineWidth = 1.6; g.beginPath(); R.corners.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.x * k, p.z * k)); g.closePath(); g.stroke(); }
  },

  /* ---------- sidebar ---------- */
  bindBar() {
    for (const b of document.querySelectorAll('#tabs button')) b.onclick = () => { this.setTab(b.dataset.tab); Sound.ui('click'); };
    $('bRepair').onclick = () => { this.setMode(this.mode === 'repair' ? null : 'repair'); Sound.ui('click'); }; $('bSell').onclick = () => { this.setMode(this.mode === 'sell' ? null : 'sell'); Sound.ui('click'); };
    $('bar').addEventListener('contextmenu', e => e.preventDefault());
    $('sel').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.act) this.act(b.dataset.act); else if (b.dataset.t) this.select(this.sel.filter(u => u.type === b.dataset.t)); });
  },
  buildCards() {
    this.cards = {}; for (const tab in TABS) for (const t of TABS[tab]) {
      const d = DEFS[t], c = document.createElement('button'); c.className = 'card'; c.id = 'card-' + t; c.innerHTML = `<div class="pic"></div><em>${d.cost}</em><div class="nm">${d.name}</div><kbd>${d.key}</kbd><b class="cnt"></b><span class="state" hidden></span>`;
      c.onclick = e => this.order(t, e.shiftKey ? 5 : 1); c.oncontextmenu = e => { e.preventDefault(); if (this.paused) return; if (inQueue(ME, t)) { issue(['drop', t]); if (this.placing === t) this.setMode(null); Sound.ui('click'); this.syncBar(true); } };
      c.onpointerenter = e => { if (e.pointerType !== 'touch') this.tip(t); }; c.onpointerleave = () => { $('tip').hidden = true; this.tipT = null; }; this.cards[t] = c;
    }
  },
  setArt(art) { this.art = art; for (const t in this.cards) this.cards[t].querySelector('.pic').style.backgroundImage = `url(${art[t]})`; },
  setTab(t) { this.tab = t; for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-selected', b.dataset.tab === t); $('cards').replaceChildren(...TABS[t].map(k => this.cards[k])); $('tip').hidden = true; if (W) this.syncBar(true); },
  tip(t) {
    const d = DEFS[t], need = missing(ME, t), row = (a, b) => b ? `<dt>${a}</dt><dd>${b}</dd>` : ''; this.tipT = t;
    $('tip').innerHTML = `<h3>${d.name}</h3><p>${d.desc}</p><dl>${row('Cost', d.cost + ' credits')}${row('Time', d.time + ' seconds')}${row('Strong against', d.good)}${row('Weak against', d.bad)}</dl>${need.length ? `<p class="need">Needs ${need.map(n => DEFS[n].name).join(' and ')}</p>` : ''}`; $('tip').hidden = false;
  },
  order(t, n = 1) {
    if (this.paused || W.teams[ME].out) return; const d = DEFS[t], tm = W.teams[ME];
    if (d.bld && tm.ready === t) { this.placing = this.placing === t ? null : t; this.mode = null; this.setHint(); Sound.ui('click'); return; }
    const r = canEnqueue(ME, t); if (r === 'ok') issue(['make', t, n]);
    if (r === 'ok') Sound.ui('click'); else { Sound.ui('deny'); this.say({ locked: 'Needs ' + missing(ME, t).map(q => DEFS[q].name).join(' and '), busy: tm.ready ? `Place the ${DEFS[tm.ready].name} first` : 'Already building something', max: 'You already have a headquarters', full: 'That queue is full' }[r], 'bad', 1.5); } this.syncBar(true);
  },
  syncBar(force) {
    const tm = W.teams[ME], now = performance.now(); if (!force && now - this.hud < 90) return; this.hud = now;
    for (const t of TABS[this.tab]) {
      const c = this.cards[t], d = DEFS[t], q = tm.q[d.tab], n = q.filter(i => i.type === t).length, head = q[0] && q[0].type === t ? q[0] : null, ready = tm.ready === t, lock = missing(ME, t).length > 0 || (!!d.max && !ready && !head && countB(ME, t) >= d.max);
      c.classList.toggle('lock', lock); c.classList.toggle('ready', ready); c.classList.toggle('wait', !!head && tm.broke > W.time - .3); c.querySelector('.pic').style.setProperty('--p', head ? head.done : n ? 0 : 1); c.querySelector('.cnt').textContent = d.unit && n ? n : ''; const s = c.querySelector('.state'); s.hidden = !ready; if (ready) s.textContent = this.placing === t ? 'Placing' : 'Ready to place';
    }
    for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('busy', tm.q[b.dataset.tab].length > 0 || b.dataset.tab === 'works' && !!tm.ready);
    $('money').classList.toggle('low', tm.broke > W.time - .5); $('clock').textContent = fmtTime(W.time); if (tm.broke > W.time - .2) this.alarm('broke', 'Not enough credits. Production is waiting', 'bad', 20);
    if (this.sel.length) this.syncSel();
  },
  money(dt) { const c = W.teams[ME].credits; this.shown = Math.abs(c - this.shown) < 2 ? c : lerp(this.shown, c, 1 - Math.exp(-dt * 9)); const s = String(Math.min(999999, Math.floor(this.shown + .01))).padStart(6, '0'); if (s === this.odoS) return; this.odoS = s; [...$('odo').children].forEach((e, i) => { e.firstChild.style.transform = `translateY(${-30 * s[i]}px)`; }); },

  /* ---------- selection panel ---------- */
  showSel() {
    const P = $('sel'), L = this.sel; if (!L.length) { P.hidden = true; return; } P.hidden = false; const e = L[0], own = e.team === ME, kinds = {}; for (const u of L) (kinds[u.type] = kinds[u.type] || []).push(u);
    const act = (k, t, key) => `<button data-act="${k}">${t}${key ? `<kbd>${key}</kbd>` : ''}</button>`; let acts = '';
    if (own && e.unit) acts = (this.army().length ? act('amove', 'Attack-move', 'F') : '') + act('stop', 'Stop', 'G');
    if (own && e.bld) acts = (e.def.makes && W.blds.filter(b => b.team === ME && b.def.makes === e.def.makes).length > 1 && primaryFor(ME, e.def.makes) !== e ? act('primary', 'Make main') : '') + act('repair', e.repair ? 'Stop repair' : 'Repair') + act('sell', 'Sell');
    P.innerHTML = `<div class="who">${Object.entries(kinds).map(([t, u]) => `<button data-t="${t}" title="${DEFS[t].name}"><img alt="${DEFS[t].name}" src="${this.art[t] || ''}">${u.length > 1 ? `<b>${u.length}</b>` : ''}<i></i></button>`).join('')}</div>${L.length === 1 ? `<div class="info"><strong>${DEFS[e.type].name}</strong><span id="selInfo"></span></div>` : ''}<div class="acts">${acts}</div>`;
    this.selKey = this.stateOf(e); this.syncSel();
  },
  stateOf(e) { return e.bld ? `${e.repair} ${e.def.makes && primaryFor(e.team, e.def.makes) === e}` : ''; }, // what the buttons of the panel depend on
  syncSel() {
    const live = this.sel.filter(e => !e.dead && (e.team === ME || W.reveal || (e.unit ? R.lit(e.x, e.z) : true))); if (live.length !== this.sel.length) { this.sel = live; this.showSel(); return; } if (live[0] && this.stateOf(live[0]) !== this.selKey) { this.showSel(); return; }
    for (const b of $('sel').querySelectorAll('.who button')) { const u = live.filter(e => e.type === b.dataset.t), h = u.reduce((s, e) => s + e.hp / e.maxHp, 0) / u.length; b.querySelector('i').style.cssText = `--w:${h * 100}%;--h:${h > .6 ? '#58c9ad' : h > .3 ? '#f0b04a' : '#e0523c'}`; }
    const s = $('selInfo'); if (s && live[0]) { const e = live[0]; s.textContent = `${Math.ceil(e.hp)} of ${e.maxHp} strength` + (e.def.harvest ? `, carrying ${Math.floor(e.cargo)} coal` : '') + (e.team !== ME ? `, ${Game.who(e.team)}` : e.def.makes ? ', right-click sets the gathering point' : ''); }
  },

  /* ---------- messages ---------- */
  say(text, kind = '', gap = 0) { if (gap) { const n = performance.now(); if (this.sayL === text && n - this.sayT < gap * 1000) return; this.sayL = text; this.sayT = n; } const li = document.createElement('li'); li.textContent = text; if (kind) li.className = kind; const w = $('wire'); w.append(li); while (w.children.length > 5) w.firstChild.remove(); setTimeout(() => li.remove(), 7000); },
  alarm(key, text, kind, gap, pos, snd) { if ((this.alarms[key] ?? -999) > W.time - gap) return; this.alarms[key] = W.time; this.say(text, kind); if (snd) Sound.ui(snd, .6); if (pos) this.last = { ...pos, time: W.time, hot: kind === 'bad' }; },
  hooks: {
    underAttack(t, by) { if (t.team !== ME) return; const p = { x: t.x, z: t.z }; if (t.bld) UI.alarm('base', 'Your base is under attack', 'bad', 14, p, 'alarm'); else if (t.def.harvest) UI.alarm('dig', 'A coal collector is under attack', 'bad', 14, p, 'alarm'); else UI.alarm('army', 'Your troops are engaged', 'bad', 25, p, 'telegraph'); },
    ready(u) { if (u.team === ME) UI.alarm('r' + u.type, u.def.name + ' ready', 'good', 2.5, { x: u.x, z: u.z }, 'ready'); },
    structureReady(team, type) { if (team !== ME) return; UI.say(DEFS[type].name + ' is ready to place', 'good'); Sound.ui('ready', .7); if (!UI.placing && !UI.mode && !UI.drag && UI.tab === 'works') { UI.placing = type; UI.setHint(); } UI.syncBar(true); },
    eliminated(team) { const li = $('ro' + team); if (li) li.classList.add('out'); if (team !== ME) { UI.say(Game.who(team) + ' has been destroyed', 'good'); Sound.ui('telegraph', 1); } else if (Net.match) Game.fallen(); },
    over(o) { setTimeout(() => { if (W.over === o) Game.finish(o); }, 2200); /* the battle may have been left by then */ },
  },

  /* ---------- ground marks and overlay ---------- */
  marks(M, t) {
    if (document.body.classList.contains('menu')) return; const gy = () => 0;
    for (const e of this.sel) { const c = e.team === ME ? [.5, 1, .82] : [1, .42, .3]; if (e.unit) { if (e.shown) M.add(1, e._x, gy(e._x, e._z), e._z, e.r * 1.35 + .12, e.r * 1.35 + .12, t * .5, ...c, .9); } else { M.add(2, e.x, 0, e.z, e.w / 2 + .14, e.d / 2 + .14, 0, ...c, .55); if (e.def.weapons.length) { const r = e.def.weapons[0].range + .8; M.add(6, e.x, 0, e.z, r, r, t * .03, ...c, .5); } } }
    const aim = new Set(); for (const u of this.sel) if (u.unit && u.team === ME && u.order.type === 'attack' && !u.order.target.dead) aim.add(u.order.target);
    if (this.drag && this.drag.red) { const d = this.drag; for (const e of this.foesIn(Math.min(d.x, d.x1), Math.min(d.y, d.y1), Math.max(d.x, d.x1), Math.max(d.y, d.y1))) aim.add(e); }
    for (const e of aim) if (e.unit ? e.shown : canSee(ME, e)) { if (e.unit) M.add(1, e._x, 0, e._z, e.r * 1.35 + .16, e.r * 1.35 + .16, -t * .8, 1, .26, .16, .95); else M.add(2, e.x, 0, e.z, e.w / 2 + .14, e.d / 2 + .14, 0, 1, .26, .16, .7); }
    const b = this.bld(); if (b && b.rally) { M.add(1, b.rally.x, gy(b.rally.x, b.rally.z), b.rally.z, .5, .5, -t, 1, .82, .45, .95); const n = Math.min(26, hyp(b.rally.x - b.x, b.rally.z - b.z) / .8 | 0); for (let i = 1; i < n; i++) { const k = (i + t * 1.4 % 1) / n, x = lerp(b.x, b.rally.x, k), z = lerp(b.iz + b.d, b.rally.z, k); M.add(3, x, gy(x, z), z, .13, .13, 0, 1, .82, .45, .85); } }
    this.pings = this.pings.filter(p => (p.t += .016) < .6); for (const p of this.pings) { const k = 1 - p.t / .6, s = .45 + k * .7; R.top.add(p.tile, p.x, 0, p.z, s, s, 0, ...p.c, Math.min(1, k * 1.8)); }
    if (this.placing) {
      const s = this.spot(), d = BUILDINGS[this.placing], c = placeCheck(ME, this.placing, s.x, s.y); let i = 0; for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) { const g = c.cells[i++] && c.reach; M.add(2, s.x + x + .5, 0, s.y + y + .5, .48, .48, 0, ...(g ? [.35, 1, .7] : [1, .25, .18]), .75); }
      R.ghost(this.placing, s.x + d.w / 2, s.y + d.h / 2, c.ok, this.placing === 'refinery' ? this.facing(s.x, s.y, d) : 0);
      if (d.weapons.length) { const r = d.weapons[0].range + .8; M.add(6, s.x + d.w / 2, 0, s.y + d.h / 2, r, r, t * .03, .5, 1, .82, .6); }
      for (const o of W.blds) if (o.team === ME && o.prog >= 1) M.add(2, o.x, 0, o.z, o.w / 2 + .1, o.d / 2 + .1, 0, .5, 1, .82, .25);
    }
  },
  overlay() {
    const c = this.over, g = this.g2, pr = Math.min(devicePixelRatio || 1, 2), w = R.w, h = R.h; if (c.width !== Math.round(w * pr) || c.height !== Math.round(h * pr)) { c.width = Math.round(w * pr); c.height = Math.round(h * pr); } g.setTransform(pr, 0, 0, pr, 0, 0); g.clearRect(0, 0, w, h); if (document.body.classList.contains('menu')) return;
    const on = new Set(this.sel), m = this.mouse; this.hover = m.in && !this.drag ? this.pick(m.x, m.y) : null;
    const bar = (x, y, bw, k, own, thick = 5) => { g.fillStyle = '#0c0a08d8'; g.fillRect(x - bw / 2 - 1, y - 1, bw + 2, thick + 2); g.fillStyle = k > .6 ? (own ? '#58c9ad' : '#e0604c') : k > .3 ? '#f0b04a' : '#e0402c'; g.fillRect(x - bw / 2, y, bw * k, thick); };
    const tag = new Map(); for (const n in this.groups) for (const u of this.groups[n]) if (!u.dead && !tag.has(u)) tag.set(u, n);
    g.font = '800 14px "Alegreya Sans", sans-serif'; g.textAlign = 'center';
    for (const u of W.units) if (u.shown && (on.has(u) || u === this.hover || u.hitT > W.time - 2.5)) { const p = R.screen(u._x, u._y + MODELS[u.type].h * 1.02 + .12, u._z), z = R.h / R.cam.dist / 24, bw = clamp((u.def.veh ? 46 : 28) * z, 18, 80); bar(p.x, p.y - 6, bw, u.hp / u.maxHp, u.team === ME); if (u.def.harvest && u.team === ME) { g.fillStyle = '#0c0a08d8'; g.fillRect(p.x - bw / 2 - 1, p.y + 1, bw + 2, 4); g.fillStyle = '#ecc983'; g.fillRect(p.x - bw / 2, p.y + 1, bw * clamp(u.cargo / u.def.harvest.load, 0, 1), 3); } if (on.has(u) && tag.has(u)) { g.fillStyle = '#0c0a08'; g.fillText(tag.get(u), p.x - bw / 2 - 7, p.y + 3); g.fillStyle = '#f6e2b4'; g.fillText(tag.get(u), p.x - bw / 2 - 8, p.y + 2); } }
    for (const b of W.blds) if (R.shows(b.x, b.z) && (b.team === ME || b.known[ME] || W.reveal) && (on.has(b) || b === this.hover || b.repair || b.hitT > W.time - 4)) { const p = R.screen(b.x, MODELS[b.type].h + .5, b.z); bar(p.x, p.y, clamp(b.w * 26 * R.h / R.cam.dist / 24, 40, 190), b.hp / b.maxHp, b.team === ME, 7); if (b.repair && (W.time * 3 | 0) % 2) { g.fillStyle = '#0c0a08'; g.fillText('Repairing', p.x + 1, p.y + 24); g.fillStyle = '#8ff0d5'; g.fillText('Repairing', p.x, p.y + 23); } }
    if (this.drag) { const d = this.drag, x = Math.min(d.x, d.x1), y = Math.min(d.y, d.y1), bw = Math.abs(d.x1 - d.x), bh = Math.abs(d.y1 - d.y); if (bw > 6 || bh > 6) { g.fillStyle = d.red ? '#ff3b2430' : '#8ff0d51f'; g.fillRect(x, y, bw, bh); g.strokeStyle = '#0c0a08'; g.lineWidth = 3.5; g.strokeRect(x, y, bw, bh); g.strokeStyle = d.red ? '#ff5a3c' : '#8ff0d5'; g.lineWidth = 1.5; g.strokeRect(x, y, bw, bh); } }
    this.cursor();
  },
  cursor() {
    const h = this.hover, u = this.mine(), foe = h && h.team !== ME; let c = 'base';
    if (this.drag && this.drag.red) { const d = this.drag; if (Math.abs(d.x1 - d.x) < 7 && Math.abs(d.y1 - d.y) < 7) return; c = 'foe'; } else if (this.placing) c = 'base'; else if (this.mode === 'repair' || this.mode === 'sell') c = h && h.bld && !foe ? 'fix' : 'no'; else if (this.mode === 'amove') c = 'foe';
    else if (foe && this.army().length) c = 'foe'; else if (h && h.team === ME) c = 'pick'; else if (u.length && !this.drag) { c = 'go'; if (u.some(q => q.def.harvest) && !this.army().length) { const g = this.ground(this.mouse.x, this.mouse.y); if (W.map.coal[cellOf(g.x, g.z)] > 5) c = 'dig'; } }
    if (c !== this.cur) { this.cur = c; this.over.style.cursor = CURSORS[c]; }
  },
};
