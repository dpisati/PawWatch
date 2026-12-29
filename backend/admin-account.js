// Local maintenance only. Run against the mounted data folder with the service stopped.
const store = require('./lib/userStore')
const { normalizeEmail, isEmail } = require('./lib/email')
const { hashPassword, verifyPassword } = require('./lib/auth')

async function main() {
  const mode = process.argv[2]
  if (!['check', 'reset'].includes(mode)) throw Error('Choose check or reset.')
  const prefix = normalizeEmail(process.env.PAWWATCH_ADMIN_EMAIL) ? 'PAWWATCH_ADMIN' : 'ADMIN'
  const email = normalizeEmail(process.env[prefix + '_EMAIL'])
  const password = process.env[prefix + '_PASSWORD']
  if (!isEmail(email) || !password) throw Error('Set ' + prefix + '_EMAIL and ' + prefix + '_PASSWORD.')
  const account = store.findByEmail(email)
  if (!account?.isAdmin || !account.active) throw Error('No matching active administrator. Verify the email and data mount.')
  if (await verifyPassword(password, account.passwordHash)) return console.log('Configured password matches the saved administrator.')
  if (mode === 'check') throw Error('Configured password differs from the saved administrator password.')
  if (password.trim().length < 12 || Buffer.byteLength(password) > 72) throw Error('Use at least 12 characters and at most 72 bytes.')
  const passwordHash = await hashPassword(password)
  store.updateUser(account.id, { passwordHash, version:(account.version || 0) + 1, signedOut:{} })
  console.log('Administrator password updated. Sign in again on your devices.')
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
