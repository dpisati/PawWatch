const fs = require('node:fs')
const path = require('node:path')
const { createHmac } = require('node:crypto')

// Names can be reused with a new code. Mark the old pair across all owners,
// since viewer tickets issued before this feature contain only name and code.
function retiredCodes(secret, directory = path.join(__dirname, '../data/retired')) {
  const marker = (name, code) => path.join(directory,
    createHmac('sha256', secret).update(JSON.stringify(['retired', name, code])).digest('hex'))
  return {
    has(name, code) {
      try {
        fs.statSync(marker(name, code))
        return true
      } catch (error) {
        if (error.code === 'ENOENT') return false
        throw error
      }
    },
    add(name, code) {
      fs.mkdirSync(directory, { recursive:true, mode:0o700 })
      fs.writeFileSync(marker(name, code), '', { mode:0o600 })
    }
  }
}
module.exports = { retiredCodes }
