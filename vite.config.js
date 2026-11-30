import { defineConfig } from 'vite'
import { attachGameServer } from './server/index.js'

export default defineConfig({
  server: {
    port: 4319,
    host: '0.0.0.0',
    strictPort: true,
    allowedHosts: true,
  },
  preview: { port: 4319, host: '0.0.0.0' },
  plugins: [
    {
      name: 'frontline-server',
      configureServer(server) {
        const api = attachGameServer(server.httpServer)
        server.middlewares.use((req, res, next) => {
          const url = req.url || ''
          if (url.startsWith('/api/leaderboard')) {
            res.setHeader('content-type', 'application/json')
            res.setHeader('cache-control', 'no-store')
            res.end(JSON.stringify({ players: api.leaderboard() }))
            return
          }
          if (url.startsWith('/api/health')) {
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ ok: true }))
            return
          }
          next()
        })
      },
    },
  ],
})
