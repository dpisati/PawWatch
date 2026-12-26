import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { detector } from './frontend/src/bark.js'
import { openHistory } from './backend/lib/history.js'

test('groups overlapping bark windows and keeps the peak, excluding the quiet tail', () => {
  const log = []
  let starts = 0
  const read = detector(() => starts++, (...args) => log.push(args))
  read(1000, false, 98)
  read(2000, true, 72)
  read(2500, false, 97)
  read(3000, true, 78)
  read(3500, true, 41)
  read(5100, false, 0)
  read(6200, true, 60)
  read(8100, false, 0)
  assert.equal(starts, 2)
  assert.deepEqual(log, [[1025,3500,78], [5225,6200,60]])
})

test('history survives reopening and deduplicates retried events across restarts', t => {
  const directory = mkdtempSync(join(tmpdir(), 'pawwatch-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const load = (owner='a', room='den', code='first') => openHistory(owner,room,code,'test',directory)
  const history = load()
  const entry = { id:'event', startTime:11000, endTime:14000, peak:67 }
  history.mark(10000)
  history.append(entry)
  const restored = load()
  restored.append(entry)
  assert.deepEqual(restored.snapshot(), {
    awaySince:10000, motionLogs:[], totalBarkDuration:3, barkLogs:[{...entry, duration:3}]
  })
  for (const other of [load('b'), load('a','garden'), load('a','den','second')]) {
    assert.deepEqual(other.snapshot(), {awaySince:null, motionLogs:[], totalBarkDuration:0, barkLogs:[]})
  }
})

import access from './backend/lib/permissions.js'

test('listen and talk are independent and voice is opt-in', () => {
  assert.equal(access.permissions({}).talk, false)
  const user = { permissions: { listen:false, talk:true, music:false } }
  assert.equal(access.permissions(user).listen, false)
  assert.equal(access.permissions(user).talk, true)
  assert.equal(access.permissions(user).music, false)
  assert.ok(Object.values(access.permissions({ ...user, isAdmin:true })).every(Boolean))
})

test('permission updates accept only recognized boolean capabilities', () => {
  assert.ok(access.validPatch({ watch:true, talk:false, history:false }))
  for (const patch of [[], { isAdmin:true }, { talk:'false' }, { watch:1 }]) {
    assert.equal(access.validPatch(patch), false)
  }
})

import { lowLightCurve } from './frontend/src/lowLight.js'
test('low light increases shadow separation while preserving black and bright regions', () => {
  const data = new Uint8ClampedArray([0,0,0,255,9,9,9,255,24,24,24,255,195,195,195,255])
  lowLightCurve()(data)
  assert.equal(data[0],0)
  assert.ok(data[4]>9 && data[8]-data[4]>15 && data[12]<255)
  assert.equal(data[15],255)
})

import { changedArea, motionDetector } from './frontend/src/motion.js'
import { activityAlerts, timeline } from './frontend/src/activity.js'

test('motion rejects exposure shifts, isolated changes and small changes at low sensitivity', () => {
  const blank = new Uint8Array(100)
  const patch = blank.slice().fill(150, 0, 4)
  assert.equal(changedArea(blank, blank.slice().fill(80)), 0)
  assert.equal(changedArea(blank, patch), 4)
  const events = []
  const detector = motionDetector(() => events.push('start'), e => events.push(e))
  for (const [i, frame] of [blank,patch,blank,patch].entries()) detector.sample(i*250,frame,'Low')
  detector.sample(1000,blank,'High')
  detector.sample(1250,blank,'High')
  assert.deepEqual(events, [])
  detector.sample(1500,patch,'High')
  detector.sample(1750,blank,'High')
  detector.sample(2750,blank,'High')
  assert.deepEqual(events, ['start'])
  detector.sample(3750,blank,'High')
  detector.reset()
  assert.deepEqual(events, ['start',{ startTime:1500, endTime:1750, peak:4 }])
})

test('motion retries survive reopening without changing legacy bark totals', t => {
  const directory = mkdtempSync(join(tmpdir(), 'pawwatch-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const load = () => openHistory('a','den','code','test',directory)
  const log = load()
  const motion = { type:'motion', id:'m', startTime:3000, endTime:6000, peak:20 }
  log.append(motion)
  log.append({ id:'b', startTime:1000, endTime:3000 })
  const restored = load()
  restored.append(motion)
  const stats = restored.snapshot()
  assert.equal(stats.totalBarkDuration, 2)
  assert.deepEqual(stats.motionLogs, [{...motion,duration:3}])
  assert.deepEqual(timeline(stats).map(e=>e.id), ['m','b'])
  assert.deepEqual(timeline({barkLogs:stats.barkLogs}), stats.barkLogs)
})

test('alert cooldown is independent for each event type', () => {
  const received = []
  const send = activityAlerts(async message => received.push(message), assert.fail)
  send('motion',0)
  send('bark',1)
  send('motion',59999)
  send('motion',60000)
  assert.deepEqual(received,['Motion detected','Possible bark detected','Motion detected'])
})
