import { useState } from 'react'
import { formatPower } from '../lib/format'

const SWITCH_HEX = '#f0a63c'
const POOL_META = {
  main: { label: 'Main pool', textClass: 'text-success' },
  switch: { label: 'Switch-eligible pool', textClass: '' },
  sub: { label: 'Substitute pool', textClass: 'text-danger' },
}

function PoolCard({ assignment, role, selected, onSelect, extraAction }) {
  const meta = POOL_META[role]
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/json', JSON.stringify({ assignmentId: assignment.id, role }))
      }}
      onClick={() => onSelect(assignment, role)}
      className={`flex cursor-grab items-center justify-between rounded-lg border px-3 py-1.5 text-sm ${
        selected ? 'border-amber bg-amber/10' : 'border-border bg-panel'
      }`}
    >
      <span className={meta.textClass} style={role === 'switch' ? { color: SWITCH_HEX } : undefined}>
        {assignment.members?.player_name}
        <span className="ml-2 text-xs text-muted">
          {formatPower(assignment.members?.first_squad_power)}/{formatPower(assignment.members?.hero_power)}
        </span>
      </span>
      {extraAction && (
        <button onClick={(e) => { e.stopPropagation(); extraAction.onClick(assignment) }} className="text-xs text-muted hover:text-danger">
          {extraAction.label}
        </button>
      )}
    </div>
  )
}

function FreeSlotCard({ slot, bf, availableMembers }) {
  const [name, setName] = useState('')

  if (slot.member_id) {
    return (
      <div
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('application/json', JSON.stringify({ freeSlotId: slot.id }))
        }}
        className="flex cursor-grab items-center justify-between rounded-lg border border-border bg-panel px-3 py-1.5 text-sm"
      >
        <span className="text-sky">
          {slot.members?.player_name}
          <span className="ml-2 text-xs text-muted">
            {formatPower(slot.members?.first_squad_power)}/{formatPower(slot.members?.hero_power)}
          </span>
        </span>
        <div className="flex gap-2">
          <button onClick={() => bf.moveFreeSlot(slot.id, null)} className="text-xs text-muted hover:text-text">Unplace</button>
          <button onClick={() => bf.deleteFreeSlot(slot.id)} className="text-xs text-muted hover:text-danger">Remove</button>
        </div>
      </div>
    )
  }

  function handleFill() {
    const match = availableMembers.find((m) => m.player_name.toLowerCase() === name.trim().toLowerCase())
    if (!match) return
    bf.assignFreeSlotMember(slot.id, match.id)
    setName('')
  }

  return (
    <div className="flex items-center gap-1.5 rounded-lg border border-dashed border-border px-2 py-1">
      <input
        list="battlefield-free-member-options"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && handleFill()}
        placeholder="Type a member name"
        className="flex-1 rounded border border-border bg-transparent px-2 py-1 text-xs"
      />
      <button onClick={handleFill} className="text-xs text-sky hover:underline">Fill</button>
      <button onClick={() => bf.deleteFreeSlot(slot.id)} className="text-xs text-muted hover:text-danger">Remove</button>
    </div>
  )
}

function sortByPower(list) {
  return [...list].sort((a, b) => {
    const heroDiff = (b.members?.hero_power || 0) - (a.members?.hero_power || 0)
    if (heroDiff !== 0) return heroDiff
    return (b.members?.first_squad_power || 0) - (a.members?.first_squad_power || 0)
  })
}

// bf = the object returned by useBattlefieldData for the active team.
// members = full alliance member list (for the Free-slot name picker).
// selected/onSelect let the map's onPositionClick know what to place.
export default function BattlefieldPool({ bf, members = [], selected, onSelect }) {
  const [dragOverPool, setDragOverPool] = useState(null)

  const usedIds = new Set([
    ...bf.mainPool.map((a) => a.member_id),
    ...bf.switchPool.map((a) => a.member_id),
    ...bf.subPool.map((a) => a.member_id),
    ...bf.boardAssignments.map((a) => a.member_id),
    ...bf.freeSlots.filter((f) => f.member_id).map((f) => f.member_id),
  ])
  const availableMembers = members.filter((m) => !usedIds.has(m.id))

  function handleReset() {
    if (window.confirm('Send everyone on the map back to their pools? This does not remove anyone from Battlefield or from Events.')) {
      bf.resetAll()
    }
  }

  function readDropPayload(e) {
    try { return JSON.parse(e.dataTransfer.getData('application/json')) } catch { return null }
  }
  function poolDropHandlers(role) {
    return {
      onDragOver: (e) => e.preventDefault(),
      onDragEnter: (e) => { e.preventDefault(); setDragOverPool(role) },
      onDragLeave: () => setDragOverPool((cur) => (cur === role ? null : cur)),
      onDrop: (e) => {
        e.preventDefault()
        setDragOverPool(null)
        const payload = readDropPayload(e)
        if (!payload) return
        if (payload.assignmentId) bf.changeRole(payload.assignmentId, role)
        else if (payload.freeSlotId) bf.convertFreeToPool(payload.freeSlotId, role)
      },
    }
  }

  return (
    <div className="space-y-4">
      <datalist id="battlefield-free-member-options">
        {availableMembers.map((m) => <option key={m.id} value={m.player_name} />)}
      </datalist>

      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-text">Registered members</p>
        <div className="flex items-center gap-3">
          <button onClick={bf.syncFromRegistrations} className="text-xs text-sky hover:underline">
            Sync from Events registration
          </button>
          <button onClick={handleReset} className="text-xs text-muted hover:text-danger">
            Reset all positions
          </button>
        </div>
      </div>

      {['main', 'switch', 'sub'].map((role) => {
        const raw = role === 'main' ? bf.mainPool : role === 'switch' ? bf.switchPool : bf.subPool
        const list = sortByPower(raw)
        return (
          <div
            key={role}
            className={`rounded-lg ${dragOverPool === role ? 'ring-2 ring-amber' : ''}`}
            {...poolDropHandlers(role)}
          >
            <p className="mb-1 text-xs text-muted">{POOL_META[role].label} ({list.length}) — drag a name here to unassign</p>
            <div className="min-h-[32px] space-y-1">
              {list.map((a) => (
                <PoolCard
                  key={a.id}
                  assignment={a}
                  role={role}
                  selected={selected?.assignmentId === a.id}
                  onSelect={(assignment) => onSelect({ assignmentId: assignment.id, role })}
                  extraAction={
                    role === 'main'
                      ? { label: 'Mark switch-eligible', onClick: (a2) => bf.changeRole(a2.id, 'switch') }
                      : role === 'switch'
                      ? { label: 'Back to main', onClick: (a2) => bf.changeRole(a2.id, 'main') }
                      : undefined
                  }
                />
              ))}
              {list.length === 0 && <p className="text-xs text-muted">Nobody here yet.</p>}
            </div>
          </div>
        )
      })}

      <div>
        <div className="mb-1 flex items-center justify-between">
          <p className="text-xs text-muted">Free (roaming)</p>
          <button onClick={bf.addFreeSlot} className="text-xs text-sky hover:underline">+ Add free slot</button>
        </div>
        <div className="space-y-1">
          {sortByPower(bf.unplacedFreeSlots).map((f) => (
            <FreeSlotCard key={f.id} slot={f} bf={bf} availableMembers={availableMembers} />
          ))}
          {bf.unplacedFreeSlots.length === 0 && <p className="text-xs text-muted">No free slots yet.</p>}
        </div>
      </div>
    </div>
  )
}
