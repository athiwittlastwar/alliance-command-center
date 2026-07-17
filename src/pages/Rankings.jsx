import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { confirmConductorAssignment } from '../lib/conductorAssignment'
import { addDays, todayStr } from '../lib/dates'

const TABS = [
  { key: 'technology', label: 'Technology Donation' },
  { key: 'weekly_vs', label: 'Weekly VS' },
]

// Config per tab — lets one component drive both tables since they're
// structurally identical (date, player, rank, optional score, two
// eligibility flags, notes).
const CONFIG = {
  technology: {
    table: 'tech_rankings',
    rankField: 'final_rank',
    scoreField: null,
    scoreLabel: null,
  },
  weekly_vs: {
    table: 'vs_weekly_rankings',
    rankField: 'weekly_total_rank',
    scoreField: 'weekly_total_score',
    scoreLabel: 'Weekly total score',
  },
}

function formatDateDay(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short', year: '2-digit' })
}

function shortDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' })
}

export default function Rankings() {
  const { profile, can } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const canView = isAdmin || profile?.role === 'r5' || can('rankings', 'view')
  const canWrite = isAdmin || profile?.role === 'r5' || can('rankings', 'edit')

  const [tab, setTab] = useState('technology')
  const [alliances, setAlliances] = useState([])
  const [allianceId, setAllianceId] = useState('')
  const [members, setMembers] = useState([])

  useEffect(() => {
    loadAlliancesAndMembers()
  }, [])

  async function loadAlliancesAndMembers() {
    const [{ data: allianceData }, { data: memberData }] = await Promise.all([
      supabase.from('alliances').select('*').order('name'),
      supabase.from('members').select('id, player_name, alliance_id, status').eq('status', 'active'),
    ])
    setAlliances(allianceData ?? [])
    setMembers(memberData ?? [])
    setAllianceId(profile?.alliance_id || allianceData?.[0]?.id || '')
  }

  if (!canView) {
    return (
      <div>
        <h1 className="text-xl font-semibold text-text mb-4">🏆 Rankings</h1>
        <div className="bg-panel border border-border rounded-2xl p-6 text-muted text-sm">
          You don't have access to this module yet. Ask your administrator to grant it.
        </div>
      </div>
    )
  }

  return (
    <div>
      <h1 className="text-xl font-semibold text-text mb-4">🏆 Rankings</h1>

      <div className="flex gap-2 mb-4">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium ${
              tab === t.key ? 'bg-amber text-white' : 'bg-panel border border-border text-text hover:bg-hover'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <select
        value={allianceId}
        onChange={(e) => setAllianceId(e.target.value)}
        className="mb-4 rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
      >
        {alliances.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>

      <RankingEditor
        key={tab}
        config={CONFIG[tab]}
        sourceKey={tab}
        allianceId={allianceId}
        allianceMembers={members.filter((m) => m.alliance_id === allianceId)}
        canWrite={canWrite}
        profile={profile}
      />
    </div>
  )
}

function RankingEditor({ config, sourceKey, allianceId, allianceMembers, canWrite, profile }) {
  const [dates, setDates] = useState([])
  const [entryDate, setEntryDate] = useState('')
  const [newDate, setNewDate] = useState(todayStr())
  const [rows, setRows] = useState([])
  const [assignments, setAssignments] = useState({}) // member_id -> [{date, role}] within this ranking's week
  const [recentIds, setRecentIds] = useState(new Set()) // selected as Conductor/VIP in the last 4 alliance-wide assignments
  const [pendingDates, setPendingDates] = useState({}) // member_id -> { conductorDate, vipDate }
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [addName, setAddName] = useState('')

  useEffect(() => {
    if (allianceId) loadDates()
  }, [allianceId])

  useEffect(() => {
    if (allianceId && entryDate) { loadRows(); loadAssignments(); loadRecent() }
    else setRows([])
  }, [allianceId, entryDate])

  // Pre-fill the date inputs from whatever's already assigned, so changing
  // or reassigning someone is a simple overwrite instead of blind retyping.
  useEffect(() => {
    const seeded = {}
    rows.forEach((r) => {
      const a = assignments[r.member_id] || []
      const cond = a.find((x) => x.role === 'Conductor')
      const vip = a.find((x) => x.role === 'VIP')
      if (cond || vip) seeded[r.member_id] = { conductorDate: cond?.date || '', vipDate: vip?.date || '' }
    })
    setPendingDates((prev) => ({ ...seeded, ...prev }))
  }, [assignments, rows])

  async function loadDates() {
    const { data } = await supabase.from(config.table).select('entry_date').eq('alliance_id', allianceId)
    const unique = [...new Set((data || []).map((r) => r.entry_date))].sort().reverse()
    setDates(unique)
    setEntryDate(unique[0] || '')
    setLoading(false)
  }

  async function loadRows() {
    setLoading(true)
    setError('')
    const { data, error } = await supabase
      .from(config.table)
      .select('*, members(player_name)')
      .eq('alliance_id', allianceId)
      .eq('entry_date', entryDate)
      .order(config.rankField)
    if (error) setError(error.message)
    setRows(data ?? [])
    setLoading(false)
  }

  // Pulls this week's Conductor/VIP assignments (the whole 7-day span
  // starting on this ranking's date) so R5 can see at a glance who's
  // already served, without leaving this screen.
  async function loadAssignments() {
    const weekEnd = addDays(entryDate, 6)
    const { data } = await supabase
      .from('train_conductor_periods')
      .select('entry_date, conductor_member_id, vip_member_id')
      .eq('alliance_id', allianceId)
      .gte('entry_date', entryDate)
      .lte('entry_date', weekEnd)
    const map = {}
    ;(data || []).forEach((p) => {
      if (p.conductor_member_id) {
        map[p.conductor_member_id] = [...(map[p.conductor_member_id] || []), { date: p.entry_date, role: 'Conductor' }]
      }
      if (p.vip_member_id) {
        map[p.vip_member_id] = [...(map[p.vip_member_id] || []), { date: p.entry_date, role: 'VIP' }]
      }
    })
    setAssignments(map)
  }

  // Rotation warning, per spec 11.1 — anyone selected Conductor/VIP in the
  // alliance's last 4 assignments (regardless of week), so it's easy to spot
  // repeats while assigning new dates.
  async function loadRecent() {
    const { data } = await supabase
      .from('train_conductor_periods')
      .select('conductor_member_id, vip_member_id')
      .eq('alliance_id', allianceId)
      .order('entry_date', { ascending: false })
      .limit(4)
    const ids = new Set()
    ;(data || []).forEach((p) => {
      if (p.conductor_member_id) ids.add(p.conductor_member_id)
      if (p.vip_member_id) ids.add(p.vip_member_id)
    })
    setRecentIds(ids)
  }

  function setPending(memberId, field, value) {
    setPendingDates((prev) => ({ ...prev, [memberId]: { ...prev[memberId], [field]: value } }))
  }

  async function handleConfirmAssignments() {
    // Group pending picks by date — one train_conductor_periods row per date.
    const byDate = {}
    for (const r of rows) {
      const pending = pendingDates[r.member_id]
      if (!pending) continue
      if (pending.conductorDate) {
        if (byDate[pending.conductorDate]?.conductorId) {
          setError(`Two people are set as Conductor on the same date (${pending.conductorDate}). Fix that before confirming.`)
          return
        }
        byDate[pending.conductorDate] = { ...byDate[pending.conductorDate], conductorId: r.member_id }
      }
      if (pending.vipDate) {
        if (byDate[pending.vipDate]?.vipId) {
          setError(`Two people are set as VIP on the same date (${pending.vipDate}). Fix that before confirming.`)
          return
        }
        byDate[pending.vipDate] = { ...byDate[pending.vipDate], vipId: r.member_id }
      }
    }

    const dateList = Object.keys(byDate)
    if (dateList.length === 0) {
      setError('Set at least one Conductor or VIP date before confirming.')
      return
    }

    setConfirming(true)
    setError('')
    for (const date of dateList) {
      const { error } = await confirmConductorAssignment({
        allianceId,
        entryDate: date,
        source: sourceKey,
        conductorId: byDate[date].conductorId || null,
        vipId: byDate[date].vipId || null,
        profileId: profile?.id,
      })
      if (error) { setError(error.message); setConfirming(false); return }
    }

    setPendingDates({})
    setConfirming(false)
    loadAssignments()
    loadRecent()
  }

  function startNewDate() {
    if (!newDate) return
    setEntryDate(newDate)
    setDates((prev) => [...new Set([newDate, ...prev])].sort().reverse())
  }

  const availableMembers = allianceMembers.filter((m) => !rows.some((r) => r.member_id === m.id))

  async function handleAddByName() {
    const match = availableMembers.find((m) => m.player_name.toLowerCase() === addName.trim().toLowerCase())
    if (!match) { setError(`No available member named "${addName}" in this alliance.`); return }
    setError('')
    const { data, error } = await supabase
      .from(config.table)
      .insert({
        alliance_id: allianceId,
        entry_date: entryDate,
        member_id: match.id,
        [config.rankField]: rows.length + 1,
        conductor_eligible: true,
        vip_eligible: true,
        entered_by: profile?.id,
      })
      .select('*, members(player_name)')
      .single()
    if (error) { setError(error.message); return }
    setRows((prev) => [...prev, data])
    setAddName('')
  }

  async function updateRow(row, field, value) {
    const { error } = await supabase.from(config.table).update({ [field]: value }).eq('id', row.id)
    if (error) { setError(error.message); return }
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, [field]: value } : r)))
  }

  // Swap this row's rank with its neighbor — a lightweight stand-in for
  // drag-and-drop reordering that needs no extra library.
  async function moveRow(row, direction) {
    const sorted = [...rows].sort((a, b) => a[config.rankField] - b[config.rankField])
    const idx = sorted.findIndex((r) => r.id === row.id)
    const swapWith = sorted[idx + direction]
    if (!swapWith) return
    const a = row[config.rankField]
    const b = swapWith[config.rankField]
    await supabase.from(config.table).update({ [config.rankField]: b }).eq('id', row.id)
    await supabase.from(config.table).update({ [config.rankField]: a }).eq('id', swapWith.id)
    setRows((prev) =>
      prev.map((r) => {
        if (r.id === row.id) return { ...r, [config.rankField]: b }
        if (r.id === swapWith.id) return { ...r, [config.rankField]: a }
        return r
      })
    )
  }

  async function deleteRow(row) {
    if (!window.confirm(`Remove ${row.members?.player_name} from this ranking?`)) return
    const { error } = await supabase.from(config.table).delete().eq('id', row.id)
    if (error) { setError(error.message); return }
    setRows((prev) => prev.filter((r) => r.id !== row.id))
  }

  return (
    <div>
      <div className="flex gap-2 mb-4 items-center flex-wrap">
        <select
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
          className="rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
        >
          {dates.length === 0 && <option value="">No periods yet</option>}
          {dates.map((d) => <option key={d} value={d}>{formatDateDay(d)}</option>)}
        </select>
        {canWrite && (
          <>
            <input
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
            />
            <button onClick={startNewDate} className="rounded-lg border border-border text-text text-sm px-3 py-1.5 hover:bg-hover">
              + New period
            </button>
          </>
        )}
      </div>

      {error && (
        <p className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2 mb-4">
          {error}
        </p>
      )}

      {loading ? (
        <div className="text-muted text-sm">Loading…</div>
      ) : !entryDate ? (
        <div className="bg-panel border border-border rounded-2xl p-6 text-muted text-sm">
          {canWrite ? 'Create a period above to start entering rankings.' : 'No ranking data yet for this alliance.'}
        </div>
      ) : (
        <div className="bg-panel border border-border rounded-2xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-bg text-muted text-left">
                <th className="px-3 py-2 font-medium">Rank</th>
                <th className="px-3 py-2 font-medium">Player</th>
                {config.scoreField && <th className="px-3 py-2 font-medium">{config.scoreLabel}</th>}
                <th className="px-3 py-2 font-medium">Conductor eligible</th>
                <th className="px-3 py-2 font-medium">VIP eligible</th>
                {canWrite && <th className="px-3 py-2 font-medium">Set Conductor date</th>}
                {canWrite && <th className="px-3 py-2 font-medium">Set VIP date</th>}
                <th className="px-3 py-2 font-medium">This week's date</th>
                <th className="px-3 py-2 font-medium">Notes</th>
                {canWrite && <th className="px-3 py-2 font-medium"></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1">
                      {canWrite ? (
                        <input
                          type="number"
                          defaultValue={r[config.rankField]}
                          onBlur={(e) => e.target.value && updateRow(r, config.rankField, Number(e.target.value))}
                          className="w-14 rounded border border-border px-1 py-0.5 text-sm font-medium"
                        />
                      ) : (
                        <span className="font-medium text-text">{r[config.rankField]}</span>
                      )}
                      {canWrite && (
                        <div className="flex flex-col">
                          <button onClick={() => moveRow(r, -1)} disabled={i === 0} className="text-muted hover:text-text disabled:opacity-30 text-xs leading-none">▲</button>
                          <button onClick={() => moveRow(r, 1)} disabled={i === rows.length - 1} className="text-muted hover:text-text disabled:opacity-30 text-xs leading-none">▼</button>
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-text">
                    {r.members?.player_name || 'Unknown'}
                    {recentIds.has(r.member_id) && (
                      <span className="ml-2 text-xs px-2 py-0.5 rounded-full" style={{ background: '#e2504f22', color: '#791f1f' }}>
                        Selected recently
                      </span>
                    )}
                  </td>
                  {config.scoreField && (
                    <td className="px-3 py-2 text-text">
                      {canWrite ? (
                        <input
                          type="number"
                          defaultValue={r[config.scoreField] ?? ''}
                          onBlur={(e) => updateRow(r, config.scoreField, e.target.value ? Number(e.target.value) : null)}
                          className="w-24 rounded border border-border px-1 py-0.5 text-sm"
                        />
                      ) : (
                        r[config.scoreField] ?? '—'
                      )}
                    </td>
                  )}
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={r.conductor_eligible}
                      disabled={!canWrite}
                      onChange={(e) => updateRow(r, 'conductor_eligible', e.target.checked)}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={r.vip_eligible}
                      disabled={!canWrite}
                      onChange={(e) => updateRow(r, 'vip_eligible', e.target.checked)}
                    />
                  </td>
                  {canWrite && (
                    <td className="px-3 py-2">
                      {r.conductor_eligible && (
                        <input
                          type="date"
                          value={pendingDates[r.member_id]?.conductorDate || ''}
                          onChange={(e) => setPending(r.member_id, 'conductorDate', e.target.value)}
                          className="rounded border border-border px-1 py-0.5 text-xs w-32"
                        />
                      )}
                    </td>
                  )}
                  {canWrite && (
                    <td className="px-3 py-2">
                      {r.vip_eligible && (
                        <input
                          type="date"
                          value={pendingDates[r.member_id]?.vipDate || ''}
                          onChange={(e) => setPending(r.member_id, 'vipDate', e.target.value)}
                          className="rounded border border-border px-1 py-0.5 text-xs w-32"
                        />
                      )}
                    </td>
                  )}
                  <td className="px-3 py-2 text-xs">
                    {(assignments[r.member_id] || []).length === 0 ? (
                      <span className="text-muted">—</span>
                    ) : (
                      assignments[r.member_id].map((a, idx) => (
                        <span key={idx} className="block text-text">{a.role} · {shortDate(a.date)}</span>
                      ))
                    )}
                  </td>
                  <td className="px-3 py-2 text-muted text-xs">
                    {canWrite ? (
                      <input
                        defaultValue={r.notes || ''}
                        onBlur={(e) => updateRow(r, 'notes', e.target.value || null)}
                        className="w-32 rounded border border-border px-1 py-0.5 text-xs"
                      />
                    ) : (
                      r.notes || '—'
                    )}
                  </td>
                  {canWrite && (
                    <td className="px-3 py-2">
                      <button onClick={() => deleteRow(r)} className="text-danger text-xs hover:underline">
                        Remove
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-3 py-6 text-center text-muted">No entries yet for this period.</td>
                </tr>
              )}
            </tbody>
          </table>

          {canWrite && (
            <div className="p-3 border-t border-border flex gap-2 items-center flex-wrap">
              <input
                list={`members-${config.table}`}
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddByName()}
                placeholder="Type a member name to add"
                className="rounded-lg border border-border px-2 py-1.5 text-sm w-56"
              />
              <datalist id={`members-${config.table}`}>
                {availableMembers.map((m) => <option key={m.id} value={m.player_name} />)}
              </datalist>
              <button
                onClick={handleAddByName}
                className="rounded-lg bg-amber text-white text-sm font-medium px-4 py-1.5 hover:opacity-90"
              >
                + Add
              </button>
              <span className="text-xs text-muted">{availableMembers.length} not yet added this period</span>
            </div>
          )}

          {canWrite && (
            <div className="p-3 border-t border-border">
              <button
                onClick={handleConfirmAssignments}
                disabled={confirming}
                className="rounded-lg bg-amber text-white text-sm font-medium px-4 py-1.5 hover:opacity-90 disabled:opacity-60"
              >
                {confirming ? 'Confirming…' : 'Confirm assignments (awards points)'}
              </button>
              <p className="text-xs text-muted mt-1">
                Set a Conductor and/or VIP date per row above, then confirm — Conductor earns 2pts, VIP earns 1pt.
                VIP is optional; some days only have a Conductor.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}