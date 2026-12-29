import PasswordInput from '../ui/PasswordInput'
import { t } from '../i18n'
import React, { useState } from 'react'
import { KeyRound, AlertCircle, CheckCircle2, X } from 'lucide-react'

function ChangePassword({ onClose }) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ currentPassword, newPassword })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to change password.')
      setSuccess(true)
      setCurrentPassword('')
      setNewPassword('')
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="w-full max-w-md z-10">
      <div className="glass-card overflow-hidden border-slate-800/80">
        <div className="p-5 sm:p-8">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-5 h-5 text-brand-primary" />
              <h2 className="text-xl font-extrabold tracking-tight text-inherit">{t("Change Password")}</h2>
            </div>
            <button
              aria-label={t("Back to rooms")} onClick={onClose}
              className="p-2 rounded-lg hover:bg-slate-800/60 text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {error && (
            <div className="flex items-center gap-2.5 p-3.5 mb-5 rounded-xl bg-brand-danger/10 border border-brand-danger/20 text-brand-danger text-sm font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{t(error)}</span>
            </div>
          )}

          {success && (
            <div className="flex items-center gap-2.5 p-3.5 mb-5 rounded-xl bg-brand-success/10 border border-brand-success/20 text-brand-success text-sm font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{t("Password updated.")}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <label htmlFor="current" className="text-xs font-bold tracking-wider text-slate-400 uppercase">{t("Current Password")}</label>
              <PasswordInput id="current"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full glass-input"
                autoComplete="current-password"
                required
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="new" className="text-xs font-bold tracking-wider text-slate-400 uppercase">{t("New Password")}</label>
              <PasswordInput id="new"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={t("Min. 8 characters")}
                className="w-full glass-input"
                autoComplete="new-password"
                minLength={8}
                required
              />
            </div>
            <button type="submit" disabled={submitting} className="w-full btn-primary">
              {submitting ? t('Updating...') : t('Update Password')}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}

export default ChangePassword
