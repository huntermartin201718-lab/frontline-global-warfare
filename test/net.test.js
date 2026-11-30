process.env.FRONTLINE_TEST = '1'
process.env.FRONTLINE_LOBBY_SEC = '0.35'

import http from 'node:http'
import { WebSocket } from 'ws'
import { attachGameServer } from '../server/index.js'

function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}

function connect(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`)
  const msgs = []
  ws.on('message', (d) => msgs.push(JSON.parse(d.toString())))
  const ready = new Promise((resolve, reject) => {
    ws.on('open', resolve)
    ws.on('error', reject)
  })
  return {
    ws,
    ready,
    send(obj) { ws.send(JSON.stringify(obj)) },
    async wait(pred, ms = 4000) {
      const start = Date.now()
      while (Date.now() - start < ms) {
        const found = msgs.find(pred)
        if (found) return found
        await new Promise((r) => setTimeout(r, 20))
      }
      throw new Error(`timeout waiting for message, last=${JSON.stringify(msgs.slice(-2))}`)
    },
  }
}

const server = http.createServer((req, res) => {
  if ((req.url || '').startsWith('/api/leaderboard')) {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ players: api.leaderboard() }))
    return
  }
  res.statusCode = 404
  res.end()
})
const api = attachGameServer(server)
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port

try {
  const a = connect(port)
  const b = connect(port)
  await a.ready
  await b.ready
  a.send({ type: 'hello', name: 'Alpha', operator: 'ranger', primary: 'mk4' })
  b.send({ type: 'hello', name: 'Bravo', operator: 'night', primary: 'viper' })
  await a.wait((m) => m.type === 'welcome')
  await b.wait((m) => m.type === 'welcome')
  a.send({ type: 'queue', mode: 'tdm' })
  b.send({ type: 'queue', mode: 'tdm' })
  const liveA = await a.wait((m) => m.type === 'snap' && m.phase === 'live', 5000)
  const liveB = await b.wait((m) => m.type === 'snap' && m.phase === 'live', 5000)
  assert(liveA.players.some((p) => p.name === 'Bravo'), 'Alpha sees Bravo')
  assert(liveB.players.some((p) => p.name === 'Alpha'), 'Bravo sees Alpha')
  assert(liveA.players.some((p) => p.bot), 'bots fill the lobby')

  const me = liveA.you
  for (let i = 0; i < 20; i++) {
    a.send({
      type: 'input', seq: i + 1,
      f: 1, yaw: me.team === 0 ? Math.PI : 0, pitch: 0, moveYaw: me.team === 0 ? Math.PI : 0,
      ox: 0, oy: 1.6, oz: 0,
    })
    await new Promise((r) => setTimeout(r, 40))
  }
  const moved = await a.wait((m) => m.type === 'snap' && m.ack >= 10, 3000)
  const startZ = liveA.you.z
  assert(Math.abs(moved.you.z - startZ) > 0.4, `predicted movement is authoritative z ${startZ} -> ${moved.you.z}`)

  const seen = await b.wait((m) => {
    if (m.type !== 'snap') return false
    const other = m.players.find((p) => p.name === 'Alpha')
    return other && Math.abs(other.z - startZ) > 0.3
  }, 3000)
  assert(seen, 'Bravo observes Alpha move')

  a.send({ type: 'leave' })
  b.send({ type: 'leave' })
  await new Promise((r) => setTimeout(r, 100))

  a.send({ type: 'create', mode: 'ffa', map: 'harbor', bots: true })
  const lobby = await a.wait((m) => m.type === 'snap' && m.private && m.code, 2000)
  b.send({ type: 'join', code: lobby.code })
  const joined = await b.wait((m) => m.type === 'snap' && m.code === lobby.code, 2000)
  assert(joined.players.some((p) => p.name === 'Alpha'), 'private lobby shares a code')
  a.send({ type: 'start' })
  const started = await a.wait((m) => m.type === 'snap' && m.phase === 'live' && m.code === lobby.code, 2000)
  assert(started.players.some((p) => p.name === 'Bravo'), 'host start brings the guest in')

  const board = await fetch(`http://127.0.0.1:${port}/api/leaderboard`).then((r) => r.json())
  assert(Array.isArray(board.players), 'leaderboard endpoint')
  console.log('net tests passed')
} finally {
  api.close()
  await new Promise((r) => server.close(r))
}
