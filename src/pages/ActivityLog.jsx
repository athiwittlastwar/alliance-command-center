import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { todayStr, addDays } from '../lib/dates'
import {
  computeActivityMap,
  getAttentionAndQuotaLists,
  ACTIVITY_STATUS_STYLE,
} from '../lib/activityStatus'

function StatCard({ label, value, sub, color }) {
  return (
    <div className="rounded-xl p-4" style={{ background: color ? `${color}18` : '#f1efe8' }}>
      <p className="text-sm mb-1" style={{ color: color || '#5f5e5a' }}>{label}</p>
      <p className="text-2xl font-medium" style={{ color: color || '#2c2c2a' }}>
        {value}
        {sub && <span className="text-sm font-normal ml-1" style={{ color: '#5f5e5a' }}>{sub}</span>}
      </p>
    </div>
  )
}

function ListPanel({ icon, title, subtitle, accentColor, rows, emptyText }) {
  return (
    <div>
      <p className="text-sm font-medium mb-1">{icon} {title}</p>
      <p className="text-xs mb-2" style={{ color: '#888780' }}>{subtitle}</p>
      <div className="bg-panel rounded-xl border" style={{ borderColor: `${accentColor}55` }}>
        {rows.length === 0 && (
          <div className="px-4 py-4 text-sm text-center" style={{ color: '#888780' }}>{emptyText}</div>
        )}
        {rows.map((row, i) => (
          <div
            key={row.id}
            className="flex items-center justify-between px-4 py-2.5"
            style={{ borderTop: i === 0 ? 'none' : '0.5px solid #e5e3da' }}
          >
            <span className="text-sm text-text">{row.player_name}</span>
            <span
              className="text-xs font-medium px-2 py-0.5 rounded"
              style={{ background: `${accentColor}22`, color: accentColor }}
            >
              {row.tag}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function ActivityLog() {
  const { profile } = useAuth()

  const [alliances, setAlliances] = useState([])
  const [allianceId, setAllianceId] = useState('')
  const [windowMode, setWindowMode] = useState('fixed') // 'fixed' | 'custom'
  const [customFrom, setCustomFrom] = useState(addDays(todayStr(), -28))
  const [customTo, setCustomTo] = useState(todayStr())

  const [loading, setLoading] = useState(true)
  const [allMembers, setAllMembers] = useState([])
  const [eventRegistrations, setEventRegistrations] = useState([])
  const [memberPoints, setMemberPoints] = useState([])
  const [rankingMemberIds, setRankingMemberIds] = useState(new Set())

  const windowStart = windowMode === 'fixed' ? addDays(todayStr(), -28) : customFrom
  const windowEnd = windowMode === 'fixed' ? todayStr() : customTo

  // Load alliances + full member roster once, same pattern as Events.jsx —
  // admins don't have a fixed profile.alliance_id, so we fall back to the
  // first alliance and let the dropdown drive the rest.
  useEffect(() => { loadInit() }, [])
  useEffect(() => { if (allianceId) loadWindowData() }, [allianceId])
  useEffect(() => { if (allianceId) loadRankingActivity() }, [allianceId, windowStart, windowEnd])

  // A ranking entry (Tech Donation or Weekly VS) is the raw "contribution"
  // signal — same source Dashboard.jsx uses for its Active members count.
  async function loadRankingActivity() {
    const [{ data: tech }, { data: vs }] = await Promise.all([
      supabase.from('tech_rankings').select('member_id').eq('alliance_id', allianceId).gte('entry_date', windowStart).lte('entry_date', windowEnd),
      supabase.from('vs_weekly_rankings').select('member_id').eq('alliance_id', allianceId).gte('entry_date', windowStart).lte('entry_date', windowEnd),
    ])
    const ids = new Set([...(tech || []).map((r) => r.member_id), ...(vs || []).map((r) => r.member_id)])
    setRankingMemberIds(ids)
  }

  async function loadInit() {
    const [{ data: allianceData }, { data: memberData }] = await Promise.all([
      supabase.from('alliances').select('*').order('name'),
      supabase.from('members').select('id, player_name, alliance_id, date_joined, status').eq('status', 'active'),
    ])
    setAlliances(allianceData ?? [])
    setAllMembers(memberData ?? [])
    setAllianceId(profile?.alliance_id || allianceData?.[0]?.id || '')
  }

  async function loadWindowData() {
    setLoading(true)
    const memberIds = allMembers.filter((m) => m.alliance_id === allianceId).map((m) => m.id)
    const safeIds = memberIds.length ? memberIds : ['00000000-0000-0000-0000-000000000000']

    const [{ data: regRows }, { data: pointRows }] = await Promise.all([
      supabase
        .from('event_registrations')
        .select('member_id, registered, played, result, event_sessions!inner(event_date)')
        .in('member_id', safeIds),
      supabase
        .from('member_points')
        .select('member_id, points, entry_date')
        .in('member_id', safeIds),
    ])

    setEventRegistrations(regRows ?? [])
    setMemberPoints(pointRows ?? [])
    setLoading(false)
  }

  const members = useMemo(
    () => allMembers.filter((m) => m.alliance_id === allianceId),
    [allMembers, allianceId]
  )

  // Tiers use the fixed 28-day definition always (computeActivityMap is
  // hardcoded to "today"), so leaderboard badges stay consistent with
  // Dashboard/Members regardless of which window is selected for the stats.
  const activityMap = useMemo(
    () => computeActivityMap({ members, eventRegistrations, memberPoints }),
    [members, eventRegistrations, memberPoints]
  )

  const { needsAttention, quotaExcluded, pointsByMember, activeMemberIds } = useMemo(
    () => getAttentionAndQuotaLists({ members, eventRegistrations, memberPoints, rankingMemberIds, windowStart, windowEnd }),
    [members, eventRegistrations, memberPoints, rankingMemberIds, windowStart, windowEnd]
  )

  const leaderboard = useMemo(
    () =>
      members
        .map((m) => ({ ...m, pts: pointsByMember[m.id] || 0, tier: activityMap[m.id] }))
        .filter((m) => m.pts > 0)
        .sort((a, b) => b.pts - a.pts),
    [members, pointsByMember, activityMap]
  )

  // Deliberately independent of computeActivityMap's tenure-gated tiers —
  // counts anyone with real window activity or a meaningful point total,
  // regardless of how long date_joined says they've been a member.
  const activeCount = members.filter((m) => activeMemberIds.has(m.id)).length
  const totalPointsAwarded = Object.values(pointsByMember).reduce((sum, p) => sum + p, 0)

  // Highly active = 1.2x the average points per active member, rounded up
  // to a whole point. Self-scales with event volume instead of a fixed
  // absolute bar, so it stays meaningful whether the alliance has run 2
  // events this window or 20.
  const avgPointsPerActive = activeCount > 0 ? totalPointsAwarded / activeCount : 0
  const highlyActiveThreshold = avgPointsPerActive > 0 ? Math.ceil(avgPointsPerActive * 1.2) : 0
  const highlyActiveCount = members.filter(
    (m) => highlyActiveThreshold > 0 && (pointsByMember[m.id] || 0) >= highlyActiveThreshold
  ).length

  return (
    <div>
      <div className="flex justify-between items-center mb-4 flex-wrap gap-3">
        <h1 className="text-xl font-semibold text-text">📈 Activity Log</h1>
        <select
          value={allianceId}
          onChange={(e) => setAllianceId(e.target.value)}
          className="rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
        >
          {alliances.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
        <div className="flex bg-hover rounded-lg p-0.5 gap-0.5">
          <button
            onClick={() => setWindowMode('fixed')}
            className="text-sm px-3.5 py-1.5 rounded-md font-medium"
            style={{
              background: windowMode === 'fixed' ? '#ffffff' : 'transparent',
              color: windowMode === 'fixed' ? '#2c2c2a' : '#5f5e5a',
            }}
          >
            28-day rolling
          </button>
          <button
            onClick={() => setWindowMode('custom')}
            className="text-sm px-3.5 py-1.5 rounded-md font-medium"
            style={{
              background: windowMode === 'custom' ? '#ffffff' : 'transparent',
              color: windowMode === 'custom' ? '#2c2c2a' : '#5f5e5a',
            }}
          >
            Custom range
          </button>
        </div>
        {windowMode === 'custom' && (
          <div className="flex items-center gap-2">
            <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="border border-border rounded-lg px-2 py-1 text-sm" />
            <span className="text-sm" style={{ color: '#888780' }}>to</span>
            <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="border border-border rounded-lg px-2 py-1 text-sm" />
          </div>
        )}
      </div>

      {loading ? (
        <div className="text-muted text-sm">Loading…</div>
      ) : (
        <>
          <div className="grid gap-3 mb-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
            <StatCard label="Active members" value={activeCount} sub={`/ ${members.length}`} />
            <StatCard label="Points awarded" value={totalPointsAwarded} />
            <StatCard
              label="Highly active"
              value={highlyActiveCount}
              sub={highlyActiveThreshold > 0 ? `≥ ${highlyActiveThreshold} pts` : ''}
              color="#0f6e56"
            />
            <StatCard label="Needs attention" value={needsAttention.length} color="#791f1f" />
            <StatCard label="Quota excluded" value={quotaExcluded.length} color="#185fa5" />
          </div>

          <div className="grid md:grid-cols-3 gap-4">
            <div>
              <p className="text-sm font-medium mb-2">🏆 Points leaderboard</p>
              <div className="bg-panel rounded-xl border border-border">
                {leaderboard.length === 0 && (
                  <div className="px-4 py-4 text-sm text-center" style={{ color: '#888780' }}>No points recorded</div>
                )}
                {leaderboard.map((m, i) => {
                  const style = ACTIVITY_STATUS_STYLE[m.tier] || ACTIVITY_STATUS_STYLE.insufficient_data
                  return (
                    <div key={m.id} className="flex items-center justify-between px-3 py-2" style={{ borderTop: i === 0 ? 'none' : '0.5px solid #e5e3da' }}>
                      <div className="flex items-center gap-2">
                        <span className="text-xs w-4" style={{ color: '#888780' }}>{i + 1}</span>
                        <span className="text-sm text-text truncate">{m.player_name}</span>
                      </div>
                      <span className="text-xs font-medium px-2 py-0.5 rounded shrink-0" style={{ background: style.bg, color: style.text }}>
                        {m.pts} pts
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
            <ListPanel
              icon="⚠️"
              title="Needs attention"
              subtitle="0 points and at least one non-notified absence"
              accentColor="#791f1f"
              emptyText="No one flagged"
              rows={needsAttention.map((m) => ({ id: m.id, player_name: m.player_name, tag: `0 pts, ${m.nonNotifiedCount} no-show` }))}
            />
            <ListPanel
              icon="🚪"
              title="Quota excluded"
              subtitle="Registered but no slot was available"
              accentColor="#185fa5"
              emptyText="No one excluded"
              rows={quotaExcluded.map((m) => ({ id: m.id, player_name: m.player_name, tag: `${m.quotaExcludedCount} excluded` }))}
            />
          </div>
        </>
      )}
    </div>
  )
}
