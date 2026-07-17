import { supabase } from './supabase'

// Saves one day's Conductor/VIP assignment and awards points (2 for
// Conductor, 1 for VIP). VIP is optional — some days only have a Conductor.
// Re-running this for the same alliance+date replaces the previous
// assignment and its points, so edits never double-award.
export async function confirmConductorAssignment({ allianceId, entryDate, source, conductorId, vipId, profileId }) {
  const payload = {
    alliance_id: allianceId,
    entry_date: entryDate,
    source,
    conductor_member_id: conductorId || null,
    vip_member_id: vipId || null,
    finalized_by: profileId,
    finalized_at: new Date().toISOString(),
  }

  const { data: saved, error } = await supabase
    .from('train_conductor_periods')
    .upsert(payload, { onConflict: 'alliance_id,entry_date' })
    .select()
    .single()

  if (error) return { error }

  await supabase.from('member_points').delete().eq('source_id', saved.id)
  const points = []
  if (conductorId) {
    points.push({ member_id: conductorId, alliance_id: allianceId, points: 2, reason: 'train_conductor', source_id: saved.id, entry_date: entryDate })
  }
  if (vipId) {
    points.push({ member_id: vipId, alliance_id: allianceId, points: 1, reason: 'train_vip', source_id: saved.id, entry_date: entryDate })
  }
  if (points.length) await supabase.from('member_points').insert(points)

  return { data: saved }
}