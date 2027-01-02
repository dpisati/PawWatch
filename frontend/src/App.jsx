import { t } from './i18n'
import { restoreViewer, clearViewer } from './monitor'
import Settings from './ui/Settings'
import React, { useState } from 'react'
import Install from './components/Install'
import RoomAccess from './components/RoomAccess'
import Streamer from './components/Streamer'
import Viewer from './components/Viewer'
import Welcome from './components/Welcome'
import AdminPanel from './components/AdminPanel'
import ChangePassword from './components/ChangePassword'
import { AuthProvider, useAuth } from './context/AuthContext'
import { LogOut, Users, Loader2, ShieldCheck } from 'lucide-react'

function App() {
  return (
    <AuthProvider>
      <AppGate />
    </AuthProvider>
  )
}

function AppGate() {
  const { user, loading, unavailable, refresh } = useAuth()

  if (loading) {
    return (
      <div className="flex-grow min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
      </div>
    )
  }

  if (!user && unavailable) return <main className="welcome"><div className="text-center">
    <p role="status">{t(typeof unavailable === "string" ? unavailable : "Reconnecting to PawWatch…")}</p>
    <button className="btn-primary mt-4" onClick={refresh}>{t("Retry")}</button>
  </div></main>
  if (!user) return <Welcome />

  return <MainApp key={user.id} />
}

function MainApp() {
  const [signingOut, setSigningOut] = useState(false)
  const [notice, setNotice] = useState("")
  const { user, logout, refresh } = useAuth()
  const [lobbyPanel, setLobbyPanel] = useState('room') // 'room' | 'admin' | 'password'
  const [restored] = useState(() => restoreViewer(user))
  const [view, setView] = useState(restored ? 'viewer' : 'lobby') // 'lobby' | 'streamer' | 'viewer'
  const [roomData, setRoomData] = useState(restored || { roomId: '', passcode: '' })

  const handleStartStreaming = (roomId, passcode, ticket) => {
    setRoomData({ roomId, passcode, ticket })
    setView('streamer')
  }

  const handleStartWatching = (roomId, passcode, ticket) => {
    setRoomData({ roomId, passcode, ticket })
    setView('viewer')
  }

  const handleExit = reason => {
    clearViewer()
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
          <button className="wordmark" aria-label={t("PawWatch home")} onClick={() => setLobbyPanel('room')}>
            <img className="paw-symbol" src="/about/terrier-mark.svg" width="36" height="36" alt=""/> PawWatch
          </button>
          <div className="account-links">
            <Settings showLabel onPassword={() => setLobbyPanel('password')}/>
            {user.isMaster && (
              <button onClick={() => window.location.assign('/master')} aria-label={t("Manage rooms")} title={t("Manage rooms")}>
                <ShieldCheck size={18} /><span>{t("Manage rooms")}</span>
              </button>
            )}
            {user.isAdmin && (
              <button
                onClick={() => setLobbyPanel('admin')}
                aria-label={t("Manage access")} title={t("Manage access")}
              >
                <Users size={18} /><span>{t("Manage access")}</span>
              </button>
            )}
            <button
              disabled={signingOut}
              onClick={async () => {
                setSigningOut(true)
                try { await logout() } catch (err) { setNotice(err.message) }
                finally { setSigningOut(false) }
              }}
              aria-label={t("Log out")} title={`${t("Log out")} (${user.email})`}
            >
              <LogOut size={18} /><span>{t("Log out")}</span>
            </button>
          </div>
        </header>

      {/* Main Content Area */}
      <main className="flex-grow flex items-center justify-center z-10 px-4 py-8">
        {notice && <button className="access-notice" onClick={()=>setNotice('')}>{t(notice)} ×</button>}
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
        <span>{t("Saved rooms are linked to your account. Use Forget on shared devices.")}</span>
        <a href="/about/" target="_blank" rel="noopener noreferrer">{t("About PawWatch ↗")}</a>
        <Install/>
      </footer>
    </div>
  )
}

export default App
