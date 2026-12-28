import React, { useEffect, useRef, useState } from 'react'
import { Lock, Unlock, LogOut, ShieldCheck, XCircle } from 'lucide-react'

const time = stamp => new Date(stamp).toLocaleString([], { dateStyle:'short', timeStyle:'short' })

async function request(path, body, csrf) {
  const headers = { 'X-PawWatch':'master' }
  if (body) headers['Content-Type'] = 'application/json'
  if (csrf) headers['X-CSRF-Token'] = csrf
  const response = await fetch('/api/master/' + path, {
    cache:'no-store', method:body ? 'POST' : 'GET', headers,
    body:body && JSON.stringify(body)
  })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.error || 'Request failed.'), { status:response.status })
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

  async function refresh() {
    const current = ++sequence.current
    try {
      const data = await request('rooms')
      if (sequence.current !== current) return
      setAvailable(true)
      setSession(data)
      setLoading(false)
    } catch (err) {
      if (sequence.current !== current) return
      setSession(null)
      setAvailable(err.status === 401)
      setLoading(false)
      setError(err.status === 401 ? '' : err.status ? err.message : 'Cannot reach PawWatch. Reload to retry.')
    }
  }

  const expires = session?.expires
  useEffect(() => {
    if (!expires) {
      refresh()
      return () => { ++sequence.current }
    }
    const timer = setInterval(refresh, 5000)
    window.addEventListener('pageshow', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pageshow', refresh)
      ++sequence.current
    }
  }, [expires])

  async function submit(path, body) {
    setPending(true)
    setError('')
    ++sequence.current
    try {
      await request(path, body, session?.csrf)
      ++sequence.current
      if (path === 'logout') {
        setSession(null)
        setFilter('')
      } else await refresh()
    } catch (err) {
      if (err.status === 401) setSession(null)
      setError(err.status ? err.message : 'Request could not be confirmed. Check the connection and retry.')
    } finally { setPending(false) }
  }

  function login(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    form.reset()
    submit('login', Object.fromEntries(data))
  }

  function control(room, action, viewer) {
    if (action === 'close' && !window.confirm('Close “' + room.name + '” for everyone? This disconnects the host and all viewers, permanently retires this code and invalidates saved passes. A new code starts a separate history.')) return
    if (viewer && !window.confirm('Disconnect ' + viewer.email + ' from “' + room.name + '”?')) return
    submit('rooms/' + room.id, { action, viewerId:viewer?.id, confirm:action === 'close' ? room.id : undefined })
  }

  const rooms = session?.rooms || []
  const viewerCount = rooms.reduce((n,r)=>n+r.viewers.length,0)
  const visible = rooms.filter(r => r.name.includes(filter.trim().toLowerCase()))
  return <main className="room-home min-h-screen px-4 py-8">
    <div className={'mx-auto admin ' + (session ? 'max-w-3xl' : 'max-w-md')}>
      <div className="admin-heading flex items-center justify-between mb-6">
        <a className="wordmark" href="/"><img className="paw-symbol" src="/about/terrier-mark.svg" width="36" height="36" alt=""/>PawWatch</a>
        {session && <button className="flex items-center gap-2 p-2" disabled={pending}
          onClick={()=>submit('logout', {})}><LogOut size={17}/>Sign out</button>}
      </div>
      <section className="glass-card p-5 sm:p-8">
        <div className="flex gap-2 items-center text-sm font-semibold text-teal-800">
          <ShieldCheck size={18}/> Master admin
        </div>
        {error && <div className="my-3 text-red-800" role="alert">{error}</div>}
        {loading ? <p>Checking session…</p> : !available ?
          <button className="underline" onClick={()=>window.location.reload()}>Check again</button> : !session ?
          <form className="space-y-4 mt-3" onSubmit={login}>
            <h1 className="text-2xl font-bold">Manage rooms</h1>
            <label className="block">Username<input className="glass-input w-full mt-1" name="username" autoComplete="username" required/></label>
            <label className="block">Password<input className="glass-input w-full mt-1" name="password" type="password" autoComplete="current-password" required/></label>
            <button disabled={pending} className="btn-accent w-full">Sign in</button>
          </form> : <>
          <h1 className="text-2xl font-bold mt-2">Rooms · {rooms.length}</h1>
          <p>{rooms.filter(r=>r.host).length} online · {viewerCount} {viewerCount === 1 ? 'viewer' : 'viewers'} · Updates every 5 seconds</p>
          <p>Lock a room to prevent new joins, including reconnects. Connected viewers stay until disconnected.</p>
          <input className="glass-input w-full mt-3" type="search" aria-label="Find a room" placeholder="Find a room" value={filter} onChange={e=>setFilter(e.target.value)}/>
          {!visible.length && <p>{rooms.length ? 'No matching rooms.' : 'No open rooms right now.'}</p>}
          {visible.map(room => <article key={room.id}>
            <div className="flex flex-wrap justify-between items-center gap-2">
              <h3>{room.name}</h3>
              <span className={'rounded-full px-3 py-1 text-xs font-semibold ' + (room.host ? 'bg-teal-50 text-teal-900' : 'bg-amber-50 text-amber-900')}>
                {room.host ? 'Online' : 'Reconnecting'} · {room.locked ? 'Locked' : 'Open'}
              </span>
            </div>
            <p>{room.host?.email || 'Waiting for camera'} · Started {time(room.createdAt)}</p>
            <div className="actions">
              <button disabled={pending} onClick={()=>control(room,room.locked?'unlock':'lock')}>
                {room.locked ? <Unlock size={15}/> : <Lock size={15}/>}
                {room.locked ? 'Unlock room' : 'Lock room'}
              </button>
              <button className="danger" disabled={pending} onClick={()=>control(room,'close')}><XCircle size={16}/>Close room</button>
            </div>
            <strong>Viewers · {room.viewers.length}</strong>
            {room.viewers.map(v => <div className="participant mt-2" key={v.id}>
              <span className="min-w-0">{v.email}<small>Joined {time(v.joinedAt)}</small></span>
              <button disabled={pending} onClick={()=>control(room,'disconnect',v)}>Disconnect</button>
            </div>)}
          </article>)}
          <small className="pt-4">Session expires {time(expires)} · Camera feeds and codes stay private.</small>
        </>}
      </section>
    </div>
  </main>
}
