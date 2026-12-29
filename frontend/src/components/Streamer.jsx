import CameraControls from './CameraControls'
import { cameraOptions, adjust, videoProfile, limitEncoder } from '../camera'
import { t } from '../i18n'
import Settings from '../ui/Settings'
import ConfirmAction from '../ui/ConfirmAction'
import React, { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { Camera, CameraOff, Mic, MicOff, Aperture, XCircle, KeyRound, SlidersHorizontal, Scan, Users, Activity, BatteryCharging } from 'lucide-react'

import Detection from './Detection'
import { newest, timeline } from '../activity'
import ActivityPanel from './Activity'
import Classifier from '../classifier.worker?worker'
import { Tool } from './Viewer'
import { monitorMotion } from '../motion'
import { detector } from '../bark'
import { useLastRoom, useWakeLock, onResume, rtcConfig, receiveIce, applyRemote } from '../monitor'

function Streamer({ roomId, passcode, ticket, onExit }) {
  const [, remember] = useLastRoom(true)
  const [code, setCode] = useState(passcode)
  const [warning, setWarning] = useState('')
  const [needsAudio, setNeedsAudio] = useState(false)
  const [restart, setRestart] = useState(0)
  const pending = useRef(new Map())
  useWakeLock(true)
  const [localStream, setLocalStream] = useState(null)
  const [isAudioMuted, setIsAudioMuted] = useState(false)
  const [isVideoMuted, setIsVideoMuted] = useState(false)
  const [facingMode, setFacingMode] = useState('environment') // 'user' | 'environment'
  const [device, setDevice] = useState('')
  const [ptz,setPtz] = useState(false)
  const [options,setOptions] = useState({})
  const [adjustment,setAdjustment] = useState('')
  const [power,setPower] = useState('standard')
  const powerRef = useRef('standard')
  const blackout = useRef(null)
  const darkRef = useRef(false)
  const [busyPower,setBusyPower] = useState(false)
  const track = localStream?.getVideoTracks()[0]

  function report(video) {
    if (!video || video !== localStreamRef.current?.getVideoTracks()[0]) return
    const controls = cameraOptions(video)
    if (controls.frameRate) {
      controls.frameRate.max = Math.min(controls.frameRate.max,videoProfile(powerRef.current).frameRate.max)
      if (controls.frameRate.min >= controls.frameRate.max) delete controls.frameRate
    }
    setOptions(controls)
    if (socketRef.current?.connected) {
      socketRef.current.emit('zoom-range',video.enabled && controls.zoom || {})
      socketRef.current.emit('torch-status',{success:true,on:!!controls.torch?.value,available:!!controls.torch && video.enabled})
    }
  }

  async function change(key,value) {
    const video = localStreamRef.current?.getVideoTracks()[0]
    const ok = await adjust(video,key,value)
    if (video === localStreamRef.current?.getVideoTracks()[0]) {
      setAdjustment(ok ? '' : 'Camera adjustment unavailable.')
      report(video)
    }
    return ok
  }

  async function savePower(mode, dark = false) {
    if (!track || busyPower) return
    setBusyPower(true)
    try {
      const profile = videoProfile(mode)
      if (options.torch?.value && mode === 'minimum') await change('torch',false)
      try { await track.applyConstraints(profile) }
      catch {
        await track.applyConstraints({...profile,frameRate:{ideal:profile.frameRate.ideal}})
      }
      if (track.readyState !== 'live') return
      const senders = [...peerConnections.current.values()].flatMap(pc=>pc.getSenders()).filter(sender=>sender.track===track)
      await Promise.allSettled(senders.map(sender=>limitEncoder(sender,mode)))
      powerRef.current = mode
      setPower(mode)
      report(track)
      setWarning(old=>old==='Camera adjustment unavailable.' ? '' : old)
    } catch { setWarning('Camera adjustment unavailable.'); return }
    finally { setBusyPower(false) }
    if (dark && track.readyState === 'live' && blackout.current && socketRef.current?.connected) {
      panelRef.current?.close()
      blackout.current.showModal()
      darkRef.current = true
    }
  }

  const [status, setStatus] = useState('initializing') // 'initializing' | 'streaming' | 'error'
  const [errorMessage, setErrorMessage] = useState('')
  const [hostSession] = useState(() => crypto.randomUUID())
  const [supervised, setSupervised] = useState(false)
  const [viewersCount, setViewersCount] = useState(0)

  // Noise Tracking State
  const [volume, setVolume] = useState(0)
  const [model, setModel] = useState('Loading…')
  const [score, setScore] = useState(0)
  const meterReading = useRef(null)
  useEffect(() => {
    const state = isAudioMuted || needsAudio ? 'Paused' : model
    meterReading.current = { state, volume:Math.round(volume), score:Math.round(score) }
  }, [model, volume, score, isAudioMuted, needsAudio])
  useEffect(() => {
    if (!viewersCount) return
    const timer = setInterval(() => {
      socketRef.current?.volatile.emit('detection-meter', meterReading.current)
    }, 500)
    return () => clearInterval(timer)
  }, [viewersCount])
  const [panel, setPanel] = useState('')
  const [fill, setFill] = useState(true)
  const [since, setSince] = useState(null)
  const panelRef = useRef(null)
  const key = 'pawwatch:detector'
  const [settings] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) || {} } catch { return {} }
  })
  const [barkThreshold, setBarkThreshold] = useState(settings.barkThreshold ?? 15)
  const [confidence, setConfidence] = useState(settings.confidence ?? 30)
  const [motion, setMotion] = useState('Off')
  const [moving, setMoving] = useState(false)
  const motionRef = useRef('Off')
  function changeSettings({ confidence, barkThreshold, motion }) {
    if (motion !== undefined) setMotion(motion)
    setBarkThreshold(barkThreshold)
    setConfidence(confidence)
  }
  const confidenceRef = useRef(confidence)
  useEffect(() => {
    motionRef.current = motion
    confidenceRef.current = confidence
    if (socketRef.current?.connected) socketRef.current.emit('detection-settings', { confidence, barkThreshold, motion })
    try { localStorage.setItem(key, JSON.stringify({ confidence, barkThreshold })) } catch {}
  }, [confidence, barkThreshold, motion, key])
  const [isBarking, setIsBarking] = useState(false)
  const [activityLogs, setActivityLogs] = useState([])

  const socketRef = useRef(null)
  const localVideoRef = useRef(null)
  const sirenAudioRef = useRef(null)
  const musicRef = useRef(null)
  const lastSiren = useRef(0)
  const [musicOn, setMusicOn] = useState(false)
  
  // Track multiple peer connections: viewerSocketId -> RTCPeerConnection
  const peerConnections = useRef(new Map())
  const localStreamRef = useRef(null)

  // Web Audio Refs
  const audioCtxRef = useRef(null)
  const thresholdRef = useRef(25)

  // Sync threshold ref with slider state
  useEffect(() => {
    thresholdRef.current = barkThreshold
  }, [barkThreshold])

  // Initialize media capturing and socket connections
  useEffect(() => {
    let active = true, ready = false, barking = false
    let retry, resend, recover, worker, stopMotion, motionActive = false
    setMoving(false)
    setModel("Loading…")
    setWarning('')
    setIsBarking(false)
    const restartTracks = () => {
      if (active && !document.hidden && !recover) {
        recover = setTimeout(() => {
          recover = null
          // Give the OS time to unmute a suspended track before reopening it.
          if (!active || document.hidden) return
          const tracks = localStreamRef.current?.getTracks() || []
          if (tracks.some(t => t.readyState === 'ended' || (t.enabled && t.muted))) setRestart(n => n + 1)
        }, 1500)
      }
    }
    const resume = () => {
      if (!active || document.hidden || !localStreamRef.current) return
      const tracks = localStreamRef.current.getTracks()
      if (tracks.some(t => t.readyState === 'ended' || (t.muted && t.enabled))) restartTracks()
      if (!socketRef.current?.connected) socketRef.current?.connect()
      audioCtxRef.current?.resume().catch(() => {})
      localVideoRef.current?.play().catch(() => {})
    }
    const remove = onResume(resume)

    const initialize = async () => {
      try {
        // 1. Get Camera Media stream
        const constraints = {
          video: {
            ...(device ? {deviceId:{exact:device}} : {facingMode}),
            ...(ptz ? {pan:true,tilt:true,zoom:true} : {}),
            ...videoProfile(powerRef.current)
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: false, autoGainControl: false
          }
        }
        let stream
        try { stream = await navigator.mediaDevices.getUserMedia(constraints) }
        catch (error) {
          if (!active) return
          if (ptz && ['NotAllowedError','OverconstrainedError'].includes(error.name)) {
            setPtz(false)
            setAdjustment('Camera adjustment unavailable.')
            return
          }
          if (device && ['NotFoundError','OverconstrainedError'].includes(error.name)) {
            setStatus('error')
            setErrorMessage('Camera adjustment unavailable.')
            return
          }
          if (error.name !== 'OverconstrainedError') throw error
          delete constraints.video.frameRate.max
          stream = await navigator.mediaDevices.getUserMedia(constraints)
        }
        
        if (!active) {
          stream.getTracks().forEach(t => t.stop())
          return
        }

        stream.getAudioTracks()[0].enabled = !isAudioMuted
        stream.getVideoTracks()[0].enabled = !isVideoMuted
        for (const track of stream.getTracks()) {
          track.onended = restartTracks
          track.onmute = () => setTimeout(() => {
            if (active && track.muted && track.enabled) restartTracks()
          }, 4000)
        }
        localStreamRef.current = stream
        setLocalStream(stream)
        
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream
        }

        // 2. Establish Socket signaling connection
        const socket = io({ withCredentials: true })
        socketRef.current = socket

        const create = () => socket.emit('create-room', { hostSession, roomId, passcode, ticket })
        socket.on('connect', create)
        socket.on('session-ended', message => {
          socket.removeAllListeners()
          socket.disconnect()
          stopAllStreams()
          onExit(message)
        })
        socket.on('room-created', data => {
          ready = true
          report(stream.getVideoTracks()[0])
          socket.emit('detection-settings', { confidence: confidenceRef.current, barkThreshold: thresholdRef.current, motion: motionRef.current })
          remember(roomId, data.ticket)
          setCode(data.passcode)
          setSince(data.barkStats.awaySince)
          setActivityLogs(timeline(data.barkStats))
          setStatus('streaming')
          flush()
          if (motionActive) socket.emit('motion-start')
          if (barking) socket.emit('bark-start')
        })
        socket.on('room-error', ({ message, retry: again }) => {
          if (again) {
            setStatus('reconnecting')
            clearTimeout(retry)
            retry = setTimeout(() => { if (socket.connected && !ready) create() }, 4000)
          } else {
            setStatus('error')
            setErrorMessage(message)
            socket.removeAllListeners()
            socket.disconnect()
            stopAllStreams()
          }
        })
        socket.on('connect_error', err => {
          if (err.message !== 'Unauthorized') return setStatus('reconnecting')
          setStatus('error')
          setErrorMessage('Your session has expired. Sign in again.')
          stopAllStreams()
        })

        // WebRTC Signaling: A new viewer wants to connect
        socket.on('viewer-joined', async ({ viewerId, ...access }) => {
          console.log(`Viewer requested to join: ${viewerId}`)
          await handleNewViewer(viewerId, access)
        })

        // WebRTC Signaling: Answer from viewer
        socket.on('webrtc-answer', async ({ viewerId, answer }) => {
          console.log(`Received WebRTC answer from viewer: ${viewerId}`)
          const pc = peerConnections.current.get(viewerId)
          if (pc) {
            try {
              await applyRemote(pc, answer)
            } catch (err) {
              console.error('Failed to set remote description for answer:', err)
            }
          }
        })

        // WebRTC Signaling: ICE Candidate exchange
        socket.on('ice-candidate', async ({ senderId, candidate }) => {
          const pc = peerConnections.current.get(senderId)
          if (pc) {
            try {
              await receiveIce(pc, candidate)
            } catch (err) {
              console.error('Failed to add received ICE candidate:', err)
            }
          }
        })

        // WebRTC Signaling: Viewer leaves
        socket.on('viewer-left', ({ viewerId }) => {
          console.log(`Viewer left: ${viewerId}`)
          closePeerConnection(viewerId)
        })

        socket.on('set-zoom', async ({value},reply) => {
          const ok = await change('zoom',value)
          if (typeof reply === 'function') reply(ok)
        })

        // Torch toggle request from a viewer
        socket.on('toggle-torch', async ({ viewerId, on }) => {
          console.log(`Received torch toggle request from ${viewerId}: ${on}`)
          try {
            const success = await change('torch',on)
            // Report back to requesting viewer via server
            if (socketRef.current) {
              socketRef.current.emit('torch-status', { viewerId, success, on, message: success ? 'OK' : 'Torch not available' })
            }
          } catch (err) {
            if (socketRef.current) {
              socketRef.current.emit('torch-status', { viewerId, success: false, on, message: err.message })
            }
          }
        })

        socket.on('toggle-emergency-sound', request => playSound('emergency', request))
        socket.on('toggle-music', request => playSound('music', request))

        socket.on('disconnect', () => {
          ready = false
          stopSounds()
          for (const id of peerConnections.current.keys()) closePeerConnection(id)
          if (active) {
            setStatus('reconnecting')
            if (!socket.active) socket.connect()
          }
        })
        socket.on('detection-settings', changeSettings)
        socket.on('away-since', setSince)
        socket.on('history-error', () => setWarning('History storage unavailable. Retrying…'))
        for (const type of ['bark','motion']) socket.on(type + '-event', event => {
          setActivityLogs(old => [event, ...old].sort(newest))
        })
        const flush = () => {
          if (!ready || !socket.connected) return
          for (const event of pending.current.values()) {
            socket.timeout(5000).emit(event.type === 'motion' ? 'motion-stop' : 'bark-stop', event, err => {
              if (!err) pending.current.delete(event.id)
            })
          }
        }
        resend = setInterval(flush, 10000)
        stopMotion = monitorMotion(localVideoRef.current, stream.getVideoTracks()[0], () => motionRef.current,
          () => {
            motionActive = true
            setMoving(true)
            if (ready) socket.emit('motion-start')
          }, event => {
            motionActive = false
            if (active) setMoving(false)
            const id = crypto.randomUUID()
            pending.current.set(id, { ...event, type:'motion', id })
            flush()
          }, () => {
            setMotion('Off')
            setWarning('Motion detection unavailable. Check the camera and try again.')
          })
        try {
          const context = new AudioContext({ sampleRate: 16000 })
          audioCtxRef.current = context
          await context.audioWorklet.addModule('/meter.js')
          if (!active) return
          const source = context.createMediaStreamSource(stream)
          const meter = new AudioWorkletNode(context, 'paw-meter')
          source.connect(meter)
          meter.connect(context.destination) // Processor outputs silence.
          const detect = detector(() => {
            barking = true
            setIsBarking(true)
            if (ready) socket.emit('bark-start')
          }, (startTime, endTime, peak) => {
            barking = false
            setIsBarking(false)
            const id = crypto.randomUUID()
            pending.current.set(id, { id, startTime, endTime, peak })
            flush()
          })
          worker = new Classifier()
          const unavailable = () => {
            if (!active) return
            setModel('Unavailable')
            setWarning('Bark detection unavailable. Retry monitoring to load the model.')
          }
          worker.onerror = unavailable
          let busy = true, peak = 0, previous = 0, skipUntil = 0
          worker.onmessage = ({ data }) => {
            if (!active) return
            if (data.error) {
              console.warn('Bark classifier unavailable', data.error)
              unavailable()
              return
            }
            busy = false
            if (data.ready) {
              setModel('Ready')
              return
            }
            setScore(data.score)
            detect(data.time, data.time > skipUntil && data.score >= confidenceRef.current, data.peak)
          }
          worker.postMessage({ init: true })
          meter.port.onmessage = ({ data }) => {
            if (!active) return
            const track = stream.getAudioTracks()[0]
            const muted = !track.enabled || track.muted || sirenAudioRef.current?.paused === false
            if (muted) skipUntil = Date.now() + 1000
            if (!data.samples) {
              if (!darkRef.current) setVolume(muted ? 0 : data.level)
              peak = Math.max(peak, data.level)
              return
            }
            const time = Math.round(Date.now() + (data.time - context.currentTime) * 1000)
            const level = Math.max(peak, previous)
            previous = peak
            if (!busy && time > skipUntil && level >= thresholdRef.current) {
              busy = true
              worker.postMessage({ time, peak: level, samples: data.samples }, [data.samples.buffer])
            } else if (!busy || muted) {
              detect(time, false)
              setScore(0)
            }
            peak = 0
          }
          context.onstatechange = () => {
            if (active) setNeedsAudio(context.state !== 'running')
          }
          setNeedsAudio(context.state !== 'running')
          context.resume().catch(() => {})
        } catch {
          if (active) { setModel('Unavailable'); setWarning('Bark detection is unavailable in this browser.') }
        }
      } catch (err) {
        console.error('Media or Connection failed:', err)
        if (active) {
          setStatus('error')
          if (['NotReadableError', 'AbortError'].includes(err.name)) {
            setStatus('reconnecting')
            retry = setTimeout(() => setRestart(n => n + 1), 5000)
          } else if (err.name === 'NotAllowedError') {
            setErrorMessage('Camera or Microphone permission was denied. Camera permissions are strictly required to stream.')
          } else if (err.name === 'NotFoundError') {
            setErrorMessage('No camera or microphone device could be found on this system.')
          } else {
            setErrorMessage(`Failed to start streaming: ${err.message}. Ensure you are accessing via HTTPS or localhost.`)
          }
        }
      }
    }

    initialize()

    return () => {
      active = false
      clearTimeout(retry)
      clearTimeout(recover)
      worker?.terminate()
      stopMotion?.()
      clearInterval(resend)
      remove()
      cleanup()
    }
  }, [facingMode, device, ptz, restart])

  // Cleanup helper
  const cleanup = () => {
    stopAllStreams()
    
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close()
    }
    stopSounds()
    if (socketRef.current) {
      socketRef.current.removeAllListeners()
      socketRef.current.disconnect()
    }
    // Close all peer connections
    peerConnections.current.forEach((pc, id) => {
      if (pc.speaker) { pc.speaker.pause(); pc.speaker.srcObject = null }
      pc.close()
    })
    peerConnections.current.clear()
    setSupervised(false)
    setViewersCount(0)
  }

  const stopAllStreams = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => {
        track.stop()
      })
      localStreamRef.current = null
      setLocalStream(null)
    }
  }

  // Set up RTCPeerConnection with a new viewer
  const handleNewViewer = async (viewerId, { listen, talk, monitoring }) => {
    if (!localStreamRef.current) return

    closePeerConnection(viewerId)
    const pc = new RTCPeerConnection(rtcConfig)
    peerConnections.current.set(viewerId, pc)

    const stream = localStreamRef.current
    pc.monitoring = monitoring
    updateViewersStatus()
    const videoSender = pc.addTrack(stream.getVideoTracks()[0], stream)
    if (powerRef.current !== 'standard') limitEncoder(videoSender,powerRef.current).catch(()=>{})
    if (listen) {
      pc.addTransceiver(stream.getAudioTracks()[0], {
        direction: talk ? 'sendrecv' : 'sendonly', streams: [stream]
      })
    } else if (talk) {
      pc.addTransceiver('audio', { direction: 'recvonly' })
    }
    if (talk) {
      pc.ontrack = ({ track }) => {
        if (track.kind !== 'audio' || peerConnections.current.get(viewerId) !== pc) return
        const speaker = new Audio()
        pc.speaker = speaker
        speaker.srcObject = new MediaStream([track])
        speaker.play().catch(() => setWarning('Tap the video to enable voice playback.'))
      }
    }

    // ICE Candidates negotiation
    pc.onicecandidate = (event) => {
      if (event.candidate && socketRef.current?.connected && peerConnections.current.get(viewerId) === pc) {
        socketRef.current.emit('ice-candidate', {
          targetId: viewerId,
          candidate: event.candidate
        })
      }
    }

    // Monitor connection states
    pc.onconnectionstatechange = () => {
      console.log(`Connection state with ${viewerId} changed to: ${pc.connectionState}`)
      updateViewersStatus()
      if (peerConnections.current.get(viewerId) === pc && pc.connectionState === 'failed') {
        closePeerConnection(viewerId)
      }
    }

    // Create SDP Offer
    try {
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      
      if (socketRef.current?.connected && peerConnections.current.get(viewerId) === pc) {
        socketRef.current.emit('webrtc-offer', {
          viewerId,
          offer
        })
      }
    } catch (err) {
      console.error(`Failed to negotiate connection with viewer ${viewerId}:`, err)
    }
  }

  const closePeerConnection = (viewerId) => {
    const pc = peerConnections.current.get(viewerId)
    if (pc) {
      if (pc.speaker) { pc.speaker.pause(); pc.speaker.srcObject = null }
      pc.close()
      peerConnections.current.delete(viewerId)
      console.log(`Closed peer connection for: ${viewerId}`)
    }
    updateViewersStatus()
  }

  function stopSounds() {
    for (const ref of [musicRef, sirenAudioRef]) {
      ref.current?.pause()
      ref.current = null
    }
    setMusicOn(false)
  }

  async function playSound(kind, { viewerId, on }) {
    const music = kind === 'music'
    const ref = music ? musicRef : sirenAudioRef
    const socket = socketRef.current
    const report = (enabled, message) => {
      if (music) setMusicOn(enabled)
      socket?.volatile.emit(kind + '-status', { viewerId, success: !message, on: enabled, message })
    }
    if (!on) {
      ref.current?.pause()
      ref.current = null
      return report(false)
    }
    if (ref.current) return
    if (!music && Date.now() - lastSiren.current < 15000) {
      return report(false, 'Wait 15 seconds between alerts.')
    }
    if (!music) lastSiren.current = Date.now()
    const player = new Audio(music ? '/rest.m4a' : '/chime.wav')
    ref.current = player
    player.loop = music
    player.onended = () => {
      if (ref.current === player) { ref.current = null; report(false) }
    }
    try {
      await player.play()
      if (ref.current === player) report(true)
      else player.pause()
    } catch {
      if (ref.current !== player) return
      ref.current = null
      report(false, 'Playback blocked. Tap the camera screen and try again.')
    }
  }

  const updateViewersStatus = () => {
    // Count successfully connected peers
    const activePeersCount = Array.from(peerConnections.current.values()).filter(
      pc => pc.connectionState === 'connected'
    ).length
    setSupervised([...peerConnections.current.values()].some(pc => pc.monitoring))
    setViewersCount(activePeersCount)
  }

  // Toggles
  const toggleAudio = () => {
    if (localStream) {
      const audioTrack = localStream.getAudioTracks()[0]
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled
        setIsAudioMuted(!audioTrack.enabled)
        if (!audioTrack.enabled) {
          setVolume(0)
        }
      }
    }
  }

  const toggleVideo = () => {
    if (localStream) {
      const videoTrack = localStream.getVideoTracks()[0]
      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled
        setIsVideoMuted(!videoTrack.enabled)
        report(videoTrack)
      }
    }
  }

  const switchCamera = () => {
    // Stop tracks to properly swap camera hardware lock on mobile Safari
    stopAllStreams()
    setDevice('')
    setFacingMode(previous => previous === 'user' ? 'environment' : 'user')
    setStatus('initializing')
  }

  function open(name) {
    setPanel(name)
    panelRef.current.showModal()
  }
  useEffect(()=>{
    if (status !== 'streaming' || supervised || needsAudio) blackout.current?.close()
  },[status,supervised,needsAudio])
  const live = status === 'streaming'
  const state = status === 'error' ? errorMessage : status === 'initializing' ? 'Starting camera…' : 'Reconnecting…'
  return <main className="watch host">
     {supervised && <strong role="status" className="admin-live">{t("Admin watching")}</strong>}
    <video onClick={() => peerConnections.current.forEach(pc => pc.speaker?.play().catch(() => {}))} ref={localVideoRef} playsInline autoPlay muted className={fill ? 'fill' : ''}
      style={{ transform: (track?.getSettings()?.facingMode || facingMode) === 'user' ? 'scaleX(-1)' : undefined }}/>
    <header>
      <div className="room glass"><i className={live && !isVideoMuted ? 'online' : ''}/>{t("Camera host")}<strong>{roomId}</strong></div>
      <button className="glass activity" onClick={() => open('Room details')} aria-label={t("Room details")}>
        <Users size={17}/>{viewersCount}
      </button>
      <ConfirmAction bypass={!live} title={t("Stop the camera?")} action={t("Stop camera")}
        message={t("Everyone in this room will lose the live feed until you start the camera again.")}>
        <Tool label={t("Stop camera")} icon={XCircle} onClick={onExit}/>
      </ConfirmAction>
    </header>
    {(!live || isVideoMuted) && <div className="watch-state" role="status">
      {live ? t('Camera paused') : t(state)}
      {status === 'error' && <button onClick={onExit}>{t("Return to setup")}</button>}
    </div>}
    {musicOn && <button className="glass music-stop" onClick={()=>playSound('music', {on:false})}>{t("Stop calm music")}</button>}
    <div className="host-badges">
      <button className={'glass activity ' + (isBarking || moving ? 'detected' : '')} onClick={() => open('Camera activity')}>
        <Activity size={18}/> {isBarking ? t('Possible bark') : moving ? t('Motion now') : t('Camera activity')} · {activityLogs.length}
      </button>
      <button className="glass activity" onClick={() => open('Detection settings')}>
        <span className="bar"><i style={{width:volume+'%'}}/></span>
        {isAudioMuted || needsAudio ? t('Paused') : t(model)}
      </button>
    </div>
    {needsAudio && <button className="toast glass" onClick={() => audioCtxRef.current?.resume()}>{t("Resume bark detection")}</button>}
    {warning && <p className="toast glass" role="alert">{t(warning)}</p>}
    <nav className="glass" aria-label={t("Host controls")}>
      <Tool icon={isAudioMuted ? MicOff : Mic} label={isAudioMuted?t('Unmute microphone'):t('Mute microphone')} onClick={toggleAudio} active={isAudioMuted}/>
      <Tool icon={isVideoMuted ? CameraOff : Camera} label={isVideoMuted?t('Resume camera'):t('Pause camera')} onClick={toggleVideo} active={isVideoMuted}/>
      <Tool icon={Aperture} label={t('Camera controls')} disabled={!live} onClick={()=>open('Camera controls')}/>
      <Tool icon={BatteryCharging} label={t('Save battery and dim screen')} active={power==='minimum'}
        disabled={!live || busyPower || supervised || needsAudio} onClick={()=>savePower('minimum',true)}/>
      <Tool icon={SlidersHorizontal} label={t("Detection settings")} onClick={() => open('Detection settings')}/>
      <Tool icon={KeyRound} label={t("Room and power")} onClick={() => open('Room details')}/>
    </nav>
    <dialog ref={panelRef} aria-label={t(panel)} onClick={e => { if (e.target === panelRef.current) panelRef.current.close() }}>
      <div className="sheet-head"><h2 className="text-xl font-bold">{t(panel)}</h2>
          <Tool label={t("Close")} icon={XCircle} onClick={() => panelRef.current.close()}/></div>
      <section key={panel} className="sheet-body">
        {panel === 'Camera controls' && <>
          <CameraControls track={track} options={options} change={change} status={adjustment}
            choose={id=>{if (id!==track?.getSettings().deviceId) {setDevice(id);setStatus('initializing')}}}
            flip={switchCamera}
            requestPTZ={!ptz && ['pan','tilt','zoom'].some(key=>!options[key] && navigator.mediaDevices?.getSupportedConstraints?.()[key]) ?
              ()=>setPtz(true) : null}/>
          <button onClick={()=>setFill(!fill)}><Scan size={18}/>{fill?t('Fit preview'):t('Fill preview')}</button>
        </>}
        {panel === 'Camera activity' && <ActivityPanel logs={activityLogs} moving={moving} barking={isBarking} since={since}
          onMark={() => socketRef.current?.connected && socketRef.current.emit('mark-away')}/>}
        {panel === 'Detection settings' && <div className="settings">
          <Detection values={{confidence,barkThreshold,motion}} change={changeSettings} volume={volume} score={score}/>
          {model==='Unavailable' && <button onClick={()=>setRestart(n=>n+1)}>{t("Retry monitoring")}</button>}
        </div>}
        {panel === 'Room details' && <div className="settings">
          <Settings showLabel/>
          <p>{t("Room ·")} {roomId}</p><p>{t("Passcode ·")} {code}</p>
          <p>{viewersCount} {t(viewersCount===1 ? 'viewer connected' : 'connected')}</p>
          <fieldset><legend>{t('Video quality')}</legend>
            <div className="camera-choices">{['standard','economy','minimum'].map((mode,i)=>
              <button key={mode} disabled={!live || busyPower} aria-pressed={power===mode}
                onClick={()=>savePower(mode)}>{t(['Standard','Economy','Minimum'][i])}</button>)}</div>
          </fieldset>
          <p>{t('Minimum targets 480 × 270 at 8 fps. Tap the battery to darken the screen. Tap anywhere to return.')}</p>
          <p>{t('Lower device brightness for extra savings. Keep the phone unlocked.')}</p>
          <p>{t("Keep this device plugged in with PawWatch open. Locking it or switching apps may pause the camera.")}</p>
        </div>}
      </section>
    </dialog>
    <dialog className="blackout" ref={blackout} onClose={()=>{darkRef.current=false}} aria-label={t('Restore screen')}>
      <button aria-label={t('Restore screen')} onClick={()=>blackout.current.close()}/>
    </dialog>
  </main>
}
export default Streamer
