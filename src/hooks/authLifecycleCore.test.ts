import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AUTH_CHECK_INTERVAL_MS,
  DEFAULT_OAUTH_STALL_TIMEOUT_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_SSO_CALLBACK_TIMEOUT_MS,
  evaluateAuthFallbackTick,
  isClerkCancellationError,
  parseSsoCallbackParams,
} from './authLifecycleCore.ts'

test('AUTH_CHECK_INTERVAL_MS is strictly 5 seconds (5000ms)', () => {
  assert.equal(AUTH_CHECK_INTERVAL_MS, 5000)
})

test('Fallback checker detects verified Clerk session completion', () => {
  const decision = evaluateAuthFallbackTick({
    attemptId: 2,
    activeAttemptId: 2,
    status: 'in_progress',
    flowKind: 'sso_callback',
    startedAt: 1000,
    now: 6000,
    isOnline: true,
    hasActiveClerkSession: true,
    isVisible: true,
    wasHiddenDuringAttempt: false,
    returnedViaNavigation: false,
  })
  assert.deepEqual(decision, { action: 'complete' })
})

test('Fallback checker ignores stale attempt IDs (race condition guard)', () => {
  const decision = evaluateAuthFallbackTick({
    attemptId: 1,
    activeAttemptId: 2,
    status: 'in_progress',
    flowKind: 'signin',
    startedAt: 1000,
    now: 50000,
    isOnline: true,
    hasActiveClerkSession: true,
    isVisible: true,
    wasHiddenDuringAttempt: false,
    returnedViaNavigation: false,
  })
  assert.deepEqual(decision, { action: 'noop' })
})

test('Fallback checker does NOT falsely cancel slow legitimate email login before timeout', () => {
  const decision = evaluateAuthFallbackTick({
    attemptId: 1,
    activeAttemptId: 1,
    status: 'in_progress',
    flowKind: 'signin',
    startedAt: 1000,
    now: 11000,
    isOnline: true,
    hasActiveClerkSession: false,
    isVisible: true,
    wasHiddenDuringAttempt: false,
    returnedViaNavigation: false,
  })
  assert.deepEqual(decision, { action: 'continue' })
})

test('Browser back/forward (navigation return) cancels unresolved attempt cleanly', () => {
  const decision = evaluateAuthFallbackTick({
    attemptId: 3,
    activeAttemptId: 3,
    status: 'in_progress',
    flowKind: 'oauth',
    startedAt: 1000,
    now: 2500,
    isOnline: true,
    hasActiveClerkSession: false,
    isVisible: true,
    wasHiddenDuringAttempt: false,
    returnedViaNavigation: true,
  })
  assert.equal(decision.action, 'cancel')
})

test('OAuth tab visibility return after 5s without session recovers as cancelled', () => {
  const decision = evaluateAuthFallbackTick({
    attemptId: 4,
    activeAttemptId: 4,
    status: 'in_progress',
    flowKind: 'oauth',
    startedAt: 1000,
    now: 6000,
    isOnline: true,
    hasActiveClerkSession: false,
    isVisible: true,
    wasHiddenDuringAttempt: true,
    returnedViaNavigation: false,
  })
  assert.equal(decision.action, 'cancel')
})

test('OAuth stalled locally without leaving page recovers at OAuth stall timeout', () => {
  const decision = evaluateAuthFallbackTick({
    attemptId: 5,
    activeAttemptId: 5,
    status: 'in_progress',
    flowKind: 'oauth',
    startedAt: 1000,
    now: 1000 + DEFAULT_OAUTH_STALL_TIMEOUT_MS,
    isOnline: true,
    hasActiveClerkSession: false,
    isVisible: true,
    wasHiddenDuringAttempt: false,
    returnedViaNavigation: false,
  })
  assert.equal(decision.action, 'cancel')
})

test('SSO callback missing requirements transitions cleanly to continuation route', () => {
  const decision = evaluateAuthFallbackTick({
    attemptId: 6,
    activeAttemptId: 6,
    status: 'in_progress',
    flowKind: 'sso_callback',
    startedAt: 1000,
    now: 6000,
    isOnline: true,
    hasActiveClerkSession: false,
    clerkFlowStatus: 'missing_requirements',
    isVisible: true,
    wasHiddenDuringAttempt: false,
    returnedViaNavigation: false,
  })
  assert.deepEqual(decision, { action: 'needs_continuation' })
})

test('SSO callback timeout transitions to timed_out for recovery', () => {
  const decision = evaluateAuthFallbackTick({
    attemptId: 7,
    activeAttemptId: 7,
    status: 'in_progress',
    flowKind: 'sso_callback',
    startedAt: 1000,
    now: 1000 + DEFAULT_SSO_CALLBACK_TIMEOUT_MS,
    isOnline: true,
    hasActiveClerkSession: false,
    isVisible: true,
    wasHiddenDuringAttempt: false,
    returnedViaNavigation: false,
  })
  assert.equal(decision.action, 'timeout')
})

test('Hung email/password request times out cleanly after requestTimeoutMs with offline awareness', () => {
  const decision = evaluateAuthFallbackTick({
    attemptId: 8,
    activeAttemptId: 8,
    status: 'in_progress',
    flowKind: 'signin',
    startedAt: 1000,
    now: 1000 + DEFAULT_REQUEST_TIMEOUT_MS,
    isOnline: false,
    hasActiveClerkSession: false,
    isVisible: true,
    wasHiddenDuringAttempt: false,
    returnedViaNavigation: false,
  })
  assert.equal(decision.action, 'timeout')
  assert.match(decision.message, /offline/i)
})

test('parseSsoCallbackParams detects OAuth cancellation vs errors vs clean callback', () => {
  assert.equal(parseSsoCallbackParams('').status, 'ok')
  assert.equal(parseSsoCallbackParams('?error=access_denied').status, 'cancelled')
  assert.equal(parseSsoCallbackParams('?error=server_error&error_description=Bad+gateway').status, 'failed')
  assert.equal(isClerkCancellationError({ code: 'user_cancelled' }), true)
  assert.equal(isClerkCancellationError({ message: 'Invalid password' }), false)
})

test('5-second fallback checker ticks every 5000ms and stops immediately upon terminal state', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] })
  let tickCount = 0
  let activeAttemptId = 1
  let currentStatus: 'in_progress' | 'completed' | 'cancelled' | 'timed_out' = 'in_progress'
  let sessionActive = false
  const startedAt = Date.now()

  const timer = setInterval(() => {
    tickCount += 1
    const decision = evaluateAuthFallbackTick({
      attemptId: 1,
      activeAttemptId,
      status: currentStatus,
      flowKind: 'sso_callback',
      startedAt,
      now: Date.now(),
      isOnline: true,
      hasActiveClerkSession: sessionActive,
      isVisible: true,
      wasHiddenDuringAttempt: false,
      returnedViaNavigation: false,
    })
    if (decision.action === 'complete') {
      currentStatus = 'completed'
      clearInterval(timer)
    }
  }, AUTH_CHECK_INTERVAL_MS)

  t.mock.timers.tick(4999)
  assert.equal(tickCount, 0)

  t.mock.timers.tick(1) // 5000ms
  assert.equal(tickCount, 1)
  assert.equal(currentStatus, 'in_progress')

  // Session becomes active before second 5s tick
  sessionActive = true
  t.mock.timers.tick(5000) // 10000ms
  assert.equal(tickCount, 2)
  assert.equal(currentStatus, 'completed')

  // Further ticks do not run once cleared
  t.mock.timers.tick(15000)
  assert.equal(tickCount, 2)
})

test('Username setup flow ignores already-active Clerk session on fallback ticks', () => {
  const decision = evaluateAuthFallbackTick({
    attemptId: 9,
    activeAttemptId: 9,
    status: 'in_progress',
    flowKind: 'username',
    startedAt: 1000,
    now: 6000,
    isOnline: true,
    hasActiveClerkSession: true,
    isVisible: true,
    wasHiddenDuringAttempt: false,
    returnedViaNavigation: false,
  })
  assert.deepEqual(decision, { action: 'continue' })
})
