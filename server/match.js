import { BOT_NAMES, MODES, OPERATORS } from '../shared/constants.js'
import { cloneMap } from '../shared/maps.js'
import {
  HEIGHT, CROUCH_H, RADIUS, aimAt, applySpread, bodyHeight, eyeHeight,
  hashSeed, lookVector, losClear, mulberry32, rayCapsule, raycastWorld,
  separateBodies, stepBody,
} from '../shared/physics.js'
import { GRENADE, PRIMARIES, addBloom, damageAt, decayBloom, spreadOf, weaponById } from '../shared/weapons.js'
import { botInput, createBotMemory } from './bots.js'

let seq = 1
const nid = (p) => `${p}${seq++}`

function lobbySeconds() {
  const n = Number(process.env.FRONTLINE_LOBBY_SEC)
  return Number.isFinite(n) && n >= 0 ? n : 8
}

function spawnLockTime() {
  return process.env.FRONTLINE_TEST === '1' ? 0.05 : 1.35
}

export function createMatch({ mode, mapId, code, hostId, fillBots }) {
  const map = cloneMap(mapId)
  const cfg = MODES[mode] || MODES.tdm
  const match = {
    id: nid('m'),
    mode: cfg.id,
    map,
    code: code || null,
    hostId: hostId || null,
    fillBots: fillBots !== false,
    phase: 'waiting',
    waitLeft: code ? 999 : lobbySeconds(),
    timeLeft: cfg.time,
    scores: [0, 0],
    players: [],
    grenades: [],
    events: [],
    tick: 0,
    sentEnd: false,
    objectives: map.objectives.map((o) => ({ ...o, progress: 0, owner: null })),
    limit: cfg.limit,
  }
  match.hostile = (a, b) => {
    if (!a || !b || a.id === b.id) return false
    if (match.mode === 'ffa') return true
    return a.team !== b.team
  }
  return match
}

export function teamCount(match, team) {
  return match.players.filter((p) => p.team === team).length
}

export function humans(match) {
  return match.players.filter((p) => !p.bot)
}

function emptyInput() {
  return {
    f: 0, b: 0, l: 0, r: 0, jump: 0, sprint: 0, crouch: 0, ads: 0,
    yaw: 0, pitch: 0, moveYaw: 0, fire: 0, fireDown: 0, reload: 0, grenade: 0, slot: 0,
    ox: 0, oy: 1.6, oz: 0,
  }
}

export function makeFighter(opts) {
  const primary = PRIMARIES.includes(opts.primary) ? opts.primary : 'mk4'
  const pw = weaponById(primary)
  const sw = weaponById('sidearm')
  const op = OPERATORS.find((o) => o.id === opts.operator) || OPERATORS[0]
  const p = {
    id: opts.id || nid('p'),
    connId: opts.connId || null,
    name: opts.name,
    bot: !!opts.bot,
    team: opts.team ?? 0,
    operator: op.id,
    color: op.color,
    primary,
    secondary: 'sidearm',
    slot: 'primary',
    mag: { primary: pw.mag, secondary: sw.mag },
    reserve: { primary: pw.reserve, secondary: sw.reserve },
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    yaw: 0, pitch: 0, crouch: false, grounded: true, coyote: 0,
    hp: 100, alive: true, spawnLock: 0,
    kills: 0, deaths: 0, heads: 0, obj: 0, score: 0, streak: 0, lastKillTick: -999,
    bloom: 0, fireCd: 0, reloading: false, reloadLeft: 0, switchLeft: 0,
    grenades: GRENADE.count, grenadeCd: 0,
    queue: [],
    lastInput: emptyInput(),
    ack: 0,
    respawnLeft: 0,
    ping: opts.bot ? 0 : 40,
    profileKey: opts.profileKey || null,
    salt: Math.floor(Math.random() * 1e9),
    mem: opts.bot ? createBotMemory(Math.floor(Math.random() * 1000)) : null,
  }
  return p
}

export function addHuman(match, fighter) {
  if (match.phase === 'ended') return false
  const humanCount = humans(match).length
  if (humanCount >= 8) return false
  if (match.players.length >= 8) {
    const prefer = match.mode === 'ffa' ? null : smallerTeam(match)
    const bot = match.players.find((p) => p.bot && (prefer === null || p.team === prefer))
      || match.players.find((p) => p.bot)
    if (!bot) return false
    fighter.team = match.mode === 'ffa' ? 0 : bot.team
    removePlayer(match, bot.id)
  } else if (match.mode !== 'ffa') {
    fighter.team = teamCount(match, 0) <= teamCount(match, 1) ? 0 : 1
  } else fighter.team = 0
  match.players.push(fighter)
  if (match.phase === 'live') spawn(match, fighter)
  else park(match, fighter)
  return true
}

function smallerTeam(match) {
  return teamCount(match, 0) <= teamCount(match, 1) ? 0 : 1
}

export function addBots(match) {
  let guard = 0
  const used = new Set(match.players.map((p) => p.name))
  while (match.players.length < 8 && guard++ < 16) {
    const team = match.mode === 'ffa' ? 0 : smallerTeam(match)
    let name = BOT_NAMES.find((n) => !used.has(n)) || `BOT${guard}`
    used.add(name)
    const primary = PRIMARIES[match.players.length % PRIMARIES.length]
    const op = OPERATORS[match.players.length % OPERATORS.length].id
    const bot = makeFighter({ name, bot: true, team, primary, operator: op })
    match.players.push(bot)
    park(match, bot)
  }
}

export function removePlayer(match, id) {
  const i = match.players.findIndex((p) => p.id === id)
  if (i >= 0) match.players.splice(i, 1)
  if (match.hostId === id) {
    const next = match.players.find((p) => !p.bot)
    match.hostId = next ? next.id : null
  }
}

function park(match, p) {
  const list = match.mode === 'ffa'
    ? match.map.spawns.flat()
    : (match.map.spawns[p.team] || match.map.spawns[0])
  const spot = list[match.players.indexOf(p) % list.length] || list[0]
  p.x = spot.x
  p.y = 0
  p.z = spot.z
  p.vx = p.vy = p.vz = 0
  p.yaw = spot.yaw
  p.lastInput.yaw = spot.yaw
  p.lastInput.moveYaw = spot.yaw
  if (p.mem) p.mem.aimYaw = spot.yaw
}

function pickSpawn(match, team) {
  const list = match.mode === 'ffa' ? match.map.spawns.flat() : (match.map.spawns[team] || match.map.spawns[0])
  let best = list[0]
  let bestScore = -1
  for (const s of list) {
    let minD = 80
    for (const p of match.players) {
      if (!p.alive) continue
      minD = Math.min(minD, Math.hypot(p.x - s.x, p.z - s.z))
    }
    const jitter = (match.tick % 5) * 0.01
    if (minD + jitter > bestScore) { bestScore = minD + jitter; best = s }
  }
  return best
}

function refill(p) {
  const pw = weaponById(p.primary)
  const sw = weaponById(p.secondary)
  p.mag.primary = pw.mag
  p.mag.secondary = sw.mag
  p.reserve.primary = pw.reserve
  p.reserve.secondary = sw.reserve
  p.grenades = GRENADE.count
  p.slot = 'primary'
  p.reloading = false
  p.bloom = 0
  p.fireCd = 0
  p.crouch = false
}

export function spawn(match, p) {
  const s = pickSpawn(match, p.team)
  p.x = s.x
  p.y = 0.02
  p.z = s.z
  p.vx = p.vy = p.vz = 0
  p.yaw = s.yaw
  p.pitch = 0
  p.hp = 100
  p.alive = true
  p.spawnLock = spawnLockTime()
  p.grounded = true
  refill(p)
  if (p.mem) p.mem.aimYaw = s.yaw
  match.events.push({ type: 'respawn', id: p.id })
}

export function beginMatch(match) {
  if (match.phase !== 'waiting') return
  if (match.fillBots) addBots(match)
  for (const p of match.players) {
    p.kills = 0
    p.deaths = 0
    p.heads = 0
    p.obj = 0
    p.score = 0
    p.streak = 0
  }
  match.scores = [0, 0]
  match.timeLeft = (MODES[match.mode] || MODES.tdm).time
  for (const o of match.objectives) { o.progress = 0; o.owner = null }
  for (const s of match.map.solids) {
    if (s.destructible) {
      s.alive = true
      s.hp = s.kind === 'barrel' ? 28 : 48
      s._exploded = false
    }
  }
  match.phase = 'live'
  for (const p of match.players) spawn(match, p)
  match.events.push({ type: 'announce', text: 'ENGAGE' })
}

export function applySettings(match, { mode, mapId, fillBots }) {
  if (match.phase !== 'waiting') return
  if (MODES[mode]) match.mode = mode
  if (mapId && mapId !== match.map.id) {
    match.map = cloneMap(mapId)
    match.objectives = match.map.objectives.map((o) => ({ ...o, progress: 0, owner: null }))
  }
  if (typeof fillBots === 'boolean') match.fillBots = fillBots
  match.limit = MODES[match.mode].limit
  let i = 0
  for (const p of match.players) {
    if (match.mode === 'ffa') p.team = 0
    else { p.team = i % 2; i++ }
    park(match, p)
  }
}

function currentWeapon(p) {
  return weaponById(p.slot === 'secondary' ? p.secondary : p.primary)
}

function magKey(p) {
  return p.slot === 'secondary' ? 'secondary' : 'primary'
}

function startReload(p) {
  const w = currentWeapon(p)
  const key = magKey(p)
  if (p.reloading || p.mag[key] >= w.mag || p.reserve[key] <= 0) return
  p.reloading = true
  p.reloadLeft = w.reload
}

function kill(match, victim, attacker, weapon, hs) {
  if (!victim.alive) return
  victim.alive = false
  victim.hp = 0
  victim.deaths++
  victim.respawnLeft = 3.4
  victim.crouch = false
  const suicide = !attacker || attacker.id === victim.id
  if (!suicide) {
    attacker.kills++
    attacker.score += 100
    if (hs) attacker.heads++
    if (match.tick - attacker.lastKillTick < 30 * 4) attacker.streak++
    else attacker.streak = 1
    attacker.lastKillTick = match.tick
    if (match.mode === 'tdm') match.scores[attacker.team]++
    if (attacker.streak >= 2) {
      const labels = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 4: 'FRENZY' }
      match.events.push({ type: 'streak', id: attacker.id, name: attacker.name, n: attacker.streak, text: labels[Math.min(4, attacker.streak)] })
    }
    if (match.mode === 'ffa' && attacker.kills >= match.limit) match.finishReason = 'score'
    if (match.mode === 'tdm' && match.scores[attacker.team] >= match.limit) match.finishReason = 'score'
  }
  match.events.push({
    type: 'kill',
    killer: suicide ? null : attacker.id,
    killerName: suicide ? victim.name : attacker.name,
    victim: victim.id,
    victimName: victim.name,
    weapon,
    hs: !!hs,
    suicide,
  })
}

function hurtPlayer(match, victim, amount, attacker, weapon, hs) {
  if (!victim.alive || victim.spawnLock > 0) return
  if (amount <= 0) return
  victim.hp -= amount
  const dead = victim.hp <= 0
  match.events.push({
    type: 'hit',
    attacker: attacker ? attacker.id : null,
    victim: victim.id,
    damage: Math.round(amount),
    kill: dead,
    hs: !!hs,
    weapon,
    x: victim.x, y: victim.y + 1, z: victim.z,
  })
  if (dead) kill(match, victim, attacker, weapon, hs)
}

function hurtProp(match, solid, amount, attacker) {
  if (!solid.destructible || solid.alive === false) return
  solid.hp -= amount
  if (solid.hp > 0) {
    if (match.tick % 2 === 0) match.events.push({ type: 'prop', id: solid.id, hp: Math.ceil(solid.hp) })
    return
  }
  solid.alive = false
  solid.hp = 0
  match.events.push({ type: 'prop', id: solid.id, hp: 0 })
  if (solid.explosive && !solid._exploded) {
    solid._exploded = true
    const x = (solid.minX + solid.maxX) / 2
    const y = (solid.minY + solid.maxY) / 2
    const z = (solid.minZ + solid.maxZ) / 2
    explode(match, x, y, z, attacker, 90, 4.5)
  }
}

function explode(match, x, y, z, owner, dmg, radius) {
  match.events.push({ type: 'explode', x, y, z, r: radius })
  for (const p of match.players) {
    if (!p.alive || p.spawnLock > 0) continue
    if (owner && p !== owner && !match.hostile(owner, p)) continue
    const py = p.y + 0.9
    const dist = Math.hypot(p.x - x, py - y, p.z - z)
    if (dist > radius) continue
    if (!losClear(x, y, z, p.x, py, p.z, match.map.solids)) continue
    hurtPlayer(match, p, dmg * (1 - dist / radius), owner, 'frag', false)
  }
  for (const s of match.map.solids) {
    if (!s.destructible || s.alive === false) continue
    const cx = (s.minX + s.maxX) / 2
    const cy = (s.minY + s.maxY) / 2
    const cz = (s.minZ + s.maxZ) / 2
    const dist = Math.hypot(cx - x, cy - y, cz - z)
    if (dist < radius + 0.8) hurtProp(match, s, dmg * (1 - dist / (radius + 0.8)), owner)
  }
}

function shoot(match, p, input) {
  const w = currentWeapon(p)
  const key = magKey(p)
  const dir0 = lookVector(p.yaw, p.pitch)
  const ox = p.x + clamp(input.ox || 0, -1.25, 1.25)
  const oy = p.y + clamp(Number.isFinite(input.oy) ? input.oy : eyeHeight(p.crouch), 0.45, 2.15)
  const oz = p.z + clamp(input.oz || 0, -1.25, 1.25)
  const speed = Math.hypot(p.vx, p.vz)
  const spread = spreadOf(w, {
    ads: !!input.ads, crouch: p.crouch, air: !p.grounded, speed, bloom: p.bloom,
  })
  for (let pellet = 0; pellet < w.pellets; pellet++) {
    const rng = mulberry32(hashSeed(match.tick + pellet * 131, p.salt, p.mag[key] + 3))
    const dir = applySpread(dir0.x, dir0.y, dir0.z, spread, rng)
    const world = raycastWorld(ox, oy, oz, dir.x, dir.y, dir.z, w.range, match.map.solids)
    let bestT = world ? world.t : w.range
    let victim = null
    let hs = false
    let absorbed = null
    for (const other of match.players) {
      if (!other.alive || other.id === p.id || other.spawnLock > 0) continue
      const h = bodyHeight(other.crouch)
      const t = rayCapsule(ox, oy, oz, dir.x, dir.y, dir.z, other.x, other.y, other.z, h, RADIUS)
      if (t === null || t > bestT || t > w.range) continue
      bestT = t
      if (!match.hostile(p, other)) {
        victim = null
        absorbed = { t, x: ox + dir.x * t, y: oy + dir.y * t, z: oz + dir.z * t }
        continue
      }
      absorbed = null
      victim = other
      hs = (oy + dir.y * t) > other.y + h * 0.72
    }
    const end = {
      x: ox + dir.x * bestT,
      y: oy + dir.y * bestT,
      z: oz + dir.z * bestT,
    }
    if (victim) {
      hurtPlayer(match, victim, damageAt(w, bestT, hs), p, w.id, hs)
    } else if (absorbed && (!world || absorbed.t <= world.t)) {
      match.events.push({ type: 'impact', x: absorbed.x, y: absorbed.y, z: absorbed.z, nx: 0, ny: 1, nz: 0, mat: 'concrete' })
    } else if (world && world.solid && (!absorbed || world.t < absorbed.t)) {
      hurtProp(match, world.solid, w.dmg, p)
      match.events.push({
        type: 'impact', x: world.x, y: world.y, z: world.z,
        nx: world.nx, ny: world.ny, nz: world.nz, mat: world.solid.mat,
      })
    }
    match.events.push({
      type: 'shot', id: p.id, weapon: w.id,
      x: ox, y: oy, z: oz, tx: end.x, ty: end.y, tz: end.z,
    })
  }
}

function tryFire(match, p, input) {
  if (match.phase !== 'live' || !p.alive || p.spawnLock > 0) return
  const w = currentWeapon(p)
  const key = magKey(p)
  if (p.switchLeft > 0) return
  if (input.fire && p.reloading && p.mag[key] > 0) p.reloading = false
  if (!input.fire) return
  if (p.reloading) return
  if (p.mag[key] <= 0) { startReload(p); return }
  if (!w.auto && !input.fireDown) return
  if (p.fireCd > 0) return
  p.fireCd = 60 / w.rpm
  p.mag[key] -= 1
  p.bloom = addBloom(p.bloom, w)
  shoot(match, p, input)
}

function throwGrenade(match, p, input) {
  if (!input.grenade || p.grenades <= 0 || p.grenadeCd > 0) return
  if (match.phase !== 'live' || !p.alive || p.spawnLock > 0) return
  p.grenades--
  p.grenadeCd = 0.75
  const dir = lookVector(p.yaw, p.pitch)
  const eye = eyeHeight(p.crouch)
  match.grenades.push({
    id: nid('g'),
    ownerId: p.id,
    x: p.x + dir.x * 0.6,
    y: p.y + eye,
    z: p.z + dir.z * 0.6,
    vx: dir.x * GRENADE.speed + p.vx,
    vy: dir.y * GRENADE.speed + 3.2,
    vz: dir.z * GRENADE.speed + p.vz,
    fuse: GRENADE.fuse,
  })
}

function stepGrenades(match, dt) {
  const solids = match.map.solids
  for (let i = match.grenades.length - 1; i >= 0; i--) {
    const g = match.grenades[i]
    g.fuse -= dt
    g.vy -= 18 * dt
    moveGrenade(g, solids, dt)
    if (g.fuse <= 0) {
      const owner = match.players.find((p) => p.id === g.ownerId) || null
      match.grenades.splice(i, 1)
      explode(match, g.x, g.y, g.z, owner, GRENADE.dmg, GRENADE.radius)
    }
  }
}

function sphereHit(x, y, z, r, solids) {
  for (const s of solids) {
    if (s.alive === false) continue
    const cx = Math.max(s.minX, Math.min(x, s.maxX))
    const cy = Math.max(s.minY, Math.min(y, s.maxY))
    const cz = Math.max(s.minZ, Math.min(z, s.maxZ))
    const dx = x - cx
    const dy = y - cy
    const dz = z - cz
    if (dx * dx + dy * dy + dz * dz < r * r) return true
  }
  return false
}

function moveGrenade(g, solids, dt) {
  const r = 0.16
  g.x += g.vx * dt
  if (g.x < -80 || g.x > 80 || sphereHit(g.x, g.y, g.z, r, solids)) {
    g.x -= g.vx * dt
    g.vx *= -0.42
  }
  g.y += g.vy * dt
  if (g.y < r || sphereHit(g.x, g.y, g.z, r, solids)) {
    g.y = Math.max(r, g.y - g.vy * dt)
    g.vy = Math.abs(g.vy) * 0.38 * (g.vy > 0 ? -1 : 1)
    if (Math.abs(g.vy) < 0.8) g.vy = 0
    g.vx *= 0.86
    g.vz *= 0.86
  }
  g.z += g.vz * dt
  if (g.z < -80 || g.z > 80 || sphereHit(g.x, g.y, g.z, r, solids)) {
    g.z -= g.vz * dt
    g.vz *= -0.42
  }
}

function stepDomination(match, dt) {
  if (match.mode !== 'dom') return
  for (const obj of match.objectives) {
    let c0 = 0
    let c1 = 0
    for (const p of match.players) {
      if (!p.alive) continue
      if (Math.hypot(p.x - obj.x, p.z - obj.z) > 4.2) continue
      if (p.y > 3) continue
      if (p.team === 0) c0++
      else c1++
    }
    const rate = dt / 5
    if (c0 > 0 && c1 === 0) obj.progress = Math.min(1, obj.progress + rate)
    else if (c1 > 0 && c0 === 0) obj.progress = Math.max(-1, obj.progress - rate)
    const prev = obj.owner
    if (obj.progress > 0.98) obj.owner = 0
    else if (obj.progress < -0.98) obj.owner = 1
    else if (Math.abs(obj.progress) < 0.08) obj.owner = null
    if (obj.owner === 0) match.scores[0] += dt
    if (obj.owner === 1) match.scores[1] += dt
    if (obj.owner !== prev && (obj.owner === 0 || obj.owner === 1)) {
      for (const p of match.players) {
        if (!p.alive || p.team !== obj.owner) continue
        if (Math.hypot(p.x - obj.x, p.z - obj.z) <= 4.2) {
          p.obj++
          p.score += 50
        }
      }
      match.events.push({ type: 'captured', id: obj.id, team: obj.owner })
    }
  }
  if (match.scores[0] >= match.limit || match.scores[1] >= match.limit) match.finishReason = 'score'
}

function takeInput(p, match, dt) {
  if (p.bot && p.alive && match.phase !== 'ended') return botInput(p, match, dt)
  if (p.queue.length > 18) p.queue.splice(0, p.queue.length - 2)
  const input = p.queue.shift()
  if (!input) {
    const hold = { ...p.lastInput, jump: 0, fireDown: 0, reload: 0, grenade: 0, slot: 0 }
    return hold
  }
  p.lastInput = input
  if (Number.isFinite(input.seq)) p.ack = input.seq
  return input
}

export function updateMatch(match, dt) {
  match.tick++
  if (match.phase === 'ended') return

  for (const p of match.players) {
    const input = takeInput(p, match, dt)
    if (!p.alive) {
      p.respawnLeft -= dt
      if (p.respawnLeft <= 0 && match.phase === 'live') spawn(match, p)
      continue
    }
    if (p.spawnLock > 0) p.spawnLock -= dt
    p.fireCd = Math.max(0, p.fireCd - dt)
    p.switchLeft = Math.max(0, p.switchLeft - dt)
    p.grenadeCd = Math.max(0, p.grenadeCd - dt)
    const w = currentWeapon(p)
    p.bloom = decayBloom(p.bloom, w, dt)
    if (input.slot === 1 || input.slot === 2) {
      const next = input.slot === 1 ? 'primary' : 'secondary'
      if (next !== p.slot) {
        p.slot = next
        p.reloading = false
        p.switchLeft = 0.26
      }
    }
    if (input.reload) startReload(p)
    if (p.reloading) {
      p.reloadLeft -= dt
      if (p.reloadLeft <= 0) {
        const key = magKey(p)
        const need = w.mag - p.mag[key]
        const take = Math.min(need, p.reserve[key])
        p.mag[key] += take
        p.reserve[key] -= take
        p.reloading = false
      }
    }
    stepBody(p, input, match.map.solids, match.map.bounds, dt)
    tryFire(match, p, input)
    throwGrenade(match, p, input)
  }
  separateBodies(match.players)
  stepGrenades(match, dt)

  if (match.phase === 'waiting' && !match.code) {
    match.waitLeft -= dt
    if (match.waitLeft <= 0 && humans(match).length > 0) beginMatch(match)
  } else if (match.phase === 'live') {
    stepDomination(match, dt)
    match.timeLeft -= dt
    if (match.timeLeft <= 0) match.finishReason = match.finishReason || 'time'
    if (match.finishReason) finish(match, match.finishReason)
  }
}

function finish(match, reason) {
  if (match.phase === 'ended') return
  match.phase = 'ended'
  match.reason = reason
  match.events.push({ type: 'announce', text: 'CEASE FIRE' })
}

export function winnerOf(match) {
  if (match.mode === 'ffa') {
    let best = null
    let tied = false
    for (const p of match.players) {
      if (!best || p.kills > best.kills) { best = p; tied = false }
      else if (p.kills === best.kills) tied = true
    }
    return { kind: 'player', id: tied ? null : best?.id || null, tied }
  }
  if (match.scores[0] === match.scores[1]) return { kind: 'team', team: null, tied: true }
  return { kind: 'team', team: match.scores[0] > match.scores[1] ? 0 : 1, tied: false }
}

export function xpFor(p, match) {
  const win = isWinner(p, match)
  const xp = 40 + p.kills * 100 + p.heads * 25 + p.obj * 25 + (win ? 200 : 0)
  return { xp, win }
}

function isWinner(p, match) {
  const w = winnerOf(match)
  if (w.tied) return false
  if (w.kind === 'player') return w.id === p.id
  return w.team === p.team
}

function round(n) {
  return Math.round(n * 100) / 100
}

export function snapshot(match, p) {
  const key = magKey(p)
  return {
    type: 'snap',
    tick: match.tick,
    ack: p.ack || 0,
    id: match.id,
    phase: match.phase,
    mode: match.mode,
    map: match.map.id,
    mapName: match.map.name,
    timeLeft: Math.max(0, match.timeLeft),
    waitLeft: Math.max(0, match.waitLeft),
    scores: [round(match.scores[0]), round(match.scores[1])],
    limit: match.limit,
    hostId: match.hostId,
    code: match.code,
    private: !!match.code,
    fillBots: match.fillBots,
    you: {
      id: p.id,
      team: p.team,
      hp: Math.max(0, Math.ceil(p.hp)),
      alive: p.alive,
      spawnLock: Math.max(0, p.spawnLock),
      respawnLeft: Math.max(0, p.respawnLeft),
      x: round(p.x), y: round(p.y), z: round(p.z),
      vx: round(p.vx), vy: round(p.vy), vz: round(p.vz),
      grounded: !!p.grounded,
      slot: p.slot,
      weapon: p.slot === 'secondary' ? p.secondary : p.primary,
      mag: p.mag[key],
      reserve: p.reserve[key],
      grenades: p.grenades,
      reloading: p.reloading,
      bloom: round(p.bloom),
      kills: p.kills, deaths: p.deaths, obj: p.obj, score: p.score,
      crouch: !!p.crouch,
    },
    players: match.players.map((o) => ({
      id: o.id,
      name: o.name,
      bot: !!o.bot,
      team: o.team,
      operator: o.operator,
      color: o.color,
      x: round(o.x), y: round(o.y), z: round(o.z),
      yaw: round(o.yaw), pitch: round(o.pitch),
      crouch: !!o.crouch,
      alive: o.alive,
      hp: Math.max(0, Math.ceil(o.hp)),
      weapon: o.slot === 'secondary' ? o.secondary : o.primary,
      kills: o.kills, deaths: o.deaths, obj: o.obj, score: o.score,
      ping: o.bot ? null : o.ping,
    })),
    grenades: match.grenades.map((g) => ({ id: g.id, x: round(g.x), y: round(g.y), z: round(g.z), fuse: round(g.fuse) })),
    objectives: match.objectives.map((o) => ({
      id: o.id, x: o.x, z: o.z, progress: round(o.progress), owner: o.owner,
    })),
    props: match.map.solids.filter((s) => s.destructible).map((s) => ({ id: s.id, hp: s.alive === false ? 0 : Math.ceil(s.hp) })),
    events: match.events,
  }
}

export function resultFor(match, p) {
  const winInfo = winnerOf(match)
  const gain = xpFor(p, match)
  return {
    type: 'end',
    mode: match.mode,
    map: match.map.id,
    mapName: match.map.name,
    reason: match.reason || 'time',
    winner: winInfo,
    youWin: gain.win,
    xp: gain.xp,
    scores: match.scores.map(round),
    players: match.players.map((o) => ({
      id: o.id, name: o.name, bot: !!o.bot, team: o.team,
      kills: o.kills, deaths: o.deaths, obj: o.obj, score: o.score, heads: o.heads,
    })),
  }
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v))
}

export function debugTeleport(match, p, x, y, z) {
  if (process.env.FRONTLINE_TEST !== '1') return
  p.x = x
  p.y = y
  p.z = z
  p.vx = p.vy = p.vz = 0
}
