import { useEffect, useRef, useState } from 'react'
import { WS_MAX_RECONNECT_ATTEMPTS, computeWsReconnectDelayMs } from '../services/apiClient'
import { getTournamentWebSocketUrl } from '../services/tournamentEngine'

export interface TournamentEngineWsMessage {
  type: string
  event?: string
  tournament_id?: string
  stage_id?: string
  round_id?: string
  match_id?: string
  payload?: Record<string, any>
  timestamp?: string
}

/**
 * Subscribes to /api/v1/ws/ticker real-time events for a given tournament (or all tournaments when omitted).
 * Triggers `onSync` on matching events, falls back to REST polling while WebSockets are unavailable,
 * caps consecutive handshake failures with exponential backoff + jitter (2s -> 4s -> 8s -> 16s -> max 30s, cap 5),
 * and closes any open/connecting socket cleanly (`close(1000)`) on unmount.
 */
export function useTournamentLiveSync(
  tournamentId: string | null | undefined,
  onSync: (msg?: TournamentEngineWsMessage) => void,
  enabled = true,
) {
  const [wsConnected, setWsConnected] = useState(false)
  const onSyncRef = useRef(onSync)
  onSyncRef.current = onSync

  useEffect(() => {
    if (!enabled) return
    let unmounted = false
    let ws: WebSocket | null = null
    let pingTimer: ReturnType<typeof setInterval> | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let fallbackPollTimer: ReturnType<typeof setInterval> | null = null
    let hasConnectedOnce = false
    let consecutiveFailures = 0

    const stopFallbackPolling = () => {
      if (fallbackPollTimer) {
        clearInterval(fallbackPollTimer)
        fallbackPollTimer = null
      }
    }

    const startFallbackPolling = () => {
      if (unmounted || fallbackPollTimer) return
      fallbackPollTimer = setInterval(() => {
        if (!unmounted) {
          onSyncRef.current()
        }
      }, 8000)
    }

    const clearReconnectTimer = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
    }

    const cleanupSocket = () => {
      if (pingTimer) {
        clearInterval(pingTimer)
        pingTimer = null
      }
      if (ws) {
        try {
          ws.onopen = null
          ws.onmessage = null
          ws.onerror = null
          ws.onclose = null
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close(1000, 'Client disconnect')
          }
        } catch {
          // Ignore close errors
        }
        ws = null
      }
    }

    const scheduleReconnect = () => {
      if (unmounted || reconnectTimer) return
      consecutiveFailures += 1
      if (consecutiveFailures >= WS_MAX_RECONNECT_ATTEMPTS) {
        // Stay quietly on fallback REST polling without endless reconnect loops.
        return
      }
      const delayMs = computeWsReconnectDelayMs(consecutiveFailures - 1)
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null
        connect()
      }, delayMs)
    }

    const connect = () => {
      if (unmounted || consecutiveFailures >= WS_MAX_RECONNECT_ATTEMPTS) return
      cleanupSocket()
      try {
        ws = new WebSocket(getTournamentWebSocketUrl())
      } catch {
        setWsConnected(false)
        startFallbackPolling()
        scheduleReconnect()
        return
      }

      ws.onopen = () => {
        if (unmounted) {
          cleanupSocket()
          return
        }
        consecutiveFailures = 0
        clearReconnectTimer()
        stopFallbackPolling()
        setWsConnected(true)
        if (hasConnectedOnce) {
          // Automatic REST recovery on reconnect
          onSyncRef.current()
        }
        hasConnectedOnce = true
        pingTimer = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send('ping')
          }
        }, 25000)
      }

      ws.onmessage = (evt) => {
        if (unmounted || !evt.data || evt.data === 'pong') return
        try {
          const parsed = JSON.parse(evt.data) as TournamentEngineWsMessage
          if (parsed?.type === 'TOURNAMENT_ENGINE_EVENT') {
            if (!tournamentId || !parsed.tournament_id || parsed.tournament_id === tournamentId) {
              onSyncRef.current(parsed)
            }
          }
        } catch {
          // Ignore non-JSON frames
        }
      }

      ws.onerror = () => {
        if (unmounted) return
        setWsConnected(false)
        startFallbackPolling()
      }

      ws.onclose = () => {
        if (unmounted) return
        setWsConnected(false)
        cleanupSocket()
        startFallbackPolling()
        scheduleReconnect()
      }
    }

    connect()

    return () => {
      unmounted = true
      setWsConnected(false)
      clearReconnectTimer()
      stopFallbackPolling()
      cleanupSocket()
    }
  }, [tournamentId, enabled])

  return { wsConnected }
}
