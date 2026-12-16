import { useState, useMemo, useEffect, useCallback } from 'react'
import { Link } from 'react-router'
import type { LiveTournamentItem, BattleRoyaleRound, KnockoutRound, FinalStandingRecord } from './types'
import { LiveBroadcast } from './LiveBroadcast'
import { BattleRoyaleView } from './BattleRoyaleView'
import { KnockoutView } from './KnockoutView'
import { ParticipantsRosters } from './ParticipantsRosters'
import { FinalResultsView } from './FinalResultsView'
import { MyMatchPanel } from './MyMatchPanel'
import { MatchInspectModal } from './MatchInspectModal'
import { Dot, Hud } from '../ui'
import { useAuthContext } from '../../context/AuthContext'
import { useTournamentLiveSync } from '../../hooks/useTournamentLiveSync'
import {
  fetchMyTournamentMatches,
  fetchTournamentLeaderboards,
  fetchTournamentStructureEngine,
  type EngineMatch,
  type EngineStandingRow,
  type EngineStructureResponse,
} from '../../services/tournamentEngine'
import {
  formatCompetitionStructure,
  formatParticipationMode,
  getTournamentRegistrationStatus,
  mapBackendKnockoutRounds,
} from './liveTournamentHelpers'

interface LiveTournamentDetailProps {
  tournament: LiveTournamentItem
  onBack?: () => void
}

const DETAIL_TABS = ['OVERVIEW', 'MATCHES', 'RESULTS', 'HISTORY'] as const
type DetailTab = (typeof DETAIL_TABS)[number]

function getBoxFreeStatusColor(status: string): string {
  const s = status.toLowerCase()
  if (s === 'live') return 'text-live font-bold'
  if (s === 'approved' || s === 'completed') return 'text-ok font-bold'
  if (s === 'pending approval' || s === 'disputed') return 'text-warn font-bold'
  if (s === 'check-in' || s === 'ready') return 'text-cyan font-bold'
  return 'text-dim'
}

export function LiveTournamentDetail({ tournament, onBack }: LiveTournamentDetailProps) {
  const { isSignedIn } = useAuthContext()
  const [engineStructure, setEngineStructure] = useState<EngineStructureResponse | null>(null)
  const [overallStandings, setOverallStandings] = useState<EngineStandingRow[]>([])
  const [myMatches, setMyMatches] = useState<EngineMatch[]>([])
  const [inspectedMatch, setInspectedMatch] = useState<EngineMatch | null>(null)
  const [activeTab, setActiveTab] = useState<DetailTab>('OVERVIEW')
  const [matchStatusFilter, setMatchStatusFilter] = useState<string>('ALL')

  const tournamentKey = engineStructure?.tournament.tournament_id || tournament.id || tournament.slug

  const syncEngineData = useCallback(async () => {
    const idOrSlug = tournament.slug || tournament.id
    if (!idOrSlug) return
    try {
      const struct = await fetchTournamentStructureEngine(idOrSlug)
      setEngineStructure(struct)
      if (struct.tournament.format === 'battle_royale' || struct.matches.length > 0) {
        const lb = await fetchTournamentLeaderboards(struct.tournament.tournament_id, {
          scope: 'overall',
        }).catch(() => null)
        if (lb && Array.isArray(lb.standings)) {
          setOverallStandings(lb.standings)
        }
      }
    } catch {
      // Preserve fallback rendering if legacy tournament lacks unified structure
    }
    if (isSignedIn) {
      fetchMyTournamentMatches(idOrSlug)
        .then((res) => setMyMatches(Array.isArray(res?.matches) ? res.matches : []))
        .catch(() => setMyMatches([]))
    } else {
      setMyMatches([])
    }
  }, [tournament.id, tournament.slug, isSignedIn])

  useEffect(() => {
    syncEngineData()
  }, [syncEngineData])

  useTournamentLiveSync(tournamentKey, syncEngineData, true)

  const engineTour = engineStructure?.tournament
  const engineMatches = engineStructure?.matches || []
  const engineStages = engineStructure?.stages || []
  const engineRounds = engineStructure?.rounds || []

  const isBattleRoyale =
    engineTour?.format === 'battle_royale' || tournament.competitionFormat === 'BATTLE_ROYALE'
  const isSolo =
    (engineTour ? engineTour.team_size === 1 : false) || tournament.participantFormat === 'SOLO'

  const effectiveStatus = (engineTour?.status || tournament.lifecycleStatus).toLowerCase()
  const isLive = effectiveStatus === 'live'
  const isCompleted = effectiveStatus === 'completed'

  const participationFormatLabel = useMemo(() => {
    return formatParticipationMode(
      tournament.participationModeRaw ?? (tournament as any).participation_mode
    )
  }, [tournament])

  const totalTeams =
    engineTour?.registration_capacity ?? tournament.maxTeamsRaw ?? tournament.maxTeams
  const registeredCount =
    engineTour?.registered_teams_count ??
    engineTour?.confirmed_teams ??
    engineTour?.registered_teams ??
    tournament.confirmedTeamsRaw ??
    tournament.confirmedTeams ??
    tournament.registeredTeams

  const registrationStatus = useMemo(() => {
    const rawStatus = engineTour?.status || tournament.status
    const resolved = getTournamentRegistrationStatus(rawStatus, tournament.availableSlots)
    // "Registration Open" must never appear on Live Tournament pages
    if (!resolved || resolved.isOpen) return null
    return resolved
  }, [engineTour?.status, tournament.status, tournament.availableSlots])

  const competitionStructureLabel = useMemo(() => {
    if (engineTour?.format === 'battle_royale') return 'Battle Royale'
    if (engineTour?.format === 'elimination') return 'Elimination'
    const raw =
      tournament.competitionStructure ??
      (tournament as any).competition_structure ??
      (tournament as any).match_structure ??
      (tournament as any).tournament_type
    return formatCompetitionStructure(raw)
  }, [engineTour?.format, tournament])

  // Legacy Battle Royale rounds fallback when no v2 engine structure exists
  const legacyBrRounds: BattleRoyaleRound[] = useMemo(() => {
    if (!isBattleRoyale || engineMatches.length > 0) return []
    if (Array.isArray((tournament as any).stages)) {
      const extracted: BattleRoyaleRound[] = []
      for (const st of (tournament as any).stages) {
        if (Array.isArray(st.rounds)) {
          for (const r of st.rounds) {
            extracted.push({
              id: r.id || r.round_id || `r-${r.round_number}`,
              roundNumber: r.round_number || r.round_order || 1,
              name: r.name || r.round_name || `Round ${r.round_number || 1}`,
              status: r.status === 'IN_PROGRESS' || r.status === 'LIVE' ? 'LIVE' : r.status === 'COMPLETED' ? 'COMPLETED' : 'UPCOMING',
              scheduledTime: r.scheduled_time,
              participants: [],
            })
          }
        }
      }
      if (extracted.length > 0) return extracted
    }
    return []
  }, [isBattleRoyale, engineMatches.length, tournament])

  const koRounds: KnockoutRound[] = useMemo(() => {
    if (isBattleRoyale || engineMatches.length > 0) return []
    const rawRounds =
      Array.isArray(tournament.bracketRounds) && tournament.bracketRounds.length > 0
        ? tournament.bracketRounds
        : (tournament as any).bracket_rounds
    return mapBackendKnockoutRounds(rawRounds, tournament.lifecycleStatus)
  }, [isBattleRoyale, engineMatches.length, tournament])

  const visibleTabs = useMemo(
    () => (isBattleRoyale ? DETAIL_TABS.filter((t) => t !== 'MATCHES') : [...DETAIL_TABS]),
    [isBattleRoyale],
  )

  useEffect(() => {
    if (isBattleRoyale && activeTab === 'MATCHES') {
      setActiveTab('OVERVIEW')
    }
  }, [isBattleRoyale, activeTab])

  const effectiveChampion = engineTour?.champion || tournament.champion

  const finalStandings: FinalStandingRecord[] = useMemo(() => {
    if (overallStandings.length > 0 && (isCompleted || isBattleRoyale)) {
      return overallStandings.map((row) => ({
        rank: row.rank,
        participantId: row.participant_id || row.user_id,
        participantName: row.team_name || row.username,
        isSolo,
        totalPoints: row.total_points,
        kills: row.total_eliminations,
        wins: row.wins,
        isChampion: row.rank === 1,
      }))
    }
    if (isBattleRoyale && engineRounds.length > 0) {
      const latestWithStandings = [...engineRounds]
        .sort((a, b) => (b.round_number || 0) - (a.round_number || 0))
        .find((r) => Array.isArray(r.standings) && r.standings.length > 0)
      if (latestWithStandings?.standings) {
        return latestWithStandings.standings.map((st, idx) => ({
          rank: st.rank || idx + 1,
          participantId: st.participant_key || st.user_id,
          participantName: st.team_name || st.username,
          isSolo,
          totalPoints: st.total_points,
          kills: st.kills,
          wins: (st.rank || idx + 1) === 1 ? 1 : 0,
          isChampion: (st.rank || idx + 1) === 1,
        }))
      }
    }
    const rawList =
      engineTour?.final_results ||
      tournament.finalResults ||
      (tournament as any).final_results ||
      tournament.standings ||
      []
    if (Array.isArray(rawList) && rawList.length > 0) {
      return rawList.map((st: any, idx: number) => ({
        rank: st.rank || st.position || idx + 1,
        participantId: st.participant_id || st.team_id || st.user_id || st.recipient_id || `p-${idx}`,
        participantName: st.participant_name || st.team_name || st.username || st.recipient_name || `Participant ${idx + 1}`,
        participantTag: st.team_tag || st.tag,
        isSolo,
        totalPoints: st.total_points ?? st.points ?? st.score,
        kills: st.kills ?? st.eliminations,
        wins: st.wins,
        prizeAmountInr: st.prize_amount ?? st.prize_inr ?? st.amount,
        awardName: st.award_name,
        isChampion: (st.rank || idx + 1) === 1,
      }))
    }
    return []
  }, [overallStandings, isCompleted, isBattleRoyale, engineTour?.final_results, tournament, isSolo])

  const filteredMatches = useMemo(() => {
    if (matchStatusFilter === 'ALL') return engineMatches
    return engineMatches.filter((m) => {
      if (matchStatusFilter === 'SCHEDULED') {
        return ['Draft', 'Scheduled', 'Check-in', 'Ready', 'Postponed'].includes(m.status)
      }
      if (matchStatusFilter === 'LIVE') {
        return m.status === 'Live'
      }
      if (matchStatusFilter === 'COMPLETED') {
        return ['Completed', 'Result Submitted', 'Pending Approval', 'Approved'].includes(m.status)
      }
      return true
    })
  }, [engineMatches, matchStatusFilter])

  const approvedMatches = useMemo(
    () => engineMatches.filter((m) => m.status === 'Approved'),
    [engineMatches],
  )

  const completedStagesAndRounds = useMemo(() => {
    const doneRounds = engineRounds.filter((r) => r.status === 'completed')
    const doneStages = engineStages.filter((s) => s.status === 'completed')
    return { doneRounds, doneStages }
  }, [engineRounds, engineStages])

  const streamUrl =
    engineTour?.broadcast?.youtube_url ??
    engineTour?.broadcast?.stream_url ??
    tournament.streamUrl ??
    (tournament as any).stream_url ??
    (tournament as any).live_stream_url

  return (
    <div className="space-y-8">
      {/* Back button & Box-free Tournament Lifecycle Indicator */}
      <div className="flex items-center justify-between border-b border-white/10 pb-4">
        <Link
          to="/live-tournaments"
          onClick={(e) => {
            if (onBack) {
              e.preventDefault()
              onBack()
            }
          }}
          className="flex items-center gap-2 font-mono text-xs uppercase text-dim hover:text-cyan transition-colors"
        >
          <span>←</span>
          <span>Back to Live Tournaments</span>
        </Link>

        <div className="flex items-center gap-2">
          {isLive ? (
            <span className="flex items-center gap-1.5 font-mono text-xs font-bold uppercase text-live">
              <Dot c="bg-live" pulse />
              LIVE
            </span>
          ) : isCompleted ? (
            <span className="font-mono text-xs font-bold uppercase text-ok">
              COMPLETED
            </span>
          ) : null}
        </div>
      </div>

      {/* Box-free Detail Hero Header */}
      <header className="pt-2 pb-4 sm:pt-4 sm:pb-6 space-y-5">
        <h1 className="font-display text-[clamp(2.75rem,7vw,6.25rem)] font-black uppercase leading-[0.88] tracking-tight text-white text-balance break-words">
          {engineTour?.name || tournament.title}
        </h1>

        {(registeredCount != null || totalTeams != null || registrationStatus) && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 font-mono text-xs sm:text-sm tracking-wide">
            {(registeredCount != null || totalTeams != null) && (
              <span className="text-dim uppercase">
                <span className="font-bold text-ink">
                  {registeredCount != null && totalTeams != null && registeredCount !== totalTeams
                    ? `${registeredCount} / ${totalTeams}`
                    : (registeredCount ?? totalTeams)}
                </span>{' '}
                {isSolo
                  ? ((registeredCount ?? totalTeams) === 1 ? 'Player' : 'Players')
                  : ((registeredCount ?? totalTeams) === 1 ? 'Team' : 'Teams')}
              </span>
            )}

            {(registeredCount != null || totalTeams != null) && registrationStatus && (
              <span className="text-white/20" aria-hidden="true">·</span>
            )}

            {registrationStatus && (
              <span className="inline-flex items-center gap-2 uppercase font-medium text-dim">
                <span className="size-2 rounded-full bg-dim" />
                {registrationStatus.label}
              </span>
            )}
          </div>
        )}
      </header>

      {/* Live Broadcast & Currently Challenging HUD */}
      <LiveBroadcast
        streamUrl={streamUrl}
        streamStatus={engineTour?.broadcast?.stream_status}
        title={engineTour?.name || tournament.title}
        isLive={
          engineTour?.broadcast?.stream_status
            ? engineTour.broadcast.stream_status === 'live'
            : Boolean(engineTour?.broadcast?.is_live || isLive)
        }
        featuredMatch={engineTour?.featured_match}
        isBattleRoyale={isBattleRoyale}
      />

      {/* Authenticated Participant "My Match & Room Details" Panel */}
      {isSignedIn && myMatches.length > 0 && (
        <MyMatchPanel
          tournamentId={tournamentKey}
          matches={myMatches}
          onUpdated={syncEngineData}
        />
      )}

      {/* Navigation Tabs: Overview | Matches | Results | History */}
      <div className="border-b border-white/10 pb-px">
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {visibleTabs.map((tName) => (
            <button
              key={tName}
              type="button"
              onClick={() => setActiveTab(tName)}
              className={`shrink-0 border-b-2 px-5 py-3 font-mono text-xs uppercase tracking-[0.16em] transition-colors cursor-pointer ${
                activeTab === tName
                  ? 'border-cyan bg-cyan/10 text-cyan font-bold'
                  : 'border-transparent text-dim hover:text-ink hover:bg-white/[0.02]'
              }`}
            >
              {tName}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'OVERVIEW' && (
        <div className="space-y-10">
          {isBattleRoyale ? (
            <BattleRoyaleView
              tournamentId={tournamentKey}
              isSolo={isSolo}
              rounds={legacyBrRounds}
              tournamentStatus={tournament.lifecycleStatus}
              confirmedParticipants={tournament.registeredRosters?.map((r) => r.name) || []}
              engineStages={engineStages}
              engineRounds={engineRounds}
              engineMatches={engineMatches}
              onInspectMatch={setInspectedMatch}
            />
          ) : (
            <KnockoutView
              rounds={koRounds}
              engineRounds={engineRounds}
              engineMatches={engineMatches}
              champion={effectiveChampion}
              onInspectMatch={setInspectedMatch}
            />
          )}

          {/* Participating Rosters & Format Details */}
          <ParticipantsRosters
            isSolo={isSolo}
            rosters={tournament.registeredRosters}
            registeredCount={tournament.confirmedTeamsRaw ?? tournament.confirmedTeams ?? tournament.registeredTeams}
            maxCapacity={totalTeams}
          />

          <div className="border border-white/10 bg-surface/40 p-6 sm:p-8 space-y-6">
            <div className="grid gap-6 sm:grid-cols-2">
              <div className="border border-white/10 bg-void p-5 space-y-2">
                <span className="block font-mono text-xs uppercase tracking-[0.16em] text-dim">
                  Participation Format
                </span>
                <p className="font-display text-2xl font-bold uppercase text-ink">
                  {participationFormatLabel || (isSolo ? 'Solo' : 'Squad')}
                </p>
              </div>
              <div className="border border-white/10 bg-void p-5 space-y-2">
                <span className="block font-mono text-xs uppercase tracking-[0.16em] text-dim">
                  Competition Structure
                </span>
                <p className="font-display text-2xl font-bold uppercase text-ink">
                  {competitionStructureLabel || (isBattleRoyale ? 'Battle Royale' : 'Elimination')}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MATCHES */}
      {activeTab === 'MATCHES' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5 font-mono text-xs">
              {['ALL', 'SCHEDULED', 'LIVE', 'COMPLETED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setMatchStatusFilter(st)}
                  className={`border px-3.5 py-1.5 uppercase transition-colors cursor-pointer ${
                    matchStatusFilter === st
                      ? 'border-cyan bg-cyan text-void font-bold'
                      : 'border-white/10 bg-surface text-dim hover:text-ink'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <span className="font-mono text-xs text-dim">
              {filteredMatches.length} {filteredMatches.length === 1 ? 'match' : 'matches'}
            </span>
          </div>

          {filteredMatches.length === 0 ? (
            <div className="border border-dashed border-white/15 bg-void p-10 text-center">
              <Hud className="text-dim">NO MATCHES SCHEDULED IN THIS FILTER</Hud>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredMatches.map((m) => {
                const slotA = m.participants?.find((p) => String(p.slot) === 'slot_a') || m.participants?.[0]
                const slotB = m.participants?.find((p) => String(p.slot) === 'slot_b') || m.participants?.[1]
                const roundObj = engineRounds.find((r) => r.round_id === m.round_id)

                return (
                  <button
                    key={m.match_id || m.id}
                    type="button"
                    onClick={() => setInspectedMatch(m)}
                    className={`text-left border p-4 space-y-3 transition-colors cursor-pointer ${
                      m.status === 'Live'
                        ? 'border-live bg-live/5'
                        : 'border-white/10 bg-surface/40 hover:border-cyan/40'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-xs border-b border-white/5 pb-2">
                      <span className="font-bold text-cyan">{m.label}</span>
                      <span className={`inline-flex items-center gap-1.5 uppercase text-[11px] ${getBoxFreeStatusColor(m.status)}`}>
                        {m.status === 'Live' && <Dot c="bg-live" pulse />}
                        {m.status}
                      </span>
                    </div>

                    {isBattleRoyale ? (
                      <div className="font-mono text-xs text-ink space-y-1">
                        <div>{roundObj?.name || 'Lobby'}</div>
                        <div className="text-dim">
                          {(m.participants || []).filter((p) => !p.is_eliminated).length}/{m.participants?.length || 0} Alive
                          {m.map_name ? ` · ${m.map_name}` : ''}
                        </div>
                      </div>
                    ) : (
                      <div className="font-mono text-xs space-y-1">
                        <div className="flex items-center justify-between text-ink">
                          <span className="truncate font-display text-sm uppercase">{slotA?.team_name || 'TBD'}</span>
                          <span className="font-bold">{m.score_a ?? '-'}</span>
                        </div>
                        <div className="flex items-center justify-between text-ink">
                          <span className="truncate font-display text-sm uppercase">{m.is_bye ? 'BYE' : slotB?.team_name || 'TBD'}</span>
                          <span className="font-bold">{m.score_b ?? '-'}</span>
                        </div>
                      </div>
                    )}

                    <div className="font-mono text-[10px] text-dim flex items-center justify-between pt-1">
                      <span>{m.scheduled_at ? new Date(m.scheduled_at).toLocaleString('en-IN') : 'Schedule synced'}</span>
                      <span className="text-cyan">Details →</span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: RESULTS (Official Approved Outcomes Only) */}
      {activeTab === 'RESULTS' && (
        <div className="space-y-8">
          <FinalResultsView
            isSolo={isSolo}
            champion={effectiveChampion as any}
            mvp={tournament.tournamentMvp || (tournament as any).tournament_mvp}
            standings={finalStandings}
            completedAt={tournament.completedAt || (tournament as any).completed_at}
            isBattleRoyale={isBattleRoyale}
          />

          <section className="space-y-4">
            <h3 className="font-display text-xl font-black uppercase text-ink">
              Official Approved Match Results
            </h3>
            {approvedMatches.length === 0 ? (
              <div className="border border-dashed border-white/10 bg-void p-8 text-center font-mono text-xs text-dim">
                No match results have received official approval yet.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {approvedMatches.map((m) => {
                  const winner = m.participants?.find((p) => p.participant_id === m.winner_participant_id)
                  const topTeam = isBattleRoyale
                    ? [...(m.participants || [])].sort((a, b) => (b.total_points || 0) - (a.total_points || 0))[0]
                    : winner
                  return (
                    <button
                      key={m.match_id || m.id}
                      type="button"
                      onClick={() => setInspectedMatch(m)}
                      className="text-left border border-white/10 bg-surface/40 p-4 flex items-center justify-between gap-4 hover:border-cyan/40 transition-colors cursor-pointer font-mono text-xs"
                    >
                      <div className="space-y-1">
                        <div className="font-bold text-cyan">{m.label}</div>
                        <div className="text-ink font-display text-base uppercase">
                          {topTeam ? `Winner: ${topTeam.team_name}` : 'Approved Outcome'}
                        </div>
                      </div>
                      <span className="text-ok uppercase font-bold">Approved →</span>
                    </button>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: HISTORY (Completed Stages & Previous Rounds) */}
      {activeTab === 'HISTORY' && (
        <div className="space-y-6">
          <div className="space-y-1 border-b border-white/10 pb-3">
            <h3 className="font-display text-xl font-black uppercase text-ink">
              Completed Stages &amp; Round Archive
            </h3>
            <p className="font-mono text-xs text-dim">
              Verified progression history across completed stages and finalized rounds.
            </p>
          </div>

          {completedStagesAndRounds.doneStages.length === 0 && completedStagesAndRounds.doneRounds.length === 0 ? (
            <div className="border border-dashed border-white/15 bg-void p-10 text-center font-mono text-xs text-dim">
              Completed stages and round archives will appear here as progression finalizes.
            </div>
          ) : (
            <div className="space-y-4">
              {engineStages.map((st) => {
                const stRounds = engineRounds.filter((r) => r.stage_id === st.stage_id)
                return (
                  <div key={st.stage_id} className="border border-white/10 bg-surface/40 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                      <h4 className="font-display text-lg font-black uppercase text-ink">{st.name}</h4>
                      <span className={`font-mono text-xs uppercase ${getBoxFreeStatusColor(st.status)}`}>
                        {st.status}
                      </span>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 font-mono text-xs">
                      {stRounds.map((r) => {
                        const rMatches = engineMatches.filter((m) => m.round_id === r.round_id)
                        return (
                          <div key={r.round_id} className="border border-white/10 bg-void p-3.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-ink">{r.name}</span>
                              <span className={`uppercase text-[10px] ${getBoxFreeStatusColor(r.status)}`}>
                                {r.status}
                              </span>
                            </div>
                            <div className="text-dim">
                              {rMatches.filter((m) => m.status === 'Approved').length} / {rMatches.length} Matches Approved
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Click-to-Inspect Match Modal */}
      <MatchInspectModal
        tournamentId={tournamentKey}
        match={inspectedMatch}
        isBattleRoyale={isBattleRoyale}
        onClose={() => setInspectedMatch(null)}
      />
    </div>
  )
}
