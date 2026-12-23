'use strict';
/* Every sound is synthesised: noise bursts for guns and steam, rung metal for gears, a slow engine-room score. */
const Sound = {
  ctx: null, on: true, music: true, last: {}, voices: 0,
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    try {
      const c = this.ctx = new A(); this.out = c.createDynamicsCompressor(); this.out.threshold.value = -16; this.out.ratio.value = 5; this.master = c.createGain(); this.master.gain.value = this.on ? .8 : 0; this.out.connect(this.master); this.master.connect(c.destination);
      const n = c.sampleRate * 2, b = this.noise = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      this.bed = c.createGain(); this.bed.gain.value = this.music ? .5 : 0; this.bed.connect(this.master); this.next = c.currentTime + .3; this.beat = 0;
    } catch (e) { this.ctx = null; }
  },
  setOn(v) { this.on = v; if (this.ctx) this.master.gain.setTargetAtTime(v ? .8 : 0, this.ctx.currentTime, .05); },
  setMusic(v) { this.music = v; if (this.ctx) this.bed.gain.setTargetAtTime(v ? .5 : 0, this.ctx.currentTime, .3); },
  /* world sound: louder near the camera, panned by screen side, rate-limited per kind */
  at(k, x, z, v = 1) {
    if (!this.ctx || !this.on) return; const c = R.cam, dx = x - c.x, d = hyp(dx, z - c.z), g = v * clamp(1.15 - d / (c.dist * 1.5), 0, 1); if (g < .03) return;
    const t = this.ctx.currentTime, gap = { gat: .055, rifle: .05, stomp: .12, dig: .1, hit: .06, boom: .09, sword: .07, steam: .12, coin: .12, needle: .06, flame: .13, claw: .06, bite: .06, creak: .2, hiss: .2, spit: .05 }[k] || .04; if (t - (this.last[k] || 0) < gap || this.voices > 26) return; this.last[k] = t; this.play(k, g * .9, clamp(dx / c.dist, -.8, .8));
  },
  ui(k, v = .5) { if (this.ctx && this.on) this.play(k, v, 0); },
  env(g, t, a, v, d) { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(.0002, v), t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); },
  burst(v, d, f0, f1, q = .8, type = 'lowpass', pan = 0, delay = 0, a = .003, dest) {
    const c = this.ctx, t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner ? c.createStereoPanner() : null; s.buffer = this.noise; s.loop = true;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + d); this.env(g, t, a, v, d); s.connect(f); f.connect(g); if (p) { p.pan.value = pan; g.connect(p); p.connect(dest || this.out); } else g.connect(dest || this.out);
    s.start(t, Math.random() * 1.5); s.stop(t + a + d + .05); this.voices++; s.onended = () => this.voices--;
  },
  tone(v, d, f0, f1, type = 'sine', delay = 0, a = .004, dest) {
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + d); this.env(g, t, a, v, d); o.connect(g); g.connect(dest || this.out); o.start(t); o.stop(t + a + d + .05); this.voices++; o.onended = () => this.voices--;
  },
  ring(v, f, d, delay = 0) { for (const [k, a] of [[1, 1], [2.76, .5], [5.4, .25]]) this.tone(v * a, d / k ** .4, f * k, f * k * .995, 'sine', delay, .002); },
  play(k, v, p) {
    const r = .9 + Math.random() * .2;
    switch (k) {
      case 'rifle': this.burst(v * .8, .16, 3800 * r, 400, .7, 'lowpass', p); this.burst(v * .3, .5, 900, 160, .6, 'lowpass', p, .03); break;
      case 'gat': this.burst(v * .75, .07, 2600 * r, 700, 1, 'bandpass', p); this.tone(v * .25, .05, 190 * r, 80, 'square'); break;
      case 'cannon': this.burst(v, .5, 1500 * r, 70, .8, 'lowpass', p); this.tone(v * .9, .32, 120 * r, 34); break;
      case 'rocket': this.burst(v * .8, .6, 700, 2600, 1.4, 'bandpass', p); break;
      case 'sword': this.ring(v * .28, 1150 * r, .22); this.burst(v * .5, .12, 5200, 2200, 1.5, 'bandpass', p); break;
      case 'steam': this.burst(v * .7, .35, 5200, 3000, .5, 'highpass', p, 0, .02); break;
      case 'hit': this.burst(v, .3, 1100 * r, 90, .8, 'lowpass', p); this.tone(v * .5, .18, 100 * r, 38); break;
      case 'boom': this.burst(v * 1.1, 1.1, 900 * r, 40, .7, 'lowpass', p); this.tone(v, .6, 76 * r, 24); this.burst(v * .3, .5, 3500, 600, .6, 'bandpass', p, .05); break;
      case 'stomp': this.tone(v * .7, .16, 70 * r, 32); this.burst(v * .4, .1, 600, 120, .7, 'lowpass', p); this.burst(v * .25, .2, 4200, 2600, .6, 'highpass', p, .08); break;
      case 'dig': this.burst(v, .1, 900 * r, 300, 2.5, 'bandpass', p); break;
      case 'coin': this.ring(v * .3, 1700 * r, .12); break;
      case 'crack': this.burst(v, .22, 1700 * r, 260, 2.4, 'bandpass', p); break;
      case 'engine': this.tone(v * .35, 2.4, 62 * r, 74 * r, 'sawtooth', 0, .7, this.low()); this.tone(v * .3, 2.4, 124 * r, 146 * r, 'triangle', 0, .7); this.burst(v * .25, 2.2, 300, 240, 3, 'bandpass', p, 0, .8); break;
      case 'whistle': for (let i = 0; i < 3; i++) this.tone(v * .16, .7, 1500 - i * 160, 420 - i * 40, 'sine', i * .13, .05); break;
      // the Rotwood: wet, wooden and hungry
      case 'spit': this.burst(v * .8, .12, 1500 * r, 500, 2, 'bandpass', p); this.tone(v * .3, .14, 240 * r, 90, 'triangle'); break;
      case 'needle': this.burst(v * .6, .05, 4200 * r, 2200, 2.4, 'bandpass', p); break;
      case 'lob': this.burst(v * .8, .3, 420 * r, 120, 1.6, 'lowpass', p); this.tone(v * .5, .26, 110 * r, 52, 'sawtooth', 0, .02, this.low()); break;
      case 'splat': this.burst(v, .24, 760 * r, 120, 1.2, 'lowpass', p); this.burst(v * .4, .35, 2600, 900, .7, 'bandpass', p, .04); break;
      case 'claw': this.burst(v * .7, .1, 2900 * r, 1100, 1.6, 'bandpass', p); this.burst(v * .5, .08, 700, 200, 1, 'lowpass', p, .03); break;
      case 'bite': this.tone(v * .5, .13, 190 * r, 90, 'sawtooth', 0, .01, this.low()); this.burst(v * .7, .06, 1500 * r, 500, 2.4, 'bandpass', p, .05); break;
      case 'ram': this.tone(v * .9, .26, 92 * r, 34); this.burst(v * .9, .22, 900 * r, 110, .9, 'lowpass', p); this.burst(v * .4, .3, 2400, 500, 1.4, 'bandpass', p, .03); break;
      case 'flame': this.burst(v * .8, .32, 620 * r, 340, .7, 'lowpass', p, 0, .04); this.burst(v * .3, .3, 2400, 1400, .5, 'bandpass', p, 0, .05); break;
      case 'hiss': this.burst(v * .6, .5, 3400 * r, 1800, .8, 'bandpass', p, 0, .06); break;
      case 'snort': this.burst(v * .9, .22, 900 * r, 260, 2.2, 'bandpass', p, 0, .02); this.tone(v * .6, .4, 88 * r, 58, 'sawtooth', .04, .04, this.low()); break;
      case 'growl': for (const [f, d] of [[58, 0], [73, .05]]) this.tone(v * .5, .9, f * r, f * .7, 'sawtooth', d, .12, this.low()); this.burst(v * .3, .7, 260, 140, 2, 'bandpass', p, 0, .1); break;
      case 'groan': this.tone(v * .7, 1.2, 82 * r, 34, 'sawtooth', 0, .08, this.low()); this.burst(v * .8, .8, 520, 70, .8, 'lowpass', p, .12); this.burst(v * .5, .3, 1500 * r, 260, 2.4, 'bandpass', p, .2); break;
      case 'gasp': this.burst(v * .8, .28, 1300 * r, 320, 1.8, 'bandpass', p, 0, .03); break;
      case 'creak': for (let i = 0; i < 4; i++) this.burst(v * .45, .07, (700 + i * 130) * r, 420, 7, 'bandpass', p, i * .07 + Math.random() * .03); this.tone(v * .2, .4, 120 * r, 165 * r, 'sawtooth', 0, .1, this.low()); break;
      case 'wither': this.tone(v * .6, 2.2, 96, 28, 'sawtooth', 0, .2, this.low()); this.burst(v * .7, 2.2, 700, 90, .7, 'lowpass', p, 0, .15); for (let i = 0; i < 7; i++) this.burst(v * .5, .09, (500 + Math.random() * 900), 240, 4, 'bandpass', p, .15 + i * .24); break;
      case 'beat': this.tone(v * .6, .16, 58, 38); this.tone(v * .45, .18, 52, 34, 'sine', .2); break;
      case 'fall': this.burst(v * .7, .16, 420 * r, 110, .8, 'lowpass', p); break;
      case 'place': this.tone(v * .8, .3, 88, 32); this.burst(v * .7, .45, 700, 90, .7, 'lowpass', p); this.ring(v * .2, 420, .6, .08); break;
      case 'clank': this.ring(v * .35, 520 * r, .5); this.ring(v * .25, 760 * r, .4, .09); this.burst(v * .4, .5, 4200, 2200, .5, 'highpass', p, .12); break;
      case 'click': this.burst(v * .5, .03, 3200, 1600, 2, 'bandpass'); this.ring(v * .1, 2100, .05); break;
      case 'deny': this.tone(v * .3, .12, 170, 150, 'square'); this.tone(v * .3, .14, 140, 120, 'square', .13); break;
      case 'select': this.ring(v * .13, 1320 * r, .07); this.burst(v * .2, .03, 2400, 1400, 2, 'bandpass'); break;
      case 'order': this.ring(v * .12, 880 * r, .08); this.ring(v * .12, 1180 * r, .09, .06); break;
      case 'ready': this.ring(v * .3, 660, .5); this.ring(v * .3, 990, .7, .14); break;
      case 'alarm': for (let i = 0; i < 3; i++) this.tone(v * .28, .2, 520, 700, 'sawtooth', i * .26, .02); break;
      case 'telegraph': for (const [t, l] of [[0, .03], [.07, .03], [.14, .08], [.27, .03], [.34, .08]]) this.tone(v * .12, l, 780, 780, 'square', t, .002); break;
      case 'win': [392, 494, 587, 784].forEach((f, i) => this.ring(v * .5, f, 1.6, i * .2)); break;
      case 'lose': [330, 294, 247, 165].forEach((f, i) => this.tone(v * .4, 1.1, f, f * .98, 'triangle', i * .32, .03)); break;
    }
  },
  /* engine-room score: piston, clockwork and a low brass line, scheduled a little ahead */
  tick() {
    const c = this.ctx; if (!c || !this.on || !this.music) { if (c) this.next = Math.max(this.next, c.currentTime + .1); return; }
    while (this.next < c.currentTime + .25) {
      const b = this.beat++, d = Math.max(0, this.next - c.currentTime), bar = (b >> 4) % 8, root = [55, 55, 65.4, 49, 55, 55, 73.4, 61.7][bar], s = b % 16;
      if (s % 8 === 0) { this.tone(.28, .22, 72, 36, 'sine', d, .004, this.bed); this.burst(.12, .3, 2600, 1300, .5, 'highpass', 0, d + .12, .05, this.bed); }
      if (s % 8 === 4) this.burst(.12, .09, 500, 180, 1.4, 'bandpass', 0, d, .003, this.bed);
      if (s % 2 === 0) this.burst(.045, .02, 5200, 4200, 5, 'bandpass', s % 4 ? .3 : -.3, d, .001, this.bed);
      if (s === 0 || s === 6 || s === 11) for (const k of [1, 1.004, 1.5]) this.tone(.05, s ? .5 : 1.4, root * 2 * k, root * 2 * k, 'sawtooth', d, .05, this.low());
      if (bar % 2 && s === 8) for (const k of [4, 4.76, 6]) this.tone(.018, 1.7, root * k, root * k, 'triangle', d, .3, this.bed);
      this.next += .17;
    }
  },
  low() { if (!this._low) { this._low = this.ctx.createBiquadFilter(); this._low.type = 'lowpass'; this._low.frequency.value = 420; this._low.connect(this.bed); } return this._low; },
};
