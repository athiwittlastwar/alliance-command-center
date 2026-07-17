import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { addDays, startOfWeekStr, startOfMonthStr, endOfMonthStr, todayStr } from '../lib/dates'

function formatDateDay(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short', year: '2-digit' })
}

const SOURCE_LABEL = {
  technology: 'Technology Donation',
  weekly_vs: 'Weekly VS',
  manual: 'Manual',
}

const QUICK_RANGES = {
  this_week: () => ({ from: startOfWeekStr(), to: addDays(startOfWeekStr(), 6) }),
  this_month: () => ({ from: startOfMonthStr(), to: endOfMonthStr() }),
  last_30: () => ({ from: addDays(todayStr(), -30), to: todayStr() }),
  all_time: () => ({ from: '2000-01-01', to: '2100-01-01' }),
}

export default function Conductor() {
  const { profile, can } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const canView = isAdmin || profile?.role === 'r5' || can('conductor', 'view')

  const [alliances, setAlliances] = useState([])
  const [allianceId, setAllianceId] = useState('')
  const [quickRange, setQuickRange] = useState('this_month')
  const [rangeFrom, setRangeFrom] = useState(startOfMonthStr())
  const [rangeTo, setRangeTo] = useState(endOfMonthStr())
  const [history, setHistory] = useState([])
  const [points, setPoints] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => { loadAlliances() }, [])
  useEffect(() => { if (allianceId) loadData() }, [allianceId, rangeFrom, rangeTo])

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
    setLoading(false)
  }

  async function loadData() {
    const [{ data: historyData }, { data: pointsData }] = await Promise.all([
      supabase
        .from('train_conductor_periods')
        .select('*, conductor:members!train_conductor_periods_conductor_member_id_fkey(player_name), vip:members!train_conductor_periods_vip_member_id_fkey(player_name)')
        .eq('alliance_id', allianceId)
        .gte('entry_date', rangeFrom)
        .lte('entry_date', rangeTo)
        .order('entry_date', { ascending: false }),
      supabase
        .from('member_points')
        .select('member_id, points, members(player_name)')
        .eq('alliance_id', allianceId)
        .gte('entry_date', rangeFrom)
        .lte('entry_date', rangeTo),
    ])
    setHistory(historyData ?? [])

    const totals = {}
    ;(pointsData || []).forEach((p) => {
      const name = p.members?.player_name || 'Unknown'
      totals[name] = (totals[name] || 0) + p.points
    })
    const leaderboard = Object.entries(totals)
      .map(([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total)
    setPoints(leaderboard)
  }

  if (loading) return <div className="text-muted text-sm">Loading…</div>

  if (!canView) {
    return (
      <div>
        <h1 className="text-xl font-semibold text-text mb-4">🚂 Train Conductor</h1>
        <div className="bg-panel border border-border rounded-2xl p-6 text-muted text-sm">
          You don't have access to this module yet. Ask your administrator to grant it.
        </div>
      </div>
    )
  }

  return (
    <div>
      <h1 className="text-xl font-semibold text-text mb-1">🚂 Train Conductor</h1>
      <p className="text-sm text-muted mb-4">
        Results and points from assignments made on the Rankings page. This screen is read-only —
        to assign a Conductor or VIP for a date, use the "Set Conductor date" / "Set VIP date"
        columns on Rankings, then confirm there.
      </p>

      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <select
          value={allianceId}
          onChange={(e) => setAllianceId(e.target.value)}
          className="rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
        >
          {alliances.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>

        <select
          value={quickRange}
          onChange={(e) => applyQuickRange(e.target.value)}
          className="rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
        >
          <option value="this_week">This week</option>
          <option value="this_month">This month</option>
          <option value="last_30">Last 30 days</option>
          <option value="all_time">All time</option>
          <option value="custom">Custom range</option>
        </select>

        <input
          type="date"
          value={rangeFrom}
          onChange={(e) => { setRangeFrom(e.target.value); setQuickRange('custom') }}
          className="rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
        />
        <span className="text-muted text-sm">to</span>
        <input
          type="date"
          value={rangeTo}
          onChange={(e) => { setRangeTo(e.target.value); setQuickRange('custom') }}
          className="rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
        />
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-panel border border-border rounded-2xl p-4">
          <h3 className="text-sm font-semibold text-text mb-2">History</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted text-left">
                <th className="py-1 font-medium">Date</th>
                <th className="py-1 font-medium">Conductor</th>
                <th className="py-1 font-medium">VIP</th>
                <th className="py-1 font-medium">Source</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id} className="border-t border-border">
                  <td className="py-1.5 text-text text-xs">{formatDateDay(h.entry_date)}</td>
                  <td className="py-1.5 text-text">{h.conductor?.player_name || '—'}</td>
                  <td className="py-1.5 text-text">{h.vip?.player_name || '—'}</td>
                  <td className="py-1.5 text-muted text-xs">{SOURCE_LABEL[h.source] || h.source}</td>
                </tr>
              ))}
              {history.length === 0 && (
                <tr><td colSpan={4} className="py-4 text-center text-muted">No assignments yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="bg-panel border border-border rounded-2xl p-4">
          <h3 className="text-sm font-semibold text-text mb-2">Points leaderboard</h3>
          <p className="text-xs text-muted mb-3">
            {formatDateDay(rangeFrom)} – {formatDateDay(rangeTo)} · Conductor +2, VIP +1 per assignment.
          </p>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted text-left">
                <th className="py-1 font-medium">Player</th>
                <th className="py-1 font-medium text-right">Points</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.name} className="border-t border-border">
                  <td className="py-1.5 text-text">{p.name}</td>
                  <td className="py-1.5 text-text text-right font-medium">{p.total}</td>
                </tr>
              ))}
              {points.length === 0 && (
                <tr><td colSpan={2} className="py-4 text-center text-muted">No points awarded yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}