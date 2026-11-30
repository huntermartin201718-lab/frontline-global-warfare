export function createAudio() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext
  const ctx = new AudioCtx()
  const master = ctx.createGain()
  master.gain.value = 0.32
  master.connect(ctx.destination)
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1

  function envNoise(duration, freq, q, gainValue, pan = 0) {
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = noise
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = freq
    filter.Q.value = q
    const gain = ctx.createGain()
    const panner = ctx.createStereoPanner()
    gain.gain.setValueAtTime(gainValue, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration)
    panner.pan.value = Math.max(-1, Math.min(1, pan))
    src.connect(filter)
    filter.connect(gain)
    gain.connect(panner)
    panner.connect(master)
    src.start(t)
    src.stop(t + duration + 0.02)
  }

  function thunk(freq, duration, gainValue, pan = 0) {
    const t = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const panner = ctx.createStereoPanner()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, t)
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.35), t + duration)
    gain.gain.setValueAtTime(gainValue, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration)
    panner.pan.value = Math.max(-1, Math.min(1, pan))
    osc.connect(gain)
    gain.connect(panner)
    panner.connect(master)
    osc.start(t)
    osc.stop(t + duration + 0.02)
  }

  const guns = {
    mk4: [1400, 0.11, 0.45, 160],
    viper: [1900, 0.07, 0.32, 210],
    longshot: [520, 0.28, 0.7, 70],
    breacher: [700, 0.2, 0.8, 90],
    sidearm: [1100, 0.09, 0.4, 180],
    saw: [980, 0.09, 0.5, 120],
    kestrel: [760, 0.16, 0.55, 110],
    pike: [240, 0.22, 0.7, 70],
    frag: [180, 0.45, 0.9, 50],
  }

  return {
    resume() { return ctx.resume() },
    setMuted(muted) { master.gain.value = muted ? 0 : 0.32 },
    shot(id, pan = 0) {
      const spec = guns[id] || guns.mk4
      envNoise(spec[1], spec[0], 0.7, spec[2], pan)
      thunk(spec[3], spec[1] * 1.4, spec[2] * 0.45, pan)
    },
    dry() { thunk(140, 0.05, 0.12) },
    reload() { envNoise(0.08, 2200, 4, 0.15); thunk(420, 0.06, 0.08) },
    explode() { envNoise(0.55, 140, 0.4, 0.95); thunk(55, 0.6, 0.7) },
    hit(kill) { thunk(kill ? 220 : 1480, kill ? 0.14 : 0.045, kill ? 0.28 : 0.14) },
    medal() { thunk(520, 0.08, 0.1); thunk(780, 0.12, 0.08) },
    hurt() { envNoise(0.18, 240, 0.6, 0.35) },
    ui() { thunk(660, 0.04, 0.06) },
    capture() { thunk(520, 0.12, 0.12); thunk(780, 0.16, 0.08) },
    foot() { envNoise(0.04, 180, 0.5, 0.05) },
  }
}
