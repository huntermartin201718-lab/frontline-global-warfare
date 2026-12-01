import { updateMatch, createMatch, makeFighter, addHuman, beginMatch, debugTeleport, snapshot } from '../server/match.js'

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

const snd = createMatch({ mode: 'snd', mapId: 'depot', fillBots: false })
const atk = fighter('Attacker')
const def = fighter('Defender')
addHuman(snd, atk)
addHuman(snd, def)
beginMatch(snd)
assert(snd.bomb && snd.bomb.carrier === atk.id, 'attackers spawn with the bomb')
const siteA = snd.map.sites[0]
debugTeleport(snd, atk, siteA.x, siteA.y || 0, siteA.z)
debugTeleport(snd, def, siteA.x + 14, 0, siteA.z)
atk.spawnLock = 0
def.spawnLock = 0
for (let i = 0; i < 20; i++) {
  atk.queue.push(aimInput(0, 0, { fire: 0, fireDown: 0, use: 1, ads: 0 }))
  updateMatch(snd, 1 / 30)
}
assert(snd.bomb.state === 'planted', `bomb plants, state=${snd.bomb.state} plant=${snd.bomb.plant}`)
for (let i = 0; i < 30; i++) updateMatch(snd, 1 / 30)
assert(snd.scores[0] >= 1, `explosion wins the round, score=${snd.scores[0]} state=${snd.bomb.state}`)

const hold = createMatch({ mode: 'snd', mapId: 'frost', fillBots: false })
const planter = fighter('Planter')
const saver = fighter('Saver')
addHuman(hold, planter)
addHuman(hold, saver)
beginMatch(hold)
const site = hold.map.sites[0]
debugTeleport(hold, planter, site.x, 0, site.z)
debugTeleport(hold, saver, site.x + 1.2, 0, site.z)
planter.spawnLock = 0
saver.spawnLock = 0
saver.alive = true
for (let i = 0; i < 16 && hold.bomb.state !== 'planted'; i++) {
  planter.queue.push(aimInput(0, 0, { fire: 0, fireDown: 0, use: 1, ads: 0 }))
  updateMatch(hold, 1 / 30)
}
assert(hold.bomb.state === 'planted', `setup plant state=${hold.bomb.state}`)
for (let i = 0; i < 20; i++) {
  saver.queue.push(aimInput(Math.PI, 0, { fire: 0, fireDown: 0, use: 1, ads: 0 }))
  updateMatch(hold, 1 / 30)
}
assert(hold.bomb.state === 'defused' && hold.scores[1] >= 1, `defuse wins, state=${hold.bomb.state} score=${hold.scores[1]}`)

const locked = createMatch({ mode: 'snd', mapId: 'frost', fillBots: false })
const pawn = fighter('Pawn')
const shooter = fighter('Shooter', 'mk4')
const anchor = fighter('Anchor')
addHuman(locked, pawn)
addHuman(locked, shooter)
addHuman(locked, anchor)
beginMatch(locked)
debugTeleport(locked, shooter, 0, 0, 0)
debugTeleport(locked, pawn, 0, 0, 4)
debugTeleport(locked, anchor, 20, 0, 20)
shooter.spawnLock = 0
pawn.spawnLock = 0
anchor.spawnLock = 0
shooter.team = 0
pawn.team = 1
anchor.team = 1
anchor.alive = true
for (let i = 0; i < 50 && pawn.alive; i++) {
  shooter.queue.push(aimInput(Math.PI, 0))
  updateMatch(locked, 1 / 30)
}
assert(!pawn.alive, 'snd target can die')
for (let i = 0; i < 140; i++) updateMatch(locked, 1 / 30)
assert(!pawn.alive, 'search and destroy does not respawn inside the round')

const hp = createMatch({ mode: 'hp', mapId: 'depot', fillBots: false })
const holder = fighter('Holder')
addHuman(hp, holder)
beginMatch(hp)
const zone = hp.map.hardpoints[0]
debugTeleport(hp, holder, zone.x, zone.y || 0, zone.z)
holder.spawnLock = 0
holder.team = 0
for (let i = 0; i < 60; i++) updateMatch(hp, 1 / 30)
assert(hp.scores[0] > 2, `hardpoint scores while held, score=${hp.scores[0].toFixed(1)}`)
const rival = fighter('Rival')
addHuman(hp, rival)
rival.team = 1
debugTeleport(hp, rival, zone.x + 0.4, zone.y || 0, zone.z)
rival.spawnLock = 0
rival.alive = true
const frozen = hp.scores[0]
for (let i = 0; i < 30; i++) updateMatch(hp, 1 / 30)
assert(Math.abs(hp.scores[0] - frozen) < 0.05, `contested hardpoint pauses, before=${frozen.toFixed(2)} after=${hp.scores[0].toFixed(2)}`)

const rock = createMatch({ mode: 'ffa', mapId: 'depot', fillBots: false })
const gunner = fighter('Gunner', 'pike')
const mark2 = fighter('Marked')
addHuman(rock, gunner)
addHuman(rock, mark2)
beginMatch(rock)
debugTeleport(rock, gunner, 0, 0, 0)
debugTeleport(rock, mark2, 0, 0, 6)
gunner.spawnLock = 0
mark2.spawnLock = 0
gunner.yaw = Math.PI
gunner.queue.push(aimInput(Math.PI, 0, { ads: 0 }))
for (let i = 0; i < 40; i++) updateMatch(rock, 1 / 30)
assert(mark2.hp < 100 || !mark2.alive, `launcher rocket damages, hp=${mark2.hp}`)

const squad = createMatch({ mode: 'snd', mapId: 'harbor', fillBots: true })
const human = fighter('Human')
addHuman(squad, human)
beginMatch(squad)
for (let i = 0; i < 90; i++) updateMatch(squad, 1 / 30)
assert(squad.players.some((p) => p.bot && p.team !== squad.attackers), 'snd bots fill both sides')
assert(squad.bomb, 'bots keep a bomb in play')

process.env.FRONTLINE_MAX_PLAYERS = '24'
const war = createMatch({ mode: 'gw', mapId: 'harbor', fillBots: true })
assert(war.large && war.cap === 24, `ground war cap ${war.cap} large=${war.large}`)
assert(war.map.bounds.maxX > 100, 'ground war uses the enlarged harbor')
const soldier = fighter('War')
addHuman(war, soldier)
beginMatch(war)
assert(war.players.length === 24, `bots fill the ground war lobby, n=${war.players.length}`)
for (let i = 0; i < 12; i++) updateMatch(war, 1 / 30)
const snap = snapshot(war, soldier)
assert(snap.players.length <= 40, `interest snapshot stays small, n=${snap.players.length}`)
assert(snap.players.some((p) => p.id === soldier.id), 'snapshot includes you')
delete process.env.FRONTLINE_MAX_PLAYERS

if (failed) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log('match tests passed')
