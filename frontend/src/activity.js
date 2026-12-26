export const newest = (a, b) => b.endTime - a.endTime
export const timeline = stats => [...stats.barkLogs, ...(stats.motionLogs || [])].sort(newest)

export function activityAlerts(show, failed) {
  const last = new Map()
  return (type, now = Date.now()) => {
    if (now - last.get(type) < 60000) return
    last.set(type, now)
    show(type === 'motion' ? 'Motion detected' : 'Possible bark detected').catch(failed)
  }
}
