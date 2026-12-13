import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [recoveryMode, setRecoveryMode] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      if (session) fetchProfile(session.user.id)
      else setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (_event === 'PASSWORD_RECOVERY') {
        setSession(session)
        setRecoveryMode(true)
        setLoading(false)
        // Redirect to reset-password page using hash navigation (HashRouter)
        window.location.hash = '/reset-password'
        return
      }
      setSession(session)
      if (session) fetchProfile(session.user.id)
      else {
        setProfile(null)
        setRecoveryMode(false)
        setLoading(false)
        window.__shepIsAdmin = false
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  async function fetchProfile(userId) {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single()
    setProfile(data)
    setLoading(false)
    // Phase 7 airtable-proxy rollout gate (lib/airtable.js) — those are plain
    // utility files with no React context, so this is how they learn the role.
    window.__shepIsAdmin = data?.role === 'admin'
  }

  const isAdmin = profile?.role === 'admin'
  const isVA = profile?.role === 'va'
  // Stuff2Sold consignors (outside people) only ever see /my-items.
  const isConsignor = !isAdmin && !!profile?.stuff2sold_consignor

  // Admins can access everything. VAs get properties access. Other users need explicit flags.
  const permissions = {
    properties: isAdmin || isVA || !!profile?.can_view_properties,
    llcs: isAdmin || !!profile?.can_view_llcs,
    chickens: isAdmin || !!profile?.can_view_chickens,
    editTenants: isAdmin || isVA,
    manageMaintenance: isAdmin || isVA,
    logPayments: isAdmin || isVA,
    documents: isAdmin || !!profile?.can_view_documents,
    deals: isAdmin || isVA || !!profile?.can_view_deals,
    // Admin shortcut added because these routes are now actually gated by
    // PermRoute (previously ProtectedRoute-only) — without it, admin
    // would need the flag set on their own profile like anyone else,
    // which the Admin > Users toggle table already assumed was the case.
    can_view_tasks:    isAdmin || !!profile?.can_view_tasks,
    can_view_recipes:  isAdmin || !!profile?.can_view_recipes,
    can_view_tools:    isAdmin || !!profile?.can_view_tools,
    can_view_files:    isAdmin || !!profile?.can_view_files,
    can_view_listings: isAdmin || !!profile?.can_view_listings,
    can_view_triage:     isAdmin || isVA || !!profile?.can_view_triage,
    can_view_backlog:    isAdmin || !!profile?.can_view_backlog,
    can_view_happy_cuts: isAdmin || !!profile?.can_view_happy_cuts,
    can_view_finances:   isAdmin || !!profile?.can_view_finances,
    can_view_bank_dashboard: isAdmin || !!profile?.can_view_bank_dashboard,
    can_view_insurance:  isAdmin || !!profile?.can_view_insurance,
    can_view_fleet:      isAdmin || !!profile?.can_view_fleet,
    can_view_workstreams: isAdmin || !!profile?.can_view_workstreams,
    can_view_bookkeeping: isAdmin || !!profile?.can_view_bookkeeping,
    can_view_messages:    isAdmin || isVA || !!profile?.can_view_messages,
    can_view_youtube:     isAdmin || !!profile?.can_view_youtube,
    // Gates rows marked Visibility="Restricted" in Airtable (the family health
    // plan) separately, so the property side can be shared without it.
    can_view_health_policies: isAdmin || !!profile?.can_view_health_policies,
  }

  return (
    <AuthContext.Provider value={{ session, profile, loading, isAdmin, isVA, isConsignor, permissions, recoveryMode }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
