import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatDateDay, addDays } from '../lib/dates'
import { formatPower } from '../lib/format'

// Only reasons for NOT playing — "Played" is its own checkbox now, not a result option.
const ABSENCE_LABEL = {
  non_notified: 'Non-notified',
  excused: 'Excused',
  quota_excluded: 'Quota excluded',
  cancelled: 'Cancelled',
}

const RESULT_STYLE = {
  played: { bg: '#33b58722', text: '#0f6e56' },
  non_notified: { bg: '#e2504f22', text: '#791f1f' },
  excused: { bg: '#f0a63c22', text: '#854f0b' },
  quota_excluded: { bg: '#2e9bd622', text: '#0c447c' },
  walk_in: { bg: '#7a6fd122', text: '#4a3f96' },
  joined_late: { bg: '#7c8a9722', text: '#5f5e5a' },
  left_early: { bg: '#7c8a9722', text: '#5f5e5a' },
  cancelled: { bg: '#7c8a9722', text: '#5f5e5a' },
  not_applicable: { bg: '#7c8a9722', text: '#5f5e5a' },
  waiting: { bg: '#7a6fd122', text: '#4a3f96' },
}

export default function Events() {
  const { profile, can } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const canView = isAdmin || profile?.role === 'r5' || can('events', 'view')
  const canWrite = isAdmin || profile?.role === 'r5' || can('events', 'edit')

  const [alliances, setAlliances] = useState([])
  const [allianceId, setAllianceId] = useState('')
  const [members, setMembers] = useState([])
  const [sessions, setSessions] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [showNewSession, setShowNewSession] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => { loadInit() }, [])
  useEffect(() => { if (allianceId) loadSessions() }, [allianceId])

  async function loadInit() {
    const [{ data: allianceData }, { data: memberData }] = await Promise.all([
      supabase.from('alliances').select('*').order('name'),
      supabase.from('members').select('id, player_name, alliance_id, status').eq('status', 'active'),
    ])
    setAlliances(allianceData ?? [])
    setMembers(memberData ?? [])
    setAllianceId(profile?.alliance_id || allianceData?.[0]?.id || '')
    setLoading(false)
  }

  async function loadSessions() {
    const { data } = await supabase
      .from('event_sessions')
      .select('*')
      .eq('alliance_id', allianceId)
      .order('event_date', { ascending: false })
    setSessions(data ?? [])
    if (data?.length && !data.some((s) => s.id === selectedId)) setSelectedId(data[0].id)
    if (!data?.length) setSelectedId('')
  }

  const eventTypeOptions = [...new Set(sessions.map((s) => s.event_type))]
  const selectedSession = sessions.find((s) => s.id === selectedId)

  if (loading) return <div className="text-muted text-sm">Loading…</div>

  if (!canView) {
    return (
      <div>
        <h1 className="text-xl font-semibold text-text mb-4">⚔️ Events</h1>
        <div className="bg-panel border border-border rounded-2xl p-6 text-muted text-sm">
          You don't have access to this module yet. Ask your administrator to grant it.
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-xl font-semibold text-text">⚔️ Events</h1>
        {canWrite && (
          <button
            onClick={() => setShowNewSession(true)}
            className="rounded-lg bg-amber text-white text-sm font-medium px-4 py-1.5 hover:opacity-90"
          >
            + New event session
          </button>
        )}
      </div>

      <select
        value={allianceId}
        onChange={(e) => setAllianceId(e.target.value)}
        className="mb-4 rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
      >
        {alliances.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>

      <div className="grid md:grid-cols-[200px_1fr] gap-4">
        <div className="bg-panel border border-border rounded-2xl p-3 self-start">
          <div className="text-xs text-muted mb-2">Sessions</div>
          <div className="space-y-1">
            {sessions.map((s) => (
              <button
                key={s.id}
                onClick={() => setSelectedId(s.id)}
                className={`w-full text-left rounded-lg px-3 py-2 ${
                  selectedId === s.id ? 'bg-amber text-white' : 'border border-border text-text hover:bg-hover'
                }`}
              >
                <div className="text-sm font-medium">{s.event_type}</div>
                <div className={`text-xs ${selectedId === s.id ? 'opacity-90' : 'text-muted'}`}>
                  {formatDateDay(s.event_date)} · Team {s.team}
                </div>
              </button>
            ))}
            {sessions.length === 0 && <p className="text-xs text-muted">No sessions yet.</p>}
          </div>
        </div>

        {selectedSession ? (
          <SessionDetail
            session={selectedSession}
            members={members.filter((m) => m.alliance_id === allianceId)}
            canWrite={canWrite}
            profile={profile}
            allSessions={sessions}
            onSessionChange={loadSessions}
            onSelectSession={setSelectedId}
          />
        ) : (
          <div className="bg-panel border border-border rounded-2xl p-6 text-muted text-sm">
            {canWrite ? 'Create a session to get started.' : 'No sessions yet for this alliance.'}
          </div>
        )}
      </div>

      {showNewSession && (
        <NewSessionModal
          allianceId={allianceId}
          eventTypeOptions={eventTypeOptions}
          profile={profile}
          onClose={() => setShowNewSession(false)}
          onCreated={(id) => { setShowNewSession(false); loadSessions(); setSelectedId(id) }}
        />
      )}
    </div>
  )
}

function NewSessionModal({ allianceId, eventTypeOptions, profile, onClose, onCreated }) {
  const [eventType, setEventType] = useState('')
  const [team, setTeam] = useState('A')
  const [eventDate, setEventDate] = useState(new Date().toISOString().slice(0, 10))
  const [startTime, setStartTime] = useState('20:00')
  const [mainSlots, setMainSlots] = useState('20')
  const [subSlots, setSubSlots] = useState('10')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    const { data, error } = await supabase
      .from('event_sessions')
      .insert({
        alliance_id: allianceId,
        event_type: eventType,
        team,
        event_date: eventDate,
        start_time: startTime || null,
        main_slots: Number(mainSlots) || 0,
        sub_slots: Number(subSlots) || 0,
        status: 'draft',
        created_by: profile?.id,
      })
      .select()
      .single()
    setSaving(false)
    if (error) { setError(error.message); return }
    onCreated(data.id)
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
      <div className="bg-panel rounded-2xl p-6 w-full max-w-sm">
        <h2 className="text-lg font-semibold text-text mb-4">New event session</h2>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            required
            list="event-type-options"
            value={eventType}
            onChange={(e) => setEventType(e.target.value)}
            placeholder="Event type, e.g. Desert Storm"
            className="w-full rounded-lg border border-border px-3 py-2 text-sm"
          />
          <datalist id="event-type-options">
            {eventTypeOptions.map((t) => <option key={t} value={t} />)}
          </datalist>
          <select value={team} onChange={(e) => setTeam(e.target.value)} className="w-full rounded-lg border border-border px-3 py-2 text-sm">
            <option value="A">Team A</option>
            <option value="B">Team B</option>
          </select>
          <div className="flex gap-2">
            <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="flex-1 rounded-lg border border-border px-3 py-2 text-sm" />
            <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="flex-1 rounded-lg border border-border px-3 py-2 text-sm" />
          </div>
          <div className="flex gap-2">
            <input type="number" value={mainSlots} onChange={(e) => setMainSlots(e.target.value)} placeholder="Main slots" className="flex-1 rounded-lg border border-border px-3 py-2 text-sm" />
            <input type="number" value={subSlots} onChange={(e) => setSubSlots(e.target.value)} placeholder="Substitute slots" className="flex-1 rounded-lg border border-border px-3 py-2 text-sm" />
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-border py-2 text-sm text-text">Cancel</button>
            <button type="submit" disabled={saving} className="flex-1 rounded-lg bg-amber text-white py-2 text-sm font-medium disabled:opacity-60">
              {saving ? 'Creating…' : 'Create session'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

const STATUS_LABEL = {
  draft: 'Draft',
  registration_open: 'Registration open',
  registration_closed: 'Registration closed',
  team_confirmed: 'Team confirmed',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

function SessionDetail({ session, members, canWrite, profile, allSessions, onSessionChange, onSelectSession }) {
  const [regs, setRegs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [addName, setAddName] = useState('')
  const [addType, setAddType] = useState('main')
  const [showDuplicate, setShowDuplicate] = useState(false)

  useEffect(() => { loadRegs() }, [session.id])

  async function loadRegs() {
    setLoading(true)
    const { data } = await supabase
      .from('event_registrations')
      .select('*, members(player_name, first_squad_power, hero_power)')
      .eq('session_id', session.id)
    setRegs(data ?? [])
    setLoading(false)
  }

  const mainCount = regs.filter((r) => r.registered && r.registration_type === 'main').length
  const subCount = regs.filter((r) => r.registered && r.registration_type === 'substitute').length
  const registeredWithPower = regs.filter((r) => r.registered && r.registration_type && r.members?.first_squad_power != null)
  const totalSquadPower = registeredWithPower.reduce((sum, r) => sum + r.members.first_squad_power, 0)
  const avgSquadPower = registeredWithPower.length ? totalSquadPower / registeredWithPower.length : null

  const registeredWithHeroPower = regs.filter((r) => r.registered && r.registration_type && r.members?.hero_power != null)
  const totalHeroPower = registeredWithHeroPower.reduce((sum, r) => sum + r.members.hero_power, 0)
  const avgHeroPower = registeredWithHeroPower.length ? totalHeroPower / registeredWithHeroPower.length : null
  const outcomeCounts = useMemo(() => {
    const c = { played: 0, quota_excluded: 0, non_notified: 0, excused: 0, waiting: 0 }
    c.played = regs.filter((r) => r.played).length
    regs.forEach((r) => { if (r.result && c[r.result] !== undefined && r.result !== 'played') c[r.result]++ })
    c.waiting = regs.filter((r) => r.registered && !r.registration_type && !r.result).length
    return c
  }, [regs])

  // Priority carryover: quota-excluded from the immediately preceding
  // session of the same event type + team, per spec 7.2.
  const [priorityNames, setPriorityNames] = useState([])
  useEffect(() => { loadPriority() }, [session.id, allSessions])

  async function loadPriority() {
    const prior = allSessions
      .filter((s) => s.event_type === session.event_type && s.team === session.team && s.event_date < session.event_date)
      .sort((a, b) => (a.event_date < b.event_date ? 1 : -1))[0]
    if (!prior) { setPriorityNames([]); return }
    const { data } = await supabase
      .from('event_registrations')
      .select('registration_type, result, members(player_name)')
      .eq('session_id', prior.id)
      .eq('registered', true)
    const list = (data || [])
      .filter((r) => r.result === 'quota_excluded' || !r.registration_type)
      .map((r) => ({
        name: r.members?.player_name,
        reason: r.result === 'quota_excluded' ? 'quota_excluded' : 'no_slot',
      }))
      .filter((r) => r.name)
    setPriorityNames(list)
  }

  const registeredIds = new Set(regs.map((r) => r.member_id))
  const availableMembers = members.filter((m) => !registeredIds.has(m.id))

  async function handleAdd() {
    const match = availableMembers.find((m) => m.player_name.toLowerCase() === addName.trim().toLowerCase())
    if (!match) { setError(`No available member named "${addName}".`); return }
    setError('')
    const { data, error } = await supabase
      .from('event_registrations')
      .insert({ session_id: session.id, member_id: match.id, registration_type: addType, registered_by: profile?.id })
      .select('*, members(player_name, first_squad_power, hero_power)')
      .single()
    if (error) { setError(error.message); return }
    setRegs((prev) => [...prev, data])
    setAddName('')
  }

  async function updateReg(reg, field, value) {
    const { error } = await supabase.from('event_registrations').update({ [field]: value }).eq('id', reg.id)
    if (error) { setError(error.message); return }
    setRegs((prev) => prev.map((r) => (r.id === reg.id ? { ...r, [field]: value } : r)))
  }

  async function removeReg(reg) {
    if (!window.confirm(`Remove ${reg.members?.player_name} from this session?`)) return
    const { error } = await supabase.from('event_registrations').delete().eq('id', reg.id)
    if (error) { setError(error.message); return }
    setRegs((prev) => prev.filter((r) => r.id !== reg.id))
  }

  async function updateSessionField(field, value) {
    const { error } = await supabase.from('event_sessions').update({ [field]: value }).eq('id', session.id)
    if (error) { setError(error.message); return }
    onSessionChange()
  }

  return (
    <div>
      <div className="bg-panel border border-border rounded-2xl p-4 mb-3">
        <div className="flex justify-between items-start mb-3">
          <div>
            <div className="text-base font-semibold text-text">{session.event_type} · Team {session.team}</div>
            <div className="text-xs text-muted">
              {formatDateDay(session.event_date)}{session.start_time ? ` · ${session.start_time.slice(0, 5)}` : ''} ·{' '}
              {regs.length} registered · {session.main_slots} Main / {session.sub_slots} Substitute slots
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canWrite && (
              <button
                onClick={() => setShowDuplicate(true)}
                className="text-xs rounded-lg border border-border px-2.5 py-1 text-text hover:bg-hover"
              >
                Duplicate → next session
              </button>
            )}
            {canWrite ? (
              <select
                value={session.status}
                onChange={(e) => updateSessionField('status', e.target.value)}
                className="text-xs rounded-full px-2 py-1 border border-border"
              >
                {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            ) : (
              <span className="text-xs px-2 py-1 rounded-full bg-hover text-muted">{STATUS_LABEL[session.status]}</span>
            )}
          </div>
        </div>

        <div className="flex gap-6 mb-3">
          <div>
            <div className="text-xs text-muted mb-1">Main ({session.main_slots} slots)</div>
            <div className="text-base font-semibold text-text">{mainCount} <span className="text-xs font-normal text-muted">/ {session.main_slots} filled</span></div>
            <div className="h-1.5 bg-hover rounded-full mt-1 w-28 overflow-hidden">
              <div className="h-full bg-success" style={{ width: `${Math.min(100, (mainCount / (session.main_slots || 1)) * 100)}%` }} />
            </div>
          </div>
          <div>
            <div className="text-xs text-muted mb-1">Substitute ({session.sub_slots} slots)</div>
            <div className="text-base font-semibold text-text">{subCount} <span className="text-xs font-normal text-muted">/ {session.sub_slots} filled</span></div>
            <div className="h-1.5 bg-hover rounded-full mt-1 w-28 overflow-hidden">
              <div className="h-full" style={{ width: `${Math.min(100, (subCount / (session.sub_slots || 1)) * 100)}%`, background: '#f0a63c' }} />
            </div>
          </div>
          <div>
            <div className="text-xs text-muted mb-1">Total 1st squad power</div>
            <div className="text-base font-semibold text-text">{formatPower(totalSquadPower)}</div>
          </div>
          <div>
            <div className="text-xs text-muted mb-1">Avg 1st squad power</div>
            <div className="text-base font-semibold text-text">{formatPower(avgSquadPower)}</div>
            <div className="text-xs text-muted">{registeredWithPower.length} confirmed</div>
          </div>
          <div>
            <div className="text-xs text-muted mb-1">Total hero power</div>
            <div className="text-base font-semibold text-text">{formatPower(totalHeroPower)}</div>
          </div>
          <div>
            <div className="text-xs text-muted mb-1">Avg hero power</div>
            <div className="text-base font-semibold text-text">{formatPower(avgHeroPower)}</div>
            <div className="text-xs text-muted">{registeredWithHeroPower.length} confirmed</div>
          </div>
        </div>

        <div className="border-t border-border pt-3">
          <div className="text-xs font-medium text-text mb-2">Outcome breakdown</div>
          <div className="grid grid-cols-3 gap-2">
            {[
              ['played', 'Played'], ['quota_excluded', 'Quota excluded'],
              ['non_notified', 'Non-notified'], ['excused', 'Excused'],
              ['waiting', 'Waiting for slot'],
            ].map(([key, label]) => (
              <div key={key} className="flex justify-between rounded-lg px-2.5 py-1.5" style={{ background: (RESULT_STYLE[key] || {}).bg }}>
                <span className="text-xs" style={{ color: (RESULT_STYLE[key] || {}).text }}>{label}</span>
                <span className="text-sm font-semibold" style={{ color: (RESULT_STYLE[key] || {}).text }}>{outcomeCounts[key]}</span>
              </div>
            ))}
          </div>
        </div>

        {priorityNames.length > 0 && (
          <div className="border-t border-border pt-3 mt-3">
            <div className="text-xs font-medium text-text mb-1">Priority for this occurrence</div>
            <p className="text-xs text-muted mb-2">Registered but not selected last time — prioritize these first.</p>
            <div className="flex flex-wrap gap-1.5">
              {priorityNames.map((p) => (
                <span
                  key={p.name}
                  className="text-xs px-2 py-1 rounded-full"
                  style={
                    p.reason === 'quota_excluded'
                      ? { background: '#2e9bd622', color: '#0c447c' }
                      : { background: '#7a6fd122', color: '#4a3f96' }
                  }
                >
                  {p.name} {p.reason === 'quota_excluded' ? '(quota excluded)' : '(no slot)'}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="bg-panel border border-border rounded-2xl p-4">
        <div className="text-sm font-semibold text-text mb-3">Registration</div>

        {error && (
          <p className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2 mb-3">{error}</p>
        )}

        {loading ? (
          <div className="text-muted text-sm">Loading…</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-bg text-muted text-left">
                  <th className="px-3 py-2 font-medium">Player</th>
                  <th className="px-3 py-2 font-medium text-center">Main</th>
                  <th className="px-3 py-2 font-medium text-center">Substitute</th>
                  <th className="px-3 py-2 font-medium text-center">Register?</th>
                  <th className="px-3 py-2 font-medium text-center">Select?</th>
                  <th className="px-3 py-2 font-medium text-center">Played?</th>
                  <th className="px-3 py-2 font-medium">Absence reason</th>
                  {canWrite && <th className="px-3 py-2 font-medium"></th>}
                </tr>
              </thead>
              <tbody>
                {regs.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="px-3 py-2 font-medium text-text">
                      {r.members?.player_name || 'Unknown'}
                      <span className="ml-2 text-xs font-normal text-muted">
                        {formatPower(r.members?.first_squad_power)}/{formatPower(r.members?.hero_power)}
                      </span>
                      {r.registered && !r.registration_type && (
                        <span
                          className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full align-middle"
                          style={{ background: '#2e9bd622', color: '#0c447c' }}
                        >
                          Waiting for slot
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={r.registration_type === 'main'}
                        disabled={!canWrite}
                        onChange={() => updateReg(r, 'registration_type', r.registration_type === 'main' ? null : 'main')}
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={r.registration_type === 'substitute'}
                        disabled={!canWrite}
                        onChange={() => updateReg(r, 'registration_type', r.registration_type === 'substitute' ? null : 'substitute')}
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={r.registered}
                        disabled={!canWrite}
                        onChange={(e) => updateReg(r, 'registered', e.target.checked)}
                        title="Uncheck if they withdrew — keeps their record instead of deleting it"
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={r.selected}
                        disabled={!canWrite}
                        onChange={(e) => updateReg(r, 'selected', e.target.checked)}
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={r.played}
                        disabled={!canWrite}
                        onChange={(e) => updateReg(r, 'played', e.target.checked)}
                      />
                    </td>
                    <td className="px-3 py-2">
                      {r.played ? (
                        <span className="text-muted text-xs">—</span>
                      ) : canWrite ? (
                        <select
                          value={r.result || ''}
                          onChange={(e) => updateReg(r, 'result', e.target.value || null)}
                          className="text-xs rounded-full px-2 py-0.5"
                          style={{ background: (RESULT_STYLE[r.result] || {}).bg, color: (RESULT_STYLE[r.result] || {}).text }}
                        >
                          <option value="">—</option>
                          {Object.entries(ABSENCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                      ) : r.result ? (
                        <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: (RESULT_STYLE[r.result] || {}).bg, color: (RESULT_STYLE[r.result] || {}).text }}>
                          {ABSENCE_LABEL[r.result]}
                        </span>
                      ) : '—'}
                    </td>
                    {canWrite && (
                      <td className="px-3 py-2">
                        <button onClick={() => removeReg(r)} className="text-danger text-xs hover:underline">Remove</button>
                      </td>
                    )}
                  </tr>
                ))}
                {regs.length === 0 && (
                  <tr><td colSpan={8} className="px-3 py-6 text-center text-muted">No registrations yet.</td></tr>
                )}
              </tbody>
            </table>

            {canWrite && (
              <div className="flex gap-2 items-center flex-wrap mt-3 pt-3 border-t border-border">
                <input
                  list="member-add-options"
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
                  placeholder="Type a member name to add"
                  className="rounded-lg border border-border px-2 py-1.5 text-sm w-56"
                />
                <datalist id="member-add-options">
                  {availableMembers.map((m) => <option key={m.id} value={m.player_name} />)}
                </datalist>
                <select value={addType} onChange={(e) => setAddType(e.target.value)} className="rounded-lg border border-border px-2 py-1.5 text-sm">
                  <option value="main">Main</option>
                  <option value="substitute">Substitute</option>
                </select>
                <button onClick={handleAdd} className="rounded-lg bg-amber text-white text-sm font-medium px-4 py-1.5 hover:opacity-90">+ Add</button>
              </div>
            )}
          </div>
        )}
      </div>

      {showDuplicate && (
        <DuplicateSessionModal
          session={session}
          regs={regs}
          profile={profile}
          onClose={() => setShowDuplicate(false)}
          onCreated={(newId) => {
            setShowDuplicate(false)
            onSessionChange()
            onSelectSession(newId)
          }}
        />
      )}
    </div>
  )
}

function DuplicateSessionModal({ session, regs, profile, onClose, onCreated }) {
  const [eventDate, setEventDate] = useState(addDays(session.event_date, 7))
  const [startTime, setStartTime] = useState(session.start_time ? session.start_time.slice(0, 5) : '20:00')
  const [mainSlots, setMainSlots] = useState(String(session.main_slots))
  const [subSlots, setSubSlots] = useState(String(session.sub_slots))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const carryCount = regs.filter((r) => r.registered).length

  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')

    const { data: newSession, error: sessionErr } = await supabase
      .from('event_sessions')
      .insert({
        alliance_id: session.alliance_id,
        event_type: session.event_type,
        team: session.team,
        event_date: eventDate,
        start_time: startTime || null,
        main_slots: Number(mainSlots) || 0,
        sub_slots: Number(subSlots) || 0,
        status: 'draft',
        created_by: profile?.id,
      })
      .select()
      .single()

    if (sessionErr) { setError(sessionErr.message); setSaving(false); return }

    // Carry over everyone who was registered last time, same Main/Substitute
    // placement — Selected/Played/Absence reason reset since those are
    // specific to the new occurrence. The old session's data is untouched.
    const carried = regs
      .filter((r) => r.registered)
      .map((r) => ({
        session_id: newSession.id,
        member_id: r.member_id,
        registration_type: r.registration_type,
        registered: true,
        registered_by: profile?.id,
      }))

    if (carried.length) {
      const { error: regErr } = await supabase.from('event_registrations').insert(carried)
      if (regErr) { setError(regErr.message); setSaving(false); return }
    }

    setSaving(false)
    onCreated(newSession.id)
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
      <div className="bg-panel rounded-2xl p-6 w-full max-w-sm">
        <h2 className="text-lg font-semibold text-text mb-1">Duplicate to next session</h2>
        <p className="text-sm text-muted mb-4">
          Creates a new {session.event_type} · Team {session.team} session and carries over all{' '}
          {carryCount} currently-registered players (same Main/Substitute placement). Their
          Selected/Played/Absence status resets for the new occurrence — this session's record
          stays exactly as-is.
        </p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex gap-2">
            <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="flex-1 rounded-lg border border-border px-3 py-2 text-sm" />
            <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="flex-1 rounded-lg border border-border px-3 py-2 text-sm" />
          </div>
          <div className="flex gap-2">
            <input type="number" value={mainSlots} onChange={(e) => setMainSlots(e.target.value)} placeholder="Main slots" className="flex-1 rounded-lg border border-border px-3 py-2 text-sm" />
            <input type="number" value={subSlots} onChange={(e) => setSubSlots(e.target.value)} placeholder="Substitute slots" className="flex-1 rounded-lg border border-border px-3 py-2 text-sm" />
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-border py-2 text-sm text-text">Cancel</button>
            <button type="submit" disabled={saving} className="flex-1 rounded-lg bg-amber text-white py-2 text-sm font-medium disabled:opacity-60">
              {saving ? 'Creating…' : 'Create & carry over'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}