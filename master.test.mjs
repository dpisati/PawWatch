// Runs against a disposable copy. Never boot the user's server or read its .env.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
const { io } = createRequire(new URL('./frontend/package.json', import.meta.url))('socket.io-client')

test('master authentication, permissions and room lifecycle', { timeout:30000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'pawwatch-master-'))
  cpSync('backend/lib', join(dir, 'lib'), { recursive:true })
  cpSync('backend/server.js', join(dir,'server.js'))
  cpSync('backend/admin-account.js', join(dir,'admin-account.js'))
  const account = { email:'test@example.org', password:randomUUID() }
  const credentials = { email:'master@example.org', password:randomUUID() }
  const sockets = []
  let child, origin
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode) return
    const done = once(child, 'exit')
    child.kill()
    await done
  }
  t.after(async () => {
    for (const socket of sockets) socket.disconnect()
    await stop()
    rmSync(dir, { recursive:true, force:true })
  })
  async function start(configured) {
    child = spawn(process.execPath, ['server.js'], { cwd:dir, stdio:['ignore','pipe','inherit'],
      env:{ NODE_PATH:resolve('backend/node_modules'), HOST:'127.0.0.1', PORT:'0',
        ADMIN_EMAIL:account.email, ADMIN_PASSWORD:account.password,
        PAWWATCH_MASTER_EMAIL:configured === 'single' ? '' : ' Master@Example.org ',
        PAWWATCH_MASTER_PASSWORD:configured === true ? credentials.password : '' } })
    for await (const chunk of child.stdout) {
      const match = chunk.toString().match(/listening on port (\d+)/)
      if (match) { origin = 'http://127.0.0.1:' + match[1]; return }
    }
    throw Error('Test server failed to start')
  }
  function api(path, body, headers={}) {
    return fetch(origin + '/api/' + path, {
      method:body ? 'POST' : 'GET', body:body && JSON.stringify(body),
      headers:{ origin, 'Content-Type':'application/json', 'X-PawWatch':'master', ...headers }
    })
  }
  const getCookie = response => response.headers.get('set-cookie').split(';')[0]
  const connect = cookie => {
    const socket = io(origin, { extraHeaders:{ cookie }, reconnection:false, forceNew:true })
    sockets.push(socket)
    return socket
  }
  const send = async (socket, action, body, response) => {
    const result = once(socket, response, { signal:AbortSignal.timeout(3000) })
    socket.emit(action, body)
    return (await result)[0]
  }
  await start(false)
  assert.equal((await api('master/login', credentials)).status, 503)
  assert.equal((await api('master/rooms')).status, 503)
  await stop()
  await start(true)
  const cookie = getCookie(await api('auth/login', account))
  assert.equal((await api('master/rooms', undefined, { cookie })).status, 401)
  assert.equal((await api('master/login', credentials, {origin:'https://other.example'})).status, 403)
  assert.equal((await api('master/login', credentials, {'X-PawWatch':''})).status, 403)
  const login = await api('master/login', {...credentials,email:' MASTER@example.org '})
  assert.equal(login.status, 200)
  assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/)
  const master = { cookie:getCookie(login), 'X-CSRF-Token':(await login.json()).csrf }
  assert.equal((await api('admin/sessions', undefined, master)).status, 401)
  await once(connect(master.cookie),'connect_error')
  const second = getCookie(await api('auth/login', {...account,email:' TEST@example.org '}))
  assert.notEqual(second, cookie)
  assert.equal((await api('auth/logout', {}, {cookie:second})).status,200)
  assert.equal((await api('auth/me', undefined, {cookie:second})).status,401)
  await once(connect(second),'connect_error')
  assert.equal((await api('auth/me', undefined, {cookie})).status,200)
  const host = connect(cookie), viewer = connect(cookie)
  const room = { roomId:'den', passcode:randomUUID(), hostSession:randomUUID() }
  const created = await send(host,'create-room',room,'room-created')
  const joined = await send(viewer,'join-room',room,'room-joined')
  const range = once(viewer,'zoom-range')
  host.emit('zoom-range',{min:1,max:3,step:0.1,value:1})
  assert.equal((await range)[0].max,3)
  host.once('set-zoom',({value},ack)=>ack(value === 2))
  assert.equal(await viewer.timeout(5000).emitWithAck('set-zoom',{value:2}),true)
  assert.equal(await viewer.timeout(5000).emitWithAck('set-zoom',{value:4}),false)
  const list = async () => (await (await api('master/rooms', undefined, master)).json()).rooms
  const [info] = await list()
  assert.equal(info.name,room.roomId)
  assert.equal(info.viewers.length,1)
  assert(!JSON.stringify(info).includes(room.passcode))
  assert(!JSON.stringify(info).includes(created.ticket))
  const path = 'master/rooms/' + info.id
  const close = { action:'close', confirm:info.id }
  assert.equal((await api(path,close,{cookie})).status,401)
  assert.equal((await api(path,close,{cookie:master.cookie})).status,403)
  assert.equal((await api(path,close,{...master,origin:''})).status,403)
  assert.equal((await api(path,{action:'close'},master)).status,400)
  assert.equal((await api(path,{action:'lock'},master)).status,200)
  const extra = connect(cookie)
  assert.match((await send(extra,'join-room',room,'room-error')).message,/locked/)
  assert.equal((await list())[0].viewers.length,1)
  const dropped = once(viewer,'disconnect')
  assert.equal((await api(path,{action:'disconnect',viewerId:info.viewers[0].id},master)).status,200)
  await dropped
  assert.equal((await api(path,{action:'unlock'},master)).status,200)
  await send(extra,'join-room',room,'room-joined')
  const ended = [host,extra].map(s=>once(s,'disconnect'))
  assert.equal((await api(path,close,master)).status,200)
  await Promise.all(ended)
  assert.deepEqual(await list(),[])
  assert.equal((await api(path,close,master)).status,404)
  assert.equal((await api('master/logout',{},master)).status,200)
  assert.equal((await api('master/rooms',undefined,master)).status,401)
  for (let i=0;i<5;i++) assert.equal((await api('master/login',account)).status,401)
  assert.equal((await api('master/login',credentials)).status,429)
  await stop()
  await start(true)
  assert.equal((await api('auth/me', undefined, {cookie:second})).status,401)
  const next = connect(cookie)
  for (const data of [{...room,hostSession:randomUUID()},{roomId:'den',hostSession:randomUUID(),ticket:created.ticket}]) {
    assert.match((await send(next,'create-room',data,'room-error')).message,/closed/)
  }
  const newRoom = {...room,passcode:randomUUID(),hostSession:randomUUID()}
  await send(next,'create-room',newRoom,'room-created')
  assert.match((await send(connect(cookie),'join-room',{roomId:'den',ticket:joined.ticket},'room-error')).message,/closed/)
  const again = await api('master/login', credentials)
  master.cookie = getCookie(again)
  master['X-CSRF-Token'] = (await again.json()).csrf
  const [newInfo] = await list()
  assert.notEqual(newInfo.id, info.id)
  assert.equal((await api(path,close,master)).status,404)
  const waiting = connect(cookie)
  await send(waiting,'join-room',newRoom,'room-joined')
  const offline = once(waiting,'streamer-disconnected')
  next.disconnect()
  await offline
  assert.equal((await list())[0].host,null)
  const disconnect = once(waiting,'disconnect')
  assert.equal((await api('master/rooms/'+newInfo.id,{action:'close',confirm:newInfo.id},master)).status,200)
  await disconnect
  assert.deepEqual(await list(),[])

  await t.test('account password survives restart with original bootstrap settings', async () => {
    const newPassword = randomUUID()
    const change = await api('auth/change-password', { currentPassword:account.password, newPassword }, { cookie })
    assert.equal(change.status, 200)
    assert.equal((await api('auth/me', undefined, { cookie })).status, 401)
    assert.equal((await api('auth/me', undefined, { cookie:getCookie(change) })).status, 200)
    await stop()
    await start(true)
    assert.equal((await api('auth/login', account)).status, 401)
    assert.equal((await api('auth/login', { ...account, password:newPassword })).status, 200)
  })

  await t.test('local recovery verifies saved credentials and refuses unrelated addresses', async () => {
    await stop()
    function maintenance(mode, email) {
      return spawnSync(process.execPath,['admin-account.js',mode],{ cwd:dir,
        env:{NODE_PATH:resolve('backend/node_modules'),ADMIN_EMAIL:email,ADMIN_PASSWORD:account.password} })
    }
    assert.equal(maintenance('check',account.email).status,1)
    assert.equal(maintenance('reset','missing@example.org').status,1)
    assert.equal(maintenance('reset',account.email).status,0)
    assert.equal(maintenance('check',account.email).status,0)
    await start(true)
    assert.equal((await api('auth/login',account)).status,200)
  })

  await t.test('one saved administrator login opens both screens and revokes both on logout', async () => {
    await stop()
    await start('single')
    const signedIn = await api('auth/login', account)
    assert.equal((await signedIn.json()).user.isMaster, true)
    const headers = { cookie:getCookie(signedIn) }
    const other = {email:'other@example.org', password:randomUUID(), isAdmin:true}
    assert.equal((await api('admin/users', other, headers)).status, 201)
    const otherLogin = await api('auth/login', other)
    assert.equal((await otherLogin.json()).user.isMaster, false)
    assert.equal((await api('master/rooms', undefined, {cookie:getCookie(otherLogin)})).status, 401)
    assert.equal((await api('master/login', other)).status, 401)
    const rooms = await api('master/rooms', undefined, headers)
    assert.equal(rooms.status, 200)
    assert.equal((await api('master/logout', {}, headers)).status, 403)
    headers['X-CSRF-Token'] = (await rooms.json()).csrf
    assert.equal((await api('master/logout', {}, headers)).status, 200)
    assert.equal((await api('auth/me', undefined, headers)).status, 401)
    assert.equal((await api('master/rooms', undefined, headers)).status, 401)
    const direct = { cookie:getCookie(await api('master/login', account)) }
    assert.equal((await api('auth/me', undefined, direct)).status, 200)
    await api('auth/logout', {}, direct)
    assert.equal((await api('master/rooms', undefined, direct)).status, 401)
  })
})
