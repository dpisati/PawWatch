import React, { useRef } from 'react'
import { createPortal } from 'react-dom'
import { Settings as Gear, Moon, Sun, Monitor, X, KeyRound } from 'lucide-react'

export default function Settings({ showLabel = false, onPassword }) {
  const ref = useRef(null)
  const pt = document.documentElement.lang === 'pt-BR'
  const label = pt ? 'Configurações' : 'Settings'
  const appearance = document.documentElement.dataset.appearance
  return <>
    <button className="paw-theme" type="button" title={label} aria-label={label} aria-haspopup="dialog" onClick={() => ref.current.showModal()}>
      <Gear size={18} aria-hidden />{showLabel && <span>{label}</span>}
    </button>
    {createPortal(<dialog className="paw-confirm preferences" ref={ref} aria-label={label}
      onClick={e => { if (e.target === ref.current) ref.current.close() }}>
      <div>
        <header><h2>{label}</h2>
          <button type="button" aria-label={pt ? 'Fechar' : 'Close'} onClick={() => ref.current.close()}><X size={20}/></button>
        </header>
        <fieldset><legend>{pt ? 'Idioma' : 'Language'}</legend>
          <div>{[['en','English'],['pt-BR','Português']].map(([id,name]) =>
            <button key={id} lang={id} aria-pressed={document.documentElement.lang === id}
              onClick={() => window.setPawPreference('language',id)}><img src={`/${id}.svg`} width="20" height="20" alt=""/>{name}</button>)}</div>
        </fieldset>
        <fieldset><legend>{pt ? 'Aparência' : 'Appearance'}</legend>
          <div>{[['system',Monitor,pt?'Sistema':'System'],['light',Sun,pt?'Claro':'Light'],['dark',Moon,pt?'Escuro':'Dark']].map(([id,Icon,name]) =>
            <button key={id} aria-pressed={appearance === id} onClick={() => window.setPawPreference('appearance',id)}>
              <Icon size={17}/>{name}
            </button>)}</div>
        </fieldset>
        {onPassword && <button type="button" className="settings-password"
          onClick={() => { ref.current.close(); onPassword() }}>
          <KeyRound size={17} aria-hidden />{pt ? 'Alterar senha' : 'Change password'}
        </button>}
      </div>
    </dialog>, document.body)}
  </>
}
