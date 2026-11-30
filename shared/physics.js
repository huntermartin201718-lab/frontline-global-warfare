export const RADIUS = 0.36
export const HEIGHT = 1.75
export const CROUCH_H = 1.12
export const EYE = 1.6
export const EYE_CROUCH = 1.0
export const WALK = 4.85
export const SPRINT = 7.55
export const CROUCH_SPEED = 2.45
export const ADS_SPEED = 2.85
export const JUMP = 7.35
export const GRAVITY = 24
export const STEP = 0.46

export function eyeHeight(crouch) {
  return crouch ? EYE_CROUCH : EYE
}

export function bodyHeight(crouch) {
  return crouch ? CROUCH_H : HEIGHT
}

export function lookVector(yaw, pitch) {
  const cp = Math.cos(pitch)
  const dx = -Math.sin(yaw) * cp
  const dy = Math.sin(pitch)
  const dz = -Math.cos(yaw) * cp
  return { x: dx, y: dy, z: dz }
}

export function aimAt(ax, ay, az, bx, by, bz) {
  const dx = bx - ax
  const dy = by - ay
  const dz = bz - az
  const flat = Math.hypot(dx, dz)
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, flat),
    dist: Math.hypot(dx, dy, dz),
    flat,
  }
}

export function dampAngle(current, target, maxStep) {
  let d = target - current
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  if (Math.abs(d) <= maxStep) return target
  return current + Math.sign(d) * maxStep
}

function yOverlap(y, h, box) {
  return y + 0.02 < box.maxY && y + h - 0.02 > box.minY
}

function xzHit(x, z, radius, box) {
  const cx = clamp(x, box.minX, box.maxX)
  const cz = clamp(z, box.minZ, box.maxZ)
  const dx = x - cx
  const dz = z - cz
  return dx * dx + dz * dz < radius * radius
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v))
}

export function firstSolid(x, y, z, h, solids) {
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i]
    if (s.alive === false) continue
    if (!yOverlap(y, h, s)) continue
    if (xzHit(x, z, RADIUS, s)) return s
  }
  return null
}

function pushOutXZ(body, box) {
  const cx = clamp(body.x, box.minX, box.maxX)
  const cz = clamp(body.z, box.minZ, box.maxZ)
  let dx = body.x - cx
  let dz = body.z - cz
  const d2 = dx * dx + dz * dz
  if (d2 >= RADIUS * RADIUS) return null
  if (d2 < 1e-10) {
    const left = body.x - box.minX
    const right = box.maxX - body.x
    const near = body.z - box.minZ
    const far = box.maxZ - body.z
    const m = Math.min(left, right, near, far)
    if (m === left) { body.x = box.minX - RADIUS - 0.001; return { x: -1, z: 0 } }
    if (m === right) { body.x = box.maxX + RADIUS + 0.001; return { x: 1, z: 0 } }
    if (m === near) { body.z = box.minZ - RADIUS - 0.001; return { x: 0, z: -1 } }
    body.z = box.maxZ + RADIUS + 0.001
    return { x: 0, z: 1 }
  }
  const d = Math.sqrt(d2)
  const pen = RADIUS - d + 0.001
  const nx = dx / d
  const nz = dz / d
  body.x += nx * pen
  body.z += nz * pen
  return { x: nx, z: nz }
}

function resolveHorizontal(body, solids) {
  const h = bodyHeight(body.crouch)
  for (let iter = 0; iter < 5; iter++) {
    const hit = firstSolid(body.x, body.y, body.z, h, solids)
    if (!hit) return
    const rise = hit.maxY - body.y
    if (rise > 0.001 && rise <= STEP + 0.02) {
      const ny = hit.maxY
      if (!firstSolid(body.x, ny, body.z, h, solids)) {
        body.y = ny
        body.grounded = true
        continue
      }
    }
    const n = pushOutXZ(body, hit)
    if (!n) return
    const vn = body.vx * n.x + body.vz * n.z
    if (vn < 0) {
      body.vx -= vn * n.x
      body.vz -= vn * n.z
    }
  }
}

export function groundSupport(body, solids) {
  let best = 0
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i]
    if (s.alive === false) continue
    if (s.maxY > body.y + 0.08) continue
    if (!xzHit(body.x, body.z, RADIUS * 0.86, s)) continue
    if (s.maxY > best) best = s.maxY
  }
  return best
}

export function stepBody(body, input, solids, bounds, dt) {
  const yaw = Number.isFinite(input.yaw) ? input.yaw : body.yaw || 0
  const pitch = Number.isFinite(input.pitch) ? input.pitch : body.pitch || 0
  body.yaw = yaw
  body.pitch = clamp(pitch, -1.35, 1.35)

  const standH = HEIGHT
  if (input.crouch) body.crouch = true
  else if (!firstSolid(body.x, body.y, body.z, standH, solids)) body.crouch = false

  const moveYaw = Number.isFinite(input.moveYaw) ? input.moveYaw : body.yaw
  let ix = 0
  let iz = 0
  const fx = -Math.sin(moveYaw)
  const fz = -Math.cos(moveYaw)
  const rx = Math.cos(moveYaw)
  const rz = -Math.sin(moveYaw)
  if (input.f) { ix += fx; iz += fz }
  if (input.b) { ix -= fx; iz -= fz }
  if (input.r) { ix += rx; iz += rz }
  if (input.l) { ix -= rx; iz -= rz }
  const len = Math.hypot(ix, iz)
  if (len > 1e-6) { ix /= len; iz /= len }

  let speed = WALK
  if (body.crouch) speed = CROUCH_SPEED
  else if (input.sprint && !input.ads && !(body.slide > 0)) speed = SPRINT
  else if (input.ads) speed = ADS_SPEED
  speed *= body.speedMul || 1

  const horiz = Math.hypot(body.vx, body.vz)
  if (input.slide && body.grounded && horiz > 5.4) {
    body.slide = 0.58
    body.slideX = body.vx / horiz
    body.slideZ = body.vz / horiz
    body.crouch = true
  }
  if (body.slide > 0) {
    body.slide -= dt
    body.crouch = true
    const boost = SPRINT * (1.02 + Math.max(0, body.slide) * 1.15) * (body.speedMul || 1)
    body.vx = body.slideX * boost
    body.vz = body.slideZ * boost
  } else if (body.grounded) {
    const k = Math.min(1, 16 * dt)
    body.vx += (ix * speed - body.vx) * k
    body.vz += (iz * speed - body.vz) * k
  } else {
    body.vx += ix * 14 * dt
    body.vz += iz * 14 * dt
    const hspd = Math.hypot(body.vx, body.vz)
    const cap = Math.max(speed, SPRINT)
    if (hspd > cap) {
      body.vx = body.vx / hspd * cap
      body.vz = body.vz / hspd * cap
    }
  }

  body.x += body.vx * dt
  body.z += body.vz * dt
  resolveHorizontal(body, solids)

  const support = groundSupport(body, solids)
  if (body.grounded && body.y - support > 0.22) body.grounded = false

  if (input.jump && (body.grounded || body.coyote > 0)) {
    body.vy = JUMP
    body.grounded = false
    body.coyote = 0
  }

  if (body.grounded) {
    body.vy = 0
    body.coyote = 0.12
    if (Math.abs(body.y - support) < 0.2) body.y = support
  } else {
    body.coyote -= dt
    body.vy -= GRAVITY * dt
    if (body.vy < -32) body.vy = -32
    body.y += body.vy * dt
    const h = bodyHeight(body.crouch)
    const ceil = firstSolid(body.x, body.y, body.z, h, solids)
    if (ceil && body.vy > 0) {
      body.y = ceil.minY - h - 0.01
      body.vy = 0
    }
    const sup = groundSupport(body, solids)
    if (body.vy <= 0 && body.y <= sup + 0.04 && body.y >= sup - 1.25) {
      body.y = sup
      body.vy = 0
      body.grounded = true
      body.coyote = 0.12
    }
  }

  if (bounds) {
    const m = 0.2
    if (body.x < bounds.minX + m) { body.x = bounds.minX + m; body.vx = 0 }
    if (body.x > bounds.maxX - m) { body.x = bounds.maxX - m; body.vx = 0 }
    if (body.z < bounds.minZ + m) { body.z = bounds.minZ + m; body.vz = 0 }
    if (body.z > bounds.maxZ - m) { body.z = bounds.maxZ - m; body.vz = 0 }
  }
  if (body.y < 0) { body.y = 0; body.vy = 0; body.grounded = true }
  if (body.y > 40) body.y = 40
  return body
}

export function separateBodies(players) {
  for (let i = 0; i < players.length; i++) {
    const a = players[i]
    if (!a.alive) continue
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j]
      if (!b.alive) continue
      const ah = bodyHeight(a.crouch)
      const bh = bodyHeight(b.crouch)
      if (a.y + ah < b.y + 0.05 || b.y + bh < a.y + 0.05) continue
      const dx = a.x - b.x
      const dz = a.z - b.z
      const d = Math.hypot(dx, dz)
      const min = RADIUS * 2
      if (d >= min || d < 1e-5) {
        if (d < 1e-5) { a.x += 0.02; b.x -= 0.02 }
        continue
      }
      const push = (min - d) / 2
      a.x += (dx / d) * push
      a.z += (dz / d) * push
      b.x -= (dx / d) * push
      b.z -= (dz / d) * push
    }
  }
}

export function rayAABB(ox, oy, oz, dx, dy, dz, box) {
  let tmin = 0
  let tmax = 1e9
  const dims = [
    [ox, dx, box.minX, box.maxX],
    [oy, dy, box.minY, box.maxY],
    [oz, dz, box.minZ, box.maxZ],
  ]
  for (const [o, d, min, max] of dims) {
    if (Math.abs(d) < 1e-8) {
      if (o < min || o > max) return null
    } else {
      let t1 = (min - o) / d
      let t2 = (max - o) / d
      if (t1 > t2) { const s = t1; t1 = t2; t2 = s }
      if (t1 > tmin) tmin = t1
      if (t2 < tmax) tmax = t2
      if (tmin > tmax) return null
    }
  }
  if (tmin < 0) return null
  const x = ox + dx * tmin
  const y = oy + dy * tmin
  const z = oz + dz * tmin
  return { t: tmin, x, y, z, ...faceNormal(box, x, y, z, dx, dy, dz) }
}

function faceNormal(box, x, y, z, dx, dy, dz) {
  const eps = 0.04
  if (Math.abs(x - box.minX) < eps) return { nx: -1, ny: 0, nz: 0 }
  if (Math.abs(x - box.maxX) < eps) return { nx: 1, ny: 0, nz: 0 }
  if (Math.abs(y - box.minY) < eps) return { nx: 0, ny: -1, nz: 0 }
  if (Math.abs(y - box.maxY) < eps) return { nx: 0, ny: 1, nz: 0 }
  if (Math.abs(z - box.minZ) < eps) return { nx: 0, ny: 0, nz: -1 }
  if (Math.abs(z - box.maxZ) < eps) return { nx: 0, ny: 0, nz: 1 }
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  const az = Math.abs(dz)
  if (ax >= ay && ax >= az) return { nx: dx > 0 ? -1 : 1, ny: 0, nz: 0 }
  if (ay >= az) return { nx: 0, ny: dy > 0 ? -1 : 1, nz: 0 }
  return { nx: 0, ny: 0, nz: dz > 0 ? -1 : 1 }
}

export function raycastWorld(ox, oy, oz, dx, dy, dz, range, solids) {
  let best = null
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i]
    if (s.alive === false) continue
    const hit = rayAABB(ox, oy, oz, dx, dy, dz, s)
    if (!hit || hit.t > range) continue
    if (!best || hit.t < best.t) best = { ...hit, solid: s }
  }
  return best
}

function raySphere(ox, oy, oz, dx, dy, dz, sx, sy, sz, r) {
  const fx = ox - sx
  const fy = oy - sy
  const fz = oz - sz
  const b = fx * dx + fy * dy + fz * dz
  const c = fx * fx + fy * fy + fz * fz - r * r
  const disc = b * b - c
  if (disc < 0) return null
  const s = Math.sqrt(disc)
  const t0 = -b - s
  if (t0 > 0) return t0
  const t1 = -b + s
  return t1 > 0 ? t1 : null
}

export function rayCapsule(ox, oy, oz, dx, dy, dz, cx, cy, cz, height, radius) {
  const y0 = cy + radius
  const y1 = cy + Math.max(radius, height - radius)
  let best = null
  const consider = (t) => {
    if (t !== null && t > 0 && (best === null || t < best)) best = t
  }
  const a = dx * dx + dz * dz
  const fx = ox - cx
  const fz = oz - cz
  const b = 2 * (fx * dx + fz * dz)
  const c = fx * fx + fz * fz - radius * radius
  if (a > 1e-8) {
    const disc = b * b - 4 * a * c
    if (disc >= 0) {
      const s = Math.sqrt(disc)
      const ts = [(-b - s) / (2 * a), (-b + s) / (2 * a)]
      for (const t of ts) {
        if (t > 0) {
          const y = oy + dy * t
          if (y >= y0 && y <= y1) consider(t)
        }
      }
    }
  }
  consider(raySphere(ox, oy, oz, dx, dy, dz, cx, y0, cz, radius))
  consider(raySphere(ox, oy, oz, dx, dy, dz, cx, y1, cz, radius))
  return best
}

export function losClear(x, y, z, px, py, pz, solids) {
  const dx = px - x
  const dy = py - y
  const dz = pz - z
  const dist = Math.hypot(dx, dy, dz)
  if (dist < 0.08) return true
  const hit = raycastWorld(x, y, z, dx / dist, dy / dist, dz / dist, dist - 0.15, solids)
  return !hit
}

export function applySpread(dx, dy, dz, amount, rng) {
  if (amount <= 0.000001) return norm(dx, dy, dz)
  const a = rng() * Math.PI * 2
  const m = Math.sqrt(rng()) * amount
  const up = Math.abs(dy) > 0.92 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 }
  let rx = dy * up.z - dz * up.y
  let ry = dz * up.x - dx * up.z
  let rz = dx * up.y - dy * up.x
  const rl = Math.hypot(rx, ry, rz) || 1
  rx /= rl; ry /= rl; rz /= rl
  const ux = ry * dz - rz * dy
  const uy = rz * dx - rx * dz
  const uz = rx * dy - ry * dx
  const ox = Math.cos(a) * m
  const oy = Math.sin(a) * m
  return norm(dx + rx * ox + ux * oy, dy + ry * ox + uy * oy, dz + rz * ox + uz * oy)
}

function norm(x, y, z) {
  const l = Math.hypot(x, y, z) || 1
  return { x: x / l, y: y / l, z: z / l }
}

export function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashSeed(a, b, c) {
  let n = (a | 0) * 374761393 + (b | 0) * 668265263 + (c | 0) * 1440662683
  n = (n ^ (n >>> 13)) >>> 0
  return n
}
