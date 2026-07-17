import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatPower } from '../lib/format'
import { addDays, startOfWeekStr, startOfMonthStr, endOfMonthStr, todayStr, formatDateDay } from '../lib/dates'
import { ACTIVITY_STATUS_STYLE, computeActivityMap } from '../lib/activityStatus'

const GROUPS = ['R5', 'R4', 'R3', 'R2', 'R1']

const AVATAR_COLORS = [
  { bg: '#ff8a3d22', text: '#854f0b' },
  { bg: '#2e9bd622', text: '#0c447c' },
  { bg: '#7a6fd122', text: '#4a3f96' },
  { bg: '#33b58722', text: '#0f6e56' },
  { bg: '#e2504f22', text: '#791f1f' },
]

function initials(name) {
  const parts = (name || '?').trim().split(/\s+/)
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[1][0]).toUpperCase()
}

function avatarStyle(name) {
  const idx = (name || '').split('').reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length
  return AVATAR_COLORS[idx]
}

function Avatar({ name, size = 28 }) {
  const s = avatarStyle(name)
  return (
    <div
      style={{ width: size, height: size, background: s.bg, color: s.text, fontSize: size <= 24 ? 10 : 11 }}
      className="rounded-full flex items-center justify-center font-semibold shrink-0"
    >
      {initials(name)}
    </div>
  )
}

function ActivityBadge({ value }) {
  const s = ACTIVITY_STATUS_STYLE[value] || { bg: '#7c8a9722', text: '#5f5e5a' }
  return (
    <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: s.bg, color: s.text }}>
      {(value || 'insufficient_data').replaceAll('_', ' ')}
    </span>
  )
}

const QUICK_RANGES = {
  this_week: () => ({ from: startOfWeekStr(), to: addDays(startOfWeekStr(), 6) }),
  this_month: () => ({ from: startOfMonthStr(), to: endOfMonthStr() }),
  last_30: () => ({ from: addDays(todayStr(), -30), to: todayStr() }),
  all_time: () => ({ from: '2000-01-01', to: '2100-01-01' }),
}

export default function Dashboard() {
  const { profile } = useAuth()
  const [alliances, setAlliances] = useState([])
  const [allianceId, setAllianceId] = useState('')
  const [members, setMembers] = useState([])
  const [sessions, setSessions] = useState([])
  const [regs, setRegs] = useState([])
  const [points, setPoints] = useState([])
  const [allTimePoints, setAllTimePoints] = useState([])
  const [rankingMemberIds, setRankingMemberIds] = useState(new Set())
  const [prevActiveCount, setPrevActiveCount] = useState(null)
  const [todayConductor, setTodayConductor] = useState(null)
  const [quickRange, setQuickRange] = useState('this_month')
  const [rangeFrom, setRangeFrom] = useState(startOfMonthStr())
  const [rangeTo, setRangeTo] = useState(endOfMonthStr())
  const [loading, setLoading] = useState(true)
  const [sortField, setSortField] = useState('played')
  const [sortDir, setSortDir] = useState('asc')

  useEffect(() => { loadAlliances() }, [])
  useEffect(() => { if (allianceId) loadAllianceData() }, [allianceId])
  useEffect(() => { if (allianceId) loadPoints() }, [allianceId, rangeFrom, rangeTo])
  useEffect(() => { if (allianceId) loadAllTimePoints() }, [allianceId])
  useEffect(() => { if (allianceId) loadRankingActivity() }, [allianceId, rangeFrom, rangeTo])
  useEffect(() => { if (allianceId && regs.length >= 0) loadPreviousActivity() }, [allianceId, rangeFrom, rangeTo, regs])

  function applyQuickRange(key) {
    setQuickRange(key)
    const { from, to } = QUICK_RANGES[key]()
    setRangeFrom(from)
    setRangeTo(to)
  }

  async function loadAlliances() {
    const { data } = await supabase.from('alliances').select('*').order('name')
    setAlliances(data ?? [])
    setAllianceId(profile?.alliance_id || data?.[0]?.id || '')
  }

  async function loadAllianceData() {
    setLoading(true)
    const [
      { data: memberData },
      { data: sessionData },
      { data: regData },
      { data: conductorData },
    ] = await Promise.all([
      supabase.from('members').select('*').eq('alliance_id', allianceId).eq('status', 'active'),
      supabase.from('event_sessions').select('*').eq('alliance_id', allianceId).order('event_date', { ascending: false }),
      supabase
        .from('event_registrations')
        .select('*, members(player_name), event_sessions!inner(alliance_id, event_date)')
        .eq('event_sessions.alliance_id', allianceId),
      supabase
        .from('train_conductor_periods')
        .select('*, conductor:members!train_conductor_periods_conductor_member_id_fkey(player_name), vip:members!train_conductor_periods_vip_member_id_fkey(player_name)')
        .eq('alliance_id', allianceId)
        .eq('entry_date', todayStr())
        .maybeSingle(),
    ])
    setMembers(memberData ?? [])
    setSessions(sessionData ?? [])
    setRegs(regData ?? [])
    setTodayConductor(conductorData ?? null)
    setLoading(false)
  }

  async function loadPoints() {
    const { data } = await supabase
      .from('member_points')
      .select('member_id, points, members(player_name)')
      .eq('alliance_id', allianceId)
      .gte('entry_date', rangeFrom)
      .lte('entry_date', rangeTo)
    setPoints(data ?? [])
  }

  // Independent of the dashboard's selected range — Activity Status always
  // looks at a fixed rolling 28-day window, same as Members.jsx.
  async function loadAllTimePoints() {
    const { data } = await supabase
      .from('member_points')
      .select('member_id, points, entry_date')
      .eq('alliance_id', allianceId)
    setAllTimePoints(data ?? [])
  }

  // A ranking entry (donation or VS) is the raw "contribution" signal — the
  // actual score submission, not just the Conductor/VIP reward that can
  // follow from it.
  async function loadRankingActivity() {
    const [{ data: tech }, { data: vs }] = await Promise.all([
      supabase.from('tech_rankings').select('member_id').eq('alliance_id', allianceId).gte('entry_date', rangeFrom).lte('entry_date', rangeTo),
      supabase.from('vs_weekly_rankings').select('member_id').eq('alliance_id', allianceId).gte('entry_date', rangeFrom).lte('entry_date', rangeTo),
    ])
    const ids = new Set([...(tech || []).map((r) => r.member_id), ...(vs || []).map((r) => r.member_id)])
    setRankingMemberIds(ids)
  }

  // Compares against the equal-length period immediately before the
  // current range, to power the "+N vs last period" trend on the Active
  // members card.
  async function loadPreviousActivity() {
    const lengthDays = Math.round((new Date(rangeTo) - new Date(rangeFrom)) / 86400000) + 1
    const prevTo = addDays(rangeFrom, -1)
    const prevFrom = addDays(prevTo, -(lengthDays - 1))

    const [{ data: tech }, { data: vs }, { data: pts }] = await Promise.all([
      supabase.from('tech_rankings').select('member_id').eq('alliance_id', allianceId).gte('entry_date', prevFrom).lte('entry_date', prevTo),
      supabase.from('vs_weekly_rankings').select('member_id').eq('alliance_id', allianceId).gte('entry_date', prevFrom).lte('entry_date', prevTo),
      supabase.from('member_points').select('member_id').eq('alliance_id', allianceId).gte('entry_date', prevFrom).lte('entry_date', prevTo),
    ])
    const ids = new Set()
    regs.forEach((r) => {
      if (r.event_sessions.event_date < prevFrom || r.event_sessions.event_date > prevTo) return
      if (r.registered || r.played) ids.add(r.member_id)
    })
    ;(tech || []).forEach((r) => ids.add(r.member_id))
    ;(vs || []).forEach((r) => ids.add(r.member_id))
    ;(pts || []).forEach((r) => ids.add(r.member_id))
    const memberIdSet = new Set(members.map((m) => m.id))
    setPrevActiveCount([...ids].filter((id) => memberIdSet.has(id)).length)
  }

  const alliance = alliances.find((a) => a.id === allianceId)

  const groupCounts = useMemo(() => {
    const counts = {}
    GROUPS.forEach((g) => { counts[g] = 0 })
    members.forEach((m) => { if (counts[m.category] !== undefined) counts[m.category]++ })
    return counts
  }, [members])
  const maxGroupCount = Math.max(1, ...Object.values(groupCounts))

  const squadConfirmed = members.filter((m) => m.first_squad_power != null)
  const heroConfirmed = members.filter((m) => m.hero_power != null)
  const avgSquad = squadConfirmed.length ? squadConfirmed.reduce((s, m) => s + m.first_squad_power, 0) / squadConfirmed.length : null
  const avgHero = heroConfirmed.length ? heroConfirmed.reduce((s, m) => s + m.hero_power, 0) / heroConfirmed.length : null

  // "Active" means actually did something this range — registered, played,
  // or contributed via a ranking entry or Conductor/VIP points — not just
  // present on the roster. Intersected with the current active roster so
  // transferred-out members don't linger in the count.
  const currentMemberIds = useMemo(() => new Set(members.map((m) => m.id)), [members])
  const activeMemberIds = useMemo(() => {
    const ids = new Set()
    regs.forEach((r) => {
      if (r.event_sessions.event_date < rangeFrom || r.event_sessions.event_date > rangeTo) return
      if (r.registered || r.played) ids.add(r.member_id)
    })
    rankingMemberIds.forEach((id) => ids.add(id))
    points.forEach((p) => ids.add(p.member_id))
    return new Set([...ids].filter((id) => currentMemberIds.has(id)))
  }, [regs, rankingMemberIds, points, rangeFrom, rangeTo, currentMemberIds])

  const upcomingEvents = sessions.filter((s) => s.event_date >= todayStr()).sort((a, b) => (a.event_date > b.event_date ? 1 : -1)).slice(0, 5)

  const joinedThisRange = members.filter((m) => m.date_joined && m.date_joined >= rangeFrom && m.date_joined <= rangeTo).length
  const activeDelta = prevActiveCount === null ? null : activeMemberIds.size - prevActiveCount
  const availableSlots = Math.max(0, (alliance?.capacity || 0) - members.length)

  const summaryLine = alliance
    ? `${alliance.name} has ${members.length} members, ${activeMemberIds.size} active this range, ${availableSlots} slot${availableSlots === 1 ? '' : 's'} open, and ${
        todayConductor?.conductor?.player_name
          ? `${todayConductor.conductor.player_name} as today's Conductor${todayConductor.vip?.player_name ? ` with ${todayConductor.vip.player_name} as VIP` : ''}`
          : 'no Conductor assigned today'
      }.`
    : ''

  const attentionList = useMemo(() => {
    const tally = {}
    regs.forEach((r) => {
      if (r.result !== 'non_notified' && r.result !== 'quota_excluded') return
      const name = r.members?.player_name || 'Unknown'
      if (!tally[name]) tally[name] = { nonNotified: 0, quotaExcluded: 0 }
      if (r.result === 'non_notified') tally[name].nonNotified++
      if (r.result === 'quota_excluded') tally[name].quotaExcluded++
    })
    return Object.entries(tally)
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => (b.nonNotified + b.quotaExcluded) - (a.nonNotified + a.quotaExcluded))
      .slice(0, 6)
  }, [regs])

  const activityMap = useMemo(
    () => computeActivityMap({ members, eventRegistrations: regs, memberPoints: allTimePoints }),
    [members, regs, allTimePoints]
  )

  const activityRows = useMemo(() => {
    const inRange = regs.filter((r) => r.event_sessions.event_date >= rangeFrom && r.event_sessions.event_date <= rangeTo)
    const pointsByMember = {}
    points.forEach((p) => {
      const id = p.member_id
      if (!pointsByMember[id]) pointsByMember[id] = { name: p.members?.player_name || 'Unknown', total: 0 }
      pointsByMember[id].total += p.points
    })
    const byMember = {}
    inRange.forEach((r) => {
      const id = r.member_id
      const name = r.members?.player_name || 'Unknown'
      if (!byMember[id]) byMember[id] = { memberId: id, name, registered: 0, selected: 0, played: 0, nonNotified: 0 }
      byMember[id].registered++
      if (r.selected) byMember[id].selected++
      if (r.played) byMember[id].played++
      if (r.result === 'non_notified') byMember[id].nonNotified++
    })
    // Include members with only Conductor/VIP points but no registrations too.
    Object.keys(pointsByMember).forEach((id) => {
      if (!byMember[id]) byMember[id] = { memberId: id, name: pointsByMember[id].name, registered: 0, selected: 0, played: 0, nonNotified: 0 }
    })
    // Contribution pts = event participation score (register +1, play +1
    // more, unexcused no-show -1) plus Conductor/VIP points — same formula
    // that drives Activity Status.
    const rows = Object.values(byMember).map((r) => {
      const eventPoints = r.registered + r.played - r.nonNotified
      const conductorVipPoints = pointsByMember[r.memberId]?.total || 0
      return { ...r, points: eventPoints + conductorVipPoints }
    })
    rows.sort((a, b) => {
      const av = a[sortField], bv = b[sortField]
      return sortDir === 'asc' ? av - bv : bv - av
    })
    return rows
  }, [regs, points, rangeFrom, rangeTo, sortField, sortDir])

  function toggleSort(field) {
    if (sortField === field) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortField(field); setSortDir('asc') }
  }

  if (loading) return <div className="text-muted text-sm">Loading…</div>

  return (
    <div>
      <h1 className="text-xl font-semibold text-text mb-1">🏠 Dashboard</h1>
      {summaryLine && <p className="text-sm text-muted mb-4">{summaryLine}</p>}

      <select
        value={allianceId}
        onChange={(e) => setAllianceId(e.target.value)}
        className="mb-4 rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
      >
        {alliances.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>

      <div className="flex gap-2 items-center flex-wrap mb-4">
        <span className="text-xs text-muted">Activity range:</span>
        <select
          value={quickRange}
          onChange={(e) => applyQuickRange(e.target.value)}
          className="rounded-lg border border-border bg-panel px-2 py-1 text-xs text-text"
        >
          <option value="this_week">This week</option>
          <option value="this_month">This month</option>
          <option value="last_30">Last 30 days</option>
          <option value="all_time">All time</option>
          <option value="custom">Custom</option>
        </select>
        <input type="date" value={rangeFrom} onChange={(e) => { setRangeFrom(e.target.value); setQuickRange('custom') }} className="rounded-lg border border-border bg-panel px-2 py-1 text-xs text-text" />
        <span className="text-xs text-muted">to</span>
        <input type="date" value={rangeTo} onChange={(e) => { setRangeTo(e.target.value); setQuickRange('custom') }} className="rounded-lg border border-border bg-panel px-2 py-1 text-xs text-text" />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
        <div className="bg-panel rounded-2xl p-3" style={{ borderLeft: '3px solid #ff8a3d' }}>
          <div className="text-xs text-muted">👥 Members in alliance</div>
          <div className="text-xl font-semibold text-text">{members.length}</div>
          <div className="text-xs mt-0.5" style={{ color: joinedThisRange > 0 ? '#33b587' : undefined }}>
            {joinedThisRange > 0 ? `▲ +${joinedThisRange} joined this range` : 'No new joins this range'}
          </div>
        </div>
        <div className="bg-panel rounded-2xl p-3" style={{ borderLeft: '3px solid #33b587' }}>
          <div className="text-xs text-muted">✅ Active members</div>
          <div className="text-xl font-semibold text-text">
            {activeMemberIds.size}
            <span className="text-xs font-normal text-muted"> / {members.length}</span>
          </div>
          <div className="text-xs mt-0.5" style={{ color: activeDelta > 0 ? '#33b587' : activeDelta < 0 ? '#e2504f' : undefined }}>
            {activeDelta === null ? 'registered, played, or contributed' : activeDelta === 0 ? 'Same as last period' : `${activeDelta > 0 ? '▲' : '▼'} ${Math.abs(activeDelta)} vs last period`}
          </div>
        </div>
        <div className="bg-panel rounded-2xl p-3" style={{ borderLeft: '3px solid #2e9bd6' }}>
          <div className="text-xs text-muted">⚔️ Avg squad power</div>
          <div className="text-xl font-semibold text-text">{formatPower(avgSquad)}</div>
          <div className="text-xs text-muted mt-0.5">{squadConfirmed.length} confirmed</div>
        </div>
        <div className="bg-panel rounded-2xl p-3" style={{ borderLeft: '3px solid #7a6fd1' }}>
          <div className="text-xs text-muted">🦸 Avg hero power</div>
          <div className="text-xl font-semibold text-text">{formatPower(avgHero)}</div>
          <div className="text-xs text-muted mt-0.5">{heroConfirmed.length} confirmed</div>
        </div>
        <div className="bg-panel rounded-2xl p-3" style={{ borderLeft: `3px solid ${availableSlots <= 5 ? '#e2504f' : '#33b587'}` }}>
          <div className="text-xs text-muted">🪑 Available slots</div>
          <div className="text-xl font-semibold text-text">
            {availableSlots}
            <span className="text-xs font-normal text-muted"> / {alliance?.capacity}</span>
          </div>
          <div className="text-xs mt-0.5" style={{ color: availableSlots <= 5 ? '#e2504f' : '#33b587' }}>
            {availableSlots <= 5 ? 'Nearly full' : 'Plenty of room'}
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-3 mb-3">
        <div className="bg-panel border border-border rounded-2xl p-4">
          <div className="text-sm font-semibold text-text mb-3">🏆 Members by group</div>
          {GROUPS.map((g) => (
            <div key={g} className="flex items-center gap-2 mb-1.5">
              <span className="w-6 text-xs text-muted">{g}</span>
              <div className="flex-1 h-2 bg-hover rounded-full overflow-hidden">
                <div className="h-full bg-amber" style={{ width: `${(groupCounts[g] / maxGroupCount) * 100}%` }} />
              </div>
              <span className="w-6 text-xs text-text text-right">{groupCounts[g]}</span>
            </div>
          ))}
        </div>

        <div className="bg-panel border border-border rounded-2xl p-4">
          <div className="text-sm font-semibold text-text mb-3">🚂 Current Train Conductor</div>
          {todayConductor ? (
            <>
              <div className="flex items-center gap-2.5 py-2 border-b border-border">
                <Avatar name={todayConductor.conductor?.player_name} />
                <div className="flex-1">
                  <div className="text-xs text-muted">Conductor</div>
                  <div className="text-sm font-medium text-text">{todayConductor.conductor?.player_name || '—'}</div>
                </div>
                <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: '#33b58722', color: '#0f6e56' }}>+2 pts</span>
              </div>
              <div className="flex items-center gap-2.5 py-2">
                {todayConductor.vip?.player_name ? (
                  <>
                    <Avatar name={todayConductor.vip.player_name} />
                    <div className="flex-1">
                      <div className="text-xs text-muted">VIP</div>
                      <div className="text-sm font-medium text-text">{todayConductor.vip.player_name}</div>
                    </div>
                    <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: '#33b58722', color: '#0f6e56' }}>+1 pt</span>
                  </>
                ) : (
                  <>
                    <div className="w-7 h-7 rounded-full bg-hover flex items-center justify-center text-muted text-xs shrink-0">—</div>
                    <div>
                      <div className="text-xs text-muted">VIP</div>
                      <div className="text-sm text-muted">Not assigned yet</div>
                    </div>
                  </>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-muted">No Conductor assigned for today.</p>
          )}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-3 mb-3">
        <div className="bg-panel border border-border rounded-2xl p-4">
          <div className="text-sm font-semibold text-text mb-3">⚔️ Upcoming events</div>
          {upcomingEvents.length === 0 ? (
            <p className="text-sm text-muted">No upcoming events.</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {upcomingEvents.map((s) => (
                  <tr key={s.id} className="border-t border-border first:border-t-0">
                    <td className="py-1.5 text-text">{s.event_type} · {s.team}</td>
                    <td className="py-1.5 text-muted text-xs">{formatDateDay(s.event_date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-panel border border-border rounded-2xl p-4">
          <div className="text-sm font-semibold text-text mb-3">⚠️ Members needing attention</div>
          {attentionList.length === 0 ? (
            <p className="text-sm text-muted">Nothing flagged.</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {attentionList.map((m) => (
                  <tr key={m.name} className="border-t border-border first:border-t-0">
                    <td className="py-1.5 text-text">{m.name}</td>
                    <td className="py-1.5 text-right">
                      {m.nonNotified > 0 && (
                        <span className="text-xs px-2 py-0.5 rounded-full mr-1" style={{ background: '#e2504f22', color: '#791f1f' }}>
                          {m.nonNotified} non-notified
                        </span>
                      )}
                      {m.quotaExcluded > 0 && (
                        <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: '#2e9bd622', color: '#0c447c' }}>
                          Quota excluded ×{m.quotaExcluded}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="bg-panel border border-border rounded-2xl p-4">
        <div className="text-sm font-semibold text-text mb-3">📋 Member activity</div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-bg text-muted text-left">
                <th className="px-3 py-2 font-medium cursor-pointer" onClick={() => toggleSort('name')}>Player</th>
                <th className="px-3 py-2 font-medium text-center cursor-pointer" onClick={() => toggleSort('registered')}>Registered</th>
                <th className="px-3 py-2 font-medium text-center cursor-pointer" onClick={() => toggleSort('selected')}>Selected</th>
                <th className="px-3 py-2 font-medium text-center cursor-pointer" onClick={() => toggleSort('played')}>Played</th>
                <th className="px-3 py-2 font-medium text-center cursor-pointer" onClick={() => toggleSort('nonNotified')}>Non-notified</th>
                <th className="px-3 py-2 font-medium text-right cursor-pointer" onClick={() => toggleSort('points')}>Contribution pts</th>
                <th className="px-3 py-2 font-medium text-center">Activity</th>
              </tr>
            </thead>
            <tbody>
              {activityRows.map((r) => (
                <tr key={r.name} className="border-t border-border">
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <Avatar name={r.name} size={22} />
                      <span className="font-medium text-text">{r.name}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-center text-text">{r.registered}</td>
                  <td className="px-3 py-2 text-center text-text">{r.selected}</td>
                  <td className="px-3 py-2 text-center">
                    <span
                      className="text-xs px-2 py-0.5 rounded-full"
                      style={r.played > 0 ? { background: '#33b58722', color: '#0f6e56' } : { background: '#7c8a9722', color: '#5f5e5a' }}
                    >
                      {r.played}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span
                      className="text-xs px-2 py-0.5 rounded-full"
                      style={r.nonNotified > 0 ? { background: '#e2504f22', color: '#791f1f' } : { background: '#7c8a9722', color: '#5f5e5a' }}
                    >
                      {r.nonNotified}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <span
                      className="text-xs px-2 py-0.5 rounded-full"
                      style={r.points > 0 ? { background: '#33b58722', color: '#0f6e56' } : { background: '#7c8a9722', color: '#5f5e5a' }}
                    >
                      {r.points} pts
                    </span>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <ActivityBadge value={activityMap[r.memberId]} />
                  </td>
                </tr>
              ))}
              {activityRows.length === 0 && (
                <tr><td colSpan={7} className="px-3 py-6 text-center text-muted">No activity in this range.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}