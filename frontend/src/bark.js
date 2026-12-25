// Group detections across overlapping 975 ms windows. Durations include
// short gaps between barks, not the quiet period after the last match.
export function detector(start, stop) {
  let first = null, last, peak
  return (time, positive, level) => {
    if (first !== null && (time - last > 1500 || time - first >= 30000)) {
      stop(first, last, peak)
      first = null
    }
    if (!positive) return
    if (first === null) {
      first = time - 975
      peak = level
      start()
    }
    last = time
    peak = Math.max(peak, level)
  }
}
