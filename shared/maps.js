import { HEIGHT, firstSolid } from './physics.js'

export const LARGE_SCALE = 7

const THEMES = {
  harbor: {
    fog: 0x9aabba,
    fogNear: 26,
    fogFar: 92,
    zenith: 0x243140,
    horizon: 0xc5d3df,
    sun: 0xffd2a8,
    sunPos: [28, 42, 12],
    sunIntensity: 3.1,
    hemiSky: 0xc5d4e2,
    hemiGround: 0x6a5a40,
    hemiIntensity: 1.05,
    ground: 'asphalt',
    groundColor: 0x3a3e42,
    exposure: 1.12,
  },
  depot: {
    fog: 0xe4c39a,
    fogNear: 22,
    fogFar: 88,
    zenith: 0x7eb0d8,
    horizon: 0xf0c48a,
    sun: 0xfff1d0,
    sunPos: [12, 58, 8],
    sunIntensity: 3.3,
    hemiSky: 0xf6e0b8,
    hemiGround: 0xa56b3c,
    hemiIntensity: 1.05,
    ground: 'sand',
    groundColor: 0xc4a36a,
    exposure: 1.18,
  },
  frost: {
    fog: 0xd7e6f0,
    fogNear: 18,
    fogFar: 76,
    zenith: 0x8eafc4,
    horizon: 0xf7fbfe,
    sun: 0xf4f7ff,
    sunPos: [-16, 40, -8],
    sunIntensity: 2.55,
    hemiSky: 0xd7e9f6,
    hemiGround: 0x8aa0ae,
    hemiIntensity: 1.12,
    ground: 'snow',
    groundColor: 0xe7eef3,
    exposure: 1.04,
  },
  highline: {
    fog: 0x8d7984,
    fogNear: 22,
    fogFar: 86,
    zenith: 0x241c34,
    horizon: 0xe8a08a,
    sun: 0xffc2a2,
    sunPos: [22, 28, -14],
    sunIntensity: 2.75,
    hemiSky: 0xf0b8a0,
    hemiGround: 0x3a3344,
    hemiIntensity: 0.95,
    ground: 'asphalt',
    groundColor: 0x3a3e42,
    exposure: 1.06,
  },
  pier: {
    fog: 0x87948e,
    fogNear: 16,
    fogFar: 78,
    zenith: 0x1e2c28,
    horizon: 0xc5d2cb,
    sun: 0xe6e2cc,
    sunPos: [6, 46, 18],
    sunIntensity: 2.45,
    hemiSky: 0xc5d0ca,
    hemiGround: 0x463f34,
    hemiIntensity: 1,
    ground: 'pier',
    groundColor: 0x455048,
    exposure: 1.02,
  },
  titan: {
    fog: 0x2a1420,
    fogNear: 24,
    fogFar: 96,
    zenith: 0x241018,
    horizon: 0x8a3a55,
    sun: 0xffd0c0,
    sunPos: [6, 48, -10],
    sunIntensity: 2.4,
    hemiSky: 0xffc2d0,
    hemiGround: 0x2a1820,
    hemiIntensity: 0.9,
    ground: 'deck',
    groundColor: 0x221c24,
    exposure: 1.22,
  },
}

function Builder(id, name, subtitle, bounds, theme) {
  this.id = id
  this.name = name
  this.subtitle = subtitle
  this.bounds = bounds
  this.theme = theme
  this.solids = []
  this.spawns = [[], []]
  this.waypoints = []
  this.objectives = []
  this.sites = []
  this.hardpoints = []
  this.dressing = []
  this.n = 1
}

Builder.prototype.box = function box(x0, y0, z0, x1, y1, z1, mat, extra) {
  const s = {
    minX: Math.min(x0, x1),
    minY: Math.min(y0, y1),
    minZ: Math.min(z0, z1),
    maxX: Math.max(x0, x1),
    maxY: Math.max(y0, y1),
    maxZ: Math.max(z0, z1),
    mat,
    id: `${this.id}${this.n++}`,
    ...(extra || {}),
  }
  if (s.maxX - s.minX < 0.04 || s.maxY - s.minY < 0.04 || s.maxZ - s.minZ < 0.04) return s
  this.solids.push(s)
  return s
}

Builder.prototype.wallX = function wallX(z, x0, x1, thick, h, mat, gap) {
  const z0 = z - thick / 2
  const z1 = z + thick / 2
  if (!gap) return this.box(x0, 0, z0, x1, h, z1, mat)
  const g0 = gap.x - gap.w / 2
  const g1 = gap.x + gap.w / 2
  if (g0 > x0 + 0.2) this.box(x0, 0, z0, g0, h, z1, mat)
  if (g1 < x1 - 0.2) this.box(g1, 0, z0, x1, h, z1, mat)
}

Builder.prototype.wallZ = function wallZ(x, z0, z1, thick, h, mat, gap) {
  const x0 = x - thick / 2
  const x1 = x + thick / 2
  if (!gap) return this.box(x0, 0, z0, x1, h, z1, mat)
  const g0 = gap.z - gap.w / 2
  const g1 = gap.z + gap.w / 2
  if (g0 > z0 + 0.2) this.box(x0, 0, z0, x1, h, g0, mat)
  if (g1 < z1 - 0.2) this.box(x0, 0, g1, x1, h, z1, mat)
}

Builder.prototype.stairs = function stairs(x, z, dir, steps, width = 3) {
  const stepH = 0.34
  const stepD = 0.5
  const ax = dir === '+x' ? 1 : dir === '-x' ? -1 : 0
  const az = dir === '+z' ? 1 : dir === '-z' ? -1 : 0
  for (let i = 0; i < steps; i++) {
    const h = stepH * (i + 1)
    const s0 = i * stepD
    const s1 = (i + 1) * stepD
    const x0 = ax === 0 ? x - width / 2 : x + Math.min(ax * s0, ax * s1)
    const x1 = ax === 0 ? x + width / 2 : x + Math.max(ax * s0, ax * s1)
    const z0 = az === 0 ? z - width / 2 : z + Math.min(az * s0, az * s1)
    const z1 = az === 0 ? z + width / 2 : z + Math.max(az * s0, az * s1)
    this.box(x0, 0, z0, x1, h, z1, 'concrete')
  }
}

Builder.prototype.crate = function crate(x, z, s = 0.82) {
  this.box(x - s / 2, 0, z - s / 2, x + s / 2, s, z + s / 2, 'crate', {
    destructible: true, hp: 48, kind: 'crate',
  })
}

Builder.prototype.barrel = function barrel(x, z) {
  this.box(x - 0.36, 0, z - 0.36, x + 0.36, 1.02, z + 0.36, 'barrel', {
    destructible: true, hp: 28, kind: 'barrel', explosive: true,
  })
}

Builder.prototype.barrier = function barrier(x, z, alongX, len = 2.3) {
  if (alongX) this.box(x - len / 2, 0, z - 0.28, x + len / 2, 0.92, z + 0.28, 'concrete')
  else this.box(x - 0.28, 0, z - len / 2, x + 0.28, 0.92, z + len / 2, 'concrete')
}

Builder.prototype.bags = function bags(x, z, alongX, len = 2.1) {
  if (alongX) this.box(x - len / 2, 0, z - 0.42, x + len / 2, 0.72, z + 0.42, 'sandbag')
  else this.box(x - 0.42, 0, z - len / 2, x + 0.42, 0.72, z + len / 2, 'sandbag')
}

Builder.prototype.point = function point(list, id, x, z, y = 0, r = 4) {
  list.push({ id, x, y, z, r })
}

function harbor() {
  const b = new Builder(
    'harbor',
    'Harbor District',
    'Dusk on a flooded commercial block. Alleys, a roof, and a killing street.',
    { minX: -30.4, maxX: 30.4, minZ: -36.3, maxZ: 36.3 },
    THEMES.harbor,
  )
  const H = 4.6
  b.box(-32, 0, -38, -30.5, H, 38, 'facade')
  b.box(30.5, 0, -38, 32, H, 38, 'facade')
  b.box(-30.5, 0, -38, 30.5, H, -36.5, 'facade')
  b.box(-30.5, 0, 36.5, 30.5, H, 38, 'facade')

  // Skyline beyond the play wall. Players are clamped inside.
  b.box(-46, 0, -20, -33, 11, 6, 'facade')
  b.box(-44, 0, 10, -33, 16, 28, 'facade')
  b.box(33, 0, -28, 46, 13, -8, 'facade')
  b.box(33, 0, 4, 44, 9, 30, 'facade')

  // West yard. Open roof, doors on the street and the south.
  const wh = 2.65
  b.wallX(-14, -26, -8, 0.45, wh, 'concrete')
  b.wallX(14, -26, -8, 0.45, wh, 'concrete', { x: -16, w: 2.4 })
  b.wallZ(-26, -14, 14, 0.45, wh, 'concrete')
  b.wallZ(-8, -14, 14, 0.45, wh, 'concrete', { z: 0, w: 2.5 })

  // East block with a walkable roof.
  const eh = 2.7
  b.wallX(-14, 8, 26, 0.45, eh, 'concrete')
  b.wallX(14, 8, 26, 0.45, eh, 'concrete', { x: 18, w: 2.4 })
  b.wallZ(26, -14, 14, 0.45, eh, 'concrete')
  b.wallZ(8, -14, 14, 0.45, eh, 'concrete', { z: 0, w: 2.5 })
  b.box(8.3, 2.5, -13.7, 25.7, 2.72, 13.7, 'concrete')
  b.stairs(17, -14 - 8 * 0.5, '+z', 8, 3.2)
  b.box(9, 2.72, -8, 13.5, 3.55, -7.2, 'concrete')
  b.box(20, 2.72, 2, 24.5, 3.55, 2.8, 'concrete')
  b.box(14, 2.72, 8, 18, 3.45, 11.5, 'concrete')

  // Street furniture.
  b.box(-2.3, 0, -6.4, 2.3, 2.45, -2.2, 'concrete')
  b.box(-7.4, 0, 5.6, -3.2, 2.15, 9.4, 'metal')
  b.box(3.3, 0, -16.2, 7.6, 2.15, -12.5, 'metal')
  b.box(-5.2, 0, 15.4, -1.1, 1.25, 19.2, 'metal')
  b.box(1.4, 0, 7.6, 5.6, 1.65, 14.2, 'metal')

  b.barrier(-14, -24, true)
  b.barrier(0, -26, true, 2.8)
  b.barrier(14, -24, true)
  b.barrier(-14, 24, true)
  b.barrier(0, 26, true, 2.8)
  b.barrier(14, 24, true)
  b.barrier(-4.2, 1.6, false, 2.4)
  b.barrier(5.2, -0.4, false, 2.2)
  b.bags(-22, -6, false, 2.4)
  b.bags(22, 6, false, 2.4)

  b.crate(-12, -19)
  b.crate(-11.1, -18.3, 0.7)
  b.crate(12, -19)
  b.crate(-12, 19)
  b.crate(11.5, 18.4)
  b.crate(12.4, 19.1, 0.66)
  b.crate(0.2, 3.4)
  b.crate(-1, 4.1, 0.7)
  b.crate(-17, 2, 0.74)
  b.crate(16.5, -2)
  b.barrel(3.2, 6.6)
  b.barrel(4.3, 6.2)
  b.barrel(6.2, -11.2)
  b.barrel(-28.2, 4)
  b.barrel(28.1, -6)

  const north = [[-16, -30], [-6, -31], [6, -30.5], [16, -29.5]]
  const south = [[-16, 30], [-6, 31], [6, 30.5], [16, 29.5]]
  for (const [x, z] of north) b.spawns[0].push({ x, z, yaw: Math.PI })
  for (const [x, z] of south) b.spawns[1].push({ x, z, yaw: 0 })

  b.objectives.push({ id: 'A', x: -16, z: 0 })
  b.objectives.push({ id: 'B', x: 0, z: 8.5 })
  b.objectives.push({ id: 'C', x: 16.5, z: 0 })

  const wps = [
    [-20, -30], [0, -30], [20, -30],
    [-28.2, -20], [-28.2, 0], [-28.2, 20],
    [28.2, -20], [28.2, 0], [28.2, 20],
    [-17, 0], [-17, 8], [17, 0], [17, -8],
    [0, -10], [0, 8.5], [0, 18],
    [-20, 30], [0, 30], [20, 30],
    [17, 2],
  ]
  for (const [x, z] of wps) b.waypoints.push({ x, z })

  b.dressing.push(
    { type: 'road', x: 0, z: 0, w: 14, d: 70 },
    { type: 'lamp', x: -6.5, z: -18 },
    { type: 'lamp', x: 6.5, z: -8 },
    { type: 'lamp', x: -6.5, z: 12 },
    { type: 'lamp', x: 6.5, z: 22 },
    { type: 'stripe', x: 0, z: 0, w: 0.18, d: 60 },
  )
  return finish(b)
}

function depot() {
  const b = new Builder(
    'depot',
    'Sunken Depot',
    'A walled fuel yard in hard sun. Barrels, a tower, four gates.',
    { minX: -35.2, maxX: 35.2, minZ: -35.2, maxZ: 35.2 },
    THEMES.depot,
  )
  const oh = 3.15
  b.wallX(-36, -36, 36, 1, oh, 'adobe', { x: 0, w: 7 })
  b.wallX(36, -36, 36, 1, oh, 'adobe', { x: 0, w: 7 })
  b.wallZ(-36, -36, 36, 1, oh, 'adobe', { z: 0, w: 7 })
  b.wallZ(36, -36, 36, 1, oh, 'adobe', { z: 0, w: 7 })

  b.box(-52, 0, -30, -38, 7, -8, 'adobe')
  b.box(38, 0, 6, 54, 9, 28, 'adobe')
  b.box(-20, 0, 40, 8, 6, 52, 'adobe')

  const ih = 2.35
  b.wallX(-16, -16, 16, 0.6, ih, 'adobe')
  b.wallX(16, -16, 16, 0.6, ih, 'adobe')
  b.wallZ(-16, -16, 16, 0.6, ih, 'adobe', { z: 0, w: 3.2 })
  b.wallZ(16, -16, 16, 0.6, ih, 'adobe', { z: 0, w: 3.2 })

  // Tower block in the northwest of the yard.
  b.box(-11, 0, -11, -7, 2.72, -7, 'adobe')
  b.stairs(-3, -9, '-x', 8, 3)
  b.box(-11, 2.72, -11, -7, 3.5, -10.45, 'adobe')
  b.box(-11, 2.72, -7.55, -7, 3.5, -7, 'adobe')
  b.box(-11, 2.72, -11, -10.45, 3.5, -7, 'adobe')

  b.bags(-8, -27, true, 3)
  b.bags(8, -27, true, 3)
  b.bags(0, -24.5, true, 2.4)
  b.bags(-8, 27, true, 3)
  b.bags(8, 27, true, 3)
  b.bags(0, 24.5, true, 2.4)
  b.barrier(-24, -8, false, 2.6)
  b.barrier(24, 8, false, 2.6)
  b.barrier(-24, 12, true, 2.4)
  b.barrier(24, -12, true, 2.4)

  b.crate(-4, -20)
  b.crate(4.2, -19.2, 0.7)
  b.crate(-4, 20)
  b.crate(3.6, 19.4)
  b.crate(-20, 0, 0.74)
  b.crate(20, 0.6)
  b.crate(0.8, 5.2)
  b.crate(-1, -4.6, 0.68)
  b.barrel(0, 1.2)
  b.barrel(1.3, 0.2)
  b.barrel(-1.1, 0.5)
  b.barrel(2.1, 1.5)
  b.barrel(-22, -18)
  b.barrel(22, 18)
  b.barrel(10, -8)

  const north = [[-12, -29], [-4, -30], [5, -29.5], [14, -28.5]]
  const south = [[-12, 29], [-4, 30], [5, 29.5], [14, 28.5]]
  for (const [x, z] of north) b.spawns[0].push({ x, z, yaw: Math.PI })
  for (const [x, z] of south) b.spawns[1].push({ x, z, yaw: 0 })

  b.objectives.push({ id: 'A', x: 0, z: -21.2 })
  b.objectives.push({ id: 'B', x: 2.5, z: 6 })
  b.objectives.push({ id: 'C', x: 0, z: 21.2 })

  const wps = [
    [-18, -29], [0, -29], [18, -29],
    [-30, -18], [-30, 0], [-30, 18],
    [30, -18], [30, 0], [30, 18],
    [-18, 29], [0, 29], [18, 29],
    [0, -8], [6, 0], [-4, 6], [0, 10],
    [-24, -24], [24, -24], [-24, 24], [24, 24],
  ]
  for (const [x, z] of wps) b.waypoints.push({ x, z })

  b.dressing.push(
    { type: 'palm', x: -26, z: -26, s: 1.1 },
    { type: 'palm', x: 27, z: -22, s: 0.9 },
    { type: 'palm', x: -28, z: 22, s: 1 },
    { type: 'palm', x: 26, z: 26, s: 1.15 },
    { type: 'palm', x: 14, z: -30, s: 0.8 },
    { type: 'rock', x: -20, z: 8, s: 1.3 },
    { type: 'rock', x: 18, z: -14, s: 1 },
    { type: 'rock', x: 8, z: 16, s: 0.8 },
    { type: 'awning', x: -2, z: -16, w: 4, d: 3 },
  )
  return finish(b)
}

function frost() {
  const b = new Builder(
    'frost',
    'Frostline Outpost',
    'A snow camp under a flat white sky. Two sites, a shack, and open berms.',
    { minX: -32, maxX: 32, minZ: -34, maxZ: 34 },
    THEMES.frost,
  )
  const oh = 2.8
  b.wallX(-32, -30, 30, 0.8, oh, 'ice', { x: 0, w: 5 })
  b.wallX(32, -30, 30, 0.8, oh, 'ice', { x: 0, w: 5 })
  b.wallZ(-30, -32, 32, 0.8, oh, 'ice')
  b.wallZ(30, -32, 32, 0.8, oh, 'ice')

  const sh = 2.15
  b.wallX(-6, -7, 7, 0.4, sh, 'concrete')
  b.wallX(6, -7, 7, 0.4, sh, 'concrete', { x: 0, w: 2.2 })
  b.wallZ(-7, -6, 6, 0.4, sh, 'concrete', { z: 0, w: 2.2 })
  b.wallZ(7, -6, 6, 0.4, sh, 'concrete')

  b.bags(-20, -18, true, 3.2)
  b.bags(20, -18, true, 3.2)
  b.bags(-20, 18, true, 3.2)
  b.bags(20, 18, true, 3.2)
  b.barrier(-14, -8, false, 2.4)
  b.barrier(14, 8, false, 2.4)
  b.barrier(0, -16, true, 2.6)
  b.barrier(0, 16, true, 2.6)
  b.box(-4, 0, -22, 4, 1.15, -19.2, 'concrete')

  b.crate(-16, -12)
  b.crate(-15.1, -11.2, 0.7)
  b.crate(16, 12)
  b.crate(15.2, 12.8, 0.68)
  b.crate(-2, 10)
  b.crate(2.2, -10, 0.72)
  b.barrel(-26, 8)
  b.barrel(-25, 9)
  b.barrel(26, -8)
  b.barrel(25.1, -7)
  b.barrel(0, 22)
  b.barrel(1.2, -22)

  const north = [[-16, -26], [-6, -27], [6, -26.5], [16, -26]]
  const south = [[-16, 26], [-6, 27], [6, 26.5], [16, 26]]
  for (const [x, z] of north) b.spawns[0].push({ x, z, yaw: Math.PI })
  for (const [x, z] of south) b.spawns[1].push({ x, z, yaw: 0 })

  b.objectives.push({ id: 'A', x: -18, z: 0 })
  b.objectives.push({ id: 'B', x: 0, z: 12 })
  b.objectives.push({ id: 'C', x: 18, z: 0 })
  b.point(b.sites, 'A', -18, -10, 0, 3.4)
  b.point(b.sites, 'B', 18, 10, 0, 3.4)
  b.point(b.hardpoints, 'H1', 0, -18, 0, 5.2)
  b.point(b.hardpoints, 'H2', -18, 0, 0, 5.2)
  b.point(b.hardpoints, 'H3', 0, 18, 0, 5.2)
  b.point(b.hardpoints, 'H4', 18, 4, 0, 5)

  const wps = [
    [-20, -26], [0, -26], [20, -26],
    [-24, -12], [-24, 0], [-24, 12],
    [24, -12], [24, 0], [24, 12],
    [-18, -10], [-18, 0], [18, 10], [18, 0],
    [0, -18], [0, 12], [0, 18],
    [-16, 26], [0, 26], [16, 26],
  ]
  for (const [x, z] of wps) b.waypoints.push({ x, z })

  b.dressing.push(
    { type: 'pine', x: -26, z: -28, s: 1.1 },
    { type: 'pine', x: 26, z: -24, s: 0.9 },
    { type: 'pine', x: -27, z: 24, s: 1.05 },
    { type: 'pine', x: 25, z: 28, s: 0.85 },
    { type: 'pine', x: 8, z: -30, s: 0.7 },
    { type: 'drift', x: -10, z: 20, s: 1.3 },
    { type: 'drift', x: 12, z: -14, s: 1 },
    { type: 'drift', x: -6, z: -20, s: 0.8 },
  )
  return finish(b)
}

function highline() {
  const b = new Builder(
    'highline',
    'Highline',
    'A dusk street with two walkable roofs and a killing lane between them.',
    { minX: -32, maxX: 32, minZ: -36, maxZ: 36 },
    THEMES.highline,
  )
  b.box(-22, 0, -14, -9, 2.9, 14, 'facade')
  b.box(9, 0, -14, 22, 2.9, 14, 'facade')
  b.box(-30, 0, -30, -24, 6.5, -16, 'facade')
  b.box(24, 0, 16, 31, 8, 32, 'facade')
  b.stairs(-4.5, -2, '-x', 9, 3.2)
  b.stairs(4.5, 6, '+x', 9, 3.2)

  b.box(-2.2, 0, -6, 2.2, 1.35, -2.2, 'metal')
  b.barrier(0, 8, true, 3)
  b.barrier(-6, 20, false, 2.2)
  b.barrier(6, -20, false, 2.2)
  b.bags(-4, -24, true, 2.6)
  b.bags(4, 24, true, 2.6)

  b.crate(-6, -16)
  b.crate(6.2, 16, 0.7)
  b.crate(0.4, 2)
  b.crate(-1, 3, 0.66)
  b.crate(-5, 4, 0.7)
  b.crate(5, -4, 0.72)
  b.barrel(3, -8)
  b.barrel(4.1, -7.2)
  b.barrel(-3.2, 12)
  b.barrel(8, -24)

  const north = [[-14, -28], [-4, -30], [5, -29], [14, -28]]
  const south = [[-14, 28], [-4, 30], [5, 29], [14, 28]]
  for (const [x, z] of north) b.spawns[0].push({ x, z, yaw: Math.PI })
  for (const [x, z] of south) b.spawns[1].push({ x, z, yaw: 0 })

  b.objectives.push({ id: 'A', x: 0, z: -12 })
  b.objectives.push({ id: 'B', x: -15, y: 2.9, z: -2 })
  b.objectives.push({ id: 'C', x: 15, y: 2.9, z: 6 })
  b.point(b.sites, 'A', 0, 14, 0, 3.4)
  b.point(b.sites, 'B', 15, 6, 2.9, 3.3)
  b.point(b.hardpoints, 'H1', 0, 0, 0, 5)
  b.point(b.hardpoints, 'H2', -15, -2, 2.9, 4.6)
  b.point(b.hardpoints, 'H3', 15, 6, 2.9, 4.6)
  b.point(b.hardpoints, 'H4', 0, -20, 0, 5)

  const roof = 2.9
  const wps = [
    [-16, -28], [0, -28], [16, -28],
    [0, -20], [0, -12], [0, 0], [0, 14], [0, 22],
    [-4, -2], [-12, -2, roof], [-15, 0, roof], [-15, 8, roof],
    [4, 6], [12, 6, roof], [15, 4, roof], [15, -6, roof],
    [-14, 28], [0, 28], [14, 28],
    [-26, 0], [26, 0],
  ]
  for (const row of wps) b.waypoints.push({ x: row[0], z: row[1], y: row[2] || 0 })

  b.dressing.push(
    { type: 'road', x: 0, z: 0, w: 12, d: 68 },
    { type: 'stripe', x: 0, z: 0, w: 0.16, d: 58 },
    { type: 'lamp', x: -6, z: -18 },
    { type: 'lamp', x: 6, z: -6 },
    { type: 'lamp', x: -6, z: 10 },
    { type: 'lamp', x: 6, z: 22 },
    { type: 'awning', x: -15, z: 6, w: 3.2, d: 2.2 },
  )
  return finish(b)
}

function pier() {
  const b = new Builder(
    'pier',
    'Blackwater Port',
    'Container lanes and a warehouse on a working dock.',
    { minX: -34, maxX: 34, minZ: -36, maxZ: 36 },
    THEMES.pier,
  )
  const wh = 3.1
  b.wallX(-20, -28, -6, 0.5, wh, 'concrete', { x: -16, w: 3 })
  b.wallX(-6, -28, -6, 0.5, wh, 'concrete')
  b.wallZ(-28, -20, -6, 0.5, wh, 'concrete')
  b.wallZ(-6, -20, -6, 0.5, wh, 'concrete', { z: -13, w: 2.6 })
  b.box(-27.6, 2.7, -19.6, -6.4, 2.95, -6.4, 'concrete')

  b.box(-4, 0, -8, 2, 2.45, 4, 'container')
  b.box(4, 0, -2, 10, 2.45, 6, 'container')
  b.box(12, 0, -16, 20, 2.45, -8, 'rust')
  b.box(14, 0, 8, 22, 2.45, 16, 'container')
  b.box(-16, 0, 8, -8, 2.45, 18, 'rust')
  b.box(-22, 0, 6, -16,2, 2.45, 14, 'container')
  b.box(6, 2.45, -1, 10, 4.7, 5, 'container')

  b.barrier(-10, -28, true, 3)
  b.barrier(8, -28, true, 3)
  b.barrier(-10, 28, true, 3)
  b.barrier(10, 28, true, 3)
  b.bags(0, 20, false, 2.4)
  b.bags(-24, 0, false, 2.6)

  b.crate(-12, -2)
  b.crate(0.5, 10)
  b.crate(8, 20, 0.7)
  b.crate(-20, 20)
  b.crate(26, -4, 0.74)
  b.barrel(2, -14)
  b.barrel(3.2, -13.2)
  b.barrel(-2, 2)
  b.barrel(24, 22)
  b.barrel(-26, 22)

  const north = [[-18, -30], [-8, -31], [6, -30], [18, -29]]
  const south = [[-18, 30], [-8, 31], [8, 30], [20, 29]]
  for (const [x, z] of north) b.spawns[0].push({ x, z, yaw: Math.PI })
  for (const [x, z] of south) b.spawns[1].push({ x, z, yaw: 0 })

  b.objectives.push({ id: 'A', x: -16, z: -13 })
  b.objectives.push({ id: 'B', x: 0, z: -16 })
  b.objectives.push({ id: 'C', x: 6, z: 22 })
  b.point(b.sites, 'A', -16, -13, 0, 3.3)
  b.point(b.sites, 'B', 26, 4, 0, 3.4)
  b.point(b.hardpoints, 'H1', 0, -16,5, 0, 5)
  b.point(b.hardpoints, 'H2', -24, 22, 0, 5)
  b.point(b.hardpoints, 'H3', 8, 22, 0, 5)
  b.point(b.hardpoints, 'H4', 28, -20, 0, 4.8)

  const wps = [
    [-18, -30], [0, -30], [16, -30],
    [-30, -16], [-30, 4], [-30, 22],
    [30, -20], [30, 0], [30, 20],
    [-16, -13], [0, -16], [26, 4],
    [-24, 22], [8, 22], [0, 8],
    [-12, 30], [10, 30],
    [-16, 2], [18, -4],
  ]
  for (const [x, z] of wps) b.waypoints.push({ x, z })

  b.dressing.push(
    { type: 'water', x: 0, z: 40, w: 80, d: 16 },
    { type: 'lamp', x: -12, z: -24 },
    { type: 'lamp', x: 12, z: 24 },
    { type: 'lamp', x: 28, z: -8 },
    { type: 'crane', x: -2, z: 0 },
  )
  return finish(b)
}

function finish(b) {
  const objectives = b.objectives.map((o) => ({ y: 0, r: 4.2, ...o }))
  const sites = b.sites.length
    ? b.sites
    : objectives.filter((o) => o.id === 'A' || o.id === 'B').map((o) => ({ id: o.id, x: o.x, y: o.y || 0, z: o.z, r: 3.4 }))
  const hardpoints = b.hardpoints.length
    ? b.hardpoints
    : objectives.map((o) => ({ id: o.id, x: o.x, y: o.y || 0, z: o.z, r: 5.2 }))
  return {
    id: b.id,
    name: b.name,
    subtitle: b.subtitle,
    bounds: b.bounds,
    theme: b.theme,
    solids: b.solids,
    spawns: b.spawns,
    waypoints: b.waypoints,
    objectives,
    sites,
    hardpoints,
    dressing: b.dressing,
  }
}

function titan() {
  const b = new Builder(
    'titan',
    'Titan Clash Arena',
    'A night mega-stadium. The ring is the hill. Tunnels and a catwalk flank it.',
    { minX: -40.4, maxX: 40.4, minZ: -44.4, maxZ: 48.4 },
    THEMES.titan,
  )
  const deck = 1.02
  const ropeH = [1.42, 1.82, 2.22]
  const rail = (x0, z0, x1, z1) => {
    for (const h of ropeH) b.box(x0, h, z0, x1, h + 0.14, z1, 'rope')
  }

  // Raised ring, runway, and entrance stage. One connected deck.
  b.box(-8, 0, -8, 8, deck, 9.2, 'canvas')
  b.box(-2.5, 0, 8.6, 2.5, deck, 23, 'canvas')
  b.box(-13, 0, 22.2, 13, deck, 38, 'deck')
  b.box(-11.2, deck, 36.2, 11.2, 6.4, 37.1, 'screen')

  rail(-7.4, -8.25, 7.4, -7.95)
  rail(7.75, -7.4, 8.1, 8.4)
  rail(-8.1, -7.4, -7.75, 8.4)
  rail(-7.4, 8.55, -2.7, 8.9)
  rail(2.7, 8.55, 7.4, 8.9)
  b.box(-8.35, deck, -8.35, -7.55, 2.9, -7.55, 'metal')
  b.box(7.55, deck, -8.35, 8.35, 2.9, -7.55, 'metal')
  b.box(-8.35, deck, 7.7, -7.55, 2.9, 8.5, 'metal')
  b.box(7.55, deck, 7.7, 8.35, 2.9, 8.5, 'metal')

  // Off the deck onto the floor, and up to the west catwalk.
  b.stairs(10.2, 0, '-x', 3, 3.2)
  b.stairs(-10.2, -2, '+x', 3, 3.2)
  b.stairs(0, 40.2, '-z', 3, 5)
  b.stairs(-18.4, 20.2, '-z', 8, 2.8)
  b.box(-20.2, 2.55, -10, -16.6, 2.78, 18.5, 'metal')

  // North bowl and side stands. A concourse runs behind each inner wall.
  b.box(-28, 0, -43.5, 28, 1.35, -35.2, 'seat')
  b.box(-32, 1.35, -46, 32, 3.1, -39.4, 'seat')
  b.box(-39.2, 0, -30, -33.2, 3.4, 34, 'seat')
  b.box(33.2, 0, -30, 39.2, 3.4, 34, 'seat')
  const concourse = (x) => {
    const t = 0.28
    b.box(x - t, 0, -28, x + t, 3.3, -7.6, 'concrete')
    b.box(x - t, 0, -4.4, x + t, 3.3, 12.4, 'concrete')
    b.box(x - t, 0, 15.6, x + t, 3.3, 30, 'concrete')
  }
  concourse(-26.2)
  concourse(26.2)

  // Commentary desk, floor barricades, and the pyro cans.
  b.box(-18.5, 0, 2.2, -12.4, 1.05, 7.4, 'wood')
  b.box(-18.2, 1.05, 3.2, -17.2, 1.7, 4.2, 'wood')
  b.barrier(14, -6, false, 2.4)
  b.barrier(-14, -14, true, 2.6)
  b.barrier(16, 14, true, 2.4)
  b.bags(0, -16, true, 2.8)
  b.box(-11.2, 0, 19.2, -9.4, 0.7, 21.2, 'metal')
  b.box(9.4, 0, 19.2, 11.2, 0.7, 21.2, 'metal')

  b.crate(-20, -18)
  b.crate(18, -16, 0.7)
  b.crate(-22, 18)
  b.crate(20, 22, 0.72)
  b.crate(0, 44, 0.7)
  b.barrel(-30, -8)
  b.barrel(-29, 16)
  b.barrel(30, -10)
  b.barrel(29, 18)
  b.barrel(14, 42)

  const north = [[-16, -30], [-6, -31], [6, -30.5], [16, -29.5]]
  const south = [[-18, 43], [-8, 44], [10, 43.5], [20, 42.5]]
  for (const [x, z] of north) b.spawns[0].push({ x, z, yaw: Math.PI })
  for (const [x, z] of south) b.spawns[1].push({ x, z, yaw: 0 })

  b.objectives.push({ id: 'A', x: 0, y: deck, z: 0 })
  b.objectives.push({ id: 'B', x: 0, y: deck, z: 29 })
  b.objectives.push({ id: 'C', x: 20, y: 0, z: -6 })
  b.point(b.sites, 'A', 0, 0, deck, 3.3)
  b.point(b.sites, 'B', 0, 29, deck, 3.4)
  b.point(b.hardpoints, 'H1', 0, 0, deck, 5.2)
  b.point(b.hardpoints, 'H2', 0, 29, deck, 5)
  b.point(b.hardpoints, 'H3', -18, -8, 0, 5)
  b.point(b.hardpoints, 'H4', -30, 8, 0, 4.8)

  const wps = [
    [-16, -30], [0, -30], [16, -30],
    [0, -12, deck], [0, 0, deck], [0, 12, deck], [0, 20, deck], [0, 29, deck],
    [-30, -16], [-30, 0], [-30, 16],
    [30, -16], [30, 0], [30, 16],
    [-18, 4, 2.78], [-18, -6, 2.78],
    [-18, -20], [18, -20], [-20, 24], [20, 24],
    [-12, 43], [0, 43], [14, 43],
  ]
  for (const row of wps) b.waypoints.push({ x: row[0], z: row[1], y: row[2] || 0 })

  b.dressing.push(
    { type: 'mat', x: 0, z: 0.4, y: deck + 0.02, w: 12.5, d: 12.5 },
    { type: 'screen', x: -5.2, z: 36.05, y: 4.1, w: 8.2, h: 3.6 },
    { type: 'screen', x: 5.2, z: 36.05, y: 4.1, w: 8.2, h: 3.6 },
    { type: 'truss', x: 0, z: -1, y: 7.2, w: 20 },
    { type: 'pyro', x: -10.2, z: 20.2 },
    { type: 'pyro', x: 10.2, z: 20.2 },
    { type: 'pyro', x: -6, z: 37.4 },
    { type: 'pyro', x: 6, z: 37.4 },
    { type: 'confetti', x: 0, z: 2, y: 6.2, n: 36 },
    { type: 'crowd', x: -22, z: -39.2, cols: 16, rows: 2, sx: 2.5, sz: 1.5, y: 1.45 },
    { type: 'crowd', x: -36.2, z: -18, cols: 2, rows: 14, sx: 1.4, sz: 2.3, y: 0.2 },
    { type: 'crowd', x: 34.6, z: -18, cols: 2, rows: 14, sx: 1.4, sz: 2.3, y: 0.2 },
  )
  return finish(b)
}

const BUILT = {
  harbor: harbor(),
  depot: depot(),
  frost: frost(),
  highline: highline(),
  pier: pier(),
  titan: titan(),
}

export const MAP_IDS = ['harbor', 'depot', 'frost', 'highline', 'pier', 'titan']

export function getMap(id) {
  return BUILT[id] || BUILT.harbor
}

function copyMap(m) {
  return {
    ...m,
    large: false,
    bounds: { ...m.bounds },
    theme: { ...m.theme },
    solids: m.solids.map((s) => ({ ...s })),
    spawns: m.spawns.map((team) => team.map((s) => ({ ...s }))),
    waypoints: m.waypoints.map((w) => ({ ...w })),
    objectives: m.objectives.map((o) => ({ ...o, progress: 0, owner: null })),
    sites: (m.sites || []).map((s) => ({ ...s })),
    hardpoints: (m.hardpoints || []).map((s) => ({ ...s })),
    dressing: m.dressing.map((d) => ({ ...d })),
  }
}

function scaleXZ(map, scale) {
  const s = (v) => v * scale
  map.bounds = {
    minX: s(map.bounds.minX),
    maxX: s(map.bounds.maxX),
    minZ: s(map.bounds.minZ),
    maxZ: s(map.bounds.maxZ),
  }
  for (const solid of map.solids) {
    solid.minX = s(solid.minX)
    solid.maxX = s(solid.maxX)
    solid.minZ = s(solid.minZ)
    solid.maxZ = s(solid.maxZ)
  }
  for (const team of map.spawns) {
    for (const spot of team) {
      spot.x = s(spot.x)
      spot.z = s(spot.z)
    }
  }
  for (const w of map.waypoints) {
    w.x = s(w.x)
    w.z = s(w.z)
  }
  for (const list of [map.objectives, map.sites, map.hardpoints]) {
    for (const point of list) {
      point.x = s(point.x)
      point.z = s(point.z)
      if (point.r) point.r = Math.max(point.r, point.r * 1.4)
    }
  }
  for (const d of map.dressing) {
    if (typeof d.x === 'number') d.x = s(d.x)
    if (typeof d.z === 'number') d.z = s(d.z)
    if (typeof d.w === 'number') d.w = s(d.w)
    if (typeof d.d === 'number') d.d = s(d.d)
  }
}

function spreadSpawns(map) {
  const b = map.bounds
  const step = 18
  const north = []
  const south = []
  const mid = (b.minZ + b.maxZ) / 2
  for (let x = b.minX + 10; x <= b.maxX - 10; x += step) {
    for (let z = b.minZ + 10; z <= b.maxZ - 10; z += step) {
      if (firstSolid(x, 0.05, z, HEIGHT, map.solids)) continue
      const spot = { x, z, yaw: z < mid ? Math.PI : 0 }
      if (z < mid - 12) north.push(spot)
      else if (z > mid + 12) south.push(spot)
    }
  }
  if (north.length >= 16) map.spawns[0] = north
  if (south.length >= 16) map.spawns[1] = south
  const marks = []
  const all = map.spawns.flat()
  for (let i = 0; i < all.length; i += 2) marks.push({ x: all[i].x, z: all[i].z, y: 0 })
  if (marks.length >= 12) map.waypoints = marks
}

export function cloneMap(id, opts) {
  const large = !!(opts && opts.large)
  const map = copyMap(getMap(id))
  if (!large) return map
  map.large = true
  scaleXZ(map, LARGE_SCALE)
  spreadSpawns(map)
  return map
}
