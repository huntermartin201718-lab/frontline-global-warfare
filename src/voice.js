const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]

export function createVoice({ send, toast }) {
  const peers = new Map()
  const muted = new Set()
  const pendingOffer = new Set()
  let stream = null
  let want = false
  let mode = localStorage.getItem('fl-voice') || 'team'
  let snap = null
  let failed = false
  const ctx = new (window.AudioContext || window.webkitAudioContext)()

  function setMode(next) {
    mode = next === 'prox' || next === 'off' ? next : 'team'
    localStorage.setItem('fl-voice', mode)
    if (mode === 'off') {
      setTalking(false)
      for (const id of [...peers.keys()]) hangup(id)
    }
  }

  async function ensureMic() {
    if (stream) return stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      })
      for (const track of stream.getAudioTracks()) track.enabled = false
      failed = false
      return stream
    } catch (err) {
      if (!failed) {
        failed = true
        toast?.(err?.name === 'NotAllowedError' ? 'Microphone permission blocked' : 'Microphone unavailable')
      }
      return null
    }
  }

  function setTalking(on) {
    const next = !!on && mode !== 'off'
    if (next === want) return
    want = next
    if (stream) for (const track of stream.getAudioTracks()) track.enabled = want
    if (want) {
      ensureMic().then((mic) => {
        if (!mic || !want) return
        for (const track of mic.getAudioTracks()) track.enabled = true
        ctx.resume?.()
        for (const peer of peers.values()) attachLocal(peer)
      })
    }
    send?.({ type: 'voice-state', talking: want })
  }

  function attachLocal(peer) {
    if (!stream || peer.sent) return
    for (const track of stream.getTracks()) peer.pc.addTrack(track, stream)
    peer.sent = true
  }

  function createPc(id) {
    const pc = new RTCPeerConnection({ iceServers: ICE })
    const gain = ctx.createGain()
    gain.gain.value = 0
    gain.connect(ctx.destination)
    const peer = { id, pc, gain, source: null, ice: [], sent: false, making: false }
    pc.onicecandidate = (event) => {
      if (!event.candidate) return
      send?.({ type: 'voice-signal', to: id, kind: 'ice', candidate: event.candidate.toJSON() })
    }
    pc.ontrack = (event) => {
      const remote = event.streams[0] || new MediaStream([event.track])
      if (peer.source) peer.source.disconnect()
      peer.source = ctx.createMediaStreamSource(remote)
      peer.source.connect(gain)
    }
    peers.set(id, peer)
    return peer
  }

  async function flushIce(peer) {
    const queued = peer.ice.splice(0)
    for (const candidate of queued) {
      try { await peer.pc.addIceCandidate(candidate) } catch { /* late candidate */ }
    }
  }

  async function offer(id) {
    if (mode === 'off' || peers.has(id) || pendingOffer.has(id)) return
    pendingOffer.add(id)
    try {
      const mic = await ensureMic()
      if (!mic || peers.has(id)) return
      const peer = createPc(id)
      attachLocal(peer)
      const desc = await peer.pc.createOffer()
      await peer.pc.setLocalDescription(desc)
      send?.({ type: 'voice-signal', to: id, kind: 'offer', sdp: desc.sdp })
    } catch {
      hangup(id)
    } finally {
      pendingOffer.delete(id)
    }
  }

  async function signal(msg) {
    if (!msg?.from || mode === 'off') return
    ctx.resume?.()
    let peer = peers.get(msg.from)
    if (msg.kind === 'offer') {
      if (!peer) peer = createPc(msg.from)
      const mic = await ensureMic()
      if (mic) attachLocal(peer)
      await peer.pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp })
      await flushIce(peer)
      const answer = await peer.pc.createAnswer()
      await peer.pc.setLocalDescription(answer)
      send?.({ type: 'voice-signal', to: msg.from, kind: 'answer', sdp: answer.sdp })
      return
    }
    if (!peer) return
    if (msg.kind === 'answer' && msg.sdp) {
      await peer.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp })
      await flushIce(peer)
      return
    }
    if (msg.kind === 'ice' && msg.candidate) {
      if (!peer.pc.remoteDescription) peer.ice.push(msg.candidate)
      else {
        try { await peer.pc.addIceCandidate(msg.candidate) } catch { /* ignore */ }
      }
    }
  }

  function hangup(id) {
    const peer = peers.get(id)
    if (!peer) return
    try { peer.pc.close() } catch { /* ignore */ }
    try { peer.source?.disconnect() } catch { /* ignore */ }
    peers.delete(id)
  }

  function sync(next) {
    snap = next
    if (!next?.you || mode === 'off' || next.phase === 'waiting') {
      if (mode === 'off' || next?.phase === 'waiting') {
        for (const id of [...peers.keys()]) hangup(id)
      }
      return
    }
    const humans = (next.players || []).filter((p) => !p.bot && p.id !== next.you.id)
    const ranked = humans.map((p) => ({
      p,
      d: Math.hypot(p.x - next.you.x, p.z - next.you.z),
      ally: next.mode === 'ffa' || p.team === next.you.team,
    })).filter((row) => row.ally && row.d < 80)
    ranked.sort((a, b) => a.d - b.d)
    const audible = ranked.slice(0, 8).map((row) => row.p)
    const ids = new Set(audible.map((p) => p.id))
    for (const id of peers.keys()) if (!ids.has(id)) hangup(id)
    for (const other of audible) {
      if (!peers.has(other.id) && String(next.you.id) < String(other.id)) offer(other.id)
    }
    mix()
  }

  function mix() {
    if (!snap?.you) return
    for (const [id, peer] of peers) {
      const other = snap.players.find((p) => p.id === id)
      let value = 0
      if (mode !== 'off' && other && !muted.has(id) && other.talking) {
        const teamGame = snap.mode !== 'ffa'
        const ally = teamGame && other.team === snap.you.team
        const dist = Math.hypot(other.x - snap.you.x, other.z - snap.you.z)
        const prox = Math.max(0, 1 - dist / 22)
        if (mode === 'prox' || !teamGame) value = ally ? Math.max(0.45, prox) : prox
        else value = ally ? 1 : 0
      }
      peer.gain.gain.value = value
    }
  }

  function toggleMute(id) {
    if (muted.has(id)) muted.delete(id)
    else muted.add(id)
    mix()
  }

  return {
    setMode,
    mode: () => mode,
    setTalking,
    talking: () => want,
    signal,
    sync,
    mix,
    toggleMute,
    muted: (id) => muted.has(id),
    resume: () => ctx.resume?.(),
  }
}
