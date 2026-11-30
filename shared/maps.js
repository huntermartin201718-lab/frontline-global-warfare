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

function finish(b) {
  return {
    id: b.id,
    name: b.name,
    subtitle: b.subtitle,
    bounds: b.bounds,
    theme: b.theme,
    solids: b.solids,
    spawns: b.spawns,
    waypoints: b.waypoints,
    objectives: b.objectives,
    dressing: b.dressing,
  }
}

const BUILT = { harbor: harbor(), depot: depot() }

export const MAP_IDS = ['harbor', 'depot']

export function getMap(id) {
  return BUILT[id] || BUILT.harbor
}

export function cloneMap(id) {
  const m = getMap(id)
  return {
    ...m,
    bounds: { ...m.bounds },
    theme: { ...m.theme },
    solids: m.solids.map((s) => ({ ...s })),
    spawns: m.spawns.map((team) => team.map((s) => ({ ...s }))),
    waypoints: m.waypoints.map((w) => ({ ...w })),
    objectives: m.objectives.map((o) => ({ ...o, progress: 0, owner: null })),
    dressing: m.dressing.map((d) => ({ ...d })),
  }
}
