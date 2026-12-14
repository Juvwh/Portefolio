// Couvertures et tranches dessinées pour chaque album, façon bande dessinée franco-belge :
// ligne claire (aplats + contour noir), logo de série en lettres épaisses, pastille du tome,
// cartouche du titre, bulles et onomatopées. Tous les tomes d'une série partagent palette, décor et logo.

const INK = '#17130F';
const PAPER = '#FFF8E6';
const YELLOW = '#FFD93D';
const TAU = Math.PI * 2;
const SANS = '"Inter Tight", system-ui, sans-serif';
const LETTER = '"Patrick Hand SC", "Comic Sans MS", cursive';
const LOGO_FONTS = ['"Luckiest Guy"', '"Bangers"', '"Lilita One"', '"Bowlby One SC"'];
const SKIN = ['#F6C9A3', '#EDB48A', '#C98B5E', '#F3D2B5', '#A8714A'];
const HAIR = ['#2B1D14', '#D8A23A', '#B9422A', '#141414', '#7A4B2A', '#9C9C9C'];
const SAYS = ['?!', '!!', 'Hé !', 'Ça alors !', 'Mince !', 'Hein ?', 'En route !', '…', 'Vite !', 'Oh !'];
const WORDS = ['BAM !', 'VLAN !', 'PAF !', 'BOUM !', 'ZIP !', 'CRAC !', 'SPLASH !', 'WOUF !'];

const PALETTES = [
  { sky: '#7CC7EC', sky2: '#E4F4F8', ground: '#78B856', ground2: '#3F8A3C', accent: '#E5392B', logo: YELLOW, shadow: '#C42A20', spine: YELLOW, spineText: '#E5392B' },
  { sky: '#22305E', sky2: '#4C5E98', ground: '#3C3A5A', ground2: '#1F1E33', accent: '#F3C440', logo: '#FFFFFF', shadow: '#E5392B', spine: '#22305E', spineText: '#FFFFFF' },
  { sky: '#F4A94A', sky2: '#FCE2A2', ground: '#D07A41', ground2: '#93461F', accent: '#2C6AB1', logo: '#FFFFFF', shadow: '#2C6AB1', spine: '#E1612C', spineText: '#FFFFFF' },
  { sky: '#A9DDF0', sky2: '#F2FAFC', ground: '#2E80BD', ground2: '#1C5A8E', accent: '#F29A2E', logo: '#E5392B', shadow: YELLOW, spine: '#2E80BD', spineText: YELLOW },
  { sky: '#F2DFB4', sky2: '#FFF4DA', ground: '#A7713F', ground2: '#6C4424', accent: '#2F8A5A', logo: '#2F8A5A', shadow: '#F2B630', spine: '#F2DFB4', spineText: '#2F8A5A' },
  { sky: '#E0473A', sky2: '#F59A55', ground: '#5A3A32', ground2: '#2E1E1A', accent: '#2C6AB1', logo: YELLOW, shadow: INK, spine: '#E0473A', spineText: YELLOW },
  { sky: '#B4A2E2', sky2: '#F3DDF1', ground: '#5D4C93', ground2: '#3A2E68', accent: '#F27BA4', logo: '#FFFFFF', shadow: '#5D4C93', spine: '#7C66C4', spineText: '#FFFFFF' },
  { sky: '#CDEBC4', sky2: '#F6FCEF', ground: '#4F9C5F', ground2: '#2D6A3E', accent: '#EFA23A', logo: '#F15A38', shadow: '#1F4A2C', spine: '#4F9C5F', spineText: '#FFE7A0' },
  { sky: '#9AA8B8', sky2: '#E1E7EE', ground: '#4A5663', ground2: '#2A323A', accent: '#E5392B', logo: '#F4F4F4', shadow: '#E5392B', spine: '#2A323A', spineText: '#F4F4F4' },
  { sky: '#FFE3A3', sky2: '#FFF7E0', ground: '#F08A2E', ground2: '#B65A17', accent: '#2C6AB1', logo: '#2C6AB1', shadow: YELLOW, spine: '#F08A2E', spineText: '#FFFFFF' },
];

// ---------------------------------------------------------------- hasard reproductible
export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const key = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/^(le|la|les|l'|un|une|des|the)\s*/, '').trim();
const pick = (arr, n) => arr[n % arr.length];

/** Palette, décor, police du logo et personnage d'une BD (identiques pour toute une série). */
export function identity(book) {
  const sh = hash(key(book.series || book.title));
  const pal = pick(PALETTES, sh);
  return {
    pal,
    scene: pick(SCENES, sh >>> 5),
    font: pick(LOGO_FONTS, sh >>> 11),
    seed: sh,
    tilt: ((((sh >>> 15) % 100) / 100) - 0.5) * 0.07,
    hero: {
      skin: pick(SKIN, sh >>> 13),
      hair: pick(HAIR, sh >>> 17),
      shirt: pal.accent === YELLOW ? '#E5392B' : pal.accent,
      pants: '#2D3753',
      shoes: INK,
      hat: '#7A4B2A',
    },
    variant: rng(hash(`${book.tome}|${book.title}`))(),
  };
}

// ---------------------------------------------------------------- couleurs
function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, t) {
  const x = rgb(a);
  const y = rgb(b);
  const c = x.map((v, i) => Math.round(v + (y[i] - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
const lum = (hex) => {
  const [r, g, b] = rgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

// ---------------------------------------------------------------- outils de dessin (ligne claire)
function line(g, lw) {
  g.lineWidth = lw;
  g.strokeStyle = INK;
  g.lineJoin = 'round';
  g.lineCap = 'round';
}
/** Remplit le chemin courant puis trace son contour noir. */
function fs(g, fill, lw) {
  g.fillStyle = fill;
  g.fill();
  line(g, lw);
  g.stroke();
}
function circle(g, x, y, r, fill, lw) {
  g.beginPath();
  g.arc(x, y, Math.max(0.1, r), 0, TAU);
  fs(g, fill, lw);
}
/** Trait épais avec contour (bras, jambes, poteaux…). */
function limb(g, pts, w, color, lw) {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.lineWidth = w + 2 * lw;
  g.stroke();
  g.strokeStyle = color;
  g.lineWidth = w;
  g.stroke();
}
function sky(g, W, H, top, bottom, y1) {
  const gr = g.createLinearGradient(0, 0, 0, y1);
  gr.addColorStop(0, top);
  gr.addColorStop(1, bottom);
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
}
/** Trame de points d'imprimerie (points Ben-Day). */
function benday(g, x, y, w, h, pitch, color, alpha) {
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.beginPath();
  const r = pitch * 0.24;
  for (let j = 0, yy = y; yy < y + h + pitch; j++, yy += pitch * 0.866) {
    for (let xx = x + (j % 2 ? pitch / 2 : 0); xx < x + w + pitch; xx += pitch) {
      g.moveTo(xx + r, yy);
      g.arc(xx, yy, r, 0, TAU);
    }
  }
  g.fill();
  g.restore();
}
/** Nuage (contour extérieur seulement : on trace d'abord, on remplit ensuite). */
function cloud(g, x, y, s, lw, fill = '#FFFFFF') {
  const blobs = [[0, 0, 1], [0.95, 0.2, 0.72], [-0.95, 0.22, 0.68], [0.4, -0.5, 0.72], [-0.4, -0.38, 0.6]];
  const path = () => {
    g.beginPath();
    for (const [dx, dy, r] of blobs) {
      g.moveTo(x + dx * s + r * s, y + dy * s);
      g.arc(x + dx * s, y + dy * s, r * s, 0, TAU);
    }
  };
  path();
  line(g, lw * 2);
  g.stroke();
  path();
  g.fillStyle = fill;
  g.fill();
}
function sun(g, x, y, r, lw, fill = YELLOW) {
  line(g, lw);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    g.beginPath();
    g.moveTo(x + Math.cos(a) * r * 1.25, y + Math.sin(a) * r * 1.25);
    g.lineTo(x + Math.cos(a) * r * 1.6, y + Math.sin(a) * r * 1.6);
    g.stroke();
  }
  circle(g, x, y, r, fill, lw);
}
function hill(g, W, H, base, amp, freq, ph, fill, lw) {
  g.beginPath();
  g.moveTo(-lw * 3, H + lw * 3);
  for (let x = -lw * 3; x <= W + lw * 3; x += W / 48) g.lineTo(x, base - Math.sin((x / W) * Math.PI * freq + ph) * amp);
  g.lineTo(W + lw * 3, H + lw * 3);
  g.closePath();
  fs(g, fill, lw);
}
function tree(g, x, gy, h, lw, leaf) {
  g.beginPath();
  g.rect(x - h * 0.06, gy - h * 0.5, h * 0.12, h * 0.5);
  fs(g, '#7A4B2A', lw);
  cloud(g, x, gy - h * 0.7, h * 0.22, lw, leaf);
}
function pine(g, x, gy, h, lw, fill) {
  g.beginPath();
  g.rect(x - h * 0.04, gy - h * 0.18, h * 0.08, h * 0.18);
  fs(g, '#6B4226', lw);
  for (let i = 0; i < 3; i++) {
    const top = gy - h * (1 - i * 0.22);
    const w = h * (0.2 + i * 0.07);
    g.beginPath();
    g.moveTo(x, top);
    g.lineTo(x + w, top + h * 0.38);
    g.lineTo(x - w, top + h * 0.38);
    g.closePath();
    fs(g, fill, lw);
  }
}
function birds(g, x, y, s, n, R, lw) {
  line(g, lw * 0.9);
  for (let i = 0; i < n; i++) {
    const bx = x + (R() - 0.5) * s * 6;
    const by = y + (R() - 0.5) * s * 2.5;
    g.beginPath();
    g.moveTo(bx - s, by);
    g.quadraticCurveTo(bx - s * 0.5, by - s * 0.6, bx, by);
    g.quadraticCurveTo(bx + s * 0.5, by - s * 0.6, bx + s, by);
    g.stroke();
  }
}
function stars(g, W, h, R, lw) {
  g.fillStyle = '#FFF6C8';
  for (let i = 0; i < 60; i++) {
    g.beginPath();
    g.arc(R() * W, R() * h, W * (0.002 + R() * 0.004), 0, TAU);
    g.fill();
  }
  for (let i = 0; i < 6; i++) {
    const x = R() * W;
    const y = R() * h;
    const s = W * (0.012 + R() * 0.01);
    g.beginPath();
    g.moveTo(x, y - s);
    g.quadraticCurveTo(x, y, x + s, y);
    g.quadraticCurveTo(x, y, x, y + s);
    g.quadraticCurveTo(x, y, x - s, y);
    g.quadraticCurveTo(x, y, x, y - s);
    fs(g, YELLOW, lw * 0.6);
  }
}

/** Tête de personnage « gros nez », de profil (dir = 1 : regarde vers la droite). */
function head(g, x, y, r, c, lw, dir = 1) {
  g.save();
  g.translate(x, y);
  g.scale(dir, 1);
  circle(g, 0, 0, r, c.skin, lw);
  g.beginPath();
  g.arc(0, 0, r, Math.PI * 0.9, Math.PI * 1.82);
  g.quadraticCurveTo(-r * 0.05, -r * 0.3, -r * 0.98, r * 0.18);
  g.closePath();
  fs(g, c.hair, lw);
  g.beginPath();
  g.ellipse(-r * 0.22, r * 0.12, r * 0.2, r * 0.27, 0, 0, TAU);
  fs(g, c.skin, lw);
  g.beginPath();
  g.ellipse(r * 0.98, r * 0.14, r * 0.5, r * 0.36, -0.1, 0, TAU);
  fs(g, c.skin, lw);
  g.fillStyle = INK;
  g.beginPath();
  g.ellipse(r * 0.5, -r * 0.2, r * 0.1, r * 0.17, 0, 0, TAU);
  g.fill();
  line(g, lw);
  g.beginPath();
  g.moveTo(r * 0.3, -r * 0.5);
  g.quadraticCurveTo(r * 0.5, -r * 0.64, r * 0.74, -r * 0.5);
  g.stroke();
  g.beginPath();
  g.moveTo(r * 0.42, r * 0.58);
  g.quadraticCurveTo(r * 0.62, r * 0.7, r * 0.82, r * 0.54);
  g.stroke();
  g.restore();
}

/** Personnage en pied. gy = niveau du sol, h = taille. o.step : écart des jambes, o.arms : 'up', o.hat. */
function figure(g, x, gy, h, dir, c, lw, o = {}) {
  const u = h / 10;
  const st = o.step ?? 0.6;
  g.save();
  g.translate(x, gy);
  g.scale(dir, 1);
  const leg = (sx, k) => {
    limb(g, [[sx, -4.1 * u], [sx + k * 0.9 * u, -2 * u], [sx + k * 1.25 * u, -0.35 * u]], 1.15 * u, c.pants, lw);
    g.beginPath();
    g.ellipse(sx + k * 1.25 * u + 0.4 * u, -0.25 * u, 0.8 * u, 0.4 * u, 0, 0, TAU);
    fs(g, c.shoes, lw);
  };
  const arm = (k) => {
    const pts = o.arms === 'up'
      ? [[0, -6.7 * u], [k * 1.1 * u + 0.4 * u, -8 * u], [k * 1.3 * u + 0.9 * u, -9.6 * u]]
      : [[0, -6.7 * u], [k * 1.1 * u, -5.2 * u], [k * 1.6 * u + 0.3 * u, -4.2 * u]];
    limb(g, pts, 0.85 * u, c.shirt, lw);
    const [hx, hy] = pts[2];
    circle(g, hx, hy, 0.48 * u, c.skin, lw);
  };
  leg(-0.35 * u, -st);
  arm(-st);
  g.beginPath();
  g.moveTo(-1.2 * u, -7.3 * u);
  g.lineTo(1.2 * u, -7.3 * u);
  g.quadraticCurveTo(1.75 * u, -5.5 * u, 1.45 * u, -3.7 * u);
  g.lineTo(-1.45 * u, -3.7 * u);
  g.quadraticCurveTo(-1.75 * u, -5.5 * u, -1.2 * u, -7.3 * u);
  g.closePath();
  fs(g, c.shirt, lw);
  leg(0.35 * u, st);
  arm(st);
  head(g, 0.15 * u, -8.75 * u, 1.5 * u, c, lw, 1);
  if (o.hat) {
    g.beginPath();
    g.moveTo(-0.9 * u, -9.9 * u);
    g.quadraticCurveTo(-0.9 * u, -11.6 * u, 0.2 * u, -11.6 * u);
    g.quadraticCurveTo(1.3 * u, -11.6 * u, 1.3 * u, -9.9 * u);
    g.closePath();
    fs(g, c.hat, lw);
    g.beginPath();
    g.ellipse(0.2 * u, -9.9 * u, 2.2 * u, 0.42 * u, 0, 0, TAU);
    fs(g, c.hat, lw);
  }
  g.restore();
}

/** Bulle de dialogue avec sa queue pointée vers (tx, ty). */
function bubble(g, x, y, w, h, tx, ty, text, lw) {
  const a = Math.atan2((ty - y) / (h / 2), (tx - x) / (w / 2));
  const p = (t) => [x + Math.cos(t) * (w / 2) * 0.8, y + Math.sin(t) * (h / 2) * 0.8];
  const path = () => {
    g.beginPath();
    g.ellipse(x, y, w / 2, h / 2, 0, 0, TAU);
    const [x1, y1] = p(a - 0.3);
    const [x2, y2] = p(a + 0.3);
    g.moveTo(x1, y1);
    g.lineTo(tx, ty);
    g.lineTo(x2, y2);
    g.closePath();
  };
  path();
  line(g, lw * 2);
  g.stroke();
  path();
  g.fillStyle = '#FFFFFF';
  g.fill();
  let size = h * 0.42;
  g.font = `${size}px ${LETTER}`;
  const tw = g.measureText(text).width;
  if (tw > w * 0.76) {
    size *= (w * 0.76) / tw;
    g.font = `${size}px ${LETTER}`;
  }
  g.fillStyle = INK;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x, y + size * 0.06);
}

/** Explosion en étoile (fond d'onomatopée). */
function burst(g, x, y, r, n, R, fill, lw) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * TAU - Math.PI / 2;
    const rr = (i % 2 ? r * 0.64 : r) * (0.88 + R() * 0.24);
    const px = x + Math.cos(a) * rr * 1.2;
    const py = y + Math.sin(a) * rr;
    if (i) g.lineTo(px, py);
    else g.moveTo(px, py);
  }
  g.closePath();
  fs(g, fill, lw);
}

/** Texte façon logo BD : contour noir épais et ombre décalée. */
function comicText(g, text, x, y, size, font, fill, shadow, maxW) {
  g.font = `${size}px ${font}, Impact, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  g.miterLimit = 2;
  const w = g.measureText(text).width;
  g.save();
  g.translate(x, y);
  if (maxW && w > maxW) g.scale(maxW / w, 1);
  if (shadow) {
    g.fillStyle = shadow;
    g.strokeStyle = shadow;
    g.lineWidth = size * 0.17;
    g.strokeText(text, size * 0.07, size * 0.08);
    g.fillText(text, size * 0.07, size * 0.08);
  }
  g.strokeStyle = INK;
  g.lineWidth = size * 0.15;
  g.strokeText(text, 0, 0);
  g.fillStyle = fill;
  g.fillText(text, 0, 0);
  g.restore();
}

function wrapLines(g, text, maxW) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (!cur || g.measureText(t).width <= maxW) cur = t;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function surnames(authors) {
  const parts = String(authors || '').replace(/\(.*?\)/g, '').split(/,|&| et /).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return '';
  const full = parts.join(' · ');
  if (full.length <= 30) return full;
  return parts.map((p) => p.split(/\s+/).slice(-1)[0]).join(' · ');
}
const tomeLabel = (book) => String(book.tome || '').trim().slice(0, 3);

// ---------------------------------------------------------------- décors
// Chaque décor occupe toute la couverture ; le haut (ciel) reçoit le logo et le titre.
const SCENES = [
  function campagne(g, W, H, p, R, v, lw, c) {
    sky(g, W, H, p.sky, p.sky2, H * 0.66);
    benday(g, 0, 0, W, H * 0.62, W * 0.024, '#FFFFFF', 0.22);
    sun(g, W * (0.16 + 0.68 * v), H * 0.45, W * 0.07, lw);
    cloud(g, W * (0.22 + R() * 0.15), H * 0.52, W * 0.055, lw);
    cloud(g, W * (0.68 + R() * 0.15), H * 0.42, W * 0.045, lw);
    hill(g, W, H, H * 0.67, H * 0.035, 2.2, R() * 6, mix(p.ground, p.sky2, 0.45), lw);
    hill(g, W, H, H * 0.75, H * 0.045, 1.6, R() * 6, p.ground, lw);
    const rx = W * (0.5 + (v - 0.5) * 0.2);
    g.beginPath();
    g.moveTo(W * 0.14, H + lw * 2);
    g.bezierCurveTo(W * 0.4, H * 0.9, rx - W * 0.1, H * 0.82, rx - W * 0.012, H * 0.745);
    g.lineTo(rx + W * 0.012, H * 0.745);
    g.bezierCurveTo(rx + W * 0.02, H * 0.82, W * 0.74, H * 0.9, W * 0.96, H + lw * 2);
    g.closePath();
    fs(g, '#F1DFB0', lw);
    const left = v < 0.5;
    tree(g, W * (left ? 0.86 : 0.14), H * 0.86, H * 0.3, lw, p.ground2);
    birds(g, W * 0.5, H * 0.5, W * 0.018, 3, R, lw);
    figure(g, W * (0.42 + 0.16 * v), H * 0.96, H * 0.28, left ? 1 : -1, c, lw);
  },

  function ville(g, W, H, p, R, v, lw, c) {
    const night = lum(p.sky) < 0.5 || v > 0.55;
    const top = night ? '#1E2A55' : p.sky;
    const bot = night ? '#4A5A93' : p.sky2;
    sky(g, W, H, top, bot, H * 0.8);
    if (night) {
      stars(g, W, H * 0.6, R, lw);
      circle(g, W * (0.2 + 0.6 * v), H * 0.44, W * 0.08, '#FFF1B8', lw);
    } else {
      benday(g, 0, 0, W, H * 0.7, W * 0.024, '#FFFFFF', 0.22);
      sun(g, W * (0.2 + 0.6 * v), H * 0.44, W * 0.065, lw);
    }
    let x = -W * 0.05;
    const back = night ? '#3A4470' : mix(p.ground, bot, 0.45);
    while (x < W) {
      const w = W * (0.12 + R() * 0.1);
      const h = H * (0.24 + R() * 0.18);
      g.beginPath();
      g.rect(x, H * 0.84 - h, w, h + H);
      fs(g, back, lw);
      x += w;
    }
    x = -W * 0.03;
    const front = night ? mix(p.ground, '#202030', 0.4) : p.ground;
    const lit = night ? '#FFE16B' : p.sky2;
    while (x < W) {
      const w = W * (0.17 + R() * 0.12);
      const h = H * (0.16 + R() * 0.17);
      const y0 = H * 0.88 - h;
      g.beginPath();
      g.rect(x, y0, w, h + H);
      fs(g, front, lw);
      const ws = w * 0.17;
      for (let wy = y0 + ws * 0.9; wy < H * 0.86 - ws; wy += ws * 1.9) {
        for (let wx = x + ws * 0.7; wx < x + w - ws * 1.2; wx += ws * 1.7) {
          g.beginPath();
          g.rect(wx, wy, ws, ws * 1.2);
          fs(g, R() < 0.55 ? lit : mix(front, INK, 0.35), lw * 0.7);
        }
      }
      x += w + W * 0.012;
    }
    g.beginPath();
    g.rect(-lw * 2, H * 0.88, W + lw * 4, H * 0.2);
    fs(g, night ? '#2C2A3C' : '#8E8C88', lw);
    const lx = W * (v < 0.5 ? 0.8 : 0.2);
    limb(g, [[lx, H * 0.95], [lx, H * 0.62]], W * 0.014, '#3B3B48', lw);
    circle(g, lx, H * 0.61, W * 0.03, '#FFE16B', lw);
    figure(g, W * (0.47 + 0.1 * (v - 0.5)), H * 0.98, H * 0.3, v < 0.5 ? 1 : -1, c, lw, { hat: true, step: 0.35 });
    bubble(g, W * (v < 0.5 ? 0.3 : 0.7), H * 0.6, W * 0.3, H * 0.075, W * 0.47, H * 0.67, pick(SAYS, Math.floor(v * 97)), lw);
  },

  function mer(g, W, H, p, R, v, lw, c) {
    sky(g, W, H, p.sky, p.sky2, H * 0.64);
    benday(g, 0, 0, W, H * 0.6, W * 0.024, '#FFFFFF', 0.22);
    sun(g, W * (0.18 + 0.64 * v), H * 0.47, W * 0.065, lw);
    cloud(g, W * (0.7 - 0.4 * v), H * 0.42, W * 0.05, lw);
    const sea = p.ground === '#2E80BD' || lum(p.ground) < 0.35 ? p.ground : '#2E80BD';
    g.beginPath();
    g.rect(-lw * 2, H * 0.64, W + lw * 4, H);
    fs(g, sea, lw);
    // île et palmier
    if (R() < 0.6) {
      const ix = W * (v < 0.5 ? 0.82 : 0.18);
      g.beginPath();
      g.ellipse(ix, H * 0.655, W * 0.14, H * 0.03, 0, Math.PI, TAU);
      fs(g, '#F1DFB0', lw);
      limb(g, [[ix, H * 0.64], [ix + W * 0.02, H * 0.58], [ix + W * 0.01, H * 0.52]], W * 0.014, '#8A5A2B', lw);
      for (const a of [-2.6, -1.9, -1.2, -0.5]) {
        g.beginPath();
        g.ellipse(ix + W * 0.01 + Math.cos(a) * W * 0.04, H * 0.52 + Math.sin(a) * W * 0.02, W * 0.045, W * 0.014, a, 0, TAU);
        fs(g, '#3F8A3C', lw);
      }
    }
    // bateau
    const bx = W * (0.32 + 0.36 * v);
    const by = H * 0.76;
    const s = W * 0.12;
    limb(g, [[bx, by], [bx, by - s * 1.9]], s * 0.07, '#8A5A2B', lw);
    g.beginPath();
    g.moveTo(bx + s * 0.08, by - s * 1.8);
    g.quadraticCurveTo(bx + s * 1.1, by - s * 1.1, bx + s * 0.08, by - s * 0.35);
    g.closePath();
    fs(g, PAPER, lw);
    g.beginPath();
    g.moveTo(bx - s * 0.08, by - s * 1.6);
    g.lineTo(bx - s * 0.08, by - s * 0.4);
    g.lineTo(bx - s * 0.85, by - s * 0.4);
    g.closePath();
    fs(g, PAPER, lw);
    g.beginPath();
    g.moveTo(bx, by - s * 1.9);
    g.lineTo(bx + s * 0.35, by - s * 1.8);
    g.lineTo(bx, by - s * 1.7);
    g.closePath();
    fs(g, p.accent === YELLOW ? '#E5392B' : p.accent, lw);
    g.beginPath();
    g.moveTo(bx - s * 1.05, by - s * 0.3);
    g.lineTo(bx + s * 1.05, by - s * 0.3);
    g.quadraticCurveTo(bx + s * 0.8, by + s * 0.25, bx + s * 0.6, by + s * 0.25);
    g.lineTo(bx - s * 0.65, by + s * 0.25);
    g.quadraticCurveTo(bx - s * 0.85, by + s * 0.2, bx - s * 1.05, by - s * 0.3);
    g.closePath();
    fs(g, '#B5472B', lw);
    // vagues
    for (let i = 0, y = H * 0.7; y < H + 10; i++, y += H * 0.055) {
      const off = (i % 2) * W * 0.07 + R() * W * 0.03;
      line(g, lw);
      for (let x = -W * 0.1 + off; x < W + W * 0.1; x += W * 0.15) {
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + W * 0.04, y - H * 0.025, x + W * 0.09, y);
        g.stroke();
      }
    }
    birds(g, W * 0.5, H * 0.5, W * 0.018, 3, R, lw);
    if (R() < 0.5) circle(g, bx - s * 0.5, by - s * 0.55, s * 0.13, c.skin, lw);
  },

  function action(g, W, H, p, R, v, lw, c) {
    g.fillStyle = p.sky2;
    g.fillRect(0, 0, W, H);
    const cx = W * 0.5;
    const cy = H * 0.64;
    g.fillStyle = mix(p.sky, p.sky2, 0.15);
    const n = 28;
    for (let i = 0; i < n; i += 2) {
      const a0 = (i / n) * TAU;
      const a1 = ((i + 1) / n) * TAU;
      g.beginPath();
      g.moveTo(cx, cy);
      g.arc(cx, cy, H * 1.5, a0, a1);
      g.closePath();
      g.fill();
    }
    const bx = W * (0.62 + (v - 0.5) * 0.1);
    const by = H * 0.6;
    burst(g, bx, by, W * 0.27, 11, R, YELLOW, lw);
    const red = p.accent === YELLOW || p.accent === '#F3C440' ? '#E5392B' : p.accent;
    g.save();
    g.translate(bx, by + W * 0.04);
    g.rotate(-0.12);
    comicText(g, pick(WORDS, Math.floor(v * 89)), 0, 0, W * 0.12, '"Bangers"', red, null, W * 0.42);
    g.restore();
    line(g, lw);
    for (let i = 0; i < 4; i++) {
      const y = H * (0.66 + i * 0.05);
      g.beginPath();
      g.moveTo(W * 0.02, y);
      g.lineTo(W * (0.13 + R() * 0.06), y);
      g.stroke();
    }
    figure(g, W * 0.3, H * 0.97, H * 0.34, 1, c, lw, { arms: 'up', step: 1 });
  },

  function planche(g, W, H, p, R, v, lw, c) {
    sky(g, W, H, p.sky, p.sky2, H * 0.4);
    benday(g, 0, 0, W, H * 0.38, W * 0.024, '#FFFFFF', 0.22);
    const m = W * 0.06;
    const gut = W * 0.025;
    const y0 = H * 0.4;
    const y1 = H - m;
    g.fillStyle = PAPER;
    g.fillRect(m - gut, y0 - gut, W - 2 * m + 2 * gut, y1 - y0 + 2 * gut);
    line(g, lw);
    g.strokeRect(m - gut, y0 - gut, W - 2 * m + 2 * gut, y1 - y0 + 2 * gut);
    const hA = (y1 - y0 - gut) * 0.46;
    const wA = (W - 2 * m - gut) * 0.58;
    const panel = (x, y, w, h, draw) => {
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      draw(x, y, w, h);
      g.restore();
      line(g, lw);
      g.strokeRect(x, y, w, h);
    };
    panel(m, y0, wA, hA, (x, y, w, h) => {
      g.fillStyle = p.sky2;
      g.fillRect(x, y, w, h);
      benday(g, x, y, w, h, W * 0.022, p.accent, 0.3);
      head(g, x + w * 0.36, y + h * 0.68, h * 0.36, c, lw, 1);
      bubble(g, x + w * 0.7, y + h * 0.26, w * 0.5, h * 0.3, x + w * 0.6, y + h * 0.5, pick(SAYS, Math.floor(v * 97)), lw);
    });
    panel(m + wA + gut, y0, W - 2 * m - wA - gut, hA, (x, y, w, h) => {
      g.fillStyle = p.sky;
      g.fillRect(x, y, w, h);
      burst(g, x + w / 2, y + h / 2, w * 0.36, 9, R, YELLOW, lw);
      comicText(g, '!', x + w / 2, y + h * 0.62, w * 0.42, '"Luckiest Guy"', '#E5392B', null);
    });
    panel(m, y0 + hA + gut, W - 2 * m, y1 - y0 - hA - gut, (x, y, w, h) => {
      sky(g, W, H, p.sky, p.sky2, y + h);
      sun(g, x + w * (0.2 + 0.6 * v), y + h * 0.32, w * 0.06, lw);
      hill(g, W, y + h, y + h * 0.62, h * 0.06, 2, R() * 6, mix(p.ground, p.sky2, 0.4), lw);
      hill(g, W, y + h, y + h * 0.8, h * 0.06, 1.5, R() * 6, p.ground, lw);
      figure(g, x + w * (0.35 + 0.3 * v), y + h * 0.98, h * 0.62, v < 0.5 ? 1 : -1, c, lw * 0.9);
    });
  },

  function western(g, W, H, p, R, v, lw, c) {
    sky(g, W, H, mix(p.sky, '#F39A3A', 0.55), '#FCE2A2', H * 0.7);
    benday(g, 0, 0, W, H * 0.62, W * 0.024, '#FFFFFF', 0.18);
    circle(g, W * (0.3 + 0.4 * v), H * 0.66, W * 0.2, mix(YELLOW, '#F39A3A', 0.35), lw);
    const mesa = (x, w, top, fill) => {
      g.beginPath();
      g.moveTo(x - w * 0.62, H * 0.76);
      g.lineTo(x - w * 0.45, top + w * 0.08);
      g.lineTo(x - w * 0.38, top);
      g.lineTo(x + w * 0.36, top);
      g.lineTo(x + w * 0.44, top + w * 0.1);
      g.lineTo(x + w * 0.6, H * 0.76);
      g.closePath();
      fs(g, fill, lw);
    };
    mesa(W * (0.2 + 0.1 * v), W * 0.42, H * 0.56, '#C8643A');
    mesa(W * (0.78 - 0.1 * v), W * 0.36, H * 0.6, '#A84E2C');
    g.beginPath();
    g.rect(-lw * 2, H * 0.75, W + lw * 4, H);
    fs(g, '#E7AE66', lw);
    const cactus = (x, h) => {
      limb(g, [[x, H * 0.9], [x, H * 0.9 - h]], h * 0.16, '#4E9A4A', lw);
      limb(g, [[x, H * 0.9 - h * 0.45], [x + h * 0.22, H * 0.9 - h * 0.5], [x + h * 0.22, H * 0.9 - h * 0.78]], h * 0.11, '#4E9A4A', lw);
      limb(g, [[x, H * 0.9 - h * 0.35], [x - h * 0.2, H * 0.9 - h * 0.38], [x - h * 0.2, H * 0.9 - h * 0.6]], h * 0.11, '#4E9A4A', lw);
    };
    cactus(W * (v < 0.5 ? 0.82 : 0.16), H * 0.2);
    birds(g, W * 0.6, H * 0.48, W * 0.016, 2, R, lw);
    figure(g, W * (0.45 + 0.1 * (v - 0.5)), H * 0.97, H * 0.3, v < 0.5 ? 1 : -1, c, lw, { hat: true, step: 0.4 });
  },

  function montagne(g, W, H, p, R, v, lw, c) {
    sky(g, W, H, p.sky, p.sky2, H * 0.7);
    benday(g, 0, 0, W, H * 0.6, W * 0.024, '#FFFFFF', 0.22);
    cloud(g, W * (0.2 + 0.5 * v), H * 0.43, W * 0.05, lw);
    const peak = (x, top, w, fill) => {
      const base = H * 0.8;
      g.beginPath();
      g.moveTo(x - w, base);
      g.lineTo(x, top);
      g.lineTo(x + w, base);
      g.closePath();
      fs(g, fill, lw);
      const k = 0.28;
      const sy = top + (base - top) * k;
      g.beginPath();
      g.moveTo(x, top);
      g.lineTo(x + w * k, sy);
      g.lineTo(x + w * k * 0.45, sy - (base - top) * 0.05);
      g.lineTo(x, sy + (base - top) * 0.03);
      g.lineTo(x - w * k * 0.4, sy - (base - top) * 0.04);
      g.lineTo(x - w * k, sy);
      g.closePath();
      fs(g, '#FFFFFF', lw);
    };
    peak(W * (0.25 + 0.1 * v), H * 0.5, W * 0.38, '#7385AE');
    peak(W * (0.75 - 0.1 * v), H * 0.46, W * 0.42, '#5A6C98');
    peak(W * 0.5, H * 0.6, W * 0.32, '#8A9BC0');
    hill(g, W, H, H * 0.82, H * 0.03, 1.4, R() * 6, p.ground, lw);
    for (let i = 0; i < 4; i++) {
      const x = W * (i < 2 ? 0.06 + i * 0.12 : 0.76 + (i - 2) * 0.13) + (R() - 0.5) * W * 0.04;
      pine(g, x, H * (0.92 + R() * 0.04), H * (0.16 + R() * 0.06), lw, p.ground2);
    }
    const fx = W * (0.44 + 0.12 * (v - 0.5));
    limb(g, [[fx + H * 0.06, H * 0.96], [fx + H * 0.075, H * 0.72]], W * 0.008, '#7A4B2A', lw);
    figure(g, fx, H * 0.96, H * 0.27, 1, c, lw, { step: 0.45 });
  },

  function nuit(g, W, H, p, R, v, lw, c) {
    sky(g, W, H, '#1C2550', '#3E4E8C', H * 0.75);
    stars(g, W, H * 0.62, R, lw);
    const mx = W * (0.25 + 0.5 * v);
    circle(g, mx, H * 0.47, W * 0.12, '#FFF1B8', lw);
    g.fillStyle = '#EAD98F';
    for (const [dx, dy, r] of [[-0.04, -0.03, 0.025], [0.03, 0.02, 0.018], [-0.01, 0.05, 0.012]]) {
      g.beginPath();
      g.arc(mx + dx * W, H * 0.47 + dy * W, r * W, 0, TAU);
      g.fill();
    }
    let x = -W * 0.04;
    const roofs = [];
    while (x < W) {
      const w = W * (0.18 + R() * 0.12);
      const base = H * (0.7 + R() * 0.06);
      const peakY = base - w * (0.3 + R() * 0.2);
      roofs.push({ x, w, base, peakY });
      g.beginPath();
      g.moveTo(x, H + lw * 2);
      g.lineTo(x, base);
      g.lineTo(x + w / 2, peakY);
      g.lineTo(x + w, base);
      g.lineTo(x + w, H + lw * 2);
      g.closePath();
      fs(g, '#2D2B4A', lw);
      g.beginPath();
      g.rect(x + w * 0.68, peakY + w * 0.02, w * 0.1, w * 0.2);
      fs(g, '#3B3960', lw);
      for (let i = 0; i < 2; i++) {
        g.beginPath();
        g.rect(x + w * (0.25 + i * 0.32), base + H * 0.05, w * 0.16, w * 0.2);
        fs(g, R() < 0.6 ? '#FFE16B' : '#47457A', lw * 0.8);
      }
      x += w;
    }
    // chat sur un toit
    const r = roofs[Math.min(roofs.length - 1, 1 + Math.floor(v * 2))];
    const cx = r.x + r.w / 2;
    const cy = r.peakY;
    g.fillStyle = INK;
    g.beginPath();
    g.ellipse(cx, cy - W * 0.03, W * 0.035, W * 0.03, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.arc(cx + W * 0.012, cy - W * 0.075, W * 0.022, 0, TAU);
    g.fill();
    g.beginPath();
    g.moveTo(cx - W * 0.006, cy - W * 0.085);
    g.lineTo(cx - W * 0.002, cy - W * 0.112);
    g.lineTo(cx + W * 0.012, cy - W * 0.094);
    g.lineTo(cx + W * 0.024, cy - W * 0.114);
    g.lineTo(cx + W * 0.033, cy - W * 0.085);
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = W * 0.008;
    g.beginPath();
    g.moveTo(cx - W * 0.03, cy - W * 0.02);
    g.quadraticCurveTo(cx - W * 0.08, cy - W * 0.02, cx - W * 0.07, cy - W * 0.08);
    g.stroke();
    figure(g, W * (v < 0.5 ? 0.78 : 0.22), H * 0.99, H * 0.24, v < 0.5 ? -1 : 1, c, lw, { step: 0.2 });
  },

  function portrait(g, W, H, p, R, v, lw, c) {
    sky(g, W, H, p.sky, p.sky2, H);
    benday(g, 0, H * 0.35, W, H * 0.65, W * 0.03, p.accent, 0.28);
    line(g, lw * 0.8);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      g.beginPath();
      g.moveTo(W * 0.42 + Math.cos(a) * W * 0.36, H * 0.72 + Math.sin(a) * W * 0.36);
      g.lineTo(W * 0.42 + Math.cos(a) * W * 0.5, H * 0.72 + Math.sin(a) * W * 0.5);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(W * 0.02, H + lw * 2);
    g.quadraticCurveTo(W * 0.08, H * 0.9, W * 0.3, H * 0.9);
    g.lineTo(W * 0.56, H * 0.9);
    g.quadraticCurveTo(W * 0.78, H * 0.9, W * 0.84, H + lw * 2);
    g.closePath();
    fs(g, c.shirt, lw * 1.3);
    head(g, W * 0.4, H * 0.71, W * 0.23, c, lw * 1.3, 1);
    bubble(g, W * 0.77, H * 0.58, W * 0.36, H * 0.09, W * 0.66, H * 0.66, pick(SAYS, Math.floor(v * 97)), lw);
  },
];

// ---------------------------------------------------------------- vraies couvertures (images)
const images = new Map();

/**
 * Image de couverture déjà chargée, ou null. Lance le chargement au premier appel ;
 * l'évènement « livres:cover » est émis sur document quand elle arrive.
 */
export function coverImage(url) {
  let entry = images.get(url);
  if (!entry) {
    const img = new Image();
    entry = { img, ok: false };
    images.set(url, entry);
    img.decoding = 'async';
    img.onload = () => {
      entry.ok = true;
      document.dispatchEvent(new CustomEvent('livres:cover', { detail: url }));
    };
    img.src = url;
  }
  return entry.ok ? entry.img : null;
}

function drawPhotoCover(g, img, W, H) {
  g.fillStyle = '#E9E4DA';
  g.fillRect(0, 0, W, H);
  if (!img) return;
  // remplit tout le format 3:4, quitte à rogner un peu les bords
  const k = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const w = img.naturalWidth * k;
  const h = img.naturalHeight * k;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
  const gr = g.createLinearGradient(0, 0, W, H);
  gr.addColorStop(0, 'rgba(255,255,255,.10)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0)');
  gr.addColorStop(1, 'rgba(0,0,0,.08)');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------- couverture
/** Dessine la couverture d'album (3:4) dans un canvas de W × H pixels. */
export function drawCover(canvas, book, W, H) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  if (book.cover) {
    drawPhotoCover(g, coverImage(book.cover), W, H);
    return;
  }
  const id = identity(book);
  const p = id.pal;
  const lw = Math.max(1, W * 0.007);
  const m = W * 0.06;

  // 1. illustration pleine page
  g.save();
  id.scene(g, W, H, p, rng(id.seed ^ 0x5bd1e995), id.variant, lw, id.hero);
  g.restore();
  const topLight = (() => {
    try {
      const d = g.getImageData(Math.round(W / 2), Math.round(m), 1, 1).data;
      return (0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2]) / 255 > 0.55;
    } catch { return true; }
  })();

  // 2. pastille du tome
  const tl = tomeLabel(book);
  const rr = W * 0.075;
  if (tl) {
    circle(g, m + rr, m + rr, rr, p.logo === YELLOW ? '#FFFFFF' : YELLOW, lw * 1.2);
    const ts = rr * (tl.length > 2 ? 0.8 : 1.1);
    g.font = `${ts}px "Luckiest Guy", Impact, sans-serif`;
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(tl, m + rr, m + rr + ts * 0.08);
  }

  // 3. auteurs
  const credit = (surnames(book.authors) || 'Bande dessinée').toUpperCase();
  let cs = W * 0.036;
  const cx0 = tl ? m + rr * 2 + W * 0.03 : m;
  const cw = W - m - cx0;
  g.font = `700 ${cs}px ${SANS}`;
  if (g.measureText(credit).width > cw) {
    cs *= cw / g.measureText(credit).width;
    g.font = `700 ${cs}px ${SANS}`;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = topLight ? INK : '#FFFFFF';
  g.fillText(credit, cx0 + cw / 2, m + rr);

  // 4. logo (série, ou titre de l'album)
  const logo = (book.series || book.title || '').toUpperCase();
  const maxW = W * 0.88;
  let size = W * 0.17;
  let lines;
  for (;;) {
    g.font = `${size}px ${id.font}, Impact, sans-serif`;
    lines = wrapLines(g, logo, maxW);
    const widest = Math.max(...lines.map((l) => g.measureText(l).width));
    if ((lines.length <= 2 && widest <= maxW) || size <= W * 0.075) break;
    size *= 0.92;
  }
  if (lines.length > 3) lines = [lines[0], lines[1], `${lines.slice(2).join(' ').slice(0, 14)}…`];
  let y = m + rr * 2 + W * 0.02;
  g.save();
  g.translate(W / 2, 0);
  g.rotate(id.tilt);
  for (const l of lines) {
    y += size * 0.92;
    comicText(g, l, 0, y, size, id.font, p.logo, p.shadow, maxW);
  }
  g.restore();

  // 5. cartouche du titre de l'album
  const sub = book.series && book.title && key(book.title) !== key(book.series) ? book.title : '';
  if (sub) {
    let ss = W * 0.055;
    g.font = `${ss}px ${LETTER}`;
    let sl = wrapLines(g, sub.toUpperCase(), W * 0.72);
    if (sl.length > 2) {
      ss *= 0.85;
      g.font = `${ss}px ${LETTER}`;
      sl = wrapLines(g, sub.toUpperCase(), W * 0.74);
      if (sl.length > 2) sl = [sl[0], `${sl.slice(1).join(' ').slice(0, 28)}…`];
    }
    const bw = Math.min(W * 0.84, Math.max(...sl.map((l) => g.measureText(l).width)) + ss * 1.6);
    const bh = sl.length * ss * 1.1 + ss * 0.7;
    const by = y + size * 0.3;
    g.save();
    g.translate(W / 2, by + bh / 2);
    g.rotate(-id.tilt * 0.6 - 0.015);
    g.beginPath();
    g.rect(-bw / 2, -bh / 2, bw, bh);
    fs(g, PAPER, lw);
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    sl.forEach((l, i) => {
      const w = g.measureText(l).width;
      g.save();
      g.translate(0, (i - (sl.length - 1) / 2) * ss * 1.1 + ss * 0.05);
      if (w > bw - ss) g.scale((bw - ss) / w, 1);
      g.fillText(l, 0, 0);
      g.restore();
    });
    g.restore();
  }

  // 6. finition : rainure de la charnière et léger reflet du carton
  g.save();
  g.fillStyle = 'rgba(0,0,0,.18)';
  g.fillRect(W * 0.03, 0, Math.max(1, W * 0.005), H);
  g.fillStyle = 'rgba(255,255,255,.25)';
  g.fillRect(W * 0.035, 0, Math.max(1, W * 0.004), H);
  const gr = g.createLinearGradient(0, 0, W, H);
  gr.addColorStop(0, 'rgba(255,255,255,.12)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0)');
  gr.addColorStop(1, 'rgba(0,0,0,.10)');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  g.restore();
}

// ---------------------------------------------------------------- tranche (dos)
/** Dessine le dos de l'album (titre de bas en haut, à la française) dans un canvas de W × H pixels. */
export function drawSpine(canvas, book, W, H) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  if (book.cover) {
    plainSpine(g, book, W, H);
    return;
  }
  const id = identity(book);
  const p = id.pal;
  const lw = Math.max(1, W * 0.03);

  g.fillStyle = p.spine;
  g.fillRect(0, 0, W, H);
  g.fillStyle = INK;
  g.fillRect(0, W * 0.1, W, lw);
  g.fillRect(0, H - W * 0.1 - lw, W, lw);

  // pastille du tome
  const tl = tomeLabel(book);
  const r = W * 0.33;
  const cy = W * 0.62;
  circle(g, W / 2, cy, r, p.spine === YELLOW ? '#FFFFFF' : YELLOW, lw);
  if (tl) {
    const ts = r * (tl.length > 2 ? 0.8 : 1.15);
    g.font = `${ts}px "Luckiest Guy", Impact, sans-serif`;
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(tl, W / 2, cy + ts * 0.08);
  } else {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU - Math.PI / 2;
      const rr = i % 2 ? r * 0.28 : r * 0.62;
      g.lineTo(W / 2 + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    g.closePath();
    fs(g, '#E5392B', lw * 0.7);
  }

  // petite tête du héros
  head(g, W * 0.44, W * 1.42, W * 0.26, id.hero, lw * 0.75, 1);

  // auteur, en bas
  const author = (surnames(book.authors).split(' · ')[0] || '').toUpperCase();
  const bottom = H - W * 0.3;
  let authorLen = 0;
  if (author) {
    const as = W * 0.2;
    g.font = `700 ${as}px ${SANS}`;
    const w = g.measureText(author).width;
    authorLen = Math.min(w, W * 1.3);
    g.save();
    g.translate(W / 2, bottom);
    g.rotate(-Math.PI / 2);
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    if (w > authorLen) g.scale(authorLen / w, 1);
    g.fillStyle = lum(p.spine) > 0.55 ? INK : '#FFFFFF';
    g.fillText(author, 0, as * 0.05);
    g.restore();
  }

  // titre de la série, de bas en haut
  const yTop = W * 1.95;
  const yBot = bottom - authorLen - W * 0.35;
  const avail = Math.max(10, yBot - yTop);
  let text = (book.series || book.title || '').toUpperCase();
  let ts = W * 0.6;
  g.font = `${ts}px ${id.font}, Impact, sans-serif`;
  let tw = g.measureText(text).width;
  if (tw > avail) {
    ts = Math.max(W * 0.42, (ts * avail) / tw);
    g.font = `${ts}px ${id.font}, Impact, sans-serif`;
    tw = g.measureText(text).width;
  }
  if (tw > avail / 0.6) {
    while (text.length > 3 && g.measureText(`${text}…`).width > avail / 0.6) text = text.slice(0, -1);
    text = `${text.trim()}…`;
    tw = g.measureText(text).width;
  }
  g.save();
  g.translate(W / 2, yBot);
  g.rotate(-Math.PI / 2);
  if (tw > avail) g.scale(avail / tw, 1);
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.lineWidth = ts * 0.16;
  g.strokeText(text, 0, ts * 0.06);
  g.fillStyle = p.spineText;
  g.fillText(text, 0, ts * 0.06);
  g.restore();

  // volume : bords plus sombres, reflet
  const gx = g.createLinearGradient(0, 0, W, 0);
  gx.addColorStop(0, 'rgba(0,0,0,.28)');
  gx.addColorStop(0.18, 'rgba(0,0,0,0)');
  gx.addColorStop(0.5, 'rgba(255,255,255,.10)');
  gx.addColorStop(0.82, 'rgba(0,0,0,0)');
  gx.addColorStop(1, 'rgba(0,0,0,.28)');
  g.fillStyle = gx;
  g.fillRect(0, 0, W, H);
}

/** Dos blanc et sobre : titre et auteur, de bas en haut (albums qui ont une vraie couverture). */
function plainSpine(g, book, W, H) {
  g.fillStyle = '#F7F5EF';
  g.fillRect(0, 0, W, H);
  const m = W * 0.55;
  const span = H - 2 * m;
  const tl = tomeLabel(book);
  const title = book.series || book.title || '';
  const author = (surnames(book.authors) || '').toUpperCase();

  g.save();
  g.translate(W / 2, H - m);
  g.rotate(-Math.PI / 2);
  g.textBaseline = 'middle';
  if ('letterSpacing' in g) g.letterSpacing = `${(W * 0.035).toFixed(1)}px`;

  // auteur, en bas
  let as = W * 0.19;
  g.font = `500 ${as}px ${SANS}`;
  let aw = g.measureText(author).width;
  const aMax = span * 0.42;
  g.fillStyle = '#6D6A63';
  g.textAlign = 'left';
  if (aw > aMax) {
    g.save();
    g.scale(aMax / aw, 1);
    g.fillText(author, 0, 0);
    g.restore();
    aw = aMax;
  } else g.fillText(author, 0, 0);

  // titre, en haut
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  const top = span - (tl ? W * 0.9 : 0);
  const tMax = top - aw - W * 0.8;
  let ts = W * 0.36;
  g.font = `500 ${ts}px ${SANS}`;
  let tw = g.measureText(title).width;
  if (tw > tMax && ts > W * 0.28) {
    ts = Math.max(W * 0.28, (ts * tMax) / tw);
    g.font = `500 ${ts}px ${SANS}`;
    tw = g.measureText(title).width;
  }
  g.fillStyle = INK;
  g.textAlign = 'right';
  g.save();
  g.translate(top, 0);
  if (tw > tMax) g.scale(tMax / tw, 1);
  g.fillText(title, 0, ts * 0.04);
  g.restore();
  g.restore();

  // numéro du tome, tout en haut, à l'horizontale
  if (tl) {
    g.font = `600 ${W * 0.3}px ${SANS}`;
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(tl, W / 2, m + W * 0.2);
  }

  // volume du carton
  const gx = g.createLinearGradient(0, 0, W, 0);
  gx.addColorStop(0, 'rgba(0,0,0,.16)');
  gx.addColorStop(0.16, 'rgba(0,0,0,0)');
  gx.addColorStop(0.5, 'rgba(255,255,255,.35)');
  gx.addColorStop(0.84, 'rgba(0,0,0,0)');
  gx.addColorStop(1, 'rgba(0,0,0,.16)');
  g.fillStyle = gx;
  g.fillRect(0, 0, W, H);
}

/** Couleur de fond (pour les faces pas encore dessinées). */
export function baseColor(book) {
  return book.cover ? '#E9E4DA' : identity(book).pal.sky;
}
