'use strict';
// Node test runner for champion/helpers.js — run: node "Guac Off 2026/champion/helpers.test.js"
const H = require('./helpers.js');

let passed = 0, failed = 0;
function eq(name, actual, expected, tol = 0) {
  const ok = (typeof actual === 'object')
    ? JSON.stringify(actual) === JSON.stringify(expected)
    : (tol ? Math.abs(actual - expected) <= tol : actual === expected);
  if (ok) { passed++; }
  else { failed++; console.log(`✗ ${name}\n    expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`); }
}
// deterministic rng for the scatter tests
function seeded(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

// --- clamp / lerp / normDeg ---
eq('clamp low', H.clamp(-5, 0, 10), 0);
eq('clamp high', H.clamp(15, 0, 10), 10);
eq('lerp mid', H.lerp(10, 20, 0.25), 12.5);
eq('normDeg 725', H.normDeg(725), 5, 1e-9);
eq('normDeg -190', H.normDeg(-190), 170, 1e-9);
eq('normDeg 180', H.normDeg(180), -180, 1e-9);

// --- arc: starts at `from`, lands exactly at `to`, peaks `lift` above the midpoint ---
const path = H.arc({ x: 0, y: 100, r: -30, s: 0.1 }, { x: 200, y: 100, r: 5, s: 1 }, { lift: 80, spin: 360, fade: 0.1 });
const p0 = path(0), p1 = path(1), pm = path(0.5);
eq('arc start x', p0.x, 0); eq('arc start y', p0.y, 100); eq('arc start scale', p0.s, 0.1, 1e-9);
eq('arc start spun back', p0.r, -390); eq('arc start invisible', p0.o, 0);
eq('arc land x', p1.x, 200); eq('arc land y', p1.y, 100, 1e-9); eq('arc land r', p1.r, 5, 1e-9); eq('arc land s', p1.s, 1, 1e-9);
eq('arc peak height', pm.y, 100 - 80, 1e-9);
eq('arc visible after fade', path(0.1).o, 1, 1e-9);

// --- overlapFrac ---
eq('overlap none', H.overlapFrac({ x: 0, y: 0 }, 10, 10, { x: 100, y: 100, w: 10, h: 10 }), 0);
eq('overlap full', H.overlapFrac({ x: 5, y: 5 }, 10, 10, { x: 0, y: 0, w: 50, h: 50 }), 1);
eq('overlap quarter', H.overlapFrac({ x: 10, y: 10 }, 10, 10, { x: 10, y: 10, w: 50, h: 50 }), 0.25, 1e-9);

// --- scatter: stays inside the area, avoids a heavy keep-out, spreads out ---
const area = { x: 0, y: 0, w: 400, h: 400 }, keep = { x: 100, y: 100, w: 200, h: 200, weight: 3 };
const pts = H.scatter(30, { area, size: { w: 40, h: 56 }, avoid: [keep] }, seeded(7));
eq('scatter count', pts.length, 30);
eq('scatter inside area', pts.every(p => p.x >= 0 && p.x <= 400 && p.y >= 0 && p.y <= 400), true);
eq('scatter avoids keep-out centers', pts.filter(p => p.x > 130 && p.x < 270 && p.y > 130 && p.y < 270).length, 0);
let minD = Infinity;
for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) minD = Math.min(minD, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
eq('scatter spreads (no stacked twins)', minD > 20, true);

// --- swingRate: pulled-rod kinematics ω = (o × v) / |o|² ---
// grab the right edge (o = +x) and pull down (+y, screen coords) -> clockwise = positive CSS rotate
eq('swing sign', H.swingRate(50, 0, 0, 100, 10, 1) > 0, true);
eq('swing magnitude', H.swingRate(50, 0, 0, 100, 10, 1), (50 * 100) / 2500 * 180 / Math.PI, 1e-9);
eq('swing zero when trailing', H.swingRate(50, 0, 100, 0, 10, 1), 0);
eq('swing capped near center', Math.abs(H.swingRate(0.1, 0, 0, 1e5, 0, 1)), H.K.SWING_CAP);
eq('swing floors |o| at minR', H.swingRate(1, 0, 0, 100, 20, 1), (1 * 100) / 400 * 180 / Math.PI, 1e-9);

// --- pointerVelocity ---
const S = [{ x: 0, y: 0, t: 1000 }, { x: 50, y: 10, t: 1050 }, { x: 100, y: 20, t: 1100 }];
eq('velocity from samples', H.pointerVelocity(S, 1100), { x: 1000, y: 200 });
eq('velocity ignores old samples', H.pointerVelocity([{ x: -999, y: 0, t: 0 }].concat(S), 1100), { x: 1000, y: 200 });
eq('velocity zero when pointer resting', H.pointerVelocity(S, 1300), { x: 0, y: 0 });
eq('velocity zero for one sample', H.pointerVelocity([S[0]], 1000), { x: 0, y: 0 });

// --- capSpeed ---
const cs = H.capSpeed(3000, 4000, 1000);
eq('capSpeed scales to max', Math.hypot(cs.x, cs.y), 1000, 1e-9);
eq('capSpeed keeps direction', cs.x / cs.y, 0.75, 1e-9);
eq('capSpeed leaves slow alone', H.capSpeed(3, 4, 1000), { x: 3, y: 4 });

// --- tableBounds ---
eq('bounds edge 0.3', H.tableBounds(100, 200, 1, 1000, 800, 0.3), { x0: 20, x1: 980, y0: 40, y1: 760 });
eq('bounds oversized centers', H.tableBounds(3000, 200, 1, 1000, 800, 0.3).x0, 500);

// --- slideStep: decays, bounces, comes to rest ---
const B = { x0: 0, x1: 1000, y0: 0, y1: 1000 };
const b = { x: 500, y: 500, r: 0, vx: 1000, vy: 0, vr: 0 };
H.slideStep(b, 0.1, B);
eq('slide moves', b.x > 500, true);
eq('slide decays', b.vx, 1000 * Math.exp(-H.K.FRICTION * 0.1), 1e-9);
const w = { x: 990, y: 500, r: 0, vx: 2000, vy: 0, vr: 0 };
H.slideStep(w, 0.05, B);
eq('slide clamps at wall', w.x, 1000);
eq('slide bounces back', w.vx < 0, true);
eq('slide restitution', Math.abs(w.vx), 2000 * Math.exp(-H.K.FRICTION * 0.05) * H.K.BOUNCE, 1e-9);
let rest = false, n = 0; const q = { x: 500, y: 500, r: 0, vx: 800, vy: 300, vr: 90 };
while (!rest && n++ < 1000) rest = H.slideStep(q, 1 / 60, B);
eq('slide comes to rest', rest && q.vx === 0 && q.vr === 0, true);

// --- isTap ---
eq('tap', H.isTap(3, 120), true);
eq('drag is not a tap', H.isTap(30, 120), false);
eq('long press is not a tap', H.isTap(2, 900), false);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
