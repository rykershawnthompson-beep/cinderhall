'use strict';
/* All art is built here from primitives. A model is a list of parts; each part is one merged
   geometry whose vertices carry colour, metalness, roughness, glow and a team-paint mask.
   Models face +z. One tile is one unit. */

//            colour    metal rough glow team
const MAT = {
  brass:   [0xe3a53a, .95, .33], brassD: [0xa8661f, .9, .46], copper: [0xd05c34, .92, .38], verd: [0x3f9f88, .4, .6],
  iron:    [0x4d6472, .85, .5],  ironD:  [0x25323d, .8, .58], steel: [0xc4d4dc, .95, .27], rust: [0x8e4524, .45, .8],
  team:    [0xffffff, .35, .42, 0, 1], cloth: [0xffffff, 0, .85, 0, 1],
  leather: [0x7d4526, 0, .75], coat: [0x4b4a55, 0, .9], coatD: [0x2b2c38, 0, .92], wood: [0x8f5c30, 0, .85], woodD: [0x59381f, 0, .9],
  brick:   [0xa04a35, 0, .92], brickD: [0x743027, 0, .95], stone: [0xc3b494, 0, .9], stoneD: [0x7d7767, 0, .95],
  slate:   [0x3a586b, .15, .62], skin: [0xe0a07a, 0, .7], soot: [0x14181d, .1, .9], coal: [0x2b3442, .55, .28],
  glow:    [0xffb646, 0, .5, 1.7], furnace: [0xff6a1c, 0, .6, 2.6], lens: [0x8ff7de, .1, .2, 1.3], glass: [0x3f6f78, .4, .12],
  leaf:    [0x5a7050, 0, .95, 0, .85], leafD: [0x43563f, 0, .95, 0, .8], bark: [0x5a4336, 0, .95], char: [0x35302f, 0, .95], charL: [0x5b5350, 0, .95], snow: [0xf4f9fc, 0, .9], oil: [0x1a1420, .7, .2], rock: [0x66727c, 0, .95, 0, .8], ember: [0xff8a2a, 0, .6, 1.6],
};


const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), _n3 = new THREE.Matrix3();

/* sides for a round part of radius r */
const SIDES = r => r < .035 ? 6 : r < .08 ? 10 : r < .16 ? 14 : r < .3 ? 18 : 24;
class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.m = []; }
  add(g, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const M = MAT[mat]; if (g.index) g = g.toNonIndexed();
    _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _m.compose(_v.set(x, y, z), _q, _s.set(1, 1, 1)); _n3.getNormalMatrix(_m);
    const P = g.attributes.position, N = g.attributes.normal; _c.setHex(M[0]).convertSRGBToLinear();
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i).applyMatrix4(_m); this.p.push(_v.x, _v.y, _v.z);
      _v.fromBufferAttribute(N, i).applyMatrix3(_n3).normalize(); this.n.push(_v.x, _v.y, _v.z);
      this.c.push(_c.r, _c.g, _c.b); this.m.push(M[1], M[2], M[3] || 0, M[4] || 0);
    }
    return this;
  }
  box(mat, w, h, d, x, y, z, rx, ry, rz) { return this.add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz); }
  cyl(mat, rt, rb, h, x, y, z, rx, ry, rz, seg = SIDES(Math.max(rt, rb)), open = false) { return this.add(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), mat, x, y, z, rx, ry, rz); }
  sph(mat, r, x, y, z, sy = 1, seg = SIDES(r)) { const g = new THREE.SphereGeometry(r, seg, Math.max(4, seg * .6 | 0)); g.scale(1, sy, 1); g.computeVertexNormals(); return this.add(g, mat, x, y, z); }
  dome(mat, r, x, y, z, sy = 1, seg = SIDES(r)) { const g = new THREE.SphereGeometry(r, seg, r < .2 ? 4 : 6, 0, TAU, 0, PI / 2); g.scale(1, sy, 1); return this.add(g, mat, x, y, z); }
  tor(mat, r, t, x, y, z, rx = PI / 2, ry = 0, rz = 0, seg = SIDES(r)) { return this.add(new THREE.TorusGeometry(r, t, r > .25 ? 5 : 4, seg), mat, x, y, z, rx, ry, rz); }
  /* box whose top face is resized: gables, hipped roofs, sloped armour */
  frus(mat, w, h, d, tw, td, x, y, z, rx, ry, rz) {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) if (P.getY(i) > 0) { P.setX(i, P.getX(i) * tw / w); P.setZ(i, P.getZ(i) * td / d); }
    g.computeVertexNormals(); return this.add(g, mat, x, y, z, rx, ry, rz);
  }
  gear(mat, r, t, teeth, x, y, z, rx = 0, ry = 0, rz = 0, hub = 'brassD') {
    const G = new Geo(), h = TAU / teeth;
    G.add(new THREE.TorusGeometry(r * .82, r * .15, 4, r > .25 ? 18 : 10), mat, 0, 0, 0, PI / 2);
    G.cyl(hub, r * .24, r * .24, t * 1.5, 0, 0, 0);
    for (let i = 0; i < teeth; i++) G.box(mat, r * .2, t, h * r * .5, Math.cos(i * h) * r * .97, 0, Math.sin(i * h) * r * .97, 0, -i * h, 0);
    const sp = r > .25 ? 5 : 3; for (let i = 0; i < sp; i++) { const a = i * TAU / sp; G.box(mat, r * .7, t * .6, r * .13, Math.cos(a) * r * .45, 0, Math.sin(a) * r * .45, 0, -a, 0); }
    return this.merge(G, x, y, z, rx, ry, rz);
  }
  merge(G, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _m.compose(_v.set(x, y, z), _q, _s.set(1, 1, 1)); _n3.getNormalMatrix(_m);
    for (let i = 0; i < G.p.length; i += 3) {
      _v.set(G.p[i], G.p[i + 1], G.p[i + 2]).applyMatrix4(_m); this.p.push(_v.x, _v.y, _v.z);
      _v.set(G.n[i], G.n[i + 1], G.n[i + 2]).applyMatrix3(_n3).normalize(); this.n.push(_v.x, _v.y, _v.z);
    }
    for (const v of G.c) this.c.push(v); for (const v of G.m) this.m.push(v);
    return this;
  }
  rivets(mat, x0, y0, z0, x1, y1, z1, n, s = .03) { for (let i = 0; i < n; i++) { const k = n > 1 ? i / (n - 1) : 0; this.box(mat, s, s, s, lerp(x0, x1, k), lerp(y0, y1, k), lerp(z0, z1, k)); } return this; }
  /* banded smokestack with a dark mouth */
  stack(r, h, x, y, z, mat = 'iron') {
    this.cyl(mat, r * .82, r, h, x, y + h / 2, z, 0, 0, 0, 12); this.tor('brass', r * .9, r * .16, x, y + h * .96, z); this.tor('brassD', r * .97, r * .13, x, y + h * .4, z);
    return this.cyl('soot', r * .68, r * .68, .02, x, y + h + .012, z, 0, 0, 0, 10);
  }
  brickStack(r, h, x, y, z) {
    this.cyl('brick', r * .72, r, h, x, y + h / 2, z, 0, 0, 0, 10); this.cyl('stoneD', r * .95, r * .8, h * .06, x, y + h * .97, z, 0, 0, 0, 10);
    this.cyl('iron', r * .9, r * .9, h * .03, x, y + h * .5, z, 0, 0, 0, 10); return this.cyl('soot', r * .62, r * .62, .02, x, y + h + .015, z, 0, 0, 0, 10);
  }
  window(x, y, z, w, h, side = 0) { // side: 0 front, 1 left/right wall
    const a = side ? [.05, h + .08, w + .08] : [w + .08, h + .08, .05], b = side ? [.07, h, w] : [w, h, .07];
    this.box('stone', ...a, x, y, z); this.box('glow', ...b, x, y, z);
    return side ? this.box('ironD', .09, .025, w, x, y, z).box('ironD', .09, h, .025, x, y, z) : this.box('ironD', w, .025, .09, x, y, z).box('ironD', .025, h, .09, x, y, z);
  }
  slab(w, d) { this.box('stoneD', w, .16, d, 0, .04, 0); this.box('stone', w - .16, .1, d - .16, 0, .1, 0); return this; }
  pipe(mat, r, pts) {
    for (let i = 1; i < pts.length; i++) {
      const a = new THREE.Vector3(...pts[i - 1]), b = new THREE.Vector3(...pts[i]), d = b.clone().sub(a), L = d.length();
      const g = new THREE.CylinderGeometry(r, r, L, 8), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      g.applyQuaternion(q); const c = a.add(b).multiplyScalar(.5); this.add(g, mat, c.x, c.y, c.z); this.sph(mat, r * 1.25, ...pts[i], 1, 8);
    }
    return this;
  }
  build() { // weld identical vertices so the GPU can reuse them
    const { p, n, c, m } = this, N = p.length / 3, seen = new Map(), idx = new Uint32Array(N), P = [], O = [], C = [], M = []; let k = 0;
    for (let i = 0; i < N; i++) {
      const a = i * 3, b = i * 4, key = Math.round(p[a] * 2e3) + ',' + Math.round(p[a + 1] * 2e3) + ',' + Math.round(p[a + 2] * 2e3) + ',' + Math.round(n[a] * 30) + ',' + Math.round(n[a + 1] * 30) + ',' + Math.round(n[a + 2] * 30) + ',' + Math.round((c[a] * 7 + c[a + 1] * 31 + c[a + 2] * 131 + m[b + 2] * 3 + m[b + 3]) * 400);
      let j = seen.get(key); if (j === undefined) { j = k++; seen.set(key, j); P.push(p[a], p[a + 1], p[a + 2]); O.push(n[a], n[a + 1], n[a + 2]); C.push(c[a], c[a + 1], c[a + 2]); M.push(m[b], m[b + 1], m[b + 2], m[b + 3]); }
      idx[i] = j;
    }
    const g = new THREE.BufferGeometry(); g.setIndex(new THREE.BufferAttribute(k < 65536 ? new Uint16Array(idx) : idx, 1));
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(O, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aMat', new THREE.Float32BufferAttribute(M, 4));
    return g;
  }
}
const G = () => new Geo();
const part = (geo, at = [0, 0, 0], parent = -1) => ({ geo, at: Array.isArray(at[0]) ? at : [at], parent });

/* ================= infantry ================= */
function legs(boot, cloth, w = .1) {
  const leg = () => G().box(cloth, w, .24, w * 1.1, 0, -.11, 0).box(boot, w * 1.12, .2, w * 1.2, 0, -.29, 0).box(boot, w * 1.15, .07, w * 1.9, 0, -.37, .035).box('brassD', w * 1.25, .05, w * 1.3, 0, -.2, .005);
  return [leg(), leg()];
}
const MODELS = {};

MODELS.swordsman = (() => {
  const b = G();
  b.frus('cloth', .3, .3, .22, .27, .19, 0, .54, 0).box('leather', .29, .05, .23, 0, .42, 0).box('brass', .07, .05, .03, 0, .42, .115);
  b.frus('brass', .27, .2, .08, .2, .06, 0, .62, .1).rivets('brassD', -.09, .56, .15, .09, .56, .15, 4, .02);
  b.box('cloth', .34, .17, .22, 0, .34, -.02).box('leather', .05, .17, .225, 0, .34, -.018);
  b.sph('brass', .1, 0, .82, 0, 1.05, 12).box('ironD', .15, .05, .06, 0, .81, .075).box('lens', .045, .035, .02, -.035, .815, .105).box('lens', .045, .035, .02, .035, .815, .105);
  b.box('team', .05, .15, .25, 0, .945, -.01).box('steel', .12, .05, .05, 0, .755, .085);
  b.cyl('copper', .1, .1, .27, 0, .62, -.17).tor('brass', .1, .014, 0, .7, -.17).tor('brass', .1, .014, 0, .54, -.17).stack(.032, .2, -.07, .72, -.2).stack(.032, .2, .07, .72, -.2);
  b.sph('team', .105, -.195, .7, 0, .9, 10).sph('team', .105, .195, .7, 0, .9, 10);
  const [l, r] = legs('ironD', 'coat');
  const arm = G().box('cloth', .08, .2, .085, 0, -.1, 0).box('brass', .085, .15, .09, 0, -.25, 0).box('leather', .07, .07, .07, 0, -.35, 0);
  arm.box('brassD', .2, .035, .05, 0, -.36, .06).cyl('leather', .02, .02, .16, 0, -.36, 0, PI / 2);
  arm.frus('steel', .085, .7, .022, .05, .012, 0, -.36, .45, PI / 2).cyl('brass', .035, .035, .1, 0, -.36, .1, PI / 2);
  for (let i = 0; i < 6; i++) arm.box('iron', .11 - i * .006, .018, .035, 0, -.36, .18 + i * .1);
  const armL = G().box('cloth', .08, .2, .085, 0, -.1, 0).box('brass', .085, .15, .09, 0, -.25, 0).box('leather', .07, .07, .07, 0, -.35, 0);
  return { h: 1.15, parts: [part(b), part(l, [-.075, .4, 0]), part(r, [.075, .4, 0]), part(arm, [.2, .68, 0]), part(armL, [-.2, .68, 0])], stacks: [[-.07, .95, -.2, .5, .1], [.07, .95, -.2, .5, .1]], muz: [[.6, .7, .2]] };
})();

MODELS.rifleman = (() => {
  const b = G();
  b.frus('cloth', .27, .3, .2, .25, .17, 0, .56, 0).box('leather', .28, .045, .21, 0, .43, 0).box('brass', .05, .045, .02, 0, .43, .11);
  b.frus('cloth', .25, .28, .21, .33, .25, 0, .32, -.03).box('leather', .05, .34, .02, .02, .56, .1, 0, 0, .5).box('leather', .1, .12, .07, -.17, .4, .02);
  b.sph('skin', .078, 0, .8, .005, 1.1, 10).box('coatD', .16, .05, .1, 0, .74, -.01);
  b.cyl('coatD', .165, .165, .018, 0, .855, 0).cyl('coatD', .092, .1, .15, 0, .93, 0).cyl('team', .106, .108, .055, 0, .89, 0);
  b.box('lens', .035, .03, .02, -.03, .81, .075).box('lens', .035, .03, .02, .03, .81, .075).box('brassD', .12, .012, .02, 0, .81, .07);
  b.box('team', .11, .045, .15, -.16, .71, 0).box('team', .11, .045, .15, .16, .71, 0).box('leather', .18, .2, .08, 0, .58, -.14).cyl('copper', .035, .035, .2, .05, .72, -.14, 0, 0, PI / 2);
  const [l, r] = legs('leather', 'coat', .09);
  const arm = G().box('cloth', .07, .2, .075, 0, -.09, 0).box('leather', .06, .16, .065, -.03, -.22, .05, -.6);
  // the long flintlock is held level, so it is modelled along -y of the raised arm
  arm.box('wood', .045, .3, .07, -.06, -.12, .03).box('wood', .035, .42, .04, -.06, -.42, .045).cyl('steel', .016, .018, .75, -.06, -.55, .075).tor('brass', .022, .006, -.06, -.8, .075, 0).tor('brass', .022, .006, -.06, -.6, .075, 0)
    .box('brass', .05, .08, .04, -.06, -.26, .085).box('brassD', .02, .05, .04, -.06, -.23, .12).box('steel', .012, .18, .012, -.06, -1.0, .06);
  const armL = G().box('cloth', .07, .18, .075, 0, -.09, 0).box('leather', .06, .2, .065, .05, -.25, .0, 0, 0, .35);
  return { h: 1.1, parts: [part(b), part(l, [-.07, .4, 0]), part(r, [.07, .4, 0]), part(arm, [.18, .67, .02]), part(armL, [-.17, .67, .02])], muz: [[1.1, .68, .1]] };
})();

MODELS.trooper = (() => {
  const b = G();
  b.frus('brass', .44, .36, .34, .5, .36, 0, .66, 0).box('team', .3, .2, .05, 0, .68, .18).rivets('brassD', -.13, .76, .21, .13, .76, .21, 4, .026).rivets('brassD', -.13, .6, .21, .13, .6, .21, 4, .026);
  b.box('ironD', .4, .1, .32, 0, .44, 0).frus('brassD', .42, .14, .34, .36, .3, 0, .36, 0);
  b.dome('brass', .17, 0, .86, .02, 1.05).cyl('brassD', .18, .19, .06, 0, .86, .02).cyl('ironD', .075, .075, .05, 0, .93, .15, PI / 2).cyl('furnace', .055, .055, .06, 0, .93, .152, PI / 2, 0, 0, 10).box('ironD', .11, .012, .02, 0, .93, .185).box('brass', .03, .05, .22, 0, 1.04, .0);
  b.sph('team', .15, -.32, .84, 0, .8, 12).sph('team', .15, .32, .84, 0, .8, 12).tor('brass', .15, .018, -.32, .8, 0).tor('brass', .15, .018, .32, .8, 0);
  b.cyl('copper', .17, .17, .42, 0, .72, -.27).dome('copper', .17, 0, .93, -.27, .6).tor('brass', .172, .02, 0, .84, -.27).tor('brass', .172, .02, 0, .6, -.27).stack(.05, .3, -.13, .9, -.3).stack(.05, .3, .13, .9, -.3).box('furnace', .14, .08, .03, 0, .56, -.44);
  const leg = () => G().box('iron', .13, .2, .14, 0, -.1, 0).frus('brass', .2, .22, .22, .15, .17, 0, -.28, 0).box('ironD', .21, .07, .3, 0, -.37, .03).sph('brass', .085, 0, -.18, .06, 1, 8);
  const arm = G().box('iron', .12, .2, .13, 0, -.1, 0).box('brass', .15, .2, .16, 0, -.26, 0);
  // rocket lance, along -y of the raised arm
  arm.cyl('iron', .085, .085, .62, .03, -.38, .1).cyl('brass', .115, .095, .14, .03, -.72, .1).cyl('soot', .07, .07, .02, .03, -.8, .1).tor('brass', .09, .02, .03, -.46, .1, 0).tor('brass', .09, .02, .03, -.24, .1, 0).cyl('copper', .05, .05, .3, .13, -.3, .15).box('team', .04, .3, .1, -.06, -.4, .12);
  const armL = G().box('iron', .12, .2, .13, 0, -.1, 0).box('brass', .15, .2, .16, 0, -.26, 0).box('ironD', .11, .1, .12, 0, -.4, .02);
  return { h: 1.35, parts: [part(b), part(leg(), [-.12, .4, 0]), part(leg(), [.12, .4, 0]), part(arm, [.36, .8, 0]), part(armL, [-.36, .8, 0])], stacks: [[-.13, 1.22, -.3, 1, .14], [.13, 1.22, -.3, 1, .14]], muz: [[.85, .86, .38]] };
})();

/* ================= vehicles ================= */
MODELS.bike = (() => {
  const b = G();
  b.cyl('copper', .13, .13, .5, 0, .36, .1, PI / 2).tor('brass', .132, .018, 0, .36, .28, 0).tor('brass', .132, .018, 0, .36, -.02, 0).cyl('brass', .1, .135, .06, 0, .36, .38, PI / 2).cyl('furnace', .06, .06, .02, 0, .36, .415, PI / 2);
  b.box('ironD', .16, .1, 1.0, 0, .24, 0).frus('team', .24, .14, .42, .12, .3, 0, .52, .08).box('leather', .2, .07, .34, 0, .5, -.28).box('iron', .07, .07, .4, -.16, .25, -.05).box('iron', .07, .07, .4, .16, .25, -.05);
  b.pipe('brass', .03, [[.16, .3, .2], [.2, .24, -.2], [.2, .34, -.6]]).pipe('brass', .03, [[-.16, .3, .2], [-.2, .24, -.2], [-.2, .34, -.6]]);
  b.stack(.045, .26, -.12, .45, -.12).stack(.045, .26, .12, .45, -.12);
  b.frus('team', .2, .1, .34, .12, .24, 0, .5, -.58).box('iron', .06, .34, .05, 0, .42, .5, -.35).box('brass', .46, .03, .03, 0, .66, .4).box('glow', .09, .09, .05, 0, .56, .52);
  // rider
  b.frus('coat', .2, .26, .16, .23, .15, 0, .7, -.22, .25).sph('leather', .085, 0, .9, -.14, 1.05, 10).box('lens', .11, .035, .02, 0, .91, -.055).box('coat', .06, .24, .06, -.16, .7, -.02, -1.1, 0, .1).box('coat', .06, .24, .06, .16, .7, -.02, -1.1, 0, -.1).box('coatD', .08, .24, .09, -.13, .45, -.12, -.9).box('coatD', .08, .24, .09, .13, .45, -.12, -.9).box('cloth', .1, .02, .26, 0, .82, -.34, .3);
  const wheel = r => { const w = G(); w.tor('soot', r, .06, 0, 0, 0, 0, PI / 2, 0, 20); w.tor('brass', r * .74, .02, 0, 0, 0, 0, PI / 2, 0, 16); w.cyl('brass', .05, .05, .13, 0, 0, 0, 0, 0, PI / 2, 8); for (let i = 0; i < 6; i++) w.box('iron', .02, r * 1.5, .02, 0, 0, 0, i * PI / 6); return w; };
  const gun = G().cyl('iron', .045, .045, .1, 0, 0, -.06, PI / 2, 0, 0, 8); for (let i = 0; i < 5; i++) gun.cyl('steel', .012, .012, .34, Math.cos(i * TAU / 5) * .03, Math.sin(i * TAU / 5) * .03, .12, PI / 2, 0, 0, 6); gun.tor('brass', .036, .01, 0, 0, .26, 0, 0, 0, 10);
  return { h: 1.05, parts: [part(b), part(wheel(.21), [0, .27, .62]), part(wheel(.23), [0, .29, -.55]), part(gun, [[-.17, .46, .42], [.17, .46, .42]])], stacks: [[-.12, .74, -.12, 1.2, .12], [.12, .74, -.12, 1.2, .12]], muz: [[.75, .46, .17], [.75, .46, -.17]] };
})();

MODELS.tank = (() => {
  const h = G();
  for (const s of [-1, 1]) {
    h.box('soot', .26, .1, 1.3, s * .45, .42, 0).box('soot', .26, .1, 1.2, s * .45, .06, 0).cyl('soot', .2, .2, .26, s * .45, .24, .62, 0, 0, PI / 2, 14).cyl('soot', .2, .2, .26, s * .45, .24, -.62, 0, 0, PI / 2, 14).box('ironD', .2, .3, 1.24, s * .45, .24, 0);
    for (let i = 0; i < 11; i++) h.box('iron', .29, .03, .05, s * .45, .475, -.62 + i * .124);
    h.box('team', .32, .035, 1.06, s * .46, .53, -.03).box('brass', .02, .05, 1.06, s * .625, .52, -.03).rivets('brassD', s * .63, .53, -.5, s * .63, .53, .44, 7, .03);
  }
  h.frus('iron', .7, .3, 1.3, .56, 1.08, 0, .42, .02).box('brass', .5, .03, .04, 0, .5, .6).box('glow', .08, .08, .03, -.2, .42, .67).box('glow', .08, .08, .03, .2, .42, .67).rivets('brassD', -.25, .34, .67, .25, .34, .67, 6, .03);
  h.cyl('copper', .19, .19, .56, 0, .64, -.52, 0, 0, PI / 2).tor('brass', .192, .022, -.17, .64, -.52, 0, PI / 2).tor('brass', .192, .022, .17, .64, -.52, 0, PI / 2).box('furnace', .2, .1, .03, 0, .58, -.71).stack(.075, .36, -.2, .72, -.62).stack(.075, .36, .2, .72, -.62);
  const wheel = G().cyl('brass', .13, .13, .06, 0, 0, 0, 0, 0, PI / 2, 9).cyl('ironD', .05, .05, .09, 0, 0, 0, 0, 0, PI / 2, 6); for (let i = 0; i < 4; i++) wheel.box('brassD', .05, .31, .05, 0, 0, 0, i * PI / 4);
  const t = G();
  t.cyl('ironD', .34, .36, .07, 0, .03, 0).cyl('team', .27, .33, .2, 0, .15, 0, 0, 0, 0, 12).dome('brass', .27, 0, .25, 0, .55).tor('brassD', .3, .02, 0, .17, 0).cyl('iron', .1, .11, .07, .08, .4, -.06).box('ironD', .1, .02, .14, .08, .45, -.14, -.6).box('iron', .26, .2, .16, 0, .16, .27).rivets('brass', -.22, .1, .26, .22, .1, .26, 5, .025).box('leather', .3, .12, .14, 0, .14, -.34);
  const g = G().cyl('iron', .058, .075, .72, 0, 0, .4, PI / 2).cyl('brass', .082, .07, .13, 0, 0, .74, PI / 2).cyl('soot', .05, .05, .02, 0, 0, .81, PI / 2).tor('brass', .072, .016, 0, 0, .22, 0).tor('brass', .066, .014, 0, 0, .48, 0);
  return { h: 1.2, parts: [part(h), part(wheel, [[-.6, .24, .6], [-.6, .24, .2], [-.6, .24, -.2], [-.6, .24, -.6], [.6, .24, .6], [.6, .24, .2], [.6, .24, -.2], [.6, .24, -.6]]), part(t, [0, .57, .08]), part(g, [0, .17, .3], 2)], stacks: [[-.2, 1.1, -.62, 1.6, .2], [.2, 1.1, -.62, 1.6, .2]], muz: [[1.15, .76, 0]], pivot: .08 };
})();

MODELS.mech = (() => {
  const p = G().box('ironD', .56, .2, .34, 0, 0, 0).cyl('brass', .16, .16, .7, 0, 0, 0, 0, 0, PI / 2).cyl('iron', .2, .24, .14, 0, .14, 0);
  const t = G();
  t.frus('iron', .74, .3, .62, .92, .74, 0, .2, .02).frus('team', .94, .36, .76, .7, .52, 0, .53, 0).rivets('brass', -.4, .35, .4, .4, .35, .4, 8, .036).box('brass', .96, .05, .78, 0, .35, 0);
  t.dome('brass', .25, 0, .7, .08, .85).tor('brassD', .25, .025, 0, .71, .08).box('ironD', .3, .1, .1, 0, .76, .29).box('lens', .1, .055, .04, -.075, .765, .34).box('lens', .1, .055, .04, .075, .765, .34);
  t.box('ironD', .34, .2, .06, 0, .2, .37).box('furnace', .28, .14, .05, 0, .2, .385); for (let i = 0; i < 4; i++) t.box('ironD', .022, .18, .06, -.105 + i * .07, .2, .4);
  t.cyl('copper', .2, .2, .6, -.2, .5, -.42).cyl('copper', .2, .2, .6, .2, .5, -.42).dome('copper', .2, -.2, .8, -.42, .5).dome('copper', .2, .2, .8, -.42, .5).tor('brass', .202, .025, -.2, .66, -.42).tor('brass', .202, .025, .2, .66, -.42).tor('brass', .202, .025, -.2, .34, -.42).tor('brass', .202, .025, .2, .34, -.42);
  t.stack(.085, .52, -.24, .82, -.46).stack(.085, .52, .24, .82, -.46).stack(.06, .34, 0, .74, -.5).pipe('brass', .035, [[-.36, .3, -.36], [-.5, .5, -.2], [-.5, .56, .05]]).pipe('brass', .035, [[.36, .3, -.36], [.5, .5, -.2], [.5, .56, .05]]);
  t.gear('brass', .17, .05, 10, 0, .56, .36, PI / 2 - .5);
  const thigh = () => G().box('iron', .17, .44, .2, 0, -.2, 0).box('brass', .2, .2, .23, 0, -.16, 0).cyl('brass', .13, .13, .24, 0, 0, 0, 0, 0, PI / 2).cyl('steel', .03, .03, .4, .06, -.22, -.14).cyl('steel', .03, .03, .4, -.06, -.22, -.14);
  const shin = () => G().cyl('brass', .11, .11, .22, 0, 0, 0, 0, 0, PI / 2).frus('team', .24, .36, .24, .17, .18, 0, -.24, .03).box('ironD', .15, .5, .15, 0, -.26, -.02).box('iron', .34, .1, .44, 0, -.53, .05).frus('brassD', .32, .1, .4, .2, .24, 0, -.44, .05).box('ironD', .09, .08, .14, -.12, -.54, .3).box('ironD', .09, .08, .14, .12, -.54, .3).box('ironD', .12, .08, .12, 0, -.54, -.2);
  const gunL = G().sph('team', .2, 0, .04, 0, .9, 12).tor('brass', .2, .022, 0, .02, 0).box('iron', .2, .22, .5, 0, -.12, .2).rivets('brass', .11, -.06, 0, .11, -.06, .4, 5, .03).cyl('iron', .08, .09, .6, 0, -.13, .66, PI / 2).cyl('brass', .115, .1, .14, 0, -.13, .94, PI / 2).cyl('soot', .075, .075, .02, 0, -.13, 1.02, PI / 2).tor('brass', .092, .018, 0, -.13, .6, 0).cyl('copper', .07, .07, .28, 0, .05, .3, PI / 2);
  const gunR = G().merge(gunL);
  return { h: 2.3, parts: [part(p, [0, 1.06, 0]), part(t, [0, .17, 0], 0), part(thigh(), [-.24, 0, .02], 0), part(shin(), [0, -.44, 0], 2), part(thigh(), [.24, 0, .02], 0), part(shin(), [0, -.44, 0], 4), part(gunL, [-.6, .5, 0], 1), part(gunR, [.6, .5, 0], 1)],
    stacks: [[-.24, 2.6, -.46, 2.2, .26], [.24, 2.6, -.46, 2.2, .26], [0, 2.4, -.5, 1, .16]], muz: [[1.1, 1.6, .6], [1.1, 1.6, -.6]] };
})();

MODELS.collector = (() => {
  const b = G();
  b.box('ironD', .72, .16, 1.5, 0, .36, -.05).box('iron', .8, .05, 1.52, 0, .46, -.05).rivets('brass', -.41, .46, -.7, -.41, .46, .6, 9, .035).rivets('brass', .41, .46, -.7, .41, .46, .6, 9, .035);
  // open hopper
  b.frus('team', .1, .42, .92, .1, 1.02, -.42, .7, -.32, 0, 0, .16).frus('team', .1, .42, .92, .1, 1.02, .42, .7, -.32, 0, 0, -.16).box('iron', .84, .42, .06, 0, .7, -.8, -.12).box('iron', .84, .42, .06, 0, .7, .15, .06).box('brass', 1.0, .04, .05, 0, .92, .16).box('brass', 1.0, .04, .05, 0, .92, -.84).box('soot', .74, .04, .9, 0, .53, -.32);
  // cab and boiler
  b.box('brassD', .5, .36, .34, -.12, .68, .4).frus('slate', .56, .1, .42, .4, .3, -.12, .91, .4).box('glow', .36, .14, .02, -.12, .74, .575).box('ironD', .02, .14, .03, -.12, .74, .58).cyl('copper', .13, .13, .4, .28, .66, .4).dome('copper', .13, .28, .86, .4, .6).tor('brass', .132, .018, .28, .76, .4).stack(.065, .36, .28, .9, .4);
  b.box('iron', .07, .07, .5, -.4, .4, .82, .25).box('iron', .07, .07, .5, .4, .4, .82, .25);
  const drum = G().cyl('iron', .17, .17, .82, 0, 0, 0, 0, 0, PI / 2, 12).cyl('brass', .19, .19, .05, -.4, 0, 0, 0, 0, PI / 2, 12).cyl('brass', .19, .19, .05, .4, 0, 0, 0, 0, PI / 2, 12);
  for (let r = 0; r < 5; r++) for (let k = 0; k < 6; k++) { const a = k * TAU / 6 + r * .5; drum.frus('steel', .06, .12, .06, .01, .01, -.3 + r * .15, Math.cos(a) * .21, Math.sin(a) * .21, a); }
  const wheel = G().cyl('soot', .22, .22, .16, 0, 0, 0, 0, 0, PI / 2, 14).cyl('brass', .13, .13, .18, 0, 0, 0, 0, 0, PI / 2, 10).cyl('iron', .05, .05, .22, 0, 0, 0, 0, 0, PI / 2, 8); for (let i = 0; i < 6; i++) wheel.box('ironD', .17, .46, .05, 0, 0, 0, i * PI / 6);
  const heap = G(), rg = new RNG(5); for (let i = 0; i < 26; i++) heap.add(new THREE.IcosahedronGeometry(rg.range(.07, .13), 0), rg.chance(.12) ? 'ember' : 'coal', rg.range(-.3, .3), rg.range(0, .16) - .02, rg.range(-.36, .36), rg.next() * 6, rg.next() * 6);
  return { h: 1.35, parts: [part(b), part(wheel, [[-.42, .22, .42], [-.42, .22, -.08], [-.42, .22, -.58], [.42, .22, .42], [.42, .22, -.08], [.42, .22, -.58]]), part(drum, [0, .3, 1.02]), part(heap, [0, .6, -.32])], stacks: [[.28, 1.28, .4, 1.6, .2]], muz: [] };
})();

/* ================= buildings ================= */
MODELS.hq = (() => {
  const b = G().slab(3.96, 3.96);
  b.box('brick', 3.1, 1.25, 2.0, 0, .75, -.6).box('stone', 3.2, .12, 2.1, 0, 1.38, -.6).box('stone', 3.2, .16, 2.1, 0, .2, -.6).frus('slate', 3.2, .62, 2.1, 2.3, 1.0, 0, 1.74, -.6).box('brass', 2.34, .05, 1.04, 0, 2.07, -.6).box('glass', 1.6, .1, .6, 0, 2.1, -.6).box('glow', 1.5, .06, .5, 0, 2.13, -.6);
  for (let i = 0; i < 4; i++) b.box('brass', .03, .12, .64, -.6 + i * .4, 2.12, -.6);
  b.box('team', 3.24, .1, .06, 0, 1.24, .46);
  for (const x of [-1.25, -.85, .85, 1.25]) b.window(x, .8, .42, .2, .5);
  for (const z of [-1.2, -.6, 0]) { b.window(1.56, .8, z, .2, .5, 1); b.window(-1.56, .8, z, .2, .5, 1); }
  for (const x of [-1.05, 1.05]) b.frus('slate', .4, .3, .4, .05, .4, x, 1.75, .2).box('glow', .2, .18, .03, x, 1.66, .41);
  // clock tower
  b.box('brickD', 1.0, 2.5, 1.0, 0, 1.35, .55).box('stone', 1.1, .12, 1.1, 0, 2.05, .55).box('stone', 1.12, .14, 1.12, 0, 2.95, .55).frus('verd', 1.14, .95, 1.14, .12, .12, 0, 3.48, .55).cyl('brass', .03, .05, .7, 0, 4.2, .55).sph('brass', .08, 0, 4.0, .55);
  for (const [x, z] of [[-.5, .05], [.5, .05], [-.5, 1.05], [.5, 1.05]]) b.box('stone', .12, 2.6, .12, x, 1.4, z).frus('brass', .14, .28, .14, .02, .02, x, 3.16, z);
  b.cyl('brass', .4, .4, .06, 0, 2.5, 1.06, PI / 2, 0, 0, 20).cyl('glow', .34, .34, .08, 0, 2.5, 1.06, PI / 2, 0, 0, 20).cyl('glow', .34, .34, .08, .52, 2.5, .55, 0, 0, PI / 2, 20).cyl('glow', .34, .34, .08, -.52, 2.5, .55, 0, 0, PI / 2, 20);
  for (let i = 0; i < 12; i++) b.box('ironD', .025, .07, .02, Math.sin(i * TAU / 12) * .29, 2.5 + Math.cos(i * TAU / 12) * .29, 1.105, 0, 0, -i * TAU / 12);
  b.box('ironD', .46, .74, .08, 0, .52, 1.06).box('glow', .36, .6, .06, 0, .48, 1.08).box('brass', .56, .08, .12, 0, .93, 1.08).box('stone', .8, .12, .4, 0, .16, 1.3).box('stone', 1.0, .07, .6, 0, .12, 1.4);
  b.box('cloth', .24, .9, .03, -.3, 1.5, 1.075).box('cloth', .24, .9, .03, .3, 1.5, 1.075).box('brass', .28, .03, .05, -.3, 1.95, 1.08).box('brass', .28, .03, .05, .3, 1.95, 1.08);
  // brass pressure dome, boilers
  b.cyl('stoneD', .66, .7, .4, 1.25, .34, 1.2).cyl('iron', .62, .62, .3, 1.25, .66, 1.2).dome('brass', .62, 1.25, .8, 1.2, .95, 18).tor('brassD', .62, .04, 1.25, .8, 1.2).tor('brassD', .46, .03, 1.25, 1.2, 1.2).cyl('copper', .1, .14, .16, 1.25, 1.42, 1.2).cyl('furnace', .07, .07, .02, 1.25, 1.51, 1.2); for (let i = 0; i < 10; i++) b.box('brassD', .05, .05, .05, 1.25 + Math.cos(i * TAU / 10) * .64, .68, 1.2 + Math.sin(i * TAU / 10) * .64);
  b.cyl('copper', .3, .3, 1.1, -1.25, .5, 1.35, 0, 0, PI / 2).sph('copper', .3, -1.8, .5, 1.35, 1, 12).sph('copper', .3, -.7, .5, 1.35, 1, 12).tor('brass', .302, .03, -1.5, .5, 1.35, 0, PI / 2).tor('brass', .302, .03, -1.0, .5, 1.35, 0, PI / 2).box('stoneD', 1.0, .2, .4, -1.25, .22, 1.35).pipe('brass', .05, [[-1.25, .78, 1.35], [-1.25, 1.05, 1.35], [-1.25, 1.05, .5]]).pipe('brass', .06, [[1.25, .9, .7], [1.25, 1.2, .5], [1.25, 1.2, .3]]);
  b.brickStack(.24, 2.9, -1.45, .1, -1.55).brickStack(.24, 2.9, -.75, .1, -1.7).brickStack(.2, 2.5, 1.5, .1, -1.6);
  for (const x of [-.62, .62]) b.cyl('ironD', .025, .035, .7, x, .5, 1.72).box('glow', .1, .13, .1, x, .9, 1.72).frus('brass', .15, .07, .15, .02, .02, x, 1.0, 1.72);
  const gear = G().gear('brass', .48, .1, 16, 0, 0, 0, PI / 2), gear2 = G().gear('iron', .3, .09, 11, 0, 0, 0, PI / 2);
  const hand = G().box('ironD', .035, .26, .02, 0, .1, 0), hand2 = G().box('ironD', .05, .18, .02, 0, .07, 0);
  const flag = G().box('cloth', .02, .3, .3, 0, 0, .15), flag2 = G().box('cloth', .02, .28, .3, 0, 0, .15);
  return { h: 3.2, parts: [part(b), part(gear, [-1.12, 1.02, .5]), part(gear2, [-.62 - .82, 1.55, .5]), part(hand, [0, 2.5, 1.12]), part(hand2, [0, 2.5, 1.12]), part(flag, [0, 4.36, .55]), part(flag2, [0, 0, .3], 5)],
    stacks: [[-1.45, 3.05, -1.55, 3, .42], [-.75, 3.05, -1.7, 3, .42], [1.5, 2.65, -1.6, 2, .36], [1.25, 1.55, 1.2, .8, .2]] };
})();

MODELS.refinery = (() => {
  const b = G().slab(2.96, 2.96);
  // blast furnaces
  for (const [x, s] of [[-.8, 1], [.05, .86]]) {
    b.cyl('stoneD', .46 * s, .52 * s, .4, x, .34, -.75).cyl('iron', .34 * s, .46 * s, .8 * s, x, .54 + .4 * s, -.75, 0, 0, 0, 14).cyl('iron', .46 * s, .34 * s, .7 * s, x, .54 + 1.15 * s, -.75, 0, 0, 0, 14).cyl('copper', .22 * s, .46 * s, .34 * s, x, .54 + 1.67 * s, -.75, 0, 0, 0, 14).cyl('furnace', .16 * s, .16 * s, .03, x, .54 + 1.86 * s, -.75);
    b.tor('brass', .465 * s, .035, x, .54 + 1.48 * s, -.75).tor('brass', .35 * s, .035, x, .54 + .8 * s, -.75).tor('brass', .47 * s, .035, x, .56, -.75).box('furnace', .2 * s, .18, .05, x, .46, -.75 + .5 * s).box('ironD', .28 * s, .05, .07, x, .58, -.75 + .5 * s);
    b.pipe('copper', .06, [[x + .3 * s, .54 + 1.65 * s, -.95], [x + .3 * s, 2.55, -1.1], [x + .3 * s, 2.55, -1.3], [x + .3 * s, .3, -1.3]]);
  }
  b.box('ironD', 1.5, .05, .16, -.35, 1.72, -.35).rivets('brass', -1.05, 1.78, -.28, .35, 1.78, -.28, 9, .03);
  // office and engine house
  b.box('brick', .95, .9, 1.1, .95, .58, -.75).box('stone', 1.02, .08, 1.16, .95, 1.05, -.75).frus('slate', 1.02, .42, 1.16, .06, 1.1, .95, 1.29, -.75).window(.75, .6, -.19, .18, .34).window(1.15, .6, -.19, .18, .34).box('team', 1.0, .12, .05, .95, .94, -.19);
  b.brickStack(.19, 3.0, 1.2, .1, -1.2).stack(.12, 2.4, .72, .3, -1.3);
  // loading dock: hopper, conveyor, rails
  b.frus('team', 1.0, .5, .7, 1.3, .95, 0, .85, 1.02, 0, 0, 0).box('soot', 1.14, .03, .8, 0, 1.105, 1.02).box('brass', 1.34, .05, .05, 0, 1.1, 1.5).box('brass', 1.34, .05, .05, 0, 1.1, .54).box('brass', .05, .05, .98, -.66, 1.1, 1.02).box('brass', .05, .05, .98, .66, 1.1, 1.02);
  for (const [x, z] of [[-.42, .76], [.42, .76], [-.42, 1.3], [.42, 1.3]]) b.box('ironD', .08, .6, .08, x, .38, z);
  b.box('iron', .3, .08, 1.6, -.4, 1.42, .1, .52).box('brass', .03, .13, 1.6, -.56, 1.44, .1, .52).box('brass', .03, .13, 1.6, -.24, 1.44, .1, .52);
  for (let i = 0; i < 6; i++) b.box('coal', .16, .1, .13, -.4, 1.16 + i * .127, .62 - i * .22, .52);
  b.box('woodD', .7, .03, .3, 0, .17, 1.35).box('steel', .05, .05, .7, -.25, .19, 1.2).box('steel', .05, .05, .7, .25, .19, 1.2);
  b.sph('brass', .36, 1.02, .62, .55, 1, 14).tor('brassD', .365, .025, 1.02, .62, .55).cyl('ironD', .24, .32, .26, 1.02, .26, .55).tor('brassD', .365, .025, 1.02, .62, .55, 0).cyl('copper', .05, .07, .16, 1.02, 1.02, .55).pipe('brass', .05, [[1.02, .62, .2], [1.02, .62, -.05], [1.02, .9, -.2]]);
  b.cyl('ironD', .025, .035, .8, -1.3, .5, 1.3).box('glow', .1, .13, .1, -1.3, .94, 1.3).frus('brass', .15, .07, .15, .02, .02, -1.3, 1.04, 1.3).cyl('ironD', .025, .035, .8, 1.3, .5, 1.3).box('glow', .1, .13, .1, 1.3, .94, 1.3).frus('brass', .15, .07, .15, .02, .02, 1.3, 1.04, 1.3);
  b.box('iron', .1, .9, .1, -1.12, .55, .25).box('stoneD', .5, .3, .6, -1.12, .26, .35);
  const fly = G().gear('brass', .42, .07, 14, 0, 0, 0, 0, 0, PI / 2);
  const beam = G().box('iron', .1, .1, .95, 0, 0, 0).box('brass', .13, .13, .13, 0, 0, 0).cyl('steel', .025, .025, .55, 0, -.27, .42).cyl('brass', .07, .07, .1, 0, 0, -.45, 0, 0, PI / 2);
  return { h: 2.6, parts: [part(b), part(fly, [-1.36, .52, .4]), part(beam, [-1.12, 1.05, .25])], stacks: [[1.2, 3.15, -1.2, 3.4, .42], [.72, 2.75, -1.3, 2.4, .32], [-.8, 2.5, -.75, 2, .4]], fires: [[-.8, 2.45, -.75], [.05, 2.2, -.75]] };
})();

MODELS.barracks = (() => {
  const b = G().slab(2.96, 2.96);
  b.box('brick', 2.3, 1.0, 1.4, 0, .62, -.55).box('stone', 2.4, .1, 1.5, 0, 1.12, -.55).box('stone', 2.4, .14, 1.5, 0, .2, -.55).frus('slate', 2.44, .75, 1.6, 2.2, .08, 0, 1.52, -.55).box('brass', 2.24, .06, .1, 0, 1.91, -.55).box('team', .5, .03, 1.02, -.72, 1.56, -.14, -.76).box('team', .5, .03, 1.02, .72, 1.56, -.14, -.76);
  for (const x of [-.35, .35]) b.frus('slate', .36, .26, .4, .04, .4, x, 1.62, -.05).box('glow', .18, .16, .03, x, 1.54, .16);
  for (const x of [-.8, .8]) b.window(x, .66, .17, .2, .42);
  // gatehouse
  b.box('brickD', .9, 1.25, .5, 0, .74, .3).box('stone', .98, .1, .58, 0, 1.4, .3); for (let i = 0; i < 4; i++) b.box('stone', .14, .14, .1, -.4 + i * .266, 1.52, .52);
  b.box('soot', .5, .74, .06, 0, .52, .54).box('stone', .62, .1, .1, 0, .94, .55).box('cloth', .34, .42, .03, 0, 1.2, .57).box('brass', .4, .03, .05, 0, 1.42, .58).sph('brass', .06, 0, 1.2, .59, 1, 8);
  for (let i = 0; i < 5; i++) b.box('iron', .02, .74, .03, -.2 + i * .1, .52, .57);
  // corner towers
  for (const x of [-1.15, 1.15]) b.cyl('brickD', .3, .34, 1.5, x, .85, .2, 0, 0, 0, 12).cyl('stone', .36, .34, .12, x, 1.62, .2, 0, 0, 0, 12).cyl('verd', .02, .4, .62, x, 1.98, .2, 0, 0, 0, 12).sph('brass', .05, x, 2.32, .2, 1, 8).box('glow', .1, .28, .05, x, 1.1, .52).box('glow', .1, .28, .05, x, .62, .54);
  b.brickStack(.15, 2.2, -.8, .1, -1.25).stack(.09, 2.0, .9, .2, -1.3);
  // drill yard
  for (let i = 0; i < 4; i++) b.box('leather', .3, .1, .16, -1.2 + i * .02, .2 + (i % 2) * .1, .85 + i * .13, 0, .1 * i); for (const x of [.85, 1.05, 1.25]) b.cyl('wood', .03, .04, .55, x, .42, 1.2).sph('leather', .1, x, .66, 1.2, 1, 8).box('wood', .22, .03, .03, x, .52, 1.2);
  b.box('wood', .5, .04, .1, -.9, .32, 1.3); for (let i = 0; i < 4; i++) b.box('steel', .02, .5, .02, -1.08 + i * .12, .42, 1.3, .2);
  for (const x of [-.42, .42]) b.cyl('ironD', .025, .035, .7, x, .5, .95).box('glow', .1, .13, .1, x, .9, .95).frus('brass', .15, .07, .15, .02, .02, x, 1.0, .95);
  b.cyl('copper', .16, .16, .7, 1.24, .42, -.5, PI / 2).tor('brass', .162, .02, 1.24, .42, -.3, 0).tor('brass', .162, .02, 1.24, .42, -.7, 0);
  const flag = G().cyl('brass', .018, .018, .7, 0, -.1, 0).box('cloth', .02, .26, .4, 0, .12, .2);
  return { h: 2.1, parts: [part(b), part(flag, [[-1.15, 2.55, .2], [1.15, 2.55, .2]])], stacks: [[-.8, 2.35, -1.25, 2.2, .34], [.9, 2.25, -1.3, 1.4, .24]] };
})();

MODELS.factory = (() => {
  const b = G().slab(3.96, 2.96);
  b.box('brick', 3.5, 1.2, 1.9, 0, .72, -.4).box('stone', 3.6, .1, 2.0, 0, 1.34, -.4).box('stone', 3.6, .16, 2.0, 0, .2, -.4);
  // sawtooth roof with lit glazing
  for (let i = 0; i < 4; i++) { const x = -1.31 + i * .875; b.add((() => { const s = new THREE.Shape(); s.moveTo(-.44, 0); s.lineTo(.44, 0); s.lineTo(.44, .55); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: 1.9, bevelEnabled: false }); g.translate(0, 0, -.95); return g; })(), 'slate', x, 1.38, -.4).box('glow', .03, .38, 1.7, x + .445, 1.66, -.4).box('brass', .06, .04, 1.92, x + .43, 1.94, -.4); for (let k = 0; k < 5; k++) b.box('ironD', .05, .42, .03, x + .45, 1.66, -1.1 + k * .35); }
  // great door
  b.box('stone', 1.72, 1.2, .16, .2, .7, .58).box('soot', 1.4, 1.0, .14, .2, .62, .62).box('furnace', 1.3, .1, .05, .2, .22, .6).box('team', 1.72, .16, .2, .2, 1.3, .62).rivets('brass', -.6, 1.3, .73, 1.0, 1.3, .73, 9, .045);
  b.window(-1.05, .72, .56, .34, .44).window(1.45, .72, .56, .28, .44).window(1.76, .72, -.1, .3, .4, 1).window(1.76, .72, -.8, .3, .4, 1);
  b.brickStack(.24, 3.0, -1.5, .1, -1.2).brickStack(.2, 2.6, -.95, .1, -1.25);
  b.cyl('copper', .27, .27, 1.3, 1.6, .44, 1.0, PI / 2 * 0, 0, PI / 2).tor('brass', .272, .03, 1.3, .44, 1.0, 0, PI / 2).tor('brass', .272, .03, 1.8, .44, 1.0, 0, PI / 2);
  // apron: rails and crates
  b.box('ironD', 1.4, .03, .78, .2, .165, 1.05).box('steel', .05, .04, .8, -.2, .19, 1.05).box('steel', .05, .04, .8, .6, .19, 1.05); for (let i = 0; i < 5; i++) b.box('brass', .14, .02, .05, -.42 + i * .31, .185, 1.4, 0, .6);
  b.box('wood', .34, .3, .34, -1.6, .3, 1.15, 0, .2).box('wood', .28, .26, .28, -1.58, .57, 1.12, 0, -.2).box('iron', .4, .12, .3, -1.18, .2, 1.2).cyl('steel', .06, .06, .5, -1.2, .3, 1.15, 0, 0, PI / 2).cyl('steel', .06, .06, .5, -1.2, .3, 1.28, 0, 0, PI / 2);
  // crane rails
  b.box('iron', .07, .1, 2.2, -1.72, 2.1, -.4).box('iron', .07, .1, 2.2, 1.72, 2.1, -.4); for (const [x, z] of [[-1.72, .6], [1.72, .6], [-1.72, -1.4], [1.72, -1.4]]) b.box('iron', .1, 2.0, .1, x, 1.1, z);
  const crane = G().box('brassD', 3.6, .12, .16, 0, 0, 0).box('iron', 3.6, .04, .24, 0, .08, 0).rivets('brass', -1.6, 0, .09, 1.6, 0, .09, 12, .04).box('team', .4, .2, .34, .5, .04, 0).cyl('ironD', .01, .01, .3, .5, -.2, 0).box('steel', .1, .08, .05, .5, -.36, 0);
  const door = G().box('iron', 1.36, .98, .05, 0, 0, 0).box('brass', 1.36, .05, .07, 0, .2, 0).box('brass', 1.36, .05, .07, 0, -.2, 0).box('team', .3, .3, .07, 0, 0, 0).rivets('brassD', -.6, .4, .03, .6, .4, .03, 8, .04).rivets('brassD', -.6, -.4, .03, .6, -.4, .03, 8, .04);
  const gear = G().gear('brass', .36, .09, 14, 0, 0, 0, PI / 2), gear2 = G().gear('iron', .24, .08, 10, 0, 0, 0, PI / 2);
  return { h: 2.3, parts: [part(b), part(crane, [0, 2.2, -.4]), part(door, [.2, .64, .7]), part(gear, [-1.45, 1.12, .64]), part(gear2, [-.9, 1.3, .64])], stacks: [[-1.5, 3.15, -1.2, 3.2, .44], [-.95, 2.75, -1.25, 2.6, .36]] };
})();

MODELS.gatling = (() => {
  const b = G().cyl('stoneD', .86, .94, .2, 0, .1, 0, 0, PI / 8, 0, 8).cyl('stone', .68, .8, .34, 0, .32, 0, 0, PI / 8, 0, 8).cyl('iron', .5, .56, .2, 0, .56, 0).tor('brass', .54, .035, 0, .62, 0);
  for (let i = 0; i < 8; i++) { const a = i * TAU / 8; b.box('brassD', .07, .07, .07, Math.cos(a) * .72, .5, Math.sin(a) * .72); }
  for (let i = 0; i < 5; i++) { const a = -.8 + i * .4; b.box('leather', .3, .13, .16, Math.sin(a) * .84, .2, Math.cos(a) * .84, 0, a); }
  const h = G().cyl('ironD', .4, .42, .1, 0, .04, 0).box('iron', .34, .34, .5, 0, .28, -.04).frus('team', .74, .5, .08, .54, .06, 0, .34, .26, -.16).box('brass', .78, .05, .1, 0, .1, .3).rivets('brass', -.28, .46, .27, -.28, .16, .33, 3, .04).rivets('brass', .28, .46, .27, .28, .16, .33, 3, .04).box('soot', .2, .2, .1, 0, .3, .28);
  h.cyl('copper', .17, .17, .42, 0, .34, -.4).dome('copper', .17, 0, .55, -.4, .6).tor('brass', .172, .02, 0, .46, -.4).stack(.05, .3, .13, .5, -.46).cyl('brassD', .14, .14, .2, .3, .26, 0, 0, 0, PI / 2);
  const g = G().cyl('brass', .13, .13, .12, 0, 0, 0, PI / 2); for (let i = 0; i < 6; i++) g.cyl('steel', .026, .026, .8, Math.cos(i * TAU / 6) * .08, Math.sin(i * TAU / 6) * .08, .42, PI / 2, 0, 0, 7); g.cyl('brass', .12, .12, .05, 0, 0, .56, PI / 2).cyl('brass', .12, .12, .05, 0, 0, .8, PI / 2);
  return { h: 1.45, parts: [part(b), part(h, [0, .66, 0]), part(g, [0, .3, .3], 1)], stacks: [[0, 1.5, -.3, .8, .14]], muz: [[1.15, .97, 0]] };
})();

MODELS.bombard = (() => {
  const b = G().cyl('stoneD', .92, .98, .24, 0, .12, 0, 0, PI / 8, 0, 8).cyl('brick', .76, .88, .5, 0, .46, 0, 0, PI / 8, 0, 8).cyl('stone', .84, .8, .12, 0, .76, 0, 0, PI / 8, 0, 8).cyl('iron', .62, .62, .1, 0, .86, 0).tor('brass', .62, .04, 0, .9, 0);
  for (let i = 0; i < 4; i++) { const a = i * TAU / 4; b.box('iron', .16, .7, .1, Math.sin(a) * .82, .45, Math.cos(a) * .82, 0, a); if (i) b.window(Math.sin(a) * .001, -1, 0, .01, .01); }
  const h = G().cyl('ironD', .52, .54, .1, 0, .04, 0).cyl('team', .44, .5, .26, 0, .2, 0, 0, 0, 0, 14).dome('brass', .44, 0, .33, 0, .7).tor('brassD', .46, .03, 0, .33, 0).box('iron', .4, .34, .24, 0, .28, .4).rivets('brass', -.16, .42, .53, .16, .42, .53, 4, .04).cyl('iron', .12, .13, .1, .12, .62, -.08).cyl('copper', .13, .13, .5, 0, .24, -.5, 0, 0, PI / 2).tor('brass', .132, .02, -.15, .24, -.5, 0, PI / 2).tor('brass', .132, .02, .15, .24, -.5, 0, PI / 2).stack(.065, .4, -.2, .32, -.5).stack(.065, .4, .2, .32, -.5);
  const g = G().cyl('iron', .085, .12, 1.15, 0, 0, .55, PI / 2).cyl('brass', .13, .1, .18, 0, 0, 1.08, PI / 2).cyl('soot', .075, .075, .02, 0, 0, 1.18, PI / 2).tor('brass', .118, .022, 0, 0, .3, 0).tor('brass', .108, .02, 0, 0, .62, 0).cyl('copper', .05, .05, .5, 0, .14, .3, PI / 2);
  return { h: 1.7, parts: [part(b), part(h, [0, .92, 0]), part(g, [0, .28, .4], 1)], stacks: [[-.2, 1.65, -.4, .9, .18], [.2, 1.65, -.4, .9, .18]], muz: [[1.65, 1.2, 0]] };
})();

MODELS.crane = (() => {
  const b = G().slab(1.96, 1.96);
  b.box('brick', .92, .56, .8, -.42, .42, -.42).box('stone', 1.0, .08, .88, -.42, .74, -.42).frus('slate', 1.0, .3, .88, .5, .1, -.42, .93, -.42).window(-.42, .44, -.01, .22, .28).box('team', .94, .09, .05, -.42, .66, -.01).stack(.1, 1.15, -.66, .5, -.72).stack(.07, .9, -.4, .5, -.76);
  b.cyl('copper', .2, .2, .72, .58, .38, -.62, PI / 2).tor('brass', .202, .024, .58, .38, -.42, 0).tor('brass', .202, .024, .58, .38, -.82, 0).pipe('brass', .035, [[.58, .56, -.62], [.58, .86, -.62], [.2, .86, -.3]]);
  // lattice mast
  for (const [x, z] of [[-.2, -.2], [.2, -.2], [-.2, .2], [.2, .2]]) b.box('iron', .075, 2.35, .075, x + .22, 1.3, z + .16);
  for (let i = 0; i < 5; i++) { const y = .42 + i * .44, s = i % 2 ? 1 : -1; b.box('brass', .46, .05, .05, .22, y + .22, .37).box('brass', .46, .05, .05, .22, y + .22, -.05).box('brass', .05, .05, .46, .43, y + .22, .16).box('brass', .05, .05, .46, .01, y + .22, .16).box('ironD', .035, .58, .035, .22, y, .37, 0, 0, s * .72).box('ironD', .035, .58, .035, .43, y, .16, s * .72); }
  b.cyl('stoneD', .4, .44, .22, .22, .25, .16).cyl('ironD', .3, .3, .1, .22, 2.5, .16).rivets('brass', -.02, .38, .56, .46, .38, .56, 4, .05);
  // building stock in the yard
  for (let i = 0; i < 3; i++) b.box('steel', .1, .08, .74, -.72 + i * .13, .2 + (i % 2) * .05, .52, 0, .08 * i); for (let i = 0; i < 5; i++) b.box('brick', .2, .11, .13, -.28 + (i % 2) * .14, .21 + (i >> 1) * .11, .68); b.box('wood', .3, .24, .3, .72, .27, .7, 0, .3).box('woodD', .32, .04, .32, .72, .4, .7, 0, .3);
  b.cyl('ironD', .025, .035, .7, -.86, .5, .86).box('glow', .1, .13, .1, -.86, .9, .86).frus('brass', .15, .07, .15, .02, .02, -.86, 1.0, .86);
  const j = G().cyl('brass', .27, .3, .12, 0, .02, 0).box('team', .4, .34, .44, 0, .26, -.06).box('glow', .26, .14, .03, 0, .3, .17).frus('slate', .46, .1, .5, .3, .3, 0, .48, -.06).box('ironD', .34, .32, .3, 0, .12, -.98).box('brass', .38, .05, .34, 0, .24, -.98);
  for (const s of [-1, 1]) { j.box('iron', .055, .06, 2.9, s * .13, .1, .28).box('iron', .04, .05, 1.75, s * .075, .36, .98, .1); for (let i = 0; i < 6; i++) j.box('ironD', .03, .34, .03, s * .1, .22, .32 + i * .27, (i % 2 ? 1 : -1) * .75); }
  j.box('iron', .07, .8, .07, 0, .78, -.18, -.12).pipe('steel', .014, [[0, 1.16, -.22], [0, .42, 1.62]]).pipe('steel', .014, [[0, 1.16, -.22], [0, .24, -1.0]]).sph('brass', .06, 0, 1.18, -.22).cyl('brass', .09, .09, .3, 0, .1, 1.64, 0, 0, PI / 2); for (let i = 0; i < 4; i++) j.box('brass', .3, .035, .05, 0, .1, .4 + i * .32);
  const hook = G().cyl('steel', .014, .014, .8, 0, -.4, 0).box('brass', .12, .12, .1, 0, -.82, 0).box('steel', .74, .08, .1, 0, -1.06, 0).box('steel', .74, .025, .18, 0, -1.02, 0).box('steel', .74, .025, .18, 0, -1.1, 0).cyl('ironD', .012, .012, .36, -.14, -.94, 0, 0, 0, -.9).cyl('ironD', .012, .012, .36, .14, -.94, 0, 0, 0, .9);
  const winch = G().gear('brass', .24, .07, 11, 0, 0, 0, PI / 2);
  return { h: 2.5, parts: [part(b), part(j, [.22, 2.58, .16]), part(hook, [0, .08, 1.5], 1), part(winch, [.22, .74, .44])], stacks: [[-.66, 1.75, -.72, 1.8, .26], [-.4, 1.5, -.76, 1.2, .2]] };
})();

/* ================= in the air ================= */
MODELS.airship = (() => {
  const g = G(), hull = (mat, a, b, c, y) => { const s = new THREE.SphereGeometry(1, 26, 16); s.scale(a, b, c); s.computeVertexNormals(); g.add(s, mat, 0, y, 0); };
  hull('team', .62, .58, 1.75, .3); for (const [z, r] of [[-1.05, .8], [-.55, .955], [0, 1.0], [.55, .955], [1.05, .8]]) { const t = new THREE.TorusGeometry(1, .035, 5, 30); t.scale(.64 * r, .6 * r, 1); g.add(t, 'brass', 0, .3, z); }
  g.sph('brass', .17, 0, .3, 1.68, 1, 14).frus('brassD', .07, .72, .5, .07, .22, 0, .72, -1.5).frus('brassD', .07, .6, .46, .07, .2, 0, -.1, -1.5, PI).box('team', .05, .4, .3, 0, .82, -1.66).box('brassD', .95, .06, .42, 0, .3, -1.52).box('team', .4, .05, .2, -.46, .3, -1.72).box('team', .4, .05, .2, .46, .3, -1.72);
  g.box('wood', .42, .26, 1.3, 0, -.5, .1).frus('woodD', .42, .16, 1.3, .22, 1.0, 0, -.68, .1, PI).box('brass', .46, .05, 1.34, 0, -.37, .1).box('glow', .44, .1, .22, 0, -.48, .42).box('glow', .44, .1, .22, 0, -.48, .02).box('soot', .3, .05, .6, 0, -.78, -.05);
  for (const s of [-1, 1]) { for (const z of [-.4, .55]) g.cyl('ironD', .018, .018, .5, s * .2, -.2, z, 0, 0, s * .18); g.cyl('iron', .11, .11, .42, s * .42, -.42, -.32, PI / 2).cyl('brass', .12, .09, .08, s * .42, -.42, -.56, PI / 2).box('iron', .22, .05, .1, s * .3, -.42, -.32).box('steel', .05, .62, .03, s * .42, -.42, -.62, 0, 0, .5).box('steel', .05, .62, .03, s * .42, -.42, -.62, 0, 0, .5 + PI / 2); }
  g.stack(.05, .2, 0, -.3, -.75); return { h: 1.4, parts: [part(g)] };
})();
const chute = () => { const g = G(), n = 10; for (let i = 0; i < n; i++) { const a = i / n * TAU, b = (i + 1) / n * TAU, P = [], ring = (r, y, q) => [Math.cos(q) * r, y, Math.sin(q) * r], L = [[.62, 0], [.52, .24], [.28, .4], [0, .46]]; for (let k = 0; k < 3; k++) { const [r0, y0] = L[k], [r1, y1] = L[k + 1], p = ring(r0, y0, a), q = ring(r0, y0, b), u = ring(r1, y1, a), v = ring(r1, y1, b); P.push(...p, ...u, ...q, ...q, ...u, ...v); } const s = new THREE.BufferGeometry(); s.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); s.computeVertexNormals(); g.add(s, i % 2 ? 'team' : 'cloth', 0, .95, 0); if (i % 2) g.pipe('ironD', .008, [[Math.cos(a) * .6, .96, Math.sin(a) * .6], [0, .2, 0]]); } return g; };

/* ================= scenery ================= */
MODELS.pithead = (() => {
  const b = G();
  for (const [x, z] of [[-.34, -.34], [.34, -.34], [-.34, .34], [.34, .34]]) b.box('wood', .07, 1.55, .07, x * .72, .75, z * .72, -z * .3, 0, x * .3);
  b.box('woodD', .52, .06, .06, 0, .7, .28).box('woodD', .52, .06, .06, 0, .7, -.28).box('woodD', .06, .06, .52, .28, .7, 0).box('woodD', .06, .06, .52, -.28, .7, 0).box('iron', .4, .06, .4, 0, 1.45, 0).cyl('soot', .26, .3, .1, 0, .05, 0).tor('stoneD', .3, .06, 0, .06, 0).box('glow', .09, .11, .09, .3, .95, .3);
  const w = G().gear('brassD', .26, .05, 10, 0, 0, 0, 0, 0, PI / 2);
  return { h: 1.6, parts: [part(b), part(w, [0, 1.62, 0])] };
})();
/* facets keep their hard edges so the ink can find them */
const facet = g => { if (g.index) g = g.toNonIndexed(); g.computeVertexNormals(); return g; };
const jag = (g, r, lo, hi, sy = 1) => { const P = g.attributes.position, m = new Map(); for (let i = 0; i < P.count; i++) { const k = P.getX(i).toFixed(2) + ',' + P.getY(i).toFixed(2) + ',' + P.getZ(i).toFixed(2); if (!m.has(k)) m.set(k, r.range(lo, hi)); const s = m.get(k); P.setXYZ(i, P.getX(i) * s, P.getY(i) * s * sy, P.getZ(i) * s); } return facet(g); };
function spire(r, w, h, lean = .3) { // a splintered tooth of rock
  const n = 5 + r.int(0, 2), rings = [[0, 1.12], [.3, .92], [.62, .62], [.86, .3]], lx = r.range(-lean, lean) * w, lz = r.range(-lean, lean) * w * .6, pts = rings.map(([y, k], j) => Array.from({ length: n }, (_, i) => { const a = i / n * TAU + (j % 2) * .35, q = w * k * r.range(.72, 1.18); return [Math.cos(a) * q + lx * y, h * (y + (j ? r.range(-.07, .07) : 0)), Math.sin(a) * q * .85 + lz * y]; })), tip = [lx * 1.1, h, lz], P = [], tri = (a, b, c) => P.push(...a, ...b, ...c);
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < n; i++) { const a = pts[j][i], b = pts[j][(i + 1) % n], c = pts[j + 1][i], d = pts[j + 1][(i + 1) % n]; if (r.chance(.5)) { tri(a, c, b); tri(b, c, d); } else { tri(a, c, d); tri(a, d, b); } }
  for (let i = 0; i < n; i++) tri(pts[3][i], tip, pts[3][(i + 1) % n]); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); return g;
}
const crag = (seed, big) => { const r = new RNG('crag' + seed), g = G(); if (big) { g.add(spire(r, r.range(.62, .8), r.range(1.9, 2.7)), 'rock', r.range(-.15, .15), 0, -.1); for (let i = 0; i < 4; i++) { const a = i * 1.7 + r.next(), d = r.range(.55, .8); g.add(spire(r, r.range(.34, .52), r.range(.7, 1.6)), 'rock', Math.cos(a) * d, 0, Math.sin(a) * d * .8); } } else for (let i = 0; i < 3; i++) g.add(spire(r, r.range(.2, .38), r.range(.28, .72), .2), 'rock', (i - 1) * .32 + r.range(-.08, .08), 0, r.range(-.2, .2)); return g; };
const conifer = seed => { const r = new RNG('fir' + seed), g = G().cyl('bark', .05, .1, .6, 0, .28, 0, 0, 0, 0, 7), n = 4, H = r.range(1.7, 2.1); for (let j = 0; j < n; j++) { const y = .42 + j / n * (H - .5), w = .56 * (1 - j / n * .72) * r.range(.92, 1.08), h = H / n * 1.25, k = 11, P = [], top = [r.range(-.03, .03), y + h, 0], rim = Array.from({ length: k * 2 }, (_, i) => { const a = i / (k * 2) * TAU + j, q = i % 2 ? w * .66 : w * r.range(.95, 1.15); return [Math.cos(a) * q, y - (i % 2 ? -.05 : r.range(.04, .12)), Math.sin(a) * q]; }); rim.forEach((p, i) => { const q = rim[(i + 1) % rim.length]; P.push(...p, ...top, ...q, ...p, ...q, 0, y + .06, 0); }); const c = new THREE.BufferGeometry(); c.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); c.computeVertexNormals(); g.add(c, j % 2 ? 'leaf' : 'leafD', 0, 0, 0); } return g; };
const limb = (g, r, x, y, z, a, tilt, len, w, depth) => { const dx = Math.sin(tilt) * Math.cos(a), dz = Math.sin(tilt) * Math.sin(a), dy = Math.cos(tilt), X = x + dx * len, Y = y + dy * len, Z = z + dz * len; const c = new THREE.CylinderGeometry(w * .55, w, len * 1.06, 6), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz)); c.applyQuaternion(q); g.add(c, g.skin || 'bark', (x + X) / 2, (y + Y) / 2, (z + Z) / 2); const ends = []; if (depth > 0) for (let i = 0; i < (depth > 1 ? 3 : 2); i++) ends.push(...limb(g, r, X, Y, Z, a + r.range(-1.5, 1.5) + i * 2.1, clamp(tilt + r.range(-.2, .75), 0, 1.5), len * r.range(.55, .75), w * .55, depth - 1)); else ends.push([X, Y, Z]); return ends; };
/* a clump: a dark heart covered in pointed leaves */
const leaves = (g, r, R_, mat, x, y, z) => { g.add(jag(new THREE.IcosahedronGeometry(R_ * .8, 1), r, .85, 1.1, .8), 'leafD', x, y, z); const P = [], v = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), n = 34; for (let i = 0; i < n; i++) { const q = 1 - 2 * (i + .5) / n, a = i * 2.39996, s = Math.sqrt(1 - q * q); v.set(Math.cos(a) * s, q * .85, Math.sin(a) * s); u.set(-v.z, -.5 + r.range(-.4, .2), v.x).normalize(); w.crossVectors(v, u).normalize(); const L = R_ * r.range(.42, .62), b = R_ * r.range(.15, .22), k = R_ * .82, tip = v.clone().multiplyScalar(k * 1.02).addScaledVector(w, w.y > 0 ? -L : L).addScaledVector(v, .05), base = v.clone().multiplyScalar(k), l = base.clone().lerp(tip, .45).addScaledVector(u, b).addScaledVector(v, .05), m = base.clone().lerp(tip, .45).addScaledVector(u, -b).addScaledVector(v, .02); P.push(...base.toArray(), ...l.toArray(), ...tip.toArray(), ...base.toArray(), ...tip.toArray(), ...m.toArray()); } const c = new THREE.BufferGeometry(); c.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); c.computeVertexNormals(); const N = c.attributes.normal, Q = c.attributes.position; for (let i = 0; i < N.count; i++) { v.set(Q.getX(i), Q.getY(i), Q.getZ(i)).normalize(); u.set(N.getX(i), N.getY(i), N.getZ(i)); if (u.dot(v) < 0) u.negate(); u.lerp(v, .55).normalize(); N.setXYZ(i, u.x, u.y, u.z); } return g.add(c, mat, x, y, z); };
const oak = seed => { const r = new RNG('oak' + seed), g = G(), ends = limb(g, r, 0, 0, 0, r.range(0, 6), r.range(.02, .16), .62, .11, 1); ends.concat([[0, 1.18, 0], [.22, 1.0, .12], [-.24, 1.05, .06]]).forEach(([x, y, z], i) => leaves(g, r, r.range(.27, .4), i % 2 ? 'leaf' : 'leafD', x * 1.15, y + .1, z * 1.15)); return g; };
const snag = seed => { const r = new RNG('snag' + seed), g = G(); limb(g, r, 0, 0, 0, r.range(0, 6), r.range(.05, .2), .68, .1, 2); return g; };
const coalHeap = seed => { const g = G(), r = new RNG('coal' + seed); for (let i = 0; i < 8; i++) { const a = i * 2.4 + seed, d = .08 + i * .04; g.add(jag(new THREE.OctahedronGeometry(r.range(.17, .3) * (1 - i * .035), 0), r, .75, 1.25, 1.2), 'coal', Math.cos(a) * d, r.range(.05, .15), Math.sin(a) * d, r.next() * 2, r.next() * 6); } for (let i = 0; i < 4; i++) { const a = i * 1.9 + seed * 2; g.add(jag(new THREE.OctahedronGeometry(r.range(.06, .1), 0), r, .8, 1.3), i % 2 ? 'ember' : 'furnace', Math.cos(a) * .27, .13, Math.sin(a) * .22 + .06, r.next() * 6); } return g; };
/* the dead forest: burnt trunks, what the saws left, and the machines that did it */
const roots = (g, r, w, n = 5) => { for (let i = 0; i < n; i++) { const a = i / n * TAU + r.range(-.4, .4), L = r.range(.28, .5); g.add(new THREE.CylinderGeometry(.012, w * .42, L, 5), g.skin, Math.sin(a) * (w * .7 + L * .36), .05, Math.cos(a) * (w * .7 + L * .36), 1.35, a, 0); } return g; };
const embers = (g, r, n, w, h) => { for (let i = 0; i < n; i++) { const a = r.range(-.5, 1.2), y = r.range(.1, h); g.box(r.chance(.4) ? 'furnace' : 'ember', r.range(.03, .06), r.range(.05, .16), .03, Math.sin(a) * w * (1 - y / h * .3), y, Math.cos(a) * w * (1 - y / h * .3), 0, a, r.range(-.4, .4)); } return g; };
const charred = seed => { const r = new RNG('char' + seed), g = G(); g.skin = 'char'; const w = r.range(.11, .17), ends = limb(g, r, 0, 0, 0, r.range(0, 6), r.range(.04, .22), r.range(.75, 1.0), w, 2); for (const [x, y, z] of ends) if (r.chance(.4)) g.add(new THREE.CylinderGeometry(.004, .022, .2, 5), 'charL', x, y + .07, z, r.range(-.4, .4), 0, r.range(-.4, .4)); g.add(new THREE.CylinderGeometry(.01, w * .5, .34, 5), 'charL', r.range(-.05, .05), .95, .02, r.range(-.2, .2)); roots(g, r, w); return embers(g, r, r.int(1, 4), w * .95, .75); };
const stump = seed => { const r = new RNG('stump' + seed), g = G(), w = r.range(.19, .27), h = r.range(.2, .42); g.skin = 'char'; g.cyl('char', w * .92, w * 1.12, h, 0, h / 2, 0, 0, 0, 0, 9); if (seed % 2) g.cyl('wood', w * .84, w * .84, .02, 0, h + .005, 0, 0, 0, 0, 9).tor('woodD', w * .5, .012, 0, h + .015, 0).tor('woodD', w * .25, .012, 0, h + .015, 0); else for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; g.add(new THREE.CylinderGeometry(.008, w * .34, r.range(.14, .42), 4), i % 2 ? 'charL' : 'char', Math.sin(a) * w * .6, h + .08, Math.cos(a) * w * .6, r.range(-.15, .15)); } if (seed === 3) g.gear('steel', .26, .03, 14, .06, h + .1, .02, 1.25, .5); roots(g, r, w); return embers(g, r, r.int(0, 2), w, h); };
const log = seed => { const r = new RNG('log' + seed), g = G(), L = r.range(1.0, 1.5), w = r.range(.12, .17), a = r.range(-.5, .5); g.skin = 'char'; const q = G(); q.cyl('char', w * .8, w, L, 0, 0, 0, 0, 0, PI / 2, 9).cyl('wood', w * .72, w * .72, .02, -L / 2 - .005, 0, 0, 0, 0, PI / 2, 9).cyl('woodD', w * .4, w * .4, .03, -L / 2 - .005, 0, 0, 0, 0, PI / 2, 9); for (let i = 0; i < 4; i++) q.add(new THREE.CylinderGeometry(.012, .035, r.range(.18, .42), 5), 'charL', r.range(-.4, .45) * L, w + .06, r.range(-.05, .05), r.range(-.7, .7), 0, r.range(-.5, .5)); return embers(g.merge(q, 0, w * .85, 0, 0, a), r, 2, w, .2); };
const ruin = () => [G().cyl('rust', .15, .15, 1.1, 0, .12, 0, 0, .4, PI / 2).tor('iron', .16, .035, -.44, .12, .19, 0, .4 + PI / 2).tor('iron', .16, .035, .44, .12, -.19, 0, .4 + PI / 2).cyl('soot', .11, .11, .02, -.51, .12, .22, 0, .4, PI / 2).cyl('oil', .3, .34, .02, -.62, .01, .3), G().gear('steel', .46, .035, 18, 0, .2, 0, 1.15, .5, .1, 'rust').cyl('rust', .1, .1, .12, 0, .2, 0, 1.15, .5),
  G().box('iron', .6, .34, .4, 0, .17, 0, .1, .5, .08).gear('rust', .2, .07, 9, .12, .3, .24, PI / 2 - .2, .5).cyl('rust', .08, .1, .4, -.16, .46, -.06, .2).box('oil', .9, .015, .7, .1, .008, .12, 0, .3), G().cyl('rust', .19, .19, .5, 0, .2, 0, 0, .7, PI / 2 - .12).tor('ironD', .195, .022, -.12, .2, .1, 0, .7 + PI / 2).tor('ironD', .195, .022, .12, .2, -.1, 0, .7 + PI / 2).cyl('oil', .26, .32, .02, -.36, .012, .26), G().box('rust', .1, .7, .1, 0, .3, 0, .25, 0, .4).box('rust', .1, .5, .1, .3, .2, .1, -.4, 0, -.6).gear('brassD', .22, .06, 9, -.24, .1, .16, .3, .4)];
/* snow lies on whatever faces up */
const snowed = (g, up, low = 0) => { const s = _c.setHex(MAT.snow[0]).convertSRGBToLinear().clone(); for (let i = 0; i < g.p.length / 9; i++) { const k = i * 9, y = (g.p[k + 1] + g.p[k + 4] + g.p[k + 7]) / 3, n = (g.n[k + 1] + g.n[k + 4] + g.n[k + 7]) / 3; if (n < up || y < low) continue; for (let v = 0; v < 3; v++) { const a = (i * 3 + v); g.c[a * 3] = s.r; g.c[a * 3 + 1] = s.g; g.c[a * 3 + 2] = s.b; g.m[a * 4] = 0; g.m[a * 4 + 3] = 0; } } return g; };
const snowFir = seed => { const r = new RNG('cap' + seed), g = conifer(seed); const tier = []; for (let j = 0; j < 4; j++) tier.push(j); const H = 1.95; for (const j of tier) { const y = .42 + j / 4 * (H - .5), w = .56 * (1 - j / 4 * .72) * .8, h = H / 4 * 1.25, k = 9, P = [], top = [0, y + h + .035, .0], rim = Array.from({ length: k * 2 }, (_, i) => { const a = i / (k * 2) * TAU + j * 1.3, q = i % 2 ? w * .55 : w * r.range(.8, 1.12); return [Math.cos(a) * q, y + h * (1 - q / w * .8) * .92 + .05, Math.sin(a) * q]; }); rim.forEach((p, i) => { const q = rim[(i + 1) % rim.length]; P.push(...p, ...top, ...q); }); const c = new THREE.BufferGeometry(); c.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); c.computeVertexNormals(); g.add(c, 'snow'); } return g; };
/* litter of the coal wars, half sunk in the ground */
const junk = () => [G().gear('iron', .36, .1, 12, 0, .08, 0, 1.0, .4, .2), G().cyl('rust', .11, .11, .9, 0, .09, 0, 0, .5, PI / 2).tor('brassD', .12, .03, .3, .09, -.17, 0, 2.07), G().gear('brassD', .24, .08, 9, 0, .14, 0, 1.25, -.5).box('iron', .5, .06, .1, .26, .04, .16, 0, .7), G().box('wood', .34, .26, .3, 0, .12, 0, .14, .5, .1).box('woodD', .5, .04, .08, .3, .05, .2, 0, -.6)];
const chunk = () => G().box('iron', .22, .1, .26, 0, 0, 0).gear('brass', .14, .05, 7, .04, .06, .02, .4);

function bridgeGeo(b) {
  const g = new Geo(), L = b.len + .5, w = b.wid;
  g.box('woodD', w, .12, L, 0, -.02, 0); for (let i = 0; i < L / .3; i++) g.box(i % 3 ? 'wood' : 'woodD', w - .1, .05, .25, 0, .055, -L / 2 + .15 + i * .3);
  for (const s of [-1, 1]) {
    g.box('iron', .14, .16, L, s * w / 2, .06, 0).box('brass', .07, .06, L, s * w / 2, .5, 0);
    for (let i = 0; i <= L / .8; i++) { const z = -L / 2 + i * L / Math.floor(L / .8); if (Math.abs(z) > L / 2 + .01) continue; g.box('ironD', .07, .44, .07, s * w / 2, .28, z); if (z < L / 2 - .3) g.box('ironD', .03, .03, .82, s * w / 2, .3, z + .4, .5); }
    for (const e of [-1, 1]) g.box('stone', .4, 1.0, .4, s * w / 2, .1, e * L / 2).frus('brass', .3, .16, .3, .05, .05, s * w / 2, .68, e * L / 2).box('glow', .13, .15, .13, s * w / 2, .82, e * L / 2);
    g.box('stoneD', .5, 1.4, .7, s * w * .3, -.75, 0);
  }
  return g;
}

/* ================= poses ================= */
/* set(part, rx, ry, rz, ox, oy, oz, scale) */
const POSE = {
  infantry(set, u, t, k) {
    const mv = Math.min(1, u.sp / 1.2), w = u.walk * 6.2, s = Math.sin(w) * .75 * mv, bob = Math.abs(Math.cos(w)) * .035 * mv;
    set(0, mv * .08, 0, 0, 0, bob, 0); set(1, s); set(2, -s);
    return { s, mv, bob };
  },
  swordsman(set, u, t) {
    const { s, bob } = POSE.infantry(set, u, t), r = u.recoil, ch = u.charging > W.time - .2 ? 1 : 0;
    const sw = r > 0 ? lerp(.55, -2.3, r * r) : ch ? -1.9 : -.25 + s * .3;
    set(3, sw, 0, r > 0 ? -.25 : 0, 0, bob, 0); set(4, -s * .7 - .15, 0, 0, 0, bob, 0);
  },
  rifleman(set, u, t) {
    const { mv, bob } = POSE.infantry(set, u, t), aim = u.tgt && mv < .3, r = u.recoil;
    set(3, aim ? -PI / 2 + r * .12 : -1.0, 0, aim ? 0 : -.35, 0, bob, -r * .1); set(4, aim ? -1.35 : -.95, aim ? .35 : .5, 0, 0, bob, -r * .1);
  },
  trooper(set, u, t) {
    const { s, mv, bob } = POSE.infantry(set, u, t), r = u.recoil, aim = u.tgt && mv < .4;
    set(3, (aim ? -PI / 2 : -1.1) - r * .15, 0, 0, 0, bob, -r * .14); set(4, -s * .6 - .1, 0, 0, 0, bob, 0);
  },
  bike(set, u, t, h, dh) {
    const a = u.walk * 4.4, lean = clamp(-dh * 3.2, -.5, .5);
    set(0, 0, 0, lean); set(1, a, 0, 0, lean * -.02, 0, 0); set(2, a); set(3, 0, 0, u.spin);
    return lean;
  },
  tank(set, u, t, h) { const j = u.sp > .1 ? Math.sin(u.walk * 9) * .008 : Math.sin(t * 22) * .003; set(0, -u.recoil * .02, 0, 0, 0, j, 0); set(1, u.walk * 5); set(2, 0, u._th - h, 0, 0, j, 0); set(3, 0, 0, 0, 0, 0, -u.recoil * u.recoil * .2); },
  mech(set, u, t, h) {
    const w = u.walk * 2.5, mv = Math.min(1, u.sp / .8), a = Math.sin(w), b = Math.sin(w + PI), la = Math.max(0, Math.cos(w)), lb = Math.max(0, Math.cos(w + PI));
    set(0, 0, 0, a * .035 * mv, 0, (Math.abs(a) * .05 - .03) * mv - .02, 0); set(1, .02 + Math.sin(t * 1.7) * .012, u._th - h, -a * .03 * mv);
    const leg = (th, sh, s, l) => { set(th, -s * .5 * mv - l * .35 * mv - .12); set(sh, .24 + l * .75 * mv + Math.max(0, -s) * .2 * mv); };
    leg(2, 3, a, la); leg(4, 5, b, lb);
    const odd = u.shotN % 2, r = u.recoil * u.recoil; set(6, -.02, 0, 0, 0, 0, odd ? -r * .22 : 0); set(7, -.02, 0, 0, 0, 0, odd ? 0 : -r * .22);
  },
  collector(set, u, t) { set(0, 0, 0, 0, 0, u.hs === 'dig' ? Math.sin(t * 40) * .008 : 0, 0); set(1, u.walk * 4.5); set(2, u.spin); const f = clamp(u.cargo / 500, 0, 1); set(3, 0, 0, 0, 0, -.12 + f * .2, 0, f > .02 ? .55 + f * .5 : .001); },
  hq(set, b, t) { set(1, 0, 0, t * .5); set(2, 0, 0, -t * .8); set(3, 0, 0, -t * .1); set(4, 0, 0, -t * .0083 - 1); set(5, 0, 1.9 + Math.sin(t * 1.3) * .15); set(6, 0, Math.sin(t * 3.1) * .35); },
  refinery(set, b, t) { const k = b.work > W.time - 1.5 ? 2.6 : 1; b.phase = (b.phase || 0) + .016 * k; set(1, b.phase * 1.6); set(2, Math.sin(b.phase * 1.6) * .22); },
  barracks(set, b, t) { set(1, 0, 2.0 + Math.sin(t * 1.6 + b.id) * .3); },
  factory(set, b, t) { const o = b.opened ? 1 - smooth(1.6, 3, W.time - b.opened) : 0; set(1, 0, 0, 0, 0, 0, Math.sin(t * .35 + b.id) * .75); set(2, 0, 0, 0, 0, o * .92, 0); set(3, 0, 0, t * .7); set(4, 0, 0, -t * 1.05 + .2); },
  gatling(set, b) { set(1, 0, b._th); set(2, 0, 0, b.spin); },
  bombard(set, b) { set(1, 0, b._th); set(2, 0, 0, 0, 0, 0, -b.recoil * b.recoil * .34); },
  pithead(set, b, t) { set(1, t * .9); }, airship() {},
};
