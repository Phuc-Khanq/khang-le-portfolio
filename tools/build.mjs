#!/usr/bin/env node
/* ============================================================
   Site build — khxngLX
   ------------------------------------------------------------
   Reads content.json, turns any new photo in artwork/ into the
   sizes the site needs, and writes the two generated files the
   page loads.

   Run:  npm run build          normal
         npm run build -- -f    redo every image from scratch

   Nothing is written unless the content checks out, so a bad
   edit can't take the live site down.
   ============================================================ */

import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTWORK = path.join(ROOT, 'artwork');
const ART = path.join(ROOT, 'art');
const SCRIPTS = path.join(ROOT, 'scripts');
const CONTENT = path.join(ROOT, 'content.json');

const SIZES = { sm: 900, lg: 1700 };      // long edge, px
const LQIP_V = 2;                          // bump to regenerate every blurred placeholder
const QUALITY = { sm: 75, lg: 78 };
const SOURCE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff'];

const FORCE = process.argv.includes('-f') || process.argv.includes('--force');

// ---- tiny console helpers ------------------------------------------
const c = {
  dim:  s => `\x1b[2m${s}\x1b[0m`,
  red:  s => `\x1b[31m${s}\x1b[0m`,
  green:s => `\x1b[32m${s}\x1b[0m`,
  amber:s => `\x1b[33m${s}\x1b[0m`,
  bold: s => `\x1b[1m${s}\x1b[0m`,
};

const problems = [];
const warnings = [];
const fail = (where, msg, hint) => problems.push({ where, msg, hint });
const warn = (msg) => warnings.push(msg);

// ---- sharp is optional-until-needed, so the error is friendly -------
let sharp;
try {
  ({ default: sharp } = await import('sharp'));
} catch {
  console.error(c.red('\nCould not load sharp, which resizes the photos.\n'));
  console.error('Run this once, then try again:\n');
  console.error(c.bold('  npm install\n'));
  process.exit(1);
}

/** _DSC9303.jpg -> dsc9303 — the id you reference in content.json */
const idFor = (filename) =>
  path.basename(filename, path.extname(filename)).replace(/^_+/, '').toLowerCase();

/** Strip _readme / _note keys so they never reach the browser. */
function stripNotes(value) {
  if (Array.isArray(value)) return value.map(stripNotes);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (!k.startsWith('_')) out[k] = stripNotes(v);
    }
    return out;
  }
  return value;
}

// ---- 1. read content.json ------------------------------------------
let raw, content;
try {
  raw = await fs.readFile(CONTENT, 'utf8');
} catch {
  console.error(c.red(`\nNo content.json found at ${CONTENT}\n`));
  process.exit(1);
}

try {
  content = JSON.parse(raw);
} catch (e) {
  console.error(c.red('\ncontent.json is not valid JSON.\n'));

  // Node phrases these three different ways, and only some carry a
  // position. A stray comma — much the most likely mistake here — gets
  // only a snippet, so fall back to finding that snippet in the file.
  let line = null, col = null;

  const lineCol = /\(line (\d+) column (\d+)\)/.exec(e.message);
  const pos = /position (\d+)/.exec(e.message);
  const snippet = /\.\.\."([\s\S]*?)"\.\.\./.exec(e.message);

  if (lineCol) {
    line = Number(lineCol[1]);
    col = Number(lineCol[2]);
  } else if (pos) {
    const upto = raw.slice(0, Number(pos[1]));
    line = upto.split('\n').length;
    col = upto.length - upto.lastIndexOf('\n');
  } else if (snippet) {
    const at = raw.indexOf(snippet[1]);
    if (at !== -1) {
      const upto = raw.slice(0, at);
      line = upto.split('\n').length;
      col = upto.length - upto.lastIndexOf('\n');
    }
  }

  if (line) {
    const lines = raw.split('\n');
    const from = Math.max(0, line - 3);
    console.error(c.dim(`  line ${line}:\n`));
    for (let i = from; i < Math.min(lines.length, line + 2); i++) {
      const n = String(i + 1).padStart(5);
      const isBad = i === line - 1;
      console.error((isBad ? c.red(n) : c.dim(n)) + '  ' + lines[i]);
      if (isBad && col) console.error(' '.repeat(6 + col) + c.red('^'));
    }
    console.error('');
  } else {
    console.error('  ' + e.message + '\n');
  }

  console.error(c.dim('  Usually a missing comma, a trailing comma before } or ],\n' +
                      '  or a quote that was never closed.\n'));
  process.exit(1);
}

// ---- 2. index whatever is sitting in artwork/ ----------------------
const sources = new Map();   // id -> absolute path
if (existsSync(ARTWORK)) {
  for (const f of await fs.readdir(ARTWORK)) {
    if (!SOURCE_EXT.includes(path.extname(f).toLowerCase())) continue;
    const id = idFor(f);
    if (sources.has(id)) {
      warn(`Two photos both map to the id "${id}": ` +
           `${path.basename(sources.get(id))} and ${f}. Using the first.`);
      continue;
    }
    sources.set(id, path.join(ARTWORK, f));
  }
}

// ---- 3. what does the content actually ask for? --------------------
const referenced = new Map();   // id -> [ 'songs[0] "Già Đi"', ... ]
const noteRef = (id, where) => {
  if (!id) return;
  if (!referenced.has(id)) referenced.set(id, []);
  referenced.get(id).push(where);
};

const releases = Array.isArray(content.releases) ? content.releases : [];
const songs = Array.isArray(content.songs) ? content.songs : [];
const stills = Array.isArray(content.stills) ? content.stills : [];
if (!stills.length) {
  warn('stills is empty, so the stills page is out of the menu until you add photos to it.');
}

if (content.projects) {
  warn('"projects" is no longer used — the wall and the song pages read "songs" now.');
}
if (!songs.length) warn('No songs in content.json — the wall will be empty.');

const isUrl = (u) => typeof u === 'string' && /^https:\/\//i.test(u);
const urlHint = 'Paste the whole link, starting with https://';

// releases: the albums and singles the songs belong to
const releaseIds = new Set();
releases.forEach((r, i) => {
  const at = `releases[${i}]`;
  if (!r.id) fail(at, 'missing "id"', 'A short name the songs point to, like "518".');
  else if (releaseIds.has(r.id)) fail(at, `duplicate id "${r.id}"`, 'Every release needs its own id.');
  else releaseIds.add(r.id);
  if (!r.title) fail(at, 'missing "title"');
  if (r.color && !/^#[0-9a-f]{6}$/i.test(r.color)) {
    fail(at, `color "${r.color}" isn't a colour`, 'Six-digit hex like "#00a302".');
  }
  for (const k of ['spotify', 'apple', 'youtube']) {
    if (r[k] && !isUrl(r[k])) fail(at, `"${k}" isn't a full web address`, urlHint);
  }
  if (r.released) {
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(r.released) && !isNaN(Date.parse(r.released + 'T00:00:00Z'));
    if (!ok) fail(at, `released "${r.released}" isn't a date`, 'Year-month-day, like "2025-11-11".');
  }
});

// songs: one tile on the wall and one page each
const seenSlugs = new Map();
songs.forEach((p, i) => {
  const at = `songs[${i}]`;
  const name = `${at} "${p.title || p.slug || '?'}"`;
  if (!p.slug) fail(at, 'missing "slug"', 'A short url-safe name, e.g. "gia-di".');
  if (!p.title) fail(at, 'missing "title"');

  if (p.slug) {
    if (seenSlugs.has(p.slug)) {
      fail(at, `duplicate slug "${p.slug}"`,
           `Already used by songs[${seenSlugs.get(p.slug)}]. Slugs are the page addresses, so they must be unique.`);
    } else {
      seenSlugs.set(p.slug, i);
    }
    if (!/^[a-z0-9-]+$/.test(p.slug)) {
      fail(at, `slug "${p.slug}" has characters that don't belong in an address`,
           'Lowercase letters, numbers and hyphens only.');
    }
  }

  if (!p.release) {
    fail(name, 'missing "release"', `One of: ${[...releaseIds].join(', ') || '(add a release first)'}`);
  } else if (!releaseIds.has(p.release)) {
    fail(name, `release "${p.release}" isn't in the releases list`, `Use one of: ${[...releaseIds].join(', ')}`);
  }

  // A YouTube id is the 11 characters after watch?v= — a whole link pasted
  // here is the likeliest mistake, so say exactly that.
  if (!p.youtube) {
    warn(`${name} has no youtube id — its page shows the links but no player.`);
  } else if (!/^[A-Za-z0-9_-]{11}$/.test(p.youtube)) {
    fail(name, `youtube "${p.youtube}" isn't a video id`,
         'Just the 11 characters after watch?v= in the link, e.g. "Wv7LUpoUMrM".');
  }
  for (const k of ['spotify', 'apple']) {
    if (p[k] && !isUrl(p[k])) fail(name, `"${k}" isn't a full web address`, urlHint);
  }

  // the track sheet: each part only shows once it has something in it
  if (p.credits != null) {
    if (!Array.isArray(p.credits)) {
      fail(name, 'credits should be a list', 'Like [ { "role": "producer", "name": "nlb" } ].');
    } else {
      p.credits.forEach((cr, k) => {
        if (!cr || typeof cr.role !== 'string' || typeof cr.name !== 'string' || !cr.role.trim() || !cr.name.trim()) {
          fail(`${name} credits[${k}]`, 'needs a "role" and a "name"', 'Like { "role": "producer", "name": "nlb" }.');
        }
      });
    }
  }
  for (const k of ['lyrics', 'notes']) {
    if (p[k] != null && typeof p[k] !== 'string') fail(name, `"${k}" should be plain text`);
  }
  if (p.gear != null && !(Array.isArray(p.gear) && p.gear.every(g => typeof g === 'string'))) {
    fail(name, 'gear should be a list of words', 'Like [ "Ableton Live", "SM7B" ].');
  }
  noteRef(p.img, name);
});

// the band under the first screen
const np = content.nowPlaying;
if (np) {
  if (!np.song || !seenSlugs.has(np.song)) {
    fail('nowPlaying.song', `"${np.song}" isn't a song slug`,
         'Use the slug of one of your songs, e.g. "gia-di".');
  }
  if (np.youtube && !/^[A-Za-z0-9_-]{11}$/.test(np.youtube)) {
    fail('nowPlaying.youtube', `"${np.youtube}" isn't a video id`,
         'Just the 11 characters after watch?v= in the link.');
  }
}

stills.forEach((s, i) => {
  const at = `stills[${i}]`;
  if (!s.img) fail(at, 'missing "img"', 'A still with no photo has nothing to show.');
  noteRef(s.img, `${at} "${s.cap || '?'}"`);
});

// merch — categories have to line up with what the products claim
const merch = content.merch;
const shopOn = !!merch && merch.show !== false;
if (merch && shopOn) {
  const cats = Array.isArray(merch.categories) ? merch.categories : [];
  if (!cats.length) {
    fail('merch.categories', 'no categories', 'The filter bars come from this list.');
  }
  if (!merch.season) warn('merch has no "season" — the big type at the top will be blank.');

  const seenIds = new Map();

  (merch.featured || []).forEach((p, i) => {
    const at = `merch.featured[${i}]`;
    if (!p.name) fail(at, 'missing "name"');

    // id is what the cart stores, so it has to be present and unique
    if (!p.id) {
      fail(at, 'missing "id"', 'A short unique name like "ga-ep-vinyl". The cart stores this.');
    } else if (seenIds.has(p.id)) {
      fail(at, `duplicate id "${p.id}"`,
           `Already used by merch.featured[${seenIds.get(p.id)}]. Two products sharing an id ` +
           `would share a cart line — adding one would change the other.`);
    } else {
      seenIds.set(p.id, i);
    }

    if (!p.category) {
      fail(at, 'missing "category"', `One of: ${cats.join(', ')}`);
    } else if (cats.length && !cats.includes(p.category)) {
      fail(at, `category "${p.category}" isn't in merch.categories`,
           `Add it to the list, or use one of: ${cats.join(', ')}. ` +
           `A product in a category with no bar can never be filtered to.`);
    }

    // Anything buyable needs a real price — a cart that can't total is worse
    // than a product that isn't for sale yet.
    if (p.available) {
      if (typeof p.price !== 'number' || !(p.price >= 0)) {
        fail(at, `"${p.name}" is available but has no numeric price`,
             'Set "price" to a number (no currency symbol), or set "available" to false.');
      }
      if (!merch.shop?.open) {
        warn(`${at} "${p.name}" is available but merch.shop.open is false, ` +
             `so checkout is still closed.`);
      }
    } else if (typeof p.price === 'number') {
      warn(`${at} "${p.name}" has a price but available is false — it shows as not purchasable.`);
    }

    noteRef(p.img, `${at} "${p.name || '?'}"`);
  });

  // Selling with nowhere to send people is the one thing that would take money
  // and lose the order.
  if (merch.shop?.open && !merch.shop?.checkoutUrl) {
    fail('merch.shop', 'open is true but checkoutUrl is empty',
         'Checkout has to hand off to a payment processor — a Stripe payment link, ' +
         'a Shopify cart, a Bandcamp page. Without one an order would go nowhere.');
  }

  // a bar nobody can reach anything through is worth flagging, not failing
  for (const cat of cats.slice(1)) {
    const used = (merch.featured || []).some(p => p.category === cat);
    if (!used) warn(`merch category "${cat}" has no products — its bar will show an empty grid.`);
  }
}

// social — an entry with no url renders as "soon" rather than a dead link
(content.social?.items || []).forEach((s, i) => {
  const at = `social.items[${i}]`;
  if (!s || !s.platform) {
    fail(at, 'missing "platform"');
    return;
  }
  if (s.url && !/^https?:\/\//i.test(s.url)) {
    fail(at, `"${s.url}" isn't a full web address`,
         'It needs to start with https:// or the browser treats it as a page on your own site.');
  }
  if (!s.url) warn(`social "${s.platform}" has no url yet — it shows as a "soon" row.`);
});

// the About headshot goes through the same pipeline as everything else
if (content.about?.headshot) {
  noteRef(content.about.headshot, 'about.headshot');
}

// the ID file beside the wordmark
const file = content.hero?.file;
if (content.hero?.portrait) {
  warn('hero.portrait is no longer used — the photo beside your name is now hero.file.portrait.');
}
if (file) {
  // No portrait: the ID file simply stays off the page (the name takes the
  // full width) until there's a photo meant for it.
  if (!file.portrait) {
    warn('hero.file has no portrait, so the ID file beside your name is hidden. ' +
         'Put an ID-style photo in artwork/ and set "portrait" to its id to bring it back.');
  } else {
    noteRef(file.portrait, 'hero.file.portrait');
  }

  if (file.focus != null) {
    const ok = Array.isArray(file.focus) && file.focus.length === 2 &&
               file.focus.every(n => typeof n === 'number' && n >= 0 && n <= 100);
    if (!ok) {
      fail('hero.file.focus', `${JSON.stringify(file.focus)} isn't two percentages`,
           'Write it like [45, 35] — percent from the left, then percent from the top.');
    }
  }
  if (file.zoom != null && !(typeof file.zoom === 'number' && file.zoom >= 1 && file.zoom <= 8)) {
    fail('hero.file.zoom', `${JSON.stringify(file.zoom)} isn't a zoom`,
         'A number from 1 (the whole width of the photo) up to about 4.');
  }

  if (file.sinceYear != null) {
    const y = file.sinceYear;
    if (!Number.isInteger(y) || y < 1950 || y > new Date().getFullYear()) {
      fail('hero.file.sinceYear', `${JSON.stringify(y)} isn't a year`,
           'A plain number like 2019, without quotes. Or null to leave the line off.');
    }
  } else {
    warn('hero.file.sinceYear is empty — the label reads "Artist" with no "since" line ' +
         'until you add the year you started.');
  }

  if (file.notes) {
    warn('hero.file.notes is no longer used — the handwritten notes now copy the song in ' +
         'nowPlaying. photoNote is the line with the arrow.');
  }
  for (const gone of ['tag', 'sinceWords']) {
    if (file[gone]) warn(`hero.file.${gone} is no longer shown on the ID file.`);
  }
}
if (content.marquee) {
  warn('"marquee" is no longer shown — the scrolling words were replaced by the song wall\'s own motion.');
}
if (content.hero?.eyebrow) {
  warn('hero.eyebrow is no longer shown — what you do goes in hero.statement, under your name.');
}

// Placeholders I couldn't fill in — nag until they're real.
const todos = [];
for (const s of (content.resume?.sections || [])) {
  for (const e of (s.entries || [])) {
    for (const [k, v] of Object.entries(e)) {
      if (typeof v === 'string' && /\bTODO\b/.test(v)) {
        todos.push(`resume "${s.title}" → ${k}: "${v}"`);
      }
    }
  }
}
if (todos.length) {
  warn(`${todos.length} resume placeholder${todos.length > 1 ? 's' : ''} still to fill in:`);
  for (const t of todos) warn(`    ${t}`);
}

(content.links || []).forEach((l, i) => {
  const at = `links[${i}]`;
  if (!l || !l.url) {
    fail(at, 'missing "url"');
  } else if (!/^https?:\/\//i.test(l.url)) {
    fail(at, `"${l.url}" isn't a full web address`,
         'It needs to start with https:// or the browser treats it as a page on your own site.');
  }
  if (l && !l.label) warn(`${at} has no label — the raw url will be shown instead.`);
});

// equal-length checks for the two morphing wordmarks
const pairs = [
  ['intro', content.intro?.from, content.intro?.to],
  ['hero.lineOne', content.hero?.lineOne?.from, content.hero?.lineOne?.to],
  ['hero.lineTwo', content.hero?.lineTwo?.from, content.hero?.lineTwo?.to],
];
for (const [where, from, to] of pairs) {
  if (from == null || to == null) {
    fail(where, 'needs both "from" and "to"');
  } else if (from.length !== to.length) {
    fail(where, `"${from}" and "${to}" are different lengths (${from.length} vs ${to.length})`,
         'The letters swap in place, so both words must have the same number of characters.');
  }
}

// ---- 4. can every referenced photo be found? -----------------------
for (const [id, wheres] of referenced) {
  const hasSource = sources.has(id);
  const hasBuilt = existsSync(path.join(ART, 'sm', `${id}.webp`)) &&
                   existsSync(path.join(ART, 'lg', `${id}.webp`));
  if (!hasSource && !hasBuilt) {
    fail(wheres[0], `img "${id}" — no photo found`,
         `Looked for artwork/${id}.jpg (any of ${SOURCE_EXT.join(', ')}), ` +
         `or an already-built art/sm/${id}.webp.\n` +
         `      Remember _DSC9303.jpg becomes the id "dsc9303".`);
  }
}

// ---- 5. stop here if anything is wrong -----------------------------
if (problems.length) {
  console.error(c.red(`\n✗ content.json — ${problems.length} problem${problems.length > 1 ? 's' : ''}\n`));
  for (const p of problems) {
    console.error(`  ${c.bold(p.where)}`);
    console.error(`    ${p.msg}`);
    if (p.hint) console.error(c.dim(`      ${p.hint}`));
    console.error('');
  }
  console.error(c.dim('  Nothing was written. The site on disk is untouched.\n'));
  process.exit(1);
}

// ---- 6. build the images -------------------------------------------
await fs.mkdir(path.join(ART, 'sm'), { recursive: true });
await fs.mkdir(path.join(ART, 'lg'), { recursive: true });

const media = {};
let built = 0, reused = 0;

for (const id of [...referenced.keys()].sort()) {
  const srcPath = sources.get(id);
  const out = {
    sm: path.join(ART, 'sm', `${id}.webp`),
    lg: path.join(ART, 'lg', `${id}.webp`),
  };
  const metaPath = path.join(ART, `${id}.json`);

  // Up to date already? Skip the expensive part.
  let fresh = false;
  if (!FORCE && existsSync(out.sm) && existsSync(out.lg) && existsSync(metaPath)) {
    if (!srcPath) {
      fresh = true;                       // original not on this machine; derivatives are all we have
    } else {
      const srcStat = await fs.stat(srcPath);
      const smStat = await fs.stat(out.sm);
      fresh = smStat.mtimeMs >= srcStat.mtimeMs;
    }
  }

  if (fresh) {
    media[id] = JSON.parse(await fs.readFile(metaPath, 'utf8'));
    // Placeholders from before the paper redesign were in colour; the
    // site shows grey prints now, so redo just the 24px blur in grey.
    if (media[id].lqipV !== LQIP_V) {
      media[id].lqip = await makeLqip(srcPath || out.lg);
      media[id].lqipV = LQIP_V;
      await fs.writeFile(metaPath, JSON.stringify(media[id]));
    }
    reused++;
    continue;
  }

  if (!srcPath) {
    // Derivatives exist but no metadata and no original — rebuild what we can.
    const probe = sharp(out.lg);
    const meta = await probe.metadata();
    media[id] = {
      w: meta.width, h: meta.height,
      ratio: Number((meta.width / meta.height).toFixed(4)),
      orient: meta.height > meta.width ? 'portrait' : 'landscape',
      lqip: await makeLqip(out.lg),
      lqipV: LQIP_V,
    };
    await fs.writeFile(metaPath, JSON.stringify(media[id]));
    reused++;
    continue;
  }

  const img = sharp(srcPath, { failOn: 'none' }).rotate();   // honour EXIF, then drop it
  const meta = await img.metadata();
  const w = meta.width, h = meta.height;

  for (const [key, edge] of Object.entries(SIZES)) {
    const scale = Math.min(1, edge / Math.max(w, h));
    await sharp(srcPath, { failOn: 'none' })
      .rotate()
      .resize(Math.round(w * scale), Math.round(h * scale), { fit: 'inside' })
      .webp({ quality: QUALITY[key], effort: 5 })
      .toFile(out[key]);
  }

  media[id] = {
    w, h,
    ratio: Number((w / h).toFixed(4)),
    orient: h > w ? 'portrait' : 'landscape',
    lqip: await makeLqip(srcPath),
    lqipV: LQIP_V,
  };
  await fs.writeFile(metaPath, JSON.stringify(media[id]));

  const kb = (await fs.stat(out.sm)).size + (await fs.stat(out.lg)).size;
  console.log(`  ${c.green('+')} ${id.padEnd(12)} ${String(w)}x${h} ${c.dim('→ ' + Math.round(kb / 1024) + ' KB')}`);
  built++;
}

// ---- 6b. the photocopy for the ID file -----------------------------
// A halftone of the portrait, plus a colour crop of exactly the same
// framing for the hover reveal. Made from the camera original when it's
// on this machine, otherwise from the large web copy. Skipped when
// nothing about it has changed.
const HT = { w: 640, h: 800, cell: 6.4, black: 0.06, gamma: 0.92, version: 2 };
let fileMedia = null;

if (file?.portrait && media[file.portrait]) {
  fileMedia = await makePhotocopy(file.portrait, file);
}

async function makePhotocopy(id, f) {
  const dir = path.join(ART, 'ht');
  await fs.mkdir(dir, { recursive: true });

  const src = sources.get(id) || path.join(ART, 'lg', `${id}.webp`);
  const focus = Array.isArray(f.focus) ? f.focus : [50, 40];
  const zoom = typeof f.zoom === 'number' ? f.zoom : 1;
  const srcStat = await fs.stat(src);

  const key = JSON.stringify({
    ...HT, src: path.basename(src), mtime: Math.round(srcStat.mtimeMs), focus, zoom,
  });
  const v = createHash('sha1').update(key).digest('hex').slice(0, 8);
  const out = {
    ht: path.join(dir, `${id}.webp`),
    color: path.join(dir, `${id}.color.webp`),
    meta: path.join(dir, `${id}.json`),
  };
  // ?v= changes whenever the crop does, so browsers never show a stale copy
  const result = { id, ht: `ht/${id}.webp?v=${v}`, color: `ht/${id}.color.webp?v=${v}`, w: HT.w, h: HT.h };

  if (!FORCE && existsSync(out.ht) && existsSync(out.color) && existsSync(out.meta)) {
    try {
      if (JSON.parse(await fs.readFile(out.meta, 'utf8')).key === key) return result;
    } catch { /* unreadable — just rebuild it */ }
  }

  // The crop: a 4:5 window, zoom-times narrower than the photo, centred
  // on the focus point and kept inside the frame.
  const m = await sharp(src, { failOn: 'none' }).metadata();
  const turned = (m.orientation || 1) >= 5;          // EXIF says it's on its side
  const W = turned ? m.height : m.width;
  const H = turned ? m.width : m.height;
  let cw = W / zoom;
  let ch = cw * HT.h / HT.w;
  if (ch > H) { ch = H; cw = ch * HT.w / HT.h; }
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const left = Math.round(clamp(W * focus[0] / 100 - cw / 2, 0, W - cw));
  const top = Math.round(clamp(H * focus[1] / 100 - ch / 2, 0, H - ch));
  const region = {
    left, top,
    width: Math.min(Math.round(cw), W - left),
    height: Math.min(Math.round(ch), H - top),
  };

  const crop = () => sharp(src, { failOn: 'none' })
    .rotate()
    .extract(region)
    .resize(HT.w, HT.h, { fit: 'fill' });

  await crop().webp({ quality: 80, effort: 5 }).toFile(out.color);

  const { data } = await crop().grayscale().normalise().raw().toBuffer({ resolveWithObject: true });
  await sharp(halftone(data, HT), { raw: { width: HT.w, height: HT.h, channels: 4 } })
    .webp({ lossless: true, effort: 6 })
    .toFile(out.ht);

  await fs.writeFile(out.meta, JSON.stringify({ key, region }));

  const kb = Math.round(((await fs.stat(out.ht)).size + (await fs.stat(out.color)).size) / 1024);
  console.log(`  ${c.green('+')} ${('photocopy ' + id).padEnd(22)} ${c.dim('→ ' + kb + ' KB')}`);
  return result;
}

/** Grey pixels in, ink-on-transparent halftone out. A 45° dot screen:
    light areas become small dots, dark areas merge into ink with paper
    showing through as holes — then a few flecks and dropouts, because a
    real copier is never clean. Four alpha levels compress about five
    times smaller than smooth ones and look identical at this size. */
function halftone(grey, { w, h, cell, black, gamma }) {
  const A = Math.PI / 4, cs = Math.cos(A), sn = Math.sin(A), TAU = Math.PI * 2;
  const rgba = Buffer.alloc(w * h * 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let t = Math.pow(grey[i] / 255, gamma);
      t = black + (1 - black) * t;                 // toner never quite reaches solid
      const u = (x * cs + y * sn) / cell;
      const v = (y * cs - x * sn) / cell;
      const screen = (Math.cos(TAU * u) + Math.cos(TAU * v)) / 4 + 0.5;
      let a = Math.min(1, Math.max(0, (1 - t - screen) * 4 + 0.5));
      const r = rnd();
      if (r < 0.0035) a = Math.max(a, 0.85);       // a stray fleck
      else if (r < 0.012) a *= 0.35;               // a dropout
      a = Math.round(a * 3) / 3;
      rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = 26;   // ink, #1a1a1a
      rgba[i * 4 + 3] = Math.round(a * 238);
    }
  }
  return rgba;
}

async function makeLqip(file) {
  const buf = await sharp(file, { failOn: 'none' })
    .rotate()
    .resize(24, 24, { fit: 'inside' })
    .grayscale()
    .webp({ quality: 40 })
    .toBuffer();
  return 'data:image/webp;base64,' + buf.toString('base64');
}

// ---- 7. write the generated files ----------------------------------
const banner = (src) =>
  `/* Generated by tools/build.mjs from ${src} — do not edit by hand.\n` +
  `   Change ${src} and run: npm run build */\n`;

const mediaLines = Object.keys(media).sort().map(id => {
  const m = media[id];
  return `    '${id}': { w: ${m.w}, h: ${m.h}, ratio: ${m.ratio}, ` +
         `orient: '${m.orient}', lqip: '${m.lqip}' },`;
});

await fs.writeFile(
  path.join(SCRIPTS, 'media.js'),
  banner('the photos in artwork/') +
  `window.KLMedia = {\n  base: 'art/',\n  images: {\n${mediaLines.join('\n')}\n  }` +
  (fileMedia ? `,\n  file: ${JSON.stringify(fileMedia)}` : '') +
  `\n};\n`
);

await fs.writeFile(
  path.join(SCRIPTS, 'content.js'),
  banner('content.json') +
  `window.KLContent = ${JSON.stringify(stripNotes(content), null, 2)};\n`
);

// ---- 7b. fill the generated regions of index.html -------------------
// The intro word has to be in the HTML itself rather than built by JS,
// or the site paints first and the overlay drops on top of it. These
// markers let content.json stay the single source of truth anyway.
const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

function glyphSpans(from, to) {
  let out = '', n = 0;
  for (let i = 0; i < from.length; i++) {
    const a = from[i], b = to[i];
    out += a === b
      ? `<span class="g">${esc(a)}</span>`
      : `<span class="g g--swap" style="--n:${n++}"><i>${esc(a)}</i><i>${esc(b)}</i></span>`;
  }
  return out;
}

const site = content.site || {};
const artist = site.artistName || '';
const given = site.givenName || '';
const headline = `${artist}${site.tagline ? ' — ' + site.tagline : ''}`;

const regions = {
  head: [
    `  <title>${esc(headline)}</title>`,
    `  <meta name="description" content="${esc(site.description || '')}">`,
    `  <meta property="og:title" content="${esc(artist)}">`,
    `  <meta property="og:description" content="${esc(site.description || '')}">`,
    `  <meta property="og:type" content="website">`,
  ].join('\n'),

  intro: '      ' + glyphSpans(content.intro.from, content.intro.to),

  mark: `    <a class="mark" href="#/" data-magnetic aria-label="${esc(artist)} — home">${esc(artist)}</a>`,

  // merch.show decides whether the shop exists at all: its nav link and
  // the cart icon come and go together
  nav: [
    `        <li><a href="#/songs"  data-nav="songs"  data-magnetic>songs</a></li>`,
    // no photos, no stills page in the menu
    stills.length ? `        <li><a href="#/stills" data-nav="stills" data-magnetic>stills</a></li>` : null,
    shopOn ? `        <li><a href="#/merch"  data-nav="merch"  data-magnetic>merch</a></li>` : null,
    `        <li><a href="#/about"  data-nav="about"  data-magnetic>about</a></li>`,
  ].filter(Boolean).join('\n'),

  cart: shopOn ? [
    `    <a class="cartlink" href="#/cart" data-nav="cart" aria-label="cart">`,
    `      <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" focusable="false">`,
    `        <path d="M4 7h16l-1.3 11.2a2 2 0 0 1-2 1.8H7.3a2 2 0 0 1-2-1.8L4 7Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>`,
    `        <path d="M8.5 9.5V6a3.5 3.5 0 0 1 7 0v3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`,
    `      </svg>`,
    `      <span class="cartlink__count" data-cart-count hidden>0</span>`,
    `    </a>`,
  ].join('\n') : `    <!-- merch.show is false in content.json: no shop, no cart -->`,

  foot: (() => {
    const middle = [];
    if (site.email) {
      middle.push(`<a href="mailto:${esc(site.email)}">${esc(site.email)}</a>`);
    }
    for (const l of (content.links || [])) {
      if (!l || !l.url) continue;
      middle.push(
        `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">` +
        `${esc(l.label || l.url)}</a>`
      );
    }
    return [
      `    <span>${esc(site.footerNote || '')}</span>`,
      `    <span>${middle.join(' &middot; ')}</span>`,
      `    <span>&copy; <span id="year">${new Date().getFullYear()}</span> ` +
        `${esc(artist)}${given ? ' &middot; ' + esc(given) : ''}</span>`,
    ].join('\n');
  })(),
};

const indexPath = path.join(ROOT, 'index.html');
let html = await fs.readFile(indexPath, 'utf8');
let injected = 0;

for (const [name, body] of Object.entries(regions)) {
  const re = new RegExp(
    `(<!-- build:${name}:start[^>]*-->)[\\s\\S]*?(<!-- build:${name}:end -->)`
  );
  if (!re.test(html)) {
    warn(`index.html has no "build:${name}" markers — that region was left alone.`);
    continue;
  }
  html = html.replace(re, `$1\n${body}\n    $2`);
  injected++;
}

if (injected) await fs.writeFile(indexPath, html);

// ---- 8. housekeeping warnings --------------------------------------
for (const id of sources.keys()) {
  if (!referenced.has(id)) {
    warn(`artwork/${path.basename(sources.get(id))} isn't used by anything in content.json.`);
  }
}
for (const dir of ['sm', 'lg']) {
  const d = path.join(ART, dir);
  if (!existsSync(d)) continue;
  for (const f of await fs.readdir(d)) {
    if (!f.endsWith('.webp')) continue;
    const id = path.basename(f, '.webp');
    if (!referenced.has(id)) warn(`art/${dir}/${f} is left over — nothing references "${id}".`);
  }
}

{
  const d = path.join(ART, 'ht');
  if (existsSync(d)) {
    for (const f of await fs.readdir(d)) {
      const id = f.split('.')[0];
      if (id !== file?.portrait) warn(`art/ht/${f} is left over — the ID file now uses "${file?.portrait || 'nothing'}".`);
    }
  }
}

// ---- 9. report ------------------------------------------------------
if (warnings.length) {
  console.log(c.amber(`\n  ${warnings.length} thing${warnings.length > 1 ? 's' : ''} worth a look:`));
  for (const w of warnings) console.log(c.dim(`    · ${w}`));
}

console.log(
  `\n${c.green('✓')} ${songs.length} songs, ${releases.length} releases, ${stills.length} stills, ` +
  `${Object.keys(media).length} photos ` +
  c.dim(`(${built} built, ${reused} already current)`) + '\n'
);
