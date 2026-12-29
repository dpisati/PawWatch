import PasswordInput from '../ui/PasswordInput'
import { t, portuguese } from '../i18n'
import Settings from '../ui/Settings'
import ConfirmAction from '../ui/ConfirmAction'
import React, { useEffect, useRef, useState } from 'react'
import { Lock, Unlock, LogOut, ShieldCheck, XCircle } from 'lucide-react'

const time = stamp => new Date(stamp).toLocaleString(document.documentElement.lang, { dateStyle:'short', timeStyle:'short' })

async function request(path, body, csrf) {
  const headers = { 'X-PawWatch':'master' }
  if (body) headers['Content-Type'] = 'application/json'
  if (csrf) headers['X-CSRF-Token'] = csrf
  const response = await fetch('/api/master/' + path, {
    cache:'no-store', method:body ? 'POST' : 'GET', headers,
    body:body && JSON.stringify(body)
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(data.error || 'Request failed.'), { status:response.status })
  if (path === 'rooms' ? !Array.isArray(data.rooms) : !(data.ok || data.csrf)) throw Error()
  return data
}

export default function Master() {
  const [session, setSession] = useState(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [loading, setLoading] = useState(true)
  const [available, setAvailable] = useState(false)
  const [filter, setFilter] = useState('')
  const sequence = useRef(0)
  const submitting = useRef(false)
  const [offline, setOffline] = useState(false)

  async function refresh(afterLogin = false) {
    if (submitting.current && !afterLogin) return
    const current = ++sequence.current
    try {
      const data = await request('rooms')
      if (sequence.current !== current) return
      setOffline(false)
      setAvailable(true)
      setSession({ ...data, expires: data.remainingMs == null ? data.expires : Date.now() + data.remainingMs })
      setLoading(false)
    } catch (err) {
      if (sequence.current !== current) return
      if (session && (!err.status || err.status >= 500) && Date.now() < session.expires) {
        setOffline(true)
        return
      }
      setOffline(false)
      setSession(null)
      setAvailable(err.status === 401)
      setLoading(false)
      setError(err.status === 401 ? (afterLogin === 'login' ? 'Session not saved. Allow cookies for this site.' : '') : err.status ? err.message : 'Cannot reach PawWatch. Reload to retry.')
    }
  }

  const expires = session?.expires
  useEffect(() => {
    if (!expires) return
    const timeout = setTimeout(() => {
      ++sequence.current
      setSession(null)
      setFilter('')
    }, Math.max(0, expires - Date.now()))
    return () => clearTimeout(timeout)
  }, [expires])
  const signedIn = !!session
  useEffect(() => {
    if (!signedIn) {
      refresh()
      return () => { ++sequence.current }
    }
    const timer = setInterval(refresh, 5000)
    const resume = () => refresh()
    window.addEventListener('online', resume)
    window.addEventListener('pageshow', resume)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', resume)
      window.removeEventListener('pageshow', resume)
      ++sequence.current
    }
  }, [signedIn])

  async function submit(path, body) {
    if (submitting.current) return
    submitting.current = true
    setPending(true)
    setError('')
    ++sequence.current
    try {
      await request(path, body, session?.csrf)
      ++sequence.current
      if (path === 'logout') {
        setSession(null)
        setFilter('')
      } else await refresh(path)
    } catch (err) {
      if (err.status === 401) setSession(null)
      setError(err.status ? err.message : 'Request could not be confirmed. Check the connection and retry.')
    } finally { submitting.current = false; setPending(false) }
  }

  function login(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    submit('login', Object.fromEntries(data))
  }

  function control(room, action, viewer) {
    submit('rooms/' + room.id, { action, viewerId:viewer?.id, confirm:action === 'close' ? room.id : undefined })
  }

  const rooms = session?.rooms || []
  const viewerCount = rooms.reduce((n,r)=>n+r.viewers.length,0)
  const visible = rooms.filter(r => r.name.includes(filter.trim().toLowerCase()))
  return <main className="room-home min-h-screen px-4 py-8">
    <div className={'mx-auto admin ' + (session ? 'max-w-3xl' : 'max-w-md')}>
      <div className="admin-heading flex items-center justify-between mb-6">
        <a className="wordmark" href="/"><img className="paw-symbol" src="/about/terrier-mark.svg" width="36" height="36" alt=""/>PawWatch</a>
        <Settings/>
        {session && <button className="flex items-center gap-2 p-2" disabled={pending}
          onClick={()=>submit('logout', {})}><LogOut size={17}/>{t("Sign out")}</button>}
      </div>
      <section className="glass-card p-5 sm:p-8">
        <div className="flex gap-2 items-center text-sm font-semibold text-teal-800">
          <ShieldCheck size={18}/> {t("Master admin")}
        </div>
        {offline && <p role="status">{t("Sessions unavailable. Retrying…")}</p>}
        {error && <div className="my-3 text-red-800" role="alert">{t(error)}</div>}
        {loading ? <p>{t("Checking session…")}</p> : !available ?
          <button className="underline" onClick={()=>window.location.reload()}>{t("Check again")}</button> : !session ?
          <form className="space-y-4 mt-3" onSubmit={login}>
            <h1 className="text-2xl font-bold">{t("Manage rooms")}</h1>
            <p className="text-sm">{t("Use the separate room panel email and password.")}</p>
            <label className="block">{t("Email")}<input className="glass-input w-full mt-1" type="email" name="email" autoComplete="email" required/></label>
            <div><label htmlFor="master-password" className="block mb-1">{t("Password")}</label><PasswordInput id="master-password" className="glass-input w-full" name="password" autoComplete="current-password" required/></div>
            <button type="submit" disabled={pending} className="btn-accent w-full">{t("Sign in")}</button>
          </form> : <>
          <h1 className="text-2xl font-bold mt-2">{t("Rooms ·")} {rooms.length}</h1>
          <p>{rooms.filter(r=>r.host).length} online · {viewerCount} {viewerCount === 1 ? t('viewer') : t('viewers')} {t("· Updates every 5 seconds")}</p>
          <p>{t("Lock a room to prevent new joins, including reconnects. Connected viewers stay until disconnected.")}</p>
          <input className="glass-input w-full mt-3" type="search" aria-label={t("Find a room")} placeholder={t("Find a room")} value={filter} onChange={e=>setFilter(e.target.value)}/>
          {!visible.length && <p>{rooms.length ? t('No matching rooms.') : t('No open rooms right now.')}</p>}
          {visible.map(room => <article key={room.id}>
            <div className="flex flex-wrap justify-between items-center gap-2">
              <h3>{room.name}</h3>
              <span className={'rounded-full px-3 py-1 text-xs font-semibold ' + (room.host ? 'bg-teal-50 text-teal-900' : 'bg-amber-50 text-amber-900')}>
                {room.host ? t('Online') : t('Reconnecting')} · {room.locked ? t('Locked') : t('Open')}
              </span>
            </div>
            <p>{room.host?.email || t('Waiting for camera')} {t("· Started")} {time(room.createdAt)}</p>
            <div className="actions">
              <button disabled={pending} onClick={()=>control(room,room.locked?'unlock':'lock')}>
                {room.locked ? <Unlock size={15}/> : <Lock size={15}/>}
                {room.locked ? t('Unlock room') : t('Lock room')}
              </button>
              <ConfirmAction title={t("Close room for everyone?")} action={t("Close room")} message={portuguese() ? `Fechar “${room.name}” desconecta todos e invalida o código e os acessos salvos permanentemente. Um novo código inicia outro histórico.` : `Closing “${room.name}” disconnects everyone and permanently retires this code and its saved passes. A new code starts a separate history.`}>
                <button className="danger" disabled={pending} onClick={()=>control(room,'close')}><XCircle size={16}/>{t("Close room")}</button>
              </ConfirmAction>
            </div>
            <strong>{t("Viewers ·")} {room.viewers.length}</strong>
            {room.viewers.map(v => <div className="participant mt-2" key={v.id}>
              <span className="min-w-0">{v.email}<small>{t("Joined")} {time(v.joinedAt)}</small></span>
              <ConfirmAction title={t("Disconnect viewer?")} action={t("Disconnect")} message={portuguese() ? `Desconectar ${v.email} de “${room.name}”?` : `Disconnect ${v.email} from “${room.name}”?`}>
                <button disabled={pending} onClick={()=>control(room,'disconnect',v)}>{t("Disconnect")}</button>
              </ConfirmAction>
            </div>)}
          </article>)}
          <small className="pt-4">{t("Session expires")} {time(expires)} {t("· Camera feeds and codes stay private.")}</small>
        </>}
      </section>
    </div>
  </main>
}
