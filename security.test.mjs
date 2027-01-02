// Runs against a disposable copy, like master.test.mjs. Never touches real data.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
const { io } = createRequire(new URL('./frontend/package.json', import.meta.url))('socket.io-client')

test('hostile input cannot stop the server or reveal accounts', { timeout:30000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'pawwatch-security-'))
  cpSync('backend/lib', join(dir, 'lib'), { recursive:true })
  cpSync('backend/server.js', join(dir, 'server.js'))
  const account = { email:'test@example.org', password:randomUUID() }
  const child = spawn(process.execPath, ['server.js'], { cwd:dir, stdio:['ignore','pipe','ignore'],
    env:{ NODE_PATH:resolve('backend/node_modules'), HOST:'127.0.0.1', PORT:'0',
      ADMIN_EMAIL:account.email, ADMIN_PASSWORD:account.password } })
  let socket, origin
  t.after(() => { socket?.disconnect(); child.kill(); rmSync(dir, { recursive:true, force:true }) })
  for await (const chunk of child.stdout.iterator({ destroyOnReturn:false })) {
    const match = chunk.toString().match(/listening on port (\d+)/)
    if (match) { origin = 'http://127.0.0.1:' + match[1]; break }
  }
  child.stdout.resume()
  const api = (path, body, headers = {}) => fetch(origin + '/api/' + path, {
    method:'POST', body:JSON.stringify(body), headers:{ origin, 'Content-Type':'application/json', ...headers }
  })
  const login = await api('auth/login', account)
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie').split(';')[0]

  // An event without data used to throw outside Express and end the process.
  socket = io(origin, { extraHeaders:{ cookie }, reconnection:false, forceNew:true })
  const created = once(socket, 'room-created', { signal:AbortSignal.timeout(3000) })
  socket.emit('create-room', { roomId:'den', passcode:'code', hostSession:randomUUID() })
  await created
  for (const event of ['zoom-range','set-zoom','detection-settings','detection-meter','bark-stop','motion-stop',
    'webrtc-offer','webrtc-answer','ice-candidate','toggle-torch','torch-status','create-room','join-room']) {
    socket.emit(event)
    socket.emit(event, null)
    socket.emit(event, [])
  }
  await new Promise(done => setTimeout(done, 300))
  assert.equal(child.exitCode, null)
  assert.equal(socket.connected, true)

  // Unknown emails must cost the same password check as known ones.
  const time = async email => {
    const start = performance.now()
    assert.equal((await api('auth/login', { email, password:'incorrect' })).status, 401)
    return performance.now() - start
  }
  const known = Math.min(await time(account.email), await time(account.email))
  const unknown = Math.min(await time('nobody@example.org'), await time('nobody@example.org'))
  assert.ok(unknown > known / 2, `unknown ${unknown} ms, known ${known} ms`)

  // bcrypt ignores everything after 72 bytes, so never accept it silently.
  const long = await api('auth/change-password', { currentPassword:account.password, newPassword:'a'.repeat(73) }, { cookie })
  assert.equal(long.status, 400)

  for (const file of ['jwt-secret.txt','users.json']) {
    assert.equal(statSync(join(dir, 'data', file)).mode & 0o077, 0, file)
  }
})
