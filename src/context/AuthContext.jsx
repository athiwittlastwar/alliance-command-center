import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [permissions, setPermissions] = useState({}) // { members: {canView, canEdit}, ... } — only meaningful for r4
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      if (session) loadProfile(session.user.id)
      else setLoading(false)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      if (session) loadProfile(session.user.id)
      else {
        setProfile(null)
        setPermissions({})
        setLoading(false)
      }
    })

    return () => listener.subscription.unsubscribe()
  }, [])

  async function loadProfile(userId) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*, alliances(name, abbreviation)')
      .eq('id', userId)
      .single()

    if (error) console.error('Failed to load profile', error)
    setProfile(data ?? null)

    // Admin and R5 have fixed access already handled elsewhere in the app.
    // Only R4 depends on explicitly granted per-module permissions.
    if (data?.role === 'r4') {
      const { data: perms } = await supabase
        .from('module_permissions')
        .select('*')
        .eq('profile_id', userId)
      const map = {}
      ;(perms || []).forEach((p) => {
        map[p.module] = { canView: p.can_view, canEdit: p.can_edit }
      })
      setPermissions(map)
    } else {
      setPermissions({})
    }

    setLoading(false)
  }

  // For admin/r5 this always returns true, since their access is fixed.
  // For r4, it looks up what's been explicitly granted for that module.
  function can(module, action = 'view') {
    if (profile?.role === 'admin' || profile?.role === 'r5') return true
    if (profile?.role === 'r4') {
      const p = permissions[module]
      if (!p) return false
      return action === 'edit' ? !!p.canEdit : !!p.canView
    }
    return false
  }

  async function signOut() {
    await supabase.auth.signOut()
  }

  return (
    <AuthContext.Provider value={{ session, profile, permissions, can, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}