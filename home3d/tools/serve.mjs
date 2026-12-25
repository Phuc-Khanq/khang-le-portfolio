// Serve the built home page the way it will be deployed: dist/ first, then content.json and
// media/ from the museum site next to it.   node tools/serve.mjs [port]
// With --site it serves the merged site (../dist, made by tools/join.mjs) instead. content.json always comes fresh from
// new-site/, so a text edit shows after a reload.
import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, resolve, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('..', import.meta.url))
const site = process.argv.includes('--site')
const roots = site ? [resolve(here, '../dist')] : [resolve(here, 'dist'), resolve(here, '../new-site')]
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' }
const port = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) || 4173)

createServer((req, res) => {
  let path = decodeURIComponent((req.url || '/').split('?')[0])
  if (path.endsWith('/')) path += 'index.html'
  for (const root of site && path === '/content.json' ? [resolve(here, '../new-site')] : roots) {
    const file = normalize(join(root, path))
    if (file.startsWith(root) && existsSync(file) && statSync(file).isFile()) {
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' })
      return createReadStream(file).pipe(res)
    }
  }
  res.writeHead(404).end('not found')
}).listen(port, () => console.log(`${site ? 'the whole site' : 'home'} at http://localhost:${port}/`))
