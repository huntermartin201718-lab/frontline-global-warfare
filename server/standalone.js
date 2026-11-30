import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { attachGameServer } from './index.js'

const port = Number(process.env.PORT) || 4319
const dist = path.resolve('dist')
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost')
  if (url.pathname === '/api/health') {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ ok: true, name: 'FRONTLINE: GLOBAL WARFARE' }))
    return
  }
  if (url.pathname === '/api/leaderboard') {
    res.setHeader('content-type', 'application/json')
    res.setHeader('cache-control', 'no-store')
    res.end(JSON.stringify({ players: api.leaderboard() }))
    return
  }
  let rel = decodeURIComponent(url.pathname)
  if (rel === '/') rel = '/index.html'
  const file = path.normalize(path.join(dist, rel))
  if (!file.startsWith(dist)) {
    res.statusCode = 403
    res.end('forbidden')
    return
  }
  const sendFile = (target) => {
    res.setHeader('content-type', types[path.extname(target)] || 'application/octet-stream')
    fs.createReadStream(target).pipe(res)
  }
  fs.stat(file, (err, stat) => {
    if (!err && stat.isFile()) { sendFile(file); return }
    const fallback = path.join(dist, 'index.html')
    if (fs.existsSync(fallback)) { sendFile(fallback); return }
    res.statusCode = 404
    res.end('Build the client first: npm run build')
  })
})

const api = attachGameServer(server)
server.listen(port, '0.0.0.0', () => {
  console.log(`FRONTLINE: GLOBAL WARFARE on http://127.0.0.1:${port}`)
})
