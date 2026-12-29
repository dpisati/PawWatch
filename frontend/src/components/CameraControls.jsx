import React, {useEffect, useState} from 'react'
import {RefreshCw} from 'lucide-react'
import {labels, presets} from '../camera'
import {t} from '../i18n'

function Range({name, option, change}) {
  const callback = React.useRef(change)
  callback.current = change
  const [draft, setDraft] = useState(null)
  const {min,max,step,value} = option
  const display = n => Number(n.toFixed(3)) + (name === 'zoom' ? '×' : '')
  useEffect(() => {
    if (draft === null) return
    const timer = setTimeout(() => {
      callback.current(name, draft)
      setDraft(null)
    }, 200)
    return () => clearTimeout(timer)
  }, [draft,name])
  return <div>
    <label>{t(labels[name])}<output>{display(draft ?? value)}</output>
      <input type="range" min={min} max={max} step={step} value={draft ?? value}
        onChange={e=>setDraft(e.target.valueAsNumber)}/>
    </label>
    {name === 'zoom' && <div className="camera-choices">{presets(option).map(n=>
      <button key={n} aria-pressed={n===value} onClick={()=>{setDraft(null);change(name,n)}}>{display(n)}</button>)}</div>}
  </div>
}

export function Zoom({option,change}) {
  return <div className="settings optics"><Range name="zoom" option={option} change={change}/></div>
}

export default function CameraControls({track, options, change, choose, flip, status, requestPTZ}) {
  const [devices,setDevices] = useState([])
  useEffect(()=>{
    let active = true
    const list = async () => {
      try {
        const all = await navigator.mediaDevices.enumerateDevices()
        if (active) setDevices(all.filter(d=>d.kind==='videoinput' && d.deviceId))
      } catch { if (active) setDevices([]) }
    }
    list()
    navigator.mediaDevices?.addEventListener?.('devicechange',list)
    return ()=>{active=false; navigator.mediaDevices?.removeEventListener?.('devicechange',list)}
  },[track])
  const settings = track?.getSettings() || {}
  return <div className="settings optics">
    {status && <p role="status">{t(status)}</p>}
    {devices.length>1 ? <fieldset><legend>{t('Camera')}</legend>
      <div className="camera-choices">{devices.map((d,i)=>
        <button key={d.deviceId} aria-pressed={settings.deviceId===d.deviceId}
          onClick={()=>choose(d.deviceId)}>{d.label || t('Camera')+' '+(i+1)}</button>)}</div></fieldset>
      : <button onClick={flip}><RefreshCw size={17}/>{t('Switch camera')}</button>}
    {settings.width && <p>{settings.width} × {settings.height} · {Math.round(settings.frameRate || 0)} fps</p>}
    {requestPTZ && <button onClick={requestPTZ}>{t('Allow camera movement and zoom')}</button>}
    {Object.entries(options).map(([key,option])=>option.choices ?
      <fieldset key={key}><legend>{t(labels[key])}</legend>
        <div className="camera-choices">{option.choices.map(value=>
          <button key={String(value)} aria-pressed={option.value===value} onClick={()=>change(key,value)}>
            {t(typeof value==='boolean' ? value?'On':'Off' : value)}
          </button>)}</div>
      </fieldset> : <Range key={key} name={key} option={option} change={change}/>)}
    <p>{t('Available controls depend on your camera and browser. Changes affect everyone in this room.')}</p>
  </div>
}
