#!/usr/bin/env node
/* ============================================================
   Build: checks content.json, makes the square covers, and
   writes the static parts of index.html (title, description,
   social card, the no-JavaScript song list).
   Spec: SPEC-content.md (CT-02, CT-03, CT-05), SPEC-shell.md (SH-06)

   Run:  node tools/build.mjs
   Never stops the site from loading: problems are printed in
   plain words and the rest of the build still runs.
   ============================================================ */

import fs from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ART = path.resolve(ROOT, '..', 'artwork');            // the photos live one level up, as on the live site
const COVERS = path.join(ROOT, 'media', 'covers');
const SIZE = 640;
const MAX_KB = 120;

const problems = [];
const warn = (where, what) => problems.push(`  ${where}: ${what}`);
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function main() {
  const raw = await fs.readFile(path.join(ROOT, 'content.json'), 'utf8');
  let c;
  try { c = JSON.parse(raw); }
  catch (e) { console.error('content.json is not valid JSON: ' + e.message + '\nLook for a missing comma or quote near that spot.'); process.exit(1); }

  validate(c);
  await covers(c);
  await writeIndex(c);

  if (problems.length) { console.log('\nThings to look at in content.json:'); console.log(problems.join('\n')); }
  else console.log('content.json looks good.');
}

function validate(c) {
  const releases = new Set((c.releases || []).map((r) => r.id));
  (c.releases || []).forEach((r, i) => {
    if (!r.id) warn(`releases[${i}]`, 'id is empty');
    if (!r.title) warn(`releases[${i}]`, 'title is empty');
    if (r.color && !/^#[0-9a-f]{6}$/i.test(r.color)) warn(`releases[${i}].color`, 'should look like #00a302');
  });
  const slugs = new Set();
  (c.songs || []).forEach((s, i) => {
    const at = `songs[${i}]${s.title ? ' (' + s.title + ')' : ''}`;
    if (!s.slug) warn(at, 'slug is empty');
    else if (!/^[a-z0-9-]+$/.test(s.slug)) warn(at + '.slug', 'use only lowercase letters, numbers and hyphens');
    if (slugs.has(s.slug)) warn(at + '.slug', 'is used twice');
    slugs.add(s.slug);
    if (!s.title) warn(at, 'title is empty');
    if (!releases.has(s.release)) warn(at + '.release', `"${s.release}" is not a release id`);
    if (!s.youtube) warn(at + '.youtube', 'is empty, so the CD has nothing to play');
    else if (!/^[\w-]{11}$/.test(s.youtube)) warn(at + '.youtube', 'should be the 11-character video id (the part after watch?v=)');
    const f = s.cover && s.cover.focus;
    if (f && (!Array.isArray(f) || f.length !== 2 || f.some((n) => typeof n !== 'number' || n < 0 || n > 100))) warn(at + '.cover.focus', 'should be two numbers from 0 to 100, like [50, 50]');
  });
  const spots = ['forehead', 'forehead-left', 'forehead-right', 'temple-left', 'temple-right', 'cheekbone-left', 'cheekbone-right', 'cheek-left', 'cheek-right', 'nose', 'chin', 'jaw-left', 'jaw-right', 'ear-left', 'ear-right', 'neck', 'chest'];
  const styles = ['word', 'label', 'cover', 'badge', 'stamp', 'tape', 'icon'];
  const used = new Map();
  (c.stickers || []).forEach((s, i) => {
    const at = `stickers[${i}]${s.id ? ' (' + s.id + ')' : ''}`;
    if (!s.id) warn(at, 'id is empty');
    if (!spots.includes(s.spot)) warn(at + '.spot', `"${s.spot}" is not a spot; use one of: ${spots.join(', ')}`);
    if (used.has(s.spot)) warn(at + '.spot', `"${s.spot}" is already taken by ${used.get(s.spot)}; stickers would overlap`);
    used.set(s.spot, s.id);
    if (!styles.includes(s.style)) warn(at + '.style', `"${s.style}" is not a style; use one of: ${styles.join(', ')}`);
    if (s.style === 'cover' && s.release && !releases.has(s.release)) warn(at + '.release', `"${s.release}" is not a release id`);
    if (s.stop !== false && !s.title) warn(at, 'has no title, so it gets no résumé text (set "stop": false if that is on purpose)');
    for (const k of ['title', 'subtitle', 'period', 'note']) if (/\bTODO\b/i.test(s[k] || '')) warn(at + '.' + k, 'still says TODO');
  });
  if (c.head && c.head.file && !existsSync(path.join(ROOT, c.head.file))) warn('head.file', `"${c.head.file}" is not in the folder, so the stand-in head is used`);
}

async function covers(c) {
  let sharp;
  try { sharp = (await import('sharp')).default; }
  catch (e) { warn('covers', 'sharp is not installed (run npm install in the project folder), covers not updated'); return; }
  await fs.mkdir(COVERS, { recursive: true });
  let made = 0;
  for (const s of c.songs || []) {
    const src = path.join(ART, (s.img || 'cover-' + s.slug) + '.jpg');
    const out = path.join(COVERS, s.slug + '.jpg');
    if (!existsSync(src)) { warn(`songs (${s.slug})`, `no image at artwork/${path.basename(src)}`); continue; }
    if (existsSync(out) && statSync(out).mtimeMs > statSync(src).mtimeMs && statSync(out).mtimeMs > statSync(path.join(ROOT, 'content.json')).mtimeMs) continue;
    const meta = await sharp(src).metadata();
    const side = Math.min(meta.width, meta.height);
    const [fx, fy] = (s.cover && s.cover.focus) || [50, 50];
    const left = Math.round(Math.min(meta.width - side, Math.max(0, (fx / 100) * meta.width - side / 2)));
    const top = Math.round(Math.min(meta.height - side, Math.max(0, (fy / 100) * meta.height - side / 2)));
    let q = 84;
    for (;;) {
      await sharp(src).extract({ left, top, width: side, height: side }).resize(SIZE, SIZE).jpeg({ quality: q, mozjpeg: true }).toFile(out);
      if (statSync(out).size / 1024 <= MAX_KB || q <= 60) break;
      q -= 6;
    }
    made++;
  }
  console.log(`Covers: ${made} made, ${(c.songs || []).length - made} already up to date.`);
}

async function writeIndex(c) {
  const file = path.join(ROOT, 'index.html');
  let html = await fs.readFile(file, 'utf8');
  const site = c.site || {};
  const title = `${site.artistName || 'khxngLX'} · ${site.givenName || ''}`.trim();
  const desc = site.description || '';
  const head = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:type" content="website">`,
    `<meta name="twitter:card" content="summary_large_image">`,
  ].join('\n  ');
  const groups = (c.releases || []).map((r) => ({ r, songs: (c.songs || []).filter((s) => s.release === r.id).sort((a, b) => (a.track || 0) - (b.track || 0)) }));
  const list = [
    `<h1>${esc(site.artistName)}</h1>`,
    `<p>${esc(desc)} This site uses JavaScript for its 3D rooms; here are the songs.</p>`,
    ...groups.filter((g) => g.songs.length).map((g) => `<h2>${esc(g.r.title)} (${esc(g.r.type)}, ${esc(g.r.year)})</h2>\n      <ol>${g.songs.map((s) => `<li><a href="https://www.youtube.com/watch?v=${esc(s.youtube)}">${esc(s.title)}${s.feat ? ' (with ' + esc(s.feat) + ')' : ''}</a></li>`).join('')}</ol>`),
  ].join('\n      ');
  html = html.replace(/<!-- build:head -->[\s\S]*?<!-- \/build:head -->/, `<!-- build:head -->\n  ${head}\n  <!-- /build:head -->`);
  html = html.replace(/<!-- build:noscript -->[\s\S]*?<!-- \/build:noscript -->/, `<!-- build:noscript -->\n      ${list}\n      <!-- /build:noscript -->`);
  await fs.writeFile(file, html);
}

main().catch((e) => { console.error(e); process.exit(1); });
