export const TICK_RATE = 30
export const DT = 1 / TICK_RATE
export const MAX_PLAYERS = 8

export const MODES = {
  tdm: {
    id: 'tdm',
    name: 'Team Deathmatch',
    blurb: 'Two squads. First to 40 eliminations.',
    limit: 40,
    time: 240,
    teams: true,
  },
  ffa: {
    id: 'ffa',
    name: 'Free-for-All',
    blurb: 'Eight soldiers. First to 20.',
    limit: 20,
    time: 240,
    teams: false,
  },
  dom: {
    id: 'dom',
    name: 'Domination',
    blurb: 'Hold A, B, and C. First to 200.',
    limit: 200,
    time: 240,
    teams: true,
  },
  snd: {
    id: 'snd',
    name: 'Search & Destroy',
    blurb: 'Plant at A or B. First to 4 rounds. No respawns.',
    limit: 4,
    time: 80,
    teams: true,
    rounds: true,
  },
  hp: {
    id: 'hp',
    name: 'Hardpoint',
    blurb: 'Hold the rotating zone. First to 150.',
    limit: 150,
    time: 240,
    teams: true,
  },
  gw: {
    id: 'gw',
    name: 'Ground War',
    blurb: 'Large map. Two armies. Bots fill every empty slot.',
    limit: 300,
    time: 600,
    teams: true,
    large: true,
  },
}

export const TEAMS = [
  { id: 0, name: 'ALLIANCE', color: '#e0b15a' },
  { id: 1, name: 'LEGION', color: '#e23b3b' },
]

export const OPERATORS = [
  { id: 'ranger', name: 'Ranger', color: '#6d7a43', accent: '#d7c39a' },
  { id: 'dune', name: 'Dune', color: '#c2a36b', accent: '#f0e2c6' },
  { id: 'night', name: 'Night', color: '#2c3138', accent: '#93a8bb' },
  { id: 'coast', name: 'Coast', color: '#35506a', accent: '#d5e2ea' },
  { id: 'iron', name: 'Iron', color: '#8a4634', accent: '#efc7aa' },
  { id: 'arctic', name: 'Arctic', color: '#d5ddd8', accent: '#6e7c78' },
]

export const RANKS = [
  [1, 'Recruit'],
  [5, 'Private'],
  [10, 'Corporal'],
  [15, 'Sergeant'],
  [20, 'Lieutenant'],
  [30, 'Captain'],
  [40, 'Major'],
  [50, 'Colonel'],
]

export function levelFor(xp) {
  return 1 + Math.floor(Math.max(0, xp) / 500)
}

export function rankFor(level) {
  let name = RANKS[0][1]
  for (const [need, title] of RANKS) if (level >= need) name = title
  return name
}

export function xpProgress(xp) {
  const level = levelFor(xp)
  const into = xp - (level - 1) * 500
  return { level, into, need: 500, rank: rankFor(level), xp }
}

export function cleanName(raw) {
  const s = String(raw ?? '').replace(/[^A-Za-z0-9 .'-]/g, '').trim().slice(0, 14)
  return s.length ? s : 'Recruit'
}

export function profileKey(name) {
  const s = cleanName(name).toLowerCase().replace(/[^a-z0-9]+/g, '')
  return (s || 'recruit').slice(0, 18)
}

export const BOT_NAMES = [
  'GHOST', 'NOMAD', 'HATCHET', 'REAPER', 'WARDEN', 'KESTREL',
  'BRICK', 'SABLE', 'JUNEAU', 'MOSS', 'RADAR', 'VECTOR',
  'LANTERN', 'QUARRY', 'ASH', 'DRIFT',
]
