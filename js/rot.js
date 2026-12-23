'use strict';
/* The Rotwood: everything the poisoned forest sends back. Same kit of parts and the same ink as the
   machines, but grown instead of riveted: bent limbs, lumpy bodies, and sap that glows in the side's colour. */
Object.assign(MAT, {
  rotw: [0x4a382f, 0, .95], rotL: [0x7a5f49, 0, .92], rotD: [0x2a201e, 0, .95], moss: [0x5f7034, 0, .95], fung: [0xc99e6c, 0, .85], gill: [0x7c4a4e, 0, .9],
  hide: [0x3f3233, 0, .9], hideL: [0x66504a, 0, .9], bone: [0xe2d6b4, 0, .75], gum: [0x8a2f36, .1, .4], grubs: [0xb9a07c, 0, .7], grubD: [0x7d6148, 0, .8], web: [0xd8d2c4, 0, .9], tar: [0x17121a, .75, .2],
  sap: [0xff00ff, 0, .5, 1.7],            // glows in the side's colour
});
/* a bent, tapering limb through some points */
Geo.prototype.tube = function (mat, pts, w0, w1 = w0 * .3, seg = 7) {
  const n = pts.length - 1; for (let i = 0; i < n; i++) {
    const a = new THREE.Vector3(...pts[i]), b = new THREE.Vector3(...pts[i + 1]), d = b.clone().sub(a), r0 = lerp(w0, w1, i / n), r1 = lerp(w0, w1, (i + 1) / n), g = new THREE.CylinderGeometry(r1, r0, d.length(), seg, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); const c = a.add(b).multiplyScalar(.5); this.add(g, mat, c.x, c.y, c.z); if (i < n - 1 && r1 > .02) this.sph(mat, r1 * 1.03, ...pts[i + 1], 1, 7);
  } return this;
};
/* a lumpy ball */
Geo.prototype.blob = function (mat, rx, ry, rz, x, y, z, seed = 1, amp = .16, seg = 14, ax = 0, ay = 0, az = 0) {
  const g = new THREE.SphereGeometry(1, seg, Math.max(6, seg * .7 | 0)), P = g.attributes.position, r = new RNG('blob' + seed), w = Array.from({ length: 4 }, () => [r.range(-4, 4), r.range(-4, 4), r.range(-4, 4), r.range(0, 6)]);
  for (let i = 0; i < P.count; i++) { const X = P.getX(i), Y = P.getY(i), Z = P.getZ(i); let k = 1; for (const q of w) k += Math.sin(X * q[0] + Y * q[1] + Z * q[2] + q[3]) * amp * .5; P.setXYZ(i, X * k * rx, Y * k * ry, Z * k * rz); }
  g.computeVertexNormals(); return this.add(g, mat, x, y, z, ax, ay, az);
};
/* a mushroom cap growing out of something */
Geo.prototype.shroom = function (r, x, y, z, h = r, tilt = 0, turn = 0) { const g = G().tube('fung', [[0, -h, 0], [0, 0, 0]], r * .3, r * .22, 7).dome('cloth', r, 0, 0, 0, .62, 12).cyl('gill', r * .97, r * .3, r * .18, 0, -r * .08, 0, 0, 0, 0, 12); for (let i = 0; i < 4; i++) { const a = i * 1.9 + r * 9, q = r * (.35 + i % 2 * .3); g.sph('bone', r * .13, Math.cos(a) * q, r * .62 * Math.sqrt(Math.max(.05, 1 - (q / r) ** 2)), Math.sin(a) * q, .6, 6); } return this.merge(g, x, y, z, tilt, turn, 0); };
/* roots gripping the ground around a building */
const rootRing = (g, r0, r1, n, seed, w = .16, mat = 'rotw') => { const r = new RNG('roots' + seed); for (let i = 0; i < n; i++) { const a = i / n * TAU + r.range(-.2, .2), L = r1 * r.range(.78, 1.06), P = []; for (let k = 0; k <= 5; k++) { const q = k / 5, d = lerp(r0, L, q), b = a + Math.sin(q * 5 + i) * .16; P.push([Math.cos(b) * d, Math.max(.02, (1 - q) ** 2 * w * 2.6 + Math.sin(q * 9 + i * 2) * .035), Math.sin(b) * d]); } g.tube(i % 3 ? mat : 'rotL', P, w * r.range(.75, 1.15), .02, 6); } return g; };
const litter = (g, r0, r1, n, seed) => { const r = new RNG('leaf' + seed); for (let i = 0; i < n; i++) { const a = r.range(0, TAU), d = r.range(r0, r1); g.box(r.pick(['rust', 'moss', 'rotL', 'rotD']), r.range(.08, .17), .02, r.range(.06, .12), Math.cos(a) * d, .03, Math.sin(a) * d, r.range(-.2, .2), r.range(0, 6), r.range(-.2, .2)); } return g; };

/* ================= creatures ================= */
MODELS.thornling = (() => {
  const b = G();
  b.blob('rotw', .2, .24, .18, 0, .6, -.04, 'th1', .25).blob('rotw', .19, .17, .19, 0, .8, .04, 'th2', .25).tube('rotL', [[-.12, .42, .1], [-.05, .6, .16], [-.13, .82, .16]], .035, .02).tube('rotL', [[.12, .42, .1], [.07, .6, .16], [.14, .82, .15]], .035, .02);
  b.blob('cloth', .2, .12, .17, 0, .93, -.07, 'th3', .3); for (const [x, y, z, a, c] of [[-.13, .9, -.12, -.32, 1.22], [.13, .9, -.12, .32, 1.2], [0, .98, -.12, 0, 1.36], [-.07, .74, -.2, -.14, .98], [.08, .74, -.2, .16, .96]]) b.tube('bone', [[x, y, z], [(x + a) / 2, (y + c) / 2 + .04, z - .08], [a, c, z - .22]], .034, .004, 6);
  b.blob('rotL', .13, .11, .17, 0, .83, .27, 'th4', .18).box('sap', .075, .045, .05, -.065, .865, .395, 0, 0, .35).box('sap', .075, .045, .05, .065, .865, .395, 0, 0, -.35).blob('gum', .08, .04, .1, 0, .765, .33, 'th5', .1, 8); for (const x of [-.06, -.02, .02, .06]) b.tube('bone', [[x, .8, .42], [x, .74, .43]], .014, .002, 5);
  b.tube('rotw', [[-.07, .92, .24], [-.17, 1.06, .22], [-.2, 1.18, .3]], .028, .006, 6).tube('rotw', [[.07, .92, .24], [.16, 1.04, .22], [.27, 1.12, .28]], .028, .006, 6);
  const leg = s => G().tube('rotw', [[0, 0, 0], [s * .05, -.15, .09], [s * .01, -.29, -.05], [s * .02, -.38, .02]], .075, .04).tube('rotL', [[0, -.36, 0], [s * .05, -.39, .15]], .035, .01, 6).tube('rotL', [[0, -.36, 0], [-s * .06, -.39, .13]], .035, .01, 6);
  const arm = s => { const g = G().tube('rotw', [[0, 0, 0], [s * .11, -.18, .05], [s * .05, -.38, .16]], .07, .048).blob('rotL', .07, .07, .07, s * .05, -.38, .16, 'thh' + s, .2, 8); for (const [x, z] of [[-.07, .07], [0, .1], [.07, .06]]) g.tube('bone', [[s * .05 + x * .6, -.4, .18], [s * .05 + x * 1.2, -.51, .24 + z], [s * .05 + x, -.64, .16 + z]], .028, .003, 6); return g; };
  return { h: 1.15, parts: [part(b), part(leg(-1), [-.1, .4, -.02]), part(leg(1), [.1, .4, -.02]), part(arm(1), [.19, .82, .05]), part(arm(-1), [-.19, .82, .05])] };
})();

MODELS.spitter = (() => {
  const b = G().tube('fung', [[0, .4, 0], [.02, .55, -.05], [0, .72, 0]], .13, .1, 9).blob('rotw', .15, .14, .13, 0, .44, 0, 'sp1', .25).tube('rotw', [[-.1, .4, .08], [-.12, .58, .06], [-.05, .74, .06]], .03, .012).tube('rotw', [[.1, .38, .08], [.08, .56, .09], [.1, .7, .02]], .03, .012);
  for (const [x, y, z] of [[-.1, .52, .1], [.09, .6, .08], [.02, .48, .13]]) b.sph('sap', .034, x, y, z, 1, 7); b.shroom(.1, .15, .62, -.08, .08, -.3, -.6);
  const leg = s => G().tube('rotL', [[0, 0, 0], [s * .06, -.17, .08], [0, -.31, -.04], [s * .02, -.39, .05]], .05, .026).tube('rotL', [[0, -.37, .01], [-s * .05, -.39, .12]], .025, .008, 5);
  const head = G().tube('fung', [[0, 0, 0], [0, .14, .03]], .1, .11, 9).blob('fung', .13, .12, .14, 0, .16, .05, 'sp2', .14).cyl('gum', .072, .05, .07, 0, .12, .18, PI / 2, 0, 0, 10).cyl('rotD', .05, .05, .02, 0, .12, .215, PI / 2, 0, 0, 10); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; head.tube('bone', [[Math.cos(a) * .06, .12 + Math.sin(a) * .06, .2], [Math.cos(a) * .035, .12 + Math.sin(a) * .035, .27]], .014, .002, 5); }
  head.box('sap', .055, .035, .04, -.09, .205, .16, 0, .3, .3).box('sap', .055, .035, .04, .09, .205, .16, 0, -.3, -.3);
  head.cyl('gill', .3, .13, .08, 0, .25, 0, 0, 0, 0, 18).dome('cloth', .33, 0, .28, 0, .72, 18); for (const [a, q] of [[.4, .17], [1.6, .22], [2.7, .14], [3.9, .24], [5.1, .2]]) head.sph('bone', .04 + q * .06, Math.cos(a) * q, .28 + .24 * Math.sqrt(1 - (q / .33) ** 2), Math.sin(a) * q, .55, 8); for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; head.tube('gill', [[Math.cos(a) * .27, .25, Math.sin(a) * .27], [Math.cos(a) * .3, .1 + i % 3 * .03, Math.sin(a) * .3]], .016, .004, 5); }
  const arm = s => G().tube('fung', [[0, 0, 0], [s * .1, -.12, .05], [s * .06, -.27, .14]], .042, .022).tube('bone', [[s * .06, -.27, .14], [s * .02, -.33, .22]], .016, .003, 5).tube('bone', [[s * .06, -.27, .14], [s * .1, -.35, .2]], .016, .003, 5);
  return { h: 1.2, parts: [part(b), part(leg(-1), [-.08, .4, 0]), part(leg(1), [.08, .4, 0]), part(head, [0, .72, .01]), part(arm(1), [.11, .66, .03]), part(arm(-1), [-.11, .66, .03])], muz: [[.42, .82, 0]] };
})();

MODELS.barkhulk = (() => {
  const b = G().blob('rotw', .36, .4, .32, 0, .72, 0, 'bh1', .16, 18).blob('rotL', .27, .2, .1, 0, .98, -.24, 'bh2', .3).blob('rotL', .12, .26, .1, -.26, .7, .17, 'bh3', .3).blob('rotL', .12, .22, .1, .27, .66, .18, 'bh4', .3);
  b.blob('furnace', .15, .11, .06, 0, .6, .29, 'bh5', .3, 10); for (const x of [-.11, -.03, .05, .13]) b.tube('rotD', [[x, .5, .33], [x * .8, .6, .37], [x * 1.1, .74, .31]], .022, .014, 5); // a belly full of burning tar
  b.box('sap', .09, .055, .05, -.1, .95, .28, .2, 0, .3).box('sap', .09, .055, .05, .1, .95, .28, .2, 0, -.3).blob('rotD', .12, .045, .06, 0, .84, .3, 'bh6', .2, 9); for (const x of [-.08, 0, .08]) b.tube('bone', [[x, .82, .34], [x, .9, .35]], .022, .004, 5);
  b.blob('cloth', .2, .13, .2, -.3, 1.0, -.03, 'bh7', .3).blob('cloth', .2, .13, .2, .3, 1.0, -.03, 'bh8', .3).tube('rotw', [[-.08, 1.05, -.06], [-.16, 1.26, -.1], [-.3, 1.4, -.02]], .075, .025).tube('rotw', [[-.15, 1.22, -.09], [-.1, 1.4, -.16]], .04, .01).tube('rotw', [[.08, 1.05, -.1], [.12, 1.25, -.16], [.26, 1.37, -.24]], .065, .02).tube('tar', [[.2, .86, .24], [.24, .66, .3], [.23, .5, .28]], .04, .012, 6).tube('tar', [[-.2, .8, .28], [-.2, .62, .32]], .035, .01, 6);
  b.shroom(.12, -.2, .86, -.3, .06, -.9, .3).shroom(.09, .04, .7, -.36, .05, -1.1, 0);
  const leg = s => G().tube('rotw', [[0, .05, 0], [s * .02, -.18, .02], [0, -.36, .02]], .13, .15, 9).tube('rotL', [[0, -.33, .06], [s * .08, -.39, .22]], .06, .015, 6).tube('rotL', [[0, -.33, .06], [-s * .07, -.39, .2]], .06, .015, 6);
  const arm = s => G().tube('rotw', [[0, 0, 0], [s * .08, -.22, .02], [s * .04, -.44, .06]], .11, .13, 9).blob('rotL', .13, .12, .13, s * .04, -.47, .07, 'bha' + s, .25, 10).tube('rotL', [[s * .1, -.5, .12], [s * .06, -.6, .2]], .035, .01, 5).tube('rotL', [[-s * .03, -.5, .14], [-s * .03, -.6, .2]], .035, .01, 5);
  const lump = G().blob('tar', .17, .15, .17, 0, 0, 0, 'lump', .3, 10).blob('furnace', .1, .1, .1, .06, .08, .06, 'lump2', .4, 8).blob('furnace', .07, .07, .07, -.09, -.04, .08, 'lump3', .4, 7);
  return { h: 1.4, parts: [part(b), part(leg(-1), [-.17, .4, 0]), part(leg(1), [.17, .4, 0]), part(arm(1), [.39, .88, .02]), part(arm(-1), [-.39, .88, .02]), part(lump, [.05, -.62, .16], 3)], muz: [[.4, 1.35, .3]], drips: 1 };
})();

MODELS.hound = (() => {
  const b = G().tube('bone', [[0, .6, .42], [0, .66, .18], [0, .62, -.12], [0, .57, -.42]], .055, .05, 8); for (let i = 0; i < 5; i++) { const z = .3 - i * .115, r = .165 - Math.abs(i - 1) * .012; b.tor('bone', r, .02, 0, .5, z, 0, 0, 0, 14); }
  b.blob('ember', .09, .09, .2, 0, .49, .1, 'ho0', .3, 9).blob('char', .16, .17, .14, 0, .57, .36, 'ho1', .3).blob('char', .15, .15, .16, 0, .52, -.4, 'ho2', .3).blob('charL', .14, .06, .2, 0, .67, .02, 'ho3', .4);
  b.blob('cloth', .11, .09, .16, 0, .75, .33, 'ho4', .4); for (let i = 0; i < 6; i++) { const z = .44 - i * .15; b.tube('cloth', [[0, .7, z], [0, .84 - i * .012, z - .07], [0, .92 - i * .03, z - .2]], .05, .005, 5); }
  const head = G().tube('char', [[0, -.04, -.1], [0, .06, .06]], .1, .08, 8).blob('bone', .105, .1, .13, 0, .1, .1, 'ho5', .12, 11).blob('bone', .062, .055, .14, 0, .06, .24, 'ho6', .1, 9).box('sap', .05, .05, .05, -.07, .125, .175, 0, .4, .2).box('sap', .05, .05, .05, .07, .125, .175, 0, -.4, -.2).box('rotD', .05, .03, .03, 0, .085, .375).tube('charL', [[-.07, .17, .06], [-.12, .3, -.02]], .035, .004, 5).tube('charL', [[.07, .17, .06], [.12, .3, -.02]], .035, .004, 5);
  for (const x of [-.045, .045]) for (const z of [.24, .33]) head.tube('bone', [[x, .03, z], [x, -.035, z + .01]], .012, .002, 5);
  const jaw = G().blob('bone', .055, .025, .14, 0, 0, .12, 'ho7', .1, 8).blob('gum', .04, .02, .11, 0, .018, .11, 'ho8', .1, 7);
  const front = G().tube('char', [[0, .04, 0], [0, -.16, -.04]], .07, .045).tube('bone', [[0, -.16, -.04], [0, -.36, .03], [0, -.48, .02]], .032, .024, 6).box('char', .075, .05, .13, 0, -.5, .05);
  const back = G().tube('char', [[0, .04, 0], [0, -.14, .08]], .085, .05).tube('bone', [[0, -.14, .08], [0, -.28, -.08], [0, -.47, -.01]], .032, .024, 6).box('char', .075, .05, .13, 0, -.49, .03);
  const tail = G().tube('bone', [[0, 0, 0], [0, .05, -.2], [0, .0, -.36], [0, .08, -.5]], .032, .008, 6).blob('ember', .035, .035, .06, 0, .09, -.5, 'ho9', .3, 7);
  return { h: 1.05, parts: [part(b), part(head, [0, .66, .46]), part(jaw, [0, .02, .1], 1), part(front, [-.11, .54, .33]), part(front, [.11, .54, .33]), part(back, [-.1, .52, -.36]), part(back, [.1, .52, -.36]), part(tail, [0, .57, -.48])], stacks: [[0, .85, -.3, 3.2, .15], [0, .75, .1, 1.6, .11]] };
})();

MODELS.boar = (() => {
  const b = G().blob('hide', .45, .42, .5, 0, .74, .2, 'bo1', .12, 20).blob('hide', .4, .37, .44, 0, .68, -.34, 'bo2', .12, 18).blob('hideL', .3, .2, .5, 0, .42, -.02, 'bo3', .15, 14);
  // scrap grown into the hide
  b.box('rust', .06, .34, .42, .42, .76, .22, .1, 0, -.3).rivets('ironD', .46, .88, .06, .46, .88, .38, 4, .04).box('iron', .06, .3, .36, .38, .68, -.36, -.12, .1, -.2).box('rust', .06, .32, .5, -.42, .74, .08, -.1, 0, .28).rivets('ironD', -.47, .84, -.1, -.47, .84, .26, 4, .04).gear('rust', .2, .06, 9, -.36, .8, -.42, 0, 0, 1.3, 'ironD').box('ironD', .34, .06, .3, .06, 1.1, .02, .08, .3, -.1);
  b.merge(G().stack(.07, .34, 0, 0, 0, 'rust'), .2, .98, -.36, -.4, 0, -.25).merge(G().stack(.05, .26, 0, 0, 0, 'rust'), -.12, .98, -.5, -.5, 0, .2);
  for (let i = 0; i < 9; i++) { const z = .62 - i * .14, y = 1.13 - Math.abs(i - 2.5) * .035; for (const s of [-1, 1]) b.tube('cloth', [[s * .05, y - .08, z], [s * .1, y + .1, z - .06], [s * .13, y + .2 - i * .01, z - .2]], .075, .006, 5); }
  for (const [x, y, z] of [[.35, .5, .42], [-.36, .52, .36], [.33, .48, -.1], [-.33, .46, -.2]]) b.sph('sap', .055, x, y, z, 1, 8); b.tube('tar', [[.3, .6, .5], [.34, .42, .5], [.33, .28, .48]], .05, .012, 6).tube('tar', [[-.26, .5, -.6], [-.3, .3, -.62]], .05, .012, 6).tube('hideL', [[0, .78, -.72], [.06, .82, -.86], [-.02, .7, -.93]], .035, .012, 6);
  const head = G().blob('hide', .3, .29, .34, 0, 0, .12, 'bo4', .12, 16).cyl('gum', .13, .16, .16, 0, -.08, .45, PI / 2, 0, 0, 14).box('rotD', .05, .06, .03, -.05, -.07, .535).box('rotD', .05, .06, .03, .05, -.07, .535).box('rust', .34, .07, .3, 0, .24, .16, .35).rivets('ironD', -.12, .29, .28, .12, .29, .28, 3, .045).box('sap', .1, .06, .06, -.19, .09, .36, 0, .5, .3).box('sap', .1, .06, .06, .19, .09, .36, 0, -.5, -.3);
  for (const s of [-1, 1]) head.tube('bone', [[s * .17, -.17, .32], [s * .33, -.16, .5], [s * .37, .06, .64], [s * .28, .24, .66]], .075, .008, 8).tube('bone', [[s * .13, -.16, .4], [s * .21, -.1, .55], [s * .2, .06, .6]], .045, .006, 7).tube('hideL', [[s * .2, .22, .02], [s * .36, .32, -.06]], .08, .01, 6);
  const leg = G().tube('hide', [[0, .1, 0], [0, -.14, .02], [0, -.3, 0]], .15, .09, 9).box('ironD', .15, .1, .18, 0, -.35, .02);
  return { h: 1.35, parts: [part(b), part(head, [0, .68, .68]), part(leg, [-.27, .4, .42]), part(leg, [.27, .4, .42]), part(leg, [-.25, .4, -.46]), part(leg, [.25, .4, -.46])], stacks: [[.3, 1.36, -.5, 1.3, .16], [-.18, 1.26, -.62, .9, .13]], muz: [[1.2, .7, 0]], drips: 1 };
})();

MODELS.giant = (() => {
  const p = G().blob('rotw', .34, .2, .26, 0, 0, 0, 'gi0', .2);
  const t = G().blob('rotw', .46, .62, .4, 0, .52, 0, 'gi1', .1, 20).blob('rotw', .55, .3, .4, 0, .86, -.03, 'gi2', .18, 18); for (const [x, z, k] of [[-.36, .2, 0], [-.2, .34, 1], [.22, .33, 2], [.37, .18, 3], [-.42, -.1, 4], [.42, -.1, 5], [0, -.4, 6], [.24, -.34, 7], [-.24, -.34, 8]]) t.tube('rotL', [[x * .8, .02, z * .8], [x * 1.05, .4, z * 1.08], [x * 1.12, .82, z * 1.02], [x * .7, 1.12, z * .6]], .06, .035, 6);
  // the furnace in its chest, behind splintered ribs
  t.blob('rotD', .27, .32, .12, 0, .5, .31, 'gi3', .16, 14).blob('furnace', .2, .24, .1, 0, .47, .36, 'gi4', .25, 12); for (const [x, a] of [[-.15, .05], [-.05, -.02], [.06, .03], [.16, -.05]]) t.tube('rotD', [[x, .24, .43], [x + a, .48, .5], [x - a * .5, .74, .42]], .028, .012, 6);
  t.blob('cloth', .3, .15, .3, -.45, 1.05, -.02, 'gi5', .3).blob('cloth', .3, .15, .3, .45, 1.05, -.02, 'gi6', .3).blob('cloth', .3, .1, .2, 0, 1.1, -.2, 'gi7', .3);
  t.tube('rotw', [[0, 1.0, .02], [0, 1.2, .1]], .2, .17, 9).blob('rotL', .19, .2, .19, 0, 1.28, .12, 'gi8', .16, 12).box('sap', .11, .06, .06, -.09, 1.32, .29, .1, .2, .3).box('sap', .11, .06, .06, .09, 1.32, .29, .1, -.2, -.3).blob('furnace', .08, .06, .05, 0, 1.17, .28, 'gi9', .2, 8);
  for (const s of [-1, 1]) t.tube('rotw', [[s * .1, 1.42, .08], [s * .26, 1.62, .02], [s * .36, 1.86, .08], [s * .58, 2.02, .02]], .06, .008, 6).tube('rotw', [[s * .26, 1.62, .02], [s * .48, 1.7, -.08]], .035, .006, 5).tube('rotw', [[s * .36, 1.84, .07], [s * .28, 2.04, .12]], .03, .005, 5); t.tube('rotw', [[0, 1.44, .02], [-.05, 1.7, -.08], [.04, 1.88, -.16]], .05, .006, 6);
  // chimneys stuck in its back like harpoons
  t.merge(G().brickStack(.17, .8, 0, 0, 0), -.22, .72, -.32, -.5, .25, 0).merge(G().stack(.11, .74, 0, 0, 0), .2, .72, -.34, -.62, -.3, 0).merge(G().stack(.08, .5, 0, 0, 0, 'rust'), .02, .42, -.38, -.95, 0, 0);
  const arm = s => { const g = G().tube('rotw', [[0, 0, 0], [s * .16, -.3, .05], [s * .1, -.66, .2], [s * .06, -.86, .32]], .15, .1, 9).tube('rotL', [[s * .06, .05, .06], [s * .22, -.32, .1], [s * .12, -.68, .28]], .045, .02, 6).blob('rotL', .14, .13, .14, s * .06, -.88, .34, 'gih' + s, .25, 10).shroom(.13, s * .2, -.2, -.04, .08, 0, s); for (const [x, z] of [[-.1, .1], [0, .17], [.1, .1]]) g.tube('rotw', [[s * .06 + x * .7, -.92, .38], [s * .06 + x * 1.3, -1.06, .42 + z], [s * .06 + x, -1.22, .36 + z]], .05, .008, 6); return g; };
  const leg = s => G().tube('rotw', [[0, .06, 0], [s * .06, -.3, .1], [s * .02, -.62, -.04], [s * .03, -.9, .03]], .19, .15, 10).tube('rotL', [[s * .1, 0, .08], [s * .16, -.34, .14], [s * .1, -.7, .06]], .05, .025, 6).tube('rotw', [[0, -.84, .04], [s * .1, -.95, .3]], .1, .02, 7).tube('rotw', [[0, -.84, .04], [-s * .13, -.95, .24]], .1, .02, 7).tube('rotw', [[0, -.84, 0], [s * .06, -.95, -.24]], .09, .02, 7);
  const fire = G().blob('furnace', .25, .3, .13, 0, .48, .4, 'gif', .4, 11); for (const [x, y] of [[-.12, .58], [.03, .7], [.14, .5], [-.03, .38]]) fire.tube('furnace', [[x, y, .42], [x * 1.4, y + .06, .62], [x * 1.2, y + .16, .74]], .09, .01, 6);
  return { h: 2.5, parts: [part(p, [0, 1.0, 0]), part(t, [0, .08, 0], 0), part(leg(-1), [-.25, -.02, 0], 0), part(leg(1), [.25, -.02, 0], 0), part(arm(1), [.56, .94, 0], 1), part(arm(-1), [-.56, .94, 0], 1), part(fire, [0, 0, 0], 1)], stacks: [[-.2, 2.55, -.72, 2.2, .26], [.24, 2.4, -.78, 1.8, .22]], muz: [[.75, 1.55, 0]] };
})();

MODELS.grub = (() => {
  const seg = (r, i) => { const g = G().blob(i % 2 ? 'grubs' : 'grubD', r, r * .92, .23, 0, 0, 0, 'gr' + i, .08, 14).tor(i % 2 ? 'grubD' : 'grubs', r * .97, .03, 0, 0, -.1, 0, 0, 0, 16); for (const s of [-1, 1]) g.tube('rotw', [[s * r * .7, -r * .5, 0], [s * r * 1.15, -r * .62, .05], [s * r * 1.12, -r * .98, .1]], .045, .012, 6).sph('sap', .045, s * r * .93, .02, .04, 1, 7); if (i < 4) { g.blob('cloth', r * .62, .08, .13, 0, r * .84, 0, 'grc' + i, .3, 10); for (const s of [-1, 0, 1]) g.tube('rotw', [[s * r * .4, r * .82, 0], [s * r * .5, r * .82 + .15, -.05]], .03, .004, 5); } return g; };
  const head = G().blob('rotw', .25, .23, .22, 0, 0, .04, 'grh', .12, 13).box('sap', .08, .06, .05, -.13, .08, .22, 0, .4, .2).box('sap', .08, .06, .05, .13, .08, .22, 0, -.4, -.2).blob('gum', .12, .09, .06, 0, -.07, .23, 'grm', .1, 9); for (const s of [-1, 1]) head.tube('bone', [[s * .14, -.1, .2], [s * .26, -.12, .36], [s * .1, -.13, .5]], .06, .008, 7).tube('rotw', [[s * .1, .18, .08], [s * .2, .38, .2], [s * .32, .4, .34]], .022, .006, 5);
  const load = G(); const r = new RNG('grload'); for (let i = 0; i < 16; i++) load.box(i % 5 ? 'coal' : 'ember', .2, .17, .2, r.range(-.2, .2), .1 + r.range(-.05, .12), r.range(-.42, .34), r.range(0, 3), r.range(0, 3), r.range(0, 3));
  return { h: 1.0, parts: [part(seg(.3, 0), [0, .34, .42]), part(seg(.37, 1), [0, .4, .18]), part(seg(.4, 2), [0, .42, -.08]), part(seg(.36, 3), [0, .39, -.34]), part(seg(.26, 4), [0, .3, -.58]), part(head, [0, .36, .64]), part(load, [0, .74, -.06])], drips: 0 };
})();

/* how they move */
Object.assign(POSE, {
  thornling(set, u, t) {
    const mv = Math.min(1, u.sp / 1.2), w = u.walk * 5.6, s = Math.sin(w) * .95 * mv, bob = Math.abs(Math.cos(w)) * .06 * mv, r = u.recoil, lp = u.charging > W.time - .2;
    if (lp) { set(0, .75, 0, 0, 0, .05, 0); set(1, .95); set(2, 1.25); set(3, -2.5, 0, -.35, 0, .02, .1); set(4, -2.5, 0, .35, 0, .02, .1); return; }
    set(0, .1 + mv * .14 + (r > .5 ? .22 : 0), 0, Math.sin(w) * .07 * mv, 0, bob, 0); set(1, s); set(2, -s); const a = r > 0 ? lerp(.45, -2.6, r * r) : 0;
    if (r > 0) { set(3, a, 0, -.45, 0, bob, .05); set(4, a * .85, 0, .45, 0, bob, .05); } else { set(3, -s * .75 - .2, 0, 0, 0, bob, 0); set(4, s * .75 - .2, 0, 0, 0, bob, 0); }
  },
  spitter(set, u, t) {
    const { mv, bob, s } = POSE.infantry(set, u, t), aim = u.tgt && mv < .3, r = u.recoil; set(3, aim ? r > .3 ? .42 * r : -.32 : .04 + mv * .1, 0, Math.sin(u.walk * 6.2) * .1 * mv, 0, bob, aim ? r > .3 ? .07 : -.05 : 0); set(4, aim ? -.5 : s * .5 - .3, 0, aim ? .3 : 0, 0, bob, 0); set(5, aim ? -.5 : -s * .5 - .3, 0, aim ? -.3 : 0, 0, bob, 0);
  },
  barkhulk(set, u, t) {
    const mv = Math.min(1, u.sp / 1), w = u.walk * 6.2, s = Math.sin(w) * .55 * mv, bob = Math.abs(Math.cos(w)) * .045 * mv, r = u.recoil, aim = u.tgt && mv < .4;
    set(0, (aim ? r > .3 ? .28 * r : -.14 : 0) + mv * .05, 0, Math.sin(w) * .1 * mv, 0, bob, 0); set(1, s); set(2, -s); set(3, aim ? r > .3 ? lerp(-.6, -1.5, r) : -2.75 : -.9 + s * .3, 0, aim ? .12 : 0, 0, bob, 0); set(4, s * .8 - .1, 0, -.1, 0, bob, 0); set(5, 0, 0, 0, 0, 0, 0, aim && r > .3 ? .001 : 1);
  },
  hound(set, u, t) {
    const mv = Math.min(1, u.sp / 2), f = u.walk * 2.6, a = Math.sin(f), b = Math.sin(f + 2.4), r = u.recoil, hop = Math.max(0, Math.sin(f + .8)) * .12 * mv;
    set(0, -Math.cos(f + .4) * .14 * mv - (r > .4 ? .1 : 0), 0, 0, 0, hop, 0); set(1, .1 * mv + (r > .4 ? .25 : 0) - Math.cos(f) * .1 * mv, 0, 0, 0, hop - Math.sin(f) * .03 * mv, r > .4 ? .12 : 0); set(2, r > .4 ? .1 : r > 0 ? .75 : .22 + mv * .12);
    set(3, a * 1.05 * mv - .03, 0, 0, 0, hop, 0); set(4, Math.sin(f + .5) * 1.05 * mv + .05, 0, 0, 0, hop, 0); set(5, b * 1.0 * mv + .04, 0, 0, 0, hop, 0); set(6, Math.sin(f + 2.9) * 1.0 * mv - .04, 0, 0, 0, hop, 0); set(7, .25 + Math.cos(f) * .3 * mv, Math.sin(f) * .3, 0, 0, hop, 0);
  },
  boar(set, u, t) {
    const mv = Math.min(1, u.sp / .8), f = u.walk * 3.1, r = u.recoil, run = u.rush ? 1 : 0, a = Math.sin(f) * (.5 + run * .35) * mv, b = Math.sin(f + PI) * (.5 + run * .35) * mv, bob = Math.abs(Math.cos(f)) * (.03 + run * .05) * mv;
    set(0, run * .06 + Math.cos(f) * .05 * mv * (1 + run), 0, Math.sin(f) * .03 * mv, 0, bob, 0); set(1, run ? .62 : r > .5 ? -.6 : r > 0 ? .5 : .1 + Math.sin(f) * .05 * mv, 0, 0, 0, bob - run * .1 - (r > 0 && r <= .5 ? .06 : 0), r > .5 ? .12 : 0); set(2, a, 0, 0, 0, bob * .5, 0); set(3, run ? a * .8 + .1 : b, 0, 0, 0, bob * .5, 0); set(4, run ? -a : b, 0, 0, 0, bob * .5, 0); set(5, run ? -a * .8 - .1 : a, 0, 0, 0, bob * .5, 0);
  },
  giant(set, u, t, h) {
    const w = u.walk * 2.5, mv = Math.min(1, u.sp / .8), a = Math.sin(w), hot = u.recoil > 0 ? 1 : 0;
    set(0, 0, 0, a * .05 * mv, 0, (Math.abs(a) * .06 - .04) * mv, 0); set(1, .06 + hot * -.1, u._th - h, -a * .06 * mv); set(2, a * .5 * mv, 0, .03); set(3, -a * .5 * mv, 0, -.03);
    set(4, hot ? .55 + (u.shotN % 2) * .12 : -a * .3 * mv - .1, 0, hot ? .5 : .04); set(5, hot ? .55 + (1 - u.shotN % 2) * .12 : a * .3 * mv - .1, 0, hot ? -.5 : -.04); set(6, 0, 0, 0, 0, hot && u.shotN % 2 ? .05 : 0, 0, hot ? 1 : .001);
  },
  grub(set, u, t) {
    const f = u.walk * 5, fat = clamp(u.cargo / 500, 0, 1); for (let i = 0; i < 5; i++) { const q = Math.sin(f - i * 1.15), k = 1 + (i > 0 && i < 4 ? fat * .16 : 0); set(i, 0, 0, 0, 0, Math.max(0, q) * .09, q * .025, k); } set(5, u.hs === 'dig' ? Math.sin(t * 9) * .35 + .3 : Math.sin(f + .8) * .1, 0, 0, 0, Math.max(0, Math.sin(f + 1.1)) * .07, 0); set(6, 0, 0, 0, 0, -.1 + fat * .12, 0, fat > .02 ? .62 + fat * .45 : .001);
  },
  briar(set, b) { set(1, 0, b._th); set(2, 0, 0, b.spin); },
  bulb(set, b) { const r = b.recoil * b.recoil; set(1, r * -.22, b._th, 0, 0, -r * .07, 0, 1 + (1 - r) * .04 - .02); set(2, 0, 0, 0, 0, 0, 0, r > .3 ? .001 : 1); },
});

/* ================= buildings, grown ================= */
MODELS.heart = (() => {
  const r = new RNG('hearttree'), roots = litter(rootRing(rootRing(G(), .7, 2.15, 15, 'h', .2), .6, 1.5, 8, 'h2', .15, 'rotD'), 1, 2, 34, 'h');
  // a trunk split open down the front, so the heart shows
  const t = G(); for (let i = 0; i < 8; i++) { const a = PI / 2 + .78 + i / 7 * (TAU - 1.56), P = []; for (let k = 0; k <= 6; k++) { const q = k / 6, b = a + Math.sin(q * 5 + i * 2) * .1 - Math.sign(angDiff(PI / 2, a)) * Math.max(0, q - .62) * 1.5, R0 = lerp(1.28, .62, Math.min(1, q * 1.35)) + (q > .7 ? (q - .7) * .9 : 0); P.push([Math.cos(b) * R0, q * 3.0, Math.sin(b) * R0 * .92 - .1]); } t.tube(i % 3 === 1 ? 'rotL' : 'rotw', P, .46, .22, 9); }
  t.blob('rotD', .78, 1.35, .5, 0, 1.4, -.42, 'ht', .12, 18).blob('rotw', .78, .36, .72, 0, 2.95, -.1, 'ht2', .25, 16).blob('gum', .55, .85, .12, 0, 1.3, .02, 'ht3', .2, 14);
  const crown = G(); crown.skin = 'char'; const R2 = new RNG('crown'); for (const [a, tilt, L, w] of [[.35, 1.0, 1.15, .25], [1.5, .55, 1.0, .2], [2.8, 1.02, 1.15, .25], [4.1, .75, 1.15, .22], [5.3, .92, 1.05, .2], [0, .12, 1.05, .24]]) limb(crown, R2, Math.cos(a) * .3, 2.9, Math.sin(a) * .3 - .1, a, tilt, L, w, 2);
  for (const [x, y, z, s] of [[-1.6, 3.35, .15, .46], [1.6, 3.4, 0, .48], [-.55, 4.1, -.5, .42], [.65, 4.15, -.3, .4], [-1.05, 3.65, -.75, .38], [1.1, 3.7, -.8, .36], [0, 3.75, .5, .34]]) { crown.blob('cloth', s, s * .5, s, x, y, z, 'moss' + x, .35, 11); for (let i = 0; i < 5; i++) { const X = x + r.range(-s, s) * .8, Z = z + r.range(-s, s) * .7, L = r.range(.35, .95); crown.tube(i % 2 ? 'cloth' : 'moss', [[X, y, Z], [X + .04, y - L * .6, Z], [X, y - L, Z]], .035, .006, 5); } }
  const heart = G().blob('sap', .5, .6, .36, 0, 0, 0, 'heart', .26, 16).blob('gum', .24, .2, .3, .2, -.3, .1, 'heart2', .3, 10).blob('gum', .2, .22, .28, -.26, .22, .1, 'heart4', .3, 10); for (const [a, b] of [[-.35, .7], [.35, .72], [.62, .1], [-.62, -.1], [.3, -.7], [-.3, -.75], [0, .85]]) heart.tube('gum', [[a * .4, b * .5, .22], [a, b, .12], [a * 1.5, b * 1.45, -.05]], .085, .03, 6);
  const lips = G(); for (const s of [-1, 1]) lips.tube('rotL', [[s * .62, .02, 1.25], [s * .84, .7, 1.05], [s * .8, 1.6, .85], [s * .42, 2.5, .72]], .2, .12, 9); for (const [y, L] of [[.42, .34], [2.12, .3], [2.4, .24]]) for (const s of [-1, 1]) lips.tube('bone', [[s * .74, y, 1.0], [s * (.74 - L * .7), y - .05, 1.16], [s * (.74 - L), y - .16, 1.08]], .07, .008, 6);
  const deck = G().shroom(.36, -1.18, 1.25, .55, .1, .2, -.8).shroom(.28, -1.3, .8, .7, .1, .2, -.6).shroom(.34, 1.2, 1.6, .35, .1, .2, .9).shroom(.24, 1.3, 1.05, .62, .1, .2, .8).shroom(.22, 1.05, .5, 1.12, .1, .1, .5); // and what is left of the last people who tried to fell it
  deck.merge(G().gear('rust', .42, .1, 11, 0, 0, 0), -1.5, .22, 1.3, 1.2, .4, 0).merge(G().stack(.13, .7, 0, 0, 0, 'rust'), 1.45, .02, 1.35, .5, 0, -.9).blob('bone', .14, .13, .16, .42, .16, 1.75, 'skull', .1, 9).box('rotD', .055, .055, .03, .36, .18, 1.9).box('rotD', .055, .055, .03, .47, .18, 1.9).blob('bone', .13, .12, .15, -.55, .14, 1.8, 'skull2', .1, 9);
  return { h: 4.6, parts: [part(roots), part(t), part(crown), part(heart, [0, 1.32, .42]), part(lips), part(deck)] };
})();

MODELS.maw = (() => {
  const base = litter(rootRing(G(), 1.0, 1.68, 13, 'm', .15), 1.0, 1.55, 24, 'm'), pit = G().cyl('rotD', 1.12, 1.0, .2, 0, .1, 0, 0, 0, 0, 24).cyl('gum', .98, .98, .03, 0, .21, 0, 0, 0, 0, 24).cyl('tar', .8, .8, .03, 0, .225, 0, 0, 0, 0, 20).blob('ember', .4, .05, .32, .1, .235, -.05, 'mp', .4, 10); const rg = new RNG('maw');
  for (let i = 0; i < 15; i++) { const a = i / 15 * TAU, front = Math.abs(angDiff(a, PI / 2)) < .5; pit.blob(i % 2 ? 'gum' : 'hide', .3, front ? .12 : .26, .26, Math.cos(a) * 1.08, front ? .14 : .3, Math.sin(a) * 1.08, 'lip' + i, .2, 9); } for (let i = 0; i < 9; i++) pit.box('coal', .22, .18, .22, rg.range(-.5, .5), .3, rg.range(-.6, .3), rg.range(0, 3), rg.range(0, 3), 0);
  pit.blob('gum', .4, .09, .62, 0, .16, 1.3, 'tongue', .2, 12); // the tongue it feeds from
  const jaw = s => { const g = G(); for (let i = 0; i < 6; i++) { const a = lerp(.25, PI - .25, i / 5), x = Math.cos(a) * 1.12, z = s * Math.sin(a) * 1.12, L = i % 2 ? .62 : .82; if (s > 0 && Math.abs(x) < .6) continue; g.tube('bone', [[x, 0, z], [x * 1.12, L * .55, z * 1.12], [x * .78, L, z * .78]], .13, .01, 7).sph('gum', .17, x, 0, z, .7, 8); } return g; };
  const horn = G(); for (const s of [-1, 1]) horn.tube('rotw', [[s * 1.2, .1, -.9], [s * 1.5, .9, -1.05], [s * 1.25, 1.75, -.9], [s * .7, 2.15, -.55]], .2, .05, 9).tube('rotL', [[s * 1.42, 1.0, -1.02], [s * 1.7, 1.4, -.9]], .08, .01, 6); horn.shroom(.26, -1.35, .75, -.55, .12, .1, -.7).shroom(.22, 1.35, .6, -.4, .12, .1, .7);
  const lure = G().tube('rotL', [[0, 0, 0], [0, -.24, .03]], .03, .02, 6).blob('sap', .2, .25, .2, 0, -.42, .03, 'lure', .16, 11).blob('cloth', .23, .1, .23, 0, -.22, .03, 'lure2', .2, 10);
  return { h: 2.3, parts: [part(base), part(pit), part(jaw(-1), [0, .28, 0]), part(jaw(1), [0, .28, 0]), part(horn), part(lure, [[-.7, 2.12, -.55], [.7, 2.12, -.55]])] };
})();

MODELS.brood = (() => {
  const base = litter(rootRing(G(), .7, 1.62, 13, 'b', .16), .8, 1.5, 26, 'b'), half = s => { const g = G(); for (let i = 0; i < 5; i++) { const a = (s > 0 ? 0 : PI) + (i - 2) * .5, c = Math.cos(a), z = Math.sin(a) * s; g.tube(i % 2 ? 'rotL' : 'rotw', [[c * .85, 0, z * .8], [c * .98, .8, z * .9], [c * 1.2, 1.6, z * .95], [c * (1.25 + i % 2 * .16), 2.2 + (i % 3) * .2, z * 1.0]], .32, .08, 9); } g.blob('cloth', .34, .15, .42, s * 1.24, 1.95, -.1, 'bm' + s, .35, 11).blob('cloth', .24, .11, .3, s * 1.1, 1.2, .72, 'bn' + s, .35, 10).tube('rotw', [[s * 1.15, 1.7, -.5], [s * 1.5, 2.2, -.6], [s * 1.42, 2.6, -.4]], .1, .012, 7); return g; };
  const back = G().blob('rotD', .8, 1.0, .4, 0, .75, -.5, 'bb', .16, 14); const rg = new RNG('webs'); for (let i = 0; i < 11; i++) { const y = rg.range(.5, 2.0), z = rg.range(-.4, .5); back.tube('web', [[-1.05, y + rg.range(-.2, .2), z], [0, y - .16, z + .05], [1.05, y + rg.range(-.2, .2), z]], .018, .018, 4); }
  const cocoon = (k, s) => { const g = G().tube('web', [[0, .55 * s, 0], [0, .2, 0]], .025, .05, 5).blob('web', .21 * s, .36 * s, .2 * s, 0, 0, 0, 'co' + k, .12, 12).blob('sap', .13 * s, .2 * s, .08, .02, -.03, .15 * s, 'cs' + k, .2, 9); for (const y of [-.18, 0, .16]) g.tor('web', .19 * s, .022, 0, y * s, 0, PI / 2 + .2, 0, .15, 12); return g; };
  return { h: 2.6, parts: [part(base), part(half(-1)), part(half(1)), part(back), part(cocoon(1, 1.15), [-.42, 1.05, .35]), part(cocoon(2, 1), [.36, 1.3, .3]), part(cocoon(3, .9), [.02, .62, .72])] };
})();

MODELS.den = (() => {
  const base = litter(rootRing(G(), 1.1, 2.02, 15, 'd', .15), 1.0, 1.8, 30, 'd'), m = G().blob('hide', 1.75, 1.35, 1.0, 0, .55, -.42, 'dn1', .2, 22).blob('hideL', .7, .55, .6, -1.3, .42, .15, 'dn2', .25, 14).blob('hideL', .7, .5, .6, 1.3, .4, .15, 'dn3', .25, 14).blob('moss', 1.2, .3, .6, -.1, 1.68, -.65, 'dn4', .3, 14);
  m.cyl('gum', 1.0, 1.05, .34, 0, .42, .58, PI / 2, 0, 0, 22).cyl('rotD', .88, .92, .36, 0, .4, .6, PI / 2, 0, 0, 22).blob('cloth', .5, .16, .4, -1.15, 1.35, -.25, 'dm1', .35, 12).blob('cloth', .5, .16, .4, 1.15, 1.3, -.25, 'dm2', .35, 12);
  for (const [x, y] of [[-.42, .5], [-.22, .55], [.2, .34], [.4, .38], [-.04, .85], [.12, .87]]) m.sph('sap', .055, x, y, .79, .7, 7); // something looks out
  // ribs lean over the cave like a cage
  const ribs = G(); for (const [z, k] of [[.92, 1], [-.2, 1.08], [-.85, .94]]) for (const s of [-1, 1]) ribs.tube('bone', [[s * 1.32 * k, -.02, z + .08], [s * 1.62 * k, .8, z], [s * 1.35 * k, 1.6, z - .05], [s * .72 * k, 2.15, z - .02]], .15, .03, 8);
  // a great stag's skull over the mouth of the cave
  const sk = G().blob('bone', .4, .37, .4, 0, 0, 0, 'st1', .1, 14).blob('bone', .22, .22, .46, 0, -.24, .4, 'st2', .1, 12).box('sap', .19, .15, .1, -.2, -.02, .32, 0, .4, .25).box('sap', .19, .15, .1, .2, -.02, .32, 0, -.4, -.25).box('rotD', .07, .1, .04, -.07, -.3, .85).box('rotD', .07, .1, .04, .07, -.3, .85); for (const s of [-1, 1]) sk.tube('bone', [[s * .2, .28, -.05], [s * .62, .6, -.1], [s * .85, 1.05, 0], [s * .72, 1.55, .1]], .1, .014, 8).tube('bone', [[s * .62, .6, -.1], [s * .58, .98, .1]], .06, .008, 6).tube('bone', [[s * .85, 1.05, 0], [s * 1.25, 1.35, -.04]], .06, .008, 6).tube('bone', [[s * .5, .5, -.08], [s * 1.02, .62, .1]], .055, .008, 6); sk.tube('cloth', [[-.3, .3, .02], [0, .42, .1], [.3, .3, .02]], .12, .1, 8);
  const vines = G(); const rg = new RNG('vines'); for (let i = 0; i < 9; i++) { const x = -.76 + i * .19, L = i % 2 ? .75 : .45; vines.tube(i % 3 ? 'rotw' : 'moss', [[x, 1.25 - Math.abs(x) * .4, .84], [x + rg.range(-.06, .06), 1.25 - L * .6, .88], [x + rg.range(-.08, .08), 1.2 - L, .86]], .06, .012, 6); }
  const flags = G(); for (const [x, z, h] of [[-1.75, .8, 1.5], [1.75, .8, 1.4]]) flags.tube('rotL', [[x, 0, z], [x * .97, h * .5, z], [x * 1.03, h, z]], .07, .03, 7).blob('bone', .13, .13, .14, x * 1.03, h + .08, z, 'pk' + x, .1, 9).blob('cloth', .2, .3, .07, x * 1.0, h * .62, z + .06, 'fl' + x, .3, 9); flags.shroom(.24, -1.5, .55, .75, .1, .1, -.3).shroom(.28, 1.48, .5, .75, .1, .1, .3);
  return { h: 2.6, parts: [part(base), part(m), part(ribs), part(sk, [0, 1.62, .72]), part(vines), part(flags)] };
})();

MODELS.weaver = (() => {
  const base = litter(rootRing(G(), .4, 1.08, 10, 'w', .12), .4, 1.0, 14, 'w'), t = G(); t.skin = 'char'; t.tube('rotw', [[-.55, 0, -.45], [-.75, .9, -.4], [-.55, 1.9, -.25], [.05, 2.55, -.05], [.55, 2.6, .1]], .24, .07, 10).tube('rotL', [[-.4, 0, -.5], [-.62, .8, -.5], [-.45, 1.7, -.38]], .09, .04, 7).tube('rotw', [[-.6, 1.7, -.3], [-.95, 2.2, -.3], [-.85, 2.75, -.2]], .1, .012, 7).tube('rotw', [[.05, 2.55, -.05], [.1, 2.95, -.2]], .07, .01, 6).tube('rotw', [[.55, 2.6, .1], [.9, 2.35, .25]], .06, .01, 6).blob('cloth', .36, .15, .3, -.4, 2.2, -.25, 'wm', .35, 11).blob('cloth', .22, .1, .2, .3, 2.68, 0, 'wm2', .35, 10);
  const nest = G().tube('web', [[0, .55, 0], [0, .3, 0]], .04, .12, 7).blob('web', .42, .5, .4, 0, -.12, 0, 'nest', .16, 16).blob('sap', .16, .2, .1, .04, -.12, .34, 'nh', .2, 10).cyl('rotD', .1, .1, .04, .04, -.4, .3, PI / 2, 0, 0, 10); for (let i = 0; i < 4; i++) nest.tor('web', .4 - Math.abs(i - 1.5) * .06, .026, 0, .16 - i * .2, 0, PI / 2 + .2, 0, .2, 16); for (let i = 0; i < 6; i++) { const a = i * 1.05; nest.tube('web', [[Math.cos(a) * .36, .1, Math.sin(a) * .34], [Math.cos(a) * .7, -.7, Math.sin(a) * .65], [Math.cos(a) * .85, -1.62, Math.sin(a) * .8]], .012, .012, 4); }
  const spin = () => { const g = G().blob('rotD', .12, .1, .15, 0, 0, -.08, 'spb', .1, 10).blob('hide', .08, .07, .08, 0, 0, .1, 'sph', .1, 8).box('sap', .035, .03, .03, -.035, .035, .165).box('sap', .035, .03, .03, .035, .035, .165).blob('sap', .05, .03, .07, 0, .08, -.09, 'spm', .1, 7).tube('web', [[0, .1, -.1], [0, 1.6, -.1]], .009, .009, 4); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { const z = .12 - i * .08, q = .34 - i * .22; g.tube('rotw', [[s * .06, 0, z], [s * .3, .2, z + q * .5], [s * .46, -.2, z + q]], .024, .006, 5); } return g; };
  return { h: 2.9, parts: [part(base), part(t), part(nest, [.32, 1.72, .12]), part(spin(), [-.28, .95, .5]), part(spin(), [.72, .62, .55]), part(spin(), [.1, .4, .82])] };
})();

MODELS.briar = (() => {
  const base = litter(rootRing(G(), .3, 1.05, 10, 'br', .1), .3, .95, 12, 'br'), rg = new RNG('briar'); for (let i = 0; i < 9; i++) { const a = i / 9 * TAU, b = a + 1.3, R0 = .62; const P = [[Math.cos(a) * R0, 0, Math.sin(a) * R0], [Math.cos(a + .4) * .78, .38, Math.sin(a + .4) * .78], [Math.cos(b) * .56, .62, Math.sin(b) * .56], [Math.cos(b + .5) * .3, .5, Math.sin(b + .5) * .3]]; base.tube(i % 2 ? 'rotw' : 'moss', P, .085, .03, 7); for (let k = 0; k < 4; k++) { const p = P[1 + k % 2], c = rg.range(0, TAU); base.tube('bone', [[p[0], p[1], p[2]], [p[0] * 1.25 + Math.cos(c) * .08, p[1] + .16, p[2] * 1.25 + Math.sin(c) * .08]], .03, .003, 5); } }
  const t = G().tube('rotw', [[0, -.3, 0], [0, .05, 0]], .16, .13, 9).blob('moss', .27, .24, .3, 0, .14, -.04, 'bt', .16, 13); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + .5, c = Math.cos(a), s = Math.sin(a); t.tube('cloth', [[c * .14, .16 + s * .14, .1], [c * .34, .16 + s * .32, .26], [c * .4, .16 + s * .38, .46]], .1, .012, 6); } t.box('sap', .07, .06, .05, -.17, .32, .1, 0, 0, .3).box('sap', .07, .06, .05, .17, .32, .1, 0, 0, -.3); for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; t.tube('bone', [[Math.cos(a) * .16, .16 + Math.sin(a) * .14, -.2], [Math.cos(a) * .3, .2 + Math.sin(a) * .26, -.42]], .035, .004, 5); }
  const g = G().cyl('gum', .13, .16, .16, 0, 0, .04, PI / 2, 0, 0, 12); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; g.tube('bone', [[Math.cos(a) * .08, Math.sin(a) * .08, .06], [Math.cos(a) * .075, Math.sin(a) * .075, .58]], .034, .006, 6); } g.tube('bone', [[0, 0, .06], [0, 0, .66]], .04, .006, 6);
  return { h: 1.25, parts: [part(base), part(t, [0, .66, 0]), part(g, [0, .16, .26], 1)], muz: [[.85, .82, 0]] };
})();

MODELS.bulb = (() => {
  const base = litter(rootRing(G(), .35, 1.06, 11, 'bu', .13), .3, .95, 12, 'bu').tube('rotw', [[0, 0, 0], [.06, .45, -.04], [0, .85, 0]], .4, .26, 12); for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; base.tube(i % 2 ? 'moss' : 'rotL', [[Math.cos(a) * .4, .05, Math.sin(a) * .4], [Math.cos(a) * .72, .5, Math.sin(a) * .72], [Math.cos(a) * .62, .92, Math.sin(a) * .62]], .085, .012, 6); } base.shroom(.17, .55, .34, .45, .1, .1, .5).shroom(.13, -.6, .3, .35, .1, .1, -.5);
  const t = G().blob('gum', .46, .44, .5, 0, .22, -.06, 'bp', .1, 17).blob('cloth', .4, .26, .4, 0, .45, -.16, 'bp2', .25, 14).cyl('gum', .2, .28, .26, 0, .34, .4, PI / 2 - .5, 0, 0, 14).tor('hide', .2, .06, 0, .4, .51, -.5, 0, 0, 14).cyl('rotD', .16, .16, .03, 0, .405, .53, PI / 2 - .5, 0, 0, 14); for (const [x, y, z] of [[-.3, .12, .3], [.32, .1, .28], [-.42, .26, 0], [.43, .24, -.04], [.12, .02, .42]]) t.sph('sap', .075, x, y, z, 1, 8); for (let i = 0; i < 5; i++) { const a = -.9 + i * .45; t.tube('hide', [[Math.sin(a) * .3, .5, -.34], [Math.sin(a) * .5, .78, -.44]], .05, .006, 6); }
  t.tube('tar', [[.1, .22, .52], [.12, .0, .56]], .05, .014, 6).tube('tar', [[-.12, .24, .5], [-.13, .08, .54]], .04, .012, 6);
  const glob = G().blob('tar', .14, .14, .14, 0, 0, 0, 'gl1', .2, 9).blob('furnace', .09, .09, .09, .04, .05, .05, 'gl2', .3, 8);
  return { h: 1.7, parts: [part(base), part(t, [0, .92, 0]), part(glob, [0, .43, .56], 1)], muz: [[.75, 1.45, 0]] };
})();

Object.assign(LOOP, {
  heart(set, f) { const a = Math.max(0, Math.sin(f * TAU)) ** 3, b = Math.max(0, Math.sin(f * TAU - 1.1)) ** 5; set(2, Math.sin(f * TAU) * .008, 0, Math.cos(f * TAU) * .008); set(3, 0, 0, 0, 0, 0, a * .05, .9 + a * .2 + b * .12); },
  maw(set, f) { const s = .5 + .5 * Math.sin(f * TAU); set(2, .12 + s * .3); set(3, -.12 - s * .3); set(5, Math.sin(f * TAU) * .16, 0, Math.cos(f * TAU) * .16); },
  brood(set, f) { const j = k => Math.sin(f * TAU * 2 + k * 2.1) * (Math.sin(f * TAU + k * 2.1) > 0 ? .16 : .03); set(4, 0, 0, j(0)); set(5, j(1) * .6, 0, j(1)); set(6, 0, 0, j(2)); },
  den(set, f, door) { set(3, Math.sin(f * TAU) * .03, 0, 0, 0, 0, 0); set(4, 0, 0, 0, 0, door * .5, door * .05, 1 - door * .4); },
  weaver(set, f) { const s = Math.sin(f * TAU), c = Math.cos(f * TAU); set(2, s * .05, 0, c * .06); set(3, 0, .6, 0, 0, s * .34, 0); set(4, 0, -.7, 0, 0, c * .3, 0); set(5, 0, .1, 0, 0, -s * .22, 0); },
});

/* grow: when each part pushes out of the ground, as a share of the time it takes */
Object.assign(ART, {
  thornling: { foot: 1, dirs: 16, pitch: .76, scale: 1.18, frames: () => [...walkCycle(8, TAU / 5.6), ent(), ...[1, .72, .42, .16].map(r => ent({ recoil: r, tgt: 1 })), ent({ charging: 99 })] },
  spitter: { foot: 1, dirs: 16, pitch: .76, scale: 1.16, frames: () => [...walkCycle(8, WALK.infantry), ent(), ent({ tgt: 1 }), ent({ tgt: 1, recoil: .95 }), ent({ tgt: 1, recoil: .45 })] },
  barkhulk: { foot: 1, dirs: 16, pitch: .76, scale: 1.14, frames: () => [...walkCycle(8, WALK.infantry), ent(), ent({ tgt: 1 }), ent({ tgt: 1, recoil: .95 }), ent({ tgt: 1, recoil: .45 })] },
  hound: { foot: 1, side: 1, dirs: 16, pitch: .8, scale: 1.14, frames: () => [...walkCycle(8, TAU / 2.6), ent(), ent({ recoil: .9 }), ent({ recoil: .2 })] },
  boar: { foot: 1, side: 1, dirs: 20, scale: 1.06, frames: () => [...walkCycle(6, TAU / 3.1, { sp: 1 }), ent(), ent({ recoil: .9 }), ent({ recoil: .3 }), ...walkCycle(4, TAU / 3.1, { rush: 1 })] },
  giant: { foot: 1, dirs: 24, topDirs: 32, scale: 1.05, base: [0, 2, 3], top: [1, 4, 5, 6], pivot: [0, 1.08, 0], frames: () => [...walkCycle(8, WALK.mech, { sp: 1 }), ent()], tops: () => [ent(), ent({ recoil: 1, shotN: 0 }), ent({ recoil: 1, shotN: 1 })] },
  grub: { foot: 1, side: 1, dirs: 16, scale: 1.06, frames: () => [0, 240, 500].flatMap(c => walkCycle(4, TAU / 5, { sp: 1, cargo: c })) },
  briar: { bld: 1, dirs: 1, topDirs: 32, base: [0], top: [1, 2], pivot: [0, .66, 0], frames: () => [ent()], tops: () => [ent(), ent({ spin: .5 })], grow: [[0, .55], [.45, .9], [.7, 1]] },
  bulb: { bld: 1, dirs: 1, topDirs: 32, base: [0], top: [1, 2], pivot: [0, .92, 0], frames: () => [ent()], tops: () => [ent(), ent({ recoil: 1 })], grow: [[0, .55], [.4, .95], [.85, 1]] },
  heart: { bld: 1, dirs: 1, loop: 10, grow: [[0, .42], [.18, .8], [.6, .97], [.84, 1], [.5, .85], [.72, 1]] },
  maw: { bld: 1, dirs: 4, loop: 6, grow: [[0, .4], [.2, .6], [.5, .85], [.55, .9], [.4, .85], [.8, 1]] },
  brood: { bld: 1, dirs: 1, loop: 8, grow: [[0, .42], [.18, .82], [.26, .88], [.4, .85], [.74, .96], [.8, 1], [.84, 1]] },
  den: { bld: 1, dirs: 1, loop: 3, doors: [0, .5, 1], grow: [[0, .35], [.12, .7], [.42, .88], [.72, .97], [.78, 1], [.6, .97]] },
  weaver: { bld: 1, dirs: 1, loop: 12, grow: [[0, .35], [.15, .8], [.62, .94], [.85, 1], [.88, 1], [.9, 1]] },
});
const GROWN = 12, growPart = (q, win) => { const k = clamp((q - win[0]) / (win[1] - win[0]), 0, 1); return k <= 0 ? .001 : k >= 1 ? 1 : 1 - (1 - k) ** 1.45 + Math.sin(k * PI) * .05; };

/* ================= what the Rotwood looks like when it moves, bites, burns and dies ================= */
const isRot = e => e.def.fac === 'rot', ICHOR = [.2, .07, .09], VENOM = [.45, .72, .16], SMOG = [.46, .5, .2];
const RotFX = {
  /* which drawing to show; the numbers follow the frame lists above */
  pick(u, mv, r) {
    const w = (len, n) => loopAt(u.walk, len, n);
    switch (u.type) {
      case 'thornling': return u.leap ? 13 : r > 0 ? r > .82 ? 9 : r > .54 ? 10 : r > .26 ? 11 : 12 : mv ? w(TAU / 5.6, 8) : 8;
      case 'hound': return r > .35 ? 9 : r > 0 ? 10 : mv ? w(TAU / 2.6, 8) : 8;
      case 'boar': return u.rushT > W.time && mv ? 9 + w(TAU / 3.1, 4) : r > .5 ? 7 : r > 0 ? 8 : mv ? w(TAU / 3.1, 6) : 6;
      case 'giant': return mv ? w(WALK.mech, 8) : 8;
      case 'grub': return (u.cargo < 40 ? 0 : u.cargo < 300 ? 1 : 2) * 4 + (u.hs === 'dig' ? Math.floor(W.time * 5) % 4 : mv ? w(TAU / 5, 4) : 0);
      default: return u.tgt && !mv ? r > .66 ? 10 : r > .15 ? 11 : 9 : mv ? w(WALK.infantry, 8) : 8;
    }
  },
  drip(x, y, z, n = 1, c = ICHOR, v = .6) { for (let i = 0; i < n; i++) R.fx.add('spark', x + (Math.random() - .5) * .3, y, z, (Math.random() - .5) * v, Math.random() * v, (Math.random() - .5) * v, .45 + Math.random() * .3, .09, .06, ...c, 1, { grav: 6, drag: .5 }); },
  rot(x, y, z, s, life = 1.4, vy = .4) { const v = .8 + Math.random() * .4; R.fx.add('puff', x, y, z, (Math.random() - .5) * .5, vy * (.6 + Math.random() * .7), (Math.random() - .5) * .4, life * (.8 + Math.random() * .5), s * .5, s * 1.5, .17 * v, .19 * v, .1 * v, .95, { drag: 1 }); },
  dirt(x, z, n, s = .4) { for (let i = 0; i < n; i++) R.dust(x + (Math.random() - .5) * s, z + (Math.random() - .5) * s, s * (.7 + Math.random() * .6)); this.drip(x, .1, z, n * 2, [.16, .12, .1], 2.4); },
  motes(x, y, z, n, team, spread = .6) { const c = TEAM_RGB[team]; for (let i = 0; i < n; i++) R.fx.add('glow', x + (Math.random() - .5) * spread, y * Math.random(), z + (Math.random() - .5) * spread, (Math.random() - .5) * .3, .35 + Math.random() * .5, 0, 1.6 + Math.random() * 1.6, .13, .04, ...c, .95, { add: 1, drag: .1 }); },

  /* a creature on the field */
  unit(u, x, z, dt) {
    const F = R.fx, d = u.def, h = u._h, sn = Math.sin(h), cs = Math.cos(h);
    if (u.hp < u.maxHp * .45 && Math.random() < dt * 5) this.drip(x, .5, z, 1);
    if (u.sp > .5) { u._trk = (u._trk || 0) + u.sp * dt; const gap = d.role === 'mech' ? .8 : d.role === 'tank' ? .5 : d.role === 'collector' ? .3 : .55; if (d.veh && u._trk > gap) { u._trk = 0; const s = u._foot = -(u._foot || 1), fx = x + cs * s * u.r * .42, fz = z - sn * s * u.r * .42;
      if (d.role === 'mech') { R.decals.stamp(9, fx, 0, fz, .34, .34, h, .02, .025, .03, .6); Sound.at('stomp', x, z, .5); R.dust(fx, fz, .42); F.add('ring', fx, .02, fz, 0, 0, 0, .3, .2, .62, .55, .5, .4, .8, { flat: .76 }); }
      else if (d.role === 'collector') R.decals.stamp(3, x, 0, z, .3, .26, h, .035, .04, .02, .26); else { R.decals.stamp(9, fx, 0, fz, d.role === 'tank' ? .2 : .13, d.role === 'tank' ? .2 : .13, h, .02, .025, .03, .5); if (Math.random() < .5) R.dust(fx, fz, .26); } } }
    if (u.rushT > W.time) { R.dust(x - sn * .7, z - cs * .7, .55); if (Math.random() < dt * 30) F.add('puff', x + sn * .95, .55, z + cs * .95, sn * 1.5, .3, cs * 1.5, .4, .12, .32, .7, .72, .7, .9, { drag: 2 }); }
    if (d.role === 'mech' && Math.random() < dt * 7) F.add('flame', x + Math.sin(u._th) * .55, 1.5, z + Math.cos(u._th) * .55, 0, .5, 0, .3, .13, .2, 1, .4, .08, 1, { heat: 1 });
  },
  /* stuck in tar, or poisoned: this happens to the other side */
  ailing(u, x, z, dt) {
    if (u.tarT > W.time && Math.random() < dt * 12) { this.drip(x + (Math.random() - .5) * u.r, .5, z, 1, [.06, .045, .07], .4); if (u.sp > .2 && Math.random() < .5) R.decals.stamp(3, x, 0, z, .16, .14, Math.random() * 6, .03, .02, .035, .8); }
    if (u.venom && u.venom.t > W.time && Math.random() < dt * 9) R.fx.add('puff', x + (Math.random() - .5) * .4, .5 + Math.random() * .4, z, 0, .6, 0, .6, .05, .16, ...VENOM, .95, { drag: .5 });
  },

  /* a building grows: one of twelve drawings, stretched a little between them so it keeps creeping upwards */
  grow(S, b, q, col, a, flash, layer, key) {
    const k = clamp(q, 0, .999) * GROWN, i = k | 0, f = k - i; if (layer === R.sprites) R.shade.add(S.sh[b.face || 0], 0, b.x, 0, b.z, BLACK, .5 * q, 0, 1, 0, .4 + .6 * q);
    layer.add(S.grow[b.face || 0][i], key, b.x, 0, b.z, col, a, flash, 1, Math.sin(R.now * 21 + b.x) * .006, 1 + (f - .5) * .02, 1 + (f - .5) * .075);
  },
  sprouting(b, dt, m) {
    const q = b.prog, n = dt * (q < .4 ? 60 : 34); if (Math.random() < n) { const a = Math.random() * TAU, d = Math.min(1, .3 + q * 2) * (.6 + Math.random() * .5), x = b.x + Math.cos(a) * b.w * .5 * d, z = b.z + Math.sin(a) * b.d * .5 * d; R.dust(x, z, .45); this.drip(x, .1, z, 2, [.16, .12, .1], 2.2); if (q > .35 && Math.random() < .5) R.fx.add('puff', b.x + (Math.random() - .5) * b.w * .5, m.h * q * .7, b.z, 0, .3, 0, .8, .1, .3, .3, .36, .16, .9, { drag: 1 }); if (Math.random() < .12) Sound.at('creak', b.x, b.z, .55); }
  },
  standing(b, dt, m, dmg) {
    if (b.w > 2) R.pools.add(4, b.x, 0, b.z + b.d * .45, b.w * .8, b.w * .8, 0, ...TEAM_RGB[b.team], .2 * (.8 + .2 * Math.sin(R.now * 2.4 + b.id))); if (Math.random() < dt * b.w * .5) this.motes(b.x, m.h * .8, b.z, 1, b.team, b.w);
    if (dmg > .4 && Math.random() < dt * 16 * dmg) { const x = b.x + (Math.random() - .5) * b.w * .8, z = b.z + b.d * .2 + Math.random() * b.d * .3; this.drip(x, m.h * (.2 + Math.random() * .5), z, 2, Math.random() < .5 ? ICHOR : [.3, .22, .17], .5); if (Math.random() < .2) R.decals.stamp(3, x, 0, z, .24, .2, Math.random() * 6, .1, .03, .04, .5); if (dmg > .65 && Math.random() < .4) this.rot(x, m.h * .3, z, .4); }
    const beat = b.type === 'heart' && Math.floor(b.beatN || 0) !== Math.floor(b.beatN = (R.now * 7) / 10) && dmg < 1; if (beat && R.sees(b.x, b.z)) Sound.at('beat', b.x, b.z, .5);
  },
  /* no explosion: it blackens, sags and falls in on itself */
  wither(b, quick) {
    if (!R.shows(b.x, b.z)) return; const e = { type: b.type, face: b.face, x: b.x, z: b.z, w: b.w, d: b.d, team: b.team, t: 0, life: quick ? 1.7 : 2.9, q: b.prog }; R.wilts.push(e); Sound.at('wither', b.x, b.z, 1);
    for (let i = 0; i < 6; i++) R.decals.stamp(3, b.x + (Math.random() - .5) * b.w * .8, 0, b.z + (Math.random() - .5) * b.d * .8, b.w * .34, b.d * .3, Math.random() * 6, .035, .035, .025, .8); R.decals.stamp(8, b.x, 0, b.z, b.w * .62, b.d * .62, Math.random() * 6, .02, .02, .02, .85);
    for (let i = 0; i < 10 && R.debris.length < 160; i++) { const a = Math.random() * TAU, s = 1 + Math.random() * 1.6; R.debris.push({ husk: i % 3, x: b.x, y: 1 + Math.random() * MODELS[b.type].h * .4, z: b.z, vx: Math.sin(a) * s, vz: Math.cos(a) * s, vy: 1 + Math.random() * 1.5, a: 0, w: 2 + Math.random() * 4, s: .8 + Math.random() * .8, t: 0, life: 2.6 + Math.random() * 2 }); }
  },
  wilting(dt) {
    R.wilts = R.wilts.filter(e => (e.t += dt) < e.life); for (const e of R.wilts) {
      if (!R.sees(e.x, e.z)) continue; const k = e.t / e.life, q = e.q * (1 - smooth(.15, 1, k) * .93), S = SPR[e.type], sag = smooth(0, 1, k); R.sprites.add(S.grow[e.face || 0][clamp(q * GROWN | 0, 0, GROWN - 1)], e.z + e.d * .28, e.x, 0, e.z, TEAM_RGB[e.team].map(v => v * (1 - k * .8)), 1 - smooth(.86, 1, k), -(.25 + .6 * smooth(0, .5, k)), 1, Math.sin(R.now * 34) * .012 * (1 - k), 1 + sag * .16, 1 - sag * .3);
      if (Math.random() < dt * (k > .55 ? 22 : 7)) { const a = Math.random() * TAU; this.rot(e.x + Math.cos(a) * e.w * .55, .1, e.z + e.d * .1 + Math.sin(a) * e.d * .45, .5, 1.1, .35); } if (Math.random() < dt * 26) this.drip(e.x + (Math.random() - .5) * e.w, .4 + Math.random(), e.z + (Math.random() - .5) * e.d * .6, 2, [.13, .11, .08], 1.2);
    }
  },
  raised(b) {
    b._shake = R.now; if (R.sees(b.x, b.z)) { this.motes(b.x, MODELS[b.type].h, b.z, 14, b.team, b.w); R.fx.add('ring', b.x, .05, b.z, 0, 0, 0, .6, b.w * .3, b.w * .9, ...TEAM_RGB[b.team], .95, { flat: .76 }); R.fx.add('glow', b.x, MODELS[b.type].h * .4, b.z, 0, 0, 0, .8, b.w * .9, b.w * .4, ...TEAM_RGB[b.team], .7, { add: 1 }); for (let i = 0; i < 8; i++) R.dust(b.x + (Math.random() - .5) * b.w, b.z + b.d * .4, .5); } if (b.team === R.human) Sound.at('growl', b.x, b.z, .8);
  },

  shoot(u, w, t) {
    const F = R.fx, m = R.muzzle(u), s = Math.sin(u.th), c = Math.cos(u.th), rnd = () => Math.random() - .5; if (!m) return;
    if (w.kind === 'needle' || w.kind === 'spine') {
      const big = w.kind === 'spine', ty = t.bld ? .8 + rnd() * .8 : .45 + rnd() * .3, tx = t.x + rnd() * t.r, tz = t.z + rnd() * t.r; R.beams.add(m.x, m.y, m.z, tx, ty, tz, big ? .055 : .035, .93, .86, .66, big ? .2 : .11); u.spinV = 20;
      if (big) { for (let i = 0; i < 4; i++) F.add('puff', m.x + s * i * .07, m.y, m.z + c * i * .07, s * 1.6 + rnd() * .4, .25, c * 1.6 + rnd() * .4, .5, .07, .24, ...VENOM, .95, { drag: 2.4 }); this.drip(tx, ty, tz, 3, VENOM, 1.6); Sound.at('spit', u.x, u.z, .5); }
      else { if (Math.random() < .3) this.drip(m.x, m.y, m.z, 1, [.3, .4, .16], 1); this.drip(tx, ty, tz, 1, [.8, .74, .55], 1.8); Sound.at('needle', u.x, u.z, .34); } if (Math.random() < .3) R.dust(tx, tz, .2); return;
    }
    // tar: a wet cough and a burning lump
    for (let i = 0; i < 6; i++) F.add('puff', m.x + s * i * .06, m.y, m.z + c * i * .06, s * 2 + rnd(), .6 + rnd() * .5, c * 2 + rnd(), .6, .1, .32, .1, .09, .11, 1, { drag: 2.6 }); R.burn(m.x, m.y, m.z, .3); this.drip(m.x, m.y, m.z, 4, [.06, .045, .07], 2); Sound.at('lob', u.x, u.z, u.bld ? .9 : .7);
  },
  /* the Hollow Giant opens its chest */
  flame(u, a) {
    if (!R.sees(u.x, u.z)) return; const m = R.muzzle(u), F = R.fx, rnd = () => Math.random() - .5; if (!m) return;
    for (let i = 0; i < 9; i++) { const b = a + rnd() * .5, v = 7.5 + Math.random() * 3.5, k = i / 9 * .15; F.add(i % 3 ? 'flame' : 'ball', m.x, m.y - .1, m.z, Math.sin(b) * v, -1.6 + rnd() * .8, Math.cos(b) * v, .42 + Math.random() * .16, .14, .5 + Math.random() * .2, 1, .38, .06, 1, { heat: 1, drag: 1.5, delay: k, rot: rnd() * 2.4 }); }
    const q = 1.2 + Math.random() * 2.6, x = u.x + Math.sin(a) * q, z = u.z + Math.cos(a) * q; if (Math.random() < .5) R.smoke(x, .5, z, .3, .9, .8); if (Math.random() < .3) R.decals.stamp(0, x, 0, z, .42, .36, Math.random() * 6, .02, .02, .03, .4); F.add('glow', x, .1, z, 0, 0, 0, .22, 2.4, 1.8, 1, .45, .12, .28, { add: 1, flat: .76 }); Sound.at('flame', u.x, u.z, .55);
  },
  swing(u, t, rush) {
    const F = R.fx, a = Math.atan2(t.z - u.z, t.x - u.x), x = lerp(u.x, t.x, .62), z = lerp(u.z, t.z, .62), soft = t.unit && (t.def.armor === 'flesh' || isRot(t));
    if (u.def.role === 'tank') { const k = rush ? 1.5 : 1; F.add('star', x, .6, z, 0, 0, 0, .13, .5 * k, 1.1 * k, .98, .9, .7, 1); F.add('ring', x, .05, z, 0, 0, 0, .3, .3 * k, 1.1 * k, .9, .8, .6, .9, { flat: .76 }); for (let i = 0; i < 4 * k; i++) R.dust(x + (Math.random() - .5), z + (Math.random() - .5), .5); if (soft) this.drip(x, .6, z, 5, ICHOR, 3); else { R.sparks(x, .6, z, 8 * k | 0, 4.5, .1); R.scrap(x, .6, z, rush ? 4 : 1, 2.6); } const c = R.cam; R.shake = Math.min(1, R.shake + .3 * k * clamp(1 - hyp(c.x - x, c.z - z) / 24, 0, 1)); Sound.at('ram', u.x, u.z, .5 + .25 * k); return; }
    const bite = u.def.role === 'bike'; for (const o of bite ? [0] : [-.16, 0, .16]) F.add('slash', x + Math.sin(a) * o, .5, z - Math.cos(a) * o, Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2, .16, bite ? .3 : .34, bite ? .5 : .56, .95, .9, .74, 1, { rot: a, flat: .8, delay: Math.abs(o) * .2 }); if (soft || t.unit && t.def.armor === 'plate') this.drip(lerp(u.x, t.x, .85), .5, lerp(u.z, t.z, .85), 3, ICHOR, 2); else R.sparks(lerp(u.x, t.x, .8), .55, lerp(u.z, t.z, .8), 4, 3, .08); Sound.at(bite ? 'bite' : 'claw', u.x, u.z, .42);
  },
  leap(u) { if (R.sees(u.x, u.z)) { this.dirt(u.x, u.z, 3, .35); Sound.at('hiss', u.x, u.z, .4); } },
  rush(u) { if (R.sees(u.x, u.z)) { for (let i = 0; i < 5; i++) R.dust(u.x, u.z, .6); R.steam(u.x + Math.sin(u.h), .6, u.z + Math.cos(u.h), .3, .5); Sound.at('snort', u.x, u.z, .7); } },
  tarFlies(s) { if (Math.random() < .6) R.fx.add('flame', s.x, s.y, s.z, 0, .2, 0, .22, .16, .1, 1, .4, .07, 1, { heat: 1 }); if (Math.random() < .5) R.smoke(s.x, s.y, s.z, .16, .7, .2); },
  splat(s) {
    const x = s.tx, z = s.tz, k = s.w.splash; if (!R.sees(x, z)) return; for (let i = 0; i < 9; i++) { const a = i / 9 * TAU, v = 1.6 + Math.random() * 1.4; R.fx.add('puff', x, .25, z, Math.sin(a) * v * k, .5 + Math.random() * .7, Math.cos(a) * v * k, .5 + Math.random() * .3, .14, .4 * k, .09, .075, .1, 1, { drag: 2.4 }); } this.drip(x, .3, z, 9, [.06, .045, .07], 3.6); for (let i = 0; i < 4; i++) R.burn(x + (Math.random() - .5) * k, .1, z + (Math.random() - .5) * k * .8, .32); R.decals.stamp(3, x, 0, z, k * .72, k * .6, Math.random() * 6, .03, .02, .035, .88); Sound.at('splat', x, z, .6);
  },
  unitDies(u) {
    const big = u.def.role === 'mech' ? 2 : u.def.veh ? 1 : 0; this.drip(u.x, .5, u.z, 7 + big * 8, ICHOR, 2.4 + big); for (let i = 0; i < 2 + big * 4; i++) this.rot(u.x + (Math.random() - .5) * u.r * 2, .3, u.z + (Math.random() - .5) * u.r, .35 + big * .22, 1.3); R.decals.stamp(3, u.x, 0, u.z, u.r * 1.2, u.r, Math.random() * 6, .1, .03, .04, .6);
    if (big) { for (let i = 0; i < 6 * big; i++) R.dust(u.x + (Math.random() - .5) * u.r * 2.4, u.z + (Math.random() - .5) * u.r * 2, .6); R.fx.add('ring', u.x, .03, u.z, 0, 0, 0, .4, u.r * .6, u.r * 2.4, .6, .54, .42, .9, { flat: .76 }); if (big > 1) { for (let i = 0; i < 8; i++) R.burn(u.x + (Math.random() - .5) * 1.4, .3 + Math.random() * .8, u.z + (Math.random() - .5), .4); R.shake = Math.min(1, R.shake + .3); } } Sound.at(big ? 'groan' : 'gasp', u.x, u.z, big ? .8 : .35);
    R.corpses.push({ type: u.type, team: u.team, x: u.x, z: u.z, h: u.h, t: 0, life: 7 + big * 2 });
  },
  /* the ground opens, and four of them climb out */
  digging(c, dt) {
    const s = c.def, k = clamp(c.t / s.time, 0, 1); if (!R.sees(c.x, c.z)) return; if (Math.random() < dt * (12 + k * 40)) { const a = Math.random() * TAU, d = Math.random() * 1.1; this.dirt(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d, 1, .4 + k * .3); }
    if (k > .45) s.crew.forEach((role, i) => { const a = c.h + PI / 4 + i * PI / 2, q = clamp((k - .45 - i * .05) / .4, 0, 1), S = SPR[kindOf(c.team, role)], X = c.x + Math.sin(a) * .6, Z = c.z + Math.cos(a) * .6; if (q > 0) R.sprites.add(S.base[dirOf(c.h, S.dirs)][role === 'swordsman' ? 10 : 8], Z, X, 0, Z, TEAM_RGB[c.team], 1, -.35 * (1 - q), 1, Math.sin(R.now * 24 + i) * .09 * (1 - q), 1, .12 + .88 * q); });
  },
  smog(c, dt) {
    const s = c.def, k = c.t - s.time, live = k > 0, fade = clamp((s.dur - k) / 1.2, 0, 1); for (let n = dt * (live ? 40 * fade : 14); n > 0; n--) { if (Math.random() > n) continue; const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * s.r * .95, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d, v = .75 + Math.random() * .5; if (!R.sees(x, z)) continue; R.fx.add('puff', x, .1 + Math.random() * .5, z, -Math.sin(a) * .5, .18 + Math.random() * .3, Math.cos(a) * .4, live ? 1.5 + Math.random() : .9, live ? .4 : .15, live ? 1.15 + Math.random() * .5 : .4, SMOG[0] * v, SMOG[1] * v, SMOG[2] * v, live ? .4 : .7, { drag: .5 }); }
    if (live && Math.random() < dt * 3) Sound.at('hiss', c.x, c.z, .35);
  },
};
/* the tangle of roots and dead leaves a Heart Tree stands on */
function rootPlate(g, S) {
  const rng = new RNG('rootplate'), ink = '#080b0a', P = (a, r) => [Math.cos(a) * r, Math.sin(a) * r]; const edge = (r0, c) => { const w = [3, 5, 7, 11, 17, 26].map((n, i) => [n, rng.range(0, TAU), 24 / (1 + i * .55)]); g.fillStyle = c; g.beginPath(); for (let i = 0; i <= 720; i++) { const a = i / 720 * TAU; g.lineTo(...P(a, r0 + w.reduce((s, [n, p, k]) => s + Math.sin(a * n + p) * k, 0))); } g.fill(); };
  edge(438, 'rgba(26,22,18,.34)'); edge(405, 'rgba(20,17,14,.42)'); edge(330, 'rgba(12,11,9,.45)'); // damp soil, darker towards the trunk
  for (let i = 0; i < 70; i++) { const [x, y] = P(rng.range(0, TAU), rng.range(400, 486)), r = rng.range(3, 11); g.fillStyle = 'rgba(20,17,14,.6)'; g.beginPath(); g.ellipse(x, y, r * 1.3, r, 0, 0, TAU); g.fill(); }
  const leaf = () => { const [x, y] = P(rng.range(0, TAU), 60 + Math.sqrt(rng.next()) * 400), L = rng.range(11, 24), a = rng.range(0, TAU), c = rng.pick(['#6b4a24', '#7a3a1f', '#5b5a28', '#3d4324', '#8a6a34']); g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(-L, 0); g.quadraticCurveTo(0, -L * .62, L, 0); g.quadraticCurveTo(0, L * .62, -L, 0); g.fillStyle = c; g.fill(); g.lineWidth = 4; g.strokeStyle = ink; g.stroke(); g.lineWidth = 2; g.beginPath(); g.moveTo(-L, 0); g.lineTo(L * .7, 0); g.stroke(); g.restore(); };
  for (let i = 0; i < 90; i++) leaf();
  const root = (a, r0, r1, w, d) => { const Q = [], n = 9; let b = a; for (let i = 0; i <= n; i++) { b += rng.range(-.13, .13); Q.push(P(b, lerp(r0, r1, i / n))); } if (d) for (let k = 0; k < 2; k++) { const i = rng.int(3, 6); root(b + rng.range(-.35, .35), lerp(r0, r1, i / n), r1 * rng.range(.85, 1.08), w * .5, d - 1); } g.fillStyle = ink; pen(g, Q, w + 13, 5); const c = rng.pick([[82, 62, 50], [98, 76, 60], [70, 54, 46]]); g.fillStyle = `rgb(${c})`; pen(g, Q, w, 1.5); g.fillStyle = `rgb(${c.map(v => v * 1.5 | 0)})`; pen(g, Q.map(([x, y]) => [x - w * .2, y - w * .24]), w * .3, .6); };
  for (let i = 0; i < 30; i++) root(i / 30 * TAU + rng.range(-.08, .08), rng.range(60, 190), rng.range(330, 470), rng.range(16, 40), i % 2); for (let i = 0; i < 46; i++) leaf();
}
