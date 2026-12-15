import { useState } from 'react'
import { Hud, Dot } from '../ui'
import { checkInMatchEngine, type EngineMatch } from '../../services/tournamentEngine'

interface MyMatchPanelProps {
  tournamentId: string
  matches: EngineMatch[]
  onUpdated: () => void
}

function getStatusColor(status: string): string {
  const st = status.toLowerCase()
  if (st === 'live') return 'text-live font-bold'
  if (st === 'check-in' || st === 'ready') return 'text-cyan font-bold'
  if (st === 'approved' || st === 'completed') return 'text-ok font-bold'
  if (st === 'disputed') return 'text-warn font-bold'
  return 'text-dim'
}

export function MyMatchPanel({ tournamentId, matches, onUpdated }: MyMatchPanelProps) {
  const [checkingInId, setCheckingInId] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  if (!matches || matches.length === 0) {
    return null
  }

  const handleCheckIn = async (matchId: string) => {
    setCheckingInId(matchId)
    setErrorMsg(null)
    try {
      await checkInMatchEngine(tournamentId, matchId)
      onUpdated()
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to check in for match')
    } finally {
      setCheckingInId(null)
    }
  }

  const copyValue = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000)
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <section className="border border-cyan/30 bg-surface/55 p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <Dot c="bg-cyan" pulse />
          <Hud className="text-cyan font-bold">MY MATCH &amp; ROOM DETAILS</Hud>
        </div>
        <span className="font-mono text-xs text-dim">
          {matches.length} {matches.length === 1 ? 'assigned match' : 'assigned matches'}
        </span>
      </div>

      {errorMsg && (
        <div className="font-mono text-xs text-live">{errorMsg}</div>
      )}

      <div className="space-y-3">
        {matches.map((m) => {
          const mid = m.match_id || m.id
          const myP = m.my_participant
          const isCheckInOpen = m.status === 'Check-in'
          const alreadyCheckedIn = Boolean(myP?.checked_in)
          const showCreds = Boolean(m.credentials_visible && m.room_credentials?.room_id)
          const qualStatus = myP?.qualification_status

          return (
            <div
              key={mid}
              className="border border-white/10 bg-void/80 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 font-mono text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-display text-base font-bold uppercase text-ink">
                    {m.label || `Match ${m.match_number}`}
                  </span>
                  <span className="text-white/20">·</span>
                  <span className={`inline-flex items-center gap-1.5 uppercase text-[11px] ${getStatusColor(m.status)}`}>
                    {m.status === 'Live' && <Dot c="bg-live" pulse />}
                    {m.status}
                  </span>
                  {qualStatus && (
                    <>
                      <span className="text-white/20">·</span>
                      <span
                        className={`uppercase text-[11px] font-bold ${
                          qualStatus === 'champion' || qualStatus === 'qualified'
                            ? 'text-ok'
                            : qualStatus === 'eliminated'
                            ? 'text-live'
                            : 'text-cyan'
                        }`}
                      >
                        {qualStatus}
                      </span>
                    </>
                  )}
                </div>

                {myP && (
                  <div className="text-dim">
                    Roster Entry: <span className="text-ink font-semibold">{myP.team_name}</span>
                    {myP.slot !== undefined ? ` · Slot ${myP.slot}` : ''}
                    {m.map_name ? ` · Map: ${m.map_name}` : ''}
                    {m.scheduled_at ? ` · ${new Date(m.scheduled_at).toLocaleString('en-IN')}` : ''}
                  </div>
                )}

                {m.instructions && (
                  <div className="text-ink/80 text-[11px]">
                    Instructions: {m.instructions}
                  </div>
                )}

                {showCreds && m.room_credentials ? (
                  <div className="mt-2 pt-2 border-t border-white/10 flex flex-wrap items-center gap-4 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="text-dim uppercase">Room ID:</span>
                      <span className="font-bold text-cyan select-all">{m.room_credentials.room_id}</span>
                      {m.room_credentials.room_id && (
                        <button
                          type="button"
                          onClick={() => copyValue(`${mid}-rid`, m.room_credentials!.room_id!)}
                          className="text-[10px] uppercase text-cyan hover:underline cursor-pointer"
                        >
                          {copiedKey === `${mid}-rid` ? 'Copied' : 'Copy'}
                        </button>
                      )}
                    </div>
                    {m.room_credentials.room_password && (
                      <div className="flex items-center gap-2">
                        <span className="text-dim uppercase">Password:</span>
                        <span className="font-bold text-ink select-all">{m.room_credentials.room_password}</span>
                        <button
                          type="button"
                          onClick={() => copyValue(`${mid}-pw`, m.room_credentials!.room_password!)}
                          className="text-[10px] uppercase text-cyan hover:underline cursor-pointer"
                        >
                          {copiedKey === `${mid}-pw` ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] text-dim/80 pt-1">
                    Room ID &amp; password become visible once match enters Check-in, Ready, or Live.
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3 shrink-0 font-mono text-xs">
                {alreadyCheckedIn ? (
                  <span className="text-ok font-bold uppercase">✓ Checked In</span>
                ) : isCheckInOpen ? (
                  <button
                    type="button"
                    disabled={checkingInId === mid}
                    onClick={() => handleCheckIn(mid)}
                    className="border border-cyan bg-cyan px-4 py-2 font-mono text-xs font-bold uppercase text-void hover:brightness-110 transition-all cursor-pointer disabled:opacity-50"
                  >
                    {checkingInId === mid ? 'Checking In...' : 'Check In Now'}
                  </button>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
