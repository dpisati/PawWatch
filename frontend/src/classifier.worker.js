import { AudioClassifier, FilesetResolver } from '@mediapipe/tasks-audio'

let classifier
self.onmessage = async ({ data }) => {
  try {
    if (!classifier) {
      const files = await FilesetResolver.forAudioTasks('/audio-wasm')
      classifier = await AudioClassifier.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/yamnet.tflite' },
        runningMode: 'AUDIO_CLIPS',
        categoryAllowlist: ['Bark', 'Yip', 'Dog']
      })
      self.postMessage({ ready: true })
      return
    }
    const [result] = classifier.classify(data.samples, 16000)
    const scores = Object.fromEntries(result.classifications[0].categories.map(c => [c.categoryName, c.score]))
    self.postMessage({ time: data.time, peak: data.peak, score: Math.round(100 * Math.max(scores.Bark || 0, scores.Yip || 0)) })
  } catch (err) {
    self.postMessage({ error: err.message })
  }
}
