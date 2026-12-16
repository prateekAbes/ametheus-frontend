import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react'
import { useAuth, useClerk, useUser } from '@clerk/react'
import { setAuthTokenGetter, setAuthUserEmailGetter, resolveMediaUrl } from '../services/apiClient'
import { syncUser, getCurrentUserProfile, UserProfile } from '../services/auth'

export type CanonicalRole = 'PLAYER' | 'ORGANIZER' | 'SUPER_ADMIN'

/**
 * Normalizes role across backend MongoDB documents, Clerk metadata, and session tokens.
 * Handles case variations, underscores, and legacy aliases.
 */
export function normalizeRole(rawRole: any, email?: string): CanonicalRole {
  const cleanEmail = (email || '').trim().toLowerCase()
  if (cleanEmail === 'admin@ametheus.gg' || cleanEmail === 'pk.4081988@gmail.com') {
    return 'SUPER_ADMIN'
  }
  if (!rawRole) return 'PLAYER'

  const r = String(rawRole).trim().toLowerCase().replace(/[\s\-_]/g, '')
  if (r === 'superadmin' || r === 'admin' || r === 'root') {
    return 'SUPER_ADMIN'
  }
  if (
    r === 'organizer' ||
    r === 'tournamentadmin' ||
    r === 'matcharbiter' ||
    r === 'communitymoderator' ||
    r === 'moderator'
  ) {
    return 'ORGANIZER'
  }
  return 'PLAYER'
}

interface AuthContextValue {
  profile: UserProfile | null
  role: CanonicalRole
  displayName: string
  avatarUrl: string
  googleAvatarUrl: string
  isLoading: boolean
  isSignedIn: boolean
  isPlayer: boolean
  isOrganizer: boolean
  isSuperAdmin: boolean
  refreshProfile: () => Promise<UserProfile | null>
  updateLocalProfile: (updates: Partial<UserProfile>) => void
}

const AuthContext = createContext<AuthContextValue>({
  profile: null,
  role: 'PLAYER',
  displayName: 'Contender',
  avatarUrl: '',
  googleAvatarUrl: '',
  isLoading: true,
  isSignedIn: false,
  isPlayer: false,
  isOrganizer: false,
  isSuperAdmin: false,
  refreshProfile: async () => null,
  updateLocalProfile: () => {},
})

export function useAuthContext() {
  return useContext(AuthContext)
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { getToken, isSignedIn: clerkSignedIn, isLoaded: isAuthLoaded } = useAuth()
  const clerk = useClerk()
  const { user, isLoaded: isUserLoaded } = useUser()
  const [profile, setProfile] = useState<UserProfile | null>(() => {
    if (typeof window !== 'undefined') {
      const dev = sessionStorage.getItem('ametheus_dev_role') || localStorage.getItem('ametheus_dev_role')
      if (dev === 'SUPER_ADMIN') {
        return {
          id: 'admin_dev_123',
          clerk_user_id: 'user_admin_dev_123',
          email: 'admin@ametheus.gg',
          username: 'superadmin',
          display_name: 'Ametheus Super Admin',
          role: 'SUPER_ADMIN',
          has_chosen_username: true,
        } as any
      }
    }
    return null
  })
  const [isLoading, setIsLoading] = useState(() => {
    if (typeof window !== 'undefined') {
      const dev = sessionStorage.getItem('ametheus_dev_role') || localStorage.getItem('ametheus_dev_role')
      if (dev === 'SUPER_ADMIN') return false
    }
    return true
  })

  const isSyncingRef = React.useRef(false)
  const syncedUserIdRef = React.useRef<string | null>(null)
  const syncPromiseRef = React.useRef<{ userId: string; promise: Promise<UserProfile | null> } | null>(null)
  const rateLimitedUntilRef = React.useRef<number>(0)
  const profileRef = React.useRef<UserProfile | null>(profile)
  const clerkRef = React.useRef(clerk)
  const clerkSignedInRef = React.useRef(Boolean(clerkSignedIn))
  const getTokenRef = React.useRef(getToken)
  const userEmailRef = React.useRef<string | null>(user?.primaryEmailAddress?.emailAddress || null)

  profileRef.current = profile
  clerkRef.current = clerk
  clerkSignedInRef.current = Boolean(clerkSignedIn)
  getTokenRef.current = getToken
  userEmailRef.current = user?.primaryEmailAddress?.emailAddress || null

  const tokenGetterFn = useCallback(async (options?: { skipCache?: boolean }) => {
    try {
      if (clerkSignedInRef.current) {
        const tok = await getTokenRef.current(options)
        if (tok) return tok
      }
      const liveSession = (clerkRef.current as any)?.session
      if (liveSession && typeof liveSession.getToken === 'function') {
        return await liveSession.getToken(options)
      }
      return null
    } catch {
      return null
    }
  }, [])

  const emailGetterFn = useCallback(() => userEmailRef.current, [])

  // Register stable ref-backed getters synchronously so child mount effects never get null
  // right after setSignUpActive before React re-renders.
  setAuthTokenGetter(tokenGetterFn)
  setAuthUserEmailGetter(emailGetterFn)

  useEffect(() => {
    setAuthTokenGetter(tokenGetterFn)
    setAuthUserEmailGetter(emailGetterFn)
  }, [tokenGetterFn, emailGetterFn])

  const loadProfile = useCallback(
    async (forceSync = false): Promise<UserProfile | null> => {
      const devMock = typeof window !== 'undefined' ? (sessionStorage.getItem('ametheus_dev_role') || localStorage.getItem('ametheus_dev_role')) : null
      if (devMock === 'SUPER_ADMIN') {
        let cachedData: any = {}
        try {
          const cached = localStorage.getItem('ametheus_user_profile_admin_dev_123')
          if (cached) cachedData = JSON.parse(cached)
        } catch {}

        const devProfile = {
          id: 'admin_dev_123',
          clerk_user_id: 'user_admin_dev_123',
          email: 'admin@ametheus.gg',
          username: 'superadmin',
          display_name: 'Ametheus Super Admin',
          role: 'SUPER_ADMIN',
          has_chosen_username: true,
          avatar_url: profile?.avatar_url || cachedData?.avatar_url || '',
          avatar_source: profile?.avatar_source || cachedData?.avatar_source || 'DEFAULT',
          ...cachedData,
        } as any
        setProfile(devProfile)
        setIsLoading(false)
        return devProfile
      }

      // Wait until Clerk auth state is fully resolved
      if (!isAuthLoaded || !isUserLoaded) return null

      // 1. Not signed in with Clerk: clear profile
      if (!clerkSignedIn || !user) {
        syncedUserIdRef.current = null
        syncPromiseRef.current = null
        rateLimitedUntilRef.current = 0
        isSyncingRef.current = false
        setProfile(null)
        setIsLoading(false)
        return null
      }

      // If already synced this specific user during this session and not forcing, reuse cached profile
      if (syncedUserIdRef.current === user.id && !forceSync && profileRef.current) {
        setIsLoading(false)
        return profileRef.current
      }

      // If an auth sync for this user is already in-flight, await the shared promise cleanly
      if (syncPromiseRef.current?.userId === user.id && !forceSync) {
        return await syncPromiseRef.current.promise
      }

      // Respect temporary 429 cooldown instead of immediately looping /auth/sync or /auth/me
      if (!forceSync && Date.now() < rateLimitedUntilRef.current) {
        setIsLoading(false)
        return profileRef.current
      }

      isSyncingRef.current = true
      const runSync = async (): Promise<UserProfile | null> => {
        const storageKey = `ametheus_user_profile_${user.id}`
        const userEmail =
          user.primaryEmailAddress?.emailAddress ||
          user.emailAddresses?.[0]?.emailAddress ||
          `${user.id}@ametheus.gg`
        const clerkUsername = user.username?.trim() || ''
        const metadataUsername =
          ((user.unsafeMetadata as any)?.username as string)?.trim() ||
          ((user.publicMetadata as any)?.username as string)?.trim() ||
          ''
        // Canonical username resolution: prioritize dedicated Clerk username, then metadata username.
        // Under no circumstances fall back to firstName, email prefix, or user ID!
        const canonicalUsername = clerkUsername || metadataUsername || ''
        const hasChosenUsername =
          Boolean(clerkUsername) ||
          Boolean(metadataUsername) ||
          Boolean((user.unsafeMetadata as any)?.has_chosen_username) ||
          Boolean((user.publicMetadata as any)?.has_chosen_username)
        const username = canonicalUsername
        const displayName =
          user.fullName?.trim() ||
          canonicalUsername ||
          user.firstName?.trim() ||
          'Contender'
        const incomingGooglePic = user.imageUrl || undefined

        // Metadata-indicated role (if set on Clerk user)
        const metadataRole =
          (user.publicMetadata as any)?.role ||
          (user.unsafeMetadata as any)?.role ||
          undefined

        // 2. Initial warm cache read (optimistic display ONLY when NOT force-syncing)
        if (!forceSync) {
          try {
            const cached = localStorage.getItem(storageKey)
            if (cached) {
              const parsed = JSON.parse(cached)
              if (
                parsed &&
                (parsed.id === user.id ||
                  parsed.clerk_user_id === user.id ||
                  parsed.email?.toLowerCase() === userEmail.toLowerCase())
              ) {
                parsed.role = normalizeRole(parsed.role || metadataRole, userEmail)
                if (clerkUsername && parsed.username !== clerkUsername) {
                  parsed.username = clerkUsername
                }
                setProfile(parsed)
              }
            }
          } catch {
            // Ignore cache read failures
          }
        }

        // Helper to prioritize elevated roles
        const pickHigherRole = (r1: CanonicalRole, r2: CanonicalRole): CanonicalRole => {
          if (r1 === 'SUPER_ADMIN' || r2 === 'SUPER_ADMIN') return 'SUPER_ADMIN'
          if (r1 === 'ORGANIZER' || r2 === 'ORGANIZER') return 'ORGANIZER'
          return 'PLAYER'
        }

        // 3. Authoritative sync with backend MongoDB
        try {
          const token = await getTokenRef.current()
          if (token) {
            const synced = await syncUser(
              {
                clerk_user_id: user.id,
                email: userEmail,
                username,
                display_name: displayName,
                google_avatar_url: incomingGooglePic,
                has_chosen_username: hasChosenUsername,
              },
              token
            )

            if (synced && synced.id) {
              const metaCanonical = normalizeRole(metadataRole, userEmail)
              const backendCanonical = normalizeRole(synced.role, userEmail)
              const canonical = pickHigherRole(metaCanonical, backendCanonical)
              const cleanEmail =
                user.primaryEmailAddress?.emailAddress ||
                (synced.email && !synced.email.endsWith('@ametheus.gg') ? synced.email : userEmail)
              const finalProfile: UserProfile = {
                ...synced,
                email: cleanEmail,
                avatar_url: synced.avatar_url ? resolveMediaUrl(synced.avatar_url) : (profileRef.current?.avatar_url || ''),
                google_avatar_url: synced.google_avatar_url || incomingGooglePic,
                role: canonical as any,
              }
              syncedUserIdRef.current = user.id
              setProfile(finalProfile)
              try {
                localStorage.setItem(storageKey, JSON.stringify(finalProfile))
              } catch {}
              return finalProfile
            }
          }
        } catch (syncErr: any) {
          // On 429 rate-limit, enforce Retry-After cooldown and do NOT fire extra /auth/me fallback
          if (syncErr?.statusCode === 429) {
            const retrySec = Number(syncErr?.retryAfterSeconds) || 5
            rateLimitedUntilRef.current = Date.now() + retrySec * 1000
          } else {
            // Non-429 fallback: try fetching /auth/me with explicit token
            try {
              const token = await getTokenRef.current()
              const me = await getCurrentUserProfile(token)
              if (me && me.id) {
                const metaCanonical = normalizeRole(metadataRole, userEmail)
                const backendCanonical = normalizeRole(me.role, userEmail)
                const canonical = pickHigherRole(metaCanonical, backendCanonical)
                const cleanEmail =
                  user.primaryEmailAddress?.emailAddress ||
                  (me.email && !me.email.endsWith('@ametheus.gg') ? me.email : userEmail)
                const finalProfile: UserProfile = {
                  ...me,
                  email: cleanEmail,
                  avatar_url: me.avatar_url ? resolveMediaUrl(me.avatar_url) : (profileRef.current?.avatar_url || ''),
                  google_avatar_url: me.google_avatar_url || incomingGooglePic,
                  role: canonical as any,
                }
                syncedUserIdRef.current = user.id
                setProfile(finalProfile)
                try {
                  localStorage.setItem(storageKey, JSON.stringify(finalProfile))
                } catch {}
                return finalProfile
              }
            } catch {}
          }
        }

        // 4. Offline / network fallback: construct authoritative fallback profile
        const fallbackCanonical = normalizeRole(metadataRole, userEmail)
        const fallbackProfile: UserProfile = {
          ...(profileRef.current || {
            id: user.id,
            clerk_user_id: user.id,
            email: userEmail,
            username,
            display_name: displayName,
            avatar_url: '',
            google_avatar_url: incomingGooglePic,
            role: fallbackCanonical as any,
            inr_balance: '0.00',
            inr_balance_paise: 0,
            inr_reserved_paise: 0,
            has_chosen_username: hasChosenUsername,
            needs_username: !hasChosenUsername,
          }),
          role: fallbackCanonical as any,
          has_chosen_username: hasChosenUsername,
          needs_username: !hasChosenUsername,
        }
        setProfile(fallbackProfile)
        syncedUserIdRef.current = user.id
        return fallbackProfile
      }

      const activePromise = runSync().finally(() => {
        if (syncPromiseRef.current?.promise === activePromise) {
          syncPromiseRef.current = null
        }
        isSyncingRef.current = false
        setIsLoading(false)
      })
      syncPromiseRef.current = { userId: user.id, promise: activePromise }
      return await activePromise
    },
    [
      isAuthLoaded,
      isUserLoaded,
      clerkSignedIn,
      user?.id,
      user?.username,
      (user?.unsafeMetadata as any)?.username,
      user?.primaryEmailAddress?.emailAddress,
    ]
  )

  useEffect(() => {
    loadProfile()
  }, [loadProfile])

  useEffect(() => {
    const handleProfileUpdate = () => {
      loadProfile(true)
    }
    window.addEventListener('ametheus:profile_updated', handleProfileUpdate)
    return () => {
      window.removeEventListener('ametheus:profile_updated', handleProfileUpdate)
    }
  }, [loadProfile])

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    return await loadProfile(true)
  }, [loadProfile])

  const updateLocalProfile = useCallback((updates: Partial<UserProfile>) => {
    setProfile((prev) => {
      const updated: UserProfile | null = prev
        ? { ...prev, ...updates }
        : (updates.id || updates.clerk_user_id ? (updates as UserProfile) : null)
      if (!updated) return prev
      try {
        const storageKey = `ametheus_user_profile_${updated.clerk_user_id || updated.id}`
        localStorage.setItem(storageKey, JSON.stringify(updated))
      } catch {}
      return updated
    })
  }, [])

  const effectiveRole: CanonicalRole = useMemo(() => {
    if (!profile) return 'PLAYER'
    return normalizeRole(profile.role, profile.email)
  }, [profile])

  const effectiveDisplayName = useMemo(() => {
    return (
      profile?.username ||
      profile?.display_name ||
      user?.username ||
      'Contender'
    )
  }, [profile?.username, profile?.display_name, user?.username])

  const googleAvatarUrl = useMemo(() => {
    return user?.imageUrl || profile?.google_avatar_url || ''
  }, [user?.imageUrl, profile?.google_avatar_url])

  const effectiveAvatarUrl = useMemo(() => {
    return profile?.avatar_url ? resolveMediaUrl(profile.avatar_url) : ''
  }, [profile?.avatar_url])

  const isSignedIn = !!clerkSignedIn || !!profile
  const isPlayer = isSignedIn
  const isOrganizer = effectiveRole === 'ORGANIZER' || effectiveRole === 'SUPER_ADMIN'
  const isSuperAdmin = effectiveRole === 'SUPER_ADMIN'

  return (
    <AuthContext.Provider
      value={{
        profile,
        role: effectiveRole,
        displayName: effectiveDisplayName,
        avatarUrl: effectiveAvatarUrl,
        googleAvatarUrl,
        isLoading,
        isSignedIn,
        isPlayer,
        isOrganizer,
        isSuperAdmin,
        refreshProfile,
        updateLocalProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
