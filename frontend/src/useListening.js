import { useEffect, useRef, useState } from 'react'

// Keep the video muted. A separate audio-only stream can continue when
// a mobile browser pauses video, subject to the device's audio policy.
export function useListening(notify) {
  const audio = useRef(null)
  const [listening, setListening] = useState(false)
  const [background, setBackground] = useState(false)
  const [mix, setMix] = useState(false)
  const [volume, setVolume] = useState(1)
  useEffect(() => {
    const element = audio.current
    const session = navigator.audioSession
    const original = session?.type
    if (session && listening) {
      try { session.type = mix ? 'ambient' : 'playback' } catch {}
    }
    function update() {
      if (!listening || (document.hidden && !background)) {
        element.pause()
      } else if (element.srcObject) {
        element.play().catch(err => {
          if (err.name !== 'AbortError') {
            setListening(false)
            notify('Tap Listen to resume sound.')
          }
        })
      }
    }
    update()
    element.addEventListener('loadedmetadata', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      if (session && listening) {
        try { session.type = original } catch {}
      }
      element.removeEventListener('loadedmetadata', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [listening, background, mix, notify])
  useEffect(() => {
    if (!navigator.mediaSession || !background) return
    const session = navigator.mediaSession
    session.metadata = new MediaMetadata({ title: 'PawWatch', artist: 'Live camera' })
    session.setActionHandler('pause', () => setListening(false))
    session.setActionHandler('play', () => setListening(true))
    return () => {
      session.setActionHandler('pause', null)
      session.setActionHandler('play', null)
      session.metadata = null
    }
  }, [background])
  function adjust(value) {
    try { audio.current.volume = value } catch {}
    setVolume(audio.current.volume)
  }
  return { audio, listening, setListening, background, setBackground, mix, setMix, volume, adjust }
}
