import fs from 'node:fs'
import path from 'node:path'
import { levelFor } from '../shared/constants.js'

const file = path.join(process.cwd(), 'data', 'profiles.json')

function empty() {
  return { profiles: {} }
}

export function createStore() {
  let data = empty()
  try {
    if (fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    data = empty()
  }
  if (!data.profiles) data.profiles = {}
  let timer = null

  function flush() {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data))
    fs.renameSync(tmp, file)
  }

  return {
    get(key) {
      const p = data.profiles[key]
      if (!p) return null
      return { ...p, level: levelFor(p.xp || 0) }
    },
    add(key, name, delta) {
      const p = data.profiles[key] || {
        name, xp: 0, kills: 0, deaths: 0, wins: 0, matches: 0, headshots: 0,
      }
      p.name = name || p.name
      p.xp += delta.xp || 0
      p.kills += delta.kills || 0
      p.deaths += delta.deaths || 0
      p.wins += delta.wins || 0
      p.matches += delta.matches || 0
      p.headshots += delta.headshots || 0
      p.level = levelFor(p.xp)
      data.profiles[key] = p
      clearTimeout(timer)
      timer = setTimeout(flush, 250)
      return { ...p }
    },
    top(limit = 25) {
      return Object.values(data.profiles)
        .map((p) => ({
          name: p.name,
          xp: p.xp || 0,
          level: levelFor(p.xp || 0),
          kills: p.kills || 0,
          deaths: p.deaths || 0,
          wins: p.wins || 0,
          matches: p.matches || 0,
        }))
        .sort((a, b) => b.xp - a.xp || b.kills - a.kills)
        .slice(0, limit)
    },
    flush,
  }
}
