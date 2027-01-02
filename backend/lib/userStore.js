const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readUsers() {
  ensureDataDir();
  if (!fs.existsSync(USERS_FILE)) {
    return [];
  }
  const raw = fs.readFileSync(USERS_FILE, 'utf-8');
  if (!raw.trim()) return [];
  return JSON.parse(raw);
}

function writeUsers(users) {
  ensureDataDir();
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), { mode: 0o600 });
  // The mode above only applies to new files.
  try { fs.chmodSync(USERS_FILE, 0o600) } catch {}
}

function listUsers() {
  return readUsers();
}

function findByEmail(email) {
  const normalized = email.trim().toLowerCase();
  return readUsers().find((u) => u.email === normalized) || null;
}

function findById(id) {
  return readUsers().find((u) => u.id === id) || null;
}

function createUser({ email, passwordHash, isAdmin = false, active = true }) {
  const users = readUsers();
  const normalized = email.trim().toLowerCase();
  if (users.some((u) => u.email === normalized)) {
    throw new Error('A user with this email already exists.');
  }
  const user = {
    id: crypto.randomUUID(),
    email: normalized,
    passwordHash,
    isAdmin,
    active,
    createdAt: new Date().toISOString(),
  };
  users.push(user);
  writeUsers(users);
  return user;
}

function updateUser(id, patch) {
  const users = readUsers();
  const idx = users.findIndex((u) => u.id === id);
  if (idx === -1) return null;
  users[idx] = { ...users[idx], ...patch };
  writeUsers(users);
  return users[idx];
}

function deleteUser(id) {
  const users = readUsers();
  const next = users.filter((u) => u.id !== id);
  if (next.length === users.length) return false;
  writeUsers(next);
  return true;
}

module.exports = { listUsers, findByEmail, findById, createUser, updateUser, deleteUser };
