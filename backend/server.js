const express = require('express');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const cookieParser = require('cookie-parser');
const { Server } = require('socket.io');
require('dotenv').config();

const userStore = require('./lib/userStore');
const {
  COOKIE_NAME,
  TOKEN_TTL_MS,
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  parseCookieHeader,
} = require('./lib/auth');

const helmet = require('helmet')
const { rateLimit } = require('express-rate-limit')
const { sealData, unsealData } = require('iron-session')
const ticketOptions = { password: require('./lib/auth').ticketSecret, ttl: 30 * 86400 }

const { normalizeEmail, isEmail } = require('./lib/email')
const { createHash, randomUUID } = require('node:crypto')
const { features, permissions, validPatch } = require('./lib/permissions')
const adminEmail = normalizeEmail(process.env.PAWWATCH_ADMIN_EMAIL)
// Existing room-only deployments stay isolated until their operator migrates.
const legacyPanel = !!(process.env.PAWWATCH_MASTER_EMAIL?.trim() || process.env.PAWWATCH_MASTER_USERNAME?.trim() || process.env.PAWWATCH_MASTER_PASSWORD)
const masterEmail = legacyPanel ? '' : adminEmail || normalizeEmail(process.env.ADMIN_EMAIL)
let masterId
const isMaster = user => !!(masterId && masterId === user?.id && user.active && user.isAdmin && user.email === masterEmail)
const manager = u => !!(u.isAdmin && (!adminEmail || u.email === adminEmail))
const rights = u => permissions({ ...u, isAdmin: manager(u) })
const stoppedHosts = new Set()
const app = express()
app.set('trust proxy', process.env.TRUST_PROXY || 'loopback')
app.use(helmet({
  contentSecurityPolicy: { directives: {
    'upgrade-insecure-requests': null,
    'frame-ancestors': ["'none'"],
    'script-src': ["'self'", "'wasm-unsafe-eval'"],
    'media-src': ["'self'", 'blob:'],
    'connect-src': ["'self'", 'wss:', 'ws:']
  } },
  strictTransportSecurity: false
}))
function allowed(req) {
  const origin = req.headers.origin
  if (!origin) return true
  const expected = process.env.PUBLIC_ORIGIN?.trim().replace(/\/+$/, '') || ((req.socket.encrypted || req.secure ? 'https://' : 'http://') + req.headers.host)
  return origin === expected
}
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  if (!allowed(req)) return res.status(403).json({ error:'Site address mismatch. Check PUBLIC_ORIGIN on the server.' })
  next()
})
app.use(express.json({ limit: '16kb' }))
app.use(['/api/auth/login', '/api/auth/change-password'], rateLimit({
  windowMs: 60000, limit: 12, skipSuccessfulRequests: true,
  message: { error: 'Too many attempts. Please wait a minute.' }
}))
app.use(cookieParser());

function toPublicUser(u) {
  return { id: u.id, email: u.email, isAdmin: manager(u), isMaster: isMaster(u), active: u.active,
    permissions: rights(u), createdAt: u.createdAt }
}

// Keep logout scoped to one device, including after restart. Never store raw cookies.
function sessionId(token) {
  return createHash('sha256').update(token).digest('hex')
}

function sessionUser(payload, token) {
  if (!payload) return null
  const user = userStore.findById(payload.sub)
  if (!user?.active || (payload.version || 0) !== (user.version || 0)) return null
  return user.signedOut?.[sessionId(token)] ? null : user
}

// Attach req.user (if a valid session cookie for an active account is present)
app.use((req, res, next) => {
  const token = req.cookies[COOKIE_NAME];
  if (!token) {
    req.user = null;
    return next();
  }
  const payload = verifyToken(token);
  req.user = sessionUser(payload, token)
  req.sessionExpiry = payload?.exp
  next();
});

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated.' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || !req.user.isAdmin || (adminEmail && req.user.email !== adminEmail)) return res.status(403).json({ error: 'Admin access required.' });
  next();
}

// --- Auth routes ---

// Checked when no account matches, so response time does not reveal which emails exist.
const absentHash = hashPassword(randomUUID())
// bcrypt ignores everything after 72 bytes.
const tooLong = password => Buffer.byteLength(password) > 72

app.post('/api/auth/login', (req, res) => login(req, res))
async function login(req, res, panel = false) {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const user = userStore.findByEmail(email);
  if (!user || (panel && !isMaster(user))) {
    await verifyPassword(password, await absentHash)
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) return res.status(401).json({ error: 'Invalid email or password.' });

  if (!user.active) {
    return res.status(403).json({ error: 'Your account has not been approved yet. Contact your administrator.' });
  }

  const current = userStore.findById(user.id)
  if (!current?.active || (panel && !isMaster(current)) || current.passwordHash !== user.passwordHash) {
    return res.status(401).json({ error:'Invalid email or password.' })
  }
  const token = signToken(current);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: req.secure,
    sameSite: 'lax',
    maxAge: TOKEN_TTL_MS,
  });
  const session = isMaster(current) && roomsPanel.startSession(sessionId(token))
  res.json(panel ? session : { user: toPublicUser(current) })
}

app.post('/api/auth/logout', logout)
function logout(req, res) {
  if (req.user) {
    const signedOut = Object.fromEntries(Object.entries(req.user.signedOut || {})
      .filter(([, expiry]) => expiry * 1000 > Date.now()))
    signedOut[sessionId(req.cookies[COOKIE_NAME])] = req.sessionExpiry
    userStore.updateUser(req.user.id, { signedOut })
  }
  for (const socket of io.sockets.sockets.values()) {
    if (socket.data.token === req.cookies[COOKIE_NAME]) socket.disconnect()
  }
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
}

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: toPublicUser(req.user) });
});

app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Current and new password are required.' });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  }
  if (tooLong(newPassword)) return res.status(400).json({ error: 'Use at most 72 bytes for the new password.' })

  const valid = await verifyPassword(currentPassword, req.user.passwordHash);
  if (!valid) return res.status(401).json({ error: 'Current password is incorrect.' });

  const passwordHash = await hashPassword(newPassword);
  const current = sessionUser(verifyToken(req.cookies[COOKIE_NAME]), req.cookies[COOKIE_NAME])
  if (!current || current.passwordHash !== req.user.passwordHash) return res.status(401).json({error:'Session ended.'})
  const updated = userStore.updateUser(req.user.id, { passwordHash, signedOut:{}, version: (req.user.version || 0) + 1 })
  disconnectUser(updated.id)
  res.cookie(COOKIE_NAME, signToken(updated), { httpOnly: true, secure: req.secure, sameSite: 'lax', maxAge: TOKEN_TTL_MS })
  res.json({ ok: true });
});

// --- Admin routes (user management / approval) ---

app.get('/api/admin/users', requireAuth, requireAdmin, (req, res) => {
  res.json({ users: userStore.listUsers().map(toPublicUser), features, dedicated: !!adminEmail });
});

app.post('/api/admin/users', requireAuth, requireAdmin, async (req, res) => {
  const { email, password, isAdmin } = req.body || {};
  if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }
  if (!isEmail(email)) return res.status(400).json({ error:'Enter a valid email.' })
  if (normalizeEmail(email) === masterEmail) return res.status(400).json({ error:'Admin access is configured on the server.' })
  if (adminEmail && isAdmin) return res.status(400).json({ error: 'Admin access is configured on the server.' })
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }
  if (tooLong(password)) return res.status(400).json({ error: 'Use at most 72 bytes for the password.' })

  try {
    const passwordHash = await hashPassword(password);
    const user = userStore.createUser({ email, passwordHash, isAdmin: !!isAdmin, active: true });
    res.status(201).json({ user: toPublicUser(user) });
  } catch (err) {
    res.status(409).json({ error: err.message });
  }
});

app.patch('/api/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
  const target = userStore.findById(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });

  const patch = {};
  if ((target.email === adminEmail || isMaster(target)) && (req.body?.active === false || req.body?.isAdmin === false)) {
    return res.status(400).json({ error: 'The configured administrator must stay active.' })
  }
  if ((adminEmail || target.email === masterEmail) && req.body?.isAdmin === true) return res.status(400).json({ error: 'Admin access is configured on the server.' })
  if (req.body?.permissions !== undefined) {
    if (manager(target) || !validPatch(req.body.permissions)) {
      return res.status(400).json({ error: 'Choose valid permissions for a regular user.' })
    }
    patch.permissions = { ...rights(target), ...req.body.permissions }
  }
  if (typeof req.body?.active === 'boolean') patch.active = req.body.active;
  if (typeof req.body?.isAdmin === 'boolean') patch.isAdmin = req.body.isAdmin;

  if (target.id === req.user.id && (patch.active === false || patch.isAdmin === false)) {
    return res.status(400).json({ error: 'You cannot revoke your own admin access or disable your own account.' });
  }

  const demotingOrDisablingAdmin = target.isAdmin && (patch.isAdmin === false || patch.active === false);
  if (demotingOrDisablingAdmin) {
    const otherActiveAdmins = userStore
      .listUsers()
      .filter((u) => u.id !== target.id && u.isAdmin && u.active);
    if (otherActiveAdmins.length === 0) {
      return res.status(400).json({ error: 'At least one active admin must remain.' });
    }
  }

  if (patch.active === false) patch.version = (target.version || 0) + 1
  const updated = userStore.updateUser(target.id, patch)
  if (!updated.active || patch.isAdmin !== undefined) disconnectUser(target.id)
  else if (patch.permissions) {
    for (const peer of io.sockets.sockets.values()) {
      if (peer.data.user.id !== target.id) continue
      peer.data.permissions = rights(updated)
      if (peer.data.role === 'camera' && peer.data.permissions.host) continue
      endSession(peer, 'Access updated. Rejoin to use your new permissions.')
    }
  }
  res.json({ user: toPublicUser(updated) });
});

app.delete('/api/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
  if (req.params.id === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account.' });
  }

  const target = userStore.findById(req.params.id);
  if (target && (target.email === adminEmail || isMaster(target))) return res.status(400).json({ error: 'Configured administrator cannot be removed.' })
  if (target && target.isAdmin) {
    const otherActiveAdmins = userStore
      .listUsers()
      .filter((u) => u.id !== target.id && u.isAdmin && u.active);
    if (otherActiveAdmins.length === 0) {
      return res.status(400).json({ error: 'At least one active admin must remain.' });
    }
  }

  const deleted = userStore.deleteUser(req.params.id);
  if (deleted) disconnectUser(target.id)
  if (!deleted) return res.status(404).json({ error: 'User not found.' });
  res.json({ ok: true });
});

// In production, serve the built frontend assets
const frontendDistPath = path.join(__dirname, '../frontend/dist');
if (fs.existsSync(frontendDistPath)) {
  console.log(`Serving static files from ${frontendDistPath}`);
  app.use(express.static(frontendDistPath));

  // Fallback for single-page application routing
  app.get(/^(?!\/api\/).*/, (req, res) => {
    res.sendFile(path.join(frontendDistPath, 'index.html'));
  });
} else {
  console.log('Production frontend assets not found. Server running in API/Signaling-only mode.');
  app.get('/', (req, res) => {
    res.send({ status: 'running', message: 'Pet Monitor signaling server is active. Client app is not compiled yet.' });
  });
}

// Check for SSL configuration for secure context (crucial for mobile cameras)
let server;
const sslKeyPath = process.env.SSL_KEY_PATH;
const sslCertPath = process.env.SSL_CERT_PATH;

if (sslKeyPath && sslCertPath && fs.existsSync(sslKeyPath) && fs.existsSync(sslCertPath)) {
  try {
    const options = {
      key: fs.readFileSync(sslKeyPath),
      cert: fs.readFileSync(sslCertPath)
    };
    server = https.createServer(options, app);
    console.log('⚡ HTTPS Server initialized with custom SSL certificates.');
  } catch (error) {
    console.error('❌ Failed to initialize HTTPS server:', error.message);
    console.log('Falling back to HTTP server...');
    server = http.createServer(app);
  }
} else {
  server = http.createServer(app);
  console.log('ℹ️ HTTP Server initialized. Note: Cameras will require localhost or HTTPS reverse proxy (Tailscale/Nginx).');
}

const io = new Server(server, {
  maxHttpBufferSize: 128 * 1024,
  allowRequest: (req, done) => done(null, allowed(req))
});

// Reject signaling connections from anyone without a valid, active-user session cookie.
// This is the same check the HTTP API enforces — it stops someone from bypassing the
// login screen entirely and talking to the WebRTC signaling channel directly.
io.use((socket, next) => {
  const cookies = parseCookieHeader(socket.handshake.headers.cookie);
  const token = cookies[COOKIE_NAME];
  const payload = token && verifyToken(token);
  const user = sessionUser(payload, token)

  if (!user) {
    return next(new Error('Unauthorized'));
  }

  socket.data.user = { id: user.id, email: user.email, isAdmin: user.isAdmin, version: user.version || 0 }
  socket.data.user.isAdmin = toPublicUser(user).isAdmin
  socket.data.permissions = rights(user)
  socket.data.token = token
  const expiry = setInterval(() => {
    if (Date.now() >= payload.exp * 1000) socket.disconnect()
  }, 30000)
  socket.once('disconnect', () => clearInterval(expiry))
  next();
});

const { openHistory } = require('./lib/history')
const { historySecret } = require('./lib/auth')
const rooms = new Map()
const retired = require('./lib/retiredCodes').retiredCodes(historySecret)
const stats = (room, target) => target?.data.permissions.history ? ({
  ...room.history.snapshot(),
  moving: !!room.moving,
  isBarking: !!room.barkStartTime,
  barkStartTime: room.barkStartTime
}) : { barkLogs: [], isBarking: false }

function peerInfo(id) {
  const target = io.sockets.sockets.get(id)
  if (!target) return null
  const { user, joinedAt, monitoring } = target.data
  return { id, email: user.email, joinedAt, monitoring: !!monitoring }
}

function announceViewer(host, id) {
  const target = io.sockets.sockets.get(id)
  if (!host || !target) return
  const { permissions, monitoring } = target.data
  io.to(host).emit('viewer-joined', {
    viewerId: id, listen: permissions.listen, talk: permissions.talk, monitoring: !!monitoring
  })
}

function endSession(socket, message) {
  if (!socket) return
  socket.emit('session-ended', message)
  socket.disconnect()
}

function stopRoom(room, message) {
  room.closed = true
  rooms.delete(room.name)
  clearTimeout(room.expiry)
  stoppedHosts.add(room.hostSession)
  setTimeout(() => stoppedHosts.delete(room.hostSession), 86400000).unref()
  for (const id of [...room.viewers]) endSession(io.sockets.sockets.get(id), message)
  endSession(io.sockets.sockets.get(room.streamer), message)
}

const roomsPanel = require('./lib/master').masterPanel({
  unified: !!masterEmail,
  sessionKey: req => isMaster(req.user) ? sessionId(req.cookies[COOKIE_NAME]) : null,
  login: (req, res) => login(req, res, true),
  logout,
  rooms, peerInfo,
  disconnect: id => endSession(io.sockets.sockets.get(id), 'A master administrator disconnected you.'),
  close(room) {
    retired.add(room.name, room.passcode)
    stopRoom(room, 'Room closed. Choose a new passcode or use Change to replace saved access.')
  }
})
app.use('/api/master', roomsPanel)

app.get('/api/admin/sessions', requireAuth, requireAdmin, (req, res) => {
  const sessions = Array.from(rooms.values(), room => ({
    id: room.id, name: room.name, host: peerInfo(room.streamer),
    viewers: [...room.viewers].map(peerInfo).filter(Boolean)
  }))
  res.json({ sessions })
})

app.delete('/api/admin/sessions/:id', requireAuth, requireAdmin, (req, res) => {
  const room = [...rooms.values()].find(item => item.id === req.params.id)
  if (!room) return res.status(404).json({ error: 'Session already ended.' })
  const viewerId = req.query.viewer
  const message = 'An administrator ended this session.'
  if (viewerId !== undefined) {
    if (!room.viewers.has(viewerId)) return res.status(404).json({ error: 'Viewer already left.' })
    endSession(io.sockets.sockets.get(viewerId), message)
  } else {
    stopRoom(room, message)
  }
  console.info('Admin ended session', req.user.id, room.id, viewerId ? 'viewer' : 'room')
  res.json({ ok: true })
})

const attempts = new Map()
setInterval(() => attempts.clear(), 60000).unref()

function roomRequest(socket, role, handler) {
  let busy = false
  return async payload => {
    if (busy) return
    const user = socket.data.user
    const reject = message => socket.emit('room-error', { message })
    if (!socket.data.permissions[role === 'camera' ? 'host' : 'watch']) return reject('Your account cannot use this feature.')
    if (role === 'camera' && (typeof payload?.hostSession !== 'string' || payload.hostSession.length > 64 || stoppedHosts.has(payload.hostSession))) {
      return reject('Camera session ended. Reload PawWatch before starting a new session.')
    }
    if (role === 'viewer' && payload?.adminSession) {
      const target = rooms.get(payload.roomId)
      if (!user.isAdmin || !target?.streamer || target.id !== payload.adminSession) return reject('Session unavailable.')
      console.info('Admin opened camera', user.id, target.id)
      socket.data.monitoring = true
      handler({ roomId: target.name, passcode: target.passcode })
      return
    }
    const count = attempts.get(user.id) || 0
    if (count >= 15) return reject('Too many attempts. Wait a minute and try again.')
    attempts.set(user.id, count + 1)
    busy = true
    try {
      const name = typeof payload?.roomId === 'string' && payload.roomId.trim().toLowerCase()
      let code = payload?.passcode
      if (payload?.ticket) {
        const access = await unsealData(payload.ticket, ticketOptions)
        if ((access.version || 0) !== user.version || access.user !== user.id || access.name !== name || access.role !== role) {
          return reject('Saved access expired. Enter the passcode again.')
        }
        code = access.code
      }
      if (!name || name.length > 128 || typeof code !== 'string' || !code.trim() || code.length > 256) {
        return reject('Enter a room name and passcode.')
      }
      if (role === 'viewer' && retired.has(name, code)) return reject('Room closed. Use Change and enter the new passcode.')
      const ticket = await sealData({ user: user.id, role, name, code, version: user.version }, ticketOptions)
      if (socket.connected && handler({ roomId: name, passcode: code, ticket, hostSession: payload.hostSession })) {
        attempts.set(user.id, Math.max(0, (attempts.get(user.id) || 1) - 1))
      }
    } catch {
      reject('Could not restore access. Try entering the code again.')
    } finally { busy = false }
  }
}

function disconnectUser(id) {
  for (const socket of io.sockets.sockets.values()) if (socket.data.user.id === id) endSession(socket, 'Your account changed. Please sign in again.')
}

io.on('connection', socket => {
  let messages = 0
  const reset = setInterval(() => { messages = 0 }, 1000)
  socket.once('disconnect', () => clearInterval(reset))
  socket.use(([event, data], next) => {
    if (++messages > 160 || data === null || (data !== undefined && typeof data !== 'object')) return
    next()
  })
  let room
  const can = key => socket.data.permissions[key]
  const camera = () => room && room.streamer === socket.id
  const viewer = () => room && room.viewers.has(socket.id)
  const fail = (message, retry = false) => socket.emit('room-error', { message, retry })

  socket.on('create-room', roomRequest(socket, 'camera', data => {
    const name = data.roomId
    if (!name || room) return
    if (stoppedHosts.has(data.hostSession)) return fail('Session ended.')
    const owner = socket.data.user.id
    try {
      if (retired.has(name, data.passcode)) return fail('Room closed. Select Change and use a new passcode.')
    } catch { return fail('Could not verify room access. Check server storage.') }
    const previous = rooms.get(name)
    if (previous && (previous.streamer || previous.owner !== owner || previous.passcode !== data.passcode)) {
      return fail('This room is in use. Try a different name.', previous.owner === owner && previous.passcode === data.passcode)
    }
    try {
      room = previous || {
        name, owner, createdAt:Date.now(), passcode: data.passcode, viewers: new Set(),
        history: openHistory(owner, name, data.passcode, historySecret), barkStartTime: null
      }
    } catch {
      return fail('Could not open the event history. Check server storage.')
    }
    clearTimeout(room.expiry)
    socket.data.role = 'camera'
    socket.data.joinedAt = Date.now()
    room.id ||= randomUUID()
    room.hostSession = data.hostSession
    room.streamer = socket.id
    rooms.set(name, room)
    socket.emit('room-created', { roomId: name, ticket: data.ticket, passcode: room.passcode, barkStats: stats(room, socket) })
    for (const viewerId of room.viewers) {
      io.to(viewerId).emit('room-joined', { roomId: name, streamerId: socket.id, barkStats: stats(room, io.sockets.sockets.get(viewerId)) })
      announceViewer(socket.id, viewerId)
    }
    return true
  }))

  socket.on('join-room', roomRequest(socket, 'viewer', data => {
    const name = data.roomId
    if (!name || room) return
    const target = rooms.get(name)
    if (target?.locked) return fail('This room is locked to new viewers.', true)
    if (!target) { fail('Waiting for the camera to start.', true); return true }
    if (target.passcode !== data.passcode) return fail('Check the room passcode and try again.')
    room = target
    socket.data.role = 'viewer'
    socket.data.joinedAt = Date.now()
    room.viewers.add(socket.id)
    socket.emit('room-joined', { roomId: name, ticket: data.ticket, streamerId: room.streamer, barkStats: stats(room, socket), permissions: socket.data.permissions })
    if (can('torch') && room.torch) socket.emit('torch-status',room.torch)
    if (can('zoom') && room.zoom) socket.emit('zoom-range',room.zoom)
    if (can('music')) socket.emit('music-status', { success:true, on:!!room.music })
    if (room.settings && can('detection')) socket.emit('detection-settings', room.settings)
    announceViewer(room.streamer, socket.id)
    return true
  }))

  socket.on('zoom-range', (data = {}) => {
    if (!camera()) return
    const {min,max,step,value} = data
    room.zoom = [min,max,step,value].every(Number.isFinite) && min > 0 && max > min &&
      step > 0 && value >= min && value <= max ? {min,max,step,value} : null
    for (const id of room.viewers) {
      if (io.sockets.sockets.get(id)?.data.permissions.zoom) io.to(id).emit('zoom-range',room.zoom)
    }
  })
  socket.on('set-zoom', ({value} = {}, reply) => {
    if (!viewer() || !can('zoom') || !room.streamer || !room.zoom || !Number.isFinite(value)
        || value < room.zoom.min || value > room.zoom.max) {
      if (typeof reply === 'function') reply(false)
      return
    }
    io.to(room.streamer).timeout(4000).emit('set-zoom', {value}, (err,answers) => {
      if (typeof reply === 'function') reply(!err && answers?.[0] === true)
    })
  })

  socket.on('refresh-feed', () => {
    if (viewer() && room.streamer) announceViewer(room.streamer, socket.id)
  })
  function notify(event, payload) {
    if (event === 'streamer-disconnected') { for (const id of room.viewers) io.to(id).emit(event); return }
    const flag = ['detection-settings','detection-meter'].includes(event) ? 'detection' : 'history'
    for (const id of room.viewers) {
      if (io.sockets.sockets.get(id)?.data.permissions[flag]) io.to(id).emit(event, payload)
    }
  }
  socket.on('detection-settings', settings => {
    if (!room || !settings) return
    const { barkThreshold, confidence } = settings
    if (!Number.isInteger(barkThreshold) || barkThreshold < 5 || barkThreshold > 80 ||
        !Number.isInteger(confidence) || confidence < 5 || confidence > 95) return
    const values = { barkThreshold, confidence }
    if (settings.motion !== undefined) {
      if (!['Off','Low','Medium','High'].includes(settings.motion)) return
      values.motion = settings.motion
    }
    if (camera()) {
      room.settings = values
      notify('detection-settings', values)
    } else if (viewer() && can('detection') && room.streamer) {
      io.to(room.streamer).emit('detection-settings', values)
    }
  })
  socket.on('detection-meter', ({volume, score, state} = {}) => {
    if (!camera() || !['Ready','Paused','Loading…','Unavailable'].includes(state)) return
    if (![volume, score].every(n => Number.isFinite(n) && n >= 0 && n <= 100)) return
    notify('detection-meter', { volume, score, state })
  })
  socket.on('mark-away', () => {
    if (!camera() && !(viewer() && can('history') && can('away') && room.streamer)) return
    try {
      const time = Date.now()
      room.history.mark(time)
      io.to(room.streamer).emit('away-since', time)
      notify('away-since', time)
    } catch { socket.emit('history-error') }
  })
  socket.on('bark-start', () => {
    if (!camera() || room.barkStartTime) return
    room.barkStartTime = Date.now()
    notify('bark-status-update', { isBarking: true, barkStartTime: room.barkStartTime })
  })
  socket.on('motion-start', () => {
    if (!camera() || room.moving) return
    room.moving = true
    notify('motion-status', true)
  })
  socket.on('motion-stop', (event, ack) => saveEvent('motion', event, ack))
  socket.on('bark-stop', (event, ack) => saveEvent('bark', event, ack))
  function saveEvent(type, event, ack) {
    if (!camera()) return
    // Accept older camera clients during a rolling update.
    const now = Date.now()
    if (type === 'bark' && !event && room.barkStartTime) event = { id: String(room.barkStartTime), startTime: room.barkStartTime, endTime: now }
    if (!event) return
    try {
      const saved = room.history.append({ ...event, type })
      if (!saved) return
      if (saved !== true) {
        if (type === 'motion') room.moving = false
        else room.barkStartTime = null
        notify(type + '-event', saved)
        socket.emit(type + '-event', saved)
      }
      if (typeof ack === 'function') ack()
    } catch {
      socket.emit('history-error')
    }
  }

  socket.on('webrtc-offer', ({ viewerId, offer } = {}) => {
    if (camera() && room.viewers.has(viewerId)) io.to(viewerId).emit('webrtc-offer', { streamerId: socket.id, offer })
  })
  socket.on('webrtc-answer', ({ streamerId, answer } = {}) => {
    if (viewer() && streamerId === room.streamer) io.to(streamerId).emit('webrtc-answer', { viewerId: socket.id, answer })
  })
  socket.on('ice-candidate', ({ targetId, candidate } = {}) => {
    if ((camera() && room.viewers.has(targetId)) || (viewer() && targetId === room.streamer)) {
      io.to(targetId).emit('ice-candidate', { senderId: socket.id, candidate })
    }
  })
  for (const [control, status] of [['torch','torch'], ['emergency-sound','emergency'], ['music','music']]) {
    socket.on('toggle-' + control, ({ on } = {}) => {
      if (viewer() && can(control) && room.streamer && typeof on === 'boolean') {
        io.to(room.streamer).emit('toggle-' + control, { viewerId: socket.id, on })
      }
    })
    socket.on(status + '-status', ({ viewerId, success, on, message, available } = {}) => {
      if (camera() && (room.viewers.has(viewerId) || status === 'torch' || status === 'music' || status === 'emergency')) {
        if (success) {
          if (status === 'torch') room.torch = {success:true, on:!!on, available:available ?? room.torch?.available ?? true}
          if (status === 'music') room.music = !!on
          for (const id of room.viewers) if (io.sockets.sockets.get(id)?.data.permissions[control]) io.to(id).emit(status + '-status', status === 'torch' && success ? room.torch : { success, on, message })
        }
        else if (room.viewers.has(viewerId)) io.to(viewerId).emit(status + '-status', { success, on, message })
      }
    })
  }
  socket.on('disconnect', () => {
    if (viewer()) {
      room.viewers.delete(socket.id)
      if (room.streamer) io.to(room.streamer).emit('viewer-left', { viewerId: socket.id })
    } else if (camera()) {
      if (room.closed) return
      room.streamer = null
      room.music = false
      room.torch = null
      room.zoom = null
      room.settings = null
      room.moving = false
      room.barkStartTime = null
      notify('streamer-disconnected')
      room.expiry = setTimeout(() => {
        rooms.delete(room.name)
        for (const id of room.viewers) io.sockets.sockets.get(id)?.disconnect()
      }, 90000)
    }
  })
})

async function bootstrapAdmin() {
  if (adminEmail) {
    const existing = userStore.findByEmail(adminEmail)
    if (existing && (!existing.isAdmin || !existing.active)) {
      throw new Error('Use a dedicated new email or an existing active administrator for PAWWATCH_ADMIN_EMAIL.')
    }
    if (!existing) {
      const password = process.env.PAWWATCH_ADMIN_PASSWORD
      if (!isEmail(adminEmail) || !password || password.length < 12) {
        throw new Error('Set a dedicated admin email and a password of at least 12 characters.')
      }
      userStore.createUser({ email: adminEmail, passwordHash: await hashPassword(password), isAdmin: true, active: true })
    }
    return
  }
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (userStore.listUsers().length > 0) {
    if (ADMIN_EMAIL || ADMIN_PASSWORD) console.info('Saved accounts found. Initial admin variables do not reset passwords.')
    return
  }
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    console.warn('⚠️  No users exist yet, and ADMIN_EMAIL/ADMIN_PASSWORD are not set.');
    console.warn('⚠️  Nobody will be able to log in until you set them (see docker-compose.yml) and restart.');
    return;
  }

  if (!isEmail(ADMIN_EMAIL)) throw Error('Set ADMIN_EMAIL to a valid email address.')
  if (ADMIN_PASSWORD.trim().length < 12 || Buffer.byteLength(ADMIN_PASSWORD) > 72) throw Error('Use at least 12 characters and at most 72 bytes for ADMIN_PASSWORD.')
  const passwordHash = await hashPassword(ADMIN_PASSWORD);
  userStore.createUser({ email: ADMIN_EMAIL, passwordHash, isAdmin: true, active: true });
  console.log('Bootstrapped initial admin account.');
}

const PORT = process.env.PORT || 3000;

bootstrapAdmin().then(() => {
  if (masterEmail) {
    const owner = userStore.findByEmail(masterEmail)
    if (owner?.active && owner.isAdmin) masterId = owner.id
    else console.warn('Master panel unavailable. Configure an existing active administrator email.')
  }
  server.listen(PORT, process.env.HOST || '0.0.0.0', () => {
    console.log(`PawWatch listening on port ${server.address().port}`)
  });
});
