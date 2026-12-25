// Paper things on the museum wall, drawn on canvases: the label beside each CD and the
// title card that opens each release (MUS-01, MUS-04).
import { speckle } from './speckle.js';
import * as THREE from 'three';

const PAPER = '#f1f0ec';
const INK = '#1a1a1a';
const GRAPHITE = '#4f4c48';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function paper(ctx, w, h) {
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, w, h);
  // fibres and a little unevenness so it never reads as a flat UI box
  speckle(ctx, w, h, 10);
}

function fit(ctx, text, maxW, font, px) {
  // one measurement tells about how small it must get (width goes with size); only the last steps are tried out
  ctx.font = font.replace('{px}', px + 'px');
  const w = ctx.measureText(text).width;
  if (w > maxW) px = Math.max(14, px - 2 * Math.max(0, Math.floor((px - (px * maxW) / w) / 2) - 2));
  do { ctx.font = font.replace('{px}', px + 'px'); px -= 2; } while (ctx.measureText(text).width > maxW && px > 12);
  return px + 2;
}

function texture(c, renderer) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

// the small label beside a CD: track, title, who's on it, length
export function songLabel(song, release, total, renderer) {
  const W = 800, H = 450;
  const c = canvas(W, H), ctx = c.getContext('2d');
  paper(ctx, W, H);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = GRAPHITE;
  ctx.font = '500 38px Archivo, Arial, sans-serif';
  ctx.fillText(total > 1 ? `track ${song.track} of ${total}` : release.type, 48, 84);
  ctx.fillStyle = INK;
  const px = fit(ctx, song.title, W - 96, '760 {px} Archivo, Arial, sans-serif', 74);
  ctx.fillText(song.title, 48, 84 + px + 16);
  let y = 84 + px + 16;
  ctx.fillStyle = GRAPHITE;
  if (song.feat) { ctx.font = '400 38px Archivo, Arial, sans-serif'; y += 58; ctx.fillText(`with ${song.feat}`, 48, y); }
  ctx.font = '400 38px Archivo, Arial, sans-serif';
  y += 56; ctx.fillText([song.length, release.title, release.year].filter(Boolean).join('   '), 48, y);
  // the release colour as a short rule, the only colour on the label
  ctx.fillStyle = release.color || INK; ctx.fillRect(48, H - 54, 76, 10);
  return { tex: texture(c, renderer), aspect: W / H };
}

// the sign that opens a release: big title, what it is, a band of its colour
export function titleCard(group, renderer, coverImg) {
  const r = group.release;
  const W = 900, H = 1200;
  const c = canvas(W, H), ctx = c.getContext('2d');
  paper(ctx, W, H);
  ctx.fillStyle = r.color || INK; ctx.fillRect(0, 0, W, 26);
  ctx.fillStyle = INK; ctx.textBaseline = 'alphabetic';
  const px = fit(ctx, r.title, W - 140, '800 {px} Archivo, Arial, sans-serif', 230);
  ctx.fillText(r.title, 70, 120 + px * 0.9);
  ctx.fillStyle = GRAPHITE; ctx.font = '500 44px Archivo, Arial, sans-serif';
  const n = group.songs.length;
  const line1 = [r.type, r.year, n > 1 ? `${n} tracks` : ''].filter(Boolean).join(', ');
  let y = 120 + px * 0.9 + 86;
  ctx.fillText(line1, 70, y);
  if (r.with) { y += 60; ctx.fillText(`with ${r.with}`, 70, y); }
  if (coverImg) {
    const s = 420; y += 70;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8;
    ctx.drawImage(coverImg, 70, y, s, s); ctx.restore();
  }
  if (r.rights) {
    ctx.fillStyle = GRAPHITE; ctx.font = '400 26px Archivo, Arial, sans-serif';
    wrap(ctx, r.rights, 70, H - 120, W - 140, 34);
  }
  return { tex: texture(c, renderer), aspect: W / H };
}

function wrap(ctx, text, x, y, maxW, lh) {
  const words = String(text).split(' ');
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) { ctx.fillText(line, x, y); y += lh; line = w; } else line = t;
  }
  if (line) ctx.fillText(line, x, y);
}

// the printed face of a picture disc: the song's cover, edge to edge, round the hole
export function discFace(song, release, renderer, coverImg) {
  const S = 1024;
  const c = canvas(S, S), ctx = c.getContext('2d');
  const cx = S / 2, R = S / 2;
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cx, R, 0, Math.PI * 2); ctx.clip();
  if (coverImg) ctx.drawImage(coverImg, 0, 0, S, S);
  else { ctx.fillStyle = release.color || INK; ctx.fillRect(0, 0, S, S); }
  // printing on a disc is never quite as deep as paper: a faint wash of the disc's silver
  ctx.fillStyle = 'rgba(235,236,238,0.06)'; ctx.fillRect(0, 0, S, S);
  // the clear ring around the hole, where the print stops
  const hub = ctx.createRadialGradient(cx, cx, R * 0.13, cx, cx, R * 0.24);
  hub.addColorStop(0, 'rgba(208,212,216,0.9)'); hub.addColorStop(0.8, 'rgba(208,212,216,0.55)'); hub.addColorStop(1, 'rgba(208,212,216,0)');
  ctx.fillStyle = hub; ctx.beginPath(); ctx.arc(cx, cx, R * 0.24, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  return texture(c, renderer);
}

// the inside page of the booklet, seen when the lid opens: a note in handwriting on cream
// paper (the song's own "booklet" text if content.json has one, else its title and credits)
export function bookletInside(song, release, renderer, turned = false) {
  const S = 1024;
  const c = canvas(S, S), ctx = c.getContext('2d');
  ctx.fillStyle = '#efe9dd'; ctx.fillRect(0, 0, S, S);
  // soft light across the page, brighter at the top right
  const g = ctx.createLinearGradient(S, 0, 0, S);
  g.addColorStop(0, 'rgba(255,252,244,0.10)'); g.addColorStop(1, 'rgba(60,45,30,0.07)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  // paper fibre: short faint strokes, and the shade where the page tucks into the lid on the left
  ctx.lineWidth = 1;
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * S, y = Math.random() * S, l = 4 + Math.random() * 14, a = Math.random() * Math.PI;
    ctx.strokeStyle = Math.random() < 0.5 ? 'rgba(120,100,70,0.06)' : 'rgba(255,255,250,0.10)';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
  const edge = ctx.createLinearGradient(0, 0, S * 0.05, 0);
  edge.addColorStop(0, 'rgba(70,52,34,0.16)'); edge.addColorStop(1, 'rgba(70,52,34,0)');
  ctx.fillStyle = edge; ctx.fillRect(0, 0, S * 0.05, S);
  const img = ctx.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 8; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n * 0.9; }
  ctx.putImageData(img, 0, 0);
  if (turned) { ctx.translate(0, S); ctx.rotate(-Math.PI / 2); }   // phones turn the case on its side
  const raw = song.booklet ? String(song.booklet).split('\n') : defaultBooklet(song, release);
  ctx.fillStyle = '#16130f'; ctx.strokeStyle = '#16130f'; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.textBaseline = 'alphabetic';
  // a big, plain hand, like a note written straight onto the insert; long lines wrap instead of shrinking
  const X = 104, maxW = S - X - 96;
  const wrap = (px) => {
    ctx.font = `400 ${px}px "Grape Nuts", cursive`;
    const out = [];
    for (const line of raw) {
      if (!line.trim()) { out.push({ t: '', indent: 0 }); continue; }
      let cur = '', indent = 0;
      for (const w of line.split(' ')) {
        const next = cur ? cur + ' ' + w : w;
        if (ctx.measureText(next).width + indent > maxW && cur) { out.push({ t: cur, indent }); cur = w; indent = px * 0.9; }
        else cur = next;
      }
      out.push({ t: cur, indent });
    }
    return out;
  };
  let px = song.booklet ? 66 : 84, lines = wrap(px);
  while ((lines.length + 1.6) * px * 1.34 > S - 250 && px > 36) { px -= 2; lines = wrap(px); }
  const lh = px * 1.34;
  ctx.lineWidth = Math.max(1.6, px * 0.042);
  let y = Math.max(190, (S - (lines.length + 1.6) * lh) / 2 + lh * 0.2);
  for (const l of lines) {
    if (l.t) {
      // a hand never writes perfectly straight
      ctx.save(); ctx.translate(X + l.indent + (Math.random() - 0.5) * 4, y); ctx.rotate((Math.random() - 0.5) * 0.014);
      ctx.strokeText(l.t, 0, 0); ctx.fillText(l.t, 0, 0); ctx.restore();
    }
    y += lh;
  }
  ctx.font = `400 ${Math.round(px * 0.98)}px "Grape Nuts", cursive`;
  ctx.textAlign = 'right';
  const sy = Math.min(S - 120, y + lh * 0.75);
  ctx.strokeText('khxngLX', S - 130, sy); ctx.fillText('khxngLX', S - 130, sy);
  return texture(c, renderer);
}

function defaultBooklet(song, release) {
  // a few lines in his hand, like a note on the insert; the full credits are on the card beside it
  const out = [song.title.toLowerCase()];
  if (song.feat) out.push(`with ${song.feat}`);
  out.push('');
  const r = release || {};
  if (r.title && r.title.toLowerCase() !== song.title.toLowerCase() && song.track) out.push(`track ${song.track} on ${String(r.title).toLowerCase()}`);
  else if (r.type) out.push(String(r.type).toLowerCase());
  if (r.year) out.push(String(r.year));
  return out;
}
