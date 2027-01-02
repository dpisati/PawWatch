import PasswordInput from '../ui/PasswordInput'
import { t } from '../i18n'
import { useAuth } from '../context/AuthContext'
import React, { useState } from 'react'
import { Video, Eye, KeyRound, ArrowRight, History, RefreshCw } from 'lucide-react'
import { useLastRoom } from '../monitor'

const newCode = () => String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000)

export default function RoomAccess({ onStartStreaming, onStartWatching }) {

  const { user: { permissions: access } } = useAuth()
  const [camera, setCamera] = useState(!access.watch && access.host)
  const [savedCamera, forgetCamera] = useLastRoom(true)
  const [savedViewer, forgetViewer] = useLastRoom()
  const saved = camera ? savedCamera : savedViewer
  const last = saved?.name || ''
  const [name, setName] = useState(last)
  const [manual, setManual] = useState(false)
  const reuse = !manual && !!saved?.ticket && name === last
  const [pin, setPin] = useState('')
  const [code, setCode] = useState(newCode)
  const pass = camera ? code : pin
  if (!access.host && !access.watch) return <p>{t("Room access is paused. Please contact your administrator.")}</p>
  function submit(event) {
    event.preventDefault()
    if (name.trim() && (reuse || pass.trim())) {
      const start = camera ? onStartStreaming : onStartWatching
      start(name.trim().toLowerCase(), reuse ? '' : pass.trim(), reuse ? saved.ticket : undefined)
    }
  }
  return <div className="room-entry">
    <aside>
      <div className="pet-pair"><img src="/scotties.webp" width="480" height="320" alt=""/></div>
      <div className="mode-copy">
        <div aria-hidden={camera}><h2>{t("Check in on your pet")}</h2>
          <p>{t("Enter the room name and passcode from the camera device.")}</p></div>
        <div aria-hidden={!camera}><h2>{t("Set up this device")}</h2>
          <p>{t("Keep this device plugged in. An admin can watch or stop live rooms. A badge shows when they join.")}</p></div>
      </div>
    </aside>
    <section className="glass-card p-5 sm:p-7">
    <div className="flex rounded-2xl bg-black/30 p-1 mb-6 gap-1">
      {['Watch', 'Set up camera'].map((label, i) => {
        const Icon = i ? Video : Eye
        return <button disabled={i ? !access.host : !access.watch} key={label} aria-pressed={camera === !!i}
          onClick={() => { setCamera(!!i); setName((i ? savedCamera : savedViewer)?.name || ''); setManual(false); setPin('') }}
          className="flex-1 flex justify-center items-center gap-2 rounded-xl min-h-12 text-sm text-slate-400 aria-pressed:bg-slate-700 aria-pressed:text-white">
          <Icon size={18}/>{t(label)}
        </button>
      })}
    </div>
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label className="text-sm font-medium" htmlFor="room">{t("Room name")}</label>
        <input className="glass-input w-full mt-2" id="room" required maxLength={128} value={name}
          onChange={e => setName(e.target.value)} placeholder={t("Living room")} autoComplete="off" autoCapitalize="none"/>
        <div className="last-room flex justify-between items-center text-xs pt-2 gap-2" aria-hidden={!last}>
          <button type="button" className="flex items-center gap-1 text-cyan-300 min-w-0" onClick={() => setName(last)}>
            <History size={14}/><span className="truncate">{t("Last room ·")} {last}</span>
          </button>
          <button type="button" className="text-slate-400 py-1" onClick={() => { (camera ? forgetCamera : forgetViewer)(''); setName(''); setPin('') }}>{t("Forget")}</button>
        </div>
      </div>
      <div>
        <label className="text-sm font-medium" htmlFor="code">{t("Room passcode")}</label>
        {reuse ? <div className="glass-input mt-2 flex justify-between items-center text-sm">
            <span>{t("•••••• · Saved")}</span>
            <button type="button" className="text-cyan-300" onClick={() => setManual(true)}>{t("Change")}</button>
          </div> : <div className="flex items-center gap-2 mt-2">
          <div className="relative flex-1 min-w-0">
            <PasswordInput key={camera ? 'host' : 'viewer'} code initiallyVisible={camera}
              id="code" required maxLength={256} autoComplete="off"
              value={pass} onChange={e => (camera ? setCode : setPin)(e.target.value)}
              placeholder={t("Enter passcode")} className="glass-input w-full pl-12"/>
            <KeyRound size={18} className="absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"/>
          </div>
          {camera && <button type="button" aria-label={t('Generate code')} title={t('Generate code')}
            className="w-11 h-11 grid place-items-center rounded-xl"
            onClick={() => setCode(newCode())}>
            <RefreshCw size={18}/>
          </button>}
        </div>}
      </div>
      <button className="btn-accent w-full flex justify-center gap-2 items-center" disabled={!name.trim() || (!reuse && !pass.trim())}>
        {camera ? t('Start camera') : t('Watch live')} <ArrowRight size={18}/>
      </button>
    </form>
    </section>
  </div>
}
