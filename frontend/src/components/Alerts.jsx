import { t } from '../i18n'
import React, { useRef, useState } from 'react'
import { activityAlerts } from '../activity'

async function notify(body) {
  const registration = await navigator.serviceWorker?.getRegistration()
  const options = { body:t(body), icon:'/scottie-192.png' }
  if (registration?.active && registration.showNotification) {
    await registration.showNotification('PawWatch', options)
  } else {
    new Notification('PawWatch', options)
  }
}

export function useAlerts() {
  const [enabled, setEnabled] = useState({})
  const [error, setError] = useState('')
  const preferences = useRef({})
  const [send] = useState(() => activityAlerts(notify, () => {
    preferences.current = {}
    setEnabled({})
    setError('Notifications unavailable. Check browser permissions.')
  }))
  async function toggle(type, on) {
    setError('')
    if (on) {
      try {
        if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') {
          setError('Allow notifications in your browser to receive alerts.')
          return
        }
      } catch {
        setError('Notifications unavailable on this device.')
        return
      }
    }
    preferences.current = { ...preferences.current, [type]:on }
    setEnabled(preferences.current)
  }
  const controls = <div className="settings mt-3">
    <details>
      <summary className="cursor-pointer font-semibold text-white py-2">{t("Viewer alerts ·")} {Object.values(enabled).some(Boolean) ? t('On') : t('Off')}</summary>
      {'Notification' in window ? <>
        {['bark','motion'].map(type => <label className="audio-option" key={type}>
          {type === 'motion' ? t('Motion alerts') : t('Bark alerts')}
          <input type="checkbox" checked={!!enabled[type]} onChange={e=>toggle(type,e.target.checked)}/>
        </label>)}
        <p className="text-xs">{t("For this viewing session only. Keep PawWatch connected. Your browser may pause background tabs. Up to one notification per minute per type.")}</p>
        {error && <p role="alert">{t(error)}</p>}
      </> : <p>{t("This browser does not support notifications.")}</p>}
    </details>
  </div>
  return { controls, alertFor: type => { if (preferences.current[type]) send(type) } }
}
