import { useState } from 'react'
import { formatPower, parsePowerInput } from '../lib/format'

// Reused for both power fields (millions, e.g. "42.3" -> 42300000) and plain
// numbers like Level (pass formatDisplay/toEditValue/parseEditValue to
// override the millions behavior).
export default function EditableNumberCell({
  value,
  onSave,
  formatDisplay = formatPower,
  toEditValue = (v) => (v ? (v / 1_000_000).toString() : ''),
  parseEditValue = parsePowerInput,
  placeholder = 'e.g. 42.3',
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)

  function startEditing() {
    setDraft(toEditValue(value))
    setEditing(true)
  }

  async function commit() {
    const parsed = parseEditValue(draft)
    setEditing(false)
    if (parsed === null || parsed === value) return
    setSaving(true)
    await onSave(parsed)
    setSaving(false)
  }

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.target.blur()
          if (e.key === 'Escape') setEditing(false)
        }}
        placeholder={placeholder}
        className="w-20 rounded border border-sky px-1 py-0.5 text-sm outline-none"
      />
    )
  }

  return (
    <button
      onClick={startEditing}
      className="border-b border-dashed border-border text-text hover:border-sky text-left"
      title="Click to edit"
    >
      {saving ? '…' : formatDisplay(value)}
    </button>
  )
}