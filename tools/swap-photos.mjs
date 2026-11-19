#!/usr/bin/env node
/* ============================================================
   One time only: take the photo-shoot pictures off the site
   and off GitHub, and keep them for the next release.
   ------------------------------------------------------------
   Run it by double-clicking swap-photos.bat.

   1. Moves every photo in artwork/ that isn't a song cover
      (cover-*.jpg), and the web copies made from them in art/,
      into next-release/. Nothing is deleted. next-release/ is
      in .gitignore, so none of it goes to GitHub again.
   2. Builds the site with the YouTube covers.
   3. Gives the repo a fresh history: the old history (which has
      the photos in every old version) is kept on this computer
      in next-release/old-git-history, and GitHub gets one new
      version with no photos in it. It asks you to type YES
      before it touches GitHub.

   If the push fails (no internet, sign-in), run it again: it
   picks up where it stopped and only retries the push.
   ============================================================ */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NEXT = path.join(ROOT, 'next-release');
const OLD_GIT = path.join(NEXT, 'old-git-history');
const DEFAULT_REMOTE = 'https://github.com/Phuc-Khanq/khang-le-portfolio.git';

const dim = s => `\x1b[2m${s}\x1b[0m`;
const red = s => `\x1b[31m${s}\x1b[0m`;
const green = s => `\x1b[32m${s}\x1b[0m`;
const bold = s => `\x1b[1m${s}\x1b[0m`;

const run = (cmd, args, opts = {}) =>
  spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', ...opts });
const loud = (cmd, args) => run(cmd, args, { stdio: 'inherit' });
const git = (...args) => run('git', args);
const out = r => (r.stdout || '').trim();

function stop(msg, hint) {
  console.error(red(`\n  ${msg}`));
  if (hint) console.error(dim(`  ${hint}`));
  console.error('');
  process.exit(1);
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, a => { rl.close(); resolve(a.trim()); }));
}

// move a file or folder into next-release/, never over something already there
function stash(from, toDir) {
  fs.mkdirSync(toDir, { recursive: true });
  let to = path.join(toDir, path.basename(from));
  if (fs.existsSync(to)) {
    const ext = path.extname(to);
    to = path.join(toDir, `${path.basename(to, ext)}-${Date.now()}${ext}`);
  }
  try {
    fs.renameSync(from, to);
  } catch (e) {
    stop(`Couldn't move ${path.relative(ROOT, from)} (${e.code}).`,
         'Close anything that has it open (a photo viewer, VS Code), then run this again.');
  }
  return to;
}

console.log(bold('\n  Moving the photo-shoot pictures to next-release/\n'));

if (git('--version').status !== 0) stop('Git isn\'t installed or isn\'t on PATH.');

// ---- 1. the photos leave the site (moved, not deleted) ------------------
// Anything content.json still uses stays: the song covers, the avatar, and
// any photo added after the shoot ones. Everything else in artwork/ goes.
const idFor = f => path.basename(f, path.extname(f)).replace(/^_+/, '').toLowerCase();
const keep = new Set();
try {
  const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'content.json'), 'utf8'));
  const add = id => { if (typeof id === 'string' && id) keep.add(id.toLowerCase()); };
  (c.songs || []).forEach(s => add(s.img));
  (c.stills || []).forEach(s => add(s.img));
  (c.merch?.items || []).forEach(m => add(m.img));
  add(c.about?.headshot);
  add(c.hero?.file?.portrait);
} catch (e) {
  stop('Couldn\'t read content.json, so nothing was moved.', e.message);
}
const kept = f => keep.has(idFor(f)) || f.toLowerCase().startsWith('cover-');

let moved = 0;

const ARTWORK = path.join(ROOT, 'artwork');
if (fs.existsSync(ARTWORK)) {
  for (const f of fs.readdirSync(ARTWORK)) {
    if (kept(f)) continue;                                       // still on the site
    stash(path.join(ARTWORK, f), path.join(NEXT, 'photos'));
    moved++;
  }
}

const ART = path.join(ROOT, 'art');
for (const sub of ['sm', 'lg']) {
  const d = path.join(ART, sub);
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d)) {
    if (kept(f)) continue;
    stash(path.join(d, f), path.join(NEXT, 'web-copies', sub));
    moved++;
  }
}
const HT = path.join(ART, 'ht');                                   // the photocopied ID print
for (const f of fs.existsSync(HT) ? fs.readdirSync(HT) : []) {
  if (keep.has(f.split('.')[0].toLowerCase())) continue;          // the current avatar's print
  stash(path.join(HT, f), path.join(NEXT, 'web-copies', 'ht'));
  moved++;
}
for (const f of fs.existsSync(ART) ? fs.readdirSync(ART) : []) {
  // per-photo notes (dsc9303.json…) and the old manifest; the cursor stays
  if (f.endsWith('.json') && !kept(f)) {
    stash(path.join(ART, f), path.join(NEXT, 'web-copies'));
    moved++;
  }
}
console.log(moved ? green(`  ✓ Moved ${moved} file${moved > 1 ? 's' : ''} into next-release/`)
                  : dim('  Nothing left to move — already done.'));

// ---- 2. build with the covers --------------------------------------------
console.log(bold('\n  Building the site\n'));
if (loud(process.execPath, [path.join(ROOT, 'tools', 'build.mjs')]).status !== 0) {
  stop('The build failed — nothing went to GitHub.', 'Fix what it reported above and run this again.');
}

// ---- 3. a fresh history for GitHub ----------------------------------------
const alreadyFresh = fs.existsSync(path.join(OLD_GIT, '.git')) &&
                     out(git('config', '--get', 'khxng.fresh')) === 'true';

if (!alreadyFresh) {
  if (!fs.existsSync(path.join(ROOT, '.git'))) stop('This folder isn\'t a git repository.');

  const remote = out(git('remote', 'get-url', 'origin')) || DEFAULT_REMOTE;
  const name = out(git('config', 'user.name'));
  const email = out(git('config', 'user.email'));

  console.log(bold('\n  About to give GitHub a fresh history'));
  console.log(dim(`  ${remote}`));
  console.log(`
  Every old version of the site on GitHub still has the photo-shoot
  pictures in it. This replaces all of them with ONE new version that
  has no photos. The old history stays on this computer, in
  next-release/old-git-history — but on GitHub it can't be undone.
`);
  const answer = await ask('  Type YES to go ahead (anything else stops here): ');
  if (answer !== 'YES') stop('Stopped. Nothing went to GitHub.', 'The photos are still moved into next-release/; run this again when you\'re ready.');

  fs.mkdirSync(OLD_GIT, { recursive: true });
  if (fs.existsSync(path.join(OLD_GIT, '.git'))) stop('next-release/old-git-history/.git already exists.', 'Move it somewhere else first, then run this again.');
  try {
    fs.renameSync(path.join(ROOT, '.git'), path.join(OLD_GIT, '.git'));
  } catch (e) {
    stop(`Couldn't move the old history aside (${e.code}).`, 'Close VS Code or anything else using this folder, then run this again.');
  }

  if (git('init').status !== 0) stop('git init failed.');
  git('symbolic-ref', 'HEAD', 'refs/heads/main');
  git('config', 'khxng.fresh', 'true');
  if (name && !out(git('config', 'user.name'))) git('config', 'user.name', name);
  if (email && !out(git('config', 'user.email'))) git('config', 'user.email', email);
  git('remote', 'add', 'origin', remote);
}

// last check before anything leaves: no shoot photo is in what we're sending
if (loud('git', ['add', '-A']).status !== 0) stop('git add failed.');
const tracked = out(git('ls-files'));
const leaks = tracked.split('\n').filter(f => /(^|\/)(dsc|haz|_dsc)\d+|^artwork\/|^next-release\//i.test(f));
if (leaks.length) {
  stop(`Refusing to push: ${leaks.length} photo file(s) would go up, e.g. ${leaks[0]}`,
       'Check .gitignore has artwork/ and next-release/ in it.');
}

if (out(git('status', '--porcelain'))) {
  const msg = alreadyFresh ? 'Update site content'
    : 'khxngLX: song covers from YouTube; the shoot photos are saved for the next release';
  if (loud('git', ['commit', '-q', '-m', msg]).status !== 0) stop('git commit failed — see above.');
}

console.log(bold('\n  Sending it to GitHub\n'));
if (loud('git', ['push', '--force', '-u', 'origin', 'main']).status !== 0) {
  stop('The push didn\'t go through. Nothing is lost.',
       'Check your internet / GitHub sign-in, then run swap-photos.bat again — it only retries the push.');
}

console.log(green('\n  ✓ Done. GitHub now has the site with the song covers and no shoot photos.'));
console.log(dim('  The photos are in next-release/photos (originals) and next-release/web-copies.'));
console.log(dim('  The old history is in next-release/old-git-history.'));
console.log(dim('  From now on, publish with ship.bat as usual. Pages takes a minute or two.\n'));
