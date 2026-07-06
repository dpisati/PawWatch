# 🐶 PawWatch // Homelab Pet Monitor

PawWatch is a premium, real-time, low-latency pet monitoring web application designed specifically for self-hosting in your home lab. It allows you to repurpose any old smartphone or tablet as a secure security/pet camera, streaming video and audio directly to your other devices (clients) via WebRTC.

By operating **purely peer-to-peer**, your audio/video feed never leaves your home network or touches untrusted third-party servers, keeping your privacy completely secure.

---

## ⚡ Key Features

- **Account-Gated Access**: Every screen requires signing in with an email/password account that an admin has created and approved — nobody can use the app otherwise.
- **P2P WebRTC Streaming**: Near-zero latency real-time video/audio feeds.
- **Passcode-Protected Rooms**: Secure authorization ensures only family members with the correct passcode can watch.
- **Sleek Glassmorphic Interface**: High-contrast, premium dark mode optimized for phones, tablets, and desktop browsers.
- **Multi-Client Support**: Stream from a single camera to multiple watcher clients concurrently.
- **Responsive Controls**: Easily switch cameras (front vs rear), mute audio, toggle video, and enter fullscreen.
- **Dockerized Single-Container Deployment**: Fully multi-stage dockerized build combining both the built static React frontend and Node.js Socket.io signaling server into a single lightweight Docker container.

---

## 🏗️ Architecture

```
   ┌──────────────────────────────────────────────────────────┐
   │                     DOCKER CONTAINER                     │
   │                                                          │
   │   ┌─────────────────────┐      ┌──────────────────────┐  │
   │   │  Express Web Server │      │  Socket.io Server    │  │
   │   │  (Serves App UI)    │      │  (Signaling Broker)  │  │
   │   └──────────┬──────────┘      └──────────┬───────────┘  │
   └──────────────┼────────────────────────────┼──────────────┘
                  │                            │
  Loads App HTML  │                            │ Exchanges SDP Offers
  & React Bundles │                            │ & ICE Candidates
                  ▼                            ▼
   ┌───────────────────────────┐        ┌───────────────────────────┐
   │      OLD SMARTPHONE       │        │   CLIENT PHONE/TABLET     │
   │  (Streamer / Pet Camera)  │◄───────┼► (Watcher / Main Screen)  │
   └───────────────────────────┘        └───────────────────────────┘
                                   WebRTC P2P
                                Direct Media Stream
```

---

## 🔐 Accounts & Access

PawWatch requires everyone to log in with an email and password before they can see any screen — there is no public signup. Accounts are created and approved entirely by an admin from the in-app **Manage Users** panel.

**First-time setup:**

1. Copy `.env.example` to `.env` and set `ADMIN_EMAIL` / `ADMIN_PASSWORD` in it. `.env` is gitignored and is loaded automatically by `docker-compose.yml` (`env_file: .env`) — don't put real credentials directly in `docker-compose.yml`. On boot, if no accounts exist yet, PawWatch creates that account as an approved admin.
2. Log in with those credentials, then open **Manage Users** (top-right icon) to create accounts for anyone else who should have access. New accounts are active immediately — disable or delete a user from that same panel to revoke their access at any time.
3. Optionally remove `ADMIN_EMAIL`/`ADMIN_PASSWORD` from `.env` after the first login (they're only read while no accounts exist) and change the admin password from the app instead.

User accounts and the session-signing secret are stored in `backend/data/` — mount this as a volume (already set up in `docker-compose.yml`) so accounts survive container rebuilds.

---

## 🚀 How to Run in your Homelab

### Method 1: Using Docker Compose (Recommended)

1. Build and run the single container:
   ```bash
   docker compose up --build -d
   ```
2. The application will be serving at `http://<your-server-ip>:3000`.

### Method 2: Manual Local Development

If you want to run the code locally for testing or modifying files:

1. **Install backend dependencies and start signaling server:**
   ```bash
   cd backend
   npm install
   npm run start
   ```
   *The backend will run on port `3000`.*

2. **Install frontend dependencies and start Vite dev server:**
   ```bash
   cd ../frontend
   npm install
   npm run dev
   ```
   *The frontend will run on `http://localhost:5173`. Any socket communication is automatically proxied to the backend port 3000.*

---

## 🔒 Crucial Security Notice: Secure Context (HTTPS)

Modern browsers (iOS Safari, Android Chrome, Google Chrome) strictly restrict device camera and microphone access (`getUserMedia`) to **Secure Contexts**. 
This means you **cannot** access the camera on your old phone if you access the site over plain `http://` (unless you are using `http://localhost` or `http://127.0.0.1` directly on the device).

To connect your old phone as a camera in your home lab, you must access the app using **HTTPS**.

### Easy Solutions to Setup HTTPS in Home Labs:

#### Option A: Tailscale (Easiest)
If you use Tailscale in your home lab, you can enable HTTPS certificates for your devices with a single click. Accessing `https://<tailscale-machine-name>:<port>` will provide full camera access seamlessly.

#### Option B: Reverse Proxy (Caddy, Nginx Proxy Manager, Traefik)
If you already run a reverse proxy in your home lab, point your domain or local domain (e.g. `pawsync.local`) to the Docker container port `3000` and let Let's Encrypt handle your SSL certificate.

#### Option C: Native Node.js SSL Certificate
You can feed SSL certificates directly into the Node.js server within the container by configuring environment variables in `docker-compose.yml`:
1. Mount your local certificate files into the container.
2. Add the environment variables:
   - `SSL_KEY_PATH=/app/backend/ssl/privkey.pem`
   - `SSL_CERT_PATH=/app/backend/ssl/fullchain.pem`
3. Launch the container. The server will launch natively in secure HTTPS mode.

---

## 📖 Step-by-Step Usage Guide

### Step 1: Set up the Pet Camera (Old Phone)
1. Mount your old phone securely with a view of your pet. Ensure it is connected to power.
2. Open a mobile browser on the old phone and navigate to your secure PawWatch URL.
3. Tap **Camera Setup** on the lobby card.
4. Customize the **Room Identifier** (e.g., `living-room`) or keep the auto-generated slug. Note down the **Access Passcode** (e.g., `4839`).
5. Tap **Launch Camera Streamer**.
6. Accept browser prompts to allow **Camera and Microphone permissions**.
7. Keep the screen active and do not lock the phone (locking the device turns off the camera hardware).

### Step 2: Set up the Watcher Screen (Your Phone/Tablet)
1. Open the browser on your phone/tablet and navigate to the same PawWatch URL.
2. Select the **Watch Client** tab (default) on the lobby card.
3. Input the exact **Room Identifier** (e.g., `living-room`) and the **Access Passcode** (e.g., `4839`).
4. Tap **Connect Watcher Screen**.
5. The system will securely authenticate the passcode with the server and establish a real-time WebRTC link directly to your old phone.
6. **Autoplay note**: Modern browsers block automatic video sound play. When the feed connects, tap the **"Tap to Unmute"** overlay to hear your pets!

---

## 🛠️ WebRTC Configuration & Troubleshooting

- **No STUN Server required for local LAN**: By default, we bundle Google's public STUN servers in our WebRTC configuration. When devices are on the same local home WiFi network, local ICE Candidates are used, resulting in immediate connection and absolute minimum server bandwidth.
- **Accessing from Outside the Home**: If you are away from home, as long as you access the app over a VPN (e.g. Tailscale or Wireguard) or standard public HTTPS port forwarding, the included STUN servers will negotiate WAN NAT bypass so you can check on your dogs from cellular networks or work.
- **Camera Blackscreen**: If the video displays black, verify that the old phone is not locked, or that you aren't running another camera application in the background that is locking the device camera hardware.
