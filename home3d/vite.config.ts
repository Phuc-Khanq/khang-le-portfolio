import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// The home page sits beside the museum page and shares its content.json and media/ folder.
// In development those are served straight from ../new-site so there is one copy of each.
const SITE = resolve(fileURLToPath(new URL('.', import.meta.url)), '../new-site')
const TYPES: Record<string, string> = { '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp3': 'audio/mpeg' }

function shareSite(): Plugin {
  return {
    name: 'share-site-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url || '').split('?')[0])
        if (path !== '/content.json' && !path.startsWith('/media/')) return next()
        const file = join(SITE, path)
        if (!file.startsWith(SITE) || !existsSync(file) || !statSync(file).isFile()) return next()
        res.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream')
        res.setHeader('Cache-Control', 'no-cache')
        createReadStream(file).pipe(res)
      })
    },
  }
}

export default defineConfig({
  // relative asset paths, so the built page works from any folder
  base: './',
  plugins: [react(), shareSite()],
  server: { host: true, port: 5173 },
})
