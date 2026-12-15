import { useMemo } from 'react'
import type { KnockoutRound } from './types'
import type {
  EngineChampion,
  EngineMatch,
  EngineRound,
} from '../../services/tournamentEngine'
import { Hud, Dot } from '../ui'

interface KnockoutViewProps {
  rounds?: KnockoutRound[]
  engineRounds?: EngineRound[]
  engineMatches?: EngineMatch[]
  champion?: EngineChampion | null
  onInspectMatch?: (match: EngineMatch) => void
}

function getMatchStatusClass(status: string): string {
  const s = status.toLowerCase()
  if (s === 'live') return 'text-live font-bold'
  if (s === 'approved' || s === 'completed') return 'text-ok font-bold'
  if (s === 'pending approval' || s === 'disputed') return 'text-warn font-bold'
  if (s === 'check-in' || s === 'ready') return 'text-cyan font-bold'
  return 'text-dim'
}

export function KnockoutView({
  rounds = [],
  engineRounds,
  engineMatches,
  champion,
  onInspectMatch,
}: KnockoutViewProps) {
  // Prefer structured Engine rounds & matches when generated cleanly from MongoDB
  const hasEngineStructure = Boolean(engineRounds && engineRounds.length > 0 && engineMatches && engineMatches.length > 0)

  const engineColumns = useMemo(() => {
    if (!hasEngineStructure || !engineRounds || !engineMatches) return []
    const sortedRounds = [...engineRounds].sort((a, b) => a.round_number - b.round_number)
    return sortedRounds.map((r) => ({
      round: r,
      matches: engineMatches
        .filter((m) => m.round_id === r.round_id)
        .sort((a, b) => a.match_number - b.match_number),
    }))
  }, [hasEngineStructure, engineRounds, engineMatches])

  return (
    <div className="space-y-8">
      {/* Champion Banner */}
      {champion && (champion.team_name || champion.name || champion.username) && (
        <div className="border border-ok/40 bg-ok/5 px-6 py-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="font-mono text-[11px] uppercase tracking-widest text-ok font-bold">
              Official Bracket Champion
            </span>
            <h3 className="font-display text-2xl sm:text-3xl font-black uppercase text-ink">
              {champion.team_name || champion.name || champion.username}
            </h3>
          </div>
          {champion.username && (
            <span className="font-mono text-xs text-dim">
              Lead: <strong className="text-ink">{champion.username}</strong>
            </span>
          )}
        </div>
      )}

      {hasEngineStructure ? (
        <div className="overflow-x-auto pb-2">
          <div className="flex gap-6 min-w-max">
            {engineColumns.map(({ round, matches }) => {
              const rStatus = (round.status || '').toLowerCase()
              return (
                <section
                  key={round.round_id}
                  className="w-[310px] shrink-0 border border-white/10 bg-surface/40 p-4 space-y-4 flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                    <h3 className="font-display text-base font-black uppercase text-ink truncate">
                      {round.name}
                    </h3>
                    <span className={`font-mono text-[10px] uppercase tracking-wider ${getMatchStatusClass(round.status)}`}>
                      {rStatus === 'live' ? '● Live' : rStatus === 'completed' ? 'Completed' : 'Scheduled'}
                    </span>
                  </div>

                  <div className="flex-1 flex flex-col justify-around gap-4">
                    {matches.map((m) => {
                      const slotA = m.participants?.find((p) => String(p.slot) === 'slot_a') || m.participants?.[0]
                      const slotB = m.participants?.find((p) => String(p.slot) === 'slot_b') || m.participants?.[1]
                      const isLive = m.status === 'Live'
                      const isApproved = m.status === 'Approved'
                      const isWinA = Boolean(m.winner_participant_id && slotA && m.winner_participant_id === slotA.participant_id)
                      const isWinB = Boolean(m.winner_participant_id && slotB && m.winner_participant_id === slotB.participant_id)

                      return (
                        <div
                          key={m.match_id || m.id}
                          onClick={() => onInspectMatch && onInspectMatch(m)}
                          className={`border p-3.5 space-y-2.5 transition-colors ${
                            onInspectMatch ? 'cursor-pointer' : ''
                          } ${
                            isLive
                              ? 'border-live bg-live/5'
                              : isApproved
                              ? 'border-white/15 bg-void hover:border-cyan/40'
                              : 'border-white/10 bg-void hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between font-mono text-[10px] text-dim border-b border-white/5 pb-1.5">
                            <span className="font-bold text-cyan">
                              {m.label}{m.is_third_place ? ' (3rd Place)' : ''}
                            </span>
                            <span className={`inline-flex items-center gap-1 uppercase ${getMatchStatusClass(m.status)}`}>
                              {isLive && <Dot c="bg-live" pulse />}
                              {m.is_bye ? 'BYE' : m.status}
                            </span>
                          </div>

                          <div className="space-y-1.5 font-mono text-xs">
                            <div
                              className={`flex items-center justify-between px-2.5 py-2 border ${
                                isWinA ? 'border-cyan/50 bg-cyan/10 text-cyan font-bold' : 'border-white/5 bg-surface/50 text-ink'
                              }`}
                            >
                              <span className="truncate font-display uppercase text-sm">
                                {slotA?.team_name || 'TBD'}
                              </span>
                              <span className="font-bold pl-2">
                                {m.is_bye ? '—' : m.score_a ?? (isApproved ? 0 : '-')}
                              </span>
                            </div>

                            <div
                              className={`flex items-center justify-between px-2.5 py-2 border ${
                                isWinB ? 'border-cyan/50 bg-cyan/10 text-cyan font-bold' : 'border-white/5 bg-surface/50 text-ink'
                              }`}
                            >
                              <span className={`truncate font-display uppercase text-sm ${!slotB && !m.is_bye ? 'text-dim italic' : ''}`}>
                                {m.is_bye ? 'BYE' : slotB?.team_name || 'TBD'}
                              </span>
                              <span className="font-bold pl-2">
                                {m.is_bye ? '—' : m.score_b ?? (isApproved ? 0 : '-')}
                              </span>
                            </div>
                          </div>

                          {m.next_match_id && (
                            <div className="font-mono text-[10px] text-dim/70 pt-0.5 flex items-center justify-between">
                              <span>Advances → {m.next_slot === 'slot_a' ? 'Slot A' : 'Slot B'}</span>
                              {onInspectMatch && <span className="text-cyan hover:underline">Inspect →</span>}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </section>
              )
            })}
          </div>
        </div>
      ) : rounds.length === 0 ? (
        <div className="border border-dashed border-white/15 bg-void p-10 text-center">
          <Hud className="text-dim">NO KNOCKOUT BRACKET AVAILABLE</Hud>
        </div>
      ) : (
        /* Legacy fallback round list with box-free status indicators */
        <div className="space-y-8">
          {rounds.map((round, rIdx) => {
            const isRoundLive = round.status === 'LIVE'
            const isRoundCompleted = round.status === 'COMPLETED'

            return (
              <section
                key={round.id || rIdx}
                className="border border-white/10 bg-surface/40 p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2.5">
                    {isRoundLive ? <Dot c="bg-live" pulse /> : isRoundCompleted ? <Dot c="bg-ok" /> : <Dot c="bg-cyan" />}
                    <h3 className="font-display text-lg sm:text-xl font-black uppercase text-ink">
                      {round.name || `Round ${round.roundNumber}`}
                    </h3>
                  </div>

                  <span
                    className={`font-mono text-[10px] uppercase tracking-wider ${
                      isRoundLive ? 'text-live font-bold' : isRoundCompleted ? 'text-ok font-bold' : 'text-dim'
                    }`}
                  >
                    {isRoundLive ? 'Live In Progress' : isRoundCompleted ? 'Completed' : 'Scheduled'}
                  </span>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {round.matches.map((m, mIdx) => {
                    const isMatchLive = m.status === 'LIVE'
                    const isMatchCompleted = m.status === 'COMPLETED'
                    const pA = m.participantA
                    const pB = m.participantB
                    const isConditionalA = pA.isConditional || pA.name.includes('Winner of') || pA.name.includes('TBD')
                    const isConditionalB = pB.isConditional || pB.name.includes('Winner of') || pB.name.includes('TBD')

                    return (
                      <div
                        key={m.id || mIdx}
                        className={`border p-4 space-y-3 transition-colors ${
                          isMatchLive ? 'border-live bg-live/5' : 'border-white/10 bg-void hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center justify-between font-mono text-[11px] text-dim border-b border-white/5 pb-2">
                          <span className="font-bold text-cyan">
                            {m.name || `Match 0${m.matchNumber || mIdx + 1}`}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {isMatchLive && <Dot c="bg-live" pulse />}
                            <span
                              className={`uppercase font-bold text-[10px] ${
                                isMatchLive ? 'text-live' : isMatchCompleted ? 'text-ok' : 'text-dim'
                              }`}
                            >
                              {m.status}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-2 py-1">
                          {[pA, pB].map((p, pIdx) => {
                            const isCond = pIdx === 0 ? isConditionalA : isConditionalB
                            return (
                              <div
                                key={pIdx}
                                className={`flex items-center justify-between p-2 border ${
                                  p.isWinner
                                    ? 'border-cyan bg-cyan/10 font-bold'
                                    : isCond
                                    ? 'border-dashed border-white/15 bg-white/[0.02] text-dim'
                                    : 'border-white/5 bg-surface/50'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`font-display text-sm uppercase truncate ${
                                      p.isWinner ? 'text-cyan font-black' : isCond ? 'text-dim italic' : 'text-ink'
                                    }`}
                                  >
                                    {p.name}
                                  </span>
                                  {isCond && (
                                    <span className="font-mono text-[9px] uppercase text-dim">
                                      · Conditional
                                    </span>
                                  )}
                                </div>
                                <span className="font-display font-black text-sm text-ink pl-2">
                                  {p.score !== undefined ? p.score : isMatchCompleted ? '0' : '-'}
                                </span>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
