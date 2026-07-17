import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatDateDay } from '../lib/dates'
import { getBattlefieldLayout } from '../lib/battlefieldLayouts'
import useBattlefieldData from '../lib/useBattlefieldData'
import BattlefieldMap from '../components/BattlefieldMap'
import BattlefieldPool from '../components/BattlefieldPool'
import BattlefieldRoster from '../components/BattlefieldRoster'

export default function Battlefield() {
  const { profile, can } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const canView = isAdmin || profile?.role === 'r5' || can('battlefield', 'view')
  const canWrite = isAdmin || profile?.role === 'r5' || can('battlefield', 'edit')

  const [alliances, setAlliances] = useState([])
  const [allianceId, setAllianceId] = useState('')
  const [members, setMembers] = useState([])
  const [sessions, setSessions] = useState([])
  const [selectedGroupKey, setSelectedGroupKey] = useState('')
  const [activeMapTeam, setActiveMapTeam] = useState('A')
  const [selected, setSelected] = useState(null)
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
  }

  // Only sessions whose event type has a configured map layout, grouped
  // by event type + date so Team A and Team B of the same occurrence
  // show up as one entry.
  const groups = Object.values(
    sessions
      .filter((s) => getBattlefieldLayout(s.event_type))
      .reduce((acc, s) => {
        const key = `${s.event_type}||${s.event_date}`
        if (!acc[key]) acc[key] = { key, eventType: s.event_type, eventDate: s.event_date, sessionsByTeam: {} }
        acc[key].sessionsByTeam[s.team] = s
        return acc
      }, {})
  ).sort((a, b) => (a.eventDate < b.eventDate ? 1 : -1))

  useEffect(() => {
    if (groups.length && !groups.some((g) => g.key === selectedGroupKey)) {
      setSelectedGroupKey(groups[0].key)
    }
    if (!groups.length) setSelectedGroupKey('')
  }, [sessions])

  const selectedGroup = groups.find((g) => g.key === selectedGroupKey)
  const teams = selectedGroup ? Object.keys(selectedGroup.sessionsByTeam).sort() : []
  const teamASession = selectedGroup?.sessionsByTeam.A
  const teamBSession = selectedGroup?.sessionsByTeam.B
  const layout = selectedGroup ? getBattlefieldLayout(selectedGroup.eventType) : null

  // Hooks always run — pass undefined session id when that team has no
  // session, the hook is a no-op in that case.
  const bfA = useBattlefieldData(teamASession?.id, 'A')
  const bfB = useBattlefieldData(teamBSession?.id, 'B')

  useEffect(() => {
    if (teams.length && !teams.includes(activeMapTeam)) setActiveMapTeam(teams[0])
    setSelected(null)
  }, [selectedGroupKey])

  const activeBf = activeMapTeam === 'A' ? bfA : bfB

  // Most recent earlier session with the same event type + team — the
  // "previous occurrence" to duplicate placements from.
  const previousSession = sessions
    .filter((s) => s.event_type === selectedGroup?.eventType && s.team === activeMapTeam && s.event_date < selectedGroup?.eventDate)
    .sort((a, b) => (a.event_date < b.event_date ? 1 : -1))[0]

  async function handleDuplicatePrevious() {
    if (!previousSession) return
    await activeBf.syncFromRegistrations()
    await activeBf.duplicateFromPrevious(previousSession.id)
  }

  const dataByTeam = {}
  if (teamASession) dataByTeam.A = { assignments: bfA.boardAssignments, freeSlots: bfA.freeSlots }
  if (teamBSession) dataByTeam.B = { assignments: bfB.boardAssignments, freeSlots: bfB.freeSlots }

  function handlePositionClick(positionNo) {
    if (!canWrite) return
    if (selected) {
      activeBf.assignToPosition(selected.assignmentId, positionNo, selected.role)
      setSelected(null)
      return
    }
    // Nothing selected and the position is occupied — clear everyone
    // off it (main/switch/sub back to pool, free slot unplaced).
    const occupants = activeBf.boardAssignments.filter((a) => a.position_no === positionNo)
    occupants.forEach((a) => activeBf.unassignFromPosition(a.id))
    const freeHere = activeBf.freeSlots.find((f) => f.position_no === positionNo)
    if (freeHere) activeBf.moveFreeSlot(freeHere.id, null)
  }

  function handleAssignDrop(positionNo, payload) {
    if (!canWrite || !payload) return
    if (payload.freeSlotId) {
      activeBf.moveFreeSlot(payload.freeSlotId, positionNo)
    } else if (payload.assignmentId) {
      activeBf.assignToPosition(payload.assignmentId, positionNo, payload.role)
    }
  }

  // Roster table drops: team comes from the cell itself, not from
  // whichever team's map is currently active. Role always comes from
  // wherever the member was dragged FROM (their pool, or an existing
  // assignment) — dropping onto position 7's Main row shouldn't
  // silently promote a Switch-eligible member to Main; that's a
  // separate deliberate action via "Mark switch-eligible" in the pool.
  // The only place the target row's role is used is dropping onto
  // Free (a real role conversion) or converting a Free member into a
  // Main/Switch/Sub assignment (they need SOME role, and the row
  // you dropped them on is the only signal for which one).
  function handleRosterDrop(team, positionNo, role, payload) {
    if (!canWrite || !payload) return
    const bf = team === 'A' ? bfA : bfB
    if (role === 'free') {
      if (payload.assignmentId) bf.convertAssignmentToFree(payload.assignmentId)
      return
    }
    if (payload.assignmentId) {
      bf.assignToPosition(payload.assignmentId, positionNo, payload.role)
    } else if (payload.freeSlotId) {
      bf.convertFreeToAssignment(payload.freeSlotId, positionNo, role)
    }
  }

  if (loading) return <div className="text-sm text-muted">Loading…</div>

  if (!canView) {
    return (
      <div>
        <h1 className="mb-4 text-xl font-semibold text-text">🗺️ Battlefield</h1>
        <div className="rounded-2xl border border-border bg-panel p-6 text-sm text-muted">
          You don't have access to this module yet. Ask your administrator to grant it.
        </div>
      </div>
    )
  }

  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold text-text">🗺️ Battlefield</h1>

      <select
        value={allianceId}
        onChange={(e) => setAllianceId(e.target.value)}
        className="mb-4 rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
      >
        {alliances.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>

      <div className="grid gap-4 md:grid-cols-[200px_1fr]">
        <div className="self-start rounded-2xl border border-border bg-panel p-3">
          <div className="mb-2 text-xs text-muted">Occurrences</div>
          <div className="space-y-1">
            {groups.map((g) => (
              <button
                key={g.key}
                onClick={() => setSelectedGroupKey(g.key)}
                className={`w-full rounded-lg px-3 py-2 text-left ${
                  selectedGroupKey === g.key ? 'bg-amber text-white' : 'border border-border text-text hover:bg-hover'
                }`}
              >
                <div className="text-sm font-medium">{g.eventType}</div>
                <div className={`text-xs ${selectedGroupKey === g.key ? 'opacity-90' : 'text-muted'}`}>
                  {formatDateDay(g.eventDate)} · {Object.keys(g.sessionsByTeam).sort().map((t) => `Team ${t}`).join(', ')}
                </div>
              </button>
            ))}
            {groups.length === 0 && (
              <p className="text-xs text-muted">No Battlefield-type sessions yet. Create one from Events with an event type that has a map layout configured.</p>
            )}
          </div>
        </div>

        {selectedGroup ? (
          <div className="space-y-3">
            {(bfA.error || bfB.error) && (
              <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
                {bfA.error || bfB.error}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 flex-wrap">
              {teams.length > 1 ? (
                <div className="flex gap-2">
                  {teams.map((t) => (
                    <button
                      key={t}
                      onClick={() => { setActiveMapTeam(t); setSelected(null) }}
                      className={`rounded-lg px-4 py-1.5 text-sm font-medium ${
                        activeMapTeam === t ? 'bg-amber text-white' : 'border border-border text-text hover:bg-hover'
                      }`}
                    >
                      Team {t}
                    </button>
                  ))}
                </div>
              ) : <div />}

              {canWrite && previousSession && (
                <button
                  onClick={handleDuplicatePrevious}
                  className="text-xs text-sky hover:underline"
                  title={`Copies placements from ${formatDateDay(previousSession.event_date)} onto matching registered members here`}
                >
                  Duplicate from {formatDateDay(previousSession.event_date)}
                </button>
              )}
            </div>

            <div className="grid gap-3 lg:grid-cols-[480px_1fr]">
              <div className="space-y-3">
                <div className="rounded-2xl border border-border bg-panel p-3">
                  <BattlefieldMap
                    layout={layout}
                    onPositionClick={handlePositionClick}
                    onAssignDrop={handleAssignDrop}
                  />
                </div>
                {canWrite && (
                  <div className="rounded-2xl border border-border bg-panel p-3">
                    <BattlefieldPool
                      bf={activeBf}
                      members={members.filter((m) => m.alliance_id === allianceId)}
                      selected={selected}
                      onSelect={setSelected}
                    />
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-border bg-panel p-3">
                <div className="mb-3 text-sm font-semibold text-text">Roster</div>
                <BattlefieldRoster
                  layout={layout}
                  teams={teams}
                  dataByTeam={dataByTeam}
                  onAssignDrop={handleRosterDrop}
                  canWrite={canWrite}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-border bg-panel p-6 text-sm text-muted">
            Select an occurrence to view its battlefield.
          </div>
        )}
      </div>
    </div>
  )
}
