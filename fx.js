/* Starfield + bento scroll reveal. Loaded on every page. */
{
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* starfield */
const cv = document.getElementById('stars');
if (cv) {
  const g = cv.getContext('2d');
  let W, H, stars = [];
  const size = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(W * H / 5200);
    stars = Array.from({length: n}, () => ({x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.1 + .25, a: Math.random() * .7 + .2, s: Math.random() * 2 + .5, p: Math.random() * 6.28}));
  };
  const draw = t => {
    g.clearRect(0, 0, W, H);
    for (const s of stars) {
      const tw = reduced ? s.a : s.a * (.65 + .35 * Math.sin(t / 1000 * s.s + s.p));
      g.globalAlpha = tw; g.fillStyle = '#dfe8ff';
      g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.283); g.fill();
    }
    if (!reduced && !document.hidden) requestAnimationFrame(draw);
  };
  size(); addEventListener('resize', () => { size(); if (reduced) draw(0); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !reduced) requestAnimationFrame(draw); });
  requestAnimationFrame(draw);
}

/* reveal: tiles fade/scale in with a stagger as they enter the screen */
const SEL = '.bento>*, .qbento>*, .card, .kpi, .sec-head, .dash-h, .cat, .ds, .res, .topic, .gallery a, .tbl, .keybox';
const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => {
  const vis = es.filter(e => e.isIntersecting);
  vis.forEach((e, i) => { e.target.style.setProperty('--d', `${Math.min(i, 8) * 70}ms`); e.target.classList.add('in'); io.unobserve(e.target); });
}, {rootMargin: '0px 0px -8% 0px', threshold: .08}) : null;
const tag = root => root.querySelectorAll(SEL).forEach(el => {
  if (el.classList.contains('reveal')) return;
  el.classList.add('reveal');
  if (io && !reduced) io.observe(el); else el.classList.add('in');
});
tag(document);
/* content drawn later by the data scripts gets the same treatment */
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) { if (n.matches?.(SEL)) tag(n.parentElement || document); else tag(n); } })))
  .observe(document.body, {childList: true, subtree: true});
}
