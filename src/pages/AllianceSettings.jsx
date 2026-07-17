import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatPower } from '../lib/format'
import EditableTextField from '../components/EditableTextField'
import EditableNumberCell from '../components/EditableNumberCell'
import { logAudit } from '../lib/audit'

const MODULES = [
  { key: 'members', label: 'Members' },
  { key: 'events', label: 'Events' },
  { key: 'battlefield', label: 'Battlefield' },
  { key: 'rankings', label: 'Rankings' },
  { key: 'conductor', label: 'Train Conductor' },
]

export default function AllianceSettings() {
  const { profile } = useAuth()
  const [alliances, setAlliances] = useState([])
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [historyFor, setHistoryFor] = useState(null) // alliance id currently showing history
  const [history, setHistory] = useState([])
  const [showAddForm, setShowAddForm] = useState(false)

  useEffect(() => {
    if (profile?.role === 'admin') loadData()
  }, [profile])

  async function loadData() {
    setLoading(true)
    setError('')
    const [{ data: allianceData, error: allianceErr }, { data: memberData, error: memberErr }] =
      await Promise.all([
        supabase.from('alliances').select('*').order('created_at'),
        supabase.from('members').select('id, alliance_id, status, first_squad_power, hero_power'),
      ])
    if (allianceErr) setError(allianceErr.message)
    if (memberErr) setError(memberErr.message)
    setAlliances(allianceData ?? [])
    setMembers(memberData ?? [])
    setLoading(false)
  }

  function statsFor(allianceId) {
    const active = members.filter((m) => m.alliance_id === allianceId && m.status === 'active')
    return {
      count: active.length,
      squadPower: active.reduce((sum, m) => sum + (m.first_squad_power || 0), 0),
      heroPower: active.reduce((sum, m) => sum + (m.hero_power || 0), 0),
    }
  }

  async function updateAllianceField(alliance, field, value) {
    const { error } = await supabase.from('alliances').update({ [field]: value }).eq('id', alliance.id)
    if (error) { setError(error.message); return }
    setAlliances((prev) => prev.map((a) => (a.id === alliance.id ? { ...a, [field]: value } : a)))
    logAudit(profile?.id, {
      tableName: 'alliances',
      recordId: alliance.id,
      action: 'update',
      oldData: { [field]: alliance[field] },
      newData: { [field]: value },
    })
  }

  async function handleRename(alliance, newName) {
    if (!newName || newName === alliance.name) return
    // Log the old name before overwriting it — every other table still
    // points at the alliance's internal id, so history stays intact.
    const { error: historyErr } = await supabase
      .from('alliance_name_history')
      .insert({ alliance_id: alliance.id, old_name: alliance.name })
    if (historyErr) { setError(historyErr.message); return }
    await updateAllianceField(alliance, 'name', newName)
  }

  async function toggleActive(alliance) {
    await updateAllianceField(alliance, 'active', !alliance.active)
  }

  async function loadHistory(allianceId) {
    if (historyFor === allianceId) { setHistoryFor(null); return }
    const { data, error } = await supabase
      .from('alliance_name_history')
      .select('*')
      .eq('alliance_id', allianceId)
      .order('changed_at', { ascending: false })
    if (error) { setError(error.message); return }
    setHistory(data ?? [])
    setHistoryFor(allianceId)
  }

  if (profile?.role !== 'admin') {
    return (
      <div>
        <h1 className="text-xl font-semibold text-text mb-4">Alliance settings</h1>
        <div className="bg-panel border border-border rounded-2xl p-6 text-muted text-sm">
          Administrator access only.
        </div>
      </div>
    )
  }

  if (loading) return <div className="text-muted text-sm">Loading alliances…</div>

  return (
    <div>
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-xl font-semibold text-text">⚙️ Alliance settings</h1>
        <button
          onClick={() => setShowAddForm(true)}
          className="rounded-lg bg-amber text-white text-sm font-medium px-4 py-1.5 hover:opacity-90"
        >
          + Add alliance
        </button>
      </div>

      {error && (
        <p className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2 mb-4">
          {error}
        </p>
      )}

      <div className="space-y-3">
        {alliances.map((a) => {
          const stats = statsFor(a.id)
          return (
            <div key={a.id} className="bg-panel border border-border rounded-2xl p-4">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <div>
                  <div className="text-xs text-muted mb-0.5">Name</div>
                  <EditableTextField
                    value={a.name}
                    onSave={(v) => handleRename(a, v)}
                    className="text-text font-medium"
                  />
                </div>
                <div>
                  <div className="text-xs text-muted mb-0.5">Abbreviation</div>
                  <EditableTextField
                    value={a.abbreviation}
                    onSave={(v) => updateAllianceField(a, 'abbreviation', v)}
                    className="text-text"
                    placeholder="—"
                  />
                </div>
                <div>
                  <div className="text-xs text-muted mb-0.5">Capacity</div>
                  <EditableNumberCell
                    value={a.capacity}
                    onSave={(v) => updateAllianceField(a, 'capacity', v)}
                    formatDisplay={(v) => v ?? '—'}
                    toEditValue={(v) => (v != null ? String(v) : '')}
                    parseEditValue={(v) => {
                      const n = parseInt(v, 10)
                      return Number.isNaN(n) ? null : n
                    }}
                    placeholder="e.g. 100"
                  />
                </div>
                <div>
                  <div className="text-xs text-muted mb-0.5">Current members</div>
                  <div className="text-text">{stats.count} / {a.capacity}</div>
                </div>
                <div>
                  <div className="text-xs text-muted mb-0.5">Squad / hero power</div>
                  <div className="text-text">{formatPower(stats.squadPower)} / {formatPower(stats.heroPower)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted mb-0.5">Status</div>
                  <button
                    onClick={() => toggleActive(a)}
                    className="text-xs px-2 py-0.5 rounded-full"
                    style={
                      a.active
                        ? { background: '#33b58722', color: '#0f6e56' }
                        : { background: '#7c8a9722', color: '#5f5e5a' }
                    }
                  >
                    {a.active ? 'active' : 'inactive'}
                  </button>
                </div>
                <div className="ml-auto">
                  <button
                    onClick={() => loadHistory(a.id)}
                    className="text-sky text-xs hover:underline"
                  >
                    {historyFor === a.id ? 'Hide history' : 'View name history'}
                  </button>
                </div>
              </div>

              {historyFor === a.id && (
                <div className="mt-3 pt-3 border-t border-border text-sm">
                  {history.length === 0 ? (
                    <p className="text-muted text-xs">No previous names on record.</p>
                  ) : (
                    <ul className="space-y-1">
                      {history.map((h) => (
                        <li key={h.id} className="text-muted text-xs">
                          Was "<span className="text-text">{h.old_name}</span>" until{' '}
                          {new Date(h.changed_at).toLocaleDateString()}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {showAddForm && (
        <AddAllianceModal
          onClose={() => setShowAddForm(false)}
          onCreated={() => { setShowAddForm(false); loadData() }}
        />
      )}

      <div className="mt-8">
        <h2 className="text-lg font-semibold text-text mb-1">R4 permissions</h2>
        <p className="text-sm text-muted mb-4">
          R4 has no access by default — grant each module individually per person.
        </p>
        <R4Permissions />
      </div>
    </div>
  )
}

function R4Permissions() {
  const [r4Profiles, setR4Profiles] = useState([])
  const [perms, setPerms] = useState({}) // profileId -> { module: { can_view, can_edit } }
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    loadPermissions()
  }, [])

  async function loadPermissions() {
    setLoading(true)
    const [{ data: profileData, error: profileErr }, { data: permData, error: permErr }] =
      await Promise.all([
        supabase.from('profiles').select('*, alliances(name, abbreviation)').eq('role', 'r4'),
        supabase.from('module_permissions').select('*'),
      ])
    if (profileErr) setError(profileErr.message)
    if (permErr) setError(permErr.message)

    const map = {}
    ;(permData || []).forEach((p) => {
      if (!map[p.profile_id]) map[p.profile_id] = {}
      map[p.profile_id][p.module] = { can_view: p.can_view, can_edit: p.can_edit }
    })
    setPerms(map)
    setR4Profiles(profileData || [])
    setLoading(false)
  }

  async function toggle(profileId, moduleKey, field) {
    const current = perms[profileId]?.[moduleKey] || { can_view: false, can_edit: false }
    const updated = { ...current, [field]: !current[field] }
    // Editing implies viewing — don't let a module be edit-only with no view.
    if (field === 'can_edit' && updated.can_edit) updated.can_view = true

    const { error } = await supabase
      .from('module_permissions')
      .upsert(
        { profile_id: profileId, module: moduleKey, can_view: updated.can_view, can_edit: updated.can_edit },
        { onConflict: 'profile_id,module' }
      )
    if (error) { setError(error.message); return }

    setPerms((prev) => ({
      ...prev,
      [profileId]: { ...prev[profileId], [moduleKey]: updated },
    }))
  }

  if (loading) return <div className="text-muted text-sm">Loading permissions…</div>

  if (r4Profiles.length === 0) {
    return (
      <div className="bg-panel border border-border rounded-2xl p-4 text-muted text-sm">
        No R4 accounts yet. Create one via Supabase (role "r4"), then it'll show up here to grant access.
      </div>
    )
  }

  return (
    <div className="bg-panel border border-border rounded-2xl overflow-x-auto">
      {error && <p className="text-sm text-danger px-4 pt-3">{error}</p>}
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-bg text-muted text-left">
            <th className="px-3 py-2 font-medium">R4 user</th>
            <th className="px-3 py-2 font-medium">Alliance</th>
            {MODULES.map((m) => (
              <th key={m.key} className="px-3 py-2 font-medium text-center">{m.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {r4Profiles.map((p) => (
            <tr key={p.id} className="border-t border-border">
              <td className="px-3 py-2 text-text font-medium">{p.display_name}</td>
              <td className="px-3 py-2 text-sky">{p.alliances?.abbreviation || p.alliances?.name}</td>
              {MODULES.map((m) => {
                const current = perms[p.id]?.[m.key] || { can_view: false, can_edit: false }
                return (
                  <td key={m.key} className="px-3 py-2 text-center">
                    <div className="flex flex-col items-center gap-0.5">
                      <label className="flex items-center gap-1 text-xs text-muted">
                        <input
                          type="checkbox"
                          checked={current.can_view}
                          onChange={() => toggle(p.id, m.key, 'can_view')}
                        />
                        View
                      </label>
                      <label className="flex items-center gap-1 text-xs text-muted">
                        <input
                          type="checkbox"
                          checked={current.can_edit}
                          onChange={() => toggle(p.id, m.key, 'can_edit')}
                        />
                        Edit
                      </label>
                    </div>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function AddAllianceModal({ onClose, onCreated }) {
  const { profile } = useAuth()
  const [name, setName] = useState('')
  const [abbreviation, setAbbreviation] = useState('')
  const [capacity, setCapacity] = useState('100')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    const { data, error } = await supabase.from('alliances').insert({
      name,
      abbreviation: abbreviation || null,
      capacity: Number(capacity) || 100,
    }).select().single()
    setSaving(false)
    if (error) { setError(error.message); return }
    logAudit(profile?.id, {
      tableName: 'alliances',
      recordId: data?.id,
      action: 'insert',
      oldData: null,
      newData: { name, abbreviation, capacity: Number(capacity) || 100 },
    })
    onCreated()
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
      <div className="bg-panel rounded-2xl p-6 w-full max-w-sm">
        <h2 className="text-lg font-semibold text-text mb-4">Add alliance</h2>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            required
            placeholder="Alliance name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm"
          />
          <input
            placeholder="Abbreviation (optional)"
            value={abbreviation}
            onChange={(e) => setAbbreviation(e.target.value)}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm"
          />
          <input
            type="number"
            placeholder="Member capacity"
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm"
          />
          {error && <p className="text-sm text-danger">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-border py-2 text-sm text-text">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="flex-1 rounded-lg bg-amber text-white py-2 text-sm font-medium disabled:opacity-60">
              {saving ? 'Saving…' : 'Add alliance'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}