import PasswordInput from '../ui/PasswordInput'
import { t } from '../i18n'
import Settings from '../ui/Settings'
import React, { useState } from 'react'
import { LogIn, Mail, Lock, AlertCircle } from 'lucide-react'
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
        <div className="p-6 sm:p-8">
          <div className="flex items-center justify-between gap-2"><h2 className="text-2xl font-bold tracking-tight">{t("Welcome back")}</h2><Settings/></div>
          <p className="text-slate-400 mt-2 mb-7 text-sm">{t("Sign in to watch or set up a camera.")}</p>
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div role="alert" className="flex items-center gap-2.5 p-3.5 rounded-xl bg-brand-danger/10 border border-brand-danger/20 text-brand-danger text-sm font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{t(error)}</span>
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="email" className="text-xs font-bold tracking-wider text-slate-400 uppercase flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-500" />
                {t("Email")}
              </label>
              <input
                id="email" type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full glass-input"
                autoComplete="email"
                required
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="password" className="text-xs font-bold tracking-wider text-slate-400 uppercase flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                {t("Password")}
              </label>
              <PasswordInput
                id="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t("Enter password")}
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
                {submitting ? t('Signing in...') : t('Sign In')}
              </button>
            </div>
          </form>

          <div className="mt-6 p-4 rounded-xl bg-dark-950/60 border border-slate-800/40 text-[11px] text-slate-500 leading-relaxed">
            {t("Don't have an account? Ask your administrator to create one for you.")}
          </div>
          <a className="block text-center text-sm mt-4 underline" href="/master">{t("Master admin")}</a>
          <a className="block text-center text-sm mt-4 underline" href="/about/">{t("About PawWatch · Self-host with Docker")}</a>
        </div>
      </div>
    </div>
  )
}

export default Login
