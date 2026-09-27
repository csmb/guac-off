// Pure math for the champion homepage: flight paths, table scatter, drag/fling physics.
// Loads in Node (module.exports) and the browser (window.ChampHelpers).
(function (factory) {
  'use strict';
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ChampHelpers = api;
})(function () {
  'use strict';

  // Table feel dials — single source of truth.
  const K = {
    FRICTION: 2.8,     // 1/s slide decay — a 1500px/s fling travels ~535px
    SPIN: 3.2,         // 1/s angular decay
    BOUNCE: 0.45,      // wall restitution
    EDGE: 0.3,         // fraction of a print allowed to hang off the table edge
    MAX_SPEED: 3800,   // px/s fling cap
    SWING: 0.75,       // drag-rotation strength (1 = pure pulled-rod kinematics)
    SWING_CAP: 900,    // deg/s
    REST_SPEED: 6,     // px/s — below this (and REST_SPIN) a sliding print comes to rest
    REST_SPIN: 4,      // deg/s
    VEL_WINDOW: 90,    // ms of pointer history used for the release velocity
    VEL_STALE: 70,     // ms without a pointer move => the pointer is resting (no fling)
    TAP_PX: 8, TAP_MS: 350,
  };
  const DEG = 180 / Math.PI;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = {
    linear: t => t,
    outCubic: t => 1 - Math.pow(1 - t, 3),
  };
  // any angle -> (-180, 180]
  const normDeg = r => ((((r + 180) % 360) + 360) % 360) - 180;

  // Tossed/ballistic flight path, e in [0,1] -> pose. from/to: {x,y,r,s}.
  // o.lift = parabola height (px, upward); o.spin = extra degrees spun off on the way down
  // (lands exactly at to.r); o.fade = fraction of the flight spent fading in; o.grow = scale easing.
  function arc(from, to, o) {
    o = o || {};
    const lift = o.lift || 0, spin = o.spin || 0, fade = o.fade == null ? 0.1 : o.fade;
    const grow = o.grow || ease.outCubic;
    const s0 = from.s == null ? 1 : from.s, s1 = to.s == null ? 1 : to.s;
    return e => ({
      x: lerp(from.x, to.x, e),
      y: lerp(from.y, to.y, e) - lift * 4 * e * (1 - e),
      r: lerp((from.r || 0) - spin, to.r || 0, e),
      s: lerp(s0, s1, grow(e)),
      o: fade > 0 ? Math.min(1, e / fade) : 1,
    });
  }

  // Fraction of a w×h box centered at c that overlaps rect r ({x,y,w,h}).
  function overlapFrac(c, w, h, r) {
    const ix = Math.max(0, Math.min(c.x + w / 2, r.x + r.w) - Math.max(c.x - w / 2, r.x));
    const iy = Math.max(0, Math.min(c.y + h / 2, r.y + r.h) - Math.max(c.y - h / 2, r.y));
    return (ix * iy) / (w * h);
  }

  // Blue-noise ("best candidate") scatter: n centers inside o.area, spread apart, steering clear
  // of o.avoid rects ({x,y,w,h,weight}) in proportion to how much of a print would cover them.
  function scatter(n, o, rng) {
    rng = rng || Math.random;
    const A = o.area, sw = o.size.w, sh = o.size.h, tries = o.tries || 28, avoid = o.avoid || [];
    const pts = [];
    for (let i = 0; i < n; i++) {
      let best = null, bestScore = -Infinity;
      for (let k = 0; k < tries; k++) {
        const c = { x: A.x + rng() * A.w, y: A.y + rng() * A.h };
        let d = 400;
        for (let j = 0; j < pts.length; j++) { const dd = Math.hypot(pts[j].x - c.x, pts[j].y - c.y); if (dd < d) d = dd; }
        let pen = 0;
        for (let j = 0; j < avoid.length; j++) pen += (avoid[j].weight == null ? 1 : avoid[j].weight) * overlapFrac(c, sw, sh, avoid[j]);
        const score = d - pen * 600;
        if (score > bestScore) { bestScore = score; best = c; }
      }
      pts.push(best);
    }
    return pts;
  }

  // Drag swing (deg/s): a print held off-center swings until its center trails the grab point.
  // (ox, oy) = center -> grab point; (vx, vy) = pointer velocity. ω = (o × v) / |o|², with |o|
  // floored at minR so a near-center grab doesn't spin wildly.
  function swingRate(ox, oy, vx, vy, minR, gain) {
    const den = Math.max(ox * ox + oy * oy, minR * minR);
    return clamp((ox * vy - oy * vx) / den * DEG * (gain == null ? K.SWING : gain), -K.SWING_CAP, K.SWING_CAP);
  }

  // Release velocity (px/s) from recent pointer samples [{x,y,t}] (t in ms).
  function pointerVelocity(S, now) {
    if (!S || S.length < 2) return { x: 0, y: 0 };
    let i = 0;
    while (i < S.length - 1 && now - S[i].t > K.VEL_WINDOW) i++;
    const a = S[i], z = S[S.length - 1];
    if (a === z || now - z.t > K.VEL_STALE) return { x: 0, y: 0 };   // pointer resting => no fling
    const dt = Math.max(0.008, (z.t - a.t) / 1000);
    return { x: (z.x - a.x) / dt, y: (z.y - a.y) / dt };
  }

  // Scale (vx, vy) down to at most max.
  function capSpeed(vx, vy, max) {
    const sp = Math.hypot(vx, vy), k = sp > max ? max / sp : 1;
    return { x: vx * k, y: vy * k };
  }

  // Where a print's center may go on a W×H table (edge = fraction allowed to hang off).
  function tableBounds(w, h, s, W, H, edge) {
    const m = 1 - 2 * (edge == null ? K.EDGE : edge), hw = w * s / 2, hh = h * s / 2;
    let x0 = hw * m, x1 = W - hw * m, y0 = hh * m, y1 = H - hh * m;
    if (x0 > x1) x0 = x1 = W / 2;
    if (y0 > y1) y0 = y1 = H / 2;
    return { x0, x1, y0, y1 };
  }

  // One slide step for a flung print b = {x,y,r,vx,vy,vr} (mutated): friction, spin decay, wall
  // bounce (a glancing hit adds a little spin). Returns true once it has come to rest.
  function slideStep(b, dt, B, k) {
    k = k || K;
    const f = Math.exp(-k.FRICTION * dt);
    b.vx *= f; b.vy *= f; b.vr *= Math.exp(-k.SPIN * dt);
    b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.vr * dt;
    if (b.x < B.x0) { b.x = B.x0; b.vx = Math.abs(b.vx) * k.BOUNCE; b.vr -= b.vy * 0.04; }
    if (b.x > B.x1) { b.x = B.x1; b.vx = -Math.abs(b.vx) * k.BOUNCE; b.vr += b.vy * 0.04; }
    if (b.y < B.y0) { b.y = B.y0; b.vy = Math.abs(b.vy) * k.BOUNCE; b.vr += b.vx * 0.04; }
    if (b.y > B.y1) { b.y = B.y1; b.vy = -Math.abs(b.vy) * k.BOUNCE; b.vr -= b.vx * 0.04; }
    if (Math.hypot(b.vx, b.vy) < k.REST_SPEED && Math.abs(b.vr) < k.REST_SPIN) { b.vx = b.vy = b.vr = 0; return true; }
    return false;
  }

  // Tap = barely moved, released quickly.
  const isTap = (movedPx, ms) => movedPx < K.TAP_PX && ms < K.TAP_MS;

  return { K, clamp, lerp, ease, normDeg, arc, overlapFrac, scatter, swingRate, pointerVelocity, capSpeed,
           tableBounds, slideStep, isTap };
});
