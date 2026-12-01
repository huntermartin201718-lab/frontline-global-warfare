process.env.FRONTLINE_MAX_PLAYERS = process.env.FRONTLINE_MAX_PLAYERS || '400'

import { createMatch, makeFighter, addHuman, beginMatch, updateMatch, snapshot } from '../server/match.js'

function bench(n) {
  process.env.FRONTLINE_MAX_PLAYERS = String(n)
  const match = createMatch({ mode: 'gw', mapId: 'depot', fillBots: true })
  const human = makeFighter({ name: 'Bench', primary: 'mk4', operator: 'ranger', profileKey: 'bench' })
  addHuman(match, human)
  beginMatch(match)
  for (let i = 0; i < 20; i++) updateMatch(match, 1 / 30)
  const times = []
  let bytes = 0
  const ticks = 90
  for (let i = 0; i < ticks; i++) {
    const t = process.hrtime.bigint()
    updateMatch(match, 1 / 30)
    const snap = snapshot(match, human)
    const raw = JSON.stringify(snap)
    times.push(Number(process.hrtime.bigint() - t) / 1e6)
    bytes = raw.length
  }
  times.sort((a, b) => a - b)
  const sum = times.reduce((a, b) => a + b, 0)
  const avg = sum / times.length
  const p95 = times[Math.floor(times.length * 0.95)]
  const hzOnFree = 100 / avg
  console.log(`${String(n).padStart(3)} players  avg ${avg.toFixed(2)}ms  p95 ${p95.toFixed(2)}ms  max ${times[times.length - 1].toFixed(2)}ms  snap ${bytes}B  free-tier ~${hzOnFree.toFixed(1)}Hz`)
  return { n, avg, p95, bytes }
}

const counts = (process.argv[2] || '50,100,200,400').split(',').map((s) => Number(s))
for (const n of counts) bench(n)
