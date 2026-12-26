const features = {
  host: 'Host a camera',
  watch: 'Watch live video',
  listen: 'Hear camera audio',
  talk: 'Send voice to camera',
  background: 'Background listening',
  history: 'Read bark and motion history',
  away: 'Mark away periods',
  detection: 'Adjust bark and motion detection',
  torch: 'Flashlight',
  'night-vision': 'Night vision',
  music: 'Play calm music',
  'emergency-sound': 'Play a siren',
  fullscreen: 'Full screen',
  fit: 'Fit or fill video',
  pip: 'Picture in picture',
  reconnect: 'Manual reconnect'
}

function permissions(user) {
  return Object.fromEntries(Object.keys(features).map(key => [
    key, user.isAdmin || (user.permissions?.[key] ?? key !== 'talk')
  ]))
}

function validPatch(values) {
  return values && typeof values === 'object' && !Array.isArray(values) &&
    Object.entries(values).every(([key, v]) => Object.hasOwn(features, key) && typeof v === 'boolean')
}

module.exports = { features, permissions, validPatch }
