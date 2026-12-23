'use strict';
/* Online play on an ordinary website: no accounts, and no server of our own.

   It gives net.js the same "room" that claude.ai gives it (peers, presence, join), built from two things:
   - Two free public message servers (MQTT over a web socket). They introduce the players to each other and
     carry the list of open games. Both are used at once, and either one is enough.
   - A direct link between every two players (a WebRTC data channel), which carries the battle. Where a
     network does not allow one, the same messages go through the message servers instead, only slower.

   Anybody can listen in on a public message server. So everything about one game is encrypted with a key
   made from its code, and everything between two players with a key only those two have. Only the list of
   open games is readable, and it holds nothing but the host's chosen name, the seats and the code. */

const Open = {
  SERVERS: ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'],
  ICE: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }],
  root: () => `cinderhall/${NETV}-${window.BUILD || 'dev'}`, // pages of different versions never meet
  posts: [], rooms: new Set(), cut: false, noDirect: false, // the last two are for tests: unplugged, and no direct links
  id: '', keys: null, pub: '', asleep: 0,

  random(n) { return Array.from(crypto.getRandomValues(new Uint8Array(n)), v => 'abcdefghjkmnpqrstuvwxyz23456789'[v % 31]).join(''); },
  publish(topic, bytes) { if (!this.cut) for (const p of this.posts) p.publish(topic, bytes); },
  subscribe(topic, fn) { for (const p of this.posts) p.subscribe(topic, fn); },
  unsubscribe(topic) { for (const p of this.posts) p.unsubscribe(topic); },
  up() { return !this.cut && this.posts.some(p => p.up); },

  async start() {
    if (!window.RTCPeerConnection || !window.WebSocket || !window.crypto || !crypto.subtle) return null;
    if (!this.hall) {
      this.id = this.random(12); this.keys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
      this.pub = Seal.text(new Uint8Array(await crypto.subtle.exportKey('raw', this.keys.publicKey)));
      this.posts = this.SERVERS.map(u => new Post(u)); this.hall = new Hall(); this.clock();
      addEventListener('pagehide', () => { for (const r of this.rooms) r.goodbye(); });
    }
    for (let i = 0; i < 120 && !this.up(); i++) await new Promise(r => setTimeout(r, 100)); return this.up() ? this.hall : null;
  },
  /* a worker keeps time, because timers in hidden pages all but stop */
  clock() {
    let last = performance.now(); const f = () => { const now = performance.now(), gap = now - last; last = now; for (const r of this.rooms) r.tick(now, gap > 2000 ? gap : 0); this.hall.tick(now); for (const p of this.posts) p.tick(now); };
    try { const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),50)'], { type: 'text/javascript' }))); w.onmessage = f; w.onerror = () => setInterval(f, 50); } catch (e) { setInterval(f, 50); }
  },
};

/* ---------- encryption ---------- */
const Seal = {
  enc: new TextEncoder(), dec: new TextDecoder(),
  text: b => btoa(String.fromCharCode(...b)), bytes: s => Uint8Array.from(atob(s), c => c.charCodeAt(0)),
  async lock(key, value) { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, this.enc.encode(JSON.stringify(value)))), out = new Uint8Array(12 + c.length); out.set(iv); out.set(c, 12); return out; },
  async open(key, b) { return JSON.parse(this.dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12)))); },
  /* a game's code gives the place to meet and the key to what is said there */
  async code(code) {
    const base = await crypto.subtle.importKey('raw', this.enc.encode(code), 'PBKDF2', false, ['deriveBits']), b = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: this.enc.encode('cinderhall'), iterations: 150000 }, base, 384));
    return { place: Array.from(b.slice(0, 16), v => v.toString(16).padStart(2, '0')).join(''), key: await crypto.subtle.importKey('raw', b.slice(16), 'AES-GCM', false, ['encrypt', 'decrypt']) };
  },
  async pair(pub) { const k = await crypto.subtle.importKey('raw', this.bytes(pub), { name: 'ECDH', namedCurve: 'P-256' }, false, []); return crypto.subtle.deriveKey({ name: 'ECDH', public: k }, Open.keys.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); },
};

/* ---------- one public message server: just enough MQTT 3.1.1 to publish and subscribe ---------- */
class Post {
  constructor(url) { this.url = url; this.subs = new Map(); this.up = false; this.wait = 1000; this.next = 0; this.heard = 0; this.pinged = 0; this.n = 0; this.dial(); }
  static str(s) { const b = Seal.enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; }
  static packet(head, body, tail) { const n = body.length + (tail ? tail.length : 0), len = []; let v = n; do { let b = v % 128; v = v / 128 | 0; if (v) b |= 128; len.push(b); } while (v); const out = new Uint8Array(1 + len.length + n); out[0] = head; out.set(len, 1); out.set(body, 1 + len.length); if (tail) out.set(tail, 1 + len.length + body.length); return out; }
  dial() {
    this.next = Infinity; this.rest = new Uint8Array(0); this.dialled = performance.now(); let ws; try { ws = this.ws = new WebSocket(this.url, 'mqtt'); } catch (e) { this.lost(); return; } ws.binaryType = 'arraybuffer';
    ws.onopen = () => { if (this.ws === ws) ws.send(Post.packet(0x10, [...Post.str('MQTT'), 4, 2, 0, 60, ...Post.str('ch' + Open.random(16))])); };
    ws.onmessage = e => { if (this.ws === ws) this.read(new Uint8Array(e.data)); }; ws.onclose = () => { if (this.ws === ws) this.lost(); };
  }
  lost() { const was = this.up; this.up = false; const ws = this.ws; this.ws = null; try { if (ws) ws.close(); } catch (e) { } this.next = performance.now() + this.wait * (.7 + Math.random() * .6); this.wait = Math.min(30000, this.wait * 2); if (was) Open.hall.changed(); }
  tick(now) {
    if (!this.ws) { if (now > this.next) this.dial(); return; } if (!this.up) { if (now - this.dialled > 15000) this.lost(); return; }
    if (now - this.pinged > (Open.rooms.size ? 2000 : 20000)) { if (this.pinged > this.heard && now - this.heard > 9000) { this.lost(); return; } this.pinged = now; this.put(Post.packet(0xc0, [])); }
  }
  put(b) { try { if (this.ws && this.ws.readyState === 1 && this.ws.bufferedAmount < 2e5) this.ws.send(b); } catch (e) { } }
  read(b) {
    this.heard = performance.now(); if (this.rest.length) { const j = new Uint8Array(this.rest.length + b.length); j.set(this.rest); j.set(b, this.rest.length); b = j; } let i = 0;
    for (;;) {
      let k = i + 1, len = 0, mul = 1, more = true; while (more && k < b.length && k < i + 5) { len += (b[k] & 127) * mul; mul *= 128; more = b[k++] > 127; }
      if (more || k + len > b.length) break; const kind = b[i] >> 4, body = b.subarray(k, k + len); i = k + len;
      if (kind === 2) { if (body[1]) { this.lost(); return; } this.up = true; this.wait = 1000; for (const t of this.subs.keys()) this.ask(t); Open.hall.changed(); Open.hall.who(); for (const r of Open.rooms) r.hello(); }
      else if (kind === 3) { const n = body[0] << 8 | body[1], f = this.subs.get(Seal.dec.decode(body.subarray(2, 2 + n))); if (f && !Open.cut) f(body.slice(2 + n)); }
    }
    this.rest = b.slice(i);
  }
  ask(topic) { this.n = this.n % 60000 + 1; this.put(Post.packet(0x82, [this.n >> 8, this.n & 255, ...Post.str(topic), 0])); }
  subscribe(topic, f) { this.subs.set(topic, f); if (this.up) this.ask(topic); }
  unsubscribe(topic) { if (this.subs.delete(topic) && this.up) { this.n = this.n % 60000 + 1; this.put(Post.packet(0xa2, [this.n >> 8, this.n & 255, ...Post.str(topic)])); } }
  publish(topic, bytes) { if (this.up) this.put(Post.packet(0x30, Post.str(topic), bytes)); }
}

/* what net.js sees of a hall or a room; listeners hear at most one change per task */
class Crowd {
  constructor() { this.mine = {}; this.ears = new Set(); this.snap = []; this.told = true; }
  list() { return []; }
  changed() { this.snap = [{ peer: Open.id, sameTab: true, isMe: true, kind: 'viewer', presence: this.mine }, ...this.list()]; if (!this.told) return; this.told = false; queueMicrotask(() => { this.told = true; for (const f of [...this.ears]) f({ peers: this.snap }); }); }
  peers() { return this.snap; }
  onPeers(f) { this.ears.add(f); setTimeout(() => { if (this.ears.has(f)) f({ peers: this.snap }); }, 0); return () => this.ears.delete(f); }
  async presence(patch) {
    const next = { ...this.mine }; for (const k in patch) if (patch[k] === null) delete next[k]; else next[k] = JSON.parse(JSON.stringify(patch[k]));
    if (JSON.stringify(next).length > 4096) throw { code: 'invalid_argument', message: 'over 4 KiB' }; this.mine = next; this.changed(); this.share();
  }
}

/* ---------- the hall: the public list of open games ---------- */
class Hall extends Crowd {
  constructor() { super(); this.others = new Map(); this.sentAt = 0; this.askedAt = -1e9; this.due = false; this.topic = Open.root() + '/hall'; Open.subscribe(this.topic, b => this.hear(b)); this.changed(); }
  list() { return [...this.others.values()]; }
  connected() { return Open.up(); }
  say(m) { Open.publish(this.topic, Seal.enc.encode(JSON.stringify(m))); }
  who() { const now = performance.now(); if (now - this.askedAt > 1500) { this.askedAt = now; this.say({ who: 1 }); } }
  share() { this.due = true; }
  hear(b) {
    let m; try { m = b.length < 600 ? JSON.parse(Seal.dec.decode(b)) : null; } catch (e) { } if (!m || typeof m !== 'object') return; if (m.who) { if (this.mine.G) this.due = true; return; }
    if (typeof m.id !== 'string' || !/^[a-z0-9]{12}$/.test(m.id) || m.id === Open.id) return; if (!m.G) { if (this.others.delete(m.id)) this.changed(); return; } if (typeof m.G !== 'object' || (this.others.size >= 60 && !this.others.has(m.id))) return;
    const was = this.others.get(m.id), text = JSON.stringify(m.G); if (was && was.text === text) { was.seen = performance.now(); return; } this.others.set(m.id, { peer: m.id, sameTab: false, isMe: false, kind: 'viewer', presence: { G: m.G }, text, seen: performance.now() }); this.changed();
  }
  tick(now) {
    const G = this.mine.G; if ((this.due && now - this.sentAt > 700) || (G && now - this.sentAt > 5000)) { if (G || this.shown) this.say({ id: Open.id, G: G || null }); this.shown = !!G; this.due = false; this.sentAt = now; }
    let gone = false; for (const [k, o] of this.others) if (now - o.seen > 16000) { this.others.delete(k); gone = true; } if (gone) this.changed();
  }
  async join(name) { for (const r of Open.rooms) if (r.name === name) return r; const r = new Room(name); await r.start(); return r; }
}

/* ---------- a room: the people in one game ---------- */
class Room extends Crowd {
  constructor(name) { super(); this.name = name; this.links = new Map(); this.n = Date.now(); this.open = true; this.queued = false; this.helloAt = -1e9; this.born = performance.now(); this.changed(); }
  list() { return [...this.links.values()].filter(l => l.peer).map(l => l.peer); }
  async start() {
    const c = await Seal.code(this.name); this.key = c.key; this.place = `${Open.root()}/${c.place}`; Open.rooms.add(this);
    Open.subscribe(this.place, b => this.meet(b)); Open.subscribe(`${this.place}/${Open.id}`, b => this.letter(b)); this.hello();
  }
  /* true while anything at all still arrives, so a player can tell "they are gone" from "I am cut off" */
  connected() { if (Open.cut) return false; let t = 0; for (const p of Open.posts) if (p.up) t = Math.max(t, p.heard); for (const l of this.links.values()) t = Math.max(t, l.heard); return performance.now() - t < 4500; }

  async hello(to) { if (!this.open || !this.key) return; if (!to) this.helloAt = performance.now(); const b = await Seal.lock(this.key, { id: Open.id, pub: Open.pub, to }); if (this.open) Open.publish(this.place, b); }
  async meet(b) {
    let m; try { m = await Seal.open(this.key, b); } catch (e) { return; } if (!this.open || !m || typeof m.id !== 'string' || !/^[a-z0-9]{12}$/.test(m.id) || m.id === Open.id || typeof m.pub !== 'string' || (m.to && m.to !== Open.id)) return;
    let l = this.links.get(m.id); if (!l) { if (this.links.size >= 10) return; l = new Link(this, m.id); this.links.set(m.id, l); try { l.key = await Seal.pair(m.pub); l.bye = await Seal.lock(l.key, ['b', null]); } catch (e) { this.links.delete(m.id); return; } l.state(); }
    const now = performance.now(); if (!m.to && now - l.answered > 400) { l.answered = now; this.hello(m.id); }
  }
  async letter(b) {
    const l = this.links.get(Seal.dec.decode(b.subarray(0, 12))); if (!l || !l.key) { if (performance.now() - this.helloAt > 1500) this.hello(); return; }
    let m; try { m = await Seal.open(l.key, b.slice(12)); } catch (e) { return; } l.take(m, false);
  }
  share() { this.n++; if (this.queued) return; this.queued = true; queueMicrotask(() => { this.queued = false; if (this.open) for (const l of this.links.values()) l.state(); }); }
  tick(now, slept) {
    if (now - this.helloAt > (this.links.size ? 12000 : now - this.born < 15000 ? 1500 : 6000)) this.hello();
    for (const l of [...this.links.values()]) { if (slept) { l.heard += slept; l.direct += slept; } if (now - l.heard > 9000) { this.drop(l); this.born = now; continue; } l.tick(now); }
  }
  drop(l) { l.close(); if (this.links.delete(l.id)) this.changed(); }
  goodbye() { for (const l of this.links.values()) { l.put('["b",null]'); if (l.bye) Open.publish(`${this.place}/${l.id}`, l.wrap(l.bye)); } }
  async leave() { if (!this.open) return; this.goodbye(); this.open = false; Open.rooms.delete(this); Open.unsubscribe(this.place); Open.unsubscribe(`${this.place}/${Open.id}`); this.ears.clear(); const ls = [...this.links.values()]; this.links.clear(); setTimeout(() => ls.forEach(l => l.close()), 400); }
}

/* ---------- one other player ---------- */
class Link {
  constructor(room, id) { const now = performance.now(); this.room = room; this.id = id; this.lead = Open.id < id; this.key = null; this.peer = null; this.seen = 0; this.heard = now; this.direct = -1e9; this.sentAt = 0; this.slowAt = 0; this.due = false; this.answered = -1e9; this.tries = 0; this.tryAt = now; this.pc = this.dc = null; this.mark = ''; this.name = new Uint8Array(Seal.enc.encode(Open.id)); }
  usable(now) { return !!this.dc && this.dc.readyState === 'open' && now - this.direct < 3000; }
  wrap(b) { const o = new Uint8Array(12 + b.length); o.set(this.name); o.set(b, 12); return o; }
  put(text) { try { if (!Open.cut && this.dc && this.dc.readyState === 'open' && this.dc.bufferedAmount < 65536) { this.dc.send(text); return true; } } catch (e) { } return false; }
  async post(m) { if (!this.key) return; const b = await Seal.lock(this.key, m); if (this.room.open) Open.publish(`${this.room.place}/${this.id}`, this.wrap(b)); }

  /* send everything I currently show; a lost copy is made good by the next one */
  state() {
    const now = performance.now(), m = ['p', this.room.n, this.room.mine]; if (!this.key) return; this.put(JSON.stringify(m)); if (this.usable(now)) { this.sentAt = now; this.due = false; return; }
    if (now - this.slowAt < 110) { this.due = true; return; } this.slowAt = this.sentAt = now; this.due = false; this.post(m);
  }
  tick(now) {
    if ((this.due && now - this.slowAt >= 110) || now - this.sentAt > 1000) this.state();
    if (this.usable(now)) { this.tries = 0; this.tryAt = now + 1500; } else if (this.lead && this.seen && now > this.tryAt && this.tries < 8 && !Open.noDirect) { this.tryAt = now + [8000, 8000, 12000, 20000][Math.min(3, this.tries)]; this.tries++; this.offer().catch(() => { }); }
  }
  take(m, direct) {
    if (!Array.isArray(m) || this.room.links.get(this.id) !== this) return; this.heard = performance.now(); if (direct) this.direct = this.heard;
    if (m[0] === 'p') { if (typeof m[1] !== 'number' || m[1] <= this.seen || !m[2] || typeof m[2] !== 'object' || Array.isArray(m[2])) return; const first = !this.seen; this.seen = m[1]; this.peer = { peer: this.id, sameTab: false, isMe: false, kind: 'viewer', presence: m[2] }; this.room.changed(); if (first) this.state(); }
    else if (m[0] === 'b') { if (m[1] === null || m[1] >= this.seen) this.room.drop(this); }
    else if (m[0] === 'o' && !this.lead && typeof m[1] === 'string' && typeof m[2] === 'string') this.answer(m[1], m[2]).catch(() => { });
    else if (m[0] === 'a' && this.lead && m[1] === this.mark && this.pc && this.pc.signalingState === 'have-local-offer') this.pc.setRemoteDescription({ type: 'answer', sdp: m[2] }).catch(() => { });
  }

  /* the direct connection: one side offers, the other answers, both through the message servers */
  wire(dc) { this.dc = dc; dc.onopen = () => { if (this.dc !== dc) return; this.direct = performance.now(); this.state(); }; dc.onmessage = e => { if (this.dc !== dc || Open.cut || typeof e.data !== 'string' || e.data.length > 9000) return; let m; try { m = JSON.parse(e.data); } catch (x) { return; } this.take(m, true); }; if (dc.readyState === 'open') dc.onopen(); }
  gathered(pc) { return new Promise(r => { if (pc.iceGatheringState === 'complete') { r(); return; } pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') r(); }); setTimeout(r, 1800); }); }
  fresh() { this.close(); return this.pc = new RTCPeerConnection({ iceServers: Open.ICE }); }
  async offer() { const pc = this.fresh(), mark = this.mark = Open.random(6); this.wire(pc.createDataChannel('c', { ordered: false, maxRetransmits: 0 })); await pc.setLocalDescription(await pc.createOffer()); await this.gathered(pc); if (this.pc === pc) this.post(['o', mark, pc.localDescription.sdp]); }
  async answer(mark, sdp) { if (mark === this.mark || Open.noDirect) return; const pc = this.fresh(); this.mark = mark; pc.ondatachannel = e => { if (this.pc === pc) this.wire(e.channel); }; await pc.setRemoteDescription({ type: 'offer', sdp }); await pc.setLocalDescription(await pc.createAnswer()); await this.gathered(pc); if (this.pc === pc) this.post(['a', mark, pc.localDescription.sdp]); }
  close() { const pc = this.pc; this.pc = this.dc = null; if (pc) try { pc.close(); } catch (e) { } }
}
