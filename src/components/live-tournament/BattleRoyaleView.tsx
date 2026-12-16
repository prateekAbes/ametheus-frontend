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

function getBoxFreeStatusClass(status: string): string {
  const s = (status || '').toLowerCase()
  if (s === 'live') return 'text-live font-bold'
  if (s === 'completed' || s === 'approved') return 'text-ok font-bold'
  return 'text-dim'
}

export function BattleRoyaleView({
  tournamentId,
  isSolo,
  rounds = [],
  tournamentStatus,
  confirmedParticipants = [],
  engineStages: _engineStages = [],
  engineRounds = [],
  engineMatches = [],
  onInspectMatch: _onInspectMatch,
}: BattleRoyaleViewProps) {
  const sortedRounds = useMemo(
    () => [...engineRounds].sort((a, b) => (a.round_number || 0) - (b.round_number || 0)),
    [engineRounds],
  )
  const hasEngineData = Boolean(tournamentId && (sortedRounds.length > 0 || engineMatches.length > 0))

  const [selectedRoundId, setSelectedRoundId] = useState<string>('')
  const [fallbackStandings, setFallbackStandings] = useState<EngineStandingRow[]>([])
  const [loadingBoard, setLoadingBoard] = useState(false)

  // Select Live round first or Round 1 by default
  useEffect(() => {
    if (sortedRounds.length === 0) {
      setSelectedRoundId('')
      return
    }
    setSelectedRoundId((prev) => {
      if (prev && sortedRounds.some((r) => (r.round_id || r.id) === prev)) return prev
      const liveFirst = sortedRounds.find((r) => (r.status || '').toLowerCase() === 'live') || sortedRounds[0]
      return liveFirst.round_id || liveFirst.id
    })
  }, [sortedRounds])

  const selectedRound = useMemo(
    () => sortedRounds.find((r) => (r.round_id || r.id) === selectedRoundId) || sortedRounds[0] || null,
    [sortedRounds, selectedRoundId],
  )

  const directRoundStandings = useMemo(() => {
    if (!selectedRound || !Array.isArray(selectedRound.standings)) return []
    return [...selectedRound.standings].sort((a, b) => {
      if (a.rank && b.rank && a.rank !== b.rank) return a.rank - b.rank
      if ((b.total_points || 0) !== (a.total_points || 0)) return (b.total_points || 0) - (a.total_points || 0)
      return (b.kills || 0) - (a.kills || 0)
    })
  }, [selectedRound])

  // Fetch leaderboard fallback only when round standings aren't directly embedded (e.g. legacy match scoring)
  useEffect(() => {
    if (!hasEngineData || !tournamentId || directRoundStandings.length > 0) {
      setFallbackStandings([])
      return
    }
    let active = true
    setLoadingBoard(true)
    fetchTournamentLeaderboards(tournamentId, {
      scope: selectedRound ? 'round' : 'overall',
      round_id: selectedRound ? selectedRound.round_id || selectedRound.id : undefined,
    })
      .then((res) => {
        if (active) setFallbackStandings(Array.isArray(res.standings) ? res.standings : [])
      })
      .catch(() => {
        if (active) setFallbackStandings([])
      })
      .finally(() => {
        if (active) setLoadingBoard(false)
      })
    return () => {
      active = false
    }
  }, [hasEngineData, tournamentId, directRoundStandings.length, selectedRound, engineMatches])

  const activeRows = useMemo(() => {
    if (directRoundStandings.length > 0) {
      return directRoundStandings.map((r, idx) => ({
        key: r.participant_key || r.user_id || String(idx),
        rank: r.rank || idx + 1,
        teamName: r.team_name || r.username,
        username: r.username,
        kills: r.kills ?? 0,
        zonesSurvived: r.zones_survived ?? 0,
        zonePoints: r.zone_points ?? 0,
        placementPoints: r.placement_points ?? 0,
        bonusPoints: r.bonus_points ?? 0,
        totalPoints: r.total_points ?? 0,
        qualified: Boolean(r.qualified),
        isAlive: r.is_alive !== false && !r.is_eliminated,
      }))
    }
    return fallbackStandings.map((r, idx) => ({
      key: r.participant_id || r.user_id || String(idx),
      rank: r.rank || idx + 1,
      teamName: r.team_name || r.username,
      username: r.username,
      kills: r.total_eliminations ?? 0,
      zonesSurvived: 0,
      zonePoints: 0,
      placementPoints: r.total_placement_points ?? 0,
      bonusPoints: r.total_bonus_points ?? 0,
      totalPoints: r.total_points ?? 0,
      qualified: r.qualification_status === 'qualified' || r.qualification_status === 'champion',
      isAlive: !r.is_eliminated,
    }))
  }, [directRoundStandings, fallbackStandings])

  const currentLeader = activeRows[0]
  const currentLegacyRound = useMemo(() => {
    return (
      rounds.find((r) => r.status === 'LIVE') ||
      (tournamentStatus === 'LIVE' && rounds.find((r) => r.status !== 'COMPLETED'))
    )
  }, [rounds, tournamentStatus])

  const participantLabel = isSolo ? 'Players' : 'Teams'

  if (hasEngineData) {
    return (
      <div className="space-y-6">
        {/* Format-Driven Round Selector Tabs (Zero Sub-Match Cards) */}
        <section className="border border-white/10 bg-surface/40 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div className="space-y-1">
              <h3 className="font-display text-xl sm:text-2xl font-black uppercase text-ink">
                {selectedRound ? selectedRound.name : 'Battle Royale Standings'}
              </h3>
              {selectedRound && (
                <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-dim">
                  <span className={`uppercase ${getBoxFreeStatusClass(selectedRound.status)}`}>
                    {selectedRound.status}
                  </span>
                  {selectedRound.lobby_capacity && (
                    <>
                      <span>·</span>
                      <span>Lobby Capacity: {selectedRound.lobby_capacity}</span>
                    </>
                  )}
                  {selectedRound.notes && (
                    <>
                      <span>·</span>
                      <span className="text-ink/80">{selectedRound.notes}</span>
                    </>
                  )}
                </div>
              )}
            </div>

            {(currentLeader || selectedRound?.top_fragger) && (
              <div className="flex flex-wrap items-center gap-4 font-mono text-xs text-dim">
                {currentLeader && (
                  <span>
                    Leader: <strong className="text-ink">{currentLeader.teamName}</strong>{' '}
                    <span className="text-cyan font-bold">({currentLeader.totalPoints} pts)</span>
                  </span>
                )}
                {selectedRound?.top_fragger && (
                  <span>
                    Most Kills:{' '}
                    <strong className="text-warn">
                      {selectedRound.top_fragger.display_name} ({selectedRound.top_fragger.kills})
                    </strong>
                  </span>
                )}
              </div>
            )}
          </div>

          {sortedRounds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              {sortedRounds.map((r) => {
                const rid = r.round_id || r.id
                const active = rid === (selectedRound?.round_id || selectedRound?.id)
                const isLive = (r.status || '').toLowerCase() === 'live'
                return (
                  <button
                    key={rid}
                    type="button"
                    onClick={() => setSelectedRoundId(rid)}
                    className={`border px-3.5 py-2 uppercase transition-colors cursor-pointer flex items-center gap-2 ${
                      active
                        ? 'border-cyan bg-cyan text-void font-bold'
                        : 'border-white/10 bg-void text-dim hover:text-ink'
                    }`}
                  >
                    {isLive && <Dot c={active ? 'bg-void' : 'bg-live'} pulse />}
                    <span>{r.name}</span>
                  </button>
                )
              })}
            </div>
          )}

          {loadingBoard ? (
            <div className="border border-white/10 bg-void/60 p-8 text-center font-mono text-xs text-dim">
              CALCULATING LOBBY STANDINGS...
            </div>
          ) : activeRows.length === 0 ? (
            <div className="border border-dashed border-white/10 bg-void/50 p-8 text-center font-mono text-xs text-dim">
              No lobby standings recorded for {selectedRound?.name || 'this round'} yet.
            </div>
          ) : (
            <div className="overflow-x-auto border border-white/10 bg-void">
              <table className="w-full text-left font-mono text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-surface/50 uppercase text-dim text-[11px]">
                    <th className="p-3.5 w-16">Rank</th>
                    <th className="p-3.5">{isSolo ? 'Player' : 'Team'}</th>
                    <th className="p-3.5 text-center">Kills</th>
                    <th className="p-3.5 text-center">Zones</th>
                    <th className="p-3.5 text-center">Placement Pts</th>
                    <th className="p-3.5 text-center">Bonus</th>
                    <th className="p-3.5 text-center">Total Pts</th>
                    <th className="p-3.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {activeRows.map((row) => (
                    <tr
                      key={row.key}
                      className={
                        row.rank === 1
                          ? 'bg-cyan/5 hover:bg-cyan/10'
                          : row.qualified
                          ? 'bg-ok/[0.03] hover:bg-white/[0.02]'
                          : 'hover:bg-white/[0.02]'
                      }
                    >
                      <td className="p-3.5 font-bold text-cyan">#{row.rank}</td>
                      <td className="p-3.5">
                        <div className="font-display text-sm font-bold uppercase text-ink">
                          {row.teamName}
                        </div>
                        {row.username && row.username !== row.teamName && (
                          <div className="text-[11px] text-dim">{row.username}</div>
                        )}
                      </td>
                      <td className="p-3.5 text-center text-ink">{row.kills}</td>
                      <td className="p-3.5 text-center text-dim">{row.zonePoints || row.zonesSurvived}</td>
                      <td className="p-3.5 text-center text-dim">{row.placementPoints}</td>
                      <td className="p-3.5 text-center text-dim">{row.bonusPoints}</td>
                      <td className="p-3.5 text-center font-display text-sm font-black text-cyan">
                        {row.totalPoints}
                      </td>
                      <td className="p-3.5 text-right">
                        <span
                          className={`uppercase text-[11px] ${
                            row.qualified
                              ? 'text-ok font-bold'
                              : row.isAlive
                              ? 'text-ok/80'
                              : 'text-live/80'
                          }`}
                        >
                          {row.qualified ? 'Qualified' : row.isAlive ? 'Alive' : 'Eliminated'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    )
  }

  // Empty or legacy pre-round view without sub-match cards
  return (
    <div className="space-y-8">
      {rounds.length === 0 ? (
        <div className="border border-dashed border-white/15 bg-void p-10 text-center space-y-2">
          <Hud className="text-dim">NO ROUNDS SCHEDULED</Hud>
          <p className="text-xs text-dim font-mono max-w-md mx-auto">
            Round schedules and lobby standings will appear here once configured.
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
