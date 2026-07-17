import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import EditableTextField from '../components/EditableTextField'
import { logAudit } from '../lib/audit'

const ROLES = ['admin', 'r5', 'r4']

export default function Users() {
  const { profile } = useAuth()
  const [users, setUsers] = useState([])
  const [alliances, setAlliances] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showRegister, setShowRegister] = useState(false)

  useEffect(() => {
    if (profile?.role === 'admin') loadData()
  }, [profile])

  async function loadData() {
    setLoading(true)
    setError('')
    const [{ data: userData, error: userErr }, { data: allianceData, error: allianceErr }] =
      await Promise.all([
        supabase.from('profiles').select('*, alliances(name, abbreviation)').order('display_name'),
        supabase.from('alliances').select('*').order('name'),
      ])
    if (userErr) setError(userErr.message)
    if (allianceErr) setError(allianceErr.message)
    setUsers(userData ?? [])
    setAlliances(allianceData ?? [])
    setLoading(false)
  }

  async function updateUserField(user, field, value) {
    const { error } = await supabase.from('profiles').update({ [field]: value }).eq('id', user.id)
    if (error) { setError(error.message); return }
    setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, [field]: value } : u)))
    logAudit(profile?.id, {
      tableName: 'profiles',
      recordId: user.id,
      action: 'update',
      oldData: { [field]: user[field] },
      newData: { [field]: value },
    })
  }

  if (profile?.role !== 'admin') {
    return (
      <div>
        <h1 className="text-xl font-semibold text-text mb-4">Users</h1>
        <div className="bg-panel border border-border rounded-2xl p-6 text-muted text-sm">
          Administrator access only.
        </div>
      </div>
    )
  }

  if (loading) return <div className="text-muted text-sm">Loading users…</div>

  return (
    <div>
      <div className="flex justify-between items-center mb-2">
        <h1 className="text-xl font-semibold text-text">🧑‍💼 Users</h1>
        <button
          onClick={() => setShowRegister(true)}
          className="rounded-lg bg-amber text-white text-sm font-medium px-4 py-1.5 hover:opacity-90"
        >
          + Register new user
        </button>
      </div>
      <p className="text-sm text-muted mb-4">
        Change anyone's role or alliance here any time — e.g. move someone from R5 to R4, or between
        alliances. R4 access is still separately granted per module on the Alliance settings page.
      </p>

      {error && (
        <p className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2 mb-4">
          {error}
        </p>
      )}

      <div className="bg-panel border border-border rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-bg text-muted text-left">
              <th className="px-3 py-2 font-medium">Display name</th>
              <th className="px-3 py-2 font-medium">Role</th>
              <th className="px-3 py-2 font-medium">Alliance</th>
              <th className="px-3 py-2 font-medium">Created</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-border">
                <td className="px-3 py-2">
                  <EditableTextField
                    value={u.display_name}
                    onSave={(v) => updateUserField(u, 'display_name', v)}
                    className="text-text font-medium"
                  />
                </td>
                <td className="px-3 py-2">
                  <select
                    value={u.role}
                    onChange={(e) => updateUserField(u, 'role', e.target.value)}
                    className="text-sm text-text bg-transparent border border-border rounded px-1 py-0.5"
                  >
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2">
                  <select
                    value={u.alliance_id || ''}
                    onChange={(e) => updateUserField(u, 'alliance_id', e.target.value || null)}
                    disabled={u.role === 'admin'}
                    className="text-sm text-text bg-transparent border border-border rounded px-1 py-0.5 disabled:opacity-40"
                  >
                    <option value="">— none —</option>
                    {alliances.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </td>
                <td className="px-3 py-2 text-muted text-xs">
                  {new Date(u.created_at).toLocaleDateString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showRegister && (
        <RegisterUserModal
          alliances={alliances}
          onClose={() => setShowRegister(false)}
          onRegistered={() => { setShowRegister(false); loadData() }}
        />
      )}
    </div>
  )
}

function RegisterUserModal({ alliances, onClose, onRegistered }) {
  const { profile } = useAuth()
  const [uid, setUid] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [role, setRole] = useState('r5')
  const [allianceId, setAllianceId] = useState(alliances[0]?.id || '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    const { error } = await supabase.from('profiles').insert({
      id: uid.trim(),
      display_name: displayName,
      role,
      alliance_id: role === 'admin' ? null : allianceId,
    })
    setSaving(false)
    if (error) { setError(error.message); return }
    logAudit(profile?.id, {
      tableName: 'profiles',
      recordId: uid.trim(),
      action: 'insert',
      oldData: null,
      newData: { display_name: displayName, role, alliance_id: role === 'admin' ? null : allianceId },
    })
    onRegistered()
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
      <div className="bg-panel rounded-2xl p-6 w-full max-w-md">
        <h2 className="text-lg font-semibold text-text mb-1">Register new user</h2>
        <p className="text-sm text-muted mb-4">
          Step 1: create the login itself in Supabase (Authentication → Users → Add user). For R5/R4,
          use a fake email like <code className="text-xs bg-hover px-1 rounded">username@members.local</code> so
          they can log in with just the username. Step 2: paste that user's UID here to finish setting
          them up in the app.
        </p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            required
            placeholder="User UID (from Supabase Authentication tab)"
            value={uid}
            onChange={(e) => setUid(e.target.value)}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm font-mono"
          />
          <input
            required
            placeholder="Display name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm"
          >
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          {role !== 'admin' && (
            <select
              value={allianceId}
              onChange={(e) => setAllianceId(e.target.value)}
              className="w-full rounded-lg border border-border px-3 py-2 text-sm"
            >
              {alliances.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
          {error && <p className="text-sm text-danger">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-border py-2 text-sm text-text">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="flex-1 rounded-lg bg-amber text-white py-2 text-sm font-medium disabled:opacity-60">
              {saving ? 'Saving…' : 'Register user'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}