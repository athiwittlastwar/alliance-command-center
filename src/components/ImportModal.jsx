import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { parsePowerInput, formatPower } from '../lib/format'

const FIELD_OPTIONS = [
  { key: 'ignore', label: 'Ignore this column' },
  { key: 'player_name', label: 'Player name' },
  { key: 'level', label: 'Level' },
  { key: 'first_squad_power', label: '1st squad power' },
  { key: 'hero_power', label: 'Total hero power' },
  { key: 'category', label: 'Group (R1-R5)' },
  { key: 'alliance', label: 'Alliance' },
  { key: 'status', label: 'Member status' },
  { key: 'notes', label: 'Notes' },
]

// Guesses a field for a pasted header, per your spec's column-mapping table.
const HEADER_GUESSES = {
  name: 'player_name', player: 'player_name', 'commander name': 'player_name',
  level: 'level', 'lv.': 'level', lv: 'level', 'hq level': 'level',
  'squad power': 'first_squad_power', 'first squad': 'first_squad_power', 'squad 1': 'first_squad_power',
  hero: 'hero_power', 'hero power': 'hero_power', 'total hero': 'hero_power',
  rank: 'category', category: 'category', 'alliance rank': 'category',
  guild: 'alliance', alliance: 'alliance', 'current alliance': 'alliance',
  status: 'status', remark: 'notes', notes: 'notes',
}

function guessField(header) {
  const clean = header.toLowerCase().trim()
  for (const [key, field] of Object.entries(HEADER_GUESSES)) {
    if (clean === key || clean.includes(key)) return field
  }
  return 'ignore'
}

function parseRawText(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lines.length === 0) return []
  const delimiter = lines[0].includes('\t') ? '\t' : ','
  return lines.map((l) => l.split(delimiter).map((c) => c.trim()))
}

const ROW_STATUS_LABEL = {
  ready: { label: 'Ready to import', bg: '#33b58722', text: '#0f6e56' },
  update: { label: 'Existing member update', bg: '#2e9bd622', text: '#0c447c' },
  alliance_conflict: { label: 'Alliance conflict', bg: '#e2504f22', text: '#791f1f' },
  invalid: { label: 'Invalid value', bg: '#e2504f22', text: '#791f1f' },
  missing: { label: 'Missing required info', bg: '#f0a63c22', text: '#854f0b' },
}

export default function ImportModal({ alliances, existingMembers, onClose, onImported }) {
  const [step, setStep] = useState('paste') // paste -> map -> preview
  const [rawText, setRawText] = useState('')
  const [hasHeader, setHasHeader] = useState(true)
  const [table, setTable] = useState([])
  const [mapping, setMapping] = useState({}) // columnIndex -> field key
  const [rowIncluded, setRowIncluded] = useState({})
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState(null)

  function handleDetect() {
    const parsed = parseRawText(rawText)
    if (parsed.length === 0) return
    setTable(parsed)
    const headerRow = hasHeader ? parsed[0] : parsed[0].map((_, i) => `Column ${i + 1}`)
    const guessed = {}
    headerRow.forEach((h, i) => { guessed[i] = guessField(h) })
    setMapping(guessed)
    setStep('map')
  }

  const dataRows = useMemo(() => (hasHeader ? table.slice(1) : table), [table, hasHeader])
  const headerRow = hasHeader ? table[0] : table[0]?.map((_, i) => `Column ${i + 1}`) || []

  const preview = useMemo(() => {
    const allianceByName = new Map()
    alliances.forEach((a) => {
      allianceByName.set(a.name.toLowerCase(), a)
      if (a.abbreviation) allianceByName.set(a.abbreviation.toLowerCase(), a)
    })
    const memberByName = new Map()
    existingMembers.forEach((m) => memberByName.set(m.player_name.toLowerCase(), m))

    const fieldIndex = {}
    Object.entries(mapping).forEach(([colIdx, field]) => {
      if (field !== 'ignore') fieldIndex[field] = Number(colIdx)
    })

    return dataRows.map((row, i) => {
      const get = (field) => (fieldIndex[field] !== undefined ? row[fieldIndex[field]] : '')

      const playerName = get('player_name')?.trim()
      const levelRaw = get('level')
      const squadRaw = get('first_squad_power')
      const heroRaw = get('hero_power')
      const categoryRaw = get('category')?.trim().toUpperCase()
      const allianceRaw = get('alliance')?.trim()
      const statusRaw = get('status')?.trim().toLowerCase()
      const notes = get('notes')

      const squadPower = squadRaw ? parsePowerInput(squadRaw) : null
      const heroPower = heroRaw ? parsePowerInput(heroRaw) : null
      const category = ['R1', 'R2', 'R3', 'R4', 'R5'].includes(categoryRaw) ? categoryRaw : null
      const matchedAlliance = allianceRaw ? allianceByName.get(allianceRaw.toLowerCase()) : null
      const existing = playerName ? memberByName.get(playerName.toLowerCase()) : null

      let status = 'ready'
      let note = ''

      if (!playerName) {
        status = 'missing'
        note = 'Player name is required.'
      } else if (allianceRaw && !matchedAlliance) {
        status = 'invalid'
        note = `"${allianceRaw}" doesn't match an existing alliance.`
      } else if (categoryRaw && !category) {
        status = 'invalid'
        note = `"${categoryRaw}" isn't a valid group (R1-R5).`
      } else if (existing && matchedAlliance && existing.alliance_id !== matchedAlliance.id) {
        status = 'alliance_conflict'
        note = `Currently in a different alliance — will be transferred.`
      } else if (existing) {
        status = 'update'
        note = 'Matches an existing member by name.'
      }

      return {
        rowIndex: i,
        playerName,
        level: levelRaw ? Number(levelRaw) : null,
        squadPower,
        heroPower,
        category,
        allianceId: matchedAlliance?.id || existing?.alliance_id || null,
        status: statusRaw || 'active',
        notes,
        rowStatus: status,
        note,
        existingId: existing?.id || null,
      }
    })
  }, [dataRows, mapping, alliances, existingMembers])

  function goToPreview() {
    const included = {}
    preview.forEach((r) => { included[r.rowIndex] = r.rowStatus !== 'missing' && r.rowStatus !== 'invalid' })
    setRowIncluded(included)
    setStep('preview')
  }

  async function handleConfirm() {
    setImporting(true)
    let created = 0, updated = 0, skipped = 0

    for (const row of preview) {
      if (!rowIncluded[row.rowIndex]) { skipped++; continue }

      const fields = {
        player_name: row.playerName,
        level: row.level,
        first_squad_power: row.squadPower,
        hero_power: row.heroPower,
        category: row.category,
        alliance_id: row.allianceId,
        status: row.status,
        notes: row.notes || null,
        last_updated: new Date().toISOString(),
      }
      // Drop nulls so we don't overwrite existing values with blanks on update.
      Object.keys(fields).forEach((k) => { if (fields[k] === null || fields[k] === '') delete fields[k] })

      if (row.existingId) {
        await supabase.from('members').update(fields).eq('id', row.existingId)
        updated++
      } else {
        await supabase.from('members').insert({ ...fields, status: fields.status || 'active' })
        created++
      }
    }

    setImporting(false)
    setResult({ created, updated, skipped })
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
      <div className="bg-panel rounded-2xl p-6 w-full max-w-3xl max-h-[85vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-semibold text-text">Import members</h2>
          <button onClick={onClose} className="text-muted hover:text-text text-sm">Close</button>
        </div>

        {step === 'paste' && (
          <div>
            <p className="text-sm text-muted mb-3">
              Copy rows from Excel or Google Sheets (including the header row) and paste them below.
            </p>
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={10}
              placeholder="Name	Level	Squad Power	Hero Power	Rank	Alliance"
              className="w-full rounded-lg border border-border px-3 py-2 text-sm font-mono mb-3"
            />
            <label className="flex items-center gap-2 text-sm text-text mb-4">
              <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />
              First row is a header
            </label>
            <button
              onClick={handleDetect}
              disabled={!rawText.trim()}
              className="rounded-lg bg-amber text-white text-sm font-medium px-4 py-2 disabled:opacity-60"
            >
              Detect columns
            </button>
          </div>
        )}

        {step === 'map' && (
          <div>
            <p className="text-sm text-muted mb-3">
              Confirm what each pasted column means. "Ignore" skips a column entirely.
            </p>
            <div className="space-y-2 mb-4">
              {headerRow.map((h, i) => (
                <div key={i} className="flex items-center gap-3">
                  <div className="w-40 text-sm text-text truncate">
                    <span className="text-muted text-xs block">Column {i + 1}</span>
                    {h}
                  </div>
                  <select
                    value={mapping[i] || 'ignore'}
                    onChange={(e) => setMapping({ ...mapping, [i]: e.target.value })}
                    className="flex-1 rounded-lg border border-border px-2 py-1.5 text-sm"
                  >
                    {FIELD_OPTIONS.map((f) => (
                      <option key={f.key} value={f.key}>{f.label}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <button onClick={() => setStep('paste')} className="rounded-lg border border-border px-4 py-2 text-sm text-text">
                Back
              </button>
              <button onClick={goToPreview} className="rounded-lg bg-amber text-white text-sm font-medium px-4 py-2">
                Preview {dataRows.length} rows
              </button>
            </div>
          </div>
        )}

        {step === 'preview' && !result && (
          <div>
            <div className="border border-border rounded-xl overflow-x-auto mb-4">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-bg text-muted text-left">
                    <th className="px-2 py-2"></th>
                    <th className="px-2 py-2 font-medium">Player</th>
                    <th className="px-2 py-2 font-medium">Alliance</th>
                    <th className="px-2 py-2 font-medium">Group</th>
                    <th className="px-2 py-2 font-medium">Squad</th>
                    <th className="px-2 py-2 font-medium">Hero</th>
                    <th className="px-2 py-2 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map((r) => {
                    const s = ROW_STATUS_LABEL[r.rowStatus]
                    const alliance = alliances.find((a) => a.id === r.allianceId)
                    return (
                      <tr key={r.rowIndex} className="border-t border-border">
                        <td className="px-2 py-2">
                          <input
                            type="checkbox"
                            checked={!!rowIncluded[r.rowIndex]}
                            onChange={(e) => setRowIncluded({ ...rowIncluded, [r.rowIndex]: e.target.checked })}
                          />
                        </td>
                        <td className="px-2 py-2 text-text font-medium">{r.playerName || '—'}</td>
                        <td className="px-2 py-2 text-sky">{alliance?.name || '—'}</td>
                        <td className="px-2 py-2 text-text">{r.category || '—'}</td>
                        <td className="px-2 py-2 text-text">{r.squadPower ? formatPower(r.squadPower) : '—'}</td>
                        <td className="px-2 py-2 text-text">{r.heroPower ? formatPower(r.heroPower) : '—'}</td>
                        <td className="px-2 py-2">
                          <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: s.bg, color: s.text }}>
                            {s.label}
                          </span>
                          {r.note && <div className="text-xs text-muted mt-0.5">{r.note}</div>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setStep('map')} className="rounded-lg border border-border px-4 py-2 text-sm text-text">
                Back
              </button>
              <button
                onClick={handleConfirm}
                disabled={importing}
                className="rounded-lg bg-amber text-white text-sm font-medium px-4 py-2 disabled:opacity-60"
              >
                {importing ? 'Importing…' : `Confirm import (${Object.values(rowIncluded).filter(Boolean).length} rows)`}
              </button>
            </div>
          </div>
        )}

        {result && (
          <div>
            <p className="text-sm text-text mb-4">
              Done — {result.created} created, {result.updated} updated, {result.skipped} skipped.
            </p>
            <button
              onClick={() => onImported()}
              className="rounded-lg bg-amber text-white text-sm font-medium px-4 py-2"
            >
              Close and refresh
            </button>
          </div>
        )}
      </div>
    </div>
  )
}