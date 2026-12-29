import { t } from '../i18n'
import React, { useEffect, useRef, useState } from 'react'
import { Download, X } from 'lucide-react'

export default function Install() {
  const dialog = useRef(null)
  const [prompt, setPrompt] = useState(window.pawInstall)
  const [installed, setInstalled] = useState(false)
  useEffect(() => {
    const available = event => setPrompt(event)
    const done = () => setInstalled(true)
    window.addEventListener('beforeinstallprompt', available)
    window.addEventListener('appinstalled', done)
    return () => {
      window.removeEventListener('beforeinstallprompt', available)
      window.removeEventListener('appinstalled', done)
    }
  }, [])
  if (installed || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) return null
  async function install() {
    if (!prompt) return dialog.current.showModal()
    await prompt.prompt()
    setPrompt(null)
    window.pawInstall = null
  }
  return <>
    <button className="inline-flex items-center gap-2 underline" onClick={install}><Download size={16}/>{t("Install PawWatch")}</button>
    <dialog className="install" ref={dialog}>
      <button aria-label={t("Close")} onClick={()=>dialog.current.close()}><X size={18}/></button>
      <h2 className="text-lg font-bold">{t("Install PawWatch")}</h2>
      <p>{t("On iPhone or iPad, open this page in Safari, tap Share and choose Add to Home Screen.")}</p>
      <p>{t("On Android or desktop, open your browser menu and choose Install app or Add to Home Screen.")}</p>
      <p>{t("You’ll still need a connection for live video. Keep the camera device awake.")}</p>
    </dialog>
  </>
}
