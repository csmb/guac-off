'use strict';
// DOM layer for the champion homepage (window.ChampTable): Instax prints on a "table" you can
// drag (they swing to trail the pointer), fling (friction + wall bounce) and tap to look closer;
// scripted fly-ins; the real ../waterfall fountain engine; droplet/confetti bursts.
// Pure math lives in helpers.js (window.ChampHelpers).
window.ChampTable = (function () {
  const M = window.ChampHelpers, K = M.K, lerp = M.lerp;
  const mm = q => !!(window.matchMedia && matchMedia(q).matches);
  const REDUCE = mm('(prefers-reduced-motion: reduce)');
  const COARSE = mm('(pointer: coarse)');
  const DEG = 180 / Math.PI;
  // assets/ sits next to this script — works whether the page is / (root mirror) or /champion/
  const BASE = new URL('assets/', document.currentScript.src).href;

  // ---------- photos ----------
  const HERO = { name: 'winners', small: BASE + 'hero.jpg', large: BASE + 'hero.jpg', land: false, hero: true };
  function photos() {
    return (window.CHAMP_PHOTOS || []).map(p => ({
      name: p[0], small: BASE + 'small/' + p[0] + '.jpg', large: BASE + 'large/' + p[0] + '.jpg', land: p[1] === 'l',
    }));
  }
  function shuffle(a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function print(p, o) {
    o = o || {};
    const el = document.createElement('div');
    el.className = 'print' + (p.land ? ' land' : '') + (p.hero ? ' hero' : '');
    const img = document.createElement('img');
    img.alt = o.alt || ''; img.draggable = false; img.decoding = 'async'; img.src = p.small;
    el.appendChild(img);
    if (o.caption) { const c = document.createElement('div'); c.className = 'cap'; c.innerHTML = o.caption; el.appendChild(c); }
    el._photo = p;
    return el;
  }
  // resolve once an <img> has pixels (or after `ms`, so a slow image never blocks the show)
  function ready(img, ms) {
    return new Promise(res => {
      const done = () => res(img);
      if (img.complete && img.naturalWidth) return done();
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
      setTimeout(done, ms || 2500);
    });
  }
  // element rect in `root`'s coordinate space
  function rect(el, root) {
    const r = el.getBoundingClientRect(), o = root.getBoundingClientRect();
    return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
  }

  // ---------- the table ----------
  function table(root) {
    const bodies = [];
    let W = root.clientWidth, H = root.clientHeight;
    let zLand = 100, zTop = 6000, raf = 0, last = 0, inspecting = null;

    const backdrop = document.createElement('div');
    backdrop.className = 'table-backdrop';
    root.appendChild(backdrop);
    backdrop.addEventListener('click', () => uninspect());
    window.addEventListener('keydown', e => { if (e.key === 'Escape') uninspect(); });

    function pt(e) { const r = root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    function render(b) {
      const s = b.s * (1 + 0.045 * b.lift) * (1 - 0.05 * Math.sin(b.pop * Math.PI));
      b.el.style.transform = 'translate3d(' + (b.x - b.w / 2).toFixed(1) + 'px,' + (b.y - b.h / 2).toFixed(1) + 'px,0) rotate(' + b.r.toFixed(2) + 'deg) scale(' + s.toFixed(4) + ')';
      if (b.o !== b._o) { b.el.style.opacity = b.o; b._o = b.o; }
    }
    function wake() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } }
    const bounds = b => M.tableBounds(b.w, b.h, b.s, W, H);

    // add(el, {x, y, r, s, o, z}) -> body
    function add(el, o) {
      o = o || {};
      if (el.parentNode !== root) root.appendChild(el);
      el.style.touchAction = 'none'; el.style.transformOrigin = '50% 50%';
      const b = {
        el, x: o.x != null ? o.x : W / 2, y: o.y != null ? o.y : H / 2, r: o.r || 0, s: o.s != null ? o.s : 1, o: o.o != null ? o.o : 1,
        vx: 0, vy: 0, vr: 0, w: el.offsetWidth, h: el.offsetHeight, state: 'rest', lift: 0, pop: 0, fly: null, touched: false, samples: [],
      };
      el.style.zIndex = o.z != null ? o.z : ++zLand;
      el.addEventListener('pointerdown', e => onDown(b, e));
      el.addEventListener('pointermove', e => onMove(b, e));
      el.addEventListener('pointerup', e => onUp(b, e));
      el.addEventListener('pointercancel', e => onUp(b, e, true));
      el.addEventListener('lostpointercapture', e => { if (b.state === 'drag') onUp(b, e, true); });
      bodies.push(b); render(b);
      return b;
    }
    function clear() {
      uninspect(true);
      bodies.splice(0).forEach(b => b.el.remove());
      zLand = 100; zTop = 6000;
    }

    // ----- pointer: drag with a swing, fling on release, tap to look closer -----
    function onDown(b, e) {
      if (inspecting) { if (inspecting === b) b.tapClose = true; return; }
      if (e.button != null && e.button > 0) return;
      e.preventDefault();
      try { b.el.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events */ }
      const p = pt(e), now = performance.now();
      if (b.fly) { const end = b.fly.path(1); if (end.s != null && end.s !== b.s) b.sGoal = end.s; } // caught mid-air: grow to full size in hand
      b.fly = null; b.state = 'drag'; b.touched = true; b.vx = b.vy = 0; b.o = 1;
      const c = Math.cos(-b.r / DEG), s = Math.sin(-b.r / DEG), dx = p.x - b.x, dy = p.y - b.y;
      b.gx = (dx * c - dy * s) / b.s; b.gy = (dx * s + dy * c) / b.s;   // grab point in body space
      b.px = p.x; b.py = p.y; b.down = { x: p.x, y: p.y, t: now }; b.moved = 0;
      b.samples = [{ x: p.x, y: p.y, t: now }];
      b.el.style.zIndex = ++zTop; b.el.classList.add('held');
      wake();
    }
    function onMove(b, e) {
      if (b.state !== 'drag') return;
      const p = pt(e), now = performance.now();
      b.px = p.x; b.py = p.y;
      b.moved = Math.max(b.moved, Math.hypot(p.x - b.down.x, p.y - b.down.y));
      b.samples.push({ x: p.x, y: p.y, t: now });
      while (b.samples.length > 2 && now - b.samples[0].t > 110) b.samples.shift();
      wake();
    }
    function onUp(b, e, cancelled) {
      if (b.tapClose) { b.tapClose = false; uninspect(); return; }
      if (b.state !== 'drag') return;
      try { if (b.el.hasPointerCapture(e.pointerId)) b.el.releasePointerCapture(e.pointerId); } catch (_) { /* noop */ }
      b.el.classList.remove('held');
      if (!cancelled && M.isTap(b.moved, performance.now() - b.down.t)) {
        b.state = 'rest'; b.vr = 0;
        inspect(b);
      } else {
        const v = M.pointerVelocity(b.samples, performance.now()), c = M.capSpeed(v.x, v.y, K.MAX_SPEED);
        b.vx = c.x; b.vy = c.y; b.state = 'slide';
      }
      wake();
    }

    // ----- simulation -----
    function stepDrag(b, dt) {
      const v = M.pointerVelocity(b.samples, performance.now());
      let c = Math.cos(b.r / DEG), s = Math.sin(b.r / DEG);
      b.vr = M.swingRate((b.gx * c - b.gy * s) * b.s, (b.gx * s + b.gy * c) * b.s, v.x, v.y, 0.3 * Math.min(b.w, b.h) * b.s);
      b.r += b.vr * dt;
      c = Math.cos(b.r / DEG); s = Math.sin(b.r / DEG);   // keep the grab point pinned under the pointer
      b.x = M.clamp(b.px - (b.gx * c - b.gy * s) * b.s, 0, W);
      b.y = M.clamp(b.py - (b.gx * s + b.gy * c) * b.s, 0, H);
    }
    function stepFly(b, now, dt) {
      const f = b.fly;
      if (now < f.t0) { if (f.hide && b.o !== 0) { b.o = 0; return true; } return false; }
      if (!f.started) { f.started = true; if (f.onStart) f.onStart(b); }
      const t = f.dur > 0 ? Math.min(1, (now - f.t0) / f.dur) : 1;
      const p = f.path(f.ease(t)), px = b.x, py = b.y;
      b.x = p.x; b.y = p.y; if (p.r != null) b.r = p.r; if (p.s != null) b.s = p.s; if (p.o != null) b.o = p.o;
      if (f.frames++ > 0 && dt > 0) { f.vx = (b.x - px) / dt; f.vy = (b.y - py) / dt; }
      if (t >= 1) {
        b.fly = null; b.o = 1;
        b.vx = (f.vx || 0) * (f.carryX || 0); b.vy = (f.vy || 0) * (f.carryY || 0); b.vr = 0;
        b.state = b.vx || b.vy ? 'slide' : 'rest';
        if (f.pop) b.pop = 1;
        if (f.onLand) f.onLand(b);
      }
      return true;
    }
    function step(now) {
      raf = 0;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
      let busy = false;
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        let dirty = false;
        if (b.fly) { busy = true; dirty = stepFly(b, now, dt); }
        else if (b.state === 'drag') { busy = dirty = true; stepDrag(b, dt); }
        else if (b.state === 'slide') { busy = dirty = true; if (M.slideStep(b, dt, bounds(b))) b.state = 'rest'; }
        const lt = b.state === 'drag' ? 1 : 0;
        if (b.lift !== lt) { b.lift += (lt - b.lift) * Math.min(1, dt * 14); if (Math.abs(lt - b.lift) < 0.01) b.lift = lt; busy = dirty = true; }
        if (b.pop > 0) { b.pop = Math.max(0, b.pop - dt * 4.5); busy = dirty = true; }
        if (b.sGoal != null && !b.fly) { b.s += (b.sGoal - b.s) * Math.min(1, dt * 10); if (Math.abs(b.sGoal - b.s) < 0.005) { b.s = b.sGoal; b.sGoal = null; } busy = dirty = true; }
        if (dirty) render(b);
      }
      if (busy) raf = requestAnimationFrame(step);
    }

    // fly(b, { path(e) -> {x,y,r,s,o}, dur ms, delay ms, ease, hide (invisible until it starts),
    //          carryX/carryY (fraction of landing velocity kept as a slide), pop, onStart(b), onLand(b) })
    function fly(b, f) {
      f = Object.assign({ dur: 1000, delay: 0, ease: M.ease.outCubic, hide: true, pop: false }, f);
      if (REDUCE) { f.dur = 1; f.delay = Math.min(f.delay, 60); }
      f.t0 = performance.now() + f.delay; f.frames = 0;
      b.fly = f; b.state = 'fly';
      if (f.hide && f.delay > 0) { b.o = 0; render(b); }
      wake();
    }
    const tween = (from, to) => e => ({ x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e), r: lerp(from.r, to.r, e), s: lerp(from.s, to.s, e) });

    // ----- tap to look closer -----
    // The print is re-laid-out at the big size (not magnified with a transform scale, which some
    // browsers — iOS Safari — rasterize from the small version, so it looks blurry).
    function inspectScale(b) { return Math.min((W * 0.9) / b.w, (H * 0.86) / b.h); }
    function relayout(b, k) {   // multiply the print's layout width by k (land prints are 1.25× --print-w)
      const printW = b.w / (b.el.classList.contains('land') ? 1.25 : 1);
      b.el.style.setProperty('--print-w', (printW * k).toFixed(1) + 'px');
      b.w = b.el.offsetWidth; b.h = b.el.offsetHeight;
    }
    function inspect(b) {
      if (inspecting) return;
      inspecting = b;
      b.r = M.normDeg(b.r);
      b.prev = { x: b.x, y: b.y, r: b.r, s: b.s, w: b.w, z: b.el.style.zIndex, pw: b.el.style.getPropertyValue('--print-w') };
      b.vx = b.vy = b.vr = 0;
      backdrop.classList.add('on');
      b.el.style.zIndex = 99001; b.el.classList.add('inspecting');
      const img = b.el.querySelector('img'), p = b.el._photo;
      if (img && p && img.getAttribute('src') !== p.large) {
        const hi = new Image();
        hi.onload = () => { if (inspecting === b) img.src = p.large; };
        hi.src = p.large;
      }
      relayout(b, inspectScale(b));
      const s0 = b.prev.s * b.prev.w / b.w;   // same on-screen size as before, now at the big layout
      b.s = s0; render(b);
      fly(b, { dur: 460, hide: false, path: tween({ x: b.prev.x, y: b.prev.y, r: b.prev.r, s: s0 }, { x: W / 2, y: H / 2, r: 0, s: 1 }),
        onLand: () => { b.state = 'inspect'; } });
      b.state = 'inspect';
    }
    function uninspect(instant) {
      const b = inspecting;
      if (!b) return;
      inspecting = null;
      backdrop.classList.remove('on');
      const to = b.prev;
      const finish = () => {
        if (to.pw) b.el.style.setProperty('--print-w', to.pw); else b.el.style.removeProperty('--print-w');
        b.w = b.el.offsetWidth; b.h = b.el.offsetHeight;
        Object.assign(b, { x: to.x, y: to.y, r: to.r, s: to.s });
        b.el.style.zIndex = to.z; b.el.classList.remove('inspecting'); b.state = 'rest';
        render(b);
      };
      if (instant) { b.fly = null; finish(); return; }
      fly(b, { dur: 380, hide: false, path: tween({ x: b.x, y: b.y, r: b.r, s: b.s }, { x: to.x, y: to.y, r: to.r, s: to.s * to.w / b.w }), onLand: finish });
    }

    // ----- resize: keep the layout proportional; re-center an open look-closer -----
    if ('ResizeObserver' in window) {
      new ResizeObserver(() => {
        const nW = root.clientWidth, nH = root.clientHeight;
        if (!nW || !nH || (nW === W && nH === H)) return;
        const oW = W, oH = H; W = nW; H = nH;
        bodies.forEach(b => {
          b.w = b.el.offsetWidth; b.h = b.el.offsetHeight;
          if (b === inspecting) {
            b.fly = null; relayout(b, inspectScale(b)); b.x = W / 2; b.y = H / 2; b.s = 1;
            b.prev.x *= W / oW; b.prev.y *= H / oH;   // where it goes back to, in the new layout
          }
          else if (!b.fly) {
            const B = bounds(b);
            b.x = M.clamp(b.x * W / oW, B.x0, B.x1); b.y = M.clamp(b.y * H / oH, B.y0, B.y1);
          }
          render(b);
        });
      }).observe(root);
    }

    return { add, clear, fly, render, bodies, size: () => ({ W, H }), get inspecting() { return inspecting; } };
  }

  // ---------- the real fountain (../waterfall engine) ----------
  function fountain(canvas) {
    const d = window.WaterfallConfigDefaults || {};
    const config = Object.assign({}, d);
    config.tint = (d.tint || [232, 244, 255]).slice();
    if (COARSE) { // same lighter mobile load as the waterfall page
      config.flow *= 0.5; config.splash *= 0.45; config.mist = false;
      config.dprCap = 1; config.widthCap = 900; config.maxStream = 2200; config.maxSplash = 900;
    } else config.dprCap = 1.5;
    const spouts = (window.WaterfallSpouts || []).map(s => Object.assign({}, s));
    const wf = window.createWaterfall({ canvas, config, spouts });
    document.addEventListener('visibilitychange', () => { if (document.hidden) wf.pause(); else wf.resume(); });
    window.addEventListener('pagehide', e => { if (!e.persisted) wf.destroy(); });
    // a spout mouth (image space 2034x1136) in root coords
    function spout(id, root) {
      const s = spouts.find(q => q.id === id) || spouts[0];
      const r = canvas.getBoundingClientRect(), o = root.getBoundingClientRect();
      return { x: r.left - o.left + (s.x / 2034) * r.width, y: r.top - o.top + (s.y / 1136) * r.height };
    }
    return { wf, spout };
  }

  // ---------- FX overlay: droplets + confetti ----------
  function fx(root) {
    const cv = document.createElement('canvas');
    cv.className = 'fx-layer';
    root.appendChild(cv);
    const ctx = cv.getContext('2d');
    let W = 0, H = 0, raf = 0, last = 0;
    const parts = [];
    function size() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = root.clientWidth; H = root.clientHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      cv.style.width = W + 'px'; cv.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    size(); window.addEventListener('resize', size);
    // burst(x, y, { n, kind: 'drop'|'confetti', speed, spread, dir, gravity, life, colors, size })
    function burst(x, y, b) {
      if (REDUCE) return;
      b = Object.assign({ n: 40, kind: 'drop', speed: 420, spread: Math.PI * 2, dir: -Math.PI / 2, gravity: 900, life: 1.1, colors: null, size: 3 }, b);
      for (let i = 0; i < b.n; i++) {
        const a = b.dir + (Math.random() - 0.5) * b.spread, sp = b.speed * (0.35 + Math.random() * 0.8);
        parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: b.gravity, life: b.life * (0.6 + Math.random() * 0.6), t: 0, kind: b.kind,
          color: b.colors ? b.colors[i % b.colors.length] : '#fff', size: b.size * (0.6 + Math.random() * 0.8), rot: Math.random() * 6.28, vrot: (Math.random() - 0.5) * 14 });
      }
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    }
    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.clearRect(0, 0, W, H);
      const k = Math.exp(-0.8 * dt);
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i]; p.t += dt;
        if (p.t >= p.life) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
        p.vx *= k; p.vy = p.vy * k + p.g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vrot * dt;
        const a = 1 - p.t / p.life;
        if (p.kind === 'drop') {
          ctx.strokeStyle = 'rgba(225,245,255,' + (a * 0.9).toFixed(3) + ')'; ctx.lineWidth = p.size * 0.7; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025); ctx.lineTo(p.x, p.y); ctx.stroke();
        } else {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(Math.cos(p.rot * 1.7), 1);
          ctx.globalAlpha = Math.min(1, a * 1.6); ctx.fillStyle = p.color;
          ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2); ctx.restore();
        }
      }
      raf = parts.length ? requestAnimationFrame(frame) : 0;
      if (!raf) ctx.clearRect(0, 0, W, H);
    }
    return { burst };
  }

  return { REDUCE, HERO, photos, shuffle, print, ready, rect, table, fountain, fx };
})();
