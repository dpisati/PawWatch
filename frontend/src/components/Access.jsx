import { t, portuguese } from '../i18n'
import ConfirmAction from '../ui/ConfirmAction'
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
    try {
      const res = await fetch('/api/admin/sessions/' + room.id + (viewer ? '?viewer=' + encodeURIComponent(viewer.id) : ''), {method:'DELETE'})
      if (!res.ok) throw Error()
      refresh()
    } catch { setError('Could not confirm the session ended. Check the list again.') }
  }
  return <section className="sessions">
    <p>{t("Opening a camera shows an admin badge on the host device. This list updates every four seconds.")}</p>
    {error && <p role="alert">{t(error)}</p>}
    {!rooms && !error && <p>{t("Checking live rooms…")}</p>}
    {rooms?.length === 0 && <p>{t("No open rooms right now.")}</p>}
    {rooms?.map(room => <article key={room.id}>
      <h3><Radio size={18}/>{room.name}</h3>
      <p>{room.host ? room.host.email + t(' · Live since ') + new Date(room.host.joinedAt).toLocaleTimeString(document.documentElement.lang) : t('Waiting for host to reconnect')}</p>
      <div className="actions">
        <button disabled={!room.host} onClick={() => onWatch({roomId:room.name, adminSession:room.id})}><Eye size={16}/>{t("Open camera")}</button>
        <ConfirmAction title={t("Stop session for everyone?")} action={t("Stop session")} message={portuguese() ? `Todos serão desconectados de “${room.name}”. O anfitrião terá que iniciar a câmera novamente.` : `Everyone will be disconnected from “${room.name}”. The host will need to start it again.`}>
          <button className="danger" onClick={()=>end(room)}><Square size={14}/>{t("Stop session")}</button>
        </ConfirmAction>
      </div>
      <small>{t("Viewers ·")} {room.viewers.length}</small>
      {room.viewers.map(v => <div className="participant" key={v.id}>
        <span>{v.email}{v.monitoring && t(' · Admin')}<br/><small>{t("Joined")} {new Date(v.joinedAt).toLocaleTimeString(document.documentElement.lang)}</small></span>
        <ConfirmAction title={t("Disconnect viewer?")} action={t("Disconnect")} message={portuguese() ? `Desconectar ${v.email} de “${room.name}”?` : `Disconnect ${v.email} from “${room.name}”?`}>
          <button className="danger" onClick={()=>end(room,v)}>{t("Disconnect")}</button>
        </ConfirmAction>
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
    <summary><span>{person.email}<small>{person.isAdmin ? t('Administrator') : (person.active ? t('Active') : t('Disabled')) + ' · ' + Object.values(person.permissions).filter(Boolean).length + t(' of ') + Object.keys(features).length + t(' tools enabled')}</small></span><ChevronDown size={18}/></summary>
    {!person.isAdmin && <>
      <p>{t("Changes disconnect viewers so the new settings apply when they rejoin. Removing hosting stops their camera. Background listening needs audio and away periods need history.")}</p>
      {groups.map(([name, keys]) => <fieldset key={name}><legend>{t(name)}</legend>
        {keys.map(k => <label key={k}><input type="checkbox" checked={draft[k]} disabled={status==='Saving…'}
          onChange={e=>{edit({...draft,[k]:e.target.checked});setStatus('')}}/>{t(features[k])}</label>)}
      </fieldset>)}
      <div className="actions"><button disabled={!dirty || status==='Saving…'} onClick={save}>{t("Save access")}</button><span role="status">{t(status)}</span></div>
    </>}
    {person.isAdmin && <p>{t("Administrators have full access.")}</p>}
    {!self && <div className="actions"><button onClick={()=>toggleActive(person)}>{person.active?t('Disable account'):t('Enable account')}</button>
      <ConfirmAction title={t("Delete account?")} action={t("Delete account")} message={portuguese() ? `A conta de ${person.email} será excluída permanentemente. Essa ação não pode ser desfeita.` : `This will permanently delete the account for ${person.email}. You cannot undo this.`}>
        <button className="danger" onClick={()=>removeUser(person)}>{t("Delete account")}</button>
      </ConfirmAction></div>}
  </details>
}
