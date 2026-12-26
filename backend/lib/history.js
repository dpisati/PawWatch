const fs = require('node:fs')
const path = require('node:path')
const { createHmac } = require('node:crypto')

// A new host or passcode gets an independent history, even for a reused room name.
function openHistory(owner, room, passcode, secret, dir = path.join(__dirname, '../data/barks')) {
  const key = createHmac('sha256', secret).update(JSON.stringify([owner, room, passcode])).digest('hex')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, key + '.jsonl')
  const logs = []
  const seen = new Set()
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line) continue
      try {
        const event = JSON.parse(line)
        if (!seen.has(event.id)) {
          logs.push(event)
          seen.add(event.id)
        }
      } catch { console.warn('Skipped incomplete activity record') }
    }
  }
  const motionLogs = logs.filter(e => e.type === 'motion')
  const barkLogs = logs.filter(e => e.type !== 'motion')
  let total = barkLogs.reduce((n, event) => n + event.duration, 0)
  const marker = file + '.away'
  let awaySince = fs.existsSync(marker) ? Number(fs.readFileSync(marker, 'utf8')) : null
  return {
    mark(time) {
      fs.writeFileSync(marker, String(time), { mode: 0o600 })
      awaySince = time
    },
    snapshot: () => ({ awaySince, barkLogs, motionLogs, totalBarkDuration: total }),
    append({ id, startTime, endTime, peak, type }) {
      if (seen.has(id)) return true
      if (typeof id !== 'string' || !id || id.length > 64 ||
          !Number.isSafeInteger(startTime) || !Number.isSafeInteger(endTime) ||
          startTime < 0 || endTime < startTime || endTime > 8640000000000000) return false
      const entry = { id, startTime, endTime, duration: Math.max(1, Math.round((endTime - startTime) / 1000)) }
      if (Number.isInteger(peak) && peak >= 0 && peak <= 100) entry.peak = peak
      if (type === 'motion') entry.type = type
      fs.appendFileSync(file, '\n' + JSON.stringify(entry), { mode: 0o600 })
      if (entry.type) motionLogs.push(entry)
      else barkLogs.push(entry)
      seen.add(id)
      if (!entry.type) total += entry.duration
      return entry
    }
  }
}
module.exports = { openHistory }
