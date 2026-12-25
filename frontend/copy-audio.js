import { cpSync } from 'node:fs'
cpSync('node_modules/@mediapipe/tasks-audio/wasm', 'public/audio-wasm', {recursive:true})
