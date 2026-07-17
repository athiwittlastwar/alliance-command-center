import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

const MEMBER_FIELDS = 'members(id, player_name, first_squad_power, hero_power)'

// One instance of this hook = one team's session. The page (step 6)
// will call it once per team present on the event (1 or 2 times).
export default function useBattlefieldData(sessionId, team) {
  const [assignments, setAssignments] = useState([]) // all rows, pool + board
  const [freeSlots, setFreeSlots] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!sessionId || !team) return
    setLoading(true)
    const [{ data: a, error: aErr }, { data: f, error: fErr }] = await Promise.all([
      supabase
        .from('battlefield_assignments')
        .select(`id, position_no, role, member_id, ${MEMBER_FIELDS}`)
        .eq('session_id', sessionId)
        .eq('team', team),
      supabase
        .from('battlefield_free_slots')
        .select(`id, slot_label, position_no, member_id, ${MEMBER_FIELDS}`)
        .eq('session_id', sessionId)
        .eq('team', team),
    ])
    if (aErr) setError(aErr.message)
    if (fErr) setError(fErr.message)
    setAssignments(a ?? [])
    setFreeSlots(f ?? [])
    setLoading(false)
  }, [sessionId, team])

  useEffect(() => { load() }, [load])

  // Pool = assigned a role but not yet placed on a structure.
  const mainPool = assignments.filter((a) => a.role === 'main' && a.position_no == null)
  const switchPool = assignments.filter((a) => a.role === 'switch' && a.position_no == null)
  const subPool = assignments.filter((a) => a.role === 'sub' && a.position_no == null)
  // Board = placed on a structure — this is what BattlefieldMap/Roster read.
  const boardAssignments = assignments.filter((a) => a.position_no != null)
  // Unplaced = not yet on the map (position_no null) — includes both
  // empty slots waiting for a member and filled-but-unplaced ones.
  const unplacedFreeSlots = freeSlots.filter((f) => f.position_no == null)
  const placedFreeSlots = freeSlots.filter((f) => f.position_no != null)

  // Pull registered Main/Substitute members from Events for this session
  // and create pool rows for anyone not already in battlefield for this
  // session/team. Safe to call repeatedly — skips members already present.
  async function syncFromRegistrations() {
    const { data: regs, error: regErr } = await supabase
      .from('event_registrations')
      .select('member_id, registration_type')
      .eq('session_id', sessionId)
      .eq('registered', true)
      .in('registration_type', ['main', 'substitute'])
    if (regErr) { setError(regErr.message); return }

    const existingIds = new Set(assignments.map((a) => a.member_id))
    const toInsert = (regs ?? [])
      .filter((r) => !existingIds.has(r.member_id))
      .map((r) => ({
        session_id: sessionId,
        team,
        role: r.registration_type === 'main' ? 'main' : 'sub',
        member_id: r.member_id,
        position_no: null,
      }))
    if (toInsert.length === 0) return
    const { error: insErr } = await supabase.from('battlefield_assignments').insert(toInsert)
    if (insErr) { setError(insErr.message); return }
    load()
  }

  // Change which pool a member sits in (main <-> switch) without placing
  // them on the map yet.
  async function changeRole(assignmentId, newRole) {
    const { error: err } = await supabase
      .from('battlefield_assignments')
      .update({ role: newRole, position_no: null, updated_at: new Date().toISOString() })
      .eq('id', assignmentId)
    if (err) { setError(err.message); return }
    load()
  }

  // Place a pool member on a structure. Every role can now stack —
  // multiple Main, multiple Switch-eligible, multiple Substitute can
  // all sit at the same position, so there's nothing to evict.
  async function assignToPosition(assignmentId, positionNo, role) {
    const { error: err } = await supabase
      .from('battlefield_assignments')
      .update({ position_no: positionNo, role, updated_at: new Date().toISOString() })
      .eq('id', assignmentId)
    if (err) { setError(err.message); return }
    load()
  }

  // Send everyone currently placed on the map back to their pools —
  // for re-planning a session from scratch without losing who's
  // registered or which pool/role they were in.
  async function resetAll() {
    const assignmentIds = boardAssignments.map((a) => a.id)
    const freeSlotIds = freeSlots.filter((f) => f.position_no != null).map((f) => f.id)
    if (assignmentIds.length) {
      await supabase.from('battlefield_assignments').update({ position_no: null }).in('id', assignmentIds)
    }
    if (freeSlotIds.length) {
      await supabase.from('battlefield_free_slots').update({ position_no: null }).in('id', freeSlotIds)
    }
    load()
  }

  // Send a placed member back to their role pool.
  async function unassignFromPosition(assignmentId) {
    const { error: err } = await supabase
      .from('battlefield_assignments')
      .update({ position_no: null })
      .eq('id', assignmentId)
    if (err) { setError(err.message); return }
    load()
  }

  // Remove someone from Battlefield entirely for this session (does not
  // touch their Events registration).
  async function removeFromBattlefield(assignmentId) {
    const { error: err } = await supabase.from('battlefield_assignments').delete().eq('id', assignmentId)
    if (err) { setError(err.message); return }
    load()
  }

  // Convert a Main/Switch/Sub assignment into a roaming Free member.
  // Reuses an existing empty free slot if one exists, otherwise creates
  // one on the fly — so you never have to manually add a slot first
  // just to move someone into Roaming.
  async function convertAssignmentToFree(assignmentId) {
    const assignment = assignments.find((a) => a.id === assignmentId)
    if (!assignment) return
    let slot = freeSlots.find((f) => !f.member_id)
    if (!slot) {
      const { data, error: insErr } = await supabase
        .from('battlefield_free_slots')
        .insert({ session_id: sessionId, team, slot_label: 'Free' })
        .select()
        .single()
      if (insErr) { setError(insErr.message); return }
      slot = data
    }
    const { error: fillErr } = await supabase
      .from('battlefield_free_slots')
      .update({ member_id: assignment.member_id, updated_at: new Date().toISOString() })
      .eq('id', slot.id)
    if (fillErr) { setError(fillErr.message); return }
    const { error: delErr } = await supabase.from('battlefield_assignments').delete().eq('id', assignmentId)
    if (delErr) { setError(delErr.message); return }
    load()
  }

  // Convert a Free member into a real Main/Switch/Sub assignment at a
  // position. All roles stack now, so nothing to evict.
  async function convertFreeToAssignment(freeSlotId, positionNo, role) {
    const slot = freeSlots.find((f) => f.id === freeSlotId)
    if (!slot?.member_id) return
    const { error: insErr } = await supabase
      .from('battlefield_assignments')
      .insert({ session_id: sessionId, team, role, position_no: positionNo, member_id: slot.member_id })
    if (insErr) { setError(insErr.message); return }
    const { error: delErr } = await supabase.from('battlefield_free_slots').delete().eq('id', freeSlotId)
    if (delErr) { setError(delErr.message); return }
    load()
  }

  // Copy the previous occurrence's placements onto this session — but
  // only for members who are actually in THIS session's pool right now
  // (i.e. still registered). Anyone who didn't register this time, or
  // is new this time, is simply left unplaced for manual assignment.
  // Existing placements in the current session are left alone; this
  // only fills in pool members that don't have a position yet.
  async function duplicateFromPrevious(previousSessionId) {
    if (!previousSessionId) return
    const [{ data: priorAssign, error: aErr }, { data: priorFree, error: fErr }] = await Promise.all([
      supabase
        .from('battlefield_assignments')
        .select('role, position_no, member_id')
        .eq('session_id', previousSessionId)
        .eq('team', team)
        .not('position_no', 'is', null),
      supabase
        .from('battlefield_free_slots')
        .select('member_id, position_no')
        .eq('session_id', previousSessionId)
        .eq('team', team)
        .not('member_id', 'is', null),
    ])
    if (aErr) { setError(aErr.message); return }
    if (fErr) { setError(fErr.message); return }
    if (!priorAssign?.length && !priorFree?.length) return

    // Fetch fresh rather than trusting the hook's current closure state —
    // this is commonly called right after syncFromRegistrations() in the
    // same action, and React state from that update may not have landed
    // in this closure yet.
    const { data: currentPool, error: poolErr } = await supabase
      .from('battlefield_assignments')
      .select('id, member_id')
      .eq('session_id', sessionId)
      .eq('team', team)
      .is('position_no', null)
    if (poolErr) { setError(poolErr.message); return }
    const { data: currentFreeSlots, error: freeErr } = await supabase
      .from('battlefield_free_slots')
      .select('id, member_id')
      .eq('session_id', sessionId)
      .eq('team', team)
    if (freeErr) { setError(freeErr.message); return }

    const priorMap = new Map()
    priorAssign?.forEach((a) => priorMap.set(a.member_id, { kind: 'role', role: a.role, position_no: a.position_no }))
    priorFree?.forEach((f) => { if (!priorMap.has(f.member_id)) priorMap.set(f.member_id, { kind: 'free', position_no: f.position_no }) })

    for (const row of currentPool ?? []) {
      const prior = priorMap.get(row.member_id)
      if (!prior) continue
      if (prior.kind === 'role') {
        await supabase.from('battlefield_assignments').update({ role: prior.role, position_no: prior.position_no, updated_at: new Date().toISOString() }).eq('id', row.id)
      } else {
        let slot = (currentFreeSlots ?? []).find((f) => !f.member_id)
        if (!slot) {
          const { data, error: insErr } = await supabase
            .from('battlefield_free_slots')
            .insert({ session_id: sessionId, team, slot_label: 'Free' })
            .select()
            .single()
          if (insErr) { setError(insErr.message); continue }
          slot = data
          currentFreeSlots.push(slot)
        }
        await supabase.from('battlefield_free_slots').update({ member_id: row.member_id, position_no: prior.position_no }).eq('id', slot.id)
        await supabase.from('battlefield_assignments').delete().eq('id', row.id)
        slot.member_id = row.member_id
      }
      priorMap.delete(row.member_id)
    }
    load()
  }

  // Move a Free member back into a Main/Switch/Sub pool (no position —
  // just changes what category they're waiting in). Mirrors
  // convertFreeToAssignment but without placing them on the map.
  async function convertFreeToPool(freeSlotId, role) {
    const slot = freeSlots.find((f) => f.id === freeSlotId)
    if (!slot?.member_id) return
    const { error: insErr } = await supabase
      .from('battlefield_assignments')
      .insert({ session_id: sessionId, team, role, position_no: null, member_id: slot.member_id })
    if (insErr) { setError(insErr.message); return }
    const { error: delErr } = await supabase.from('battlefield_free_slots').delete().eq('id', freeSlotId)
    if (delErr) { setError(delErr.message); return }
    load()
  }

  // --- Free (roaming) slots ---

  async function addFreeSlot() {
    const { error: err } = await supabase
      .from('battlefield_free_slots')
      .insert({ session_id: sessionId, team, slot_label: 'Free' })
    if (err) { setError(err.message); return }
    load()
  }

  async function assignFreeSlotMember(slotId, memberId) {
    const { error: err } = await supabase
      .from('battlefield_free_slots')
      .update({ member_id: memberId, updated_at: new Date().toISOString() })
      .eq('id', slotId)
    if (err) { setError(err.message); return }
    load()
  }

  async function moveFreeSlot(slotId, positionNo) {
    const { error: err } = await supabase
      .from('battlefield_free_slots')
      .update({ position_no: positionNo, updated_at: new Date().toISOString() })
      .eq('id', slotId)
    if (err) { setError(err.message); return }
    load()
  }

  async function deleteFreeSlot(slotId) {
    const { error: err } = await supabase.from('battlefield_free_slots').delete().eq('id', slotId)
    if (err) { setError(err.message); return }
    load()
  }

  return {
    loading,
    error,
    mainPool,
    switchPool,
    subPool,
    boardAssignments,
    unplacedFreeSlots, // for the pool panel — free members not yet on the map
    freeSlots: [...unplacedFreeSlots, ...placedFreeSlots], // full list — BattlefieldMap wants both placed and unplaced
    syncFromRegistrations,
    changeRole,
    assignToPosition,
    unassignFromPosition,
    removeFromBattlefield,
    convertAssignmentToFree,
    convertFreeToAssignment,
    duplicateFromPrevious,
    convertFreeToPool,
    addFreeSlot,
    assignFreeSlotMember,
    moveFreeSlot,
    deleteFreeSlot,
    resetAll,
    reload: load,
  }
}