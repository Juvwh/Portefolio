import { firebaseConfig } from './firebase-config.js';
import { createLocalStore, initFirebase, cleanBook } from './stores.js';
import { scanIsbn, lookupIsbn, cleanIsbn, toDraft, findCover, useGoogleKey } from './scanner.js';
import { createShelf } from './shelf.js';
import { drawCover } from './art.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const fine = matchMedia('(pointer: fine)');
if (fine.matches) document.documentElement.classList.add('fine');

const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
// Mots ignorés pour la recherche (articles, « tome »…).
const STOP = new Set(['le', 'la', 'les', 'l', 'de', 'du', 'des', 'd', 'un', 'une', 'et', 'a', 'au', 'aux', 'en',
  'tome', 't', 'vol', 'volume', 'livre', 'partie', 'episode', 'the', 'of', 'n']);
const POS_KEY = 'bibliotheque.position';

const state = {
  books: [],
  store: null,
  unsubscribe: null,
  filter: 'all', // all | dups | check
  listFilter: 'all',
  waiting: true, // premier chargement (cache Firebase encore vide)
  scan: null, // { isbn, status: 'loading' | 'done', info, owned }
  editing: null, // livre en cours de modification (null = ajout)
  seed: null, // liste de départ disponible à l'import
  detail: null, // livre affiché dans la fiche
  focusId: null, // livre à amener au centre au prochain rendu
  local: false,
  canEdit: false, // ce visiteur peut-il ajouter et modifier des livres ?
  formCover: '', // couverture choisie dans le formulaire (adresse d'image ou photo)
};

// ?visiteur dans l'adresse : montre la page telle qu'un visiteur la voit (sans boutons de modification).
const VISITOR_PREVIEW = new URLSearchParams(location.search).has('visiteur');
function setCanEdit(v) {
  state.canEdit = Boolean(v) && !VISITOR_PREVIEW;
  document.documentElement.classList.toggle('ro', !state.canEdit);
}
// Un éditeur lit « ta bibliothèque », un visiteur « la bibliothèque ».
const ta = () => (state.canEdit ? 'ta' : 'la');

// ================================================================ texte
function norm(s) {
  return String(s ?? '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
const stripArticle = (s) => norm(s).replace(/^(le|la|les|l|un|une|des|the)\s+/, '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

const ROMAN = { i: 1, v: 5, x: 10, l: 50, c: 100 };
function tomeNum(t) {
  const s = String(t ?? '').trim().toLowerCase();
  const m = s.match(/\d+(?:[.,]\d+)?/);
  if (m) return parseFloat(m[0].replace(',', '.'));
  if (/^[ivxlc]+$/.test(s)) {
    let n = 0;
    for (let i = 0; i < s.length; i++) {
      const v = ROMAN[s[i]];
      n += v < (ROMAN[s[i + 1]] || 0) ? -v : v;
    }
    return n;
  }
  return NaN;
}

function bookLabel(b) {
  const head = b.series ? `${b.series}${b.tome ? ' ' + b.tome : ''}` : '';
  if (head && norm(b.title).startsWith(norm(b.series))) return b.title;
  return head ? `${head} · ${b.title}` : b.title;
}

// ================================================================ recherche
function queryTokens(q) {
  return norm(q).split(' ').filter(Boolean).map((t) => t.replace(/^t(\d+)$/, '$1'));
}
function tokenHit(b, t) {
  // Un nombre doit correspondre à un mot entier (« 6 » ≠ « 1600 »), un mot au début d'un mot.
  return /^\d+$/.test(t) ? b._hay.includes(` ${t} `) : b._hay.includes(` ${t}`);
}
function search(list, q) {
  const toks = queryTokens(q);
  if (!toks.length) return { mode: 'all', results: list };
  let must = toks.filter((t) => !STOP.has(t));
  if (!must.length) must = toks;

  const strict = list.filter((b) => must.every((t) => tokenHit(b, t)));
  if (strict.length) return { mode: 'strict', results: strict };

  // Rien d'exact : on propose les livres qui partagent la plupart des mots importants.
  const sig = must.filter((t) => t.length >= 3 || /^\d+$/.test(t));
  if (sig.length >= 2) {
    const scored = list
      .map((b) => [b, sig.filter((t) => tokenHit(b, t)).length / sig.length])
      .filter(([, score]) => score >= 0.6)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 30)
      .map(([b]) => b);
    if (scored.length) return { mode: 'loose', results: scored };
  }
  return { mode: 'none', results: [] };
}

/** Livres déjà présents qui ressemblent au brouillon (même ISBN, même série + tome, ou même titre). */
function findSimilar(d, excludeId) {
  const title = stripArticle(d.title);
  const series = stripArticle(d.series);
  const tome = norm(d.tome);
  const isbn = cleanIsbn(d.isbn);
  return state.books.filter((b) => {
    if (b.id === excludeId) return false;
    if (isbn && cleanIsbn(b.isbn) === isbn) return true;
    const bs = stripArticle(b.series);
    if (series && tome && bs === series && norm(b.tome) === tome) return true;
    if (title.length >= 3 && stripArticle(b.title) === title) return !series || !bs || series === bs;
    return false;
  });
}

const isToCheck = (b) => norm(b.note).includes('verifier');
const isDup = (b) => b.copies > 1;

// ================================================================ tri, séries
// Pas de tirets longs à l'affichage : « Titre – Sous-titre » devient « Titre - Sous-titre ».
const noDash = (s) => (typeof s === 'string' ? s.replace(/[—–]/g, '-') : s);

function prep(list) {
  return list.map((b) => ({
    ...b,
    title: noDash(b.title),
    series: noDash(b.series),
    authors: noDash(b.authors),
    note: noDash(b.note),
    copies: Math.max(1, parseInt(b.copies, 10) || 1),
    _hay: ` ${norm([b.title, b.series, b.authors, b.isbn, b.note].join(' '))} ${norm(b.tome)} `,
  }));
}

function byTome(a, b) {
  const x = tomeNum(a.tome);
  const y = tomeNum(b.tome);
  if (!(isNaN(x) && isNaN(y))) {
    if (isNaN(x)) return 1;
    if (isNaN(y)) return -1;
    if (x !== y) return x - y;
  }
  return collator.compare(stripArticle(a.title), stripArticle(b.title));
}
const sortKey = (b) => stripArticle(b.series || b.title);
function sortBooks(list) {
  return [...list].sort((a, b) => collator.compare(sortKey(a), sortKey(b))
    || (a.series && b.series ? byTome(a, b) : collator.compare(stripArticle(a.title), stripArticle(b.title))));
}
function letterOf(b) {
  const c = sortKey(b)[0] || '#';
  return /[a-z]/.test(c) ? c.toUpperCase() : '#';
}

function seriesStats() {
  const map = new Map();
  for (const b of state.books) {
    if (!b.series) continue;
    const k = stripArticle(b.series);
    const s = map.get(k) || { count: 0, nums: new Set() };
    s.count++;
    const n = tomeNum(b.tome);
    if (Number.isInteger(n) && n > 0) s.nums.add(n);
    map.set(k, s);
  }
  return map;
}

/** « 1, 2, 3, 5 » → « 1-3, 5 » */
function ranges(nums) {
  const arr = [...nums].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < arr.length;) {
    let j = i;
    while (j + 1 < arr.length && arr[j + 1] === arr[j] + 1) j++;
    if (j >= i + 2) parts.push(`${arr[i]}-${arr[j]}`);
    else for (let k = i; k <= j; k++) parts.push(String(arr[k]));
    i = j + 1;
  }
  return parts.join(', ');
}
function missingOf(nums) {
  if (!nums.size) return [];
  const max = Math.max(...nums);
  const miss = [];
  for (let i = 1; i < max; i++) if (!nums.has(i)) miss.push(i);
  return miss;
}

function groupBooks(list) {
  const groups = new Map();
  for (const b of list) {
    const k = b.series ? 's:' + stripArticle(b.series) : 'b:' + b.id;
    if (!groups.has(k)) groups.set(k, { series: b.series || '', sortKey: sortKey(b), items: [] });
    groups.get(k).items.push(b);
  }
  const arr = [...groups.values()];
  arr.forEach((g) => g.items.sort(byTome));
  return arr.sort((a, b) => collator.compare(a.sortKey, b.sortKey));
}
function commonAuthors(items) {
  const count = new Map();
  for (const b of items) if (b.authors) count.set(b.authors, (count.get(b.authors) || 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

// ================================================================ étagère
const shelf = createShelf({
  shelf: $('#shelf'),
  stage: $('#stage'),
  ring: $('#ring'),
  caption: { title: $('#caption .c-title'), sub: $('#caption .c-sub'), meta: $('#caption .c-meta') },
  prev: $('#prev'),
  next: $('#next'),
  timeline: $('#timeline'),
  dot: $('#tlDot'),
  cursor: fine.matches ? $('#cursor') : null,
  probe: $('#probe'),
}, {
  letterOf,
  caption: (b) => ({
    title: esc(b.title),
    sub: esc(b.series ? `${b.series} / Tome ${b.tome || '?'}` : 'One-shot'),
    meta: esc(b.authors || 'Auteur inconnu')
      + (b.copies > 1 ? ` · <span class="x2">×${b.copies} exemplaires</span>` : '')
      + (isToCheck(b) ? ' · <span class="x2">à vérifier</span>' : ''),
  }),
  onOpen: (b) => openDetail(b),
  onActive: (b) => {
    const ring = $('#ring');
    ring.classList.toggle('dup-ring', b.copies > 1);
    ring.querySelector('b').textContent = b.copies > 1 ? `×${b.copies}` : '';
    ring.setAttribute('aria-label', `Ouvrir la fiche de « ${b.title} »`);
    try { localStorage.setItem(POS_KEY, b.id); } catch { /* stockage indisponible */ }
  },
});

// ================================================================ rendu
function currentResult() {
  const q = $('#q').value;
  if (state.scan?.owned?.length) return { mode: 'strict', results: state.scan.owned };
  if (q.trim()) return search(state.books, q);
  let base = state.books;
  if (state.filter === 'dups') base = base.filter(isDup);
  else if (state.filter === 'check') base = base.filter(isToCheck);
  return { mode: 'all', results: base };
}

let lastSig = null;
function render() {
  renderStats();
  const q = $('#q').value;
  $('#clearQ').hidden = !q && !state.scan;
  const res = currentResult();
  renderVerdict(q, res);

  renderEmpty(res, q);
  const list = res.mode === 'loose' ? res.results : sortBooks(res.results);
  // La couverture compte aussi (empreinte courte : une photo peut peser des dizaines de Ko).
  const coverSig = (c) => (c ? `${c.length}:${c.slice(-24)}` : '');
  const sig = list.map((b) => [b.id, b.title, b.series, b.tome, b.authors, b.copies, b.note, coverSig(b.cover)].join('\u0001')).join('\u0002');
  if (sig !== lastSig || state.focusId) {
    lastSig = sig;
    shelf.setBooks(list, { keepId: state.focusId });
    if (!state.focusId || list.some((b) => b.id === state.focusId)) state.focusId = null;
  }
  if (!$('#listSheet').hidden) renderList();
  if (state.detail && !$('#detail').hidden) {
    const b = state.books.find((x) => x.id === state.detail.id);
    if (!b) closeSheet($('#detail'));
    else {
      const coverChanged = (b.cover || '') !== (state.detail.cover || '');
      state.detail = b;
      fillDetail(b, coverChanged);
    }
  }
}

function renderStats() {
  const n = state.books.length;
  const dups = state.books.filter(isDup).length;
  const check = state.books.filter(isToCheck).length;
  const copies = state.books.reduce((s, b) => s + b.copies, 0);
  $('#stats').innerHTML = n
    ? `${plural(n, 'livre')}${copies !== n ? `<span class="st-copies"> · ${copies} exemplaires</span>` : ''}${dups ? ` · ${dups} en double` : ''}`
    : '';
  for (const id of ['#dupCount', '#dupCount2']) $(id).textContent = dups || '';
  for (const id of ['#checkCount', '#checkCount2']) $(id).textContent = check || '';
  $$('[data-filter="check"]').forEach((el) => { el.hidden = !check && state.filter !== 'check'; });
  $$('[data-filter]').forEach((el) => el.classList.toggle('on', el.dataset.filter === state.filter));
  $('#menu [data-act="seed"]').hidden = !state.seed || !state.canEdit;
}

function setVerdict(html) {
  const v = $('#verdict');
  if (v.dataset.html === html) return;
  v.dataset.html = html;
  const el = document.createElement('div');
  el.className = 'v-in';
  el.innerHTML = html;
  v.replaceChildren(el);
  if (html && !reduced.matches) {
    el.animate([{ transform: 'translateY(110%)' }, { transform: 'translateY(0)' }], { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

function renderVerdict(q, res) {
  const scan = state.scan;
  const tag = (cls, text) => `<span class="lbl box v-tag ${cls}">${text}</span>`;
  const txt = (t) => `<span class="lbl v-text">${t}</span>`;
  const addBtn = state.canEdit ? '<button class="lbl v-btn" type="button" data-act="add-from-search">+ Ajouter ce livre</button>' : '';
  const yes = state.canEdit ? '✓ Tu l’as déjà' : '✓ Déjà dans la bibliothèque';
  const scanInfo = scan?.info ? txt(`Code-barres : ${esc(scan.info.title)}`) : '';
  const n = res.results.length;

  if (scan?.status === 'loading') setVerdict(tag('', `Code-barres ${scan.isbn}`) + txt('Recherche du livre…'));
  else if (scan?.owned?.length) setVerdict(tag('yes', yes) + txt('Même code-barres'));
  else if (scan && !scan.info && !q.trim()) setVerdict(tag('maybe', `Code ${scan.isbn} inconnu`) + txt('Tape le titre pour vérifier') + addBtn);
  else if (!q.trim()) {
    setVerdict(state.filter === 'all' ? ''
      : `<button class="lbl box v-tag filter" type="button" data-act="clear-filter" title="Retirer le filtre">${state.filter === 'dups' ? 'Doublons' : 'À vérifier'} ✕</button>${txt(plural(n, 'livre'))}`);
  } else if (res.mode === 'strict') {
    setVerdict(tag('yes', n === 1 ? yes : `✓ ${n} livres correspondent`) + (scanInfo || (n === 1 ? txt(esc(bookLabel(res.results[0]))) : '')));
  } else if (res.mode === 'loose') {
    setVerdict(tag('maybe', 'Pas trouvé exactement') + txt('Voici ce qui y ressemble') + addBtn);
  } else {
    setVerdict(tag('no', state.canEdit ? '✕ Tu ne l’as pas' : '✕ Pas dans la bibliothèque') + scanInfo + addBtn);
  }
}

function renderEmpty(res, q) {
  const box = $('#empty');
  let html = '';
  if (!state.books.length) {
    html = state.waiting
      ? '<div class="loader"></div><p>Chargement de la bibliothèque…</p>'
      : !state.canEdit
        ? '<h2>La bibliothèque est vide.</h2>'
        : `<h2>Ta bibliothèque est vide.</h2>
        <p>Ajoute ton premier livre ou importe une liste.</p>
        <div class="acts">
          ${state.seed ? `<button class="btn-c fill lbl" type="button" data-act="seed">Importer ma liste de départ (${plural(state.seed.length, 'livre')})</button>` : ''}
          <button class="btn-c lbl" type="button" data-act="import">Importer un fichier</button>
          <button class="btn-c lbl" type="button" data-add>+ Ajouter un livre</button>
        </div>`;
  } else if (!res.results.length) {
    if (q.trim() || state.scan) {
      const what = q.trim() || state.scan?.info?.title || '';
      html = `<h2>Pas dans ${ta()} bibliothèque.</h2>
        ${what ? `<p>Aucun livre ne correspond à « ${esc(what)} ».</p>` : ''}
        ${state.canEdit ? '<div class="acts"><button class="btn-c fill lbl" type="button" data-act="add-from-search">+ Ajouter ce livre</button></div>' : ''}`;
    } else {
      html = `<h2>${state.filter === 'dups' ? 'Aucun doublon.' : 'Rien à vérifier.'}</h2>`;
    }
  }
  if (box.dataset.html !== html) {
    box.dataset.html = html;
    box.innerHTML = html;
  }
  box.hidden = !html;
  $('#hero').classList.toggle('is-empty', Boolean(html));
}

function refreshDatalists() {
  const series = new Set();
  const authors = new Set();
  for (const b of state.books) {
    if (b.series) series.add(b.series);
    if (b.authors) {
      authors.add(b.authors);
      b.authors.split(',').forEach((a) => a.trim() && authors.add(a.trim()));
    }
  }
  const opts = (set) => [...set].sort(collator.compare).map((v) => `<option value="${esc(v)}">`).join('');
  $('#seriesList').innerHTML = opts(series);
  $('#authorsList').innerHTML = opts(authors);
}

function setFilter(f) {
  state.filter = state.filter === f ? 'all' : f;
  $('#q').value = '';
  state.scan = null;
  render();
}

// ================================================================ petits outils
let toastTimer = 0;
function toast(text) {
  const t = $('#toast');
  const span = document.createElement('span');
  span.className = 'lbl';
  span.textContent = text;
  t.replaceChildren(span);
  if (!reduced.matches) span.animate([{ transform: 'translateY(110%)' }, { transform: 'translateY(0)' }], { duration: 500, easing: 'cubic-bezier(.2,.8,.2,1)' });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    const a = span.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(110%)' }], { duration: reduced.matches ? 1 : 450, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
    a.onfinish = () => span.remove();
  }, 2800);
}

function showBanner(html) {
  const b = $('#banner');
  b.innerHTML = html;
  b.hidden = false;
}

/** Les écritures sont lancées sans attendre (elles marchent aussi hors-ligne) ; on signale seulement les erreurs. */
function run(promise) {
  Promise.resolve(promise).catch((err) => {
    console.error(err);
    toast(`Erreur : ${err?.code || err?.message || err}`);
  });
}

// ================================================================ feuilles (fiche, formulaire, liste)
const sheets = [];
const EASE_SHEET = 'cubic-bezier(.76,0,.18,1)';
const dur = (ms) => (reduced.matches ? 1 : ms);

function insetOf(r) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (!r || !r.width) r = { left: W / 2 - 20, right: W / 2 + 20, top: H / 2 - 20, bottom: H / 2 + 20 };
  return `inset(${r.top}px ${W - r.right}px ${H - r.bottom}px ${r.left}px round 3px)`;
}

function openSheet(el, fromRect, { riseDelay = 620, onClose = null } = {}) {
  if (sheets.includes(el)) return;
  closeMenu();
  el._return = document.activeElement;
  el._onClose = onClose;
  el.hidden = false;
  sheets.push(el);
  histPush();
  $('#hero').inert = true;
  shelf.setPaused(true);
  el.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  el.animate([{ clipPath: insetOf(fromRect) }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }],
    { duration: dur(1050), easing: EASE_SHEET, fill: 'both' });
  el.querySelectorAll('.m > .mi').forEach((mi, i) => {
    mi.animate([{ transform: 'translateY(110%)' }, { transform: 'translateY(0)' }],
      { duration: dur(900), delay: reduced.matches ? 0 : riseDelay + i * 75, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
  });
  el.querySelector('.close')?.focus({ preventScroll: true });
}

function closeSheet(el, toRect = null) {
  const i = sheets.indexOf(el);
  if (i < 0 || el._closing) return;
  if (el._viaBack) el._viaBack = false;
  else histPop();
  el._closing = true;
  const rect = typeof toRect === 'function' ? toRect() : toRect;
  const a = el.animate([{ clipPath: 'inset(0px 0px 0px 0px round 0px)' }, { clipPath: insetOf(rect) }],
    { duration: dur(850), easing: EASE_SHEET, fill: 'both' });
  a.onfinish = () => {
    el.hidden = true;
    el._closing = false;
    el.getAnimations({ subtree: true }).forEach((x) => x.cancel());
    sheets.splice(sheets.indexOf(el), 1);
    if (!sheets.length) {
      $('#hero').inert = false;
      shelf.setPaused(false);
    }
    el._onClose?.();
    const back = el._return;
    if (back && document.contains(back) && !back.closest('[inert]')) back.focus({ preventScroll: true });
  };
}

function closeTopSheet() {
  const el = sheets.at(-1);
  if (!el) return;
  if (el.id === 'detail') closeSheet(el, () => shelf.activeCoverRect());
  else closeSheet(el, el._from?.());
}

// ---------------------------------------------------------------- bouton « retour »
// Chaque feuille (et la fenêtre de scan) ajoute une entrée d'historique : le bouton ou le geste
// « retour » du téléphone la ferme, au lieu de quitter la page.
const hist = { depth: 0, skip: 0, pending: 0, toGo: 0 };
let scanViaBack = false;
function histPush() {
  if (hist.skip || hist.toGo) { // un retour est en cours : on ajoutera l'entrée juste après
    hist.pending++;
    return;
  }
  history.pushState({ bibliotheque: true }, '');
  hist.depth++;
}
function histPop() {
  if (hist.pending) {
    hist.pending--;
    return;
  }
  if (!hist.depth) return;
  hist.depth--;
  // Plusieurs feuilles fermées d'un coup (ex. formulaire + fiche) : un seul retour de n pas.
  if (++hist.toGo === 1) {
    queueMicrotask(() => {
      const n = hist.toGo;
      hist.toGo = 0;
      hist.skip++;
      history.go(-n);
    });
  }
}
window.addEventListener('popstate', () => {
  if (hist.skip) { // retour lancé par la page elle-même (feuille fermée avec « Fermer »)
    hist.skip--;
    while (!hist.skip && hist.pending) {
      hist.pending--;
      history.pushState({ bibliotheque: true }, '');
      hist.depth++;
    }
    return;
  }
  if (!hist.depth) return;
  hist.depth--;
  const dlg = $('#scanDialog');
  if (dlg.open) {
    scanViaBack = true;
    dlg.close();
    return;
  }
  const top = sheets.at(-1);
  if (top) {
    top._viaBack = true;
    closeTopSheet();
  }
});

// ---------------------------------------------------------------- fiche d'un livre
const INK = [[150, 232, 0], [340, 421, 120], [250, 84, 220], [90, 534, 300], [400, 176, 360], [260, 604, 420], [230, 330, 180]];
$('#inkG').innerHTML = INK.map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="0"/>`).join('');
let inkRaf = 0;
function playInk() {
  const circles = [...$('#inkG').children];
  circles.forEach((c) => c.setAttribute('r', '0'));
  const t0 = performance.now() - (reduced.matches ? 5000 : 0);
  cancelAnimationFrame(inkRaf);
  const tick = (now) => {
    let done = true;
    circles.forEach((c, i) => {
      const k = Math.max(0, Math.min(1, (now - t0 - 520 - INK[i][2]) / 1250));
      c.setAttribute('r', (720 * (1 - (1 - k) ** 3)).toFixed(1));
      if (k < 1) done = false;
    });
    if (!done) inkRaf = requestAnimationFrame(tick);
  };
  inkRaf = requestAnimationFrame(tick);
}

function coverUrl(b) {
  if (b.cover) return new URL(b.cover, location.href).href;
  const c = document.createElement('canvas');
  drawCover(c, b, 948, 1264);
  return c.toDataURL('image/jpeg', 0.9);
}

function seriesSentence(b) {
  if (!b.series) {
    if (b.copies > 1) {
      return state.canEdit
        ? `Album indépendant. Tu l’as en ${b.copies} exemplaires : un doublon à donner ou à échanger ?`
        : `Album indépendant, présent en ${b.copies} exemplaires.`;
    }
    return `Album indépendant, présent en un exemplaire dans ${ta()} bibliothèque.`;
  }
  const st = seriesStats().get(stripArticle(b.series)) || { count: 1, nums: new Set() };
  const owned = st.nums.size ? ` (${st.nums.size > 1 ? 'tomes' : 'tome'} ${ranges(st.nums)})` : '';
  let s = `${state.canEdit ? 'Tu possèdes' : 'La bibliothèque compte'} ${plural(st.count, 'album')} de ${b.series}${owned}.`;
  const miss = missingOf(st.nums);
  if (miss.length) s += ` Il ${state.canEdit ? 'te ' : ''}manque ${miss.length > 1 ? 'les tomes' : 'le tome'} ${ranges(miss)}.`;
  else if (st.nums.size > 1) s += ` Aucun trou jusqu’au tome ${Math.max(...st.nums)}.`;
  if (b.copies > 1) s += ` Ce tome-ci est en double : ${b.copies} exemplaires.`;
  return s;
}

function fillDetail(b, withPoster = true) {
  $('#dSub').textContent = b.series ? `${b.series} / Tome ${b.tome || '?'}` : 'One-shot';
  const title = $('#dTitle');
  title.textContent = b.title;
  title.classList.toggle('long', b.title.length > 26);
  $('#dMeta').textContent = [b.authors || 'Auteur inconnu', b.copies > 1 ? `${b.copies} exemplaires` : '1 exemplaire', b.isbn ? `ISBN ${b.isbn}` : '']
    .filter(Boolean).join(' / ');
  $('#dSyn').textContent = seriesSentence(b);
  $('#dCredit').textContent = b.note ? `Note perso : ${b.note}` : `Rangé dans ${ta()} bibliothèque.`;
  $('#detail [data-act="series"]').hidden = !b.series;
  if (withPoster) {
    const img = $('#posterImg');
    img.setAttribute('preserveAspectRatio', b.cover ? 'xMidYMid slice' : 'none');
    img.setAttribute('href', coverUrl(b));
  }
}

function openDetail(b) {
  if (sheets.length || !b) return;
  shelf.snap();
  state.detail = b;
  fillDetail(b);
  openSheet($('#detail'), shelf.activeCoverRect(), { onClose: () => { state.detail = null; } });
  playInk();
}

// ---------------------------------------------------------------- formulaire
function setCopies(n) {
  $('#f-copies').value = String(Math.max(1, n));
  $('#f-copies').textContent = String(Math.max(1, n));
}

function readForm() {
  const rawIsbn = $('#f-isbn').value.trim();
  return {
    title: $('#f-title').value.trim(),
    series: $('#f-series').value.trim(),
    tome: $('#f-tome').value.trim(),
    authors: $('#f-authors').value.trim(),
    copies: parseInt($('#f-copies').textContent, 10) || 1,
    note: $('#f-note').value.trim(),
    isbn: cleanIsbn(rawIsbn) || rawIsbn.replace(/[^0-9Xx]/g, ''),
    cover: state.formCover,
  };
}

let previewTimer = 0;
function drawPreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    const d = readForm();
    const c = $('#fPreview');
    if (c.offsetParent === null) return;
    drawCover(c, { ...d, title: d.title || 'Nouveau livre' }, 600, 800);
  }, 90);
}

function openForm(book = null, draft = {}, from = null) {
  if (!state.canEdit) return;
  state.editing = book;
  const d = book || { copies: 1, ...draft };
  $('#fTitle').textContent = book ? 'Modifier le livre' : 'Ajouter un livre';
  $('#fSub').textContent = book ? 'Fiche' : 'Nouveau livre';
  $('#f-isbn').value = d.isbn || '';
  $('#f-title').value = d.title || '';
  $('#f-series').value = d.series || '';
  $('#f-tome').value = d.tome || '';
  $('#f-authors').value = d.authors || '';
  $('#f-note').value = d.note || '';
  setCopies(d.copies || 1);
  $('#deleteBtn').hidden = !book;
  $('#isbnMsg').textContent = '';
  coverJob++; // annule une recherche de couverture d'un formulaire précédent
  setFormCover(d.cover || '');
  if (!book && d.isbn) autoCover(d.isbn);
  updateDupWarn();
  const sheet = $('#formSheet');
  sheet._from = () => (from && document.contains(from) && from.offsetParent ? from.getBoundingClientRect() : null);
  openSheet(sheet, sheet._from(), { riseDelay: 380 });
  drawPreview();
  sheet.querySelector('.f-grid').scrollTop = 0;
  if (!book && !d.title) setTimeout(() => $('#f-title').focus({ preventScroll: true }), reduced.matches ? 0 : 700);
}

function updateDupWarn() {
  const box = $('#dupWarn');
  const d = readForm();
  const same = findSimilar(d, state.editing?.id);
  if (!same.length) {
    box.hidden = true;
    return;
  }
  const adding = !state.editing;
  box.innerHTML = `<strong>${adding ? 'Attention, tu as déjà :' : 'Un livre identique existe déjà :'}</strong>
    <ul>${same.slice(0, 4).map((b) => `<li>
      <span>${esc(bookLabel(b))}${b.copies > 1 ? ` <b>(×${b.copies})</b>` : ''}</span>
      ${adding ? `<button type="button" class="btn-c lbl" data-act="plus" data-id="${esc(b.id)}">+1 exemplaire</button>` : ''}
    </li>`).join('')}</ul>`;
  box.hidden = false;
}

function onSubmit(e) {
  e.preventDefault();
  const d = readForm();
  if (!d.title) {
    $('#f-title').focus();
    toast('Le titre est obligatoire.');
    return;
  }
  if (state.editing) {
    run(state.store.update(state.editing.id, d));
    toast('Modifications enregistrées');
  } else {
    const same = findSimilar(d);
    if (same.length && !confirm(`Tu as déjà « ${bookLabel(same[0])} ».\n\nL'ajouter quand même comme un livre séparé ?\n(Pour noter un 2e exemplaire, annule et utilise « +1 exemplaire ».)`)) return;
    const { id, saved } = state.store.add(d);
    run(saved);
    toast(`« ${d.title} » ajouté à ta bibliothèque`);
    state.scan = null;
    state.filter = 'all';
    $('#q').value = '';
    state.focusId = id;
    render();
  }
  closeSheet($('#formSheet'), $('#formSheet')._from?.());
}

function addCopy(id) {
  const b = state.books.find((x) => x.id === id);
  if (!b || !state.canEdit) return;
  run(state.store.update(id, { copies: b.copies + 1 }));
  toast(`« ${b.title} » : ${b.copies + 1} exemplaires`);
  if (!$('#formSheet').hidden) closeSheet($('#formSheet'), $('#formSheet')._from?.());
}

function onDelete() {
  const b = state.editing;
  if (!b || !confirm(`Supprimer « ${bookLabel(b)} » de ta bibliothèque ?`)) return;
  run(state.store.remove(b.id));
  toast(`« ${b.title} » supprimé`);
  closeSheet($('#formSheet'), $('#formSheet')._from?.());
  if (!$('#detail').hidden) closeSheet($('#detail'), () => shelf.activeCoverRect());
}

async function dialogLookup() {
  const msg = $('#isbnMsg');
  const isbn = cleanIsbn($('#f-isbn').value);
  if (!isbn) {
    msg.textContent = 'ISBN invalide : 13 chiffres (souvent 978…), sous le code-barres.';
    return;
  }
  $('#f-isbn').value = isbn;
  updateDupWarn();
  autoCover(isbn);
  msg.textContent = 'Recherche du livre…';
  const info = await lookupIsbn(isbn);
  if ($('#f-isbn').value !== isbn) return; // l'ISBN a changé entre-temps
  if (!info) {
    msg.textContent = 'Livre introuvable en ligne : complète les champs à la main.';
    return;
  }
  const d = toDraft(info);
  $('#f-title').value = d.title;
  if (d.series) $('#f-series').value = d.series;
  if (d.tome) $('#f-tome').value = d.tome;
  if (d.authors) $('#f-authors').value = d.authors;
  msg.textContent = 'Trouvé ✓ Vérifie et corrige si besoin.';
  updateDupWarn();
  drawPreview();
}

// ---------------------------------------------------------------- couverture du formulaire
const NO_COVER = 'Pas de couverture : une illustration est dessinée à la place.';
function setFormCover(url, msg) {
  state.formCover = url || '';
  const img = $('#f-cover');
  img.hidden = !state.formCover;
  if (state.formCover) img.src = new URL(state.formCover, location.href).href;
  else img.removeAttribute('src');
  $('#coverRemove').hidden = !state.formCover;
  $('#coverMsg').textContent = msg ?? (state.formCover ? '' : NO_COVER);
  drawPreview();
}

// Après un scan (ou « Chercher »), on cherche la couverture en ligne, sans écraser celle déjà choisie.
let coverJob = 0;
async function autoCover(isbn) {
  if (!cleanIsbn(isbn) || state.formCover) return;
  const job = ++coverJob;
  $('#coverMsg').textContent = 'Recherche de la couverture…';
  const url = await findCover(isbn);
  if (job !== coverJob || $('#formSheet').hidden || state.formCover) return;
  setFormCover(url, url ? 'Couverture trouvée en ligne ✓' : 'Pas de couverture en ligne pour cet ISBN. Tu peux la prendre en photo.');
}

/** Photo de la couverture → petite image JPEG (environ 30 Ko), enregistrée avec le livre. */
async function photoToDataUrl(file, maxW = 360) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const k = Math.min(1, maxW / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.75);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------------------------------------------------------------- liste complète
function renderList() {
  const all = state.books;
  const dups = all.filter(isDup).length;
  const check = all.filter(isToCheck).length;
  if (state.listFilter === 'check' && (!check || !state.canEdit)) state.listFilter = 'all';
  const base = state.listFilter === 'dups' ? all.filter(isDup) : state.listFilter === 'check' ? all.filter(isToCheck) : all;
  const copies = all.reduce((s, b) => s + b.copies, 0);
  $('#lTitle').textContent = `${plural(all.length, 'livre')}${copies !== all.length ? `, ${copies} exemplaires` : ''}`;
  const tab = (f, label) => `<button class="lbl box${state.listFilter === f ? ' on' : ''}" type="button" data-lfilter="${f}">${label}</button>`;
  $('#lTabs').innerHTML = tab('all', `Tout (${all.length})`) + tab('dups', `Doublons (${dups})`) + (check && state.canEdit ? tab('check', `À vérifier (${check})`) : '');

  if (!base.length) {
    $('#lBody').innerHTML = `<p class="l-empty">${state.listFilter === 'dups' ? `Aucun doublon dans ${ta()} bibliothèque.` : 'Rien à vérifier.'}</p>`;
    return;
  }
  const stats = seriesStats();
  const x = (b) => (b.copies > 1 ? `<span class="x">×${b.copies}</span>` : '<span></span>');
  $('#lBody').innerHTML = `<div class="l-cols">${groupBooks(base).map((g) => {
    if (!g.series) {
      // Album seul : même présentation qu'une série (grand titre bleu), le tout cliquable.
      const b = g.items[0];
      const meta = `1 album${b.authors ? ` · ${esc(b.authors)}` : ''}`
        + (b.copies > 1 ? `<span class="miss"> · ×${b.copies} exemplaires</span>` : '');
      return `<section class="l-group l-solo"><button class="l-gh l-pick" type="button" data-id="${esc(b.id)}">
        <span class="l-h">${esc(b.title)}</span><span class="lbl">${meta}</span>${b.note ? `<span class="nt">${esc(b.note)}</span>` : ''}
      </button></section>`;
    }
    const st = stats.get(stripArticle(g.series));
    const authors = commonAuthors(g.items);
    const miss = st ? missingOf(st.nums) : [];
    const meta = `${plural(st?.count || g.items.length, 'album')}${authors ? ` · ${esc(authors)}` : ''}`
      + (miss.length ? `<span class="miss"> · Manque : ${ranges(miss)}</span>` : '');
    return `<section class="l-group"><header class="l-gh"><h3>${esc(g.series)}</h3><span class="lbl">${meta}</span></header>
      ${g.items.map((b) => `<button class="l-row" type="button" data-id="${esc(b.id)}">
        <span class="tn">${esc(b.tome || '-')}</span>
        <span><span class="ti">${esc(b.title)}</span>${b.authors && b.authors !== authors ? `<span class="au">${esc(b.authors)}</span>` : ''}${b.note ? `<span class="nt">${esc(b.note)}</span>` : ''}</span>${x(b)}
      </button>`).join('')}</section>`;
  }).join('')}</div>`;
}

function openList(from) {
  renderList();
  const sheet = $('#listSheet');
  sheet._from = () => (from && document.contains(from) && from.offsetParent ? from.getBoundingClientRect() : null);
  openSheet(sheet, sheet._from(), { riseDelay: 420 });
  $('#lBody').scrollTop = 0;
}

/** Amène un livre au centre de l'étagère (en retirant recherche et filtre s'il le faut). */
function focusBook(id) {
  if (!shelf.goToId(id)) {
    $('#q').value = '';
    state.scan = null;
    state.filter = 'all';
    state.focusId = id;
    render();
  }
}

// ---------------------------------------------------------------- menu
function openMenu() {
  const m = $('#menu');
  if (!m.hidden) return;
  m.hidden = false;
  $('#burger').classList.add('on');
  $('#burger').setAttribute('aria-expanded', 'true');
  m.animate([{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: dur(520), easing: 'cubic-bezier(.2,.8,.2,1)' });
}
function closeMenu() {
  const m = $('#menu');
  if (m.hidden || m._closing) return;
  m._closing = true;
  $('#burger').classList.remove('on');
  $('#burger').setAttribute('aria-expanded', 'false');
  const a = m.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 100% 0)' }], { duration: dur(380), easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
  a.onfinish = () => {
    m.hidden = true;
    m._closing = false;
    a.cancel();
  };
}

// ================================================================ scan depuis la recherche
async function withScanner(fn) {
  document.documentElement.classList.add('native');
  scanViaBack = false;
  histPush();
  try {
    return await fn();
  } finally {
    document.documentElement.classList.remove('native');
    if (scanViaBack) scanViaBack = false;
    else histPop();
  }
}

async function scanFromSearch() {
  const isbn = await withScanner(scanIsbn);
  if (!isbn) return;
  state.filter = 'all';
  const owned = state.books.filter((b) => cleanIsbn(b.isbn) === isbn);
  $('#q').value = '';
  if (owned.length) {
    state.scan = { isbn, status: 'done', info: null, owned };
    render();
    return;
  }
  state.scan = { isbn, status: 'loading', info: null, owned: [] };
  render();
  if (state.canEdit) findCover(isbn); // prépare la couverture pour « + Ajouter ce livre »
  const info = await lookupIsbn(isbn);
  if (state.scan?.isbn !== isbn) return; // une autre recherche a été lancée
  state.scan = { isbn, status: 'done', info, owned: [] };
  if (info) {
    const d = toDraft(info);
    $('#q').value = [d.series, d.tome, d.title].filter(Boolean).join(' ');
  }
  render();
}

function addFromSearch(from) {
  const scan = state.scan;
  if (scan?.info) openForm(null, { ...toDraft(scan.info), isbn: scan.isbn }, from);
  else if (scan) openForm(null, { isbn: scan.isbn, title: $('#q').value.trim() }, from);
  else openForm(null, { title: $('#q').value.trim() }, from);
}

// ================================================================ import / export
function exportJson() {
  const books = state.books.map(cleanBook);
  const data = { format: 'bibliotheque-v1', exportedAt: new Date().toISOString(), books };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bibliotheque-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function importBooks(data) {
  if (!state.canEdit) return;
  const list = Array.isArray(data) ? data : data?.books;
  if (!Array.isArray(list)) {
    toast('Fichier non reconnu.');
    return;
  }
  const incoming = list.map(cleanBook).filter((b) => b.title);
  const keyOf = (b) => [stripArticle(b.series), norm(b.tome), stripArticle(b.title)].join('|');
  const have = new Set(state.books.map(keyOf));
  const fresh = incoming.filter((b) => !have.has(keyOf(b)));
  const skipped = incoming.length - fresh.length;
  if (!fresh.length) {
    toast('Tous ces livres sont déjà dans ta bibliothèque.');
    return;
  }
  if (!confirm(`Importer ${plural(fresh.length, 'livre')} ?${skipped ? `\n(${plural(skipped, 'livre')} déjà présent${skipped > 1 ? 's' : ''} ser${skipped > 1 ? 'ont' : 'a'} ignoré${skipped > 1 ? 's' : ''}.)` : ''}`)) return;
  toast('Import en cours…');
  try {
    await state.store.addMany(fresh);
    toast(`${plural(fresh.length, 'livre')} importé${fresh.length > 1 ? 's' : ''} ✓`);
  } catch (err) {
    console.error(err);
    toast(`Import impossible : ${err?.code || err?.message || err}`);
  }
}

let seedChecked = false;
async function checkSeed() {
  if (seedChecked) return;
  seedChecked = true;
  try {
    const r = await fetch('bibliotheque-initiale.json', { cache: 'no-store' });
    if (!r.ok) return;
    const data = await r.json();
    if (Array.isArray(data?.books) && data.books.length) {
      state.seed = data.books;
      render();
    }
  } catch { /* pas de liste de départ sur ce serveur */ }
}

// ================================================================ événements
function bindUI() {
  const q = $('#q');
  q.addEventListener('input', () => {
    state.scan = null;
    if (q.value.trim()) state.filter = 'all';
    render();
  });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (q.value || state.scan) {
        q.value = '';
        state.scan = null;
        render();
      } else q.blur();
    }
    if (e.key === 'Enter') q.blur(); // ferme le clavier sur mobile, et les flèches reparcourent l'étagère
  });
  $('#clearQ').addEventListener('click', () => {
    q.value = '';
    state.scan = null;
    render();
    q.focus();
  });
  $('#scanBtn').addEventListener('click', scanFromSearch);
  $('#burger').addEventListener('click', () => ($('#menu').hidden ? openMenu() : closeMenu()));

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!$('#menu').hidden && !t.closest('#menu, #burger')) closeMenu();

    const add = t.closest('[data-add]');
    if (add) {
      openForm(null, {}, add);
      return;
    }
    const filt = t.closest('[data-filter]');
    if (filt) {
      setFilter(filt.dataset.filter);
      closeMenu();
      return;
    }
    const sh = t.closest('[data-sheet="list"]');
    if (sh) {
      openList(sh.offsetParent ? sh : $('#burger'));
      return;
    }
    const lf = t.closest('[data-lfilter]');
    if (lf) {
      state.listFilter = lf.dataset.lfilter;
      renderList();
      return;
    }
    const row = t.closest('.l-row, .l-pick');
    if (row) {
      focusBook(row.dataset.id);
      closeSheet($('#listSheet'), $('#listSheet')._from?.());
      return;
    }
    const close = t.closest('[data-close]');
    if (close && close.closest('.sheet')) {
      const sheet = close.closest('.sheet');
      if (sheet.id === 'detail') closeSheet(sheet, () => shelf.activeCoverRect());
      else closeSheet(sheet, sheet._from?.());
      return;
    }
    const el = t.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'add-from-search') addFromSearch(el);
    else if (act === 'clear-filter') setFilter(state.filter);
    else if (act === 'import') $('#importFile').click();
    else if (act === 'seed' && state.seed) {
      closeMenu();
      importBooks(state.seed);
    } else if (act === 'export') {
      closeMenu();
      exportJson();
    } else if (act === 'plus') addCopy(el.dataset.id);
    else if (act === 'edit' && state.detail) openForm(state.detail, {}, el);
    else if (act === 'copy' && state.detail) addCopy(state.detail.id);
    else if (act === 'series' && state.detail) {
      const s = state.detail.series;
      closeSheet($('#detail'), () => shelf.activeCoverRect());
      q.value = s;
      state.scan = null;
      state.filter = 'all';
      render();
    }
  });

  // Fenêtre de scan
  const scanDlg = $('#scanDialog');
  scanDlg.querySelector('[data-close]').addEventListener('click', () => scanDlg.close());
  scanDlg.addEventListener('click', (e) => { if (e.target === scanDlg) scanDlg.close(); });

  // Formulaire
  $('#bookForm').addEventListener('submit', onSubmit);
  $('#bookForm').addEventListener('input', (e) => {
    if (e.target.id !== 'f-note') updateDupWarn();
    drawPreview();
  });
  $('#copiesMinus').addEventListener('click', () => setCopies((parseInt($('#f-copies').textContent, 10) || 1) - 1));
  $('#copiesPlus').addEventListener('click', () => setCopies((parseInt($('#f-copies').textContent, 10) || 1) + 1));
  $('#deleteBtn').addEventListener('click', onDelete);
  $('#isbnLookup').addEventListener('click', dialogLookup);
  $('#f-isbn').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      dialogLookup();
    }
  });
  $('#coverFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    coverJob++; // une photo l'emporte sur une recherche en cours
    $('#coverMsg').textContent = 'Préparation de la photo…';
    try {
      setFormCover(await photoToDataUrl(file), 'Photo ajoutée ✓');
    } catch {
      $('#coverMsg').textContent = 'Image illisible : essaie une autre photo.';
    }
  });
  $('#coverRemove').addEventListener('click', () => {
    coverJob++;
    setFormCover('', 'Couverture retirée : une illustration sera dessinée à la place.');
  });
  $('#dlgScan').addEventListener('click', async () => {
    const isbn = await withScanner(scanIsbn);
    if (!isbn) return;
    $('#f-isbn').value = isbn;
    dialogLookup();
  });

  // Import
  $('#importFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    closeMenu();
    if (!file) return;
    try {
      await importBooks(JSON.parse(await file.text()));
    } catch {
      toast('Ce fichier n’est pas un JSON valide.');
    }
  });

  // Clavier
  document.addEventListener('keydown', (e) => {
    if ($('#scanDialog').open) return;
    if (e.key === 'Escape') {
      if (!$('#menu').hidden) {
        closeMenu();
        return;
      }
      if (sheets.length) {
        e.preventDefault();
        closeTopSheet();
        return;
      }
    }
    if (sheets.length || !$('#menu').hidden || $('#hero').hidden) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      shelf.step(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      shelf.step(1);
    } else if (e.key === 'Enter' && !e.target.closest?.('button, a')) {
      openDetail(shelf.activeBook());
    } else if (e.key === '/') {
      e.preventDefault();
      q.focus();
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      q.focus(); // la lettre tapée part directement dans la recherche
    }
  });

  // Curseur : état « bouton » ou « texte »
  if (fine.matches) {
    const c = $('#cursor');
    window.addEventListener('pointerover', (e) => {
      const t = e.target;
      const text = t.closest?.('input, textarea');
      const btn = !text && t.closest?.('button, a, label, .timeline, [data-act]');
      c.classList.toggle('text', Boolean(text));
      c.classList.toggle('btn', Boolean(btn));
    });
  }
}

// ================================================================ données
function savedPos() {
  try { return localStorage.getItem(POS_KEY); } catch { return null; }
}

function useStore(store) {
  state.unsubscribe?.();
  state.store = store;
  state.waiting = true;
  state.books = [];
  showHero();
  render();
  let first = true;
  state.unsubscribe = store.subscribe((list, meta) => {
    state.books = prep(list);
    state.waiting = Boolean(meta?.fromCache) && list.length === 0;
    if (!state.books.length && !state.waiting) checkSeed();
    if (first && state.books.length) {
      state.focusId = savedPos();
      first = false;
    }
    $('#mode').textContent = state.local ? 'Mode local' : meta?.fromCache ? 'Hors ligne' : '';
    refreshDatalists();
    render();
  }, (err) => {
    console.error(err);
    showBanner(err?.code === 'permission-denied'
      ? 'Firestore refuse l’accès : vérifie les règles de sécurité (voir schoonjans-library/CONFIGURATION.md).'
      : `Erreur de synchronisation : ${esc(err?.message || err)}`);
  });
}

function showGate(text) {
  $('#gate').hidden = false;
  $('#hero').hidden = true;
  $('#gateText').textContent = text;
}
function showHero() {
  $('#gate').hidden = true;
  $('#hero').hidden = false;
  shelf.remeasure();
}

function signinError(e) {
  switch (e?.code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return '';
    case 'auth/unauthorized-domain':
      return 'Ce domaine n’est pas autorisé : ajoute-le dans Firebase › Authentication › Paramètres › Domaines autorisés.';
    case 'auth/operation-not-allowed':
      return 'La connexion Google n’est pas activée dans Firebase › Authentication.';
    default:
      return `Connexion impossible (${e?.code || e?.message || e}).`;
  }
}

/** Les illustrations sont dessinées avec les polices du site : on attend qu'elles soient là (au plus 2,5 s). */
// Une vraie couverture vient d'arriver : on redessine les faces (une fois par salve).
let coverTimer = 0;
document.addEventListener('livres:cover', () => {
  clearTimeout(coverTimer);
  coverTimer = setTimeout(() => {
    shelf.refreshArt();
    drawPreview();
  }, 60);
});

async function fontsReady() {
  if (!document.fonts?.load) return;
  const load = Promise.all([
    ...['Luckiest Guy', 'Bangers', 'Lilita One', 'Bowlby One SC', 'Patrick Hand SC']
      .map((f) => document.fonts.load(`400 40px "${f}"`, 'AZ')),
    document.fonts.load('700 20px "Inter Tight"', 'AZ'),
  ]).catch(() => {});
  await Promise.race([load, new Promise((r) => { setTimeout(r, 2500); })]);
  load.then(() => shelf.refreshArt());
}

async function main() {
  bindUI();
  // Révélation des textes de l'accueil
  $$('#gate .mi').forEach((mi, i) => mi.animate([{ transform: 'translateY(110%)' }, { transform: 'translateY(0)' }],
    { duration: dur(900), delay: reduced.matches ? 0 : 120 + i * 75, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }));
  await fontsReady();

  useGoogleKey(firebaseConfig?.apiKey);
  if (!firebaseConfig) {
    state.local = true;
    setCanEdit(true);
    $('#account').textContent = 'Mode local : ta liste n’est enregistrée que dans ce navigateur. Pour la retrouver sur ton téléphone et ton PC, configure Firebase (voir schoonjans-library/CONFIGURATION.md).';
    useStore(createLocalStore());
    return;
  }

  showGate('Chargement…');
  let fb;
  try {
    fb = await initFirebase(firebaseConfig);
  } catch (err) {
    console.error(err);
    showGate('Impossible de charger la bibliothèque. Vérifie ta connexion internet puis recharge la page.');
    return;
  }

  // Tout le monde voit la bibliothèque, sans compte. Se connecter ne sert qu'à la modifier.
  setCanEdit(false);
  renderAccount(fb, null, false);
  useStore(fb.store);

  let current = null;
  fb.onUser(async (user) => {
    current = user;
    const editor = user ? await fb.isEditor(user) : false;
    if (current !== user) return; // une autre connexion est arrivée entre-temps
    setCanEdit(editor);
    renderAccount(fb, user, editor);
    if (state.detail && !$('#detail').hidden) fillDetail(state.detail, false);
    render();
  });
}

/** Bas du menu : se connecter (pour les éditeurs), ou le compte connecté. */
function renderAccount(fb, user, editor) {
  const acc = $('#account');
  if (!user) {
    acc.innerHTML = '<button class="lbl" type="button" id="signinBtn">Se connecter pour modifier</button>';
    $('#signinBtn').addEventListener('click', async () => {
      closeMenu();
      try {
        await fb.signIn();
      } catch (err) {
        const msg = signinError(err);
        if (msg) showBanner(esc(msg));
      }
    });
    return;
  }
  acc.innerHTML = `Connecté : ${esc(user.email || user.displayName || '')}<br>`
    + (editor ? '' : 'Ce compte ne peut pas modifier la liste.<br>')
    + '<button class="lbl" type="button" id="signoutBtn">Se déconnecter</button>';
  $('#signoutBtn').addEventListener('click', () => {
    closeMenu();
    fb.signOut();
  });
}

main();
