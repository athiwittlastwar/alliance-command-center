import { useState } from 'react'

export default function EditableTextField({ value, onSave, className = '', placeholder = '' }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)

  function startEditing() {
    setDraft(value || '')
    setEditing(true)
  }

  async function commit() {
    setEditing(false)
    if (draft === value || !draft.trim()) return
    setSaving(true)
    await onSave(draft.trim())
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
        className={`rounded border border-sky px-1 py-0.5 outline-none ${className}`}
      />
    )
  }

  return (
    <button
      onClick={startEditing}
      className={`border-b border-dashed border-border text-left hover:border-sky ${className}`}
      title="Click to edit"
    >
      {saving ? '…' : (value || placeholder)}
    </button>
  )
}