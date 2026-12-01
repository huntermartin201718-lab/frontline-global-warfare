import { BOT_NAMES, MODES, OPERATORS, TEAMS } from '../shared/constants.js'
import { cloneMap } from '../shared/maps.js'
import {
  HEIGHT, CROUCH_H, RADIUS, aimAt, applySpread, bodyHeight, eyeHeight,
  hashSeed, lookVector, losClear, mulberry32, rayCapsule, raycastWorld,
  separateBodies, stepBody,
} from '../shared/physics.js'
import { GRENADE, PRIMARIES, addBloom, damageAt, decayBloom, spreadOf, weaponById } from '../shared/weapons.js'
import { botInput, createBotMemory } from './bots.js'
import { alongRay, botStride, capForMode, crowdEvent, rebuildGrid, VISIBLE_CAP, INTEREST } from './crowd.js'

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
  const cfg = MODES[mode] || MODES.tdm
  const large = !!cfg.large
  const map = cloneMap(mapId, { large })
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
    large,
    cap: capForMode(cfg.id),
    attackers: 0,
    roundNumber: 0,
    roundPhase: 'live',
    roundLeft: 0,
    halftimeDone: false,
    bomb: null,
    hpIndex: 0,
    hpLeft: 30,
    hpOwner: null,
    uavLeft: [0, 0],
    strikes: [],
    projectiles: [],
    moments: [],
    firstBlood: false,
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
    yaw: 0, pitch: 0, moveYaw: 0, fire: 0, fireDown: 0, reload: 0, grenade: 0, slot: 0, use: 0, slide: 0,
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
    lifeKills: 0,
    talking: false,
    uavLeft: 0,
    slide: 0,
    slideX: 0,
    slideZ: 1,
    speedMul: 1,
    profileKey: opts.profileKey || null,
    salt: Math.floor(Math.random() * 1e9),
    mem: opts.bot ? createBotMemory(Math.floor(Math.random() * 1000)) : null,
  }
  return p
}

export function addHuman(match, fighter) {
  if (match.phase === 'ended') return false
  const cap = match.cap || 8
  const humanCount = humans(match).length
  if (humanCount >= cap) return false
  if (match.players.length >= cap) {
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
  const cap = match.cap || 8
  const used = new Set(match.players.map((p) => p.name))
  let guard = 0
  while (match.players.length < cap && guard++ < cap + 2) {
    const team = match.mode === 'ffa' ? 0 : smallerTeam(match)
    const base = BOT_NAMES[guard % BOT_NAMES.length]
    let name = used.has(base) ? `${base}${guard % 100}`.slice(0, 14) : base
    if (used.has(name)) name = `B${guard}`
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
  p.lifeKills = 0
  p.slide = 0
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
  match.uavLeft = [0, 0]
  match.moments = []
  match.firstBlood = false
  match.strikes = []
  match.projectiles = []
  match.hpIndex = 0
  match.hpLeft = 30
  match.hpOwner = null
  if (match.mode === 'snd') {
    match.attackers = 0
    match.roundNumber = 0
    match.halftimeDone = false
    match.roundPhase = 'live'
    startRound(match)
  } else {
    for (const p of match.players) spawn(match, p)
    match.events.push({ type: 'announce', text: 'ENGAGE' })
  }
}

export function applySettings(match, { mode, mapId, fillBots }) {
  if (match.phase !== 'waiting') return
  if (MODES[mode]) match.mode = mode
  const large = !!MODES[match.mode]?.large
  const nextId = mapId || match.map.id
  if (nextId !== match.map.id || large !== !!match.large) {
    match.map = cloneMap(nextId, { large })
    match.large = large
    match.objectives = match.map.objectives.map((o) => ({ ...o, progress: 0, owner: null }))
  }
  if (typeof fillBots === 'boolean') match.fillBots = fillBots
  match.cap = capForMode(match.mode)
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
  victim.lifeKills = 0
  victim.slide = 0
  const roundHold = match.mode === 'snd' && match.roundPhase === 'live'
  victim.respawnLeft = roundHold ? 99 : 3.4
  victim.crouch = false
  const suicide = !attacker || attacker.id === victim.id
  if (!suicide) {
    attacker.kills++
    attacker.score += 100
    if (hs) attacker.heads++
    if (match.tick - attacker.lastKillTick < 30 * 4) attacker.streak++
    else attacker.streak = 1
    attacker.lastKillTick = match.tick
    attacker.lifeKills = (attacker.lifeKills || 0) + 1
    if (match.mode === 'tdm' || match.mode === 'gw') match.scores[attacker.team]++
    if (attacker.streak >= 2) {
      const labels = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 4: 'FRENZY' }
      const text = labels[Math.min(4, attacker.streak)]
      match.events.push({ type: 'streak', id: attacker.id, name: attacker.name, n: attacker.streak, text })
      pushMoment(match, attacker, text, attacker.streak + 1, weapon)
    }
    if (!match.firstBlood) {
      match.firstBlood = true
      match.events.push({ type: 'medal', id: attacker.id, text: 'FIRST BLOOD' })
      pushMoment(match, attacker, 'First Blood', 3, weapon)
    } else if (hs) {
      match.events.push({ type: 'medal', id: attacker.id, text: 'HEADSHOT' })
      pushMoment(match, attacker, 'Headshot', 2, weapon)
    } else {
      pushMoment(match, attacker, 'Elimination', 1, weapon)
    }
    const calls = { 4: 'FEEDING FRENZY', 6: 'UNSTOPPABLE', 8: 'NUCLEAR' }
    if (calls[attacker.lifeKills]) {
      match.events.push({ type: 'medal', id: attacker.id, text: calls[attacker.lifeKills] })
      pushMoment(match, attacker, calls[attacker.lifeKills], attacker.lifeKills, weapon)
    }
    if (attacker.lifeKills === 3) grantUav(match, attacker)
    if (attacker.lifeKills === 5 || attacker.lifeKills === 7) callMortar(match, attacker)
    if (match.mode === 'ffa' && attacker.kills >= match.limit) match.finishReason = 'score'
    if ((match.mode === 'tdm' || match.mode === 'gw') && match.scores[attacker.team] >= match.limit) match.finishReason = 'score'
  }
  match.events.push({
    type: 'kill',
    x: victim.x, z: victim.z,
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
    const candidates = alongRay(match, ox, oz, dir.x, dir.z, w.range)
    for (const other of candidates) {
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
  if (w.projectile) launch(match, p, input, w)
  else shoot(match, p, input)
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
      if (Math.abs(p.y - (obj.y || 0)) > 2.5) continue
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
  if (p.bot && p.alive && match.phase !== 'ended') {
    const stride = botStride(match, p)
    p._stride = stride
    if (!p._phase) p._phase = (p.salt % 7) + 1
    const think = stride === 1 || (match.tick + p._phase) % stride === 0
    p._think = think
    if (!think && p.lastInput) {
      return {
        ...p.lastInput,
        jump: 0, grenade: 0, reload: 0, slide: 0, fire: 0, fireDown: 0, slot: 0, use: 0,
      }
    }
    const input = botInput(p, match, dt * stride)
    p.lastInput = input
    return input
  }
  p._think = true
  if (p.queue.length > 18) p.queue.splice(0, p.queue.length - 2)
  const input = p.queue.shift()
  if (!input) {
    const hold = { ...p.lastInput, jump: 0, fireDown: 0, reload: 0, grenade: 0, slot: 0, slide: 0 }
    return hold
  }
  p.lastInput = input
  if (Number.isFinite(input.seq)) p.ack = input.seq
  return input
}

export function updateMatch(match, dt) {
  match.tick++
  if (match.phase === 'ended') return
  if (match.phase === 'live' && match.mode === 'snd' && match.roundPhase === 'gap') {
    match.roundLeft -= dt
    if (match.roundLeft <= 0) startRound(match)
    return
  }

  if (match.players.length > 16) rebuildGrid(match)
  else match.grid = null

  for (const p of match.players) {
    const input = takeInput(p, match, dt)
    if (!p.alive) {
      p.respawnLeft -= dt
      const hold = match.mode === 'snd' && match.roundPhase === 'live'
      if (!hold && p.respawnLeft <= 0 && match.phase === 'live') spawn(match, p)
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
    if (p.bot && p._think === false) continue
    if (input.reload) startReload(p)
    p.using = !!input.use
    p.speedMul = currentWeapon(p).weight || 1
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
    const moveDt = p.bot && p._stride > 1 ? dt * p._stride : dt
    stepBody(p, input, match.map.solids, match.map.bounds, moveDt)
    tryFire(match, p, input)
    throwGrenade(match, p, input)
  }
  if (!match.grid) separateBodies(match.players)
  else {
    for (const bucket of match.grid.values()) {
      if (bucket.length > 1) separateBodies(bucket)
    }
  }
  stepGrenades(match, dt)

  if (match.phase === 'waiting' && !match.code) {
    match.waitLeft -= dt
    if (match.waitLeft <= 0 && humans(match).length > 0) beginMatch(match)
  } else if (match.phase === 'live') {
    stepDomination(match, dt)
    stepHardpoint(match, dt)
    stepSearch(match, dt)
    stepStrikes(match, dt)
    stepProjectiles(match, dt)
    decayUav(match, dt)
    if (match.mode === 'snd') {
      if (match.roundPhase === 'live' && match.bomb?.state !== 'planted') match.timeLeft -= dt
    } else {
      match.timeLeft -= dt
      if (match.timeLeft <= 0) match.finishReason = match.finishReason || 'time'
    }
    if (match.finishReason && match.phase === 'live') finish(match, match.finishReason)
  }
}

function sndClock() {
  if (process.env.FRONTLINE_TEST === '1') return { plant: 0.34, defuse: 0.34, fuse: 1.1, round: 12, gap: 0.3 }
  return { plant: 3.15, defuse: 5, fuse: 35, round: 80, gap: 5 }
}

function pushMoment(match, p, text, value, weapon) {
  match.moments.push({
    tick: match.tick,
    id: p?.id || null,
    name: p?.name || '',
    text,
    value,
    weapon: weapon || '',
  })
  if (match.moments.length > 24) {
    match.moments.sort((a, b) => b.value - a.value)
    match.moments.length = 12
  }
}

function grantUav(match, attacker) {
  if (match.mode === 'ffa') attacker.uavLeft = 12
  else match.uavLeft[attacker.team] = 12
  match.events.push({ type: 'medal', id: attacker.id, text: 'UAV ONLINE' })
  pushMoment(match, attacker, 'UAV online', 4, 'uav')
}

function callMortar(match, attacker) {
  const dir = lookVector(attacker.yaw, 0)
  for (let i = 0; i < 3; i++) {
    match.strikes.push({
      ownerId: attacker.id,
      x: attacker.x + dir.x * (7 + i * 5.5),
      z: attacker.z + dir.z * (7 + i * 5.5),
      delay: 0.65 + i * 0.28,
    })
  }
  match.events.push({ type: 'announce', text: 'MORTAR INBOUND' })
  pushMoment(match, attacker, 'Mortar strike', 5, 'mortar')
}

function decayUav(match, dt) {
  match.uavLeft[0] = Math.max(0, match.uavLeft[0] - dt)
  match.uavLeft[1] = Math.max(0, match.uavLeft[1] - dt)
  for (const p of match.players) p.uavLeft = Math.max(0, (p.uavLeft || 0) - dt)
}

function stepStrikes(match, dt) {
  for (let i = match.strikes.length - 1; i >= 0; i--) {
    const s = match.strikes[i]
    s.delay -= dt
    if (s.delay > 0) continue
    match.strikes.splice(i, 1)
    const owner = match.players.find((p) => p.id === s.ownerId) || null
    explode(match, s.x, 0.4, s.z, owner, 85, 4.6)
  }
}

function launch(match, p, input, w) {
  const dir = lookVector(p.yaw, p.pitch)
  const ox = p.x + clamp(input.ox || 0, -1.25, 1.25)
  const oy = p.y + clamp(Number.isFinite(input.oy) ? input.oy : eyeHeight(p.crouch), 0.45, 2.15)
  const oz = p.z + clamp(input.oz || 0, -1.25, 1.25)
  const speed = w.speed || 26
  match.projectiles.push({
    id: nid('r'),
    ownerId: p.id,
    x: ox + dir.x * 1.2,
    y: oy + dir.y * 1.2,
    z: oz + dir.z * 1.2,
    vx: dir.x * speed,
    vy: dir.y * speed,
    vz: dir.z * speed,
    fuse: 2.5,
    dmg: w.splash || 90,
    radius: w.splashRadius || 4,
  })
  match.events.push({
    type: 'shot', id: p.id, weapon: w.id,
    x: ox, y: oy, z: oz,
    tx: ox + dir.x * 14, ty: oy + dir.y * 14, tz: oz + dir.z * 14,
  })
}

function stepProjectiles(match, dt) {
  const solids = match.map.solids
  for (let i = match.projectiles.length - 1; i >= 0; i--) {
    const r = match.projectiles[i]
    r.fuse -= dt
    r.vy -= 4 * dt
    const ox = r.x
    const oy = r.y
    const oz = r.z
    r.x += r.vx * dt
    r.y += r.vy * dt
    r.z += r.vz * dt
    const dx = r.x - ox
    const dy = r.y - oy
    const dz = r.z - oz
    const dist = Math.hypot(dx, dy, dz) || 0.001
    const world = raycastWorld(ox, oy, oz, dx / dist, dy / dist, dz / dist, dist, solids)
    let hit = world
    const owner = match.players.find((p) => p.id === r.ownerId) || null
    for (const other of match.players) {
      if (!other.alive || other.id === r.ownerId || other.spawnLock > 0) continue
      if (owner && !match.hostile(owner, other)) continue
      const t = rayCapsule(ox, oy, oz, dx / dist, dy / dist, dz / dist, other.x, other.y, other.z, bodyHeight(other.crouch), RADIUS)
      if (t === null || t > dist) continue
      if (!hit || t < hit.t) hit = { t, x: ox + (dx / dist) * t, y: oy + (dy / dist) * t, z: oz + (dz / dist) * t }
    }
    if (hit || r.y < 0.15 || r.fuse <= 0) {
      const x = hit ? hit.x : r.x
      const y = hit ? hit.y : Math.max(0.2, r.y)
      const z = hit ? hit.z : r.z
      match.projectiles.splice(i, 1)
      explode(match, x, y, z, owner, r.dmg, r.radius)
    }
  }
}

function zonesOf(match) {
  return match.map.hardpoints?.length ? match.map.hardpoints : match.objectives
}

function stepHardpoint(match, dt) {
  if (match.mode !== 'hp' || match.phase !== 'live') return
  const zones = zonesOf(match)
  if (!zones.length) return
  match.hpLeft -= dt
  if (match.hpLeft <= 0) {
    match.hpIndex = (match.hpIndex + 1) % zones.length
    match.hpLeft = 30
    const z = zones[match.hpIndex]
    match.events.push({ type: 'announce', text: `HARDPOINT ${z.id}` })
  }
  const z = zones[match.hpIndex % zones.length]
  let c0 = 0
  let c1 = 0
  const radius = z.r || 5
  for (const p of match.players) {
    if (!p.alive) continue
    if (Math.hypot(p.x - z.x, p.z - z.z) > radius) continue
    if (Math.abs(p.y - (z.y || 0)) > 2.5) continue
    if (p.team === 0) c0++
    else c1++
  }
  let owner = null
  if (c0 > 0 && c1 === 0) owner = 0
  else if (c1 > 0 && c0 === 0) owner = 1
  const changed = owner !== match.hpOwner && owner !== null
  match.hpOwner = owner
  if (owner !== null) {
    match.scores[owner] += dt * 2
    for (const p of match.players) {
      if (!p.alive || p.team !== owner) continue
      if (Math.hypot(p.x - z.x, p.z - z.z) > radius) continue
      p.obj += dt
      p.score += dt * 8
    }
    if (changed) match.events.push({ type: 'captured', id: z.id, team: owner })
  }
  if (match.scores[0] >= match.limit || match.scores[1] >= match.limit) match.finishReason = 'score'
}

function sitesOf(match) {
  return match.map.sites?.length ? match.map.sites : match.objectives.slice(0, 2)
}

function siteNear(match, p, radiusScale = 1) {
  let best = null
  let bestD = 1e9
  for (const s of sitesOf(match)) {
    const d = Math.hypot(p.x - s.x, p.z - s.z)
    const r = (s.r || 3.4) * radiusScale
    if (d > r) continue
    if (Math.abs(p.y - (s.y || 0)) > 2.4) continue
    if (d < bestD) { best = s; bestD = d }
  }
  return best
}

function restoreProps(match) {
  for (const s of match.map.solids) {
    if (!s.destructible) continue
    s.alive = true
    s.hp = s.kind === 'barrel' ? 28 : 48
    s._exploded = false
  }
}

function startRound(match) {
  const clock = sndClock()
  match.roundNumber += 1
  match.roundPhase = 'live'
  match.timeLeft = clock.round
  match.grenades = []
  match.projectiles = []
  match.strikes = []
  restoreProps(match)
  for (const p of match.players) {
    p.respawnLeft = 0
    spawn(match, p)
  }
  const carriers = match.players.filter((p) => p.alive && p.team === match.attackers)
  const carrier = carriers.length ? carriers[(match.roundNumber - 1) % carriers.length] : null
  const site = sitesOf(match)[0]
  match.bomb = {
    state: carrier ? 'carried' : 'dropped',
    carrier: carrier ? carrier.id : null,
    x: carrier ? carrier.x : site?.x || 0,
    y: carrier ? carrier.y : 0.3,
    z: carrier ? carrier.z : site?.z || 0,
    site: null,
    plant: 0,
    defuse: 0,
    fuse: clock.fuse,
  }
  const name = TEAMS[match.attackers]?.name || 'ATTACK'
  match.events.push({ type: 'announce', text: `${name} ATTACKS` })
}

function endRound(match, team, reason) {
  if (match.roundPhase !== 'live' || match.phase !== 'live') return
  match.scores[team] = (match.scores[team] || 0) + 1
  const clock = sndClock()
  const why = {
    defuse: 'BOMB DEFUSED',
    explode: 'BOMB DETONATED',
    time: 'DEFENDERS HOLD',
    eliminate: `${TEAMS[team]?.name || 'TEAM'} TAKES THE ROUND`,
  }
  match.events.push({ type: 'announce', text: why[reason] || 'ROUND OVER' })
  if (match.scores[0] >= match.limit || match.scores[1] >= match.limit) {
    match.finishReason = 'rounds'
    finish(match, 'rounds')
    return
  }
  if (!match.halftimeDone && match.roundNumber >= 3) {
    match.halftimeDone = true
    match.attackers = 1 - match.attackers
    match.events.push({ type: 'announce', text: 'HALFTIME · SIDES SWITCH' })
  }
  match.roundPhase = 'gap'
  match.roundLeft = clock.gap
}

function stepSearch(match, dt) {
  if (match.mode !== 'snd' || match.roundPhase !== 'live' || match.phase !== 'live') return
  const clock = sndClock()
  const atk = match.attackers
  const def = 1 - atk
  const bomb = match.bomb
  if (!bomb) return
  if (bomb.state === 'carried') {
    const p = match.players.find((o) => o.id === bomb.carrier && o.alive)
    if (!p || p.team !== atk) {
      bomb.state = 'dropped'
      bomb.carrier = null
    } else {
      bomb.x = p.x
      bomb.y = p.y + 0.4
      bomb.z = p.z
      const site = p.using ? siteNear(match, p) : null
      if (site) {
        bomb.plant += dt
        bomb.site = site.id
        if (bomb.plant >= clock.plant) {
          bomb.state = 'planted'
          bomb.carrier = null
          bomb.x = site.x
          bomb.y = (site.y || 0) + 0.25
          bomb.z = site.z
          bomb.fuse = clock.fuse
          bomb.defuse = 0
          p.obj++
          p.score += 200
          match.events.push({ type: 'announce', text: `BOMB PLANTED ${site.id}` })
          pushMoment(match, p, `Planted ${site.id}`, 6, 'bomb')
        }
      } else bomb.plant = Math.max(0, bomb.plant - dt * 2)
    }
  } else if (bomb.state === 'dropped') {
    bomb.plant = 0
    for (const p of match.players) {
      if (!p.alive || p.team !== atk) continue
      if (Math.hypot(p.x - bomb.x, p.z - bomb.z) > 1.35) continue
      if (Math.abs(p.y - bomb.y) > 2.2) continue
      bomb.state = 'carried'
      bomb.carrier = p.id
      match.events.push({ type: 'announce', text: 'BOMB SECURED' })
      break
    }
  }
  if (bomb.state === 'planted') {
    bomb.fuse -= dt
    let defuser = null
    for (const p of match.players) {
      if (!p.alive || p.team !== def || !p.using) continue
      if (Math.hypot(p.x - bomb.x, p.z - bomb.z) > 3.2) continue
      if (Math.abs(p.y - bomb.y) > 2.4) continue
      defuser = p
      break
    }
    if (defuser) {
      bomb.defuse += dt
      if (bomb.defuse >= clock.defuse) {
        bomb.state = 'defused'
        defuser.obj++
        defuser.score += 250
        pushMoment(match, defuser, 'Defused the bomb', 7, 'defuse')
        endRound(match, def, 'defuse')
        return
      }
    } else bomb.defuse = Math.max(0, bomb.defuse - dt * 1.5)
    if (bomb.fuse <= 0) {
      bomb.state = 'exploded'
      explode(match, bomb.x, bomb.y + 0.4, bomb.z, null, 180, 7)
      endRound(match, atk, 'explode')
      return
    }
  }
  if (match.roundPhase !== 'live') return
  const atkAlive = match.players.some((p) => p.alive && p.team === atk)
  const defAlive = match.players.some((p) => p.alive && p.team === def)
  if (!defAlive) { endRound(match, atk, 'eliminate'); return }
  if (!atkAlive && bomb.state !== 'planted') { endRound(match, def, 'eliminate'); return }
  if (match.timeLeft <= 0 && bomb.state !== 'planted') endRound(match, def, 'time')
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

function packOther(o, precise) {
  const q = precise ? round : (n) => Math.round(n * 10) / 10
  return {
    id: o.id,
    name: o.name,
    bot: !!o.bot,
    team: o.team,
    operator: o.operator,
    color: o.color,
    x: q(o.x), y: q(o.y), z: q(o.z),
    yaw: q(o.yaw), pitch: q(o.pitch),
    crouch: !!o.crouch,
    alive: o.alive,
    hp: Math.max(0, Math.ceil(o.hp)),
    weapon: o.slot === 'secondary' ? o.secondary : o.primary,
    kills: o.kills, deaths: o.deaths, obj: Math.floor(o.obj), score: Math.round(o.score),
    ping: o.bot ? null : o.ping,
    talking: !!o.talking,
    lifeKills: o.lifeKills || 0,
  }
}

function visiblePlayers(match, viewer) {
  if (!match.large && match.players.length <= VISIBLE_CAP) {
    return match.players.map((o) => packOther(o, true))
  }
  const range2 = INTEREST * INTEREST
  const near = []
  for (let i = 0; i < match.players.length; i++) {
    const o = match.players[i]
    if (o.id === viewer.id) {
      near.push({ o, d: 0 })
      continue
    }
    const dx = o.x - viewer.x
    const dz = o.z - viewer.z
    const d = dx * dx + dz * dz
    if (!match.large || d <= range2) near.push({ o, d })
  }
  if (near.length > VISIBLE_CAP) {
    near.sort((a, b) => a.d - b.d)
    near.length = VISIBLE_CAP
  }
  return near.map((row) => packOther(row.o, row.o.id === viewer.id))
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
      kills: p.kills, deaths: p.deaths, obj: Math.floor(p.obj), score: Math.round(p.score),
      crouch: !!p.crouch,
      lifeKills: p.lifeKills || 0,
      uav: match.mode === 'ffa' ? p.uavLeft > 0 : (match.uavLeft[p.team] || 0) > 0,
      prompt: promptFor(match, p),
      slide: round(p.slide || 0),
      talking: !!p.talking,
    },
    cap: match.cap || 8,
    pop: match.players.length,
    large: !!match.large,
    players: visiblePlayers(match, p),
    grenades: match.grenades.map((g) => ({ id: g.id, x: round(g.x), y: round(g.y), z: round(g.z), fuse: round(g.fuse) })),
    objectives: match.objectives.map((o) => ({
      id: o.id, x: o.x, y: o.y || 0, z: o.z, progress: round(o.progress), owner: o.owner,
    })),
    bomb: bombSnap(match, p),
    zone: zoneSnap(match),
    round: match.mode === 'snd' ? {
      n: match.roundNumber,
      phase: match.roundPhase,
      attackers: match.attackers,
      left: round(match.roundLeft || 0),
    } : null,
    projectiles: (match.projectiles || []).map((r) => ({ id: r.id, x: round(r.x), y: round(r.y), z: round(r.z) })),
    props: match.map.solids.filter((s) => s.destructible).map((s) => ({ id: s.id, hp: s.alive === false ? 0 : Math.ceil(s.hp) })),
    events: match.large ? match.events.filter((ev) => crowdEvent(match, ev, p)).slice(-24) : match.events,
  }
}

function bombSnap(match, p) {
  if (match.mode !== 'snd' || !match.bomb) return null
  const clock = sndClock()
  const b = match.bomb
  return {
    state: b.state,
    x: round(b.x), y: round(b.y), z: round(b.z),
    site: b.site,
    carrier: b.carrier,
    you: b.carrier === p.id,
    plant: round((b.plant || 0) / clock.plant),
    defuse: round((b.defuse || 0) / clock.defuse),
    fuse: round(Math.max(0, b.fuse || 0)),
    attackers: match.attackers,
  }
}

function zoneSnap(match) {
  if (match.mode !== 'hp') return null
  const zones = zonesOf(match)
  const z = zones[match.hpIndex % Math.max(1, zones.length)]
  if (!z) return null
  return {
    id: z.id, x: z.x, y: z.y || 0, z: z.z, r: z.r || 5,
    left: round(match.hpLeft),
    owner: match.hpOwner,
    index: match.hpIndex,
  }
}

function promptFor(match, p) {
  if (match.mode !== 'snd' || match.roundPhase !== 'live' || !p.alive || !match.bomb) return ''
  const bomb = match.bomb
  if (bomb.state === 'carried' && bomb.carrier === p.id && siteNear(match, p)) return 'plant'
  if (bomb.state === 'planted' && p.team !== match.attackers && Math.hypot(p.x - bomb.x, p.z - bomb.z) <= 3.2) return 'defuse'
  if (bomb.state === 'dropped' && p.team === match.attackers && Math.hypot(p.x - bomb.x, p.z - bomb.z) < 8) return 'pickup'
  return ''
}

export function resultFor(match, p) {
  const winInfo = winnerOf(match)
  const gain = xpFor(p, match)
  const ranked = [...match.players].sort((a, b) => b.score - a.score || b.kills - a.kills)
  const potg = [...(match.moments || [])].sort((a, b) => b.value - a.value)[0] || null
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
    potg: potg ? { name: potg.name, text: potg.text, weapon: potg.weapon, value: potg.value } : null,
    top: ranked.slice(0, 3).map((o) => ({
      id: o.id, name: o.name, bot: !!o.bot, team: o.team,
      kills: o.kills, deaths: o.deaths, score: Math.round(o.score),
    })),
    players: match.players.map((o) => ({
      id: o.id, name: o.name, bot: !!o.bot, team: o.team,
      kills: o.kills, deaths: o.deaths, obj: Math.floor(o.obj), score: Math.round(o.score), heads: o.heads,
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
