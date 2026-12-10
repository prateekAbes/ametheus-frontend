export type AuthAttemptStatus =
  | 'idle'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'failed'
  | 'timed_out'

export type AuthFlowKind =
  | 'oauth'
  | 'signin'
  | 'signup'
  | 'verify'
  | 'reset'
  | 'sso_callback'
  | 'username'

export interface AuthAttemptSnapshot {
  attemptId: number
  status: AuthAttemptStatus
  flowKind: AuthFlowKind | null
  startedAt: number | null
  errorMessage: string | null
}

export interface FallbackEvaluationInput {
  attemptId: number
  activeAttemptId: number
  status: AuthAttemptStatus
  flowKind: AuthFlowKind | null
  startedAt: number | null
  now: number
  isOnline: boolean
  hasActiveClerkSession: boolean
  clerkFlowStatus?: string | null
  isVisible: boolean
  wasHiddenDuringAttempt: boolean
  returnedViaNavigation: boolean
  oauthStallTimeoutMs?: number
  ssoCallbackTimeoutMs?: number
  requestTimeoutMs?: number
}

export type FallbackEvaluationDecision =
  | { action: 'noop' }
  | { action: 'continue' }
  | { action: 'complete' }
  | { action: 'needs_continuation' }
  | { action: 'cancel'; message: string }
  | { action: 'timeout'; message: string }

export const AUTH_CHECK_INTERVAL_MS = 5000
export const DEFAULT_OAUTH_STALL_TIMEOUT_MS = 10000
export const DEFAULT_SSO_CALLBACK_TIMEOUT_MS = 20000
export const DEFAULT_REQUEST_TIMEOUT_MS = 30000

const CANCELLATION_ERROR_TOKENS = [
  'cancel',
  'canceled',
  'cancelled',
  'access_denied',
  'user_cancelled',
  'popup_closed',
  'aborted',
]

export function isTerminalAuthStatus(status: AuthAttemptStatus): boolean {
  return (
    status === 'completed' ||
    status === 'cancelled' ||
    status === 'failed' ||
    status === 'timed_out'
  )
}

export function isClerkCancellationError(err: any): boolean {
  const code = String(
    err?.errors?.[0]?.code || err?.code || err?.error || ''
  ).toLowerCase()
  const message = String(
    err?.errors?.[0]?.longMessage ||
      err?.errors?.[0]?.message ||
      err?.message ||
      ''
  ).toLowerCase()
  return CANCELLATION_ERROR_TOKENS.some(
    (tok) => code.includes(tok) || message.includes(tok)
  )
}

export function extractClerkErrorMessage(
  err: any,
  fallbackMessage = 'Authentication failed. Please try again.'
): string {
  return (
    err?.errors?.[0]?.longMessage ||
    err?.errors?.[0]?.message ||
    err?.message ||
    fallbackMessage
  )
}

export function parseSsoCallbackParams(search: string): {
  status: 'ok' | 'cancelled' | 'failed'
  message: string
} {
  const params = new URLSearchParams(search || '')
  const errCode = (
    params.get('error') ||
    params.get('error_code') ||
    ''
  ).trim()
  const errDesc = (
    params.get('error_description') ||
    params.get('message') ||
    ''
  ).trim()
  const clerkStatus = (params.get('__clerk_status') || '').trim().toLowerCase()

  if (!errCode && !errDesc && clerkStatus !== 'failed' && clerkStatus !== 'abandoned') {
    return { status: 'ok', message: '' }
  }

  const combined = `${errCode} ${errDesc} ${clerkStatus}`.toLowerCase()
  if (CANCELLATION_ERROR_TOKENS.some((tok) => combined.includes(tok))) {
    return {
      status: 'cancelled',
      message: errDesc || 'Authentication was cancelled before completion. Please try again.',
    }
  }

  return {
    status: 'failed',
    message: errDesc || `Authentication failed (${errCode || clerkStatus}). Please try again.`,
  }
}

/**
 * Pure decision evaluator for the 5-second fallback checker and browser navigation recovery.
 * Guarantees stale attempt IDs cannot affect newer attempts and never assumes success without
 * a verified Clerk session.
 */
export function evaluateAuthFallbackTick(
  input: FallbackEvaluationInput
): FallbackEvaluationDecision {
  if (input.attemptId !== input.activeAttemptId || input.status !== 'in_progress') {
    return { action: 'noop' }
  }

  // 1. Primary truth: actual active Clerk session verified
  // NOTE: 'username' completion runs while a Clerk session is already active; it must wait
  // for the profile/username API save to finish and never auto-complete on the 5s tick.
  if (input.hasActiveClerkSession && input.flowKind !== 'username') {
    return { action: 'complete' }
  }

  // 2. Clerk explicitly reports the sign-in or sign-up resource was abandoned
  if (input.clerkFlowStatus === 'abandoned') {
    return {
      action: 'cancel',
      message: 'Authentication was cancelled. You can choose another method.',
    }
  }

  // 3. Clerk SSO sign-up requires additional fields (e.g. username setup)
  if (input.flowKind === 'sso_callback' && input.clerkFlowStatus === 'missing_requirements') {
    return { action: 'needs_continuation' }
  }

  // 4. Browser Back / Forward / bfcache restoration without an active session
  if (input.returnedViaNavigation) {
    return {
      action: 'cancel',
      message: 'Authentication was interrupted by navigation. Please try again.',
    }
  }

  const elapsed = input.startedAt != null ? Math.max(0, input.now - input.startedAt) : 0
  const oauthStallTimeoutMs = input.oauthStallTimeoutMs ?? DEFAULT_OAUTH_STALL_TIMEOUT_MS
  const ssoCallbackTimeoutMs = input.ssoCallbackTimeoutMs ?? DEFAULT_SSO_CALLBACK_TIMEOUT_MS
  const requestTimeoutMs = input.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS

  // 5. OAuth flow returned to visible tab after external/popup switch without creating a session
  if (
    input.flowKind === 'oauth' &&
    input.isVisible &&
    input.wasHiddenDuringAttempt &&
    elapsed >= AUTH_CHECK_INTERVAL_MS
  ) {
    return {
      action: 'cancel',
      message: 'Google authentication was cancelled or closed. You can try again or use email.',
    }
  }

  // 6. OAuth redirect stalled locally without leaving the page
  if (
    input.flowKind === 'oauth' &&
    input.isVisible &&
    elapsed >= oauthStallTimeoutMs
  ) {
    return {
      action: 'cancel',
      message: input.isOnline
        ? 'OAuth redirect did not complete. You can retry or choose another sign-in method.'
        : 'Unable to reach authentication provider while offline. Please check your connection.',
    }
  }

  // 7. SSO callback stalled past configurable timeout
  if (input.flowKind === 'sso_callback' && elapsed >= ssoCallbackTimeoutMs) {
    return {
      action: 'timeout',
      message: input.isOnline
        ? 'Authentication verification timed out. Please return to Sign In and try again.'
        : 'Network connection interrupted during authentication. Please reconnect and try again.',
    }
  }

  // 8. Email/password/verification/reset request hung past timeout
  if (elapsed >= requestTimeoutMs) {
    return {
      action: 'timeout',
      message: input.isOnline
        ? 'Authentication timed out. Please try again.'
        : 'You appear to be offline. Check your internet connection and retry.',
    }
  }

  return { action: 'continue' }
}
