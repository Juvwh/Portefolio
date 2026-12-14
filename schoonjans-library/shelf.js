// L'étagère en arc : les albums se tiennent sur une étagère courbe qui s'enfonce dans la profondeur,
// celui du centre pivote de 90° pour montrer sa couverture. Une seule boucle requestAnimationFrame.
import { drawSpine, drawCover, baseColor } from './art.js';

const P = 1400; // perspective CSS (px)
const WINDOW = 14; // albums rendus de chaque côté du centre
const WRAP_MIN = WINDOW * 2 + 2; // en dessous, l'étagère ne boucle pas
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const mobileMq = matchMedia('(max-width: 767px)');

const smooth = (x) => x * x * (3 - 2 * x);
const mod = (a, n) => ((a % n) + n) % n;
const ease = (k, dt) => (reduced.matches ? 1 : 1 - Math.exp(-k * dt));

// ---------------------------------------------------------------- cache des illustrations
function makeCache(limit) {
  const map = new Map();
  return {
    get(k) {
      const v = map.get(k);
      if (v) {
        map.delete(k);
        map.set(k, v);
      }
      return v;
    },
    set(k, v) {
      map.set(k, v);
      while (map.size > limit) map.delete(map.keys().next().value);
    },
    clear() { map.clear(); },
  };
}
const artKey = (b) => `${b.series}|${b.tome}|${b.title}|${b.authors}|${b.cover || ''}`;

export function createShelf(dom, opts) {
  const { shelf, stage, ring, caption, prev, next, timeline, cursor, probe } = dom;
  const spineCache = makeCache(90);
  const coverCache = makeCache(18);

  let books = [];
  let N = 0;
  let wrap = false;
  let s = 0;
  let T = 0;
  let active = -1;
  let paused = false; // fiche ouverte : le centre ne réagit plus
  let hovered = null;
  let tiltX = 0;
  let tiltY = 0;
  let dot = 0;
  let ringScale = 0;
  let last = performance.now();
  let wheelTimer = 0;
  let drag = null;
  let justDragged = false;
  const mouse = { x: -1, y: -1, seen: false };
  const cur = { x: -100, y: -100 };
  const tapes = new Map();
  const pool = [];
  let geo = null;
  let XS = null;

  // ---------------------------------------------------------------- géométrie
  function measure() {
    const H = probe.getBoundingClientRect().height;
    const r = shelf.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    geo = {
      H,
      ws: H * 0.135,
      d: H * 0.75,
      gap: H * 0.035,
      U: H * (mobileMq.matches ? 1.05 : 1.3),
      W: window.innerWidth,
      cy: r.top + r.height / 2,
      dpr,
    };
    stage.style.setProperty('--Hpx', `${H}px`);
    stage.style.setProperty('--ws', `${geo.ws}px`);
    stage.style.setProperty('--d', `${geo.d}px`);
    const n = Math.ceil((3 * geo.U) / 2) + 2;
    XS = new Float32Array(n);
    let acc = 0;
    for (let i = 0; i < n; i++) {
      XS[i] = acc;
      acc += 2 / (1 + ((i * 2) / geo.U) ** 1.6);
    }
  }
  const B = (r) => (Math.abs(r) < 1 ? (r + Math.sin(Math.PI * r) / Math.PI) / 2 : Math.sign(r) * 0.5);
  const F = (r) => r * (geo.ws + geo.gap) + (geo.d - geo.ws + 1.4 * geo.gap) * B(r);
  const scl = (u) => 1 / (1 + (Math.abs(u) / geo.U) ** 1.6);
  function xsc(u) {
    const a = Math.abs(u) / 2;
    const i = Math.min(XS.length - 2, Math.floor(a));
    const f = Math.min(1, a - i);
    return Math.sign(u) * (XS[i] + (XS[i + 1] - XS[i]) * f);
  }

  // ---------------------------------------------------------------- illustrations
  function spineCanvas(b) {
    const w = Math.round(geo.ws * geo.dpr);
    const h = Math.round(geo.H * geo.dpr);
    const k = `${artKey(b)}|${w}x${h}`;
    let c = spineCache.get(k);
    if (!c) {
      c = document.createElement('canvas');
      drawSpine(c, b, w, h);
      spineCache.set(k, c);
    }
    return c;
  }
  function coverCanvas(b) {
    const w = Math.round(geo.d * geo.dpr);
    const h = Math.round(geo.H * geo.dpr);
    const k = `${artKey(b)}|${w}x${h}`;
    let c = coverCache.get(k);
    if (!c) {
      c = document.createElement('canvas');
      drawCover(c, b, w, h);
      coverCache.set(k, c);
    }
    return c;
  }

  // ---------------------------------------------------------------- albums (DOM)
  function makeTape() {
    const el = document.createElement('div');
    el.className = 'tape';
    el.innerHTML = '<div class="face sp"><i class="sh"></i></div><div class="face cv"><i class="sh"></i></div>';
    const t = { el, sp: el.firstChild, cv: el.lastChild, book: null, i: 0, lift: 0, hasCover: false, r: 99 };
    t.spSh = t.sp.lastChild;
    t.cvSh = t.cv.lastChild;
    el._tape = t;
    el.addEventListener('pointerenter', () => { hovered = t; });
    el.addEventListener('pointerleave', () => { if (hovered === t) hovered = null; });
    return t;
  }
  function fillTape(t, b) {
    t.book = b;
    t.hasCover = false;
    t.lift = 0;
    t.sp.querySelector('canvas')?.remove();
    t.cv.querySelector('canvas')?.remove();
    t.cv.style.background = baseColor(b);
    t.sp.prepend(spineCanvas(b));
    t.sp.querySelector('.dup')?.remove();
    if (b.copies > 1) {
      const d = document.createElement('b');
      d.className = 'dup';
      d.textContent = `×${b.copies}`;
      t.sp.append(d);
    }
  }
  function getTape(k, b) {
    let t = tapes.get(k);
    if (t && t.book !== b) fillTape(t, b);
    if (!t) {
      t = pool.pop() || makeTape();
      fillTape(t, b);
      tapes.set(k, t);
      stage.append(t.el);
    }
    return t;
  }
  function clearTapes() {
    for (const t of tapes.values()) {
      t.el.remove();
      pool.push(t);
    }
    tapes.clear();
    hovered = null;
  }

  // ---------------------------------------------------------------- légende
  function swapCaption(b, dir) {
    const c = b ? opts.caption(b) : { title: '', sub: '', meta: '' };
    for (const [mask, html] of [[caption.title, c.title], [caption.sub, c.sub], [caption.meta, c.meta]]) {
      const old = [...mask.children];
      const span = document.createElement('span');
      span.innerHTML = html;
      mask.append(span);
      if (reduced.matches || !old.length) {
        old.forEach((o) => o.remove());
        continue;
      }
      const opt = { duration: 650, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' };
      span.animate([{ transform: `translateY(${dir * 105}%)` }, { transform: 'translateY(0)' }], opt);
      for (const o of old) {
        const from = getComputedStyle(o).transform;
        o.getAnimations().forEach((a) => a.cancel());
        const a = o.animate([{ transform: from === 'none' ? 'translateY(0)' : from }, { transform: `translateY(${-dir * 105}%)` }], opt);
        a.onfinish = () => o.remove();
      }
    }
  }

  // ---------------------------------------------------------------- règle (A → Z)
  const tl = { letters: [], width: 0 };
  function buildTimeline() {
    const svg = timeline.querySelector('svg');
    const labels = timeline.querySelector('.tl-labels');
    const width = timeline.getBoundingClientRect().width;
    labels.innerHTML = '';
    tl.width = width;
    if (!N || !width) {
      svg.innerHTML = '';
      return;
    }
    svg.setAttribute('viewBox', `0 0 ${width} 14`);
    svg.setAttribute('preserveAspectRatio', 'none');
    const xOf = (i) => (N === 1 ? width / 2 : (i / (N - 1)) * width);
    const step = Math.max(1, Math.ceil(N / (width / 3)));
    let minor = '';
    let major = '';
    let lastLabel = -1e9;
    let n = 0;
    let prevL = null;
    tl.letters = [];
    for (let i = 0; i < N; i++) {
      const L = opts.letterOf(books[i]);
      const x = xOf(i).toFixed(1);
      if (L !== prevL) {
        major += `M${x} 0v13`;
        tl.letters.push({ L, i });
        if (xOf(i) - lastLabel >= 15) {
          const sp = document.createElement('span');
          sp.textContent = L;
          sp.style.left = `${x}px`;
          if (n++ % 2) sp.className = 'odd';
          if (i === 0 && N > 1) sp.classList.add('first');
          labels.append(sp);
          lastLabel = xOf(i);
        }
        prevL = L;
      } else if (i % step === 0) {
        minor += `M${x} 0v7`;
      }
    }
    svg.innerHTML = `<path d="${minor}" class="tl-min"/><path d="${major}" class="tl-maj"/>`;
  }

  // ---------------------------------------------------------------- boucle
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!geo || !geo.H) {
      measure();
      if (geo.H) buildTimeline();
    }

    if (N && !tl.width) buildTimeline();

    if (!N || !geo.H) {
      ring.style.visibility = 'hidden';
    } else {
      // ressort
      s += (T - s) * ease(drag?.moved ? 18 : 5.2, dt);
      if (Math.abs(T - s) < 1e-4) s = T;
      if (wrap && Math.abs(s) > 4 * N) {
        const shift = Math.sign(s) * N * Math.floor(Math.abs(s) / N);
        s -= shift;
        T -= shift;
      }

      const idx = wrap ? mod(Math.round(s), N) : Math.max(0, Math.min(N - 1, Math.round(s)));
      if (idx !== active) {
        const dir = Math.sign(T - s) || (idx > active ? 1 : -1);
        active = idx;
        swapCaption(books[idx], dir);
        opts.onActive?.(books[idx]);
      }

      // inclinaison de la couverture
      const settled = Math.abs(T - s) < 0.3;
      const onCover = mouse.seen && !paused && settled && onCoverAt(mouse.x, mouse.y);
      const ty = !mouse.seen ? 0 : onCover ? ((mouse.x - geo.W / 2) / (0.55 * geo.d)) * 8 : ((mouse.x - geo.W / 2) / geo.W) * 4;
      const tx = onCover ? (-(mouse.y - geo.cy) / (geo.H / 2)) * 5 : 0;
      tiltY += (ty - tiltY) * ease(7, dt);
      tiltX += (tx - tiltX) * ease(7, dt);

      // albums
      const seen = new Set();
      let coverBudget = 1;
      const lo = Math.floor(s) - WINDOW;
      const hi = Math.ceil(s) + WINDOW;
      for (let i = lo; i <= hi; i++) {
        let bi = i;
        if (wrap) bi = mod(i, N);
        else if (i < 0 || i >= N) continue;
        const r = i - s;
        const u = F(r);
        if (Math.abs(u) > geo.U * 1.95) continue;
        const b = books[bi];
        const t = getTape(bi, b);
        seen.add(bi);
        t.i = i;
        t.r = r;
        const o = smooth(Math.max(0, 1 - Math.abs(r)));
        const want = hovered === t && Math.abs(r) > 0.5 && !paused ? 1 : 0;
        t.lift += (want - t.lift) * ease(12, dt);
        const sc = scl(u);
        const k = 1 / sc;
        const z = P * (1 - k) + o * geo.H * 0.1;
        const x = xsc(u) * k;
        const y = (geo.H * 0.5 * (1 - sc) * 0.42 + o * geo.H * 0.012 - t.lift * geo.H * 0.05) * k;
        const ry = Math.sign(u) * Math.min(1, Math.abs(u) / geo.U) * 26 * (1 - o) - 90 * o + tiltY * o;
        const rx = tiltX * o;
        t.el.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,${z.toFixed(2)}px) rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg)`;
        t.el.style.zIndex = String(Math.round(3000 + z));
        t.spSh.style.opacity = Math.min(0.6, o * 0.55 + (1 - sc) * 0.32).toFixed(3);
        t.cvSh.style.opacity = ((1 - o) * 0.82).toFixed(3);
        t.el.classList.toggle('is-active', Math.abs(r) < 0.5);
        if (!t.hasCover && Math.abs(r) < 2.6 && (coverBudget > 0 || Math.abs(r) < 0.8)) {
          coverBudget--;
          t.cv.prepend(coverCanvas(b));
          t.hasCover = true;
        }
      }
      for (const [k, t] of tapes) {
        if (!seen.has(k)) {
          t.el.remove();
          tapes.delete(k);
          if (hovered === t) hovered = null;
          pool.push(t);
        }
      }

      // pastille de la règle
      let target;
      if (wrap) {
        const f0 = Math.floor(s);
        const a = mod(f0, N);
        const b2 = mod(f0 + 1, N);
        const f = s - f0;
        target = b2 === 0 ? (f < 0.5 ? a : b2) : a + (b2 - a) * f;
      } else {
        target = Math.max(0, Math.min(N - 1, s));
      }
      dot = Math.abs(target - dot) > Math.max(2, N * 0.17) ? target : dot + (target - dot) * ease(14, dt);
      dom.dot.style.left = `${N > 1 ? (dot / (N - 1)) * 100 : 50}%`;

      // anneau
      const rs = paused ? 0 : smooth(Math.max(0, 1 - Math.abs(T - s) * 3));
      ringScale += (rs - ringScale) * ease(14, dt);
      ring.style.left = `${geo.W / 2 - geo.d / 2 - 6}px`;
      ring.style.top = `${geo.cy + 0.36 * geo.H}px`;
      ring.style.transform = `scale(${ringScale.toFixed(3)})`;
      ring.style.visibility = ringScale < 0.01 ? 'hidden' : 'visible';

      // curseur
      if (cursor) {
        cursor.classList.toggle('open', onCover);
        cursor.classList.toggle('spine', !onCover && !!hovered && Math.abs(hovered.r) >= 0.5 && !paused);
      }
    }

    if (cursor && mouse.seen) {
      const e = ease(16, dt);
      cur.x += (mouse.x - cur.x) * e;
      cur.y += (mouse.y - cur.y) * e;
      cursor.style.transform = `translate3d(${cur.x.toFixed(1)}px,${cur.y.toFixed(1)}px,0)`;
    }
    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- commandes
  function clampT(v) {
    return wrap ? v : Math.max(0, Math.min(N - 1, v));
  }
  function step(n) {
    if (!N || paused) return;
    T = clampT(Math.round(T) + n);
  }
  function goToIndex(i, { instant = false } = {}) {
    if (!N) return;
    if (wrap) {
      const delta = mod(i - mod(Math.round(T), N) + N / 2, N) - N / 2;
      T = Math.round(T) + Math.round(delta);
    } else {
      T = Math.max(0, Math.min(N - 1, i));
    }
    if (instant) s = T;
  }

  /** Remplace les albums de l'étagère. keepId : album à garder au centre s'il est encore là. */
  function setBooks(list, { keepId = null, sameOrder = false } = {}) {
    const prevBook = books[active];
    const prevKey = prevBook?.id;
    books = list;
    N = list.length;
    wrap = N >= WRAP_MIN;
    clearTapes();
    active = -1;
    if (!N) {
      swapCaption(null, 1);
      buildTimeline();
      return;
    }
    let idx = keepId ? list.findIndex((b) => b.id === keepId) : -1;
    if (idx < 0) idx = list.findIndex((b) => b.id === prevKey);
    const found = idx >= 0;
    if (!found) idx = 0;
    const frac = sameOrder ? s - Math.round(s) : 0;
    T = idx;
    s = found ? idx + frac : idx - (reduced.matches ? 0 : Math.min(3, N - 1 || 0.001) * 0.999);
    if (!wrap) s = Math.max(-0.4, Math.min(N - 0.6, s));
    dot = idx;
    buildTimeline();
  }

  function activeBook() { return books[active] || null; }
  function activeCoverRect() {
    const t = [...tapes.values()].find((x) => Math.abs(x.r) < 0.5);
    return t ? t.cv.getBoundingClientRect() : null;
  }

  // ---------------------------------------------------------------- entrées
  shelf.addEventListener('pointerdown', (e) => {
    if (paused || !N || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag = { x: e.clientX, T0: T, id: e.pointerId, moved: false };
  });
  window.addEventListener('pointermove', (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    if (e.pointerType === 'mouse' && !mouse.seen) {
      mouse.seen = true;
      cur.x = mouse.x;
      cur.y = mouse.y;
      cursor?.classList.remove('gone');
    }
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 5) {
      drag.moved = true;
      shelf.setPointerCapture?.(e.pointerId);
      shelf.classList.add('dragging');
    }
    if (drag.moved) {
      let v = drag.T0 - dx / (geo.ws + geo.gap);
      if (!wrap) v = Math.max(-0.45, Math.min(N - 0.55, v));
      T = v;
    }
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.moved) {
      T = clampT(Math.round(T));
      justDragged = true;
      setTimeout(() => { justDragged = false; }, 0);
    }
    shelf.classList.remove('dragging');
    drag = null;
  };
  // Clic : la couverture du centre se repère par la géométrie (Chrome ne détecte pas toujours
  // les clics sur une face 3D pivotée) ; les autres albums par l'élément cliqué.
  const onCoverAt = (x, y) => Math.abs(x - geo.W / 2) < 0.55 * geo.d && Math.abs(y - geo.cy) < 0.55 * geo.H;
  shelf.addEventListener('click', (e) => {
    if (justDragged || paused || !N) return;
    if (Math.abs(T - s) < 0.3 && onCoverAt(e.clientX, e.clientY)) {
      opts.onOpen?.(books[active]);
      return;
    }
    const t = e.target.closest('.tape')?._tape;
    if (!t) return;
    if (Math.abs(t.r) < 0.5) opts.onOpen?.(t.book);
    else T = clampT(Math.round(T + t.r));
  });
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  window.addEventListener('mouseout', (e) => {
    if (e.relatedTarget) return;
    mouse.seen = false;
    cursor?.classList.add('gone');
  });
  window.addEventListener('mouseover', () => { if (mouse.seen) cursor?.classList.remove('gone'); });

  window.addEventListener('wheel', (e) => {
    if (paused || !N || !geo || e.target.closest?.('.sheet, .menu, dialog')) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    const px = e.deltaMode === 1 ? delta * 16 : delta;
    let v = T + (px / (geo.ws + geo.gap)) * 0.5;
    if (!wrap) v = Math.max(-0.4, Math.min(N - 0.6, v));
    T = v;
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { T = clampT(Math.round(T)); }, 160);
  }, { passive: true });

  prev.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  ring.addEventListener('click', () => { if (!paused && books[active]) opts.onOpen?.(books[active]); });
  timeline.querySelector('.tl-hit').addEventListener('click', (e) => {
    if (!N || paused) return;
    const r = timeline.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    goToIndex(Math.round(f * (N - 1)));
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const oldH = geo?.H;
      measure();
      if (oldH && Math.abs(oldH - geo.H) > 0.5) {
        spineCache.clear();
        coverCache.clear();
        clearTapes();
      }
      buildTimeline();
    }, 120);
  });

  measure();
  requestAnimationFrame((t) => {
    last = t;
    requestAnimationFrame(frame);
  });

  return {
    setBooks,
    step,
    goToIndex,
    goToId(id, o) {
      const i = books.findIndex((b) => b.id === id);
      if (i >= 0) goToIndex(i, o);
      return i >= 0;
    },
    activeBook,
    activeCoverRect,
    snap() { T = clampT(Math.round(T)); },
    remeasure() {
      measure();
      buildTimeline();
    },
    setPaused(v) { paused = v; },
    /** Redessine tout (ex. quand les polices sont arrivées). */
    refreshArt() {
      spineCache.clear();
      coverCache.clear();
      clearTapes();
    },
    get count() { return N; },
  };
}
