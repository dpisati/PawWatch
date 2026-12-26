// Fraction of the frame changing between samples. Ignore uniform exposure shifts.
export function changedArea(previous, pixels) {
  // Median change avoids treating the entire background as moving when
  // a bright object crosses a dark room.
  const histogram = new Uint32Array(511)
  for (let i = 0; i < pixels.length; i++) histogram[pixels[i] - previous[i] + 255]++
  let middle = pixels.length / 2
  let shift = -255
  while ((middle -= histogram[shift + 255]) > 0) shift++
  let changed = 0
  for (let i = 0; i < pixels.length; i++) {
    if (Math.abs(pixels[i] - previous[i] - shift) >= 24) changed++
  }
  return Math.round(100 * changed / pixels.length)
}

export function motionDetector(start, stop) {
  let previous, time, candidate, episode
  function reset() {
    if (episode) stop(episode)
    episode = candidate = previous = null
  }
  return {
    reset,
    sample(now, pixels, sensitivity) {
      if (now - time > 1500) reset()
      const area = previous ? changedArea(previous, pixels) : 0
      if (episode && (now - episode.endTime >= 2000 || now - episode.startTime >= 30000)) reset()
      previous = pixels
      time = now
      if (area < ({ Low:10, Medium:5, High:2 }[sensitivity] ?? Infinity)) {
        candidate = null
        return
      }
      // Require two consecutive changes to reject a single scene cut.
      if (!episode && !candidate) {
        candidate = { startTime:now, peak:area }
        return
      }
      if (!episode) {
        episode = candidate
        candidate = null
        start()
      }
      episode.endTime = now
      episode.peak = Math.max(episode.peak, area)
    }
  }
}

export function monitorMotion(video, track, sensitivity, start, stop, unavailable) {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 36
  const detector = motionDetector(start, stop)
  let context
  const timer = setInterval(() => {
    const level = sensitivity()
    if (level === 'Off' || !track.enabled || track.muted || track.readyState !== 'live' ||
        video.paused || video.readyState < 2) return detector.reset()
    try {
      context ||= canvas.getContext('2d', { willReadFrequently:true })
      context.drawImage(video, 0, 0, 64, 36)
      const { data } = context.getImageData(0, 0, 64, 36)
      const pixels = new Uint8Array(64 * 36)
      for (let i = 0; i < pixels.length; i++) {
        const offset = i * 4
        pixels[i] = (data[offset] + 2 * data[offset + 1] + data[offset + 2]) / 4
      }
      detector.sample(Date.now(), pixels, level)
    } catch {
      detector.reset()
      unavailable()
    }
  }, 250)
  return () => {
    clearInterval(timer)
    detector.reset()
  }
}
