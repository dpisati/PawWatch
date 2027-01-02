const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const COOKIE_NAME = 'pawwatch_token';
const TOKEN_TTL = '30d';
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const SECRET_FILE = path.join(__dirname, '..', 'data', 'jwt-secret.txt');

function getJwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;

  const dataDir = path.dirname(SECRET_FILE);
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  if (fs.existsSync(SECRET_FILE)) {
    // Files from earlier versions were readable by every user on the host.
    try { fs.chmodSync(SECRET_FILE, 0o600) } catch {}
    return fs.readFileSync(SECRET_FILE, 'utf-8').trim();
  }

  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  return secret;
}

const JWT_SECRET = getJwtSecret();

function hashPassword(password) {
  return bcrypt.hash(password, 12);
}

function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

function signToken(user) {
  return jwt.sign({ sub: user.id, version: user.version || 0 }, JWT_SECRET, { jwtid: crypto.randomUUID(), expiresIn: TOKEN_TTL });
}

function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
}

function parseCookieHeader(header) {
  const out = {};
  if (!header) return out;
  header.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx === -1) return;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (!key) return;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  });
  return out;
}

module.exports = {
  ticketSecret: crypto.createHmac('sha256', JWT_SECRET).update('room-ticket').digest('hex'),
  historySecret: crypto.createHmac('sha256', JWT_SECRET).update('pawwatch-history').digest(),
  COOKIE_NAME,
  TOKEN_TTL_MS,
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  parseCookieHeader,
};
