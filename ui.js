/* Page chrome: header, mobile menu, hero video, live Sun image, scroll reveal. */
{
const $ = s => document.querySelector(s);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* header turns solid once you scroll past the top */
const nav = $('#nav');
const onScroll = () => nav.classList.toggle('solid', scrollY > 40);
addEventListener('scroll', onScroll, {passive: true}); onScroll();

/* mobile menu */
const burger = $('#burger');
const setMenu = open => { nav.classList.toggle('open', open); burger.setAttribute('aria-expanded', open); document.body.style.overflow = open ? 'hidden' : ''; };
burger?.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
$('#menu')?.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
addEventListener('resize', () => { if (innerWidth > 860) setMenu(false); });

/* hero video: smaller file on phones, skipped on data-saver or reduced motion */
const v = $('#heroVid');
if (v && !reduced && !(navigator.connection && navigator.connection.saveData)) {
  v.src = innerWidth <= 760 ? 'media/earth-orbit-sm.mp4' : 'media/earth-orbit.mp4';
  v.preload = 'auto';
  v.addEventListener('canplay', () => { v.style.opacity = 1; }, {once: true});
  const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause(); });
  io.observe(v);
}

/* the Sun right now, from NASA SDO (new image roughly every 15 minutes) */
const sun = $('#sunImg');
if (sun) sun.src = `https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_0171.jpg?t=${Math.floor(Date.now() / 9e5)}`;

/* reveal on scroll */
const els = document.querySelectorAll('.rv, .chapter');
if ('IntersectionObserver' in window && !reduced) {
  const io = new IntersectionObserver(es => {
    es.filter(e => e.isIntersecting).forEach((e, i) => { e.target.style.setProperty('--d', `${Math.min(i, 4) * 90}ms`); e.target.classList.add('in'); io.unobserve(e.target); });
  }, {rootMargin: '0px 0px -10% 0px', threshold: .12});
  els.forEach(el => io.observe(el));
} else els.forEach(el => el.classList.add('in'));
}
