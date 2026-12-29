import { t } from '../i18n'
import ConfirmAction from '../ui/ConfirmAction'
import React, { useState } from 'react'
import { AudioLines, Clock, History } from 'lucide-react'

const day = time => new Date(time).toLocaleDateString(document.documentElement.lang, { weekday:'short', day:'numeric', month:'short', year:'numeric' })
const when = time => new Date(time).toLocaleTimeString(document.documentElement.lang, { hour:'2-digit', minute:'2-digit', second:'2-digit' })
const duration = s => s < 60 ? s + 's' : Math.floor(s/60) + 'm ' + s%60 + 's'

export default function Activity({ logs, moving, barking, since, onMark }) {
  const [period, setPeriod] = useState('Away')
  const [kind, setKind] = useState('Both')
  const [limit, setLimit] = useState(40)
  const selected = period === 'Away' && !since ? 'All' : period
  const from = selected === 'Away' ? since : selected === 'Today' ? new Date().setHours(0,0,0,0) : 0
  const events = logs.filter(e => {
    const category = e.type === 'motion' ? 'Motion' : 'Barks'
    return e.endTime >= from && (kind === 'Both' || kind === category)
  })
  const days = new Map()
  let seconds = 0
  for (const e of events) {
    const date = day(e.startTime)
    if (!days.has(date)) days.set(date, { rows: [], total: 0 })
    const group = days.get(date)
    const elapsed = Math.min(e.duration, Math.max(1,Math.round((e.endTime-from)/1000)))
    seconds += elapsed
    group.total += elapsed
    group.rows.push(e)
  }
  let remaining = limit
  function mark() {
    onMark()
    setPeriod('Away')
  }
  return <section className="activity-panel">
    <div className="ranges">
      {['Away','Today','All'].map(key => <button key={key} disabled={key==='Away'&&!since}
        aria-pressed={selected===key} onClick={()=>setPeriod(key)}>{key==='Away'?t('While away'):t(key)}</button>)}
    </div>
    <div className="ranges">
      {['Both','Barks','Motion'].map(key => <button key={key} aria-pressed={kind===key}
        onClick={()=>{ setKind(key); setLimit(40) }}>{t(key)}</button>)}
    </div>
    {selected==='Away' && <p>{t("Since")} {day(since)} · {when(since)}</p>}
    <div className="totals">
      <div><AudioLines size={16}/> {t("Episodes")}<strong>{events.length}</strong></div>
      <div><Clock size={16}/> {t("Sum of durations")}<strong>{duration(seconds)}</strong></div>
    </div>
    {moving && <p role="status" className="text-amber-200">{t("Motion now")}</p>}
    {barking && <p role="status" className="text-amber-200">{t("Possible bark now")}</p>}
    <p>{events.length ? t('Last detected · ')+day(events[0].endTime)+' · '+when(events[0].endTime) : t('No matching episodes in this period.')}</p>
    {onMark && <ConfirmAction bypass={!since} title={t("Start a new away period?")} action={t("Start period")} message={t("The new period starts now. You can still find earlier events under All.")}>
      <button onClick={mark}><History size={16}/>{since?t('Start a new away period'):t('I’m heading out')}</button>
    </ConfirmAction>}
    {[...days].map(([date,{rows,total}]) => {
      if (remaining <= 0) return null
      const page = rows.slice(0,remaining)
      remaining -= page.length
      return <div className="day" key={date}>
        <h3>{date}<span>{rows.length} · {duration(total)}</span></h3>
        <div className="event titles"><span>{t("Time")}</span><span>{t("Duration")}</span><span>{t("Peak")}</span></div>
        {page.map(e => <div key={e.id} className="event">
          <div><strong className="block text-teal-200">{e.type === 'motion' ? t('Motion') : t('Bark')}</strong><time dateTime={new Date(e.startTime).toISOString()}>{when(e.startTime)}</time></div>
          <strong>{duration(e.duration)}</strong>
          {e.peak == null ? <span title={t("Level unavailable")}>—</span> :
            <span className="level">{e.peak}%<meter aria-label={e.type === 'motion' ? t('Peak changed area') : t('Peak volume')} min="0" max="100" value={e.peak}/></span>}
        </div>)}
      </div>
    })}
    {limit<events.length && <button onClick={()=>setLimit(n=>n+40)}>{t("Show older events")}</button>}
    <p className="text-xs">{t("Peak shows the largest changed area for motion or relative microphone level for barks. Overlapping episodes count separately.")}</p>
  </section>
}
