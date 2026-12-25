// Smooth the exposure estimate across frames. Map luminance, not individual
// channels, so shadow noise isn't amplified as coloured speckles.
export function lowLightCurve() {
  const table = new Uint8ClampedArray(256)
  let gain
  return rgba => {
    let sum = 0, samples = 0, dark = 0
    for (let i = 0; i < rgba.length; i += 4 * 37) {
      // Limit the influence of windows or lamps on shadow exposure.
      const y = (rgba[i] * 3 + rgba[i+1] * 6 + rgba[i+2]) / 10
      sum += Math.min(72, y)
      if (y < 48) dark++
      samples++
    }
    const target = Math.min(7, Math.max(1, (72 + 72 * dark / samples) / Math.max(1, sum / samples)))
    gain = gain == null ? target : gain + (target - gain) * (target < gain ? .35 : .09)
    for (let i = 0; i < 256; i++) {
      // Soft shoulder keeps bright objects visible. No offset at pure black.
      table[i] = i >= 180 ? i : i * gain / (1 + (gain - 1) * i / 180)
    }
    for (let i = 0; i < rgba.length; i += 4) {
      const y = (rgba[i] * 3 + rgba[i+1] * 6 + rgba[i+2]) / 10 | 0
      rgba[i] = rgba[i+1] = rgba[i+2] = table[y]
    }
  }
}

export async function startLowLight(stream) {
  const source = document.createElement('video')
  source.muted = true
  source.playsInline = true
  source.srcObject = new MediaStream(stream.getVideoTracks())
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently:true })
  const enhance = lowLightCurve()
  let output, frame, timeout
  function close() {
    clearTimeout(timeout)
    clearInterval(frame)
    output?.getTracks().forEach(track => track.stop())
    source.pause()
    source.srcObject = null
  }
  function draw() {
    const w = source.videoWidth, h = source.videoHeight
    if (!w || !h || source.readyState < 2) return false
    const scale = Math.min(1, 800 / Math.max(w,h))
    const width = Math.round(w * scale / 2) * 2
    const height = Math.round(h * scale / 2) * 2
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    ctx.drawImage(source,0,0,width,height)
    const pixels = ctx.getImageData(0,0,width,height)
    enhance(pixels.data)
    ctx.putImageData(pixels,0,0)
    return true
  }
  try {
    await Promise.race([source.play(),new Promise((_,reject) => {
      timeout = setTimeout(()=>reject(Error('Camera frame unavailable')),4000)
    })])
    clearTimeout(timeout)
    if (!draw()) throw Error('No camera frame')
    output = canvas.captureStream(15)
    const track = output.getVideoTracks()[0]
    if (!track) throw Error('Canvas capture unavailable')
    frame = setInterval(draw, 1000 / 15)
    return { output, track, close }
  } catch (error) {
    close()
    throw error
  }
}
