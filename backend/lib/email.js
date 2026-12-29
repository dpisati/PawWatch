function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+$/.test(normalizeEmail(value))
}

module.exports = { normalizeEmail, isEmail }
