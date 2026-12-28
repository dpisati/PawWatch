import React, { useState } from 'react'
import Install from './components/Install'
import RoomAccess from './components/RoomAccess'
import Streamer from './components/Streamer'
import Viewer from './components/Viewer'
import Welcome from './components/Welcome'
import AdminPanel from './components/AdminPanel'
import ChangePassword from './components/ChangePassword'
import { AuthProvider, useAuth } from './context/AuthContext'
import { LogOut, Users, KeyRound, Loader2 } from 'lucide-react'

function App() {
  return (
    <AuthProvider>
      <AppGate />
    </AuthProvider>
  )
}

function AppGate() {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="flex-grow min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
      </div>
    )
  }

  if (!user) return <Welcome />

  return <MainApp key={user.id} />
}

function MainApp() {
  const [notice, setNotice] = useState("")
  const { user, logout, refresh } = useAuth()
  const [lobbyPanel, setLobbyPanel] = useState('room') // 'room' | 'admin' | 'password'
  const [view, setView] = useState('lobby') // 'lobby' | 'streamer' | 'viewer'
  const [roomData, setRoomData] = useState({ roomId: '', passcode: '' })

  const handleStartStreaming = (roomId, passcode, ticket) => {
    setRoomData({ roomId, passcode, ticket })
    setView('streamer')
  }

  const handleStartWatching = (roomId, passcode, ticket) => {
    setRoomData({ roomId, passcode, ticket })
    setView('viewer')
  }

  const handleExit = reason => {
    setNotice(typeof reason === 'string' ? reason : '')
    refresh()
    setView('lobby')
    setRoomData({ roomId: '', passcode: '' })
  }

  if (view === 'viewer') return <Viewer {...roomData} onExit={handleExit} />

  if (view === 'streamer') return <Streamer {...roomData} onExit={handleExit} />

  return (
    <div className="room-home flex-grow flex flex-col min-h-screen">
        <header className="flex items-center justify-between px-3 sm:px-6 py-3 border-b">
          <button className="wordmark" aria-label="PawWatch home" onClick={() => setLobbyPanel('room')}>
            <img className="paw-symbol" src="/about/terrier-mark.svg" width="36" height="36" alt=""/> PawWatch
          </button>
          <div className="account-links">
            {user.isAdmin && (
              <button
                onClick={() => setLobbyPanel('admin')}
                title="Admin panel"
                className="p-2 rounded-lg hover:bg-slate-800/60 text-slate-400 hover:text-white transition-colors"
              >
                <Users size={18} /><span>Admin panel</span>
              </button>
            )}
            <button
              onClick={() => setLobbyPanel('password')}
              title="Change password"
              className="p-2 rounded-lg hover:bg-slate-800/60 text-slate-400 hover:text-white transition-colors"
            >
              <KeyRound size={18} /><span>Change password</span>
            </button>
            <button
              onClick={logout}
              aria-label="Log out" title={`Log out (${user.email})`}
              className="p-2 rounded-lg hover:bg-slate-800/60 text-slate-400 hover:text-white transition-colors"
            >
              <LogOut size={18} /><span>Log out</span>
            </button>
          </div>
        </header>

      {/* Main Content Area */}
      <main className="flex-grow flex items-center justify-center z-10 px-4 py-8">
        {notice && <button className="access-notice" onClick={()=>setNotice('')}>{notice} ×</button>}
        {user.isAdmin && lobbyPanel === 'admin' && (
          <AdminPanel onWatch={room => {setRoomData(room); setView("viewer")}} onClose={() => setLobbyPanel('room')} />
        )}

        {lobbyPanel === 'password' && (
          <ChangePassword onClose={() => setLobbyPanel('room')} />
        )}

        {(lobbyPanel === 'room' || (!user.isAdmin && lobbyPanel === 'admin')) && (
          <RoomAccess
            onStartStreaming={handleStartStreaming}
            onStartWatching={handleStartWatching}
          />
        )}

      </main>

      <footer className="flex flex-wrap items-center justify-center gap-3 text-xs text-center">
        <span>Saved rooms are linked to your account. Use Forget on shared devices.</span>
        <Install/>
      </footer>
    </div>
  )
}

export default App
