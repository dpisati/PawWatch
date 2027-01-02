const { normalizeEmail, isEmail } = require('./email')
const express = require('express')
const { rateLimit } = require('express-rate-limit')
const { createHash, randomBytes, timingSafeEqual } = require('node:crypto')

const digest = value => createHash('sha256').update(value).digest()
const token = () => randomBytes(32).toString('hex')
const lifetime = 30 * 60 * 1000
const cookie = 'pawwatch_master'

// Unified sessions are bound to a verified account session. Legacy cookies stay room-only.
function masterPanel({ rooms, peerInfo, disconnect, close, unified, sessionKey, login, logout }) {
  const router = express.Router()
  // Accept the previous key only when it already contains an email.
  const email = normalizeEmail(process.env.PAWWATCH_MASTER_EMAIL || process.env.PAWWATCH_MASTER_USERNAME)
  const password = process.env.PAWWATCH_MASTER_PASSWORD
  if (!unified && (!isEmail(email) || !password || password.trim().length < 12)) {
    router.use((req, res) => res.status(503).json({ error:'Master access is not configured.' }))
    return router
  }

  const credentials = digest(JSON.stringify([email, password]))
  const sessions = new Map()
  router.startSession = id => {
    const session = { csrf:token(), expires:Date.now() + lifetime }
    sessions.set(id, session)
    return session
  }
  const key = req => unified ? sessionKey(req) : req.cookies[cookie]
  const expire = () => {
    for (const [id, session] of sessions) if (session.expires <= Date.now()) sessions.delete(id)
  }
  setInterval(expire, 60000).unref()

  router.use((req, res, next) => {
    const local = ['localhost','127.0.0.1','[::1]'].includes(req.hostname) &&
      ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.ip)
    if (!req.secure && !local) {
      return res.status(403).json({ error:'Use HTTPS to manage rooms.' })
    }
    // The parent API middleware verifies the Origin against the configured site.
    if (req.get('X-PawWatch') !== 'master' ||
        (req.method !== 'GET' && (!req.get('Origin') || !req.is('application/json')))) {
      return res.status(403).json({ error:'Invalid request origin or format.' })
    }
    next()
  })

  const options = req => ({ path:'/api/master', httpOnly:true, sameSite:'strict', secure:req.secure })
  router.post('/login', rateLimit({
    windowMs: 15 * 60 * 1000, limit: 5, skipSuccessfulRequests:true,
    standardHeaders:true, legacyHeaders:false,
    message:{ error:'Too many attempts. Try again in 15 minutes.' }
  }), (req, res) => {
    if (unified) return login(req, res)
    const { email, password } = req.body || {}
    if (!isEmail(email) || typeof password !== 'string' ||
        !timingSafeEqual(credentials, digest(JSON.stringify([normalizeEmail(email), password])))) {
      return res.status(401).json({ error:'Invalid email or password.' })
    }
    sessions.delete(req.cookies[cookie])
    const id = token()
    const session = router.startSession(id)
    res.cookie(cookie, id, { ...options(req), maxAge:lifetime })
    res.json(session)
  })

  router.use((req, res, next) => {
    const session = sessions.get(key(req))
    if (!session || session.expires <= Date.now()) {
      return res.status(401).json({ error:'Sign in to manage rooms.' })
    }
    if (req.method !== 'GET' && req.get('X-CSRF-Token') !== session.csrf) {
      return res.status(403).json({ error:'Session changed. Reload the panel.' })
    }
    req.master = session
    next()
  })

  router.post('/logout', (req, res) => {
    sessions.delete(key(req))
    if (unified) return logout(req, res)
    res.clearCookie(cookie, options(req))
    res.json({ ok:true })
  })

  router.get('/rooms', (req, res) => {
    const participants = id => {
      const peer = peerInfo(id)
      return peer && { id:peer.id, email:peer.email, joinedAt:peer.joinedAt }
    }
    res.json({ ...req.master, remainingMs:req.master.expires - Date.now(), rooms:Array.from(rooms.values(), room => ({
      id:room.id, name:room.name, locked:!!room.locked, createdAt:room.createdAt,
      host:participants(room.streamer), viewers:[...room.viewers].map(participants).filter(Boolean)
    })) })
  })

  router.post('/rooms/:id', (req, res) => {
    const room = [...rooms.values()].find(item => item.id === req.params.id)
    if (!room) return res.status(404).json({ error:'This room has already ended.' })
    const { action, viewerId } = req.body || {}
    switch (action) {
      case 'lock':
      case 'unlock':
        room.locked = action === 'lock'
        break
      case 'disconnect':
        if (!room.viewers.has(viewerId)) return res.status(404).json({ error:'Viewer already left.' })
        disconnect(viewerId)
        break
      case 'close':
        if (req.body.confirm !== room.id) return res.status(400).json({ error:'Confirm room closure.' })
        try { close(room) } catch {
          return res.status(503).json({ error:'Could not retire the room code. Check server storage.' })
        }
        break
      default:
        return res.status(400).json({ error:'Unknown room action.' })
    }
    res.json({ ok:true })
  })
  return router
}

module.exports = { masterPanel }
