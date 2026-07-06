import React, { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { Camera, CameraOff, Mic, MicOff, RefreshCw, XCircle, Info, Radio, Users, Activity, Volume2, VolumeX, Flame, BatteryCharging } from 'lucide-react'

function Streamer({ roomId, passcode, onExit }) {
  const [localStream, setLocalStream] = useState(null)
  const [isAudioMuted, setIsAudioMuted] = useState(false)
  const [isVideoMuted, setIsVideoMuted] = useState(false)
  const [facingMode, setFacingMode] = useState('environment') // 'user' | 'environment'
  const [economyMode, setEconomyMode] = useState(false)
  const [status, setStatus] = useState('initializing') // 'initializing' | 'streaming' | 'error'
  const [errorMessage, setErrorMessage] = useState('')
  const [viewersCount, setViewersCount] = useState(0)
  const [activeViewersList, setActiveViewersList] = useState([])
  const [torchOn, setTorchOn] = useState(false)
  const [nightVisionOn, setNightVisionOn] = useState(false)

  // Noise Tracking State
  const [volume, setVolume] = useState(0)
  const [barkThreshold, setBarkThreshold] = useState(25)
  const [isBarking, setIsBarking] = useState(false)
  const [localBarkLogs, setLocalBarkLogs] = useState([])
  const [totalBarkDuration, setTotalBarkDuration] = useState(0)

  const socketRef = useRef(null)
  const localVideoRef = useRef(null)
  const nightCanvasRef = useRef(null)
  const nightProcessorVideoRef = useRef(null)
  const nightCanvasStreamRef = useRef(null)
  const nightAnimationFrameRef = useRef(null)
  const originalVideoTrackRef = useRef(null)
  const sirenAudioRef = useRef(null)
  
  // Track multiple peer connections: viewerSocketId -> RTCPeerConnection
  const peerConnections = useRef(new Map())
  const localStreamRef = useRef(null)

  // Web Audio Refs
  const audioCtxRef = useRef(null)
  const animationFrameIdRef = useRef(null)
  const isBarkingRef = useRef(false)
  const barkBoutStartTimeRef = useRef(null)
  const cooldownTimerRef = useRef(null)
  const thresholdRef = useRef(25)

  // Sync threshold ref with slider state
  useEffect(() => {
    thresholdRef.current = barkThreshold
  }, [barkThreshold])

  // Initialize media capturing and socket connections
  useEffect(() => {
    let active = true

    const initialize = async () => {
      try {
        // 1. Get Camera Media stream
        console.log(`Requesting camera. Facing mode: ${facingMode}, economyMode: ${economyMode}`)
        const constraints = {
          video: {
            facingMode: facingMode,
            width: { ideal: economyMode ? 640 : 1280 },
            height: { ideal: economyMode ? 360 : 720 },
            frameRate: { ideal: economyMode ? 15 : 30, max: economyMode ? 20 : 30 }
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true
          }
        }
        const stream = await navigator.mediaDevices.getUserMedia(constraints)
        
        if (!active) {
          stream.getTracks().forEach(t => t.stop())
          return
        }

        localStreamRef.current = stream
        setLocalStream(stream)
        
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream
        }

        // 2. Establish Socket signaling connection
        const socket = io({ withCredentials: true })
        socketRef.current = socket

        socket.on('connect', () => {
          console.log('Connected to signaling server:', socket.id)
          // Create the room
          socket.emit('create-room', { roomId, passcode })
        })

        socket.on('room-created', ({ roomId: createdRoomId }) => {
          console.log(`Room created successfully: ${createdRoomId}`)
          setStatus('streaming')
        })

        socket.on('room-error', ({ message }) => {
          console.error('Room error:', message)
          setStatus('error')
          setErrorMessage(message)
          stopAllStreams()
        })

        socket.on('connect_error', (err) => {
          console.error('Signaling connection rejected:', err.message)
          setStatus('error')
          setErrorMessage('Your session is no longer valid. Please log in again.')
        })

        // WebRTC Signaling: A new viewer wants to connect
        socket.on('viewer-joined', async ({ viewerId }) => {
          console.log(`Viewer requested to join: ${viewerId}`)
          await handleNewViewer(viewerId)
        })

        // WebRTC Signaling: Answer from viewer
        socket.on('webrtc-answer', async ({ viewerId, answer }) => {
          console.log(`Received WebRTC answer from viewer: ${viewerId}`)
          const pc = peerConnections.current.get(viewerId)
          if (pc) {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(answer))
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
              await pc.addIceCandidate(new RTCIceCandidate(candidate))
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

        // Torch toggle request from a viewer
        socket.on('toggle-torch', async ({ viewerId, on }) => {
          console.log(`Received torch toggle request from ${viewerId}: ${on}`)
          try {
            const success = await setTorch(on)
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

        // Night-vision toggle request from a viewer
        socket.on('toggle-night-vision', async ({ viewerId, on }) => {
          console.log(`Received night-vision toggle request from ${viewerId}: ${on}`)
          try {
            const success = await setNightVision(on)
            if (socketRef.current) {
              socketRef.current.emit('night-vision-status', { viewerId, success, on, message: success ? 'OK' : 'Night vision not available' })
            }
          } catch (err) {
            if (socketRef.current) {
              socketRef.current.emit('night-vision-status', { viewerId, success: false, on, message: err.message })
            }
          }
        })

        // Emergency sound toggle request from viewer
        socket.on('toggle-emergency-sound', async ({ viewerId, on }) => {
          console.log(`Received emergency toggle request from ${viewerId}: ${on}`)
          try {
            const success = await setEmergencySound(on)
            if (socketRef.current) {
              socketRef.current.emit('emergency-status', { viewerId, success, on, message: success ? (on ? 'Playing' : 'Stopped') : 'Failed to toggle siren' })
            }
          } catch (err) {
            if (socketRef.current) {
              socketRef.current.emit('emergency-status', { viewerId, success: false, on, message: err.message })
            }
          }
        })

        socket.on('disconnect', () => {
          console.log('Signaling server disconnected.')
          if (active) {
            setStatus('error')
            setErrorMessage('Connection to the server lost. Please retry.')
          }
        })

        // 3. Setup Web Audio Analyser for Barking Detection
        try {
          const audioCtx = new (window.AudioContext || window.webkitAudioContext)()
          audioCtxRef.current = audioCtx
          
          const source = audioCtx.createMediaStreamSource(stream)
          const analyser = audioCtx.createAnalyser()
          analyser.fftSize = 256
          source.connect(analyser)
          
          const dataArray = new Uint8Array(analyser.frequencyBinCount)
          
          const checkVolume = () => {
            if (!analyser || !localStreamRef.current) return

            // Verify if audio track is active and enabled
            const audioTrack = localStreamRef.current.getAudioTracks()[0]
            const isMuted = !audioTrack || !audioTrack.enabled

            let currentVol = 0
            if (!isMuted) {
              analyser.getByteFrequencyData(dataArray)
              let sum = 0
              for (let i = 0; i < dataArray.length; i++) {
                sum += dataArray[i]
              }
              const average = sum / dataArray.length
              
              // Scale volume smoothly (typical speak/bark peaks average around 120-150 out of 255)
              currentVol = Math.min(100, Math.round((average / 150) * 100))
            }

            setVolume(currentVol)

            // BARK DETECTION LOGIC
            const threshold = thresholdRef.current
            const isAboveThreshold = currentVol >= threshold && !isMuted

            if (isAboveThreshold) {
              // Clear cooldown timer
              if (cooldownTimerRef.current) {
                clearTimeout(cooldownTimerRef.current)
                cooldownTimerRef.current = null
              }

              if (!isBarkingRef.current) {
                console.log('🔊 Barking Bout Started!')
                isBarkingRef.current = true
                setIsBarking(true)
                barkBoutStartTimeRef.current = Date.now()
                
                if (socketRef.current) {
                  socketRef.current.emit('bark-start')
                }
              }
            } else {
              // Vol dropped below threshold, check if we should trigger stop cooldown
              if (isBarkingRef.current && !cooldownTimerRef.current) {
                cooldownTimerRef.current = setTimeout(() => {
                  isBarkingRef.current = false
                  setIsBarking(false)

                  const rawDuration = Math.round((Date.now() - barkBoutStartTimeRef.current - 1500) / 1000)
                  const duration = Math.max(1, rawDuration)

                  console.log(`🔇 Barking Bout Finished. Duration: ${duration}s`)
                  
                  if (socketRef.current) {
                    socketRef.current.emit('bark-stop')
                  }

                  // Append local log entry
                  const newLog = {
                    id: Math.random().toString(36).substring(2, 9),
                    startTime: barkBoutStartTimeRef.current,
                    endTime: Date.now() - 1500, // subtract cooldown time
                    duration: duration
                  }

                  setLocalBarkLogs(prev => [newLog, ...prev])
                  setTotalBarkDuration(prev => prev + duration)

                  cooldownTimerRef.current = null
                }, 1500) // 1.5 second silence debounce cooldown
              }
            }

            animationFrameIdRef.current = requestAnimationFrame(checkVolume)
          }

          animationFrameIdRef.current = requestAnimationFrame(checkVolume)

        } catch (audioErr) {
          console.warn('Web Audio analysis failed to initialize:', audioErr)
        }

      } catch (err) {
        console.error('Media or Connection failed:', err)
        if (active) {
          setStatus('error')
          if (err.name === 'NotAllowedError') {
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
      cleanup()
    }
  }, [facingMode, economyMode])

  // Cleanup helper
  const cleanup = () => {
    stopAllStreams()
    
    // Stop Web Audio processing
    if (animationFrameIdRef.current) {
      cancelAnimationFrame(animationFrameIdRef.current)
    }
    // Stop night vision processing if active
    if (nightAnimationFrameRef.current) {
      cancelAnimationFrame(nightAnimationFrameRef.current)
      nightAnimationFrameRef.current = null
    }
    if (nightCanvasStreamRef.current) {
      nightCanvasStreamRef.current.getTracks().forEach(t => t.stop())
      nightCanvasStreamRef.current = null
    }
    if (nightProcessorVideoRef.current) {
      nightProcessorVideoRef.current.pause()
      nightProcessorVideoRef.current.srcObject = null
      if (nightProcessorVideoRef.current.parentNode) nightProcessorVideoRef.current.parentNode.removeChild(nightProcessorVideoRef.current)
      nightProcessorVideoRef.current = null
    }
    if (nightCanvasRef.current) {
      if (nightCanvasRef.current.parentNode) nightCanvasRef.current.parentNode.removeChild(nightCanvasRef.current)
      nightCanvasRef.current = null
    }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close()
    }
    if (sirenAudioRef.current) {
      sirenAudioRef.current.pause()
      sirenAudioRef.current.currentTime = 0
      sirenAudioRef.current = null
    }
    if (cooldownTimerRef.current) {
      clearTimeout(cooldownTimerRef.current)
    }

    if (socketRef.current) {
      socketRef.current.disconnect()
    }
    // Close all peer connections
    peerConnections.current.forEach((pc, id) => {
      pc.close()
    })
    peerConnections.current.clear()
    setViewersCount(0)
    setActiveViewersList([])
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
  const handleNewViewer = async (viewerId) => {
    if (!localStreamRef.current) return

    const configuration = {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' }
      ]
    }

    const pc = new RTCPeerConnection(configuration)
    peerConnections.current.set(viewerId, pc)

    // Add local tracks (Camera & mic) to the peer connection
    try {
      const streamToUse = (nightCanvasStreamRef.current && nightVisionOn) ? nightCanvasStreamRef.current : localStreamRef.current
      streamToUse.getTracks().forEach(track => {
        pc.addTrack(track, streamToUse)
      })
    } catch (err) {
      console.warn('Failed to add tracks for new viewer, falling back to local stream', err)
      localStreamRef.current.getTracks().forEach(track => pc.addTrack(track, localStreamRef.current))
    }

    // ICE Candidates negotiation
    pc.onicecandidate = (event) => {
      if (event.candidate && socketRef.current) {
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
      if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        closePeerConnection(viewerId)
      }
    }

    // Create SDP Offer
    try {
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      
      if (socketRef.current) {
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
      pc.close()
      peerConnections.current.delete(viewerId)
      console.log(`Closed peer connection for: ${viewerId}`)
    }
    updateViewersStatus()
  }

  // Attempt to enable/disable the camera torch (flash) if supported by device
  const setTorch = async (on) => {
    const stream = localStreamRef.current
    if (!stream) return false
    const videoTrack = stream.getVideoTracks()[0]
    if (!videoTrack) return false

    try {
      const capabilities = videoTrack.getCapabilities ? videoTrack.getCapabilities() : {}
      if (!capabilities || !capabilities.torch) {
        console.warn('Torch capability not available on this device/browser.')
        return false
      }

      await videoTrack.applyConstraints({ advanced: [{ torch: !!on }] })
      setTorchOn(!!on)
      return true
    } catch (err) {
      console.error('Failed to set torch state:', err)
      return false
    }
  }

  // Enable/disable a canvas-based 'night vision' video processing pipeline
  const setNightVision = async (on) => {
    if (!localStreamRef.current) return false

    // TURN ON: create a hidden video & canvas pipeline and replace outgoing video tracks
    if (on) {
      try {
        const origTrack = localStreamRef.current.getVideoTracks()[0]
        if (!origTrack) return false
        originalVideoTrackRef.current = origTrack

        // Create hidden video element to play the raw track
        const v = document.createElement('video')
        v.autoplay = true
        v.playsInline = true
        v.muted = true
        v.style.display = 'none'
        v.srcObject = new MediaStream([origTrack])
        nightProcessorVideoRef.current = v
        document.body.appendChild(v)

        // Create canvas for processing
        const canvas = document.createElement('canvas')
        canvas.style.display = 'none'
        nightCanvasRef.current = canvas
        const ctx = canvas.getContext('2d')

        const drawLoop = () => {
          try {
            if (v.readyState >= 2) {
              if (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight) {
                canvas.width = v.videoWidth || 640
                canvas.height = v.videoHeight || 480
              }
              // Apply a quick 'night vision' style: grayscale + boost + hue shift towards green
              ctx.filter = 'grayscale(100%) brightness(1.6) contrast(1.2) hue-rotate(80deg)'
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
            }
          } catch (err) {
            console.debug('Night vision draw error:', err)
          }
          nightAnimationFrameRef.current = requestAnimationFrame(drawLoop)
        }

        nightAnimationFrameRef.current = requestAnimationFrame(drawLoop)

        const processedStream = canvas.captureStream(25)
        nightCanvasStreamRef.current = processedStream
        const processedTrack = processedStream.getVideoTracks()[0]

        // Replace outgoing video sender tracks for all active peer connections
        peerConnections.current.forEach((pc) => {
          try {
            const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video')
            if (sender) {
              sender.replaceTrack(processedTrack).catch(e => console.error('replaceTrack failed', e))
            }
          } catch (e) {
            console.warn('Failed to replace sender track for night vision', e)
          }
        })

        // Show processed output locally
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = processedStream
        }

        setNightVisionOn(true)
        return true
      } catch (err) {
        console.error('Failed to enable night vision:', err)
        return false
      }
    }

    // TURN OFF: revert to original video track
    try {
      const origTrack = originalVideoTrackRef.current || (localStreamRef.current ? localStreamRef.current.getVideoTracks()[0] : null)
      if (!origTrack) return false

      peerConnections.current.forEach((pc) => {
        try {
          const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video')
          if (sender) {
            sender.replaceTrack(origTrack).catch(e => console.error('replaceTrack failed', e))
          }
        } catch (e) {
          console.warn('Failed to restore sender track after night vision', e)
        }
      })

      // Restore local preview
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current
      }

      // Tear down processing pipeline
      if (nightAnimationFrameRef.current) {
        cancelAnimationFrame(nightAnimationFrameRef.current)
        nightAnimationFrameRef.current = null
      }
      if (nightCanvasStreamRef.current) {
        nightCanvasStreamRef.current.getTracks().forEach(t => t.stop())
        nightCanvasStreamRef.current = null
      }
      if (nightProcessorVideoRef.current) {
        nightProcessorVideoRef.current.pause()
        nightProcessorVideoRef.current.srcObject = null
        if (nightProcessorVideoRef.current.parentNode) nightProcessorVideoRef.current.parentNode.removeChild(nightProcessorVideoRef.current)
        nightProcessorVideoRef.current = null
      }
      if (nightCanvasRef.current) {
        if (nightCanvasRef.current.parentNode) nightCanvasRef.current.parentNode.removeChild(nightCanvasRef.current)
        nightCanvasRef.current = null
      }

      setNightVisionOn(false)
      return true
    } catch (err) {
      console.error('Failed to disable night vision:', err)
      return false
    }
  }

  // Play a short loud alert tone on the streamer device to grab attention
  const setEmergencySound = async (on) => {
    try {
      if (!sirenAudioRef.current) {
        const audio = new Audio('/siren.mp3')
        audio.loop = true
        audio.volume = 0.8
        sirenAudioRef.current = audio
      }

      const audio = sirenAudioRef.current
      if (on) {
        if (audio.paused) {
          await audio.play()
        }
      } else {
        audio.pause()
        audio.currentTime = 0
      }
      return true
    } catch (err) {
      console.error('Failed to toggle emergency siren:', err)
      if (sirenAudioRef.current && !on) {
        sirenAudioRef.current.pause()
        sirenAudioRef.current.currentTime = 0
      }
      return false
    }
  }

  const updateViewersStatus = () => {
    const list = []
    peerConnections.current.forEach((pc, id) => {
      list.push({
        id: id.substring(0, 6),
        state: pc.connectionState
      })
    })
    setActiveViewersList(list)
    
    // Count successfully connected peers
    const activePeersCount = Array.from(peerConnections.current.values()).filter(
      pc => pc.connectionState === 'connected' || pc.connectionState === 'new' || pc.connectionState === 'connecting'
    ).length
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
      }
    }
  }

  const switchCamera = () => {
    // Stop tracks to properly swap camera hardware lock on mobile Safari
    stopAllStreams()
    setFacingMode(prev => prev === 'user' ? 'environment' : 'user')
    setStatus('initializing')
  }

  // Formatting helpers
  const formatDuration = (sec) => {
    if (sec < 60) return `${sec}s`
    const mins = Math.floor(sec / 60)
    const secs = sec % 60
    return `${mins}m ${secs}s`
  }

  const formatTime = (timestamp) => {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  }

  return (
    <div className="w-full max-w-5xl z-10 flex flex-col md:flex-row gap-6 items-stretch">
      {/* Left: Video Stream Screen Panel */}
      <div className="flex-grow glass-card border-slate-800/80 overflow-hidden flex flex-col relative min-h-[400px]">
        {/* Video feed element */}
        <div className="relative flex-grow bg-black flex items-center justify-center overflow-hidden">
          {status === 'initializing' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-dark-950 text-slate-400 z-20">
              <RefreshCw className="w-10 h-10 animate-spin text-brand-primary" />
              <p className="text-sm font-semibold tracking-wide">Acquiring Camera Feed...</p>
            </div>
          )}

          {status === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 bg-dark-950 text-slate-400 z-20 text-center">
              <XCircle className="w-12 h-12 text-brand-danger mb-3" />
              <h4 className="text-white font-extrabold mb-1">Camera Stream Failed</h4>
              <p className="text-xs text-slate-500 max-w-sm mb-4">{errorMessage}</p>
              <button onClick={onExit} className="btn-secondary py-2 px-4 text-xs font-semibold">
                Return to Lobby
              </button>
            </div>
          )}

          {/* Recording Feed overlay */}
          {status === 'streaming' && (
            <div className="absolute top-4 left-4 z-20 flex items-center gap-2 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10 text-xs font-bold">
              <span className="recording-dot"></span>
              <span className="text-white uppercase tracking-wider text-[10px]">LIVE FEED</span>
            </div>
          )}

          {/* Active Viewers badge */}
          {status === 'streaming' && (
            <div className="absolute top-4 right-4 z-20 flex items-center gap-1.5 bg-brand-primary/20 backdrop-blur-md border border-brand-primary/30 px-3 py-1.5 rounded-full text-xs font-bold text-brand-primary">
              <Users className="w-3.5 h-3.5" />
              <span>{viewersCount} Viewer{viewersCount !== 1 ? 's' : ''}</span>
            </div>
          )}

          {/* Glowing barking warning overlay */}
          {isBarking && (
            <div className="absolute inset-x-0 bottom-16 top-0 z-10 pointer-events-none border-4 border-brand-accent animate-pulse flex items-center justify-center">
              <div className="bg-brand-accent/20 border border-brand-accent/40 text-brand-accent font-extrabold text-sm px-4 py-2 rounded-xl backdrop-blur-md shadow-2xl flex items-center gap-2 animate-bounce">
                <Flame className="w-4 h-4" />
                <span>SOUND DETECTED (BARK)</span>
              </div>
            </div>
          )}

          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover transform ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
          />

          {/* Mute overlays */}
          {isVideoMuted && (
            <div className="absolute inset-0 bg-dark-950/90 flex flex-col items-center justify-center text-slate-400">
              <CameraOff className="w-12 h-12 text-slate-500 mb-2" />
              <p className="text-sm font-semibold">Camera output paused</p>
            </div>
          )}
        </div>

        {/* Video stream controls */}
        <div className="p-5 bg-dark-900 border-t border-slate-800/60 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={toggleAudio}
              disabled={status !== 'streaming'}
              className={`p-3.5 rounded-xl border transition-all ${
                isAudioMuted
                  ? 'bg-brand-danger/20 border-brand-danger/40 text-brand-danger hover:bg-brand-danger/30'
                  : 'bg-slate-800/80 border-slate-700/60 text-slate-200 hover:bg-slate-700'
              }`}
              title={isAudioMuted ? 'Unmute Mic' : 'Mute Mic'}
            >
              {isAudioMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            <button
              onClick={toggleVideo}
              disabled={status !== 'streaming'}
              className={`p-3.5 rounded-xl border transition-all ${
                isVideoMuted
                  ? 'bg-brand-danger/20 border-brand-danger/40 text-brand-danger hover:bg-brand-danger/30'
                  : 'bg-slate-800/80 border-slate-700/60 text-slate-200 hover:bg-slate-700'
              }`}
              title={isVideoMuted ? 'Resume Video' : 'Pause Video'}
            >
              {isVideoMuted ? <CameraOff className="w-5 h-5" /> : <Camera className="w-5 h-5" />}
            </button>
            <button
              onClick={() => setEconomyMode(prev => !prev)}
              disabled={status === 'error'}
              className={`p-3.5 rounded-xl border transition-all ${
                economyMode
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 hover:bg-emerald-500/30'
                  : 'bg-slate-800/80 border-slate-700/60 text-slate-200 hover:bg-slate-700'
              }`}
              title={economyMode ? 'Disable Economy Mode' : 'Enable Economy Mode'}
            >
              <BatteryCharging className="w-5 h-5" />
            </button>
            <button
              onClick={switchCamera}
              disabled={status === 'error'}
              className="p-3.5 rounded-xl bg-slate-800/80 border border-slate-700/60 text-slate-200 hover:bg-slate-700 hover:rotate-180 transition-all duration-300"
              title="Flip Camera"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
          </div>

          <button onClick={onExit} className="btn-danger py-3 px-5 flex items-center gap-2">
            <XCircle className="w-4 h-4" />
            <span>Stop Stream</span>
          </button>
        </div>
      </div>

      {/* Right: Noise Monitor & Status Panel */}
      <div className="w-full md:w-80 glass-card border-slate-800/80 p-6 flex flex-col justify-between shrink-0 gap-6">
        <div className="space-y-6">
          <div className="flex items-center gap-2 border-b border-slate-800/60 pb-3">
            <Radio className="w-5 h-5 text-brand-primary animate-pulse" />
            <h3 className="font-extrabold text-lg text-white">Console Status</h3>
          </div>

          {/* Sound Level HUD */}
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex justify-between items-center text-xs text-slate-400 font-bold uppercase tracking-wider">
                <span className="flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-brand-secondary" />
                  Acoustic Input
                </span>
                <span className="font-mono text-brand-secondary">{isAudioMuted ? 'Muted' : `${volume}%`}</span>
              </div>
              
              {/* Dynamic volume level bar */}
              <div className="h-2.5 w-full bg-dark-950 rounded-full overflow-hidden border border-slate-800/60 relative">
                <div
                  className={`h-full transition-all duration-75 rounded-full bg-gradient-to-r ${
                    volume >= barkThreshold
                      ? 'from-brand-primary via-brand-accent to-pink-500'
                      : 'from-brand-secondary to-brand-primary'
                  }`}
                  style={{ width: `${isAudioMuted ? 0 : volume}%` }}
                ></div>
                {/* Visual Threshold Pointer Line */}
                <div 
                  className="absolute top-0 bottom-0 w-0.5 bg-brand-danger shadow-[0_0_4px_#ef4444] z-10" 
                  style={{ left: `${barkThreshold}%` }}
                  title={`Barking Threshold (${barkThreshold}%)`}
                ></div>
              </div>
            </div>

            {/* Threshold setting slider */}
            <div className="space-y-1.5 p-3 rounded-xl bg-dark-950/60 border border-slate-800/60">
              <div className="flex justify-between items-center text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                <span>Mic Sensitivity</span>
                <span className="text-slate-300 font-bold">{barkThreshold}%</span>
              </div>
              <input
                type="range"
                min="5"
                max="80"
                value={barkThreshold}
                onChange={(e) => setBarkThreshold(Number(e.target.value))}
                className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-brand-primary"
              />
              <p className="text-[9px] text-slate-500 leading-normal">
                Adjust slider to set barking volume trigger point.
              </p>
            </div>
          </div>

          {/* Bark Logs summary HUD */}
          <div className="p-3.5 rounded-xl bg-dark-950/60 border border-slate-800/60 space-y-3">
            <div className="flex items-center gap-1.5 text-slate-400 font-bold uppercase tracking-wider text-[9px] border-b border-slate-800/40 pb-2">
              <Activity className="w-3.5 h-3.5 text-brand-accent" />
              Noise Analytics
            </div>
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="p-2 bg-dark-900 border border-slate-800/40 rounded-lg">
                <span className="text-slate-500 text-[8px] font-bold uppercase tracking-wider block">Bouts</span>
                <span className="text-white text-base font-extrabold">{localBarkLogs.length}</span>
              </div>
              <div className="p-2 bg-dark-900 border border-slate-800/40 rounded-lg">
                <span className="text-slate-500 text-[8px] font-bold uppercase tracking-wider block">Total Bark</span>
                <span className="text-brand-accent text-base font-extrabold">{formatDuration(totalBarkDuration)}</span>
              </div>
            </div>

            {/* Local timeline log listing */}
            <div className="space-y-1.5 pt-1">
              <span className="text-slate-500 text-[8px] font-bold uppercase tracking-wider block">Acoustic Events</span>
              {localBarkLogs.length === 0 ? (
                <p className="text-[10px] text-slate-500 italic text-center py-1">No barking logs recorded yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-[110px] overflow-y-auto pr-1">
                  {localBarkLogs.map((log) => (
                    <div key={log.id} className="flex justify-between items-center text-[10px] p-1.5 bg-dark-900 rounded border border-slate-800/30">
                      <span className="font-mono text-slate-400 font-semibold">{formatTime(log.startTime)}</span>
                      <span className="badge bg-brand-accent/10 border border-brand-accent/20 text-brand-accent px-1.5 py-0">
                        {log.duration}s
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Details list */}
          <div className="p-3 rounded-xl bg-dark-950/60 border border-slate-800/60 space-y-2.5 text-xs">
            <div className="flex justify-between items-center">
              <span className="text-slate-500 font-bold uppercase tracking-wider text-[9px]">Camera Room</span>
              <span className="font-semibold text-slate-200 text-xs tracking-wide">{roomId}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500 font-bold uppercase tracking-wider text-[9px]">Passcode</span>
              <span className="font-mono bg-dark-900 border border-slate-800/80 text-brand-secondary font-bold px-2 py-0.5 rounded text-xs tracking-widest">{passcode}</span>
            </div>
            <div className="flex justify-between items-center pt-2">
              <span className="text-slate-500 font-bold uppercase tracking-wider text-[9px]">Economy Mode</span>
              <span className={`font-semibold text-xs ${economyMode ? 'text-emerald-300' : 'text-slate-400'}`}>
                {economyMode ? 'Enabled' : 'Disabled'}
              </span>
            </div>
          </div>
        </div>

        {/* Security / Help note */}
        <div className="p-4 rounded-xl bg-dark-950/40 border border-slate-800/40 text-[10px] text-slate-500 leading-normal flex gap-2.5">
          <Info className="w-4 h-4 text-brand-secondary shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-slate-400 block mb-0.5">Live Sound Streaming</span>
            Noise levels are computed directly on device. If microphone is muted, barking tracking is temporarily suspended.
          </div>
        </div>
      </div>
    </div>
  )
}

export default Streamer
