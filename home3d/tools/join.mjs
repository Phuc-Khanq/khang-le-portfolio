// Merges the two pages into one finished site in ../dist (git ignores it; nothing is published):
//   index.html   the 3D home page           (home3d/)
//   works.html   the museum of his works     (new-site/)
// and the one content.json and media/ they share. The two stay separate projects to work on; run this again after
// a change, or just open preview-home.bat, which does.
//   node tools/join.mjs [--if-older]
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const home = resolve(fileURLToPath(new URL('..', import.meta.url))), root = resolve(home, '..'), museum = join(root, 'new-site')
const out = join(root, 'dist'), next = join(root, 'dist-next'), MARK = '.made-by-join'

const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]))
const sources = [
  ...['src', 'public'].flatMap((d) => files(join(home, d))), ...['index.html', 'vite.config.ts', 'package.json', 'LICENSE'].map((f) => join(home, f)),
  ...['src', 'styles', 'media'].flatMap((d) => files(join(museum, d))), ...['index.html', 'content.json', 'tools/bundle.mjs'].map((f) => join(museum, f)),
  fileURLToPath(import.meta.url),
]
const newest = Math.max(...sources.map((f) => statSync(f).mtimeMs))
if (process.argv.includes('--if-older') && existsSync(join(out, MARK)) && statSync(join(out, MARK)).mtimeMs > newest) {
  console.log('The merged site is up to date.')
  process.exit(0)
}
// never clear a folder this script did not make
for (const d of [out, next]) if (existsSync(d) && !existsSync(join(d, MARK))) stop(`${d} exists and was not made by this script. Move it away first.`)
function stop(why) {
  console.error('\n  Not merged: ' + why + '\n  The last good version is untouched.\n')
  process.exit(1)
}
const run = (what, cmd, cwd) => {
  const r = spawnSync(cmd, { cwd, shell: true, encoding: 'utf8' })
  if (r.status !== 0) stop(`${what} did not build.\n${(r.stdout || '') + (r.stderr || '')}`.slice(0, 2500))
}

console.log('Building the home page ...')
run('the home page', 'npm run build', home)
rmSync(next, { recursive: true, force: true })
mkdirSync(next)
writeFileSync(join(next, MARK), new Date().toISOString() + '\n')
cpSync(join(home, 'dist'), next, { recursive: true })
const front = readFileSync(join(next, 'index.html'), 'utf8')
if (!front.includes('<html lang="en">')) stop('home3d/index.html no longer starts with <html lang="en">')
writeFileSync(join(next, 'index.html'), front.replace('<html lang="en">', '<html lang="en" data-site="merged">')) // the home page then fetches the museum ahead

console.log('Building the museum ...')
run('the museum', `node tools/bundle.mjs --joined "${join(next, 'works.js')}"`, museum)
let html = readFileSync(join(museum, 'index.html'), 'utf8')
const swap = (from, to) => {
  if (!html.includes(from)) stop(`new-site/index.html no longer contains ${from}`)
  html = html.replaceAll(from, to)
}
swap('href="#/"', 'href="./"') // his name and "About" lead to the 3D home page
swap('src="app.js"', 'src="works.js"')
swap('href="styles/site.css"', 'href="works.css"')
swap('  <div class="grain" aria-hidden="true"></div>\n'.replace('\n', html.includes('\r\n') ? '\r\n' : '\n'), '') // he wants no grain anywhere
swap('content="#e7e5e2"', 'content="#0c0c0d"') // the browser's own bar, as dark as the room
html = html.replace(/<title>[^<]*<\/title>/, '<title>Works · khxngLX</title>')
writeFileSync(join(next, 'works.html'), html)
cpSync(join(museum, 'styles/site.css'), join(next, 'works.css'))

// what both share; from media/ only what a page really asks for
const content = readFileSync(join(museum, 'content.json'), 'utf8')
JSON.parse(content)
writeFileSync(join(next, 'content.json'), content)
const code = content + files(next).filter((f) => /\.(js|css|html)$/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n')
const left = []
for (const f of files(join(museum, 'media'))) {
  const path = relative(museum, f).replaceAll('\\', '/'), name = path.split('/').pop(), slug = name.replace(/\.\w+$/, '')
  if (code.includes(path) || (path.startsWith('media/covers/') && content.includes(`"${slug}"`))) cpSync(f, join(next, path), { recursive: true })
  else left.push(path)
}
cpSync(join(home, 'LICENSE'), join(next, 'LICENSE-home-template.txt')) // the MIT licence asks that its notice travels along

// does everything the two pages point at exist, and is nothing in there that must stay at home?
const all = files(next).map((f) => relative(next, f).replaceAll('\\', '/'))
for (const page of ['index.html', 'works.html'])
  for (const [, ref] of readFileSync(join(next, page), 'utf8').matchAll(/(?:src|href)="(?!https?:|#|data:|mailto:)([^"#?]+)/g)) {
    const p = ref.replace(/^\.\//, '')
    if (p && !all.includes(p)) stop(`${page} asks for ${ref}, which is not there.`)
  }
const secret = all.filter((f) => /next-release|cook\/|artwork|\.blend|\.map$|CLAUDE|HANDOFF|\.py$/i.test(f))
if (secret.length) stop('these must not be in the site: ' + secret.join(', '))

rmSync(out, { recursive: true, force: true })
renameSync(next, out)
const size = files(out).reduce((n, f) => n + statSync(f).size, 0)
const big = files(out).map((f) => [statSync(f).size, relative(out, f)]).sort((a, b) => b[0] - a[0])[0]
console.log(`Merged: ${all.length} files, ${(size / 1e6).toFixed(1)} MB in dist/ (largest ${big[1]}, ${(big[0] / 1e6).toFixed(1)} MB).` + (left.length ? ` Not needed, left out: ${left.join(', ')}` : ''))
