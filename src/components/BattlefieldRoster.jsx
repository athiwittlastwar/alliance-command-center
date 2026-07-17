import { useState } from 'react'
import { getAllPositionNumbers } from '../lib/battlefieldLayouts'
import { formatPower } from '../lib/format'

const ROLE_PILL = {
  main: { bg: '#33b58722', text: '#0f6e56' },
  switch: { bg: '#f0a63c22', text: '#854f0b' },
  sub: { bg: '#e2504f22', text: '#791f1f' },
  free: { bg: '#2e9bd622', text: '#0c447c' },
}
const LEGEND_ITEMS = [
  { role: 'free', label: 'Free' },
  { role: 'main', label: 'Main' },
  { role: 'switch', label: 'Switch-eligible' },
  { role: 'sub', label: 'Substitute' },
]

function NamePill({ role, name, draggable, dragPayload }) {
  const style = ROLE_PILL[role]
  return (
    <span
      draggable={draggable}
      onDragStart={draggable ? (e) => e.dataTransfer.setData('application/json', JSON.stringify(dragPayload)) : undefined}
      className={`mb-1 mr-1 inline-block rounded-full px-2 py-0.5 text-[13px] font-medium leading-tight ${draggable ? 'cursor-grab' : ''}`}
      style={{ background: style.bg, color: style.text }}
    >
      {name}
    </span>
  )
}

function Legend() {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px]">
      <span className="font-medium text-text">Legend:</span>
      {LEGEND_ITEMS.map((item) => {
        const style = ROLE_PILL[item.role]
        return (
          <span
            key={item.role}
            className="inline-block rounded-full px-2 py-0.5 text-[11px] font-medium"
            style={{ background: style.bg, color: style.text }}
          >
            {item.label}
          </span>
        )
      })}
    </div>
  )
}

function getRoleTotals(dataByTeam, team, positionNo, role) {
  const list = (dataByTeam[team]?.assignments || []).filter((a) => a.position_no === positionNo && a.role === role)
  if (list.length === 0) return null
  const squad = list.reduce((sum, a) => sum + (a.members?.first_squad_power || 0), 0)
  const hero = list.reduce((sum, a) => sum + (a.members?.hero_power || 0), 0)
  return { list, squad, hero }
}

function PowerBar({ value, max, color }) {
  if (!value) return <span className="text-muted">—</span>
  const pct = max > 0 ? Math.max(4, Math.round((value / max) * 100)) : 0
  return (
    <div className="relative h-4 w-full overflow-hidden rounded bg-hover">
      <div className="absolute inset-y-0 left-0 rounded" style={{ width: `${pct}%`, background: color, opacity: 0.2 }} />
      <span className="relative px-1 text-[11px] font-medium leading-4 text-text">{formatPower(value)}</span>
    </div>
  )
}

function readDropPayload(e) {
  try {
    return JSON.parse(e.dataTransfer.getData('application/json'))
  } catch {
    return null
  }
}

const cell = 'px-2 py-1'
const SQUAD_COLOR = '#1D9E75'
const HERO_COLOR = '#378ADD'

// dataByTeam: { A: { assignments: [...], freeSlots: [...] }, B: { ... } }
// teams: ['A'] or ['A', 'B']
// onAssignDrop(team, positionNo, role, payload) — role here is the row
// you dropped on, used only to trigger Free conversion or to pick a
// role when converting a Free member into a real assignment. Moving an
// existing Main/Switch/Sub member keeps whatever role they already had
// (see Battlefield.jsx's handleRosterDrop).
export default function BattlefieldRoster({ layout, teams, dataByTeam, onAssignDrop, canWrite = false }) {
  const [dragOverKey, setDragOverKey] = useState(null)
  const [hideEmpty, setHideEmpty] = useState(false)

  if (!layout) return null
  const positions = getAllPositionNumbers(layout)
  const maxFreeCount = Math.max(0, ...teams.map((t) => (dataByTeam[t]?.freeSlots || []).length))

  const maxByTeam = {}
  teams.forEach((t) => {
    let mainMax = { squad: 0, hero: 0 }
    let combinedMax = { squad: 0, hero: 0 }
    let freeMax = { squad: 0, hero: 0 }
    positions.forEach((no) => {
      const m = getRoleTotals(dataByTeam, t, no, 'main')
      if (m) { mainMax.squad = Math.max(mainMax.squad, m.squad); mainMax.hero = Math.max(mainMax.hero, m.hero) }
      const sw = getRoleTotals(dataByTeam, t, no, 'switch')
      const su = getRoleTotals(dataByTeam, t, no, 'sub')
      combinedMax.squad = Math.max(combinedMax.squad, (sw?.squad || 0) + (su?.squad || 0))
      combinedMax.hero = Math.max(combinedMax.hero, (sw?.hero || 0) + (su?.hero || 0))
    })
    ;(dataByTeam[t]?.freeSlots || []).forEach((f) => {
      if (f.members) {
        freeMax.squad = Math.max(freeMax.squad, f.members.first_squad_power || 0)
        freeMax.hero = Math.max(freeMax.hero, f.members.hero_power || 0)
      }
    })
    maxByTeam[t] = { mainMax, combinedMax, freeMax }
  })

  function dropHandlers(team, positionNo, role) {
    if (!canWrite) return {}
    const key = `${team}-${positionNo}-${role}`
    return {
      onDragOver: (e) => e.preventDefault(),
      onDragEnter: (e) => { e.preventDefault(); setDragOverKey(key) },
      onDragLeave: () => setDragOverKey((cur) => (cur === key ? null : cur)),
      onDrop: (e) => {
        e.preventDefault()
        setDragOverKey(null)
        const payload = readDropPayload(e)
        if (payload && onAssignDrop) onAssignDrop(team, positionNo, role, payload)
      },
    }
  }

  function NameCell({ team, dropRole, positionNo, list }) {
    const key = `${team}-${positionNo}-${dropRole}`
    return (
      <td className={`${cell} ${dragOverKey === key ? 'ring-2 ring-amber ring-inset' : ''}`} {...dropHandlers(team, positionNo, dropRole)}>
        {list.length
          ? list.map((a) => (
              <NamePill key={a.id} role={a.role} name={a.members?.player_name} draggable={canWrite} dragPayload={{ assignmentId: a.id, role: a.role }} />
            ))
          : <span className="text-muted">—</span>}
      </td>
    )
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <Legend />
        <button onClick={() => setHideEmpty((v) => !v)} className="whitespace-nowrap text-xs text-sky hover:underline">
          {hideEmpty ? 'Show all rows' : 'Hide empty rows'}
        </button>
      </div>

      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-hover text-left text-muted">
            <th rowSpan={2} className={`${cell} font-medium align-bottom`}>No.</th>
            {teams.map((t) => (
              <th key={t} colSpan={3} className={`${cell} border-l border-border text-center font-medium text-text`}>Team {t}</th>
            ))}
          </tr>
          <tr className="bg-hover text-left text-muted">
            {teams.map((t) => (
              <>
                <th key={`${t}-name`} className={`${cell} border-l border-border font-medium`}>Name</th>
                <th key={`${t}-squad`} className={`${cell} font-medium`}>Total 1st squad</th>
                <th key={`${t}-hero`} className={`${cell} font-medium`}>Total hero</th>
              </>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: maxFreeCount }).map((_, i) => {
            const anySlot = teams.some((t) => (dataByTeam[t]?.freeSlots || [])[i]?.members)
            if (hideEmpty && !anySlot) return null
            return (
              <tr key={`free-${i}`} className="border-t-2 border-border">
                <td className={`${cell} text-muted`}>—</td>
                {teams.map((t) => {
                  const slot = (dataByTeam[t]?.freeSlots || [])[i]
                  const label = slot?.members?.player_name
                    ? `${slot.members.player_name}${slot.position_no ? ` (at ${slot.position_no})` : ''}`
                    : null
                  const key = `${t}-${i}-free`
                  return (
                    <>
                      <td
                        key={`${t}-name`}
                        className={`${cell} ${dragOverKey === key ? 'ring-2 ring-amber ring-inset' : ''}`}
                        {...dropHandlers(t, i, 'free')}
                      >
                        {label ? <NamePill role="free" name={label} draggable={canWrite} dragPayload={{ freeSlotId: slot.id }} /> : <span className="text-muted">—</span>}
                      </td>
                      <td key={`${t}-squad`} className={cell}><PowerBar value={slot?.members?.first_squad_power} max={maxByTeam[t].freeMax.squad} color={SQUAD_COLOR} /></td>
                      <td key={`${t}-hero`} className={cell}><PowerBar value={slot?.members?.hero_power} max={maxByTeam[t].freeMax.hero} color={HERO_COLOR} /></td>
                    </>
                  )
                })}
              </tr>
            )
          })}

          {positions.map((no) => {
            const mainHasAny = teams.some((t) => getRoleTotals(dataByTeam, t, no, 'main'))
            const switchSubHasAny = teams.some((t) => getRoleTotals(dataByTeam, t, no, 'switch') || getRoleTotals(dataByTeam, t, no, 'sub'))
            const showMain = hideEmpty ? mainHasAny : true
            const showSwitchSub = hideEmpty ? switchSubHasAny : true
            if (!showMain && !showSwitchSub) return null
            const rowCount = (showMain ? 1 : 0) + (showSwitchSub ? 1 : 0)

            return (
              <>
                {showMain && (
                  <tr key={`${no}-main`} className="border-t-2 border-border">
                    <td rowSpan={rowCount} className={cell}>{no}</td>
                    {teams.map((t) => {
                      const totals = getRoleTotals(dataByTeam, t, no, 'main')
                      return (
                        <>
                          <NameCell key={`${t}-name`} team={t} dropRole="main" positionNo={no} list={totals?.list || []} />
                          <td key={`${t}-squad`} className={cell}><PowerBar value={totals?.squad} max={maxByTeam[t].mainMax.squad} color={SQUAD_COLOR} /></td>
                          <td key={`${t}-hero`} className={cell}><PowerBar value={totals?.hero} max={maxByTeam[t].mainMax.hero} color={HERO_COLOR} /></td>
                        </>
                      )
                    })}
                  </tr>
                )}
                {showSwitchSub && (
                  <tr key={`${no}-switchsub`} className={showMain ? 'border-t border-border' : 'border-t-2 border-border'}>
                    {!showMain && <td rowSpan={rowCount} className={cell}>{no}</td>}
                    {teams.map((t) => {
                      const sw = getRoleTotals(dataByTeam, t, no, 'switch')
                      const su = getRoleTotals(dataByTeam, t, no, 'sub')
                      const combinedList = [...(sw?.list || []), ...(su?.list || [])]
                      const combinedSquad = (sw?.squad || 0) + (su?.squad || 0)
                      const combinedHero = (sw?.hero || 0) + (su?.hero || 0)
                      return (
                        <>
                          <NameCell key={`${t}-name`} team={t} dropRole="switch" positionNo={no} list={combinedList} />
                          <td key={`${t}-squad`} className={cell}><PowerBar value={combinedSquad} max={maxByTeam[t].combinedMax.squad} color={SQUAD_COLOR} /></td>
                          <td key={`${t}-hero`} className={cell}><PowerBar value={combinedHero} max={maxByTeam[t].combinedMax.hero} color={HERO_COLOR} /></td>
                        </>
                      )
                    })}
                  </tr>
                )}
              </>
            )
          })}

          {positions.length === 0 && (
            <tr>
              <td colSpan={1 + teams.length * 3} className="px-3 py-6 text-center text-muted">
                No positions configured for this event type yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
