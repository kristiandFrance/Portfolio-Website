/**
 * A browser-sized MimicTyper. It plans one sentence the way the app does
 * (log-normal key timing shaped by keyboard geometry, pauses at
 * punctuation, neighbouring-key typos that are noticed a key or two later
 * and backspaced) and then plays the plan into the page, drawing every
 * keystroke on a rhythm trace as it lands.
 *
 * Two profiles: a generic average typist, and Kristian's own fingerprint
 * as MimicTyper measured it (72 WPM, 97.1% accuracy, 61% of typos caught
 * on the very next key, 26% faster across hands, quicker double letters,
 * and a habit of hitting S when aiming for A).
 *
 * Markup contract, inside one [data-typing-demo] root:
 *   [data-td-text]     where the sentence is typed
 *   [data-td-trace]    an <svg viewBox="0 0 1000 64"> for the rhythm trace
 *   [data-td-wpm] [data-td-keys] [data-td-typos] [data-td-fixed]  readouts
 *   [data-td-profile="average|mine"]  profile buttons
 *   [data-td-replay]   replay button
 */

const PROFILES = {
  average: { wpm: 52, sigma: 0.34, typo: 0.045, catchNext: 0.45, catchOneMore: 0.3, alt: 0.12, dbl: 0.08, slip: null },
  mine: { wpm: 72, sigma: 0.24, typo: 0.032, catchNext: 0.61, catchOneMore: 0.23, alt: 0.26, dbl: 0.16, slip: { a: 's' } },
};

const LEFT = new Set('qwertasdfgzxcvb12345');
const ROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
/* practised words come out as bursts */
const COMMON = new Set(['the', 'and', 'a', 'to', 'of', 'you', 'it', 'is', 'in', 'or', 'two', 'has', 'key', 'odd']);

/**
 * Returns the keys physically next to a letter on a QWERTY keyboard.
 */
function Neighbours(ch) {
  for (let r = 0; r < ROWS.length; r++) {
    const c = ROWS[r].indexOf(ch);
    if (c < 0) continue;
    const out = [];
    if (c > 0) out.push(ROWS[r][c - 1]);
    if (c < ROWS[r].length - 1) out.push(ROWS[r][c + 1]);
    return out;
  }
  return [];
}

/**
 * Samples a log-normal multiplier with median 1 and the given spread, the
 * shape real inter-key intervals follow.
 */
function LogNormal(sigma, rand) {
  const u = Math.max(1e-6, rand());
  const v = rand();
  const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return Math.exp(z * sigma);
}

/**
 * Seeded pseudo-random generator (mulberry32), so a replay of the same
 * profile is a fresh take but each take is internally consistent.
 */
function Seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Plans a sentence for a profile. Returns a list of events, each
 * { t, kind: 'key' | 'back', ch, typo, gap } with t in milliseconds from
 * the start and gap the interval since the previous key. Every typo is
 * fixed inside its own word, as the app does, so the final text always
 * equals the source.
 */
function Plan(text, profile, rand) {
  const base = 60000 / (profile.wpm * 5); // ms per character at the target speed
  const events = [];
  let t = 0;
  let prev = '';
  const words = text.split(/(\s+)/);

  /**
   * Returns the gap before typing `ch` after `last`, from geometry,
   * punctuation and the profile's spread.
   */
  const Gap = (ch, last, inCommon) => {
    let g = base * LogNormal(profile.sigma, rand);
    const lc = ch.toLowerCase();
    const ll = last.toLowerCase();
    if (lc === ll && /[a-z]/.test(lc)) g *= 1 - profile.dbl; // double letters
    else if (/[a-z]/.test(lc) && /[a-z]/.test(ll) && LEFT.has(lc) !== LEFT.has(ll)) g *= 1 - profile.alt;
    else if (/[a-z]/.test(lc) && /[a-z]/.test(ll)) g *= 1.12; // same hand
    if (ch !== lc) g *= 1.35; // reaching for Shift
    if (inCommon) g *= 0.78;
    if (/[,:;]/.test(last)) g += 260 + rand() * 260; // a breath after a comma
    if (/[.!?]/.test(last)) g += 520 + rand() * 500; // and a longer one after a sentence
    return Math.max(28, g);
  };

  /**
   * Appends one key event and advances the clock.
   */
  const Push = (kind, ch, typo, gap) => {
    t += gap;
    events.push({ t, kind, ch, typo, gap });
  };

  for (const w of words) {
    if (!w) continue;
    if (/^\s+$/.test(w)) {
      for (const ch of w) {
        Push('key', ch, false, Gap(ch, prev, false));
        prev = ch;
      }
      continue;
    }
    const common = COMMON.has(w.toLowerCase().replace(/[^a-z]/g, ''));
    let i = 0;
    while (i < w.length) {
      const ch = w[i];
      const lc = ch.toLowerCase();
      const canSlip = /[a-z]/.test(lc) && i < w.length - 1;
      if (canSlip && rand() < profile.typo) {
        // a slip: the profile's habitual one if it has one, else a neighbour
        const nb = Neighbours(lc);
        const wrong = profile.slip?.[lc] ?? nb[(rand() * nb.length) | 0] ?? lc;
        Push('key', ch === lc ? wrong : wrong.toUpperCase(), true, Gap(wrong, prev, common));
        prev = wrong;
        // how many more correct keys go down before the typo is noticed,
        // never past the end of the word
        const r = rand();
        let late = r < profile.catchNext ? 0 : r < profile.catchNext + profile.catchOneMore ? 1 : 2;
        late = Math.min(late, w.length - 1 - i);
        for (let k = 1; k <= late; k++) {
          const c2 = w[i + k];
          Push('key', c2, false, Gap(c2, prev, common));
          prev = c2;
        }
        // notice, then backspace letter by letter, then carry on
        Push('back', '', false, 210 + rand() * 180);
        for (let k = 0; k < late; k++) Push('back', '', false, 95 + rand() * 45);
        prev = i > 0 ? w[i - 1] : ' ';
        // a little slower straight after a mistake
        const gap = Gap(ch, prev, false) * 1.25;
        Push('key', ch, false, gap);
        prev = ch;
        i += 1;
        continue;
      }
      Push('key', ch, false, Gap(ch, prev, common));
      prev = ch;
      i += 1;
    }
  }

  // calibrate, as the app does: stretch or squeeze the whole rhythm so the
  // finished text lands exactly at the profile's WPM
  const target = (text.length / 5 / profile.wpm) * 60000;
  const k = target / t;
  for (const e of events) {
    e.t *= k;
    e.gap *= k;
  }
  return events;
}

/**
 * Wires one demo root: builds the plan, plays it on demand and keeps the
 * readouts and the rhythm trace in step.
 */
function InitDemo(root) {
  const textEl = root.querySelector('[data-td-text]');
  const trace = root.querySelector('[data-td-trace]');
  const wpmEl = root.querySelector('[data-td-wpm]');
  const keysEl = root.querySelector('[data-td-keys]');
  const typosEl = root.querySelector('[data-td-typos]');
  const fixedEl = root.querySelector('[data-td-fixed]');
  const profileBtns = [...root.querySelectorAll('[data-td-profile]')];
  const replay = root.querySelector('[data-td-replay]');
  const sentence = root.dataset.text || textEl.textContent.trim();
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const NS = 'http://www.w3.org/2000/svg';

  let profileKey = 'mine';
  let events = [];
  let idx = 0;
  let start = 0;
  let raf = 0;
  let typed = []; // { ch, typo }
  let stats = { keys: 0, typos: 0, fixed: 0 };
  let seed = 7;

  /**
   * Renders the typed characters, with live typos marked, plus the caret.
   */
  function DrawText(done) {
    const frag = document.createDocumentFragment();
    for (const c of typed) {
      const s = document.createElement('span');
      s.textContent = c.ch;
      if (c.typo) s.className = 'td__typo';
      frag.appendChild(s);
    }
    const caret = document.createElement('i');
    caret.className = done ? 'td__caret td__caret--rest' : 'td__caret';
    frag.appendChild(caret);
    textEl.replaceChildren(frag);
  }

  /**
   * Adds one keystroke to the rhythm trace: a tick at its time, as tall as
   * the gap before it; typos in orange, backspaces below the line.
   */
  function DrawTick(e, total) {
    const x = (e.t / total) * 1000;
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('x1', x.toFixed(1));
    line.setAttribute('x2', x.toFixed(1));
    if (e.kind === 'back') {
      line.setAttribute('y1', '44');
      line.setAttribute('y2', '56');
      line.setAttribute('class', 'td__tick td__tick--back');
    } else {
      const h = Math.min(40, 3 + (e.gap / 700) * 37);
      line.setAttribute('y1', (44 - h).toFixed(1));
      line.setAttribute('y2', '44');
      line.setAttribute('class', e.typo ? 'td__tick td__tick--typo' : 'td__tick');
    }
    trace.appendChild(line);
  }

  /**
   * Writes the readouts. WPM is the standard five characters per word over
   * the time typed so far.
   */
  function DrawStats(tMs) {
    const chars = typed.length;
    const wpm = tMs > 400 ? Math.round((chars / 5) / (tMs / 60000)) : 0;
    wpmEl.textContent = String(wpm).padStart(2, '0');
    keysEl.textContent = String(stats.keys).padStart(3, '0');
    typosEl.textContent = String(stats.typos);
    fixedEl.textContent = String(stats.fixed);
  }

  /**
   * Applies one planned event to the typed text and the counters.
   */
  function Apply(e) {
    stats.keys += 1;
    if (e.kind === 'back') {
      const gone = typed.pop();
      if (gone?.typo) stats.fixed += 1;
    } else {
      typed.push({ ch: e.ch, typo: e.typo });
      if (e.typo) stats.typos += 1;
    }
  }

  /**
   * Clears the stage and plans a fresh take for the current profile.
   */
  function Reset() {
    cancelAnimationFrame(raf);
    seed += 1;
    events = Plan(sentence, PROFILES[profileKey], Seeded(seed * 9973 + (profileKey === 'mine' ? 1 : 2)));
    idx = 0;
    typed = [];
    stats = { keys: 0, typos: 0, fixed: 0 };
    trace.querySelectorAll('.td__tick').forEach((n) => n.remove());
    DrawText(false);
    DrawStats(0);
  }

  /**
   * One animation frame: applies every event that is due.
   */
  function Frame(now) {
    const el = now - start;
    const total = events[events.length - 1].t;
    let changed = false;
    while (idx < events.length && events[idx].t <= el) {
      Apply(events[idx]);
      DrawTick(events[idx], total);
      idx += 1;
      changed = true;
    }
    const done = idx >= events.length;
    if (changed) {
      DrawText(done);
      DrawStats(Math.min(el, total));
    }
    if (!done) raf = requestAnimationFrame(Frame);
    else root.classList.add('is-done');
  }

  /**
   * Plays a fresh take from the beginning; under reduced motion it jumps
   * straight to the finished line and its full trace.
   */
  function Play() {
    Reset();
    root.classList.remove('is-done');
    if (reduced) {
      const total = events[events.length - 1].t;
      for (const e of events) {
        Apply(e);
        DrawTick(e, total);
      }
      DrawText(true);
      DrawStats(total);
      root.classList.add('is-done');
      return;
    }
    start = performance.now() + 450;
    raf = requestAnimationFrame(Frame);
  }

  profileBtns.forEach((b) => {
    b.addEventListener('click', () => {
      profileKey = b.dataset.tdProfile;
      profileBtns.forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
      Play();
    });
  });
  replay?.addEventListener('click', Play);

  // start when the demo first comes into view
  const io = new IntersectionObserver(
    (es) => {
      if (es.some((e) => e.isIntersecting)) {
        io.disconnect();
        Play();
      }
    },
    { threshold: 0.35 }
  );
  Reset();
  io.observe(root);
}

document.querySelectorAll('[data-typing-demo]').forEach(InitDemo);
