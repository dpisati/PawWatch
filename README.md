# PawWatch

Use a spare phone as a pet camera. The host runs local audio classification and sends live video and audio over WebRTC. The Node server coordinates rooms and keeps event metadata. It does not record audio or video. The default configuration uses Google STUN servers for network discovery.

## Quick guide

1. Sign in, choose **Set up camera**, give the room a name and start the camera. Allow camera and microphone access. Tap the key to view the room code.
2. Keep the host plugged in and PawWatch visible. The app requests screen wake lock and retries temporary connection failures. A mobile OS may suspend a background page, camera or microphone.
3. Tap **Camera activity → I’m heading out** to mark the start of an away period. Starting a new period keeps earlier events under **All**.
4. On a second device, sign in and choose **Watch**. Enter the same room and code. The history button shows local dates, episodes, approximate durations and relative peaks. Gaps in capture cannot be recovered.
5. Use the floating buttons for background listening, picture in picture where supported, music and the brief alert. Open **Detection settings** to adjust detection. Background sound is off by default. Audio mixing depends on the device. Install through **Install PawWatch**, the browser menu or Safari’s **Add to Home Screen**. Live monitoring still requires connectivity.

### Motion and viewer alerts

- Open **Detection settings** on the host or an authorized viewer. Motion starts **Off** for each new camera session. Choose **Medium** to start, **High** for smaller movements or **Low** for larger ones. The choice applies to the room.
- Keep the camera steady. The host compares 64 × 36 samples four times a second and looks for consecutive changes. Movement by people, shadows or a moving camera can trigger events. This does not identify dogs. Pausing video pauses motion detection. Frames used for detection stay on the camera.
- Open **Camera activity** and select **Both**, **Barks** or **Motion**. Motion peaks estimate how much of the frame changed. Episode durations can overlap. History access covers both types and detection access covers both settings.
- On a viewer, expand **Camera activity → Viewer alerts** and opt into bark or motion notifications for this session. Allow browser notifications when prompted. Each type has its own one-minute cooldown. Alerts require an active connection and browser support. Closing or suspending the page can stop alerts. No push service is used.

### Detection and stored data

The AudioWorklet sends overlapping 975 ms audio windows to a local MediaPipe worker. YAMNet checks for Bark and Yip. Defaults are 15% minimum relative input level and a 30% model score. These are neither calibrated decibels nor a probability. Nearby matches are grouped into episodes, splitting longer activity about every 30 seconds. Other sounds may be misidentified. Muting the host microphone pauses bark detection.

With the relevant permissions, a viewer can change thresholds and mark an away period. Only share access with people you trust. Saved access is an encrypted ticket tied to the account, role and room for up to 30 days. Select **Forget** on shared devices. Use **Change** if a code has changed. Keep the same camera account, room, passcode, session secret and data volume to reopen history. Event files under `backend/data/barks/` persist until removed by the operator. Protect this directory and its backups. Use one server instance.

The [YAMNet model](https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite) is served from the app. See [TensorFlow YAMNet](https://github.com/tensorflow/models/tree/master/research/audioset/yamnet) and [license](LICENSE-yamnet). The frontend copies the matching runtime from the installed MediaPipe package before development and build.

Run `node --test test.mjs` from the repository root to check event grouping and storage.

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

Camera and viewer accounts use email and password. There is no public signup. Accounts are created and approved entirely by an admin from the in-app **Admin panel → People & access** panel.

**First-time setup:**

1. Copy `.env.example` to `.env` and set `ADMIN_EMAIL` / `ADMIN_PASSWORD` in it. `.env` is gitignored and is loaded automatically by `docker-compose.yml` (`env_file: .env`) — don't put real credentials directly in `docker-compose.yml`. On boot, if no accounts exist yet, PawWatch creates that account as an approved admin.
2. Log in with those credentials, then open **Admin panel → People & access** (top-right icon) to create accounts for anyone else who should have access. New accounts are active immediately — disable or delete a user from that same panel to revoke their access at any time.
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

## Deployment

Serve the app and Socket.IO through the same origin. For a reverse proxy, set `PUBLIC_ORIGIN` to the exact external origin including scheme and non-default port, without a trailing slash. Set `TRUST_PROXY` to the trusted proxy address or subnet and have that proxy replace forwarded headers. Terminate TLS before exposing this service. Use a private network or VPN where possible. Direct WebRTC connectivity may be blocked on restrictive networks. The default setup has no TURN relay.


### Master room panel

Use **Master admin** on the sign-in page or open `/master` directly. This is a separate room management login. It cannot join a camera, access audio, read activity logs, retrieve codes or manage user accounts. Existing account administrators retain their separate supervised access described below.

1. Set `PAWWATCH_MASTER_USERNAME` and `PAWWATCH_MASTER_PASSWORD` in the server environment. Use a unique password with at least 12 characters. Never put these values in the frontend or a `VITE_` variable. If either setting is missing or the password is too short, the master API is disabled. Master access does not bootstrap camera accounts.
2. For Compose, put both entries in the project’s ignored `.env` and recreate the service with `docker compose up -d --build`. For manual startup, export both variables before starting Node or use an ignored `backend/.env` when starting from `backend/`. Restart after credential changes. Sessions end on restart.
3. Use HTTPS or direct localhost for development. Behind a reverse proxy, preserve the external Host header, set the forwarded protocol correctly, overwrite incoming forwarded headers and configure `TRUST_PROXY` for only the trusted proxy addresses. If set, `PUBLIC_ORIGIN` must match the site origin exactly, with no trailing slash.
4. Sign in to see room names, camera connection status, participant emails, join times and viewer counts. The list refreshes every five seconds. Sign out on shared devices. Master sessions expire after 30 minutes. Five failed logins from one IP within 15 minutes trigger a temporary rate limit.

**Lock room** blocks new viewers and viewer reconnects while keeping current connections. **Disconnect** removes one viewer. Lock first if you want to prevent rejoining. Unlock to accept viewers again. A lock lasts for the lifetime of the room, including the camera’s 90-second reconnect window.

**Close room** asks for confirmation, retires the room name and passcode combination, removes the room and disconnects all connected participants. An offline device may not receive the notice. The server refuses the retired code and saved tickets on reconnect. Choose **Change** or **Forget** and start with a new code to reuse the name. This creates a separate history. Historical metadata stays on disk. Keep the same signing secret and persist `backend/data/`, including the keyed markers under `retired/`, to preserve revocations. Run a single server instance. The existing account-admin **Stop session** is temporary and does not retire codes.

With backend and frontend dependencies installed, run `node --test test.mjs master.test.mjs` from the root. The integration test uses disposable server data and loopback ports.

### Dedicated administrator

Set `PAWWATCH_ADMIN_EMAIL` in the server environment to restrict administration to one account. For a new address, also provide a unique `PAWWATCH_ADMIN_PASSWORD` (at least 12 characters) on first boot. Keep the email configured. Remove the bootstrap password after creation. It never resets an existing password. Restart the server after environment changes. An existing active admin can be selected, but an ordinary account cannot be promoted by setting this variable. Removing the email restores legacy administrator roles.

Inform everyone using the camera that the administrator can join live rooms. The host sees an admin badge. The server logs supervised joins and stops. **Live sessions** shows active rooms, reconnecting hosts and viewers. Stop a room or disconnect one viewer. Disconnecting is temporary. Disable access to block future joins. A device without a network connection cannot receive a stop command until it reconnects.

**People & access** controls tools per account. Saving changes disconnects active viewers so they can rejoin with updated permissions. Camera audio is omitted from the connection when listening is disabled. Voice transmission requires permission, a tap and microphone access. It ends after 30 seconds or when focus is lost. Presentation preferences like full screen and picture in picture only govern the app controls.

**Camera activity** groups possible barks and motion by day. **Detection settings** adjusts the shared camera thresholds. A camera can play a quiet instrumental loop or a two-second siren with a cooldown. Test at low device volume first. Playback may require interaction on the camera device. The loop stops on signaling loss or camera exit.
