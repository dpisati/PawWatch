import pt from './pt.json'

export const portuguese = () => document.documentElement.lang === 'pt-BR'
export function t(text) {
  if (!portuguese() || typeof text !== 'string') return text
  const key = text.trim()
  return Object.hasOwn(pt, key) ? text.replace(key, pt[key]) : text
}
