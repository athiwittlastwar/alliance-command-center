import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatPower } from '../lib/format'
import { todayStr, addDays } from '../lib/dates'
import { ACTIVITY_STATUSES, ACTIVITY_STATUS_STYLE, computeActivityMap } from '../lib/activityStatus'
import EditableNumberCell from '../components/EditableNumberCell'
import EditableTextField from '../components/EditableTextField'
import ImportModal from '../components/ImportModal'
import { logAudit } from '../lib/audit'

const GROUPS = ['R1', 'R2', 'R3', 'R4', 'R5']
const MEMBER_STATUSES = ['active', 'temporarily_inactive', 'unassigned', 'left_alliance']

// Activity status tiers/styling now live in src/lib/activityStatus.js so
// Members.jsx and Dashboard.jsx always share identical logic.

const MEMBER_STATUS_STYLE = {
  active: { bg: '#33b58722', text: '#0f6e56' },
  temporarily_inactive: { bg: '#f0a63c22', text: '#854f0b' },
  unassigned: { bg: '#7c8a9722', text: '#5f5e5a' },
  left_alliance: { bg: '#e2504f22', text: '#791f1f' },
  archived: { bg: '#7c8a9722', text: '#5f5e5a' },
}



function StatusBadge({ value, styleMap }) {
  const s = styleMap[value] || { bg: '#7c8a9722', text: '#5f5e5a' }
  return (
    <span
      className="text-xs px-2 py-0.5 rounded-full"
      style={{ background: s.bg, color: s.text }}
    >
      {value ? value.replaceAll('_', ' ') : 'insufficient data'}
    </span>
  )
}

export default function Members() {
  const { profile, can } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const canViewModule = isAdmin || profile?.role === 'r5' || can('members', 'view')
  const canEdit = (m) => {
    if (isAdmin) return true
    if (profile?.role === 'r5') return m.alliance_id === profile.alliance_id
    if (profile?.role === 'r4') return can('members', 'edit') && m.alliance_id === profile.alliance_id
    return false
  }
  const canWriteModule = isAdmin || profile?.role === 'r5' || can('members', 'edit')
  const [alliances, setAlliances] = useState([])
  const [members, setMembers] = useState([])
  const [eventActivity, setEventActivity] = useState([])
  const [pointsActivityData, setPointsActivityData] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [search, setSearch] = useState('')
  const [allianceFilter, setAllianceFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [activityFilter, setActivityFilter] = useState('all')
  const [sortField, setSortField] = useState('player_name')
  const [sortDir, setSortDir] = useState('asc')
  const [viewingArchive, setViewingArchive] = useState(false)

  const [showAddForm, setShowAddForm] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [transferTarget, setTransferTarget] = useState(null) // member being transferred

  useEffect(() => {
    loadData()
  }, [])

  async function loadData() {
    setLoading(true)
    setError('')

    const [
      { data: allianceData, error: allianceErr },
      { data: memberData, error: memberErr },
      { data: eventData, error: eventErr },
      { data: pointsData, error: pointsErr },
    ] = await Promise.all([
      supabase.from('alliances').select('*').order('name'),
      supabase
        .from('members')
        .select('*, alliances(id, name, abbreviation)')
        .order('player_name'),
      supabase
        .from('event_registrations')
        .select('member_id, registered, played, result, event_sessions(event_date)'),
      supabase.from('member_points').select('member_id, points, entry_date'),
    ])

    if (allianceErr) setError(allianceErr.message)
    if (memberErr) setError(memberErr.message)
    if (eventErr) setError(eventErr.message)
    if (pointsErr) setError(pointsErr.message)

    setAlliances(allianceData ?? [])
    setMembers(memberData ?? [])
    setEventActivity(eventData ?? [])
    setPointsActivityData(pointsData ?? [])
    setLoading(false)
  }

  const allianceStats = useMemo(() => {
    return alliances.map((a) => {
      // Cards reflect current active members only — temporarily inactive,
      // unassigned, and left-alliance members still exist in the roster
      // but shouldn't count toward "current" totals shown here.
      const allianceMembers = members.filter((m) => m.alliance_id === a.id && m.status === 'active')
      const squadConfirmed = allianceMembers.filter((m) => m.first_squad_power != null)
      const heroConfirmed = allianceMembers.filter((m) => m.hero_power != null)
      return {
        ...a,
        count: allianceMembers.length,
        squadPower: allianceMembers.reduce((sum, m) => sum + (m.first_squad_power || 0), 0),
        heroPower: allianceMembers.reduce((sum, m) => sum + (m.hero_power || 0), 0),
        // Averaged only over members who've actually entered a value —
        // dividing by the full roster would understate this while most
        // members still show "—" for power.
        squadAvg: squadConfirmed.length ? squadConfirmed.reduce((s, m) => s + m.first_squad_power, 0) / squadConfirmed.length : null,
        squadConfirmedCount: squadConfirmed.length,
        heroAvg: heroConfirmed.length ? heroConfirmed.reduce((s, m) => s + m.hero_power, 0) / heroConfirmed.length : null,
        heroConfirmedCount: heroConfirmed.length,
      }
    })
  }, [alliances, members])

  // Activity status: rolling 28-day score from Events participation +
  // Conductor/VIP points, compared against the prior 28-day window to
  // distinguish a genuine drop-off (at_risk) from someone brand new to
  // inactivity (low_activity) vs never active at all (inactive).
  const activityMap = useMemo(
    () => computeActivityMap({ members, eventRegistrations: eventActivity, memberPoints: pointsActivityData }),
    [members, eventActivity, pointsActivityData]
  )

  const filteredMembers = useMemo(() => {
    const filtered = members.filter((m) => {
      if (viewingArchive) {
        if (m.status !== 'archived') return false
      } else {
        if (m.status === 'archived') return false
      }
      if (search && !m.player_name.toLowerCase().includes(search.toLowerCase())) return false
      if (allianceFilter !== 'all' && m.alliance_id !== allianceFilter) return false
      if (!viewingArchive && statusFilter !== 'all' && m.status !== statusFilter) return false
      if (activityFilter !== 'all' && (activityMap[m.id] || 'insufficient_data') !== activityFilter) return false
      return true
    })

    const sorted = [...filtered].sort((a, b) => {
      let av = a[sortField]
      let bv = b[sortField]
      if (sortField === 'player_name') { av = av?.toLowerCase() || ''; bv = bv?.toLowerCase() || '' }
      else { av = av ?? -Infinity; bv = bv ?? -Infinity }

      if (av < bv) return sortDir === 'asc' ? -1 : 1
      if (av > bv) return sortDir === 'asc' ? 1 : -1
      return 0
    })

    return sorted
  }, [members, search, allianceFilter, statusFilter, activityFilter, sortField, sortDir, viewingArchive, activityMap])

  function toggleSort(field) {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDir('asc')
    }
  }

  function SortableHeader({ field, children }) {
    const active = sortField === field
    return (
      <th
        onClick={() => toggleSort(field)}
        className="px-3 py-2 font-medium cursor-pointer select-none hover:text-text"
      >
        {children} {active && (sortDir === 'asc' ? '▲' : '▼')}
      </th>
    )
  }

  async function updateMemberField(memberId, field, value) {
    const before = members.find((m) => m.id === memberId)
    const { error } = await supabase
      .from('members')
      .update({ [field]: value, last_updated: new Date().toISOString() })
      .eq('id', memberId)

    if (error) {
      setError(error.message)
      return
    }
    setMembers((prev) =>
      prev.map((m) => (m.id === memberId ? { ...m, [field]: value } : m))
    )
    logAudit(profile?.id, {
      tableName: 'members',
      recordId: memberId,
      action: 'update',
      oldData: before ? { [field]: before[field] } : null,
      newData: { [field]: value },
    })
  }

  async function handleTransfer(member, newAllianceId) {
    if (!newAllianceId || newAllianceId === member.alliance_id) {
      setTransferTarget(null)
      return
    }

    const { error: updateErr } = await supabase
      .from('members')
      .update({ alliance_id: newAllianceId, last_updated: new Date().toISOString() })
      .eq('id', member.id)

    if (updateErr) {
      setError(updateErr.message)
      return
    }

    await supabase.from('member_transfers').insert({
      member_id: member.id,
      previous_alliance_id: member.alliance_id,
      new_alliance_id: newAllianceId,
      changed_by: profile?.id,
    })

    logAudit(profile?.id, {
      tableName: 'members',
      recordId: member.id,
      action: 'transfer',
      oldData: { alliance_id: member.alliance_id },
      newData: { alliance_id: newAllianceId },
    })

    setTransferTarget(null)
    loadData()
  }

  async function handleDelete(member) {
    const confirmed = window.confirm(
      `Permanently delete ${member.player_name}? This can't be undone and is meant for fixing ` +
      `mistakes only. If they actually left the alliance, use "Archive" instead so their event, ` +
      `ranking, and Train Conductor history is kept.`
    )
    if (!confirmed) return

    const { error } = await supabase.from('members').delete().eq('id', member.id)
    if (error) {
      setError(error.message)
      return
    }
    setMembers((prev) => prev.filter((m) => m.id !== member.id))
    logAudit(profile?.id, {
      tableName: 'members',
      recordId: member.id,
      action: 'delete',
      oldData: { player_name: member.player_name, alliance_id: member.alliance_id },
      newData: null,
    })
  }

  async function handleArchive(member) {
    const confirmed = window.confirm(
      `Archive ${member.player_name}? They'll be removed from the active roster but all their ` +
      `event, ranking, and Train Conductor history stays intact, and you can restore them later.`
    )
    if (!confirmed) return
    await updateMemberField(member.id, 'status', 'archived')
  }

  async function handleRestore(member) {
    await updateMemberField(member.id, 'status', 'active')
  }

  function handleExport() {
    const headers = ['Player name', 'Level', 'Alliance', 'Group', '1st squad power', 'Total hero power', 'Member status']
    const rows = filteredMembers.map((m) => [
      m.player_name,
      m.level ?? '',
      m.alliances?.name ?? '',
      m.category ?? '',
      m.first_squad_power ?? '',
      m.hero_power ?? '',
      m.status,
    ])

    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
      .join('\n')

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `members-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  if (loading) return <div className="text-muted text-sm">Loading members…</div>

  if (!canViewModule) {
    return (
      <div>
        <h1 className="text-xl font-semibold text-text mb-4">👥 Members</h1>
        <div className="bg-panel border border-border rounded-2xl p-6 text-muted text-sm">
          You don't have access to this module yet. Ask your administrator to grant it.
        </div>
      </div>
    )
  }

  return (
    <div>
      <h1 className="text-xl font-semibold text-text mb-4">👥 Members</h1>

      <button
        onClick={() => setViewingArchive((v) => !v)}
        className="text-sky text-sm hover:underline mb-4 block"
      >
        {viewingArchive
          ? '← Back to active members'
          : `View archive (${members.filter((m) => m.status === 'archived').length})`}
      </button>

      {error && (
        <p className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2 mb-4">
          {error}
        </p>
      )}

      {/* Alliance summary cards */}
      <div className="flex gap-3 mb-5 flex-wrap">
        {allianceStats.map((a) => (
          <div key={a.id} className="flex-1 min-w-[220px] bg-panel border border-border rounded-2xl p-4">
            <div className="flex justify-between items-center mb-1">
              <span className="font-medium text-text">{a.name}</span>
              <StatusBadge value={a.active ? 'active' : 'inactive'} styleMap={MEMBER_STATUS_STYLE} />
            </div>
            <div className="text-2xl font-medium text-text">
              {a.count} <span className="text-sm font-normal text-muted">/ {a.capacity}</span>
            </div>
            <div className="h-1.5 bg-hover rounded-full mt-2 mb-3 overflow-hidden">
              <div
                className="h-full"
                style={{
                  width: `${Math.min(100, (a.count / a.capacity) * 100)}%`,
                  background: a.count >= a.capacity ? '#e2504f' : '#33b587',
                }}
              />
            </div>
            <div className="flex gap-4 border-t border-border pt-2 text-sm">
              <div>
                <div className="text-xs text-muted">Squad power</div>
                <div className="font-medium text-text">{formatPower(a.squadPower)}</div>
                <div className="text-xs text-muted mt-0.5">
                  avg {formatPower(a.squadAvg)} ({a.squadConfirmedCount} confirmed)
                </div>
              </div>
              <div>
                <div className="text-xs text-muted">Hero power</div>
                <div className="font-medium text-text">{formatPower(a.heroPower)}</div>
                <div className="text-xs text-muted mt-0.5">
                  avg {formatPower(a.heroAvg)} ({a.heroConfirmedCount} confirmed)
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Search */}
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search by player name"
        className="w-full rounded-lg border border-border bg-panel px-3 py-2 text-sm text-text outline-none focus:border-sky mb-2"
      />

      {/* Filters */}
      <div className="flex gap-2 mb-4 flex-wrap">
        <select
          value={allianceFilter}
          onChange={(e) => setAllianceFilter(e.target.value)}
          className="flex-1 min-w-[140px] rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
        >
          <option value="all">All alliances</option>
          {alliances.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="flex-1 min-w-[160px] rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
        >
          <option value="all">Member status: all</option>
          {MEMBER_STATUSES.map((s) => (
            <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>
          ))}
        </select>

        <select
          value={activityFilter}
          onChange={(e) => setActivityFilter(e.target.value)}
          className="flex-1 min-w-[160px] rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
        >
          <option value="all">Activity status: all</option>
          {ACTIVITY_STATUSES.map((s) => (
            <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>
          ))}
        </select>

        {!viewingArchive && canWriteModule && (
          <>
            <button
              onClick={handleExport}
              className="rounded-lg border border-border text-text text-sm font-medium px-4 py-1.5 hover:bg-hover"
            >
              Export
            </button>
            <button
              onClick={() => setShowImport(true)}
              className="rounded-lg border border-border text-text text-sm font-medium px-4 py-1.5 hover:bg-hover"
            >
              Import
            </button>
            <button
              onClick={() => setShowAddForm(true)}
              className="rounded-lg bg-amber text-white text-sm font-medium px-4 py-1.5 hover:opacity-90"
            >
              + Add member
            </button>
          </>
        )}
      </div>

      {/* Table */}
      <div className="bg-panel border border-border rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-bg text-muted text-left">
              <SortableHeader field="player_name">Player name</SortableHeader>
              <SortableHeader field="level">Level</SortableHeader>
              <th className="px-3 py-2 font-medium">Alliance</th>
              <SortableHeader field="category">Group</SortableHeader>
              <SortableHeader field="first_squad_power">1st squad power</SortableHeader>
              <SortableHeader field="hero_power">Total hero power</SortableHeader>
              <th className="px-3 py-2 font-medium">Member status</th>
              <th className="px-3 py-2 font-medium">Activity status</th>
              <th className="px-3 py-2 font-medium"></th>
            </tr>
          </thead>
          <tbody>
            {filteredMembers.map((m) => {
              const editable = canEdit(m)
              return (
              <tr key={m.id} className="border-t border-border">
                <td className="px-3 py-2 font-medium text-text">
                  {editable ? (
                    <EditableTextField
                      value={m.player_name}
                      onSave={(v) => updateMemberField(m.id, 'player_name', v)}
                      placeholder="Player name"
                    />
                  ) : (
                    m.player_name
                  )}
                </td>
                <td className="px-3 py-2">
                  {editable ? (
                    <EditableNumberCell
                      value={m.level}
                      onSave={(v) => updateMemberField(m.id, 'level', v)}
                      formatDisplay={(v) => v ?? '—'}
                      toEditValue={(v) => (v != null ? String(v) : '')}
                      parseEditValue={(v) => {
                        const n = parseInt(v, 10)
                        return Number.isNaN(n) ? null : n
                      }}
                      placeholder="e.g. 42"
                    />
                  ) : (
                    <span className="text-text">{m.level ?? '—'}</span>
                  )}
                </td>
                <td className="px-3 py-2 text-sky">{m.alliances?.abbreviation || m.alliances?.name}</td>
                <td className="px-3 py-2">
                  {editable ? (
                    <select
                      value={m.category || ''}
                      onChange={(e) => updateMemberField(m.id, 'category', e.target.value)}
                      className="text-sm text-text bg-transparent"
                    >
                      {GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
                    </select>
                  ) : (
                    <span className="text-text">{m.category || '—'}</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {editable ? (
                    <EditableNumberCell
                      value={m.first_squad_power}
                      onSave={(v) => updateMemberField(m.id, 'first_squad_power', v)}
                    />
                  ) : (
                    <span className="text-text">{formatPower(m.first_squad_power)}</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {editable ? (
                    <EditableNumberCell
                      value={m.hero_power}
                      onSave={(v) => updateMemberField(m.id, 'hero_power', v)}
                    />
                  ) : (
                    <span className="text-text">{formatPower(m.hero_power)}</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {editable ? (
                    <select
                      value={m.status}
                      onChange={(e) => updateMemberField(m.id, 'status', e.target.value)}
                      className="text-xs rounded-full px-2 py-0.5"
                      style={{
                        background: (MEMBER_STATUS_STYLE[m.status] || {}).bg,
                        color: (MEMBER_STATUS_STYLE[m.status] || {}).text,
                      }}
                    >
                      {MEMBER_STATUSES.map((s) => (
                        <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>
                      ))}
                    </select>
                  ) : (
                    <StatusBadge value={m.status} styleMap={MEMBER_STATUS_STYLE} />
                  )}
                </td>
                <td className="px-3 py-2">
                  <StatusBadge value={activityMap[m.id] || 'insufficient_data'} styleMap={ACTIVITY_STATUS_STYLE} />
                </td>
                <td className="px-3 py-2">
                  {!editable ? (
                    <span className="text-muted text-xs">View only</span>
                  ) : viewingArchive ? (
                    <button
                      onClick={() => handleRestore(m)}
                      className="text-success text-xs hover:underline"
                    >
                      Restore
                    </button>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        onClick={() => setTransferTarget(m)}
                        className="text-sky text-xs hover:underline"
                      >
                        Transfer
                      </button>
                      <button
                        onClick={() => handleArchive(m)}
                        className="text-muted text-xs hover:underline"
                      >
                        Archive
                      </button>
                      <button
                        onClick={() => handleDelete(m)}
                        className="text-danger text-xs hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </td>
              </tr>
              )
            })}
            {filteredMembers.length === 0 && (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-muted">
                  No members match your filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {showAddForm && (
        <AddMemberModal
          alliances={isAdmin ? alliances : alliances.filter((a) => a.id === profile?.alliance_id)}
          onClose={() => setShowAddForm(false)}
          onCreated={() => { setShowAddForm(false); loadData() }}
        />
      )}

      {showImport && (
        <ImportModal
          alliances={isAdmin ? alliances : alliances.filter((a) => a.id === profile?.alliance_id)}
          existingMembers={isAdmin ? members : members.filter((m) => m.alliance_id === profile?.alliance_id)}
          onClose={() => setShowImport(false)}
          onImported={() => { setShowImport(false); loadData() }}
        />
      )}

      {transferTarget && (
        <TransferModal
          member={transferTarget}
          alliances={alliances}
          onClose={() => setTransferTarget(null)}
          onConfirm={(newAllianceId) => handleTransfer(transferTarget, newAllianceId)}
        />
      )}
    </div>
  )
}

function AddMemberModal({ alliances, onClose, onCreated }) {
  const { profile } = useAuth()
  const [form, setForm] = useState({
    player_name: '',
    level: '',
    category: 'R3',
    alliance_id: alliances[0]?.id || '',
    first_squad_power: '',
    hero_power: '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')

    const { data, error } = await supabase.from('members').insert({
      player_name: form.player_name,
      level: form.level ? Number(form.level) : null,
      category: form.category,
      alliance_id: form.alliance_id,
      first_squad_power: form.first_squad_power ? Number(form.first_squad_power) * 1_000_000 : null,
      hero_power: form.hero_power ? Number(form.hero_power) * 1_000_000 : null,
      status: 'active',
    }).select().single()

    setSaving(false)
    if (error) { setError(error.message); return }

    logAudit(profile?.id, {
      tableName: 'members',
      recordId: data?.id,
      action: 'insert',
      oldData: null,
      newData: { player_name: form.player_name, alliance_id: form.alliance_id },
    })

    onCreated()
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
      <div className="bg-panel rounded-2xl p-6 w-full max-w-sm">
        <h2 className="text-lg font-semibold text-text mb-4">Add member</h2>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            required
            placeholder="Player name"
            value={form.player_name}
            onChange={(e) => setForm({ ...form, player_name: e.target.value })}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm"
          />
          <input
            type="number"
            placeholder="Level"
            value={form.level}
            onChange={(e) => setForm({ ...form, level: e.target.value })}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm"
          />
          <select
            value={form.alliance_id}
            onChange={(e) => setForm({ ...form, alliance_id: e.target.value })}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm"
          >
            {alliances.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm"
          >
            {GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
          <input
            type="number"
            step="0.1"
            placeholder="1st squad power (in millions, e.g. 42.3)"
            value={form.first_squad_power}
            onChange={(e) => setForm({ ...form, first_squad_power: e.target.value })}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm"
          />
          <input
            type="number"
            step="0.1"
            placeholder="Total hero power (in millions)"
            value={form.hero_power}
            onChange={(e) => setForm({ ...form, hero_power: e.target.value })}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm"
          />

          {error && <p className="text-sm text-danger">{error}</p>}

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-lg border border-border py-2 text-sm text-text"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 rounded-lg bg-amber text-white py-2 text-sm font-medium disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Add member'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function TransferModal({ member, alliances, onClose, onConfirm }) {
  const [target, setTarget] = useState('')

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
      <div className="bg-panel rounded-2xl p-6 w-full max-w-sm">
        <h2 className="text-lg font-semibold text-text mb-1">Transfer member</h2>
        <p className="text-sm text-muted mb-4">
          Moving <span className="text-text font-medium">{member.player_name}</span> to a new alliance.
          Event, ranking, and attendance history stays intact.
        </p>
        <select
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          className="w-full rounded-lg border border-border px-3 py-2 text-sm mb-4"
        >
          <option value="">Select new alliance</option>
          {alliances
            .filter((a) => a.id !== member.alliance_id)
            .map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 rounded-lg border border-border py-2 text-sm text-text"
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirm(target)}
            disabled={!target}
            className="flex-1 rounded-lg bg-amber text-white py-2 text-sm font-medium disabled:opacity-60"
          >
            Confirm transfer
          </button>
        </div>
      </div>
    </div>
  )
}