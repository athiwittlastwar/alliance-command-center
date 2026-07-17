import { useState } from 'react'
import { BATTLEFIELD_ICON_BASE } from '../lib/battlefieldLayouts'

function NodeIcon({ icon, label, size = 46 }) {
  const [failed, setFailed] = useState(!icon)
  return (
    <div
      className="relative mx-auto flex items-center justify-center rounded-lg border border-border bg-panel"
      style={{ width: size, height: size }}
    >
      {!failed && (
        <img
          src={BATTLEFIELD_ICON_BASE + icon}
          alt=""
          className="absolute inset-0 h-full w-full rounded-lg object-cover"
          onError={() => setFailed(true)}
        />
      )}
      {failed && <span className="text-lg font-semibold text-text">{label}</span>}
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

// Pure reference diagram now — structure + number only. Who's assigned
// where lives entirely in BattlefieldRoster's table, so this same map
// works for both Team A and Team B without needing to change per team.
// onPositionClick / onAssignDrop still fire so it keeps working as the
// click/drag target for assignment, just without rendering names.
export default function BattlefieldMap({ layout, onPositionClick, onAssignDrop }) {
  const [dragOverPos, setDragOverPos] = useState(null)

  if (!layout) {
    return (
      <div className="rounded-2xl border border-border bg-panel p-6 text-sm text-muted">
        No map layout configured yet for this event type.
      </div>
    )
  }

  function handleDrop(positionNo, e) {
    e.preventDefault()
    setDragOverPos(null)
    const payload = readDropPayload(e)
    if (payload && onAssignDrop) onAssignDrop(positionNo, payload)
  }
  function dragHandlers(positionNo) {
    return {
      onDragOver: (e) => e.preventDefault(),
      onDragEnter: (e) => { e.preventDefault(); setDragOverPos(positionNo) },
      onDragLeave: () => setDragOverPos((cur) => (cur === positionNo ? null : cur)),
      onDrop: (e) => handleDrop(positionNo, e),
    }
  }

  if (layout.type === 'uniform') {
    const hasBg = !!layout.backgroundImage
    return (
      <div
        className={`relative mx-auto rounded-2xl ${hasBg ? '' : 'bg-hover'}`}
        style={
          hasBg
            ? {
                width: '100%',
                maxWidth: 460,
                aspectRatio: layout.backgroundAspect,
                backgroundImage: `url(${BATTLEFIELD_ICON_BASE}${layout.backgroundImage})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat',
              }
            : { width: '100%', maxWidth: 460, height: 340, padding: 20, boxSizing: 'border-box' }
        }
      >
        {layout.positions.map((pos) => (
          <div
            key={pos.no}
            className={`text-center cursor-pointer rounded-lg ${dragOverPos === pos.no ? 'ring-2 ring-amber' : ''}`}
            style={{
              position: 'absolute',
              left: `${pos.x}%`,
              top: `${pos.y}%`,
              width: hasBg ? 30 : 92,
              transform: 'translate(-50%, -50%)',
            }}
            onClick={() => onPositionClick?.(pos.no)}
            {...dragHandlers(pos.no)}
          >
            {hasBg ? (
              <div
                className="mx-auto flex items-center justify-center rounded-full text-sm font-semibold text-white"
                style={{ width: 28, height: 28, background: 'rgba(0,0,0,0.55)', border: '1.5px solid rgba(255,255,255,0.7)' }}
              >
                {pos.no}
              </div>
            ) : (
              <>
                <NodeIcon icon={pos.icon} label={pos.no} size={pos.isCenter ? 54 : 46} />
                <div className="mt-1 truncate text-[10px] text-muted">{pos.name}</div>
              </>
            )}
          </div>
        ))}
        {!hasBg && layout.flags && (
          <>
            <div
              className="bg-sky"
              style={{
                position: 'absolute',
                left: `${layout.flags.blue.x}%`,
                top: `${layout.flags.blue.y}%`,
                width: 18,
                height: 18,
                borderRadius: 4,
                transform: 'translate(-50%, -50%) rotate(45deg)',
              }}
            />
            <div
              className="bg-danger"
              style={{
                position: 'absolute',
                left: `${layout.flags.red.x}%`,
                top: `${layout.flags.red.y}%`,
                width: 18,
                height: 18,
                borderRadius: 4,
                transform: 'translate(-50%, -50%) rotate(45deg)',
              }}
            />
          </>
        )}
      </div>
    )
  }

  const hasBuildingBg = !!layout.backgroundImage
  if (hasBuildingBg) {
    const coords = layout.positionCoords || {}
    const allPositions = layout.buildings.flatMap((b) => b.positions)
    return (
      <div
        className="relative mx-auto rounded-2xl"
        style={{
          width: '100%',
          maxWidth: 480,
          aspectRatio: layout.backgroundAspect,
          backgroundImage: `url(${BATTLEFIELD_ICON_BASE}${layout.backgroundImage})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
        }}
      >
        {allPositions.map((no) => {
          const c = coords[no]
          if (!c) return null
          return (
            <div
              key={no}
              className={`cursor-pointer rounded-full ${dragOverPos === no ? 'ring-2 ring-amber' : ''}`}
              style={{ position: 'absolute', left: `${c.x}%`, top: `${c.y}%`, transform: 'translate(-50%, -50%)' }}
              onClick={() => onPositionClick?.(no)}
              {...dragHandlers(no)}
            >
              <div
                className="flex items-center justify-center rounded-full text-xs font-semibold text-white"
                style={{ width: 24, height: 24, background: 'rgba(0,0,0,0.55)', border: '1.5px solid rgba(255,255,255,0.7)' }}
              >
                {no}
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div
      className="relative mx-auto rounded-2xl bg-hover"
      style={{ width: '100%', maxWidth: 480, height: 560, padding: 24, boxSizing: 'border-box' }}
    >
      {layout.buildings.map((b, i) => (
        <div
          key={i}
          className={`text-center rounded-lg cursor-pointer ${dragOverPos === `b${i}` ? 'ring-2 ring-amber' : ''}`}
          style={{
            position: 'absolute',
            left: `${b.x}%`,
            top: `${b.y}%`,
            width: 150,
            transform: 'translate(-50%, -50%)',
          }}
        >
          <div className="flex justify-center gap-2">
            {Array.from({ length: b.iconCount || 1 }).map((_, j) => (
              <NodeIcon key={j} icon={b.icon} label={b.name.slice(0, 2).toUpperCase()} size={48} />
            ))}
          </div>
          <div className="mt-1 text-[10px] text-muted">{b.name}</div>
          <div className="mt-1 flex flex-wrap justify-center gap-1">
            {b.positions.map((no) => (
              <span
                key={no}
                className={`rounded px-1.5 text-[11px] font-medium text-text ${dragOverPos === no ? 'ring-2 ring-amber' : 'bg-panel'}`}
                onClick={(e) => { e.stopPropagation(); onPositionClick?.(no) }}
                {...dragHandlers(no)}
              >
                {no}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
