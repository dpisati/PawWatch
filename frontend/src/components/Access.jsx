import React, { useState, useEffect, useRef } from 'react'
import { Eye, Radio, Square, ChevronDown } from 'lucide-react'

export function Sessions({ onWatch }) {
  const [rooms, setRooms] = useState(null)
  const [error, setError] = useState('')
  const request = useRef(0)
  async function refresh() {
    const seq = ++request.current
    try {
      const res = await fetch('/api/admin/sessions', { cache: 'no-store' })
      if (!res.ok) throw Error()
      const data = await res.json()
      if (seq === request.current) { setRooms(data.sessions); setError('') }
    } catch {
      if (seq === request.current) { setRooms(null); setError('Sessions unavailable. Retrying…') }
    }
  }
  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, 4000)
    return () => clearInterval(timer)
  }, [])
  async function end(room, viewer) {
    if (!confirm(viewer ? 'Disconnect ' + viewer.email + ' from ' + room.name + '?' :
      'Stop ' + room.name + ' for everyone? The host will need to start it again.')) return
    try {
      const res = await fetch('/api/admin/sessions/' + room.id + (viewer ? '?viewer=' + encodeURIComponent(viewer.id) : ''), {method:'DELETE'})
      if (!res.ok) throw Error()
      refresh()
    } catch { setError('Could not confirm the session ended. Check the list again.') }
  }
  return <section className="sessions">
    <p>Opening a camera shows an admin badge on the host device. This list updates every four seconds.</p>
    {error && <p role="alert">{error}</p>}
    {!rooms && !error && <p>Checking live rooms…</p>}
    {rooms?.length === 0 && <p>No open rooms right now.</p>}
    {rooms?.map(room => <article key={room.id}>
      <h3><Radio size={18}/>{room.name}</h3>
      <p>{room.host ? room.host.email + ' · Live since ' + new Date(room.host.joinedAt).toLocaleTimeString() : 'Waiting for host to reconnect'}</p>
      <div className="actions">
        <button disabled={!room.host} onClick={() => onWatch({roomId:room.name, adminSession:room.id})}><Eye size={16}/>Open camera</button>
        <button className="danger" onClick={()=>end(room)}><Square size={14}/>Stop session</button>
      </div>
      <small>Viewers · {room.viewers.length}</small>
      {room.viewers.map(v => <div className="participant" key={v.id}>
        <span>{v.email}{v.monitoring && ' · Admin'}<br/><small>Joined {new Date(v.joinedAt).toLocaleTimeString()}</small></span>
        <button className="danger" onClick={()=>end(room,v)}>Disconnect</button>
      </div>)}
    </article>)}
  </section>
}

const groups = [
  ['Room access', ['host','watch']],
  ['Audio', ['listen','talk','background']],
  ['Camera activity', ['history','away','detection']],
  ['Camera controls', ['torch','night-vision','music','emergency-sound']],
  ['Player controls', ['fullscreen','fit','pip','reconnect']]
]
export function Person({ person, features, toggleActive, removeUser, saved, self }) {
  const [draft, edit] = useState(person.permissions)
  const [status, setStatus] = useState('')
  const dirty = Object.keys(draft).some(key => draft[key] !== person.permissions[key])
  async function save() {
    setStatus('Saving…')
    try {
      const res = await fetch('/api/admin/users/' + person.id, {
        method:'PATCH', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ permissions:draft })
      })
      if (!res.ok) throw Error()
      saved((await res.json()).user)
      setStatus('Changes saved')
    } catch { setStatus('Could not save. Try again.') }
  }
  return <details className="person">
    <summary><span>{person.email}<small>{person.isAdmin ? 'Administrator' : (person.active ? 'Active' : 'Disabled') + ' · ' + Object.values(person.permissions).filter(Boolean).length + ' of ' + Object.keys(features).length + ' tools enabled'}</small></span><ChevronDown size={18}/></summary>
    {!person.isAdmin && <>
      <p>Changes disconnect viewers so the new settings apply when they rejoin. Removing hosting stops their camera. Background listening needs audio and away periods need history.</p>
      {groups.map(([name, keys]) => <fieldset key={name}><legend>{name}</legend>
        {keys.map(k => <label key={k}><input type="checkbox" checked={draft[k]} disabled={status==='Saving…'}
          onChange={e=>{edit({...draft,[k]:e.target.checked});setStatus('')}}/>{features[k]}</label>)}
      </fieldset>)}
      <div className="actions"><button disabled={!dirty || status==='Saving…'} onClick={save}>Save access</button><span role="status">{status}</span></div>
    </>}
    {person.isAdmin && <p>Administrators have full access.</p>}
    {!self && <div className="actions"><button onClick={()=>toggleActive(person)}>{person.active?'Disable account':'Enable account'}</button>
      <button className="danger" onClick={()=>removeUser(person)}>Delete account</button></div>}
  </details>
}
