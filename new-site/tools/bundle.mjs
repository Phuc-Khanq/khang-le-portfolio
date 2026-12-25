#!/usr/bin/env node
/* src/ -> app.js with esbuild (three.js and Lenis included). Add --watch while working.
   --joined <file>: the museum as one page of the merged site (home3d/tools/join.mjs calls this). */
import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const watch = process.argv.includes('--watch');
const at = process.argv.indexOf('--joined');
const joined = at > 0 ? path.resolve(process.argv[at + 1]) : '';
const opts = {
  entryPoints: [path.join(ROOT, 'src/main.js')],
  outfile: joined || path.join(ROOT, 'app.js'),
  define: { __JOINED__: joined ? 'true' : 'false' },
  // the merged site has the 3D home page: the old one stays out of it completely
  plugins: joined ? [{ name: 'no-old-home', setup(b) { b.onLoad({ filter: /src[\\/]home[\\/]index\.js$/ }, () => ({ contents: 'export const mountHome = null;' })); } }] : [],
  bundle: true, format: 'esm', target: ['es2020', 'safari15'], minify: !watch,
  sourcemap: watch ? 'inline' : false, legalComments: 'none',
  splitting: false, logLevel: 'info',
  banner: { js: '/* khxngLX site v2. Source: src/ (bundled by tools/bundle.mjs). three.js (MIT), Lenis (MIT). */' },
};
if (watch) { const ctx = await esbuild.context(opts); await ctx.watch(); }
else { await esbuild.build(opts); }
