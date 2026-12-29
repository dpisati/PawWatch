import React, { createContext, useContext, useEffect, useState, useCallback } from 'react'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  const [unavailable, setUnavailable] = useState(false)
  const generation = React.useRef(0)
  const refresh = useCallback(async () => {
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
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', online)
    return () => {
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', online)
    }
  }, [refresh])

  useEffect(() => {
    if (!unavailable || user) return
    const timer = setInterval(() => { if (!document.hidden) refresh() }, 5000)
    return () => clearInterval(timer)
  }, [unavailable, user, refresh])

  const login = async (email, password) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, password })
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(data.error || 'Login failed.')
    }
    generation.current++
    setUnavailable(false)
    setUser(data.user)
    return data.user
  }

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
    generation.current++
    try { sessionStorage.removeItem('pawwatch.activeViewer') } catch {}
    setUser(null)
  }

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
