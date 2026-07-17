import { supabase } from './supabase'

// Best-effort logging — a failed log entry should never block the actual
// action the person was trying to take, so we don't surface errors to the
// user. Supabase's client doesn't throw on RLS/permission failures though
// (it just returns { error } quietly), so we have to check that explicitly
// rather than relying on try/catch to notice.
export async function logAudit(profileId, { tableName, recordId, action, oldData, newData }) {
  console.log('[logAudit] called with', { profileId, tableName, recordId, action })
  const { error } = await supabase.from('audit_log').insert({
    table_name: tableName,
    record_id: recordId,
    action,
    changed_by: profileId,
    old_data: oldData ?? null,
    new_data: newData ?? null,
  })
  console.log('[logAudit] insert result, error =', error)
}