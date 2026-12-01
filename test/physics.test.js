import { cloneMap, MAP_IDS } from '../shared/maps.js'
import {
  HEIGHT, RADIUS, firstSolid, lookVector, rayCapsule, raycastWorld, stepBody,
} from '../shared/physics.js'

let failed = 0
const assert = (cond, msg) => {
  if (!cond) { failed++; console.error('FAIL', msg) }
  else console.log('ok', msg)
}

function body(x, z, y = 0) {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
    crouch: false, grounded: true, coyote: 0,
  }
}

const wall = [{ minX: 2, minY: 0, minZ: -2, maxX: 3, maxY: 3, maxZ: 2, alive: true }]
const mover = body(0, 0)
for (let i = 0; i < 90; i++) {
  stepBody(mover, { f: 1, yaw: -Math.PI / 2, pitch: 0, moveYaw: -Math.PI / 2 }, wall, null, 1 / 30)
}
assert(mover.x < 2 - RADIUS + 0.08, `wall stops player, x=${mover.x.toFixed(2)}`)
assert(mover.x > 1.2, `player reaches the wall, x=${mover.x.toFixed(2)}`)

const crate = [{ minX: -0.4, minY: 0, minZ: 1, maxX: 0.4, maxY: 0.4, maxZ: 1.8 }]
const stepper = body(0, 0)
let maxStep = 0
for (let i = 0; i < 50; i++) {
  stepBody(stepper, { f: 1, yaw: Math.PI, pitch: 0, moveYaw: Math.PI }, crate, null, 1 / 30)
  maxStep = Math.max(maxStep, stepper.y)
}
assert(maxStep > 0.35, `steps onto crate, maxY=${maxStep.toFixed(2)}`)

const slab = [{ minX: -2, minY: 1, minZ: -2, maxX: 2, maxY: 1.2, maxZ: 2 }]
const jumper = body(0, 0, 3)
jumper.grounded = false
jumper.vy = -8
for (let i = 0; i < 40; i++) stepBody(jumper, { yaw: 0, pitch: 0 }, slab, null, 1 / 30)
assert(Math.abs(jumper.y - 1.2) < 0.05, `lands on slab, y=${jumper.y.toFixed(2)}`)

const t = rayCapsule(0, 1, -5, 0, 0, 1, 0, 0, 0, HEIGHT, RADIUS)
assert(t !== null && t > 4 && t < 5, `ray hits capsule t=${t}`)
const head = rayCapsule(0, 1.62, -5, 0, 0, 1, 0, 0, 0, HEIGHT, RADIUS)
const headY = 1.62
assert(head !== null && headY > HEIGHT * 0.72, 'head-height ray connects')

const blocked = raycastWorld(-4, 1, 0, 1, 0, 0, 20, wall)
assert(blocked && blocked.t > 0, 'ray hits wall')
const look = lookVector(0, 0)
assert(Math.abs(look.z + 1) < 1e-6 && Math.abs(look.x) < 1e-6, 'yaw 0 looks down -Z')

function feet(point) {
  return (point.y || 0) + 0.05
}

for (const id of MAP_IDS) {
  const map = cloneMap(id)
  for (const team of map.spawns) {
    assert(team.length >= 4, `${id} has spawns`)
    for (const s of team) {
      const hit = firstSolid(s.x, feet(s), s.z, HEIGHT, map.solids)
      assert(!hit, `${id} spawn ${s.x},${s.z} blocked by ${hit && hit.id}`)
    }
  }
  for (const w of map.waypoints) {
    const hit = firstSolid(w.x, feet(w), w.z, HEIGHT, map.solids)
    assert(!hit, `${id} waypoint ${w.x},${w.z} y=${w.y || 0} blocked by ${hit && hit.id}`)
  }
  for (const o of map.objectives) {
    const hit = firstSolid(o.x, feet(o), o.z, HEIGHT, map.solids)
    assert(!hit, `${id} objective ${o.id} blocked by ${hit && hit.id}`)
  }
  assert(map.sites.length >= 2, `${id} has bomb sites`)
  assert(map.hardpoints.length >= 3, `${id} has hardpoints`)
  for (const o of [...map.sites, ...map.hardpoints]) {
    const hit = firstSolid(o.x, feet(o), o.z, HEIGHT, map.solids)
    assert(!hit, `${id} ${o.id} blocked by ${hit && hit.id}`)
  }
  assert(map.solids.some((s) => s.kind === 'crate'), `${id} has crates`)
  assert(map.solids.some((s) => s.explosive), `${id} has barrels`)
}

const slider = body(0, 0)
slider.vx = 7
slider.vz = 0
stepBody(slider, { slide: 1, yaw: -Math.PI / 2, pitch: 0, moveYaw: -Math.PI / 2, sprint: 1 }, [], null, 1 / 30)
assert(slider.crouch && slider.slide > 0, `slide starts, slide=${slider.slide}`)
const before = slider.x
stepBody(slider, { yaw: -Math.PI / 2, pitch: 0, moveYaw: -Math.PI / 2 }, [], null, 1 / 30)
assert(slider.x - before > 0.2, `slide carries speed, dx=${(slider.x - before).toFixed(2)}`)

const big = cloneMap('depot', { large: true })
assert(big.large && big.bounds.maxX - big.bounds.minX > 300, `ground war map is wide, span=${(big.bounds.maxX - big.bounds.minX).toFixed(0)}`)
assert(big.spawns[0].length >= 40 && big.spawns[1].length >= 40, `ground war has spread spawns ${big.spawns[0].length}/${big.spawns[1].length}`)
for (const team of big.spawns) {
  for (const s of team) {
    const hit = firstSolid(s.x, 0.05, s.z, HEIGHT, big.solids)
    assert(!hit, `large depot spawn ${s.x.toFixed(0)},${s.z.toFixed(0)} blocked`)
  }
}

if (failed) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log('physics tests passed')
