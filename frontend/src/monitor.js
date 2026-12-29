import { useEffect, useState } from 'react'
import { useAuth } from './context/AuthContext'

// Store only the identity of the active viewer in this tab. The server still
// checks the user's existing, role-bound ticket on every rejoin.
export function clearViewer() {
  try { sessionStorage.removeItem('pawwatch.activeViewer') } catch {}
}

export function restoreViewer(user) {
  try {
    const active = JSON.parse(sessionStorage.getItem('pawwatch.activeViewer'))
    if (!active || active.id !== user.id || !user.permissions?.watch) return null
    const saved = JSON.parse(localStorage.getItem('pawwatch:' + user.id + ':viewer'))
    if (saved?.name === active.name && saved.ticket) return { roomId:saved.name, ticket:saved.ticket }
  } catch {}
  return null
}

export function useLastRoom(camera = false) {
  const { user } = useAuth()
  const key = 'pawwatch:' + user.id + (camera ? ':camera' : ':viewer')
  const [saved, setSaved] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) } catch { return null }
  })
  return [saved, (name, ticket) => {
    try {
      if (!name) { localStorage.removeItem(key); setSaved(null) }
      else if (ticket) {
        localStorage.setItem(key, JSON.stringify({ name, ticket }))
        if (!camera) sessionStorage.setItem('pawwatch.activeViewer', JSON.stringify({ id:user.id, name }))
      }
    } catch { /* Private browsing may disable storage. */ }
  }]
}

export function useWakeLock(enabled) {
  useEffect(() => {
    if (!enabled || !navigator.wakeLock) return
    let lock, disposed = false
    async function acquire() {
      if (document.hidden || (lock && !lock.released)) return
      try {
        lock = await navigator.wakeLock.request('screen')
        if (disposed) lock.release()
      } catch { /* Optional on battery saver or unsupported platforms. */ }
    }
    acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', acquire)
      lock?.release()
    }
  }, [enabled])
}

export function onResume(handler) {
  const run = () => { if (!document.hidden) handler() }
  const events = ['pageshow', 'online', 'focus']
  events.forEach(name => window.addEventListener(name, run))
  document.addEventListener('visibilitychange', run)
  return () => {
    events.forEach(name => window.removeEventListener(name, run))
    document.removeEventListener('visibilitychange', run)
  }
}

export const rtcConfig = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }
  ]
}

// Trickle ICE can arrive while the peer is still applying the remote SDP.
export async function receiveIce(pc, candidate) {
  if (!pc.remoteDescription) {
    (pc.pendingIce ??= []).push(candidate)
    return
  }
  await pc.addIceCandidate(candidate).catch(() => {})
}
export async function applyRemote(pc, description) {
  await pc.setRemoteDescription(description)
  for (const candidate of pc.pendingIce || []) await receiveIce(pc, candidate)
  pc.pendingIce = []
}
