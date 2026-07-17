import { todayStr, addDays } from './dates'

export const ACTIVITY_STATUSES = [
  'highly_active', 'active', 'low_activity', 'at_risk', 'inactive', 'insufficient_data',
]

export const ACTIVITY_STATUS_STYLE = {
  highly_active: { bg: '#33b58722', text: '#0f6e56' },
  active: { bg: '#33b58722', text: '#0f6e56' },
  low_activity: { bg: '#f0a63c22', text: '#854f0b' },
  at_risk: { bg: '#f0a63c22', text: '#854f0b' },
  inactive: { bg: '#e2504f22', text: '#791f1f' },
  insufficient_data: { bg: '#7c8a9722', text: '#5f5e5a' },
}

// Rolling 28-day activity score from Events participation + Conductor/VIP
// points. Scoring: registering = +1, playing = +1 more, an unexcused
// no-show (result = non_notified) = -1. Conductor = 2pts, VIP = 1pt,
// pulled directly from member_points. Shared by Members.jsx and
// Dashboard.jsx so both pages always agree on a member's tier.
export function computeActivityMap({ members, eventRegistrations, memberPoints }) {
  const today = todayStr()
  const windowStart = addDays(today, -28)
  const prevWindowStart = addDays(today, -56)

  const scores = {}
  const ensure = (id) => {
    if (!scores[id]) scores[id] = { current: 0, previousHasActivity: false, everActive: false }
    return scores[id]
  }

  eventRegistrations.forEach((r) => {
    const eventDate = r.event_sessions?.event_date
    if (!r.registered || !eventDate || eventDate > today) return
    let pts = 1
    if (r.played) pts += 1
    else if (r.result === 'non_notified') pts -= 1

    const bucket = ensure(r.member_id)
    bucket.everActive = true
    if (eventDate >= windowStart) bucket.current += pts
    else if (eventDate >= prevWindowStart) bucket.previousHasActivity = true
  })

  memberPoints.forEach((p) => {
    const entryDate = p.entry_date
    if (!entryDate || entryDate > today) return
    const bucket = ensure(p.member_id)
    bucket.everActive = true
    if (entryDate >= windowStart) bucket.current += p.points || 0
    else if (entryDate >= prevWindowStart) bucket.previousHasActivity = true
  })

  const result = {}
  members.forEach((m) => {
    const joinedDaysAgo = m.date_joined
      ? Math.floor((new Date(today) - new Date(m.date_joined)) / 86400000)
      : null

    // Under 3 days tenure: too early to judge at all.
    if (joinedDaysAgo === null || joinedDaysAgo < 3) {
      result[m.id] = 'insufficient_data'
      return
    }

    const b = scores[m.id] || { current: 0, previousHasActivity: false, everActive: false }

    // 3–27 days tenure: prorate the highly_active/active thresholds by
    // elapsed tenure so a new member is judged against a fair bar instead
    // of the full 28-day one. Day 28+ uses the original fixed thresholds.
    const rate = Math.min(joinedDaysAgo, 28) / 28
    const highlyActiveThreshold = joinedDaysAgo >= 28 ? 10 : Math.max(2, Math.round(10 * rate))
    const activeThreshold = joinedDaysAgo >= 28 ? 3 : Math.max(1, Math.round(3 * rate))

    if (b.current >= highlyActiveThreshold) result[m.id] = 'highly_active'
    else if (b.current >= activeThreshold) result[m.id] = 'active'
    else if (b.previousHasActivity) result[m.id] = 'low_activity'
    else if (b.everActive) result[m.id] = 'at_risk'
    else result[m.id] = 'inactive'
  })
  return result
}

// Attention + quota-excluded lists for a given date window. Takes the
// same already-fetched members/eventRegistrations/memberPoints arrays
// as computeActivityMap so both stay consistent with one fetch.
export function getAttentionAndQuotaLists({ members, eventRegistrations, memberPoints, windowStart, windowEnd }) {
  const pointsByMember = {}
  const nonNotifiedByMember = {}
  const quotaExcludedByMember = {}

  eventRegistrations.forEach((r) => {
    const eventDate = r.event_sessions?.event_date
    if (!eventDate || eventDate < windowStart || eventDate > windowEnd) return
    if (r.result === 'non_notified') {
      nonNotifiedByMember[r.member_id] = (nonNotifiedByMember[r.member_id] || 0) + 1
    }
    if (r.result === 'quota_excluded') {
      quotaExcludedByMember[r.member_id] = (quotaExcludedByMember[r.member_id] || 0) + 1
    }
    // Same participation scoring as computeActivityMap: registering = +1,
    // playing = +1 more, an unexcused no-show = -1. Keeps this leaderboard
    // consistent with Dashboard's Contribution pts column.
    if (!r.registered) return
    let pts = 1
    if (r.played) pts += 1
    else if (r.result === 'non_notified') pts -= 1
    pointsByMember[r.member_id] = (pointsByMember[r.member_id] || 0) + pts
  })

  memberPoints.forEach((p) => {
    const entryDate = p.entry_date
    if (!entryDate || entryDate < windowStart || entryDate > windowEnd) return
    pointsByMember[p.member_id] = (pointsByMember[p.member_id] || 0) + (p.points || 0)
  })

  const needsAttention = members
    .filter((m) => (pointsByMember[m.id] || 0) === 0 && (nonNotifiedByMember[m.id] || 0) >= 1)
    .map((m) => ({ ...m, nonNotifiedCount: nonNotifiedByMember[m.id] }))

  const quotaExcluded = members
    .filter((m) => (quotaExcludedByMember[m.id] || 0) >= 1)
    .map((m) => ({ ...m, quotaExcludedCount: quotaExcludedByMember[m.id] }))

  // Anyone with any signal in the window — registered (any outcome), or a
  // member_points entry — regardless of tenure. Used for the "Active
  // members" stat card, which is deliberately independent of the
  // tenure-gated tier system above (date_joined isn't reliable tenure
  // data for every alliance).
  const activeMemberIds = new Set()
  eventRegistrations.forEach((r) => {
    const eventDate = r.event_sessions?.event_date
    if (!eventDate || eventDate < windowStart || eventDate > windowEnd) return
    if (r.registered) activeMemberIds.add(r.member_id)
  })
  memberPoints.forEach((p) => {
    const entryDate = p.entry_date
    if (!entryDate || entryDate < windowStart || entryDate > windowEnd) return
    activeMemberIds.add(p.member_id)
  })

  return { needsAttention, quotaExcluded, pointsByMember, activeMemberIds }
}