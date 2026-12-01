import { WebSocketServer } from 'ws'
import { DT, MODES, OPERATORS, cleanName, profileKey } from '../shared/constants.js'
import { MAP_IDS } from '../shared/maps.js'
import { PRIMARIES } from '../shared/weapons.js'
import { createStore } from './store.js'
import {
  addHuman, applySettings, beginMatch, createMatch, debugTeleport,
  humans, makeFighter, removePlayer, resultFor, snapshot, updateMatch,
} from './match.js'

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function makeCode(existing) {
  for (let n = 0; n < 20; n++) {
    let s = ''
    for (let i = 0; i < 6; i++) s += ALPHA[Math.floor(Math.random() * ALPHA.length)]
    if (!existing.has(s)) return s
  }
  return `F${Date.now().toString(36).toUpperCase().slice(-5)}`
}

function send(conn, obj) {
  if (conn.ws.readyState === 1) conn.ws.send(JSON.stringify(obj))
}

function bit(v) { return v ? 1 : 0 }

function sanitizeInput(msg) {
  const yaw = Number(msg.yaw)
  const pitch = Number(msg.pitch)
  const moveYaw = Number(msg.moveYaw)
  return {
    seq: msg.seq | 0,
    f: bit(msg.f), b: bit(msg.b), l: bit(msg.l), r: bit(msg.r),
    jump: bit(msg.jump), sprint: bit(msg.sprint), crouch: bit(msg.crouch), ads: bit(msg.ads),
    yaw: Number.isFinite(yaw) ? yaw : 0,
    pitch: Number.isFinite(pitch) ? pitch : 0,
    moveYaw: Number.isFinite(moveYaw) ? moveYaw : (Number.isFinite(yaw) ? yaw : 0),
    fire: bit(msg.fire), fireDown: bit(msg.fireDown),
    reload: bit(msg.reload), grenade: bit(msg.grenade),
    use: bit(msg.use), slide: bit(msg.slide),
    slot: msg.slot === 1 || msg.slot === 2 ? msg.slot : 0,
    ox: Number(msg.ox) || 0,
    oy: Number(msg.oy),
    oz: Number(msg.oz) || 0,
  }
}

export function attachGameServer(httpServer) {
  if (httpServer._frontline) return httpServer._frontline

  const store = createStore()
  const conns = new Map()
  const matches = new Map()
  const codes = new Map()
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 65536 })
  const onUpgrade = (req, socket, head) => {
    const pathname = (req.url || '/').split('?')[0]
    if (pathname !== '/ws') return
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
  }
  httpServer.on('upgrade', onUpgrade)

  function destroyMatch(match) {
    matches.delete(match.id)
    if (match.code) codes.delete(match.code)
  }

  function leave(conn) {
    if (!conn.matchId) return
    const match = matches.get(conn.matchId)
    conn.matchId = null
    const pid = conn.playerId
    conn.playerId = null
    if (!match) return
    if (pid) removePlayer(match, pid)
    if (humans(match).length === 0) destroyMatch(match)
  }

  function fighterFrom(conn) {
    return makeFighter({
      connId: conn.id,
      name: conn.name,
      operator: conn.operator,
      primary: conn.primary,
      profileKey: conn.profileKey,
    })
  }

  function joinMatch(conn, match) {
    leave(conn)
    const fighter = fighterFrom(conn)
    if (!addHuman(match, fighter)) {
      send(conn, { type: 'err', msg: 'That match is full.' })
      return
    }
    conn.matchId = match.id
    conn.playerId = fighter.id
    if (!match.hostId) match.hostId = fighter.id
  }

  function openPublic(conn, mode) {
    if (!MODES[mode]) mode = 'tdm'
    const waiting = [...matches.values()].find((m) => !m.code && m.mode === mode && m.phase === 'waiting')
    if (waiting) { joinMatch(conn, waiting); return }
    const live = [...matches.values()].find((m) => !m.code && m.mode === mode && m.phase === 'live')
    if (live) { joinMatch(conn, live); return }
    const mapId = MAP_IDS[Math.floor(Math.random() * MAP_IDS.length)]
    const match = createMatch({ mode, mapId, fillBots: true })
    matches.set(match.id, match)
    joinMatch(conn, match)
  }

  function openPrivate(conn, mode, mapId, fillBots) {
    if (!MODES[mode]) mode = 'tdm'
    if (!MAP_IDS.includes(mapId)) mapId = 'harbor'
    const code = makeCode(codes)
    const match = createMatch({ mode, mapId, code, fillBots: fillBots !== false })
    matches.set(match.id, match)
    codes.set(code, match.id)
    joinMatch(conn, match)
    match.hostId = conn.playerId
  }

  function relayVoice(match, player, msg) {
    const to = String(msg.to || '')
    const target = match.players.find((p) => p.id === to && !p.bot)
    if (!target) return
    const dest = conns.get(target.connId)
    if (!dest) return
    const kind = msg.kind === 'answer' || msg.kind === 'ice' ? msg.kind : 'offer'
    const packet = { type: 'voice-signal', from: player.id, kind }
    if (typeof msg.sdp === 'string') packet.sdp = msg.sdp.slice(0, 20000)
    if (msg.candidate && typeof msg.candidate === 'object') {
      packet.candidate = {
        candidate: String(msg.candidate.candidate || '').slice(0, 800),
        sdpMid: msg.candidate.sdpMid == null ? null : String(msg.candidate.sdpMid).slice(0, 20),
        sdpMLineIndex: Number(msg.candidate.sdpMLineIndex) || 0,
      }
    }
    send(dest, packet)
  }

  wss.on('connection', (ws) => {
    const conn = {
      id: `c${Math.random().toString(36).slice(2, 10)}`,
      ws,
      name: 'Recruit',
      operator: 'ranger',
      primary: 'mk4',
      profileKey: 'recruit',
      matchId: null,
      playerId: null,
      ping: 40,
      windowStart: Date.now(),
      msgCount: 0,
    }
    conns.set(conn.id, conn)

    ws.on('message', (raw) => {
      let msg
      try { msg = JSON.parse(raw.toString()) } catch { return }
      if (!msg || typeof msg !== 'object') return
      const voice = msg.type === 'voice-signal' || msg.type === 'voice-state'
      const now = Date.now()
      if (now - conn.windowStart > 1000) { conn.windowStart = now; conn.msgCount = 0 }
      if (!voice) {
        conn.msgCount++
        if (conn.msgCount > 90) return
      }

      if (msg.type === 'hello') {
        if (conn.matchId) return
        conn.name = cleanName(msg.name)
        conn.operator = typeof msg.operator === 'string' ? msg.operator : 'ranger'
        conn.primary = PRIMARIES.includes(msg.primary) ? msg.primary : 'mk4'
        conn.profileKey = profileKey(conn.name)
        const profile = store.get(conn.profileKey) || {
          name: conn.name, xp: 0, level: 1, kills: 0, deaths: 0, wins: 0, matches: 0,
        }
        send(conn, { type: 'welcome', id: conn.id, name: conn.name, profile })
        return
      }
      if (msg.type === 'ping') {
        send(conn, { type: 'pong', n: msg.n })
        return
      }
      if (msg.type === 'queue') { openPublic(conn, msg.mode); return }
      if (msg.type === 'create') { openPrivate(conn, msg.mode, msg.map, msg.bots !== false); return }
      if (msg.type === 'join') {
        const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
        const id = codes.get(code)
        const match = id && matches.get(id)
        if (!match || match.phase === 'ended') {
          send(conn, { type: 'err', msg: 'No lobby under that code.' })
          return
        }
        joinMatch(conn, match)
        return
      }
      if (msg.type === 'leave') { leave(conn); return }

      const match = conn.matchId && matches.get(conn.matchId)
      const player = match && match.players.find((p) => p.id === conn.playerId)
      if (!match || !player) return

      if (msg.type === 'rtt') {
        const ms = Number(msg.ms)
        if (Number.isFinite(ms)) conn.ping = Math.max(0, Math.min(999, ms))
        return
      }
      if (msg.type === 'start' && match.hostId === player.id && match.phase === 'waiting') {
        beginMatch(match)
        return
      }
      if (msg.type === 'lobby' && match.hostId === player.id && match.phase === 'waiting') {
        applySettings(match, { mode: msg.mode, mapId: msg.map, fillBots: msg.bots !== false })
        return
      }
      if (msg.type === 'loadout' && match.phase === 'waiting') {
        if (PRIMARIES.includes(msg.primary)) player.primary = msg.primary
        const op = OPERATORS.find((o) => o.id === msg.operator)
        if (op) { player.operator = op.id; player.color = op.color }
        return
      }
      if (msg.type === 'voice-state') {
        player.talking = !!msg.talking
        return
      }
      if (msg.type === 'voice-signal') {
        relayVoice(match, player, msg)
        return
      }
      if (msg.type === 'input') {
        player.queue.push(sanitizeInput(msg))
        return
      }
      if (msg.type === 'debug') debugTeleport(match, player, Number(msg.x) || 0, Number(msg.y) || 0, Number(msg.z) || 0)
    })

    ws.on('close', () => {
      leave(conn)
      conns.delete(conn.id)
    })
    ws.on('error', () => {})
  })

  const timer = setInterval(() => {
    for (const match of [...matches.values()]) {
      updateMatch(match, DT)
      const hs = humans(match)
      if (hs.length === 0) { destroyMatch(match); continue }
      if (match.phase === 'ended') {
        for (const p of hs) {
          const conn = conns.get(p.connId)
          const result = resultFor(match, p)
          if (conn && p.profileKey) {
            result.profile = store.add(p.profileKey, p.name, {
              xp: result.xp,
              kills: p.kills,
              deaths: p.deaths,
              wins: result.youWin ? 1 : 0,
              matches: 1,
              headshots: p.heads,
            })
            send(conn, result)
            conn.matchId = null
            conn.playerId = null
          }
        }
        destroyMatch(match)
        continue
      }
      const sendStride = !match.large ? 1 : hs.length > 24 ? 3 : hs.length > 10 ? 2 : 1
      if (sendStride === 1 || match.tick % sendStride === 0) {
        for (const p of hs) {
          const conn = conns.get(p.connId)
          if (!conn) continue
          p.ping = conn.ping
          send(conn, snapshot(match, p))
        }
      }
      match.events = []
    }
  }, 1000 / 30)

  const api = {
    leaderboard: () => store.top(),
    close() {
      clearInterval(timer)
      httpServer.off('upgrade', onUpgrade)
      for (const conn of conns.values()) {
        try { conn.ws.close() } catch { /* ignore */ }
      }
      wss.close()
      store.flush()
      delete httpServer._frontline
    },
  }
  httpServer._frontline = api
  return api
}
