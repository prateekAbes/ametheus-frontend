import test from 'node:test'
import assert from 'node:assert/strict'
import { WS_TICKER_PATH, buildWebSocketTickerUrl } from './apiClient.ts'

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
