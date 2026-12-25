// Acceptance checks for the new site (the measured gates in cook/BRIEF.md and the spec's checks
// that a browser can prove). Needs the dev server (node tools/dev.mjs, port 5174) and Playwright.
//   node tools/check.mjs            all checks
//   PART=pages|widths|museum        only that part, so that parts can run side by side
//   JOINED=1 BASE=http://localhost:4173/works.html   the same on the merged site (its home page has its own checks)
// Prints PASS / FAIL per check with its requirement id, and exits 1 if anything failed.
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { tmpdir } from 'os';
import { fileURLToPath } from 'url';
import path from 'path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const AXE = readFileSync(path.join(here, '../node_modules/axe-core/axe.min.js'), 'utf8');
const BASE = process.env.BASE || 'http://localhost:5174/';
const content = JSON.parse(readFileSync(path.join(here, '../content.json'), 'utf8'));
const songs = content.songs.filter((s) => s.youtube);

const results = [];
const check = (id, name, ok, note = '') => { results.push({ id, name, ok, note }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${id.padEnd(7)} ${name}${note ? '  (' + note + ')' : ''}`); };
// errors from the YouTube embed itself are not the site's
// (the YouTube embed also logs a permissions-policy notice about compute pressure from inside its frame)
const ours = (list) => list.filter((e) => !/youtube|ytimg|googlevideo|doubleclick|google\.com|net::ERR_|Failed to load resource|Permissions policy violation: compute-pressure/i.test(e));

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const VIEW = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
};

async function page(vp, url) {
  const ctx = await browser.newContext(VIEW[vp]);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.goto(BASE + url, { waitUntil: 'load' });
  await p.waitForFunction(() => document.documentElement.classList.contains('is-ready'), null, { timeout: 45000 }).catch(() => {});
  await p.waitForTimeout(1500);
  return { p, ctx, errs };
}
async function axe(p) {
  await p.addScriptTag({ content: AXE });
  return p.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
    return r.violations.map((v) => `${v.id} x${v.nodes.length}`);
  });
}

// SH-01, SH-07, SH-08 and the console gate, on every route, desktop and phone
const part = (p) => !process.env.PART || process.env.PART === p;
const routes = [['#/', 'home'], ['#/works', 'museum'], ['#/works/gia-di', 'open CD'], ['#/works/list', 'list']].filter((r) => !process.env.JOINED || r[1] !== 'home');
for (const vp of part('pages') ? ['desktop', 'phone'] : []) {
  for (const [hash, name] of routes) {
    const { p, ctx, errs } = await page(vp, '?q=low' + hash);
    if (hash === '#/works/gia-di') await p.waitForTimeout(2500);
    const bad = ours(errs);
    check('SH-01', `${vp} ${name} loads with no console errors`, bad.length === 0, bad.slice(0, 2).join(' | '));
    const v = await axe(p);
    check('SH-07', `${vp} ${name}: axe finds no WCAG A/AA violations`, v.length === 0, v.join(', '));
    const visible = await p.evaluate(() => document.body.innerText);
    const junk = /\b(undefined|NaN|null|lorem|TODO)\b/.exec(visible);
    check('CT-05', `${vp} ${name}: no placeholder text on the page`, !junk, junk ? junk[0] : '');
    await ctx.close();
  }
}
for (const w of part('widths') ? [320, 375, 768, 1024, 1440, 1920] : []) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  const p = await ctx.newPage();
  let over = [];
  for (const [hash, name] of routes) {
    await p.goto(BASE + '?q=low' + hash, { waitUntil: 'load' });
    await p.waitForTimeout(1200);
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    if (sw > w) over.push(`${name} ${sw}px`);
  }
  check('SH-08', `no horizontal overflow at ${w} px`, over.length === 0, over.join(', '));
  await ctx.close();
}

// museum behaviour
if (part('museum')) {
  const { p, ctx } = await page('desktop', `?q=low&stats#/works`);
  const keys = await p.$$eval('.cd-keys a, .cd-keys button', (els) => els.length);
  check('MUS-06', 'every CD is also a keyboard control', keys >= songs.length, `${keys} controls, ${songs.length} songs`);
  const calls = await p.evaluate(() => window.__stats && window.__stats().calls);
  check('MUS-10', 'museum draws in at most 60 calls', calls > 0 && calls <= 60, `${calls} calls`);
  const f0 = await p.evaluate(() => window.__stats().frame);
  await p.waitForTimeout(2500);
  const f1 = await p.evaluate(() => window.__stats().frame);
  await p.waitForTimeout(1500);
  const f2 = await p.evaluate(() => window.__stats().frame);
  check('ST-03', 'nothing is drawn while nothing moves', f2 === f1, `frames ${f0} -> ${f1} -> ${f2}`);
  await p.mouse.move(700, 450);
  await p.mouse.wheel(0, 400);
  await p.waitForTimeout(400);
  const f3 = await p.evaluate(() => window.__stats().frame);
  check('MUS-02', 'the wheel walks (frames are drawn again)', f3 > f2, `frames ${f2} -> ${f3}`);
  // open from the keyboard list, close with Back
  const first = await p.$('.cd-keys a, .cd-keys button');
  await first.focus(); await p.keyboard.press('Enter');
  await p.waitForTimeout(2500);
  const open1 = await p.evaluate(() => ({ open: document.body.classList.contains('cd-open'), liner: !document.querySelector('.liner').hidden }));
  check('CD-01', 'Enter on a CD opens it with its liner card', open1.open && open1.liner, JSON.stringify(open1));
  const liner = await p.evaluate(() => ({
    title: !!document.querySelector('.liner-title')?.textContent.trim(),
    meta: /track|single/i.test(document.querySelector('.liner-meta')?.textContent || ''),
    links: document.querySelectorAll('.liner-links a').length,
    video: (() => { const r = document.querySelector('.liner-video').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })(),
  }));
  check('CD-04', 'liner card has title, track line and listening links', liner.title && liner.meta && liner.links >= 1, JSON.stringify(liner));
  check('CD-02', 'the player is visible and at least 200 x 200 css px', liner.video[0] >= 200 && liner.video[1] >= 200, liner.video.join(' x '));
  await p.goBack();
  await p.waitForTimeout(1600);
  const closed = await p.evaluate(() => !document.body.classList.contains('cd-open'));
  check('CD-05', 'browser Back closes the open CD', closed);
  await p.click('.view-list');
  await p.waitForTimeout(500);
  const rows = await p.$$eval('.list-row', (els) => els.length);
  check('MUS-08', 'list view lists every song', rows === songs.length, `${rows} rows`);
  await ctx.close();
}
if (part('museum')) {
  const { p, ctx } = await page('phone', `?q=low&stats#/works/gia-di`);
  await p.waitForTimeout(2500);
  const st = await p.evaluate(() => ({ open: document.body.classList.contains('cd-open'), title: document.querySelector('.liner-title')?.textContent }));
  check('CD-06', 'phone deep link opens that CD', st.open && /Già Đi/.test(st.title || ''), JSON.stringify(st));
  await p.keyboard.press('Escape');
  await p.waitForTimeout(1500);
  check('CD-05', 'phone Escape closes', await p.evaluate(() => !document.body.classList.contains('cd-open')));
  await ctx.close();
}

// CD-07: reduced motion: the CD is open at once, the disc does not spin, so drawing stops
if (part('museum')) {
  const ctx = await browser.newContext({ ...VIEW.desktop, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + `?q=low&stats#/works/gia-di`, { waitUntil: 'load' });
  await p.waitForFunction(() => document.body.classList.contains('cd-open'), null, { timeout: 45000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const f1 = await p.evaluate(() => window.__stats && window.__stats().frame);
  await p.waitForTimeout(2000);
  const f2 = await p.evaluate(() => window.__stats && window.__stats().frame);
  const open = await p.evaluate(() => document.body.classList.contains('cd-open'));
  check('CD-07', 'reduced motion: open at once and still (no spin, no redraw)', open && f1 === f2 && errs.length === 0, `open ${open}, frames ${f1} -> ${f2}`);
  await p.screenshot({ path: path.join(tmpdir(), 'check-cd07.png') });
  await ctx.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks pass`);
process.exit(failed.length ? 1 : 0);
