import { weaponById } from '../shared/weapons.js'
import { aimAt, dampAngle, eyeHeight, losClear } from '../shared/physics.js'

export function createBotMemory(seed) {
  return {
    seed,
    waypoint: 0,
    stuck: 0,
    lastX: 0,
    lastZ: 0,
    react: 0,
    targetId: null,
    aimYaw: 0,
    aimPitch: 0,
    strafe: 1,
    strafeT: 0,
    grenadeT: 1.5,
  }
}

export function botInput(bot, match, dt) {
  const mem = bot.mem
  const wpn = weaponById(bot.slot === 'secondary' ? bot.secondary : bot.primary)
  const eye = eyeHeight(bot.crouch)
  let target = null
  let targetDist = 1e9
  let chase = null
  let chaseDist = 1e9
  for (const other of match.players) {
    if (!other.alive || other.id === bot.id) continue
    if (!match.hostile(bot, other)) continue
    const aim = aimAt(bot.x, bot.y + eye, bot.z, other.x, other.y + 1.05, other.z)
    if (aim.dist < chaseDist) { chase = other; chaseDist = aim.dist }
    if (aim.dist > wpn.range * 1.15) continue
    const clear = losClear(bot.x, bot.y + eye, bot.z, other.x, other.y + 1.05, other.z, match.map.solids)
    if (clear && aim.dist < targetDist) { target = other; targetDist = aim.dist }
  }

  mem.strafeT -= dt
  if (mem.strafeT <= 0) {
    mem.strafe *= -1
    mem.strafeT = 0.45 + ((mem.seed * 17 + match.tick) % 10) / 14
  }
  mem.grenadeT -= dt

  const moved = Math.hypot(bot.x - mem.lastX, bot.z - mem.lastZ)
  if (moved < 0.08) mem.stuck += dt
  else mem.stuck = 0
  mem.lastX = bot.x
  mem.lastZ = bot.z

  let yaw = mem.aimYaw
  let pitch = 0
  let f = 0
  let b = 0
  let l = 0
  let r = 0
  let sprint = 0
  let ads = 0
  let crouch = 0
  let fire = 0
  let jump = 0
  let grenade = 0

  if (target) {
    if (mem.targetId !== target.id) {
      mem.targetId = target.id
      mem.react = 0.26
    }
    mem.react = Math.max(0, mem.react - dt)
    const desired = aimAt(bot.x, bot.y + eye, bot.z, target.x, target.y + (target.crouch ? 0.7 : 1.05), target.z)
    const noise = Math.sin(match.tick * 0.41 + mem.seed) * (0.025 + desired.dist * 0.0014)
    yaw = dampAngle(mem.aimYaw, desired.yaw + noise, 4.5 * dt)
    pitch = mem.aimPitch + (desired.pitch - mem.aimPitch) * Math.min(1, 8 * dt)
    const aligned = Math.abs(wrap(desired.yaw - yaw)) < (wpn.cls === 'Shotgun' ? 0.2 : 0.09)
    const inRange = desired.dist < (wpn.cls === 'Sniper' ? wpn.range : Math.min(wpn.range, wpn.cls === 'Shotgun' ? 16 : 48))
    if (mem.react <= 0 && aligned && inRange) fire = 1
    ads = desired.dist > 9 || wpn.cls === 'Sniper' ? 1 : 0
    crouch = wpn.cls === 'Sniper' && desired.dist > 18 ? 1 : 0
    if (desired.dist > 14) f = 1
    if (desired.dist < 6 && wpn.cls !== 'Shotgun') b = 1
    if (mem.strafe > 0) r = 1
    else l = 1
    if (bot.grenades > 0 && mem.grenadeT <= 0 && desired.dist < 9 && desired.dist > 3.5) {
      grenade = 1
      mem.grenadeT = 6
    }
  } else if (chase && chaseDist < 28) {
    mem.targetId = null
    const desired = aimAt(bot.x, bot.y + eye, bot.z, chase.x, chase.y + 1, chase.z)
    yaw = dampAngle(mem.aimYaw, desired.yaw, 3.2 * dt)
    pitch = 0
    f = 1
    sprint = 1
  } else {
    mem.targetId = null
    const wps = match.map.waypoints
    if (!wps.length) {
      yaw = mem.aimYaw
    } else {
      if (mem.stuck > 1.15) {
        mem.waypoint = (mem.waypoint + 1 + (match.tick % 3)) % wps.length
        mem.stuck = 0
        jump = 1
      }
      const wp = wps[mem.waypoint % wps.length]
      const desired = aimAt(bot.x, bot.y, bot.z, wp.x, bot.y, wp.z)
      if (desired.flat < 1.4) mem.waypoint = (mem.waypoint + 1) % wps.length
      yaw = dampAngle(mem.aimYaw, desired.yaw, 3 * dt)
      f = 1
      sprint = 1
    }
    pitch = 0
  }

  if (mem.stuck > 0.7) jump = 1
  mem.aimYaw = yaw
  mem.aimPitch = pitch

  const mag = bot.slot === 'secondary' ? bot.mag.secondary : bot.mag.primary
  return {
    seq: match.tick,
    f, b, l, r, jump, sprint, crouch, ads,
    yaw, pitch, moveYaw: yaw,
    fire, fireDown: fire,
    reload: mag <= 0 ? 1 : 0,
    grenade,
    slot: 0,
    ox: 0,
    oy: eye,
    oz: 0,
  }
}

function wrap(d) {
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}
