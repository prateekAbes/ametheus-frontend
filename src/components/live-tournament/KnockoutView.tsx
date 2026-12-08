import type { KnockoutRound } from './types'
import { Hud, Dot } from '../ui'

interface KnockoutViewProps {
  rounds?: KnockoutRound[]
}

export function KnockoutView({
  rounds = [],
}: KnockoutViewProps) {
  const activeRounds = rounds

  return (
    <div className="space-y-8">
      {activeRounds.length === 0 ? (
        <div className="border border-dashed border-white/15 bg-void p-10 text-center">
          <Hud className="text-dim">NO KNOCKOUT BRACKET AVAILABLE</Hud>
        </div>
      ) : (
        /* Rounds Container */
        <div className="space-y-8">
          {activeRounds.map((round, rIdx) => {
            const isRoundLive = round.status === 'LIVE'
            const isRoundCompleted = round.status === 'COMPLETED'

            return (
              <section
                key={round.id || rIdx}
                className="border border-white/10 bg-surface/40 p-5 sm:p-6 space-y-4"
              >
                {/* Round Header */}
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2.5">
                    {isRoundLive ? (
                      <Dot c="bg-live" pulse />
                    ) : isRoundCompleted ? (
                      <Dot c="bg-ok" />
                    ) : (
                      <Dot c="bg-cyan" />
                    )}
                    <h3 className="font-display text-lg sm:text-xl font-black uppercase text-ink">
                      {round.name || `Round ${round.roundNumber}`}
                    </h3>
                  </div>

                  <span
                    className={`font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 border ${
                      isRoundLive
                        ? 'border-live/40 bg-live/10 text-live font-bold'
                        : isRoundCompleted
                        ? 'border-ok/40 bg-ok/10 text-ok font-bold'
                        : 'border-white/10 bg-white/5 text-dim'
                    }`}
                  >
                    {isRoundLive ? 'Live In Progress' : isRoundCompleted ? 'Completed' : 'Scheduled'}
                  </span>
                </div>

                {/* Matches Grid */}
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
                          isMatchLive
                            ? 'border-live bg-live/5 shadow-[0_0_15px_rgba(255,59,48,0.1)]'
                            : 'border-white/10 bg-void hover:border-white/20'
                        }`}
                      >
                        {/* Match Card Top */}
                        <div className="flex items-center justify-between font-mono text-[11px] text-dim border-b border-white/5 pb-2">
                          <span className="font-bold text-cyan">
                            {m.name || `Match 0${m.matchNumber || mIdx + 1}`}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {isMatchLive && <Dot c="bg-live" pulse />}
                            <span
                              className={`uppercase font-bold text-[10px] ${
                                isMatchLive
                                  ? 'text-live'
                                  : isMatchCompleted
                                  ? 'text-ok'
                                  : 'text-dim'
                              }`}
                            >
                              {m.status}
                            </span>
                          </div>
                        </div>

                        {/* Match Participants & Scores */}
                        <div className="space-y-2 py-1">
                          {/* Participant A */}
                          <div
                            className={`flex items-center justify-between p-2 rounded-sm border transition-colors ${
                              pA.isWinner
                                ? 'border-cyan bg-cyan/10 font-bold'
                                : isConditionalA
                                ? 'border-dashed border-white/15 bg-white/[0.02] text-dim'
                                : 'border-white/5 bg-surface/50'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {pA.avatarUrl && (
                                <img
                                  src={pA.avatarUrl}
                                  alt={pA.name}
                                  className="size-5 shrink-0 rounded object-cover border border-white/10"
                                />
                              )}
                              {pA.isWinner && <span className="text-cyan text-xs shrink-0">👑</span>}
                              <span
                                className={`font-display text-sm uppercase truncate ${
                                  pA.isWinner ? 'text-cyan font-black' : isConditionalA ? 'text-dim italic' : 'text-ink'
                                }`}
                              >
                                {pA.name}
                              </span>
                              {pA.tag && (
                                <span className="font-mono text-[10px] text-dim">[{pA.tag}]</span>
                              )}
                              {isConditionalA && (
                                <span className="border border-white/10 px-1 py-0.2 font-mono text-[8px] uppercase text-dim">
                                  Conditional
                                </span>
                              )}
                            </div>
                            <span className="font-display font-black text-sm text-ink pl-2">
                              {pA.score !== undefined ? pA.score : isMatchCompleted ? '0' : '-'}
                            </span>
                          </div>

                          {/* Participant B */}
                          <div
                            className={`flex items-center justify-between p-2 rounded-sm border transition-colors ${
                              pB.isWinner
                                ? 'border-cyan bg-cyan/10 font-bold'
                                : isConditionalB
                                ? 'border-dashed border-white/15 bg-white/[0.02] text-dim'
                                : 'border-white/5 bg-surface/50'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {pB.avatarUrl && (
                                <img
                                  src={pB.avatarUrl}
                                  alt={pB.name}
                                  className="size-5 shrink-0 rounded object-cover border border-white/10"
                                />
                              )}
                              {pB.isWinner && <span className="text-cyan text-xs shrink-0">👑</span>}
                              <span
                                className={`font-display text-sm uppercase truncate ${
                                  pB.isWinner ? 'text-cyan font-black' : isConditionalB ? 'text-dim italic' : 'text-ink'
                                }`}
                              >
                                {pB.name}
                              </span>
                              {pB.tag && (
                                <span className="font-mono text-[10px] text-dim">[{pB.tag}]</span>
                              )}
                              {isConditionalB && (
                                <span className="border border-white/10 px-1 py-0.2 font-mono text-[8px] uppercase text-dim">
                                  Conditional
                                </span>
                              )}
                            </div>
                            <span className="font-display font-black text-sm text-ink pl-2">
                              {pB.score !== undefined ? pB.score : isMatchCompleted ? '0' : '-'}
                            </span>
                          </div>
                        </div>

                        {/* Match Footer */}
                        {(m.scheduledTime || pA.isWinner || pB.isWinner) && (
                          <div className="flex items-center justify-between border-t border-white/5 pt-2 font-mono text-[10px] text-dim">
                            <span>{m.scheduledTime || ''}</span>
                            {(pA.isWinner || pB.isWinner) && (
                              <span className="text-cyan font-bold truncate">
                                Winner: {pA.isWinner ? pA.name : pB.name}
                              </span>
                            )}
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
      )}
    </div>
  )
}
