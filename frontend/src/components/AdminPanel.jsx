import React, { useEffect, useState } from 'react'
import { Users, UserPlus, ShieldCheck, ShieldOff, Trash2, AlertCircle, X, CheckCircle2 } from 'lucide-react'

function AdminPanel({ onClose }) {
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
    if (!window.confirm(`Delete account ${user.email}? This cannot be undone.`)) return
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
    <div className="w-full max-w-2xl z-10">
      <div className="glass-card overflow-hidden border-slate-800/80">
        <div className="h-1.5 w-full bg-gradient-to-r from-brand-primary via-brand-accent to-brand-secondary"></div>

        <div className="p-8">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2.5">
              <Users className="w-5 h-5 text-brand-primary" />
              <h2 className="text-xl font-extrabold tracking-tight text-white">Manage Users</h2>
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-slate-800/60 text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {error && (
            <div className="flex items-center gap-2.5 p-3.5 mb-5 rounded-xl bg-brand-danger/10 border border-brand-danger/20 text-brand-danger text-sm font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleCreate} className="p-5 rounded-xl bg-dark-950/60 border border-slate-800/40 mb-6 space-y-4">
            <h3 className="text-xs font-bold tracking-wider text-slate-400 uppercase flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5" />
              Add New User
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
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min. 8 characters"
                className="w-full glass-input"
                autoComplete="new-password"
                minLength={8}
                required
              />
            </div>
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-sm text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsAdmin}
                  onChange={(e) => setNewIsAdmin(e.target.checked)}
                  className="rounded"
                />
                Grant admin access
              </label>
              <button type="submit" disabled={creating} className="btn-primary px-5 py-2.5 text-sm">
                {creating ? 'Adding...' : 'Add User'}
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {loading ? (
              <p className="text-sm text-slate-500 text-center py-6">Loading users...</p>
            ) : users.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-6">No users yet.</p>
            ) : (
              users.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between p-4 rounded-xl bg-dark-950/40 border border-slate-800/40"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{u.email}</p>
                    <div className="flex items-center gap-2 mt-1">
                      {u.isAdmin && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-brand-accent bg-brand-accent/10 px-2 py-0.5 rounded-full">
                          Admin
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full flex items-center gap-1 ${
                          u.active ? 'text-brand-success bg-brand-success/10' : 'text-slate-500 bg-slate-800/60'
                        }`}
                      >
                        {u.active && <CheckCircle2 className="w-3 h-3" />}
                        {u.active ? 'Active' : 'Disabled'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => toggleActive(u)}
                      title={u.active ? 'Disable access' : 'Enable access'}
                      className="p-2 rounded-lg hover:bg-slate-800/60 text-slate-400 hover:text-white transition-colors"
                    >
                      {u.active ? <ShieldOff className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={() => removeUser(u)}
                      title="Delete user"
                      className="p-2 rounded-lg hover:bg-brand-danger/10 text-slate-400 hover:text-brand-danger transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default AdminPanel
