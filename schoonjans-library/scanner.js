// Lecture du code-barres (ISBN) avec la caméra, et recherche du livre dans les bases en ligne.

const DETECTOR_URL = 'https://cdn.jsdelivr.net/npm/barcode-detector@3.2.6/ponyfill/+esm';

/** Renvoie un ISBN-13 (chiffres seuls) ou '' si la saisie n'en est pas un. */
export function cleanIsbn(raw) {
  let s = String(raw || '').toUpperCase().replace(/[^0-9X]/g, '');
  if (s.length === 10) s = isbn10to13(s);
  return /^\d{13}$/.test(s) ? s : '';
}

function isbn10to13(s) {
  const core = '978' + s.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 ? 3 : 1);
  return core + ((10 - (sum % 10)) % 10);
}

let detectorPromise = null;
function getDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      if ('BarcodeDetector' in window) {
        try {
          const formats = await window.BarcodeDetector.getSupportedFormats();
          if (formats.includes('ean_13')) return new window.BarcodeDetector({ formats: ['ean_13'] });
        } catch { /* on passe au polyfill */ }
      }
      const mod = await import(DETECTOR_URL);
      return new mod.BarcodeDetector({ formats: ['ean_13'] });
    })();
    detectorPromise.catch(() => { detectorPromise = null; });
  }
  return detectorPromise;
}

/**
 * Ouvre la fenêtre de scan et résout avec l'ISBN lu, ou null si on ferme la fenêtre.
 */
export function scanIsbn() {
  const dlg = document.getElementById('scanDialog');
  const video = dlg.querySelector('video');
  const msg = dlg.querySelector('.scan-msg');

  return new Promise((resolve) => {
    let stream = null;
    let done = false;
    let timer = 0;

    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
      dlg.removeEventListener('close', onClose);
      if (dlg.open) dlg.close();
      resolve(value);
    };
    const onClose = () => finish(null);
    dlg.addEventListener('close', onClose);

    msg.textContent = 'Ouverture de la caméra…';
    dlg.showModal();

    if (!navigator.mediaDevices?.getUserMedia) {
      msg.textContent = "La caméra n'est pas accessible sur cette page (il faut https). Tape l'ISBN à la main.";
      return;
    }

    (async () => {
      try {
        const [s, detector] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          }),
          getDetector(),
        ]);
        stream = s;
        if (done) { s.getTracks().forEach((t) => t.stop()); return; }
        video.srcObject = s;
        await video.play();
        msg.textContent = 'Vise le code-barres au dos du livre.';

        const tick = async () => {
          if (done) return;
          try {
            if (video.readyState >= 2) {
              const codes = await detector.detect(video);
              const isbn = codes.map((c) => cleanIsbn(c.rawValue)).find((v) => /^97[89]/.test(v));
              if (isbn) {
                navigator.vibrate?.(80);
                finish(isbn);
                return;
              }
            }
          } catch { /* image pas encore prête */ }
          timer = setTimeout(tick, 160);
        };
        tick();
      } catch (e) {
        if (done) return;
        msg.textContent = e?.name === 'NotAllowedError'
          ? "Accès à la caméra refusé. Autorise-le dans le navigateur, ou tape l'ISBN à la main."
          : "Impossible d'utiliser la caméra ici. Tape l'ISBN à la main.";
      }
    })();
  });
}

// ---------------------------------------------------------------- recherche ISBN
// 1. BnF (dépôt légal : la meilleure source pour les BD francophones), 2. Google Books, 3. Open Library.
async function fromBnf(isbn) {
  const query = encodeURIComponent(`bib.isbn all "${isbn}"`);
  const r = await fetch(`https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&query=${query}&recordSchema=dublincore&maximumRecords=1`);
  if (!r.ok) return null;
  const doc = new DOMParser().parseFromString(await r.text(), 'application/xml');
  const dc = (tag) => [...doc.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', tag)].map((e) => e.textContent.trim());
  const rawTitle = dc('title')[0];
  if (!rawTitle) return null;

  // « Blacksad. 6, Alors, tout tombe. Première partie / scénario … » → série, tome, titre
  const t = rawTitle.split(' / ')[0].trim();
  let series = '';
  let tome = '';
  let title = t.replace(/\s+:\s+/, ' - ').replace(/\.\s+/g, ' - ');
  const m = t.match(/^(.+?)\.\s*(?:tome\s*|t\.\s*|vol\.\s*)?(\d+)\s*(?:[,:.]\s*(.*))?$/i);
  if (m) {
    series = m[1].trim();
    tome = String(parseInt(m[2], 10));
    title = (m[3] || '').trim().replace(/\.\s+/g, ' - ') || `${series} ${tome}`;
  }
  // « Díaz Canales, Juan (1972-....). Auteur du texte » → « Juan Díaz Canales » (+ dessinateurs, sans traducteurs…)
  const contributors = dc('contributor').filter((c) => /illustr|dessin|scénar|auteur/i.test(c));
  const authors = [...dc('creator'), ...contributors]
    .map((c) => c.replace(/\s*\([^)]*\)/g, '').split('. ')[0].trim())
    .map((c) => (c.includes(', ') ? c.split(', ').reverse().join(' ') : c))
    .filter(Boolean);
  return { title, subtitle: '', series, tome, authors: [...new Set(authors)].join(', ') };
}

// Google Books : sans clé, le quota partagé est souvent épuisé (erreur 429). On essaie donc d'abord
// avec la clé du projet Firebase (si l'API « Books » y est activée, voir CONFIGURATION.md), puis sans.
let googleKey = '';
export function useGoogleKey(key) {
  googleKey = key || '';
}
async function googleBooks(path) {
  const sep = path.includes('?') ? '&' : '?';
  for (const key of googleKey ? [googleKey, ''] : ['']) {
    try {
      const r = await fetch(`https://www.googleapis.com/books/v1/${path}${key ? `${sep}key=${encodeURIComponent(key)}` : ''}`);
      if (r.ok) return await r.json();
    } catch { /* essai suivant */ }
  }
  return null;
}

async function fromGoogleBooks(isbn) {
  const v = (await googleBooks(`volumes?q=isbn:${isbn}&maxResults=1`))?.items?.[0]?.volumeInfo;
  if (!v?.title) return null;
  return { title: v.title, subtitle: v.subtitle || '', authors: (v.authors || []).join(', ') };
}

async function fromOpenLibrary(isbn) {
  const r = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`);
  if (!r.ok) return null;
  const v = (await r.json())[`ISBN:${isbn}`];
  if (!v?.title) return null;
  return { title: v.title, subtitle: v.subtitle || '', authors: (v.authors || []).map((a) => a.name).join(', ') };
}

/** Cherche titre et auteurs d'un ISBN. Résout avec null si rien n'est trouvé. */
export async function lookupIsbn(isbn) {
  for (const source of [fromBnf, fromGoogleBooks, fromOpenLibrary]) {
    try {
      const info = await source(isbn);
      if (info) return info;
    } catch { /* source suivante */ }
  }
  return null;
}

// ---------------------------------------------------------------- couverture par ISBN
/** Résout avec l'adresse si l'image se charge et n'est pas une vignette vide, sinon avec ''. */
function imageOk(url) {
  return new Promise((resolve) => {
    const img = new Image();
    const t = setTimeout(() => resolve(''), 12000);
    img.onload = () => {
      clearTimeout(t);
      resolve(img.naturalWidth >= 80 && img.naturalHeight >= 100 ? url : '');
    };
    img.onerror = () => {
      clearTimeout(t);
      resolve('');
    };
    img.src = url;
  });
}

async function googleCover(isbn) {
  const item = (await googleBooks(`volumes?q=isbn:${isbn}&maxResults=1`))?.items?.[0];
  if (!item) return '';
  // La fiche complète du volume donne souvent des images plus grandes que la recherche.
  const full = await googleBooks(`volumes/${encodeURIComponent(item.id)}?fields=volumeInfo/imageLinks`);
  const links = { ...(item.volumeInfo?.imageLinks || {}), ...(full?.volumeInfo?.imageLinks || {}) };
  const url = links.extraLarge || links.large || links.medium || links.small || links.thumbnail || links.smallThumbnail;
  return url ? url.replace(/^http:/, 'https:').replace(/&edge=curl/, '') : '';
}

/**
 * Cherche la couverture d'un ISBN (Google Books, puis Open Library).
 * Résout avec l'adresse de l'image, ou '' si aucune source n'en a.
 */
const coverCache = new Map(); // ISBN → promesse : un scan puis l'ouverture du formulaire ne cherchent qu'une fois
export function findCover(raw) {
  const isbn = cleanIsbn(raw);
  if (!isbn) return Promise.resolve('');
  if (!coverCache.has(isbn)) {
    coverCache.set(isbn, (async () => {
      try {
        const g = await googleCover(isbn);
        if (g && await imageOk(g)) return g;
      } catch { /* source suivante */ }
      return imageOk(`https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`);
    })());
  }
  return coverCache.get(isbn);
}

/**
 * Transforme « Blacksad - Tome 6 - Alors, tout tombe » en { series, tome, title }.
 */
export function toDraft(info) {
  if (info.series) return { title: info.title, series: info.series, tome: info.tome || '', authors: info.authors || '' };
  let title = (info.title || '').trim();
  const sub = (info.subtitle || '').trim();
  let series = '';
  let tome = '';
  const full = sub ? `${title} - ${sub}` : title;
  const m = full.match(/^(.*?)[\s,.:;\-–—(]+(?:tome|t\.|t|vol\.?|volume|livre|épisode|episode|n°)\s*(\d+)\b\)?[\s,.:;\-–—)]*(.*)$/i);
  if (m && m[1].trim()) {
    series = m[1].trim();
    tome = String(parseInt(m[2], 10));
    title = m[3].trim() || `${series} ${tome}`;
  } else if (sub) {
    title = `${title} - ${sub}`;
  }
  return { title, series, tome, authors: info.authors || '' };
}
