import React, { useState, useEffect } from 'react'
import { Video, Eye, Key, Tv, ShieldCheck, AlertCircle } from 'lucide-react'

function RoomAccess({ onStartStreaming, onStartWatching }) {
  const [activeTab, setActiveTab] = useState('viewer') // 'viewer' | 'streamer'
  const [roomId, setRoomId] = useState('')
  const [passcode, setPasscode] = useState('')
  const [error, setError] = useState('')

  // Generate a random room ID and passcode for streamer convenience
  useEffect(() => {
    if (activeTab === 'streamer') {
      const randomId = 'room-' + Math.random().toString(36).substring(2, 7)
      const randomPass = Math.floor(1000 + Math.random() * 9000).toString()
      setRoomId(randomId)
      setPasscode(randomPass)
    } else {
      setRoomId('')
      setPasscode('')
    }
    setError('')
  }, [activeTab])

  const handleSubmit = (e) => {
    e.preventDefault()
    setError('')

    const cleanRoomId = roomId.trim().toLowerCase()
    const cleanPasscode = passcode.trim()

    if (!cleanRoomId) {
      setError('Please enter a room name.')
      return
    }
    if (!cleanPasscode) {
      setError('Please enter a passcode.')
      return
    }

    if (activeTab === 'streamer') {
      onStartStreaming(cleanRoomId, cleanPasscode)
    } else {
      onStartWatching(cleanRoomId, cleanPasscode)
    }
  }

  return (
    <div className="w-full max-w-md z-10">
      {/* Premium Glassmorphic Card Container */}
      <div className="glass-card overflow-hidden border-slate-800/80 hover:shadow-brand-primary/10 transition-all duration-300">
        
        {/* Glow Header Accent */}
        <div className="h-1.5 w-full bg-gradient-to-r from-brand-primary via-brand-accent to-brand-secondary animate-pulse-slow"></div>
        
        <div className="p-8">
          {/* Header titles */}
          <div className="text-center mb-8">
            <h2 className="text-2xl font-extrabold tracking-tight text-white mb-2">
              Welcome to PawWatch
            </h2>
            <p className="text-slate-400 text-sm">
              Deploy your old smartphone as a surveillance camera and view in low latency from anywhere.
            </p>
          </div>

          {/* Tab Selector */}
          <div className="flex p-1 bg-dark-950/80 rounded-xl border border-slate-800/60 mb-6">
            <button
              onClick={() => setActiveTab('viewer')}
              className={`flex-grow flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-semibold tracking-wide transition-all ${
                activeTab === 'viewer'
                  ? 'bg-slate-800 text-white shadow-md shadow-black/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Eye className="w-4 h-4" />
              Watch Client
            </button>
            <button
              onClick={() => setActiveTab('streamer')}
              className={`flex-grow flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-semibold tracking-wide transition-all ${
                activeTab === 'streamer'
                  ? 'bg-slate-800 text-white shadow-md shadow-black/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Video className="w-4 h-4" />
              Camera Setup
            </button>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-brand-danger/10 border border-brand-danger/20 text-brand-danger text-sm font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Room ID Input */}
            <div className="space-y-2">
              <label className="text-xs font-bold tracking-wider text-slate-400 uppercase flex items-center gap-1.5">
                <Tv className="w-3.5 h-3.5 text-slate-500" />
                Room Identifier
              </label>
              <input
                type="text"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                placeholder="e.g. living-room"
                className="w-full glass-input"
                autoComplete="off"
              />
              {activeTab === 'streamer' && (
                <p className="text-[10px] text-slate-500 leading-normal">
                  Give this room a descriptive name so viewers know which camera they are joining.
                </p>
              )}
            </div>

            {/* Passcode Input */}
            <div className="space-y-2">
              <label className="text-xs font-bold tracking-wider text-slate-400 uppercase flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-slate-500" />
                Access Passcode
              </label>
              <input
                type="text"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter passcode"
                className="w-full glass-input"
                autoComplete="off"
              />
              <p className="text-[10px] text-slate-500 leading-normal">
                {activeTab === 'streamer' 
                  ? 'Keep this passcode secure. Viewers must enter it to watch the camera.'
                  : 'Requires the 4-digit code generated when setting up the camera.'
                }
              </p>
            </div>

            {/* Submit Button */}
            <div className="pt-2">
              {activeTab === 'streamer' ? (
                <button type="submit" className="w-full btn-primary flex items-center justify-center gap-2">
                  <Video className="w-5 h-5" />
                  Launch Camera Streamer
                </button>
              ) : (
                <button type="submit" className="w-full btn-accent flex items-center justify-center gap-2">
                  <Eye className="w-5 h-5" />
                  Connect Watcher Screen
                </button>
              )}
            </div>
          </form>

          {/* Quick Notice Panel */}
          <div className="mt-6 p-4 rounded-xl bg-dark-950/60 border border-slate-800/40 text-[11px] text-slate-500 leading-relaxed flex gap-2.5">
            <ShieldCheck className="w-4 h-4 text-brand-primary shrink-0 mt-0.5" />
            <div>
              <span className="text-slate-400 font-semibold block mb-0.5">Secure Peer-to-Peer Encryption</span>
              All streams flow directly between your devices via WebRTC. Video does not go to external cloud servers, guaranteeing absolute privacy for your home.
            </div>
          </div>

        </div>
      </div>
    </div>
  )
}

export default RoomAccess
