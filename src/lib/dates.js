// Calendar-day helpers that work entirely in local time and deliberately
// avoid Date#toISOString() for date math — that method always returns UTC,
// which silently shifts the date by one day for anyone not in the UTC+0
// timezone (this caused a real bug: assignments/date ranges were off by a
// day for users ahead of UTC, e.g. Thailand at UTC+7).

function pad(n) {
  return String(n).padStart(2, '0')
}

export function toDateStr(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function todayStr() {
  return toDateStr(new Date())
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() + days)
  return toDateStr(dt)
}

export function startOfWeekStr(dateStr = todayStr()) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  const day = dt.getDay() === 0 ? 6 : dt.getDay() - 1
  dt.setDate(dt.getDate() - day)
  return toDateStr(dt)
}

export function startOfMonthStr(dateStr = todayStr()) {
  const [y, m] = dateStr.split('-').map(Number)
  return `${y}-${pad(m)}-01`
}

export function endOfMonthStr(dateStr = todayStr()) {
  const [y, m] = dateStr.split('-').map(Number)
  const dt = new Date(y, m, 0) // day 0 of next month = last day of this month
  return toDateStr(dt)
}

export function formatDateDay(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short', year: '2-digit' })
}