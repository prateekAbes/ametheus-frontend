import { useEffect, useRef, useState } from 'react'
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
 * Subscribes to /ws/ticker real-time events for a given tournament (or all tournaments when omitted).
 * Triggers `onSync` on matching events AND automatically re-syncs over REST whenever the socket reconnects.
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
    let hasConnectedOnce = false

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
            ws.close()
          }
        } catch {
          // Ignore close errors
        }
        ws = null
      }
    }

    const connect = () => {
      if (unmounted) return
      cleanupSocket()
      try {
        ws = new WebSocket(getTournamentWebSocketUrl())
      } catch {
        setWsConnected(false)
        reconnectTimer = setTimeout(connect, 4000)
        return
      }

      ws.onopen = () => {
        if (unmounted) return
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
        setWsConnected(false)
      }

      ws.onclose = () => {
        if (unmounted) return
        setWsConnected(false)
        cleanupSocket()
        reconnectTimer = setTimeout(connect, 3500)
      }
    }

    connect()

    return () => {
      unmounted = true
      setWsConnected(false)
      if (reconnectTimer) clearTimeout(reconnectTimer)
      cleanupSocket()
    }
  }, [tournamentId, enabled])

  return { wsConnected }
}
