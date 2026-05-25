const express = require('express');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const { Server } = require('socket.io');
require('dotenv').config();

const app = express();
app.use(cors());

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
    origin: '*', // Allow all origins for homelab flexibility
    methods: ['GET', 'POST']
  }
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

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Pet Monitor server listening on http://0.0.0.0:${PORT}`);
});
