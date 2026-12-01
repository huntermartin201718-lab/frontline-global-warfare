import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { cloneMap } from '../shared/maps.js'
import { DT, TEAMS } from '../shared/constants.js'
import { eyeHeight, lookVector, stepBody } from '../shared/physics.js'
import { WEAPONS, spreadOf } from '../shared/weapons.js'
import { createFx } from './fx.js'

const hipPose = new THREE.Vector3(0.24, -0.22, -0.42)
const aimPose = new THREE.Vector3(0, -0.162, -0.3)

export async function createGame({ canvas, audio, ui }) {
  const emu = await installEmulator()
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.setClearColor(0x000000, 1)
  renderer.xr.enabled = true
  renderer.xr.setReferenceSpaceType('local-floor')
  renderer.xr.setFramebufferScaleFactor(0.9)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(75, 1, 0.08, 240)
  camera.rotation.order = 'YXZ'
  const rig = new THREE.Group()
  rig.add(camera)
  scene.add(rig)

  const world = new THREE.Group()
  scene.add(world)
  const cast = new THREE.Group()
  scene.add(cast)
  const lodMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.5, 1.15, 0.32),
    new THREE.MeshStandardMaterial({ color: 0x8d8474, roughness: 0.9 }),
    24,
  )
  lodMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  lodMesh.count = 0
  lodMesh.frustumCulled = false
  cast.add(lodMesh)
  const lodDummy = new THREE.Object3D()
  const fx = createFx(scene)

  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.7)
  const sun = new THREE.DirectionalLight(0xffffff, 2.4)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 140
  sun.shadow.camera.left = -50
  sun.shadow.camera.right = 50
  sun.shadow.camera.top = 50
  sun.shadow.camera.bottom = -50
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.04
  scene.add(hemi, sun)

  const viewmodel = new THREE.Group()
  camera.add(viewmodel)
  const vrHud = makeVrHud()
  camera.add(vrHud.mesh)
  vrHud.mesh.visible = false

  const controllers = [renderer.xr.getController(0), renderer.xr.getController(1)]
  const laserMat = new THREE.LineBasicMaterial({ color: 0xffe1a8, transparent: true, opacity: 0.7 })
  const laserGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)])
  for (const ctrl of controllers) {
    rig.add(ctrl)
    const laser = new THREE.Line(laserGeo, laserMat)
    laser.name = 'laser'
    laser.scale.z = 2.5
    laser.visible = false
    ctrl.add(laser)
    ctrl.addEventListener('connected', (event) => {
      ctrl.userData.hand = event.data.handedness
    })
  }
  const vrGun = new THREE.Group()
  let vrGunMounted = false

  const mats = createMaterials()
  const gunMat = {
    poly: new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.55, metalness: 0.25 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x8d9398, roughness: 0.35, metalness: 0.75 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.4, metalness: 0.5 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.7 }),
    hazard: new THREE.MeshStandardMaterial({ color: 0xd6a423, roughness: 0.5, metalness: 0.3 }),
  }

  let map = null
  let spectacle = []
  let solids = []
  let bounds = null
  let flags = new Map()
  let props = new Map()
  let siteMarks = []
  let zoneMesh = null
  let bombMesh = null
  const rockets = new Map()
  let quality = 'medium'
  const actors = new Map()
  const buffer = []
  const pending = []
  const me = blankBody()
  const prev = blankBody()
  let seq = 0
  let acc = 0
  let viewTick = 0
  let latestTick = 0
  let phase = 'menu'
  let paused = false
  let snap = null
  let cin = 0
  let adsBlend = 0
  let bob = 0
  let kick = 0
  let recoil = 0
  let localCd = 0
  let foot = 0
  let sens = 0.00215
  let invertY = false
  let turnMode = 'smooth'
  let vrTurn = 0
  let snapLatch = false
  let crouchOn = false
  let yaw = 0.4
  let pitch = -0.2
  const keys = new Set()
  const edges = { fire: false, jump: false, reload: false, grenade: false, slot: 0, slide: false }
  const touch = {
    on: false, x: 0, y: 0, fire: false, ads: false, sprint: false,
    jump: false, reload: false, grenade: false, use: false, mic: false, fireEdge: false,
  }
  touch.on = detectTouch()
  if (touch.on) document.body.classList.add('touch-ui')
  const xrEdges = {}
  let lastXR = 0
  let fpsFrames = 0
  let fpsTime = 0
  const mini = document.getElementById('minimap')
  const miniCtx = mini?.getContext('2d')
  const gap = document.getElementById('crosshair')

  const tmp = new THREE.Vector3()
  const tmpQ = new THREE.Quaternion()
  const euler = new THREE.Euler(0, 0, 0, 'YXZ')

  function resize() {
    const w = window.innerWidth
    const h = window.innerHeight
    camera.aspect = w / Math.max(1, h)
    camera.updateProjectionMatrix()
    if (!renderer.xr.isPresenting) renderer.setSize(w, h, false)
  }
  resize()
  window.addEventListener('resize', resize)

  window.addEventListener('mousemove', (event) => {
    if (document.pointerLockElement !== canvas || renderer.xr.isPresenting) return
    yaw -= event.movementX * sens
    const lookY = event.movementY * sens
    pitch = clamp(pitch + (invertY ? lookY : -lookY), -1.3, 1.3)
  })
  window.addEventListener('keydown', (event) => {
    if (isTyping(event)) return
    keys.add(event.code)
    if (event.code === 'Space') { edges.jump = true; event.preventDefault() }
    if (event.code === 'KeyR') edges.reload = true
    if (event.code === 'KeyG') edges.grenade = true
    if (event.code === 'Digit1') edges.slot = 1
    if (event.code === 'Digit2') edges.slot = 2
    if (event.code === 'ControlLeft' || event.code === 'KeyC') {
      if (!keys.has('crouch-edge')) {
        if (keys.has('ShiftLeft') || keys.has('ShiftRight')) edges.slide = true
        crouchOn = !crouchOn
      }
      keys.add('crouch-edge')
    }
  })
  window.addEventListener('keyup', (event) => {
    keys.delete(event.code)
    if (event.code === 'ControlLeft' || event.code === 'KeyC') keys.delete('crouch-edge')
  })
  window.addEventListener('mousedown', (event) => {
    if (document.pointerLockElement !== canvas && !renderer.xr.isPresenting) return
    if (event.button === 0) edges.fire = true
    if (event.button === 2) keys.add('ads')
  })
  window.addEventListener('mouseup', (event) => {
    if (event.button === 0) keys.delete('fire')
    if (event.button === 2) keys.delete('ads')
  })
  window.addEventListener('contextmenu', (event) => event.preventDefault())
  window.addEventListener('blur', () => keys.clear())

  installTouch()
  build(cloneMap('harbor'))
  applyQuality(quality)

  function step(dt) {
    if (phase === 'menu') {
      cin += dt
      const a = cin * 0.12
      rig.rotation.set(0, 0, 0)
      rig.position.set(Math.sin(a) * 24, 18, Math.cos(a) * 24)
      camera.position.set(0, 0, 0)
      camera.lookAt(0, 1.2, 0)
      viewmodel.visible = false
      vrHud.mesh.visible = false
      fx.update(dt)
      return
    }
    const presenting = renderer.xr.isPresenting
    if (!paused && snap?.you?.alive && (phase === 'live' || phase === 'waiting')) {
      acc += dt
      let guard = 0
      while (acc >= DT && guard++ < 4) {
        acc -= DT
        simulateTick()
      }
    }
    localCd = Math.max(0, localCd - dt)
    const back = Math.min(recoil, recoil * dt * 7)
    pitch -= back * 0.55
    recoil = Math.max(0, recoil - back)
    const alpha = DT > 0 ? acc / DT : 1
    const rx = prev.x + (me.x - prev.x) * alpha
    const ry = prev.y + (me.y - prev.y) * alpha
    const rz = prev.z + (me.z - prev.z) * alpha
    const eye = eyeHeight(snap?.you?.crouch)
    if (presenting) rig.rotation.y = vrTurn
    else rig.rotation.y = yaw
    rig.position.set(rx, ry, rz)
    if (!presenting) {
      camera.position.set(0, eye, 0)
      camera.rotation.set(-pitch, 0, (me.slide || 0) * -0.4)
    }
    rig.updateMatrixWorld(true)
    const weapon = WEAPONS[snap?.you?.weapon] || WEAPONS.mk4
    const adsWanted = presenting ? xrAds() : keys.has('ads')
    adsBlend += ((phase === 'live' && adsWanted ? 1 : 0) - adsBlend) * Math.min(1, dt * 12)
    const speed = Math.hypot(me.vx, me.vz)
    if (me.grounded && speed > 1) {
      bob += dt * speed * 2.1
      foot -= dt
      if (foot <= 0) { audio.foot(); foot = 0.42 }
    }
    if (!presenting) {
      const pose = hipPose.clone().lerp(weapon.cls === 'Sniper' ? new THREE.Vector3(0, -0.15, -0.24) : aimPose, adsBlend)
      pose.y += Math.sin(bob * 2) * 0.012 * (1 - adsBlend)
      pose.x += Math.cos(bob) * 0.008 * (1 - adsBlend)
      viewmodel.position.copy(pose)
      viewmodel.rotation.set(kick * 0.8, 0, kick * -0.25)
      viewmodel.visible = phase !== 'menu' && !!snap?.you?.alive
      kick += (0 - kick) * Math.min(1, dt * 8)
      const fov = 75 + (weapon.adsFov - 75) * adsBlend + (keys.has('ShiftLeft') ? 3 : 0) * (1 - adsBlend)
      if (Math.abs(camera.fov - fov) > 0.05) {
        camera.fov = fov
        camera.updateProjectionMatrix()
      }
    } else {
      viewmodel.visible = false
      vrHud.mesh.visible = true
      vrHud.draw(snap)
    }
    viewTick += dt * 30
    if (latestTick > 0) {
      if (viewTick > latestTick - 2) viewTick = latestTick - 2
      if (viewTick < latestTick - 12) viewTick = latestTick - 8
    }
    syncActors()
    updateFlags()
    syncBomb()
    syncRockets()
    drawMini()
    layoutTouch()
    updateCrosshair(weapon, adsWanted, speed)
    fx.update(dt)
    const showTime = performance.now() * 0.001
    for (const piece of spectacle) piece.userData.tick(showTime)
    mountVrGun(weapon.id)
  }

  function simulateTick() {
    copyBody(prev, me)
    me.speedMul = (WEAPONS[snap?.you?.weapon] || WEAPONS.mk4).weight || 1
    const input = gatherInput()
    input.seq = ++seq
    pending.push(input)
    if (pending.length > 40) pending.shift()
    stepBody(me, input, solids, bounds, DT)
    ui.send?.(input)
    const weapon = WEAPONS[snap?.you?.weapon] || WEAPONS.mk4
    const can = phase === 'live' && snap?.you?.alive && snap.you.spawnLock <= 0 && snap.you.mag > 0 && !snap.you.reloading
    if (can && input.fire && localCd <= 0 && (weapon.auto || input.fireDown)) {
      localCd = 60 / weapon.rpm
      pitch += weapon.recoil
      recoil += weapon.recoil
      kick = Math.min(0.18, kick + 0.07)
      const from = new THREE.Vector3()
      if (viewmodel.userData.muzzle) viewmodel.userData.muzzle.getWorldPosition(from)
      else camera.getWorldPosition(from)
      const dir = lookVector(input.yaw, input.pitch)
      const eye = eyeHeight(!!snap?.you?.crouch)
      const end = new THREE.Vector3(
        me.x + dir.x * 48,
        me.y + eye + dir.y * 48,
        me.z + dir.z * 48,
      )
      fx.muzzle(from)
      fx.tracer(from, end, 0xffe2a8)
      audio.shot(weapon.id, 0)
      pulse('right', 0.55, 28)
    } else if (input.fireDown && snap?.you?.mag <= 0) audio.dry()
    if (input.reload) audio.reload()
  }

  function gatherInput() {
    const presenting = renderer.xr.isPresenting
    let moveYaw = yaw
    let aimYaw = yaw
    let aimPitch = pitch
    let ox = 0
    let oy = eyeHeight(snap?.you?.crouch)
    let oz = 0
    let f = 0, b = 0, l = 0, r = 0, sprint = 0, ads = 0, fire = 0, fireDown = 0
    let jump = 0, reload = 0, grenade = 0, slot = 0, use = 0, slide = 0
    if (presenting) {
      const pads = xrPads()
      const ls = stick(pads.left)
      const rs = stick(pads.right)
      if (ls[1] < -0.25) f = 1
      if (ls[1] > 0.25) b = 1
      if (ls[0] > 0.25) r = 1
      if (ls[0] < -0.25) l = 1
      sprint = ls[1] < -0.82 || held(pads.left, 3) ? 1 : 0
      if (Math.abs(rs[0]) > 0.28) {
        if (turnMode === 'snap') {
          if (!snapLatch) { vrTurn -= Math.sign(rs[0]) * (Math.PI / 6); snapLatch = true }
        } else vrTurn -= rs[0] * 1.8 * DT
      } else snapLatch = false
      fire = held(pads.right, 0) ? 1 : 0
      fireDown = edge(pads.right, 0, 'rt') ? 1 : 0
      ads = held(pads.right, 1) ? 1 : 0
      if (edge(pads.right, 4, 'ra')) reload = 1
      if (edge(pads.right, 5, 'rb')) slot = (snap?.you?.slot === 'secondary' ? 1 : 2)
      if (edge(pads.left, 4, 'lx')) jump = 1
      if (edge(pads.left, 5, 'ly')) grenade = 1
      if (edge(pads.left, 1, 'lg')) crouchOn = !crouchOn
      if (held(pads.left, 0)) use = 1
      ui.onTalk?.(held(pads.right, 3))
      const right = hand('right')
      if (right) {
        right.getWorldQuaternion(tmpQ)
        tmp.set(0, 0, -1).applyQuaternion(tmpQ)
        aimYaw = Math.atan2(-tmp.x, -tmp.z)
        aimPitch = Math.asin(clamp(tmp.y, -1, 1))
        right.getWorldPosition(tmp)
        ox = tmp.x - rig.position.x
        oy = tmp.y - rig.position.y
        oz = tmp.z - rig.position.z
      }
      camera.getWorldQuaternion(tmpQ)
      euler.setFromQuaternion(tmpQ, 'YXZ')
      moveYaw = euler.y
    } else {
      f = keys.has('KeyW') ? 1 : 0
      b = keys.has('KeyS') ? 1 : 0
      l = keys.has('KeyA') ? 1 : 0
      r = keys.has('KeyD') ? 1 : 0
      sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1 : 0
      ads = keys.has('ads') ? 1 : 0
      fire = keys.has('fire') || edges.fire ? 1 : 0
      fireDown = edges.fire ? 1 : 0
      jump = edges.jump ? 1 : 0
      reload = edges.reload ? 1 : 0
      grenade = edges.grenade ? 1 : 0
      slot = edges.slot
      use = keys.has('KeyF') || touch.use ? 1 : 0
      slide = edges.slide ? 1 : 0
      if (touch.on) {
        const mag = Math.hypot(touch.x, touch.y)
        f = touch.y < -0.18 ? 1 : 0
        b = touch.y > 0.18 ? 1 : 0
        l = touch.x < -0.18 ? 1 : 0
        r = touch.x > 0.18 ? 1 : 0
        sprint = mag > 0.82 || touch.sprint ? 1 : 0
        ads = touch.ads ? 1 : 0
        fire = touch.fire || edges.fire ? 1 : 0
        fireDown = touch.fireEdge || edges.fire ? 1 : 0
        jump = touch.jump || edges.jump ? 1 : 0
        reload = touch.reload || edges.reload ? 1 : 0
        grenade = touch.grenade || edges.grenade ? 1 : 0
        if (touch.mic) ui.onTalk?.(true)
        else if (!keys.has('KeyV')) ui.onTalk?.(false)
      } else if (keys.has('KeyV')) ui.onTalk?.(true)
      else ui.onTalk?.(false)
      aimYaw = yaw
      // The camera applies rotation.x = -pitch, so positive pitch looks down.
      // lookVector() treats positive pitch as up. Send the negated pitch so the
      // authoritative ray and the tracer match the crosshair.
      aimPitch = -pitch
      moveYaw = yaw
    }
    edges.fire = false
    edges.jump = false
    edges.reload = false
    edges.grenade = false
    edges.slot = 0
    edges.slide = false
    touch.fireEdge = false
    touch.jump = false
    touch.reload = false
    touch.grenade = false
    if (fire) keys.add('fire')
    return {
      f, b, l, r, jump, sprint, crouch: crouchOn ? 1 : 0, ads, fire, fireDown, reload, grenade, slot, use, slide,
      yaw: aimYaw, pitch: aimPitch, moveYaw, ox, oy, oz,
    }
  }

  function ingest(next) {
    const entering = phase === 'menu'
    snap = next
    if (entering) {
      const self = next.players.find((p) => p.id === next.you.id)
      if (self) {
        yaw = self.yaw
        pitch = 0
        me.x = self.x
        me.y = self.y
        me.z = self.z
        copyBody(prev, me)
      }
      phase = next.phase === 'waiting' ? 'waiting' : 'live'
    } else phase = next.phase === 'ended' ? phase : next.phase
    if (!map || map.id !== next.map || !!map.large !== !!next.large) build(cloneMap(next.map, { large: !!next.large }))
    for (const prop of next.props || []) {
      const solid = solids.find((s) => s.id === prop.id)
      if (solid) solid.alive = prop.hp > 0
      const mesh = props.get(prop.id)
      if (mesh) mesh.visible = prop.hp > 0
    }
    buffer.push({ tick: next.tick, players: next.players })
    if (buffer.length > 45) buffer.shift()
    latestTick = next.tick
    if (viewTick === 0) viewTick = next.tick
    const you = next.you
    if (!you) return
    while (pending.length && pending[0].seq <= next.ack) pending.shift()
    if (!you.alive) {
      me.x = you.x; me.y = you.y; me.z = you.z
      copyBody(prev, me)
      crouchOn = false
      return
    }
    const err = Math.hypot(me.x - you.x, me.z - you.z)
    const yerr = Math.abs(me.y - you.y)
    if (pending.length === 0 || err > 0.45 || yerr > 0.6) {
      me.x = you.x; me.y = you.y; me.z = you.z
      me.vx = you.vx; me.vy = you.vy; me.vz = you.vz
      me.grounded = you.grounded
      me.crouch = you.crouch
      for (const input of pending) stepBody(me, input, solids, bounds, DT)
      copyBody(prev, me)
    }
    for (const ev of next.events || []) handleEvent(ev, next)
  }

  function handleEvent(ev, packet) {
    if (ev.type === 'shot' && ev.id !== packet.you.id) {
      const from = new THREE.Vector3(ev.x, ev.y, ev.z)
      const to = new THREE.Vector3(ev.tx, ev.ty, ev.tz)
      fx.tracer(from, to, ev.weapon === 'longshot' ? 0xfff2c4 : 0xffc56a)
      const dx = ev.x - rig.position.x
      const dz = ev.z - rig.position.z
      const ang = Math.atan2(dx, dz) - yaw
      audio.shot(ev.weapon, Math.sin(ang))
    }
    if (ev.type === 'impact') fx.impact(new THREE.Vector3(ev.x, ev.y, ev.z), { x: ev.nx, y: ev.ny, z: ev.nz }, ev.mat)
    if (ev.type === 'explode') {
      fx.explosion(new THREE.Vector3(ev.x, ev.y, ev.z))
      audio.explode()
    }
    if (ev.type === 'hit' && ev.attacker === packet.you.id) ui.onHit?.(ev)
    if (ev.type === 'hit' && ev.victim === packet.you.id) {
      audio.hurt()
      pulse(null, 0.8, 70)
      const attacker = packet.players.find((p) => p.id === ev.attacker)
      let dir = 0
      if (attacker) dir = Math.atan2(attacker.x - me.x, attacker.z - me.z) - yaw
      ui.onHurt?.(dir)
    }
    if (ev.type === 'kill') ui.onKill?.(ev)
    if (ev.type === 'medal') ui.onMedal?.(ev)
    if (ev.type === 'announce' || ev.type === 'streak') ui.onAnnounce?.(ev.text || '')
    if (ev.type === 'captured') {
      audio.capture()
      ui.onAnnounce?.(ev.team === packet.you.team ? `SECURED ${ev.id}` : `LOST ${ev.id}`)
    }
    if (ev.type === 'respawn' && ev.id === packet.you.id) {
      crouchOn = false
      const spawn = packet.players.find((p) => p.id === ev.id)
      if (spawn) { yaw = spawn.yaw; pitch = 0; me.x = spawn.x; me.y = spawn.y; me.z = spawn.z }
    }
  }

  function syncActors() {
    const list = snap?.players || []
    const crowd = !!snap?.large || list.length > 16
    const fullIds = new Set()
    const lodList = []
    if (crowd && snap?.you) {
      const ranked = []
      for (const p of list) {
        if (p.id === snap.you.id) continue
        const dx = p.x - me.x
        const dz = p.z - me.z
        ranked.push({ p, d: dx * dx + dz * dz })
      }
      ranked.sort((a, b) => a.d - b.d)
      const far = 78 * 78
      for (let i = 0; i < ranked.length; i++) {
        if (ranked[i].d > far) break
        if (fullIds.size < 20 && ranked[i].p.alive) fullIds.add(ranked[i].p.id)
        else if (lodList.length < 16 && ranked[i].p.alive) lodList.push(ranked[i].p)
      }
    }
    const seen = new Set()
    for (const p of list) {
      seen.add(p.id)
      let actor = actors.get(p.id)
      if (!actor) {
        actor = makeSoldier(p.color, p.team)
        actors.set(p.id, actor)
        cast.add(actor.group)
      }
      if (p.color !== actor.color) {
        actor.cloth.color.set(p.color)
        actor.color = p.color
      }
      const teamColor = TEAMS[p.team]?.color || p.color
      actor.teamMat.color.set(snap?.mode === 'ffa' ? p.color : teamColor)
      const sample = p.id === snap.you.id ? null : samplePlayer(p.id, viewTick)
      const pose = sample || p
      actor.group.visible = p.id !== snap.you.id && (!crowd || fullIds.has(p.id))
      actor.group.position.set(pose.x, pose.alive ? pose.y : pose.y + 0.15, pose.z)
      if (!pose.alive) actor.group.rotation.set(-Math.PI / 2, pose.yaw, 0)
      else {
        actor.group.rotation.set(0, pose.yaw, 0)
        const sp = Math.hypot((pose.x - (actor.px || pose.x)), (pose.z - (actor.pz || pose.z)))
        actor.phase += sp * 1.8
        const swing = pose.crouch ? 0 : Math.sin(actor.phase) * Math.min(0.8, sp * 8)
        actor.legL.rotation.x = pose.crouch ? 1.15 : swing
        actor.legR.rotation.x = pose.crouch ? 1.15 : -swing
        actor.armL.rotation.x = pose.crouch ? 0.4 : -swing * 0.6
        actor.upper.position.y = pose.crouch ? -0.38 : 0
        actor.upper.rotation.x = pose.crouch ? 0.35 : pose.pitch * 0.45
      }
      actor.px = pose.x
      actor.pz = pose.z
      if (actor.weaponId !== p.weapon) {
        actor.gun.clear()
        actor.gun.add(makeGun(p.weapon, 0.9))
        actor.weaponId = p.weapon
      }
      actor.label.visible = pose.alive && p.id !== snap.you.id
      const protect = p.id === snap.you.id ? snap.you.spawnLock > 0 : false
      actor.cloth.transparent = false
      actor.group.traverse((obj) => {
        if (obj.isMesh && obj.material) obj.material.opacity = 1
      })
      if (!pose.alive) actor.label.visible = false
      actor.nameTex = actor.name === p.name ? actor.nameTex : null
      if (actor.name !== p.name) {
        actor.name = p.name
        actor.label.material.map = nameTexture(p.name, snap.mode === 'ffa' || p.team !== snap.you.team ? '#e23b3b' : '#9cba6a')
        actor.label.material.map.needsUpdate = true
        actor.label.material.needsUpdate = true
      }
      void protect
    }
    for (const [id, actor] of actors) {
      if (!seen.has(id)) {
        cast.remove(actor.group)
        actors.delete(id)
      }
    }
    lodMesh.count = lodList.length
    const lodColor = new THREE.Color()
    for (let i = 0; i < lodList.length; i++) {
      const p = lodList[i]
      lodDummy.position.set(p.x, (p.y || 0) + 0.75, p.z)
      lodDummy.rotation.set(0, p.yaw || 0, 0)
      lodDummy.scale.set(1, 1, 1)
      lodDummy.updateMatrix()
      lodMesh.setMatrixAt(i, lodDummy.matrix)
      lodMesh.setColorAt(i, lodColor.set(p.team === snap.you.team && snap.mode !== 'ffa' ? 0x9cba6a : 0xb85a48))
    }
    lodMesh.instanceMatrix.needsUpdate = true
    if (lodMesh.instanceColor) lodMesh.instanceColor.needsUpdate = true
  }

  function samplePlayer(id, tick) {
    let a = null
    let b = null
    for (const frame of buffer) {
      if (frame.tick <= tick) a = frame
      if (frame.tick >= tick && !b) b = frame
    }
    a = a || buffer[0]
    b = b || buffer[buffer.length - 1]
    if (!a || !b) return null
    const pa = a.players.find((p) => p.id === id)
    const pb = b.players.find((p) => p.id === id)
    if (!pb) return pa || null
    if (!pa) return pb
    const span = Math.max(1, b.tick - a.tick)
    const t = a === b ? 1 : clamp((tick - a.tick) / span, 0, 1)
    return {
      ...pb,
      x: pa.x + (pb.x - pa.x) * t,
      y: pa.y + (pb.y - pa.y) * t,
      z: pa.z + (pb.z - pa.z) * t,
      yaw: lerpAngle(pa.yaw, pb.yaw, t),
      pitch: pa.pitch + (pb.pitch - pa.pitch) * t,
    }
  }

  function updateFlags() {
    const dom = snap?.mode === 'dom'
    for (const obj of snap?.objectives || []) {
      const flag = flags.get(obj.id)
      if (!flag) continue
      flag.group.visible = dom
      const color = obj.owner === 0 ? '#e0b15a' : obj.owner === 1 ? '#e23b3b' : '#d9d3c7'
      flag.cloth.color.set(color)
      flag.cloth.emissive.set(color)
      const raised = 0.35 + Math.abs(obj.progress) * 0.9
      flag.clothMesh.scale.y = 0.4 + raised
      flag.clothMesh.position.y = (obj.y || 0) + 1.6 + raised * 0.2
    }
    const snd = snap?.mode === 'snd'
    for (const site of siteMarks) site.group.visible = snd
    if (zoneMesh) {
      const zone = snap?.zone
      zoneMesh.visible = snap?.mode === 'hp' && !!zone
      if (zone) {
        zoneMesh.position.set(zone.x, (zone.y || 0) + 0.08, zone.z)
        const color = zone.owner === 0 ? 0xe0b15a : zone.owner === 1 ? 0xe23b3b : 0xf4f1e8
        zoneMesh.material.color.setHex(color)
        zoneMesh.material.opacity = zone.owner == null ? 0.28 : 0.5
      }
    }
  }

  function updateCrosshair(weapon, ads, speed) {
    if (!gap) return
    const spread = spreadOf(weapon, {
      ads: ads && phase === 'live',
      crouch: !!snap?.you?.crouch,
      air: snap?.you ? !snap.you.grounded : false,
      speed,
      bloom: snap?.you?.bloom || 0,
    })
    gap.style.setProperty('--gap', `${6 + spread * 520 + (speed > 3 ? 6 : 0)}px`)
    gap.classList.toggle('hidden', phase === 'menu' || renderer.xr.isPresenting || !snap?.you?.alive)
  }

  function drawMini() {
    if (!miniCtx || !map || !snap) return
    const w = mini.width
    const h = mini.height
    const b = map.bounds
    const sx = (x) => ((x - b.minX) / (b.maxX - b.minX)) * (w - 8) + 4
    const sy = (z) => ((z - b.minZ) / (b.maxZ - b.minZ)) * (h - 8) + 4
    miniCtx.clearRect(0, 0, w, h)
    miniCtx.fillStyle = 'rgba(8,10,8,0.55)'
    miniCtx.fillRect(0, 0, w, h)
    miniCtx.fillStyle = 'rgba(180,170,150,0.35)'
    for (const s of solids) {
      if (s.alive === false || s.maxY < 0.8) continue
      if (s.maxX - s.minX > 40) continue
      miniCtx.fillRect(sx(s.minX), sy(s.minZ), Math.max(1, sx(s.maxX) - sx(s.minX)), Math.max(1, sy(s.maxZ) - sy(s.minZ)))
    }
    for (const o of snap.objectives || []) {
      miniCtx.fillStyle = o.owner === 0 ? '#e0b15a' : o.owner === 1 ? '#e23b3b' : '#efeae0'
      miniCtx.font = '700 12px sans-serif'
      miniCtx.fillText(o.id, sx(o.x) - 4, sy(o.z) + 4)
    }
    if (snap.zone) {
      miniCtx.strokeStyle = '#f4f1e8'
      miniCtx.beginPath()
      miniCtx.arc(sx(snap.zone.x), sy(snap.zone.z), 7, 0, Math.PI * 2)
      miniCtx.stroke()
    }
    if (snap.bomb && snap.bomb.state !== 'carried') {
      miniCtx.fillStyle = '#ffb15a'
      miniCtx.fillRect(sx(snap.bomb.x) - 3, sy(snap.bomb.z) - 3, 6, 6)
    }
    for (const p of snap.players) {
      if (!p.alive) continue
      const mine = p.id === snap.you.id
      const ally = snap.mode !== 'ffa' && p.team === snap.you.team
      const near = Math.hypot(p.x - me.x, p.z - me.z) < 18
      if (!mine && !ally && !snap.you?.uav && !near) continue
      miniCtx.fillStyle = mine ? '#f4f1e8' : ally ? '#9cba6a' : '#e23b3b'
      miniCtx.beginPath()
      miniCtx.arc(sx(mine ? me.x : p.x), sy(mine ? me.z : p.z), mine ? 3.5 : 2.5, 0, Math.PI * 2)
      miniCtx.fill()
    }
  }

  function build(next) {
    map = next
    solids = next.solids
    bounds = next.bounds
    world.clear()
    flags = new Map()
    props = new Map()
    const theme = next.theme
    const fogFar = next.large ? Math.max(theme.fogFar, 150) : theme.fogFar
    scene.fog = new THREE.Fog(theme.fog, theme.fogNear, fogFar)
    hemi.color.set(theme.hemiSky)
    hemi.groundColor.set(theme.hemiGround)
    hemi.intensity = theme.hemiIntensity
    sun.color.set(theme.sun)
    sun.intensity = theme.sunIntensity
    sun.position.set(theme.sunPos[0], theme.sunPos[1], theme.sunPos[2])
    renderer.toneMappingExposure = theme.exposure
    const span = Math.max(next.bounds.maxX - next.bounds.minX, next.bounds.maxZ - next.bounds.minZ)
    world.add(sky(theme.zenith, theme.horizon, next.large ? Math.max(420, span) : 180))
    if (next.large) {
      camera.far = 900
      camera.updateProjectionMatrix()
    } else if (camera.far !== 240) {
      camera.far = 240
      camera.updateProjectionMatrix()
    }
    const groundMat = mats[theme.ground].clone()
    if (groundMat.map) {
      groundMat.map = groundMat.map.clone()
      groundMat.map.wrapS = groundMat.map.wrapT = THREE.RepeatWrapping
      groundMat.map.repeat.set(28, 28)
      groundMat.map.colorSpace = THREE.SRGBColorSpace
    }
    const groundSize = next.large ? Math.max(260, span + 40) : 220
    if (groundMat.map) groundMat.map.repeat.set(groundSize / 8, groundSize / 8)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(groundSize, groundSize), groundMat)
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    world.add(ground)

    const buckets = {}
    for (const solid of next.solids) {
      if (solid.destructible) {
        const mesh = propMesh(solid)
        mesh.userData.disposeGeo = true
        props.set(solid.id, mesh)
        world.add(mesh)
        continue
      }
      const key = solid.mat || 'concrete'
      buckets[key] = buckets[key] || []
      buckets[key].push(boxGeo(solid))
    }
    for (const [key, geos] of Object.entries(buckets)) {
      const merged = mergeGeometries(geos, false)
      geos.forEach((g) => g.dispose())
      const mesh = new THREE.Mesh(merged, mats[key] || mats.concrete)
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData.disposeGeo = true
      world.add(mesh)
    }
    spectacle = []
    for (const d of next.dressing || []) {
      const mesh = dress(d)
      if (mesh.userData.tick) spectacle.push(mesh)
      world.add(mesh)
    }
    for (const obj of next.objectives) {
      const flag = makeFlag(obj)
      flags.set(obj.id, flag)
      world.add(flag.group)
    }
    siteMarks = []
    for (const site of next.sites || []) {
      const mark = makeSite(site)
      siteMarks.push(mark)
      world.add(mark.group)
    }
    zoneMesh = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 4.7, 28),
      new THREE.MeshBasicMaterial({ color: 0xf4f1e8, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
    )
    zoneMesh.rotation.x = -Math.PI / 2
    zoneMesh.visible = false
    world.add(zoneMesh)
    bombMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.22, 0.55),
      new THREE.MeshStandardMaterial({ color: 0x24180f, emissive: 0xff8a2a, emissiveIntensity: 0.35, roughness: 0.45 }),
    )
    bombMesh.visible = false
    world.add(bombMesh)
    for (const mesh of rockets.values()) mesh.removeFromParent()
    rockets.clear()
    applyQuality(quality)
  }

  function syncBomb() {
    if (!bombMesh) return
    const bomb = snap?.bomb
    const show = snap?.mode === 'snd' && bomb && bomb.state !== 'carried' && bomb.state !== 'defused' && bomb.state !== 'exploded'
    bombMesh.visible = !!show
    if (!show) return
    bombMesh.position.set(bomb.x, (bomb.y || 0.3), bomb.z)
    bombMesh.material.emissiveIntensity = bomb.state === 'planted' ? 0.9 : 0.25
  }

  function syncRockets() {
    const list = snap?.projectiles || []
    const seen = new Set()
    for (const rocket of list) {
      seen.add(rocket.id)
      let mesh = rockets.get(rocket.id)
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 6, 5),
          new THREE.MeshBasicMaterial({ color: 0xffb15a }),
        )
        world.add(mesh)
        rockets.set(rocket.id, mesh)
      }
      mesh.position.set(rocket.x, rocket.y, rocket.z)
    }
    for (const [id, mesh] of rockets) {
      if (seen.has(id)) continue
      mesh.removeFromParent()
      rockets.delete(id)
    }
  }

  function propMesh(solid) {
    const cx = (solid.minX + solid.maxX) / 2
    const cz = (solid.minZ + solid.maxZ) / 2
    if (solid.kind === 'barrel') {
      const group = new THREE.Group()
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 1, 8), mats.barrel)
      body.position.y = 0.5
      body.castShadow = true
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.355, 0.355, 0.1, 8), mats.hazard)
      band.position.y = 0.72
      group.add(body, band)
      group.position.set(cx, 0, cz)
      return group
    }
    const mesh = new THREE.Mesh(boxGeo(solid), mats.crate)
    mesh.castShadow = true
    mesh.receiveShadow = true
    return mesh
  }

  function dress(d) {
    if (d.type === 'road' || d.type === 'stripe') {
      const mat = d.type === 'stripe' ? mats.paint : mats.asphalt
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.d), mat)
      mesh.rotation.x = -Math.PI / 2
      mesh.position.set(d.x, d.type === 'stripe' ? 0.045 : 0.03, d.z)
      mesh.receiveShadow = true
      return mesh
    }
    if (d.type === 'lamp') {
      const group = new THREE.Group()
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 4.2, 5), mats.metal)
      pole.position.set(d.x, 2.1, d.z)
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.22), mats.lamp)
      head.position.set(d.x, 4.15, d.z)
      group.add(pole, head)
      return group
    }
    if (d.type === 'palm') {
      const s = d.s || 1
      const group = new THREE.Group()
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1 * s, 0.16 * s, 2.3 * s, 5), mats.wood)
      trunk.position.set(d.x, 1.15 * s, d.z)
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.85 * s, 6, 5), mats.leaf)
      top.position.set(d.x, 2.35 * s, d.z)
      top.scale.y = 0.7
      group.add(trunk, top)
      return group
    }
    if (d.type === 'rock') {
      const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55 * (d.s || 1), 0), mats.adobe)
      mesh.scale.y = 0.55
      mesh.position.set(d.x, 0.25 * (d.s || 1), d.z)
      mesh.castShadow = true
      return mesh
    }
    if (d.type === 'awning') {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(d.w, 0.08, d.d), mats.hazard)
      mesh.position.set(d.x, 2.4, d.z)
      return mesh
    }
    if (d.type === 'pine') {
      const s = d.s || 1
      const group = new THREE.Group()
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * s, 0.14 * s, 1.1 * s, 5), mats.wood)
      trunk.position.set(d.x, 0.55 * s, d.z)
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.7 * s, 2.1 * s, 6), mats.pine)
      cone.position.set(d.x, 1.7 * s, d.z)
      group.add(trunk, cone)
      return group
    }
    if (d.type === 'drift') {
      const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45 * (d.s || 1), 0), mats.snow)
      mesh.scale.y = 0.45
      mesh.position.set(d.x, 0.15, d.z)
      return mesh
    }
    if (d.type === 'water') {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.d), mats.water)
      mesh.rotation.x = -Math.PI / 2
      mesh.position.set(d.x, 0.02, d.z)
      return mesh
    }
    if (d.type === 'crane') {
      const group = new THREE.Group()
      const mast = new THREE.Mesh(new THREE.BoxGeometry(0.28, 7, 0.28), mats.rust)
      mast.position.set(d.x, 3.5, d.z)
      const arm = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.18, 0.18), mats.hazard)
      arm.position.set(d.x + 2.2, 6.8, d.z)
      group.add(mast, arm)
      return group
    }
    if (d.type === 'mat') {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.d), mats.canvas)
      mesh.rotation.x = -Math.PI / 2
      mesh.position.set(d.x, d.y || 0.04, d.z)
      return mesh
    }
    if (d.type === 'screen') {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.h), mats.screen)
      mesh.position.set(d.x, d.y || 3, d.z)
      return mesh
    }
    if (d.type === 'truss') {
      const group = new THREE.Group()
      const span = d.w || 16
      const y = d.y || 7
      const bar = new THREE.Mesh(new THREE.BoxGeometry(span, 0.18, 0.18), mats.metal)
      bar.position.set(d.x, y, d.z)
      group.add(bar)
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, y, 0.16), mats.metal)
        leg.position.set(d.x + side * (span * 0.42), y / 2, d.z)
        group.add(leg)
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 0.35), mats.lamp)
        lamp.position.set(d.x + side * (span * 0.28), y - 0.2, d.z)
        group.add(lamp)
      }
      const mid = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.2, 0.45), mats.lamp)
      mid.position.set(d.x, y - 0.25, d.z)
      group.add(mid)
      return group
    }
    if (d.type === 'pyro') {
      const group = new THREE.Group()
      const jet = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.5, 6), mats.flame.clone())
      jet.position.set(d.x, 1.5, d.z)
      group.add(jet)
      group.userData.tick = (t) => {
        const k = 0.65 + Math.sin(t * 9 + d.x) * 0.35
        jet.scale.set(0.7 + k * 0.5, 0.4 + k, 0.7 + k * 0.5)
        jet.position.y = 1.1 + k * 0.7
        jet.material.opacity = 0.45 + k * 0.45
      }
      return group
    }
    if (d.type === 'confetti') {
      const n = Math.min(48, d.n || 32)
      const flake = mats.confetti.clone()
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.16, 0.1), flake, n)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.frustumCulled = false
      const seeds = []
      const dummy = new THREE.Object3D()
      const color = new THREE.Color()
      const palette = [0xf2d48a, 0xe23b4a, 0xf4f1e8, 0xc9843a]
      for (let i = 0; i < n; i++) {
        seeds.push({
          x: d.x + (Math.random() - 0.5) * 16,
          z: d.z + (Math.random() - 0.5) * 14,
          y: (d.y || 5) + Math.random() * 3,
          p: Math.random() * Math.PI * 2,
          s: 0.6 + Math.random(),
        })
        mesh.setColorAt(i, color.setHex(palette[i % palette.length]))
      }
      mesh.userData.tick = (t) => {
        for (let i = 0; i < n; i++) {
          const s = seeds[i]
          dummy.position.set(s.x + Math.sin(t * 0.7 + s.p) * 0.4, s.y + ((t * s.s + s.p) % 4) - 2, s.z)
          dummy.rotation.set(t + s.p, t * 0.4, 0)
          dummy.scale.setScalar(s.s)
          dummy.updateMatrix()
          mesh.setMatrixAt(i, dummy.matrix)
        }
        mesh.instanceMatrix.needsUpdate = true
      }
      return mesh
    }
    if (d.type === 'crowd') {
      const cols = d.cols || 8
      const rows = d.rows || 2
      const n = cols * rows
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.62, 0.28), mats.seat, n)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.frustumCulled = false
      const dummy = new THREE.Object3D()
      const color = new THREE.Color()
      const palette = [0x6d2430, 0xc9843a, 0x241820, 0x8a3a48, 0xd7c39a, 0x3a2a34]
      let i = 0
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          dummy.position.set(d.x + c * (d.sx || 2), (d.y || 0) + 0.45, d.z + r * (d.sz || 1.4))
          dummy.rotation.set(0, 0, 0)
          dummy.scale.set(1, 0.85 + ((c * 3 + r) % 5) * 0.05, 1)
          dummy.updateMatrix()
          mesh.setMatrixAt(i, dummy.matrix)
          mesh.setColorAt(i, color.setHex(palette[(c + r * 2) % palette.length]))
          i++
        }
      }
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      return mesh
    }
    return new THREE.Group()
  }

  function applyQuality(next) {
    quality = next
    const presenting = renderer.xr.isPresenting
    const phone = touch.on && !presenting
    let pr = next === 'high' ? 1.5 : next === 'low' ? 1 : 1.2
    if (phone) pr = next === 'high' ? 1 : next === 'low' ? 0.7 : 0.85
    if (!presenting) renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pr))
    const shadows = next !== 'low' && !presenting && !(phone && next !== 'high') && !map?.large
    renderer.shadowMap.enabled = shadows
    sun.castShadow = shadows
    const size = phone ? 512 : next === 'high' ? 2048 : 1024
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size)
      sun.shadow.map?.dispose()
      sun.shadow.map = null
    }
    renderer.xr.setFramebufferScaleFactor(next === 'high' ? 1 : next === 'low' ? 0.7 : 0.85)
    world.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = shadows && obj.receiveShadow !== false
        obj.receiveShadow = shadows
      }
    })
  }

  async function enterXR() {
    if (!navigator.xr) throw new Error('WebXR is not available in this browser.')
    if (emu?.devui) emu.devui.devUIContainer.style.display = 'block'
    const attempts = [
      { space: 'local-floor', session: { requiredFeatures: ['local-floor'] } },
      { space: 'local', session: { optionalFeatures: ['local'] } },
    ]
    let session = null
    let error = null
    for (const attempt of attempts) {
      try {
        renderer.xr.setReferenceSpaceType(attempt.space)
        session = await navigator.xr.requestSession('immersive-vr', attempt.session)
        await renderer.xr.setSession(session)
        break
      } catch (err) {
        error = err
        session = null
      }
    }
    if (!session) throw error || new Error('Could not start an immersive VR session.')
    vrTurn = yaw
    try {
      const rates = session.supportedFrameRates ? [...session.supportedFrameRates] : []
      if (rates.includes(72)) await session.updateTargetFrameRate(72)
    } catch { /* frame-rate hint is optional */ }
    try { renderer.xr.setFoveation(0.5) } catch { /* not on every runtime */ }
    applyQuality(quality === 'high' ? 'medium' : quality)
    document.exitPointerLock?.()
    session.addEventListener('end', () => {
      vrHud.mesh.visible = false
      for (const ctrl of controllers) ctrl.getObjectByName('laser').visible = false
      if (vrGunMounted) vrGun.removeFromParent()
      vrGunMounted = false
      applyQuality(quality)
      ui.onXR?.(false)
    })
    ui.onXR?.(true)
  }

  function mountVrGun(id) {
    const presenting = renderer.xr.isPresenting
    const right = hand('right')
    for (const ctrl of controllers) {
      const laser = ctrl.getObjectByName('laser')
      if (laser) laser.visible = presenting && ctrl === right
    }
    if (!presenting || !right) return
    if (!vrGunMounted || vrGun.userData.id !== id) {
      vrGun.clear()
      vrGun.add(makeGun(id, 1))
      vrGun.userData.id = id
      vrGun.position.set(0, -0.02, -0.05)
      right.add(vrGun)
      vrGunMounted = true
    }
  }

  function hand(which) {
    return controllers.find((ctrl) => ctrl.userData.hand === which) || null
  }

  function xrPads() {
    const pads = { left: null, right: null }
    const session = renderer.xr.getSession()
    if (!session) return pads
    for (const source of session.inputSources) {
      if (source.handedness === 'left' || source.handedness === 'right') pads[source.handedness] = source.gamepad
    }
    return pads
  }

  function xrAds() {
    return held(xrPads().right, 1)
  }

  function held(gp, index) {
    const button = gp?.buttons?.[index]
    return !!(button && (button.pressed || button.value > 0.55))
  }

  function edge(gp, index, id) {
    const down = held(gp, index)
    const was = !!xrEdges[id]
    xrEdges[id] = down
    return down && !was
  }

  function pulse(which, strength, ms) {
    const session = renderer.xr.getSession()
    if (!session) return
    for (const source of session.inputSources) {
      if (which && source.handedness !== which) continue
      const haptic = source.gamepad?.hapticActuators?.[0]
      haptic?.pulse?.(strength, ms)
    }
  }

  function ensureGun(id) {
    if (viewmodel.userData.id === id) return
    viewmodel.clear()
    const gun = makeGun(id, 1)
    const muzzle = new THREE.Object3D()
    muzzle.position.copy(gun.userData.muzzle || new THREE.Vector3(0, 0.02, -0.55))
    gun.add(muzzle)
    viewmodel.add(gun)
    viewmodel.userData.id = id
    viewmodel.userData.muzzle = muzzle
  }

  function watchWeapon() {
    const id = snap?.you?.weapon
    if (id) ensureGun(id)
  }

  renderer.setAnimationLoop((time) => {
    const now = performance.now()
    const dt = Math.min(0.05, (now - lastXR) / 1000 || 0)
    lastXR = now
    if (emu?.devui && (renderer.xr.isPresenting || emu.devui.devUIContainer.style.display !== 'none')) emu.devui.render(time)
    watchWeapon()
    step(dt)
    renderer.render(scene, camera)
    fpsFrames++
    fpsTime += dt
    if (fpsTime > 0.4) {
      const el = document.getElementById('fps')
      if (el) el.textContent = String(Math.round(fpsFrames / fpsTime))
      fpsFrames = 0
      fpsTime = 0
    }
  })

  return {
    ingest,
    enterXR,
    setQuality(next) { applyQuality(next) },
    setSens(value) { sens = value },
    setInvert(value) { invertY = !!value },
    setTurn(mode) { turnMode = mode },
    setPaused(value) {
      paused = value
      if (!value) return
      ui.send?.({
        f: 0, b: 0, l: 0, r: 0, jump: 0, sprint: 0, crouch: crouchOn ? 1 : 0, ads: 0,
        fire: 0, fireDown: 0, reload: 0, grenade: 0, slot: 0, use: 0, slide: 0,
        yaw, pitch, moveYaw: yaw, ox: 0, oy: eyeHeight(false), oz: 0, seq: ++seq,
      })
    },
    paused: () => paused,
    phase: () => phase,
    toMenu() {
      phase = 'menu'
      snap = null
      pending.length = 0
      buffer.length = 0
      for (const [id, actor] of actors) {
        cast.remove(actor.group)
        actors.delete(id)
      }
      build(cloneMap('harbor'))
    },
    debugState: () => ({
      phase,
      mode: snap?.mode || null,
      map: map?.id || null,
      me: { x: me.x, y: me.y, z: me.z, yaw, pitch },
      you: snap?.you || null,
      players: snap?.players || [],
      scores: snap?.scores || [0, 0],
      presenting: renderer.xr.isPresenting,
      xr: !!navigator.xr,
      emulated: !!emu,
    }),
    emulated: () => !!emu,
  }

  function installTouch() {
    const stick = document.getElementById('stick')
    const look = document.getElementById('look')
    const nub = document.getElementById('nub')
    if (!stick || !look) return
    let sid = null
    const origin = { x: 0, y: 0 }
    const max = 54
    stick.addEventListener('pointerdown', (event) => {
      sid = event.pointerId
      stick.setPointerCapture?.(event.pointerId)
      origin.x = event.clientX
      origin.y = event.clientY
      event.preventDefault()
    })
    stick.addEventListener('pointermove', (event) => {
      if (event.pointerId !== sid) return
      touch.x = clamp((event.clientX - origin.x) / max, -1, 1)
      touch.y = clamp((event.clientY - origin.y) / max, -1, 1)
      if (nub) nub.style.transform = `translate(${touch.x * 26}px, ${touch.y * 26}px)`
    })
    const endStick = (event) => {
      if (event.pointerId !== sid) return
      sid = null
      touch.x = 0
      touch.y = 0
      if (nub) nub.style.transform = 'translate(0,0)'
    }
    stick.addEventListener('pointerup', endStick)
    stick.addEventListener('pointercancel', endStick)

    const lookPointers = new Map()
    const lookControl = (target) => !!target?.closest?.('#stick, #touch-buttons, #full, #ptt, #voice, button, a, input, select, textarea, label')
    const beginLook = (event) => {
      if (!touch.on || renderer.xr.isPresenting) return
      if (event.pointerType === 'mouse' && event.button !== 0) return
      if (lookControl(event.target)) return
      if (event.clientX < window.innerWidth * 0.42) return
      lookPointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      event.target?.setPointerCapture?.(event.pointerId)
      event.preventDefault()
    }
    const moveLook = (event) => {
      const last = lookPointers.get(event.pointerId)
      if (!last) return
      const scale = Math.max(0.001, sens) * 2.8
      const dx = event.clientX - last.x
      const dy = event.clientY - last.y
      yaw -= dx * scale
      pitch = clamp(pitch + (invertY ? dy : -dy) * scale, -1.3, 1.3)
      last.x = event.clientX
      last.y = event.clientY
      event.preventDefault()
    }
    const endLook = (event) => { lookPointers.delete(event.pointerId) }
    window.addEventListener('pointerdown', beginLook, { capture: true, passive: false })
    window.addEventListener('pointermove', moveLook, { capture: true, passive: false })
    window.addEventListener('pointerup', endLook, { capture: true })
    window.addEventListener('pointercancel', endLook, { capture: true })
    look.addEventListener('touchmove', (event) => { if (lookPointers.size) event.preventDefault() }, { passive: false })

    const holds = new Map()
    const press = (act, down) => {
      if (act === 'fire') {
        touch.fire = down
        if (down) touch.fireEdge = true
      }
      if (act === 'ads') touch.ads = down
      if (act === 'use') touch.use = down
      if (act === 'mic') {
        touch.mic = down
        ui.onTalk?.(down)
      }
      if (!down) return
      if (act === 'jump') touch.jump = true
      if (act === 'reload') touch.reload = true
      if (act === 'grenade') touch.grenade = true
      if (act === 'sprint') touch.sprint = !touch.sprint
      if (act === 'crouch') {
        if (touch.sprint || Math.hypot(touch.x, touch.y) > 0.7) edges.slide = true
        crouchOn = !crouchOn
      }
    }
    document.getElementById('touch-buttons')?.addEventListener('pointerdown', (event) => {
      const button = event.target.closest('button')
      const act = button?.dataset.act
      if (!act) return
      event.preventDefault()
      event.stopPropagation()
      button.setPointerCapture?.(event.pointerId)
      holds.set(event.pointerId, act)
      press(act, true)
      button.classList.toggle('on', act === 'sprint' ? touch.sprint : act === 'crouch' ? crouchOn : true)
    })
    window.addEventListener('pointerup', (event) => {
      const act = holds.get(event.pointerId)
      if (!act) return
      holds.delete(event.pointerId)
      press(act, false)
      const button = document.querySelector(`#touch-buttons [data-act="${act}"]`)
      if (act === 'fire' || act === 'ads' || act === 'use' || act === 'mic') button?.classList.remove('on')
    })
  }

  function layoutTouch() {
    const el = document.getElementById('touch')
    const rotate = document.getElementById('rotate')
    const show = touch.on && phase !== 'menu' && !renderer.xr.isPresenting
    el?.classList.toggle('hidden', !show)
    const portrait = show && window.innerHeight > window.innerWidth + 30
    rotate?.classList.toggle('hidden', !portrait)
  }

  function makeGun(id, scale) {
    const spec = {
      mk4: [[0, 0, -0.12, 0.05, 0.07, 0.32, 'poly'], [0, 0.02, -0.4, 0.02, 0.02, 0.34, 'metal'], [0, -0.09, -0.08, 0.03, 0.14, 0.05, 'dark'], [0, 0.01, 0.16, 0.04, 0.07, 0.18, 'poly'], [0, 0.055, -0.16, 0.018, 0.03, 0.08, 'dark']],
      viper: [[0, 0, -0.08, 0.05, 0.07, 0.22, 'poly'], [0, 0.02, -0.26, 0.02, 0.02, 0.18, 'metal'], [0, -0.08, -0.04, 0.03, 0.12, 0.04, 'dark'], [0, 0, 0.08, 0.045, 0.06, 0.1, 'poly']],
      longshot: [[0, 0, -0.05, 0.04, 0.06, 0.42, 'poly'], [0, 0.02, -0.42, 0.016, 0.016, 0.46, 'metal'], [0, 0.07, -0.08, 0.03, 0.04, 0.16, 'dark'], [0, -0.02, 0.22, 0.035, 0.06, 0.16, 'wood'], [0, -0.08, 0.02, 0.028, 0.1, 0.04, 'dark']],
      breacher: [[0, 0, -0.08, 0.06, 0.07, 0.28, 'wood'], [0, 0.02, -0.28, 0.03, 0.03, 0.22, 'metal'], [0, -0.02, 0.02, 0.055, 0.05, 0.12, 'dark'], [0, -0.08, 0.08, 0.03, 0.1, 0.04, 'poly']],
      saw: [[0, 0, -0.16, 0.07, 0.09, 0.42, 'poly'], [0, 0.03, -0.48, 0.025, 0.025, 0.28, 'metal'], [0, -0.08, 0.02, 0.045, 0.1, 0.16, 'dark'], [0.06, -0.02, -0.05, 0.08, 0.06, 0.22, 'poly']],
      kestrel: [[0, 0, -0.1, 0.045, 0.06, 0.36, 'poly'], [0, 0.02, -0.4, 0.018, 0.018, 0.32, 'metal'], [0, 0.07, -0.12, 0.028, 0.035, 0.14, 'dark'], [0, -0.08, 0.02, 0.03, 0.11, 0.045, 'wood']],
      pike: [[0, 0, -0.12, 0.08, 0.08, 0.34, 'dark'], [0, 0.02, -0.38, 0.045, 0.045, 0.28, 'metal'], [0, -0.08, 0.04, 0.04, 0.1, 0.08, 'poly'], [0, 0.06, -0.2, 0.03, 0.04, 0.1, 'hazard']],
      sidearm: [[0, 0, -0.04, 0.035, 0.06, 0.14, 'poly'], [0, 0.015, -0.14, 0.016, 0.016, 0.1, 'metal'], [0, -0.06, 0.01, 0.028, 0.09, 0.035, 'dark']],
    }
    const group = new THREE.Group()
    let muzzleZ = -0.2
    for (const [x, y, z, w, h, d, mat] of spec[id] || spec.mk4) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), gunMat[mat] || gunMat.poly)
      mesh.position.set(x, y, z)
      group.add(mesh)
      muzzleZ = Math.min(muzzleZ, z - d / 2)
    }
    group.userData.muzzle = new THREE.Vector3(0, 0.02, muzzleZ)
    group.scale.setScalar(scale)
    return group
  }
}

function blankBody() {
  return {
    x: 0, y: 8, z: 18, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
    crouch: false, grounded: true, coyote: 0, slide: 0, slideX: 1, slideZ: 0, speedMul: 1,
  }
}

function copyBody(target, source) {
  target.x = source.x; target.y = source.y; target.z = source.z
  target.vx = source.vx; target.vy = source.vy; target.vz = source.vz
  target.grounded = source.grounded
  target.crouch = source.crouch
  target.coyote = source.coyote
  target.slide = source.slide || 0
  target.slideX = source.slideX || 0
  target.slideZ = source.slideZ || 0
}

function makeSoldier(color, team) {
  const cloth = new THREE.MeshStandardMaterial({ color, roughness: 0.82 })
  const teamMat = new THREE.MeshStandardMaterial({ color: TEAMS[team]?.color || color, roughness: 0.6 })
  const gear = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.55, metalness: 0.25 })
  const skin = new THREE.MeshStandardMaterial({ color: 0xc49a78, roughness: 0.7 })
  const visor = new THREE.MeshStandardMaterial({ color: 0x101814, roughness: 0.15, metalness: 0.6 })
  const group = new THREE.Group()
  const upper = new THREE.Group()
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 0.24), cloth)
  torso.position.y = 1.18
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.08, 0.26), teamMat)
  stripe.position.set(0, 1.28, 0)
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.22), skin)
  head.position.y = 1.58
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.26), gear)
  helmet.position.y = 1.68
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.04), visor)
  glass.position.set(0, 1.58, 0.12)
  const armL = limb(-0.3, 1.38, 0.05, 0.1, 0.42, 0.1, cloth)
  const armR = limb(0.3, 1.38, 0.05, 0.1, 0.42, 0.1, cloth)
  upper.add(torso, stripe, head, helmet, glass, armL, armR)
  const legL = limb(-0.1, 0.86, 0, 0.12, 0.78, 0.12, gear)
  const legR = limb(0.1, 0.86, 0, 0.12, 0.78, 0.12, gear)
  const gun = new THREE.Group()
  gun.position.set(0.16, 1.12, 0.22)
  upper.add(gun)
  const labelMat = new THREE.SpriteMaterial({ transparent: true, depthTest: true })
  const label = new THREE.Sprite(labelMat)
  label.position.y = 2.08
  label.scale.set(1.3, 0.32, 1)
  group.add(upper, legL, legR, label)
  return { group, upper, legL, legR, armL, gun, cloth, teamMat, label, color, name: '', weaponId: '', phase: 0 }
}

function limb(x, y, z, w, h, d, mat) {
  const pivot = new THREE.Group()
  pivot.position.set(x, y, z)
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  mesh.position.y = -h / 2
  pivot.add(mesh)
  return pivot
}

function makeFlag(obj) {
  const group = new THREE.Group()
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6),
    new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.6, roughness: 0.4 }),
  )
  const y = obj.y || 0
  pole.position.set(obj.x, y + 1.2, obj.z)
  const cloth = new THREE.MeshStandardMaterial({ color: 0xd9d3c7, emissive: 0x222222, roughness: 0.5 })
  const clothMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.45), cloth)
  clothMesh.position.set(obj.x + 0.4, y + 2.1, obj.z)
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(3.6, 4.05, 28),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, side: THREE.DoubleSide }),
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.set(obj.x, y + 0.05, obj.z)
  group.add(pole, clothMesh, ring)
  return { group, cloth, clothMesh }
}

function makeSite(site) {
  const group = new THREE.Group()
  const y = site.y || 0
  const ring = new THREE.Mesh(
    new THREE.RingGeometry((site.r || 3.2) - 0.18, site.r || 3.2, 28),
    new THREE.MeshBasicMaterial({ color: 0xffb15a, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.set(site.x, y + 0.06, site.z)
  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 1.4, 5),
    new THREE.MeshStandardMaterial({ color: 0x24180f, roughness: 0.5, metalness: 0.4 }),
  )
  post.position.set(site.x, y + 0.7, site.z)
  group.add(ring, post)
  return { group }
}

function makeVrHud() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false })
  mat.fog = false
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.26), mat)
  mesh.position.set(0, -0.26, -0.85)
  mesh.renderOrder = 20
  return {
    mesh,
    draw(snap) {
      if (!snap?.you) return
      ctx.clearRect(0, 0, 512, 256)
      ctx.fillStyle = 'rgba(8,10,8,0.72)'
      ctx.fillRect(0, 0, 512, 256)
      ctx.strokeStyle = '#e0b15a'
      ctx.strokeRect(8, 8, 496, 240)
      ctx.fillStyle = '#f4f1e8'
      ctx.font = '600 42px sans-serif'
      const you = snap.you
      ctx.fillText(`${you.mag}  /  ${you.reserve}`, 28, 78)
      ctx.font = '500 24px sans-serif'
      ctx.fillStyle = '#e0b15a'
      ctx.fillText((WEAPONS[you.weapon] || WEAPONS.mk4).name, 28, 118)
      ctx.fillStyle = you.hp < 35 ? '#e23b3b' : '#d7d2c6'
      ctx.fillText(`HP ${you.hp}`, 28, 168)
      ctx.fillText(`FRAG ${you.grenades}`, 220, 168)
      ctx.fillText(snap.you?.talking ? 'MIC LIVE' : 'R-STICK MIC', 300, 214)
      const score = snap.mode === 'ffa' ? `K ${you.kills}` : `${Math.floor(snap.scores[0])}  -  ${Math.floor(snap.scores[1])}`
      ctx.fillStyle = '#f4f1e8'
      ctx.fillText(score, 28, 214)
      tex.needsUpdate = true
    },
  }
}

function sky(zenith, horizon, radius = 180) {
  const geo = new THREE.SphereGeometry(radius, 16, 10)
  const colors = []
  const pos = geo.attributes.position
  const c0 = new THREE.Color(horizon)
  const c1 = new THREE.Color(zenith)
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / radius
    const t = clamp(y * 0.5 + 0.5, 0, 1)
    const c = c0.clone().lerp(c1, t * t)
    colors.push(c.r, c.g, c.b)
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.renderOrder = 2
  return mesh
}

function boxGeo(solid) {
  const w = solid.maxX - solid.minX
  const h = solid.maxY - solid.minY
  const d = solid.maxZ - solid.minZ
  const geo = new THREE.BoxGeometry(w, h, d)
  const uv = geo.attributes.uv
  const span = Math.max(w, d)
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * span * 0.42, uv.getY(i) * h * 0.42)
  geo.translate((solid.minX + solid.maxX) / 2, (solid.minY + solid.maxY) / 2, (solid.minZ + solid.maxZ) / 2)
  return geo
}

function createMaterials() {
  const maps = {
    concrete: texConcrete(),
    facade: texFacade(),
    adobe: texAdobe(),
    metal: texMetal(),
    crate: texWood(),
    sandbag: texFabric(),
    asphalt: texAsphalt(),
    sand: texSand(),
  }
  const mats = {}
  const common = (map, extra) => new THREE.MeshStandardMaterial({ map, roughness: 0.86, metalness: 0.04, ...extra })
  mats.concrete = common(maps.concrete, { color: 0xffffff, roughness: 0.82 })
  mats.facade = common(maps.facade, { color: 0xffffff, roughness: 0.7, metalness: 0.08, emissive: 0xfff1d2, emissiveMap: maps.facade, emissiveIntensity: 0.35 })
  mats.adobe = common(maps.adobe, { color: 0xffffff, roughness: 0.9 })
  mats.metal = common(maps.metal, { color: 0xffffff, roughness: 0.4, metalness: 0.62 })
  mats.crate = common(maps.crate, { color: 0xffffff, roughness: 0.78 })
  mats.sandbag = common(maps.sandbag, { color: 0xffffff, roughness: 0.95 })
  mats.asphalt = common(maps.asphalt, { color: 0xffffff, roughness: 0.9 })
  mats.sand = common(maps.sand, { color: 0xd7bf86, roughness: 1 })
  mats.snow = common(texSnow(), { color: 0xffffff, roughness: 0.96 })
  mats.ice = common(texIce(), { color: 0xffffff, roughness: 0.22, metalness: 0.18 })
  mats.pier = common(texPier(), { color: 0xffffff, roughness: 0.86, metalness: 0.12 })
  mats.container = common(texContainer(), { color: 0xffffff, roughness: 0.55, metalness: 0.4 })
  mats.rust = common(texRust(), { color: 0xffffff, roughness: 0.82, metalness: 0.28 })
  mats.pine = new THREE.MeshStandardMaterial({ color: 0x2c5a38, roughness: 0.9 })
  mats.water = new THREE.MeshStandardMaterial({ color: 0x1c4c56, roughness: 0.18, metalness: 0.45, transparent: true, opacity: 0.86 })
  mats.barrel = new THREE.MeshStandardMaterial({ color: 0x8d3a28, roughness: 0.45, metalness: 0.55 })
  mats.hazard = new THREE.MeshStandardMaterial({ color: 0xd6a423, roughness: 0.5, metalness: 0.3 })
  mats.wood = new THREE.MeshStandardMaterial({ color: 0x6a4a30, roughness: 0.8 })
  mats.leaf = new THREE.MeshStandardMaterial({ color: 0x6e8a3a, roughness: 0.9 })
  mats.lamp = new THREE.MeshStandardMaterial({ color: 0xffe1a8, emissive: 0xffc56a, emissiveIntensity: 0.8, roughness: 0.4 })
  mats.paint = new THREE.MeshBasicMaterial({ color: 0xf2f0ea })
  mats.canvas = common(texCanvas(), { color: 0xffffff, roughness: 0.9 })
  mats.deck = common(texDeck(), { color: 0xffffff, roughness: 0.84, metalness: 0.08 })
  mats.rope = new THREE.MeshStandardMaterial({ color: 0xe8d7a8, roughness: 0.55, metalness: 0.15 })
  mats.seat = new THREE.MeshStandardMaterial({ color: 0x4a2030, roughness: 0.9 })
  mats.screen = new THREE.MeshBasicMaterial({ map: texScreen(), side: THREE.DoubleSide, toneMapped: false })
  mats.flame = new THREE.MeshBasicMaterial({ color: 0xff7a32, transparent: true, opacity: 0.9, depthWrite: false })
  mats.confetti = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  for (const mat of Object.values(mats)) {
    if (mat.map) {
      mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping
      mat.map.colorSpace = THREE.SRGBColorSpace
      mat.map.anisotropy = 4
    }
  }
  return mats
}

function noise(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return n - Math.floor(n)
}
function fbm(x, y) {
  return noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.15
}
function canvasTex(draw) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  draw(g, c)
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}
function texConcrete() {
  return canvasTex((g) => {
    g.fillStyle = '#b9b6ae'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 1800; i++) {
      const v = 90 + Math.random() * 50
      g.fillStyle = `rgba(${v},${v},${v - 6},0.18)`
      g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2)
    }
    g.strokeStyle = 'rgba(40,40,40,0.25)'
    g.strokeRect(8, 8, 240, 240)
  })
}
function texFacade() {
  return canvasTex((g) => {
    g.fillStyle = '#5d646c'
    g.fillRect(0, 0, 256, 256)
    for (let y = 18; y < 250; y += 36) {
      for (let x = 14; x < 250; x += 28) {
        const lit = noise(x, y) > 0.55
        g.fillStyle = lit ? (noise(y, x) > 0.5 ? '#f0c27a' : '#9fd0d8') : '#1c242c'
        g.fillRect(x, y, 16, 22)
      }
    }
  })
}
function texAdobe() {
  return canvasTex((g) => {
    g.fillStyle = '#c9a06a'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 700; i++) {
      const v = 150 + Math.random() * 70
      g.fillStyle = `rgba(${v},${v * 0.72},${v * 0.4},0.16)`
      g.fillRect(Math.random() * 256, Math.random() * 256, 10, 6)
    }
    g.strokeStyle = 'rgba(90,55,25,0.35)'
    g.strokeRect(6, 6, 244, 244)
  })
}
function texMetal() {
  return canvasTex((g) => {
    g.fillStyle = '#8e989e'
    g.fillRect(0, 0, 256, 256)
    for (let x = 0; x < 256; x += 8) {
      g.fillStyle = x % 16 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)'
      g.fillRect(x, 0, 4, 256)
    }
    g.fillStyle = 'rgba(120,50,30,0.15)'
    g.fillRect(0, 180, 256, 40)
  })
}
function texWood() {
  return canvasTex((g) => {
    g.fillStyle = '#9a6a3c'
    g.fillRect(0, 0, 256, 256)
    for (let y = 0; y < 256; y += 22) {
      g.fillStyle = 'rgba(70,40,16,0.28)'
      g.fillRect(0, y, 256, 3)
      g.fillStyle = 'rgba(255,220,170,0.08)'
      g.fillRect(0, y + 8, 256, 8)
    }
  })
}
function texFabric() {
  return canvasTex((g) => {
    g.fillStyle = '#7d7a48'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = 'rgba(40,40,20,0.25)'
      g.beginPath()
      g.moveTo(0, i * 8)
      g.bezierCurveTo(80, i * 8 + 6, 160, i * 8 - 6, 256, i * 8)
      g.stroke()
    }
  })
}
function texAsphalt() {
  return canvasTex((g) => {
    g.fillStyle = '#5c646a'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(255,255,255,${Math.random() * 0.15})`
      g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5)
    }
  })
}
function texSnow() {
  return canvasTex((g) => {
    g.fillStyle = '#e7eef3'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `rgba(255,255,255,${0.15 + Math.random() * 0.4})`
      g.fillRect(Math.random() * 256, Math.random() * 256, 3, 2)
    }
  })
}
function texIce() {
  return canvasTex((g) => {
    g.fillStyle = '#d5e6f2'
    g.fillRect(0, 0, 256, 256)
    g.strokeStyle = 'rgba(255,255,255,0.45)'
    for (let i = 0; i < 8; i++) {
      g.beginPath()
      g.moveTo(Math.random() * 256, 0)
      g.lineTo(Math.random() * 256, 256)
      g.stroke()
    }
  })
}
function texPier() {
  return canvasTex((g) => {
    g.fillStyle = '#4a554e'
    g.fillRect(0, 0, 256, 256)
    g.strokeStyle = 'rgba(20,24,22,0.45)'
    for (let y = 0; y < 256; y += 32) g.strokeRect(0, y, 256, 32)
  })
}
function texContainer() {
  return canvasTex((g) => {
    g.fillStyle = '#2f6f86'
    g.fillRect(0, 0, 256, 256)
    g.fillStyle = '#d6a423'
    g.fillRect(0, 40, 256, 18)
    g.fillStyle = 'rgba(0,0,0,0.18)'
    for (let x = 0; x < 256; x += 64) g.fillRect(x, 0, 4, 256)
  })
}
function texRust() {
  return canvasTex((g) => {
    g.fillStyle = '#8a4a32'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 400; i++) {
      g.fillStyle = `rgba(60,24,12,${Math.random() * 0.35})`
      g.fillRect(Math.random() * 256, Math.random() * 256, 8, 5)
    }
  })
}
function texCanvas() {
  return canvasTex((g) => {
    g.fillStyle = '#f3efe4'
    g.fillRect(0, 0, 256, 256)
    g.strokeStyle = '#c45a58'
    g.lineWidth = 10
    g.strokeRect(18, 18, 220, 220)
    g.strokeStyle = 'rgba(180,60,70,0.35)'
    g.beginPath()
    g.moveTo(40, 40)
    g.lineTo(216, 216)
    g.moveTo(216, 40)
    g.lineTo(40, 216)
    g.stroke()
  })
}
function texDeck() {
  return canvasTex((g) => {
    g.fillStyle = '#1a171c'
    g.fillRect(0, 0, 256, 256)
    g.strokeStyle = 'rgba(232, 196, 120, 0.18)'
    for (let i = 0; i < 256; i += 32) g.strokeRect(i, 0, 32, 256)
  })
}
function texScreen() {
  return canvasTex((g) => {
    g.fillStyle = '#1a0a12'
    g.fillRect(0, 0, 256, 256)
    const cols = ['#e23b4a', '#f2d48a', '#6d2430', '#f4f1e8']
    for (let i = 0; i < 4; i++) {
      g.fillStyle = cols[i]
      g.fillRect(16 + i * 58, 28, 48, 90)
      g.fillRect(16 + ((i + 1) % 4) * 58, 138, 48, 80)
    }
  })
}
function texSand() {
  return canvasTex((g) => {
    const img = g.createImageData(256, 256)
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const n = fbm(x * 0.03, y * 0.03)
        const i = (y * 256 + x) * 4
        img.data[i] = 190 + n * 50
        img.data[i + 1] = 160 + n * 40
        img.data[i + 2] = 100 + n * 20
        img.data[i + 3] = 255
      }
    }
    g.putImageData(img, 0, 0)
  })
}

function nameTexture(name, color) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const g = c.getContext('2d')
  g.clearRect(0, 0, 256, 64)
  g.font = '700 28px sans-serif'
  g.textAlign = 'center'
  g.fillStyle = 'rgba(0,0,0,0.55)'
  g.fillText(name, 128, 42)
  g.fillStyle = color
  g.fillText(name, 128, 40)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function stick(gp) {
  if (!gp) return [0, 0]
  const x = gp.axes.length >= 4 ? gp.axes[2] : gp.axes[0] || 0
  const y = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] || 0
  return [Math.abs(x) < 0.18 ? 0 : x, Math.abs(y) < 0.18 ? 0 : y]
}

function detectTouch() {
  try {
    if (new URLSearchParams(location.search).get('touch') === '1') return true
  } catch { /* no location in tests */ }
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches
  const noHover = window.matchMedia?.('(hover: none)')?.matches
  return !!coarse || (!!noHover && navigator.maxTouchPoints > 0)
}

function isTyping(event) {
  const tag = event.target?.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

function lerpAngle(a, b, t) {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)) }

async function installEmulator() {
  try {
    if (navigator.xr && await navigator.xr.isSessionSupported('immersive-vr')) return null
  } catch { /* desktop Chrome exposes xr without a headset */ }
  try {
    const { XRDevice, metaQuest3 } = await import('iwer')
    const device = new XRDevice(metaQuest3)
    device.installRuntime({ forceInstall: true })
    device.stereoEnabled = true
    let devui = null
    try {
      const { DevUI } = await import('@iwer/devui')
      devui = new DevUI(device)
      devui.devUIContainer.style.display = 'none'
      document.body.appendChild(devui.devUIContainer)
    } catch (err) {
      console.warn('XR dev UI unavailable', err)
    }
    return { device, devui }
  } catch (err) {
    console.warn('WebXR emulator unavailable', err)
    return null
  }
}
