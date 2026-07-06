const express = require('express');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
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

const app = express();
app.set('trust proxy', 1);
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(cookieParser());

function toPublicUser(u) {
  return { id: u.id, email: u.email, isAdmin: u.isAdmin, active: u.active, createdAt: u.createdAt };
}

// Attach req.user (if a valid session cookie for an active account is present)
app.use((req, res, next) => {
  const token = req.cookies[COOKIE_NAME];
  if (!token) {
    req.user = null;
    return next();
  }
  const payload = verifyToken(token);
  const user = payload && userStore.findById(payload.sub);
  req.user = user && user.active ? user : null;
  next();
});

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated.' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || !req.user.isAdmin) return res.status(403).json({ error: 'Admin access required.' });
  next();
}

// --- Auth routes ---

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const user = userStore.findByEmail(email);
  if (!user) return res.status(401).json({ error: 'Invalid email or password.' });

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) return res.status(401).json({ error: 'Invalid email or password.' });

  if (!user.active) {
    return res.status(403).json({ error: 'Your account has not been approved yet. Contact your administrator.' });
  }

  const token = signToken(user);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: req.secure,
    sameSite: 'lax',
    maxAge: TOKEN_TTL_MS,
  });
  res.json({ user: toPublicUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: toPublicUser(req.user) });
});

app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Current and new password are required.' });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  }

  const valid = await verifyPassword(currentPassword, req.user.passwordHash);
  if (!valid) return res.status(401).json({ error: 'Current password is incorrect.' });

  const passwordHash = await hashPassword(newPassword);
  userStore.updateUser(req.user.id, { passwordHash });
  res.json({ ok: true });
});

// --- Admin routes (user management / approval) ---

app.get('/api/admin/users', requireAuth, requireAdmin, (req, res) => {
  res.json({ users: userStore.listUsers().map(toPublicUser) });
});

app.post('/api/admin/users', requireAuth, requireAdmin, async (req, res) => {
  const { email, password, isAdmin } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }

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
  if (typeof req.body.active === 'boolean') patch.active = req.body.active;
  if (typeof req.body.isAdmin === 'boolean') patch.isAdmin = req.body.isAdmin;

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

  const updated = userStore.updateUser(target.id, patch);
  res.json({ user: toPublicUser(updated) });
});

app.delete('/api/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
  if (req.params.id === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account.' });
  }

  const target = userStore.findById(req.params.id);
  if (target && target.isAdmin) {
    const otherActiveAdmins = userStore
      .listUsers()
      .filter((u) => u.id !== target.id && u.isAdmin && u.active);
    if (otherActiveAdmins.length === 0) {
      return res.status(400).json({ error: 'At least one active admin must remain.' });
    }
  }

  const deleted = userStore.deleteUser(req.params.id);
  if (!deleted) return res.status(404).json({ error: 'User not found.' });
  res.json({ ok: true });
});

// In production, serve the built frontend assets
const frontendDistPath = path.join(__dirname, '../frontend/dist');
if (fs.existsSync(frontendDistPath)) {
  console.log(`Serving static files from ${frontendDistPath}`);
  app.use(express.static(frontendDistPath));

  // Fallback for single-page application routing
  app.get('*', (req, res) => {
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
  cors: {
    origin: true, // Reflect request origin (needed alongside credentials for the auth cookie)
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Reject signaling connections from anyone without a valid, active-user session cookie.
// This is the same check the HTTP API enforces — it stops someone from bypassing the
// login screen entirely and talking to the WebRTC signaling channel directly.
io.use((socket, next) => {
  const cookies = parseCookieHeader(socket.handshake.headers.cookie);
  const token = cookies[COOKIE_NAME];
  const payload = token && verifyToken(token);
  const user = payload && userStore.findById(payload.sub);

  if (!user || !user.active) {
    return next(new Error('Unauthorized'));
  }

  socket.data.user = user;
  next();
});

// Map to track active rooms
// Room structure: roomId -> { passcode, streamerSocketId, viewers: Map(viewerSocketId -> { socketId, joinedAt }) }
const rooms = new Map();

// Map to track socket connections and their associated room/role
const socketRegistry = new Map(); // socketId -> { roomId, role: 'streamer' | 'viewer' }

io.on('connection', (socket) => {
  console.log(`🔌 New connection: ${socket.id}`);

  // 1. STREAMER: Create a room
  socket.on('create-room', ({ roomId, passcode }) => {
    const cleanRoomId = roomId.trim().toLowerCase();
    
    if (rooms.has(cleanRoomId)) {
      socket.emit('room-error', { message: 'A camera is already streaming in this room.' });
      return;
    }

    rooms.set(cleanRoomId, {
      passcode,
      streamerSocketId: socket.id,
      viewers: new Map(),
      isBarking: false,
      barkStartTime: null,
      barkLogs: [],
      totalBarkDuration: 0
    });

    socketRegistry.set(socket.id, { roomId: cleanRoomId, role: 'streamer' });
    socket.join(cleanRoomId);

    console.log(`🎥 Room "${cleanRoomId}" CREATED by streamer: ${socket.id}`);
    socket.emit('room-created', { roomId: cleanRoomId });
  });

  // 2. VIEWER: Join a room
  socket.on('join-room', ({ roomId, passcode }) => {
    const cleanRoomId = roomId.trim().toLowerCase();
    const room = rooms.get(cleanRoomId);

    if (!room) {
      socket.emit('room-error', { message: 'Room not found. Make sure the camera phone has started streaming.' });
      return;
    }

    if (room.passcode !== passcode) {
      socket.emit('room-error', { message: 'Incorrect passcode. Access denied.' });
      return;
    }

    // Add viewer to room list
    room.viewers.set(socket.id, {
      socketId: socket.id,
      joinedAt: Date.now()
    });

    socketRegistry.set(socket.id, { roomId: cleanRoomId, role: 'viewer' });
    socket.join(cleanRoomId);

    console.log(`📱 Viewer "${socket.id}" JOINED room: "${cleanRoomId}"`);
    socket.emit('room-joined', { 
      roomId: cleanRoomId, 
      streamerId: room.streamerSocketId,
      barkStats: {
        isBarking: room.isBarking,
        barkStartTime: room.barkStartTime,
        barkLogs: room.barkLogs,
        totalBarkDuration: room.totalBarkDuration
      }
    });

    // Notify the streamer that a new viewer has joined
    io.to(room.streamerSocketId).emit('viewer-joined', { viewerId: socket.id });
  });

  // BARKING ANALYSIS: Live relay events
  socket.on('bark-start', () => {
    const registration = socketRegistry.get(socket.id);
    if (registration && registration.role === 'streamer') {
      const room = rooms.get(registration.roomId);
      if (room) {
        room.isBarking = true;
        room.barkStartTime = Date.now();
        console.log(`🔊 Barking STARTED in room "${registration.roomId}"`);
        
        // Broadcast barking status to all viewers in this room
        socket.to(registration.roomId).emit('bark-status-update', {
          isBarking: true,
          barkStartTime: room.barkStartTime
        });
      }
    }
  });

  socket.on('bark-stop', () => {
    const registration = socketRegistry.get(socket.id);
    if (registration && registration.role === 'streamer') {
      const room = rooms.get(registration.roomId);
      if (room && room.isBarking) {
        const endTime = Date.now();
        const duration = Math.round((endTime - room.barkStartTime) / 1000);
        
        const logEntry = {
          id: Math.random().toString(36).substring(2, 9),
          startTime: room.barkStartTime,
          endTime: endTime,
          duration: Math.max(1, duration) // ensure at least 1s
        };

        room.barkLogs.push(logEntry);
        room.totalBarkDuration += logEntry.duration;
        room.isBarking = false;
        room.barkStartTime = null;

        console.log(`🔇 Barking STOPPED in room "${registration.roomId}". Duration: ${logEntry.duration}s. Total: ${room.totalBarkDuration}s`);
        
        // Broadcast the stop event and logs to all viewers
        io.to(registration.roomId).emit('bark-status-update', {
          isBarking: false,
          barkStartTime: null,
          barkLogs: room.barkLogs,
          totalBarkDuration: room.totalBarkDuration
        });
      }
    }
  });

  // 3. WebRTC Signaling: Relay offer from Streamer to Viewer
  socket.on('webrtc-offer', ({ viewerId, offer }) => {
    console.log(`Relaying WebRTC offer from Streamer (${socket.id}) to Viewer (${viewerId})`);
    io.to(viewerId).emit('webrtc-offer', {
      streamerId: socket.id,
      offer
    });
  });

  // 4. WebRTC Signaling: Relay answer from Viewer to Streamer
  socket.on('webrtc-answer', ({ streamerId, answer }) => {
    console.log(`Relaying WebRTC answer from Viewer (${socket.id}) to Streamer (${streamerId})`);
    io.to(streamerId).emit('webrtc-answer', {
      viewerId: socket.id,
      answer
    });
  });

  // 5. WebRTC Signaling: Relay ICE candidate between peers
  socket.on('ice-candidate', ({ targetId, candidate }) => {
    // Relay candidate to the other side
    io.to(targetId).emit('ice-candidate', {
      senderId: socket.id,
      candidate
    });
  });

  // 6. Torch control: Viewer requests streamer to toggle device torch
  socket.on('toggle-torch', ({ on }) => {
    const registration = socketRegistry.get(socket.id);
    if (registration && registration.role === 'viewer') {
      const room = rooms.get(registration.roomId);
      if (room && room.streamerSocketId) {
        io.to(room.streamerSocketId).emit('toggle-torch', { viewerId: socket.id, on });
      }
    }
  });

  // Torch status: streamer reports result back to specific viewer
  socket.on('torch-status', ({ viewerId, success, on, message }) => {
    const registration = socketRegistry.get(socket.id);
    if (registration && registration.role === 'streamer') {
      io.to(viewerId).emit('torch-status', { success, on, message });
    }
  });

  // Night-vision control: Viewer requests streamer to enable/disable night vision processing
  socket.on('toggle-night-vision', ({ on }) => {
    const registration = socketRegistry.get(socket.id);
    if (registration && registration.role === 'viewer') {
      const room = rooms.get(registration.roomId);
      if (room && room.streamerSocketId) {
        io.to(room.streamerSocketId).emit('toggle-night-vision', { viewerId: socket.id, on });
      }
    }
  });

  // Night-vision status: streamer reports result back to specific viewer
  socket.on('night-vision-status', ({ viewerId, success, on, message }) => {
    const registration = socketRegistry.get(socket.id);
    if (registration && registration.role === 'streamer') {
      io.to(viewerId).emit('night-vision-status', { success, on, message });
    }
  });

  // Emergency sound control: viewer requests streamer to toggle alert playback
  socket.on('toggle-emergency-sound', ({ on }) => {
    const registration = socketRegistry.get(socket.id);
    if (registration && registration.role === 'viewer') {
      const room = rooms.get(registration.roomId);
      if (room && room.streamerSocketId) {
        io.to(room.streamerSocketId).emit('toggle-emergency-sound', { viewerId: socket.id, on });
      }
    }
  });

  // Emergency status: streamer reports result back to specific viewer
  socket.on('emergency-status', ({ viewerId, success, on, message }) => {
    const registration = socketRegistry.get(socket.id);
    if (registration && registration.role === 'streamer') {
      io.to(viewerId).emit('emergency-status', { success, on, message });
    }
  });

  // 6. Handle Disconnection
  socket.on('disconnect', () => {
    console.log(`🔌 Disconnected: ${socket.id}`);
    const registration = socketRegistry.get(socket.id);

    if (registration) {
      const { roomId, role } = registration;
      const room = rooms.get(roomId);

      if (room) {
        if (role === 'streamer') {
          // If the camera disconnects, notify all viewers and destroy room
          console.log(`🛑 Streamer disconnected from room: "${roomId}". Closing room.`);
          socket.to(roomId).emit('streamer-disconnected');
          
          // Remove viewers from registry
          for (const viewerId of room.viewers.keys()) {
            socketRegistry.delete(viewerId);
          }
          
          rooms.delete(roomId);
        } else if (role === 'viewer') {
          // If a viewer disconnects, notify the streamer
          console.log(`🚪 Viewer "${socket.id}" disconnected from room: "${roomId}"`);
          room.viewers.delete(socket.id);
          io.to(room.streamerSocketId).emit('viewer-left', { viewerId: socket.id });
        }
      }
      
      socketRegistry.delete(socket.id);
    }
  });
});

async function bootstrapAdmin() {
  if (userStore.listUsers().length > 0) return;

  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    console.warn('⚠️  No users exist yet, and ADMIN_EMAIL/ADMIN_PASSWORD are not set.');
    console.warn('⚠️  Nobody will be able to log in until you set them (see docker-compose.yml) and restart.');
    return;
  }

  const passwordHash = await hashPassword(ADMIN_PASSWORD);
  userStore.createUser({ email: ADMIN_EMAIL, passwordHash, isAdmin: true, active: true });
  console.log(`👑 Bootstrapped initial admin account: ${ADMIN_EMAIL.trim().toLowerCase()}`);
}

const PORT = process.env.PORT || 3000;

bootstrapAdmin().finally(() => {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Pet Monitor server listening on http://0.0.0.0:${PORT}`);
  });
});
