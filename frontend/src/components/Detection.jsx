import { t } from '../i18n'
import React from 'react'

export default function Detection({ values, change, volume, score }) {
  if (!values) return <p>{t("Waiting for the camera settings…")}</p>
  const { barkThreshold, confidence } = values
  const fields = [
    ['Minimum volume', 'barkThreshold', barkThreshold, 80, volume,
      'Lower this if distant barks are missed. The level is relative to this microphone.'],
    ['Minimum bark score', 'confidence', confidence, 95, score,
      'Raise this to reject more everyday sounds. Lower it to catch less distinct barks.']
  ]
  return <div className="settings">
    <p>{t("These settings apply to everyone in this room. The camera checks sounds locally for barks and yips.")}</p>
    {values.motion !== undefined && <div>
      <h3 className="font-semibold text-white mb-2">{t("Motion sensitivity")}</h3>
      <div className="ranges">
        {['Off','Low','Medium','High'].map(level => <button key={level} aria-pressed={values.motion===level}
          onClick={()=>change({...values,motion:level})}>{t(level)}</button>)}
      </div>
      <p className="text-xs mt-2">{t("High picks up smaller movements. Any movement or changing light can trigger an event. Pausing video stops detection. No frames are saved.")}</p>
    </div>}
    {fields.map(([name, key, value, max, reading, help]) =>
      <div key={key}>
        <label className="flex justify-between font-semibold text-white" htmlFor={key}>{t(name)} <span>{value}%</span></label>
        {reading !== undefined && <meter aria-label={t(name)+' reading'} min="0" max="100" value={reading}/>}
        <input id={key} type="range" min="5" max={max} step={key==='confidence'?5:1}
          value={value} onChange={e => change({...values,[key]:Number(e.target.value)})}/>
        <p className="text-xs mt-1">{t(help)}</p>
      </div>
    )}
    {score !== undefined && <p>{t("Mic level")} {volume}{t("% · Bark score")} {score}%</p>}
    <button onClick={()=>change({...values,confidence:30,barkThreshold:15})}>{t("Reset bark thresholds")}</button>
  </div>
}
