import React, { useState } from 'react'
import RoomAccess from './components/RoomAccess'
import Streamer from './components/Streamer'
import Viewer from './components/Viewer'
import Login from './components/Login'
import AdminPanel from './components/AdminPanel'
import ChangePassword from './components/ChangePassword'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ShieldAlert, PawPrint, LogOut, Users, KeyRound, Loader2 } from 'lucide-react'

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

  if (!user) {
    return (
      <div className="flex-grow flex flex-col min-h-screen relative overflow-hidden">
        <div className="absolute inset-0 grid-bg pointer-events-none opacity-40 z-0"></div>
        <main className="flex-grow flex items-center justify-center z-10 px-4 py-8">
          <Login />
        </main>
      </div>
    )
  }

  return <MainApp />
}

function MainApp() {
  const { user, logout } = useAuth()
  const [lobbyPanel, setLobbyPanel] = useState('room') // 'room' | 'admin' | 'password'
  const [view, setView] = useState('lobby') // 'lobby' | 'streamer' | 'viewer'
  const [roomData, setRoomData] = useState({ roomId: '', passcode: '' })

  const handleStartStreaming = (roomId, passcode) => {
    setRoomData({ roomId, passcode })
    setView('streamer')
  }

  const handleStartWatching = (roomId, passcode) => {
    setRoomData({ roomId, passcode })
    setView('viewer')
  }

  const handleExit = () => {
    setView('lobby')
    setRoomData({ roomId: '', passcode: '' })
  }

  return (
    <div className="flex-grow flex flex-col min-h-screen relative overflow-hidden">
      {/* Background Grid Pattern Overlay */}
      <div className="absolute inset-0 grid-bg pointer-events-none opacity-40 z-0"></div>

      {/* Conditional Header - Only display on lobby view */}
      {view === 'lobby' && (
        <header className="z-10 w-full px-6 py-5 flex items-center justify-between border-b border-slate-800/40 bg-dark-950/20 backdrop-blur-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-brand-primary to-brand-secondary flex items-center justify-center shadow-lg shadow-brand-primary/20">
              <PawPrint className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="font-extrabold text-xl tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-400 bg-clip-text text-transparent">
                PawWatch
              </h1>
              <p className="text-[10px] text-slate-500 font-semibold tracking-wider uppercase">
                Homelab Sec Cam
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-dark-900/60 border border-slate-800/80 text-xs text-slate-400 font-medium">
              <span className="w-2 h-2 rounded-full bg-brand-success inline-block"></span>
              Homelab Active
            </div>
            {user.isAdmin && (
              <button
                onClick={() => setLobbyPanel('admin')}
                title="Manage users"
                className="p-2 rounded-lg hover:bg-slate-800/60 text-slate-400 hover:text-white transition-colors"
              >
                <Users className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={() => setLobbyPanel('password')}
              title="Change password"
              className="p-2 rounded-lg hover:bg-slate-800/60 text-slate-400 hover:text-white transition-colors"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              onClick={logout}
              title={`Log out (${user.email})`}
              className="p-2 rounded-lg hover:bg-slate-800/60 text-slate-400 hover:text-white transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {/* Main Content Area */}
      <main className="flex-grow flex items-center justify-center z-10 px-4 py-8">
        {view === 'lobby' && lobbyPanel === 'admin' && (
          <AdminPanel onClose={() => setLobbyPanel('room')} />
        )}

        {view === 'lobby' && lobbyPanel === 'password' && (
          <ChangePassword onClose={() => setLobbyPanel('room')} />
        )}

        {view === 'lobby' && lobbyPanel === 'room' && (
          <RoomAccess
            onStartStreaming={handleStartStreaming}
            onStartWatching={handleStartWatching}
          />
        )}
        
        {view === 'streamer' && (
          <Streamer 
            roomId={roomData.roomId} 
            passcode={roomData.passcode} 
            onExit={handleExit} 
          />
        )}
        
        {view === 'viewer' && (
          <Viewer 
            roomId={roomData.roomId} 
            passcode={roomData.passcode} 
            onExit={handleExit} 
          />
        )}
      </main>

      {/* Footer - Only on lobby */}
      {view === 'lobby' && (
        <footer className="z-10 w-full text-center py-6 text-xs text-slate-600 border-t border-slate-900 bg-dark-950/30 backdrop-blur-xs">
          <p className="flex items-center justify-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-slate-500" />
            Ensure your connection is secure (HTTPS) to enable old-phone camera capture.
          </p>
        </footer>
      )}
    </div>
  )
}

export default App
