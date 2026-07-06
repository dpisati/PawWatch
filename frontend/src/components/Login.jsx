import React, { useState } from 'react'
import { LogIn, Mail, Lock, AlertCircle, PawPrint } from 'lucide-react'
import { useAuth } from '../context/AuthContext'

function Login() {
  const { login } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      await login(email.trim(), password)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="w-full max-w-md z-10">
      <div className="glass-card overflow-hidden border-slate-800/80">
        <div className="h-1.5 w-full bg-gradient-to-r from-brand-primary via-brand-accent to-brand-secondary animate-pulse-slow"></div>

        <div className="p-8">
          <div className="text-center mb-8">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-tr from-brand-primary to-brand-secondary flex items-center justify-center shadow-lg shadow-brand-primary/20 mb-4">
              <PawPrint className="w-7 h-7 text-white" />
            </div>
            <h2 className="text-2xl font-extrabold tracking-tight text-white mb-2">
              Sign in to PawWatch
            </h2>
            <p className="text-slate-400 text-sm">
              Access is restricted to approved accounts only.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-brand-danger/10 border border-brand-danger/20 text-brand-danger text-sm font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-bold tracking-wider text-slate-400 uppercase flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-500" />
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full glass-input"
                autoComplete="username"
                required
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold tracking-wider text-slate-400 uppercase flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full glass-input"
                autoComplete="current-password"
                required
              />
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full btn-primary flex items-center justify-center gap-2"
              >
                <LogIn className="w-5 h-5" />
                {submitting ? 'Signing in...' : 'Sign In'}
              </button>
            </div>
          </form>

          <div className="mt-6 p-4 rounded-xl bg-dark-950/60 border border-slate-800/40 text-[11px] text-slate-500 leading-relaxed">
            Don't have an account? Ask your administrator to create one for you.
          </div>
        </div>
      </div>
    </div>
  )
}

export default Login
