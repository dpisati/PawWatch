import { Zoom } from './CameraControls'
import { t } from '../i18n'
import Settings from '../ui/Settings'
import ConfirmAction from '../ui/ConfirmAction'
import { useAuth } from '../context/AuthContext'
import React, { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { Headphones, Music, Mic, MicOff, Volume2, VolumeX, Maximize, Minimize, X, RefreshCw, History, Flashlight, Siren, Scan, MoreHorizontal, SlidersHorizontal, AudioLines, PictureInPicture2 } from 'lucide-react'
import { clearViewer, applyRemote, receiveIce, rtcConfig, onResume, useLastRoom, useWakeLock } from '../monitor'
import './viewer.css'

import { useListening } from '../useListening'
import { useAlerts } from './Alerts'
import Detection from './Detection'
import { newest, timeline } from '../activity'
import ActivityPanel from './Activity'

export function Tool({ label, icon: Icon, onClick, active, disabled, ...attrs }) {
  return <button {...attrs} title={label} aria-label={label} aria-pressed={active} onClick={onClick} disabled={disabled}><Icon size={21}/></button>
}

export default function Viewer({ roomId, passcode, ticket, adminSession, onExit }) {
  const { user } = useAuth()
  const [access, setAccess] = useState(user.permissions)
  const voice = useRef({})
  const [talking, setTalking] = useState(false)
  function silence() {
    const state = voice.current
    clearTimeout(state.timeout)
    state.track?.stop()
    state.sender?.replaceTrack(null).catch(() => {})
    voice.current = { sender: state.sender }
    setTalking(false)
  }
  async function speak() {
    if (talking) return silence()
    const state = voice.current
    if (!state.sender || !access.talk || state.pending) return
    state.pending = true
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const track = stream.getAudioTracks()[0]
      if (voice.current !== state || document.hidden) return track.stop()
      state.track = track
      await state.sender.replaceTrack(track)
      if (voice.current !== state) return
      setTalking(true)
      state.timeout = setTimeout(silence, 30000)
    } catch {
      if (voice.current === state) { silence(); setNotice('Could not start your microphone.') }
    }
  }
  useEffect(() => {
    window.addEventListener('blur', silence)
    document.addEventListener('visibilitychange', silence)
    return () => {
      window.removeEventListener('blur', silence)
      document.removeEventListener('visibilitychange', silence)
    }
  }, [])
  const [, remember] = useLastRoom()
  const video = useRef(null)
  const stage = useRef(null)
  const socketRef = useRef(null)
  const dialog = useRef(null)
  const [attempt, retry] = useState(0)
  const [live, setLive] = useState(false)
  const [status, setStatus] = useState('Connecting…')

  const [fill, setFill] = useState(true)
  const [pip, setPip] = useState(false)
  const [full, setFull] = useState(false)
  const [meter, setMeter] = useState(null)
  const [panel, setPanel] = useState('')
  const [zoom,setZoom] = useState(null)
  const [devices, setDevices] = useState({})
  const [notice, setNotice] = useState('')
  const { audio, listening, setListening, background, setBackground, mix, setMix, volume, adjust } = useListening(setNotice)
  const [logs, setLogs] = useState([])
  const [moving, setMoving] = useState(false)
  const { controls, alertFor } = useAlerts()
  const [barking, setBarking] = useState(false)
  const [settings, setSettings] = useState(null)
  const [since, setSince] = useState(null)
  const [jitter, setJitter] = useState(null)
  useWakeLock(true)

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4500)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    setMoving(false)
    setBarking(false)
    setZoom(null)
    setDevices({})
    setSettings(null)
    const socket = io({ withCredentials: true, reconnectionDelayMax: 5000 })
    socketRef.current = socket
    let pc, host, timer, stopped = false, joined = false, lastFrames, stalled = 0
    const earlyIce = []
    const player = video.current
    const sound = audio.current
    function play() {
      if (!player.srcObject) return
      player.play().catch(err => {
        if (err.name === 'NotAllowedError') {
          player.muted = true

          player.play().catch(() => setNotice('Tap the video to resume.'))
        }
      })
    }
    function closePeer() {
      setMeter(null)
      silence()
      voice.current = {}
      clearTimeout(timer)
      pc?.close()
      pc = null
      player.srcObject = null
      sound.srcObject = null
      earlyIce.length = 0
      lastFrames = undefined
      stalled = 0
      setLive(false)
      setJitter(null)
    }
    function schedule(delay = 12000) {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (!socket.connected || stopped) return
        if (!joined) return join()
        if (!host) return
        closePeer()
        setStatus('Restoring video…')
        socket.emit('refresh-feed')
        schedule()
      }, delay)
    }
    function join() {
      socket.emit('join-room', { adminSession, roomId, passcode, ticket })
    }
    let granted = user.permissions
    socket.on('session-ended', message => {
      stopped = true
      socket.removeAllListeners()
      socket.disconnect()
      closePeer()
      onExit(message)
    })
    socket.on('connect', join)
    socket.on('connect_error', err => setStatus(err.message === 'Unauthorized' ? 'Please sign in again.' : 'Reconnecting…'))
    socket.on('disconnect', reason => {
      joined = false
      setSettings(null)
      host = null
      closePeer()
      setMoving(false)
      setBarking(false)
      setStatus('Reconnecting…')
      if (!stopped && reason === 'io server disconnect') socket.connect()
    })
    socket.on('room-error', ({ message, retry }) => {
      setStatus(message)
      if (retry) schedule(5000)
      else if (!adminSession) clearViewer()
    })
    socket.on('room-joined', ({ streamerId, barkStats, ticket: saved, permissions }) => {
      joined = true
      if (permissions) {
        granted = permissions
        setAccess(permissions)
        if (!permissions.listen) setListening(false)
        if (!permissions.background) setBackground(false)
      }
      if (!adminSession && saved) remember(roomId, saved)
      host = streamerId
      setSince(barkStats.awaySince)
      setLogs(timeline(barkStats))
      setMoving(!!barkStats.moving)
      setBarking(barkStats.isBarking)
      setStatus(host ? 'Starting video…' : 'Waiting for the camera…')
      if (host) schedule()
    })
    socket.on('zoom-range',setZoom)
    socket.on('detection-settings', setSettings)
    socket.on('detection-meter', setMeter)
    socket.on('away-since', setSince)
    socket.on('bark-status-update', data => {
      setBarking(data.isBarking)
      if (data.isBarking) alertFor('bark')
    })
    socket.on('motion-status', active => {
      setMoving(active)
      if (active) alertFor('motion')
    })
    for (const type of ['bark','motion']) socket.on(type + '-event', event => {
      if (type === 'motion') setMoving(false)
      else setBarking(false)
      setLogs(old => [event, ...old].sort(newest))
    })
    socket.on('streamer-disconnected', () => {
      host = null
      closePeer()
      setMoving(false)
      setBarking(false)
      setSettings(null)
      setZoom(null)
      setDevices({})
      setStatus('Camera offline · Waiting for it to return…')
    })
    for (const name of ['torch', 'music', 'emergency']) {
      socket.on(name + '-status', ({ success, on, message, available }) => {
        if (success) {
          setDevices(old => ({ ...old, [name]: on, ...(name==='torch' ? {hasTorch:available !== false} : {}) }))
        }
        else setNotice(message || 'Unavailable on this camera.')
      })
    }
    socket.on('ice-candidate', ({ senderId, candidate }) => {
      if (senderId !== host) return
      if (pc) receiveIce(pc, candidate)
      else earlyIce.push(candidate)
    })
    socket.on('webrtc-offer', async ({ streamerId, offer }) => {
      if (streamerId !== host || stopped) return
      const queued = earlyIce.splice(0)
      closePeer()
      schedule()
      const peer = pc = new RTCPeerConnection(rtcConfig)
      peer.pendingIce = queued
      peer.ontrack = e => {
        if (peer !== pc) return
        if (e.track.kind === 'audio') {
          if (granted.listen) sound.srcObject = new MediaStream([e.track])
          return
        }
        player.srcObject = new MediaStream([e.track])
        play()
      }
      peer.onicecandidate = e => {
        if (e.candidate && pc === peer) socket.emit('ice-candidate', { targetId: host, candidate: e.candidate })
      }
      peer.onconnectionstatechange = () => {
        if (peer !== pc) return
        if (peer.connectionState === 'connected') {
          clearTimeout(timer)
          play()
        } else if (['failed', 'disconnected'].includes(peer.connectionState)) {
          setLive(false)
          setStatus('Restoring video…')
          schedule(peer.connectionState === 'failed' ? 500 : 4500)
        }
      }
      try {
        await applyRemote(peer, offer)
        if (peer !== pc) return
        if (granted.talk) {
          const transceiver = peer.getTransceivers().find(t => t.receiver.track.kind === 'audio')
          if (transceiver) {
            transceiver.direction = granted.listen ? 'sendrecv' : 'sendonly'
            voice.current.sender = transceiver.sender
          }
        }
        await peer.setLocalDescription(await peer.createAnswer())
        if (peer === pc) socket.emit('webrtc-answer', { streamerId, answer: peer.localDescription })
      } catch {
        if (peer === pc) schedule(2500)
      }
    })
    const watch = setInterval(async () => {
      const peer = pc
      if (peer?.connectionState !== 'connected' || document.hidden) return
      const reports = await peer.getStats().catch(() => null)
      if (pc !== peer || !reports) return
      let frames = 0
      reports.forEach(report => {
        if (report.type !== 'inbound-rtp' || report.kind !== 'video') return
        frames += report.framesDecoded ?? report.packetsReceived
        setJitter(Math.round((report.jitter || 0) * 1000))
      })
      if (frames === lastFrames) {
        if (++stalled === 4) schedule(100)
      } else {
        stalled = 0
        if (frames > 0 && !player.paused) setLive(true)
      }
      lastFrames = frames
    }, 2500)
    const remove = onResume(() => {
      if (!socket.connected) socket.connect()
      else if (pc?.connectionState === 'connected') play()
      else if (host) schedule(1500)
    })
    const syncPip = () => setPip(document.pictureInPictureElement === player)
    player.addEventListener('enterpictureinpicture', syncPip)
    player.addEventListener('leavepictureinpicture', syncPip)
    const update = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', update)
    return () => {
      stopped = true
      remove()
      clearInterval(watch)
      player.removeEventListener('enterpictureinpicture', syncPip)
      player.removeEventListener('leavepictureinpicture', syncPip)
      document.removeEventListener('fullscreenchange', update)
      socket.removeAllListeners()
      socket.disconnect()
      closePeer()
    }
  }, [roomId, passcode, ticket, attempt])

  function open(name) {
    setPanel(name)
    dialog.current.showModal()
  }
  function control(name) {
    if ((!live && !devices[name]) || !socketRef.current?.connected) return
    socketRef.current.volatile.emit('toggle-' + (name === 'emergency' ? 'emergency-sound' : name), { on: !devices[name] })
  }
  async function expand() {
    try {
      if (full) await document.exitFullscreen()
      else if (stage.current.requestFullscreen) await stage.current.requestFullscreen()
      else video.current.webkitEnterFullscreen()
    } catch { setNotice('Full screen is unavailable here.') }
  }
  return <main className="watch" ref={stage}>
    <audio ref={audio}/>
    <video disablePictureInPicture={!access.pip} ref={video} playsInline autoPlay muted className={fill ? 'fill' : ''}
      onClick={() => video.current.play().catch(() => setNotice('Try reconnecting.'))}
      onPlaying={() => setLive(true)} onPause={() => { if (!video.current?.srcObject) return; setLive(false); setStatus("Video paused · Tap to resume") }}/>
    <header>
      <div className="room glass"><i className={live ? 'online' : ''}/><span>{adminSession ? 'Admin' : live ? t('Live') : t('Standby')}</span><strong>{roomId}</strong></div>
      <Tool label={t("Leave room")} icon={X} onClick={onExit}/>
    </header>
    {!live && <div className="watch-state" onClick={() => video.current.play().catch(() => {})}>
      <p role="status">{t(status)}</p>
      {access["reconnect"] && <button onClick={() => { setStatus('Connecting…'); retry(x => x + 1) }}><RefreshCw size={16}/> {t("Retry")}</button>}
    </div>}
    <div className="viewer-tools">
      {access.history && <button className={'glass activity ' + (barking || moving ? 'detected' : '')} onClick={() => open('Camera activity')}>
        {barking ? <AudioLines size={16}/> : <History size={16}/>} {barking ? t('Barking now') : moving ? t('Motion now') : t('Camera activity · ') + logs.length}
      </button>}
      {access.detection && <button className="glass activity" onClick={() => open('Detection settings')} disabled={!settings}>
        <SlidersHorizontal size={16}/>{t("Detection settings")}
      </button>}
    </div>
    {notice && <p className="toast glass" role="status">{t(notice)}</p>}
     {access.talk && <button className="talk glass" disabled={!live && !talking} aria-pressed={talking} onClick={speak}>
      {talking ? <MicOff size={17}/> : <Mic size={17}/>} {talking ? t('Stop talking') : t('Talk · 30s')}
    </button>}
    <div role="group" aria-label={t("Playback shortcuts")} className="glass shortcuts">
      {access.listen && access.background && <Tool label={t("Listen in background")} icon={Headphones} active={background && listening}
        disabled={!live && !background} onClick={()=>{
          const enabled = !(background && listening)
          setBackground(enabled)
          if (enabled) setListening(true)
          setNotice(enabled ? 'Background listening on · Device limits may apply' : 'Background listening off')
        }}/>}
      {access.pip && document.pictureInPictureEnabled && <Tool icon={PictureInPicture2} label={t("Picture in picture")} active={pip} disabled={!live && !pip}
        onClick={async()=>{
          try {
            if (document.pictureInPictureElement === video.current) await document.exitPictureInPicture()
            else await video.current.requestPictureInPicture()
          } catch { setNotice('Picture in picture unavailable.') }
        }}/>}
      {access.music && <Tool icon={Music} label={devices.music ? t('Stop calm music') : t('Loop calm music')} active={!!devices.music}
        disabled={!live && !devices.music} onClick={()=>control('music')}/>}
      {access['emergency-sound'] && <ConfirmAction icon={Siren} bypass={!!devices.emergency} title={t("Play the siren?")} action={t("Play siren")}
        message={t("The camera phone will play a loud sound for two seconds. Check its volume first. Sudden noises may startle your pets.")}>
        <Tool icon={Siren} label={devices.emergency ? t('Stop siren') : t('Play siren · 2s')} active={!!devices.emergency}
        disabled={!live && !devices.emergency} onClick={()=>control('emergency')}/>
      </ConfirmAction>}
    </div>
    <nav aria-label={t("Camera controls")}   className="glass">
      {access["listen"] && <Tool label={listening ? t('Mute') : t('Listen')} icon={listening ? Volume2 : VolumeX} disabled={!live} active={listening}
        onClick={() => { if (listening) setBackground(false); setListening(!listening) }}/>}
      {access["torch"] && devices.hasTorch && <Tool label={t("Flashlight")} icon={Flashlight} disabled={!live} active={!!devices.torch} onClick={() => control('torch')}/>}
      {access["fit"] && <Tool label={fill ? t('Fit video') : t('Fill screen')} icon={Scan} active={fill} onClick={() => setFill(!fill)}/>}
      {access["fullscreen"] && <Tool label={t("Full screen")} icon={full ? Minimize : Maximize} onClick={expand}/>}
      <Tool label={t("More controls")} icon={MoreHorizontal} onClick={() => open('Camera controls')}/>
    </nav>
    <dialog ref={dialog} aria-label={t(panel)} onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
      <div className="sheet-head"><h2 className="text-xl font-bold">{t(panel)}</h2>
          <Tool label={t("Close")} icon={X} onClick={() => dialog.current.close()}/></div>
      <section key={panel} className="sheet-body">
        {notice && <p role="status">{t(notice)}</p>}
        {panel === 'Camera activity' ? <>
          {access.detection && <button disabled={!settings} onClick={()=>setPanel('Detection settings')}><SlidersHorizontal size={17}/> {t("Detection settings")}</button>}
          {access.history && controls}
          <ActivityPanel moving={moving} logs={logs} barking={barking} since={since}
            onMark={access.away && live ? () => socketRef.current.volatile.emit('mark-away') : undefined}/>
        </> : panel === 'Detection settings' ? <>
          {live && meter && <p className="mb-3">{t("Camera detector ·")} {t(meter.state)}</p>}
          <Detection volume={meter?.volume} score={meter?.score} values={settings} change={values => {
          setSettings(values)
          if (socketRef.current.connected) socketRef.current.emit('detection-settings', values)
        }}/></> : <>
          {access.zoom && live && zoom && <Zoom option={zoom} change={(_,value)=>{
            const socket = socketRef.current
            if (socket?.connected) socket.timeout(5500).emit('set-zoom',{value},(err,ok)=>{
              if (err || !ok) setNotice('Camera adjustment unavailable.')
            })
          }}/>}
          <Settings showLabel/>
          {access.detection && <button disabled={!settings} onClick={()=>setPanel('Detection settings')}><SlidersHorizontal size={17}/> {t("Detection settings")}</button>}
          {access.listen && <div className="settings mb-4">
            {access.background && <>
            <p className="text-xs">{t("Mute stops all sound. Your phone may pause the stream or other apps when you switch away.")}</p>
            {navigator.audioSession && <label className="audio-option">{t("Try mixing with other apps")}
              <input type="checkbox" checked={mix} onChange={e=>setMix(e.target.checked)}/>
            </label>}
            </>}
            <label>{t("Camera volume ·")} {Math.round(volume * 100)}%
              <input type="range" min="0" max="1" step=".05" value={volume} onChange={e=>adjust(Number(e.target.value))}/>
            </label>
          </div>}
          {access.reconnect && <button onClick={() => { dialog.current.close(); retry(n => n+1) }}><RefreshCw size={18}/> {t("Reconnect")}</button>}
          {jitter !== null && <p className="text-xs text-slate-400 mt-3">{t("Video jitter ·")} {jitter} ms</p>}
        </>}
      </section>
    </dialog>
  </main>
}
