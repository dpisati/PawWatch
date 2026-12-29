import PasswordInput from '../ui/PasswordInput'
import { t } from '../i18n'
import React, { useEffect, useState } from 'react'
import { Users, UserPlus, AlertCircle, X } from 'lucide-react'
import { Person, Sessions } from './Access'
import { useAuth } from '../context/AuthContext'

function AdminPanel({ onClose, onWatch }) {
  const { user } = useAuth()
  const [people, setPeople] = useState(true)
  const [config, setConfig] = useState({})
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newIsAdmin, setNewIsAdmin] = useState(false)
  const [creating, setCreating] = useState(false)

  const loadUsers = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/admin/users', { credentials: 'include' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to load users.')
      setUsers(data.users)
      setConfig({ features:data.features, dedicated:data.dedicated })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadUsers()
  }, [])

  const handleCreate = async (e) => {
    e.preventDefault()
    setError('')
    setCreating(true)
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: newEmail.trim(), password: newPassword, isAdmin: newIsAdmin })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to create user.')
      setNewEmail('')
      setNewPassword('')
      setNewIsAdmin(false)
      await loadUsers()
    } catch (err) {
      setError(err.message)
    } finally {
      setCreating(false)
    }
  }

  const toggleActive = async (user) => {
    setError('')
    try {
      const res = await fetch(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ active: !user.active })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to update user.')
      await loadUsers()
    } catch (err) {
      setError(err.message)
    }
  }

  const removeUser = async (user) => {
    setError('')
    try {
      const res = await fetch(`/api/admin/users/${user.id}`, {
        method: 'DELETE',
        credentials: 'include'
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to delete user.')
      await loadUsers()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="w-full max-w-3xl admin z-10">
      <div className="glass-card overflow-hidden border-slate-800/80">
        <div className="p-5 sm:p-8">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2.5">
              <Users className="w-5 h-5 text-brand-primary" />
              <h2 className="text-xl font-extrabold tracking-tight text-inherit">{t("Admin panel")}</h2>
            </div>
            <button
              aria-label={t("Back to rooms")} onClick={onClose}
              className="p-2 rounded-lg hover:bg-slate-800/60 text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="actions tabs">
            <button aria-pressed={!people} onClick={()=>setPeople(false)}>{t("Live sessions")}</button>
            <button aria-pressed={people} onClick={()=>setPeople(true)}>{t("People & access")}</button>
          </div>
          {!people ? <Sessions onWatch={onWatch}/> : <>
          {error && (
            <div className="flex items-center gap-2.5 p-3.5 mb-5 rounded-xl bg-brand-danger/10 border border-brand-danger/20 text-brand-danger text-sm font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{t(error)}</span>
            </div>
          )}

          <form onSubmit={handleCreate} className="p-5 rounded-xl bg-dark-950/60 border border-slate-800/40 mb-6 space-y-4">
            <h3 className="text-xs font-bold tracking-wider text-slate-400 uppercase flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5" />
              {t("Add New User")}
            </h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="email@example.com"
                className="w-full glass-input"
                autoComplete="off"
                required
              />
              <PasswordInput
                aria-label={t("New Password")}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={t("Min. 8 characters")}
                className="w-full glass-input"
                autoComplete="new-password"
                minLength={8}
                required
              />
            </div>
            <div className="flex items-center justify-between">
              {config.dedicated === false && <label className="flex items-center gap-2 text-sm text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsAdmin}
                  onChange={(e) => setNewIsAdmin(e.target.checked)}
                  className="rounded"
                />
                {t("Grant admin access")}
              </label>}
              <button type="submit" disabled={creating} className="btn-primary px-5 py-2.5 text-sm">
                {creating ? t('Adding...') : t('Add User')}
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {loading ? (
              <p className="text-sm text-slate-500 text-center py-6">{t("Loading users...")}</p>
            ) : users.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-6">{t("No users yet.")}</p>
            ) : (
              users.map(u => <Person key={u.id} person={u} features={config.features} self={u.id===user.id}
                toggleActive={toggleActive} removeUser={removeUser}
                saved={next=>setUsers(list=>list.map(item=>item.id===next.id?next:item))}/>)
            )}
          </div>
          </>}
        </div>
      </div>
    </div>
  )
}

export default AdminPanel
