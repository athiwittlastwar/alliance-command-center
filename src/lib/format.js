// Power values are stored as plain numbers (e.g. 42300000) and shown in
// millions/billions, per the spec's "displayed in millions" requirement.

export function formatPower(value) {
  if (value === null || value === undefined) return '—'
  const n = Number(value)
  if (Number.isNaN(n)) return '—'
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(2) + 'B'
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M'
  return n.toLocaleString()
}

// Convert a value the user typed (in millions, e.g. "42.3") back into the
// raw stored number (42300000). Also accepts plain numbers and "35.6M" style.
export function parsePowerInput(input) {
  const cleaned = String(input).trim().toUpperCase().replace(/,/g, '')
  const isBillions = cleaned.endsWith('B')
  const isMillions = cleaned.endsWith('M')
  const numeric = parseFloat(cleaned.replace(/[BM]$/, ''))
  if (Number.isNaN(numeric)) return null
  if (isBillions) return numeric * 1_000_000_000
  if (isMillions) return numeric * 1_000_000
  // Bare number with no suffix: treat as millions, since that's how
  // we display it (matches the "type 42.3" inline-edit convention).
  return numeric * 1_000_000
}