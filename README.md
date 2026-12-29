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

## Camera controls and battery

Open **Camera controls** on the transmitting phone to select a camera or change supported settings. Only lenses exposed by the browser appear. Zoom buttons depend on the reported range and step. A zoom factor does not guarantee optical magnification. A permission prompt may appear for movement or zoom. Changing lenses briefly restarts capture.

**Manage access → People & access → Camera controls** lets an administrator allow remote zoom for a viewer. This is off by default for regular accounts. Rejoin the room after a permission change. Authorized viewers can open **More controls** to adjust the shared zoom. Lens selection, focus, exposure, color and movement stay on the transmitting phone.

Tap the **battery** on the camera phone to request 480 × 270 at 8 fps, cap the outgoing video bitrate and show a black screen. Tap anywhere to recover the controls. **Room and power** can restore standard video. Actual capture quality depends on the device. Lower screen brightness manually, especially on LCDs. Keep the phone unlocked and PawWatch in front. A browser cannot reliably turn off the display and keep capturing. The black screen clears if the connection drops or supervised viewing begins.

## 🔐 Accounts & Access

### First installation with Docker Compose

For a new installation with an empty data folder, the normal sign-in page needs just two initial values. In the folder containing `docker-compose.yml`, copy `.env.example` to `.env` **only if you do not already have one**. Edit the file locally. Replace both examples before starting.

```dotenv
ADMIN_EMAIL=you@example.org
ADMIN_PASSWORD='replace-with-a-unique-long-password'
```

Single quotes in the Compose environment file keep special characters such as `$` literal. Do not type the surrounding quotes on the sign-in page. Never share your environment file or commit it to Git.

**Already have a data folder?** The normal login checks the saved account. Changing these two variables, pulling a new image or restarting does **not** reset the email or password. Once signed in, use **Settings → Change password**. Admins can create or enable other accounts under **Manage access → People & access**. There is no public sign-up.

### Which settings do I need?

| Variables | When to set them |
| --- | --- |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Create the first administrator only when no users exist. You can remove these values after setup. Keep the Compose `.env` file in place. |
| `PAWWATCH_ADMIN_EMAIL`, `PAWWATCH_ADMIN_PASSWORD` | Optional dedicated administrator for the normal login. The dedicated email takes precedence over the first pair and restricts administration to that account. Keep the email configured. A new address requires a password of at least 12 characters on creation. An existing address must already be an active administrator and retains its password. |
| `PAWWATCH_MASTER_EMAIL`, `PAWWATCH_MASTER_PASSWORD` | Optional, only for the separate `/master` room panel. Keep both set on every start if enabled. Use a unique password of at least 12 characters. These credentials do not sign you into the normal app. |
| `PUBLIC_ORIGIN`, `TRUST_PROXY` | Behind a reverse proxy, set the exact browser origin, e.g. `https://pets.example.org` without a trailing slash. Include a non-default port. Restrict proxy trust to your actual proxy. See Deployment below. |
| `JWT_SECRET` | Optional. A secret is generated and persisted when omitted. Changing the signing secret invalidates sessions. |
| `SSL_KEY_PATH`, `SSL_CERT_PATH` | Only for HTTPS served directly by Node. Set both to mounted paths inside the container. |
| `HOST`, `PORT` | Defaults are `0.0.0.0` and `3000`. Compose explicitly sets the container port to `3000`. To change the external port, edit the left side of the port mapping. |

### Login troubleshooting

Use **email and password** on both screens. The regular app at `/` uses saved accounts and a 30-day session. Signing out ends that browser session, including other tabs. Changing a password ends the other sessions for that account. The optional `/master` room panel has separate credentials and sessions lasting up to 30 minutes or until the server restarts. Sign out of each screen separately on shared devices.

When upgrading, rename `PAWWATCH_MASTER_USERNAME` to `PAWWATCH_MASTER_EMAIL` and enter an email address. An existing email in the old key is accepted for migration only. A plain name will not enable the panel. Recreate the service after editing the file.


- **Invalid email or password** — use the last password saved in the app. Confirm you opened the correct server and sign-in page. A room code is separate from the account password.
- **Account not approved** — ask an active administrator to enable the account.
- **Too many attempts** — wait one minute before retrying.
- **Forbidden behind a proxy** — compare `PUBLIC_ORIGIN` to the address in the browser. An origin mismatch can reject requests before password verification.
- **Session not saved** — allow cookies for this site and confirm the browser and API use the same origin.

To check which account configuration the running container sees without displaying emails or secrets, run this from the Compose folder.

```bash
docker compose exec -T pet-monitor node <<'JS'
const store = require('./lib/userStore')
const dedicated = process.env.PAWWATCH_ADMIN_EMAIL?.trim()
const email = dedicated || process.env.ADMIN_EMAIL?.trim()
const account = email && store.findByEmail(email)
console.log('Saved users:', store.listUsers().length)
console.log('Mode:', dedicated ? 'dedicated' : 'initial')
console.log('Configured email:', !email ? 'not set' :
  !account ? 'no matching account' : account.active ? 'active account' : 'inactive account')
JS
```

If your admin values are still configured, check them against the active administrator without printing any credentials. This uses the running container’s environment. Recreate the service first if you edited the file.

```bash
docker compose exec -T pet-monitor node admin-account.js check
```

#### Recover a saved administrator password

Only use this if you administer the host and intend to replace a forgotten password. Back up the data folder. Set a new, unique password (12 or more characters, at most 72 bytes) and the **existing** administrator email in the appropriate pair above. The dedicated administrator pair takes precedence. Stop the service to avoid concurrent writes. This interrupts active rooms. Run the last command even if recovery fails.

```bash
docker compose stop pet-monitor
docker compose run --rm --no-deps pet-monitor node admin-account.js reset
docker compose up -d --force-recreate pet-monitor
```

This command only updates an existing active administrator. It cannot create or promote accounts. A change invalidates the account’s sessions and room tickets. Remove the bootstrap password from the environment after recovery and recreate the service. Keep the dedicated email if configured. The separate room panel is unaffected.

A missing initial email is normal if you removed the bootstrap values. If the user count is unexpectedly zero, check the volume mount before proceeding. Compose maps `./data` to `/app/backend/data`. Back it up before moving the installation. **Do not delete it to troubleshoot login.**

---

## 🚀 How to Run in your Homelab

### Method 1: Using Docker Compose (Recommended)

After configuring the environment above, start the service. Run the same commands after editing the environment or updating the source. Recreating the service picks up configuration changes and briefly interrupts live rooms.

```bash
docker compose up -d --build --force-recreate pet-monitor
docker compose ps
```

Open `http://localhost:3000` on the server for a local check. For a phone on the network, use HTTPS as explained below.

### Method 2: Manual Local Development

For local Node development, export the variables above or use a private `backend/.env` when starting from the backend directory. Compose reads the project root `.env` instead.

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

1. Set `PAWWATCH_MASTER_EMAIL` and `PAWWATCH_MASTER_PASSWORD` in the server environment. Use an email address and a unique password with at least 12 characters. Never put these values in the frontend or a `VITE_` variable. If either setting is missing or the password is too short, the master API is disabled. Master access does not bootstrap camera accounts.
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
