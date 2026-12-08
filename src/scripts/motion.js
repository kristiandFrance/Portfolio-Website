/**
 * Non-canvas motion. One system, one easing (CSS owns the curve):
 * blur focus-pull reveals, split lines, the chapter rail, and the step
 * choreography that drives the pinned scenes.
 */

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const de = document.documentElement;
/* the phone cut: pinned scenes, copy on the bottom edge, object in the band */
const phone = window.matchMedia('(max-width: 63.99rem) and (orientation: portrait)');

/* ── split the statement into masked lines ─────────────────── */
async function splitLines(el) {
  const text = el.textContent.trim();
  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      /* measure with fallback metrics */
    }
  }
  const words = text.split(/\s+/);
  el.textContent = '';
  const frag = document.createDocumentFragment();
  const spans = words.map((w) => {
    const s = document.createElement('span');
    s.textContent = w + ' ';
    frag.appendChild(s);
    return s;
  });
  el.appendChild(frag);

  const lines = [];
  let lastTop = null;
  for (const s of spans) {
    const top = s.offsetTop;
    if (top !== lastTop) {
      lines.push([]);
      lastTop = top;
    }
    lines[lines.length - 1].push(s.textContent);
  }

  el.textContent = '';
  lines.forEach((ws, i) => {
    const outer = document.createElement('span');
    outer.className = 'split-line';
    const inner = document.createElement('span');
    inner.style.setProperty('--line', i);
    inner.textContent = ws.join('');
    outer.appendChild(inner);
    el.appendChild(outer);
  });
}

/* ── reveal on scroll ──────────────────────────────────────── */
const revealIO = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('in');
      revealIO.unobserve(e.target);
    }
  },
  { threshold: 0.15, rootMargin: '0px 0px -8% 0px' }
);

function initReveals() {
  document.querySelectorAll('[data-reveal]').forEach((el) => revealIO.observe(el));
}

/* ── steps: which part of a scene you are on ───────────────────
   The active step gets `.on` (everything else sits back through the
   focus-pull), its scene's ticks update, and the step index is
   published on <html> so the 3D scene can roll the object to match. */
/* Tracked by identity, not by the `.on` class: a scene remembers its last
   step, so coming BACK to a scene lands on a step that is already `.on` —
   and bailing on that left the old scene's chrome, roll and band live. */
let current = null;

function activate(step) {
  if (!step || step === current) return;
  const scene = step.closest('.scene');
  if (!scene) return;
  current = step;

  scene.querySelectorAll(':scope > .step').forEach((s) => s.classList.remove('on'));
  step.classList.add('on');

  document.querySelectorAll('.scene--on').forEach((el) => {
    if (el !== scene) el.classList.remove('scene--on');
  });
  scene.classList.add('scene--on');

  const idx = Number(step.dataset.step || 0);
  scene.dataset.activeStep = String(idx);
  de.dataset.octStep = String(idx);

  scene.querySelectorAll('.stage__ticks li').forEach((t, i) => {
    t.classList.toggle('on', i === idx);
  });

  applyRoom(step);
}

/* ── the band (phones) ─────────────────────────────────────────
   On a phone the object shares one column with the copy. It lives in the
   band between the chapter head and the top of the current step's text,
   and that band is different for every step — so it is measured, not
   guessed. A step that leaves less than DENSE px sends the object behind
   the copy, dimmed, and it comes back when the text thins out again. */
const DENSE = 165;

function measureRoom() {
  for (const s of allSteps) {
    const stage = s.closest('.scene')?.querySelector(':scope > .scene__stage');
    const head = stage?.querySelector('.stage__head, [data-stage-head]');
    // layout offsets, not rects: immune to scroll position and transforms
    const top = head ? head.offsetTop + head.offsetHeight : 0;
    let copy = Infinity;
    for (const c of s.children) {
      // decorative layers (the hero's scrim) cover the whole step; they are not copy
      if (c.getAttribute('aria-hidden') === 'true') continue;
      copy = Math.min(copy, c.offsetTop);
    }
    const room = s.classList.contains('too-tall') || copy === Infinity ? 0 : copy - top;
    s.dataset.bandTop = String(Math.round(top));
    s.dataset.room = String(Math.max(0, Math.round(room)));
  }
}

function setBand(scene, step) {
  if (!phone.matches || !step) {
    scene.classList.remove('scene--dense');
    return false;
  }
  const room = Number(step.dataset.room || 0);
  scene.style.setProperty('--band-top', `${step.dataset.bandTop || 0}px`);
  scene.style.setProperty('--room', `${room}px`);
  const dense = room < DENSE;
  scene.classList.toggle('scene--dense', dense);
  return dense;
}

function applyRoom(step) {
  const dense = setBand(step.closest('.scene'), step);
  // the 3D scene reads this to sink the object behind the copy
  de.dataset.octDim = dense ? '1' : '0';
}

/* every scene carries the band of the step you will land on, so the
   object arrives in the right place rather than correcting after */
function layoutBands() {
  measureRoom();
  document.querySelectorAll('.scene').forEach((scene) => {
    const on = scene.querySelector(':scope > .step.on') || scene.querySelector(':scope > .step');
    setBand(scene, on);
  });
  const live = document.querySelector('.scene--on > .step.on');
  if (live) applyRoom(live);
}

/* Which step is live is computed from geometry on every scroll frame,
   not inferred from observer callbacks. An observer can miss; measuring
   cannot, and a wrong answer here used to blank the page. */
let allSteps = [];
let stepTick = 0;

function syncSteps() {
  stepTick = 0;
  const vh = window.innerHeight;
  if (vh < 200 || allSteps.length === 0) return;
  const mid = vh / 2;

  let best = null;
  let bestD = Infinity;
  for (const s of allSteps) {
    const r = s.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= vh) continue; // off screen entirely
    const d = Math.abs(r.top + r.height / 2 - mid);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  if (!best) return;

  activate(best);

  // dim only the other steps of the SAME scene, and only while their
  // own scene is the live one
  const scene = best.closest('.scene');
  for (const s of allSteps) {
    const same = s.closest('.scene') === scene;
    s.classList.toggle('off', same && s !== best);
  }
}

function onScrollSteps() {
  if (stepTick) return;
  stepTick = requestAnimationFrame(syncSteps);
}

function initSteps() {
  allSteps = [...document.querySelectorAll('.step')];
  if (allSteps.length === 0) return;
  syncSteps();
  window.addEventListener('scroll', onScrollSteps, { passive: true });
  window.addEventListener('resize', onScrollSteps, { passive: true });
}

/* ── chapter rail ──────────────────────────────────────────── */
function initRail() {
  const rail = document.querySelector('.rail');
  if (!rail) return;
  const items = new Map();
  rail.querySelectorAll('li[data-rail]').forEach((li) => {
    const t = document.getElementById(li.dataset.rail);
    if (t) items.set(t, li);
  });
  if (items.size === 0) return;

  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        items.forEach((li) => li.classList.remove('on'));
        items.get(e.target)?.classList.add('on');
      }
    },
    { rootMargin: '-48% 0px -48% 0px' }
  );
  items.forEach((_, t) => io.observe(t));
}

/* a step taller than the screen leaves the stop list entirely */
let snapTries = 0;
function fitSnap() {
  const vh = window.innerHeight;
  if (vh < 200) {
    if (snapTries++ < 60) setTimeout(fitSnap, 250);
    return;
  }
  snapTries = 0;
  document.querySelectorAll('.step').forEach((s) => {
    s.classList.toggle('too-tall', s.offsetHeight > vh + 8);
  });
  layoutBands();
  de.classList.add('snap-ready');
}

let snapTimer;
function fitSnapSoon() {
  clearTimeout(snapTimer);
  snapTimer = setTimeout(fitSnap, 120);
}

/* ── boot ──────────────────────────────────────────────────── */
initReveals();
initSteps();
initRail();
fitSnap();

window.addEventListener('resize', fitSnapSoon, { passive: true });
phone.addEventListener('change', fitSnapSoon);
// catches size changes that never fire a window resize (panes, emulation)
new ResizeObserver(fitSnapSoon).observe(de);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') fitSnapSoon();
});
window.addEventListener('load', fitSnapSoon);
document.addEventListener('site:ready', fitSnapSoon);
document.fonts?.ready?.then(fitSnapSoon).catch(() => {});

const splits = [...document.querySelectorAll('[data-split]')];
if (splits.length && !reduced) {
  Promise.all(splits.map(splitLines)).then(() => {
    document.querySelectorAll('.split').forEach((el) => revealIO.observe(el));
    fitSnapSoon();
  });
} else {
  document.querySelectorAll('.split').forEach((el) => el.classList.add('in'));
}
