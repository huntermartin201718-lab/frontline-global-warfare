export const PRIMARIES = ['mk4', 'viper', 'longshot', 'breacher', 'saw', 'kestrel', 'pike']

export const WEAPONS = {
  mk4: {
    id: 'mk4', name: 'MK4 Carbine', cls: 'Assault', slot: 'primary',
    dmg: 23, head: 1.5, rpm: 720, mag: 30, reserve: 90,
    reload: 2.05, hip: 0.017, ads: 0.0036, air: 0.028, move: 0.01,
    bloom: 0.0042, bloomMax: 0.026, bloomDecay: 0.05,
    range: 90, falloff: 38, minDmg: 16,
    auto: true, pellets: 1, recoil: 0.011, adsFov: 58,
    desc: 'Service rifle. Stable bursts at mid range.',
  },
  viper: {
    id: 'viper', name: 'Viper-9', cls: 'SMG', slot: 'primary',
    dmg: 16, head: 1.4, rpm: 980, mag: 36, reserve: 108,
    reload: 1.7, hip: 0.03, ads: 0.013, air: 0.038, move: 0.008,
    bloom: 0.0032, bloomMax: 0.032, bloomDecay: 0.07,
    range: 40, falloff: 15, minDmg: 8,
    auto: true, pellets: 1, recoil: 0.0075, adsFov: 62,
    desc: 'Close-quarters spray. Falls off past a room.',
  },
  longshot: {
    id: 'longshot', name: 'Longshot M', cls: 'Sniper', slot: 'primary',
    dmg: 80, head: 1.6, rpm: 42, mag: 5, reserve: 20,
    reload: 2.75, hip: 0.07, ads: 0.00035, air: 0.09, move: 0.045,
    bloom: 0, bloomMax: 0.01, bloomDecay: 0.2,
    range: 220, falloff: 130, minDmg: 68,
    auto: false, pellets: 1, recoil: 0.04, adsFov: 28,
    desc: 'Headshots kill. Hip fire is a coin toss.',
  },
  breacher: {
    id: 'breacher', name: 'Breacher 12', cls: 'Shotgun', slot: 'primary',
    dmg: 12, head: 1.15, rpm: 80, mag: 6, reserve: 24,
    reload: 2.45, hip: 0.1, ads: 0.075, air: 0.03, move: 0.015,
    bloom: 0, bloomMax: 0.02, bloomDecay: 0.2,
    range: 22, falloff: 7, minDmg: 4,
    auto: false, pellets: 8, recoil: 0.028, adsFov: 63,
    desc: 'Eight pellets. Devastating under eight meters.',
  },
  saw: {
    id: 'saw', name: 'Saw-60', cls: 'LMG', slot: 'primary',
    dmg: 21, head: 1.35, rpm: 700, mag: 80, reserve: 160,
    reload: 3.6, hip: 0.026, ads: 0.009, air: 0.04, move: 0.016,
    bloom: 0.0048, bloomMax: 0.034, bloomDecay: 0.035,
    range: 85, falloff: 32, minDmg: 14,
    auto: true, pellets: 1, recoil: 0.013, adsFov: 60, weight: 0.78,
    desc: 'Belt-fed. Slow to start, hard to leave a lane.',
  },
  kestrel: {
    id: 'kestrel', name: 'Kestrel DMR', cls: 'Marksman', slot: 'primary',
    dmg: 46, head: 1.75, rpm: 200, mag: 12, reserve: 36,
    reload: 2.25, hip: 0.045, ads: 0.0011, air: 0.05, move: 0.02,
    bloom: 0.002, bloomMax: 0.02, bloomDecay: 0.08,
    range: 150, falloff: 70, minDmg: 34,
    auto: false, pellets: 1, recoil: 0.02, adsFov: 42, weight: 0.92,
    desc: 'Two taps to the chest. Heads end it.',
  },
  pike: {
    id: 'pike', name: 'Pike-4', cls: 'Launcher', slot: 'primary',
    dmg: 8, head: 1, rpm: 40, mag: 1, reserve: 3,
    reload: 2.7, hip: 0.02, ads: 0.01, air: 0.03, move: 0.02,
    bloom: 0, bloomMax: 0.01, bloomDecay: 0.2,
    range: 80, falloff: 40, minDmg: 8,
    auto: false, pellets: 1, recoil: 0.04, adsFov: 66, weight: 0.84,
    projectile: true, speed: 26, splash: 100, splashRadius: 4.3,
    desc: 'Direct rocket. Splash hurts clusters.',
  },
  sidearm: {
    id: 'sidearm', name: 'PK-45', cls: 'Pistol', slot: 'secondary',
    dmg: 28, head: 1.5, rpm: 400, mag: 12, reserve: 36,
    reload: 1.4, hip: 0.02, ads: 0.006, air: 0.034, move: 0.01,
    bloom: 0.006, bloomMax: 0.028, bloomDecay: 0.08,
    range: 55, falloff: 22, minDmg: 15,
    auto: false, pellets: 1, recoil: 0.018, adsFov: 64,
    desc: 'Reliable secondary. Tap for heads.',
  },
}

export const GRENADE = {
  id: 'frag', name: 'M67 Frag', dmg: 120, radius: 5.4, fuse: 2.3, count: 2, speed: 14.5,
}

export function weaponById(id) {
  return WEAPONS[id] || WEAPONS.mk4
}

export function damageAt(wpn, dist, headshot) {
  if (dist > wpn.range) return 0
  let d = wpn.dmg
  if (dist > wpn.falloff) {
    const span = Math.max(0.001, wpn.range - wpn.falloff)
    const t = Math.min(1, (dist - wpn.falloff) / span)
    d = wpn.dmg + (wpn.minDmg - wpn.dmg) * t
  }
  if (headshot) d *= wpn.head
  return d
}

export function spreadOf(wpn, st) {
  let s = st.ads ? wpn.ads : wpn.hip
  s += st.bloom || 0
  if (st.air) s += wpn.air
  else if ((st.speed || 0) > 3.2) s += wpn.move
  if (st.crouch && st.ads) s *= 0.8
  return s
}

export function decayBloom(bloom, wpn, dt) {
  return Math.max(0, bloom - wpn.bloomDecay * dt)
}

export function addBloom(bloom, wpn) {
  return Math.min(wpn.bloomMax, bloom + wpn.bloom)
}
