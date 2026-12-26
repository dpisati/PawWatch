import Master from './components/Master'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault()
  window.pawInstall = event
})

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {window.location.pathname.replace(/\/$/, "") === "/master" ? <Master /> : <App />}
  </React.StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => console.warn('Offline page unavailable'))
}
