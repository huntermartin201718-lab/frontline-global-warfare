import * as THREE from 'three'

const SPARKS = 80
const DEBRIS = 48
const TRACERS = 24

function pool(count) {
  return Array.from({ length: count }, () => ({
    alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.05,
    r: 1, g: 1, b: 1,
  }))
}

export function createFx(scene) {
  const sparkGeo = new THREE.SphereGeometry(1, 4, 3)
  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })
  const sparks = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARKS)
  sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  sparks.frustumCulled = false
  sparks.count = SPARKS
  scene.add(sparks)

  const debrisGeo = new THREE.BoxGeometry(1, 1, 1)
  const debrisMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 })
  const debris = new THREE.InstancedMesh(debrisGeo, debrisMat, DEBRIS)
  debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  debris.frustumCulled = false
  scene.add(debris)

  const tracerGeo = new THREE.BoxGeometry(1, 1, 1)
  const tracerMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })
  const tracers = new THREE.InstancedMesh(tracerGeo, tracerMat, TRACERS)
  tracers.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  tracers.frustumCulled = false
  scene.add(tracers)

  const sparkPool = pool(SPARKS)
  const debrisPool = pool(DEBRIS)
  const tracerPool = pool(TRACERS)
  const dummy = new THREE.Object3D()
  const color = new THREE.Color()

  const muzzleTex = radial()
  const flashes = []
  for (let i = 0; i < 4; i++) {
    const mat = new THREE.SpriteMaterial({
      map: muzzleTex, color: 0xffe1a3, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    })
    const sprite = new THREE.Sprite(mat)
    sprite.visible = false
    sprite.scale.set(0.45, 0.45, 0.45)
    scene.add(sprite)
    flashes.push({ sprite, life: 0 })
  }

  const flash = new THREE.Mesh(
    new THREE.SphereGeometry(1, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffb15a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  )
  flash.visible = false
  scene.add(flash)
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.2, 0.45, 20),
    new THREE.MeshBasicMaterial({ color: 0xffd7a1, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
  )
  ring.rotation.x = -Math.PI / 2
  ring.visible = false
  scene.add(ring)
  let boom = 0

  const light = new THREE.PointLight(0xff9944, 0, 9, 2)
  light.castShadow = false
  scene.add(light)
  let lightLife = 0

  function spawn(list, pos, vel, life, size, hex) {
    const p = list.find((item) => !item.alive)
    if (!p) return
    color.set(hex)
    p.alive = true
    p.x = pos.x; p.y = pos.y; p.z = pos.z
    p.vx = vel.x; p.vy = vel.y; p.vz = vel.z
    p.life = life
    p.max = life
    p.size = size
    p.r = color.r; p.g = color.g; p.b = color.b
  }

  function write(mesh, list, gravity) {
    for (let i = 0; i < list.length; i++) {
      const p = list[i]
      dummy.position.set(p.x, p.y, p.z)
      const s = p.alive ? p.size * Math.max(0.05, p.life / p.max) : 0
      dummy.scale.setScalar(s)
      dummy.rotation.set(0, 0, 0)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      color.setRGB(p.r, p.g, p.b)
      mesh.setColorAt(i, color)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    return gravity
  }

  return {
    muzzle(pos) {
      const slot = flashes.find((f) => f.life <= 0) || flashes[0]
      slot.life = 0.045
      slot.sprite.visible = true
      slot.sprite.position.copy(pos)
      light.position.copy(pos)
      light.intensity = 6
      lightLife = 0.05
    },
    tracer(a, b, hex = 0xffe7b0) {
      const p = tracerPool.find((item) => !item.alive)
      if (!p) return
      color.set(hex)
      p.alive = true
      p.x = (a.x + b.x) / 2
      p.y = (a.y + b.y) / 2
      p.z = (a.z + b.z) / 2
      p.vx = b.x - a.x
      p.vy = b.y - a.y
      p.vz = b.z - a.z
      p.life = 0.07
      p.max = 0.07
      p.size = 1
      p.r = color.r; p.g = color.g; p.b = color.b
    },
    impact(pos, normal, mat) {
      const hex = mat === 'metal' || mat === 'barrel' ? 0xffd27a : mat === 'wood' || mat === 'crate' ? 0xd7b48a : 0xfff2d8
      const n = normal || { x: 0, y: 1, z: 0 }
      for (let i = 0; i < 7; i++) {
        spawn(sparkPool, pos, {
          x: n.x * 2 + (Math.random() - 0.5) * 3,
          y: Math.random() * 3 + 1,
          z: n.z * 2 + (Math.random() - 0.5) * 3,
        }, 0.18 + Math.random() * 0.15, 0.035 + Math.random() * 0.03, hex)
      }
    },
    explosion(pos) {
      boom = 0.35
      flash.visible = true
      flash.position.copy(pos)
      ring.visible = true
      ring.position.set(pos.x, 0.08, pos.z)
      light.position.copy(pos)
      light.intensity = 14
      lightLife = 0.18
      for (let i = 0; i < 18; i++) {
        const a = Math.random() * Math.PI * 2
        const s = 3 + Math.random() * 7
        spawn(sparkPool, pos, { x: Math.cos(a) * s, y: 2 + Math.random() * 6, z: Math.sin(a) * s }, 0.35, 0.12, 0xff9a3a)
      }
      for (let i = 0; i < 8; i++) {
        spawn(debrisPool, pos, {
          x: (Math.random() - 0.5) * 6,
          y: 3 + Math.random() * 4,
          z: (Math.random() - 0.5) * 6,
        }, 0.7, 0.12, 0x6a5648)
      }
    },
    update(dt) {
      for (const p of sparkPool) {
        if (!p.alive) continue
        p.life -= dt
        if (p.life <= 0) { p.alive = false; continue }
        p.vy -= 8 * dt
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.z += p.vz * dt
      }
      for (const p of debrisPool) {
        if (!p.alive) continue
        p.life -= dt
        if (p.life <= 0) { p.alive = false; continue }
        p.vy -= 12 * dt
        p.x += p.vx * dt
        p.y = Math.max(0.05, p.y + p.vy * dt)
        p.z += p.vz * dt
      }
      for (const p of tracerPool) if (p.alive) {
        p.life -= dt
        if (p.life <= 0) p.alive = false
      }
      write(sparks, sparkPool)
      for (let i = 0; i < debrisPool.length; i++) {
        const p = debrisPool[i]
        dummy.position.set(p.x, p.y, p.z)
        const s = p.alive ? p.size : 0
        dummy.scale.setScalar(s)
        dummy.rotation.set(p.life * 4, p.life * 3, 0)
        dummy.updateMatrix()
        debris.setMatrixAt(i, dummy.matrix)
        color.setRGB(p.r, p.g, p.b)
        debris.setColorAt(i, color)
      }
      debris.instanceMatrix.needsUpdate = true
      if (debris.instanceColor) debris.instanceColor.needsUpdate = true

      for (let i = 0; i < tracerPool.length; i++) {
        const p = tracerPool[i]
        if (!p.alive) {
          dummy.scale.setScalar(0)
          dummy.position.set(0, -10, 0)
          dummy.updateMatrix()
          tracers.setMatrixAt(i, dummy.matrix)
          continue
        }
        dummy.position.set(p.x, p.y, p.z)
        const len = Math.hypot(p.vx, p.vy, p.vz) || 0.1
        dummy.scale.set(0.025, 0.025, len)
        dummy.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz)
        dummy.updateMatrix()
        tracers.setMatrixAt(i, dummy.matrix)
        color.setRGB(p.r, p.g, p.b)
        tracers.setColorAt(i, color)
      }
      tracers.instanceMatrix.needsUpdate = true
      if (tracers.instanceColor) tracers.instanceColor.needsUpdate = true

      for (const f of flashes) {
        if (f.life <= 0) { f.sprite.visible = false; continue }
        f.life -= dt
        f.sprite.visible = f.life > 0
        const s = 0.25 + Math.random() * 0.35
        f.sprite.scale.set(s, s, s)
      }
      if (boom > 0) {
        boom -= dt
        const k = Math.max(0, boom / 0.35)
        flash.scale.setScalar(0.4 + (1 - k) * 4.5)
        flash.material.opacity = k
        ring.scale.setScalar(1 + (1 - k) * 14)
        ring.material.opacity = k * 0.7
        flash.visible = boom > 0
        ring.visible = boom > 0
      }
      if (lightLife > 0) {
        lightLife -= dt
        light.intensity *= 0.82
        if (lightLife <= 0) light.intensity = 0
      }
    },
  }
}

function radial() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 30)
  grd.addColorStop(0, 'rgba(255,255,255,1)')
  grd.addColorStop(0.3, 'rgba(255,220,140,0.8)')
  grd.addColorStop(1, 'rgba(255,140,40,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 64, 64)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}
