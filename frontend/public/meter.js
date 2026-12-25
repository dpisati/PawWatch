class Meter extends AudioWorkletProcessor {
  constructor() {
    super()
    this.samples = new Float32Array(15600)
    this.offset = this.advance = this.energy = this.count = 0
  }
  process(inputs) {
    const input = inputs[0]?.[0]
    if (!input) return true
    for (const x of input) {
      this.energy += x*x
      this.samples[this.offset++] = x
      if (this.offset === this.samples.length) this.offset = 0
    }
    this.advance += input.length
    this.count += input.length
    if (this.count >= 1600) {
      const level = Math.max(0, Math.min(100, 100 + 16 * Math.log10(this.energy / this.count || 1e-12)))
      this.port.postMessage({ level: Math.round(level) })
      this.energy = this.count = 0
    }
    if (this.advance >= 8000) {
      const samples = new Float32Array(this.samples.length)
      samples.set(this.samples.subarray(this.offset))
      samples.set(this.samples.subarray(0, this.offset), this.samples.length - this.offset)
      this.port.postMessage({ samples, time: currentTime }, [samples.buffer])
      this.advance -= 8000
    }
    return true
  }
}
registerProcessor('paw-meter', Meter)
