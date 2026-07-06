import React, { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { Volume2, VolumeX, Maximize, Minimize, XCircle, RefreshCw, Radio, Info, Eye, Clock, ShieldCheck, Flame, Bell, History, TrendingUp, Zap, AlertTriangle, AlertOctagon } from 'lucide-react'

function Viewer({ roomId, passcode, onExit }) {
  const [status, setStatus] = useState('connecting') // 'connecting' | 'waiting-for-streamer' | 'connected' | 'streamer-offline' | 'error'
  const [errorMessage, setErrorMessage] = useState('')
  const [isAudioMuted, setIsAudioMuted] = useState(true) // Browsers block auto-playing with audio
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [connectionStats, setConnectionStats] = useState({
    latency: '...',
    state: 'new'
  })

  // Noise & Bark Tracking State
  const [isBarking, setIsBarking] = useState(false)
  const [barkStartTime, setBarkStartTime] = useState(null)
  const [barkLogs, setBarkLogs] = useState([])
  const [totalBarkDuration, setTotalBarkDuration] = useState(0)
  const [currentBarkStopwatch, setCurrentBarkStopwatch] = useState(0)

  const socketRef = useRef(null)
  const pcRef = useRef(null)
  const videoRef = useRef(null)
  const containerRef = useRef(null)
  const statsIntervalRef = useRef(null)
  const [torchOn, setTorchOn] = useState(false)
  const [nightVisionOn, setNightVisionOn] = useState(false)
  const [emergencyRequested, setEmergencyRequested] = useState(false)
  const [emergencyOn, setEmergencyOn] = useState(false)
  const [emergencyAck, setEmergencyAck] = useState(null)

  // WebRTC & Socket Connection Effect
  useEffect(() => {
    let active = true

    const connectToRoom = () => {
      setStatus('connecting')
      setErrorMessage('')

      // 1. Establish Socket connection
      const socket = io({ withCredentials: true })
      socketRef.current = socket

      socket.on('connect', () => {
        console.log('Viewer socket connected:', socket.id)
        socket.emit('join-room', { roomId, passcode })
      })

      socket.on('room-joined', ({ roomId: joinedRoomId, streamerId, barkStats }) => {
        console.log(`Joined room "${joinedRoomId}" successfully. Streamer ID: ${streamerId}`)
        
        // Load initial barking metrics from server room details
        if (barkStats) {
          setIsBarking(barkStats.isBarking)
          setBarkStartTime(barkStats.barkStartTime)
          setBarkLogs(barkStats.barkLogs || [])
          setTotalBarkDuration(barkStats.totalBarkDuration || 0)
        }

        if (streamerId) {
          setStatus('connecting') // Wait for WebRTC offer
        } else {
          setStatus('waiting-for-streamer')
        }
      })

      socket.on('room-error', ({ message }) => {
        console.error('Room access error:', message)
        if (active) {
          setStatus('error')
          setErrorMessage(message)
        }
      })

      socket.on('connect_error', (err) => {
        console.error('Signaling connection rejected:', err.message)
        if (active) {
          setStatus('error')
          setErrorMessage('Your session is no longer valid. Please log in again.')
        }
      })

      // Real-time bark status socket updates
      socket.on('bark-status-update', (data) => {
        console.log('Received live barking update:', data)
        setIsBarking(data.isBarking)
        setBarkStartTime(data.barkStartTime)
        if (data.barkLogs !== undefined) {
          setBarkLogs(data.barkLogs)
        }
        if (data.totalBarkDuration !== undefined) {
          setTotalBarkDuration(data.totalBarkDuration)
        }
      })

      // Torch status acknowledgement from streamer
      socket.on('torch-status', ({ success, on, message }) => {
        console.log('Torch status:', success, on, message)
        if (success) {
          setTorchOn(!!on)
        }
      })

      // Night vision status acknowledgement from streamer
      socket.on('night-vision-status', ({ success, on, message }) => {
        console.log('Night vision status:', success, on, message)
        if (success) {
          setNightVisionOn(!!on)
        } else {
          // revert optimistic state if failed
          setNightVisionOn(prev => prev && !!on)
        }
      })

      // Emergency status from streamer
      socket.on('emergency-status', ({ success, on, message }) => {
        console.log('Emergency status:', success, on, message)
        setEmergencyAck({ success, message, on })
        setEmergencyOn((prev) => success ? !!on : prev)
        setEmergencyRequested(false)
        // clear ack after a short time
        setTimeout(() => setEmergencyAck(null), 3000)
      })

      // WebRTC Signaling: Receive SDP offer from Streamer
      socket.on('webrtc-offer', async ({ streamerId, offer }) => {
        console.log(`Received WebRTC offer from streamer: ${streamerId}`)
        if (!active) return

        try {
          const configuration = {
            iceServers: [
              { urls: 'stun:stun.l.google.com:19302' },
              { urls: 'stun:stun1.l.google.com:19302' },
              { urls: 'stun:stun2.l.google.com:19302' }
            ]
          }

          const pc = new RTCPeerConnection(configuration)
          pcRef.current = pc

          // When remote stream tracks arrive, set them to video element
          pc.ontrack = (event) => {
            console.log('Received remote media track:', event.streams[0])
            if (videoRef.current && event.streams[0]) {
              videoRef.current.srcObject = event.streams[0]
              
              // Force play
              videoRef.current.play().catch(e => {
                console.log('Autoplay audio restrictions triggered. Video playing muted.', e)
              })
              
              setStatus('connected')
            }
          }

          // Relay ICE Candidates back
          pc.onicecandidate = (event) => {
            if (event.candidate && socketRef.current) {
              socketRef.current.emit('ice-candidate', {
                targetId: streamerId,
                candidate: event.candidate
              })
            }
          }

          // Monitor state changes
          pc.onconnectionstatechange = () => {
            console.log(`WebRTC Connection State changed: ${pc.connectionState}`)
            if (active) {
              setConnectionStats(prev => ({ ...prev, state: pc.connectionState }))
              
              if (pc.connectionState === 'connected') {
                setStatus('connected')
              } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
                setStatus('waiting-for-streamer')
                cleanupPeerConnection()
              }
            }
          }

          // Accept offer
          await pc.setRemoteDescription(new RTCSessionDescription(offer))
          
          // Create answer
          const answer = await pc.createAnswer()
          await pc.setLocalDescription(answer)

          // Send answer back to streamer
          socket.emit('webrtc-answer', {
            streamerId,
            answer
          })

          // Start gathering stats (like latency)
          startStatsPolling(pc)

        } catch (err) {
          console.error('Failed to establish WebRTC connection with offer:', err)
          if (active) {
            setStatus('error')
            setErrorMessage('Could not initialize peer connection handshake.')
          }
        }
      })

      // WebRTC Signaling: Receive ICE Candidate from streamer
      socket.on('ice-candidate', async ({ senderId, candidate }) => {
        if (pcRef.current) {
          try {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate))
          } catch (err) {
            console.error('Failed to add candidate:', err)
          }
        }
      })

      // Streamer went offline
      socket.on('streamer-disconnected', () => {
        console.log('Streamer went offline.')
        if (active) {
          setStatus('streamer-offline')
          cleanupPeerConnection()
        }
      })

      socket.on('disconnect', () => {
        console.log('Signaling server disconnected.')
      })
    }

    connectToRoom()

    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement)
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange)

    return () => {
      active = false
      cleanup()
      document.removeEventListener('fullscreenchange', handleFullscreenChange)
    }
  }, [roomId])

  // Active barking stopwatch ticker
  useEffect(() => {
    let ticker = null
    if (isBarking && barkStartTime) {
      ticker = setInterval(() => {
        setCurrentBarkStopwatch(Math.round((Date.now() - barkStartTime) / 1000))
      }, 1000)
    } else {
      setCurrentBarkStopwatch(0)
    }

    return () => clearInterval(ticker)
  }, [isBarking, barkStartTime])

  // Stats helper to estimate local latency
  const startStatsPolling = (pc) => {
    if (statsIntervalRef.current) clearInterval(statsIntervalRef.current)

    statsIntervalRef.current = setInterval(async () => {
      if (!pc || pc.connectionState !== 'connected') return

      try {
        const reports = await pc.getStats()
        reports.forEach((report) => {
          if (report.type === 'inbound-rtp' && report.kind === 'video') {
            const jitterMs = report.jitter ? Math.round(report.jitter * 1000) : '...'
            const packLost = report.packetsLost || 0
            
            setConnectionStats(prev => ({
              ...prev,
              latency: `${jitterMs}ms`,
              packetsLost: packLost
            }))
          }
        })
      } catch (err) {
        console.debug('Failed to query statistics:', err)
      }
    }, 2000)
  }

  const cleanupPeerConnection = () => {
    if (statsIntervalRef.current) {
      clearInterval(statsIntervalRef.current)
      statsIntervalRef.current = null
    }
    if (pcRef.current) {
      pcRef.current.close()
      pcRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setConnectionStats({ latency: '...', state: 'new' })
  }

  const cleanup = () => {
    cleanupPeerConnection()
    if (socketRef.current) {
      socketRef.current.disconnect()
    }
  }

  // Toggles
  const toggleAudio = () => {
    if (videoRef.current) {
      videoRef.current.muted = !videoRef.current.muted
      setIsAudioMuted(videoRef.current.muted)
    }
  }

  const toggleFullscreen = () => {
    if (!containerRef.current) return

    if (!isFullscreen) {
      if (containerRef.current.requestFullscreen) {
        containerRef.current.requestFullscreen()
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen()
      }
    }
  }

  const handleReconnect = () => {
    cleanup()
    connectToRoom()
  }

  // Format Helpers
  const formatDuration = (sec) => {
    if (sec < 60) return `${sec}s`
    const mins = Math.floor(sec / 60)
    const secs = sec % 60
    return `${mins}m ${secs}s`
  }

  const formatStopwatch = (totalSecs) => {
    const mins = Math.floor(totalSecs / 60)
    const secs = totalSecs % 60
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
  }

  const formatTime = (timestamp) => {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  }

  return (
    <div className="w-full max-w-5xl z-10 flex flex-col md:flex-row gap-6 items-stretch">
      {/* Left: Video Stream Container Panel */}
      <div 
        ref={containerRef}
        className="flex-grow glass-card border-slate-800/80 overflow-hidden flex flex-col relative min-h-[400px] bg-black"
      >
        {/* Loading and status state overlays */}
        {status === 'connecting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-dark-950/90 text-slate-400 z-20">
            <RefreshCw className="w-10 h-10 animate-spin text-brand-secondary" />
            <p className="text-sm font-semibold tracking-wide">Establishing WebRTC Connection...</p>
          </div>
        )}

        {status === 'waiting-for-streamer' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-dark-950/90 text-slate-400 z-20 text-center p-6">
            <RefreshCw className="w-10 h-10 animate-spin text-brand-primary" />
            <h4 className="text-white font-extrabold mb-1">Waiting for Camera Streamer</h4>
            <p className="text-xs text-slate-500 max-w-xs leading-normal">
              Authentication was successful! The camera phone has not registered or started broadcasting yet. Keeping link active...
            </p>
          </div>
        )}

        {status === 'streamer-offline' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 bg-dark-950/95 text-slate-400 z-20 text-center">
            <XCircle className="w-12 h-12 text-brand-warning mb-3 animate-pulse" />
            <h4 className="text-white font-extrabold mb-1">Camera Stream Went Offline</h4>
            <p className="text-xs text-slate-500 max-w-sm mb-5">
              The camera connection was terminated. Check if the old phone app is active and has power.
            </p>
            <div className="flex gap-3 justify-center">
              <button onClick={handleReconnect} className="btn-primary py-2 px-4 text-xs font-semibold flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" />
                Reconnect
              </button>
              <button onClick={onExit} className="btn-secondary py-2 px-4 text-xs font-semibold">
                Lobby
              </button>
            </div>
          </div>
        )}

        {status === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 bg-dark-950/95 text-slate-400 z-20 text-center">
            <XCircle className="w-12 h-12 text-brand-danger mb-3" />
            <h4 className="text-white font-extrabold mb-1">Watcher Connection Denied</h4>
            <p className="text-xs text-slate-500 max-w-sm mb-5">{errorMessage}</p>
            <button onClick={onExit} className="btn-secondary py-2.5 px-5 text-xs font-semibold">
              Return to Lobby
            </button>
          </div>
        )}

        {/* Video stream rendering element */}
        <div className="relative flex-grow flex items-center justify-center overflow-hidden h-full">
          <video
            ref={videoRef}
            playsInline
            autoPlay
            className="w-full h-full object-cover"
          />

          {/* Connected state live indicators */}
          {status === 'connected' && (
            <div className="absolute top-4 left-4 z-20 flex items-center gap-2 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10 text-xs font-bold">
              <span className="w-2.5 h-2.5 rounded-full bg-brand-success inline-block relative">
                <span className="absolute -inset-1 rounded-full bg-brand-success/50 animate-ping"></span>
              </span>
              <span className="text-white uppercase tracking-wider text-[10px]">CONNECTED // LIVE</span>
            </div>
          )}

          {/* Glowing barking warning overlay (Viewer side!) */}
          {status === 'connected' && isBarking && (
            <div className="absolute inset-x-0 bottom-16 top-0 z-20 pointer-events-none border-4 border-brand-accent flex items-center justify-center">
              <div className="bg-brand-danger/90 border border-brand-danger/40 text-white font-extrabold text-sm px-5 py-3 rounded-2xl backdrop-blur-md shadow-2xl flex items-center gap-3 animate-bounce">
                <Flame className="w-5 h-5 text-white animate-pulse" />
                <div className="text-left">
                  <span className="block text-[9px] text-red-200 tracking-widest uppercase font-bold">LOUD NOISE ALERT</span>
                  <span className="block text-sm tracking-wide">YOUR DOG IS BARKING ({formatStopwatch(currentBarkStopwatch)})</span>
                </div>
              </div>
            </div>
          )}

          {/* Browser audio autoplay restriction notice */}
          {status === 'connected' && isAudioMuted && (
            <div 
              onClick={toggleAudio}
              className="absolute inset-0 z-10 bg-dark-950/40 backdrop-blur-xs flex flex-col items-center justify-center text-center cursor-pointer p-4 group select-none"
            >
              <div className="w-16 h-16 rounded-full bg-brand-secondary/20 border border-brand-secondary/40 text-brand-secondary flex items-center justify-center mb-3 group-hover:scale-105 transition-all shadow-lg shadow-brand-secondary/15 animate-bounce">
                <VolumeX className="w-7 h-7" />
              </div>
              <h5 className="font-extrabold text-white mb-0.5">Stream is Muted</h5>
              <p className="text-[11px] text-slate-300 max-w-xs leading-normal">
                Web browsers require user interaction to allow speaker playbacks. Tap anywhere to activate pet camera sound.
              </p>
            </div>
          )}
        </div>

        {/* Streaming Toolbar */}
        {status === 'connected' && (
          <div className="p-4 bg-dark-900/90 backdrop-blur-sm border-t border-slate-800/60 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                onClick={toggleAudio}
                className={`p-3.5 rounded-xl border transition-all ${
                  isAudioMuted
                    ? 'bg-slate-800/40 border-slate-700/40 text-slate-400 hover:text-slate-200'
                    : 'bg-brand-secondary/20 border-brand-secondary/40 text-brand-secondary hover:bg-brand-secondary/30'
                }`}
                title={isAudioMuted ? 'Unmute' : 'Mute'}
              >
                {isAudioMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>
              
              <button
                onClick={() => {
                  const newState = !torchOn
                  if (socketRef.current) {
                    socketRef.current.emit('toggle-torch', { on: newState })
                  }
                  // Optimistic update; server will confirm via 'torch-status'
                  setTorchOn(newState)
                }}
                className={`p-3.5 rounded-xl border transition-all ${
                  torchOn
                    ? 'bg-yellow-500/20 border-yellow-400 text-yellow-300'
                    : 'bg-slate-800/80 border-slate-700/60 text-slate-200 hover:bg-slate-700'
                }`}
                title={torchOn ? 'Turn flashlight off' : 'Turn flashlight on'}
              >
                <Zap className="w-5 h-5" />
              </button>

              <button
                onClick={() => {
                  const newState = !nightVisionOn
                  if (socketRef.current) {
                    socketRef.current.emit('toggle-night-vision', { on: newState })
                  }
                  // Optimistic update
                  setNightVisionOn(newState)
                }}
                className={`p-3.5 rounded-xl border transition-all ${
                  nightVisionOn
                    ? 'bg-green-600/20 border-green-500 text-green-300'
                    : 'bg-slate-800/80 border-slate-700/60 text-slate-200 hover:bg-slate-700'
                }`}
                title={nightVisionOn ? 'Disable Night Vision' : 'Enable Night Vision'}
              >
                <Eye className="w-5 h-5" />
              </button>

              <button
                onClick={() => {
                  if (!socketRef.current) return
                  const newState = !emergencyOn
                  setEmergencyRequested(true)
                  socketRef.current.emit('toggle-emergency-sound', { on: newState })
                }}
                className={`p-3.5 rounded-xl border transition-all flex items-center text-xs font-semibold uppercase tracking-wide ${
                  emergencyOn
                    ? 'bg-red-600/40 border-red-500 text-white shadow-[0_0_10px_rgba(248,113,113,0.35)]'
                    : emergencyAck && emergencyAck.success
                      ? 'bg-green-600/20 border-green-500 text-green-300'
                      : emergencyRequested
                        ? 'bg-red-600/25 border-red-500 text-red-300'
                        : 'bg-slate-800/80 border-slate-700/60 text-slate-200 hover:bg-slate-700'
                }`}
                title={emergencyOn ? 'Stop alert on camera phone' : 'Play alert on camera phone'}
              >
                {emergencyOn ? (
                  <AlertOctagon className="w-5 h-5" />
                ) : (
                  <AlertTriangle className="w-5 h-5" />
                )}
              </button>

              <button
                onClick={toggleFullscreen}
                className="p-3.5 rounded-xl bg-slate-800/80 border border-slate-700/60 text-slate-200 hover:bg-slate-700 transition-all"
                title="Fullscreen Toggle"
              >
                {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
              </button>
            </div>

            <button onClick={onExit} className="btn-danger py-3 px-5 flex items-center gap-2">
              <XCircle className="w-4 h-4" />
              <span>Disconnect</span>
            </button>
          </div>
        )}
      </div>

      {/* Right: Noise statistics and historical timeline list */}
      <div className="w-full md:w-80 glass-card border-slate-800/80 p-6 flex flex-col justify-between shrink-0 gap-6">
        <div className="space-y-6">
          <div className="flex items-center gap-2 border-b border-slate-800/60 pb-3">
            <Bell className="w-5 h-5 text-brand-secondary animate-pulse" />
            <h3 className="font-extrabold text-lg text-white">Acoustic HUD</h3>
          </div>

          {/* Active Bark stopwatch card */}
          {isBarking && (
            <div className="p-4 rounded-2xl bg-brand-danger/20 border border-brand-danger/40 text-brand-danger text-center animate-pulse-slow shadow-lg shadow-brand-danger/5">
              <Flame className="w-6 h-6 mx-auto mb-1 animate-bounce" />
              <span className="text-[10px] uppercase font-bold tracking-wider block opacity-70">Bark Bout Stopwatch</span>
              <span className="font-mono text-2xl font-black block tracking-widest">{formatStopwatch(currentBarkStopwatch)}</span>
            </div>
          )}

          {/* Analytical summary cards */}
          <div className="space-y-3.5">
            <div className="flex items-center gap-2 text-slate-400 font-bold uppercase tracking-wider text-[9px]">
              <TrendingUp className="w-3.5 h-3.5 text-brand-secondary" />
              Noise Analytics Summary
            </div>
            
            <div className="grid grid-cols-2 gap-2 text-center text-xs">
              <div className="p-3 bg-dark-950/60 border border-slate-800/50 rounded-xl">
                <span className="text-slate-500 text-[8px] font-bold uppercase tracking-wider block mb-0.5">Bouts Count</span>
                <span className="text-white text-base font-extrabold">{barkLogs.length}</span>
              </div>
              <div className="p-3 bg-dark-950/60 border border-slate-800/50 rounded-xl">
                <span className="text-slate-500 text-[8px] font-bold uppercase tracking-wider block mb-0.5">Total Bark Time</span>
                <span className="text-brand-accent text-base font-extrabold">{formatDuration(totalBarkDuration)}</span>
              </div>
            </div>
          </div>

          {/* Noise log scrollable timeline */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-slate-400 font-bold uppercase tracking-wider text-[9px]">
              <History className="w-3.5 h-3.5 text-brand-primary" />
              Historical Timeline
            </div>
            
            {barkLogs.length === 0 ? (
              <div className="p-4 bg-dark-950/40 rounded-xl border border-slate-800/30 text-center text-[10px] text-slate-500 italic">
                No loud noises recorded during this session.
              </div>
            ) : (
              <div className="space-y-2 max-h-[160px] overflow-y-auto pr-1">
                {/* Reverse chronological order (latest barks first!) */}
                {[...barkLogs].reverse().map((log) => (
                  <div key={log.id} className="flex justify-between items-center p-2.5 bg-dark-950/60 border border-slate-800/60 rounded-xl text-xs group hover:border-slate-700/80 transition-all">
                    <div>
                      <span className="text-slate-400 font-semibold block text-[10px]">{formatTime(log.startTime)}</span>
                      <span className="text-[8px] text-slate-500 block uppercase font-bold">Recorded bout</span>
                    </div>
                    <span className="badge bg-brand-accent/15 border border-brand-accent/20 text-brand-accent font-bold px-2 py-0.5">
                      {formatDuration(log.duration)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Room details */}
          <div className="p-3 rounded-xl bg-dark-950/60 border border-slate-800/60 space-y-2 text-xs">
            <div className="flex justify-between items-center">
              <span className="text-slate-500 font-bold uppercase tracking-wider text-[9px]">Active Room</span>
              <span className="font-semibold text-slate-200 text-xs tracking-wide">{roomId}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500 font-bold uppercase tracking-wider text-[9px]">Connection Link</span>
              <span className="badge bg-brand-secondary/15 text-brand-secondary border border-brand-secondary/20 font-bold">
                {connectionStats.state}
              </span>
            </div>
          </div>
        </div>

        {/* Security / Help note */}
        <div className="p-4 rounded-xl bg-dark-950/40 border border-slate-800/40 text-[10px] text-slate-500 leading-normal flex gap-2.5">
          <ShieldCheck className="w-4 h-4 text-brand-success shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-slate-400 block mb-0.5">Acoustic Encryption</span>
            No audio data is sent to external clouds or stored. The WebAudio processing operates locally on the old phone, and stats are exchanged peer-to-peer.
          </div>
        </div>
      </div>
    </div>
  )
}

export default Viewer
