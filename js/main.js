'use strict';
/* Menu, match lifecycle and the main loop. */
const NAMES = [['Ash', 'Coal', 'Iron', 'Brass', 'Soot', 'Raven', 'Hollow', 'Black', 'Copper', 'Grim', 'Kettle', 'Furnace', 'Widow', 'Tallow', 'Slag', 'Gallows'], ['moor', 'ford', 'mere', 'gate', 'fell', 'wick', 'crag', 'dale', 'burn', 'holm', 'march', 'heath', 'reach', 'combe', 'stead', 'tarn']];
const newName = () => { const p = a => a[Math.random() * a.length | 0]; return p(NAMES[0]) + p(NAMES[1]) + ' ' + (1 + Math.random() * 99 | 0); };

const goodCols = c => Array.isArray(c) && c.length === 4 && c.every(v => Number.isInteger(v) && v >= 0 && v < PALETTE.length) && new Set(c).size === 4;

const Game = {
  acc: 0, playing: false, slow: 0, set: { foes: ['foreman', '', ''], size: 'medium', land: 'random', clime: 'random', cols: [0, 1, 2, 3], facs: ['iron', 'rot', 'any', 'any'], seed: newName() }, dye: -1, // dye: the row whose colours are open

  async boot() {
    if (!window.THREE) return;
    try { R.init($('gl')); } catch (e) { $('boot').textContent = 'This browser could not start its graphics. Turn on hardware acceleration or try another browser.'; console.error(e); return; }
    try { const s = JSON.parse(localStorage.getItem('cinderhall') || '{}'); if (Array.isArray(s.foes) && s.foes.length === 3 && s.foes.every(f => f === '' || LEVELS[f])) this.set.foes = s.foes; if (SIZES[s.size]) this.set.size = s.size; if (s.land === 'random' || LANDS[s.land]) this.set.land = s.land; if (has(CLIMES, s.clime)) this.set.clime = s.clime; if (goodCols(s.cols)) this.set.cols = s.cols; if (goodFacs(s.facs)) this.set.facs = s.facs; if (typeof s.name === 'string') Net.name = cleanName(s.name); if (s.sound === false) $('cSound').checked = Sound.on = false; if (s.music === false) $('cMusic').checked = Sound.music = false; } catch (e) { }
    if (!Net.name) Net.name = 'Player ' + (10 + Math.random() * 90 | 0); this.palette = PALETTE; W = { time: 2 }; UI.init(); try { await R.prepare(k => { $('boot').textContent = 'Inking the plates, ' + Math.round(k * 100) + '%'; }); } catch (e) { $('boot').textContent = 'This browser could not draw the artwork. Update it or try another browser.'; console.error(e); return; } UI.setArt(R.portraits()); FX = { ...GameFX }; for (const k in UI.hooks) FX[k] = UI.hooks[k];
    this.menu(); this.bind(); $('boot').remove(); this.last = performance.now(); requestAnimationFrame(t => this.loop(t));
  },
  save() { try { localStorage.setItem('cinderhall', JSON.stringify({ name: Net.name, foes: this.set.foes, size: this.set.size, land: this.set.land, clime: this.set.clime, cols: this.set.cols, facs: this.set.facs, sound: Sound.on, music: Sound.music })); } catch (e) { } },

  colours(order, facs = []) { order.forEach((c, i) => { Object.assign(TEAMS[i], this.palette[c]); TEAMS[i].name = this.palette[c].name.split(' ')[0] + ' ' + FACTIONS[facs[i] || 'iron'].house; TEAM_RGB[i] = HEX(this.palette[c].color); }); },

  /* a side by name: the person who plays it, or its house if the computer does */
  who(i, short) { const s = this.seats && this.seats[i]; return s && s.name && !s.ai ? s.name : short ? TEAMS[i].name.split(' ')[0] : TEAMS[i].name; },

  /* ---------- menu ---------- */
  menu() {
    this.playing = false; ME = 0; UI.paused = true; UI.watch(false); document.body.classList.add('menu'); document.body.classList.remove('rot'); $('hint').hidden = true; this.colours(this.set.cols); this.dye = -1;
    const opt = (v, t, s) => `<option value="${v}"${v === s ? ' selected' : ''}>${t}</option>`;
    $('fSize').innerHTML = Object.entries(SIZES).map(([k, s]) => opt(k, s.name, this.set.size)).join(''); $('fLand').innerHTML = opt('random', 'Any', this.set.land) + Object.entries(LANDS).map(([k, l]) => opt(k, l.name, this.set.land)).join(''); $('fClime').innerHTML = opt('random', 'Any', this.set.clime) + Object.entries(CLIMES).map(([k, n]) => opt(k, n, this.set.clime)).join(''); $('fSeed').value = this.set.seed;
    this.lobby(); this.diorama();
  },
  /* the setup panel in its three forms: against the computer, the list of online games, and a table with seats */
  lobby() {
    if (this.playing) return; const L = Net.room && Net.L, view = !this.online ? 'solo' : L ? 'room' : 'hall', host = Net.mine(), me = Net.self(), F = $('setup'), go = $('bGo'); F.dataset.view = view; F.classList.toggle('site', Net.site);
    $('mSolo').setAttribute('aria-pressed', view === 'solo'); $('mNet').setAttribute('aria-pressed', view !== 'solo'); $('mSolo').disabled = $('mNet').disabled = view === 'room';
    const opt = (v, t, s) => `<option value="${v}"${v === s ? ' selected' : ''}>${t}</option>`, levels = s => Object.entries(LEVELS).map(([k, l]) => opt(k, l.name, s)).join('');
    $('nameRow').hidden = false; if (view === 'hall') {
      const G = Net.games(), wait = Net.state === 'wait' || Net.joining || Net.seeking(), ok = Net.state === 'ready';
      $('games').innerHTML = G.map((g, i) => `<li><span><b>${esc(g.name)}</b>${g.busy ? 'In battle' : g.open ? `${g.open} ${g.open === 1 ? 'seat' : 'seats'} open` : 'Full'}</span>${g.busy || !g.open || g.old ? '' : `<button type="button" data-g="${i}">Join</button>`}</li>`).join('') || (ok ? '<li class="none">No games are open right now. Host one, and it appears here for everyone else.</li>' : '');
      $('netNote').textContent = Net.note || (Net.joining || Net.seeking() ? 'Looking for that game…' : wait ? 'Connecting…' : Net.site ? ok ? 'Anyone can play, with no account. Battles connect players directly, so the people in your game can see your internet address.' : 'The online servers could not be reached. Click Online to try again. Some school and work networks block them.' : ok ? 'Friends join by opening this page while signed in to Claude.' : 'Online battles on this page are only for people its owner invited. You can still play against the computer.');
      $('fCode').disabled = $('bCode').disabled = wait;
      go.textContent = 'Host a game'; go.disabled = !ok || wait; $('ground').disabled = false; return;
    }
    const rows = view === 'solo' ? [{ k: 'you' }, ...this.set.foes.map(f => f ? { k: 'ai', l: f } : { k: 'shut' })] : L.seats, cols = view === 'solo' ? this.set.cols : L.cols, facs = view === 'solo' ? this.set.facs : L.facs;
    $('sides').innerHTML = '<legend>Who is fighting</legend>' + rows.map((s, i) => {
      let c; const val = s.k === 'ai' ? s.l : s.k, P = this.palette[cols[i]], own = view === 'solo' || (s.k === 'p' ? s.p === me : host), open = own && this.dye === i;
      if (s.k === 'you') c = '<span>You</span>'; else if (s.k === 'p') c = `<span class="who"><span>${esc(s.n)}${s.p === me ? ' (you)' : s.away ? ', not back yet' : ''}</span>${host && i ? `<button type="button" class="kick" data-i="${i}" aria-label="Remove ${esc(s.n)}">Remove</button>` : ''}</span>`;
      else if (view === 'solo' || host) c = `<select data-i="${i}" aria-label="${P.name}">${view === 'room' ? opt('open', 'Open for a player', val) : ''}${opt('shut', 'Empty', val)}${levels(val)}</select>`; else c = `<span>${s.k === 'ai' ? LEVELS[s.l].name : s.k === 'open' ? 'Waiting for a player' : 'Empty'}</span>`;
      const dyes = open ? `<div class="dyes" role="group" aria-label="Colour">${this.palette.map((q, k) => { const by = cols.indexOf(k), lock = by >= 0 && by !== i && rows[by].k === 'p'; return `<button type="button" data-row="${i}" data-dye="${k}" style="--c:${q.color}" aria-pressed="${k === cols[i]}" title="${q.key}${lock ? ', taken by ' + esc(rows[by].n) : ''}" aria-label="${q.key}"${lock ? ' disabled' : ''}></button>`; }).join('')}</div>` : '';
      return `<div class="side${s.k === 'shut' || s.k === 'open' ? ' off' : ''}" style="--c:${P.color}">${own ? `<button type="button" class="dye" data-row="${i}" aria-expanded="${open}" title="Change colour" aria-label="Colour: ${P.key}. Change it"></button>` : '<i class="dye"></i>'}<b>${P.name.split(' ')[0]}</b>${s.k === 'shut' || s.k === 'open' ? '<span></span>' : own ? `<select data-fac="${i}" aria-label="Faction">${Object.entries(SIDES_).map(([k, n]) => opt(k, n, facs[i])).join('')}</select>` : `<span>${SIDES_[facs[i]]}</span>`}${c}${dyes}</div>`;
    }).join('');
    if (view === 'room' && Net.site) { $('code').textContent = Net.spell(Net.code); $('bLink').hidden = !Net.link(); $('bCopy').hidden = !!Net.link(); $('nameRow').hidden = host; $('listRow').hidden = !host; $('cList').checked = Net.listed; }
    if (view === 'room') { $('fSize').value = L.size; $('fLand').value = L.land; $('fClime').value = L.clime; if (document.activeElement !== $('fSeed')) $('fSeed').value = L.seed; const p = L.seats.find(s => s.k === 'p'), n = L.seats.filter(s => s.k === 'p').length; go.disabled = !host || !Net.ready(); go.textContent = host ? Net.ready() ? 'Start the battle' : n < 2 ? 'Waiting for a player' : 'Waiting for everyone' : `Waiting for ${p ? p.n : 'the host'}`; $('ground').disabled = !host; }
    else { $('fSize').value = this.set.size; $('fLand').value = this.set.land; $('fClime').value = this.set.clime; go.textContent = 'Start the battle'; go.disabled = false; $('ground').disabled = false; }
    this.refresh(rows, view === 'room' ? L : this.set, cols);
  },
  setFac(i, v) {
    if (!has(SIDES_, v)) return; if (!this.online) { this.set.facs[i] = v; this.save(); this.lobby(); if (!i) this.diorama(); return; }
    if (Net.L && Net.L.seats[i].p === Net.self()) { this.set.facs[0] = v; this.save(); this.diorama(); } Net.setFac(i, v);
  },
  /* two sides never share a colour: taking one that is in use swaps the two */
  setCol(i, c) {
    const S = this.set.cols, mine = !this.online || (Net.L && Net.L.seats[i].p === Net.self()), j = S.indexOf(c), at = this.online ? 0 : i; this.dye = -1;
    if (mine && j !== at) { if (j >= 0) S[j] = S[at]; S[at] = c; this.save(); } if (this.online) Net.setCol(i, c); else { this.colours(S); this.lobby(); }
  },
  setRow(i, v) {
    if (this.online) { Net.setSeat(i, v); return; } this.set.foes[i - 1] = v === 'shut' ? '' : v; if (!this.set.foes.some(Boolean)) this.set.foes[i - 1] = 'apprentice'; this.lobby();
  },
  setMap(q) { if (Net.room) Net.setMap(q); else { Object.assign(this.set, q); this.lobby(); } },
  refresh(rows, set, cols) {
    this.save(); const ids = rows.map((s, i) => s.k === 'shut' || s.k === 'open' ? -1 : i).filter(i => i >= 0); if (ids.length < 2) ids.push(1); const n = ids.length, key = [set.seed, set.size, set.land, set.clime, ids, cols].join('|'); if (key === this.mapKey) return; this.mapKey = key;
    const m = this.map = generateMap(set.seed || 'Cinderhall', set.size, set.land, n, set.clime), c = document.createElement('canvas'); c.width = c.height = m.N; const g = c.getContext('2d'), im = g.createImageData(m.N, m.N); paintMap(m, im); g.putImageData(im, 0, 0);
    const p = $('preview').getContext('2d'), k = 140 / m.N; p.drawImage(c, 0, 0, 140, 140); m.starts.forEach((s, i) => { p.fillStyle = '#0c0a08'; p.beginPath(); p.arc(s.x * k, s.y * k, 7.5, 0, TAU); p.fill(); p.fillStyle = this.palette[cols[ids[i]]].ui; p.beginPath(); p.arc(s.x * k, s.y * k, 5.5, 0, TAU); p.fill(); });
    $('surveyNote').innerHTML = `<strong>${LANDS[m.land].name}, ${CLIMES[m.clime].toLowerCase()}</strong>${LANDS[m.land].note} ${n} players, ${n === 2 ? 'one against one' : 'everyone for themselves'}.`;
  },
  diorama() { // a small working base behind the menu, of the side the player has picked
    const m = generateMap('Cinderhall works', 'small', 'river', 2); m.clime = 'moor'; const s = m.starts[0]; newWorld(m, { demo: true, facs: [this.set.facs[0]] }); const K = r => kindOf(0, r); R.human = 0; R.loadMap(m);
    const f = m.fields[0], place = (t, near, rmin) => { t = K(t); const d = BUILDINGS[t]; let best = null, bs = 1e9; for (let y = s.y - 13; y < s.y + 13; y++) for (let x = s.x - 14; x < s.x + 14; x++) { let ok = true; for (let b = -1; b <= d.h + 1 && ok; b++) for (let a = -1; a <= d.w; a++) { const i = (y + b) * m.N + x + a; if (m.t[i] !== T.GROUND || W.occ[i] || m.coal0[i] > 0) { ok = false; break; } } if (!ok) continue; const q = Math.abs(hyp(x + d.w / 2 - near.x, y + d.h / 2 - near.y) - rmin); if (q < bs) { bs = q; best = [x, y]; } } return best && spawnBuilding(0, t, ...best, true); };
    spawnBuilding(0, K('hq'), s.x - 2, s.y - 2, true); place('refinery', f, 5); place('barracks', { x: s.x + 5, y: s.y + 3 }, 0); place('factory', { x: s.x - 5, y: s.y + 4 }, 0); place('gatling', { x: s.x + 1, y: s.y + 7 }, 0);
    const mid = nearestPass(s.x + 1, s.y + 6, 7), put = (t, dx, dz, h = .3) => spawnUnit(0, K(t), mid.x + dx, mid.z + dz, h); put('mech', -2.2, 1.5, .5); put('tank', .2, 1.2, .2); put('tank', 2, 1.8, .2); put('bike', 3.8, 1, .1); for (let i = 0; i < 6; i++) put(i % 3 === 2 ? 'trooper' : i % 2 ? 'rifleman' : 'swordsman', -1.4 + i * .8, 3.3 + (i % 2) * .5, .2); for (let i = 0; i < 2; i++) { const c = spawnUnit(0, K('collector'), f.x + i, f.y + 3); setOrder(c, { type: 'harvest' }); }
    this.demo = { x: mid.x, z: mid.z + 1, t: 0, men: W.units.filter(u => u.def.weapons.length) }; for (let i = 0; i < 240; i++) step();
    Object.assign(R.cam, { tx: mid.x + 4, x: mid.x + 4, tz: mid.z - .5, z: mid.z - .5, td: 17, dist: 17 });
  },
  tour(dt) {
    const d = this.demo; d.t += dt; const wide = innerWidth > 860, w = performance.now() * .00012; R.cam.tx = d.x + (wide ? 2.6 : 0) + Math.sin(w) * 1.4; R.cam.tz = d.z - .5 + (wide ? 0 : 3) + Math.cos(w * .8) * .7; if (d.t > 7) { d.t = 0; const a = Math.random() * TAU; orderMove(d.men.filter(() => Math.random() < .6), d.x + Math.sin(a) * 3, d.z + Math.cos(a) * 1.6 + .6); }
  },
  bind() {
    $('setup').onsubmit = e => { e.preventDefault(); if ($('bGo').disabled) return; if (!this.online) this.begin(); else { Sound.start(); if (Net.room) Net.launch(); else Net.open(); } }; $('fSize').onchange = e => this.setMap({ size: e.target.value }); $('fLand').onchange = e => this.setMap({ land: e.target.value }); $('fClime').onchange = e => this.setMap({ clime: e.target.value });
    $('fSeed').onchange = e => this.setMap({ seed: e.target.value = e.target.value.trim() || newName() }); $('bRoll').onclick = () => { $('fSeed').blur(); this.setMap({ seed: $('fSeed').value = newName() }); Sound.ui('click'); };
    $('sides').onchange = e => { if (e.target.dataset.fac) this.setFac(+e.target.dataset.fac, e.target.value); else if (e.target.dataset.i) this.setRow(+e.target.dataset.i, e.target.value); }; $('sides').onclick = e => { const q = e.target.dataset; if (e.target.className === 'kick') Net.setSeat(+q.i, 'open'); else if (q.dye) { this.setCol(+q.row, +q.dye); Sound.ui('click'); } else if (q.row) { this.dye = this.dye === +q.row ? -1 : +q.row; this.lobby(); const b = $('sides').querySelector(`button.dye[data-row="${q.row}"]`); if (b) b.focus(); } };
    $('mSolo').onclick = () => { this.online = false; this.lobby(); Sound.ui('click'); }; $('mNet').onclick = () => { this.online = true; Net.note = ''; this.lobby(); Net.connect(); Sound.ui('click'); };
    $('fName').value = Net.name; $('fName').onchange = e => { Net.rename(e.target.value); e.target.value = Net.name; this.save(); }; $('games').onclick = e => { const g = e.target.dataset.g !== undefined && Net.games()[+e.target.dataset.g]; if (g) { Sound.start(); Net.join(g); } }; $('bLeave').onclick = () => { Net.leave(); this.lobby(); };
    const enter = () => { Sound.start(); Net.joinCode($('fCode').value); }; $('bCode').onclick = enter; $('fCode').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); enter(); } }; $('cList').onchange = e => Net.list(e.target.checked);
    const copy = (b, text) => { const was = b.dataset.was = b.dataset.was || b.textContent, done = t => { b.textContent = t; clearTimeout(b.t); b.t = setTimeout(() => { b.textContent = was; }, 1800); }; const plain = () => { const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { } t.remove(); if (ok) done('Copied'); else prompt('Copy this and send it to your friends:', text); }; // for browsers that refuse the modern way
      navigator.clipboard ? navigator.clipboard.writeText(text).then(() => done('Copied'), plain) : plain(); };
    $('bLink').onclick = e => copy(e.currentTarget, Net.link()); $('bCopy').onclick = e => copy(e.currentTarget, Net.spell(Net.code));
    const invited = () => { if (!Net.site || !/^#join-/.test(location.hash) || this.playing) return; const h = location.hash; history.replaceState(null, '', location.pathname + location.search); if (Net.room || Net.joining) return; this.online = true; Net.note = ''; this.lobby(); Net.joinCode(h); }; addEventListener('hashchange', invited); invited();
    const how = () => $('how').showModal(); $('bHow').onclick = $('bHow2').onclick = how; $('bHowClose').onclick = () => $('how').close();
    $('bPause').onclick = () => this.pause(); $('bResume').onclick = () => $('stop').close(); $('bQuit').onclick = $('bExit').onclick = () => { this.playing = false; if ($('stop').open) $('stop').close(); if (Net.match) Net.leave(); this.menu(); };
    $('cSound').onchange = e => { Sound.setOn(e.target.checked); this.save(); }; $('cMusic').onchange = e => { Sound.setMusic(e.target.checked); this.save(); }; $('fSpeed').onchange = e => { UI.speed = +e.target.value; };
    $('bAgain').onclick = () => { $('end').close(); if (this.net) { this.playing = false; if (this.after === 'table') Net.rest(); else Net.leave(); this.menu(); return; } this.set.seed = newName(); this.menu(); }; $('bSame').onclick = () => { $('end').close(); this.begin(); }; $('end').addEventListener('cancel', e => e.preventDefault());
    window.addEventListener('beforeunload', e => { if (this.playing && !W.over && !W.teams[ME].out) e.preventDefault(); }); // Ctrl+W is one slip away from Ctrl+1 while steering with W
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.playing && !this.net && !UI.paused && !W.over) this.pause(); });
  },
  pause() { if (!this.playing || $('stop').open || $('end').open) return; UI.paused = true; $('stop').showModal(); },

  /* ---------- match ---------- */
  begin() { this.start({ me: 0, seats: [{ col: this.set.cols[0], fac: this.set.facs[0] }, ...this.set.foes.map((f, i) => ({ col: this.set.cols[i + 1], fac: this.set.facs[i + 1], ai: f })).filter(s => s.ai)], seed: this.set.seed, size: this.set.size, land: this.set.land, clime: this.set.clime }); },
  start({ me, seats, seed, size, land, clime, net }) {
    Sound.start(); this.net = !!net; this.seats = seats; ME = me; document.body.classList.toggle('net', this.net);
    const facs = seats.map((s, i) => facOf(s.fac, seed, i)); this.colours(seats.map(s => s.col), facs); document.body.classList.toggle('rot', facs[me] === 'rot');
    const m = generateMap(seed, size, land, seats.length, clime); setupMatch(m, { facs }); seats.forEach((s, i) => { if (s.ai) W.ais.push(new Commander(i, s.ai)); });
    R.human = me; if (this.art !== seats[me].col) { this.art = seats[me].col; UI.setArt(R.portraits()); } R.loadMap(m); document.body.classList.remove('menu'); const s = m.starts[me]; Object.assign(R.cam, { x: s.x, tx: s.x, z: s.y + 1, tz: s.y + 1, dist: 44, td: 27 });
    UI.reset(); this.acc = 0; this.playing = true; UI.paused = false; UI.say(facs[me] === 'rot' ? 'Grow a Maw next to the coal' : 'Build a Resource Refinery next to the coal', 'good'); UI.say(`${m.seed}: ${LANDS[m.land].name.toLowerCase()}, ${CLIMES[m.clime].toLowerCase()}`); Sound.ui('telegraph', 1); $('over').focus({ preventScroll: true });
  },
  finish(o) {
    if (!this.playing) return; const win = o.winner === ME, fell = W.teams[ME].outAt, seen = UI.watching; this.after = this.net && Net.room ? 'table' : 'menu'; UI.paused = true; UI.setMode(null); $('endTitle').textContent = win ? 'Victory' : seen ? 'Battle over' : 'Defeat'; $('endText').textContent = win ? `Every rival base lies in ruins after ${fmtTime(o.time)}.` : seen && o.winner >= 0 ? `${this.who(o.winner)} held the field after ${fmtTime(o.time)}. Your last building fell after ${fmtTime(fell)}.` : `Your last building fell after ${fmtTime(fell || o.time)}.`; Sound.ui(win ? 'win' : seen ? 'telegraph' : 'lose', .8);
    this.tally(); $('bAgain').textContent = this.net ? 'Back to the table' : 'New battle'; $('bSame').hidden = this.net; if ($('stop').open) $('stop').close(); $('end').showModal();
  },
  tally() {
    $('endTable').innerHTML = '<tr><th>Side</th><th>Built</th><th>Lost</th><th>Kills</th><th>Buildings razed</th><th>Coal sold</th></tr>' + W.teams.map(t => `<tr style="--c:${TEAMS[t.id].ui}"><td>${TEAMS[t.id].name}${t.id === ME ? ' (you)' : ', ' + esc(this.seats[t.id].ai ? LEVELS[this.seats[t.id].ai].name : this.seats[t.id].name)}</td><td>${t.stats.built}</td><td>${t.stats.lost}</td><td>${t.stats.kills}</td><td>${t.stats.razed}</td><td>${Math.round(t.stats.coal).toLocaleString('en')}</td></tr>`).join('');
  },
  /* this player is out, but the others fight on: stay and watch, with the whole map in view */
  fallen() { const w = W; setTimeout(() => { if (W !== w || W.over || !this.playing) return; W.reveal = true; UI.watch(true); Sound.ui('lose', .8); }, 1800); },
  /* online: the battle cannot go on */
  broken(why) {
    if (!this.playing) return; const T_ = { drift: ['Out of step', 'The computers in this battle stopped agreeing on what was happening, so it had to end. Nobody wins this one.'], replaced: ['Cut off', 'You were away for too long, and the computer took over your side.'], gone: ['Connection lost', 'The connection to the other players was lost.'] }[why];
    this.after = why === 'drift' ? 'table' : 'leave'; UI.setMode(null); UI.paused = true; $('endTitle').textContent = T_[0]; $('endText').textContent = T_[1]; this.tally(); $('bAgain').textContent = why === 'drift' ? 'Back to the table' : 'Back to the menu'; $('bSame').hidden = true; for (const d of document.querySelectorAll('dialog[open]')) d.close(); $('end').showModal();
  },
  loop(now) {
    requestAnimationFrame(t => this.loop(t)); const raw = (now - this.last) / 1000, dt = Math.max(0, Math.min(.1, raw)); this.last = now; /* the first frame can be stamped earlier than the clock it is measured from */ if (this.playing && UI.paused && !this.hold && !$('stop').open && !$('end').open) { UI.paused = false; $('over').focus({ preventScroll: true }); } // whichever way the menu was closed
    const menu = !this.playing, net = !menu && Net.match, run = menu ? 1 : net ? net.dead ? 0 : 1 : UI.paused ? 0 : UI.speed;
    if (net) { net.run(); this.acc = net.acc; const say = net.dead || W.over ? '' : net.notice(); if (say !== this.lag) { this.lag = say; $('lag').hidden = !say; $('lag').textContent = say; } } else this.acc += dt * run; let n = 0; const t0 = performance.now(); while (!net && this.acc >= RULES.dt && n < 8) { step(); this.acc -= RULES.dt; n++; if (performance.now() - t0 > 45) { this.acc = 0; break; } } if (n === 8) this.acc = 0;
    if (menu) this.tour(dt); else { if (!UI.paused) UI.scroll(dt); UI.syncBar(); UI.money(dt); UI.drawMini(dt); }
    R.frame(run ? dt : 0.0001, clamp(this.acc / RULES.dt, 0, 1), UI); UI.overlay(); if (!menu && run) Sound.tick();
    // step the resolution down on slow machines
    if (raw > .034 && raw < .3 && !document.hidden) this.slow++; else this.slow = Math.max(0, this.slow - .5); if (this.slow > 80 && R.quality > .55) { R.quality = R.quality > .8 ? .75 : .55; this.slow = 0; }
  },
};
Game.boot();
