import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth, useClerk, useUser } from '@clerk/react'
import { useSignIn, useSignUp } from '@clerk/react/legacy'
import {
  AUTH_CHECK_INTERVAL_MS,
  type AuthAttemptStatus,
  type AuthFlowKind,
  DEFAULT_OAUTH_STALL_TIMEOUT_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_SSO_CALLBACK_TIMEOUT_MS,
  evaluateAuthFallbackTick,
  isTerminalAuthStatus,
} from './authLifecycleCore'

export interface UseClerkAuthLifecycleOptions {
  onVerifiedSession?: (flowKind: AuthFlowKind | null) => void | Promise<void>
  onNeedsContinuation?: () => void
  oauthStallTimeoutMs?: number
  ssoCallbackTimeoutMs?: number
  requestTimeoutMs?: number
  checkIntervalMs?: number
}

export function useClerkAuthLifecycle(options: UseClerkAuthLifecycleOptions = {}) {
  const clerk = useClerk()
  const { isSignedIn: isClerkSignedIn, isLoaded: isAuthLoaded } = useAuth()
  const { user } = useUser()
  const { signIn } = useSignIn()
  const { signUp } = useSignUp()

  const [status, setStatus] = useState<AuthAttemptStatus>('idle')
  const [flowKind, setFlowKind] = useState<AuthFlowKind | null>(null)
  const [attemptId, setAttemptId] = useState<number>(0)
  const [lifecycleNotice, setLifecycleNotice] = useState<string>('')

  const statusRef = useRef<AuthAttemptStatus>('idle')
  const flowKindRef = useRef<AuthFlowKind | null>(null)
  const activeAttemptIdRef = useRef<number>(0)
  const startedAtRef = useRef<number | null>(null)
  const wasHiddenDuringAttemptRef = useRef<boolean>(false)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const unmountedRef = useRef<boolean>(false)
  const postAuthTriggeredAttemptRef = useRef<number | null>(null)

  const onVerifiedSessionRef = useRef(options.onVerifiedSession)
  const onNeedsContinuationRef = useRef(options.onNeedsContinuation)
  onVerifiedSessionRef.current = options.onVerifiedSession
  onNeedsContinuationRef.current = options.onNeedsContinuation

  const checkIntervalMs = options.checkIntervalMs ?? AUTH_CHECK_INTERVAL_MS

  // Keep latest Clerk values accessible inside intervals & listeners without stale closures
  const clerkRef = useRef(clerk)
  const isClerkSignedInRef = useRef(isClerkSignedIn)
  const isAuthLoadedRef = useRef(isAuthLoaded)
  const userRef = useRef(user)
  const signInRef = useRef(signIn)
  const signUpRef = useRef(signUp)

  clerkRef.current = clerk
  isClerkSignedInRef.current = isClerkSignedIn
  isAuthLoadedRef.current = isAuthLoaded
  userRef.current = user
  signInRef.current = signIn
  signUpRef.current = signUp

  const clearFallbackChecker = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }, [])

  const hasActiveClerkSession = useCallback((): boolean => {
    const c = clerkRef.current as any
    if (c?.session && c.session.status === 'active') {
      return true
    }
    if (isAuthLoadedRef.current && isClerkSignedInRef.current && Boolean(userRef.current || c?.user)) {
      return true
    }
    return false
  }, [])

  const isCurrentAttempt = useCallback((id: number): boolean => {
    return !unmountedRef.current && activeAttemptIdRef.current === id && statusRef.current === 'in_progress'
  }, [])

  const completeAttempt = useCallback(
    async (id: number) => {
      if (unmountedRef.current || activeAttemptIdRef.current !== id) return
      if (isTerminalAuthStatus(statusRef.current) && statusRef.current !== 'completed') return

      clearFallbackChecker()
      statusRef.current = 'completed'
      setStatus('completed')
      setLifecycleNotice('')

      if (postAuthTriggeredAttemptRef.current === id) return
      postAuthTriggeredAttemptRef.current = id

      if (onVerifiedSessionRef.current) {
        try {
          await onVerifiedSessionRef.current(flowKindRef.current)
        } catch {
          // Caller handles post-auth errors; session remains completed
        }
      }
    },
    [clearFallbackChecker]
  )

  const cancelAttempt = useCallback(
    (message = '', targetAttemptId?: number) => {
      if (unmountedRef.current) return
      if (targetAttemptId !== undefined && activeAttemptIdRef.current !== targetAttemptId) return
      if (statusRef.current === 'completed') return

      clearFallbackChecker()
      activeAttemptIdRef.current += 1
      startedAtRef.current = null
      wasHiddenDuringAttemptRef.current = false
      statusRef.current = 'cancelled'
      flowKindRef.current = null
      setAttemptId(activeAttemptIdRef.current)
      setStatus('cancelled')
      setFlowKind(null)
      if (message) {
        setLifecycleNotice(message)
      }
    },
    [clearFallbackChecker]
  )

  const failAttempt = useCallback(
    (targetAttemptId: number, message: string) => {
      if (unmountedRef.current || activeAttemptIdRef.current !== targetAttemptId) return
      clearFallbackChecker()
      startedAtRef.current = null
      wasHiddenDuringAttemptRef.current = false
      statusRef.current = 'failed'
      setStatus('failed')
      setLifecycleNotice(message)
    },
    [clearFallbackChecker]
  )

  const timeoutAttempt = useCallback(
    (targetAttemptId: number, message: string) => {
      if (unmountedRef.current || activeAttemptIdRef.current !== targetAttemptId) return
      clearFallbackChecker()
      startedAtRef.current = null
      wasHiddenDuringAttemptRef.current = false
      statusRef.current = 'timed_out'
      setStatus('timed_out')
      setLifecycleNotice(message)
    },
    [clearFallbackChecker]
  )

  const resetToIdle = useCallback(() => {
    if (unmountedRef.current) return
    clearFallbackChecker()
    activeAttemptIdRef.current += 1
    startedAtRef.current = null
    wasHiddenDuringAttemptRef.current = false
    statusRef.current = 'idle'
    flowKindRef.current = null
    setAttemptId(activeAttemptIdRef.current)
    setStatus('idle')
    setFlowKind(null)
    setLifecycleNotice('')
  }, [clearFallbackChecker])

  const runCheckForAttempt = useCallback(
    (targetId: number, returnedViaNavigation = false) => {
      if (unmountedRef.current) {
        clearFallbackChecker()
        return
      }

      const c = clerkRef.current as any
      const currentSignInStatus = signInRef.current?.status || c?.client?.signIn?.status || null
      const currentSignUpStatus = signUpRef.current?.status || c?.client?.signUp?.status || null
      const relevantFlowStatus =
        flowKindRef.current === 'signup' || flowKindRef.current === 'verify'
          ? currentSignUpStatus
          : flowKindRef.current === 'sso_callback'
          ? currentSignUpStatus === 'missing_requirements'
            ? 'missing_requirements'
            : currentSignInStatus || currentSignUpStatus
          : currentSignInStatus

      const decision = evaluateAuthFallbackTick({
        attemptId: targetId,
        activeAttemptId: activeAttemptIdRef.current,
        status: statusRef.current,
        flowKind: flowKindRef.current,
        startedAt: startedAtRef.current,
        now: Date.now(),
        isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
        hasActiveClerkSession: hasActiveClerkSession(),
        clerkFlowStatus: relevantFlowStatus,
        isVisible: typeof document === 'undefined' ? true : document.visibilityState === 'visible',
        wasHiddenDuringAttempt: wasHiddenDuringAttemptRef.current,
        returnedViaNavigation,
        oauthStallTimeoutMs: options.oauthStallTimeoutMs ?? DEFAULT_OAUTH_STALL_TIMEOUT_MS,
        ssoCallbackTimeoutMs: options.ssoCallbackTimeoutMs ?? DEFAULT_SSO_CALLBACK_TIMEOUT_MS,
        requestTimeoutMs: options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      })

      if (decision.action === 'noop') {
        if (targetId !== activeAttemptIdRef.current || statusRef.current !== 'in_progress') {
          clearFallbackChecker()
        }
        return
      }
      if (decision.action === 'complete') {
        void completeAttempt(targetId)
      } else if (decision.action === 'needs_continuation') {
        clearFallbackChecker()
        statusRef.current = 'completed'
        setStatus('completed')
        onNeedsContinuationRef.current?.()
      } else if (decision.action === 'cancel') {
        cancelAttempt(decision.message, targetId)
      } else if (decision.action === 'timeout') {
        timeoutAttempt(targetId, decision.message)
      }
    },
    [
      cancelAttempt,
      clearFallbackChecker,
      completeAttempt,
      hasActiveClerkSession,
      options.oauthStallTimeoutMs,
      options.requestTimeoutMs,
      options.ssoCallbackTimeoutMs,
      timeoutAttempt,
    ]
  )

  const beginAttempt = useCallback(
    (kind: AuthFlowKind): number => {
      clearFallbackChecker()
      const nextId = activeAttemptIdRef.current + 1
      activeAttemptIdRef.current = nextId
      startedAtRef.current = Date.now()
      wasHiddenDuringAttemptRef.current = false
      statusRef.current = 'in_progress'
      flowKindRef.current = kind

      setAttemptId(nextId)
      setFlowKind(kind)
      setStatus('in_progress')
      setLifecycleNotice('')

      // Start the 5-second fallback checker cleanly without overlapping intervals
      intervalRef.current = setInterval(() => {
        runCheckForAttempt(nextId, false)
      }, checkIntervalMs)

      return nextId
    },
    [checkIntervalMs, clearFallbackChecker, runCheckForAttempt]
  )

  // Primary event-driven subscription: Clerk client listener + reactive Clerk state
  useEffect(() => {
    const c = clerk as any
    if (!c || typeof c.addListener !== 'function') return

    const unsubscribe = c.addListener((emission: any) => {
      if (unmountedRef.current) return
      if (statusRef.current !== 'in_progress') return
      const currentId = activeAttemptIdRef.current

      const flow = flowKindRef.current
      if (flow !== 'username' && emission?.session?.status === 'active' && emission?.user) {
        void completeAttempt(currentId)
        return
      }
      const clientSignInStatus = emission?.client?.signIn?.status
      const clientSignUpStatus = emission?.client?.signUp?.status
      if (
        (flow === 'signin' && clientSignInStatus === 'abandoned') ||
        (flow === 'signup' && clientSignUpStatus === 'abandoned')
      ) {
        cancelAttempt('Authentication was cancelled. Please try again.', currentId)
      }
    })

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe()
    }
  }, [cancelAttempt, clerk, completeAttempt])

  // Also reconcile immediately whenever reactive Clerk auth state flips to active
  useEffect(() => {
    if (
      statusRef.current === 'in_progress' &&
      flowKindRef.current !== 'username' &&
      hasActiveClerkSession()
    ) {
      void completeAttempt(activeAttemptIdRef.current)
    }
  }, [completeAttempt, hasActiveClerkSession, isAuthLoaded, isClerkSignedIn, user])

  // Handle browser Back/Forward, bfcache pageshow restore, and tab visibility recovery
  useEffect(() => {
    if (typeof window === 'undefined') return

    const handlePageShow = (event: PageTransitionEvent) => {
      if (statusRef.current !== 'in_progress') return
      const currentId = activeAttemptIdRef.current
      if (hasActiveClerkSession()) {
        void completeAttempt(currentId)
        return
      }
      if (event.persisted) {
        runCheckForAttempt(currentId, true)
      }
    }

    const handlePopState = () => {
      if (statusRef.current !== 'in_progress') return
      const currentId = activeAttemptIdRef.current
      if (hasActiveClerkSession()) {
        void completeAttempt(currentId)
        return
      }
      runCheckForAttempt(currentId, true)
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (statusRef.current === 'in_progress') {
          wasHiddenDuringAttemptRef.current = true
        }
        return
      }
      if (document.visibilityState === 'visible' && statusRef.current === 'in_progress') {
        runCheckForAttempt(activeAttemptIdRef.current, false)
      }
    }

    window.addEventListener('pageshow', handlePageShow)
    window.addEventListener('popstate', handlePopState)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.removeEventListener('pageshow', handlePageShow)
      window.removeEventListener('popstate', handlePopState)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [completeAttempt, hasActiveClerkSession, runCheckForAttempt])

  // Component unmount cleanup: invalidate active interval/attempt safely without marking live session failed
  useEffect(() => {
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
      clearFallbackChecker()
      activeAttemptIdRef.current += 1
    }
  }, [clearFallbackChecker])

  return {
    status,
    flowKind,
    attemptId,
    isLoading: status === 'in_progress',
    lifecycleNotice,
    setLifecycleNotice,
    beginAttempt,
    completeAttempt,
    cancelAttempt,
    failAttempt,
    timeoutAttempt,
    resetToIdle,
    isCurrentAttempt,
    hasActiveClerkSession,
  }
}
