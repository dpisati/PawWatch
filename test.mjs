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
    awaySince:10000, totalBarkDuration:3, barkLogs:[{...entry, duration:3}]
  })
  for (const other of [load('b'), load('a','garden'), load('a','den','second')]) {
    assert.deepEqual(other.snapshot(), {awaySince:null, totalBarkDuration:0, barkLogs:[]})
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
