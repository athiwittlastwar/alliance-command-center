import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'

const ACTION_STYLE = {
  insert: { bg: '#33b58722', text: '#0f6e56' },
  update: { bg: '#2e9bd622', text: '#0c447c' },
  delete: { bg: '#e2504f22', text: '#791f1f' },
  transfer: { bg: '#7a6fd122', text: '#4a3f96' },
}

function summarize(entry) {
  const fields = new Set([
    ...Object.keys(entry.old_data || {}),
    ...Object.keys(entry.new_data || {}),
  ])
  if (fields.size === 0) return '—'
  return [...fields]
    .map((f) => {
      const from = entry.old_data?.[f]
      const to = entry.new_data?.[f]
      if (entry.action === 'insert') return `${f}: ${to ?? '—'}`
      if (entry.action === 'delete') return `${f}: ${from ?? '—'}`
      return `${f}: ${from ?? '—'} → ${to ?? '—'}`
    })
    .join(', ')
}

export default function AuditLog() {
  const { profile } = useAuth()
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tableFilter, setTableFilter] = useState('all')

  useEffect(() => {
    if (profile?.role === 'admin') loadData()
  }, [profile])

  async function loadData() {
    setLoading(true)
    setError('')
    const { data, error } = await supabase
      .from('audit_log')
      .select('*, profiles(display_name)')
      .order('changed_at', { ascending: false })
      .limit(200)
    if (error) setError(error.message)
    setEntries(data ?? [])
    setLoading(false)
  }

  if (profile?.role !== 'admin') {
    return (
      <div>
        <h1 className="text-xl font-semibold text-text mb-4">Audit log</h1>
        <div className="bg-panel border border-border rounded-2xl p-6 text-muted text-sm">
          Administrator access only.
        </div>
      </div>
    )
  }

  if (loading) return <div className="text-muted text-sm">Loading audit log…</div>

  const tables = [...new Set(entries.map((e) => e.table_name))]
  const filtered = tableFilter === 'all' ? entries : entries.filter((e) => e.table_name === tableFilter)

  return (
    <div>
      <h1 className="text-xl font-semibold text-text mb-1">🧾 Audit log</h1>
      <p className="text-sm text-muted mb-4">
        The most recent 200 changes across the app. Logging started when this feature was added —
        earlier changes aren't recorded.
      </p>

      {error && (
        <p className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-lg px-3 py-2 mb-4">
          {error}
        </p>
      )}

      <select
        value={tableFilter}
        onChange={(e) => setTableFilter(e.target.value)}
        className="mb-4 rounded-lg border border-border bg-panel px-2 py-1.5 text-sm text-text"
      >
        <option value="all">All areas</option>
        {tables.map((t) => <option key={t} value={t}>{t}</option>)}
      </select>

      <div className="bg-panel border border-border rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-bg text-muted text-left">
              <th className="px-3 py-2 font-medium">When</th>
              <th className="px-3 py-2 font-medium">Who</th>
              <th className="px-3 py-2 font-medium">Area</th>
              <th className="px-3 py-2 font-medium">Action</th>
              <th className="px-3 py-2 font-medium">What changed</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((e) => (
              <tr key={e.id} className="border-t border-border align-top">
                <td className="px-3 py-2 text-muted text-xs whitespace-nowrap">
                  {new Date(e.changed_at).toLocaleString()}
                </td>
                <td className="px-3 py-2 text-text">{e.profiles?.display_name || 'Unknown'}</td>
                <td className="px-3 py-2 text-sky">{e.table_name}</td>
                <td className="px-3 py-2">
                  <span
                    className="text-xs px-2 py-0.5 rounded-full"
                    style={ACTION_STYLE[e.action] || { bg: '#7c8a9722', text: '#5f5e5a' }}
                  >
                    {e.action}
                  </span>
                </td>
                <td className="px-3 py-2 text-text text-xs">{summarize(e)}</td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted">
                  No activity logged yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}