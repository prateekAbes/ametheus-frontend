import { useEffect, useMemo, useState } from 'react'
import type { BattleRoyaleRound } from './types'
import {
  fetchTournamentLeaderboards,
  type EngineMatch,
  type EngineRound,
  type EngineStage,
  type EngineStandingRow,
} from '../../services/tournamentEngine'
import { Hud, Dot } from '../ui'

interface BattleRoyaleViewProps {
  tournamentId?: string
  isSolo: boolean
  rounds?: BattleRoyaleRound[]
  tournamentStatus: string
  confirmedParticipants?: string[]
  engineStages?: EngineStage[]
  engineRounds?: EngineRound[]
  engineMatches?: EngineMatch[]
  onInspectMatch?: (match: EngineMatch) => void
}

type LeaderboardScope = 'overall' | 'round' | 'match'

export function BattleRoyaleView({
  tournamentId,
  isSolo,
  rounds = [],
  tournamentStatus,
  confirmedParticipants = [],
  engineStages = [],
  engineRounds = [],
  engineMatches = [],
  onInspectMatch,
}: BattleRoyaleViewProps) {
  const hasEngineData = Boolean(tournamentId && (engineRounds.length > 0 || engineMatches.length > 0))

  const [scope, setScope] = useState<LeaderboardScope>('overall')
  const [selectedRoundId, setSelectedRoundId] = useState<string>('')
  const [selectedMatchId, setSelectedMatchId] = useState<string>('')
  const [standings, setStandings] = useState<EngineStandingRow[]>([])
  const [loadingBoard, setLoadingBoard] = useState(false)

  // Keep valid default selections when rounds/matches arrive
  useEffect(() => {
    if (engineRounds.length > 0 && !selectedRoundId) {
      setSelectedRoundId(engineRounds[0].round_id)
    }
  }, [engineRounds, selectedRoundId])

  useEffect(() => {
    if (engineMatches.length > 0 && !selectedMatchId) {
      const liveFirst = engineMatches.find((m) => m.status === 'Live') || engineMatches[0]
      setSelectedMatchId(liveFirst.match_id || liveFirst.id)
    }
  }, [engineMatches, selectedMatchId])

  // Fetch scoped leaderboard from unified backend
  useEffect(() => {
    if (!hasEngineData || !tournamentId) return
    let active = true
    setLoadingBoard(true)
    fetchTournamentLeaderboards(tournamentId, {
      scope,
      round_id: scope === 'round' ? selectedRoundId : undefined,
      match_id: scope === 'match' ? selectedMatchId : undefined,
    })
      .then((res) => {
        if (active) setStandings(Array.isArray(res.standings) ? res.standings : [])
      })
      .catch(() => {
        if (active) setStandings([])
      })
      .finally(() => {
        if (active) setLoadingBoard(false)
      })
    return () => {
      active = false
    }
  }, [hasEngineData, tournamentId, scope, selectedRoundId, selectedMatchId, engineMatches])

  // Active live lobbies for Teams Alive strip
  const activeLiveLobbies = useMemo(() => {
    return engineMatches.filter((m) => m.status === 'Live')
  }, [engineMatches])

  const currentLeader = standings[0]

  // Legacy fallback round helpers
  const currentLegacyRound = useMemo(() => {
    return (
      rounds.find((r) => r.status === 'LIVE') ||
      (tournamentStatus === 'LIVE' && rounds.find((r) => r.status !== 'COMPLETED'))
    )
  }, [rounds, tournamentStatus])

  const participantLabel = isSolo ? 'Solo Contenders' : 'Squads'

  if (hasEngineData) {
    return (
      <div className="space-y-8">
        {/* Live Lobby Telemetry Strip */}
        {(activeLiveLobbies.length > 0 || currentLeader) && (
          <section className="border border-white/10 bg-surface/60 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 font-mono text-xs">
            <div className="flex flex-wrap items-center gap-4">
              {activeLiveLobbies.map((m) => {
                const alive = (m.participants || []).filter((p) => !p.is_eliminated).length
                const total = (m.participants || []).length
                return (
                  <button
                    key={m.match_id || m.id}
                    type="button"
                    onClick={() => onInspectMatch && onInspectMatch(m)}
                    className="flex items-center gap-2 text-left hover:text-cyan transition-colors cursor-pointer"
                  >
                    <Dot c="bg-live" pulse />
                    <span className="font-bold text-ink">{m.label}:</span>
                    <span className="text-cyan font-bold">{alive}/{total} Teams Alive</span>
                  </button>
                )
              })}
            </div>

            {currentLeader && (
              <div className="text-dim">
                Current Leader:{' '}
                <strong className="text-ink">{currentLeader.team_name}</strong>{' '}
                <span className="text-cyan font-bold">({currentLeader.total_points} pts)</span>
              </div>
            )}
          </section>
        )}

        {/* Scoped Leaderboard Switcher (Match / Round / Overall) */}
        <section className="border border-white/10 bg-surface/40 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div className="space-y-1">
              <h3 className="font-display text-xl sm:text-2xl font-black uppercase text-ink">
                Battle Royale Standings
              </h3>
              <p className="font-mono text-xs text-dim">
                Switch between single-lobby results, round aggregates, and overall tournament rankings.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              {(['match', 'round', 'overall'] as LeaderboardScope[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setScope(s)}
                  className={`border px-3.5 py-1.5 uppercase transition-colors cursor-pointer ${
                    scope === s
                      ? 'border-cyan bg-cyan text-void font-bold'
                      : 'border-white/10 bg-surface text-dim hover:text-ink'
                  }`}
                >
                  {s === 'match' ? 'Match Leaderboard' : s === 'round' ? 'Round Leaderboard' : 'Overall Standings'}
                </button>
              ))}
            </div>
          </div>

          {/* Scope sub-selectors */}
          {scope === 'round' && engineRounds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <span className="text-dim uppercase">Select Round:</span>
              <select
                value={selectedRoundId}
                onChange={(e) => setSelectedRoundId(e.target.value)}
                className="border border-white/15 bg-void px-3 py-1.5 text-ink outline-none"
              >
                {engineRounds.map((r) => {
                  const st = engineStages.find((s) => s.stage_id === r.stage_id)
                  return (
                    <option key={r.round_id} value={r.round_id}>
                      {st ? `${st.name} — ` : ''}{r.name}
                    </option>
                  )
                })}
              </select>
            </div>
          )}

          {scope === 'match' && engineMatches.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <span className="text-dim uppercase">Select Lobby:</span>
              <select
                value={selectedMatchId}
                onChange={(e) => setSelectedMatchId(e.target.value)}
                className="border border-white/15 bg-void px-3 py-1.5 text-ink outline-none"
              >
                {engineMatches.map((m) => (
                  <option key={m.match_id || m.id} value={m.match_id || m.id}>
                    {m.label} ({m.status})
                  </option>
                ))}
              </select>
            </div>
          )}

          {loadingBoard ? (
            <div className="border border-white/10 bg-void/60 p-8 text-center font-mono text-xs text-dim">
              CALCULATING OFFICIAL STANDINGS...
            </div>
          ) : standings.length === 0 ? (
            <div className="border border-dashed border-white/10 bg-void/50 p-8 text-center font-mono text-xs text-dim">
              No approved Battle Royale results recorded for this scope yet.
            </div>
          ) : (
            <div className="overflow-x-auto border border-white/10 bg-void">
              <table className="w-full text-left font-mono text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-surface/50 uppercase text-dim text-[11px]">
                    <th className="p-3.5 w-16">Rank</th>
                    <th className="p-3.5">{isSolo ? 'Contender' : 'Squad'}</th>
                    <th className="p-3.5 text-center">Matches</th>
                    <th className="p-3.5 text-center">Eliminations</th>
                    <th className="p-3.5 text-center">Placement Pts</th>
                    <th className="p-3.5 text-center">Total Pts</th>
                    <th className="p-3.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {standings.map((row) => {
                    const qStatus = row.qualification_status
                    return (
                      <tr
                        key={row.user_id}
                        className={row.rank === 1 ? 'bg-cyan/5 hover:bg-cyan/10' : 'hover:bg-white/[0.02]'}
                      >
                        <td className="p-3.5 font-bold text-cyan">#{row.rank}</td>
                        <td className="p-3.5">
                          <div className="flex items-center gap-2">
                            <span
                              className={`size-2 rounded-full shrink-0 ${
                                row.is_eliminated ? 'bg-dim' : 'bg-ok'
                              }`}
                              title={row.is_eliminated ? 'Eliminated' : 'Active / Survived'}
                            />
                            <span className="font-display text-sm font-bold uppercase text-ink">
                              {row.team_name}
                            </span>
                          </div>
                          <div className="pl-4 text-[11px] text-dim">{row.username}</div>
                        </td>
                        <td className="p-3.5 text-center text-dim">{row.matches_played}</td>
                        <td className="p-3.5 text-center text-ink">{row.total_eliminations}</td>
                        <td className="p-3.5 text-center text-dim">{row.total_placement_points}</td>
                        <td className="p-3.5 text-center font-display text-sm font-black text-cyan">
                          {row.total_points}
                        </td>
                        <td className="p-3.5 text-right">
                          <span
                            className={`uppercase text-[11px] ${
                              qStatus === 'champion' || qStatus === 'qualified'
                                ? 'text-ok font-bold'
                                : qStatus === 'eliminated' || row.is_eliminated
                                ? 'text-live'
                                : 'text-dim'
                            }`}
                          >
                            {qStatus === 'champion'
                              ? 'Champion'
                              : qStatus === 'qualified'
                              ? 'Qualified'
                              : qStatus === 'eliminated' || row.is_eliminated
                              ? 'Eliminated'
                              : 'Active'}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Stages & Lobbies Directory */}
        {engineStages.length > 0 && (
          <section className="space-y-4">
            <h4 className="font-display text-lg font-black uppercase text-ink">
              Stages &amp; Lobby Allocations
            </h4>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {engineMatches.map((m) => (
                <button
                  key={m.match_id || m.id}
                  type="button"
                  onClick={() => onInspectMatch && onInspectMatch(m)}
                  className="text-left border border-white/10 bg-surface/40 p-4 space-y-2 hover:border-cyan/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between font-mono text-xs">
                    <span className="font-bold text-cyan">{m.label}</span>
                    <span
                      className={`uppercase text-[11px] ${
                        m.status === 'Live' ? 'text-live font-bold' : m.status === 'Approved' ? 'text-ok font-bold' : 'text-dim'
                      }`}
                    >
                      {m.status}
                    </span>
                  </div>
                  <div className="font-mono text-xs text-dim">
                    {m.participants?.length || 0} {participantLabel} assigned
                    {m.map_name ? ` · Map: ${m.map_name}` : ''}
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    )
  }

  // Legacy fallback Battle Royale rendering (without hardcoded mocks)
  return (
    <div className="space-y-8">
      {rounds.length === 0 ? (
        <div className="border border-dashed border-white/15 bg-void p-10 text-center space-y-2">
          <Hud className="text-dim">NO ROUNDS SCHEDULED</Hud>
          <p className="text-xs text-dim font-mono max-w-md mx-auto">
            Round schedules and lobby results will appear here once configured.
          </p>
        </div>
      ) : (
        currentLegacyRound && (
          <section className="border border-white/15 bg-surface/60 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div className="flex items-center gap-2.5">
                <Dot c="bg-live" pulse />
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-live font-bold">
                    ACTIVE ROUND IN PROGRESS
                  </span>
                  <h3 className="font-display text-xl sm:text-2xl font-black uppercase text-ink">
                    {currentLegacyRound.name || `Round ${currentLegacyRound.roundNumber}`}
                  </h3>
                </div>
              </div>
              <span className="font-mono text-xs text-dim">
                {currentLegacyRound.participants?.length || confirmedParticipants.length} {participantLabel}
              </span>
            </div>
          </section>
        )
      )}
    </div>
  )
}
