import React, { createContext, useContext, useEffect, useState, useCallback } from 'react'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  const [unavailable, setUnavailable] = useState(false)
  const generation = React.useRef(0)
  const pending = React.useRef(false)
  const refresh = useCallback(async () => {
    if (pending.current) return
    const current = ++generation.current
    try {
      const res = await fetch('/api/auth/me', { credentials: 'include', cache:'no-store' })
      if (current !== generation.current) return
      if (res.ok) {
        const data = await res.json()
        if (current !== generation.current) return
        setUnavailable(false)
        setUser(data.user)
      } else if (res.status === 401) {
        try { sessionStorage.removeItem('pawwatch.activeViewer') } catch {}
        setUnavailable(false)
        setUser(null)
      } else if (res.status === 403) {
        const data = await res.json().catch(() => ({}))
        if (current === generation.current) setUnavailable(data.error || true)
      } else setUnavailable(true)
    } catch {
      if (current === generation.current) setUnavailable(true)
      // Keep the current room mounted across a temporary network loss.
    } finally {
      if (current === generation.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
    const online = () => { if (!document.hidden) refresh() }
    const sessionChanged = e => { if (e.key === 'pawwatch.auth-change') refresh() }
    window.addEventListener('storage', sessionChanged)
    window.addEventListener('pageshow', online)
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', online)
    return () => {
      window.removeEventListener('storage', sessionChanged)
      window.removeEventListener('pageshow', online)
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', online)
    }
  }, [refresh])

  useEffect(() => {
    if (unavailable !== true) return
    const timer = setInterval(() => { if (!document.hidden) refresh() }, 5000)
    return () => clearInterval(timer)
  }, [unavailable, user, refresh])

  async function updateSession(path, body) {
    if (pending.current) return
    pending.current = true
    generation.current++
    try {
      const res = await fetch('/api/auth/' + path, {
        method:'POST', credentials:'include', headers:{ 'Content-Type':'application/json' },
        body:JSON.stringify(body)
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || (path === 'login' ? !data.user : data.ok !== true)) {
        throw Error(data.error || (path === 'login' ? 'Login failed.' : 'Sign out failed. Try again.'))
      }
      if (path === 'login') {
        const check = await fetch('/api/auth/me', { credentials:'include', cache:'no-store' })
        if (check.status === 401) throw Error('Session not saved. Allow cookies for this site.')
        if (!check.ok) throw Error('Cannot confirm session. Try again.')
        const { user: saved } = await check.json()
        if (saved?.id !== data.user.id) throw Error('Session changed. Reload the panel.')
      } else {
        try { sessionStorage.removeItem('pawwatch.activeViewer') } catch {}
      }
      setUnavailable(false)
      setUser(data.user || null)
      try { localStorage.setItem('pawwatch.auth-change', String(Date.now())) } catch {}
      return data.user
    } catch (err) {
      if (err instanceof TypeError) throw Error('Request could not be confirmed. Check the connection and retry.')
      throw err
    } finally {
      pending.current = false
    }
  }

  const login = (email, password) => updateSession('login', {email:email.trim(), password})
  const logout = () => updateSession('logout', {})

  return (
    <AuthContext.Provider value={{ user, loading, unavailable, login, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}
