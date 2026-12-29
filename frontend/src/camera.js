// Show only controls that expose both a usable range and a current value.
export const labels = {
  zoom:'Zoom', torch:'Flashlight', focusMode:'Focus', focusDistance:'Focus distance',
  exposureMode:'Exposure', exposureCompensation:'Exposure compensation', exposureTime:'Exposure time',
  iso:'ISO', whiteBalanceMode:'White balance', colorTemperature:'Color temperature',
  brightness:'Brightness', contrast:'Contrast', saturation:'Saturation', sharpness:'Sharpness',
  pan:'Pan', tilt:'Tilt', frameRate:'Frames per second', backgroundBlur:'Background blur'
}
const modes = { focusDistance:'focusMode', exposureTime:'exposureMode', iso:'exposureMode', colorTemperature:'whiteBalanceMode' }
export function cameraOptions(track) {
  if (!track?.getCapabilities || !track.applyConstraints || track.readyState === 'ended') return {}
  const caps = track.getCapabilities(), settings = track.getSettings()
  const options = {}
  for (const key of Object.keys(labels)) {
    const cap = caps[key], value = settings[key]
    const mode = modes[key]
    if (mode && settings[mode] && settings[mode] !== 'manual') continue
    if (key === 'exposureCompensation' && settings.exposureMode === 'manual') continue
    if (key === 'torch' && cap === true) options[key] = {value:!!value, choices:[false,true]}
    else if (Array.isArray(cap) && cap.length > 1 && cap.includes(value)) options[key] = {value,choices:cap}
    else if (Number.isFinite(value) && Number.isFinite(cap?.min) && Number.isFinite(cap.max) && cap.max > cap.min) {
      const min = key === 'frameRate' ? Math.max(1,cap.min) : cap.min
      const max = cap.max
      if (min < max) options[key] = {value,min,max,step:cap.step > 0 ? cap.step : key === 'frameRate' ? 1 : (max-min)/200}
    }
  }
  return options
}

export function presets({min,max,step}) {
  return [.5,1,2,3,5,10].filter(n=>n>=min && n<=max && Math.abs((n-min)/step-Math.round((n-min)/step)) < 1e-6)
}

const queues = new WeakMap()
export function adjust(track,key,value) {
  if (!track) return Promise.resolve(false)
  const result = (queues.get(track) || Promise.resolve()).then(async () => {
    const option = cameraOptions(track)[key]
    if (!option || !track.enabled) return false
    if (option.choices ? !option.choices.includes(value) :
        !Number.isFinite(value) || value < option.min || value > option.max) return false
    const constraints = track.getConstraints()
    // Reapply previously selected controls without retaining stale manual settings.
    const advanced = Object.assign({}, ...(constraints.advanced || []))
    for (const [field,mode] of Object.entries(modes)) {
      if (mode === key && value !== 'manual') delete advanced[field]
    }
    if (key === 'exposureMode' && value === 'manual') delete advanced.exposureCompensation
    if (key === 'frameRate') {
      await track.applyConstraints({frameRate:{ideal:value,max:value}})
    } else {
      advanced[key] = value
      await track.applyConstraints({advanced:[advanced]})
    }
    const actual = track.getSettings()[key]
    return actual === value || (typeof value === 'number' && Math.abs(actual-value) <= Math.max(1e-5,option.step/2))
  }).catch(()=>false)
  queues.set(track,result)
  return result
}

export function videoProfile(power) {
  const [width,height,fps] = power === 'minimum' ? [480,270,8] : power === 'economy' ? [640,360,15] : [1280,720,30]
  return {width:{ideal:width},height:{ideal:height},frameRate:{ideal:fps,max:fps}}
}

// Some browsers ignore video size changes when mixed with image-capture controls.
export async function limitEncoder(sender,mode) {
  if (!sender?.track || !sender.getParameters) return
  const params = sender.getParameters()
  if (!params.encodings?.length) return
  const profile = videoProfile(mode)
  const {width,height} = sender.track.getSettings()
  for (const encoding of params.encodings) {
    encoding.maxFramerate = profile.frameRate.max
    encoding.scaleResolutionDownBy = Math.max(1,Math.max(width || 0,height || 0)/profile.width.ideal)
    if (mode === 'standard') delete encoding.maxBitrate
    else encoding.maxBitrate = mode === 'minimum' ? 300000 : 650000
  }
  await sender.setParameters(params)
}
