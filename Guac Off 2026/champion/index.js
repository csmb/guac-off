'use strict';

// Defensive: this project does not use a service worker — clear any stale one
// left by a sibling project on a shared origin (see global dev-isolation rule).
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(function (rs) {
    rs.forEach(function (r) { r.unregister(); });
  });
}

// The show: the fountain shoots the champion's photo out of its top tube — it lands biggest and on
// top, the announcement fades in — then everyone else's photos spray out and scatter across the table.
(function () {
  const M = window.ChampHelpers, T = window.ChampTable;
  const $ = id => document.getElementById(id);
  const root = $('table'), doc = $('doc'), ticker = $('ticker'), heroSpot = $('hero-spot'), frame = $('frame'), replay = $('replay');

  // never leave the announcement hidden if anything below fails
  const reveal = () => { doc.classList.add('show'); ticker.classList.add('show'); };
  const safety = setTimeout(reveal, 7000);

  // sponsor ticker: a second (hidden) copy of the list makes the -50% loop seamless
  const run = $('ticker-run');
  Array.from(run.children).forEach(li => { const c = li.cloneNode(true); c.setAttribute('aria-hidden', 'true'); c.querySelectorAll('a').forEach(a => a.tabIndex = -1); run.appendChild(c); });

  const F = T.fountain($('water'));
  const table = T.table(root);
  const fx = T.fx(root);
  const SPOUTS = ['DH', 'DH', 'L', 'R', 'D', 'BL'];   // the top tube mouth fires most
  const CONFETTI = ['#ff5500', '#ebd2b4', '#8bc34a', '#ffd23f'];
  let show = 0, hero = null;

  // keep the untouched champion parked on its spot when the layout changes (rotation, resize)
  window.addEventListener('resize', () => {
    if (!hero || hero.touched || hero.fly || table.inspecting === hero) return;
    const r = T.rect(heroSpot, root);
    hero.el.style.setProperty('--print-w', r.w + 'px');
    hero.w = hero.el.offsetWidth; hero.h = hero.el.offsetHeight;
    hero.x = r.x + r.w / 2; hero.y = r.y + r.h / 2; table.render(hero);
  });

  async function play() {
    const my = ++show;
    table.clear(); doc.classList.remove('show'); ticker.classList.remove('show'); replay.classList.remove('show');
    const { W, H } = table.size();

    // the champion print, sized to its CSS spot, waiting (invisible) in the top tube
    const hr = T.rect(heroSpot, root), mouth = F.spout('DH', root);
    const heroEl = T.print(T.HERO, { caption: '<b>CHAMPION</b><i>Chaat-GPT</i>', alt: 'Chaat-GPT, the Guac Off 2026 Guacamole Champions, at their booth' });
    heroEl.style.setProperty('--print-w', hr.w + 'px');
    hero = table.add(heroEl, { x: mouth.x, y: mouth.y, s: 0.06, o: 0, z: 5000 });

    // everyone else, added hidden so their images load while the champion flies
    const bodies = T.shuffle(T.photos()).map(p => table.add(T.print(p), { x: mouth.x, y: mouth.y, s: 0.1, o: 0 }));
    const pw = bodies[0].w, ph = bodies[0].h;
    const fr = T.rect(frame, root), dr = T.rect(doc, root);
    const targets = M.scatter(bodies.length, {
      area: { x: pw * 0.3, y: ph * 0.3, w: W - pw * 0.6, h: H - ph * 0.3 - 20 },
      size: { w: pw, h: ph },
      avoid: [
        { x: hr.x - 12, y: hr.y - 12, w: hr.w + 24, h: hr.h + 24, weight: 1.3 },                                   // the champion
        { x: dr.x - 16, y: dr.y - 28, w: dr.w + 32, h: Math.min(dr.h, doc.scrollHeight || dr.h) + 44, weight: 3 },  // the announcement
        { x: fr.x + fr.w * 0.18, y: fr.y + fr.h * 0.1, w: fr.w * 0.64, h: fr.h * 0.8, weight: 0.6 },                // keep the fountain mostly visible
      ],
    });

    await T.ready(heroEl.querySelector('img'), 2500);
    await new Promise(r => setTimeout(r, 650));
    if (my !== show) return;

    // 1) the champion shoots out of the top tube and lands, biggest and on top
    const m = F.spout('DH', root);
    table.fly(hero, {
      dur: 1750, ease: M.ease.linear, hide: false, pop: true,
      path: M.arc({ x: m.x, y: m.y, r: -28, s: 0.06 }, { x: hr.x + hr.w / 2, y: hr.y + hr.h / 2, r: -3, s: 1 },
        { lift: Math.min(H * 0.32, 300), spin: 360, fade: 0.08 }),
      onStart: () => fx.burst(m.x, m.y, { n: 70, kind: 'drop', speed: 620, spread: 1.3, life: 1.2 }),
      onLand: b => {
        fx.burst(b.x, b.y - b.h * 0.35, { n: 90, kind: 'confetti', speed: 560, spread: Math.PI * 1.3, gravity: 700, life: 2, size: 4, colors: CONFETTI });
        clearTimeout(safety); reveal();
        setTimeout(() => { if (my === show) pourRest(); }, 800);
      },
    });

    // 2) then the rest spray out of the spouts and scatter across the table
    function pourRest() {
      bodies.forEach((b, i) => {
        const p0 = F.spout(SPOUTS[i % SPOUTS.length], root), t = targets[i];
        table.fly(b, {
          delay: i * 48, dur: 950 + Math.random() * 400, ease: M.ease.linear, carryX: 0.25, carryY: 0.05,
          path: M.arc({ x: p0.x, y: p0.y, r: Math.random() * 80 - 40, s: 0.1 }, { x: t.x, y: t.y, r: Math.random() * 48 - 24, s: 1 },
            { lift: (0.14 + Math.random() * 0.22) * H, spin: Math.random() * 960 - 480, fade: 0.12 }),
          onStart: i % 3 === 0 ? () => fx.burst(p0.x, p0.y, { n: 6, kind: 'drop', speed: 380, spread: 1, life: 0.8 }) : null,
        });
      });
      setTimeout(() => { if (my === show) replay.classList.add('show'); }, bodies.length * 48 + 1400);
    }
  }

  replay.addEventListener('click', play);
  if (/\bdebug\b/.test(location.hash)) window.__champ = { table, F, hero: () => hero };   // headless checks
  play().catch(e => { reveal(); throw e; });
})();
