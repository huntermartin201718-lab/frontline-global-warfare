import { MODES, OPERATORS, TEAMS, rankFor, xpProgress } from '../shared/constants.js'
import { PRIMARIES, WEAPONS } from '../shared/weapons.js'
import { createAudio } from './audio.js'
import { createGame } from './game.js'
import { createVoice } from './voice.js'

const $ = (id) => document.getElementById(id)
const save = (k, v) => localStorage.setItem(k, v)
const load = (k, d) => localStorage.getItem(k) ?? d

const state = {
  name: load('fl-name', 'Recruit'),
  operator: load('fl-op', 'ranger'),
  primary: load('fl-primary', 'mk4'),
  quality: load('fl-quality', window.matchMedia?.('(pointer: coarse)')?.matches ? 'low' : 'medium'),
  sens: Number(load('fl-sens', '100')),
  invert: load('fl-invert', '0') === '1',
  turn: load('fl-turn', 'smooth'),
  muted: load('fl-mute', '0') === '1',
  mode: 'tdm',
  ws: null,
  snap: null,
  profile: null,
  suppressLock: false,
}

const audio = createAudio()
const voice = createVoice({ send, toast })
const canvas = $('view')
let game

function toast(msg) {
  const el = $('toast')
  el.textContent = msg
  el.classList.remove('hidden')
  clearTimeout(toast._t)
  toast._t = setTimeout(() => el.classList.add('hidden'), 2800)
}

function send(obj) {
  const raw = JSON.stringify(obj)
  if (state.ws?.readyState === 1) state.ws.send(raw)
  else (state.queue ||= []).push(raw)
}

function hello() {
  send({ type: 'hello', name: state.name, operator: state.operator, primary: state.primary })
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  const ws = new WebSocket(`${proto}://${location.host}/ws`)
  state.ws = ws
  ws.addEventListener('open', () => {
    hello()
    for (const raw of state.queue || []) ws.send(raw)
    state.queue = []
    const params = new URLSearchParams(location.search)
    const code = (params.get('lobby') || '').toUpperCase()
    if (code) {
      $('code').value = code
      $('invite').textContent = `Private lobby ${code} is waiting.`
      $('invite').classList.remove('hidden')
      if (state.name && state.name !== 'Recruit') send({ type: 'join', code })
    }
  })
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    if (msg.type === 'welcome') {
      state.profile = msg.profile
      paintProfile()
    } else if (msg.type === 'snap') {
      state.snap = msg
      game.ingest(msg)
      paintMatch(msg)
    } else if (msg.type === 'end') {
      showResults(msg)
    } else if (msg.type === 'voice-signal') {
      voice.signal(msg)
    } else if (msg.type === 'err') toast(msg.msg)
    else if (msg.type === 'pong') state.ping = Math.round(performance.now() - msg.n)
  })
  ws.addEventListener('close', () => {
    if (!state.leaving) toast('Lost the war-room server. Reconnecting…')
    setTimeout(connect, 1200)
  })
}

function paintProfile() {
  const xp = state.profile?.xp || 0
  const prog = xpProgress(xp)
  $('rank').textContent = prog.rank
  $('level').textContent = `LV ${prog.level}`
  $('xp-fill').style.width = `${(prog.into / prog.need) * 100}%`
}

function show(id) { $(id).classList.remove('hidden') }
function hide(id) { $(id).classList.add('hidden') }

function paintMatch(snap) {
  hide('menu')
  hide('leaderboard')
  hide('manual')
  if (snap.phase === 'waiting') {
    show('lobby')
    hide('hud')
    const mode = MODES[snap.mode]
    $('lobby-kind').textContent = snap.private ? 'Private lobby' : 'Public queue'
    $('lobby-title').textContent = snap.mapName
    $('lobby-mode').textContent = mode?.name || snap.mode
    $('lobby-code').textContent = snap.code || ''
    $('lobby-code').classList.toggle('hidden', !snap.code)
    $('copy').classList.toggle('hidden', !snap.code)
    const host = snap.hostId === snap.you.id && snap.private
    $('host-controls').classList.toggle('hidden', !host)
    $('start').classList.toggle('hidden', !host)
    if (host) {
      $('host-mode').value = snap.mode
      $('host-map').value = snap.map
      $('host-bots').checked = !!snap.fillBots
    }
    $('roster').innerHTML = snap.players.filter((p) => !p.bot).map((p) => {
      const team = snap.mode === 'ffa' ? '' : TEAMS[p.team]?.name || ''
      return `<li><span>${p.name}${p.id === snap.hostId ? ' · host' : ''}</span><span>${team}</span></li>`
    }).join('') || '<li><span>Waiting for soldiers…</span></li>'
    const secs = Math.max(0, Math.ceil(snap.waitLeft))
    $('countdown').textContent = snap.private ? 'Warmup' : `Deploy ${secs}`
  } else if (snap.phase === 'live') {
    hide('lobby')
    show('hud')
    const you = snap.you
    $('timer').textContent = clock(snap.timeLeft)
    const modeLabel = (MODES[snap.mode]?.name || snap.mode).toUpperCase()
    $('mode-name').textContent = snap.large ? `${modeLabel} ${snap.pop || snap.players.length}/${snap.cap || ''}` : modeLabel
    if (snap.mode === 'ffa') {
      $('score-a').textContent = you.kills
      $('score-b').textContent = snap.limit
    } else {
      $('score-a').textContent = Math.floor(snap.scores[0])
      $('score-b').textContent = Math.floor(snap.scores[1])
    }
    $('mag').textContent = you.mag
    $('reserve').textContent = you.reserve
    $('gun-name').textContent = (WEAPONS[you.weapon] || WEAPONS.mk4).name
    $('nades').textContent = `FRAG ${you.grenades}`
    $('streak').textContent = you.lifeKills ? `STREAK ${you.lifeKills}` : ''
    $('obj-line').textContent = objectiveLine(snap)
    paintVoice(snap)
    voice.sync(snap)
    $('hp-num').textContent = you.hp
    $('hp-bar').style.transform = `scaleX(${Math.max(0, you.hp) / 100})`
    $('hp-bar').style.filter = you.hp < 35 ? 'hue-rotate(-40deg)' : ''
    const yaw = game.debugState().me.yaw
    $('compass-strip').style.transform = `translateX(${-(((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * 220}px)`
    if (!you.alive) {
      show('respawn')
      const waiting = snap.mode === 'snd' && snap.round?.phase === 'live'
      $('respawn-count').textContent = waiting ? 'ROUND' : Math.ceil(you.respawnLeft)
    } else hide('respawn')
    if (keys.has('Tab')) paintBoard(snap)
  }
}

function paintBoard(snap) {
  const rows = [...snap.players].sort((a, b) => b.score - a.score || b.kills - a.kills)
  $('board-body').innerHTML = rows.map((p) => `<tr class="${p.id === snap.you.id ? 'me' : ''}"><td>${p.bot ? 'BOT' : ''}</td><td>${p.name}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.obj}</td><td>${p.score}</td><td>${p.ping ?? '—'}</td></tr>`).join('')
}

function objectiveLine(snap) {
  if (snap.mode === 'snd' && snap.bomb) {
    const bomb = snap.bomb
    const attack = snap.you.team === bomb.attackers
    if (snap.you.prompt === 'plant') return 'HOLD F TO PLANT'
    if (snap.you.prompt === 'defuse') return `HOLD F TO DEFUSE ${Math.round(bomb.defuse * 100)}%`
    if (bomb.state === 'planted') return `PLANTED ${bomb.site || ''} · ${clock(bomb.fuse)}`
    if (bomb.you) return `CARRYING · ROUND ${snap.round?.n || 1}`
    if (bomb.state === 'dropped' && attack) return 'BOMB DOWN'
    return `${attack ? 'ATTACK' : 'DEFEND'} · ROUND ${snap.round?.n || 1}`
  }
  if (snap.mode === 'hp' && snap.zone) {
    const who = snap.zone.owner == null ? 'OPEN' : snap.zone.owner === snap.you.team ? 'HELD' : 'ENEMY'
    return `ZONE ${snap.zone.id} · ${who} · ${clock(snap.zone.left)}`
  }
  return ''
}

let voiceKey = ''
function paintVoice(snap) {
  const humans = snap.players.filter((p) => !p.bot)
  const key = humans.map((p) => p.id).join('|')
  const list = $('voice-list')
  if (key !== voiceKey) {
    voiceKey = key
    list.innerHTML = humans.map((p) => {
      const mine = p.id === snap.you.id
      return `<li data-id="${p.id}"><span>${p.name}${mine ? ' · you' : ''}</span>${mine ? '' : `<button type="button" data-mute="${p.id}">${voice.muted(p.id) ? 'Unmute' : 'Mute'}</button>`}</li>`
    }).join('') || '<li><span>Waiting for another human</span></li>'
  }
  for (const li of list.querySelectorAll('li[data-id]')) {
    const p = humans.find((row) => row.id === li.dataset.id)
    li.classList.toggle('talk', !!p?.talking)
  }
  const mode = voice.mode()
  $('voice-state').textContent = mode === 'off' ? 'Voice muted' : mode === 'prox' ? 'Proximity' : 'Team voice'
  $('ptt').classList.toggle('live', voice.talking())
}

function clock(s) {
  s = Math.max(0, Math.ceil(s))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const keys = new Set()
window.addEventListener('keydown', (event) => {
  if (event.target?.tagName === 'INPUT' || event.target?.tagName === 'SELECT') return
  keys.add(event.code)
  if (event.code === 'Tab') {
    event.preventDefault()
    if (state.snap?.phase === 'live') {
      show('board-overlay')
      paintBoard(state.snap)
    }
  }
  if (event.code === 'KeyM') {
    state.muted = !state.muted
    save('fl-mute', state.muted ? '1' : '0')
    audio.setMuted(state.muted)
    $('mute').textContent = state.muted ? 'Sound off' : 'Sound on'
  }
  if (event.code === 'Escape' && state.snap?.phase === 'live') togglePause(true)
})
window.addEventListener('keyup', (event) => {
  keys.delete(event.code)
  if (event.code === 'Tab') hide('board-overlay')
})

function togglePause(open) {
  if (open) {
    show('pause')
    game.setPaused(true)
    state.suppressLock = true
    document.exitPointerLock?.()
    setTimeout(() => { state.suppressLock = false }, 0)
  } else {
    hide('pause')
    game.setPaused(false)
    if (!game.debugState().presenting) canvas.requestPointerLock?.()
  }
}

function showResults(msg) {
  hide('hud')
  hide('lobby')
  hide('pause')
  show('results')
  voice.sync({ phase: 'waiting', you: state.snap?.you, players: [] })
  game.setPaused(true)
  document.exitPointerLock?.()
  const win = msg.youWin ? 'Victory' : msg.winner?.tied ? 'Draw' : 'Defeat'
  $('result-title').textContent = win
  const reasons = { score: 'Score limit', time: 'Time', rounds: 'Round limit' }
  $('result-reason').textContent = reasons[msg.reason] || 'Cease fire'
  const prof = msg.profile
  $('result-xp').textContent = prof
    ? `+${msg.xp} XP · ${rankFor(prof.level)} · level ${prof.level}`
    : `+${msg.xp} XP`
  if (prof) { state.profile = prof; paintProfile() }
  const potg = $('potg')
  if (msg.potg) {
    potg.classList.remove('hidden')
    potg.innerHTML = `<span>Play of the game</span><b>${msg.potg.name}</b><small>${msg.potg.text}</small>`
  } else potg.classList.add('hidden')
  const topIds = new Set((msg.top || []).map((p) => p.id))
  const rows = [...msg.players].sort((a, b) => b.score - a.score || b.kills - a.kills)
  $('result-body').innerHTML = rows.map((p, i) => `<tr class="${topIds.has(p.id) && i < 3 ? 'top' : ''}"><td>${i + 1}</td><td>${p.name}${p.bot ? ' · bot' : ''}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.obj}</td><td>${p.score}</td></tr>`).join('')
  state.lastMode = msg.mode
}

function backToMenu() {
  hide('results')
  hide('hud')
  hide('lobby')
  hide('pause')
  show('menu')
  game.toMenu()
  game.setPaused(false)
  state.snap = null
}

function buildPickers() {
  $('callsign').value = state.name
  $('operators').innerHTML = OPERATORS.map((op) => `<button type="button" data-op="${op.id}" style="--c:${op.color}" title="${op.name}" class="${op.id === state.operator ? 'on' : ''}"></button>`).join('')
  $('weapons').innerHTML = PRIMARIES.map((id) => {
    const w = WEAPONS[id]
    const dmg = Math.min(100, w.dmg * (w.pellets > 1 ? 4 : 1))
    return `<button type="button" data-w="${id}" class="${id === state.primary ? 'on' : ''}"><b>${w.name}</b><small>${w.cls} · ${w.desc}</small><span class="bars"><i><b style="--w:${Math.min(100, w.rpm / 10)}%"></b></i><i><b style="--w:${dmg}%"></b></i><i><b style="--w:${Math.min(100, w.range / 2)}%"></b></i></span></button>`
  }).join('')
  document.querySelector(`#quality [data-q="${state.quality}"]`)?.classList.add('on')
  $('sens').value = state.sens
  $('invert').checked = state.invert
  const pauseSens = $('pause-sens')
  const pauseInvert = $('pause-invert')
  if (pauseSens) pauseSens.value = state.sens
  if (pauseInvert) pauseInvert.checked = state.invert
  $('turn').value = state.turn
  const voiceSelect = $('voice-mode')
  if (voiceSelect) {
    voiceSelect.value = voice.mode()
    voice.setMode(voiceSelect.value)
  }
  $('mute').textContent = state.muted ? 'Sound off' : 'Sound on'
}

function bootUi() {
  buildPickers()
  $('callsign').addEventListener('change', () => {
    state.name = $('callsign').value.trim() || 'Recruit'
    save('fl-name', state.name)
    hello()
  })
  $('operators').addEventListener('click', (event) => {
    const id = event.target.closest('button')?.dataset.op
    if (!id) return
    state.operator = id
    save('fl-op', id)
    buildPickers()
    send({ type: 'loadout', operator: id, primary: state.primary })
    hello()
  })
  $('weapons').addEventListener('click', (event) => {
    const id = event.target.closest('button')?.dataset.w
    if (!id) return
    state.primary = id
    save('fl-primary', id)
    buildPickers()
    send({ type: 'loadout', operator: state.operator, primary: id })
    hello()
  })
  document.querySelectorAll('[data-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      audio.resume(); audio.ui()
      state.mode = button.dataset.mode
      hello()
      send({ type: 'queue', mode: state.mode })
    })
  })
  $('create').addEventListener('click', () => {
    audio.resume(); audio.ui()
    hello()
    send({ type: 'create', mode: state.mode || 'tdm', map: 'harbor', bots: true })
  })
  $('join').addEventListener('click', () => {
    audio.resume()
    hello()
    send({ type: 'join', code: $('code').value })
  })
  $('host-mode').addEventListener('change', pushHost)
  $('host-map').addEventListener('change', pushHost)
  $('host-bots').addEventListener('change', pushHost)
  $('start').addEventListener('click', () => send({ type: 'start' }))
  $('copy').addEventListener('click', async () => {
    const code = state.snap?.code
    if (!code) return
    const url = `${location.origin}${location.pathname}?lobby=${code}`
    try { await navigator.clipboard.writeText(url) } catch { /* ignore */ }
    toast(url)
  })
  $('leave').addEventListener('click', () => { send({ type: 'leave' }); backToMenu() })
  $('pause-leave').addEventListener('click', () => { send({ type: 'leave' }); backToMenu() })
  $('resume').addEventListener('click', () => togglePause(false))
  $('again').addEventListener('click', () => {
    hide('results')
    game.setPaused(false)
    send({ type: 'queue', mode: state.lastMode || state.mode })
  })
  $('result-menu').addEventListener('click', backToMenu)
  $('open-board').addEventListener('click', openBoard)
  $('close-board').addEventListener('click', () => { hide('leaderboard'); show('menu'); history.replaceState(null, '', location.pathname) })
  $('open-manual').addEventListener('click', () => show('manual'))
  $('close-manual').addEventListener('click', () => hide('manual'))
  $('mute').addEventListener('click', () => {
    state.muted = !state.muted
    save('fl-mute', state.muted ? '1' : '0')
    audio.setMuted(state.muted)
    $('mute').textContent = state.muted ? 'Sound off' : 'Sound on'
    audio.resume()
  })
  $('quality').addEventListener('click', (event) => {
    const q = event.target.dataset.q
    if (!q) return
    state.quality = q
    save('fl-quality', q)
    game.setQuality(q)
    document.querySelectorAll('#quality button').forEach((b) => b.classList.toggle('on', b.dataset.q === q))
  })
  const applySens = (value) => {
    state.sens = Number(value)
    save('fl-sens', String(state.sens))
    game.setSens(0.0009 + (state.sens / 100) * 0.0022)
    if ($('sens')) $('sens').value = state.sens
    if ($('pause-sens')) $('pause-sens').value = state.sens
  }
  const applyInvert = (value) => {
    state.invert = !!value
    save('fl-invert', state.invert ? '1' : '0')
    game.setInvert(state.invert)
    if ($('invert')) $('invert').checked = state.invert
    if ($('pause-invert')) $('pause-invert').checked = state.invert
  }
  $('sens').addEventListener('input', () => applySens($('sens').value))
  $('pause-sens')?.addEventListener('input', () => applySens($('pause-sens').value))
  $('invert')?.addEventListener('change', () => applyInvert($('invert').checked))
  $('pause-invert')?.addEventListener('change', () => applyInvert($('pause-invert').checked))
  $('turn').addEventListener('change', () => {
    state.turn = $('turn').value
    save('fl-turn', state.turn)
    game.setTurn(state.turn)
  })
  $('voice-mode')?.addEventListener('change', () => {
    voice.setMode($('voice-mode').value)
    voice.resume()
  })
  $('ptt')?.addEventListener('pointerdown', (event) => {
    event.preventDefault()
    voice.resume()
    voice.setTalking(true)
    $('ptt').classList.add('live')
  })
  const releasePtt = () => {
    voice.setTalking(false)
    $('ptt')?.classList.remove('live')
  }
  $('ptt')?.addEventListener('pointerup', releasePtt)
  $('ptt')?.addEventListener('pointercancel', releasePtt)
  $('voice-list')?.addEventListener('click', (event) => {
    const id = event.target?.dataset?.mute
    if (!id) return
    voice.toggleMute(id)
    event.target.textContent = voice.muted(id) ? 'Unmute' : 'Mute'
  })
  $('full')?.addEventListener('click', async () => {
    const root = document.documentElement
    try {
      if (!document.fullscreenElement) await root.requestFullscreen?.()
      else await document.exitFullscreen?.()
    } catch {
      toast('iOS Safari has no page fullscreen. Add to Home Screen, or rotate and play from the browser chrome.')
    }
  })
  for (const id of ['enter-vr', 'hud-vr', 'pause-vr']) {
    $(id).addEventListener('click', async () => {
      audio.resume()
      try { await game.enterXR() }
      catch (err) { toast(err?.message || 'VR session failed') }
    })
  }
  canvas.addEventListener('click', () => {
    if (document.body.classList.contains('touch-ui')) return
    if (state.snap && (state.snap.phase === 'live' || state.snap.phase === 'waiting') && $('pause').classList.contains('hidden') && !game.debugState().presenting) {
      canvas.requestPointerLock?.()
    }
  })
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement && state.snap?.phase === 'live' && !state.suppressLock && $('results').classList.contains('hidden')) {
      togglePause(true)
    }
  })
  setInterval(() => {
    if (state.ws?.readyState === 1) send({ type: 'ping', n: performance.now() })
    if (state.ping) send({ type: 'rtt', ms: state.ping })
  }, 2000)
  if (location.hash === '#/leaderboard') openBoard()
  window.addEventListener('hashchange', () => {
    if (location.hash === '#/leaderboard') openBoard()
  })
}

function pushHost() {
  send({
    type: 'lobby',
    mode: $('host-mode').value,
    map: $('host-map').value,
    bots: $('host-bots').checked,
  })
}

async function openBoard() {
  show('leaderboard')
  hide('menu')
  history.replaceState(null, '', '#/leaderboard')
  const data = await fetch('/api/leaderboard').then((r) => r.json()).catch(() => ({ players: [] }))
  $('lead-body').innerHTML = (data.players || []).map((p, i) => `<tr><td>${i + 1}</td><td>${p.name}</td><td>${rankFor(p.level)}</td><td>${p.xp}</td><td>${p.kills}</td><td>${p.wins}</td></tr>`).join('') || '<tr><td colspan="6">No records yet. Fight a match.</td></tr>'
}

let hurt = 0
const announceQ = []
let announcing = false
function pumpAnnounce() {
  const text = announceQ.shift()
  const el = $('announce')
  if (!text || !el) { announcing = false; return }
  announcing = true
  el.textContent = text
  el.classList.remove('show')
  void el.offsetWidth
  el.classList.add('show')
  setTimeout(pumpAnnounce, 1050)
}
const ui = {
  send: (input) => send({ type: 'input', ...input }),
  onTalk(on) { voice.setTalking(on) },
  onHit(ev) {
    audio.hit(ev.kill)
    if (ev.kill) audio.medal()
    const mark = $('hitmarker')
    mark.classList.toggle('kill', !!ev.kill)
    mark.classList.toggle('hs', !!ev.hs)
    mark.classList.remove('show')
    void mark.offsetWidth
    mark.classList.add('show')
    if (ev.damage) {
      const floater = document.createElement('span')
      floater.className = `floater${ev.hs ? ' hs' : ''}${ev.kill ? ' kill' : ''}`
      floater.textContent = ev.hs ? `${ev.damage} HS` : String(ev.damage)
      $('floaters')?.appendChild(floater)
      setTimeout(() => floater.remove(), 480)
    }
  },
  onHurt() {
    hurt = 1
    $('vignette').style.setProperty('--hurt', '0.65')
    clearTimeout(ui._hurt)
    ui._hurt = setTimeout(() => $('vignette').style.setProperty('--hurt', '0'), 180)
  },
  onKill(ev) {
    const row = document.createElement('p')
    const how = ev.hs ? ' ⌖' : ''
    row.textContent = ev.suicide ? `${ev.victimName} misfired` : `${ev.killerName}${how}  ${ev.victimName}`
    $('feed').prepend(row)
    while ($('feed').children.length > 5) $('feed').lastChild.remove()
    setTimeout(() => row.remove(), 5000)
    if (ev.victim === state.snap?.you?.id) $('killed-by').textContent = ev.suicide ? 'You cooked it too long' : `Killed by ${ev.killerName}`
  },
  onAnnounce(text) {
    if (!text) return
    audio.medal()
    announceQ.push(text)
    if (!announcing) pumpAnnounce()
  },
  onMedal(ev) {
    if (!ev?.text || ev.id !== state.snap?.you?.id) return
    audio.medal()
    const el = $('medal')
    if (!el) return
    el.textContent = ev.text
    el.classList.remove('show')
    void el.offsetWidth
    el.classList.add('show')
  },
  onXR(on) {
    $('hud-vr').classList.toggle('hidden', on)
  },
}

async function boot() {
  game = await createGame({ canvas, audio, ui })
  audio.setMuted(state.muted)
  game.setQuality(state.quality)
  game.setSens(0.0009 + (state.sens / 100) * 0.0022)
  game.setInvert(state.invert)
  game.setTurn(state.turn)
  bootUi()
  connect()
  window.__FRONTLINE__ = {
    enterXR: () => game.enterXR(),
    state: () => game.debugState(),
    queue: (mode = 'tdm') => send({ type: 'queue', mode }),
    create: (mode = 'tdm', map = 'harbor', bots = true) => send({ type: 'create', mode, map, bots }),
    join: (code) => send({ type: 'join', code }),
    start: () => send({ type: 'start' }),
  }
}

boot()
