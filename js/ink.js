'use strict';
/* The sprite painter. Every pose of every unit and building is drawn once at start-up into flat
   colour, normal and depth plates, then inked: heavy contours, hard bands of light, cast blacks and
   a hot rim light. The battlefield itself is pure 2D: it only ever shows these finished sprites.
   Paint areas are stored as magenta and recoloured per side when drawn. */

const VIEW = { pitch: .87 }; VIEW.S = Math.sin(VIEW.pitch); VIEW.C = Math.cos(VIEW.pitch);
const SHEET = 2048, BLOCK = 1024, SS = 2, INK_LIGHT = [-.54, .43, .72];

const SPR = {};            // type -> { base[dir][frame], top[dir][frame], sh[dir], ... }
const ent = o => ({ walk: 0, sp: 0, recoil: 0, spin: 0, shotN: 0, cargo: 0, id: 1, tgt: 0, hs: '', charging: -99, _th: 0, th: 0, work: -9, opened: 0, ...o });
const WALK = { infantry: TAU / 6.2, mech: TAU / 2.5 };
const walkCycle = (n, len, o) => Array.from({ length: n }, (_, i) => ent({ walk: i / n * len, sp: 3, ...o }));

/* looping machinery for the buildings, f runs 0..1 */
const LOOP = {
  hq(set, f) { set(1, 0, 0, f * TAU / 5); set(2, 0, 0, -f * TAU / 5); set(3, 0, 0, -.9); set(4, 0, 0, .8); set(5, 0, 1.9 + Math.sin(f * TAU) * .18); set(6, 0, Math.sin(f * TAU + 1.2) * .45); },
  refinery(set, f) { set(1, f * TAU / 5 * 2); set(2, Math.sin(f * TAU) * .24); },
  barracks(set, f) { set(1, 0, 2.0 + Math.sin(f * TAU) * .34); },
  factory(set, f, door) { set(1, 0, 0, 0, 0, 0, Math.sin(f * TAU) * .5); set(2, 0, 0, 0, 0, door * .92, 0); set(3, 0, 0, f * TAU / 5); set(4, 0, 0, -f * TAU / 5 + .2); },
  pithead(set, f) { set(1, f * TAU / 5); },
  crane(set, f) { const s = Math.sin(f * TAU); set(1, 0, .5 + s * .62); set(2, Math.cos(f * TAU) * .07, 0, 0, 0, Math.sin(f * TAU * 2) * .16, Math.cos(f * TAU) * .22); set(3, 0, 0, s * 1.6); },
};
const ART = {
  swordsman: { foot: 1, dirs: 16, pitch: .76, scale: 1.2, frames: () => [...walkCycle(8, WALK.infantry), ent(), ...[1, .72, .42, .16].map(r => ent({ recoil: r, tgt: 1 })), ent({ charging: 99, sp: 3, walk: .25 })] },
  rifleman: { foot: 1, dirs: 16, pitch: .76, scale: 1.2, frames: () => [...walkCycle(8, WALK.infantry), ent(), ent({ tgt: 1 }), ent({ tgt: 1, recoil: .95 }), ent({ tgt: 1, recoil: .45 })] },
  trooper: { foot: 1, dirs: 16, pitch: .76, scale: 1.18, frames: () => [...walkCycle(8, WALK.infantry), ent(), ent({ tgt: 1 }), ent({ tgt: 1, recoil: .95 }), ent({ tgt: 1, recoil: .45 })] },
  bike: { dirs: 24, scale: 1.12, frames: () => [ent({ sp: 3 }), ent({ walk: .12, sp: 3 })] },
  tank: { dirs: 32, scale: 1.08, base: [0, 1], top: [2, 3], pivot: [0, .57, .08], frames: () => [ent({ sp: 1 }), ent({ walk: .1, sp: 1 })], tops: () => [ent()] },
  mech: { dirs: 24, topDirs: 32, scale: 1.05, base: [0, 2, 3, 4, 5], top: [1, 6, 7], pivot: [0, 1.23, 0], frames: () => [...walkCycle(8, WALK.mech, { sp: 1 }), ent()], tops: () => [ent(), ent({ recoil: 1, shotN: 1 }), ent({ recoil: 1, shotN: 2 })] },
  collector: { dirs: 24, scale: 1.05, frames: () => [0, 240, 500].map(c => ent({ cargo: c })) },
  gatling: { bld: 1, dirs: 1, topDirs: 32, base: [0], top: [1, 2], pivot: [0, .66, 0], frames: () => [ent()], tops: () => [ent(), ent({ spin: .5 })] },
  bombard: { bld: 1, dirs: 1, topDirs: 32, base: [0], top: [1, 2], pivot: [0, .92, 0], frames: () => [ent()], tops: () => [ent(), ent({ recoil: 1 })] },
  hq: { bld: 1, dirs: 1, loop: 8 }, refinery: { bld: 1, dirs: 4, loop: 8 }, barracks: { bld: 1, dirs: 1, loop: 6 }, factory: { bld: 1, dirs: 1, loop: 4, doors: [0, .5, 1] }, pithead: { bld: 1, dirs: 1, loop: 4 }, crane: { bld: 1, dirs: 1, loop: 14 },
  airship: { dirs: 16, scale: 1.35, frames: () => [ent()] },
};

const PLATE_V = `precision highp float;
  uniform mat4 viewMatrix, projectionMatrix; uniform float uShadow; uniform vec3 uSun;
  in vec3 position, normal, color; in vec4 aMat; in mat4 instanceMatrix;
  out vec3 vC, vN; out vec4 vM; out vec2 vD;
  void main(){ vec4 w = instanceMatrix * vec4(position, 1.); vD.y = w.y; if (uShadow > .5) { w.xz -= uSun.xz / uSun.y * max(w.y, 0.); w.y = 0.; }
    vec4 v = viewMatrix * w; vD.x = -v.z; vC = pow(color, vec3(1. / 2.2)); vM = aMat; vN = mat3(viewMatrix) * mat3(instanceMatrix) * normal; gl_Position = projectionMatrix * v; }`;
const PLATE_F = `precision highp float; uniform float uShadow; in vec3 vC, vN; in vec4 vM; in vec2 vD;
  layout(location=0) out vec4 g0; layout(location=1) out vec4 g1; layout(location=2) out vec4 g2;
  void main(){ float d = clamp((vD.x - 12.) / 16., 0., .9999) * 255., hi = floor(d);
    g0 = vec4(vC, .2 + .8 * clamp(vD.y / 5., 0., 1.)); vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
    g1 = uShadow > .5 ? vec4(0.) : vec4(n * .49 + .5, vM.x); g2 = vec4(hi / 255., d - hi, vM.w, vM.z / 2.6); }`;
const INK_V = `precision highp float; in vec3 position; in vec4 iRect; uniform vec2 uOrg; flat out vec4 vR; void main(){ vR = iRect; vec2 p = iRect.xy + (position.xy * .5 + .5) * iRect.zw; gl_Position = vec4(p / ${BLOCK}. * 2. - 1., 0., 1.); }`;
const INK_F = `precision highp float; precision highp int; uniform sampler2D uG0, uG1, uG2; uniform vec2 uOrg; uniform float uPx, uLine; flat in vec4 vR; out vec4 frag;
  const vec3 L = vec3(${INK_LIGHT.map(v => v.toFixed(3)).join(',')}), RIM = normalize(vec3(.86, .2, -.34)), INK = vec3(.022, .03, .045);
  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  bool inside(ivec2 p){ vec2 q = vec2(p) / ${SS}. ; return q.x >= vR.x && q.y >= vR.y && q.x < vR.x + vR.z && q.y < vR.y + vR.w; }
  float dep(ivec2 p){ vec4 g = texelFetch(uG2, p, 0); return (g.r * 255. + g.g) / 255. * 16.; }
  vec4 paint(ivec2 p){
    vec4 a = texelFetch(uG0, p, 0), b = texelFetch(uG1, p, 0), m = texelFetch(uG2, p, 0); bool cov = a.a > .1; vec2 fp = vec2(p) - vR.xy * ${SS}.; vec2 tp = fp / uPx;
    float wob = noise(tp * 7.), w1 = uLine * (.62 + .85 * wob), w2 = max(1., uLine * .5 * (.5 + wob)); float dc = cov ? dep(p) : 99., ink = 0., soft = 0.; vec3 N = b.xyz * 2. - 1.; bool flatSh = cov && b.r + b.g + b.b < .1; if (flatSh) return vec4(0., 0., 0., 1.);
    for (int i = 0; i < 12; i++) { float t = float(i) * .5236; ivec2 q = p + ivec2(round(vec2(cos(t), sin(t)) * w1)); if (!inside(q)) continue; vec4 s = texelFetch(uG0, q, 0); if (s.a < .1) continue; if (!cov) { vec4 sb = texelFetch(uG1, q, 0); if (sb.r + sb.g + sb.b > .1) { ink = 1.; break; } } else if (dc - dep(q) > .17) { ink = 1.; break; } }
    if (!cov) return ink > .5 ? vec4(INK, 1.) : vec4(0.);
    N = normalize(N);
    if (ink < .5) for (int i = 0; i < 4; i++) { ivec2 o = i == 0 ? ivec2(1,0) : i == 1 ? ivec2(0,1) : i == 2 ? ivec2(-1,0) : ivec2(0,-1); ivec2 q = p + ivec2(round(vec2(o) * w2)); if (!inside(q)) continue; vec4 s = texelFetch(uG0, q, 0); if (s.a < .1) continue; vec3 n2 = normalize(texelFetch(uG1, q, 0).xyz * 2. - 1.); vec4 m2 = texelFetch(uG2, q, 0);
      float crease = smoothstep(.72, .4, dot(N, n2)), ce = smoothstep(.12, .34, length(s.rgb - a.rgb) + abs(m2.b - m.b) * .6), step_ = smoothstep(.035, .08, dc - dep(q)); soft = max(soft, max(crease * .85, max(ce * .7, step_))); }
    // light
    float br = noise(tp * vec2(5., 11.) + 3.) * .6 + noise(tp * vec2(17., 26.)) * .4 - .5, l = dot(N, L) + br * .3, sh = 0.;
    for (int i = 1; i <= 14; i++) { float k = .035 + float(i) * float(i) * .0085; ivec2 q = p + ivec2(round(L.xy * k * uPx)); if (!inside(q)) break; if (texelFetch(uG0, q, 0).a < .1) continue; float dz = (dc - L.z * k) - dep(q); if (dz > .05 && dz < 1.9) { sh = 1.; break; } }
    if (sh > .5) l = min(l, .02 + br * .22);
    float h = (a.a - .2) / .8 * 5.; l -= smoothstep(.34, .0, h + br * .2) * .22;
    float hatch = step(.52 + l * 1.4, abs(fract((fp.x * .7 + fp.y) / (uLine * 2.1)) - .5) * 2.);
    float band = l > .5 ? 1.1 : l > .16 ? .74 : l > -.1 ? .4 : .17; if (l <= .03 && l > -.1) band = mix(.4, .16, hatch);
    vec3 R = 2. * N.z * N - vec3(0., 0., 1.); float metal = b.a, refl = R.y > .3 ? 1.12 : R.y > .02 ? .22 : .62, spec = step(.9 + br * .05, dot(R, L)) * (1. - sh);
    float tone = mix(band, clamp(band * .62 + refl * .42 * (.45 + band * .6), .1, 1.25), metal * .85);
    vec3 alb = a.rgb; float lum = dot(alb, vec3(.3, .59, .11)); alb = clamp(mix(vec3(lum), alb, 1.32), 0., 1.);
    vec3 cool = mix(vec3(.62, .92, 1.42), vec3(1.05, 1., .93), smoothstep(.2, .8, tone)), c = alb * tone * cool; c = max(c, INK * 1.4);
    float mag = tone * 1.08, hi = spec * .75; vec3 paintC = vec3(mag, min(hi, mag), mag);
    c = mix(c, vec3(1., .93, .72), spec * (metal * .92)); c.g = max(c.g, min(c.r, c.b)); c = mix(c, paintC, m.b);
    float fres = 1. - N.z, rim = step(.3, dot(N, RIM)) * step(.36, fres + br * .3) * smoothstep(.05, .3, h); c = mix(c, vec3(1., .47, .13) * (.62 + .5 * max(lum, m.b * .5)), rim * .9);
    float glow = m.a * 2.6; if (glow > .4) c = mix(a.rgb * 1.12, vec3(1., .93, .62), smoothstep(1.2, 2.4, glow) * .35 * (1. - soft));
    c = mix(c, INK, max(ink, soft * (glow > .4 ? .75 : 1.)));
    return vec4(clamp(c, 0., 1.), 1.);
  }
  void main(){ ivec2 p = ivec2(floor(gl_FragCoord.xy - uOrg)) * ${SS}; vec4 s = vec4(0.); for (int y = 0; y < ${SS}; y++) for (int x = 0; x < ${SS}; x++) s += paint(p + ivec2(x, y)); frag = s / ${SS * SS}.; }`;

const Ink = {
  px: 64, jobs: [], x: 0, y: 0, row: 0, block: 0,

  init(gl) {
    this.gl = gl; const dpr = Math.min(devicePixelRatio || 1, 2), small = Math.min(innerWidth, innerHeight) < 560; this.px = small ? 48 : dpr > 1.3 ? 80 : 64; W = W || { time: 2 };
    const o = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
    this.g = new THREE.WebGLMultipleRenderTargets(BLOCK * SS, BLOCK * SS, 3, o); for (const t of this.g.texture) Object.assign(t, o); this.g.scissorTest = true;
    const sun = new THREE.Vector3(-.72, .62, -.02); // shadows fall to the right
    this.plate = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: PLATE_V, fragmentShader: PLATE_F, side: THREE.DoubleSide, uniforms: { uShadow: { value: 0 }, uSun: { value: sun } } });
    this.inkM = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: INK_V, fragmentShader: INK_F, depthTest: false, depthWrite: false, uniforms: { uG0: { value: this.g.texture[0] }, uG1: { value: this.g.texture[1] }, uG2: { value: this.g.texture[2] }, uOrg: { value: new THREE.Vector2() }, uPx: { value: 1 }, uLine: { value: 4 } } });
    this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 40); this.quads = new THREE.Scene(); this.sets = {};
  },
  /* a model becomes one instanced mesh per part */
  set(name, model) {
    if (this.sets[name]) return this.sets[name]; const grp = new THREE.Group(), parts = model.parts.map(p => { const g = p.geo.build(), m = new THREE.InstancedMesh(g, this.plate, p.at.length); m.frustumCulled = false; grp.add(m); return { ...p, m, bb: hullOf(g), world: new THREE.Matrix4() }; });
    return this.sets[name] = { parts, grp };
  },
  drop(name) { const s = this.sets[name]; if (!s) return; for (const p of s.parts) { p.m.geometry.dispose(); p.m.dispose(); } delete this.sets[name]; },
  /* place the parts; returns the sprite's bounds on screen, in tiles */
  pose(j) {
    const s = j.set; for (let i = 0; i < s.parts.length; i++) setPose(i); if (j.pose) j.pose(setPose, j.e, 2.2, j.h, 0);
    _e.set(j.tilt || 0, j.h, j.roll || 0, 'YXZ'); _q.setFromEuler(_e); _root.compose(_v.set(0, 0, 0), _q, _s.set(j.scale, j.scale, j.scale)); if (j.pivot) _root.multiply(_w2.makeTranslation(-j.pivot[0], -j.pivot[1], -j.pivot[2]));
    const sp = Math.sin(j.pitch), cp = Math.cos(j.pitch); let x0 = 9e9, x1 = -9e9, y0 = 9e9, y1 = -9e9;
    s.parts.forEach((p, i) => {
      const k = i * 7, base = p.parent < 0 ? _root : s.parts[p.parent].world, sc = PV[k + 6], on = !j.only || j.only.includes(i); p.m.visible = on; _e.set(PV[k], PV[k + 1], PV[k + 2], 'YXZ'); _q.setFromEuler(_e); _s.set(sc, sc, sc);
      p.at.forEach((a, n) => {
        _loc.compose(_v.set(a[0] + PV[k + 3], a[1] + PV[k + 4], a[2] + PV[k + 5]), _q, _s); p.world.multiplyMatrices(base, _loc); p.m.setMatrixAt(n, p.world); if (!on) return;
        const H = p.bb; for (let c = 0; c < H.length; c += 3) { _v.set(H[c], H[c + 1], H[c + 2]).applyMatrix4(p.world); if (j.shadow) { const q = Math.max(0, _v.y); _v.x += q * .72 / .62; _v.y = 0; } const X = _v.x, Y = _v.z * sp - _v.y * cp; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
      }); p.m.instanceMatrix.needsUpdate = true;
    });
    return [x0, y0, x1, y1];
  },
  /* queue one drawing; the returned cell is filled in with its place on the sheet */
  job(o) { const j = { scale: 1, pitch: VIEW.pitch, h: 0, px: this.px, cell: {}, ...o }; this.jobs.push(j); return j.cell; },
  fit(j) {
    const b = this.pose(j), pad = 4 / j.px * (j.px > this.px ? j.px / this.px : 1), w = Math.min(BLOCK - 2, Math.ceil((b[2] - b[0] + pad * 2) * j.px)), h = Math.min(BLOCK - 2, Math.ceil((b[3] - b[1] + pad * 2) * j.px));
    if (this.x + w > BLOCK) { this.x = 0; this.y += this.row + 1; this.row = 0; } if (this.y + h > BLOCK) { this.block++; this.x = this.y = this.row = 0; }
    j.px_ = [this.x, this.y, w, h]; j.block = this.block; this.x += w + 1; this.row = Math.max(this.row, h);
    const L = this.block >> 2, bx = (this.block & 1) * BLOCK, by = (this.block >> 1 & 1) * BLOCK, c = j.cell; c.ox = b[0] - pad; c.oy = b[1] - pad; c.w = w / j.px; c.h = h / j.px; c.l = L; c.u0 = (bx + j.px_[0]) / SHEET; c.u1 = (bx + j.px_[0] + w) / SHEET; c.v0 = (by + j.px_[1]) / SHEET; c.v1 = (by + j.px_[1] + h) / SHEET;
  },
  /* draw queued cells of one block: plates first, then ink them onto the sheet */
  printBlock(jobs, target, layer, bx, by) {
    const r = this.gl, g = this.g, ac = r.autoClear; r.autoClear = false; g.viewport.set(0, 0, BLOCK * SS, BLOCK * SS); g.scissor.copy(g.viewport); r.setRenderTarget(g); r.setClearColor(0, 0); r.clear(true, true, false);
    for (const j of jobs) {
      const [x, y, w, h] = j.px_, c = j.cell; if (this.cur !== j.set) { if (this.cur) this.scene.remove(this.cur.grp); this.scene.add(j.set.grp); this.cur = j.set; } this.pose(j); const cam = this.cam; cam.left = c.ox; cam.right = c.ox + c.w; cam.top = -c.oy; cam.bottom = -c.oy - c.h; cam.updateProjectionMatrix(); cam.position.set(0, Math.sin(j.pitch) * 20, Math.cos(j.pitch) * 20); cam.rotation.set(-j.pitch, 0, 0); cam.updateMatrixWorld();
      this.plate.uniforms.uShadow.value = j.shadow ? 1 : 0; g.viewport.set(x * SS, y * SS, w * SS, h * SS); g.scissor.copy(g.viewport); r.setRenderTarget(g); r.render(this.scene, cam);
    }
    const groups = new Map(); for (const j of jobs) { const k = j.px; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(j); }
    target.viewport.set(bx, by, BLOCK, BLOCK); target.scissor.set(bx, by, BLOCK, BLOCK); target.scissorTest = true; r.setRenderTarget(target, layer); r.clear(true, false, false);
    for (const [px, L] of groups) {
      const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); geo.setIndex([0, 1, 2, 0, 2, 3]); geo.setAttribute('iRect', new THREE.InstancedBufferAttribute(new Float32Array(L.flatMap(j => j.px_)), 4)); geo.instanceCount = L.length;
      const q = new THREE.Mesh(geo, this.inkM); q.frustumCulled = false; this.quads.add(q); const u = this.inkM.uniforms; u.uOrg.value.set(bx, by); u.uPx.value = px * SS; u.uLine.value = clamp(px * .036, 1.6, 9) * SS; r.render(this.quads, this.cam); this.quads.remove(q); geo.dispose();
    }
    r.setRenderTarget(null); r.autoClear = ac;
  },
  plan() {
    const P = this.px, dirs = (n, f) => Array.from({ length: n }, (_, i) => f(i / n * TAU));
    for (const t in ART) {
      const a = ART[t], set = this.set(t, MODELS[t]), pose = a.loop ? null : POSE[t], S = SPR[t] = { dirs: a.dirs, topDirs: a.topDirs || a.dirs, scale: a.scale || 1, pivot: a.pivot, loop: a.loop, doors: a.doors }, o = { set, scale: a.scale || 1, pitch: a.pitch || VIEW.pitch }, still0 = ent();
      if (a.grow) S.grow = dirs(a.dirs, h => Array.from({ length: GROWN }, (_, i) => this.job({ ...o, px: P * .66, h, pose: s => { a.loop ? LOOP[t](s, 0, 0) : pose(s, still0); a.grow.forEach((win, p) => { const k = growPart((i + .6) / GROWN, win); PV[p * 7 + 6] *= k; if (set.parts[p].parent < 0) PV[p * 7 + 1] += (1 - k) * 1.5; }); } })));
      if (a.loop) { S.base = dirs(a.dirs, h => (a.doors || [0]).flatMap(d => Array.from({ length: a.loop }, (_, i) => this.job({ ...o, h, pose: s => LOOP[t](s, i / a.loop, d) })))); S.sh = dirs(a.dirs, h => this.job({ ...o, h, pose: s => LOOP[t](s, 0, 0), shadow: 1, px: P * .5 })); continue; }
      const F = a.frames(); S.base = dirs(a.dirs, h => F.map(e => this.job({ ...o, pose, e: { ...e, _th: h }, h: a.bld ? 0 : h, only: a.base })));
      S.sh = dirs(a.bld ? 1 : a.dirs, h => this.job({ ...o, pitch: VIEW.pitch, pose, e: { ...F[Math.min(8, F.length - 1)], _th: h }, h: a.bld ? 0 : h, shadow: 1, px: P * .5 }));
      if (a.top) { const T_ = a.tops(); S.top = dirs(S.topDirs, h => T_.map(e => this.job({ ...o, pose, e: { ...e, _th: h }, h: a.bld ? 0 : h, only: a.top, pivot: a.pivot }))); }
      if (a.foot) S.dead = dirs(a.dirs, h => this.job({ ...o, pitch: VIEW.pitch, pose, e: ent({ walk: .12, sp: 1.2, _th: h }), h, ...(a.side ? { roll: 1.4 } : { tilt: -1.45 }) }));
    }
    const still = (key, list, scale = 1) => { SPR[key] = list.map((m, i) => { const set = this.set(key + i, { parts: [part(m)] }); return { c: this.job({ set, scale }), sh: this.job({ set, scale, shadow: 1, px: P * .5 }) }; }); };
    still('conifer', [conifer(1), conifer(2), conifer(3), conifer(4)]); still('oak', [oak(1), oak(2), oak(3), oak(4)]); still('snag', [snag(1), snag(2), snag(3)]);
    still('crag', [1, 2, 3, 4, 5, 6].map(i => crag(i, 1))); still('stone', [1, 2, 3, 4].map(i => crag(i + 20, 0))); still('coal', [coalHeap(1), coalHeap(2), coalHeap(3)]); still('junk', junk());
    still('char', [1, 2, 3, 4, 5].map(charred)); still('stump', [1, 2, 3, 4].map(stump)); still('log', [1, 2, 3].map(log)); still('ruin', ruin()); still('chute', [chute()]);
    still('snowfir', [1, 2, 3, 4].map(snowFir)); still('snowsnag', [1, 2].map(i => snowed(snag(i), .5))); still('snowcrag', [1, 2, 3, 4, 5, 6].map(i => snowed(crag(i, 1), .2, .5))); still('snowstone', [1, 2, 3, 4].map(i => snowed(crag(i + 20, 0), .16, .1)));
    SPR.shell = { dirs: 16, base: dirs(16, h => [this.job({ set: this.set('shell', { parts: [part(G().cyl('brass', .03, .085, .26, 0, 0, 0, PI / 2).cyl('iron', .085, .085, .14, 0, 0, -.16, PI / 2))] }), h, scale: 1.2 })]) };
    still('glob', [G().blob('tar', .15, .15, .15, 0, 0, 0, 'glob', .3, 10).blob('furnace', .1, .1, .1, .05, .07, .05, 'glob2', .4, 8).blob('furnace', .07, .07, .07, -.08, -.03, .07, 'glob3', .4, 7)], 1.15); still('husk', [1, 2, 3].map(i => { const g = G(), r = new RNG('husk' + i); for (let k = 0; k < 4; k++) g.tube(k % 2 ? 'rotL' : 'rotD', [[r.range(-.12, .12), r.range(-.05, .1), r.range(-.12, .12)], [r.range(-.16, .16), r.range(.02, .16), r.range(-.16, .16)], [r.range(-.2, .2), r.range(0, .2), r.range(-.2, .2)]], .06, .012, 6); return g; }));
    SPR.chunk = { dirs: 8, base: dirs(8, h => [this.job({ set: this.set('chunk', { parts: [part(chunk())] }), h, tilt: h })]) };
  },
  async bake(progress) {
    this.plan(); this.x = this.y = this.row = this.block = 0; const T0 = performance.now(); for (const j of this.jobs) { const b = this.pose(j); j.tall = (b[3] - b[1]) * j.px; } this.jobs.sort((a, b) => b.tall - a.tall); for (const j of this.jobs) this.fit(j); const n = this.block + 1; this.mapBlock = Math.ceil(n / 4) * 4; this.layers = Math.ceil(n / 4) + 1;
    const S = this.sheet = new THREE.WebGLArrayRenderTarget(SHEET, SHEET, this.layers, { depthBuffer: false }); S.texture.generateMipmaps = false; S.texture.minFilter = THREE.LinearMipmapLinearFilter; S.texture.magFilter = THREE.LinearFilter; S.texture.format = THREE.RGBAFormat;
    for (let b = 0; b < n; b++) { this.printBlock(this.jobs.filter(j => j.block === b), S, b >> 2, (b & 1) * BLOCK, (b >> 1 & 1) * BLOCK); progress && progress((b + 1) / n); await new Promise(f => setTimeout(f)); }
    this.jobs = []; this.mips(); this.took = performance.now() - T0;
  },
  mips() { const c = this.gl.getContext(), t = this.gl.properties.get(this.sheet.texture).__webglTexture; c.activeTexture(c.TEXTURE0); c.bindTexture(c.TEXTURE_2D_ARRAY, t); c.generateMipmap(c.TEXTURE_2D_ARRAY); this.gl.resetState(); },
  /* bridges depend on the map, so they are drawn onto the last sheet when a battle starts */
  bridges(list) {
    if (!list.length) return []; const P = this.px; this.x = this.y = this.row = 0; this.block = this.mapBlock; this.jobs = [];
    const out = list.map((b, i) => { this.drop('bridge' + i); const set = this.set('bridge' + i, { parts: [part(bridgeGeo(b))] }), px = Math.min(P, 960 / (hyp(b.len, b.wid) + 2)); return this.job({ set, h: b.ang, px }); });
    for (const j of this.jobs) this.fit(j); for (let b = this.mapBlock; b <= Math.min(this.block, this.mapBlock + 3); b++) this.printBlock(this.jobs.filter(j => j.block === b), this.sheet, b >> 2, (b & 1) * BLOCK, (b >> 1 & 1) * BLOCK); this.jobs = []; this.mips(); return out;
  },
  /* sidebar portraits: the same ink at poster size, seen from lower down */
  portraits(colour) {
    const r = this.gl, W_ = 232, H_ = 168, rt = new THREE.WebGLRenderTarget(BLOCK, BLOCK, { depthBuffer: false }), out = {}, team = colour, buf = new Uint8Array(BLOCK * BLOCK * 4);
    for (const k in DEFS) {
      const a = ART[k], d = DEFS[k], set = this.sets[k], h = d.bld ? 0 : k === 'rifleman' ? .55 : .62, e = ent({ _th: d.bld ? .5 : h, cargo: 500, tgt: 1, walk: .2, ...POSTER[k] }), pose = a.loop ? s => LOOP[k](s, .1, 0) : POSE[k];
      const j = { set, h, e, pose, pitch: d.bld ? .52 : .36, scale: 1, px: 100, cell: {} }, b = this.pose(j); j.px = Math.min((W_ - 20) / (b[2] - b[0]), (H_ - (d.bld ? 18 : 8)) / (b[3] - b[1]) * (d.bld ? 1 : 1.12)); this.x = this.y = this.row = this.block = 0; this.fit(j); this.printBlock([j], rt, 0, 0, 0); const [, , w, hh] = j.px_; r.readRenderTargetPixels(rt, 0, 0, w, hh, buf);
      const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d'), im = g.createImageData(w, hh);
      for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const s = ((hh - 1 - y) * w + x) * 4, t = (y * w + x) * 4, A = buf[s + 3]; if (!A) continue; const f = 255 / A, R_ = buf[s] * f, G_ = buf[s + 1] * f, B_ = buf[s + 2] * f, q = Math.max(0, Math.min(R_, B_) - G_); im.data[t] = R_ - q + q * team[0]; im.data[t + 1] = G_ + q * team[1]; im.data[t + 2] = B_ - q + q * team[2]; im.data[t + 3] = A; }
      g.putImageData(im, 0, 0); out[k] = this.poster(c, d, W_, H_, k);
    }
    rt.dispose(); return out;
  },
  poster(spr, d, w, h, key) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), rng = new RNG(key), hot = d.fac === 'rot' ? d.bld ? ['#41562a', '#141d10', '#8a9c3c'] : d.veh ? ['#5c2f55', '#210f22', '#a8587c'] : ['#5f5a22', '#211d0c', '#b0a03e'] : d.bld ? ['#1d5a5c', '#0c2a31', '#3f8f86'] : d.veh ? ['#a5401c', '#45140f', '#e8862e'] : ['#8c2b2b', '#33101b', '#d9693a']; g.fillStyle = hot[1]; g.fillRect(0, 0, w, h);
    const cx = w * .5, cy = h * .62; g.fillStyle = hot[0]; for (let i = 0; i < 13; i++) { const a = i / 13 * TAU + rng.range(-.08, .08), b = a + rng.range(.14, .3); g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 300, cy + Math.sin(a) * 300); g.lineTo(cx + Math.cos(b) * 300, cy + Math.sin(b) * 300); g.fill(); }
    g.fillStyle = hot[2]; g.beginPath(); for (let i = 0; i <= 40; i++) { const a = i / 40 * TAU, r = h * (.36 + rng.range(-.035, .035)); g.lineTo(cx + Math.cos(a) * r * 1.25, cy - h * .08 + Math.sin(a) * r); } g.fill();
    g.fillStyle = '#070a0f'; g.beginPath(); g.moveTo(0, h); g.lineTo(0, h * .86); for (let i = 0; i <= 14; i++) g.lineTo(i / 14 * w, h * (.84 + rng.range(-.035, .045))); g.lineTo(w, h); g.fill();
    g.drawImage(spr, (w - spr.width) / 2, d.bld ? h - spr.height - 4 : Math.min(8, h - spr.height + 12)); for (let i = 0; i < 26; i++) { g.fillStyle = i % 3 ? '#ffb04a' : '#fff0c0'; const s = rng.range(.6, 2); g.fillRect(rng.range(0, w), rng.range(0, h), s, s); } return c.toDataURL('image/jpeg', .9);
  },
};
const POSTER = { swordsman: { recoil: .95 }, mech: { sp: 1, walk: .9 }, thornling: { recoil: .86 }, hound: { sp: 3, walk: 1.9 }, giant: { recoil: 1, shotN: 1 } }; // what each one is caught doing on its card
/* the outermost points of a shape, so every sprite is cut tight around it */
const RAYS = Array.from({ length: 160 }, (_, i) => { const y = 1 - (i + .5) / 80, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
function hullOf(g) { const P = g.attributes.position.array, S = new Set(), n = P.length; for (const [x, y, z] of RAYS) { let b = 0, m = -1e9; for (let i = 0; i < n; i += 3) { const d = P[i] * x + P[i + 1] * y + P[i + 2] * z; if (d > m) { m = d; b = i; } } S.add(b); } return Float32Array.from([...S].flatMap(i => [P[i], P[i + 1], P[i + 2]])); }
const PV = new Float32Array(16 * 7), _root = new THREE.Matrix4(), _loc = new THREE.Matrix4(), _w2 = new THREE.Matrix4();
const setPose = (i, rx = 0, ry = 0, rz = 0, ox = 0, oy = 0, oz = 0, s = 1) => { i *= 7; PV[i] = rx; PV[i + 1] = ry; PV[i + 2] = rz; PV[i + 3] = ox; PV[i + 4] = oy; PV[i + 5] = oz; PV[i + 6] = s; };
