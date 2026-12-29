(() => {
  const media = matchMedia('(prefers-color-scheme: dark)')
  const root = document.documentElement
  function read(key, values, fallback) {
    try {
      const value = localStorage.getItem('pawwatch.' + key)
      if (values.includes(value)) return value
    } catch {}
    return fallback
  }
  function apply() {
    const theme = root.dataset.appearance === 'system'
      ? media.matches ? 'dark' : 'light'
      : root.dataset.appearance
    root.dataset.theme = theme
    root.style.colorScheme = theme
    document.querySelectorAll('meta[name="theme-color"]').forEach(meta => {
      meta.media = meta.dataset.mode === theme ? 'all' : 'not all'
    })
    window.dispatchEvent(new Event('paw-preferences'))
  }
  function load() {
    root.dataset.appearance = read('appearance', ['light','dark'], 'system')
    root.lang = read('language', ['en','pt-BR'], navigator.language.startsWith('pt') ? 'pt-BR' : 'en')
    apply()
  }
  window.setPawPreference = (key, value) => {
    if (key === 'language') root.lang = value
    else root.dataset.appearance = value
    try { localStorage.setItem('pawwatch.' + key, value) } catch {}
    apply()
  }
  media.addEventListener('change', apply)
  window.addEventListener('storage', e => {
    if (!e.key || ['pawwatch.language','pawwatch.appearance'].includes(e.key)) load()
  })
  load()
})()
