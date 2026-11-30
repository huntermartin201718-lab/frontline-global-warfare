import { updateMatch, createMatch, makeFighter, addHuman, beginMatch, debugTeleport } from '../server/match.js'

process.env.FRONTLINE_TEST = '1'

let failed = 0
const assert = (cond, msg) => {
  if (!cond) { failed++; console.error('FAIL', msg) }
  else console.log('ok', msg)
}

function fighter(name, primary = 'mk4') {
  return makeFighter({ name, primary, operator: 'ranger', profileKey: name.toLowerCase() })
}

function aimInput(yaw, pitch, extra = {}) {
  return {
    seq: 1, f: 0, b: 0, l: 0, r: 0, jump: 0, sprint: 0, crouch: 0, ads: 1,
    yaw, pitch, moveYaw: yaw, fire: 1, fireDown: 1, reload: 0, grenade: 0, slot: 0,
    ox: 0, oy: 1.6, oz: 0, ...extra,
  }
}

const match = createMatch({ mode: 'ffa', mapId: 'depot', fillBots: false })
const a = fighter('Alpha')
const b = fighter('Bravo', 'sidearm')
addHuman(match, a)
addHuman(match, b)
beginMatch(match)
debugTeleport(match, a, 8, 0, 2)
debugTeleport(match, b, 8, 0, 9)
a.alive = true
b.alive = true
a.spawnLock = 0
b.spawnLock = 0
a.hp = 100
b.hp = 100
a.queue.push(aimInput(Math.PI, 0))
updateMatch(match, 1 / 30)
assert(b.hp < 100, `hitscan damages target hp=${b.hp}`)
assert(match.events.some((e) => e.type === 'shot' && e.id === a.id), 'shot event')

let guard = 0
while (b.alive && guard++ < 40) {
  a.queue.push(aimInput(Math.PI, 0))
  updateMatch(match, 1 / 30)
}
assert(!b.alive && a.kills >= 1, `rifle kills, kills=${a.kills} hp=${b.hp}`)

const sniper = createMatch({ mode: 'ffa', mapId: 'depot', fillBots: false })
const s = fighter('Scope', 'longshot')
const mark = fighter('Mark')
addHuman(sniper, s)
addHuman(sniper, mark)
beginMatch(sniper)
debugTeleport(sniper, s, 8, 0, 2)
debugTeleport(sniper, mark, 8, 0, 14)
s.spawnLock = 0
mark.spawnLock = 0
s.queue.push(aimInput(Math.PI, 0, { ads: 1, oy: 1.6 }))
updateMatch(sniper, 1 / 30)
assert(mark.hp < 40, `ads sniper hits hard hp=${mark.hp}`)

const boom = createMatch({ mode: 'ffa', mapId: 'depot', fillBots: false })
const g = fighter('Grenadier')
const v = fighter('Victim')
addHuman(boom, g)
addHuman(boom, v)
beginMatch(boom)
debugTeleport(boom, g, 0, 0, 10)
debugTeleport(boom, v, 2, 0, 10)
g.spawnLock = 0
v.spawnLock = 0
g.yaw = Math.PI / 2
g.queue.push(aimInput(0, 0, { fire: 0, fireDown: 0, grenade: 1 }))
for (let i = 0; i < 90; i++) updateMatch(boom, 1 / 30)
assert(boom.events.some((e) => e.type === 'explode') || v.hp < 100 || !v.alive, 'grenade resolves')

const dom = createMatch({ mode: 'dom', mapId: 'depot', fillBots: false })
const cap = fighter('Cap')
addHuman(dom, cap)
beginMatch(dom)
const obj = dom.objectives.find((o) => o.id === 'C')
debugTeleport(dom, cap, obj.x, 0, obj.z)
cap.spawnLock = 0
cap.team = 0
const before = dom.scores[0]
for (let i = 0; i < 30 * 8; i++) updateMatch(dom, 1 / 30)
assert(dom.scores[0] > before, `domination scores, score=${dom.scores[0].toFixed(1)} progress=${obj.progress.toFixed(2)}`)

const barrels = boom.map.solids.filter((s) => s.explosive)
assert(barrels.length > 0, 'depot barrels exist')

if (failed) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log('match tests passed')
