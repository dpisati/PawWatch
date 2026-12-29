import Master from './components/Master'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault()
  window.pawInstall = event
})

function Screen() {
  React.useSyncExternalStore(subscribe, () => document.documentElement.lang + document.documentElement.dataset.appearance)
  return window.location.pathname.replace(/\/$/, "") === "/master" ? <Master /> : <App />
}

function subscribe(refresh) {
  window.addEventListener('paw-preferences', refresh)
  return () => window.removeEventListener('paw-preferences', refresh)
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Screen/>
  </React.StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => console.warn('Offline page unavailable'))
}
