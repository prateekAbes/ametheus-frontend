import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ApiError,
  WS_MAX_RECONNECT_ATTEMPTS,
  WS_TICKER_PATH,
  apiClient,
  buildWebSocketTickerUrl,
  computeWsReconnectDelayMs,
  parseRetryAfterSeconds,
} from './apiClient.ts'

test('buildWebSocketTickerUrl normalizes base URLs consistently to /api/v1/ws/ticker', () => {
  assert.equal(WS_TICKER_PATH, '/api/v1/ws/ticker')
  assert.equal(
    buildWebSocketTickerUrl('https://api.ametheus.games'),
    'wss://api.ametheus.games/api/v1/ws/ticker',
  )
  assert.equal(
    buildWebSocketTickerUrl('https://api.ametheus.games/'),
    'wss://api.ametheus.games/api/v1/ws/ticker',
  )
  assert.equal(
    buildWebSocketTickerUrl('https://api.ametheus.games/api/v1'),
    'wss://api.ametheus.games/api/v1/ws/ticker',
  )
  assert.equal(
    buildWebSocketTickerUrl('https://api.ametheus.games/api/v1/'),
    'wss://api.ametheus.games/api/v1/ws/ticker',
  )
  assert.equal(
    buildWebSocketTickerUrl('http://localhost:8000'),
    'ws://localhost:8000/api/v1/ws/ticker',
  )
  assert.equal(
    buildWebSocketTickerUrl(''),
    'wss://api.ametheus.games/api/v1/ws/ticker',
  )
})

test('apiClient deduplicates identical concurrent GET requests and skips retries on 429', async () => {
  const origFetch = globalThis.fetch
  let fetchCalls = 0
  let releaseResponse: () => void = () => {}

  globalThis.fetch = (async () => {
    fetchCalls += 1
    await new Promise<void>((resolve) => {
      releaseResponse = resolve
    })
    return new Response(JSON.stringify({ ok: true, count: fetchCalls }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  try {
    const p1 = apiClient<{ ok: boolean; count: number }>('/games')
    const p2 = apiClient<{ ok: boolean; count: number }>('/api/v1/games/')
    // Allow microtasks to enter fetch
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(fetchCalls, 1)
    releaseResponse()
    const [r1, r2] = await Promise.all([p1, p2])
    assert.deepEqual(r1, { ok: true, count: 1 })
    assert.deepEqual(r2, { ok: true, count: 1 })

    // A subsequent sequential call executes fresh instead of stale-caching forever
    let secondCalls = 0
    globalThis.fetch = (async () => {
      secondCalls += 1
      return new Response(JSON.stringify({ detail: 'Rate limit hit' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '12' },
      })
    }) as typeof fetch

    await assert.rejects(
      () => apiClient('/games'),
      (err: unknown) => {
        assert.ok(err instanceof ApiError)
        assert.equal(err.statusCode, 429)
        assert.equal(err.retryAfterSeconds, 12)
        return true
      },
    )
    assert.equal(secondCalls, 1)
    assert.equal(parseRetryAfterSeconds('7'), 7)
  } finally {
    globalThis.fetch = origFetch
  }
})

test('computeWsReconnectDelayMs uses exponential backoff with jitter capped at 30s and max 5 failures', () => {
  assert.equal(WS_MAX_RECONNECT_ATTEMPTS, 5)
  assert.equal(computeWsReconnectDelayMs(0, 0), 2000)
  assert.equal(computeWsReconnectDelayMs(1, 0), 4000)
  assert.equal(computeWsReconnectDelayMs(2, 0), 8000)
  assert.equal(computeWsReconnectDelayMs(3, 0), 16000)
  assert.equal(computeWsReconnectDelayMs(4, 0), 30000)
  assert.equal(computeWsReconnectDelayMs(10, 1), 30000)

  const jittered = computeWsReconnectDelayMs(0, 0.5)
  assert.ok(jittered > 2000 && jittered <= 2400)
})
