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
  for (const patch of [[], { isAdmin:true }, { talk:'false' }, { watch:1 }, { 'night-vision':true }]) {
    assert.equal(access.validPatch(patch), false)
  }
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

import { cameraOptions, presets, adjust, videoProfile, limitEncoder } from './frontend/src/camera.js'

test('only advertise reported camera ranges and grant remote zoom explicitly', () => {
  assert.deepEqual(cameraOptions({}), {})
  assert.equal(access.permissions({}).zoom,false)
  assert.equal(access.permissions({permissions:{zoom:true}}).zoom,true)
  assert.equal(access.permissions({isAdmin:true}).zoom,true)
  assert.deepEqual(presets({min:.5,max:2,step:.1}),[.5,1,2])
  assert.deepEqual(presets({min:1,max:2,step:.3}),[1])
})

test('camera checks applied zoom, leaves unsupported controls out and unlocks focus distance in manual mode', async () => {
  const values = {zoom:1,focusMode:'continuous',focusDistance:1}
  const track = {
    enabled:true, getSettings:()=>values, getConstraints:()=>({}),
    getCapabilities:()=>({zoom:{min:1,max:3,step:.1},focusMode:['continuous','manual'],focusDistance:{min:0,max:5,step:.1}}),
    applyConstraints:async ({advanced})=>Object.assign(values,advanced[0])
  }
  assert.equal(cameraOptions(track).focusDistance,undefined)
  assert.equal(await adjust(track,'zoom',.5),false)
  assert.equal(await adjust(track,'zoom',2),true)
  assert.equal(await adjust(track,'focusMode','manual'),true)
  assert.equal(cameraOptions(track).focusDistance.value,1)
  track.applyConstraints=async()=>{}
  assert.equal(await adjust(track,'zoom',3),false)
  assert.equal(await adjust(track,'torch',true),false)
  assert.equal(values.zoom,2)
})

test('minimum power caps outgoing video and standard restores the encoder', async () => {
  const encoding = {}
  const sender = {track:{getSettings:()=>({width:1280,height:720})},
    getParameters:()=>({encodings:[encoding]}),setParameters:async()=>{}}
  await limitEncoder(sender,'minimum')
  assert.equal(encoding.maxFramerate,videoProfile('minimum').frameRate.max)
  assert.equal(encoding.scaleResolutionDownBy,1280/480)
  await limitEncoder(sender,'standard')
  assert.equal(encoding.scaleResolutionDownBy,1)
  assert.equal(encoding.maxBitrate,undefined)
})
