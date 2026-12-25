/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck: canvas drawing ported as-is from the museum page
// Sticker art, drawn on canvases from content.json (ported from the museum site so both pages
// draw the same stickers). drawSticker returns a square-padded canvas and the art's real aspect.

const TEX = 768;                       // canvas size per sticker
const WHITE = '#fbfaf6';
const INK = '#161616';
const RED = '#c4212b';


/* ---------- drawing ---------- */

function canvas(w = TEX, h = TEX) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function releaseColour(st, content) {
  const r = st.release && content.byRelease.get(st.release);
  if (st.color === 'release' && r && r.color) return r.color;
  if (st.color === 'red') return RED;
  if (st.color === 'white') return WHITE;
  if (st.color && st.color.startsWith('#')) return st.color;
  return INK;
}

// a white die-cut border that follows the shape of whatever is on `art`
function dieCut(art, border = 20) {
  const out = canvas(art.width, art.height);
  const sil = canvas(art.width, art.height);
  const s = sil.getContext('2d');
  for (const r of [border, border * 0.66, border * 0.33]) {
    for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; s.drawImage(art, Math.cos(a) * r, Math.sin(a) * r); }
  }
  s.globalCompositeOperation = 'source-in';
  s.fillStyle = WHITE; s.fillRect(0, 0, sil.width, sil.height);
  const o = out.getContext('2d');
  // the sticker's own thickness: a crisp dark edge right at the cut, then a soft drop shadow, so a
  // pale sticker (a white border, a pale sky in a cover) still reads against pale skin
  o.save(); o.shadowColor = 'rgba(30, 16, 10, 0.5)'; o.shadowBlur = 2.5; o.drawImage(sil, 0, 0); o.restore();
  o.save(); o.shadowColor = 'rgba(40, 20, 10, 0.3)'; o.shadowBlur = 9; o.shadowOffsetY = 3; o.drawImage(sil, 0, 0); o.restore();
  o.drawImage(sil, 0, 0);
  o.drawImage(art, 0, 0);
  return out;
}

// The handwriting on the name tag and the tape. ?hand=grape or ?hand=mansalva shows the other two choices.
const HANDS: Record<string, string> = {
  comic: '700 {px} "Comic Neue", "Comic Sans MS", cursive', // the look he has had on his own screen
  grape: '400 {px} "Grape Nuts", cursive', // what stickers.js was drawn with
  mansalva: '400 {px} "Mansalva", cursive', // the hand of the big "i'm khang"
};
const HAND = HANDS[new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('hand') || 'comic'] || HANDS.comic;
// every font a sticker is drawn with: they must be here before the drawing starts, or the browser fills in its own
export const STICKER_FONTS = [HAND.replace('{px}', '80px'), '800 58px Archivo', '600 38px Archivo', '700 80px "Playfair Display"'];

function fitText(ctx, text, maxW, font, startPx) {
  let px = startPx;
  do { ctx.font = font.replace('{px}', px + 'px'); px -= 2; } while (ctx.measureText(text).width > maxW && px > 10);
  return px + 2;
}

const DRAW = {
  word(st, content) {
    const art = canvas(); const ctx = art.getContext('2d');
    ctx.fillStyle = releaseColour(st, content);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    fitText(ctx, st.text, TEX * 0.82, '700 {px} "Playfair Display", Georgia, serif', 220);
    ctx.fillText(st.text, TEX / 2, TEX / 2);
    return { img: dieCut(art, 22), aspect: 2.2 };
  },
  label(st) {
    const art = canvas(); const ctx = art.getContext('2d');
    const w = TEX * 0.92, h = TEX * 0.64, x = (TEX - w) / 2, y = (TEX - h) / 2, r = 26;
    ctx.fillStyle = RED; roundRect(ctx, x, y, w, h, r); ctx.fill();
    ctx.fillStyle = WHITE; roundRect(ctx, x + 14, y + h * 0.36, w - 28, h * 0.52, 8); ctx.fill();
    ctx.fillStyle = WHITE; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = '800 92px Archivo, Arial, sans-serif'; if ('fontStretch' in ctx) ctx.fontStretch = 'expanded';
    ctx.fillText('HELLO', TEX / 2, y + h * 0.2);
    if ('fontStretch' in ctx) ctx.fontStretch = 'normal';
    ctx.font = '600 38px Archivo, Arial, sans-serif'; ctx.fillText('my name is', TEX / 2, y + h * 0.31);
    // the name, written in marker
    ctx.fillStyle = INK; ctx.strokeStyle = INK; ctx.lineJoin = 'round';
    const px = fitText(ctx, st.text, w * 0.84, HAND, 120);
    ctx.lineWidth = Math.max(4, px * 0.09);
    ctx.save(); ctx.translate(TEX / 2, y + h * 0.69); ctx.rotate(-0.04);
    ctx.strokeText(st.text, 0, 0); ctx.fillText(st.text, 0, 0); ctx.restore();
    return { img: dieCut(art, 10), aspect: w / h };
  },
  cover(st, content, images) {
    const art = canvas(); const ctx = art.getContext('2d');
    const img = images.get(st.id);
    const s = TEX * 0.8, x = (TEX - s) / 2, y = (TEX - s) / 2;
    ctx.save(); roundRect(ctx, x, y, s, s, 16); ctx.clip();
    if (img) ctx.drawImage(img, x, y, s, s); else { ctx.fillStyle = releaseColour(st, content); ctx.fillRect(x, y, s, s); }
    ctx.restore();
    if (st.tag === false) return { img: dieCut(art, 30), aspect: 1 };
    // the release's colour as a printed tag in the corner, with its title
    const col = releaseColour(st, content);
    ctx.font = '800 58px Archivo, Arial, sans-serif';
    const tw = Math.min(s * 0.9, ctx.measureText(st.text).width + 44);
    ctx.fillStyle = col; roundRect(ctx, x + 18, y + s - 94, tw, 74, 10); ctx.fill();
    ctx.fillStyle = WHITE; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    fitText(ctx, st.text, tw - 40, '800 {px} Archivo, Arial, sans-serif', 58);
    ctx.fillText(st.text, x + 40, y + s - 56);
    return { img: dieCut(art, 26), aspect: 1 };
  },
  badge(st, content) {
    const art = canvas(); const ctx = art.getContext('2d');
    const cx = TEX / 2, cy = TEX / 2, R = TEX * 0.42;
    ctx.fillStyle = releaseColour(st, content); ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = WHITE; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(cx, cy, R * 0.66, 0, Math.PI * 2); ctx.stroke();
    // text around the ring
    const words = (st.text || '').toUpperCase();
    const ring = (words + '  ·  ').repeat(2);
    ctx.fillStyle = WHITE; ctx.font = '800 44px Archivo, Arial, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    const total = ctx.measureText(ring).width; const rr = R * 0.83; let a = -Math.PI / 2 - (total / rr) / 2;
    for (const ch of ring) {
      const cw = ctx.measureText(ch).width; a += cw / 2 / rr;
      ctx.save(); ctx.translate(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); ctx.rotate(a + Math.PI / 2); ctx.fillText(ch, 0, 0); ctx.restore();
      a += cw / 2 / rr;
    }
    // a mixing desk in the middle: three faders
    ctx.strokeStyle = WHITE; ctx.lineCap = 'round';
    [-1, 0, 1].forEach((i, k) => {
      const fx = cx + i * R * 0.24; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(fx, cy - R * 0.38); ctx.lineTo(fx, cy + R * 0.38); ctx.stroke();
      const fy = cy + [0.12, -0.2, 0.05][k] * R; ctx.fillStyle = k === 1 ? RED : WHITE; roundRect(ctx, fx - 26, fy - 15, 52, 30, 6); ctx.fill();
    });
    return { img: dieCut(art, 18), aspect: 1 };
  },
  stamp(st) {
    const art = canvas(); const ctx = art.getContext('2d');
    const w = TEX * 0.9, h = TEX * 0.5, x = (TEX - w) / 2, y = (TEX - h) / 2;
    ctx.fillStyle = WHITE; roundRect(ctx, x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 9; roundRect(ctx, x + 22, y + 22, w - 44, h - 44, 6); ctx.stroke();
    ctx.lineWidth = 3; roundRect(ctx, x + 38, y + 38, w - 76, h - 76, 4); ctx.stroke();
    const words = (st.text || '').split(' ');
    const mid = Math.ceil(words.length / 2);
    const l1 = words.slice(0, mid).join(' ').toUpperCase(), l2 = words.slice(mid).join(' ').toUpperCase();
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    fitText(ctx, l1.length > l2.length ? l1 : l2, w - 130, '800 {px} Archivo, Arial, sans-serif', 84);
    ctx.fillText(l1, TEX / 2, TEX / 2 - h * 0.13); ctx.fillText(l2, TEX / 2, TEX / 2 + h * 0.15);
    // stamp ink never lands evenly
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 2600; i++) { ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.5})`; ctx.fillRect(x + Math.random() * w, y + Math.random() * h, 2 + Math.random() * 4, 2 + Math.random() * 3); }
    ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = WHITE; roundRect(ctx, x, y, w, h, 12); ctx.fill();
    return { img: dieCut(art, 10), aspect: w / h };
  },
  tape(st) {
    const art = canvas(); const ctx = art.getContext('2d');
    const w = TEX * 0.96, h = TEX * 0.3, x = (TEX - w) / 2, y = (TEX - h) / 2;
    ctx.fillStyle = 'rgba(246, 245, 240, 0.96)';
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let i = 0; i <= 10; i++) ctx.lineTo(x + (i % 2 ? 14 : 0), y + (h * i) / 10);
    ctx.lineTo(x + w, y + h);
    for (let i = 10; i >= 0; i--) ctx.lineTo(x + w - (i % 2 ? 14 : 0), y + (h * i) / 10);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.035)'; for (let i = 0; i < 40; i++) ctx.fillRect(x, y + Math.random() * h, w, 1);
    ctx.fillStyle = INK; ctx.strokeStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const px = fitText(ctx, st.text, w * 0.82, HAND, 120);
    ctx.lineWidth = Math.max(3, px * 0.07); ctx.lineJoin = 'round';
    ctx.strokeText(st.text, TEX / 2, TEX / 2 + 4); ctx.fillText(st.text, TEX / 2, TEX / 2 + 4);
    return { img: art, aspect: w / h };
  },
  icon(st, content) {
    const art = canvas(); const ctx = art.getContext('2d');
    const col = releaseColour(st, content);
    const cx = TEX / 2, top = TEX * 0.1;
    // microphone: grille head, collar, handle
    ctx.fillStyle = col; roundRect(ctx, cx - 120, top, 240, 270, 120); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 5;
    for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(cx - 120, top + i * 45); ctx.lineTo(cx + 120, top + i * 45); ctx.stroke(); }
    for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(cx + i * 45, top + 8); ctx.lineTo(cx + i * 45, top + 262); ctx.stroke(); }
    ctx.fillStyle = INK; roundRect(ctx, cx - 88, top + 262, 176, 34, 8); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx - 70, top + 296); ctx.lineTo(cx + 70, top + 296); ctx.lineTo(cx + 40, top + 470); ctx.lineTo(cx - 40, top + 470); ctx.closePath(); ctx.fill();
    // banner
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    fitText(ctx, st.text, TEX * 0.86, '800 {px} Archivo, Arial, sans-serif', 70);
    const bw = Math.min(TEX * 0.94, ctx.measureText(st.text).width + 60);
    ctx.fillStyle = WHITE; roundRect(ctx, cx - bw / 2, TEX * 0.72, bw, 96, 12); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 6; roundRect(ctx, cx - bw / 2, TEX * 0.72, bw, 96, 12); ctx.stroke();
    ctx.fillStyle = INK; ctx.fillText(st.text, cx, TEX * 0.72 + 50);
    return { img: dieCut(art, 20), aspect: 1 };
  },
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// crop the transparent margin so the decal is exactly the sticker's size
function trim(c) {
  const ctx = c.getContext('2d');
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
    if (data[(y * width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const pad = 6;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(width, x1 + pad); y1 = Math.min(height, y1 + pad);
  const w = x1 - x0, h = y1 - y0, side = Math.max(w, h);
  // keep it square-padded so mipmaps stay clean; the decal box uses the real aspect
  const out = canvas(side, side);
  out.getContext('2d').drawImage(c, x0, y0, w, h, (side - w) / 2, (side - h) / 2, w, h);
  return { canvas: out, aspect: w / h };
}

export async function loadStickerImages(content) {
  const images = new Map();
  await Promise.all(content.stickers.filter((s) => s.style === 'cover').map(async (s) => {
    const src = s.image || coverFor(s, content);
    if (!src) return;
    const img = new Image(); img.decoding = 'async'; img.src = src;
    try { await img.decode(); images.set(s.id, img); } catch { console.warn('Sticker image missing', src); }
  }));
  return images;
}

function coverFor(st, content) {
  if (st.song && content.bySlug.get(st.song)) return 'media/covers/' + st.song + '.jpg';
  const g = content.groups.find((x) => x.release.id === st.release);
  if (!g) return '';
  const pick = g.release.coverSong || g.songs[0].slug;
  return 'media/covers/' + pick + '.jpg';
}

export function drawSticker(st, content, images) {
  const fn = DRAW[st.style] || DRAW.word;
  const { img } = fn(st, content, images);
  return trim(img);
}

