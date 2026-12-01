import { MODES } from '../shared/constants.js'

export const CELL = 24
export const INTEREST = 90
export const VISIBLE_CAP = 40
export const DEFAULT_LARGE_CAP = 400

const CELL_INV = 1 / CELL

export function configuredMax() {
  const n = Number(process.env.FRONTLINE_MAX_PLAYERS)
  if (Number.isFinite(n) && n >= 2) return Math.max(2, Math.min(400, Math.floor(n)))
  return DEFAULT_LARGE_CAP
}

export function capForMode(mode) {
  const max = configuredMax()
  if (MODES[mode]?.large) return max
  return Math.min(8, max)
}

function cellKey(x, z) {
  return (Math.floor(x * CELL_INV) + 512) + ',' + (Math.floor(z * CELL_INV) + 512)
}

export function rebuildGrid(match) {
  const grid = new Map()
  const humans = []
  const players = match.players
  for (let i = 0; i < players.length; i++) {
    const p = players[i]
    if (!p.bot) humans.push(p)
    if (!p.alive) continue
    const k = cellKey(p.x, p.z)
    let bucket = grid.get(k)
    if (!bucket) grid.set(k, bucket = [])
    bucket.push(p)
  }
  match.grid = grid
  match._humans = humans
}

export function nearby(match, x, z, rings = 1) {
  if (!match.grid) return match.players
  const cx = Math.floor(x * CELL_INV)
  const cz = Math.floor(z * CELL_INV)
  const out = []
  for (let iz = cz - rings; iz <= cz + rings; iz++) {
    for (let ix = cx - rings; ix <= cx + rings; ix++) {
      const bucket = match.grid.get((ix + 512) + ',' + (iz + 512))
      if (!bucket) continue
      for (let i = 0; i < bucket.length; i++) out.push(bucket[i])
    }
  }
  return out
}

export function nearHuman(match, x, z, radius) {
  const humans = match._humans
  if (!humans || humans.length === 0) return false
  const r2 = radius * radius
  for (let i = 0; i < humans.length; i++) {
    const h = humans[i]
    const dx = h.x - x
    const dz = h.z - z
    if (dx * dx + dz * dz <= r2) return true
  }
  return false
}

export function alongRay(match, ox, oz, dx, dz, range) {
  if (!match.grid || match.players.length < 24) return match.players
  const seen = new Set()
  const out = []
  const step = CELL * 0.5
  const n = Math.max(1, Math.ceil(range / step))
  for (let i = 0; i <= n; i++) {
    const t = i * step
    const list = nearby(match, ox + dx * t, oz + dz * t, 1)
    for (let j = 0; j < list.length; j++) {
      const p = list[j]
      if (seen.has(p.id)) continue
      seen.add(p.id)
      out.push(p)
    }
  }
  return out
}

export function botStride(match, p) {
  if (!match.large && match.players.length <= 16) return 1
  if (match.large && !nearHuman(match, p.x, p.z, 130)) return 6
  if (match.players.length > 200) return 4
  if (match.players.length > 40) return 2
  return 1
}

export function crowdEvent(match, ev, viewer) {
  if (!match.large) return true
  if (ev.type === 'announce' || ev.type === 'medal' || ev.type === 'streak' || ev.type === 'captured' || ev.type === 'respawn') {
    return ev.type !== 'medal' || ev.id === viewer.id || ev.id == null
  }
  if (ev.type === 'kill') {
    if (ev.killer === viewer.id || ev.victim === viewer.id) return true
  }
  if (!Number.isFinite(ev.x) || !Number.isFinite(ev.z)) return ev.type === 'kill'
  const dx = ev.x - viewer.x
  const dz = ev.z - viewer.z
  return dx * dx + dz * dz <= INTEREST * INTEREST
}
